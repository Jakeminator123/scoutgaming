import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, readdir, rm, mkdir, stat } from 'node:fs/promises';
import { readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gatewayConfig } from './gateway-config.mjs';
import { gatewayEnvironment, parseGatewayConfig, prepareGatewayConfig, prepareGatewayRuntime } from './start-gateway.mjs';

const example = { OPENCLAW_API_KEY: 'test-only-gateway-secret', OPENCLAW_MODEL_API_KEY: 'test-only-provider-secret' };

async function fixture(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'croupier-gateway-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { ...example, OPENCLAW_STATE_DIR: dir, OPENCLAW_CONFIG_PATH: path.join(dir, 'openclaw.json') };
}

async function validateFixture(configPath, env) {
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  assert.equal(config.gateway.auth.mode, 'password');
  assert.equal(config.gateway.auth.password, '${OPENCLAW_GATEWAY_PASSWORD}');
  assert.equal(env.OPENCLAW_GATEWAY_PASSWORD, example.OPENCLAW_API_KEY);
  assert.equal(env.OPENCLAW_GATEWAY_TOKEN, undefined);
  assert.equal(env.OPENCLAW_CONFIG_READONLY, undefined);
}

function withGeneratedSocialRole(env) {
  const config = gatewayConfig(env);
  config.agents.entries['croupier-social'] = {
    name: 'Astrid social lab chat',
    workspace: path.join(env.OPENCLAW_STATE_DIR, 'workspaces', 'croupier-social'),
    agentDir: path.join(env.OPENCLAW_STATE_DIR, 'agents', 'croupier-social', 'agent'),
    model: { primary: 'lab-provider/gpt-6.1-sol', fallbacks: [] }, skills: [],
    memory: { search: { enabled: false } }, heartbeat: { every: '0m' },
    tools: { profile: 'minimal', deny: ['*'], elevated: { enabled: false } },
    thinkingDefault: 'low',
  };
  return config;
}

test('social retirement validates, backs up before replacing and preserves workspace/session files', async (t) => {
  const env = await fixture(t);
  const existing = withGeneratedSocialRole(env);
  existing.bindings = [{ agentId: 'croupier-chat', match: { channel: 'slack' } }];
  const social = existing.agents.entries['croupier-social'];
  const retainedFiles = [path.join(social.workspace, 'AGENTS.md'),
    path.join(social.agentDir, 'auth-profiles.json'),
    path.join(path.dirname(social.agentDir), 'sessions', 'test-session.json')];
  for (const file of retainedFiles) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, 'retained-social-state');
  }
  const original = `${JSON.stringify(existing)}\n`;
  await writeFile(env.OPENCLAW_CONFIG_PATH, original);
  const backupPath = `${env.OPENCLAW_CONFIG_PATH}.pre-social-retirement.bak`;
  const expected = structuredClone(existing);
  delete expected.agents.entries['croupier-social'];
  let validated = false, checkedBackup = false;
  const result = await prepareGatewayRuntime(env, {
    validateConfig: async (candidate, childEnv) => {
      await validateFixture(candidate, childEnv);
      assert.notEqual(candidate, env.OPENCLAW_CONFIG_PATH);
      assert.deepEqual(JSON.parse(await readFile(candidate, 'utf8')), expected);
      assert.equal(await readFile(env.OPENCLAW_CONFIG_PATH, 'utf8'), original);
      await assert.rejects(readFile(backupPath), { code: 'ENOENT' });
      validated = true;
    },
    onPhase: phase => {
      if (phase !== 'config-replace') return;
      assert.equal(validated, true);
      assert.equal(readFileSync(backupPath, 'utf8'), original);
      assert.equal(readFileSync(env.OPENCLAW_CONFIG_PATH, 'utf8'), original);
      checkedBackup = true;
    },
  });
  assert.equal(checkedBackup, true);
  assert.equal(result.action, 'retire-social');
  assert.equal(result.backupPath, backupPath);
  assert.deepEqual(JSON.parse(await readFile(result.configPath, 'utf8')), expected);
  if (process.platform !== 'win32') assert.equal((await stat(backupPath)).mode & 0o777, 0o600);
  for (const file of retainedFiles) assert.equal(await readFile(file, 'utf8'), 'retained-social-state');
  const filesBefore = await readdir(env.OPENCLAW_STATE_DIR);
  const bytes = await readFile(result.configPath, 'utf8');
  const retry = await prepareGatewayRuntime(env, { validateConfig: validateFixture });
  assert.equal(retry.action, 'reuse');
  assert.equal(retry.backupPath, null);
  assert.equal(await readFile(result.configPath, 'utf8'), bytes);
  assert.deepEqual(await readdir(env.OPENCLAW_STATE_DIR), filesBefore);
  assert.equal(filesBefore.some(name => name.endsWith('.tmp')), false);
});

test('retirement still initializes a missing speech workspace through the existing reconciliation', async (t) => {
  const env = await fixture(t);
  const existing = withGeneratedSocialRole(env);
  delete existing.agents.entries['croupier-speech'];
  await writeFile(env.OPENCLAW_CONFIG_PATH, JSON.stringify(existing));
  const result = await prepareGatewayConfig(env, { validateConfig: validateFixture });
  assert.equal(result.action, 'retire-social');
  const speech = result.config.agents.entries['croupier-speech'];
  assert.equal((await stat(speech.workspace)).isDirectory(), true);
  assert.equal((await stat(speech.agentDir)).isDirectory(), true);
  await assert.rejects(stat(existing.agents.entries['croupier-social'].workspace), { code: 'ENOENT' });
});

test('custom social roles and routing conflicts never reach validation or change disk config', async (t) => {
  const env = await fixture(t);
  for (const edit of [
    config => { config.agents.entries['croupier-social'].name = 'Human role'; },
    config => { config.bindings = [{ agentId: 'croupier-social', match: { channel: 'slack' } }]; },
  ]) {
    const config = withGeneratedSocialRole(env);
    edit(config);
    const original = JSON.stringify(config);
    await writeFile(env.OPENCLAW_CONFIG_PATH, original);
    await assert.rejects(prepareGatewayConfig(env, {
      validateConfig: async () => assert.fail('Conflicting config must not reach validation'),
    }), /social retirement conflict/);
    assert.equal(await readFile(env.OPENCLAW_CONFIG_PATH, 'utf8'), original);
    assert.deepEqual(await readdir(env.OPENCLAW_STATE_DIR), ['openclaw.json']);
  }
});

test('social retirement preserves the original on validation or backup failure', async (t) => {
  const env = await fixture(t);
  const original = JSON.stringify(withGeneratedSocialRole(env));
  await writeFile(env.OPENCLAW_CONFIG_PATH, original);
  await assert.rejects(prepareGatewayConfig(env, {
    validateConfig: async () => { throw new Error('test validation rejected'); },
  }), /validation rejected/);
  assert.equal(await readFile(env.OPENCLAW_CONFIG_PATH, 'utf8'), original);
  assert.deepEqual(await readdir(env.OPENCLAW_STATE_DIR), ['openclaw.json']);
  await mkdir(`${env.OPENCLAW_CONFIG_PATH}.pre-social-retirement.bak`);
  await assert.rejects(prepareGatewayConfig(env, { validateConfig: validateFixture }), /No configuration was replaced/);
  assert.equal(await readFile(env.OPENCLAW_CONFIG_PATH, 'utf8'), original);
  assert.equal((await readdir(env.OPENCLAW_STATE_DIR)).some(name => name.endsWith('.tmp')), false);
});

test('social retirement refuses competing writes during validation and after backup', async (t) => {
  for (const phase of ['validation', 'replacement']) {
    const env = await fixture(t);
    const original = JSON.stringify(withGeneratedSocialRole(env));
    const concurrent = JSON.stringify({ ...JSON.parse(original), customSetting: 'concurrent writer' });
    await writeFile(env.OPENCLAW_CONFIG_PATH, original);
    await assert.rejects(prepareGatewayConfig(env, {
      validateConfig: async (candidate, childEnv) => {
        await validateFixture(candidate, childEnv);
        if (phase === 'validation') await writeFile(env.OPENCLAW_CONFIG_PATH, concurrent);
      },
      onPhase: current => {
        if (phase === 'replacement' && current === 'config-replace') {
          assert.equal(readFileSync(`${env.OPENCLAW_CONFIG_PATH}.pre-social-retirement.bak`, 'utf8'), original);
          writeFileSync(env.OPENCLAW_CONFIG_PATH, concurrent);
        }
      },
    }), /configuration changed during startup/);
    assert.equal(await readFile(env.OPENCLAW_CONFIG_PATH, 'utf8'), concurrent);
    assert.equal((await readdir(env.OPENCLAW_STATE_DIR)).some(name => name.endsWith('.tmp')), false);
  }
});

test('startup maps the one secret to native password auth and removes retired read-only/token defaults', async (t) => {
  const env = await fixture(t);
  const child = gatewayEnvironment({ ...env, OPENCLAW_GATEWAY_TOKEN: 'stale-test-key', OPENCLAW_CONFIG_READONLY: '1' });
  assert.equal(child.OPENCLAW_GATEWAY_PASSWORD, example.OPENCLAW_API_KEY);
  assert.equal(child.OPENCLAW_GATEWAY_TOKEN, undefined);
  assert.equal(child.OPENCLAW_CONFIG_READONLY, undefined);
  assert.throws(() => gatewayEnvironment({ ...env, OPENCLAW_CONFIG_PATH: path.join(env.OPENCLAW_STATE_DIR, '..', 'outside.json') }), /inside/);
});

test('startup normalizes either credential name and drops the legacy child credential', async (t) => {
  const env = await fixture(t);
  const legacy = { ...env, OPENCLAWAPI_KEY: env.OPENCLAW_API_KEY };
  delete legacy.OPENCLAW_API_KEY;
  const child = gatewayEnvironment(legacy);
  assert.equal(child.OPENCLAW_API_KEY, example.OPENCLAW_API_KEY);
  assert.equal(child.OPENCLAW_GATEWAY_PASSWORD, example.OPENCLAW_API_KEY);
  assert.equal(child.OPENCLAWAPI_KEY, undefined);
  const canonical = gatewayEnvironment({ ...env, OPENCLAWAPI_KEY: 'obsolete-test-key' });
  assert.equal(canonical.OPENCLAW_GATEWAY_PASSWORD, example.OPENCLAW_API_KEY);
  assert.equal(canonical.OPENCLAWAPI_KEY, undefined);
  assert.throws(() => gatewayEnvironment({ ...legacy, OPENCLAW_API_KEY: '' }), /OPENCLAW_API_KEY/);
  const first = await prepareGatewayConfig(legacy, { validateConfig: validateFixture });
  const bytes = await readFile(first.configPath, 'utf8');
  const next = await prepareGatewayConfig(env, { validateConfig: validateFixture });
  assert.equal(next.action, 'reuse');
  assert.equal(await readFile(first.configPath, 'utf8'), bytes);
});

test('adding native model defaults backs up the exact previous config and preserves role choices', async (t) => {
  const env = await fixture(t);
  const existing = gatewayConfig(env);
  for (const agent of Object.values(existing.agents.entries)) delete agent.thinkingDefault;
  delete existing.agents.entries['croupier-speech'].models;
  for (const model of existing.models.providers['lab-provider'].models) {
    delete model.reasoning; delete model.compat;
  }
  const original = JSON.stringify(existing);
  await writeFile(env.OPENCLAW_CONFIG_PATH, original);
  const result = await prepareGatewayConfig(env, { validateConfig: validateFixture });
  assert.equal(result.action, 'reconcile-models');
  assert.ok(result.backupPath.endsWith('.pre-model-migration.bak'));
  assert.equal(await readFile(result.backupPath, 'utf8'), original);
  for (const [id, agent] of Object.entries(existing.agents.entries)) {
    assert.deepEqual(result.config.agents.entries[id].model, agent.model);
    assert.deepEqual(result.config.agents.entries[id].tools, agent.tools);
  }
  assert.equal((await prepareGatewayConfig(env, { validateConfig: validateFixture })).action, 'reuse');
});

test('startup reports validation phase without replacing the config on CLI failure', async (t) => {
  const env=await fixture(t);
  const phases=[];
  const first=await prepareGatewayConfig(env,{validateConfig:validateFixture});
  const original=await readFile(first.configPath,'utf8');
  await assert.rejects(prepareGatewayConfig(env,{
    onPhase:phase=>phases.push(phase),
    validateConfig:async()=>{throw Object.assign(Error('test-only-private detail'),{code:'GATEWAY_CONFIG_VALIDATION_FAILED'});},
  }),{code:'GATEWAY_CONFIG_VALIDATION_FAILED'});
  assert.deepEqual(phases,['environment','config-read','config-plan','config-validate']);
  assert.equal(await readFile(first.configPath,'utf8'),original);
});

test('first start seeds once; a native settings edit and its raw formatting survive the next start', async (t) => {
  const env = await fixture(t);
  const first = await prepareGatewayConfig(env, { validateConfig: validateFixture });
  assert.equal(first.action, 'seed');
  const saved = JSON.parse(await readFile(first.configPath, 'utf8'));
  saved.agents.entries['croupier-operator'].name = 'My real OpenClaw operator';
  saved.agents.entries['croupier-operator'].tools = { profile: 'minimal', allow: ['session_status'] };
  const edited = JSON.stringify(saved);
  await writeFile(first.configPath, edited);
  const next = await prepareGatewayConfig({ ...env, OPENCLAW_MODEL_ID: 'ignored-new-seed-default' }, { validateConfig: validateFixture });
  assert.equal(next.action, 'reuse');
  assert.equal(await readFile(first.configPath, 'utf8'), edited);
  assert.equal((await readdir(env.OPENCLAW_STATE_DIR)).some((name) => name.endsWith('.tmp')), false);
});

test('exact legacy migration keeps a private backup and does not alter workspace/session state', async (t) => {
  const env = await fixture(t);
  const old = gatewayConfig(env);
  old.gateway.auth = { mode: 'token', token: '${OPENCLAW_GATEWAY_TOKEN}' };
  old.gateway.controlUi = { enabled: false };
  delete old.agents.entries['croupier-operator'];
  delete old.agents.entries['croupier-speech'];
  delete old.agents.defaults;
  delete old.talk;
  old.tools.deny = ['*'];
  old.models.providers['lab-provider'].models=old.models.providers['lab-provider'].models.slice(0,1);
  for (const agent of Object.values(old.agents.entries)) delete agent.thinkingDefault;
  delete old.models.providers['lab-provider'].models[0].reasoning;
  delete old.models.providers['lab-provider'].models[0].compat;
  const original = `${JSON.stringify(old, null, 2)}\n`;
  await writeFile(env.OPENCLAW_CONFIG_PATH, original);
  const retainedDir = path.join(env.OPENCLAW_STATE_DIR, 'agents', 'croupier-chat', 'sessions');
  await mkdir(retainedDir, { recursive: true });
  const retainedFile = path.join(retainedDir, 'test-session.json');
  await writeFile(retainedFile, 'existing-session-state');
  const result = await prepareGatewayConfig(env, { validateConfig: validateFixture });
  assert.equal(result.action, 'migrate-legacy');
  assert.equal(await readFile(result.backupPath, 'utf8'), original);
  assert.equal(await readFile(retainedFile, 'utf8'), 'existing-session-state');
  assert.equal(result.config.gateway.controlUi.enabled, false);
  assert.equal((await prepareGatewayConfig(env, { validateConfig: validateFixture })).action, 'reuse');
});

test('adding explicit ownership backs up native config and preserves human tool/model choices', async (t) => {
  const env = await fixture(t);
  const existing = gatewayConfig(env);
  delete existing.agents.defaults;
  delete existing.talk;
  existing.agents.entries['croupier-operator'].tools = { profile: 'minimal', allow: ['session_status'] };
  const original = JSON.stringify(existing);
  await writeFile(env.OPENCLAW_CONFIG_PATH, original);
  const result = await prepareGatewayConfig(env, { validateConfig: validateFixture });
  assert.equal(result.action, 'reconcile-ownership');
  assert.equal(await readFile(result.backupPath, 'utf8'), original);
  assert.ok(result.backupPath.endsWith('.pre-ownership-migration.bak'));
  assert.deepEqual(result.config.agents.entries, existing.agents.entries);
  assert.deepEqual(result.config.models, existing.models);
  assert.equal((await prepareGatewayConfig(env, { validateConfig: validateFixture })).action, 'reuse');
});

test('adding the speech role preserves operator chat and retains the pre-speech config', async (t) => {
  const env = await fixture(t);
  const existing = gatewayConfig(env);
  delete existing.agents.entries['croupier-speech'];
  existing.agents.entries['croupier-chat'].name = 'Hand-edited lab chat';
  const original = JSON.stringify(existing);
  await writeFile(env.OPENCLAW_CONFIG_PATH, original);
  const result = await prepareGatewayConfig(env, { validateConfig: validateFixture });
  assert.equal(result.action, 'reconcile-speech');
  assert.ok(result.backupPath.endsWith('.pre-speech-migration.bak'));
  assert.equal(await readFile(result.backupPath, 'utf8'), original);
  assert.deepEqual(result.config.agents.entries['croupier-chat'], existing.agents.entries['croupier-chat']);
  assert.deepEqual(result.config.models, existing.models);
  assert.deepEqual(result.config.agents.entries['croupier-speech'].tools.deny, ['*']);
  assert.equal((await prepareGatewayConfig(env, { validateConfig: validateFixture })).action, 'reuse');
});

test('adding model candidates preserves older role backups and retries the same source safely', async (t) => {
  const env = await fixture(t);
  const existing = gatewayConfig(env);
  existing.models.providers['lab-provider'].models = existing.models.providers['lab-provider'].models.slice(0, 1);
  existing.agents.entries['croupier-chat'].name = 'Hand-edited lab chat';
  const original = JSON.stringify(existing);
  const legacyBackup = `${env.OPENCLAW_CONFIG_PATH}.pre-speech-migration.bak`;
  await writeFile(legacyBackup, 'earlier private configuration');
  await writeFile(env.OPENCLAW_CONFIG_PATH, original);
  const result = await prepareGatewayConfig(env, { validateConfig: validateFixture });
  assert.equal(result.action, 'reconcile-speech');
  assert.notEqual(result.backupPath, legacyBackup);
  assert.equal(await readFile(legacyBackup, 'utf8'), 'earlier private configuration');
  assert.equal(await readFile(result.backupPath, 'utf8'), original);
  assert.deepEqual(result.config.agents, existing.agents);
  assert.ok(result.config.models.providers['lab-provider'].models.some(model => model.id === 'gpt-6-luna'));
  assert.ok(result.config.models.providers['lab-provider'].models.some(model => model.id === 'gpt-6.1-sol'));
  await writeFile(env.OPENCLAW_CONFIG_PATH, original);
  const retry = await prepareGatewayConfig(env, { validateConfig: validateFixture });
  assert.equal(retry.backupPath, result.backupPath);
  assert.equal((await prepareGatewayConfig(env, { validateConfig: validateFixture })).action, 'reuse');
  assert.equal((await readdir(env.OPENCLAW_STATE_DIR)).some(name => name.endsWith('.tmp')), false);
});

test('a conflicting revision backup still prevents replacement of the current configuration', async (t) => {
  const env = await fixture(t);
  const existing = gatewayConfig(env);
  existing.models.providers['lab-provider'].models = existing.models.providers['lab-provider'].models.slice(0, 1);
  const original = JSON.stringify(existing);
  const prefix = `${env.OPENCLAW_CONFIG_PATH}.pre-speech-migration`;
  const revision = createHash('sha256').update(original).digest('hex');
  await writeFile(`${prefix}.bak`, 'earlier backup');
  await writeFile(`${prefix}.${revision}.bak`, 'conflicting revision backup');
  await writeFile(env.OPENCLAW_CONFIG_PATH, original);
  await assert.rejects(prepareGatewayConfig(env, { validateConfig: validateFixture }), /No configuration was replaced/);
  assert.equal(await readFile(env.OPENCLAW_CONFIG_PATH, 'utf8'), original);
  assert.equal(await readFile(`${prefix}.${revision}.bak`, 'utf8'), 'conflicting revision backup');
});

test('enabling and disabling the explicit dashboard origin changes only ingress policy', async (t) => {
  const env = await fixture(t);
  await prepareGatewayConfig(env, { validateConfig: validateFixture });
  const before = JSON.parse(await readFile(env.OPENCLAW_CONFIG_PATH, 'utf8'));
  before.agents.entries['croupier-chat'].name = 'Preserved name';
  await writeFile(env.OPENCLAW_CONFIG_PATH, JSON.stringify(before));
  const enabled = await prepareGatewayConfig({ ...env, OPENCLAW_DASHBOARD_ORIGIN: 'https://director.example.test' }, { validateConfig: validateFixture });
  assert.equal(enabled.action, 'reconcile-ingress');
  assert.equal(enabled.config.gateway.controlUi.enabled, true);
  assert.deepEqual(enabled.config.agents, before.agents);
  const disabled = await prepareGatewayConfig(env, { validateConfig: validateFixture });
  assert.equal(disabled.config.gateway.controlUi.enabled, false);
  assert.deepEqual(disabled.config.agents, before.agents);
});

test('a failed native CLI validation never replaces persisted configuration', async (t) => {
  const env = await fixture(t);
  await prepareGatewayConfig(env, { validateConfig: validateFixture });
  const before = await readFile(env.OPENCLAW_CONFIG_PATH, 'utf8');
  await assert.rejects(prepareGatewayConfig({ ...env, OPENCLAW_DASHBOARD_ORIGIN: 'https://director.example.test' }, {
    validateConfig: async () => { throw new Error('test validation rejected'); },
  }), /validation rejected/);
  assert.equal(await readFile(env.OPENCLAW_CONFIG_PATH, 'utf8'), before);
  assert.equal((await readdir(env.OPENCLAW_STATE_DIR)).some((name) => name.endsWith('.tmp')), false);
});

test('invalid persisted config or origin is never reset to a seed', async (t) => {
  const env = await fixture(t);
  const broken = '{ broken native configuration';
  await writeFile(env.OPENCLAW_CONFIG_PATH, broken);
  await assert.rejects(prepareGatewayConfig(env, { validateConfig: validateFixture }), /could not be parsed/);
  await assert.rejects(prepareGatewayConfig({ ...env, OPENCLAW_DASHBOARD_ORIGIN: 'http://public.example.test' }, { validateConfig: validateFixture }), /HTTPS/);
  assert.equal(await readFile(env.OPENCLAW_CONFIG_PATH, 'utf8'), broken);
  assert.deepEqual(await readdir(env.OPENCLAW_STATE_DIR), ['openclaw.json']);
  await writeFile(env.OPENCLAW_CONFIG_PATH, 'null');
  await assert.rejects(prepareGatewayConfig(env, { validateConfig: validateFixture }), /cannot be null/);
});

test('native JSON5 can be parsed by the bundled-parser seam without rewriting untouched content', async (t) => {
  const env = await fixture(t);
  const config = gatewayConfig(env);
  const raw = `// retained native operator comment\n${JSON.stringify(config)}`;
  await writeFile(env.OPENCLAW_CONFIG_PATH, raw);
  let parsed = false;
  const result = await prepareGatewayConfig(env, {
    parseConfig: (text) => { assert.equal(text, raw); parsed = true; return config; },
    validateConfig: async (file) => assert.equal(await readFile(file, 'utf8'), raw),
  });
  assert.equal(parsed, true);
  assert.equal(result.action, 'reuse');
  assert.equal(await readFile(env.OPENCLAW_CONFIG_PATH, 'utf8'), raw);
  assert.deepEqual(parseGatewayConfig('{"valid":"json"}'), { valid: 'json' });
});

test('a concurrent config writer is not overwritten during initial seeding', async (t) => {
  const env = await fixture(t);
  await assert.rejects(prepareGatewayConfig(env, {
    validateConfig: async () => { await writeFile(env.OPENCLAW_CONFIG_PATH, 'other-writer'); },
  }), { code: 'EEXIST' });
  assert.equal(await readFile(env.OPENCLAW_CONFIG_PATH, 'utf8'), 'other-writer');
});
