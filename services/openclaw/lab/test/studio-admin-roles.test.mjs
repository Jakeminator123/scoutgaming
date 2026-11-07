import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLabServer } from '../src/server.mjs';
import { createStudioOpenClawAdmin } from '../src/studio-admin.mjs';
import { readSettings } from '../src/settings.mjs';
import { OPENCLAW_ROLE_FILES, STUDIO_OPENCLAW_ADMIN_PATH, STUDIO_OPENCLAW_ADMIN_VERSION_HEADER, normalizeOpenClawRole, openClawToolChoice, openClawToolPolicy,
  validateOpenClawAdminWrite, validateOpenClawRolePatch } from '../../../../packages/director/studio-admin-contract.mjs';

const sha = text => createHash('sha256').update(text).digest('hex');
const model = { primary:'lab-provider/model-one', fallbacks:[] };
const seeded = { profile:'minimal', deny:['*'], elevated:{ enabled:false } };
const source = () => ({ valid:true, hash:'hmac-sha256:v1:before', config:{
  agents:{ entries:{
    'croupier-operator':{ model, workspace:'/data/openclaw/workspaces/croupier-operator', tools:structuredClone(seeded), skills:[] },
    'croupier-speech':{ model, workspace:'/data/openclaw/workspaces/croupier-speech', tools:structuredClone(seeded), skills:[] },
    'croupier-chat':{ model, tools:{ profile:'coding', allow:['exec'], byProvider:{ x:{ allow:['*'] } } }, skills:['Bad name!'] },
  } },
  gateway:{ auth:{ password:'PRIVATE_GATEWAY_SECRET' } },
  models:{ providers:{ 'lab-provider':{ apiKey:'PRIVATE_PROVIDER_SECRET', models:[{ id:'model-one' }] } } },
} });
// A synthetic Gateway: workspace files per role, config.get/config.patch on one revision.
function gateway({ files = {}, patchAck, setAck, onSet } = {}) {
  const calls = [], store = new Map(Object.entries(files));
  let config = source();
  const rpc = async (_, work) => work({ version:'2026.9.5', async call(method, params) {
    calls.push({ method, params });
    if (method === 'config.get') return structuredClone(config);
    if (method === 'agents.files.get') {
      const content = store.get(`${params.agentId}/${params.name}`);
      return { agentId:params.agentId, workspace:'/data/openclaw/workspaces/private', file:content === undefined
        ? { name:params.name, path:`/data/openclaw/workspaces/private/${params.name}`, missing:true }
        : { name:params.name, path:`/data/openclaw/workspaces/private/${params.name}`, missing:false, size:Buffer.byteLength(content), updatedAtMs:1, hash:sha(content), content } };
    }
    if (method === 'agents.files.set') {
      onSet?.(store);
      if (setAck) return setAck;
      store.set(`${params.agentId}/${params.name}`, params.content);
      return { ok:true, agentId:params.agentId, workspace:'/private', file:{ name:params.name, path:'/private', missing:false, hash:sha(params.content), content:params.content } };
    }
    if (method === 'config.patch') {
      if (patchAck) return patchAck(params);
      const change = JSON.parse(params.raw).agents.entries;
      for (const [id, value] of Object.entries(change)) {
        const entry = config.config.agents.entries[id];
        for (const [key, next] of Object.entries(value)) {
          if (key === 'tools') { for (const [toolKey, toolValue] of Object.entries(next)) { if (toolValue === null) delete entry.tools[toolKey]; else entry.tools[toolKey] = toolValue; } }
          else entry[key] = next;
        }
      }
      config = { ...config, hash:'hmac-sha256:v1:after' };
      return { ok:true, hash:config.hash, restart:{ ok:true }, config:structuredClone(config.config), changedPaths:['x'] };
    }
    throw new Error(`unexpected ${method}`);
  } });
  return { admin:createStudioOpenClawAdmin({ rpc, now:() => 1 }), calls, store };
}

test('contract: the three tool choices round-trip; seeded deny-all is Inget; anything else is custom', () => {
  for (const choice of ['none', 'read', 'write']) {
    const policy = openClawToolPolicy(choice), stored = Object.fromEntries(Object.entries(policy).filter(([, value]) => value !== null));
    assert.equal(openClawToolChoice(stored), choice);
  }
  assert.equal(openClawToolChoice(seeded), 'none');
  assert.deepEqual(openClawToolPolicy('read').allow, ['memory_get', 'memory_search', 'read']);
  assert.equal(openClawToolPolicy('write').fs.workspaceOnly, true, 'file tools stay in the role workspace');
  for (const choice of ['read', 'write']) assert.ok(!openClawToolPolicy(choice).allow.some(tool => ['exec', 'process', 'gateway', 'web_fetch', 'sessions_send'].includes(tool)));
  for (const tools of [{ profile:'coding', allow:['exec'] }, { ...openClawToolPolicy('read'), alsoAllow:['exec'] }, { ...openClawToolPolicy('read'), fs:{} },
    { ...openClawToolPolicy('read'), byProvider:{} }, undefined]) assert.equal(openClawToolChoice(tools), 'custom');
  assert.throws(() => openClawToolPolicy('everything'), { code:'openclaw_admin_invalid_request' });
});

test('contract: writes are closed; AGENTS.md, BOOTSTRAP.md, speech tools/skills and over-budget text are refused', () => {
  const file = { version:2, kind:'file', agentId:'croupier-operator', name:'SOUL.md', content:'Lugn.', expectedHash:null };
  assert.deepEqual(validateOpenClawRolePatch(file), file);
  assert.equal(validateOpenClawAdminWrite({ version:1, baseHash:'h', agentId:'croupier-chat', model }).version, 1);
  for (const input of [{ ...file, name:'AGENTS.md' }, { ...file, name:'BOOTSTRAP.md' }, { ...file, name:'../SOUL.md' }, { ...file, content:'x'.repeat(20001) },
    { ...file, expectedHash:'short' }, { ...file, extra:true }, { ...file, agentId:'other' },
    { version:2, kind:'tools', baseHash:'h', agentId:'croupier-speech', choice:'none' }, { version:2, kind:'tools', baseHash:'h', agentId:'croupier-director', choice:'read' },
    { version:2, kind:'tools', baseHash:'h', agentId:'croupier-operator', choice:'full' },
    { version:2, kind:'skills', baseHash:'h', agentId:'croupier-speech', skills:[] }, { version:2, kind:'skills', baseHash:'h', agentId:'croupier-chat', skills:['a', 'a'] },
    { version:2, kind:'skills', baseHash:'h', agentId:'croupier-chat', skills:['bad name'] }, { version:2, kind:'gateway', agentId:'croupier-chat' }]) {
    assert.throws(() => validateOpenClawAdminWrite(input), { code:'openclaw_admin_invalid_request' }, JSON.stringify(input).slice(0, 80));
  }
  assert.equal(validateOpenClawRolePatch({ ...file, content:'x'.repeat(20000) }).content.length, 20000);
});

test('version 1 is still the default read; version 2 adds files, tools and skills without paths or secrets', async () => {
  const g = gateway({ files:{ 'croupier-operator/SOUL.md':'Lugn och vänlig.', 'croupier-operator/AGENTS.md':'Instruktioner', 'croupier-speech/MEMORY.md':'x'.repeat(20001) } });
  const v1 = await g.admin.get({});
  assert.equal(v1.version, 1); assert.doesNotMatch(JSON.stringify(v1), /files|tools|skills/);
  assert.deepEqual(g.calls.map(call => call.method), ['config.get']);
  const v2 = await g.admin.get({}, { version:2 });
  assert.equal(v2.version, 2); assert.equal(v2.baseHash, v1.baseHash);
  assert.deepEqual(v2.agents.map(agent => agent.id), ['croupier-chat', 'croupier-operator', 'croupier-speech']);
  const operator = v2.agents.find(agent => agent.id === 'croupier-operator');
  assert.deepEqual(operator.files.map(file => file.name), OPENCLAW_ROLE_FILES);
  assert.deepEqual(operator.files[0], { name:'SOUL.md', missing:false, hash:sha('Lugn och vänlig.'), size:Buffer.byteLength('Lugn och vänlig.'), tooLarge:false, content:'Lugn och vänlig.' });
  assert.deepEqual(operator.files[1], { name:'IDENTITY.md', missing:true, hash:null, size:0, tooLarge:false, content:'' });
  assert.deepEqual(operator.tools, { choice:'none', profile:'minimal', allow:[], deny:['*'] });
  assert.deepEqual(operator.skills, []);
  const speechMemory = v2.agents.find(agent => agent.id === 'croupier-speech').files.find(file => file.name === 'MEMORY.md');
  assert.equal(speechMemory.tooLarge, true); assert.equal(speechMemory.content, null);
  const chat = v2.agents.find(agent => agent.id === 'croupier-chat');
  assert.equal(chat.tools.choice, 'custom'); assert.equal(chat.skills, 'custom');
  assert.doesNotMatch(JSON.stringify(v2), /PRIVATE|\/data\/openclaw|workspace|byProvider|apiKey|password/);
  for (const agent of v2.agents) assert.ok(normalizeOpenClawRole(agent), 'Admin accepts what Director sends');
});

test('a file save uses the read hash, writes only that file and is confirmed by reading it back', async () => {
  const g = gateway({ files:{ 'croupier-operator/SOUL.md':'Gammal.' } });
  const result = await g.admin.patch({ version:2, kind:'file', agentId:'croupier-operator', name:'SOUL.md', content:'Ny ton.', expectedHash:sha('Gammal.') }, {});
  assert.deepEqual(result, { saved:true, version:2, kind:'file', agentId:'croupier-operator', name:'SOUL.md', hash:sha('Ny ton.'), size:7, verifiedAt:'1970-01-01T00:00:00.001Z' });
  const set = g.calls.find(call => call.method === 'agents.files.set');
  assert.deepEqual(set.params, { agentId:'croupier-operator', name:'SOUL.md', content:'Ny ton.', expectedHash:sha('Gammal.') });
  assert.deepEqual(g.calls.map(call => call.method), ['config.get', 'agents.files.get', 'agents.files.set', 'agents.files.get']);
  // A missing file is created without expectedHash (the Gateway schema has no null).
  const created = await g.admin.patch({ version:2, kind:'file', agentId:'croupier-operator', name:'USER.md', content:'Jakob skriver.', expectedHash:null }, {});
  assert.equal(created.hash, sha('Jakob skriver.'));
  assert.equal(Object.hasOwn(g.calls.filter(call => call.method === 'agents.files.set')[1].params, 'expectedHash'), false);
});

test('a changed or newly created file is a conflict before any write; an unconfirmed write is uncertain', async () => {
  for (const [files, expectedHash] of [[{ 'croupier-operator/SOUL.md':'Ändrad av någon annan.' }, sha('Gammal.')], [{ 'croupier-operator/SOUL.md':'Skapad nyss.' }, null], [{}, sha('Gammal.')]]) {
    const g = gateway({ files });
    await assert.rejects(g.admin.patch({ version:2, kind:'file', agentId:'croupier-operator', name:'SOUL.md', content:'Ny.', expectedHash }, {}), { code:'openclaw_admin_conflict', statusCode:409 });
    assert.equal(g.calls.some(call => call.method === 'agents.files.set'), false);
  }
  const lost = gateway({ setAck:{ ok:true, agentId:'croupier-operator', file:{ name:'SOUL.md', hash:'0'.repeat(64) } } });
  await assert.rejects(lost.admin.patch({ version:2, kind:'file', agentId:'croupier-operator', name:'SOUL.md', content:'Ny.', expectedHash:null }, {}), { code:'openclaw_admin_save_uncertain' });
  const absent = gateway();
  await assert.rejects(absent.admin.patch({ version:2, kind:'file', agentId:'croupier-director', name:'SOUL.md', content:'Ny.', expectedHash:null }, {}), { code:'openclaw_admin_invalid_request' });
  assert.equal(absent.calls.some(call => call.method.startsWith('agents.files')), false, 'an unconfigured role is never touched');
});

test('the operator tool choice is one merge patch on the read revision with explicit array replacement', async () => {
  const g = gateway();
  const result = await g.admin.patch({ version:2, kind:'tools', baseHash:'hmac-sha256:v1:before', agentId:'croupier-operator', choice:'read' }, {});
  assert.deepEqual(result, { saved:true, version:2, kind:'tools', agentId:'croupier-operator', baseHash:'hmac-sha256:v1:after', choice:'read', restartScheduled:true, verifiedAt:'1970-01-01T00:00:00.001Z' });
  const patch = g.calls.find(call => call.method === 'config.patch').params;
  assert.equal(patch.baseHash, 'hmac-sha256:v1:before');
  assert.deepEqual(JSON.parse(patch.raw), { agents:{ entries:{ 'croupier-operator':{ tools:openClawToolPolicy('read') } } } });
  assert.deepEqual(patch.replacePaths, ['agents.entries.croupier-operator.tools.allow', 'agents.entries.croupier-operator.tools.alsoAllow', 'agents.entries.croupier-operator.tools.deny']);
  const back = await g.admin.patch({ version:2, kind:'tools', baseHash:'hmac-sha256:v1:after', agentId:'croupier-operator', choice:'none' }, {});
  assert.equal(back.choice, 'none');
  assert.equal((await g.admin.get({}, { version:2 })).agents.find(agent => agent.id === 'croupier-operator').tools.choice, 'none');
});

test('skills replace the role list; a stale revision or a mismatched answer never claims success', async () => {
  const g = gateway();
  const result = await g.admin.patch({ version:2, kind:'skills', baseHash:'hmac-sha256:v1:before', agentId:'croupier-operator', skills:['github', 'weather'] }, {});
  assert.deepEqual(result.skills, ['github', 'weather']);
  const patch = g.calls.find(call => call.method === 'config.patch').params;
  assert.deepEqual(JSON.parse(patch.raw), { agents:{ entries:{ 'croupier-operator':{ skills:['github', 'weather'] } } } });
  assert.deepEqual(patch.replacePaths, ['agents.entries.croupier-operator.skills']);
  const stale = gateway();
  await assert.rejects(stale.admin.patch({ version:2, kind:'skills', baseHash:'old', agentId:'croupier-operator', skills:[] }, {}), { code:'openclaw_admin_conflict' });
  assert.equal(stale.calls.some(call => call.method === 'config.patch'), false);
  const wrong = gateway({ patchAck:() => ({ ok:true, hash:'next', config:{ agents:{ entries:{ 'croupier-operator':{ skills:['other'] } } } } }) });
  await assert.rejects(wrong.admin.patch({ version:2, kind:'skills', baseHash:'hmac-sha256:v1:before', agentId:'croupier-operator', skills:['github'] }, {}), { code:'openclaw_admin_save_uncertain' });
});

test('Director answers version 2 only when Admin asks for it', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'croupier-openclaw-roles-'));
  const key = 'fixturepass', seen = [];
  const settings = readSettings({ env:{ LAB_DATA_DIR:dataDir, LAB_API_TOKEN:'synthetic-runtime-key', OPENCLAWAPI_KEY:key }, envFiles:[] });
  const { server } = await createLabServer({ settings:() => settings, studioAdmin:{ async get(_, options) { seen.push(options.version); return { fixture:true }; } } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(dataDir, { recursive:true, force:true }); });
  const url = `http://127.0.0.1:${server.address().port}${STUDIO_OPENCLAW_ADMIN_PATH}`;
  for (const value of [undefined, '2', '3']) {
    assert.equal((await fetch(url, { headers:{ Authorization:`Bearer ${key}`, ...(value ? { [STUDIO_OPENCLAW_ADMIN_VERSION_HEADER]:value } : {}) } })).status, 200);
  }
  assert.deepEqual(seen, [1, 2, 1]);
});
