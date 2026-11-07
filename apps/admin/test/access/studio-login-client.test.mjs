import test from 'node:test';
import assert from 'node:assert/strict';
import { createStudioLoginClient, StudioLoginUiError, studioLoginReturnTo, studioLoginDestination, studioPasswordToken } from '../../lib/studio-login-client.mjs';
test('exact partner room survives login while foreign paths and arbitrary query fields remain blocked',()=>{
  const target='/partner/north-casino/rooms?room=vip-room';
  for(const prefix of ['','/admin-app'])assert.equal(studioLoginReturnTo(prefix+target),target);
  for(const authBase of ['/api/auth','/admin-app/api/auth'])assert.equal(studioLoginDestination(target,authBase),target);
  for(const value of ['/partner/north-casino/rooms?room=vip-room&room=main-room','/partner/north-casino/rooms?room=vip-room&token=x',
    '/partner/north-casino/rooms?room=','/partner/north-casino/rooms?room=https://outside.invalid','/partner/north-casino/rooms?room=../main-room',
    '/partner/login/rooms?room=vip-room','//outside.invalid/partner/north-casino/rooms?room=vip-room'])
    assert.equal(studioLoginReturnTo(value),'/admin',value);
});

test('native login returnTo preserves current Studio views and refuses the retired BO handoff', () => {
  for (const value of ['/admin-app','/admin-app/administration','/admin-app/openclaw','/admin-app/operator-chat',
    '/admin-app/tree','/admin-app/activity','/admin-app/guide','/admin-app/zones','/admin-app/videos','/admin-app/events','/admin-app/probe']) {
    assert.equal(studioLoginReturnTo(value),value);
    assert.equal(studioLoginDestination(value,'/admin-app/api/auth'),value);
    assert.equal(studioLoginDestination(value,'/api/auth'),value.slice('/admin-app'.length) || '/');
    // Admin's mount before 2026-11-07, /studio, means the same document for its real old documents (old
    // bookmarks and /bo/login.html); /studio itself is Studio now.
    if (value === '/admin-app') continue;
    const retired = '/studio' + value.slice('/admin-app'.length);
    assert.equal(studioLoginReturnTo(retired),value,retired);
    assert.equal(studioLoginDestination(retired,'/admin-app/api/auth'),value,retired);
  }
  // Studio's live documents on the same origin come back to Studio, on both auth bases.
  const kedja = '/studio/snabb?kedja=6f1c2b3a-4d5e-4f60-8a71-000000000501';
  for (const value of ['/studio','/studio/snabb',kedja]) {
    assert.equal(studioLoginReturnTo(value),value,value);
    for (const authBase of ['/api/auth','/admin-app/api/auth']) assert.equal(studioLoginDestination(value,authBase),value,value);
  }
  // Nothing else under /studio: unknown pages, other queries and near-misses fall back to /admin.
  for (const value of ['/studio/','/studio/scen','/studio/bibliotek','/studio/snabb?kedja=x','/studio/snabb?kedja=6f1c2b3a-4d5e-4f60-8a71-000000000501&next=https://evil.test',
    '/studio/snabb?other=1','/studio/administration?secret=x','/studio/tree/child','/studios','/studio//tree'])
    assert.equal(studioLoginReturnTo(value),'/admin',value);
  for (const kind of ['game','lab']) {
    const value = `/api/bo/${kind}-login?state=${'a'.repeat(64)}`;
    assert.equal(studioLoginReturnTo(value),'/admin');
    for (const authBase of ['/api/auth','/admin-app/api/auth']) assert.equal(studioLoginDestination(value,authBase),'/admin');
  }
  for (const value of ['/admin-app/administration?secret=x','/admin-app/','//attacker.test','https://attacker.test','/game','/blackjack','/api/bo/game-login',
    '/admin-app/login','/admin-app/set-password','/admin/login','/admin/set-password','/admin-app/admin/login','/admin-app/admin/set-password','/partner/set-password','/admin-app/partner/set-password','/admin-app/operator-chat?next=https://attacker.test','/admin-app/openclaw#private',
    '/admin-app/tree/child','/admin-app/tree/','/admin-app/Tree','/admin-app/%74ree','/admin-app\\tree','/admin-app//tree','/tree',
    `/api/bo/game-login?state=${'a'.repeat(63)}`,`/api/bo/lab-login?state=${'A'.repeat(64)}`,
    `/api/bo/game-login?state=${'a'.repeat(64)}&token=secret`,'/api/bo/users?state='+ 'a'.repeat(64),null,[],{}]) assert.equal(studioLoginReturnTo(value),'/admin');
  assert.equal(studioLoginDestination('/admin-app','/api/auth'),'/');
  assert.equal(studioLoginDestination('/admin-app/administration','/api/auth'),'/administration');
  assert.equal(studioLoginDestination('/admin-app/administration','/admin-app/api/auth'),'/admin-app/administration');
});
test('password bearer is scalar bounded base64url and never normalized from arbitrary values', () => {
  for (const value of ['a'.repeat(32),'a'.repeat(43)]) assert.equal(studioPasswordToken(value),value);
  for (const value of ['a'.repeat(31),'a'.repeat(129),'Bearer abc','%20','a.b.c',null,['a'.repeat(32)],{}]) assert.equal(studioPasswordToken(value),null);
});
test('new surface login returns preserve only admitted document paths for mounted and standalone Lab', () => {
  for (const path of ['/control', '/control/voice', '/control/studio', '/control/admin', '/control/ops', '/control/preview', '/control/lanes', '/partner', '/partner/demo-north/overview', '/partner/demo-south/team']) {
    for (const input of [path, '/admin-app' + path]) {
      assert.equal(studioLoginReturnTo(input), path);
      assert.equal(studioLoginDestination(input, '/admin-app/api/auth'), path);
      assert.equal(studioLoginDestination(input, '/api/auth'), path);
    }
  }
  for (const path of ['/partner/api/admin', '/control/api/admin', '/partner/demo-north/voice', '/partner/demo-north/overview?token=x',
    '/partner/demo-north/overview#private', '/partner/demo-north/overview/child', '/control/login', '/admin-app/partner//team', '/admin-app/control/%76oice']) {
    assert.equal(studioLoginReturnTo(path), '/admin', path);
    assert.equal(studioLoginDestination(path, '/api/auth'), '/admin', path);
  }
});
test('client has no render request and sends native auth action only as same-origin no-store JSON', async () => {
  const writes = [], client = createStudioLoginClient({authBase:'/admin-app/api/auth',fetchImpl:async(...args)=>{writes.push(args);return Response.json({ok:true,secret:'SERVER_SECRET'});}});
  assert.equal(writes.length,0);
  assert.deepEqual(await client.request('login',{user:'operator',pass:'private-password',returnTo:'/admin-app'}),{ok:true});
  assert.equal(writes[0][0],'/admin-app/api/auth/login'); assert.equal(writes[0][1].credentials,'same-origin');
  assert.equal(writes[0][1].cache,'no-store'); assert.equal(writes[0][1].redirect,'error');
  assert.equal(JSON.parse(writes[0][1].body).pass,'private-password');
});
test('client rejects unknown bases/actions and sanitizes all server/network failures', async () => {
  for (const authBase of ['https://attacker.test/api/auth','//attacker.test/api/auth','/admin-app/api/auth/']) assert.throws(()=>createStudioLoginClient({authBase}),error=>error.status===400);
  const client = createStudioLoginClient({fetchImpl:async()=>{throw Error('PRIVATE DATABASE URL');}});
  await assert.rejects(client.request('login',{}),error=>error.status===503 && !error.message.includes('PRIVATE'));
  await assert.rejects(client.request('constructor',{}),error=>error.status===400);
  for (const status of [400,401,403,429,503]) {
    const denied = createStudioLoginClient({fetchImpl:async()=>Response.json({error:'PRIVATE MAIL KEY'},{status})});
    await assert.rejects(denied.request('reset-request',{user:'operator'}),error=>error.status===status && !error.message.includes('PRIVATE'));
  }
  const malformed = createStudioLoginClient({fetchImpl:async()=>Response.json({ok:false})});
  await assert.rejects(malformed.request('logout',{}),error=>error.status===503);
});

test('Studio permission denial explains the admin boundary without echoing server data',()=>{
  assert.match(new StudioLoginUiError(403).message,/administratörsbehörighet/);
});

test('dealer workspace returns preserve only bounded view, category and shared context after login', () => {
  const value='/admin/dealer-studio?dealer=paow&operator=north&table=room-one&composition=scene-one&event=speak.other&view=clips&category=speech&situation=goodluck';
  const canonical='/admin/dealers/paow?flik=klipp&operator=north&table=room-one&composition=scene-one&event=speak.other&category=speech&situation=goodluck';
  assert.equal(studioLoginReturnTo(value),canonical);
  assert.equal(studioLoginReturnTo(value.replace('/admin/dealer-studio','/control/clips')),canonical);
  assert.equal(studioLoginReturnTo(canonical),canonical,'the dealer nav itself is a valid return');
  for (const query of ['view=unknown','category=secret','situation=https://evil.test','view=clips&view=idle','view=clips&token=secret']) assert.equal(studioLoginReturnTo('/control/clips?'+query),'/admin');
  for (const query of ['flik=klipp&flik=tal','flik=klipp&token=secret','situation=https://evil.test']) assert.equal(studioLoginReturnTo('/admin/dealers/paow?'+query),'/admin');
});

test('missing or rejected N1 return targets fall back to Admin on both supported mounts', () => {
  for (const value of [undefined, null, '', '//outside.invalid/admin', '/admin-app/login']) {
    assert.equal(studioLoginReturnTo(value), '/admin');
    for (const authBase of ['/admin-app/api/auth', '/api/auth']) assert.equal(studioLoginDestination(value, authBase), '/admin');
  }
});

test('operator menus retain exactly one room or company selector through either N1 auth base',()=>{
  for(const view of ['','/team','/rooms','/integration','/reports','/players','/help']){
    for(const query of ['room=vip-room','scope=company']){
      const target='/partner/north-casino'+view+'?'+query;
      for(const prefix of ['','/admin-app'])assert.equal(studioLoginReturnTo(prefix+target),target);
      for(const authBase of ['/api/auth','/admin-app/api/auth'])assert.equal(studioLoginDestination(target,authBase),target);
    }
  }
  // Kevins retired addresses return to the new view with the same selector.
  for(const [legacy,canonical] of [['/table-design','/rooms'],['/presentation','/rooms'],['/transactions','/reports'],['/overview','']]){
    assert.equal(studioLoginReturnTo('/partner/north-casino'+legacy+'?room=vip-room'),'/partner/north-casino'+canonical+'?room=vip-room');
  }
});
