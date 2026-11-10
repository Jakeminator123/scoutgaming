#!/usr/bin/env node
// Var ligger .env, och stämmer nycklarna? Läsande nyckelprov för Jakobs dator.
//
//   node tools/env-ping.mjs                  alla kända .env-platser som finns (tabellen ENV_LOCATIONS)
//   node tools/env-ping.mjs --env-file <fil> bara den filen (flaggan får upprepas)
//   node tools/env-ping.mjs --names          bara filer och namn mot registret, inga nätanrop
//   node tools/env-ping.mjs --json           maskinläsbart (tools/check-all.mjs läser det, policy env-ping)
//
// För varje nyckel med känd leverantör görs ETT ofarligt autentiserat läsanrop (identitet, lista
// med en rad eller saldo; aldrig skrivning, generering eller något som kostar), högst 10 s per anrop.
// Utskriften är NAMN, ok|fel|ej provad och en maskerad identitet: e-post bara som domän, övriga id
// som 6 tecken sha256. Databasroller, databasnamn, Neon-endpoints och Blob-lager är identiteter som
// redan står i tools/environments.json och visas därför i klartext, jämförda med vad manifestet säger.
// Inget värde, ingen leverantörstext och inget fel med indata skrivs någonsin ut, och ingenting skrivs
// till disk. Samma värde under flera namn eller i flera filer provas en gång.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const toolRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const TIMEOUT_MS = 10_000;
const MAX_ENV_FILE = 1024 * 1024;
const USAGE = 'Användning: node tools/env-ping.mjs [--env-file <fil>]... [--names] [--json]';

// Kända platser, relativt huvudcheckouten, med vem som läser dem. Samma tabell står i
// docs/operations/ENV-FILES.md; ändra båda tillsammans.
export const ENV_LOCATIONS = Object.freeze([
  { path: '.env.local', readers: 'lokala verktyg (render-deploy, merge-train, moving-budget-settle, tal-korare, tal-upload, robot-import, miljo-v6; check-environments och blob-mirror med --env-file) och Studios Runway-nyckel' },
  { path: '.env', readers: 'Director-inställningarna lokalt (packages/director/node/settings-reader.mjs via services/openclaw/lab/src/settings.mjs och apps/admin/lib/director-settings.mjs)' },
  { path: '.env.development.local', readers: 'utdrag från Vercel CLI (vercel env pull); ingen spårad kod läser filen' },
  { path: 'apps/admin/.env.local', readers: 'Next.js i apps/admin och Admins Director-inställningar lokalt (studio-server, openclaw-admin, idle-advice-server)' },
  { path: 'apps/studio/.env.local', readers: 'Next.js i apps/studio och Studios Runway-nyckel (apps/studio/lib/env.mjs)' },
  { path: 'apps/web/.env.local', readers: 'Next.js i apps/web' },
  { path: 'services/studio-worker/dealer-factory/.env', readers: 'Dealer Factorys talkommandon (dealer_factory/utils.py load_env_files)' },
  { path: 'services/studio-worker/.env', readers: 'Dealer Factory, föräldramappen (dealer_factory/utils.py load_env_files)' },
  { path: 'open-claw/lab/.env', readers: 'Directorns datamapp lokalt (packages/director/node/settings-reader.mjs)' },
]);

export const maskEmail = email => {
  const at = String(email ?? '').lastIndexOf('@');
  return at > 0 ? `*@${String(email).slice(at + 1).toLowerCase()}` : 'e-post okänd';
};
export const fingerprint = value => createHash('sha256').update(String(value)).digest('hex').slice(0, 6);
const idOf = value => value === undefined || value === null || value === '' ? null : `id:${fingerprint(value)}`;

export function parseEnvValues(text) {
  return new Map(Object.entries(parseEnv(String(text ?? ''))).filter(([name]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)));
}

function git(args, cwd) {
  try { return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim(); }
  catch { return null; }
}

// Huvudcheckouten (förälder till git:s gemensamma katalog) och, i en worktree, worktreens egen rot.
export function checkoutRoots(cwd = toolRoot) {
  const top = git(['rev-parse', '--show-toplevel'], cwd);
  const common = git(['rev-parse', '--path-format=absolute', '--git-common-dir'], cwd);
  const main = common ? dirname(resolve(common)) : resolve(top ?? cwd);
  return { main, worktree: top && resolve(top) !== main ? resolve(top) : null };
}

export function discoverEnvFiles({ main, worktree }, exists = existsSync) {
  const files = [];
  for (const location of ENV_LOCATIONS) {
    for (const base of [worktree, main].filter(Boolean)) {
      const path = resolve(base, location.path);
      if (exists(path) && !files.some(file => file.path === path)) files.push({ path, label: labelOf(path, main), readers: location.readers });
    }
  }
  return files;
}

const labelOf = (path, main) => {
  const rel = relative(main, path);
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel.replaceAll('\\', '/') : path;
};

function registryNames(registry) {
  const names = new Map();
  for (const [service, entry] of Object.entries(registry?.services ?? {})) {
    for (const category of ['required', 'firstBoot', 'conditional', 'managed', 'blocked']) {
      for (const name of entry[category] ?? []) names.set(name, [...(names.get(name) ?? []), service]);
    }
  }
  return names;
}

// ---- leverantörer -------------------------------------------------------------------------------

const outcome = (status, identity = '', detail = '') => ({ status, identity, detail });
const failure = (detail, identity = '') => outcome('fel', identity, detail);

async function request(fetchImpl, url, { method = 'GET', headers = {}, body } = {}) {
  let response;
  try {
    response = await fetchImpl(url, { method, headers, body, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    const reason = error?.name === 'TimeoutError' || error?.name === 'AbortError' ? `tidsgräns ${TIMEOUT_MS / 1000} s`
      : `nätfel${error?.cause?.code ? ` ${error.cause.code}` : ''}`;
    return { ok: false, status: null, reason, data: null, headers: new Headers() };
  }
  let data = null;
  try { data = await response.json(); } catch { data = null; }
  return { ok: response.ok, status: response.status, reason: `HTTP ${response.status}`, data, headers: response.headers };
}

const bearer = key => ({ Authorization: `Bearer ${key}`, Accept: 'application/json' });

// Ett anrop per leverantör. match får namnet och värdet; run får { key, name, fetchImpl, context }.
export const PROVIDERS = [
  { id: 'runpod', label: 'RunPod', match: name => /RUNPOD_API_KEY/.test(name),
    async run({ key, fetchImpl }) {
      const res = await request(fetchImpl, 'https://api.runpod.io/graphql', { method: 'POST',
        headers: { ...bearer(key), 'Content-Type': 'application/json' }, body: JSON.stringify({ query: 'query { myself { id email } }' }) });
      const me = res.data?.data?.myself;
      if (!res.ok || !me) return failure(res.ok ? 'svaret saknar konto' : res.reason);
      return outcome('ok', `${maskEmail(me.email)} ${idOf(me.id) ?? ''}`.trim());
    } },
  { id: 'render', label: 'Render', match: name => /^RENDER_API_KEY$/.test(name),
    async run({ key, fetchImpl }) {
      const res = await request(fetchImpl, 'https://api.render.com/v1/owners?limit=20', { headers: bearer(key) });
      if (!res.ok || !Array.isArray(res.data)) return failure(res.reason);
      const owners = res.data.map(row => row?.owner).filter(Boolean);
      const emails = [...new Set(owners.map(owner => owner.email).filter(Boolean).map(maskEmail))];
      return outcome('ok', `${owners.length} ägare${emails.length ? `, ${emails.join(' ')}` : ''}`);
    } },
  { id: 'vercel', label: 'Vercel', match: name => /^VERCEL_TOKEN(?:_[A-Z0-9_]+)?$/.test(name),
    async run({ key, fetchImpl }) {
      const res = await request(fetchImpl, 'https://api.vercel.com/v2/user', { headers: bearer(key) });
      if (!res.ok || !res.data?.user) return failure(res.reason);
      return outcome('ok', maskEmail(res.data.user.email));
    } },
  { id: 'vercel-oidc', label: 'Vercel OIDC (lokal)', match: name => /^VERCEL_OIDC_TOKEN$/.test(name),
    // Kortlivad token som vercel env pull skriver; bara utgångstiden läses ur tokenens nyttolast, inget anrop.
    async run({ key, now }) {
      let exp;
      try { exp = JSON.parse(Buffer.from(String(key).split('.')[1], 'base64url').toString('utf8')).exp; } catch { exp = undefined; }
      if (!Number.isFinite(exp)) return failure('ingen utgångstid i token');
      const date = new Date(exp * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
      return exp * 1000 > now() ? outcome('ok', `utgår ${date}`) : failure(`utgick ${date}`);
    } },
  { id: 'neon', label: 'Neon API', match: name => /^NEON_API_KEY$/.test(name),
    async run({ key, fetchImpl }) {
      const res = await request(fetchImpl, 'https://console.neon.tech/api/v2/users/me', { headers: bearer(key) });
      if (!res.ok || !res.data) return failure(res.reason);
      return outcome('ok', maskEmail(res.data.email));
    } },
  { id: 'postgres', label: 'Postgres', match: (name, value) => /^postgres(?:ql)?:\/\//i.test(String(value ?? '')),
    async run({ key, name, query, context }) { return postgresProbe({ url: key, name, query, manifest: context.manifest }); } },
  { id: 'blob', label: 'Vercel Blob', match: name => /BLOB_READ_WRITE_TOKEN/.test(name),
    // Samma anrop som @vercel/blob list({ limit: 1 }) och tools/check-environments.mjs gör.
    async run({ key, name, fetchImpl, context }) {
      const store = /^vercel_blob_rw_([A-Za-z0-9]+)_\S+$/.exec(String(key))?.[1];
      if (!store) return failure('inte en läs- och skrivtoken för Blob');
      const res = await request(fetchImpl, 'https://vercel.com/api/blob?limit=1', { headers: { ...bearer(key), 'x-api-version': '12', 'x-vercel-blob-store-id': store } });
      const known = context.manifest.stores.find(entry => entry.storeId.toLowerCase() === `store_${store}`.toLowerCase());
      const expected = context.manifest.stores.find(entry => entry.tokenVariable === name);
      const identity = `store_${store}${known ? ` (${known.store}, ${known.environment})` : ' (inte i tools/environments.json)'}`;
      if (!res.ok || !Array.isArray(res.data?.blobs)) return failure(res.reason, identity);
      const deviation = expected && expected.storeId.toLowerCase() !== `store_${store}`.toLowerCase()
        ? `väntat ${expected.storeId} (${expected.store}) enligt tools/environments.json` : '';
      return { ...outcome('ok', identity), deviation };
    } },
  { id: 'elevenlabs', label: 'ElevenLabs', match: name => /ELEVENLABS_API_KEY$/.test(name),
    async run({ key, fetchImpl }) {
      const res = await request(fetchImpl, 'https://api.elevenlabs.io/v1/user', { headers: { 'xi-api-key': key, Accept: 'application/json' } });
      // En nyckel med begränsade rättigheter autentiseras men nekas user_read.
      if (res.status === 401 && res.data?.detail?.status === 'missing_permissions') return outcome('ok', 'giltig, saknar rättigheten user_read');
      if (!res.ok || !res.data) return failure(res.reason);
      return outcome('ok', [idOf(res.data.user_id), res.data.subscription?.tier && `nivå ${res.data.subscription.tier}`].filter(Boolean).join(', '));
    } },
  { id: 'cartesia', label: 'Cartesia', match: name => /CARTESIA_API_KEY$/.test(name),
    async run({ key, fetchImpl }) {
      const res = await request(fetchImpl, 'https://api.cartesia.ai/voices?limit=1', { headers: { 'X-API-Key': key, 'Cartesia-Version': '2025-04-16', Accept: 'application/json' } });
      return res.ok ? outcome('ok', 'röstlistan läst') : failure(res.reason);
    } },
  { id: 'openai', label: 'OpenAI', match: (name, value, values) => /^OPENAI_API_KEY$/.test(name) || (/^OPENCLAW_MODEL_API_KEY$/.test(name) && !values.get('OPENCLAW_MODEL_BASE_URL')),
    async run({ key, fetchImpl }) {
      const res = await request(fetchImpl, 'https://api.openai.com/v1/models', { headers: bearer(key) });
      if (!res.ok) return failure(res.reason);
      return outcome('ok', [idOf(res.headers.get('openai-organization')) && `org ${idOf(res.headers.get('openai-organization'))}`, `${res.data?.data?.length ?? 0} modeller`].filter(Boolean).join(', '));
    } },
  { id: 'anthropic', label: 'Anthropic', match: name => /ANTHROPIC_API_KEY$/.test(name),
    async run({ key, fetchImpl }) {
      const res = await request(fetchImpl, 'https://api.anthropic.com/v1/models?limit=1', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', Accept: 'application/json' } });
      return res.ok ? outcome('ok', 'modellistan läst') : failure(res.reason);
    } },
  { id: 'gemini', label: 'Gemini', match: name => /(?:GEMINI|GOOGLE)_API_KEY$/.test(name),
    async run({ key, fetchImpl }) {
      const res = await request(fetchImpl, 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { headers: { 'x-goog-api-key': key, Accept: 'application/json' } });
      return res.ok ? outcome('ok', 'modellistan läst') : failure(res.reason);
    } },
  { id: 'runway', label: 'Runway', match: name => /^RUNWAY_API_KEY$/.test(name),
    async run({ key, fetchImpl }) {
      const res = await request(fetchImpl, 'https://api.dev.runwayml.com/v1/organization', { headers: { ...bearer(key), 'X-Runway-Version': '2024-11-06' } });
      if (!res.ok || !res.data) return failure(res.reason);
      return outcome('ok', Number.isFinite(res.data.creditBalance) ? `${res.data.creditBalance} krediter` : 'organisationen läst');
    } },
  { id: 'd-id', label: 'D-ID', match: name => /^DID_API_KEY$/.test(name),
    async run({ key, fetchImpl }) {
      const res = await request(fetchImpl, 'https://api.d-id.com/credits', { headers: { Authorization: `Basic ${key}`, Accept: 'application/json' } });
      if (!res.ok || !res.data) return failure(res.reason);
      return outcome('ok', Number.isFinite(res.data.remaining) ? `${res.data.remaining} krediter kvar` : 'kontot läst');
    } },
  { id: 'resend', label: 'Resend', match: name => /^RESEND_API_KEY$/.test(name),
    async run({ key, fetchImpl }) {
      const res = await request(fetchImpl, 'https://api.resend.com/domains', { headers: bearer(key) });
      if (res.status === 401 && res.data?.name === 'restricted_api_key') return outcome('ok', 'giltig, bara utskick');
      return res.ok ? outcome('ok', `${res.data?.data?.length ?? 0} domäner`) : failure(res.reason);
    } },
  { id: 'github', label: 'GitHub', match: name => /^(?:GITHUB_TOKEN|GH_TOKEN|GITHUB_PAT)$/.test(name),
    async run({ key, fetchImpl }) {
      const res = await request(fetchImpl, 'https://api.github.com/user', { headers: { ...bearer(key), 'User-Agent': 'env-ping', 'X-GitHub-Api-Version': '2022-11-28' } });
      return res.ok && res.data ? outcome('ok', `inloggning ${idOf(res.data.login)}`) : failure(res.reason);
    } },
  { id: 'ghcr', label: 'GHCR', match: name => /^(?:GHCR_[A-Z_]*TOKEN|CR_PAT)$/.test(name),
    async run({ key, fetchImpl }) {
      const res = await request(fetchImpl, 'https://api.github.com/user/packages?package_type=container&per_page=1', { headers: { ...bearer(key), 'User-Agent': 'env-ping', 'X-GitHub-Api-Version': '2022-11-28' } });
      return res.ok ? outcome('ok', 'paketlistan läst') : failure(res.reason);
    } },
  { id: 'origin', label: 'Adress (lokal)', match: name => /^MOVING_CALLBACK_ORIGIN$/.test(name),
    // Spelmotorns exakta origin; jämförs med tools/environments.json utan anrop.
    async run({ key, context }) {
      const hit = context.manifest.engines.find(engine => engine.url === String(key).replace(/\/$/, ''));
      return hit ? outcome('ok', `spelmotorn ${hit.name} (${hit.environment})`) : failure('ingen spelmotor i tools/environments.json har den adressen');
    } },
];

// Inloggningar provas inte: en inloggning skapar en session och är ingen läsning.
const LOGIN = /(?:_LOGIN_(?:UN|PW)|_(?:UN|PW)|_(?:USER|PASSWORD)|^Username|^Password)$/;

export function postgresExpectation(name, url, manifest) {
  const host = url.hostname;
  const endpoint = /^(ep-[a-z0-9-]+?)(?:-pooler)?\./.exec(host)?.[1] ?? null;
  const pooled = /-pooler\./.test(host);
  const environment = manifest.databases.find(entry => entry.endpoint === endpoint) ?? null;
  const role = /^SCOUTGAMING_MAIN_([A-Z]+)_URL$/.exec(name)?.[1]?.toLowerCase();
  const expected = role ? { database: 'scoutgaming_main', user: `scoutgaming_main_${role}`, pooled: role !== 'migrator' }
    : manifest.databases.find(entry => entry.variable === name) ? { database: manifest.databases.find(entry => entry.variable === name).database } : null;
  return { endpoint, pooled, environment, expected };
}

async function postgresProbe({ url, name, query, manifest }) {
  let parsed;
  try { parsed = new URL(url); } catch { return failure('ogiltig databasadress'); }
  const { endpoint, pooled, environment, expected } = postgresExpectation(name, parsed, manifest);
  let row;
  try { row = await query(url); }
  catch (error) {
    // SQLSTATE (28P01 fel lösenord, 3D000 databasen saknas) eller nätkoden; aldrig felets text.
    const code = /^[0-9A-Z]{5}$/.test(String(error?.code ?? '')) ? `SQLSTATE ${error.code}` : error?.code === 'pg_saknas' ? 'pg saknas i services/game'
      : error?.code === 'timeout' ? `tidsgräns ${TIMEOUT_MS / 1000} s` : `anslutningsfel${error?.code ? ` ${error.code}` : ''}`;
    return failure(code, endpoint ? `${endpoint}${pooled ? ' (pooler)' : ''}` : '');
  }
  const identity = `${row.current_user}@${row.current_database}, ${endpoint ?? 'okänd endpoint'}${pooled ? ' (pooler)' : ' (direkt)'}${environment ? `, ${environment.environment}` : ''}`;
  const deviations = [];
  if (expected?.user && row.current_user !== expected.user) deviations.push(`roll ${row.current_user}, väntat ${expected.user}`);
  if (expected?.database && row.current_database !== expected.database) deviations.push(`databas ${row.current_database}, väntat ${expected.database}`);
  if (expected?.pooled !== undefined && expected.pooled !== pooled) deviations.push(expected.pooled ? 'direkt värd, väntat pooler' : 'pooler, väntat direkt värd');
  if (expected && !environment) deviations.push('endpointen finns inte i tools/environments.json');
  return { ...outcome('ok', identity), deviation: deviations.join('; ') };
}

// pg ur spelmotorns låsta beroenden; en läsande fråga med TLS och 10 s tidsgräns.
export function defaultQuery(root = toolRoot) {
  return async url => {
    let pg;
    try { pg = createRequire(resolve(root, 'services/game/package.json'))('pg'); }
    catch { throw Object.assign(new Error('pg'), { code: 'pg_saknas' }); }
    const parsed = new URL(url);
    for (const parameter of ['sslmode', 'channel_binding', 'sslrootcert']) parsed.searchParams.delete(parameter);
    const client = new pg.Client({ connectionString: parsed.href, ssl: { rejectUnauthorized: true, servername: parsed.hostname },
      connectionTimeoutMillis: TIMEOUT_MS, query_timeout: TIMEOUT_MS, statement_timeout: TIMEOUT_MS, application_name: 'env-ping' });
    client.on('error', () => {});
    let timer;
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'timeout' })), TIMEOUT_MS + 1000); });
    try {
      return await Promise.race([(async () => {
        await client.connect();
        return (await client.query('SELECT current_user, current_database()')).rows[0];
      })(), timeout]);
    } finally {
      clearTimeout(timer);
      client.end().catch(() => {});
    }
  };
}

// Lager utanför miljömanifestet som ett verktyg använder: det privata lagret som tools/blob-mirror.mjs
// speglar (docs/storage/BLOB-NEON.md, spegling av ett lager).
const EXTRA_STORES = Object.freeze([
  { storeId: 'store_AqwvebTbBHarOjvG', store: 'croupier-media-private', tokenVariable: 'BLOB_READ_WRITE_TOKEN_CROUPIER_MEDIA_PRIVATE', environment: 'spegling' },
]);

export function loadManifest(root = toolRoot, read = path => readFileSync(path, 'utf8')) {
  let manifest;
  try { manifest = JSON.parse(read(resolve(root, 'tools/environments.json'))); } catch { manifest = { environments: [] }; }
  const environments = manifest.environments ?? [];
  return {
    stores: [...environments.filter(env => env.blob?.storeId).map(env => ({ storeId: env.blob.storeId, store: env.blob.store, tokenVariable: env.blob.tokenVariable, environment: env.label })),
      ...EXTRA_STORES],
    databases: environments.filter(env => env.neon?.endpoint).map(env => ({ endpoint: env.neon.endpoint, database: env.neon.database, variable: env.neon.databaseUrlVariable, environment: env.label })),
    engines: environments.flatMap(env => Object.values(env.render ?? {}).filter(service => service?.url).map(service => ({ url: service.url.replace(/\/$/, ''), name: service.name, environment: env.label }))),
  };
}

// ---- körning ------------------------------------------------------------------------------------

export async function runEnvPing({ files, registry, manifest, fetchImpl = fetch, query = defaultQuery(), names = false, now = Date.now } = {}) {
  const known = registryNames(registry);
  const inventory = [], results = [], warnings = [];
  const seen = new Map(); // värdets sha256 → första resultatet; värdet självt behålls inte
  const pending = [];
  for (const file of files) {
    let values;
    try {
      if (statSync(file.path).size > MAX_ENV_FILE) throw Error('för stor');
      values = parseEnvValues(readFileSync(file.path, 'utf8'));
    } catch {
      warnings.push({ file: null, line: null, category: 'env-file', detail: `${file.label}: kunde inte läsas` });
      continue;
    }
    const fileNames = [...values.keys()].sort();
    const unregistered = fileNames.filter(name => !known.has(name));
    inventory.push({ file: file.label, readers: file.readers ?? null, names: fileNames, unregistered });
    for (const name of unregistered) warnings.push({ file: null, line: null, category: 'registry', detail: `${name} i ${file.label} finns inte i docs/environment-variables.json` });
    if (names) continue;
    for (const name of fileNames) {
      const value = values.get(name);
      const base = { name, file: file.label };
      if (!String(value ?? '').trim()) { results.push({ ...base, provider: null, status: 'ej provad', identity: '', detail: 'tomt värde' }); continue; }
      const provider = PROVIDERS.find(entry => entry.match(name, value, values));
      if (!provider) {
        results.push({ ...base, provider: null, status: 'ej provad', identity: '', detail: LOGIN.test(name) ? 'inloggning, provas inte' : 'ingen känd leverantör' });
        continue;
      }
      // Databasadresser jämförs mot sitt eget namn och provas därför per namn.
      const digest = createHash('sha256').update(`${provider.id}\0${provider.id === 'postgres' ? name : ''}\0${value}`).digest('hex');
      const result = { ...base, provider: provider.label, status: 'ej provad', identity: '', detail: '' };
      results.push(result);
      if (seen.has(digest)) {
        const first = seen.get(digest);
        pending.push(first.promise.then(() => Object.assign(result, { status: first.result.status, identity: first.result.identity, detail: `samma värde som ${first.result.name} i ${first.result.file}`, deviation: first.result.deviation })));
        continue;
      }
      const promise = Promise.resolve()
        .then(() => provider.run({ key: value, name, fetchImpl, query, now, context: { manifest } }))
        .catch(() => failure('provet avbröts'))
        .then(found => Object.assign(result, { status: found.status, identity: found.identity, detail: found.detail ?? '', deviation: found.deviation ?? '' }));
      seen.set(digest, { promise, result });
      pending.push(promise);
    }
  }
  await Promise.all(pending);
  for (const result of results) {
    if (!result.deviation) delete result.deviation;
    if (result.status === 'fel') warnings.push({ file: null, line: null, category: 'fel', detail: `${result.name} (${result.file}): ${result.provider} svarade fel${result.detail ? `: ${result.detail}` : ''}` });
    if (result.deviation) warnings.push({ file: null, line: null, category: 'avvikelse', detail: `${result.name} (${result.file}): ${result.deviation}` });
  }
  return { schemaVersion: 1, files: inventory, results, warnings };
}

export function renderText(report, names = false) {
  const lines = [];
  for (const file of report.files) {
    lines.push(`${file.file}: ${file.names.length} namn${file.readers ? ` (läses av: ${file.readers})` : ''}`);
    if (names) lines.push(`  ${file.names.join(' ')}`);
    if (file.unregistered.length) lines.push(`  inte i registret: ${file.unregistered.join(' ')}`);
  }
  if (!report.files.length) lines.push('Ingen .env-fil hittades.');
  if (!names) {
    const width = Math.max(4, ...report.results.map(result => result.name.length));
    let file = null;
    for (const result of report.results) {
      if (result.file !== file) { file = result.file; lines.push('', `== ${file}`); }
      const note = [result.identity, result.detail && `(${result.detail})`, result.deviation && `AVVIKELSE: ${result.deviation}`].filter(Boolean).join('  ');
      lines.push(`${result.name.padEnd(width)}  ${result.status.padEnd(9)}  ${note}`.trimEnd());
    }
    const count = status => report.results.filter(result => result.status === status).length;
    lines.push('', `${count('ok')} ok, ${count('fel')} fel, ${count('ej provad')} ej provade, ${report.results.filter(result => result.deviation).length} avvikelser. Inga värden skrevs ut.`);
  }
  return lines.join('\n');
}

export function parseArgs(args) {
  const options = { envFiles: [], json: false, names: false };
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--json') options.json = true;
    else if (args[i] === '--names') options.names = true;
    else if (args[i] === '--env-file' && args[i + 1] && !args[i + 1].startsWith('--')) options.envFiles.push(args[++i]);
    else throw Object.assign(new Error(USAGE), { usage: true });
  }
  return options;
}

async function main(args) {
  let options;
  try { options = parseArgs(args); } catch (error) { console.error(error.message); process.exitCode = 2; return; }
  const roots = checkoutRoots(process.cwd());
  const files = options.envFiles.length
    ? options.envFiles.map(path => ({ path: resolve(path), label: labelOf(resolve(path), roots.main), readers: null }))
    : discoverEnvFiles(roots);
  let registry = {};
  try { registry = JSON.parse(readFileSync(resolve(toolRoot, 'docs/environment-variables.json'), 'utf8')); } catch { /* utan register blir alla namn oregistrerade */ }
  const report = await runEnvPing({ files, registry, manifest: loadManifest(), names: options.names });
  console.log(options.json ? JSON.stringify(report, null, 2) : renderText(report, options.names));
  process.exitCode = report.results.some(result => result.status === 'fel') ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch(() => { console.error('env-ping avbröts.'); process.exitCode = 2; });
}
