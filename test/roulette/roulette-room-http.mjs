import test from 'node:test';
import {zoomComposition} from '../../apps/studio/lib/composition-zoom.mjs';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {rouletteDocument} from '../../services/game/games/roulette/http.mjs';
import {createMediaRuntimeServices} from '../../packages/studio-registry/server/media-runtime.mjs';
import {createMediaBlobIndex} from '../../packages/studio-registry/server/media-blob-index.mjs';
import {createBlobMediaStore} from '../../packages/studio-registry/server/blob-reader.mjs';
import {createMediaLayout} from '../../packages/studio-registry/server/media-layout.mjs';
import {createEmptyRuntimeMediaCatalog,validateRuntimeCatalogRecord,runtimeCatalogRevision} from '../../packages/studio-registry/server/runtime-catalog.mjs';
import {backendPlatformPath,platformBackendHeaders,forwardRouletteConditional,ROULETTE_CONDITIONAL_HEADER} from '../../packages/navigation/server/platform-routing.mjs';
import {vercelIngressRequest} from '../../ops/cloud/vercel-ingress.mjs';
import {BETS,BET_BY_ID,WHEEL,pocketColor} from '../../services/game/games/roulette/rules.mjs';
import {tableBetGeometry,chipBreakdown,TABLE_ARTWORK} from '../../services/game/public/roulette/table-layout.mjs';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {runInNewContext} from 'node:vm';
import {validatePublicOperatorRooms} from '../../packages/presentation/contracts/operator-rooms-contract.mjs';
import {validatePublicOperatorPreview,previewMediaPath} from '../../packages/presentation/contracts/operator-preview-contract.mjs';
import {readChoices,choicesStorageKey} from '../../packages/presentation/runtime/player-choices.mjs';
import {defaultCompositionSettings} from '../../packages/presentation/contracts/composition-settings.mjs';

test('room document preserves login context and serves only explicit public assets',async t=>{
  let authenticated=false,reads=0;
  const resolveRoom=async context=>{reads++;if(context.table!=='room-one')throw Object.assign(Error('unavailable'),{statusCode:404});return {room:{operator:'north',id:'room-one',dealer:'astrid'}};};
  const server=createServer((req,res)=>void rouletteDocument(req,res,{authenticated,guestPreview:false,resolveRoom,publicMediaResponse:async()=>null}).then(handled=>{if(!handled){res.writeHead(404);res.end();}}));
  await new Promise(resolve=>server.listen(0,'127.0.0.2',resolve));
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  const base=`http://127.0.0.2:${server.address().port}`,get=(path,options)=>fetch(base+path,{redirect:'manual',...options});
  const path='/play/roulette?operator=north&table=room-one&dealer=astrid';
  const login=await get(path);assert.equal(login.status,303);
  // Sign-in returns to the room's public game start with the same room selectors.
  assert.equal(login.headers.get('location'),'/player-login?returnTo='+encodeURIComponent('/game?game=roulette&operator=north&table=room-one&dealer=astrid'));assert.equal(reads,0);
  authenticated=true;
  const page=await get(path);assert.equal(page.status,200);const document=await page.text();assert.match(document,/id="spin"/);
  assert.equal((document.match(/href="\/lobby\?operator=north&amp;room=room-one&amp;dealer=astrid"/g)??[]).length,2,'both returns use the authorized room');
  // The roulette document embeds no D-ID avatar and decodes no blob media.
  assert.match(page.headers.get('content-security-policy'),/media-src 'self';/);
  assert.match(page.headers.get('content-security-policy'),/connect-src 'self';/);
  assert.doesNotMatch(page.headers.get('content-security-policy'),/d-id|blob:/);
  assert.match(page.headers.get('content-security-policy'),/script-src 'self';/);
  assert.equal(page.headers.get('cache-control'),'private, no-store');
  for(const asset of ['/roulette/app.mjs','/roulette/round-controller.mjs','/roulette/style.css','/roulette/scene.mjs','/roulette/media.mjs','/roulette/table-layout.mjs','/roulette/wheel.mjs','/roulette/wheel-motion.mjs','/roulette-rules.mjs']) {
    assert.equal(backendPlatformPath(asset),true);assert.equal((await get(asset)).status,200);
  }
  assert.equal((await get('/roulette/assets/private.png')).status,404);
  assert.equal(backendPlatformPath('/api/roulette/table'),true);assert.equal(backendPlatformPath('/roulette/app.mjs'),true);
  // /game?game=roulette sends the player to this document address; /roulette is only a public alias.
  assert.equal(backendPlatformPath('/play/roulette'),true);assert.equal(backendPlatformPath('/roulette'),false);
  assert.equal((await get('/roulette/private.mjs')).status,404);
  assert.equal((await get('/play/roulette?operator=north&table=other')).status,404);
  assert.equal((await get(path+'&table=room-one')).status,400);
  assert.equal((await get(path,{method:'POST'})).status,405);
  assert.equal((await get(path,{method:'HEAD'})).status,200);
  assert.equal((await get('/play/roulette')).headers.get('location'),'/lobby');
  assert.equal((await get('/roulette?operator=north&table=room-one')).headers.get('location'),'/play/roulette?operator=north&table=room-one');
});

const artworkUrl='/roulette/assets/roulette-bord.png';
const artworkLogical='site/runtime/roulette/assets/roulette-bord.png';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
async function artworkFixture(t,{access='public',provider='ok',registered=true,beforeRead=()=>{},transport=false}={}) {
  const repositoryRoot=fileURLToPath(new URL('../../',import.meta.url));
  const cacheDir=await mkdtemp(join(tmpdir(),'croupier-roulette-artwork-'));
  t.after(()=>{assert.equal(dirname(resolve(cacheDir)),resolve(tmpdir()));assert.match(basename(cacheDir),/^croupier-roulette-artwork-/);return rm(cacheDir,{recursive:true,force:true});});
  const bytes=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),Buffer.from('isolated roulette artwork')]);
  const sha256=digest(bytes),id=randomUUID();
  const storage={provider:'vercel-blob',pathname:`croupier/media/site/runtime/roulette/${id}/${sha256}.png`,sha256,size:bytes.length,contentType:'image/png'};
  const catalog=createEmptyRuntimeMediaCatalog();
  if(registered){
    // Keep the existing catalogue provenance identity; it is not a filesystem fallback.
    catalog.layout.files.push({path:artworkLogical,legacyPath:'services/game/public/roulette/assets/roulette-bord.png',sha256,size:bytes.length,access});
    catalog.blobIndex.files.push({logicalPath:artworkLogical,sha256,size:bytes.length,access,storage});
  }
  let catalogReads=0,downloads=0;
  const repository={readRuntimeCatalog:async()=>{
    catalogReads++;
    if(provider==='catalog-unavailable')throw Error('Isolated unavailable catalogue');
    return validateRuntimeCatalogRecord({value:catalog,revision:runtimeCatalogRevision(catalog)});
  }};
  const store=createBlobMediaStore({defaultCacheDir:cacheDir,clientFactory:async()=>({get:async pathname=>{
    downloads++;assert.equal(pathname,storage.pathname);
    if(provider==='missing')return null;
    if(provider==='unavailable')throw Error('Isolated provider unavailable');
    const body=provider==='corrupt'?Buffer.alloc(bytes.length):bytes;
    return {statusCode:200,stream:new Response(body).body,blob:{pathname,url:`https://fixture.private.blob.vercel-storage.com/${pathname}`,contentType:'image/png',size:body.length}};
  }})});
  const index=createMediaBlobIndex({repositoryRoot,getPrivateMedia:store.getPrivateMedia});
  const layout=createMediaLayout({repositoryRoot});
  const services=createMediaRuntimeServices({repositoryRoot,createNeonVideoRegistry:()=>({load:async()=>assert.fail('Roulette artwork must not read dealer videos.')}),
    verifiedMediaBlobStorage:index.verifiedMediaBlobStorage,getPublicMediaBlobResponse:index.getPublicMediaBlobResponse,resolvePublicMedia:layout.resolvePublicMedia});
  const media=services.createStudioMediaRuntime({repository,env:{BLOB_READ_WRITE_TOKEN:'isolated-fixture'}});
  let mediaOrigin,mediaReads=0;
  const server=createServer((req,res)=>{
    if(transport){
      const config={publicOrigin:mediaOrigin,transportOrigin:'https://transport.example.invalid',secret:'isolated-roulette-transport-'.repeat(2)};
      const original=new Request(mediaOrigin+req.url,{method:req.method,headers:req.headers});
      const forwarded=platformBackendHeaders(original.headers,config);forwardRouletteConditional(original,forwarded);
      // Reproduce the observed external-rewrite hop losing the standard field.
      forwarded.delete('if-none-match');forwarded.set('host','transport.example.invalid');
      const admitted=vercelIngressRequest({url:req.url,method:req.method,headers:Object.fromEntries(forwarded)},config);
      if(!admitted.accepted){res.writeHead(403);res.end();return;}
      assert.equal(admitted.headers[ROULETTE_CONDITIONAL_HEADER],undefined);
      req.headers=admitted.headers;
    }
    void rouletteDocument(req,res,{authenticated:false,guestPreview:false,mediaOrigin,
    publicMediaResponse:(pathname,request,options)=>{
      assert.equal(pathname,'/media/'+artworkLogical);assert.deepEqual(options,{rejectNonPublic:true});
      beforeRead(catalog,++mediaReads);
      return media.publicMediaResponse(pathname,request,options);
    }}).then(handled=>{if(!handled){res.writeHead(404);res.end();}}).catch(()=>{res.writeHead(500);res.end();});
  });
  await new Promise(done=>server.listen(0,'127.0.0.2',done));
  mediaOrigin=`http://127.0.0.2:${server.address().port}`;
  t.after(()=>new Promise(done=>{server.close(done);server.closeAllConnections();}));
  return {bytes,catalog,get reads(){return catalogReads;},get downloads(){return downloads;},
    get:(path=artworkUrl,options={})=>fetch(mediaOrigin+path,{redirect:'manual',...options})};
}

test('roulette authenticated transport preserves validator precedence when the rewrite drops the standard header',async t=>{
  const f=await artworkFixture(t,{transport:true}),etag=`"sha256-${digest(f.bytes)}"`;
  for(const method of ['GET','HEAD'])for(const validator of [etag,'W/'+etag,'"old", '+etag,'*'])for(const range of ['bytes=2-8','bytes=9999-','bytes=0-1,4-5']){
    const response=await f.get(artworkUrl,{method,headers:{'if-none-match':validator,range}});
    assert.equal(response.status,304,`${method} ${validator} ${range}`);assert.equal(await response.text(),'');
    assert.equal(response.headers.get('etag'),etag);assert.equal(response.headers.has(ROULETTE_CONDITIONAL_HEADER),false);
  }
  for(const headers of [{[ROULETTE_CONDITIONAL_HEADER]:'*'},{[ROULETTE_CONDITIONAL_HEADER]:'*','if-none-match':'"old"'}]){
    const response=await f.get(artworkUrl,{headers:{...headers,range:'bytes=2-8'}});
    assert.equal(response.status,206);assert.deepEqual(Buffer.from(await response.arrayBuffer()),f.bytes.subarray(2,9));
  }
  for(const method of ['GET','HEAD']){
    const denied=await f.get(artworkUrl,{method,headers:{origin:'https://foreign.invalid','if-none-match':'*',range:'bytes=9999-'}});
    assert.equal(denied.status,403);await denied.arrayBuffer();
    const full=await f.get(artworkUrl,{method,headers:{'if-none-match':'"old"','if-range':'"old"',range:'bytes=9999-'}});
    assert.equal(full.status,200);assert.deepEqual(Buffer.from(await full.arrayBuffer()),method==='HEAD'?Buffer.alloc(0):f.bytes);
  }
});

test('restored roulette validators cannot expose private or source registrations',async t=>{
  for(const access of ['private','source'])await t.test(access,async t=>{
    const f=await artworkFixture(t,{transport:true,access});
    for(const method of ['GET','HEAD']){
      const response=await f.get(artworkUrl,{method,headers:{'if-none-match':'*',range:'bytes=9999-'}});
      assert.equal(response.status,404);await response.arrayBuffer();
    }
    assert.equal(f.downloads,0);
  });
});

test('exact roulette artwork URL uses the verified public reader with HEAD, validators, ranges and same-origin security',async t=>{
  const f=await artworkFixture(t),first=await f.get();
  assert.equal(first.status,200);assert.deepEqual(Buffer.from(await first.arrayBuffer()),f.bytes);
  const etag=`"sha256-${digest(f.bytes)}"`;
  assert.equal(first.headers.get('etag'),etag);assert.equal(first.headers.get('content-type'),'image/png');
  assert.equal(first.headers.get('cache-control'),'private, no-store');
  assert.equal(first.headers.get('cross-origin-resource-policy'),'same-origin');
  assert.equal(first.headers.get('x-content-type-options'),'nosniff');
  assert.match(first.headers.get('content-security-policy'),/img-src 'self' data:/);
  assert.doesNotMatch(first.headers.get('content-security-policy'),/blob\.vercel-storage/);
  const head=await f.get(artworkUrl,{method:'HEAD'});assert.equal(head.status,200);
  assert.equal(head.headers.get('content-length'),String(f.bytes.length));assert.equal(await head.text(),'');
  for(const validator of [etag,'W/'+etag,'"old", '+etag,'*']){
    const cached=await f.get(artworkUrl,{headers:{'if-none-match':validator}});assert.equal(cached.status,304);
    assert.equal(await cached.text(),'');assert.equal(cached.headers.has('content-length'),false);
  }
  const range=await f.get(artworkUrl,{headers:{range:'bytes=2-8','if-range':etag}});
  assert.equal(range.status,206);assert.equal(range.headers.get('content-range'),`bytes 2-8/${f.bytes.length}`);
  assert.deepEqual(Buffer.from(await range.arrayBuffer()),f.bytes.subarray(2,9));
  const suffix=await f.get(artworkUrl,{headers:{range:'bytes=-5'}});assert.equal(suffix.status,206);
  assert.deepEqual(Buffer.from(await suffix.arrayBuffer()),f.bytes.subarray(-5));
  for(const ifRange of ['"old"','W/'+etag,'Wed, 01 Jan 2025 00:00:00 GMT']){
    const full=await f.get(artworkUrl,{headers:{range:'bytes=2-8','if-range':ifRange}});
    assert.equal(full.status,200);assert.deepEqual(Buffer.from(await full.arrayBuffer()),f.bytes);
  }
  for(const value of ['bytes=9999-','bytes=0-1,4-5']){
    const invalid=await f.get(artworkUrl,{headers:{range:value}});assert.equal(invalid.status,416);
    assert.equal(invalid.headers.get('content-range'),`bytes */${f.bytes.length}`);await invalid.arrayBuffer();
  }
  const denied=await f.get(artworkUrl,{headers:{'sec-fetch-site':'cross-site','if-none-match':etag}});
  assert.equal(denied.status,403);await denied.arrayBuffer();
  const foreign=await f.get(artworkUrl,{headers:{origin:'https://foreign.invalid'}});assert.equal(foreign.status,403);await foreign.arrayBuffer();
  assert.equal(f.downloads,1,'real verified reader reuses its own byte cache');
  const reads=f.reads;
  assert.equal((await f.get('/roulette/assets/private.png')).status,404);
  assert.equal((await f.get('/roulette/assets/%72oulette-bord.png')).status,404);
  assert.equal((await f.get(artworkUrl+'?unexpected=1')).status,400);
  assert.equal((await f.get(artworkUrl+'?table=a&table=b')).status,400);
  assert.equal((await f.get(artworkUrl,{method:'POST'})).status,405);
  assert.equal((await f.get('/play/roulette?operator=north&table=one')).status,303);
  assert.equal(f.reads,reads,'invalid aliases, methods, selectors and unauthenticated room entry do not open the catalogue');
});

test('roulette validators precede valid and unsatisfiable ranges through the verified HTTP reader',async t=>{
  const f=await artworkFixture(t),etag=`"sha256-${digest(f.bytes)}"`;
  for(const method of ['GET','HEAD']){
    for(const validator of [etag,'W/'+etag,'"old", '+etag,'*']){
      for(const range of ['bytes=2-8','bytes=9999-','bytes=0-1,4-5']){
        const cached=await f.get(artworkUrl,{method,headers:{'if-none-match':validator,range}});
        assert.equal(cached.status,304,`${method} ${validator} ${range}`);
        assert.equal(await cached.text(),'');assert.equal(cached.headers.get('etag'),etag);
        assert.equal(cached.headers.has('content-range'),false);assert.equal(cached.headers.has('content-length'),false);
      }
    }
    for(const [range,status] of [['bytes=2-8',206],['bytes=9999-',416]]){
      const changed=await f.get(artworkUrl,{method,headers:{'if-none-match':'"old"',range}});
      assert.equal(changed.status,method==='HEAD'?200:status,`${method} changed ${range}`);
      const bytes=Buffer.from(await changed.arrayBuffer());
      if(method==='HEAD')assert.equal(bytes.length,0);
      else if(status===206)assert.deepEqual(bytes,f.bytes.subarray(2,9));
    }
    const full=await f.get(artworkUrl,{method,headers:{'if-none-match':'"old"',range:'bytes=9999-','if-range':'"old"'}});
    assert.equal(full.status,200);assert.deepEqual(Buffer.from(await full.arrayBuffer()),method==='HEAD'?Buffer.alloc(0):f.bytes);
    const denied=await f.get(artworkUrl,{method,headers:{'sec-fetch-site':'cross-site','if-none-match':etag,range:'bytes=9999-'}});
    assert.equal(denied.status,403);await denied.arrayBuffer();
  }
  assert.equal(f.downloads,1,'conditional probes retain the verified byte cache');
});

test('absent roulette artwork registration fails closed for cached validators and ranges',async t=>{
  const f=await artworkFixture(t,{registered:false}),etag=`"sha256-${digest(f.bytes)}"`;
  for(const method of ['GET','HEAD'])for(const validator of [null,etag,'W/'+etag,'"old", '+etag,'*'])for(const range of [null,'bytes=2-8','bytes=9999-']){
    const response=await f.get(artworkUrl,{method,headers:{...(validator?{'if-none-match':validator}:{}),...(range?{range}:{})}});
    assert.equal(response.status,404);assert.equal(response.headers.get('cache-control'),'private, no-store');
    assert.equal(response.headers.get('etag'),null);assert.equal(response.headers.get('content-range'),null);
    assert.equal(await response.text(),'');
  }
  assert.equal(f.downloads,0);
});

test('roulette range retry fails closed after registration removal or access revocation',async t=>{
  for(const revoked of ['absent','private','source']){
    await t.test(revoked,async t=>{
      const f=await artworkFixture(t,{beforeRead:(catalog,count)=>{
        if(count!==2)return;
        if(revoked==='absent'){catalog.layout.files=[];catalog.blobIndex.files=[];}
        else {catalog.layout.files[0].access=revoked;catalog.blobIndex.files[0].access=revoked;}
      }});
      const changed=await f.get(artworkUrl,{headers:{'if-none-match':'"old"',range:'bytes=2-8'}});
      assert.equal(changed.status,revoked==='absent'?503:404);
      assert.equal(changed.headers.get('cache-control'),'private, no-store');
      assert.equal(changed.headers.has('content-range'),false);
      assert.ok((await changed.arrayBuffer()).byteLength<2229281);
    });
  }
});

test('roulette cancels the unused conditional probe before a 304 or range retry',async()=>{
  const etag=`"sha256-${'a'.repeat(64)}"`;
  for(const validator of [etag,'"old"']){
    let reads=0,cancelled=0;
    const res={writeHead(status){this.status=status;this.headersSent=true;},end(){},once(){},removeListener(){}};
    await rouletteDocument({url:artworkUrl,method:'GET',headers:{'if-none-match':validator,range:'bytes=9999-'}},res,{
      publicMediaResponse:async(_path,request)=>{
        if(++reads===1){
          assert.equal(request.headers.has('range'),false);
          return new Response(new ReadableStream({cancel(){cancelled++;}}),{headers:{etag}});
        }
        assert.equal(cancelled,1);assert.equal(request.headers.get('range'),'bytes=9999-');
        return null;
      },
    });
    assert.equal(cancelled,1);assert.equal(reads,validator===etag?1:2);assert.equal(res.status,validator===etag?304:503);
  }
});

test('private/source registrations and unavailable or corrupt roulette sources never serve artwork or revive cached validators',async t=>{
  for(const options of [{access:'private'},{access:'source'},{provider:'missing'},{provider:'unavailable'},{provider:'corrupt'},{provider:'catalog-unavailable'}]){
    await t.test(JSON.stringify(options),async t=>{
      const f=await artworkFixture(t,options);
      for(const method of ['GET','HEAD']){
        const response=await f.get(artworkUrl,{method,headers:{'if-none-match':'*',range:'bytes=9999-'}});
        assert.equal(response.status,options.access?404:503);
        assert.equal(response.headers.get('cache-control'),'private, no-store');
        assert.ok((await response.arrayBuffer()).byteLength<2229281);
      }
      if(options.access)assert.equal(f.downloads,0);
    });
  }
  const res={writeHead(status){this.status=status;},end(){},once(){},removeListener(){}};
  await rouletteDocument({url:artworkUrl,method:'GET',headers:{}},res,{});assert.equal(res.status,503,'missing reader fails closed');
});

test('player sign-in returns only to an exact roulette room start',async t=>{
  const original=new Map(['document','location','fetch'].map(key=>[key,globalThis[key]]));
  t.after(()=>{for(const [key,value] of original){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}});
  const source=readFileSync(new URL('../../services/game/public/blackjack-entry.mjs',import.meta.url),'utf8')
    .replace("'../../../packages/navigation/game-entry.mjs'",JSON.stringify(new URL('../../packages/navigation/game-entry.mjs',import.meta.url).href));
  const origin='https://game.example.invalid',room='/game?game=roulette&operator=north&table=room-one&dealer=astrid';
  for(const [returnTo,expected] of [[room,room],['/play/roulette?operator=north&table=room-one','/play/roulette?operator=north&table=room-one'],
    ['/game?game=blackjack&table=room-one'],['/game?table=room-one'],['/game?game=roulette&table=room-one&launch=a.b.c'],['/game?game=roulette&game=roulette&table=room-one'],
    ['/game?game=roulette&table=room-one&table=room-two'],['/game/?game=roulette&table=room-one'],['/play/roulette/../game?game=roulette&table=room-one'],['/%67ame?game=roulette&table=room-one'],
    ['/play/roulette?game=roulette&table=room-one'],['//evil.invalid/game?game=roulette'],['https://evil.invalid/game?game=roulette'],['/game?game=roulette#room'],['/game\\?game=roulette']]) {
    const nodes={form:{hidden:true},'#status':{},'#submit':{},'#password':{},'#username':{},'#login-help':{},'#legacy-admin':{}},navigations=[];
    const current=new URL('/player-login?returnTo='+encodeURIComponent(returnTo),origin);
    globalThis.document={documentElement:{dataset:{}},querySelector:key=>nodes[key]};
    globalThis.location={href:current.href,origin,search:current.search,assign:x=>navigations.push(x),replace:x=>navigations.push(x)};
    globalThis.fetch=async()=>Response.json({authenticated:true,sharedCredentials:true});
    await import('data:text/javascript;base64,'+Buffer.from(source+'\n// '+returnTo).toString('base64'));
    assert.deepEqual(navigations,[expected??'/lobby'],returnTo);
  }
});

function contains(polygon,[x,y]) {
  let hit=false;
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++) {
    const [xi,yi]=polygon[i],[xj,yj]=polygon[j];
    if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)hit=!hit;
  }
  return hit;
}
// Runs the actual roulette client against an inert document and returns what it sends and links.
let clientImport=0;
async function rouletteClient(search,{respond,exercise,storage=new Map()}={}) {
  class Element {
    constructor(){this.style={setProperty(){}};this.dataset={};this.children=[];this.listeners={};this.hidden=true;this.open=false;this.classList={toggle(){},add(){},remove(){},contains:()=>false};}
    append(...nodes){this.children.push(...nodes);} replaceChildren(...nodes){this.children=nodes;}
    addEventListener(name,listener){this.listeners[name]=listener;} setAttribute(){} focus(){} close(){this.open=false;} showModal(){this.open=true;}
  }
  const elements=new Map(),requests=[],events=new Map();let requested;const sent=new Promise(resolve=>{requested=resolve;});
  const original=new Map(['document','location','fetch','sessionStorage','addEventListener'].map(key=>[key,globalThis[key]]));
  // Mirror the engine's public rules alias; relative imports resolve normally.
  const imports=registerHooks({resolve(specifier,context,nextResolve){
    return nextResolve(specifier==='/roulette-rules.mjs'?new URL('../../services/game/games/roulette/rules.mjs',import.meta.url).href:specifier,context);
  }});
  try {
    globalThis.addEventListener=(name,listener)=>events.set(name,listener);
    globalThis.document={title:'',visibilityState:'visible',fullscreenEnabled:false,createElement:()=>new Element(),querySelector:()=>new Element(),
      addEventListener:(name,listener)=>events.set(name,listener),
      getElementById:id=>elements.get(id)??elements.set(id,new Element()).get(id)};
    globalThis.location={href:'https://game.example.invalid/play/roulette'+search,search};
    globalThis.sessionStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)};
    globalThis.fetch=async(url,init)=>{requests.push([url,JSON.parse(init.body)]);requested();return respond?respond(requests.at(-1)[1],requests.length):Response.json({error:'roulette_room_not_found'},{status:404});};
    await import(new URL('../../services/game/public/roulette/app.mjs?fixture='+ ++clientImport,import.meta.url));
    await sent;await new Promise(resolve=>setImmediate(resolve));
    await exercise?.({elements,requests,storage,events,tick:()=>new Promise(resolve=>setImmediate(resolve))});
    return {requests,login:elements.get('login').href};
  } finally {imports.deregister();for(const [key,value] of original){if(value===undefined)delete globalThis[key];else globalThis[key]=value;}}
}

test('actual roulette controls use spendable funds and tolerate servers without the optional field',async()=>{
 const last={id:'old',currency:'USD',bets:[{id:'red',amount:5}],wagered:5,returned:0,net:-5,
  event:{occurredAt:new Date().toISOString(),outcome:{number:2,color:'black'}}};
 for(const availableBalance of [0,5,undefined]){
  const snapshot={schemaVersion:1,version:1,player:{id:'synthetic'},currency:'USD',balance:100,
   ...(availableBalance===undefined?{}:{availableBalance}),room:{id:'synthetic',name:'Synthetic roulette'},rounds:[last]};
  await rouletteClient('',{respond:async()=>Response.json(snapshot),exercise:async({elements,requests,tick})=>{
   const red=elements.get('board').children.find(node=>node.dataset.bet==='red');
   const click=element=>element.listeners.click({detail:0});
   assert.equal(elements.get('rebet').disabled,availableBalance===0);
   click(red);
   assert.equal(elements.get('spin').disabled,availableBalance===0);
   assert.equal(elements.get('bet-count').textContent,availableBalance===0?'0':'1');
   if(availableBalance===0){
    assert.match(elements.get('status').textContent,/tillgängliga demosaldo/);
    click(elements.get('rebet'));assert.equal(elements.get('bet-count').textContent,'0');
    click(elements.get('spin'));assert.equal(requests.length,2);assert.equal(requests[1][1].op,'state');
   } else {
    click(elements.get('rebet'));assert.equal(elements.get('bet-count').textContent,'1');
    if(availableBalance===5){click(red);assert.match(elements.get('status').textContent,/Kontrollerar aktuellt saldo/);}
   }
   const shown=availableBalance??100;
   assert.equal(elements.get('balance').textContent,new Intl.NumberFormat('sv-SE',{style:'currency',currency:'USD'}).format(shown));
   await tick();
  }});
 }
});

test('roulette refreshes spendable funds after refusal and keeps rebet locked while a receipt is pending',async()=>{
 const last={id:'old',currency:'USD',bets:[{id:'red',amount:5}],wagered:5,returned:0,net:-5,
  event:{occurredAt:new Date().toISOString(),outcome:{number:2,color:'black'}}};
 const snapshot={schemaVersion:1,version:1,player:{id:'synthetic'},currency:'USD',balance:100,availableBalance:5,
  room:{id:'synthetic',name:'Synthetic roulette'},rounds:[last]};
 let finish;
 await rouletteClient('',{respond:async(request,index)=>{
  if(request.op==='state')return Response.json({...snapshot,availableBalance:index===1?5:0});
  await new Promise(resolve=>{finish=resolve;});return Response.json({error:'insufficient_balance'},{status:400});
 },exercise:async({elements,requests,tick})=>{
  const click=element=>element.listeners.click({detail:0});
  click(elements.get('board').children.find(node=>node.dataset.bet==='red'));
  click(elements.get('spin'));assert.equal(requests.length,2);assert.equal(elements.get('rebet').disabled,true);
  click(elements.get('rebet'));click(elements.get('spin'));assert.equal(requests.length,2);
  finish();await tick();await tick();
  assert.equal(requests.length,3);assert.equal(requests[2][1].op,'state');
  assert.equal(elements.get('spin').disabled,true);assert.equal(elements.get('rebet').disabled,true);
  assert.match(elements.get('status').textContent,/tillgängliga demosaldo/);
  // Even a synthetic invocation of the disabled spin handler cannot submit an oversized draft.
  click(elements.get('spin'));assert.equal(requests.length,4);assert.equal(requests[3][1].op,'state');await tick();
 }});
});

test('new and replayed roulette receipts render current spendable funds rather than historical round balances',async()=>{
 for(const replayed of [false,true]){
  const round={id:'receipt',currency:'USD',bets:[{id:'red',amount:5}],wagered:5,returned:0,net:-5,balanceAfter:95,
   event:{occurredAt:new Date().toISOString(),outcome:{number:2,color:'black'}}};
  const snapshot={schemaVersion:1,version:0,player:{id:'synthetic'},currency:'USD',balance:100,availableBalance:5,
   room:{id:'synthetic',name:'Synthetic roulette'},rounds:[]};
  await rouletteClient('',{respond:async request=>Response.json(request.op==='state'?snapshot:{...snapshot,version:1,
   balance:80,availableBalance:0,rounds:[round],round,requestId:request.requestId,replayed}),exercise:async({elements,requests,tick})=>{
   const click=element=>element.listeners.click({detail:0});
   click(elements.get('board').children.find(node=>node.dataset.bet==='red'));click(elements.get('spin'));
   await tick();await tick();assert.equal(requests.length,2);
   assert.equal(elements.get('balance').textContent,new Intl.NumberFormat('sv-SE',{style:'currency',currency:'USD'}).format(0));
   assert.equal(elements.get('rebet').disabled,true);assert.equal(elements.get('spin').disabled,true);
   assert.equal(elements.get('bet-count').textContent,'0');
   assert.match(elements.get('status').textContent,replayed?/sparade rundan/:/Ingen vinst/);
  }});
 }
});
const fundingSnapshot=(availableBalance=100)=>({schemaVersion:1,version:2,player:{id:'synthetic'},currency:'USD',balance:100,availableBalance,
 room:{id:'synthetic',operatorId:'operator',name:'Synthetic roulette'},rounds:[]});
const clickControl=element=>element.listeners.click({detail:0});
const redControl=elements=>elements.get('board').children.find(node=>node.dataset.bet==='red');

test('a locally blocked bet refreshes released blackjack funds without placing the bet or retrying a spin',async()=>{
 let finish;
 const last={id:'old',currency:'USD',bets:[{id:'red',amount:5}],wagered:5,returned:0,net:-5,
  event:{occurredAt:new Date().toISOString(),outcome:{number:2,color:'black'}}};
 await rouletteClient('',{respond:async(request,index)=>{
  assert.equal(request.op,'state');
  if(index===1)return Response.json({...fundingSnapshot(0),rounds:[last]});
  await new Promise(resolve=>{finish=resolve;});return Response.json({...fundingSnapshot(100),rounds:[last]});
 },exercise:async({elements,requests,storage,events,tick})=>{
  assert.equal(elements.get('rebet').disabled,true);
  clickControl(redControl(elements));assert.equal(requests.length,2);
  clickControl(redControl(elements));clickControl(elements.get('retry'));events.get('focus')();events.get('visibilitychange')();
  assert.equal(requests.length,2);assert.equal(elements.get('phase').textContent,'UPPDATERAR SALDO');
  finish();await tick();
  assert.equal(elements.get('bet-count').textContent,'0');assert.equal(storage.size,0);
  assert.equal(elements.get('rebet').disabled,false);
  assert.equal(elements.get('balance').textContent,new Intl.NumberFormat('sv-SE',{style:'currency',currency:'USD'}).format(100));
  clickControl(redControl(elements));assert.equal(elements.get('spin').disabled,false);
  assert.equal(requests.length,2);assert.equal(elements.get('bet-count').textContent,'1');
 }});
});

test('focus and visibility refresh increasing reservations once, keep the draft, and unlock after explicit refresh',async()=>{
 let finish;
 await rouletteClient('',{respond:async(request,index)=>{
  assert.equal(request.op,'state');
  if(index===2)await new Promise(resolve=>{finish=resolve;});
  return Response.json(fundingSnapshot(index===2?0:100));
 },exercise:async({elements,requests,storage,events,tick})=>{
  clickControl(redControl(elements));const draft=elements.get('bet-list').children[0].textContent;
  document.visibilityState='hidden';events.get('visibilitychange')();assert.equal(requests.length,1);
  document.visibilityState='visible';events.get('visibilitychange')();events.get('focus')();
  clickControl(elements.get('spin'));assert.equal(requests.length,2);assert.equal(storage.size,0);
  finish();await tick();
  assert.equal(elements.get('spin').disabled,true);assert.equal(elements.get('retry').hidden,false);
  assert.equal(elements.get('bet-list').children[0].textContent,draft);assert.equal(elements.get('undo').disabled,false);
  events.get('focus')();events.get('visibilitychange')();assert.equal(requests.length,2,'paired events are bounded even after the read completes');
  clickControl(elements.get('retry'));await tick();assert.equal(requests.length,3);
  assert.equal(elements.get('spin').disabled,false);assert.equal(elements.get('bet-list').children[0].textContent,draft);
  clickControl(elements.get('undo'));assert.equal(elements.get('bet-count').textContent,'0');
 }});
});

test('failed and aborted funding reads offer explicit retry with no loop or draft loss',async()=>{
 for(const failure of [Error('network_error'),new DOMException('Read aborted','AbortError')]){
  await rouletteClient('',{respond:async(request,index)=>{
   assert.equal(request.op,'state');if(index===2)throw failure;return Response.json(fundingSnapshot());
  },exercise:async({elements,requests,storage,events,tick})=>{
   clickControl(redControl(elements));events.get('focus')();await tick();await tick();
   assert.equal(requests.length,2);assert.equal(storage.size,0);assert.equal(elements.get('bet-count').textContent,'1');
   assert.equal(elements.get('retry').hidden,false);assert.equal(elements.get('retry').disabled,false);
   assert.match(elements.get('status').textContent,/Saldot kunde inte uppdateras.*Uppdatera saldot/);
   events.get('focus')();events.get('visibilitychange')();await tick();assert.equal(requests.length,2);
   clickControl(elements.get('retry'));await tick();assert.equal(requests.length,3);
   assert.equal(elements.get('spin').disabled,false);assert.equal(elements.get('retry').hidden,true);
  }});
 }
});

test('a funding read cannot cross a round mutation or replace state with an older version or another account',async()=>{
 for(const invalid of [{version:1},{player:{id:'another-account'}},{room:{id:'another-room',operatorId:'operator'}}]){
  let finish;
  const round={id:'new-round',currency:'USD',bets:[{id:'red',amount:5}],wagered:5,returned:0,net:-5,
   event:{occurredAt:new Date().toISOString(),outcome:{number:2,color:'black'}}};
  await rouletteClient('',{respond:async(request,index)=>{
   if(index===2){await new Promise(resolve=>{finish=resolve;});return Response.json({...fundingSnapshot(),...invalid});}
   if(request.op==='spin')return Response.json({...fundingSnapshot(0),version:3,rounds:[round],round,requestId:request.requestId});
   return Response.json(fundingSnapshot(5));
  },exercise:async({elements,requests,storage,events,tick})=>{
   clickControl(redControl(elements));events.get('focus')();clickControl(elements.get('spin'));
   assert.equal(requests.length,2);assert.equal(storage.size,0);
   finish();await tick();assert.equal(elements.get('retry').hidden,false);
   assert.equal(elements.get('balance').textContent,new Intl.NumberFormat('sv-SE',{style:'currency',currency:'USD'}).format(5));
   assert.match(elements.get('status').textContent,/Kontrollera dina satsningar|Spelkontot har ändrats/);
   clickControl(elements.get('retry'));await tick();clickControl(elements.get('spin'));events.get('focus')();events.get('visibilitychange')();
   await tick();await tick();assert.equal(requests.length,4);assert.equal(requests[3][1].version,2);
   assert.equal(elements.get('balance').textContent,new Intl.NumberFormat('sv-SE',{style:'currency',currency:'USD'}).format(0));
   assert.equal(elements.get('bet-count').textContent,'0');assert.equal(storage.size,0);
  }});
 }
});

test('funding events preserve a restored unconfirmed round and retry only its exact saved command',async()=>{
 const pending={op:'spin',playerId:'synthetic',currency:'USD',requestId:'saved-request',version:2,bets:[{id:'red',amount:5}]};
 const key='roulette.pending.v1:synthetic:operator:synthetic',storage=new Map([[key,JSON.stringify(pending)]]);
 let finish;
 await rouletteClient('',{storage,respond:async(request,index)=>{
  if(index===1)return Response.json(fundingSnapshot(0));
  assert.deepEqual(request,{...pending,context:{}});await new Promise(resolve=>{finish=resolve;});throw new DOMException('Read aborted','AbortError');
 },exercise:async({elements,requests,events,tick})=>{
  const saved=storage.get(key);events.get('focus')();events.get('visibilitychange')();clickControl(redControl(elements));
  assert.equal(requests.length,1);assert.equal(storage.get(key),saved);
  clickControl(elements.get('retry'));events.get('focus')();events.get('visibilitychange')();clickControl(elements.get('retry'));
  assert.equal(requests.length,2);finish();await tick();
  assert.equal(storage.get(key),saved);assert.equal(elements.get('bet-count').textContent,'1');
  assert.equal(elements.get('retry').textContent,'Kontrollera rundan igen');assert.equal(elements.get('retry').hidden,false);
  events.get('focus')();events.get('visibilitychange')();assert.equal(requests.length,2);
 }});
});
test('extra address keys never become roulette room context, so the client reaches the same table',async()=>{
  const {createRouletteRoomAccess,validateRoomContext}=await import('../../services/game/games/roulette/access.mjs');
  const {cloudPresentationFixture}=await import('../../apps/studio/test/fixtures/cloud-presentation.mjs');
  const {defaultPresentationLane}=await import('../../packages/presentation/contracts/studio-model.mjs');
  const {withPackagePresentation}=await import('../../packages/presentation/server/presentation-package.mjs');
  const {presentation}=cloudPresentationFixture({lanes:[defaultPresentationLane('astrid')]});
  const room={schemaVersion:2,id:'roulette-one',name:'North Roulette',operatorId:'north',presentationLaneId:'mobile-phone',gameLaneId:'mobile-phone',state:'live',game:'roulette'};
  const administration={rooms:[room],gameLane:'mobile-phone',gameLanes:[{schemaVersion:1,id:'mobile-phone',label:'Portrait',renderer:'portrait-video',dealer:'astrid',mediaCollection:'astrid-presentation'}]};
  const pack={operatorId:'north',revision:1,lanes:['mobile-phone'],games:['roulette'],tables:[room.id],rooms:[room],branding:withPackagePresentation({},presentation)};
  const access=createRouletteRoomAccess({readCurrentContext:async()=>({operator:{id:'north',slug:'north',name:'North',status:'active'},package:pack,administration})});
  const plain=await rouletteClient('?operator=north&table=roulette-one');
  const extra=await rouletteClient('?game=roulette&operator=north&table=roulette-one&utm_x=1');
  assert.deepEqual(plain.requests,[['/api/roulette/table',{op:'state',context:{operator:'north',table:'roulette-one'}}]]);
  assert.deepEqual(extra.requests,plain.requests,'the public game selector and campaign keys stay out of the table command');
  assert.equal(extra.login,'/player-login?returnTo='+encodeURIComponent('/game?game=roulette&operator=north&table=roulette-one'));
  const [first,second]=[await access(plain.requests[0][1].context),await access(extra.requests[0][1].context)];
  assert.equal(first.room.id,'roulette-one');assert.deepEqual(second.room,first.room);
  // The engine stays strict: the unfiltered address is still no room context.
  assert.throws(()=>validateRoomContext(Object.fromEntries(new URLSearchParams('game=roulette&operator=north&table=roulette-one&utm_x=1'))),error=>error.statusCode===400);
  // A repeated selector is ambiguous: it is left out, never guessed, and the engine refuses the incomplete room.
  const repeated=await rouletteClient('?operator=north&operator=south&table=roulette-one&dealer=astrid');
  assert.deepEqual(repeated.requests[0][1].context,{table:'roulette-one',dealer:'astrid'});
  await assert.rejects(access(repeated.requests[0][1].context),error=>error.statusCode===400);
});
test('photographed number centres and outside labels resolve to exactly one intended target',()=>{
  const targets=BETS.map(bet=>({id:bet.id,...tableBetGeometry(bet)})).filter(row=>row.polygon);
  // Independently read fiducials from the supplied original PNG.
  for(const [id,point] of [['straight-0',[837,383]],['straight-1',[748,405]],['straight-2',[836,405]],['straight-3',[927,405]],['straight-19',[731,550]],['straight-34',[718,703]],['straight-36',[958,703]],['low',[470,774]],['red',[769,775]],['black',[899,775]],['high',[1210,775]],['dozen-1',[630,738]],['dozen-3',[1026,738]]]) {
    assert.deepEqual(targets.filter(row=>contains(row.polygon,point)).map(row=>row.id),[id]);
  }
  assert.equal(targets.length,46);
  for(const bet of BETS) {
    const {anchor}=tableBetGeometry(bet);
    assert.ok(anchor.every(Number.isFinite),bet.id);
    assert.ok(anchor[0]>=0&&anchor[0]<=TABLE_ARTWORK.width&&anchor[1]>=0&&anchor[1]<=TABLE_ARTWORK.height,bet.id);
  }
  assert.equal(tableBetGeometry(BET_BY_ID['column-1']).polygon,null);
});
test('split and corner stacks stay on shared boundaries; chip stacks preserve the displayed total',()=>{
  const split=tableBetGeometry(BET_BY_ID['split-1-2']).anchor;
  assert.ok(split[0]>790&&split[0]<803&&split[1]>400&&split[1]<412);
  const corner=tableBetGeometry(BET_BY_ID['corner-1']).anchor;
  assert.ok(corner[0]>788&&corner[0]<802&&corner[1]>414&&corner[1]<419);
  assert.deepEqual(chipBreakdown(6),[5,1]);
  assert.deepEqual(chipBreakdown(31),[25,5,1]);
  assert.equal(chipBreakdown(2000).length,9);
});

function sceneFixture({deferReady=false,playWheelStart}={}){
  const ids=['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003'];
  const context={operatorSlug:'north',roomId:'room-one',packageRevision:7,dealerId:'astrid'};
  const table={enabled:true,default:ids[0],allowed:ids.slice(0,2).map((id,index)=>({id,label:`Table ${index}`}))};
  const background={enabled:false,mode:'baked',default:null,allowed:[]};
  const catalog={schemaVersion:1,operator:{slug:'north',name:'North'},packageRevision:7,rooms:[{
    id:'room-one',name:'Roulette',game:'roulette',laneId:'roulette-lane',presentation:{id:'roulette-scene',label:'Roulette'},
    dealerDefault:'astrid',playUrl:'/play/roulette?operator=north&table=room-one',
    dealers:[{id:'astrid',label:'Astrid',presentation:'layered',independentLayers:true,table,background}],
  }]};
  const tables=ids.map((id,index)=>({id,label:`Table ${index}`,contentType:index?'video/webm':'image/png',src:previewMediaPath(context,'table',id)}));
  const settings=defaultCompositionSettings();settings.desktop.table={width:.63,x:.13,y:.41};
  const preview={schemaVersion:1,operatorSlug:'north',roomId:'room-one',packageRevision:7,dealer:{id:'astrid',label:'Astrid'},independentLayers:true,settings,
    media:{dealer:null,tables,backgrounds:[]}};
  const room={operator:'north',id:'room-one',packageRevision:7,dealer:'astrid',name:'Roulette',operatorName:'North'};
  const prototype={src:'/roulette/assets/roulette-bord.png',contentType:'image/png'},prototypeMask={src:'/prototype-mask.png',contentType:'image/png'};
  const elements=new Map(),calls=[],fetches=[],stored={},windowListeners={},wheelCalls=[],wheelOptions=[];
  const element=()=>({hidden:false,attributes:{},listeners:{},classList:{toggle(){}},setAttribute(name,value){this.attributes[name]=value;},
    addEventListener(name,listener){this.listeners[name]=listener;},append(){}});
  const document={getElementById(id){if(!elements.has(id))elements.set(id,element());return elements.get(id);},createElement:element};
  const sceneSource=readFileSync(new URL('../../services/game/public/roulette/scene.mjs',import.meta.url),'utf8').replace(/^import .*;\r?$/gm,'').replace('export async function mountRoomScene','async function mountRoomScene');
  let closed=0;
  const mount=runInNewContext(sceneSource+'\nmountRoomScene;',{document,URLSearchParams,AbortController,AbortSignal,setTimeout,clearTimeout,performance,
    window:{addEventListener(name,listener){windowListeners[name]=listener;}},localStorage:{getItem:key=>stored[key]??null},
    fetch:async url=>{fetches.push(url);return Response.json(url.endsWith('/rooms')?catalog:preview);},
    validatePublicOperatorRooms,validatePublicOperatorPreview,readChoices,WHEEL,pocketColor,ROULETTE_TABLE:prototype,ROULETTE_TABLE_MASK:prototypeMask,
    rouletteSceneSettings:value=>({...value,prototypeGeometry:true}),
    mountRouletteWheel:()=>({play:(number,id,options)=>{wheelCalls.push(number);wheelOptions.push(options);return Promise.resolve();},showOutcome(){},close(){}}),
    mountPublishedScene(_canvas,options){calls.push(options);if(!deferReady)options.onReady();return {close(){closed++;},toggle(){},playWheelStart};},
  });
  return {ids,catalog,table,preview,room,calls,elements,fetches,prototype,prototypeMask,windowListeners,wheelCalls,wheelOptions,
    choose:id=>{stored[choicesStorageKey('north')]=JSON.stringify({tableAsset:id});},run:options=>mount(room,options),closed:()=>closed};
}

test('only the selected table gets its start film and video cues start one authoritative spin',async()=>{
  for(const match of [true,false]){
    let starts=0;
    const f=sceneFixture({playWheelStart:async({onFrame})=>{starts++;onFrame(2000);assert.equal(f.wheelCalls.length,0);onFrame(2500);onFrame(4500);assert.equal(f.wheelOptions[0].clock(),2000);return true;}});
    if(match)f.preview.media.tables[0].designId='roulette-anna-v1';
    const context={operatorSlug:'north',roomId:'room-one',packageRevision:7,dealerId:'astrid'};
    const clip={src:previewMediaPath(context,'dealer',f.ids[0]),contentType:'video/webm',compositing:{mode:'alpha'},framing:{scale:1,x:0,y:0}};
    f.preview.media.dealer={...clip,wheelStart:{...clip,src:previewMediaPath(context,'dealer',f.ids[2]),tableDesignId:'roulette-anna-v1',durationMs:10042,wheelImpulseMs:2500,ballReleaseMs:4500}};
    // Another allowed design can appear in the preview but must not activate
    // this action when the player chose a different table.
    f.preview.media.tables[1].designId='roulette-anna-v1';
    const scene=await f.run();await scene.playRound(8,'same-round');
    assert.equal(starts,match?1:0);assert.deepEqual(f.wheelCalls,[8]);
    if(match)assert.equal(f.wheelOptions[0].ballDelayMs,2000);
    scene.close();
  }
});

test('a fast confirmed round waits for scene readiness; failure or page close releases it',async()=>{
  for(const ending of ['ready','failure','close']){
    const f=sceneFixture({deferReady:true}),scene=await f.run();
    let done=false;const playing=scene.playRound(6).then(()=>{done=true;});await Promise.resolve();
    assert.equal(done,false);assert.deepEqual(f.wheelCalls,[]);
    if(ending==='ready')f.calls[0].onReady();else if(ending==='failure')f.calls[0].onFailure();else scene.close();
    await playing;assert.equal(done,true);assert.deepEqual(f.wheelCalls,ending==='ready'?[6]:[]);scene.close();
  }
});

test('roulette scene uses the authorized default image with its published geometry, not the prototype mask',async()=>{
  const f=sceneFixture();await f.run();assert.equal(f.calls.length,1);
  assert.equal(f.calls[0].table.id,f.ids[0]);assert.equal(f.calls[0].table.contentType,'image/png');
  assert.deepEqual(f.calls[0].settings,f.preview.settings);assert.equal(f.calls[0].tableMask,null);
  assert.equal(f.elements.get('scene-toggle').hidden,true);assert.equal(f.fetches.length,2);
  f.windowListeners.pagehide();assert.equal(f.closed(),1);
});

test('a stored authorized roulette MP4/WebM scene table enables playback controls',async()=>{
  for(const contentType of ['video/mp4','video/webm']){
    const f=sceneFixture();f.preview.media.tables[1].contentType=contentType;f.choose(f.ids[1]);await f.run();
    assert.equal(f.calls[0].table.id,f.ids[1]);assert.equal(f.calls[0].table.contentType,contentType);
    assert.equal(f.calls[0].tableMask,null);assert.equal(f.elements.get('scene-toggle').hidden,false);
    assert.equal(typeof f.elements.get('scene-toggle').listeners.click,'function');
  }
});

test('foreign choices and unlisted preview files cannot override published roulette table grants',async()=>{
  const f=sceneFixture();f.choose(f.ids[2]);await f.run();assert.equal(f.calls[0].table.id,f.ids[0]);
  const missing=sceneFixture();missing.choose(missing.ids[0]);missing.preview.media.tables=missing.preview.media.tables.slice(1);
  await missing.run();assert.equal(missing.calls[0].table.id,missing.ids[1]);
  const noAllowed=sceneFixture();noAllowed.preview.media.tables=[noAllowed.preview.media.tables[2]];await noAllowed.run();
  assert.equal(noAllowed.calls[0].table,noAllowed.prototype);assert.equal(noAllowed.calls[0].tableMask,noAllowed.prototypeMask);
  assert.equal(noAllowed.calls[0].settings.prototypeGeometry,true);
});

test('disabled table grants use the prototype and a different game or revision mounts no roulette media',async()=>{
  const disabled=sceneFixture();disabled.table.enabled=false;disabled.table.default=null;disabled.table.allowed=[];
  await disabled.run();assert.equal(disabled.calls[0].table,disabled.prototype);
  for(const change of [f=>{f.catalog.rooms[0].game='blackjack';f.catalog.rooms[0].playUrl='/play/blackjack?operator=north&table=room-one';},f=>{f.catalog.packageRevision=8;}]){
    const f=sceneFixture();change(f);await f.run();assert.equal(f.calls.length,0);
    assert.ok(f.elements.get('scene-status').textContent?.trim(),'the player is told why room media is missing');
  }
});


test('published scene zoom reaches roulette drawing and hit layers with the same saved table placement',async()=>{
  const f=sceneFixture();const original=structuredClone(f.preview.settings);
  f.preview.settings=zoomComposition(f.preview.settings,'desktop',1.1);
  const placements=[];const scene=await f.run({onTable:value=>placements.push(value)});
  assert.deepEqual(f.calls[0].settings,f.preview.settings);
  assert.equal(f.calls[0].layout,'desktop');
  assert.deepEqual(placements[0].placement,f.preview.settings.desktop.table);
  assert.deepEqual(f.preview.settings.mobile,original.mobile);
  assert.equal(f.calls[0].table.src,f.preview.media.tables[0].src);
  scene.close();
});
