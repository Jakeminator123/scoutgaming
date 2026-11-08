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
import {createPublishedLayerAssets} from '../../services/game/storage/published-layer-assets.mjs';
import {createPublicOperatorRooms} from '../../services/game/operators/public-operator-rooms.mjs';

function asset(role,n) {
  const value={schemaVersion:1,id:`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,role,label:role,sha256:'a'.repeat(64),size:128,contentType:'image/png',width:720,height:1280};
  return {...value,pathname:layerAssetPath(value)};
}
function fixture() {
  const lane=defaultPresentationLane('nora'),background=asset('background',1),table=asset('table',2);
  lane.layers.background={enabled:true,mode:'image',default:background.id,allowed:[background.id]};
  lane.layers.table={enabled:true,default:table.id,allowed:[table.id],colors:['#123456']};
  const {presentation}=cloudPresentationFixture({project:{...createEmptyProject(),layerAssets:[background,table]},lanes:[lane]});
  const pack={operatorId:'north-id',revision:4,lanes:[lane.id],games:['blackjack'],tables:[],branding:withPackagePresentation({name:'North'},presentation)};
  const state={pack,materials:readPackagePresentation(pack).assets,published:{packageRevision:4,ids:new Set([background.id])},publicReads:0,mediaReads:0};
  const context=()=>({operator:{id:'north-id'},package:state.pack,materials:{project:{dealers:[],layerAssets:state.materials},mediaRows:[]}});
  const handle=createPublishedLayerAssets({readCurrentContext:async slug=>slug==='north'?context():null,
    privateMedia:async(record,request)=>{state.mediaReads++;return new Response(request.method==='HEAD'?null:'verified',
      {headers:{ETag:`"sha256-${record.sha256}"`,'Content-Type':record.contentType}});},
    publicLayers:async slug=>{state.publicReads++;if(state.published instanceof Error)throw state.published;return slug==='north'?state.published:null;}});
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
  const {state,request,background}=fixture();
  state.published={packageRevision:3,ids:new Set([background.id])};
  assert.equal(await request('north',background.id),null,'catalogue of another package revision');
  state.published=Error('catalogue unavailable');
  assert.equal(await request('north',background.id),null,'catalogue read failure');
  state.published={packageRevision:4,ids:[background.id]};
  assert.equal(await request('north',background.id),null,'malformed allowlist');
  state.published={packageRevision:4,ids:new Set([background.id])};
  state.materials=[];
  assert.equal(await request('north',background.id),null,'withdrawn material');
  assert.equal(state.mediaReads,0);
  const unconfigured=createPublishedLayerAssets({readCurrentContext:async()=>assert.fail('no allowlist, no read'),privateMedia:async()=>assert.fail('no bytes')});
  assert.equal(await unconfigured(new Request(`https://engine.test/api/presentation/layers/north/${background.id}`),{anonymous:true}),null);
  assert.throws(()=>createPublishedLayerAssets({readCurrentContext:async()=>null,privateMedia:async()=>null,publicLayers:'north'}),TypeError);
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

test('concurrent anonymous pictures of one company share one catalogue read and keep nothing afterwards',async()=>{
  let operatorReads=0,release;
  const gate=new Promise(resolve=>{release=resolve;});
  const rooms=createPublicOperatorRooms({store:{getOperatorBySlug:async()=>{operatorReads++;await gate;return null;},getCurrentPackage:async()=>assert.fail('unknown company')},
    policy:{readSaved:async()=>assert.fail('unknown company'),readGameConfiguration:()=>assert.fail('unknown company')}});
  const first=rooms.publicLayers('north'),second=rooms.publicLayers('north');
  release();
  assert.deepEqual(await Promise.all([first,second]),[null,null]);
  assert.equal(operatorReads,1);
  assert.equal(await rooms.publicLayers('north'),null);
  assert.equal(operatorReads,2,'a settled read is never reused');
  assert.equal(await rooms.publicLayers('Not a slug'),null);
  assert.equal(operatorReads,2);
});

// The real engine request handler, compiled without its startup side effects (as in
// test/operators/operator-appearance-integration.mjs): the gate order itself, no PostgreSQL needed.
async function engineHandler({publishedLayerAssets}) {
  const [{readFile},{createRequire},{Readable,Writable}]=await Promise.all([import('node:fs/promises'),import('node:module'),import('node:stream')]);
  const {handleSharedRoomHttp}=await import('../../services/game/shared-room/shared-room-http.mjs');
  const {parse}=createRequire(new URL('../../apps/admin/package.json',import.meta.url))('next/dist/compiled/acorn');
  const source=await readFile(new URL('../../services/game/server.mjs',import.meta.url),'utf8');
  const tree=parse(source,{ecmaVersion:'latest',sourceType:'module'});
  const server=tree.body.find(node=>node.type==='VariableDeclaration'&&node.declarations.some(row=>row.id.name==='server')).declarations.find(row=>row.id.name==='server');
  assert.equal(server.init.callee.name,'createServer');
  const handlerNode=server.init.arguments[0];
  const bindings={URL,Request,Response,Buffer,Readable,process:{env:{}},gameOrigin:'https://game.example.invalid',studioOrigin:'https://game.example.invalid',frontendOrigin:'https://frontend.example.invalid',
    movingSpeechService:null,sharedRoomsEnabled:false,handleSharedRoomHttp,sharedRoomCommand:null,sharedRoomChat:null,sharedRoomQa:null,studioLabSession:null,
    studioPolicyRuntime:{},studioGameCommand:null,presentationCapabilitiesResponse:()=>null,compositionRuntimeResponse:async()=>null,
    boGameAuth:async()=>false,boLabAuth:async()=>false,auth:{handle:async()=>false},legacyBackofficeRedirect:()=>null,
    playerSession:async()=>null,guestPreview:false,playerPostOriginOk:()=>true,playerAccounts:true,publishedLayerAssets};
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
