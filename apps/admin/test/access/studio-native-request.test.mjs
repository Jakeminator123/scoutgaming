import { fixtureDatabaseUrl } from '../../../../test/fixtures/database-url.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server.js';
import { normalizeNativeStudioRequest, normalizeNativeStudioPageRequest, studioDocumentNavigationHeaders, studioDocumentNavigationMetadata } from '../../lib/studio-native-request.mjs';
import { nativeStudioAdminConfiguration, assertNativeStudioRequest } from '../../lib/studio-native-runtime.mjs';
import { createStudioAdminApi } from '../../lib/studio-admin-api.mjs';
import { createDealerForgeApi } from '../../lib/dealers/dealer-forge-api.mjs';
import { studioAdminEndpoint } from '../../lib/studio-admin-contract.mjs';
import { serveAdminWorkspaceData } from '../../lib/admin-workspace-data.mjs';

const publicOrigin='https://public.example.invalid',labOrigin='https://studio.example.invalid';
const environment={
  CROUPIER_PUBLIC_ORIGIN:publicOrigin,
  CROUPIER_STUDIO_ENVIRONMENT_ID:'fixture',CROUPIER_STUDIO_WORKSPACE_ID:'croupier',
  CROUPIER_GAME_DATABASE_URL:fixtureDatabaseUrl('postgres://fixture.neon.tech/fixture?sslmode=require', 'fixture')};
// Configuration is always unified (one public origin); a panel Lab alias is ignored.
const unifiedConfig=()=>nativeStudioAdminConfiguration(environment);
test('standard appearance read crosses both native request guards only with its exact scoped query',()=>{
  const config=unifiedConfig(),path=publicOrigin+'/admin-app/api/admin/standard-appearance';
  const request=new Request(path+'?operatorId=north&roomId=room-source');
  assert.equal(normalizeNativeStudioRequest(request,config).url,request.url);
  assert.doesNotThrow(()=>assertNativeStudioRequest(request,config));
  for(const query of ['operatorId=north','operatorId=north&roomId=a&roomId=b','operatorId=north&roomId=a&extra=x']) {
    const invalid=new Request(path+'?'+query);
    assert.throws(()=>normalizeNativeStudioRequest(invalid,config));assert.throws(()=>assertNativeStudioRequest(invalid,config));
  }
});
// The retired two-origin shape (public frontend rewrite to a separate Lab origin) can no
// longer come from configuration; normalizeNativeStudioRequest still reconciles it, so the
// tests below build it explicitly until that branch is removed.
const config=Object.freeze(Object.fromEntries(Object.entries({...unifiedConfig(),allowedOrigins:[publicOrigin,labOrigin],
  publicHosts:[new URL(publicOrigin).host,new URL(labOrigin).host]}).filter(([key])=>key!=='unifiedUi')));
const scope={environment:'fixture',workspaceId:'croupier'};
const forwarded={host:new URL(publicOrigin).host,'x-forwarded-host':new URL(publicOrigin).host,
  'x-forwarded-proto':'https',origin:publicOrigin,'sec-fetch-site':'same-origin',cookie:'bo_jwt=private-fixture-cookie'};

test('company team read crosses both native transport guards before scoped authorization and lookup',async()=>{
  const config=unifiedConfig();
  for(const prefix of ['/api','/admin-app/api']){
    const request=new NextRequest(publicOrigin+prefix+'/admin/workspace/company-team?operator=north.id',{headers:forwarded});
    const normalized=normalizeNativeStudioRequest(request,config);
    assertNativeStudioRequest(normalized,config);
    const calls=[];
    const response=await serveAdminWorkspaceData(normalized,{
      authorize:async current=>{assertNativeStudioRequest(current,config);calls.push('authorize');},
      runtime:async()=>({listOperatorDirectory:async id=>{calls.push(id);return [{id,name:'North'}];}}),
    });
    assert.equal(response.status,200);assert.deepEqual(calls,['authorize','north.id']);
    assert.equal((await response.json()).operator.id,'north.id');
    await assert.rejects(serveAdminWorkspaceData(normalized,{authorize:async()=>{throw Object.assign(Error('denied'),{statusCode:401});},runtime:async()=>assert.fail('unauthorized runtime')}),error=>error.statusCode===401);
  }
});

test('company team query exception rejects other methods, paths, query shapes and foreign callers',()=>{
  const config=unifiedConfig(),path='/admin-app/api/admin/workspace/company-team';
  for(const [suffix,method,headers] of [
    [path+'?operator=north','POST',forwarded],
    ['/admin-app/api/admin/workspace/companies?operator=north','GET',forwarded],
    [path+'?operator=','GET',forwarded],[path+'?operator=../north','GET',forwarded],
    [path+'?operator=north&operator=south','GET',forwarded],[path+'?operator=north&extra=1','GET',forwarded],
    [path+'?operator=north','GET',{...forwarded,origin:'https://foreign.invalid'}],
    [path+'?operator=north','GET',{...forwarded,'sec-fetch-site':'cross-site'}],
    [path+'?operator=north','GET',{...forwarded,'next-action':'fixture'}],
  ]){
    const request=new NextRequest(publicOrigin+suffix,{method,headers});
    assert.throws(()=>normalizeNativeStudioRequest(request,config),error=>error.statusCode===403);
    assert.throws(()=>assertNativeStudioRequest(request,config),error=>error.statusCode===403);
  }
});

test('unified Next requests preserve the one origin, basePath, credentials and mutation body',async()=>{
  const unified=unifiedConfig();
  const request=new NextRequest(publicOrigin+'/api/admin/tier',{method:'POST',headers:{...forwarded,'content-type':'application/json'},body:'{"tier":"fixture","expectedRevision":3}'});
  const normalized=normalizeNativeStudioRequest(request,unified);
  assert.equal(normalized.url,publicOrigin+'/admin-app/api/admin/tier');
  for(const name of ['host','x-forwarded-host','origin','cookie','sec-fetch-site']) assert.equal(normalized.headers.get(name),request.headers.get(name));
  assert.deepEqual(await normalized.json(),{tier:'fixture',expectedRevision:3});
  assert.doesNotThrow(()=>assertNativeStudioRequest(normalized,unified));
  const canonical=new NextRequest(publicOrigin+'/admin-app/api/auth/session',{nextConfig:{basePath:'/admin-app'},headers:forwarded});
  assert.equal(normalizeNativeStudioRequest(canonical,unified),canonical);
});

test('unified requests reject secondary and foreign authority before native dispatch',()=>{
  const unified=unifiedConfig();
  for(const change of [{host:'studio.example.invalid'},{host:'evil.invalid'},
    {'x-forwarded-host':'studio.example.invalid'},{'x-forwarded-host':'evil.invalid'},
    {'x-forwarded-host':'public.example.invalid,evil.invalid'},{'x-forwarded-host':'public.example.invalid:443'},
    {origin:labOrigin},{origin:'https://evil.invalid'},{'x-forwarded-proto':'http'},
    {'sec-fetch-site':'cross-site'},{'next-action':'fixture'}]){
    assert.throws(()=>normalizeNativeStudioRequest(new NextRequest(publicOrigin+'/api/admin/overview',{headers:{...forwarded,...change}}),unified),error=>error.statusCode===403);
  }
  for(const address of [labOrigin+'/api/admin/overview','https://evil.invalid/api/admin/overview',
    'http://public.example.invalid/api/admin/overview',publicOrigin+'/api/admin/%6fverview',
    publicOrigin+'/api/admin/overview?x=1',publicOrigin+'/api/admin/overview#x']){
    assert.throws(()=>normalizeNativeStudioRequest(new NextRequest(address,{headers:forwarded}),unified),error=>error.statusCode===403);
  }
  // One entry is an explicit deployment mode, never inferred from a shortened list.
  const singleWithoutMode={...unified};delete singleWithoutMode.unifiedUi;
  assert.throws(()=>normalizeNativeStudioRequest(new Request(publicOrigin+'/admin-app/api/auth/session'),singleWithoutMode),error=>error.statusCode===403);
  assert.throws(()=>normalizeNativeStudioRequest(new Request(publicOrigin+'/admin-app/api/auth/session'),{...config,unifiedUi:true}),error=>error.statusCode===403);
});

test('unified SSR navigation keeps its exact host and cookie without trusting a second alias',()=>{
  const unified=unifiedConfig();
  for(const path of ['/admin/login','/partner/login','/admin-app/administration']){
    const request=normalizeNativeStudioPageRequest(new Request('http://public.example.invalid'+path,{headers:forwarded}),unified);
    assert.equal(new URL(request.url).origin,publicOrigin);
    assert.equal(new URL(request.url).pathname,path.startsWith('/admin-app/')?path:'/admin-app'+path);
    assert.equal(request.headers.get('cookie'),forwarded.cookie);
    assert.equal(request.headers.get('origin'),publicOrigin);
  }
  for(const [origin,headers] of [[labOrigin,forwarded],[publicOrigin,{...forwarded,origin:labOrigin}],
    [publicOrigin,{...forwarded,host:'studio.example.invalid'}],[publicOrigin,{...forwarded,'x-forwarded-host':'studio.example.invalid'}],
    [publicOrigin,{...forwarded,'next-action':'fixture'}]]){
    assert.throws(()=>normalizeNativeStudioPageRequest(new Request(origin+'/admin/login',{headers}),unified),error=>error.statusCode===403);
  }
});

test('real Next Request restores only the configured native basePath and retains credentials',async()=>{
  const next=new NextRequest(labOrigin+'/api/auth/login',{method:'POST',headers:{'content-type':'application/json',origin:labOrigin,cookie:'bo_jwt=fixture'},body:'{"user":"fixture","pass":"fixture-password"}'});
  const normalized=normalizeNativeStudioRequest(next,config);
  assert.equal(normalized.url,labOrigin+'/admin-app/api/auth/login');
  assert.equal(normalized.headers.get('cookie'),'bo_jwt=fixture');
  assert.equal(normalized.headers.get('origin'),labOrigin);
  assert.deepEqual(await normalized.json(),{user:'fixture',pass:'fixture-password'});
  assert.doesNotThrow(()=>assertNativeStudioRequest(normalized,config));
  const canonical=new NextRequest(labOrigin+'/admin-app/api/auth/session',{nextConfig:{basePath:'/admin-app'}});
  assert.equal(normalizeNativeStudioRequest(canonical,config).url,labOrigin+'/admin-app/api/auth/session');
});

test('public frontend rewrite preserves original CSRF origin, cookie and body for native handlers',async()=>{
  const request=new NextRequest(labOrigin+'/api/admin/tier',{method:'POST',headers:{...forwarded,'content-type':'application/json'},body:'{"tier":"fixture","expectedRevision":3}'});
  const normalized=normalizeNativeStudioRequest(request,config);
  assert.equal(normalized.url,publicOrigin+'/admin-app/api/admin/tier');
  assert.equal(normalized.headers.get('host'),new URL(publicOrigin).host);
  assert.equal(normalized.headers.get('x-forwarded-host'),new URL(publicOrigin).host);
  assert.equal(normalized.headers.get('origin'),publicOrigin);
  assert.equal(normalized.headers.get('cookie'),forwarded.cookie);
  assert.equal(normalized.headers.get('sec-fetch-site'),'same-origin');
  assert.deepEqual(await normalized.json(),{tier:'fixture',expectedRevision:3});
  assert.doesNotThrow(()=>assertNativeStudioRequest(normalized,config));
});

test('a rewritten exact native read reaches existing authorization and role checks',async()=>{
  let authorized=0;const request=normalizeNativeStudioRequest(new NextRequest(labOrigin+'/api/admin/overview',{headers:forwarded}),config);
  const api=createStudioAdminApi({authorize:async r=>{authorized++;assert.equal(r.headers.get('cookie'),forwarded.cookie);return {user:'fixture',role:'admin',scope};},allowedOrigins:config.allowedOrigins,publicHosts:config.publicHosts,handlers:new Map([['GET /admin-app/api/admin/overview',async()=>({fixture:true})]])});
  assert.equal((await api.handle(request)).status,200);assert.equal(authorized,1);
  const deniedApi=createStudioAdminApi({authorize:async()=>null,allowedOrigins:config.allowedOrigins,publicHosts:config.publicHosts,handlers:new Map([['GET /admin-app/api/admin/overview',async()=>{assert.fail('unauthenticated handler');}]])});
  assert.equal((await deniedApi.handle(request)).status,401);
});

test('rewritten native writes retain CSRF and transaction authorization without granting reader writes',async()=>{
  const endpoint=studioAdminEndpoint('POST','/admin-app/api/admin/tier');let writes=0,locks=0;let role='admin';
  const api=createStudioAdminApi({authorize:async()=>({user:'fixture',role,scope}),allowedOrigins:config.allowedOrigins,publicHosts:config.publicHosts,
    handlers:new Map([['POST /admin-app/api/admin/tier',async context=>{writes++;assert.equal(context.actor.role,'admin');assert.deepEqual(context.body,{expectedRevision:3,tier:'fixture'});return {fixture:true};}]]),
    gates:new Map(endpoint.handlerRequirements.map(name=>[name,async()=>true])),mutationTransaction:async work=>{locks++;return work();}});
  const request=()=>normalizeNativeStudioRequest(new NextRequest(labOrigin+'/api/admin/tier',{method:'POST',headers:{...forwarded,host:new URL(labOrigin).host,'content-type':'application/json'},body:'{"expectedRevision":3,"tier":"fixture"}'}),config);
  assert.equal((await api.handle(request())).status,200);assert.equal(writes,1);assert.equal(locks,1);
  role='reader';assert.equal((await api.handle(request())).status,403);assert.equal(writes,1);assert.equal(locks,1);
  const missingOrigin={...forwarded,'content-type':'application/json'};delete missingOrigin.origin;
  role='admin';const noOrigin=normalizeNativeStudioRequest(new NextRequest(labOrigin+'/api/admin/tier',{method:'POST',headers:missingOrigin,body:'{"expectedRevision":3,"tier":"fixture"}'}),config);
  assert.equal((await api.handle(noOrigin)).status,403);assert.equal(writes,1);assert.equal(locks,1);
});

test('foreign/mixed forwarding, origins, insecure protocol and cross-site/action requests stay rejected',()=>{
  for(const change of [{'x-forwarded-host':'evil.invalid'},{'x-forwarded-host':'public.example.invalid,evil.invalid'},
    {'x-forwarded-host':'public.example.invalid:443'}, {host:'evil.invalid'}, {origin:'https://evil.invalid'},
    {origin:labOrigin},{'x-forwarded-proto':'http'},{'sec-fetch-site':'cross-site'},{'next-action':'fixture'}]){
    assert.throws(()=>normalizeNativeStudioRequest(new NextRequest(labOrigin+'/api/admin/overview',{headers:{...forwarded,...change}}),config),error=>error.statusCode===403);
  }
  assert.throws(()=>normalizeNativeStudioRequest(new NextRequest(publicOrigin+'/api/admin/overview',{headers:{'x-forwarded-host':new URL(labOrigin).host}}),config),error=>error.statusCode===403);
  for(const address of ['https://evil.invalid/api/admin/overview',labOrigin+'/api/admin/%6fverview',labOrigin+'/api/admin/overview?x=1',labOrigin+'/api/admin/overview#x']){
    assert.throws(()=>normalizeNativeStudioRequest(new NextRequest(address),config),error=>error.statusCode===403);
  }
});

test('already canonical requests and unrelated paths never receive another namespace or forward origin',()=>{
  const canonical=new Request(publicOrigin+'/admin-app/api/admin/overview');assert.equal(normalizeNativeStudioRequest(canonical,config),canonical);
  const local={...config,apiBase:'/api/admin',authBase:'/api/auth'};
  const base=new Request(labOrigin+'/api/auth/session');assert.equal(normalizeNativeStudioRequest(base,local),base);
  for(const path of ['/api/unknown','/other/api/admin/overview','/admin-app/studio/api/admin/overview']){
    const request=new Request(labOrigin+path);assert.equal(normalizeNativeStudioRequest(request,config),request);
  }
});

test('Forge reads restore Next basePath through direct and public requests before scoped authorization',async()=>{
  let reads=0,authorized=0;
  const service={status:async()=>({migrationReady:true,runwayConfigured:false}),listDealers:async()=>{reads++;return [{id:'paow',label:'Paow'}];},
    state:async id=>{reads++;return {dealer:{id}};},anchorResponse:async()=>{reads++;return new Response('fixture-anchor',{headers:{'Cache-Control':'private, no-store'}});}};
  const api=createDealerForgeApi({config,authorize:async request=>{authorized++;assert.equal(request.headers.get('cookie'),forwarded.cookie);return {user:'fixture',role:'admin',scope};}},{service});
  for(const [headers,origin] of [[{origin:labOrigin,cookie:forwarded.cookie},labOrigin],[forwarded,publicOrigin]]){
    for(const path of ['/api/forge','/api/forge/paow','/api/forge/paow/anchor/vila']){
      const request=new NextRequest(labOrigin+path,{headers});
      assert.equal(normalizeNativeStudioRequest(request,config).url,origin+'/admin-app'+path);
      assert.equal((await api.handle(request)).status,200,path);
    }
  }
  assert.equal(reads,6);assert.equal(authorized,6);
  const canonical=new NextRequest(labOrigin+'/admin-app/api/forge',{nextConfig:{basePath:'/admin-app'},headers:{cookie:forwarded.cookie}});
  assert.equal(normalizeNativeStudioRequest(canonical,config),canonical);
  assert.equal((await api.handle(canonical)).status,200);
  for(const session of [null,{user:'fixture',role:'reader',scope},{user:'fixture',role:'admin',scope:{...scope,workspaceId:'other'}}]){
    const denied=createDealerForgeApi({config,authorize:async()=>session},{service});
    assert.equal((await denied.handle(new NextRequest(labOrigin+'/api/forge'))).status,403);
  }
  assert.equal(reads,7);
});

test('Ta bort en version har samma session, ursprung och behörighet som övriga skrivningar',async()=>{
  const versionId='11111111-1111-4111-8111-111111111111',calls=[];
  let session={user:'fixture',role:'admin',scope};
  const service={studio:{removalCheck:async(id,version)=>{calls.push(['check',id,version]);return {token:'t'};},
    removeVersion:async(id,version,body,options)=>{await options.stillAuthorized();calls.push(['delete',id,version,body]);return {removed:version};}}};
  const api=createDealerForgeApi({config,authorize:async()=>session},{service});
  const post=(action,body={},site='same-origin')=>new Request(labOrigin+`/admin-app/api/forge/paow/studio/${versionId}/${action}`,{method:'POST',headers:{origin:labOrigin,'sec-fetch-site':site,'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await api.handle(post('delete-check'))).status,200);
  assert.equal((await api.handle(post('delete',{token:'t'}))).status,200);
  assert.deepEqual(calls,[['check','paow',versionId],['delete','paow',versionId,{token:'t'}]]);
  assert.equal((await api.handle(post('delete',{token:'t'},'cross-site'))).status,403);
  assert.equal((await api.handle(new Request(labOrigin+`/admin-app/api/forge/paow/studio/${versionId}/delete`))).status,405,'en läsning raderar aldrig');
  for(const denied of [null,{...session,role:'reader'},{...session,scope:{...scope,workspaceId:'foreign'}}]){
    session=denied;assert.equal((await api.handle(post('delete-check'))).status,403);assert.equal((await api.handle(post('delete',{token:'t'}))).status,403);
  }
  assert.equal(calls.length,2);
});

test('Töm arkivet och Ta bort ett dealermaterial har samma session, ursprung och behörighet som övriga skrivningar',async()=>{
  const materialId='22222222-2222-4222-8222-222222222222',calls=[];
  let session={user:'fixture',role:'admin',scope};
  const service={studio:{archiveCheck:async()=>{calls.push(['archive-check']);return {token:'t'};},
    clearArchive:async(body,options)=>{await options.stillAuthorized();calls.push(['archive',body]);return {removed:[],kept:0};},
    materialRemovalCheck:async(id,material)=>{calls.push(['material-check',id,material]);return {token:'t'};},
    removeMaterial:async(id,material,body,options)=>{await options.stillAuthorized();calls.push(['material',id,material,body]);return {removed:material};}}};
  const api=createDealerForgeApi({config,authorize:async()=>session},{service});
  const post=(path,body={},site='same-origin')=>new Request(labOrigin+`/admin-app/api/forge/${path}`,{method:'POST',headers:{origin:labOrigin,'sec-fetch-site':site,'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await api.handle(post('studio/archive/delete-check'))).status,200);
  assert.equal((await api.handle(post('studio/archive/delete-check',{extra:1}))).status,400,'kontrollen tar ingen indata');
  assert.equal((await api.handle(post('studio/archive/delete',{token:'t'}))).status,200);
  assert.equal((await api.handle(post(`paow/studio/materials/${materialId}/delete-check`))).status,200);
  assert.equal((await api.handle(post(`paow/studio/materials/${materialId}/delete`,{token:'t'}))).status,200);
  assert.deepEqual(calls,[['archive-check'],['archive',{token:'t'}],['material-check','paow',materialId],['material','paow',materialId,{token:'t'}]]);
  assert.equal((await api.handle(post('studio/archive/delete',{token:'t'},'cross-site'))).status,403);
  assert.equal((await api.handle(new Request(labOrigin+'/admin-app/api/forge/studio/archive/delete'))).status,404,'en läsning tömmer aldrig arkivet');
  for(const denied of [null,{...session,role:'reader'},{...session,scope:{...scope,workspaceId:'foreign'}}]){
    session=denied;assert.equal((await api.handle(post('studio/archive/delete',{token:'t'}))).status,403);
    assert.equal((await api.handle(post(`paow/studio/materials/${materialId}/delete`,{token:'t'}))).status,403);
  }
  assert.equal(calls.length,4);
});

test('V3 version endpoints preserve scope, CSRF, multipart bytes and authorization rechecks',async()=>{
  const versionId='11111111-1111-4111-8111-111111111111',calls=[];
  let session={user:'fixture',role:'admin',scope};
  const service={studio:{state:async id=>({dealer:{id}}),image:async()=>new Response('image'),material:async()=>new Response('material'),create:async(id,body,options)=>{
    await options.stillAuthorized();calls.push({id,body,options});return {revision:1};
  }}};
  service.studio.createMaterial=service.studio.create;service.studio.materialImage=async()=>new Response('candidate');
  const api=createDealerForgeApi({config,authorize:async()=>session},{service});
  const headers={origin:labOrigin,'sec-fetch-site':'same-origin'};
  const body={requestId:versionId,expectedRevision:null,title:'Kevin',description:'Lugn vila'};
  const post=()=>new Request(labOrigin+'/admin-app/api/forge/paow/studio',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await api.handle(post())).status,200);assert.deepEqual(calls[0].body,body);
  const form=new FormData();form.set('metadata',JSON.stringify(body));form.set('file',new File([new Uint8Array(32)],'photo.png',{type:'image/png'}));
  assert.equal((await api.handle(new Request(labOrigin+'/admin-app/api/forge/paow/studio',{method:'POST',headers,body:form}))).status,200);
  assert.equal(calls[1].options.imageBytes.length,32);assert.equal(calls[1].options.contentType,'image/png');
  const materialForm=new FormData();materialForm.set('metadata',JSON.stringify({...body,role:'chair'}));materialForm.set('file',new File([new Uint8Array(32)],'chair.png',{type:'image/png'}));
  assert.equal((await api.handle(new Request(labOrigin+'/admin-app/api/forge/paow/studio/materials',{method:'POST',headers,body:materialForm}))).status,200);
  assert.equal(calls[2].body.role,'chair');
  assert.equal((await api.handle(new Request(labOrigin+`/admin-app/api/forge/paow/studio/${versionId}/image`,{method:'HEAD'}))).status,200);
  const materialUrl=labOrigin+`/admin-app/api/forge/paow/studio/${versionId}/background`;
  assert.equal((await api.handle(new Request(materialUrl))).status,200);
  const candidateUrl=labOrigin+`/admin-app/api/forge/paow/studio/materials/${versionId}`;
  assert.equal((await api.handle(new Request(candidateUrl))).status,200);
  const invalid=post();invalid.headers.set('sec-fetch-site','cross-site');assert.equal((await api.handle(invalid)).status,403);
  for(const denied of [null,{...session,role:'reader'},{...session,scope:{...scope,workspaceId:'foreign'}}]){
    session=denied;assert.equal((await api.handle(post())).status,403);
    assert.equal((await api.handle(new Request(materialUrl))).status,403);
    assert.equal((await api.handle(new Request(candidateUrl))).status,403);
  }
  assert.equal(calls.length,3);
});

test('Forge writes preserve body, CSRF and fresh authorization after the public rewrite',async()=>{
  let writes=0,authorized=0,role='admin';
  const api=createDealerForgeApi({config,authorize:async request=>{authorized++;assert.equal(request.headers.get('cookie'),forwarded.cookie);return {user:'fixture',role,scope};}},
    {service:{createDealer:async(body,{actor})=>{writes++;assert.deepEqual(body,{dealerId:'paow',label:'Paow'});assert.equal(actor,'fixture');return {dealer:body};}}});
  const request=(headers=forwarded)=>new NextRequest(labOrigin+'/api/forge/dealers',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({dealerId:'paow',label:'Paow'})});
  assert.equal((await api.handle(request())).status,200);assert.equal(writes,1);assert.equal(authorized,2);
  role='reader';assert.equal((await api.handle(request())).status,403);assert.equal(writes,1);
  role='admin';
  const missingOrigin={...forwarded};delete missingOrigin.origin;
  const missingSite={...forwarded};delete missingSite['sec-fetch-site'];
  for(const headers of [missingOrigin,missingSite,{...forwarded,origin:'https://evil.invalid'},{...forwarded,'sec-fetch-site':'cross-site'}]){
    assert.equal((await api.handle(request(headers))).status,403);
  }
  assert.equal(writes,1);
  let rechecks=0;
  const revoked=createDealerForgeApi({config,authorize:async()=>++rechecks===1?{user:'fixture',role:'admin',scope}:null},
    {service:{createDealer:async()=>assert.fail('revoked session reached mutation')}});
  assert.equal((await revoked.handle(request())).status,403);assert.equal(rechecks,2);
});

test('Forge transport keeps query, action, origin and near-match endpoint restrictions',async()=>{
  const api=createDealerForgeApi({config,authorize:async()=>{assert.fail('rejected transport reached authorization');}},{service:{}});
  for(const path of ['/api/forge?x=1','/api/forge/paow/anchor/vila?v=abcdef123456','/api/forge/%70aow','/api/forge#fragment']){
    assert.equal((await api.handle(new NextRequest(labOrigin+path,{headers:forwarded}))).status,403,path);
  }
  for(const change of [{'next-action':'fixture'},{'sec-fetch-site':'cross-site'},{'x-forwarded-host':'evil.invalid'},{origin:labOrigin}]){
    assert.equal((await api.handle(new NextRequest(labOrigin+'/api/forge',{headers:{...forwarded,...change}}))).status,403);
  }
  for(const path of ['/api/forgery','/api/forge-extra','/other/api/forge']){
    const request=new NextRequest(labOrigin+path);
    assert.equal(normalizeNativeStudioRequest(request,config),request);
    assert.equal((await api.handle(request)).status,404);
  }
});

test('both native SSR pages reconcile only exact Lab/public rewrites and keep the same cookie/Origin',()=>{
  for(const path of ['/', '/administration', '/admin-app/administration', '/videos', '/openclaw']){
    for(const [address,headers] of [
      ['http://studio.example.invalid'+path,{host:'studio.example.invalid'}],
      [labOrigin+path,{...forwarded,host:'studio.example.invalid'}],
      ['http://public.example.invalid'+path,forwarded],
    ]){
      const request=normalizeNativeStudioPageRequest(new Request(address,{headers}),config);
      const expectedOrigin=headers['x-forwarded-host']?'https://public.example.invalid':labOrigin;
      const expectedPath=path==='/admin-app/administration'?path:'/admin-app'+(path==='/'?'':path);
      assert.equal(request.url,expectedOrigin+expectedPath);
      assert.equal(request.headers.get('cookie'),headers.cookie??null);
      assert.equal(request.headers.get('origin'),headers.origin??null);
      assert.doesNotThrow(()=>assertNativeStudioRequest(request,config));
    }
  }
});

test('the page navigation exception cannot relax API, Origin, forwarded host/protocol or body checks',()=>{
  const navigation={...forwarded,'sec-fetch-site':'cross-site','sec-fetch-mode':'navigate','sec-fetch-dest':'document'};
  const page=normalizeNativeStudioPageRequest(new Request(labOrigin+'/administration',{headers:navigation}),config);
  assert.equal(page.headers.get('sec-fetch-site'),null);
  assert.equal(page.headers.get('origin'),publicOrigin);
  assert.equal(page.headers.get('cookie'),forwarded.cookie);
  for(const path of ['/api/admin/overview','/admin-app/api/admin/overview','/api/auth/session']){
    assert.throws(()=>normalizeNativeStudioPageRequest(new Request(labOrigin+path,{headers:navigation}),config),error=>error.statusCode===403);
  }
  assert.throws(()=>normalizeNativeStudioRequest(new Request(labOrigin+'/api/admin/overview',{headers:navigation}),config),error=>error.statusCode===403);
  const nonDocument={...navigation,'sec-fetch-dest':'empty'};
  assert.throws(()=>normalizeNativeStudioPageRequest(new Request(labOrigin+'/administration',{headers:nonDocument}),config),error=>error.statusCode===403);
  for(const change of [{host:'evil.invalid'},{'x-forwarded-host':'evil.invalid'},
    {'x-forwarded-host':'public.example.invalid,studio.example.invalid'}, {'x-forwarded-proto':'http'},
    {origin:'https://evil.invalid'}, {origin:labOrigin}, {'next-action':'fixture'}]){
    assert.throws(()=>normalizeNativeStudioPageRequest(new Request(labOrigin+'/administration',{headers:{...navigation,...change}}),config),error=>error.statusCode===403);
  }
  for(const address of ['http://evil.invalid/administration',labOrigin+'/administration?x=1',labOrigin+'/administration#x',labOrigin+'/%61dministration']){
    assert.throws(()=>normalizeNativeStudioPageRequest(new Request(address,{headers:navigation}),config),error=>error.statusCode===403);
  }
  assert.throws(()=>normalizeNativeStudioPageRequest(new Request(labOrigin+'/administration',{method:'POST',headers:navigation,body:'mutation'}),config),error=>error.statusCode===403);
  assert.throws(()=>normalizeNativeStudioRequest(new Request('http://studio.example.invalid/api/auth/session'),config),error=>error.statusCode===403);
});


test('only the room preparation GET retains two exact query keys through the public rewrite', async () => {
  const query = '?operatorId=north&presentationLaneId=vip-presentation';
  const request = normalizeNativeStudioRequest(new NextRequest(labOrigin + '/api/admin/presentation-room' + query, { headers: forwarded }), config);
  assert.equal(request.url, publicOrigin + '/admin-app/api/admin/presentation-room' + query);
  assert.equal(request.headers.get('cookie'), forwarded.cookie);
  assert.doesNotThrow(() => assertNativeStudioRequest(request, config));
  let reads = 0;
  const api = createStudioAdminApi({ authorize: async () => ({ user: 'fixture', role: 'admin', scope }), allowedOrigins: config.allowedOrigins, publicHosts: config.publicHosts,
    handlers: new Map([['GET /admin-app/api/admin/presentation-room', async context => { reads++; assert.equal(new URL(context.request.url).search, query); return { ok: true }; }]]) });
  assert.equal((await api.handle(request)).status, 200); assert.equal(reads, 1);
  for (const [method, extra] of [['POST', query], ['GET', query + '&x=1'], ['GET', query + '&operatorId=other'], ['GET', '?operatorId=north'], ['GET', '?operatorId=north&presentationLaneId=constructor']]) {
    assert.throws(() => normalizeNativeStudioRequest(new NextRequest(labOrigin + '/api/admin/presentation-room' + extra, { method, headers: forwarded }), config), error => error.statusCode === 403);
  }
  assert.throws(() => normalizeNativeStudioRequest(new NextRequest(labOrigin + '/api/admin/presentation-room' + query, { headers: { ...forwarded, origin: 'https://evil.invalid' } }), config), error => error.statusCode === 403);
});

test('known Admin document navigation remains readable when transport omits mode and destination',()=>{
  const navigation={...forwarded,'sec-fetch-site':'cross-site','sec-fetch-mode':'navigate','sec-fetch-dest':'document'};
  for(const path of ['/admin','/admin/dealers','/admin/lobby','/admin/admin/accounts','/admin-app/admin','/admin-app/admin/dealers']) {
    const headers=studioDocumentNavigationHeaders(new Request(publicOrigin+path,{headers:navigation}));
    assert.equal(headers.get('sec-fetch-site'),null);
    assert.equal(headers.get('cookie'),forwarded.cookie);
    assert.equal(headers.get('origin'),publicOrigin);
    headers.delete('sec-fetch-mode');headers.delete('sec-fetch-dest');
    assert.doesNotThrow(()=>normalizeNativeStudioPageRequest(new Request(publicOrigin+path,{headers}),config));
  }
  for(const path of ['/control/replies','/admin/dealers','/admin-app/admin/dealers']) {
    const foreign=studioDocumentNavigationHeaders(new Request(publicOrigin+path,{headers:{...navigation,origin:'https://evil.invalid'}}));
    assert.equal(foreign.get('origin'),'https://evil.invalid');
    assert.throws(()=>normalizeNativeStudioPageRequest(new Request(publicOrigin+path,{headers:foreign}),config),error=>error.statusCode===403);
  }
  for(const path of ['/api/replies','/admin-app/api/replies','/control/api/replies','/control/replies/extra','/admin-app/_next/static/test.js','/admin/_data/catalog','/admin/_assets/admin/app.js','/admin/unknown','/admin-app/admin/_data/catalog','/unknown']) {
    const headers=studioDocumentNavigationHeaders(new Request(publicOrigin+path,{headers:navigation}));
    assert.equal(headers.get('sec-fetch-site'),'cross-site',path);
  }
  for(const change of [{'sec-fetch-mode':'cors'},{'sec-fetch-dest':'empty'},{'sec-fetch-dest':'iframe'},{'sec-fetch-mode':null},{'sec-fetch-dest':null},{'next-action':'fixture'}]) {
    const headers=new Headers(navigation);for(const [key,value] of Object.entries(change)){if(value===null)headers.delete(key);else headers.set(key,value);}
    for(const path of ['/control/replies','/admin/dealers','/admin-app/admin/dealers'])
      assert.equal(studioDocumentNavigationHeaders(new Request(publicOrigin+path,{headers})).get('sec-fetch-site'),'cross-site');
  }
  for(const path of ['/control/replies','/admin/dealers','/admin-app/admin/dealers'])
    assert.equal(studioDocumentNavigationHeaders(new Request(publicOrigin+path,{method:'POST',headers:navigation,body:'mutation'})).get('sec-fetch-site'),'cross-site');
});

test('proxy cors document handling keeps API, Origin, action, method and frame boundaries',()=>{
  const document={'sec-fetch-site':'cross-site','sec-fetch-mode':'cors','sec-fetch-dest':'document'};
  const rejected=[
    ...['/api/admin/overview','/admin-app/api/auth/session','/control/api/replies','/control/replies/extra',
      '/admin/_data/catalog','/admin-app/admin/_data/catalog','/admin/_assets/admin/app.js',
      '/admin/unknown','/admin-app/_next/static/test.js','/unknown'].map(path=>({path})),
    ...['POST','HEAD'].map(method=>({method})),{method:'POST',body:'mutation'},
    ...[publicOrigin,'https://evil.invalid','null'].map(origin=>({headers:{origin}})),
    ...['iframe','empty','image',null].map(value=>({headers:{'sec-fetch-dest':value}})),
    ...['same-origin','no-cors',null].map(value=>({headers:{'sec-fetch-mode':value}})),
    ...['fixture',''].map(value=>({headers:{'next-action':value}})),
  ];
  for(const change of rejected){
    const headers=new Headers(document);
    for(const [key,value] of Object.entries(change.headers??{})){if(value===null)headers.delete(key);else headers.set(key,value);}
    const request=new Request(publicOrigin+(change.path??'/admin/dealers'),{method:change.method??'GET',headers,...(change.body?{body:change.body}:{})});
    const protectedHeaders=studioDocumentNavigationHeaders(request);
    assert.equal(protectedHeaders.get('sec-fetch-site'),'cross-site',JSON.stringify(change));
    assert.equal(protectedHeaders.get('origin'),headers.get('origin'));
    assert.throws(()=>normalizeNativeStudioPageRequest(new Request(request,{headers:protectedHeaders}),config),error=>error.statusCode===403);
  }
});

test('known Admin documents accept only the observed cors document transport without Origin',()=>{
  for(const path of ['/admin','/admin/dealers','/admin-app/admin/dealers']){
    const request=new Request(publicOrigin+path,{headers:{cookie:forwarded.cookie,
      'sec-fetch-site':'cross-site','sec-fetch-mode':'cors','sec-fetch-dest':'document'}});
    const headers=studioDocumentNavigationHeaders(request);
    assert.equal(headers.has('sec-fetch-site'),false,path);
    assert.equal(headers.get('cookie'),forwarded.cookie);
    assert.equal(headers.has('origin'),false);
    assert.doesNotThrow(()=>normalizeNativeStudioPageRequest(new Request(request,{headers}),config));
  }
});

test('transport diagnostics keep only fixed enums and booleans while rejected reads stay rejected',()=>{
  const privateValue='never-log-fixture-private';
  const request=new Request(publicOrigin+'/control/replies?dealer='+privateValue,{headers:{...forwarded,origin:privateValue,cookie:privateValue,'sec-fetch-mode':privateValue,'sec-fetch-dest':privateValue,'sec-fetch-site':'cross-site','next-action':privateValue}});
  const metadata=studioDocumentNavigationMetadata(request);
  assert.deepEqual(metadata,{controlDocument:true,mode:'other',destination:'other',crossSite:true,originPresent:true,actionPresent:true});
  assert.equal(JSON.stringify(metadata).includes(privateValue),false);
  assert.throws(()=>normalizeNativeStudioPageRequest(new Request(publicOrigin+'/control/replies',{headers:request.headers}),config),error=>{
    assert.equal(error.statusCode,403);assert.deepEqual(error.studioNavigation,{stage:'ssr',...metadata});assert.equal(JSON.stringify(error.studioNavigation).includes(privateValue),false);return true;
  });
  const absent=studioDocumentNavigationMetadata(new Request(publicOrigin+'/control/replies'));
  assert.equal(absent.mode,'missing');assert.equal(absent.destination,'missing');
});

test('rejected SSR reads built with a synthetic root URL expose fixed metadata without relaxing the guard',()=>{
  for(const path of ['/','/admin-app']){
    const request=new Request(publicOrigin+path,{headers:{cookie:'private-fixture-only','sec-fetch-mode':'cors','sec-fetch-dest':'document','sec-fetch-site':'cross-site'}});
    assert.throws(()=>normalizeNativeStudioPageRequest(request,config),error=>{
      assert.equal(error.statusCode,403);
      assert.deepEqual(error.studioNavigation,{stage:'ssr',controlDocument:false,mode:'cors',destination:'document',crossSite:true,originPresent:false,actionPresent:false});
      assert.equal(JSON.stringify(error.studioNavigation).includes('private-fixture-only'),false);return true;
    });
  }
});


test('known partner documents retain credentials across cors/document middleware and SSR hops',()=>{
  const navigation={cookie:forwarded.cookie,'sec-fetch-site':'cross-site','sec-fetch-mode':'cors','sec-fetch-dest':'document'};
  for(const path of ['/partner','/partner/demo-north','/partner/demo-north/rooms','/admin-app/partner/demo-north/rooms']) {
    const request=new Request(publicOrigin+path,{headers:navigation});
    const headers=studioDocumentNavigationHeaders(request);
    assert.equal(headers.get('sec-fetch-site'),null,path);
    assert.equal(headers.get('cookie'),forwarded.cookie);
    for(const transported of [request,new Request(request,{headers})]) {
      const page=normalizeNativeStudioPageRequest(transported,config);
      assert.equal(page.headers.get('cookie'),forwarded.cookie);
      assert.equal(page.headers.has('origin'),false);
      assert.equal(page.headers.has('sec-fetch-site'),false);
      assert.doesNotThrow(()=>assertNativeStudioRequest(page,config));
    }
    // The document exception is not available to native API callers.
    assert.throws(()=>normalizeNativeStudioRequest(request,config),error=>error.statusCode===403);
  }
});

test('partner cors/document exception excludes API, unknown routes, actions, Origin, methods and frames',()=>{
  const document={'sec-fetch-site':'cross-site','sec-fetch-mode':'cors','sec-fetch-dest':'document'};
  const rejected=[
    ...['/api/partner/branding','/admin-app/api/partner/branding','/partner/api/rooms',
      '/partner/demo-north/unknown','/partner/demo-north/rooms/extra','/partner/login',
      '/partner/demo-north/_data','/admin-app/partner/demo-north/unknown'].map(path=>({path})),
    ...['POST','HEAD'].map(method=>({method})),{method:'POST',body:'mutation'},
    ...[publicOrigin,'https://evil.invalid','null'].map(origin=>({headers:{origin}})),
    ...['iframe','empty','image',null].map(value=>({headers:{'sec-fetch-dest':value}})),
    ...['same-origin','no-cors',null].map(value=>({headers:{'sec-fetch-mode':value}})),
    ...['fixture',''].map(value=>({headers:{'next-action':value}})),
    {headers:{host:'evil.invalid'}},{headers:{'x-forwarded-host':'evil.invalid'}},
    {headers:{'x-forwarded-proto':'http'}},
  ];
  for(const change of rejected) {
    const headers=new Headers(document);
    for(const [key,value] of Object.entries(change.headers??{})){if(value===null)headers.delete(key);else headers.set(key,value);}
    const request=new Request(publicOrigin+(change.path??'/partner/demo-north/rooms'),{method:change.method??'GET',headers,...(change.body?{body:change.body}:{})});
    assert.throws(()=>normalizeNativeStudioPageRequest(request,config),error=>error.statusCode===403,JSON.stringify(change));
    assert.equal(request.headers.get('origin'),headers.get('origin'));
  }
});
