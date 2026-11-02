import { mkdir, readFile, writeFile, rename, lstat, link, unlink } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { dashboardOrigin, planGatewayConfig, requireGatewaySecrets, gatewayAuthenticationKey } from './gateway-config.mjs';
import { syncRuntimeBundle } from './runtime-bundle.mjs';
import { createSearchServer, openAiSearchKey } from './companion-search-server.mjs';
import { issueDashboardHandoff } from './dashboard-handoff.mjs';

const OPENCLAW_ENTRY = '/app/openclaw.mjs';

export function gatewayEnvironment(env) {
  requireGatewaySecrets(env);
  // Validate ingress before reading or writing any persisted configuration.
  dashboardOrigin(env);
  const stateDir = env.OPENCLAW_STATE_DIR || '/data/openclaw';
  const configPath = env.OPENCLAW_CONFIG_PATH || path.join(stateDir, 'openclaw.json');
  const relative = path.relative(stateDir, configPath);
  if (!path.isAbsolute(stateDir) || !path.isAbsolute(configPath) || relative === ''
    || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error('OPENCLAW_CONFIG_PATH must be a file inside the absolute OPENCLAW_STATE_DIR.');
  }
  const childEnv = {
    ...env,
    OPENCLAW_STATE_DIR: stateDir,
    OPENCLAW_CONFIG_PATH: configPath,
    OPENCLAW_API_KEY: gatewayAuthenticationKey(env).trim(),
    OPENCLAW_GATEWAY_PASSWORD: gatewayAuthenticationKey(env).trim(),
  };
  // This service now uses native editable config and one password credential.
  // Never let a retired image/environment default put it back into read-only mode.
  delete childEnv.OPENCLAW_CONFIG_READONLY;
  delete childEnv.OPENCLAW_GATEWAY_TOKEN;
  delete childEnv.OPENCLAWAPI_KEY;
  return childEnv;
}

export function parseGatewayConfig(raw) {
  try { return JSON.parse(raw); } catch {
    // Native OpenClaw also accepts JSON5. Use its pinned, already-bundled parser;
    // there is no package download or unrelated workspace dependency fallback.
    try { return createRequire('/app/package.json')('json5').parse(raw); } catch {
      throw new Error('Persisted OpenClaw configuration is invalid JSON/JSON5 or its bundled parser is unavailable.');
    }
  }
}

export async function validateGatewayConfig(configPath, env) {
  const validate = spawn(process.execPath, ['/app/openclaw.mjs', 'config', 'validate', '--json'], {
    env: { ...env, OPENCLAW_CONFIG_PATH: configPath }, stdio: 'ignore',
  });
  const validationCode = await new Promise((resolve, reject) => {
    validate.once('error', reject);
    validate.once('close', resolve);
  });
  if (validationCode !== 0) {
    throw Object.assign(new Error('OpenClaw rejected the configuration. Inspect config validation in the private service shell; the saved configuration was not replaced.'),
      { code: 'GATEWAY_CONFIG_VALIDATION_FAILED' });
  }
}

async function readExistingConfig(configPath) {
  try {
    const file = await lstat(configPath);
    if (!file.isFile() || file.isSymbolicLink()) throw new Error('OPENCLAW_CONFIG_PATH must be a regular file, not a symlink.');
    return await readFile(configPath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function preserveConfigBackup(backupPath, original) {
  const existing = await readExistingConfig(backupPath);
  if (existing !== null && existing !== original) {
    // Later reconciliations need their own backup. Retain the first migration
    // backup and use the exact source bytes to make retries idempotent.
    const revision = createHash('sha256').update(original).digest('hex');
    backupPath = `${backupPath.slice(0, -4)}.${revision}.bak`;
  }
  const candidate = `${backupPath}.${randomUUID()}.tmp`;
  try {
    // Publish only a fully written backup; an interrupted write must not leave
    // a truncated final backup which prevents the next startup from proceeding.
    await writeFile(candidate, original, { flag: 'wx', mode: 0o600 });
    try { await link(candidate, backupPath); } catch (error) {
      if (error.code !== 'EEXIST' || await readExistingConfig(backupPath) !== original) throw error;
    }
  } finally {
    await unlink(candidate).catch((error) => { if (error.code !== 'ENOENT') throw error; });
  }
  return backupPath;
}

export async function prepareGatewayConfig(env, {
  validateConfig = validateGatewayConfig,
  parseConfig = parseGatewayConfig,
  onPhase = () => {},
} = {}) {
  onPhase('environment');
  const gatewayEnv = gatewayEnvironment(env);
  const stateDir = gatewayEnv.OPENCLAW_STATE_DIR;
  const configPath = gatewayEnv.OPENCLAW_CONFIG_PATH;
  onPhase('config-read');
  await mkdir(path.dirname(configPath), { recursive: true, mode: 0o700 });
  const original = await readExistingConfig(configPath);
  let existing = null;
  if (original !== null) {
    try { existing = parseConfig(original); } catch {
      throw new Error('Persisted OpenClaw configuration could not be parsed. It has been left unchanged.');
    }
    if (existing === null) throw new Error('Persisted OpenClaw configuration cannot be null. It has been left unchanged.');
  }
  onPhase('config-plan');
  const plan = planGatewayConfig(existing, gatewayEnv);
  if (plan.action === 'reuse') {
    onPhase('config-validate');
    await validateConfig(configPath, gatewayEnv);
    return { ...plan, gatewayEnv, configPath, backupPath: null };
  }
  const candidate = `${configPath}.${randomUUID()}.tmp`;
  let backupPath = null;
  try {
    onPhase('config-write');
    await writeFile(candidate, `${JSON.stringify(plan.config, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    onPhase('config-validate');
    await validateConfig(candidate, gatewayEnv);
    onPhase('config-write');
    const needsSpeechDirectory = plan.action === 'reconcile-speech'
      || (plan.action === 'retire-social' && existing.agents.entries['croupier-speech'] === undefined);
    if (['seed', 'migrate-legacy'].includes(plan.action) || needsSpeechDirectory) {
      const agents = needsSpeechDirectory ? [plan.config.agents.entries['croupier-speech']]
        : Object.values(plan.config.agents.entries);
      for (const agent of agents) {
        await mkdir(agent.workspace, { recursive: true, mode: 0o700 });
        await mkdir(agent.agentDir, { recursive: true, mode: 0o700 });
      }
    }
    if (original === null) {
      // An exclusive link cannot overwrite a config created during validation.
      await link(candidate, configPath);
    } else {
      if (await readExistingConfig(configPath) !== original) {
        throw new Error('OpenClaw configuration changed during startup; refusing to overwrite it. Restart after the other writer finishes.');
      }
      if (['migrate-legacy', 'reconcile-ownership', 'reconcile-speech', 'reconcile-models', 'retire-social'].includes(plan.action)) {
        const suffix = { 'migrate-legacy': 'pre-dashboard-migration', 'reconcile-ownership': 'pre-ownership-migration',
          'reconcile-speech': 'pre-speech-migration',
          'reconcile-models': 'pre-model-migration', 'retire-social': 'pre-social-retirement' }[plan.action];
        backupPath = `${configPath}.${suffix}.bak`;
        try { backupPath = await preserveConfigBackup(backupPath, original); } catch {
          throw new Error('Could not safely preserve the Gateway configuration backup. No configuration was replaced.');
        }
      }
      onPhase('config-replace');
      if (await readExistingConfig(configPath) !== original) {
        throw new Error('OpenClaw configuration changed during startup; refusing to overwrite it. Restart after the other writer finishes.');
      }
      await rename(candidate, configPath);
    }
    return { ...plan, gatewayEnv, configPath, backupPath };
  } finally {
    await unlink(candidate).catch((error) => { if (error.code !== 'ENOENT') throw error; });
  }
}

export async function prepareGatewayRuntime(env, options = {}) {
  const prepared = await prepareGatewayConfig(env, options);
  options.onPhase?.('runtime-bundle');
  const bundle = await syncRuntimeBundle(prepared.config, prepared.gatewayEnv.OPENCLAW_STATE_DIR, options);
  return { ...prepared, bundle };
}

export async function startGateway({ onPhase = () => {} } = {}) {
  if (process.getuid?.() === 0) throw new Error('Gateway must run as an unprivileged user.');
  const { gatewayEnv, action, bundle, config } = await prepareGatewayRuntime(process.env, { onPhase });
  if (action === 'migrate-legacy') {
    console.info('Migrated the exact legacy lab configuration; a private backup was retained and agent state was preserved.');
  }
  if (action === 'retire-social') {
    console.info('Retired the exact generated social role; a private configuration backup was retained and workspace/session files were preserved.');
  }
  console.info(`Croupier runtime bundle: ${JSON.stringify(bundle)}`);
  // Private helper: existing credential, no native tools or public ingress.
  onPhase('helper-start');
  const search = createSearchServer({ directory: gatewayEnv.OPENCLAW_STATE_DIR,
    token: gatewayEnv.OPENCLAW_GATEWAY_PASSWORD, dashboardHandoff: () => issueDashboardHandoff(gatewayEnv), key: openAiSearchKey(gatewayEnv, config),
    enabled: gatewayEnv.LAB_COMPANION_WEB_ENABLED !== 'false' && gatewayEnv.LAB_COMPANION_ENABLED !== 'false' });
  search.on('error', () => console.error('Private companion search listener is unavailable.'));
  search.listen(18790, '0.0.0.0', () => console.info('Private companion search ready on 18790; budget 5 SEK/hour.'));
  onPhase('gateway-spawn');
  const gateway = spawn(process.execPath, [OPENCLAW_ENTRY, 'gateway', '--bind', 'lan'], {
    env: gatewayEnv, stdio: 'inherit',
  });
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => { search.close(); gateway.kill(signal); });
  gateway.once('error', () => { console.error('OpenClaw could not start.'); process.exitCode = 1; });
  gateway.once('exit', (code, signal) => { search.close(); process.exitCode = code ?? (signal ? 1 : 0); });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startGateway().catch((error) => {
    // Known validation messages are static. Filesystem/spawn errors can include
    // user data in their messages, so report only their standard error code.
    console.error(error.code ? `OpenClaw setup failed (${error.code}).` : error.message);
    process.exitCode = 1;
  });
}
