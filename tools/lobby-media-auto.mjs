#!/usr/bin/env node
// Lobbymedia för befintliga dealers: listar ett bolags dealers och var deras lobbymedia står, och skapar de saknade
// ur grundloopen med --apply. Allt går genom Admins automatiska väg (POST /admin-app/api/dealers/lobby-media/auto,
// apps/admin/lib/dealers/dealer-lobby-media-api.mjs) med en Admin-session: samma källprov, lagring och bindning som
// knappen i klippkartan, och en dealer som redan har lobbymedia rörs aldrig. Torrkörning är förval.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, parseEnv } from 'node:util';

export const LOBBY_MEDIA_AUTO_USAGE = `Användning: node tools/lobby-media-auto.mjs --origin <https-origin> --operator <bolag>
         --env-file <fil> --user-env <NAMN> --password-env <NAMN> [--dealer <id> ...] [--dry-run | --apply]

Listar bolagets dealers (dealerna vid bolagets publicerade spelbord, /api/operators/<bolag>/rooms,
och varje --dealer) och var deras lobbymedia står i Admins sparade utkast:
  saknas           grundloop finns men ingen lobbymedia: skapas med --apply
  aktuell          lobbymedia finns, skapad ur grundloopen: rörs inte
  inaktuell        lobbymedia finns men grundloopen har bytts: rörs inte (Skapa om i Admin)
  ingen grundloop  inget att skapa ur; koppla en grundloop i Vila först

  --dry-run        standard: läser och listar, skriver inget
  --apply          skapar saknad lobbymedia, en dealer i taget (spelmotorn härleder en i taget)
  --origin         produktens publika origin, till exempel https://www.scoutgaming.tech
  --operator       bolagets adress (slug), till exempel jakobsspel
  --dealer <id>    en dealer till; utan --operator bara de angivna
  --env-file       fil med Admin-inloggningen (till exempel .env.local); värdena skrivs aldrig ut
  --user-env, --password-env
                   namnen på inloggningens variabler i filen (annars i processens miljö)

Lobbyn visar nya bilder först när spelborden publiceras om (Spelbord › Publicera); verktyget
namnger de spelbord vars publicerade version saknar dealerns lobbymedia.
Exit 0: klar; 1: minst en dealer misslyckades; 2: nekad körning eller fel flaggor.`;

const NAME = /^[A-Z][A-Z0-9_]{0,99}$/, SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/, DEALER = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const CODE = /^[a-z][a-z0-9_]{0,99}$/;
const WORDS = Object.freeze({ missing: 'saknas', current: 'aktuell', stale: 'inaktuell', unavailable: 'ingen grundloop' });
const BUSY_RETRY_MS = 20_000;
const refuse = (code, detail) => Object.assign(new Error(detail ? `${code}: ${detail}` : code), { code });

export function parseLobbyMediaAutoArguments(argv) {
  if (argv.length === 1 && argv[0] === '--help') return { help: true };
  let values;
  try {
    ({ values } = parseArgs({ args: argv, strict: true, allowPositionals: false, options: {
      origin: { type: 'string' }, operator: { type: 'string' }, dealer: { type: 'string', multiple: true },
      'env-file': { type: 'string' }, 'user-env': { type: 'string' }, 'password-env': { type: 'string' },
      'dry-run': { type: 'boolean' }, apply: { type: 'boolean' } } }));
  } catch { throw refuse('lobby_media_auto_usage'); }
  if (values['dry-run'] && values.apply) throw refuse('lobby_media_auto_usage');
  let origin;
  try { origin = new URL(values.origin ?? ''); } catch { throw refuse('lobby_media_auto_usage', '--origin'); }
  if (origin.protocol !== 'https:' || origin.origin !== values.origin || origin.username || origin.password) throw refuse('lobby_media_auto_usage', '--origin');
  const dealers = [...new Set(values.dealer ?? [])];
  if (values.operator !== undefined && !SLUG.test(values.operator) || dealers.some(id => !DEALER.test(id))
    || values.operator === undefined && !dealers.length) throw refuse('lobby_media_auto_usage', '--operator/--dealer');
  if (!NAME.test(values['user-env'] ?? '') || !NAME.test(values['password-env'] ?? '')) throw refuse('lobby_media_auto_usage', '--user-env/--password-env');
  return { help: false, origin: origin.origin, operator: values.operator ?? null, dealers, envFile: values['env-file'] ?? null,
    userEnv: values['user-env'], passwordEnv: values['password-env'], dryRun: values.apply !== true };
}

/** The login from the named variables: the env file first, then the process environment. Values never leave this. */
export async function lobbyMediaAutoCredentials(options, { readText = path => readFile(path, 'utf8'), env = process.env, cwd = process.cwd() } = {}) {
  let file = {};
  if (options.envFile) {
    try { file = parseEnv(await readText(resolve(cwd, options.envFile))); } catch { throw refuse('lobby_media_auto_env_file_unreadable'); }
  }
  const user = file[options.userEnv] ?? env[options.userEnv], pass = file[options.passwordEnv] ?? env[options.passwordEnv];
  if (typeof user !== 'string' || !user.trim() || typeof pass !== 'string' || !pass) throw refuse('lobby_media_auto_login_missing');
  return { user, pass };
}

class HttpRefusal extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code; }
}
function adminSession(origin, fetchImpl) {
  let cookie = null;
  const headers = json => ({ origin, referer: `${origin}/admin`, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', accept: 'application/json',
    ...(json ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) });
  async function request(method, path, body) {
    let response;
    try {
      response = await fetchImpl(`${origin}${path}`, { method, redirect: 'manual', cache: 'no-store', headers: headers(body !== undefined),
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    } catch { throw new HttpRefusal(0, 'lobby_media_auto_unreachable'); }
    for (const line of response.headers.getSetCookie?.() ?? []) {
      const match = /^bo_jwt=([^;]*)/.exec(line);
      if (match) cookie = match[1] ? `bo_jwt=${match[1]}` : null;
    }
    let value = null;
    try { value = await response.json(); } catch { value = null; }
    if (!response.ok) {
      const code = [value?.code, value?.error].find(item => typeof item === 'string' && CODE.test(item)) ?? 'lobby_media_auto_http';
      throw new HttpRefusal(response.status, code);
    }
    return value;
  }
  return Object.freeze({
    async login({ user, pass }) {
      const result = await request('POST', '/admin-app/api/auth/login', { user, pass });
      if (result?.ok !== true || !cookie) throw refuse('lobby_media_auto_login_refused');
    },
    get: path => request('GET', path),
    post: (path, body) => request('POST', path, body),
  });
}

/** Dealers at the company's published rooms, in catalogue order, with the rooms whose package shows their lobbymedia. */
export function catalogDealers(catalog) {
  const dealers = new Map();
  for (const room of Array.isArray(catalog?.rooms) ? catalog.rooms : []) {
    const shown = new Set((Array.isArray(room?.portraits) ? room.portraits : []).map(row => row?.id));
    for (const dealer of Array.isArray(room?.dealers) ? room.dealers : []) {
      if (typeof dealer?.id !== 'string' || !DEALER.test(dealer.id)) continue;
      const row = dealers.get(dealer.id) ?? { id: dealer.id, label: typeof dealer.label === 'string' ? dealer.label : dealer.id, rooms: [] };
      row.rooms.push({ id: room.id, name: typeof room.name === 'string' ? room.name : room.id, published: shown.has(dealer.id) });
      dealers.set(dealer.id, row);
    }
  }
  return [...dealers.values()];
}

export async function runLobbyMediaAuto(options, credentials, { fetchImpl = fetch, sleep = ms => new Promise(done => setTimeout(done, ms)) } = {}) {
  const admin = adminSession(options.origin, fetchImpl);
  await admin.login(credentials);
  const dealers = options.operator ? catalogDealers(await admin.get(`/api/operators/${options.operator}/rooms`)) : [];
  for (const id of options.dealers) if (!dealers.some(row => row.id === id)) dealers.push({ id, label: id, rooms: [] });
  const auto = body => admin.post('/admin-app/api/dealers/lobby-media/auto', body);
  const rows = [];
  for (const dealer of dealers) {
    const row = { ...dealer, status: null, created: null, error: null };
    try { row.status = (await auto({ dealerId: dealer.id, dryRun: true })).status; }
    catch (error) { row.error = error.code ?? 'lobby_media_auto_failed'; }
    rows.push(row);
  }
  if (!options.dryRun) for (const row of rows.filter(item => item.status === 'missing')) {
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await auto({ dealerId: row.id });
        row.status = result.status;
        if (result.changed) row.created = { still: result.still?.label ?? null, loop: result.loop?.label ?? null };
        break;
      } catch (error) {
        if (attempt < 1 && error.code === 'lobby_media_busy') { await sleep(BUSY_RETRY_MS); continue; }
        row.error = error.code ?? 'lobby_media_auto_failed'; break;
      }
    }
  }
  // A room shows a dealer's lobbymedia once its published version carries them: name the rooms to publish again.
  const republish = [...new Map(rows.filter(row => row.status === 'current' && !row.error)
    .flatMap(row => row.rooms.filter(room => !room.published).map(room => [room.id, room.name]))).values()];
  return { origin: options.origin, operator: options.operator, dryRun: options.dryRun, rows, republish };
}

export function lobbyMediaAutoLines(result) {
  const lines = [`lobby-media-auto: ${result.origin}${result.operator ? `, bolag ${result.operator}` : ''}, ${result.dryRun ? 'provkörning (--dry-run), inget skrivs' : 'skarp körning (--apply)'}`];
  for (const row of result.rows) {
    const name = row.label && row.label !== row.id ? `${row.id} (${row.label})` : row.id;
    const word = WORDS[row.status] ?? 'okänt läge';
    if (row.created) lines.push(`  ${name}: skapad ur grundloopen (${[row.created.still, row.created.loop].filter(Boolean).join(', ')})`);
    else if (row.error) lines.push(`  ${name}: ${row.status ? `${word}, ` : ''}misslyckades (${row.error})`);
    else if (row.status === 'missing') lines.push(`  ${name}: saknas${result.dryRun ? ', skulle skapas med --apply' : ''}`);
    else lines.push(`  ${name}: ${word}`);
  }
  const count = predicate => result.rows.filter(predicate).length;
  lines.push(`summa: ${count(row => row.created)} skapade, ${count(row => row.status === 'missing' && !row.error)} saknas, ${count(row => row.status === 'current' && !row.created)} aktuella, `
    + `${count(row => row.status === 'stale')} inaktuella, ${count(row => row.status === 'unavailable')} utan grundloop, ${count(row => row.error)} misslyckades`);
  if (result.republish.length) lines.push(`publicera om så lobbyn visar lobbymedia: ${result.republish.join(', ')}`);
  return lines;
}

export async function runLobbyMediaAutoCli(argv, { log = line => console.log(line), error = line => console.error(line), ...deps } = {}) {
  let options;
  try { options = parseLobbyMediaAutoArguments(argv); } catch (cause) { error(`${cause.message}\n${LOBBY_MEDIA_AUTO_USAGE}`); return 2; }
  if (options.help) { log(LOBBY_MEDIA_AUTO_USAGE); return 0; }
  let result;
  try { result = await runLobbyMediaAuto(options, await lobbyMediaAutoCredentials(options, deps), deps); }
  catch (cause) { error(`lobby-media-auto: nekad (${typeof cause?.code === 'string' && CODE.test(cause.code) ? cause.code : 'lobby_media_auto_failed'}${cause?.status ? `, ${cause.status}` : ''})`); return 2; }
  for (const line of lobbyMediaAutoLines(result)) log(line);
  return result.rows.some(row => row.error) ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await runLobbyMediaAutoCli(process.argv.slice(2));
