import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {platformConfiguration, ROULETTE_CONDITIONAL_HEADER} from '../../../../packages/navigation/server/platform-routing.mjs';

// Studio's real ingress proxy, loaded with Studio's own Next. These tests lived in
// apps/web/test/platform-ui.mjs, but the web build installs only apps/web.
const require = createRequire(new URL('../../package.json', import.meta.url));
const env = {CROUPIER_PUBLIC_ORIGIN: 'https://preview.example.test',
  CROUPIER_BACKEND_ORIGIN: 'https://isolated.onrender.com', CROUPIER_VERCEL_INGRESS_SECRET: 'isolated-unit-secret-'.repeat(3)};
const config = platformConfiguration(env);
async function load(relative) {
  const {outputFiles} = await require('esbuild').build({
    entryPoints: [fileURLToPath(new URL(relative, import.meta.url))],
    bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', external: ['next/server'],
  });
  const module = {exports: {}};
  new Function('require', 'module', 'exports', outputFiles[0].text)(require, module, module.exports);
  return module.exports;
}

test('the real Studio Next ingress function forwards only the original roulette validator',async()=>{
  const before=Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]]));Object.assign(process.env,env);
  try{
    const file='../../proxy.ts',module={exports:await load(file)};
    for(const method of ['GET','HEAD'])for(const validator of [null,'"hash"','W/"hash"','"old", "hash"','*']){
      const response=await module.exports.proxy(new Request(config.publicOrigin+'/roulette/assets/roulette-bord.png',{method,headers:{[ROULETTE_CONDITIONAL_HEADER]:'forged',range:'bytes=9999-',...(validator===null?{}:{'if-none-match':validator})}}));
      assert.equal(response.headers.get('x-middleware-request-'+ROULETTE_CONDITIONAL_HEADER),validator,file);
      assert.equal(response.headers.get('x-middleware-request-range'),'bytes=9999-',file);
      assert.equal(response.headers.get('x-vercel-enable-rewrite-caching'),'0');
    }
  }finally{for(const [key,value]of Object.entries(before))if(value===undefined)delete process.env[key];else process.env[key]=value;}
});

test('actual unified Studio proxy preserves auth transport and rejects encoded document aliases', async () => {
  const {NextRequest} = require('next/server');
  const module = {exports: await load('../../proxy.ts')};
  const unifiedEnv = {...env};
  const previous = Object.fromEntries(Object.keys(unifiedEnv).map(key => [key, process.env[key]]));
  Object.assign(process.env, unifiedEnv);
  try {
    const headers = {cookie:'bo_session=isolated-fixture', 'x-croupier-vercel-secret':'spoof',
      'x-croupier-lab-authorized':'spoof', forwarded:'host=foreign.example'};
    for (const path of ['/admin-app/api/project', '/admin-app/api/partner-preview', '/admin-app/admin', '/admin-app/admin/login']) {
      const response = module.exports.proxy(new NextRequest(config.publicOrigin + path, {headers,nextConfig:{basePath:'/admin-app'}}));
      assert.equal(response.headers.get('x-middleware-rewrite'), null, path);
      assert.equal(response.headers.get('x-middleware-request-cookie'), headers.cookie);
      assert.equal(response.headers.get('x-middleware-request-x-croupier-vercel-secret'), null);
      assert.equal(response.headers.get('x-middleware-request-x-croupier-lab-authorized'), null);
      assert.equal(response.headers.get('x-middleware-request-forwarded'), null);
      assert.equal(response.headers.get('cdn-cache-control'), 'no-store');
    }
    // The API address reaches the same routes: platformRoute rewrites it to the mount (vercel.json sets the
    // path the same way before Next sees it).
    const aliased = module.exports.proxy(new NextRequest(config.publicOrigin + '/api/admin/project', {headers}));
    assert.equal(aliased.headers.get('x-middleware-rewrite'), config.publicOrigin + '/admin-app/api/project');
    assert.equal(aliased.headers.get('x-middleware-request-x-croupier-vercel-secret'), null);
    // Admin's mount before 2026-11-07, /studio, is Studio's address now (apps/studio, routed there by vercel.json):
    // the Admin proxy no longer rewrites it to the mount.
    for (const path of ['/studio/api/project', '/studio/admin']) {
      const response = module.exports.proxy(new NextRequest(config.publicOrigin + path, {headers}));
      assert.notEqual(response.headers.get('x-middleware-rewrite'), config.publicOrigin + path.replace('/studio', '/admin-app'), path);
    }
    for (const prefix of ['', '/admin-app']) for (const old of ['/login','/control/login']) {
      const response = module.exports.proxy(new NextRequest(config.publicOrigin+prefix+old+'?returnTo='+encodeURIComponent('/admin?room=room-7'),{nextConfig:{basePath:'/admin-app'}}));
      assert.equal(response.status,307);
      assert.equal(response.headers.get('location'),config.publicOrigin+'/admin/login?returnTo='+encodeURIComponent('/admin?room=room-7'));
      assert.equal(response.headers.get('referrer-policy'),'no-referrer');
      assert.equal(response.headers.get('cache-control'),'no-store');
    }
    const resetToken='fixture_restore_'.repeat(3);
    for (const prefix of ['', '/admin-app']) for (const old of ['/set-password','/control/set-password']) {
      for(const query of ['t='+resetToken,'token='+resetToken]) {
        const response=module.exports.proxy(new NextRequest(config.publicOrigin+prefix+old+'?'+query+'&foreign=discard',{nextConfig:{basePath:'/admin-app'}}));
        assert.equal(response.headers.get('location'),config.publicOrigin+'/admin/set-password?t='+resetToken);
        assert.equal(response.headers.get('referrer-policy'),'no-referrer');
      }
      for(const query of ['t=short','t='+resetToken+'&t='+resetToken,'t='+resetToken+'&token='+resetToken]) {
        const response=module.exports.proxy(new NextRequest(config.publicOrigin+prefix+old+'?'+query,{nextConfig:{basePath:'/admin-app'}}));
        assert.equal(response.headers.get('location'),config.publicOrigin+'/admin/set-password');
      }
    }
    for (const old of ['/control/login','/admin-app/login','/control/set-password','/admin-app/set-password']) {
      const response=module.exports.proxy(new NextRequest(config.publicOrigin+old,{method:'POST',body:'password=discard'}));
      assert.equal(response.status,400);assert.equal(response.headers.get('location'),null);
    }
    const navigation = {...headers, 'sec-fetch-site':'cross-site', 'sec-fetch-mode':'navigate', 'sec-fetch-dest':'document'};
    const document = module.exports.proxy(new NextRequest(config.publicOrigin + '/admin?dealer=paow', {headers:navigation}));
    assert.equal(document.headers.get('x-middleware-rewrite'), config.publicOrigin + '/admin-app/admin?dealer=paow');
    // Known document metadata is normalized before a fetch hop can replace navigate with cors.
    assert.equal(document.headers.get('x-middleware-request-sec-fetch-site'), null);
    assert.equal(document.headers.get('x-middleware-request-cookie'), headers.cookie);
    const foreign = module.exports.proxy(new NextRequest(config.publicOrigin + '/admin', {headers:{...navigation,origin:'https://foreign.example'}}));
    assert.equal(foreign.headers.get('x-middleware-request-origin'), 'https://foreign.example');
    for (const [path, init] of [
      ['/admin-app/api/project', {headers:navigation}],
      ['/admin/_data/catalog', {headers:navigation}],
      ['/admin', {headers:{...navigation,'sec-fetch-dest':'iframe'}}],
      ['/admin', {headers:{...navigation,'next-action':'fixture'}}],
      ['/admin', {method:'POST',headers:navigation,body:'mutation'}],
      ['/control/replies', {method:'POST',headers:navigation,body:'mutation'}],
      ['/control/replies', {headers:{...navigation,'next-action':'fixture'}}],
    ]) {
      const response = module.exports.proxy(new NextRequest(config.publicOrigin + path, init));
      if (path.startsWith('/control/')) assert.equal(response.status,400,path);
      else assert.equal(response.headers.get('x-middleware-request-sec-fetch-site'), 'cross-site', path);
    }
    const transport = module.exports.proxy(new NextRequest(config.publicOrigin + '/admin-app/api/inputs', {headers}));
    assert.equal(transport.headers.get('x-middleware-rewrite'), config.backendOrigin + '/admin-app/api/inputs');
    assert.equal(transport.headers.get('x-middleware-request-x-croupier-vercel-secret'), config.secret);
    const workspace = module.exports.proxy(new NextRequest(config.publicOrigin + '/partner/demo-north/team?_rsc=fixture', {headers}));
    assert.equal(workspace.headers.get('x-middleware-rewrite'), config.publicOrigin + '/admin-app/partner/demo-north/team?_rsc=fixture');
    for (const path of ['/admin-app/api/%61dmin/users', '/partner/demo-north/%74eam']) {
      assert.equal(module.exports.proxy(new NextRequest(config.publicOrigin + path)).status, 400, path);
    }
    for (const path of ['/api/internal', '/partner/api/admin']) {
      assert.equal(module.exports.proxy(new NextRequest(config.publicOrigin + path)).status, 404, path);
    }
    for (const prefix of ['', '/admin-app']) for (const old of ['/login','/control/login','/set-password','/control/set-password']) {
      const query=old.endsWith('set-password')?'t='+resetToken:'returnTo='+encodeURIComponent('/admin/publication?room=room-7');
      const response=module.exports.proxy(new NextRequest('https://standalone.fixture.invalid'+prefix+old+'?'+query,{headers:{host:'standalone.fixture.invalid'},nextConfig:{basePath:'/admin-app'}}));
      const mode=old.endsWith('set-password')?'set-password':'login';
      // The legacy returnTo is kept but canonicalised: the retired publication page with one room is that room's nav.
      const expected=old.endsWith('set-password')?query:'returnTo='+encodeURIComponent('/admin/rooms/room-7');
      assert.equal(response.headers.get('location'),config.publicOrigin+'/admin/'+mode+'?'+expected);
      assert.equal(response.headers.get('referrer-policy'),'no-referrer');
    }
    assert.equal(module.exports.proxy(new NextRequest(config.publicOrigin + '/admin-app/activity')).headers.get('x-middleware-request-cookie'), null);
  } finally {
    for (const [key,value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});
