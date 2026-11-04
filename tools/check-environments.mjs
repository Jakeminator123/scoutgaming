#!/usr/bin/env node
// Read-only check that each environment hangs together: Git branch head against the deployed commit
// on Vercel and Render, the migration ledger in the environment's database, environment variable
// names per service against docs/environment-variables.json, the Blob store connected to the right
// project, and domain → project → branch. The expected identities come from tools/environments.json.
//
//   node tools/check-environments.mjs [--environment <id>] [--json] [--report <path>] [--env-file <path>] [--keyless]
//
// --json prints the findings as JSON instead of lines; --report also writes them as JSON to a file.
// Every deviation is a warning (exit 0); exit 2 only for an unusable manifest or arguments. Nothing
// is written anywhere. Credentials are read from the environment (VERCEL_TOKEN, RENDER_API_KEY and
// the database URL named per environment in the manifest), optionally from a private env file, and
// are used only for the request; names are reported, values never. A missing credential skips its
// checks with a note instead of failing. --keyless ignores every credential, so only the keyless
// checks run (branch head, public Render version and health, manifest); CI's unprotected job uses it.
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
const REGISTRY_CATEGORIES = ['required', 'firstBoot', 'conditional', 'managed', 'blocked'];
const VERCEL_API = 'https://api.vercel.com';
const RENDER_API = 'https://api.render.com/v1';
const USAGE = 'Usage: node tools/check-environments.mjs [--environment <id>] [--json] [--report <path>] [--env-file <path>] [--keyless]';
// Where the credentialed checks run when this run has no credential by design.
export const KEYLESS_NOTE = 'körs manuellt i GitHub Environment kretslopp-moln eller lokalt';
// RENDER_API_KEY is never a GitHub secret (full account access), so its checks run only on Jakob's machine.
export const RENDER_NOTE = 'körs lokalt';
const RENDER_KEY = 'RENDER_API_KEY';
const plain = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value);
const sha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const pathArgument = value => typeof value === 'string' && value !== '' && !value.startsWith('-');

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
    }
    const neon = environment?.neon;
    need(neon && plain(neon.project) && plain(neon.projectId) && plain(neon.branchId) && plain(neon.endpoint) && plain(neon.database) && plain(neon.role), `${at}.neon needs project, projectId, branchId, endpoint, database and role`);
    need(/^[A-Z][A-Z0-9_]*$/.test(String(neon?.databaseUrlVariable ?? '')), `${at}.neon.databaseUrlVariable must be an environment variable name`);
    need(environment?.blob && plain(environment.blob.store) && /^store_[A-Za-z0-9]+$/.test(String(environment.blob.storeId ?? '')), `${at}.blob needs store and storeId`);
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

const same = (deployed, head) => sha(head) && typeof deployed === 'string' && deployed.length >= 7 && head.startsWith(deployed.toLowerCase());
const short = value => (typeof value === 'string' ? value : '').slice(0, 12) || 'okänd';
const answered = response => response.status === 0 ? 'kunde inte nås' : `svarade ${response.status}`;
const RENDER_PAGE = 100;
const RENDER_PAGES = 10;

// deps: fetchJson(url, headers) → { status, body } (body parsed when JSON, else text; status 0 when the
// host could not be reached); git(args) → { status, stdout }; run(command, args, env) → { status,
// stdout, stderr } for the readiness tool; secrets: { vercelToken, renderKey, databaseUrl(name),
// missing?(name) → why a credential is absent (default "<name> saknas") }.
// Render environment groups are not read (none are used); a service that got its variables from a
// group would show them as missing here.
export async function checkEnvironment(environment, { registry, team, deps }) {
  const findings = [];
  const add = (check, status, detail) => findings.push({ environment: environment.id, check, status, detail: redactSecrets(detail) });
  const ok = (check, detail) => add(check, 'ok', detail);
  const warn = (check, detail) => add(check, 'warning', detail);
  const skip = (check, detail) => add(check, 'skipped', detail);
  const { vercelToken, renderKey, databaseUrl } = deps.secrets;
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

  // 2. Render: live version and health (public), then service settings, deploy and variable names (API).
  for (const kind of ['engine', 'director', 'gateway']) {
    const service = environment.render?.[kind];
    if (!service) continue;
    const check = `render-${kind}`;
    if (service.url) {
      const path = kind === 'engine' ? '/__cloud/version' : '/healthz';
      const version = await fetchJson(`${service.url}${path}`, {});
      if (version.status !== 200) warn(check, `${service.name}: ${service.url}${path} ${answered(version)}`);
      else if (kind === 'engine') {
        const deployed = version.body?.commitSha;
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
    if (problems.length) warn(`${check}-service`, `${service.name}: ${problems.join('; ')}`);
    else ok(`${check}-service`, `${service.name}: branch ${environment.branch}, autoDeploy ${body.autoDeploy ?? 'okänd'}, ${body.suspended ?? 'status okänd'}`);
    const deploys = await render(`/services/${service.id}/deploys?limit=1`);
    const deploy = Array.isArray(deploys.body) ? deploys.body[0]?.deploy : null;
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
    const missing = [...requiredNames(registry, [service.registryService])].filter(name => !present.has(name)).sort();
    if (!unlisted.length && !missing.length) ok(`${check}-env`, `${present.size} namn, alla i registret ${service.registryService}`);
    else warn(`${check}-env`, `${service.name}: ${missing.length ? `saknar ${missing.join(', ')}` : ''}${missing.length && unlisted.length ? '; ' : ''}${unlisted.length ? `utanför registret: ${unlisted.join(', ')}` : ''}`);
  }

  // 3. Vercel: project link, domains with their branch, latest deployment and variable names.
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
      const connected = JSON.stringify(store).includes(project.projectId);
      const name = store.name ?? 'namnlöst';
      if (name !== environment.blob.store) warn('blob-store', `lagret ${environment.blob.storeId} heter ${name}, väntat ${environment.blob.store}`);
      else if (!connected) warn('blob-store', `${environment.blob.store} är inte kopplat till ${project.project} (token kan ändå vara handsatt; kontrollera BLOB_READ_WRITE_TOKEN)`);
      else ok('blob-store', `${environment.blob.store} kopplat till ${project.project}`);
    }
  }

  // 4. The migration ledger, through the same tool CI uses, as the environment's own role. An address
  // on another endpoint is never queried: the manifest names the only database this environment owns.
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
      const problems = [];
      if (report.database !== environment.neon.database) problems.push(`databas ${report.database ?? 'okänd'} ≠ ${environment.neon.database}`);
      if (report.role !== environment.neon.role) problems.push(`roll ${report.role ?? 'okänd'} ≠ ${environment.neon.role}`);
      if (report.ready !== true) problems.push(`ready ${String(report.ready)}`);
      if (Array.isArray(report.pending) && report.pending.length) problems.push(`väntande: ${report.pending.join(', ')}`);
      if (problems.length) warn('migration-ledger', problems.join('; '));
      else ok('migration-ledger', `${report.database} som ${report.role}: ledgern är i kapp (${Array.isArray(report.optionalPending) && report.optionalPending.length ? `valfria väntande: ${report.optionalPending.join(', ')}` : 'inga väntande'})`);
    }
    }
  }
  return findings;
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
// (the store list is shared by every environment).
function memoized(fetchJson) {
  const cache = new Map();
  return (url, headers) => {
    if (!cache.has(url)) cache.set(url, fetchJson(url, headers));
    return cache.get(url);
  };
}

export async function main({ args = process.argv.slice(2), env = process.env, cwd = process.cwd(), read = path => readFileSync(path, 'utf8'),
  write = (path, text) => writeFileSync(path, text),
  fetchJson = defaultFetchJson, git = argv => spawnSync('git', argv, { cwd: repositoryRoot, encoding: 'utf8', windowsHide: true }),
  run = (command, argv, extra) => spawnSync(command, argv, { cwd: repositoryRoot, encoding: 'utf8', windowsHide: true, env: { ...env, ...extra } }),
  log = console.log } = {}) {
  let options, manifest, registry, file;
  try {
    options = parseArgs(args);
    // Manifest and registry are the repository's; --env-file and --report are the caller's paths.
    manifest = loadManifest(path => read(resolve(repositoryRoot, path)));
    registry = JSON.parse(read(resolve(repositoryRoot, REGISTRY)));
    // --keyless never reads the private file, so a missing one is no error there.
    file = options.envFile && !options.keyless ? parseEnvFile(read(resolve(cwd, options.envFile))) : new Map();
  } catch (error) { log(redactSecrets(error.message)); return 2; }
  // --keyless reads no credential at all, whatever the shell or env file holds. Under GitHub Actions
  // this tool never uses the Render key either. That only keeps the tool's own requests local; the
  // boundary is that the secret does not exist in GitHub (tools/system-map/README.md#miljöer-och-brancher).
  const localOnly = name => name === RENDER_KEY && env.GITHUB_ACTIONS === 'true';
  const secret = name => options.keyless || localOnly(name) ? null : (typeof env[name] === 'string' && env[name]) || file.get(name) || null;
  const secrets = { vercelToken: secret('VERCEL_TOKEN'), renderKey: secret(RENDER_KEY), databaseUrl: name => secret(name),
    missing: name => {
      const note = name === RENDER_KEY ? RENDER_NOTE : KEYLESS_NOTE;
      if (options.keyless) return `${name} används inte (--keyless); ${note}`;
      if (localOnly(name)) return `${name} används inte i CI; ${note}`;
      return `${name} saknas`;
    } };
  const selected = manifest.environments.filter(environment => !options.environment || environment.id === options.environment);
  if (!selected.length) { log(`${USAGE}\nokänd miljö ${options.environment}; manifestet har ${manifest.environments.map(environment => environment.id).join(', ')}`); return 2; }
  const findings = [];
  const shared = memoized(fetchJson);
  for (const environment of selected) findings.push(...await checkEnvironment(environment, { registry, team: manifest.vercelTeam, deps: { fetchJson: shared, git, run, secrets } }));
  if (options.report) write(resolve(cwd, options.report), `${JSON.stringify(findings, null, 1)}\n`);
  if (options.json) log(JSON.stringify(findings));
  else for (const line of formatFindings(findings)) log(line);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => { process.exitCode = code; }).catch(error => { console.error(redactSecrets(error.message)); process.exitCode = 2; });
}
