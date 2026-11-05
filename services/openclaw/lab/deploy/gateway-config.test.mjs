import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { readYaml } from '../../../../test/fixtures/yaml-subset.mjs';
import { gatewayConfig, dashboardOrigin, planGatewayConfig, applyModelDefaults } from './gateway-config.mjs';

const example = {
  OPENCLAW_API_KEY: 'test-only-gateway-secret',
  OPENCLAW_MODEL_API_KEY: 'test-only-provider-secret',
  OPENCLAW_MODEL_ID: 'gpt-5.6-terra',
};

function withGeneratedSocialRole(env = example) {
  const config = gatewayConfig(env);
  const state = env.OPENCLAW_STATE_DIR || '/data/openclaw';
  config.agents.entries['croupier-social'] = {
    name: 'Astrid social lab chat',
    workspace: path.join(state, 'workspaces', 'croupier-social'),
    agentDir: path.join(state, 'agents', 'croupier-social', 'agent'),
    model: { primary: 'lab-provider/previous-model', fallbacks: [] }, skills: [],
    memory: { search: { enabled: false } }, heartbeat: { every: '0m' },
    tools: { profile: 'minimal', deny: ['*'], elevated: { enabled: false } },
  };
  return config;
}

test('retirement removes only the exact old generated social role and is idempotent', () => {
  for (const thinkingDefault of [undefined, 'low']) {
    const config = withGeneratedSocialRole();
    if (thinkingDefault) config.agents.entries['croupier-social'].thinkingDefault = thinkingDefault;
    config.agents.entries['custom-assistant'] = { name: 'Human role', model: 'other/model' };
    config.agents.entries['croupier-operator'].tools = { allow: ['session_status'] };
    config.bindings = [{ agentId: 'croupier-chat', match: { channel: 'slack' } }];
    const before = structuredClone(config);
    const expected = structuredClone(config);
    delete expected.agents.entries['croupier-social'];
    const result = planGatewayConfig(config, { ...example, OPENCLAW_MODEL_ID: 'changed-environment' });
    assert.deepEqual(result, { action: 'retire-social', config: expected });
    assert.deepEqual(config, before);
    assert.deepEqual(planGatewayConfig(result.config, example), { action: 'reuse', config: expected });
  }
});

test('absent social role leaves unrelated custom roles and bindings untouched', () => {
  const config = gatewayConfig(example);
  config.agents.entries['human-social'] = { name: 'Custom social assistant', model: 'other/model' };
  config.bindings = [{ agentId: 'human-social', match: { channel: 'slack' } }];
  assert.deepEqual(planGatewayConfig(config, example), { action: 'reuse', config });
});

test('customized social roles are conflicts and the input stays unchanged', () => {
  for (const edit of [
    social => { social.name = 'Human social role'; },
    social => { social.workspace = path.join(social.workspace, 'custom'); },
    social => { social.agentDir = path.dirname(social.agentDir); },
    social => { social.model.primary = ''; },
    social => { social.model = 'other/model'; },
    social => { social.model.fallbacks = ['other/model']; },
    social => { social.model.custom = true; },
    social => { social.skills = ['human-skill']; },
    social => { social.memory.search.enabled = true; },
    social => { social.heartbeat.every = '10m'; },
    social => { social.tools.profile = 'full'; },
    social => { social.tools.deny = ['*', 'extra']; },
    social => { social.tools.elevated.enabled = true; },
    social => { social.thinkingDefault = 'high'; },
    social => { social.identity = { name: 'Human persona' }; },
    social => { delete social.skills; },
  ]) {
    const config = withGeneratedSocialRole();
    edit(config.agents.entries['croupier-social']);
    const before = structuredClone(config);
    assert.throws(() => planGatewayConfig(config, example), /social retirement conflict/);
    assert.deepEqual(config, before);
  }
  const config = withGeneratedSocialRole();
  config.agents.entries['croupier-social'] = null;
  assert.throws(() => planGatewayConfig(config, example), /social retirement conflict/);
});

test('social routing, unknown references and shared state preserve the whole configuration', () => {
  for (const edit of [
    config => { config.bindings = [{ agentId: 'croupier-social', match: { channel: 'slack' } }]; },
    config => { config.agents.defaults.systemAgent.agentId = 'croupier-social'; },
    config => { config.talk.agentId = 'croupier-social'; },
    config => { config.agents.entries['croupier-chat'].subagents = { allowAgents: ['croupier-social'] }; },
    config => { config.customRouting = { targets: ['agent:croupier-social:main'] }; },
    config => { config.customRouting = { 'croupier-social': { enabled: true } }; },
    config => { config.agents.entries['custom'] = { workspace: path.dirname(config.agents.entries['croupier-social'].workspace) }; },
    config => { config.agents.entries['custom'] = { agentDir: path.join(config.agents.entries['croupier-social'].agentDir, 'nested') }; },
  ]) {
    const config = withGeneratedSocialRole();
    edit(config);
    const before = structuredClone(config);
    assert.throws(() => planGatewayConfig(config, example), /social retirement conflict.*routing references or shared state/);
    assert.deepEqual(config, before);
  }
});

test('canonical Gateway auth has precedence, legacy compatibility and explicit disablement', () => {
  const legacy = { OPENCLAWAPI_KEY: example.OPENCLAW_API_KEY, OPENCLAW_MODEL_API_KEY: example.OPENCLAW_MODEL_API_KEY, OPENCLAW_MODEL_ID: example.OPENCLAW_MODEL_ID };
  assert.deepEqual(gatewayConfig(legacy), gatewayConfig(example));
  assert.deepEqual(gatewayConfig({ ...example, OPENCLAWAPI_KEY: example.OPENCLAW_MODEL_API_KEY }), gatewayConfig(example));
  for (const key of ['', ' ', 'invalid\ncredential']) {
    assert.throws(() => gatewayConfig({ ...legacy, OPENCLAW_API_KEY: key }), /OPENCLAW_API_KEY|single line/);
  }
  assert.throws(() => gatewayConfig({ ...legacy, OPENCLAW_API_KEY: example.OPENCLAW_MODEL_API_KEY }), /different/);
});

test('Render blueprint and env template carry no secret value, share one Gateway credential and seed a model the Gateway accepts', async () => {
  const { services } = readYaml(await readFile(new URL('../render.yaml', import.meta.url), 'utf8'));
  const template = parseEnv(await readFile(new URL('../.env.example', import.meta.url), 'utf8'));
  const [director, gateway] = ['web', 'pserv'].map((type) => services.find((service) => service.type === type))
    .map((service) => ({ name: service.name, env: Object.fromEntries(service.envVars.map((row) => [row.key, row])) }));
  for (const name of [...Object.keys(director.env), ...Object.keys(gateway.env), ...Object.keys(template)]) {
    assert.notEqual(name, 'OPENCLAWAPI_KEY', 'only the canonical credential name is configured');
    if (!/_(?:KEY|TOKEN)$/.test(name)) continue;
    if (name in template) assert.equal(template[name], '', `${name} has no value in the template`);
    for (const { env } of [director, gateway]) if (env[name]) assert.equal(env[name].value, undefined, `${name} is never a blueprint value`);
  }
  // The Gateway credential is set privately on the Gateway; the Director reads that same variable.
  assert.equal(gateway.env.OPENCLAW_API_KEY.sync, 'false');
  assert.deepEqual(director.env.OPENCLAW_API_KEY.fromService, { name: gateway.name, type: 'pserv', envVarKey: 'OPENCLAW_API_KEY' });
  const model = gateway.env.OPENCLAW_MODEL_ID.value;
  assert.equal(template.OPENCLAW_MODEL_ID, model, 'the template seeds the blueprint model');
  assert.equal(gatewayConfig({ ...example, OPENCLAW_MODEL_ID: model }).agents.entries['croupier-director'].model.primary, `lab-provider/${model}`);
});

test('an unrelated inherited model key cannot configure the Gateway', () => {
  assert.throws(() => gatewayConfig({ OPENAI_API_KEY: 'inherited-test-only-key' }), /OPENCLAW_API_KEY/);
  assert.throws(() => gatewayConfig({ OPENCLAW_API_KEY: example.OPENCLAW_API_KEY, OPENAI_API_KEY: 'inherited-test-only-key' }), /OPENCLAW_MODEL_API_KEY/);
  assert.throws(() => gatewayConfig({ ...example, OPENCLAW_MODEL_API_KEY: example.OPENCLAW_API_KEY }), /different/);
});

test('generated configuration refers to secrets without writing their values', () => {
  const config = gatewayConfig(example);
  const serialized = JSON.stringify(config);
  assert.equal(serialized.includes(example.OPENCLAW_API_KEY), false);
  assert.equal(serialized.includes(example.OPENCLAW_MODEL_API_KEY), false);
  assert.equal(config.gateway.auth.mode, 'password');
  assert.equal(config.gateway.auth.password, '${OPENCLAW_GATEWAY_PASSWORD}');
  assert.equal(config.gateway.auth.token, undefined);
  assert.equal(config.models.providers['lab-provider'].apiKey.id, 'OPENCLAW_MODEL_API_KEY');
});

test('the seeded provider keeps the approved OpenAI base URL, model and API tuple', () => {
  const config = gatewayConfig(example);
  const provider = config.models.providers['lab-provider'];
  assert.equal(provider.baseUrl, 'https://api.openai.com/v1');
  assert.equal(provider.api, 'openai-responses');
  assert.deepEqual(provider.models.map(model => model.id), ['gpt-5.6-terra','gpt-5.4-mini','gpt-6-luna','gpt-6-sol','gpt-6.1-sol']);
  for (const agent of Object.values(config.agents.entries)) {
    assert.equal(agent.model.primary, 'lab-provider/gpt-5.6-terra');
    assert.deepEqual(agent.model.fallbacks, []);
  }
});

test('Astrid vision metadata requires an explicit gate and changes only Luna, Terra and Sol', () => {
  const config = gatewayConfig(example);
  for (const gate of [undefined, '', '0', 'true']) {
    assert.deepEqual(planGatewayConfig(config, { ...example, CROUPIER_SPEECH_VISION: gate }), { action: 'reuse', config });
  }
  const planned = planGatewayConfig(config, { ...example, CROUPIER_SPEECH_VISION: '1' });
  const expected = structuredClone(config);
  for (const id of ['gpt-6-luna', 'gpt-5.6-terra', 'gpt-6-sol', 'gpt-6.1-sol']) expected.models.providers['lab-provider'].models.find(model => model.id === id).input = ['text', 'image'];
  assert.deepEqual(planned, { action: 'reconcile-speech', config: expected });
  assert.deepEqual(config.models.providers['lab-provider'].models.map(model => model.input),
    [['text'], ['text'], ['text'], ['text'], ['text']], 'planning does not mutate saved configuration');
  assert.deepEqual(planGatewayConfig(planned.config, { ...example, CROUPIER_SPEECH_VISION: '1' }),
    { action: 'reuse', config: expected }, 'reconciliation is idempotent');
});

test('vision opt-in preserves human model metadata, other providers and role configuration', () => {
  const env = { ...example, CROUPIER_SPEECH_VISION: '1', OPENCLAW_MODEL_API: 'openai-completions',
    OPENCLAW_DASHBOARD_ORIGIN: 'https://director.example.test' };
  const config = gatewayConfig({ ...env, CROUPIER_SPEECH_VISION: '0' });
  const provider = config.models.providers['lab-provider'];
  Object.assign(provider.models.find(model => model.id === 'gpt-6-luna'), { name: 'Custom Luna label', input: ['image', 'text'], contextWindow: 100000 });
  provider.models.find(model => model.id === 'gpt-5.6-terra').name = 'Custom Terra label';
  provider.models.push({ id: 'custom-model', name: 'Other model', input: ['text'] });
  config.models.providers['human-provider'] = { ...structuredClone(provider), baseUrl: 'https://models.example.test/v1' };
  const before = structuredClone(config);
  const expected = structuredClone(config);
  expected.models.providers['lab-provider'].models.find(model => model.id === 'gpt-5.6-terra').input = ['text', 'image'];
  expected.models.providers['lab-provider'].models.find(model => model.id === 'gpt-6-sol').input = ['text', 'image'];
  expected.models.providers['lab-provider'].models.find(model => model.id === 'gpt-6.1-sol').input = ['text', 'image'];
  assert.deepEqual(planGatewayConfig(config, env), { action: 'reconcile-speech', config: expected });
  assert.deepEqual(config, before);
});

test('vision opt-in never changes a custom provider origin or non-OpenAI API', () => {
  for (const change of [
    { baseUrl: 'https://models.example.test/v1' },
    { baseUrl: 'https://api.openai.com/v1/proxy' },
    { api: 'anthropic-messages' },
    { api: 'google-generative-ai' },
  ]) {
    const config = gatewayConfig(example);
    Object.assign(config.models.providers['lab-provider'], change);
    assert.deepEqual(planGatewayConfig(config, { ...example, CROUPIER_SPEECH_VISION: '1' }), { action: 'reuse', config });
  }
});

test('chat cannot gain tools or share the presentation agent workspace', () => {
  const config = gatewayConfig(example);
  const director = config.agents.entries['croupier-director'];
  const chat = config.agents.entries['croupier-chat'];
  assert.notEqual(director.workspace, chat.workspace);
  assert.notEqual(director.agentDir, chat.agentDir);
  const operator = config.agents.entries['croupier-operator'];
  const speech = config.agents.entries['croupier-speech'];
  assert.notEqual(operator.workspace, chat.workspace);
  assert.notEqual(operator.agentDir, director.agentDir);
  assert.notEqual(speech.workspace, chat.workspace);
  assert.notEqual(speech.agentDir, director.agentDir);
  for (const agent of [director, chat, operator, speech]) {
    assert.deepEqual(agent.tools.deny, ['*']);
    assert.deepEqual(agent.model.fallbacks, []);
    assert.equal(agent.memory.search.enabled, false);
    assert.equal(agent.heartbeat.every, '0m');
  }
  assert.equal(config.tools.deny, undefined);
  assert.equal(config.gateway.controlUi.enabled, false);
  assert.equal(config.gateway.terminal.enabled, false);
  assert.equal(config.cron.enabled, false);
  assert.equal(config.gateway.http.endpoints.chatCompletions.enabled, true);
});

test('native dashboard uses one exact explicit HTTPS origin and no auth bypass', () => {
  const config = gatewayConfig({ ...example, OPENCLAW_DASHBOARD_ORIGIN: 'https://director.example.test/' });
  assert.equal(config.gateway.controlUi.enabled, true);
  assert.equal(config.gateway.controlUi.basePath, '/openclaw');
  assert.deepEqual(config.gateway.controlUi.allowedOrigins, ['https://director.example.test']);
  assert.equal(config.gateway.publicOrigin, 'https://director.example.test');
  assert.equal(config.gateway.controlUi.dangerouslyDisableDeviceAuth, undefined);
  assert.equal(config.gateway.controlUi.dangerouslyAllowHostHeaderOriginFallback, undefined);
  assert.equal(config.gateway.auth.allowTailscale, false);
  assert.deepEqual(config.gateway.auth.rateLimit, {
    maxAttempts: 10, windowMs: 60000, lockoutMs: 300000, exemptLoopback: false,
  });
  assert.equal(dashboardOrigin({}), null);
});

test('malformed, credential-bearing and plaintext public origins fail closed', () => {
  for (const origin of [
    'not-a-url', 'https:director.example.test', 'https://director.example.test/openclaw',
    'http://director.example.test', 'https://user:secret@director.example.test',
    'https://director.example.test?secret=example', 'https://director.example.test/#',
    'https://*.example.test', ' https://director.example.test', '   ',
  ]) {
    assert.throws(() => gatewayConfig({ ...example, OPENCLAW_DASHBOARD_ORIGIN: origin }), /DASHBOARD_ORIGIN/);
  }
});

test('loopback is an explicit local-only opt-in, never an automatic extra origin', () => {
  for (const origin of ['http://127.0.0.1:4188', 'http://localhost:4188', 'https://[::1]:4188']) {
    assert.throws(() => dashboardOrigin({ OPENCLAW_DASHBOARD_ORIGIN: origin }), /loopback/);
    assert.equal(dashboardOrigin({ OPENCLAW_DASHBOARD_ORIGIN: origin, OPENCLAW_DASHBOARD_ALLOW_LOOPBACK: 'true' }), origin);
  }
  assert.throws(() => dashboardOrigin({ OPENCLAW_DASHBOARD_ALLOW_LOOPBACK: 'maybe' }), /true or false/);
  assert.throws(() => dashboardOrigin({ OPENCLAW_DASHBOARD_ORIGIN: 'http://192.168.1.2:4188', OPENCLAW_DASHBOARD_ALLOW_LOOPBACK: 'true' }), /HTTPS/);
});

function legacyConfig(env = example) {
  const config = gatewayConfig(env);
  config.gateway.auth = { mode: 'token', token: '${OPENCLAW_GATEWAY_TOKEN}' };
  config.gateway.controlUi = { enabled: false };
  delete config.gateway.publicOrigin;
  delete config.agents.entries['croupier-operator'];
  delete config.agents.entries['croupier-speech'];
  delete config.agents.defaults;
  delete config.talk;
  config.tools.deny = ['*'];
  config.models.providers['lab-provider'].models=config.models.providers['lab-provider'].models.slice(0,1);
  for (const agent of Object.values(config.agents.entries)) delete agent.thinkingDefault;
  delete config.models.providers['lab-provider'].models[0].reasoning;
  delete config.models.providers['lab-provider'].models[0].compat;
  return config;
}

test('only the exact old generated configuration receives the legacy migration', () => {
  const legacy = legacyConfig({ ...example, OPENCLAW_MODEL_ID: 'original/model' });
  const before = structuredClone(legacy);
  const result = planGatewayConfig(legacy, { ...example, OPENCLAW_MODEL_ID: 'new/env-default' });
  assert.equal(result.action, 'migrate-legacy');
  assert.deepEqual(legacy, before);
  assert.equal(result.config.models.providers['lab-provider'].models[0].id, 'original/model');
  assert.equal(result.config.agents.entries['croupier-director'].model.primary, 'lab-provider/original/model');
  assert.equal(result.config.gateway.controlUi.enabled, false);
  assert.equal(result.config.tools.deny, undefined);
  assert.deepEqual(result.config.agents.entries['croupier-director'].tools.deny, ['*']);
  assert.deepEqual(result.config.agents.entries['croupier-chat'].tools.deny, ['*']);
  assert.deepEqual(result.config.agents.entries['croupier-operator'].tools.deny, ['*']);
  assert.deepEqual(result.config.agents.entries['croupier-speech'].tools.deny, ['*']);

  legacy.agents.entries['croupier-chat'].name = 'Human customized name';
  const custom = planGatewayConfig(legacy, example);
  assert.equal(custom.action, 'reconcile-speech');
  assert.equal(custom.config.agents.entries['croupier-chat'].name, 'Human customized name');
  assert.equal(custom.config.agents.entries['croupier-operator'], undefined);
  assert.deepEqual(custom.config.tools.deny, ['*']);
});

test('speech role reconciliation is additive, isolated, tool-denied and preserves operator-chat meaning', () => {
  const config = gatewayConfig(example);
  const chatBefore = structuredClone(config.agents.entries['croupier-chat']);
  delete config.agents.entries['croupier-speech'];
  config.agents.entries['croupier-chat'].model.primary = 'custom-provider/existing-model';
  const result = planGatewayConfig(config, { ...example, OPENCLAW_MODEL_ID: 'different-env-default' });
  assert.equal(result.action, 'reconcile-speech');
  const speech = result.config.agents.entries['croupier-speech'];
  assert.equal(speech.model.primary, 'custom-provider/existing-model');
  assert.deepEqual(speech.model.fallbacks, []);
  assert.deepEqual(speech.tools, { profile: 'minimal', deny: ['*'], elevated: { enabled: false } });
  assert.notEqual(speech.workspace, result.config.agents.entries['croupier-chat'].workspace);
  assert.notEqual(speech.agentDir, result.config.agents.entries['croupier-chat'].agentDir);
  assert.deepEqual({ ...result.config.agents.entries['croupier-chat'], model: chatBefore.model }, chatBefore);
});

test('speech role rejects model, tool or state-sharing drift without rewriting it', () => {
  for (const edit of [
    config => { config.agents.entries['croupier-speech'].model.primary = ''; },
    config => { config.agents.entries['croupier-speech'].model.fallbacks = ['other/fallback']; },
    config => { config.agents.entries['croupier-speech'].tools.deny = []; },
    config => { config.agents.entries['croupier-speech'].workspace = config.agents.entries['croupier-chat'].workspace; },
  ]) {
    const config = gatewayConfig(example); edit(config);
    const original = structuredClone(config);
    assert.throws(() => planGatewayConfig(config, example), /speech role conflict/);
    assert.deepEqual(config, original);
  }
});

test('native settings survive restart while removing dashboard opt-in closes ingress', () => {
  const env = { ...example, OPENCLAW_DASHBOARD_ORIGIN: 'https://director.example.test' };
  const config = gatewayConfig(env);
  config.agents.entries['croupier-operator'].tools = { profile: 'minimal', allow: ['session_status'] };
  config.gateway.terminal.enabled = true;
  config.models.providers['lab-provider'].models[0].name = 'Human-edited model label';
  const same = planGatewayConfig(config, env);
  assert.equal(same.action, 'reuse');
  assert.deepEqual(same.config, config);
  const closed = planGatewayConfig(config, example);
  assert.equal(closed.action, 'reconcile-ingress');
  assert.equal(closed.config.gateway.controlUi.enabled, false);
  assert.equal(closed.config.gateway.controlUi.allowedOrigins, undefined);
  assert.deepEqual(closed.config.agents, config.agents);
  assert.deepEqual(closed.config.models, config.models);
  assert.equal(closed.config.gateway.terminal.enabled, true);
});

test('missing system and Talk owners are filled without enabling tools or jobs', () => {
  const config = gatewayConfig(example);
  delete config.agents.defaults;
  delete config.talk;
  const before = structuredClone(config);
  const result = planGatewayConfig(config, example);
  assert.equal(result.action, 'reconcile-ownership');
  assert.deepEqual(config, before);
  assert.equal(result.config.agents.defaults.systemAgent.agentId, 'croupier-operator');
  assert.equal(result.config.talk.agentId, 'croupier-operator');
  assert.equal(result.config.cron.enabled, false);
  assert.deepEqual(result.config.tools, config.tools);
  assert.deepEqual(result.config.agents.entries, config.agents.entries);
  assert.equal(planGatewayConfig(result.config, example).action, 'reuse');
});

test('explicit human ownership and other Talk settings survive restarts', () => {
  const config = gatewayConfig(example);
  config.agents.defaults.systemAgent.agentId = 'croupier-chat';
  config.talk = { agentId: 'croupier-director', interruptOnSpeech: false };
  assert.deepEqual(planGatewayConfig(config, example), { action: 'reuse', config });
  delete config.agents.entries['croupier-operator'];
  delete config.agents.defaults;
  delete config.talk;
  assert.deepEqual(planGatewayConfig(config, example), { action: 'reuse', config });
});

test('unsafe legacy bypass flags are not silently accepted from a customized config', () => {
  for (const key of ['dangerouslyDisableDeviceAuth', 'dangerouslyAllowHostHeaderOriginFallback', 'allowInsecureAuth']) {
    const config = gatewayConfig(example);
    config.gateway.controlUi[key] = true;
    assert.throws(() => planGatewayConfig(config, example), /unsafe Control UI/);
  }
});

test('provider endpoint rejects accidental plaintext transport or embedded credentials', () => {
  for (const url of ['http://example.com/v1', 'https://secret@example.com/v1', 'https://example.com/v1?key=secret']) {
    assert.throws(() => gatewayConfig({ ...example, OPENCLAW_MODEL_BASE_URL: url }), /HTTPS API base URL/);
  }
  const custom = gatewayConfig({ ...example, OPENCLAW_MODEL_BASE_URL: 'https://models.example.test/v1', OPENCLAW_MODEL_ID: 'approved/model-1', OPENCLAW_MODEL_API: 'openai-completions' });
  assert.equal(custom.models.providers['lab-provider'].baseUrl, 'https://models.example.test/v1');
  assert.equal(custom.agents.entries['croupier-director'].model.primary, 'lab-provider/approved/model-1');
});


test('Sol 6.1 catalog reconciliation is additive and leaves all role choices and old metadata intact',()=>{
 for(const api of ['openai-responses','openai-completions']){
  const config=gatewayConfig({...example,OPENCLAW_MODEL_API:api});
  const provider=config.models.providers['lab-provider'];provider.models=provider.models.filter(m=>m.id!=='gpt-6.1-sol');
  provider.models[0].name='Human label';provider.models[0].contextWindow=123456;
  config.agents.entries['croupier-operator'].model.fallbacks=['lab-provider/gpt-6-luna'];
  const before=structuredClone(config),planned=planGatewayConfig(config,example);
  assert.equal(planned.action,'reconcile-speech');assert.deepEqual(config,before);
  assert.deepEqual(planned.config.agents,before.agents);assert.deepEqual(planned.config.gateway,before.gateway);
  assert.deepEqual(planned.config.models.providers['lab-provider'].models.slice(0,-1),before.models.providers['lab-provider'].models);
  const added=planned.config.models.providers['lab-provider'].models.at(-1);
  assert.equal(added.id,'gpt-6.1-sol'); assert.deepEqual(added.input,['text']);
  if(api==='openai-responses') assert.equal(added.reasoning,true);
  assert.deepEqual(planGatewayConfig(planned.config,example),{action:'reuse',config:planned.config});
 }
});

test('native reasoning defaults are bounded by role and preserve explicit inherited choices', () => {
  const config = gatewayConfig(example);
  assert.equal(config.agents.entries['croupier-operator'].thinkingDefault, 'high');
  assert.equal(config.agents.entries['croupier-chat'].thinkingDefault, 'medium');
  assert.equal(config.agents.entries['croupier-director'].thinkingDefault, 'low');
  const speech = config.agents.entries['croupier-speech'];
  assert.equal(speech.models['lab-provider/gpt-6-luna'].params.thinking, 'low');
  assert.equal(speech.models['lab-provider/gpt-6.1-sol'].params.thinking, 'high');
  speech.model.primary = 'lab-provider/gpt-6-luna';
  config.agents.entries['croupier-chat'].model.primary = 'lab-provider/gpt-6.1-sol';
  assert.deepEqual(planGatewayConfig(config, example), { action: 'reuse', config });
  for (const agent of Object.values(config.agents.entries)) delete agent.thinkingDefault;
  config.agents.defaults.thinkingDefault = 'xhigh';
  const before = structuredClone(config);
  assert.deepEqual(applyModelDefaults(config), before);
  delete config.agents.defaults.thinkingDefault;
  config.agents.entries['croupier-chat'].params = { thinking: 'high' };
  assert.equal(applyModelDefaults(config).agents.entries['croupier-chat'].thinkingDefault, undefined);
  assert.deepEqual(config.agents.entries['croupier-chat'].params, { thinking: 'high' });
  config.agents.entries['croupier-operator'].model.primary = 'human-provider/custom-model';
  config.agents.entries['croupier-speech'].model.primary = 'human-provider/custom-model';
  delete config.agents.entries['croupier-speech'].models;
  const custom = applyModelDefaults(config);
  assert.equal(custom.agents.entries['croupier-operator'].thinkingDefault, undefined);
  assert.equal(custom.agents.entries['croupier-speech'].models, undefined);
});
test('Sol 6.1 preserves custom metadata and does not add candidates to unrelated providers',()=>{
 const config=gatewayConfig(example),model=config.models.providers['lab-provider'].models.find(m=>m.id==='gpt-6.1-sol');
 Object.assign(model,{name:'Custom Sol',input:['text','image'],contextWindow:98765});
 assert.deepEqual(planGatewayConfig(config,example),{action:'reuse',config});
 for(const custom of [{baseUrl:'https://models.example.test/v1'},{baseUrl:'https://api.openai.com/v1/proxy'},{api:'anthropic-messages'}]){
  const copy=structuredClone(config),provider=copy.models.providers['lab-provider'];provider.models=provider.models.filter(m=>m.id!=='gpt-6.1-sol');Object.assign(provider,custom);
  assert.deepEqual(planGatewayConfig(copy,example),{action:'reuse',config:copy});
 }
});
