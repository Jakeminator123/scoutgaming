#!/usr/bin/env node
// Read-only check that each environment hangs together: Git branch head against what the domain serves
// on Vercel (the production target or the domain's alias, not the newest build) and against the
// running and latest deployed commit on Render, the migration ledger in the environment's database
// read as the readiness role, environment variable names per service against
// docs/environment-variables.json (names an image's Dockerfile sets with ENV count as present), the
// Blob store connected to the right project, every path of media/blob-index.json in the
// environment's store, what the store holds per role under croupier/media/ (and the video studio's drafts
// under croupier/skapa/ as their own entry), and domain → project →
// branch. Once per run, every store of the Vercel team (blob and integration rows) is listed with size,
// object count and connected projects and compared with the manifest: a blob store no environment owns
// is a warning; other rows are listed only. The expected identities come from tools/environments.json.
//
//   node tools/check-environments.mjs [--environment <id>] [--json] [--report <path>] [--env-file <path>] [--keyless]
//
// Without --json the findings are printed as lines. --json prints, and --report also writes, one JSON
// object: { schemaVersion: 1, warnings: [{ file, line, category, detail }], environments: [{ id, label,
// branch, head, vercel, render: [...], neon, blob, findings: [{ check, status, detail }] }], branches:
// [{ name, environment }], stores: [{ id, name, type, region, size, count, projects, environment }] },
// each environment carrying its manifest identity plus what the check read (for blob also the counts per
// role, per dealer and outside the contract when the token was there). tools/check-all.mjs reads
// warnings as findings and the rest as data for Atlas.
// Every deviation is a warning (exit 0); exit 2 only for unusable arguments or repository input (the
// manifest, the registry, media/blob-index.json or a Dockerfile the manifest names). Nothing
// is written anywhere. Credentials are read from the environment (VERCEL_TOKEN, or VERCEL_TOKEN_SCOUTGAMING
// when it is absent, RENDER_API_KEY and the database URL and Blob token named per environment in the
// manifest), optionally from a private env file, and are used only for the request; names are reported,
// values never (no object list and no URL of the Blob listing is printed, only counts and at most three
// example paths outside the contract). A missing credential skips its checks with a note instead of
// failing. --keyless ignores every credential, so only the keyless checks run (branch head, public Render
// version and health, manifest); CI's unprotected job uses it.
// The Vercel and ledger checks run in the GitHub Environment kretslopp-moln (VERCEL_TOKEN only) or
// locally. RENDER_API_KEY gives full account access and never lies in GitHub, so the Render API checks
// run only locally (--env-file .env.local): under GitHub Actions the key is ignored even if present,
// and those checks are skipped with the note "körs lokalt".
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { redactSecrets } from './check-push-target.mjs';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = 'tools/environments.json';
const REGISTRY = 'docs/environment-variables.json';
const BLOB_INDEX = 'media/blob-index.json';
const REGISTRY_CATEGORIES = ['required', 'firstBoot', 'conditional', 'managed', 'blocked'];
const VERCEL_API = 'https://api.vercel.com';
const RENDER_API = 'https://api.render.com/v1';
// The Blob API @vercel/blob calls: head() is a GET on ?url=<pathname> that returns size and type, never
// the object's bytes; list() is a GET on ?limit=&cursor= that returns { blobs: [{ pathname, size, url, … }],
// cursor, hasMore }. Only pathname and size are read from a listed row; its URL is never kept.
const BLOB_API = 'https://vercel.com/api/blob';
const BLOB_API_VERSION = '12';
const BLOB_PAGE = 1000;
const BLOB_PAGES = 100;
// The path contract (NEW_PATH in packages/studio-registry/server/private-media-contract.mjs, described in
// docs/storage/BLOB-NEON.md#sökvägar-i-blob): every object lies under this prefix in one of these top-level
// folders; game and site (and each dealer) are split into the stages source, runtime, review and staging,
// so game and site are counted per stage (game/runtime). Any other folder under the prefix is counted under
// its own name after these, and an object outside the prefix is outside the contract. The test checks that
// the contract accepts a path in every role listed here.
export const MEDIA_PREFIX = 'croupier/media/';
// The video studio (apps/video-studio, /skapa) keeps its tool drafts under its own prefix
// (docs/storage/BLOB-NEON.md#sökvägar-i-blob): media by sha256, the media index, saved coordinate files
// and the Runway journal. They are not product media (validatePrivateMedia refuses them), so they are
// counted as their own entry, never as outside the contract and never under a media role.
export const SKAPA_PREFIX = 'croupier/skapa/';
export const MEDIA_ROLES = ['dealers', 'backgrounds', 'tables', 'illustrations', 'background-audio', 'portraits', 'details', 'site', 'game'];
export const STAGED_ROLES = ['game', 'site'];
const OUTSIDE_EXAMPLES = 3;
const USAGE = 'Usage: node tools/check-environments.mjs [--environment <id>] [--json] [--report <path>] [--env-file <path>] [--keyless]';
// Where the credentialed checks run when this run has no credential by design.
export const KEYLESS_NOTE = 'körs manuellt i GitHub Environment kretslopp-moln eller lokalt';
// RENDER_API_KEY is never a GitHub secret (full account access), so its checks run only on Jakob's machine.
export const RENDER_NOTE = 'körs lokalt';
const RENDER_KEY = 'RENDER_API_KEY';
const VERCEL_KEY = 'VERCEL_TOKEN';
// Jakob's .env.local names the Vercel CLI token VERCEL_TOKEN_SCOUTGAMING; it is read when VERCEL_TOKEN is absent.
export const VERCEL_KEY_ALTERNATIVE = 'VERCEL_TOKEN_SCOUTGAMING';
const plain = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value);
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const pathArgument = value => typeof value === 'string' && value !== '' && !value.startsWith('-');
const variableName = value => typeof value === 'string' && /^[A-Z][A-Z0-9_]*$/.test(value);
const repositoryPath = value => typeof value === 'string' && /^[A-Za-z0-9_][A-Za-z0-9._/-]*$/.test(value) && !value.split('/').some(part => part === '' || part === '..');
const wholeNumber = value => Number.isInteger(value) && value >= 0 ? value : null;
const hostOf = url => { try { return url ? new URL(url).host : null; } catch { return null; } };
const defined = object => Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined && value !== null));

export function parseArgs(args) {
  const options = { environment: null, json: false, report: null, envFile: null, keyless: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--json' && !options.json) options.json = true;
    else if (arg === '--keyless' && !options.keyless) options.keyless = true;
    else if (arg === '--environment' && options.environment === null && plain(args[i + 1])) options.environment = args[++i];
    else if (arg === '--report' && options.report === null && pathArgument(args[i + 1])) options.report = args[++i];
    else if (arg === '--env-file' && options.envFile === null && pathArgument(args[i + 1])) options.envFile = args[++i];
    else throw Error(USAGE);
  }
  return options;
}

// A manifest error is a usage error: nothing can be compared against an unreadable expectation.
export function validateManifest(data) {
  const errors = [];
  const need = (condition, message) => { if (!condition) errors.push(message); };
  need(data && typeof data === 'object' && data.schemaVersion === 1, 'schemaVersion must be 1');
  need(/^team_[A-Za-z0-9]+$/.test(String(data?.vercelTeam ?? '')), 'vercelTeam must be a Vercel team id');
  const environments = Array.isArray(data?.environments) ? data.environments : [];
  need(environments.length > 0, 'environments must list at least one environment');
  const ids = new Set();
  for (const [index, environment] of environments.entries()) {
    const at = `environments[${index}]`;
    need(plain(environment?.id) && !ids.has(environment.id), `${at}.id must be a unique plain name`);
    ids.add(environment?.id);
    need(plain(environment?.branch), `${at}.branch must be a plain branch name`);
    need(plain(environment?.scope?.environmentId) && plain(environment?.scope?.workspaceId), `${at}.scope needs environmentId and workspaceId`);
    const vercel = environment?.vercel;
    need(vercel && plain(vercel.project) && /^prj_[A-Za-z0-9]+$/.test(String(vercel.projectId ?? '')), `${at}.vercel needs project and projectId`);
    need(['production', 'preview'].includes(vercel?.target), `${at}.vercel.target must be production or preview`);
    need(vercel?.gitBranch === null || plain(vercel?.gitBranch), `${at}.vercel.gitBranch must be null or a branch name`);
    need(Array.isArray(vercel?.domains) && vercel.domains.length > 0 && vercel.domains.every(domain => /^[a-z0-9.-]+$/.test(String(domain))), `${at}.vercel.domains must list host names`);
    need(Array.isArray(vercel?.registryServices) && vercel.registryServices.every(plain), `${at}.vercel.registryServices must list registry entries`);
    for (const kind of ['engine', 'director', 'gateway']) {
      const service = environment?.render?.[kind];
      if (service === null || service === undefined) { need(kind !== 'engine', `${at}.render.engine is required`); continue; }
      need(plain(service.name) && /^srv-[a-z0-9]+$/.test(String(service.id ?? '')) && plain(service.registryService), `${at}.render.${kind} needs name, id and registryService`);
      need(service.url === null || /^https:\/\/[a-z0-9.-]+$/.test(String(service.url ?? '')), `${at}.render.${kind}.url must be null or an https origin`);
      need(service.dockerfile === undefined || repositoryPath(service.dockerfile), `${at}.render.${kind}.dockerfile must be a repository-relative path`);
    }
    const neon = environment?.neon;
    need(neon && plain(neon.project) && plain(neon.projectId) && plain(neon.branchId) && plain(neon.endpoint) && plain(neon.database) && plain(neon.appRole) && plain(neon.readinessRole),
      `${at}.neon needs project, projectId, branchId, endpoint, database, appRole and readinessRole`);
    need(neon?.role === undefined, `${at}.neon.role is split into appRole (what the services run as) and readinessRole (the read role of the readiness URL)`);
    need(variableName(neon?.databaseUrlVariable), `${at}.neon.databaseUrlVariable must be an environment variable name`);
    need(environment?.blob && plain(environment.blob.store) && /^store_[A-Za-z0-9]+$/.test(String(environment.blob.storeId ?? '')), `${at}.blob needs store and storeId`);
    need(variableName(environment?.blob?.tokenVariable), `${at}.blob.tokenVariable must be an environment variable name`);
  }
  return errors;
}

export function loadManifest(read = path => readFileSync(resolve(repositoryRoot, path), 'utf8')) {
  const data = JSON.parse(read(MANIFEST));
  const errors = validateManifest(data);
  if (errors.length) throw Error(`${MANIFEST}: ${errors.join('; ')}`);
  return data;
}

// Upper-case KEY=VALUE entries of a private env file (dotenv rules via node:util), kept in memory
// for the requests only. Never echoed.
export function parseEnvFile(text) {
  return new Map(Object.entries(parseEnv(String(text ?? ''))).filter(([name]) => /^[A-Z][A-Z0-9_]*$/.test(name)));
}

// Variable names a registry entry (or several) knows, in every category.
export function registryNames(registry, services) {
  const names = new Set();
  const missing = [];
  for (const service of services) {
    const entry = registry?.services?.[service];
    if (!entry) { missing.push(service); continue; }
    for (const category of REGISTRY_CATEGORIES) for (const name of entry[category] ?? []) names.add(name);
  }
  return { names, missing };
}

export function requiredNames(registry, services) {
  const names = new Set();
  for (const service of services) for (const name of registry?.services?.[service]?.required ?? []) names.add(name);
  return names;
}

// Words of an instruction, split on whitespace outside quotes ("a b" and 'a b' stay one word).
function instructionWords(text) {
  const words = [];
  let word = '', quote = null, started = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quote) { if (char === quote) quote = null; else if (char === '\\' && quote === '"' && index + 1 < text.length) word += text[++index]; else word += char; continue; }
    if (char === '"' || char === "'") { quote = char; started = true; continue; }
    if (char === '\\' && index + 1 < text.length) { word += text[++index]; started = true; continue; }
    if (/\s/.test(char)) { if (started) words.push(word); word = ''; started = false; continue; }
    word += char; started = true;
  }
  if (started) words.push(word);
  return words;
}

// Names the final image of a Dockerfile sets with ENV (`ENV A=1 B=2` and the legacy `ENV A 1`). As
// Docker does, comment lines inside a continuation are dropped before the lines are joined, quoted
// values stay one word, and each FROM starts a stage that inherits only from a stage it names. The
// image provides these names, so a service built from it has them without a panel entry.
export function dockerfileEnvNames(text) {
  const stages = new Map();
  let names = new Set();
  const lines = String(text ?? '').split(/\r?\n/).filter(line => !/^\s*#/.test(line)).join('\n').replace(/\\[ \t]*\n/g, ' ').split('\n');
  for (const line of lines) {
    const from = /^\s*FROM\s+(.+)$/i.exec(line);
    if (from) {
      const words = instructionWords(from[1]).filter(word => !word.startsWith('--'));
      names = new Set(stages.get(String(words[0] ?? '').toLowerCase()) ?? []);
      if (words.length >= 3 && words[1].toLowerCase() === 'as') stages.set(words[2].toLowerCase(), names);
      continue;
    }
    const match = /^\s*ENV\s+(.+)$/i.exec(line);
    if (!match) continue;
    const words = instructionWords(match[1]);
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[0] ?? '')) {
      for (const word of words) { const name = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(word)?.[1]; if (name) names.add(name); }
    } else if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(words[0] ?? '') && words.length > 1) names.add(words[0]);
  }
  return names;
}

// Every path of the media register, with the size the register promises. A malformed register is a
// usage error: the check would otherwise report a store as complete against an empty list.
export function blobIndexPaths(data) {
  const files = Array.isArray(data?.files) ? data.files : null;
  if (!files) throw Error(`${BLOB_INDEX}: files must be a list`);
  return files.map((file, index) => {
    const pathname = file?.storage?.pathname;
    if (!repositoryPath(pathname)) throw Error(`${BLOB_INDEX}: files[${index}].storage.pathname must be a plain path`);
    return { logicalPath: typeof file.logicalPath === 'string' ? file.logicalPath : pathname, pathname, size: Number.isInteger(file.storage.size) ? file.storage.size : null };
  });
}

// The store a read-write token belongs to (vercel_blob_rw_<store>_<secret>), as @vercel/blob reads it.
// Only this id is kept; the token itself is never part of a finding.
export function blobTokenStore(token) {
  const match = /^vercel_blob_rw_([A-Za-z0-9]+)_\S+$/.exec(String(token ?? ''));
  return match ? match[1] : null;
}

// Bytes as Vercel's panel shows them: decimal units, one decimal, Swedish comma. A value that rounds up to
// 1000 of a unit is shown in the next unit (999 960 byte is 1,0 MB, not 1000,0 kB).
const BYTE_UNITS = [[1e3, 'kB'], [1e6, 'MB'], [1e9, 'GB']];
export function formatBytes(bytes) {
  if (wholeNumber(bytes) === null) return 'okänd storlek';
  if (bytes < 1000) return `${bytes} byte`;
  let index = BYTE_UNITS.findLastIndex(([size]) => bytes >= size);
  if (index < BYTE_UNITS.length - 1 && Number((bytes / BYTE_UNITS[index][0]).toFixed(1)) >= 1000) index += 1;
  const [unit, label] = BYTE_UNITS[index];
  return `${(bytes / unit).toFixed(1).replace('.', ',')} ${label}`;
}

// One row of the team's store list (GET /v1/storage/stores) as the report keeps it: identity, type, region,
// size and object count as Vercel reports them, and the connected projects (projectsMetadata). The
// integration rows' secrets, billing and product data are dropped unread; only the product slug (neon)
// and the external resource id (the Neon project) are kept, so the row can be listed next to its environment.
export function storeSummary(store) {
  const projects = (Array.isArray(store?.projectsMetadata) ? store.projectsMetadata : [])
    .filter(entry => /^prj_[A-Za-z0-9]+$/.test(String(entry?.projectId ?? '')))
    .map(entry => defined({ projectId: entry.projectId, name: plain(entry.name) ? entry.name : null }));
  return defined({
    id: /^store_[A-Za-z0-9]+$/.test(String(store?.id ?? '')) ? store.id : null, name: plain(store?.name) ? store.name : null,
    type: plain(store?.type) ? store.type : 'okänd', region: plain(store?.region) ? store.region : plain(store?.metadata?.region) ? store.metadata.region : null,
    size: wholeNumber(store?.size), count: wholeNumber(store?.count), projects,
    product: plain(store?.product?.slug) ? store.product.slug : null, resource: plain(store?.externalResourceId) ? store.externalResourceId : null,
    tokenExpired: store?.isTokenExpired === true ? true : null,
  });
}

// The manifest environment a store belongs to: a blob store by its id; an integration row by the Neon
// project it stands for (so it can be listed beside the environment; it is never judged).
export function storeEnvironment(summary, environments) {
  return environments.find(environment => (summary.type === 'blob' && environment.blob.storeId === summary.id)
    || (summary.type === 'integration' && summary.product === 'neon' && summary.resource && environment.neon.projectId === summary.resource))?.id ?? null;
}

// The role of a pathname under the prefix: its first folder, with the stage folder appended for game and
// site (game/runtime; a file lying directly under game/ counts under game), or "(rot)" for a file lying
// directly under the prefix.
export function mediaRole(pathname) {
  const [first, second, third] = pathname.slice(MEDIA_PREFIX.length).split('/');
  if (!first || second === undefined) return '(rot)';
  return STAGED_ROLES.includes(first) && second !== '' && third !== undefined ? `${first}/${second}` : first;
}

// Role and dealer buckets are keyed by folder names from the listing, so they live in prototype-less
// objects: a folder called __proto__ or constructor becomes an own key, never Object.prototype.
const buckets = () => Object.create(null);
export const emptyTally = () => ({ objects: 0, bytes: 0, roles: buckets(), dealers: buckets(), skapa: { objects: 0, bytes: 0 }, outside: { objects: 0, bytes: 0, examples: [] } });
const bump = (bucket, size) => { bucket.objects += 1; bucket.bytes += size; return bucket; };

// Counts one page of a listing into the tally: objects and bytes in all, per role under croupier/media/,
// per dealer folder under dealers/, the video studio's drafts under croupier/skapa/, and outside the
// contract with at most three plain example paths. Only pathname and size are read; the rows' URLs are
// never kept.
export function tallyBlobObjects(blobs, tally = emptyTally()) {
  tally.skapa ??= { objects: 0, bytes: 0 };
  for (const blob of blobs) {
    const pathname = typeof blob?.pathname === 'string' ? blob.pathname : '';
    const size = wholeNumber(blob?.size) ?? 0;
    bump(tally, size);
    if (pathname.startsWith(SKAPA_PREFIX)) { bump(tally.skapa, size); continue; }
    if (!pathname.startsWith(MEDIA_PREFIX)) {
      bump(tally.outside, size);
      if (tally.outside.examples.length < OUTSIDE_EXAMPLES && repositoryPath(pathname)) tally.outside.examples.push(pathname);
      continue;
    }
    const role = mediaRole(pathname);
    bump(tally.roles[role] ??= { objects: 0, bytes: 0 }, size);
    // A dealer is a folder under dealers/; a file lying directly under dealers/ counts for the role only.
    const [dealer, rest] = role === 'dealers' ? pathname.slice(MEDIA_PREFIX.length + 'dealers/'.length).split('/') : [];
    if (dealer && rest !== undefined) bump(tally.dealers[dealer] ??= { objects: 0, bytes: 0 }, size);
  }
  return tally;
}

// The roles in display order: contract folders first (a staged role sorts with its folder), then the others
// by name. The report keeps this order, so Atlas reads it instead of knowing the contract.
export function orderedRoles(roles) {
  const order = role => { const index = MEDIA_ROLES.indexOf(role.split('/')[0]); return index === -1 ? MEDIA_ROLES.length : index; };
  const ordered = buckets();
  for (const [role, bucket] of Object.entries(roles).sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b))) ordered[role] = bucket;
  return ordered;
}

// "dealers 310 objekt (420,1 MB, 12 dealers), backgrounds 20 objekt (3,2 MB)", contract roles first.
export function describeRoles(tally) {
  return Object.entries(orderedRoles(tally.roles))
    .map(([role, bucket]) => `${role} ${bucket.objects} objekt (${formatBytes(bucket.bytes)}${role === 'dealers' ? `, ${Object.keys(tally.dealers).length} dealers` : ''})`).join(', ')
    || `inga objekt under ${MEDIA_PREFIX}`;
}

const same = (deployed, head) => sha(head) && typeof deployed === 'string' && deployed.length >= 7 && head.startsWith(deployed.toLowerCase());
const short = value => (typeof value === 'string' ? value : '').slice(0, 12) || 'okänd';
const answered = response => response.status === 0 ? 'kunde inte nås' : `svarade ${response.status}`;
const RENDER_PAGE = 100;
const RENDER_PAGES = 10;

// deps: fetchJson(url, headers) → { status, body } (body parsed when JSON, else text; status 0 when the
// host could not be reached); git(args) → { status, stdout }; run(command, args, env) → { status,
// stdout, stderr } for the readiness tool; secrets: { vercelToken, renderKey, databaseUrl(name),
// blobToken?(name), missing?(name) → why a credential is absent (default "<name> saknas") }.
// blobPaths: the register's paths (blobIndexPaths); imageNames: Dockerfile path → names it sets with
// ENV; observed: filled with what was read (commits, ledger role, register paths found), never values.
// Render environment groups are not read (none are used); a service that got its variables from a
// group would show them as missing here.
export async function checkEnvironment(environment, { registry, team, deps, blobPaths = [], imageNames = new Map(), observed = {} }) {
  const findings = [];
  const add = (check, status, detail) => findings.push({ environment: environment.id, check, status, detail: redactSecrets(detail) });
  const ok = (check, detail) => add(check, 'ok', detail);
  const warn = (check, detail) => add(check, 'warning', detail);
  const skip = (check, detail) => add(check, 'skipped', detail);
  const { vercelToken, renderKey, databaseUrl } = deps.secrets;
  observed.render ??= {};
  const absent = name => deps.secrets.missing?.(name) ?? `${name} saknas`;
  // A rejected request (DNS, TLS, reset, timeout) is a finding about that host, never the end of the run.
  const fetchJson = async (url, headers) => {
    try { return await deps.fetchJson(url, headers); } catch { return { status: 0, body: null }; }
  };
  const vercel = async path => fetchJson(`${VERCEL_API}${path}${path.includes('?') ? '&' : '?'}teamId=${encodeURIComponent(team)}`, { Authorization: `Bearer ${vercelToken}` });
  const render = async path => fetchJson(`${RENDER_API}${path}`, { Authorization: `Bearer ${renderKey}`, Accept: 'application/json' });
  // Render pages env-vars (20 by default); every page is read, so a 40-variable service is complete.
  const renderEnvNames = async serviceId => {
    const names = new Set();
    let cursor = null;
    for (let page = 0; page < RENDER_PAGES; page++) {
      const response = await render(`/services/${serviceId}/env-vars?limit=${RENDER_PAGE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      if (response.status !== 200 || !Array.isArray(response.body)) return { status: response.status, names: null };
      for (const row of response.body) if (typeof row?.envVar?.key === 'string') names.add(row.envVar.key);
      cursor = response.body.length === RENDER_PAGE ? response.body.at(-1)?.cursor ?? null : null;
      if (!cursor) break;
    }
    return { status: 200, names };
  };

  // 1. The branch head on GitHub, the reference every deployed commit is compared with.
  const listed = deps.git(['ls-remote', '--heads', 'origin', `refs/heads/${environment.branch}`]);
  const headRow = String(listed?.stdout ?? '').split(/\r?\n/).find(row => row.trim().endsWith(`refs/heads/${environment.branch}`));
  const head = headRow ? headRow.trim().split(/\s+/)[0] : null;
  if (listed?.status !== 0 || !sha(head)) warn('branch', `origin/${environment.branch} kunde inte läsas`);
  else ok('branch', `origin/${environment.branch} = ${short(head)}`);
  observed.head = sha(head) ? head : null;

  // 2. Render: live version and health (public), then service settings, deploy and variable names (API).
  for (const kind of ['engine', 'director', 'gateway']) {
    const service = environment.render?.[kind];
    if (!service) continue;
    const check = `render-${kind}`;
    const seen = observed.render[kind] = {};
    if (service.url) {
      const path = kind === 'engine' ? '/__cloud/version' : '/healthz';
      const version = await fetchJson(`${service.url}${path}`, {});
      if (version.status !== 200) warn(check, `${service.name}: ${service.url}${path} ${answered(version)}`);
      else if (kind === 'engine') {
        const deployed = version.body?.commitSha;
        if (typeof deployed === 'string' && /^[a-f0-9]{7,40}$/i.test(deployed)) seen.runningCommit = deployed.toLowerCase();
        if (!head || !deployed) warn(check, `${service.name}: commitSha eller branch-head saknas`);
        else if (same(deployed, head)) ok(check, `${service.name} kör ${short(deployed)} = origin/${environment.branch}`);
        else warn(check, `${service.name} kör ${short(deployed)}, origin/${environment.branch} är ${short(head)}`);
        const health = await fetchJson(`${service.url}/__cloud/health`, {});
        if (health.status !== 200) warn(check, `${service.name}: /__cloud/health ${answered(health)}`);
      } else ok(check, `${service.name}: ${path} svarade 200`);
    }
    if (!renderKey) { skip(`${check}-service`, absent('RENDER_API_KEY')); continue; }
    const info = await render(`/services/${service.id}`);
    if (info.status !== 200) { warn(`${check}-service`, `${service.name}: GET /services/${service.id} ${answered(info)}`); continue; }
    const body = info.body ?? {};
    const problems = [];
    if (body.name !== service.name) problems.push(`namn ${body.name ?? 'okänt'} ≠ ${service.name}`);
    if (body.branch !== environment.branch) problems.push(`branch ${body.branch ?? 'okänd'} ≠ ${environment.branch}`);
    if (body.suspended && body.suspended !== 'not_suspended') problems.push(`tjänsten är ${body.suspended}`);
    const url = body.serviceDetails?.url;
    if (service.url && url && url !== service.url) problems.push(`adress ${url} ≠ ${service.url}`);
    // The image's ENV names count only when Render builds from the Dockerfile the manifest names.
    const builtFrom = body.serviceDetails?.envSpecificDetails?.dockerfilePath;
    const dockerfile = typeof builtFrom === 'string' ? builtFrom.replace(/^\.\//, '') : null;
    if (service.dockerfile && dockerfile && dockerfile !== service.dockerfile) problems.push(`byggs från ${dockerfile}, manifestet anger ${service.dockerfile}`);
    const imageConfirmed = Boolean(service.dockerfile && dockerfile === service.dockerfile);
    if (problems.length) warn(`${check}-service`, `${service.name}: ${problems.join('; ')}`);
    else ok(`${check}-service`, `${service.name}: branch ${environment.branch}, autoDeploy ${body.autoDeploy ?? 'okänd'}, ${body.suspended ?? 'status okänd'}`);
    const deploys = await render(`/services/${service.id}/deploys?limit=1`);
    const deploy = Array.isArray(deploys.body) ? deploys.body[0]?.deploy : null;
    if (deploys.status === 200 && typeof deploy?.commit?.id === 'string' && /^[a-f0-9]{7,40}$/i.test(deploy.commit.id)) seen.deployedCommit = deploy.commit.id.toLowerCase();
    if (deploys.status === 200 && deploy?.commit?.id && head) {
      if (same(deploy.commit.id, head)) ok(`${check}-deploy`, `senaste deploy ${short(deploy.commit.id)} (${deploy.status ?? 'status okänd'}) = origin/${environment.branch}`);
      else warn(`${check}-deploy`, `senaste deploy ${short(deploy.commit.id)} (${deploy.status ?? 'status okänd'}), origin/${environment.branch} är ${short(head)}`);
    } else warn(`${check}-deploy`, `${service.name}: deployer kunde inte läsas (${deploys.status})`);
    const env = await renderEnvNames(service.id);
    if (!env.names) { warn(`${check}-env`, `${service.name}: variabelnamnen kunde inte läsas (${env.status})`); continue; }
    const present = env.names;
    const known = registryNames(registry, [service.registryService]);
    if (known.missing.length) { warn(`${check}-env`, `registret saknar posten ${known.missing.join(', ')}`); continue; }
    const unlisted = [...present].filter(name => !known.names.has(name)).sort();
    // A name the image sets with ENV (NODE_ENV=production in Dockerfile.game) is present without a panel
    // entry, provided Render builds from that Dockerfile.
    const image = imageConfirmed ? imageNames.get(service.dockerfile) ?? new Set() : new Set();
    const fromImage = [], missing = [];
    for (const name of [...requiredNames(registry, [service.registryService])].filter(name => !present.has(name)).sort()) (image.has(name) ? fromImage : missing).push(name);
    if (!unlisted.length && !missing.length) ok(`${check}-env`, `${present.size} namn, alla i registret ${service.registryService}${fromImage.length ? `; ${fromImage.join(', ')} sätts i ${service.dockerfile}` : ''}`);
    else warn(`${check}-env`, `${service.name}: ${missing.length ? `saknar ${missing.join(', ')}` : ''}${missing.length && unlisted.length ? '; ' : ''}${unlisted.length ? `utanför registret: ${unlisted.join(', ')}` : ''}`);
  }

  // 3. Vercel: project link, domains with their branch, the deployment the domain serves and variable names.
  const project = environment.vercel;
  if (!vercelToken) skip('vercel', absent('VERCEL_TOKEN'));
  else {
    const info = await vercel(`/v9/projects/${project.projectId}`);
    if (info.status !== 200) warn('vercel-project', `${project.project}: GET /v9/projects ${answered(info)}`);
    else {
      const body = info.body ?? {};
      const problems = [];
      if (body.name !== project.project) problems.push(`namn ${body.name ?? 'okänt'} ≠ ${project.project}`);
      const productionBranch = body.link?.productionBranch;
      if (project.target === 'production' && productionBranch !== environment.branch) problems.push(`productionBranch ${productionBranch ?? 'okänd'} ≠ ${environment.branch}`);
      if (project.target === 'preview' && body.previewDeploymentsDisabled === true) problems.push('previewDeploymentsDisabled är true, så branchen deployas inte');
      if (problems.length) warn('vercel-project', `${project.project}: ${problems.join('; ')}`);
      else ok('vercel-project', `${project.project}: ${project.target === 'production' ? `productionBranch ${productionBranch}` : `preview-miljön följer ${environment.branch}`}, framework ${body.framework ?? 'okänt'}`);
    }
    const domains = await vercel(`/v9/projects/${project.projectId}/domains`);
    const rows = Array.isArray(domains.body?.domains) ? domains.body.domains : null;
    if (!rows) warn('vercel-domains', `${project.project}: domänerna kunde inte läsas (${domains.status})`);
    else {
      const problems = [];
      for (const name of project.domains) {
        const row = rows.find(entry => entry?.name === name);
        if (!row) { problems.push(`${name} saknas på projektet`); continue; }
        const expected = project.gitBranch ?? null;
        if ((row.gitBranch ?? null) !== expected) problems.push(`${name} följer ${row.gitBranch ?? 'produktionsbranchen'}, väntat ${expected ?? 'produktionsbranchen'}`);
      }
      if (problems.length) warn('vercel-domains', `${project.project}: ${problems.join('; ')}`);
      else ok('vercel-domains', `${project.domains.join(', ')} → ${project.project} → ${environment.branch}`);
    }
    // What the domain serves, not the newest build: the project's current production target, or for a
    // branch-bound domain the deployment its alias points at (a rollback or promote shows up here).
    let served = null, source = null;
    if (project.target === 'production') {
      served = info.status === 200 ? info.body?.targets?.production ?? null : null;
      source = 'produktionsmålet';
    } else {
      const alias = await vercel(`/v4/aliases/${encodeURIComponent(project.domains[0])}`);
      const id = alias.body?.deploymentId ?? alias.body?.deployment?.id;
      if (alias.status === 200 && typeof id === 'string') {
        const deployment = await vercel(`/v13/deployments/${encodeURIComponent(id)}`);
        served = deployment.status === 200 ? deployment.body : null;
      }
      source = project.domains[0];
    }
    const servedSha = served?.meta?.githubCommitSha, servedRef = served?.meta?.githubCommitRef;
    if (typeof servedSha === 'string' && /^[a-f0-9]{7,40}$/i.test(servedSha)) observed.vercel = { servedCommit: servedSha.toLowerCase(), ...(typeof servedRef === 'string' && /^[\w./-]{1,200}$/.test(servedRef) ? { servedBranch: servedRef } : {}) };
    if (!served) warn('vercel-deploy', `${project.project}: deployen bakom ${source} kunde inte läsas`);
    else if (!servedSha) warn('vercel-deploy', `${project.project}: deployen bakom ${source} (${served.id ?? served.uid ?? 'okänt id'}) saknar Git-metadata, till exempel en låst REST-deploy; jämför commit för hand`);
    else if (servedRef !== environment.branch) warn('vercel-deploy', `${project.project}: ${source} serverar ${servedRef ?? 'okänd branch'} ${short(servedSha)}, inte ${environment.branch}`);
    else if (same(servedSha, head)) ok('vercel-deploy', `${project.project} serverar ${short(servedSha)} = origin/${environment.branch}`);
    else warn('vercel-deploy', `${project.project} serverar ${short(servedSha)}, origin/${environment.branch} är ${short(head)}`);
    const env = await vercel(`/v9/projects/${project.projectId}/env`);
    const entries = Array.isArray(env.body?.envs) ? env.body.envs : null;
    if (!entries) warn('vercel-env', `${project.project}: variabelnamnen kunde inte läsas (${env.status})`);
    else {
      // Only key, target and branch are kept; the value fields are dropped unread.
      const scoped = entries.filter(entry => Array.isArray(entry?.target) && entry.target.includes(project.target)
        && (project.gitBranch ? entry.gitBranch === project.gitBranch : !entry.gitBranch));
      const present = new Set(scoped.map(entry => entry.key).filter(key => typeof key === 'string'));
      const known = registryNames(registry, project.registryServices);
      if (known.missing.length) warn('vercel-env', `registret saknar posten ${known.missing.join(', ')}`);
      else {
        const unlisted = [...present].filter(name => !known.names.has(name)).sort();
        const stray = project.gitBranch ? entries.filter(entry => entry?.target?.includes('preview') && !entry.gitBranch).map(entry => entry.key).sort() : [];
        if (!unlisted.length && !stray.length) ok('vercel-env', `${present.size} namn i ${project.target}${project.gitBranch ? ` (${project.gitBranch})` : ''}, alla i registret`);
        else warn('vercel-env', `${project.project}: ${unlisted.length ? `utanför registret: ${unlisted.join(', ')}` : ''}${unlisted.length && stray.length ? '; ' : ''}${stray.length ? `branchlösa Preview-poster: ${stray.join(', ')}` : ''}`);
      }
    }
    const stores = await vercel('/v1/storage/stores');
    const store = (Array.isArray(stores.body?.stores) ? stores.body.stores : []).find(entry => entry?.id === environment.blob.storeId);
    if (stores.status !== 200) warn('blob-store', `lagren ${answered(stores)}`);
    else if (!store) warn('blob-store', `${environment.blob.store} (${environment.blob.storeId}) finns inte i teamet`);
    else {
      const summary = storeSummary(store);
      const connected = summary.projects.some(entry => entry.projectId === project.projectId);
      // Size, object count and connected projects as the store list reports them, with or without a Blob token.
      observed.blob = { ...observed.blob, ...defined({ size: summary.size, count: summary.count, region: summary.region, projects: summary.projects.length ? summary.projects.map(entry => entry.name ?? entry.projectId) : null }) };
      const name = summary.name ?? 'namnlöst';
      if (name !== environment.blob.store) warn('blob-store', `lagret ${environment.blob.storeId} heter ${name}, väntat ${environment.blob.store}`);
      else if (!connected) warn('blob-store', `${environment.blob.store} är inte kopplat till ${project.project} (token kan ändå vara handsatt; kontrollera BLOB_READ_WRITE_TOKEN)`);
      else ok('blob-store', `${environment.blob.store} kopplat till ${project.project}: ${formatBytes(summary.size)}, ${summary.count ?? 'okänt antal'} objekt`);
    }
  }

  // 4. Every path of the media register in the environment's store, by metadata lookup with the
  // environment's own token. A token of another store is never used: it would answer for that store.
  const tokenName = environment.blob.tokenVariable;
  const blobToken = deps.secrets.blobToken?.(tokenName) ?? null;
  const expectedStore = environment.blob.storeId.replace(/^store_/, '');
  const ownToken = blobToken && blobTokenStore(blobToken) === expectedStore;
  const headers = ownToken ? { Authorization: `Bearer ${blobToken}`, 'x-api-version': BLOB_API_VERSION, 'x-vercel-blob-store-id': expectedStore } : null;
  if (!blobPaths.length) skip('blob-paths', `${BLOB_INDEX} listar inga sökvägar`);
  else if (!blobToken) skip('blob-paths', `${absent(tokenName)}; registrets ${blobPaths.length} sökvägar i ${environment.blob.store} kontrolleras inte`);
  else if (!ownToken) warn('blob-paths', `${tokenName} ${blobTokenStore(blobToken) ? `hör till ett annat lager än ${environment.blob.store}` : 'har inte formen av en Blob-token'}; sökvägarna kontrolleras inte`);
  else {
    const absentPaths = [], wrongSize = [], unread = [];
    let found = 0;
    for (const file of blobPaths) {
      const response = await fetchJson(`${BLOB_API}?url=${encodeURIComponent(file.pathname)}`, headers);
      if (response.status === 404) absentPaths.push(file.logicalPath);
      else if (response.status !== 200) unread.push(`${file.logicalPath} (${answered(response)})`);
      else if (file.size !== null && response.body?.size !== file.size) wrongSize.push(`${file.logicalPath} (${Number.isInteger(response.body?.size) ? response.body.size : 'okänd'} byte, registret ${file.size})`);
      else found++;
    }
    // registryFound counts the paths that are present with the register's size.
    observed.blob = { ...observed.blob, registryPaths: blobPaths.length, registryFound: found };
    const problems = [absentPaths.length && `saknas: ${absentPaths.join(', ')}`, wrongSize.length && `annan storlek: ${wrongSize.join(', ')}`, unread.length && `kunde inte läsas: ${unread.join(', ')}`].filter(Boolean);
    // Every lookup refused points at the token or the request, not at the store's content.
    if (unread.length === blobPaths.length) problems.unshift(`inget uppslag lyckades; kontrollera ${tokenName} och Blob-API:ts version (${BLOB_API_VERSION})`);
    if (problems.length) warn('blob-paths', `${environment.blob.store}: ${problems.join('; ')}`);
    else ok('blob-paths', `${blobPaths.length} av ${blobPaths.length} sökvägar ur ${BLOB_INDEX} finns i ${environment.blob.store} med registrets storlek`);
  }

  // 4b. What the store holds: every object is listed page by page with the same token (pathname and size
  // only; no URL is kept) and counted per role under croupier/media/, per dealer, the video studio's
  // drafts under croupier/skapa/ and outside the contract.
  // A token of another store is skipped here; blob-paths already warns about it.
  if (!blobToken) skip('blob-contents', `${absent(tokenName)}; innehållet i ${environment.blob.store} räknas inte`);
  else if (!ownToken) skip('blob-contents', `${tokenName} hör inte till ${environment.blob.store}; innehållet räknas inte`);
  else {
    const tally = emptyTally();
    const cursors = new Set();
    let cursor = null, failed = null, repeated = false;
    for (let page = 0; page < BLOB_PAGES; page++) {
      const response = await fetchJson(`${BLOB_API}?limit=${BLOB_PAGE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, headers);
      if (response.status !== 200 || !Array.isArray(response.body?.blobs)) { failed = response; break; }
      tallyBlobObjects(response.body.blobs, tally);
      cursor = response.body.hasMore === true && typeof response.body.cursor === 'string' && response.body.cursor ? response.body.cursor : null;
      if (!cursor) break;
      // A cursor the API already handed out would list the same page again: stop instead of counting it twice.
      if (cursors.has(cursor)) { repeated = true; break; }
      cursors.add(cursor);
    }
    if (failed) warn('blob-contents', `${environment.blob.store}: listningen ${answered(failed)} efter ${tally.objects} objekt; innehållet räknas inte`);
    else if (repeated) warn('blob-contents', `${environment.blob.store}: listningen upprepade en cursor efter ${tally.objects} objekt; innehållet räknas inte`);
    else if (cursor) warn('blob-contents', `${environment.blob.store}: fler än ${BLOB_PAGES * BLOB_PAGE} objekt; räkningen avbröts och rapporteras inte`);
    else {
      observed.blob = { ...observed.blob, objects: tally.objects, bytes: tally.bytes, roles: orderedRoles(tally.roles), dealers: tally.dealers, skapa: tally.skapa, outside: tally.outside };
      const drafts = tally.skapa.objects ? `; videostudions utkast under ${SKAPA_PREFIX}: ${tally.skapa.objects} objekt (${formatBytes(tally.skapa.bytes)})` : '';
      const summary = `${environment.blob.store}: ${tally.objects} objekt, ${formatBytes(tally.bytes)}; ${describeRoles(tally)}${drafts}`;
      if (tally.outside.objects) warn('blob-contents', `${summary}; ${tally.outside.objects} objekt (${formatBytes(tally.outside.bytes)}) utanför ${MEDIA_PREFIX}${tally.outside.examples.length ? `, t.ex. ${tally.outside.examples.join(', ')}` : ''}`);
      else ok('blob-contents', `${summary}; inget utanför ${MEDIA_PREFIX}`);
    }
  }

  // 5. The migration ledger, through the same tool CI uses, as the readiness role. An address on
  // another endpoint is never queried: the manifest names the only database this environment owns.
  const url = databaseUrl(environment.neon.databaseUrlVariable);
  if (!url) skip('migration-ledger', absent(environment.neon.databaseUrlVariable));
  else {
    let host = null;
    try { host = new URL(url).hostname; } catch { host = null; }
    if (!host || !host.startsWith(environment.neon.endpoint)) warn('migration-ledger', `${environment.neon.databaseUrlVariable} pekar på ${host ? 'en annan endpoint' : 'en oläsbar adress'}, väntat ${environment.neon.endpoint}; ledgern läses inte`);
    else {
    const result = deps.run(process.execPath, ['tools/check-migration-readiness.mjs'], { CROUPIER_GAME_DATABASE_URL: url });
    const line = String(result?.stdout ?? '').split(/\r?\n/).map(row => row.trim()).find(row => row.startsWith('{'));
    // The tool's stderr carries only safe codes (migration_check_*); the first such code names the cause.
    const code = String(result?.stderr ?? '').split(/\r?\n/).map(row => row.trim()).find(row => /^migration_[a-z_]+(?: [a-z0-9,_-]+)?$/.test(row));
    let report = null;
    try { report = line ? JSON.parse(line) : null; } catch { report = null; }
    if (!report) warn('migration-ledger', `readiness gav inget läsbart svar (exit ${result?.status ?? 'okänd'}${code ? `, ${code}` : ''})`);
    else {
      const { database, appRole, readinessRole } = environment.neon;
      observed.neon = { ...(plain(report.database) ? { ledgerDatabase: report.database } : {}), ...(plain(report.role) ? { ledgerRole: report.role } : {}), ready: report.ready === true };
      const problems = [];
      if (report.database !== database) problems.push(`databas ${report.database ?? 'okänd'} ≠ ${database}`);
      // The readiness URL should use the read role. Until that role exists (ops/neon-game/roles), it is
      // the app role: a warning that says so, not an error.
      if (report.role === appRole && appRole !== readinessRole) problems.push(`readiness körde som approllen ${appRole}, inte läsrollen ${readinessRole} (finns läsrollen ännu inte i Neon, byt adressen när den skapats)`);
      else if (report.role !== readinessRole) problems.push(`roll ${report.role ?? 'okänd'} är varken läsrollen ${readinessRole} eller approllen ${appRole}`);
      if (report.ready !== true) problems.push(`ready ${String(report.ready)}`);
      if (Array.isArray(report.pending) && report.pending.length) problems.push(`väntande: ${report.pending.join(', ')}`);
      if (problems.length) warn('migration-ledger', problems.join('; '));
      else ok('migration-ledger', `${report.database} som ${report.role}: ledgern är i kapp (${Array.isArray(report.optionalPending) && report.optionalPending.length ? `valfria väntande: ${report.optionalPending.join(', ')}` : 'inga väntande'})`);
    }
    }
  }
  return findings;
}

// 0. Every store of the team against the manifest, once per run (the same memoized request the
// environments use). A blob store no environment owns is a warning (okänt lager); a store without a
// connected project is noted; size and object count are always reported. Integration rows (Neon) and
// other store types are listed, never judged. The findings carry the environment "team".
export async function checkBlobStores(manifest, { deps }) {
  const findings = [];
  const add = (status, detail) => findings.push({ environment: 'team', check: 'blob-stores', status, detail: redactSecrets(detail) });
  const { vercelToken } = deps.secrets;
  if (!vercelToken) { add('skipped', deps.secrets.missing?.(VERCEL_KEY) ?? `${VERCEL_KEY} saknas`); return { findings, stores: [] }; }
  let response;
  try { response = await deps.fetchJson(`${VERCEL_API}/v1/storage/stores?teamId=${encodeURIComponent(manifest.vercelTeam)}`, { Authorization: `Bearer ${vercelToken}` }); } catch { response = { status: 0, body: null }; }
  const rows = Array.isArray(response?.body?.stores) ? response.body.stores : null;
  if (response?.status !== 200 || !rows) { add('warning', `lagren ${answered(response ?? { status: 0 })}`); return { findings, stores: [] }; }
  const stores = rows.map(storeSummary).filter(store => store.id).map(store => ({ ...store, environment: storeEnvironment(store, manifest.environments) }));
  for (const store of stores.filter(store => store.type === 'blob')) {
    const name = store.name ?? 'namnlöst';
    const projects = store.projects.length ? `kopplat till ${store.projects.map(project => project.name ?? project.projectId).join(', ')}` : 'inget kopplat projekt';
    const facts = `${formatBytes(store.size)}, ${store.count ?? 'okänt antal'} objekt, ${store.region ?? 'okänd region'}, ${projects}${store.tokenExpired ? ', token utgången' : ''}`;
    if (!store.environment) add('warning', `okänt lager ${name} (${store.id}): ${facts}; ingen miljö i ${MANIFEST} äger det`);
    else add('ok', `${name} (${store.environment}): ${facts}`);
  }
  // Integration rows (Neon) and any other store type are listed, never judged: the manifest names blob stores only.
  const others = stores.filter(store => store.type !== 'blob');
  if (others.length) add('ok', `${others.length} övriga poster listas utan bedömning: ${others.map(store => `${store.name ?? store.id} (${store.type === 'integration' ? store.product ?? 'okänd produkt' : store.type}${store.environment ? `, ${store.environment}` : ''})`).join(', ')}`);
  return { findings, stores };
}

// One environment as Atlas reads it (tools/system-map/environments.py): the manifest's identity per
// provider plus what this run read, and the run's findings for the environment.
export function environmentReport(environment, findings, observed = {}) {
  const { vercel, neon, blob } = environment;
  const render = ['engine', 'director', 'gateway'].filter(kind => environment.render?.[kind]).map(kind => {
    const service = environment.render[kind];
    return defined({ kind, service: service.name, host: hostOf(service.url), serviceId: service.id, ...observed.render?.[kind] });
  });
  return {
    id: environment.id, label: typeof environment.label === 'string' ? environment.label : environment.id, branch: environment.branch, head: observed.head ?? null,
    vercel: defined({ project: vercel.project, domain: vercel.domains[0], projectId: vercel.projectId, domains: vercel.domains, target: vercel.target, gitBranch: vercel.gitBranch, ...observed.vercel }),
    render,
    neon: defined({ project: neon.project, branch: neon.branchId, database: neon.database, projectId: neon.projectId, endpoint: neon.endpoint, appRole: neon.appRole, readinessRole: neon.readinessRole, ...observed.neon }),
    blob: defined({ store: blob.store, storeId: blob.storeId, ...observed.blob }),
    findings: findings.map(({ check, status, detail }) => ({ check, status, detail })),
  };
}

// The --json/--report object: warnings in the form tools/check-all.mjs reads (file, line, category,
// detail), the environments, which branch each environment follows, and the team's stores (checkBlobStores).
export function buildReport(entries, team = { findings: [], stores: [] }) {
  const warning = (id, finding) => ({ file: null, line: null, category: finding.check, environment: id, detail: `${id}: ${finding.detail}` });
  const warnings = [...team.findings.filter(finding => finding.status === 'warning').map(finding => warning('team', finding)),
    ...entries.flatMap(entry => entry.findings.filter(finding => finding.status === 'warning').map(finding => warning(entry.id, finding)))];
  return { schemaVersion: 1, warnings, environments: entries, branches: entries.map(entry => ({ name: entry.branch, environment: entry.id })), stores: team.stores };
}

export function formatFindings(findings) {
  const mark = { ok: 'ok     ', warning: 'varning', skipped: 'hoppad ' };
  const lines = findings.map(finding => `${mark[finding.status]} ${finding.environment} ${finding.check}: ${finding.detail}`);
  const count = status => findings.filter(finding => finding.status === status).length;
  lines.push(`${count('ok')} ok, ${count('warning')} varningar, ${count('skipped')} hoppade`);
  return lines;
}

const FETCH_TIMEOUT_MS = 20000;

// GET with a timeout; a failed request is reported to the caller as status 0, never thrown.
async function defaultFetchJson(url, headers) {
  try {
    const response = await fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    const text = await response.text();
    let body = text;
    try { body = JSON.parse(text); } catch { /* non-JSON stays text */ }
    return { status: response.status, body };
  } catch { return { status: 0, body: null }; }
}

// Every request is a GET of the same team-wide or service-bound data, so a run reads each URL once
// (the store list is shared by every environment). The credential is part of the key: the same Blob
// lookup with another environment's token asks another store. The key stays in memory. The pages of a
// store's listing are read once each and carry every object's URL, so they are passed through, not kept.
export function memoized(fetchJson) {
  const cache = new Map();
  return (url, headers = {}) => {
    if (url.startsWith(`${BLOB_API}?limit=`)) return fetchJson(url, headers);
    const key = `${headers.Authorization ?? ''}
${url}`;
    if (!cache.has(key)) cache.set(key, fetchJson(url, headers));
    return cache.get(key);
  };
}

export async function main({ args = process.argv.slice(2), env = process.env, cwd = process.cwd(), read = path => readFileSync(path, 'utf8'),
  write = (path, text) => writeFileSync(path, text),
  fetchJson = defaultFetchJson, git = argv => spawnSync('git', argv, { cwd: repositoryRoot, encoding: 'utf8', windowsHide: true }),
  run = (command, argv, extra) => spawnSync(command, argv, { cwd: repositoryRoot, encoding: 'utf8', windowsHide: true, env: { ...env, ...extra } }),
  log = console.log } = {}) {
  let options, manifest, registry, file, blobPaths;
  const imageNames = new Map();
  try {
    options = parseArgs(args);
    // Manifest, registry, media register and Dockerfiles are the repository's; --env-file and --report
    // are the caller's paths. A Dockerfile the manifest names but the checkout lacks is a manifest error.
    const repository = path => read(resolve(repositoryRoot, path));
    manifest = loadManifest(repository);
    registry = JSON.parse(repository(REGISTRY));
    blobPaths = blobIndexPaths(JSON.parse(repository(BLOB_INDEX)));
    for (const environment of manifest.environments) for (const service of Object.values(environment.render ?? {})) {
      if (service?.dockerfile && !imageNames.has(service.dockerfile)) imageNames.set(service.dockerfile, dockerfileEnvNames(repository(service.dockerfile)));
    }
    // --keyless never reads the private file, so a missing one is no error there.
    file = options.envFile && !options.keyless ? parseEnvFile(read(resolve(cwd, options.envFile))) : new Map();
  } catch (error) { log(redactSecrets(error.message)); return 2; }
  // --keyless reads no credential at all, whatever the shell or env file holds. Under GitHub Actions
  // this tool never uses the Render key or a Blob token either. That only keeps the tool's own requests
  // local; the boundary is that the secrets do not exist in GitHub (docs/plans/MILJOER.md#nycklar-i-ci).
  const localNames = new Set([RENDER_KEY, ...manifest.environments.map(environment => environment.blob.tokenVariable)]);
  const localOnly = name => localNames.has(name) && env.GITHUB_ACTIONS === 'true';
  const secret = name => options.keyless || localOnly(name) ? null : (typeof env[name] === 'string' && env[name]) || file.get(name) || null;
  const secrets = { vercelToken: secret(VERCEL_KEY) ?? secret(VERCEL_KEY_ALTERNATIVE), renderKey: secret(RENDER_KEY), databaseUrl: name => secret(name), blobToken: name => secret(name),
    missing: name => {
      const note = localNames.has(name) ? RENDER_NOTE : KEYLESS_NOTE;
      if (options.keyless) return `${name} används inte (--keyless); ${note}`;
      if (localOnly(name)) return `${name} används inte i CI; ${note}`;
      return name === VERCEL_KEY ? `${VERCEL_KEY} (eller ${VERCEL_KEY_ALTERNATIVE}) saknas` : `${name} saknas`;
    } };
  const selected = manifest.environments.filter(environment => !options.environment || environment.id === options.environment);
  if (!selected.length) { log(`${USAGE}\nokänd miljö ${options.environment}; manifestet har ${manifest.environments.map(environment => environment.id).join(', ')}`); return 2; }
  const shared = memoized(fetchJson);
  // The team's stores first: the overview every environment's Blob row is read against.
  const team = await checkBlobStores(manifest, { deps: { fetchJson: shared, secrets } });
  const findings = [...team.findings];
  const entries = [];
  for (const environment of selected) {
    const observed = {};
    const own = await checkEnvironment(environment, { registry, team: manifest.vercelTeam, blobPaths, imageNames, observed, deps: { fetchJson: shared, git, run, secrets } });
    findings.push(...own);
    entries.push(environmentReport(environment, own, observed));
  }
  const report = buildReport(entries, team);
  if (options.report) write(resolve(cwd, options.report), `${JSON.stringify(report, null, 1)}\n`);
  if (options.json) log(JSON.stringify(report));
  else for (const line of formatFindings(findings)) log(line);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => { process.exitCode = code; }).catch(error => { console.error(redactSecrets(error.message)); process.exitCode = 2; });
}
