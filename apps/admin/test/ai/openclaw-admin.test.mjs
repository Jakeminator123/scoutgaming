import { fixtureDatabaseUrl } from '../../../../test/fixtures/database-url.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { createOpenClawAdminApi } from '../../lib/openclaw-admin.mjs';
import { createStudioNativeAuth } from '../../../../packages/studio-access/studio-native-auth.mjs';
import { nativeStudioAdminConfiguration } from '../../lib/studio-native-runtime.mjs';

const publicOrigin = 'https://public.example.invalid', labOrigin = 'https://studio.example.invalid';
const unified = nativeStudioAdminConfiguration({
  CROUPIER_PUBLIC_ORIGIN:publicOrigin,
  CROUPIER_STUDIO_ENVIRONMENT_ID:'fixture', CROUPIER_STUDIO_WORKSPACE_ID:'croupier',
  CROUPIER_GAME_DATABASE_URL:fixtureDatabaseUrl('postgres://fixture.neon.tech/fixture?sslmode=require', 'fixture') });
// Configuration is always unified now; the public-rewrite test below still exercises the
// retired two-origin shape that the request normalizer reconciles, so it is built explicitly.
const config = Object.freeze(Object.fromEntries(Object.entries({ ...unified, allowedOrigins:[publicOrigin, labOrigin],
  publicHosts:[new URL(publicOrigin).host, new URL(labOrigin).host] }).filter(([key]) => key !== 'unifiedUi')));
const scope = { environment:'fixture', workspaceId:'croupier' }, key = 'fixturepass';
const model = { primary:'lab-provider/model-one', fallbacks:['lab-provider/model-two'] };
const snapshot = { version:1, baseHash:'hmac-sha256:v1:fixture', gateway:{ connected:true, version:'2026.9.5', applied:true },
  agents:[{ id:'croupier-director', model }], models:[{ id:model.primary, provider:'lab-provider' }, { id:model.fallbacks[0], provider:'lab-provider' }] };
const patch = { version:1, baseHash:snapshot.baseHash, agentId:'croupier-director', model };
const request = (method = 'GET', body = patch, headers = {}, url = `${publicOrigin}/admin-app/api/openclaw/admin`) => new Request(url, {
  method, headers:{ cookie:'bo_jwt=synthetic-session', ...(method === 'PATCH' ? { origin:publicOrigin, 'sec-fetch-site':'same-origin', 'content-type':'application/json' } : {}), ...headers },
  ...(method === 'PATCH' ? { body:JSON.stringify(body) } : {}) });
function fixture({ authorize = async () => ({ user:'operator', role:'admin', scope }), response = snapshot, status = 200, settings, transport } = {}) {
  const calls = [];
  const api = createOpenClawAdminApi({ config, authorize, settings:settings ?? (() => ({ remoteUrl:'https://croupier-lab-director.onrender.com', gatewayKey:key, remoteToken:'synthetic-runtime-token' })),
    fetchImpl:async (url, options) => { calls.push({ url, options }); if (transport) return transport(url, options);
      return Response.json(response, { status }); } });
  return { api, calls };
}

test('authorized native admin reads only projected fields and sends no browser cookies to canonical Director', async () => {
  const f = fixture({ response:{ ...snapshot, password:key, config:{ providerKey:'PRIVATE_PROVIDER_KEY' }, gateway:{ ...snapshot.gateway, deviceToken:'PRIVATE_DEVICE_TOKEN' },
    models:snapshot.models.map(value => ({ ...value, apiKey:'PRIVATE_PROVIDER_KEY' })) } });
  const result = await f.api.handle(request());
  assert.equal(result.status, 200); assert.deepEqual(await result.json(), { ...snapshot, openaiKeyConfigured: Boolean(process.env.OPENAI_API_KEY) });
  assert.equal(f.calls[0].url, 'https://croupier-lab-director.onrender.com/api/studio/openclaw/admin');
  assert.deepEqual(f.calls[0].options.headers, { Authorization:`Bearer ${key}`, 'x-studio-openclaw-admin-version':'2' });
  assert.equal(f.calls[0].options.redirect, 'error'); assert.equal(f.calls[0].options.cache, 'no-store');
  assert.equal(result.headers.get('cache-control'), 'private, no-store');
});

test('real native JWT is rechecked against account password fingerprint and epoch before remote access', async () => {
  const now = 2000000, secret = 'a'.repeat(64), user = { id:'7', username:'operator', salt:'fixture-salt', hash:'c'.repeat(128), role:'admin' };
  let epoch = 2;
  const stamp = () => createHash('sha256').update(`${user.salt}:${user.hash}`).digest('hex');
  const boDb = { prepare(sql) { return { async all(...args) {
    if (sql.includes('LEFT JOIN bo_auth_epochs')) return user.username.toLowerCase() === args[0] ? [{ ...user, epoch }] : [];
    return [user];
  }, async get() {
    if (sql.includes('FROM meta')) return { v:secret };
    if (sql.includes('FROM bo_auth_epochs')) return { epoch };
    return user;
  } }; } };
  const authorize = createStudioNativeAuth({ boDb, scope, now:() => now });
  const pieces = [{ alg:'HS256', typ:'JWT' }, { aud:'backoffice', sub:user.username, role:'admin', source_stamp:stamp(), auth_epoch:epoch, exp:(now + 60000) / 1000 }]
    .map(value => Buffer.from(JSON.stringify(value)).toString('base64url'));
  const token = `${pieces.join('.')}.${createHmac('sha256', Buffer.from(secret, 'hex')).update(pieces.join('.')).digest('base64url')}`;
  const f = fixture({ authorize });
  assert.equal((await f.api.handle(request('GET', null, { cookie:`bo_jwt=${token}` }))).status, 200);
  epoch++;
  assert.equal((await f.api.handle(request('GET', null, { cookie:`bo_jwt=${token}` }))).status, 401);
  assert.equal(f.calls.length, 1);
});

test('unknown, player and missing sessions cannot read or write administration', async () => {
  for (const role of ['__proto__', 'owner', 'player', 'staff', 'reader', null]) for (const method of ['GET', 'PATCH']) {
    const f = fixture({ authorize:async () => role ? { user:'operator', role, scope } : null });
    assert.equal((await f.api.handle(request(method))).status, role ? 403 : 401); assert.equal(f.calls.length, 0);
  }
});

test('PATCH requires exact same-origin JSON and revalidates session after input before transport', async () => {
  for (const headers of [{ origin:'https://foreign.invalid' }, { origin:'' }, { 'sec-fetch-site':'cross-site' }, { 'sec-fetch-site':'' }, { 'content-type':'text/plain' }]) {
    const f = fixture(); assert.ok([403,415].includes((await f.api.handle(request('PATCH', patch, headers))).status)); assert.equal(f.calls.length, 0);
  }
  let checks = 0;
  const f = fixture({ authorize:async () => ({ user:'operator', role:++checks === 1 ? 'admin' : 'reader', scope }) });
  assert.equal((await f.api.handle(request('PATCH'))).status, 403); assert.equal(f.calls.length, 0);
});

test('public rewrite preserves authenticated cookie and CSRF origin for only exact admin namespace', async () => {
  const f = fixture({ response:{ saved:true, baseHash:'hmac-sha256:v1:next', agentId:patch.agentId, model, restartScheduled:false, verifiedAt:'2026-10-05T00:00:00.000Z' } });
  const headers = { host:new URL(labOrigin).host, 'x-forwarded-host':new URL(publicOrigin).host, 'x-forwarded-proto':'https' };
  assert.equal((await f.api.handle(request('PATCH', patch, headers, `${labOrigin}/api/openclaw/admin`))).status, 200);
  assert.deepEqual(JSON.parse(f.calls[0].options.body), patch);
  for (const url of [`${publicOrigin}/admin-app/api/openclaw/admin?url=https://foreign.invalid`, `${publicOrigin}/api/admin/config`, 'https://foreign.invalid/admin-app/api/openclaw/admin']) {
    const denied = fixture(); assert.ok([403,404].includes((await denied.api.handle(request('GET', null, {}, url))).status)); assert.equal(denied.calls.length, 0);
  }
});

test('field allowlist rejects credential/proxy/actor/tool edits before transport', async () => {
  for (const body of [{ ...patch, actor:'admin' }, { ...patch, url:'https://foreign.invalid' }, { ...patch, gateway:{ auth:{ password:'private' } } },
    { ...patch, agentId:'other-agent' }, { ...patch, model:{ ...model, tools:['*'] } }, { ...patch, model:{ primary:model.primary, fallbacks:[model.primary] } }]) {
    const f = fixture(); assert.equal((await f.api.handle(request('PATCH', body))).status, 400); assert.equal(f.calls.length, 0);
  }
});

test('wrong Director, missing key and shared runtime/admin key fail closed without calls', async () => {
  for (const value of [{ remoteUrl:'https://foreign.invalid', gatewayKey:key }, { remoteUrl:'https://croupier-lab-director.onrender.com', gatewayKey:'' },
    { remoteUrl:'https://croupier-lab-director.onrender.com', gatewayKey:key, remoteToken:key }]) {
    const f = fixture({ settings:() => value }); assert.equal((await f.api.handle(request())).status, 503); assert.equal(f.calls.length, 0);
  }
});

test('native production accepts existing 11-character Gateway password with empty retired remote settings', async () => {
  assert.equal(key.length, 11);
  const f = fixture({ settings:() => ({ remoteUrl:'', remoteToken:'', gatewayKey:key }) });
  assert.equal((await f.api.handle(request())).status, 200);
  assert.equal(f.calls[0].url, 'https://croupier-lab-director.onrender.com/api/studio/openclaw/admin');
  assert.deepEqual(f.calls[0].options.headers, { Authorization:`Bearer ${key}`, 'x-studio-openclaw-admin-version':'2' });
});

test('password contract trims outer whitespace and rejects empty or multiline credentials', async () => {
  const trimmed = fixture({ settings:() => ({ remoteUrl:'', remoteToken:'', gatewayKey:` ${key} ` }) });
  assert.equal((await trimmed.api.handle(request())).status, 200);
  assert.deepEqual(trimmed.calls[0].options.headers, { Authorization:`Bearer ${key}`, 'x-studio-openclaw-admin-version':'2' });
  for (const gatewayKey of ['', '   ', `${key}\n`]) {
    const f = fixture({ settings:() => ({ remoteUrl:'', remoteToken:'', gatewayKey }) });
    assert.equal((await f.api.handle(request())).status, 503); assert.equal(f.calls.length, 0);
  }
});

test('conflict and pairing errors are safe; upstream secrets and lost mutation acknowledgement never leak or retry', async () => {
  for (const [status, body, expected] of [[409, { error:'openclaw_admin_conflict', secret:key }, 'openclaw_admin_conflict'],
    [503, { error:'openclaw_admin_pairing_required', message:key }, 'openclaw_admin_pairing_required'],
    [500, { error:key, message:'PRIVATE_PROVIDER_KEY' }, 'openclaw_admin_unavailable']]) {
    const f = fixture({ response:body, status }), result = await f.api.handle(request('PATCH'));
    assert.deepEqual(await result.json(), { error:expected }); assert.equal(f.calls.length, 1);
  }
  const lost = fixture({ transport:async () => { throw Error(key); } });
  assert.deepEqual(await (await lost.api.handle(request('PATCH'))).json(), { error:'openclaw_admin_save_uncertain' });
  assert.equal(lost.calls.length, 1);
});

test('oversized and invalid UTF8 input is rejected before any remote mutation', async () => {
  const f = fixture();
  assert.equal((await f.api.handle(request('PATCH', { ...patch, padding:'x'.repeat(70000) }))).status, 413);
  const malformed = new Request(`${publicOrigin}/admin-app/api/openclaw/admin`, { method:'PATCH', headers:{ origin:publicOrigin, 'sec-fetch-site':'same-origin', 'content-type':'application/json' }, body:Uint8Array.from([0xff]) });
  assert.equal((await f.api.handle(malformed)).status, 400); assert.equal(f.calls.length, 0);
});


const dashboardRequest=(body={version:1,action:'dashboard.open'},headers={})=>new Request(publicOrigin+'/admin-app/api/openclaw/admin',{method:'POST',headers:{origin:publicOrigin,'sec-fetch-site':'same-origin','content-type':'application/json',cookie:'bo_jwt=synthetic-session',...headers},body:JSON.stringify(body)});
test('N1 dashboard handoff retains only single-use token, fixed destination and expiry',async()=>{
 const token='synthetic-bootstrap-token-'.repeat(2),expiresAtMs=Date.now()+590000;
 const f=fixture({response:{bootstrapToken:token,expiresAtMs,remainingLifetimeMs:999999,password:'PRIVATE',browserUrl:'https://evil.invalid'}});
 const response=await f.api.handle(dashboardRequest());assert.equal(response.status,200);
 const value=await response.json(),url=new URL(value.browserUrl);
 assert.equal(url.origin+url.pathname,'https://croupier-lab-director.onrender.com/openclaw/');assert.equal(url.search,'');
 const hash=new URLSearchParams(url.hash.slice(1));assert.equal(hash.get('bootstrapToken'),token);assert.equal(hash.get('bootstrapProfile'),'owner');assert.equal(hash.get('gatewayUrl'),'wss://croupier-lab-director.onrender.com/openclaw');
 assert.equal(value.expiresAtMs,expiresAtMs);assert.doesNotMatch(JSON.stringify(value),/PRIVATE|evil/);
 assert.ok(Number.isSafeInteger(value.remainingLifetimeMs));assert.ok(value.remainingLifetimeMs>580000&&value.remainingLifetimeMs<=590000);
 assert.equal(f.calls[0].options.method,'POST');assert.deepEqual(JSON.parse(f.calls[0].options.body),{version:1,action:'dashboard.open'});
});
test('dashboard handoff rejects non-N1, CSRF, extra commands, revoked sessions and stale tokens',async()=>{
 for(const role of ['reader','player','operator']) {const f=fixture({authorize:async()=>({user:'u',role,scope})});assert.equal((await f.api.handle(dashboardRequest())).status,403);assert.equal(f.calls.length,0);}
 for(const [body,headers] of [[{version:1,action:'dashboard.open',url:'https://evil.invalid'},{}],[{version:1,action:'dashboard.open'},{origin:'https://evil.invalid'}]]) {const f=fixture();assert.ok([400,403].includes((await f.api.handle(dashboardRequest(body,headers))).status));assert.equal(f.calls.length,0);}
 let reads=0;const revoked=fixture({authorize:async()=>++reads<3?{user:'operator',role:'admin',scope}:null,response:{bootstrapToken:'a'.repeat(48),expiresAtMs:Date.now()+590000}});
 assert.equal((await revoked.api.handle(dashboardRequest())).status,401);assert.equal(revoked.calls.length,1);
 const expired=fixture({response:{bootstrapToken:'a'.repeat(48),expiresAtMs:Date.now()-1}});assert.equal((await expired.api.handle(dashboardRequest())).status,503);
});

test('an older Director tells the dashboard button that rollout is still needed',async()=>{const f=fixture({status:405,response:{error:'method_not_allowed'}});const r=await f.api.handle(dashboardRequest());assert.equal(r.status,503);assert.deepEqual(await r.json(),{error:'openclaw_dashboard_unavailable'});});

const hashOf = text => createHash('sha256').update(text).digest('hex');
const files = ['SOUL.md', 'IDENTITY.md', 'USER.md', 'MEMORY.md', 'AGENTS.md'].map(name => name === 'SOUL.md'
  ? { name, missing:false, hash:hashOf('Lugn.'), size:5, tooLarge:false, content:'Lugn.' } : { name, missing:true, hash:null, size:0, tooLarge:false, content:'' });
const role = { files, tools:{ choice:'none', profile:'minimal', allow:[], deny:['*'] }, skills:[] };
const snapshotV2 = { ...snapshot, version:2, agents:[{ id:'croupier-operator', model, ...role }] };
const fileChange = { version:2, kind:'file', agentId:'croupier-operator', name:'SOUL.md', content:'Varm.', expectedHash:hashOf('Lugn.') };

test('version 2 snapshot keeps only role fields; a malformed role fails closed; version 1 still works', async () => {
  const extra = { ...snapshotV2, agents:[{ ...snapshotV2.agents[0], workspace:'/data/openclaw/private', tools:{ ...role.tools }, files:files.map(file => ({ ...file })) }] };
  const result = await fixture({ response:extra }).api.handle(request());
  assert.equal(result.status, 200);
  const value = await result.json();
  assert.deepEqual(value.agents, snapshotV2.agents); assert.equal(value.version, 2);
  assert.doesNotMatch(JSON.stringify(value), /workspace|\/data/);
  for (const broken of [{ files:files.slice(1) }, { files:[{ ...files[0], hash:'short' }, ...files.slice(1)] }, { files:[{ ...files[0], path:'/data/x' }, ...files.slice(1)] },
    { tools:{ ...role.tools, choice:'all' } }, { skills:['bad name'] }, { files:[{ ...files[0], content:'x'.repeat(20001) }, ...files.slice(1)] }]) {
    const response = await fixture({ response:{ ...snapshotV2, agents:[{ ...snapshotV2.agents[0], ...broken }] } }).api.handle(request());
    assert.equal(response.status, 503, JSON.stringify(Object.keys(broken)));
  }
  assert.equal((await (await fixture().api.handle(request())).json()).version, 1);
});

test('version 2 writes are closed before transport and receipts must name exactly what was sent', async () => {
  for (const body of [{ ...fileChange, name:'AGENTS.md' }, { ...fileChange, name:'BOOTSTRAP.md' }, { ...fileChange, content:'x'.repeat(20001) },
    { version:2, kind:'tools', baseHash:snapshot.baseHash, agentId:'croupier-speech', choice:'none' }, { version:2, kind:'skills', baseHash:snapshot.baseHash, agentId:'croupier-speech', skills:[] }]) {
    const f = fixture(); assert.equal((await f.api.handle(request('PATCH', body))).status, 400); assert.equal(f.calls.length, 0);
  }
  const receipt = { saved:true, version:2, kind:'file', agentId:'croupier-operator', name:'SOUL.md', hash:hashOf('Varm.'), size:5, verifiedAt:'2026-11-07T00:00:00.000Z' };
  const ok = fixture({ response:{ ...receipt, content:'Varm.' } }), saved = await ok.api.handle(request('PATCH', fileChange));
  assert.equal(saved.status, 200); assert.deepEqual(await saved.json(), receipt);
  assert.deepEqual(JSON.parse(ok.calls[0].options.body), fileChange);
  for (const wrong of [{ ...receipt, name:'USER.md' }, { ...receipt, kind:'tools' }, { ...receipt, version:1 }, { ...receipt, hash:'x' }]) {
    assert.deepEqual(await (await fixture({ response:wrong }).api.handle(request('PATCH', fileChange))).json(), { error:'openclaw_admin_save_uncertain' });
  }
  const tools = { version:2, kind:'tools', baseHash:snapshot.baseHash, agentId:'croupier-operator', choice:'read' };
  const toolReceipt = { saved:true, version:2, kind:'tools', agentId:'croupier-operator', baseHash:'next', choice:'read', restartScheduled:true, verifiedAt:receipt.verifiedAt };
  assert.deepEqual(await (await fixture({ response:toolReceipt }).api.handle(request('PATCH', tools))).json(), toolReceipt);
  assert.deepEqual(await (await fixture({ response:{ ...toolReceipt, choice:'write' } }).api.handle(request('PATCH', tools))).json(), { error:'openclaw_admin_save_uncertain' });
  const refused = await fixture({ status:422, response:{ error:'openclaw_admin_rejected' } }).api.handle(request('PATCH', tools));
  assert.equal(refused.status, 422); assert.deepEqual(await refused.json(), { error:'openclaw_admin_rejected' });
});

test('a full 20 000-character file fits the write bound; a larger body is refused before transport', async () => {
  const f = fixture({ response:{ saved:true, version:2, kind:'file', agentId:'croupier-operator', name:'MEMORY.md', hash:hashOf('å'.repeat(20000)), size:40000, verifiedAt:'2026-11-07T00:00:00.000Z' } });
  assert.equal((await f.api.handle(request('PATCH', { ...fileChange, name:'MEMORY.md', content:'å'.repeat(20000) }))).status, 200);
  const big = fixture(); assert.equal((await big.api.handle(request('PATCH', { ...fileChange, padding:'x'.repeat(70000) }))).status, 413); assert.equal(big.calls.length, 0);
});

test('a failed version 2 read falls back to version 1 once, so models still show; an unreadable file is kept as unavailable', async () => {
  const transport = v2 => async (url, options) => options.headers['x-studio-openclaw-admin-version'] === '2' ? v2() : Response.json(snapshot);
  const fallback = fixture({ transport:transport(() => Response.json({ error:'openclaw_admin_unavailable' }, { status:503 })) });
  const result = await fallback.api.handle(request());
  assert.equal(result.status, 200);
  const value = await result.json();
  assert.equal(value.version, 1); assert.equal(value.rolesUnavailable, true); assert.deepEqual(value.agents, snapshot.agents);
  assert.deepEqual(fallback.calls.map(call => call.options.headers['x-studio-openclaw-admin-version'] ?? null), ['2', null]);
  const malformed = fixture({ transport:transport(() => Response.json({ ...snapshotV2, agents:[{ ...snapshotV2.agents[0], files:files.slice(1) }] })) });
  assert.equal((await (await malformed.api.handle(request())).json()).rolesUnavailable, true, 'a version 2 answer that fails the contract also falls back');
  const refused = fixture({ transport:transport(() => Response.json({ error:'openclaw_admin_invalid_request' }, { status:400 })) });
  assert.equal((await refused.api.handle(request())).status, 400); assert.equal(refused.calls.length, 1, 'only an unavailable version 2 read falls back');
  const down = fixture({ status:503, response:{ error:'openclaw_admin_pairing_required' } });
  assert.deepEqual(await (await down.api.handle(request())).json(), { error:'openclaw_admin_pairing_required' }); assert.equal(down.calls.length, 2);
  const unavailable = { name:'MEMORY.md', missing:false, hash:null, size:0, tooLarge:false, content:null, unavailable:true };
  const partial = { ...snapshotV2, agents:[{ ...snapshotV2.agents[0], files:[...files.slice(0, 3), unavailable, files[4]] }] };
  const kept = await (await fixture({ response:partial }).api.handle(request())).json();
  assert.equal(kept.version, 2); assert.equal(kept.rolesUnavailable, undefined); assert.deepEqual(kept.agents[0].files[3], unavailable);
  for (const wrong of [{ ...unavailable, hash:hashOf('x') }, { ...unavailable, content:'x' }, { ...unavailable, path:'/data' }]) {
    const answer = { ...snapshotV2, agents:[{ ...snapshotV2.agents[0], files:[...files.slice(0, 3), wrong, files[4]] }] };
    assert.equal((await (await fixture({ transport:transport(() => Response.json(answer)) }).api.handle(request())).json()).rolesUnavailable, true, JSON.stringify(wrong));
  }
});
