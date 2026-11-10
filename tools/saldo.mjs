#!/usr/bin/env node
// Balance and accounts: which account each key belongs to, the balance or quota in the provider's own unit, the
// spending rate where it can be read, and what we use the account for (a fixed text per key name).
//
//   node tools/saldo.mjs [--json] [--env-file <file>]...
//
// Read-only: GET requests, RunPod's GraphQL query and Runway's usage query (both POST, both only read). Nothing that
// writes, generates or costs. Keys come from the process environment and the .env files tools/env-ping.mjs knows
// (this checkout, then the main checkout); with --env-file only from those files. Which name belongs to which provider
// is env-ping's PROVIDERS list. The same value under several names or in several files is read once.
// Nothing secret is printed: no keys, no full e-mail addresses (ja***@gm***.com), ids cut to 8 characters.
// Exit code 0 = every key found could be read, 2 = at least one could not (OLÄST), or bad arguments.
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROVIDERS, checkoutRoots, discoverEnvFiles, loadManifest, parseEnvValues } from './env-ping.mjs';

export const TIMEOUT_MS = 15_000;
const MAX_ENV_FILE = 1024 * 1024;
const DAY_MS = 86_400_000;
const USAGE = 'Användning: node tools/saldo.mjs [--json] [--env-file <fil>]...';

// Low-balance thresholds (Jakob, 2026-11-10): RunPod on the account that carries production, ElevenLabs' quota.
export const RUNPOD_LOW_USD = 10;
export const ELEVENLABS_LOW_SHARE = 0.1;

// Providers this tool reads, in print order. env-ping's other providers (database URLs, OIDC, GitHub, Resend,
// the callback origin) have no account with a balance or plan to read.
export const ORDER = Object.freeze(['runpod', 'elevenlabs', 'openai', 'anthropic', 'gemini', 'cartesia', 'runway', 'd-id', 'vercel', 'render', 'neon', 'blob']);
const LABELS = Object.fromEntries(PROVIDERS.map(provider => [provider.id, provider.label]));

// What each key is used for. production marks the RunPod account whose low balance stops the moving speech.
export const KEY_USES = Object.freeze({
  RUNPOD_API_KEY_JAKOB_PRIVAT: { use: 'Jakobs konto: bär produktionens rörliga tal (workerns endpoints)', production: true },
  RUNPOD_API_KEY: { use: 'Kevins konto: äldre endpoints, inte produktionen' },
  ELEVENLABS_API_KEY: { use: 'Dealerrösterna (Maud, Vera); samma nyckel ligger på Render croupier-v3 och scoutgaming-studio-worker' },
  OPENAI_API_KEY: { use: 'Admin: AI-bakgrunder och dealerimport när OPENCLAW_MODEL_API_KEY saknas; Dealer Factorys talkommandon' },
  OPENCLAW_MODEL_API_KEY: { use: 'Directorns och Gatewayns språkmodell; Admins AI-bakgrunder och dealerimport' },
  CARTESIA_API_KEY: { use: 'Cartesia-tal i motorn och Admin' },
  RUNWAY_API_KEY: { use: 'Runway-generering i Studio och Studio-workern' },
  DID_API_KEY: { use: 'D-ID; ingen spårad kod läser nyckeln' },
  RENDER_API_KEY: { use: 'Agenternas läsning och deploy av Render (render-deploy, tal-status, tal-logg)' },
  VERCEL_TOKEN_SCOUTGAMING: { use: 'Läsning av Vercels projekt (check-environments, tal-status)' },
  VERCEL_TOKEN: { use: 'Vercel CLI:s token; läsning av Vercels projekt' },
  NEON_API_KEY: { use: 'Neons API (neon-snapshot, env-ping)' },
  BLOB_READ_WRITE_TOKEN: { use: 'Produktionens medielager' },
  PREVIEW_BLOB_READ_WRITE_TOKEN: { use: 'Previews medielager' },
  BLOB_READ_WRITE_TOKEN_CROUPIER_MEDIA_PRIVATE: { use: 'Det gamla privata lagret, speglas med blob-mirror' },
});

// ---- Small helpers --------------------------------------------------------------------------------------------------

const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const clean = (value, max = 40) => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const num = value => typeof value === 'number' ? (Number.isFinite(value) ? value : null)
  : typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
const join = parts => parts.filter(Boolean).join(', ');
const day = ms => (num(ms) === null ? null : new Date(ms).toISOString().slice(0, 10));
const round = (value, decimals) => (value === null ? null : Number(value.toFixed(decimals)));

/** Masked e-mail: the first two characters of the name and the domain, then the top-level domain (ja***@gm***.com). */
export function maskEmail(email) {
  const text = clean(email, 200).toLowerCase();
  const at = text.lastIndexOf('@');
  if (at <= 0 || at === text.length - 1) return null;
  const name = text.slice(0, at), domain = text.slice(at + 1);
  const dot = domain.lastIndexOf('.');
  const host = dot > 0 ? domain.slice(0, dot) : domain, tld = dot > 0 ? domain.slice(dot) : '';
  const keep = part => part.slice(0, Math.min(2, Math.max(1, part.length - 1)));
  return `${keep(name)}***@${keep(host)}***${tld}`;
}

/** An id cut to 8 characters; a short type prefix (user_, store_, org-) is kept in front so the kind stays readable. */
export function shortId(id) {
  const text = clean(id, 200);
  if (!text) return null;
  const prefixed = /^([A-Za-z]{2,8}[-_])(.+)$/.exec(text);
  return prefixed ? `${prefixed[1]}${prefixed[2].slice(0, 8)}` : text.slice(0, 8);
}

/** A number in Swedish form: space between thousands, decimal comma. */
export function fmt(value, decimals = 0) {
  const n = num(value);
  if (n === null) return '?';
  const fixed = Math.abs(n).toFixed(decimals);
  const [whole, fraction] = fixed.split('.');
  const sign = n < 0 && Number(fixed) !== 0 ? '-' : '';
  return `${sign}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}${fraction ? `,${fraction}` : ''}`;
}
const lasts = days => {
  if (days >= 1) return `cirka ${fmt(days, days < 10 ? 1 : 0)} dagar`;
  const hours = Math.max(1, Math.round(days * 24));
  return `cirka ${fmt(hours)} ${hours === 1 ? 'timme' : 'timmar'}`;
};
const percent = share => `${fmt(share * 100, share < 0.1 ? 1 : 0)} %`;

// ---- The report (pure) ----------------------------------------------------------------------------------------------

const noBalance = name => `inget saldo går att läsa: ${name} har inget saldo-API för vanliga nycklar`;

// One describer per provider: the read data → what is printed. Every value passes clean/mask/shortId.
const DESCRIBE = {
  runpod(d, entry) {
    const balance = num(d.balance), spend = num(d.spendPerHr);
    const endpoints = Array.isArray(d.endpoints) ? d.endpoints : null;
    const always = endpoints ? endpoints.filter(e => (num(e?.min) ?? 0) > 0) : null;
    return {
      account: join([maskEmail(d.email) ?? 'e-post okänd', d.id && `id ${shortId(d.id)}`]),
      balanceLabel: 'Saldo', balance: balance === null ? 'okänt' : `${fmt(balance, 2)} USD`,
      rate: spend === null ? 'kostnaden per timme kunde inte läsas'
        : `${fmt(spend, 3)} USD per timme just nu${spend > 0 && balance !== null ? `; saldot räcker ${lasts(balance / spend / 24)} i den takten` : ''}`,
      notes: [endpoints
        ? `Endpoints: ${fmt(endpoints.length)}, varav ${fmt(always.length)} med workersMin över 0${always.length ? ` (kostar hela tiden: ${always.map(e => clean(e.name, 40) || '?').join(', ')})` : ''}`
        : `Endpoints: kunde inte läsas${d.endpointsError ? ` (${clean(d.endpointsError, 60)})` : ''}`],
      partial: endpoints ? [] : ['endpoints kunde inte läsas'],
      // Below the threshold, or emptied within a day at the current cost: both stop the production speech soon.
      low: !entry.production || balance === null ? null
        : balance < RUNPOD_LOW_USD ? `saldot ${fmt(balance, 2)} USD är under ${RUNPOD_LOW_USD} USD på kontot som bär produktionen`
          : spend > 0 && balance / spend < 24 ? `saldot ${fmt(balance, 2)} USD räcker ${lasts(balance / spend / 24)} med nuvarande kostnad ${fmt(spend, 3)} USD per timme på kontot som bär produktionen`
            : null,
      facts: { balanceUsd: round(balance, 2), spendPerHourUsd: spend, endpoints: endpoints?.length ?? null, alwaysOnEndpoints: always?.length ?? null },
    };
  },
  elevenlabs(d) {
    if (d.restricted) {
      // The key works but may not read the user: the quota is unread, the account's own voices still identify it.
      const voices = Array.isArray(d.voices) ? [...new Set(d.voices.map(v => clean(v, 30)).filter(Boolean))] : null;
      const reason = 'nyckeln saknar rättigheten user_read';
      return {
        account: voices === null ? 'kontot går inte att läsa' : voices.length ? `egna röster: ${voices.slice(0, 8).join(', ')}${voices.length > 8 ? ` och ${voices.length - 8} till` : ''}` : 'inga egna röster',
        balanceLabel: 'Kvot', balance: `går inte att läsa: ${reason}`, rate: `går inte att läsa: ${reason}`, notes: [], partial: [], unread: reason,
        facts: { voices: voices?.length ?? null },
      };
    }
    const used = num(d.used), limit = num(d.limit), perWeek = num(d.usage7d), resetSeconds = num(d.resetUnix);
    const left = used !== null && limit !== null ? Math.max(0, limit - used) : null;
    const share = left !== null && limit > 0 ? left / limit : null;
    const perDay = perWeek === null ? null : perWeek / 7;
    const voices = Array.isArray(d.voices) ? [...new Set(d.voices.map(v => clean(v, 30)).filter(Boolean))] : null;
    const reset = resetSeconds === null ? null : day(resetSeconds * 1000);
    return {
      account: join([d.userId ? `id ${shortId(d.userId)}` : 'id okänt', d.tier && `nivå ${clean(d.tier, 30)}`,
        voices && (voices.length ? `egna röster: ${voices.slice(0, 8).join(', ')}${voices.length > 8 ? ` och ${voices.length - 8} till` : ''}` : 'inga egna röster')]),
      balanceLabel: 'Kvot', balance: left === null ? 'okänd'
        : `${fmt(left)} av ${fmt(limit)} tecken kvar (${share === null ? '?' : percent(share)}), ${fmt(used)} använda${reset ? `; nollställs ${reset}` : ''}`,
      rate: perDay === null ? 'förbrukningen kunde inte läsas'
        : `${fmt(perDay)} tecken per dag senaste 7 dagarna${perDay > 0 && left !== null ? `; kvoten räcker ${lasts(left / perDay)} i den takten` : ''}`,
      notes: [voices === null && 'Rösterna kunde inte läsas.', d.status && d.status !== 'active' && `Prenumerationen är ${clean(d.status, 30)}.`].filter(Boolean),
      partial: [voices === null && 'rösterna kunde inte läsas', perDay === null && 'förbrukningen kunde inte läsas'].filter(Boolean),
      low: share !== null && share < ELEVENLABS_LOW_SHARE ? `${percent(share)} av kvoten kvar (${fmt(left)} tecken), under ${Math.round(ELEVENLABS_LOW_SHARE * 100)} %` : null,
      facts: { characterLimit: limit, charactersUsed: used, charactersLeft: left, resetDate: reset, charactersPerDay: perDay === null ? null : Math.round(perDay), voices: voices?.length ?? null },
    };
  },
  openai(d) {
    const organization = d.organization ? `organisation ${shortId(d.organization)}` : 'organisationen okänd';
    const costs = num(d.costs7dUsd);
    return {
      account: join([organization, d.project && `projekt ${shortId(d.project)}`, d.admin ? 'admin-nyckel' : `nyckeln fungerar (${fmt(d.models)} modeller)`]),
      balanceLabel: 'Saldo', balance: noBalance('OpenAI'),
      rate: !d.admin ? 'går inte att läsa med en vanlig nyckel (kostnaden kräver en admin-nyckel)'
        : costs === null ? `går inte att läsa med den här nyckeln${d.costsError ? ` (${clean(d.costsError, 30)})` : ''}`
          : `${fmt(costs / 7, 2)} USD per dag senaste 7 dagarna (${fmt(costs, 2)} USD totalt)`,
      notes: [], partial: [],
      facts: { admin: Boolean(d.admin), costs7dUsd: costs === null ? null : round(costs, 2) },
    };
  },
  anthropic: () => listedOnly('Anthropic', 'modellistan'),
  gemini: () => listedOnly('Gemini', 'modellistan'),
  cartesia: () => listedOnly('Cartesia', 'röstlistan'),
  runway(d) {
    const credits = num(d.creditBalance), max = num(d.maxMonthlyCreditSpend), week = num(d.usage7dCredits);
    const perDay = week === null ? null : week / 7;
    return {
      account: 'organisationen läst (Runway visar inget kontonamn i API:t)',
      balanceLabel: 'Saldo', balance: credits === null ? 'okänt' : `${fmt(credits)} krediter (${fmt(credits / 100, 2)} USD)`,
      rate: perDay === null ? 'förbrukningen kunde inte läsas'
        : `${fmt(perDay)} krediter per dag senaste 7 dagarna${perDay > 0 && credits !== null ? `; saldot räcker ${lasts(credits / perDay)} i den takten` : ''}`,
      notes: max === null ? [] : [`Nivåns tak: ${fmt(max)} krediter per månad.`],
      partial: perDay === null ? ['förbrukningen kunde inte läsas'] : [],
      facts: { credits, creditsUsd: credits === null ? null : round(credits / 100, 2), creditsPerDay: perDay === null ? null : Math.round(perDay), maxMonthlyCredits: max },
    };
  },
  'd-id'(d) {
    const remaining = num(d.remaining), total = num(d.total), expires = day(num(d.expiresAtMs));
    return {
      account: d.ownerId ? `ägare ${shortId(d.ownerId)}` : 'kontot läst',
      balanceLabel: 'Saldo', balance: remaining === null ? 'okänt' : `${fmt(remaining)}${total === null ? '' : ` av ${fmt(total)}`} krediter kvar${expires ? `; gäller till ${expires}` : ''}`,
      rate: 'förbrukningen går inte att läsa', notes: [], partial: [],
      facts: { credits: remaining, totalCredits: total, expires },
    };
  },
  vercel(d) {
    const teams = Array.isArray(d.teams) ? d.teams : null;
    return {
      account: join([maskEmail(d.email) ?? 'e-post okänd', d.plan && `plan ${clean(d.plan, 20)}`]),
      notes: [teams === null ? 'Team: kunde inte läsas.' : `Team: ${teams.length ? teams.map(t => `${clean(t.name, 40)}${t.plan ? ` (${clean(t.plan, 20)})` : ''}`).join(', ') : 'inga'}.`],
      partial: teams === null ? ['teamen kunde inte läsas'] : [],
      facts: { teams: teams?.length ?? null },
    };
  },
  render(d) {
    const owners = Array.isArray(d.owners) ? d.owners : [];
    return {
      account: owners.length ? owners.map(o => (o.type === 'team' ? `arbetsyta ${clean(o.name, 40) || '?'}` : `användare ${maskEmail(o.email) ?? '?'}`)).join(', ') : 'inga ägare',
      notes: ['Planen går inte att läsa i Renders API.'], partial: [],
      facts: { owners: owners.length },
    };
  },
  neon(d) {
    const organizations = Array.isArray(d.organizations) ? d.organizations : null;
    const projects = Array.isArray(d.projects) ? d.projects : null;
    return {
      account: join([d.email ? maskEmail(d.email) ?? 'e-post okänd' : 'organisationsnyckel', d.plan && `plan ${clean(d.plan, 20)}`]),
      notes: [organizations && `Organisationer: ${organizations.length ? organizations.map(o => `${clean(o.name, 40)}${o.plan ? ` (${clean(o.plan, 20)})` : ''}`).join(', ') : 'inga'}.`,
        projects && `Projekt: ${projects.length ? projects.map(p => clean(p, 40)).join(', ') : 'inga'}.`].filter(Boolean),
      partial: [], facts: { organizations: organizations?.length ?? null, projects: projects?.length ?? null },
    };
  },
  blob(d) {
    return {
      account: `lager ${shortId(d.storeId) ?? '?'} (${d.store ? `${clean(d.store, 40)}${d.environment ? `, ${clean(d.environment, 20)}` : ''}` : 'inte i tools/environments.json'})`,
      notes: [], partial: [], facts: { store: d.store ? clean(d.store, 40) : null },
    };
  },
};
function listedOnly(name, list) {
  return { account: `nyckeln fungerar (${list} läst); kontots identitet går inte att läsa`, balanceLabel: 'Saldo', balance: noBalance(name),
    rate: 'går inte att läsa', notes: [], partial: [], facts: {} };
}

/**
 * The report from already read data. Each entry is { providerId, names, sources, use, production } plus
 * data (the reader's result) or error ('<why>'). fileErrors are env files that could not be read.
 */
export function buildSaldo(entries, { generatedAt = null, fileErrors = [] } = {}) {
  const accounts = [], warnings = [], unreadable = [];
  const position = entry => ORDER.indexOf(entry.providerId);
  const sorted = [...entries].sort((a, b) => position(a) - position(b) || String(a.names?.[0]).localeCompare(String(b.names?.[0])));
  for (const entry of sorted) {
    const base = { providerId: entry.providerId, provider: LABELS[entry.providerId] ?? entry.providerId, names: [...(entry.names ?? [])], sources: [...(entry.sources ?? [])], use: entry.use ?? null };
    const where = `${base.provider} (${base.names.join(', ')})`;
    const describe = DESCRIBE[entry.providerId];
    if (!describe || entry.error || !plain(entry.data)) {
      const reason = clean(entry.error ?? (describe ? 'inte läst' : 'okänd leverantör'), 80);
      accounts.push({ ...base, status: 'OLÄST', reason, account: null, balanceLabel: null, balance: null, rate: null, notes: [], facts: {} });
      unreadable.push({ source: where, reason });
      warnings.push({ file: null, line: null, category: 'oläst', detail: `${where}: ${reason}` });
      continue;
    }
    const d = describe(entry.data, entry);
    // unread: the account answered but its balance or quota cannot be read with this key; still OLÄST.
    const reason = d.unread ? clean(d.unread, 80) : null;
    accounts.push({ ...base, status: reason ? 'OLÄST' : 'OK', reason, account: d.account, balanceLabel: d.balance === undefined ? null : d.balanceLabel,
      balance: d.balance ?? null, rate: d.rate ?? null, notes: d.notes ?? [], facts: d.facts ?? {} });
    if (reason) {
      unreadable.push({ source: where, reason });
      warnings.push({ file: null, line: null, category: 'oläst', detail: `${where}: ${reason}` });
    }
    if (d.low) warnings.push({ file: null, line: null, category: 'lågt saldo', detail: `${where}: ${d.low}` });
    for (const part of d.partial ?? []) warnings.push({ file: null, line: null, category: 'delvis oläst', detail: `${where}: ${part}` });
  }
  for (const file of fileErrors) {
    unreadable.push({ source: clean(file.source, 200), reason: clean(file.reason, 80) });
    warnings.push({ file: null, line: null, category: 'oläst', detail: `${clean(file.source, 200)}: ${clean(file.reason, 80)}` });
  }
  return {
    schemaVersion: 1, generatedAt, accounts, warnings, unreadable,
    summary: { read: accounts.filter(a => a.status === 'OK').length, unread: unreadable.length, low: warnings.filter(w => w.category === 'lågt saldo').length },
    exitCode: unreadable.length ? 2 : 0,
  };
}

// ---- Output ---------------------------------------------------------------------------------------------------------

export function renderText(report) {
  const lines = [`Saldo och konton${report.generatedAt ? ` (${report.generatedAt.slice(0, 16).replace('T', ' ')} UTC)` : ''}`];
  for (const a of report.accounts) {
    lines.push('', `${a.provider}: ${a.names.join(', ')}${a.sources.length ? ` (${a.sources.join(', ')})` : ''}${a.status === 'OLÄST' ? '  OLÄST' : ''}`);
    if (a.use) lines.push(`  Används till: ${a.use}`);
    if (a.status === 'OLÄST') lines.push(`  OLÄST: ${a.reason}`);
    if (a.account === null) continue;
    lines.push(`  Konto: ${a.account}`);
    if (a.balance !== null) lines.push(`  ${a.balanceLabel ?? 'Saldo'}: ${a.balance}`);
    if (a.rate !== null) lines.push(`  Förbrukning: ${a.rate}`);
    for (const note of a.notes) lines.push(`  ${note}`);
  }
  if (!report.accounts.length) lines.push('', 'Ingen nyckel med ett konto att läsa hittades.');
  const alerts = report.warnings.filter(w => w.category === 'lågt saldo');
  if (alerts.length) lines.push('', 'Varningar', ...alerts.map(w => `  LÅGT SALDO ${w.detail}`));
  const s = report.summary;
  lines.push('', `Sammanfattning: ${fmt(s.read)} konton lästa, ${fmt(s.unread)} OLÄST, ${fmt(s.low)} med lågt saldo. Inga nycklar skrevs ut.`);
  if (report.unreadable.length) lines.push(`Kunde inte läsas: ${report.unreadable.map(u => `${u.source} (${u.reason})`).join('; ')}.`);
  return lines.join('\n');
}

// ---- Readers (thin, with injectable fetch) --------------------------------------------------------------------------

export class ReadError extends Error { constructor(reason) { super(reason); this.name = 'ReadError'; } }

// The error carries only a status or a timeout, never the URL, a header or the response text.
async function getJson(fetchImpl, url, { method = 'GET', headers = {}, body } = {}) {
  let response;
  try { response = await fetchImpl(url, { method, headers: { Accept: 'application/json', ...headers }, body, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) }); }
  catch (error) { throw new ReadError(error?.name === 'TimeoutError' || error?.name === 'AbortError' ? `tidsgräns ${TIMEOUT_MS / 1000} s` : 'nätfel'); }
  let data = null;
  try { data = await response.json(); } catch { data = null; }
  return { status: response.status, ok: response.ok, data, headers: response.headers };
}
const bearer = key => ({ Authorization: `Bearer ${key}` });
const optional = async work => { try { return await work(); } catch { return null; } };
const httpError = res => new ReadError(`HTTP ${res.status}`);

const RUNPOD_GRAPHQL = 'https://api.runpod.io/graphql';
const runpodQuery = (fetchImpl, key, query) => getJson(fetchImpl, RUNPOD_GRAPHQL, { method: 'POST', headers: { ...bearer(key), 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });

/** RunPod's serverless endpoints (REST v2, as tools/tal-status.mjs and tools/image-inventory.mjs): name and minimum workers. */
export async function readRunpodEndpoints({ key, fetchImpl }) {
  const endpoints = [];
  let cursor = null;
  for (let page = 0; page < 20; page++) {
    const res = await getJson(fetchImpl, `https://api.runpod.io/v2/serverless${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, { headers: bearer(key) });
    if (!res.ok || !Array.isArray(res.data?.endpoints)) throw httpError(res);
    for (const e of res.data.endpoints) if (plain(e)) endpoints.push({ name: clean(e.name, 40), min: num(e.workers?.min ?? e.workersMin) });
    if (!res.data.pagination?.hasNextPage) return endpoints;
    if (!res.data.pagination.nextCursor || res.data.pagination.nextCursor === cursor) throw new ReadError('sidindelningen kunde inte följas');
    cursor = res.data.pagination.nextCursor;
  }
  throw new ReadError('för många sidor');
}

export async function readRunpod({ key, fetchImpl }) {
  const me = await runpodQuery(fetchImpl, key, 'query { myself { id email clientBalance } }');
  const myself = me.data?.data?.myself;
  if (!me.ok || !plain(myself)) throw new ReadError(me.ok ? 'svaret saknar konto' : `HTTP ${me.status}`);
  // Asked on its own: a field the schema lacks fails the whole GraphQL query, and the balance must not depend on it.
  const spend = await optional(() => runpodQuery(fetchImpl, key, 'query { myself { currentSpendPerHr } }'));
  let endpoints = null, endpointsError = null;
  try { endpoints = await readRunpodEndpoints({ key, fetchImpl }); }
  catch (error) { endpointsError = error instanceof ReadError ? error.message : 'läsningen avbröts'; }
  return { email: myself.email, id: myself.id, balance: num(myself.clientBalance), spendPerHr: spend?.ok ? num(spend.data?.data?.myself?.currentSpendPerHr) : null, endpoints, endpointsError };
}

export async function readElevenLabs({ key, fetchImpl, now }) {
  const headers = { 'xi-api-key': key };
  const user = await getJson(fetchImpl, 'https://api.elevenlabs.io/v1/user', { headers });
  const readVoices = async () => {
    const res = await optional(() => getJson(fetchImpl, 'https://api.elevenlabs.io/v1/voices', { headers }));
    return res?.ok && Array.isArray(res.data?.voices)
      ? res.data.voices.filter(v => plain(v) && v.category !== 'premade').map(v => clean(v.name, 30)).filter(Boolean).sort((a, b) => a.localeCompare(b, 'sv')) : null;
  };
  // A restricted key authenticates but is refused user_read: the own voices are then the only identity.
  if (user.status === 401 && user.data?.detail?.status === 'missing_permissions') return { restricted: true, voices: await readVoices() };
  if (!user.ok || !plain(user.data)) throw httpError(user);
  const subscription = plain(user.data.subscription) ? user.data.subscription : {};
  const voices = await readVoices();
  const end = now(), start = end - 7 * DAY_MS;
  const usage = await optional(() => getJson(fetchImpl, `https://api.elevenlabs.io/v1/usage/character-stats?start_unix=${start}&end_unix=${end}`, { headers }));
  const series = usage?.ok ? usage.data?.usage?.All : null;
  return { userId: user.data.user_id, tier: subscription.tier, status: subscription.status, used: num(subscription.character_count), limit: num(subscription.character_limit),
    resetUnix: num(subscription.next_character_count_reset_unix), voices, usage7d: Array.isArray(series) ? series.reduce((sum, v) => sum + (num(v) ?? 0), 0) : null };
}

export async function readOpenAI({ key, fetchImpl, now }) {
  const admin = /^sk-admin-/.test(key);
  const models = await getJson(fetchImpl, 'https://api.openai.com/v1/models', { headers: bearer(key) });
  const header = name => (models.ok ? clean(models.headers?.get?.(name), 80) || null : null);
  const base = { admin, organization: header('openai-organization'), project: header('openai-project'), models: Array.isArray(models.data?.data) ? models.data.data.length : null };
  if (!admin) {
    if (!models.ok) throw httpError(models);
    return base;
  }
  // An admin key: the organisation's costs for the last 7 days. 401/403 = cannot be read with this key.
  const start = Math.floor((now() - 7 * DAY_MS) / 1000);
  const costs = await getJson(fetchImpl, `https://api.openai.com/v1/organization/costs?start_time=${start}&bucket_width=1d&limit=7`, { headers: bearer(key) });
  if (costs.ok && Array.isArray(costs.data?.data)) {
    const total = costs.data.data.flatMap(bucket => (Array.isArray(bucket?.results) ? bucket.results : [])).reduce((sum, r) => sum + (num(r?.amount?.value) ?? 0), 0);
    return { ...base, costs7dUsd: total };
  }
  // Neither call accepted the key: it does not work. Otherwise the key works and only the costs are out of reach.
  if (!models.ok) throw httpError(costs);
  return { ...base, costs7dUsd: null, costsError: `HTTP ${costs.status}` };
}

const listReader = (url, headersOf) => async ({ key, fetchImpl }) => {
  const res = await getJson(fetchImpl, url, { headers: headersOf(key) });
  if (!res.ok) throw httpError(res);
  return { listed: true };
};
// The same harmless list calls as tools/env-ping.mjs.
export const readAnthropic = listReader('https://api.anthropic.com/v1/models?limit=1', key => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' }));
export const readGemini = listReader('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', key => ({ 'x-goog-api-key': key }));
export const readCartesia = listReader('https://api.cartesia.ai/voices?limit=1', key => ({ 'X-API-Key': key, 'Cartesia-Version': '2025-04-16' }));

export async function readRunway({ key, fetchImpl, now }) {
  const headers = { ...bearer(key), 'X-Runway-Version': '2024-11-06' };
  const org = await getJson(fetchImpl, 'https://api.dev.runwayml.com/v1/organization', { headers });
  if (!org.ok || !plain(org.data)) throw httpError(org);
  // Credits used per day; the usage query is a POST that only reads. Seven calendar days including today.
  const usage = await optional(() => getJson(fetchImpl, 'https://api.dev.runwayml.com/v1/organization/usage', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ startDate: day(now() - 6 * DAY_MS), beforeDate: day(now() + DAY_MS) }) }));
  const results = usage?.ok && Array.isArray(usage.data?.results) ? usage.data.results : null;
  return { creditBalance: num(org.data.creditBalance), maxMonthlyCreditSpend: num(org.data.tier?.maxMonthlyCreditSpend),
    usage7dCredits: results ? results.flatMap(r => (Array.isArray(r?.usedCredits) ? r.usedCredits : [])).reduce((sum, u) => sum + (num(u?.amount) ?? 0), 0) : null };
}

export async function readDid({ key, fetchImpl, now }) {
  const res = await getJson(fetchImpl, 'https://api.d-id.com/credits', { headers: { Authorization: `Basic ${key}` } });
  if (!res.ok || !plain(res.data)) throw httpError(res);
  const credits = Array.isArray(res.data.credits) ? res.data.credits.filter(plain) : [];
  const expiries = credits.map(c => Date.parse(c.expire_at)).filter(ms => Number.isFinite(ms) && ms > now()).sort((a, b) => a - b);
  return { ownerId: credits.find(c => c.owner_id)?.owner_id ?? null, remaining: num(res.data.remaining), total: num(res.data.total), expiresAtMs: expiries[0] ?? null };
}

export async function readVercel({ key, fetchImpl }) {
  const user = await getJson(fetchImpl, 'https://api.vercel.com/v2/user', { headers: bearer(key) });
  if (!user.ok || !plain(user.data?.user)) throw httpError(user);
  const teams = await optional(() => getJson(fetchImpl, 'https://api.vercel.com/v2/teams?limit=20', { headers: bearer(key) }));
  const u = user.data.user;
  return { email: u.email, plan: clean(u.billing?.plan ?? u.plan, 20) || null,
    teams: teams?.ok && Array.isArray(teams.data?.teams) ? teams.data.teams.filter(plain).map(t => ({ name: clean(t.name ?? t.slug, 40), plan: clean(t.billing?.plan ?? t.plan, 20) || null })).filter(t => t.name) : null };
}

export async function readRender({ key, fetchImpl }) {
  const res = await getJson(fetchImpl, 'https://api.render.com/v1/owners?limit=20', { headers: bearer(key) });
  if (!res.ok || !Array.isArray(res.data)) throw httpError(res);
  return { owners: res.data.map(row => row?.owner).filter(plain).map(o => ({ type: o.type === 'team' ? 'team' : 'user', name: o.name, email: o.email })) };
}

export async function readNeonAccount({ key, fetchImpl }) {
  const me = await getJson(fetchImpl, 'https://console.neon.tech/api/v2/users/me', { headers: bearer(key) });
  const projects = await optional(() => getJson(fetchImpl, 'https://console.neon.tech/api/v2/projects?limit=20', { headers: bearer(key) }));
  const projectNames = projects?.ok && Array.isArray(projects.data?.projects) ? projects.data.projects.filter(plain).map(p => clean(p.name, 40)).filter(Boolean) : null;
  if (!me.ok || !plain(me.data)) {
    // An organisation key has no user; its projects still say which account it belongs to.
    if (projectNames) return { email: null, plan: null, organizations: null, projects: projectNames };
    throw httpError(me);
  }
  const orgs = await optional(() => getJson(fetchImpl, 'https://console.neon.tech/api/v2/users/me/organizations', { headers: bearer(key) }));
  return { email: me.data.email, plan: clean(me.data.plan, 20) || null, projects: projectNames,
    organizations: orgs?.ok && Array.isArray(orgs.data?.organizations) ? orgs.data.organizations.filter(plain).map(o => ({ name: clean(o.name, 40), plan: clean(o.plan, 20) || null })).filter(o => o.name) : null };
}

/** The store a Blob token belongs to (the id is part of the token), checked with the same one-row list as env-ping. */
export async function readBlob({ key, fetchImpl, manifest }) {
  const store = /^vercel_blob_rw_([A-Za-z0-9]+)_\S+$/.exec(key)?.[1];
  if (!store) throw new ReadError('inte en läs- och skrivtoken för Blob');
  const res = await getJson(fetchImpl, 'https://vercel.com/api/blob?limit=1', { headers: { ...bearer(key), 'x-api-version': '12', 'x-vercel-blob-store-id': store } });
  if (!res.ok || !Array.isArray(res.data?.blobs)) throw httpError(res);
  const storeId = `store_${store}`;
  const known = (manifest?.stores ?? []).find(entry => String(entry.storeId).toLowerCase() === storeId.toLowerCase());
  return { storeId, store: known?.store ?? null, environment: known?.environment ?? null };
}

export const READERS = Object.freeze({
  runpod: readRunpod, elevenlabs: readElevenLabs, openai: readOpenAI, anthropic: readAnthropic, gemini: readGemini, cartesia: readCartesia,
  runway: readRunway, 'd-id': readDid, vercel: readVercel, render: readRender, neon: readNeonAccount, blob: readBlob,
});

// ---- Keys -----------------------------------------------------------------------------------------------------------

const ROOT_LABELS = new Set(['.env.local', 'processmiljön']);
const labelOf = (path, main) => {
  const rel = relative(main, path);
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel.replaceAll('\\', '/') : path;
};

/** The sources: the given env files only, or the files env-ping knows plus the process environment. */
export function loadSources({ envFiles = [], processEnv = process.env, roots = checkoutRoots(), read = path => readFileSync(path, 'utf8'), size = path => statSync(path).size } = {}) {
  const files = envFiles.length ? envFiles.map(path => ({ path: resolve(path), label: labelOf(resolve(path), roots.main), readers: null })) : discoverEnvFiles(roots);
  const sources = [], errors = [];
  for (const file of files) {
    try {
      if (size(file.path) > MAX_ENV_FILE) throw Error('too large');
      sources.push({ label: file.label, readers: file.readers ?? null, values: parseEnvValues(read(file.path)) });
    } catch { errors.push({ source: file.label, reason: 'filen kunde inte läsas' }); }
  }
  if (!envFiles.length) {
    sources.push({ label: 'processmiljön', readers: null,
      values: new Map(Object.entries(processEnv ?? {}).filter(([name, value]) => /^[A-Z][A-Z0-9_]*$/.test(name) && typeof value === 'string' && value.trim())) });
  }
  return { sources, errors };
}

/**
 * One entry per distinct key: the provider (env-ping's PROVIDERS decides), every name and source holding the same
 * value, and the use. The key itself stays in the entry's key field, which never reaches the report.
 */
export function collectKeys(sources) {
  const byValue = new Map();
  for (const source of sources) {
    for (const [name, raw] of source.values) {
      const value = String(raw ?? '').trim();
      if (!value) continue;
      const provider = PROVIDERS.find(entry => entry.match(name, value, source.values));
      if (!provider || !ORDER.includes(provider.id)) continue;
      const digest = createHash('sha256').update(`${provider.id}\0${value}`).digest('hex');
      const entry = byValue.get(digest) ?? { providerId: provider.id, key: value, names: [], sources: [], readers: [] };
      if (!entry.names.includes(name)) entry.names.push(name);
      if (!entry.sources.includes(source.label)) entry.sources.push(source.label);
      if (source.readers && !entry.readers.includes(source.readers)) entry.readers.push(source.readers);
      byValue.set(digest, entry);
    }
  }
  return [...byValue.values()].map(({ readers, ...entry }) => {
    // A key found only in a sub-folder file (Dealer Factory's .env) is described by that file's readers: the fixed
    // text per name describes the key in .env.local, which may be another account.
    const rootish = entry.sources.some(label => ROOT_LABELS.has(label)) || !readers.length;
    const fixed = entry.names.map(name => KEY_USES[name]).find(Boolean);
    return { ...entry, use: rootish ? fixed?.use ?? null : `läses av ${readers[0]}`, production: entry.names.some(name => KEY_USES[name]?.production === true) };
  });
}

// ---- Run ------------------------------------------------------------------------------------------------------------

export function parseArgs(argv) {
  const options = { json: false, envFiles: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') options.json = true;
    else if (argv[i] === '--env-file' && argv[i + 1] && !argv[i + 1].startsWith('--')) options.envFiles.push(argv[++i]);
    else throw Object.assign(new Error(USAGE), { usage: true });
  }
  return options;
}

/** Reads every account (one that cannot be read does not stop the others), builds the report and prints it. */
export async function runSaldo(argv, { fetchImpl = fetch, sources, processEnv = process.env, out = line => process.stdout.write(`${line}\n`),
  now = () => Date.now(), manifest, readers = READERS } = {}) {
  const options = parseArgs(argv);
  const loaded = sources ? { sources, errors: [] } : loadSources({ envFiles: options.envFiles, processEnv });
  const context = { fetchImpl, now, manifest: manifest ?? loadManifest() };
  const entries = await Promise.all(collectKeys(loaded.sources).map(async ({ key, ...entry }) => {
    try { return { ...entry, data: await readers[entry.providerId]({ key, name: entry.names[0], ...context }) }; }
    catch (error) { return { ...entry, error: error instanceof ReadError ? error.message : 'läsningen avbröts' }; }
  }));
  const report = buildSaldo(entries, { generatedAt: new Date(now()).toISOString(), fileErrors: loaded.errors });
  out(options.json ? JSON.stringify(report, null, 2) : renderText(report));
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runSaldo(process.argv.slice(2)).then(report => { process.exitCode = report.exitCode; }, error => {
    // The error never carries a key: keys only travel in request headers.
    process.stderr.write(`${error?.usage ? error.message : 'saldo avbröts.'}\n`);
    process.exitCode = 2;
  });
}
