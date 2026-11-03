#!/usr/bin/env node
// Commit-pinned Render deploy for the registered services in render-services.json.
// Guards run before any write: the commit must be in a freshly fetched
// origin/<branch> of the service, production needs --production, and Render's
// own service record must match the registry. Never prints the key or bodies.
// API: https://api-docs.render.com/reference/create-deploy (POST {commitId, clearCache})
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://api.render.com/v1';
export const POLL_INTERVAL_MS = 30_000;
export const DEPLOY_TIMEOUT_MS = 25 * 60_000;
export const VERIFY_ATTEMPTS = 10;
const LIVE = 'live';
const FAILED = new Set(['build_failed', 'update_failed', 'pre_deploy_failed', 'canceled', 'deactivated']);
const SHA = /^[a-f0-9]{40}$/, SERVICE_ID = /^srv-[a-z0-9]{20}$/, DEPLOY_ID = /^dep-[a-z0-9]{20}$/;
const USAGE = 'usage: node tools/render-deploy.mjs --service <name|srv-id> --commit <40 hex> [--production] [--wait] [--dry-run] [--clear-cache]';

export class DeployError extends Error {
  constructor(code, exitCode = 1, detail = {}) { super(code); this.code = code; this.exitCode = exitCode; this.detail = detail; }
}
const refuse = (code, detail) => { throw new DeployError(code, 2, detail); };
const fail = (code, detail) => { throw new DeployError(code, 1, detail); };

export function loadRegistry(raw) {
  const registry = JSON.parse(raw);
  if (!/^tea-[a-z0-9]{20}$/.test(registry?.workspace ?? '') || !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(registry?.repository ?? '')) refuse('registry_invalid');
  const ids = new Set();
  for (const [name, entry] of Object.entries(registry.services ?? {})) {
    if (!/^[a-z0-9-]{1,64}$/.test(name) || !SERVICE_ID.test(entry?.id ?? '') || ids.has(entry.id) ||
      !['main', 'preview'].includes(entry.branch) || typeof entry.production !== 'boolean' ||
      entry.production !== (entry.branch === 'main') ||
      (entry.origin !== null && !/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(entry.origin ?? ''))) refuse('registry_invalid', { service: name });
    ids.add(entry.id);
  }
  if (!ids.size) refuse('registry_invalid');
  return registry;
}

export function resolveService(registry, wanted) {
  for (const [name, entry] of Object.entries(registry.services)) if (wanted === name || wanted === entry.id) return { name, ...entry };
  refuse('unknown_service', { service: wanted });
}

export function parseCommand(argv) {
  let values;
  try {
    ({ values } = parseArgs({ args: argv, strict: true, allowPositionals: false, options: {
      service: { type: 'string' }, commit: { type: 'string' }, production: { type: 'boolean', default: false },
      wait: { type: 'boolean', default: false }, 'dry-run': { type: 'boolean', default: false },
      'clear-cache': { type: 'boolean', default: false },
    } }));
  } catch { refuse('invalid_arguments'); }
  if (!values.service || !values.commit) refuse('invalid_arguments');
  if (!SHA.test(values.commit)) refuse('commit_must_be_40_hex');
  return { service: values.service, commit: values.commit, production: values.production, wait: values.wait,
    dryRun: values['dry-run'], clearCache: values['clear-cache'] };
}

// Real Git adapter. Fetch is the only network step; ancestry is read locally after it.
export function gitAdapter(cwd = REPO) {
  const run = (args) => promisify(execFile)('git', args, { cwd, encoding: 'utf8', windowsHide: true, timeout: 120_000 });
  return {
    async fetchBranch(branch) {
      try { await run(['fetch', '--quiet', '--no-tags', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`]); }
      catch { fail('git_fetch_failed', { branch }); }
    },
    async containsCommit(branch, sha) {
      try { await run(['cat-file', '-e', `${sha}^{commit}`]); } catch { return false; }
      try { await run(['merge-base', '--is-ancestor', sha, `refs/remotes/origin/${branch}`]); return true; }
      catch (error) { if (error.code === 1) return false; fail('git_ancestry_unreadable', { branch }); }
    },
    async envFiles() {
      const files = [];
      try { files.push(resolve((await run(['rev-parse', '--show-toplevel'])).stdout.trim(), '.env.local')); } catch {}
      try { files.push(resolve(dirname((await run(['rev-parse', '--path-format=absolute', '--git-common-dir'])).stdout.trim()), '.env.local')); } catch {}
      return [...new Set(files)];
    },
  };
}

// RENDER_API_KEY from the gitignored .env.local of this checkout or, in a
// worktree, of the main checkout. The value never leaves this function's caller.
export async function readRenderKey(files, readText = path => readFile(path, 'utf8')) {
  let malformed = false;
  for (const file of files) {
    let text;
    try { text = await readText(file); } catch { continue; }
    for (const line of text.split(/\r?\n/)) {
      const match = /^\s*(?:export\s+)?RENDER_API_KEY\s*=\s*(.*)$/.exec(line);
      if (!match) continue;
      const value = match[1].trim().replace(/^(['"])(.*)\1$/, '$2');
      if (/^[A-Za-z0-9_-]{16,256}$/.test(value)) return value;
      malformed = true;
    }
  }
  refuse(malformed ? 'render_key_invalid' : 'render_key_missing');
}

function renderClient({ fetchImpl, key }) {
  async function call(method, path, body) {
    let response;
    try {
      response = await fetchImpl(`${API}${path}`, { method, redirect: 'error', signal: AbortSignal.timeout(30_000),
        headers: { Authorization: `Bearer ${key}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}) });
    // A lost POST response may still have created the deploy: never retried.
    } catch { fail(method === 'POST' ? 'deploy_create_unconfirmed' : 'render_transport_failed', { method, path }); }
    // Error bodies are never read: they can echo request data.
    if (![200, 201, 202].includes(response?.status)) fail('render_http_failed', { method, path, status: response?.status });
    if (response.status === 202) return { status: 202, data: null };
    try { return { status: response.status, data: await response.json() }; }
    catch { fail('render_response_unreadable', { method, path }); }
  }
  return {
    service: id => call('GET', `/services/${id}`),
    createDeploy: (id, commitId, clearCache) => call('POST', `/services/${id}/deploys`, { commitId, clearCache: clearCache ? 'clear' : 'do_not_clear' }),
    deploy: (id, deployId) => call('GET', `/services/${id}/deploys/${deployId}`),
    recentDeploys: id => call('GET', `/services/${id}/deploys?limit=20`),
  };
}

const repoKey = url => typeof url === 'string' ? url.toLowerCase().replace(/\/+$/, '').replace(/\.git$/, '') : null;
function checkServiceRecord(record, entry, registry) {
  const data = record?.data;
  if (data?.id !== entry.id || data?.name !== entry.name || data?.ownerId !== registry.workspace ||
    repoKey(data?.repo) !== repoKey(registry.repository) || data?.branch !== entry.branch) refuse('service_record_mismatch', { service: entry.name });
  if (data.suspended !== 'not_suspended') refuse('service_suspended', { service: entry.name });
}

async function recentDeploys(render, entry) {
  const { data } = await render.recentDeploys(entry.id);
  if (!Array.isArray(data)) fail('render_response_unreadable', { path: 'deploys' });
  return data.map(row => row?.deploy).filter(deploy => DEPLOY_ID.test(deploy?.id ?? ''));
}
// A queued (202) create has no id: it is the deploy of this commit that was not listed before the POST.
async function locateDeploy(render, entry, commit, known) {
  return (await recentDeploys(render, entry)).find(deploy => deploy.commit?.id === commit && !known.has(deploy.id))?.id ?? null;
}
export const MAX_TRANSIENT_POLL_ERRORS = 3;
const transient = error => error?.code === 'render_transport_failed' ||
  (error?.code === 'render_http_failed' && (error.detail.status === 429 || error.detail.status >= 500));

async function cloudCheck(fetchImpl, origin, commit) {
  const get = async path => {
    try { return await fetchImpl(`${origin}${path}`, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(20_000), headers: { Accept: 'application/json' } }); }
    catch { return null; }
  };
  const version = await get('/__cloud/version');
  let commitSha = null;
  if (version?.status === 200) {
    try { const sha = String((await version.json())?.commitSha ?? '').toLowerCase(); commitSha = SHA.test(sha) ? sha : null; } catch {}
  } else await version?.body?.cancel().catch(() => {});
  const health = await get('/__cloud/health');
  await health?.body?.cancel().catch(() => {});
  return { commitSha, versionMatches: commitSha === commit, healthStatus: health?.status ?? null };
}

export async function runRenderDeploy(argv, {
  fetchImpl = fetch, git = gitAdapter(), registryText = () => readFile(resolve(REPO, 'tools/render-services.json'), 'utf8'),
  readText, sleep = ms => new Promise(done => setTimeout(done, ms)), now = Date.now, log = () => {},
} = {}) {
  const options = parseCommand(argv);
  const registry = loadRegistry(await registryText());
  const entry = resolveService(registry, options.service);
  const plan = { service: entry.name, serviceId: entry.id, commit: options.commit, branch: entry.branch,
    production: entry.production, clearCache: options.clearCache, wait: options.wait, dryRun: options.dryRun };
  if (entry.production && !options.production) refuse('production_flag_required', plan);
  if (!entry.production && options.production) refuse('production_flag_on_non_production_service', plan);

  await git.fetchBranch(entry.branch);
  if (!(await git.containsCommit(entry.branch, options.commit))) refuse('commit_not_in_branch', plan);
  log(`commit ${options.commit} is in origin/${entry.branch}`);

  const render = renderClient({ fetchImpl, key: await readRenderKey(await git.envFiles(), readText) });
  checkServiceRecord(await render.service(entry.id), entry, registry);
  log(`service ${entry.name} (${entry.id}) matches the registry and is running`);
  // A rerun after an unconfirmed create must not start a second deploy of the same commit.
  const before = await recentDeploys(render, entry);
  const inFlight = before.find(deploy => deploy.commit?.id === options.commit && deploy.status !== LIVE && !FAILED.has(deploy.status));
  if (inFlight) refuse('same_commit_deploy_in_progress', { ...plan, deployId: inFlight.id, status: inFlight.status });
  if (options.dryRun) {
    log(`dry run: would POST /v1/services/${entry.id}/deploys commitId=${options.commit} clearCache=${options.clearCache ? 'clear' : 'do_not_clear'}`);
    return { ...plan, result: 'dry_run' };
  }

  const startedAt = now();
  const created = await render.createDeploy(entry.id, options.commit, options.clearCache);
  let deployId = DEPLOY_ID.test(created.data?.id ?? '') ? created.data.id : null;
  if (created.data && created.data.commit?.id && created.data.commit.id !== options.commit) fail('deploy_commit_mismatch', plan);
  log(deployId ? `deploy ${deployId} created` : 'deploy accepted (queued)');
  if (!options.wait) return { ...plan, deployId, result: 'created' };

  const deadline = startedAt + DEPLOY_TIMEOUT_MS, known = new Set(before.map(deploy => deploy.id));
  let status = created.data?.status ?? null, errors = 0;
  while (status !== LIVE) {
    if (now() >= deadline) fail('deploy_wait_timeout', { ...plan, deployId, status });
    await sleep(POLL_INTERVAL_MS);
    let data;
    try {
      if (!deployId) { deployId = await locateDeploy(render, entry, options.commit, known); if (!deployId) continue; }
      ({ data } = await render.deploy(entry.id, deployId));
      errors = 0;
    } catch (error) {
      // A blip while polling says nothing about the deploy itself; keep polling within the window.
      if (!transient(error) || ++errors > MAX_TRANSIENT_POLL_ERRORS) throw error;
      log(`poll failed (${error.detail.status ?? 'transport'}), retrying`);
      continue;
    }
    if (data?.commit?.id !== options.commit) fail('deploy_commit_mismatch', { ...plan, deployId });
    if (data.status !== status) log(`deploy ${deployId} status ${data.status}`);
    status = data.status;
    if (FAILED.has(status)) fail('deploy_failed', { ...plan, deployId, status });
  }
  if (!entry.origin) return { ...plan, deployId, result: 'live', cloudCheck: 'no_public_version_endpoint' };

  // Render may overlap the old and new instance briefly after live.
  let check;
  for (let attempt = 1; attempt <= VERIFY_ATTEMPTS; attempt += 1) {
    check = await cloudCheck(fetchImpl, entry.origin, options.commit);
    if (check.versionMatches && check.healthStatus === 200) {
      log(`${entry.origin}/__cloud/version reports ${check.commitSha}; /__cloud/health 200`);
      return { ...plan, deployId, result: 'live_verified' };
    }
    if (attempt < VERIFY_ATTEMPTS) await sleep(POLL_INTERVAL_MS);
  }
  fail('cloud_check_failed', { ...plan, deployId, reportedCommit: check.commitSha, healthStatus: check.healthStatus });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--help')) { console.log(USAGE); process.exit(0); }
  runRenderDeploy(process.argv.slice(2), { log: line => console.log(`render-deploy: ${line}`) })
    .then(result => console.log(JSON.stringify(result)))
    .catch(error => {
      const known = error instanceof DeployError;
      console.error(`render-deploy: ${known && error.exitCode === 2 ? 'refused' : 'failed'} ${known ? error.code : 'unexpected_error'}`);
      if (known && Object.keys(error.detail).length) console.error(JSON.stringify(error.detail));
      if (known && error.code === 'invalid_arguments') console.error(USAGE);
      process.exitCode = known ? error.exitCode : 1;
    });
}
