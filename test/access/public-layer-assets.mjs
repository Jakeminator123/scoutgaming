// A published spelbord's lobby pictures without a player session. Only a layer the anonymous room
// catalogue publishes is served, bound to that catalogue's package revision. Everything else returns
// null, so the engine's sign-in gate answers 401 exactly as before (engine: game-entry-auth-http.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {cloudPresentationFixture} from '../../apps/admin/test/fixtures/cloud-presentation.mjs';
import {createEmptyProject,defaultPresentationLane} from '../../packages/presentation/contracts/studio-model.mjs';
import {layerAssetPath} from '../../packages/presentation/contracts/presentation-layers.mjs';
import {withPackagePresentation,readPackagePresentation} from '../../packages/presentation/server/presentation-package.mjs';
import {publicCatalogLayerIds} from '../../packages/operators/server/public-rooms.mjs';
import {createPublishedLayerAssets,PUBLIC_LAYERS_CACHE_MS,PUBLIC_LAYERS_CACHE_LIMIT} from '../../services/game/storage/published-layer-assets.mjs';
import {createPublicOperatorRooms} from '../../services/game/operators/public-operator-rooms.mjs';

function asset(role,n) {
  const value={schemaVersion:1,id:`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,role,label:role,sha256:'a'.repeat(64),size:128,contentType:'image/png',width:720,height:1280};
  return {...value,pathname:layerAssetPath(value)};
}
function fixture({now=Date.now}={}) {
  const lane=defaultPresentationLane('nora'),background=asset('background',1),table=asset('table',2);
  lane.layers.background={enabled:true,mode:'image',default:background.id,allowed:[background.id]};
  lane.layers.table={enabled:true,default:table.id,allowed:[table.id],colors:['#123456']};
  const {presentation}=cloudPresentationFixture({project:{...createEmptyProject(),layerAssets:[background,table]},lanes:[lane]});
  const pack={operatorId:'north-id',revision:4,lanes:[lane.id],games:['blackjack'],tables:[],branding:withPackagePresentation({name:'North'},presentation)};
  const state={pack,materials:readPackagePresentation(pack).assets,published:{packageRevision:4,ids:new Set([background.id])},publicReads:0,mediaReads:0,
    administration:{rooms:[{id:'room-one',state:'live'}]}};
  const context=()=>({operator:{id:'north-id'},package:state.pack,administration:structuredClone(state.administration),
    materials:{project:{dealers:[],layerAssets:state.materials},mediaRows:[]}});
  const handle=createPublishedLayerAssets({readCurrentContext:async slug=>slug==='north'?context():null,
    privateMedia:async(record,request)=>{state.mediaReads++;return new Response(request.method==='HEAD'?null:'verified',
      {headers:{ETag:`"sha256-${record.sha256}"`,'Content-Type':record.contentType}});},
    publicLayers:async slug=>{const published=state.published;state.publicReads++;await state.gate;if(published instanceof Error)throw published;return slug==='north'?published:null;},now});
  const request=(slug,id,{method='GET',search='',anonymous=true}={})=>
    handle(new Request(`https://engine.test/api/presentation/layers/${slug}/${id}${search}`,{method}),{anonymous});
  return {state,handle,request,background,table};
}

test('the anonymous catalogue names exactly the layers a lobby may show: miljöbild, portraits and offered table and background',()=>{
  const ids=publicCatalogLayerIds({rooms:[
    {illustration:'i-1',portraits:[{id:'nora',still:'p-1',loop:'p-2'},{id:'linnea',still:'p-3',loop:null}],
      dealers:[{id:'nora',table:{allowed:[{id:'t-1'}]},background:{allowed:[{id:'b-1'},{id:'b-2'}]}},{id:'linnea',table:{allowed:[]},background:{allowed:[]}}]},
    {dealers:[{id:'nora',table:{enabled:false,allowed:[]},background:{enabled:false,allowed:[]}}]}]});
  assert.deepEqual([...ids].sort(),['b-1','b-2','i-1','p-1','p-2','p-3','t-1']);
  assert.equal(publicCatalogLayerIds(null).size,0);assert.equal(publicCatalogLayerIds({rooms:[]}).size,0);
});

test('a published spelbord layer is served without a session; other layers, methods and companies stay with the gate',async()=>{
  const {state,request,background,table}=fixture();
  const served=await request('north',background.id);
  assert.equal(served.status,200);assert.equal(await served.text(),'verified');
  assert.equal(served.headers.get('cache-control'),'private, no-cache, must-revalidate');
  const head=await request('north',background.id,{method:'HEAD'});assert.equal(head.status,200);assert.equal(head.body,null);
  assert.equal(state.mediaReads,2);
  // In the published package, but not offered by any public room: the gate answers (401), never 404/410.
  assert.equal(await request('north',table.id),null);
  assert.equal(await request('south',background.id),null,'unknown company');
  assert.equal(await request('north','00000000-0000-4000-8000-000000000009'),null,'unknown layer');
  for(const method of ['POST','PUT','DELETE'])assert.equal(await request('north',background.id,{method}),null,method);
  assert.equal(await request('north',background.id,{search:'?v=1'}),null,'query');
  assert.equal(state.mediaReads,2,'nothing outside the allowlist reaches private media');
  // With a player session the handler answers as before, without the public catalogue.
  const reads=state.publicReads;
  assert.equal((await request('north',table.id,{anonymous:false})).status,200);
  assert.equal((await request('south',table.id,{anonymous:false})).status,404);
  assert.equal((await request('north',background.id,{method:'POST',anonymous:false})).status,405);
  assert.equal(state.publicReads,reads);
});

test('the allowlist is bound to the published package revision and fails closed to the gate',async()=>{
  for(const [published,label] of [[{packageRevision:3,ids:new Set([asset('background',1).id])},'catalogue of another package revision'],
    [Error('catalogue unavailable'),'catalogue read failure'],[{packageRevision:4,ids:[asset('background',1).id]},'malformed allowlist'],[null,'closed company']]) {
    const {state,request,background}=fixture();state.published=published;
    assert.equal(await request('north',background.id),null,label);assert.equal(state.mediaReads,0,label);
  }
  const {state,request,background}=fixture();state.materials=[];
  assert.equal(await request('north',background.id),null,'withdrawn material');
  assert.equal(state.publicReads,0,'a withdrawn material is refused by the publication read, before any catalogue');
  const unconfigured=createPublishedLayerAssets({readCurrentContext:async()=>assert.fail('no allowlist, no read'),privateMedia:async()=>assert.fail('no bytes')});
  assert.equal(await unconfigured(new Request(`https://engine.test/api/presentation/layers/north/${background.id}`),{anonymous:true}),null);
  assert.throws(()=>createPublishedLayerAssets({readCurrentContext:async()=>null,privateMedia:async()=>null,publicLayers:'north'}),TypeError);
  // An unreadable publication answers the gate without a session, and 503 with one.
  const down=createPublishedLayerAssets({readCurrentContext:async()=>{throw Error('database down');},privateMedia:async()=>assert.fail('no bytes'),publicLayers:async()=>assert.fail('no catalogue')});
  const url=`https://engine.test/api/presentation/layers/north/${background.id}`;
  assert.equal(await down(new Request(url),{anonymous:true}),null);assert.equal((await down(new Request(url))).status,503);
});

test('a republish while the bytes are read withdraws the anonymous answer',async()=>{
  const {state,background}=fixture();
  const original=state.pack;let reads=0;
  const handle=createPublishedLayerAssets({readCurrentContext:async()=>{reads++;
      return {operator:{id:'north-id'},package:reads===1?original:{...original,revision:5},materials:{project:{dealers:[],layerAssets:state.materials},mediaRows:[]}};},
    privateMedia:async()=>new Response('verified',{headers:{ETag:`"sha256-${background.sha256}"`}}),publicLayers:async()=>state.published});
  const response=await handle(new Request(`https://engine.test/api/presentation/layers/north/${background.id}`),{anonymous:true});
  assert.equal(response.status,410);assert.equal(response.headers.get('cache-control'),'private, no-store');
});

test('the room reader answers the allowlist uncached: sharing and reuse live in one map in the layer handler',async()=>{
  let operatorReads=0;
  const rooms=createPublicOperatorRooms({store:{getOperatorBySlug:async()=>{operatorReads++;return null;},getCurrentPackage:async()=>assert.fail('unknown company')},
    policy:{readSaved:async()=>assert.fail('unknown company'),readGameConfiguration:()=>assert.fail('unknown company')}});
  assert.deepEqual(await Promise.all([rooms.publicLayers('north'),rooms.publicLayers('north')]),[null,null]);
  assert.equal(operatorReads,2);
  assert.equal(await rooms.publicLayers('Not a slug'),null);
  assert.equal(operatorReads,2);
});

// The allowlist read is the company's whole catalogue (about 3 s), so the whole list is reused for at most 15 s per
// company, bound to the publication key (package revision and saved administration) every request reads uncached.
function clock(){const time={at:1_000_000};return {time,now:()=>time.at};}

test('the whole allowlist is reused for 15 s and read again after',async()=>{
  const {time,now}=clock(),{state,request,background}=fixture({now});
  assert.equal(PUBLIC_LAYERS_CACHE_MS,15_000);
  assert.equal((await request('north',background.id)).status,200);assert.equal(state.publicReads,1);
  time.at+=PUBLIC_LAYERS_CACHE_MS-1;
  assert.equal((await request('north',background.id,{method:'HEAD'})).status,200);assert.equal(state.publicReads,1,'cached within 15 s');
  time.at+=1;
  assert.equal((await request('north',background.id)).status,200);assert.equal(state.publicReads,2,'read again at 15 s');
  time.at-=60_000;
  assert.equal((await request('north',background.id)).status,200);assert.equal(state.publicReads,3,'a clock that went back reads again');
});

test('a no is answered from the cached list: ids outside it never read the catalogue',async()=>{
  const {time,now}=clock(),{state,request,background,table}=fixture({now});
  assert.equal((await request('north',background.id)).status,200);assert.equal(state.publicReads,1);
  for(let n=0;n<20;n++)assert.equal(await request('north',table.id),null,'in the package, not in the list');
  assert.equal(await request('north','00000000-0000-4000-8000-000000000009'),null,'unknown id');
  assert.equal(state.publicReads,1,'no catalogue read for ids outside the cached list');assert.equal(state.mediaReads,1);
  // An unknown company has no publication: no catalogue read at all, and nothing is kept for it.
  assert.equal(await request('south',background.id),null);assert.equal(state.publicReads,1);
  // Within the same key the list decides for at most 15 s; then it is read again.
  state.published={packageRevision:4,ids:new Set([background.id,table.id])};
  assert.equal(await request('north',table.id),null);
  time.at+=PUBLIC_LAYERS_CACHE_MS;
  assert.equal((await request('north',table.id)).status,200);assert.equal(state.publicReads,2);
  // Closed while a list is cached: the uncached publication read refuses at once.
  const closed=createPublishedLayerAssets({readCurrentContext:async()=>({operator:null,package:null}),privateMedia:async()=>assert.fail('closed company'),
    publicLayers:async()=>assert.fail('no publication, no catalogue'),now});
  const url=`https://engine.test/api/presentation/layers/north/${background.id}`;
  assert.equal(await closed(new Request(url),{anonymous:true}),null);
});

test('an Admin change within the same package revision is seen at once: the list is keyed on the saved administration',async()=>{
  const {now}=clock(),{state,request,background}=fixture({now});
  assert.equal((await request('north',background.id)).status,200);assert.equal(state.publicReads,1);
  // The spelbord is taken out of play in Admin: same package, other administration, and the catalogue drops its picture.
  state.administration={rooms:[{id:'room-one',state:'paused'}]};state.published={packageRevision:4,ids:new Set()};
  assert.equal(await request('north',background.id),null,'refused at once, not after 15 s');assert.equal(state.publicReads,2);
  assert.equal(await request('north',background.id),null);assert.equal(state.publicReads,2,'the new list is cached in turn');
});

test('a failed catalogue read never removes the list already held',async()=>{
  const {now}=clock(),{state,request,background}=fixture({now});
  assert.equal((await request('north',background.id)).status,200);
  const saved=state.administration;
  state.administration={rooms:[{id:'room-one',state:'paused'}]};state.published=Error('catalogue unavailable');
  assert.equal(await request('north',background.id),null,'the failed read answers the gate');assert.equal(state.publicReads,2);
  // The change is undone within 15 s: the list for that key is still held and answers without a read.
  state.administration=saved;
  assert.equal((await request('north',background.id)).status,200);assert.equal(state.publicReads,2);
});

test('a republish shows its pictures at once, and a catalogue that has not caught up answers the gate',async()=>{
  const {now}=clock(),{state,request,background}=fixture({now});
  assert.equal((await request('north',background.id)).status,200);
  state.pack={...state.pack,revision:5};state.published={packageRevision:5,ids:new Set([background.id])};
  assert.equal((await request('north',background.id)).status,200);assert.equal(state.publicReads,2);
  assert.equal((await request('north',background.id)).status,200);assert.equal(state.publicReads,2);
  state.pack={...state.pack,revision:6};
  assert.equal(await request('north',background.id),null,'the catalogue has not caught up: the gate answers');
});

test('a request that saw a newer publication never joins a catalogue read started before it',async()=>{
  const {now}=clock(),{state,request,background}=fixture({now});
  let release;state.gate=new Promise(resolve=>{release=resolve;});
  // A read of the old catalogue (revision 4) starts and hangs.
  const before=request('north',background.id);
  for(let n=0;n<5;n++)await new Promise(resolve=>setImmediate(resolve));
  assert.equal(state.publicReads,1);
  // Republished meanwhile: the next request sees revision 5 and reads the catalogue itself, never the pending old read.
  state.gate=undefined;state.pack={...state.pack,revision:5};state.published={packageRevision:5,ids:new Set([background.id])};
  const after=await request('north',background.id);
  assert.equal(after.status,200,'the newly published picture is served');assert.equal(state.publicReads,2);
  release();
  assert.equal((await before).status,410,'the old request is withdrawn by the republish, never served from the old list');
  assert.equal((await request('north',background.id)).status,200);assert.equal(state.publicReads,2,'the old read did not replace the new list');
});

test('concurrent misses of one company share one allowlist read',async()=>{
  const {now}=clock(),{state,request,background}=fixture({now});
  let release;state.gate=new Promise(resolve=>{release=resolve;});
  const pending=[request('north',background.id),request('north',background.id,{method:'HEAD'}),request('north',background.id)];
  await new Promise(resolve=>setImmediate(resolve));
  release();
  assert.deepEqual((await Promise.all(pending)).map(row=>row.status),[200,200,200]);
  assert.equal(state.publicReads,1);
});

test('the allowlist cache keeps at most 100 companies, the least recently used leaving first',async()=>{
  const {background}=fixture(),{now}=clock(),reads=new Map();
  const {pack,materials}=fixture().state;
  const handle=createPublishedLayerAssets({readCurrentContext:async()=>({operator:{id:'north-id'},package:pack,materials:{project:{dealers:[],layerAssets:materials},mediaRows:[]}}),
    privateMedia:async record=>new Response('verified',{headers:{ETag:`"sha256-${record.sha256}"`}}),
    publicLayers:async slug=>{reads.set(slug,(reads.get(slug)??0)+1);return {packageRevision:4,ids:new Set([background.id])};},now});
  const get=slug=>handle(new Request(`https://engine.test/api/presentation/layers/${slug}/${background.id}`),{anonymous:true});
  assert.equal(PUBLIC_LAYERS_CACHE_LIMIT,100);
  for(let n=0;n<PUBLIC_LAYERS_CACHE_LIMIT;n++)assert.equal((await get('c'+n)).status,200);
  await get('c0');assert.equal(reads.get('c0'),1,'c0 used again');
  await get('c100');
  await get('c0');await get('c100');assert.equal(reads.get('c0'),1);assert.equal(reads.get('c100'),1);
  await get('c1');assert.equal(reads.get('c1'),2,'the least recently used company left the cache');
});

// The real engine request handler, compiled without its startup side effects (as in
// test/operators/operator-appearance-integration.mjs): the gate order itself, no PostgreSQL needed.
async function engineHandler({publishedLayerAssets}) {
  const [{readFile},{createRequire},{Readable,Writable}]=await Promise.all([import('node:fs/promises'),import('node:module'),import('node:stream')]);
  const {handleSharedRoomHttp}=await import('../../services/game/shared-room/shared-room-http.mjs');
  const {parseTableAddressPath}=await import('../../packages/navigation/table-address.mjs');
  const {createTableAddressApi}=await import('../../services/game/operators/table-address-api.mjs');
  const {parse}=createRequire(new URL('../../apps/admin/package.json',import.meta.url))('next/dist/compiled/acorn');
  const source=await readFile(new URL('../../services/game/server.mjs',import.meta.url),'utf8');
  const tree=parse(source,{ecmaVersion:'latest',sourceType:'module'});
  const server=tree.body.find(node=>node.type==='VariableDeclaration'&&node.declarations.some(row=>row.id.name==='server')).declarations.find(row=>row.id.name==='server');
  assert.equal(server.init.callee.name,'createServer');
  const handlerNode=server.init.arguments[0];
  const bindings={URL,Request,Response,Buffer,Readable,process:{env:{}},gameOrigin:'https://game.example.invalid',studioOrigin:'https://game.example.invalid',frontendOrigin:'https://frontend.example.invalid',
    movingSpeechService:null,sharedRoomsEnabled:false,handleSharedRoomHttp,sharedRoomCommand:null,sharedRoomChat:null,sharedRoomFilmError:null,sharedRoomQa:null,studioLabSession:null,
    studioPolicyRuntime:{},studioGameCommand:null,presentationCapabilitiesResponse:()=>null,compositionRuntimeResponse:async()=>null,
    boGameAuth:async()=>false,boLabAuth:async()=>false,auth:{handle:async()=>false},legacyBackofficeRedirect:()=>null,
    playerSession:async()=>null,guestPreview:false,playerPostOriginOk:()=>true,playerAccounts:true,publishedLayerAssets,
    parseTableAddressPath,tableAddressApi:createTableAddressApi({store:null})};
  const handler=Function(...Object.keys(bindings),`return (${source.slice(handlerNode.start,handlerNode.end)});`)(...Object.values(bindings));
  return async (path,method='GET')=>{
    let body='';const headers={};
    const res=new Writable({write(chunk,encoding,done){body+=chunk;done();}});
    Object.assign(res,{statusCode:0,headersSent:false,setHeader(key,value){headers[key.toLowerCase()]=value;},
      writeHead(status,values={}){this.statusCode=status;this.headersSent=true;for(const [key,value] of Object.entries(values))this.setHeader(key,value);}});
    const finished=new Promise(resolve=>res.once('finish',resolve));
    await handler({url:path,method,headers:{host:'game.example.invalid'}},res);
    await finished;
    return {status:res.statusCode,headers,body};
  };
}

test('the engine serves a published spelbord layer before its sign-in gate; everything else under /api/ keeps 401',async()=>{
  const {state,background,table}=fixture();
  const handle=createPublishedLayerAssets({readCurrentContext:async slug=>slug==='north'?{operator:{id:'north-id'},package:state.pack,
    materials:{project:{dealers:[],layerAssets:state.materials},mediaRows:[]}}:null,
  privateMedia:async(record,request)=>new Response(request.method==='HEAD'?null:'verified',{headers:{ETag:`"sha256-${record.sha256}"`}}),
  publicLayers:async slug=>slug==='north'?state.published:null});
  const engine=await engineHandler({publishedLayerAssets:handle});
  const served=await engine(`/api/presentation/layers/north/${background.id}`);
  assert.equal(served.status,200);assert.equal(served.body,'verified');
  assert.equal((await engine(`/api/presentation/layers/north/${background.id}`,'HEAD')).status,200);
  for(const [path,method] of [[`/api/presentation/layers/north/${table.id}`,'GET'],[`/api/presentation/layers/south/${background.id}`,'GET'],
    [`/api/presentation/layers/north/${background.id}`,'POST'],[`/api/presentation/layers/north/${background.id}?v=1`,'GET'],
    ['/api/history','GET'],['/api/player','POST'],['/api/presentation/config','GET']]) {
    const response=await engine(path,method);
    assert.equal(response.status,401,`${method} ${path}`);assert.deepEqual(JSON.parse(response.body),{error:'Sign in required'});
  }
});

// The 15 s allowlist lives only inside the layer handler. The game start and the anonymous room catalogue read fresh.
test('the game start and the room catalogue never share the layer allowlist cache',async()=>{
  const {readFile}=await import('node:fs/promises');
  const source=await readFile(new URL('../../services/game/server.mjs',import.meta.url),'utf8');
  const entry=source.slice(source.indexOf('const selectGameEntry ='),source.indexOf('const operatorAppearanceApi'));
  assert.match(entry,/createOperatorPackageReader\(\{ sql: storage\.pool, scope: studioPolicyRuntime\.scope, ttlMs:0 \}\)/,'the game start reads its package uncached');
  assert.doesNotMatch(entry,/publishedLayerAssets|publicLayers|PUBLIC_LAYERS/);
  const {createOperatorPackageReader}=await import('../../services/game/storage/operator-package-reader.mjs');
  let reads=0;
  const packages=createOperatorPackageReader({sql:{},scope:{},ttlMs:0,storeFactory:async()=>({getOperatorBySlug:async slug=>{reads++;return {id:'north-id',slug,status:'active'};},getCurrentPackage:async()=>null})});
  await packages.resolve('north');await packages.resolve('north');
  assert.equal(reads,2,'ttlMs 0: every game start reads the company again');
});
