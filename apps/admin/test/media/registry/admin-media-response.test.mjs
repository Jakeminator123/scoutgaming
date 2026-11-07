import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createBlobMediaStore} from '../../../../../packages/studio-registry/server/blob-reader.mjs';
import {layerAssetPath} from '../../../../../packages/presentation/contracts/layer-asset-contract.mjs';
import {layerBlobFixture,layerImage} from '../../../../../test/fixtures/layer-media.mjs';
import {adminMediaPreview,adminMediaResponse} from '../../../lib/admin-media-response.mjs';
import {createDealerForgeApi} from '../../../lib/dealers/dealer-forge-api.mjs';
import {createLayerAssetApi} from '../../../lib/layer-asset-api.mjs';
import {LOBBY_CONDITIONAL_HEADER} from '../../../lib/lobby-conditional-request.mjs';
import {createStudioMediaApi} from '../../../lib/studio-media-api.mjs';

// Miljöer's cards read /admin-app/api/layer-assets/<id> and /admin-app/api/forge/<dealer>/studio/<version>/<role>: private
// bytes of one saved record. The browser may store them, and asks the server on every use.
const sharp=createRequire(new URL('../../../package.json',import.meta.url))('sharp');
const origin='https://studio.example.invalid',scope=Object.freeze({environment:'test',workspaceId:'admin-media'});
const config={scope,unifiedUi:true,apiBase:'/admin-app/api/admin',authBase:'/admin-app/api/auth',allowedOrigins:[origin],publicHosts:['studio.example.invalid']};
const assetId='00000000-0000-4000-8000-0000000000a1',path='/admin-app/api/layer-assets/'+assetId;
const REVALIDATE='private, no-cache, must-revalidate';
const store=createBlobMediaStore({clientFactory:async()=>assert.fail('every read names its fixture client'),defaultCacheDir:join(tmpdir(),'croupier-admin-media-unused')});

async function layerFixture({session={user:'Operator',role:'admin',scope}}={}) {
  const bytes=await layerImage('png',1600,900),media=await layerBlobFixture(after,bytes);
  const draft={schemaVersion:1,id:assetId,role:'background',label:'Natt',sha256:media.sha256,size:media.size,contentType:'image/png',width:1600,height:900};
  const state={assets:[{...draft,pathname:layerAssetPath(draft)}],session,reads:0};
  const api=createLayerAssetApi({config,authorize:async()=>state.session,layerDeletion:{},
    repository:{scope,readDocument:async()=>({value:{layerAssets:state.assets}})}},
  {privateMedia:(record,request)=>{state.reads++;return store.getPrivateMedia(record,request,media.options);}});
  const read=(address=path,headers={},method='GET')=>api.handle(new Request(origin+address,{method,headers}));
  return {api,bytes,etag:`"sha256-${media.sha256}"`,read,state};
}

test('a file bound to its sha256 is stored by the browser, private and per session, and revalidated on every use',async()=>{
  const f=await layerFixture(),response=await f.read();
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),REVALIDATE);
  assert.equal(response.headers.get('vary'),'Cookie');
  assert.equal(response.headers.get('etag'),f.etag);
  assert.equal(response.headers.get('cross-origin-resource-policy'),'same-origin');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),f.bytes);
  const range=await f.read(path,{range:'bytes=2-7'});
  assert.equal(range.status,206);assert.equal(range.headers.get('cache-control'),REVALIDATE);
  assert.equal(range.headers.get('content-range'),`bytes 2-7/${f.bytes.length}`);
  assert.deepEqual(Buffer.from(await range.arrayBuffer()),f.bytes.subarray(2,8));
  const head=await f.read(path,{},'HEAD');
  assert.equal(head.status,200);assert.equal(head.headers.get('content-length'),String(f.bytes.length));assert.equal(await head.text(),'');
});

test('a matching ETag answers 304 without bytes, also when only the proxy\'s copy of the validator survives the hop',async()=>{
  const f=await layerFixture();
  for(const headers of [{'if-none-match':f.etag},{'if-none-match':`"old", W/${f.etag}`},{[LOBBY_CONDITIONAL_HEADER]:f.etag}]) {
    const response=await f.read(path,headers);
    assert.equal(response.status,304,JSON.stringify(headers));assert.equal(await response.text(),'');
    assert.equal(response.headers.get('cache-control'),REVALIDATE);assert.equal(response.headers.get('vary'),'Cookie');
    assert.equal(response.headers.get('etag'),f.etag);assert.equal(response.headers.has('content-length'),false);
  }
  const changed=await f.read(path,{'if-none-match':'"sha256-'+'0'.repeat(64)+'"'});
  assert.equal(changed.status,200);await changed.body.cancel();
});

test('authorization runs before a 304: no session and the wrong role get neither a 304, bytes nor a read',async()=>{
  for(const session of [null,{user:'Spelare',role:'player',scope},{user:'Operator',role:'admin',scope:{...scope,workspaceId:'other'}}]) {
    const f=await layerFixture({session});
    for(const address of [path,path+'/preview'])for(const headers of [{'if-none-match':f.etag},{'if-none-match':'*'},{[LOBBY_CONDITIONAL_HEADER]:f.etag}]) {
      const response=await f.read(address,headers);
      assert.ok([401,403].includes(response.status),`${address} ${response.status}`);
      assert.match(response.headers.get('cache-control'),/no-store/);await response.body?.cancel();
    }
    assert.equal(f.state.reads,0);
  }
});

test('a removed material answers 404 no-store to a validator from before the deletion, and the server reads nothing',async()=>{
  const f=await layerFixture(),kept=await f.read();await kept.body.cancel();
  f.state.assets=[];f.state.reads=0;
  for(const address of [path,path+'/preview']) {
    const response=await f.read(address,{'if-none-match':f.etag});
    assert.equal(response.status,404);assert.equal(response.headers.get('cache-control'),'private, no-store');assert.equal(response.headers.get('vary'),'Cookie');
  }
  assert.equal(f.state.reads,0);
});

test('a response not bound to the exact record stays no-store and never answers 304',async()=>{
  const sha256='a'.repeat(64),etag=`"sha256-${sha256}"`,request=new Request(origin+path,{headers:{'if-none-match':etag}});
  for(const [media,status] of [[new Response('other bytes',{headers:{ETag:`"sha256-${'b'.repeat(64)}"`}}),200],[new Response('no validator'),200],
    [new Response(null,{status:503,headers:{ETag:etag}}),503],[new Response(null,{status:404}),404]]) {
    const response=await adminMediaResponse(async()=>media,request,{sha256});
    assert.equal(response.status,status);assert.equal(response.headers.get('cache-control'),'private, no-store');
    assert.equal(response.headers.get('vary'),'Cookie');await response.body?.cancel();
  }
  const unsafe=await adminMediaResponse(async()=>new Response(null,{status:304,headers:{ETag:'"sha256-wrong"'}}),request,{sha256});
  assert.equal(unsafe.status,503);assert.equal(unsafe.headers.get('cache-control'),'private, no-store');
});

test('the preview is a card-sized WebP of the verified file with the same cache rules, and a 304 draws nothing',async()=>{
  const f=await layerFixture(),address=path+'/preview',response=await f.read(address,{range:'bytes=0-9'});
  assert.equal(response.status,200,'a preview is always the whole picture');
  assert.equal(response.headers.get('content-type'),'image/webp');assert.equal(response.headers.get('cache-control'),REVALIDATE);
  assert.equal(response.headers.get('vary'),'Cookie');assert.equal(response.headers.get('etag'),f.etag);
  assert.equal(response.headers.has('accept-ranges'),false);assert.equal(response.headers.has('content-range'),false);
  const bytes=Buffer.from(await response.arrayBuffer()),{format,width,height}=await sharp(bytes).metadata();
  assert.equal(response.headers.get('content-length'),String(bytes.length));
  assert.deepEqual([format,width,height],['webp',800,450]);
  const unchanged=await f.read(address,{[LOBBY_CONDITIONAL_HEADER]:f.etag});
  assert.equal(unchanged.status,304);assert.equal(await unchanged.text(),'');
  const head=await f.read(address,{},'HEAD');
  assert.equal(head.status,200);assert.equal(head.headers.get('content-type'),'image/webp');assert.equal(head.headers.has('content-length'),false);
});

test('a preview keeps transparency, never enlarges, and a file it cannot draw is served whole and uncached',async()=>{
  const sha256='a'.repeat(64),etag=`"sha256-${sha256}"`,request=new Request(origin+path+'/preview');
  const small=await sharp({create:{width:320,height:180,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).png().toBuffer();
  const media=bytes=>async()=>new Response(bytes,{headers:{ETag:etag,'Accept-Ranges':'bytes','Content-Type':'image/png','Content-Length':String(bytes.length)}});
  const drawn=await adminMediaPreview(media(small),request,{sha256,contentType:'image/png'});
  const info=await sharp(Buffer.from(await drawn.arrayBuffer())).metadata();
  assert.deepEqual([info.width,info.hasAlpha],[320,true]);
  const warn=console.warn;console.warn=()=>{};
  try {
    const failed=await adminMediaPreview(media(small),request,{sha256,contentType:'image/png'},{imageLibrary:async()=>{throw Error('native library unavailable');}});
    assert.equal(failed.status,200);assert.equal(failed.headers.get('content-type'),'image/png');
    assert.equal(failed.headers.get('cache-control'),'private, no-store');assert.deepEqual(Buffer.from(await failed.arrayBuffer()),small);
  } finally {console.warn=warn;}
  const video=await adminMediaPreview(async()=>new Response('film',{headers:{ETag:etag,'Content-Type':'video/mp4'}}),request,{sha256,contentType:'video/mp4'},
    {imageLibrary:async()=>assert.fail('only pictures are drawn')});
  assert.equal(video.headers.get('content-type'),'video/mp4');assert.equal(await video.text(),'film');
});

test('only a layer asset has a preview address',async()=>{
  const api=createStudioMediaApi({config,repository:{},authorize:async()=>({user:'Operator',role:'admin',scope}),videoResponse:async()=>assert.fail('a video has no preview')});
  const response=await api.handle(new Request(origin+'/admin-app/api/videos/'+assetId+'/preview'));
  assert.equal(response.status,404);await response.body?.cancel();
});

test('a Dealer Studio material is authorized before its 304, and its preview address reaches the same read',async()=>{
  const version='00000000-0000-4000-8000-0000000000b1',base=`/admin-app/api/forge/paow/studio/${version}/background`,calls=[];
  const service={studio:{material:async(dealerId,versionId,role,request,options)=>{
    calls.push({dealerId,versionId,role,options});return new Response(null,{status:304,headers:{'Cache-Control':REVALIDATE,Vary:'Cookie'}});}}};
  let session={user:'Operator',role:'admin',scope};
  const api=createDealerForgeApi({config,authorize:async()=>session},{service});
  const read=address=>api.handle(new Request(origin+address,{headers:{'if-none-match':'*'}}));
  assert.equal((await read(base)).status,304);assert.equal((await read(base+'/preview')).status,304);
  assert.deepEqual(calls.map(row=>row.options),[{preview:false},{preview:true}]);
  assert.deepEqual([calls[0].dealerId,calls[0].versionId,calls[0].role],['paow',version,'background']);
  assert.ok((await read(base+'/other')).status>=400);assert.equal(calls.length,2);
  for(session of [null,{user:'Spelare',role:'player',scope}]) {
    const response=await read(base);
    assert.ok([401,403].includes(response.status));await response.body?.cancel();
  }
  assert.equal(calls.length,2);
});
