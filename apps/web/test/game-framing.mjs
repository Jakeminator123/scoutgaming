import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {platformUiDocument} from '../lib/server-ui.mjs';

// Clickjacking: only our own origin may frame the game, the player sign-in and the
// player area. Partner embedding comes later with a per-company list of allowed sites.
const env = {CROUPIER_PUBLIC_ORIGIN:'https://game.example.invalid',CROUPIER_BACKEND_ORIGIN:'https://engine.onrender.com',
  CROUPIER_VERCEL_INGRESS_SECRET:'test-only-ingress-secret-'.repeat(3)};
const framedOnlyBySelf = (response, label) => {
  assert.equal(response.headers.get('content-security-policy'),"frame-ancestors 'self'",label);
  assert.equal(response.headers.get('x-frame-options'),'SAMEORIGIN',label);
};
const keepsBaseHeaders = (response, label) => {
  assert.equal(response.headers.get('cache-control'),'private, no-store',label);
  assert.equal(response.headers.get('x-content-type-options'),'nosniff',label);
  assert.equal(response.headers.get('referrer-policy'),'no-referrer',label);
};

test('/game and the player sign-in may only be framed by our own origin, and existing answers keep their headers',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'game-framing-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  await writeFile(join(directory,'game.html'),'<html>local shell</html>');
  await writeFile(join(directory,'blackjack.html'),'<html><body>login</body></html>');
  let authenticated=true,upstream=()=>new Response('<html><body>table</body></html>',{status:200}),sessionFails=false;
  const options={env,directory,fetchImpl:async url=>{
    if(url.endsWith('/api/auth/session'))return sessionFails?new Response(null,{status:503}):Response.json({authenticated});
    return upstream();
  }};
  const get=(path,method='GET')=>platformUiDocument(new Request(env.CROUPIER_PUBLIC_ORIGIN+path,{method,headers:{cookie:'fixture=1'}}),options);

  for(const method of ['GET','HEAD']){
    const game=await get('/game?operator=sg-test&dealer=linnea',method);
    assert.equal(game.status,200);assert.equal(game.headers.get('content-type'),'text/html; charset=utf-8');
    framedOnlyBySelf(game,'/game '+method);keepsBaseHeaders(game,'/game '+method);
    const login=await get('/player-login',method);
    assert.equal(login.status,200);assert.equal(login.headers.get('content-type'),'text/html; charset=utf-8');
    framedOnlyBySelf(login,'/player-login '+method);keepsBaseHeaders(login,'/player-login '+method);
  }

  // Redirects keep their Location; 404 keeps the company page; 503 keeps its text.
  authenticated=false;
  let response=await get('/game?operator=sg-test&dealer=linnea');
  assert.equal(response.status,303);assert.equal(response.headers.get('location'),'/player-login?dealer=linnea&operator=sg-test');
  framedOnlyBySelf(response,'303');keepsBaseHeaders(response,'303');
  authenticated=true;
  response=await get('/game?dealer=paow');
  assert.equal(response.status,303);assert.match(response.headers.get('location'),/^\/lobby/);keepsBaseHeaders(response,'lobby');
  upstream=()=>new Response(null,{status:307,headers:{location:'/player-login?operator=sg-test'}});
  response=await get('/game?operator=sg-test&dealer=linnea');
  assert.equal(response.status,307);assert.equal(response.headers.get('location'),'/player-login?operator=sg-test');keepsBaseHeaders(response,'307');
  upstream=()=>new Response('<html><title>Bolaget finns inte</title></html>',{status:404});
  response=await get('/game?operator=missing&dealer=linnea');
  assert.equal(response.status,404);assert.match(await response.text(),/Bolaget finns inte/);
  assert.equal(response.headers.get('content-type'),'text/html; charset=utf-8');framedOnlyBySelf(response,'404');keepsBaseHeaders(response,'404');
  upstream=()=>new Response('nope',{status:500});
  response=await get('/game?operator=sg-test&dealer=linnea');
  assert.equal(response.status,503);assert.equal(response.headers.get('content-type'),'text/plain; charset=utf-8');keepsBaseHeaders(response,'503');
  sessionFails=true;response=await get('/game?operator=sg-test&dealer=linnea');
  assert.equal(response.status,503);keepsBaseHeaders(response,'session 503');sessionFails=false;
  response=await get('/game?game=unknown');assert.equal(response.status,404);keepsBaseHeaders(response,'unknown game');
  response=await get('/game?operator=sg-test&dealer=linnea','POST');assert.equal(response.status,405);assert.equal(response.headers.get('allow'),'GET, HEAD');
  response=await platformUiDocument(new Request(env.CROUPIER_PUBLIC_ORIGIN+'/player-login'),{...options,directory:join(directory,'missing')});
  assert.equal(response.status,503);keepsBaseHeaders(response,'missing shell');
});

test('the player area pages may only be framed by our own origin; the site-wide headers are unchanged',async()=>{
  const {default:nextConfig}=await import('../next.config.mjs?game-framing');
  const rules=await nextConfig.headers();
  const site=rules.find(rule=>rule.source==='/:path*');
  assert.deepEqual(site.headers.map(header=>header.key),['X-Content-Type-Options','Referrer-Policy','Strict-Transport-Security','Permissions-Policy']);
  const area=rules.find(rule=>rule.source==='/play/:area(profil|historik)');
  assert.deepEqual(area.headers,[{key:'Content-Security-Policy',value:"frame-ancestors 'self'"},{key:'X-Frame-Options',value:'SAMEORIGIN'}]);
});
