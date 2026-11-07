import test from 'node:test';
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { ENGINE_QA_SKIP, createEngineDatabase, freePort, insertCraigUser, installBaseStudioRuntime, startEngine } from '../fixtures/engine-qa.mjs';

const game='https://game.example.test';
const frontend='https://preview.example.vercel.app';
const password='Synthetic-Proxy-Test-Password';

async function fixture(t) {
  const database=await createEngineDatabase(t),port=await freePort(),studio=await installBaseStudioRuntime(t,database);
  await insertCraigUser(database,{id:1,username:'pilot-reader',email:'reader@example.invalid',salt:'isolated-proxy-salt',password,role:'reader'});
  let engine;
  async function start(extra={}){
    engine=await startEngine(t,{database,port,preload:studio.preload,env:{...studio.env,NODE_ENV:'production',
      PUBLIC_URL:game,BO_URL:game,LAB_PUBLIC_URL:game,
      CROUPIER_CLOUD_RUNTIME:'1',...extra}});
  }
  async function stop(){
    await engine?.stop();
    engine=undefined;
  }
  function request(path,{method='GET',host=new URL(game).host,origin,site,cookie='',body}={}){
    return new Promise((resolve,reject)=>{
      const headers={Host:host,...(origin?{Origin:origin}:{}),...(site?{'Sec-Fetch-Site':site}:{}),
        ...(cookie?{Cookie:cookie}:{}),...(body?{'Content-Type':'application/json'}:{})};
      const req=httpRequest(`http://127.0.0.1:${port}${path}`,{method,headers},res=>{
        const chunks=[];res.on('data',chunk=>chunks.push(chunk));
        res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString('utf8')}));
      });
      req.on('error',reject);req.end(body?JSON.stringify(body):undefined);
    });
  }
  return {start,stop,request};
}

test('opt-in Vercel Origin permits player POSTs with the observed Preview Host and keeps cookies host-only',{skip:ENGINE_QA_SKIP},async t=>{
  const f=await fixture(t);
  const login={email:'pilot-reader',password};
  const post=(path,body,options={})=>f.request(path,{method:'POST',body,origin:frontend,site:'same-origin',...options});
  await f.start({CROUPIER_VERCEL_FRONTEND_ORIGIN:frontend});
  assert.equal((await post('/api/auth/login',login,{origin:'https://evil.example.test'})).status,403);
  assert.equal((await post('/api/auth/login',login,{origin:`${frontend}/path`})).status,403);
  assert.equal((await post('/api/auth/login',login,{host:'attacker.invalid'})).status,403);
  assert.equal((await post('/api/auth/login',login,{site:'cross-site'})).status,403);
  const signedIn=await post('/api/auth/login',login);
  assert.equal(signedIn.status,200);
  assert.equal((await post('/api/auth/login',login,{host:new URL(frontend).host})).status,200,
    'Vercel external rewrite forwards its Preview Host');
  assert.equal((await post('/api/auth/login',login,{host:new URL(frontend).host,site:'cross-site'})).status,403);
  const setCookie=signedIn.headers['set-cookie']?.[0]??'';
  assert.match(setCookie,/^player_session=[a-f0-9]{64}/);
  assert.match(setCookie,/; HttpOnly; SameSite=Strict;/);
  assert.match(setCookie,/; Secure/);
  assert.doesNotMatch(setCookie,/; Domain=/i);
  assert.equal(signedIn.headers.location,undefined,'password login never redirects to Render');
  const cookie=setCookie.split(';')[0];
  const state=await post('/api/table',{op:'state'},{cookie});
  assert.equal(state.status,200,'authenticated game POST accepts the trusted preview origin');
  assert.equal((await post('/api/table',{op:'state'},{cookie,origin:'https://evil.example.test'})).status,403);
  assert.equal((await post('/api/table',{op:'state'},{cookie,host:new URL(frontend).host})).status,200);
  assert.equal((await post('/api/table',{op:'state'},{cookie,host:'attacker.invalid'})).status,403);
  // With Neon as the fixed registry every BO POST is retired (410) before any origin gate,
  // so the trusted Vercel player origin never reaches a BO writer.
  assert.equal((await post('/api/bo/login',{user:'pilot-reader',pass:password})).status,410,
    'trusted Vercel player origin never reaches a retired BO POST');
  // The BO-to-game handoff is retired: its start route redirects nowhere on either host.
  for (const host of [new URL(game).host, new URL(frontend).host]) {
    const boStart=await f.request('/api/auth/bo/start?next=%2F',{host});
    assert.notEqual(boStart.status,303,host);assert.equal(boStart.headers.location,undefined,host);
  }
  const logout=await post('/api/auth/logout',{}, {cookie});
  assert.equal(logout.status,200);
  assert.match(logout.headers['set-cookie']?.[0]??'',/Max-Age=0/);
  assert.equal((await f.request('/api/auth/session',{cookie})).body.includes('"authenticated":false'),true);
  await f.stop();
  await f.start();
  assert.equal((await post('/api/auth/login',login)).status,403,'default configuration does not trust Vercel');
  assert.equal((await post('/api/auth/login',login,{origin:game})).status,200,'Render origin still works');
});

test('retired BO APIs reject all methods before player auth and old documents retain their fences',{skip:ENGINE_QA_SKIP},async t=>{
  const f=await fixture(t);
  await f.start();
  const login=await f.request('/api/auth/login',{method:'POST',origin:game,body:{email:'pilot-reader',password}});
  assert.equal(login.status,200);
  const playerCookie=login.headers['set-cookie'][0].split(';')[0];
  for(const cookie of ['',playerCookie,'bo_jwt=invalid'])for(const path of ['/api/bo/config','/api/bo/login','/api/bo/lab-login?state=abc','/api/bo/unknown']){
    for(const method of ['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS']){
      const response=await f.request(path,{method,cookie,origin:'https://evil.example.test'});
      assert.equal(response.status,method==='POST'?410:404,`${method} ${path}`);
      const body=method==='HEAD'?'':JSON.stringify({error:method==='POST'?'legacy_administration_retired':'not found'});
      assert.equal(response.body,body);
      assert.equal(response.headers['cache-control'],'no-store');
      assert.equal(response.headers['set-cookie'],undefined,'a retired API cannot create a session');
      assert.equal(response.headers.location,undefined,'a retired API cannot start a handoff');
    }
  }
  const token='b'.repeat(43);
  for(const [path,destination] of [
    ['/bo','/admin'],['/bo/','/admin'],['/bo/index.html','/admin'],
    ['/bo/login.html?returnTo=%2Fcontrol','/admin/login?returnTo=%2Fcontrol'],
    // Admin's mount before 2026-11-07 (/studio) is forwarded as /admin-app.
    ['/bo/login.html?returnTo=%2Fstudio%2Fadministration','/admin/login?returnTo=%2Fadmin-app%2Fadministration'],
    ['/bo/login.html?returnTo=%2Fstudio','/admin/login?returnTo=%2Fadmin-app'],
    ['/bo/login.html?returnTo=https%3A%2F%2Fevil.invalid','/admin/login'],
    ['/bo/login.html?returnTo=%2Fapi%2Fbo%2Flab-login%3Fstate%3Dabc','/admin/login'],
    [`/bo/set-password.html?t=${token}&next=https://evil.invalid`,`/admin/set-password?t=${token}`],
    ['/bo/set-password.html?t=short','/admin/set-password'],
  ]){
    for(const method of ['GET','HEAD']){
      const response=await f.request(path,{method});
      assert.equal(response.status,308,path);assert.equal(response.headers.location,destination,path);
      assert.equal(response.headers['cache-control'],'no-store');assert.equal(response.headers['referrer-policy'],'no-referrer');
    }
    const write=await f.request(path,{method:'POST',cookie:playerCookie});
    assert.equal(write.status,405,path);assert.equal(write.headers.allow,'GET, HEAD');assert.equal(write.headers.location,undefined);
  }
  for(const path of ['/bo/gen/private.json','/%62o/gen/private.json','/BO/gen/private.json','/bo./gen/private.json','/%5cbo%5cgen%5cprivate.json']){
    const response=await f.request(path,{cookie:playerCookie});
    assert.equal(response.status,302,path);assert.equal(response.headers.location,'/admin/login',path);
  }
});
