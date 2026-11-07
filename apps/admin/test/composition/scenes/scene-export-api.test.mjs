// Lobbybild: the material role `illustration` and "Exportera lobbybild" against real PostgreSQL SQL (PGlite)
// with the Studio migrations, the native readiness gate and a private-Blob stand-in. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {createPglitePool} from '../../../../../test/fixtures/pglite-pool.mjs';
import {planStudioMigrations,applyStudioMigrations} from '../../../../../ops/neon-studio/migrations.mjs';
import {createStudioRepository} from '../../../../../packages/studio-registry/server/document-repository.mjs';
import {wrapNativePresentationRepository,PRESENTATION_RUNTIME_UPDATE_REQUIRED} from '../../../lib/presentation-runtime-readiness.mjs';
import {PRESENTATION_CAPABILITY_VERSION_HEADER,presentationCapabilitiesForVersion} from '../../../../../packages/presentation/capability-contract.mjs';
import {createSeedProject,defaultPresentationLane,validateProject} from '../../../../../packages/presentation/contracts/studio-model.mjs';
import {defaultCompositionSettings} from '../../../../../packages/presentation/contracts/composition-settings.mjs';
import {buildPresentationPackage,layerAssetPath,validateLayerAsset,validatePresentationPackage} from '../../../../../packages/presentation/contracts/presentation-layers.mjs';
import {changeMaterialTrash} from '../../../lib/material-trash.mjs';
import {createSceneExportApi,illustrationLabel,validateSceneExportRequest,renderSceneStill} from '../../../lib/scene-export-api.mjs';
import {createStudioDocumentApi} from '../../../lib/studio-document-api.mjs';
import {desktopSceneStill} from '../../../../../packages/presentation/runtime/scene-still.mjs';
import {validatePrivateMedia} from '../../../../../packages/studio-registry/server/private-media-contract.mjs';

const origin='https://studio.example.invalid',scope={environment:'scene-export-test',workspaceId:'isolated'};
const config={scope,apiBase:'/admin-app/api/admin',authBase:'/admin-app/api/auth',allowedOrigins:['https://public.example.invalid',origin],publicHosts:['public.example.invalid','studio.example.invalid']};
const url=origin+'/admin-app/api/layer-assets/scene-export',videoId='00000000-0000-4000-8000-0000000000d1';
const env={BLOB_READ_WRITE_TOKEN:'vercel_blob_rw_fixture_not_real'};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const solid=(width,height,color)=>sharp({create:{width,height,channels:4,background:color}}).png().toBuffer();
function material(n,role,bytes,width,height){
  const row={schemaVersion:1,id:`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,role,label:`Material ${n}`,sha256:sha(bytes),size:bytes.length,contentType:'image/png',width,height};
  row.pathname=layerAssetPath(row);return row;
}
// A green-screen frame with one white block below the table: the green keys away, the block stays.
async function dealerFrame(){
  const block=await sharp({create:{width:120,height:300,channels:4,background:{r:255,g:255,b:255,alpha:1}}}).png().toBuffer();
  const png=await sharp({create:{width:1920,height:1080,channels:4,background:{r:0,g:255,b:0,alpha:1}}}).composite([{input:block,left:900,top:600}]).png().toBuffer();
  return 'data:image/png;base64,'+png.toString('base64');
}

async function fixture(t,{version=33,extraAssets=[]}={}){
  const pool=await createPglitePool();t.after(()=>pool.end());
  const plan=await planStudioMigrations({pool});await applyStudioMigrations({pool,expectedTarget:plan.target,confirm:true});
  const raw=createStudioRepository({pool,scope}),fetches=[];
  const repository=wrapNativePresentationRepository(raw,{env:{CROUPIER_BACKEND_ORIGIN:'https://runtime.example.invalid'},fetchImpl:async(_url,init)=>{
    const asked=Number(init.headers[PRESENTATION_CAPABILITY_VERSION_HEADER]??2);fetches.push(asked);
    return asked>version?new Response(null,{status:406}):Response.json(presentationCapabilitiesForVersion(asked));
  }});
  const backgroundBytes=await solid(1920,1080,{r:220,g:30,b:30,alpha:1}),tableBytes=await solid(400,200,{r:20,g:40,b:230,alpha:1});
  const background=material(1,'background',backgroundBytes,1920,1080),table=material(2,'table',tableBytes,400,200);
  const lane={...defaultPresentationLane('astrid'),id:'studion',label:'Studion',composition:defaultCompositionSettings()};
  lane.layers.background={enabled:true,mode:'image',default:background.id,allowed:[background.id]};
  lane.layers.table={enabled:true,default:table.id,allowed:[table.id]};
  const project={...createSeedProject(),lanes:[lane],layerAssets:[background,table,...extraAssets]};
  await raw.initializeDocument('project',{value:validateProject(project),revision:'project-1',actor:'fixture'});
  const blobs=new Map([[background.pathname,backgroundBytes],[table.pathname,tableBytes]]),puts=[];
  const privateMedia={
    async get(storage){const bytes=blobs.get(storage.pathname);return bytes&&sha(bytes)===storage.sha256?new Response(bytes,{headers:{'content-type':storage.contentType}}):new Response(null,{status:404});},
    // Like the real Blob store: only a valid private reference is written, and it is returned.
    async put(pathname,bytes,options){assert.equal(sha(bytes),options.sha256);const record=validatePrivateMedia({provider:'vercel-blob',pathname,sha256:options.sha256,size:options.size,contentType:options.contentType});puts.push(pathname);blobs.set(pathname,Buffer.from(bytes));return record;},
  };
  const dealerRecord={id:videoId,revision:'media-1',classification:{dealerId:'astrid',compositing:{mode:'green-screen',threshold:.23,softness:.15,despill:0}}};
  // Only the dealer clip's registration is a stand-in; documents, revisions and readiness are the real ones.
  const withMedia={...repository,getMedia:async id=>id===videoId?structuredClone(dealerRecord):repository.getMedia(id)};
  const mutationTransaction=(work,{presentationMutation}={})=>repository.withMutationContext(work,presentationMutation);
  const api=(role='admin')=>createSceneExportApi({authorize:async()=>({user:'Personal',role,scope}),config,repository:withMedia,mutationTransaction,env,privateMedia,imageLibrary:async()=>sharp});
  const post=(body,headers={})=>new Request(url,{method:'POST',headers:{'content-type':'application/json',origin,'sec-fetch-site':'same-origin',...headers},body:JSON.stringify(body)});
  return {pool,raw,repository,api,post,blobs,puts,fetches,background,table,lane,dealerRecord};
}
async function pixel(bytes,x,y){
  const {data,info}=await sharp(bytes).raw().toBuffer({resolveWithObject:true});const i=(y*info.width+x)*info.channels;
  return [data[i],data[i+1],data[i+2]];
}

test('export renders the saved scene on a computer screen and saves a new illustration material, nothing else',async t=>{
  const f=await fixture(t),frame=await dealerFrame();
  const documentApi=createStudioDocumentApi({repository:f.repository,config,authorize:async()=>({user:'Personal',role:'admin',scope}),
    validateProjectBindings:async()=>{},mutationTransaction:(work,{presentationMutation}={})=>f.repository.withMutationContext(work,presentationMutation)});
  const rejectUnmeasuredCopy=async(saved,asset)=>{
    const copy={...asset,id:'00000000-0000-4000-8000-000000000099'};copy.pathname=layerAssetPath(copy);
    const value={...saved.value,layerAssets:[...saved.value.layerAssets,copy]};
    const response=await documentApi.handle(new Request(origin+'/admin-app/api/project',{method:'PUT',
      headers:{'content-type':'application/json',origin,'sec-fetch-site':'same-origin'},body:JSON.stringify({expectedRevision:saved.revision,project:value})}));
    assert.equal(response.status,409);assert.equal((await response.json()).error,'studio_layer_measurement_required');
    for(const layerMeasurementAuthority of [undefined,'verified-layer-measurement',Symbol('verified-layer-measurement')])
      await assert.rejects(f.raw.saveDealerLifecycle(value,{expectedRevision:saved.revision,actor:'Personal',layerMeasurementAuthority}),
        {code:'studio_layer_measurement_required'},'lifecycle authority or a forged capability cannot register new image bytes');
    assert.deepEqual(await f.raw.readDocument('project'),saved);
  };
  const before=await f.raw.readDocument('project');
  const response=await f.api().handle(f.post({laneId:'studion',expectedRevision:before.revision,dealer:{videoId,frame}}));
  assert.equal(response.status,200);
  const body=await response.json();
  assert.equal(body.label,'Studion · lobbybild v1');assert.deepEqual(body.skipped,[]);
  const saved=await f.raw.readDocument('project'),asset=saved.value.layerAssets.find(row=>row.id===body.id);
  assert.equal(validateLayerAsset(asset).role,'illustration');
  assert.deepEqual([asset.contentType,asset.width,asset.height],['image/webp',1920,1080]);
  assert.match(asset.pathname,/^croupier\/media\/illustrations\//);
  assert.deepEqual(f.puts,[asset.pathname]);
  assert.deepEqual(saved.value.lanes,before.value.lanes,'the export never selects a picture on the environment');
  assert.deepEqual(body.project.layerAssets.map(row=>row.id),saved.value.layerAssets.map(row=>row.id));
  // The stored bytes are the rendered still: background, the table at its saved placement, the keyed dealer on top.
  const bytes=f.blobs.get(asset.pathname);assert.equal(sha(bytes),asset.sha256);
  const still=desktopSceneStill({composition:f.lane.composition,background:{width:1920,height:1080},table:{width:400,height:200},dealer:true});
  assert.deepEqual(still.layers.map(row=>row.role),['background','table','dealer']);
  const [tx,ty,tw,th]=still.layers[1].rect;
  const red=await pixel(bytes,100,100),blue=await pixel(bytes,Math.round(tx+tw/2),Math.round(ty+th/2)),white=await pixel(bytes,960,750);
  assert.ok(red[0]>180&&red[1]<80&&red[2]<80,'the keyed green shows the background: '+red);
  assert.ok(blue[2]>180&&blue[0]<80,'the table sits at its saved placement, not on the lower half: '+blue);
  assert.ok(white.every(value=>value>220),'the dealer stays in front: '+white);
  assert.ok(f.fetches.includes(33),'storing an illustration negotiates the v33 runtime first');
  await rejectUnmeasuredCopy(saved,asset);
  // A second export is the next version and replaces the first, which no environment shows: it moves to the archive.
  const again=await f.api().handle(f.post({laneId:'studion',expectedRevision:saved.revision}));
  assert.equal(again.status,200);
  const second=await again.json(),after=await f.raw.readDocument('project');
  assert.equal(second.label,'Studion · lobbybild v2');
  assert.deepEqual(after.value.layerAssets.filter(row=>row.role==='illustration').map(row=>row.label),['Studion · lobbybild v2']);
  assert.deepEqual(after.value.layerAssetTrash.map(row=>row.asset),[asset]);
  assert.deepEqual(after.value.layerAssets.filter(row=>row.role!=='illustration'),saved.value.layerAssets.filter(row=>row.role!=='illustration'));
  await rejectUnmeasuredCopy(after,after.value.layerAssets.find(row=>row.id===second.id));
});

test('a miljöbild is chosen on the environment, travels in the package and can never be a background or a table',async t=>{
  const f=await fixture(t);
  const saved=await f.raw.readDocument('project');
  const exported=await (await f.api().handle(f.post({laneId:'studion',expectedRevision:saved.revision}))).json();
  const current=await f.raw.readDocument('project'),id=exported.id;
  const chosen={...current.value,lanes:current.value.lanes.map(lane=>({...lane,illustration:id}))};
  await f.repository.saveDocument('project',{expectedRevision:current.revision,value:chosen,actor:'Personal'});
  const stored=await f.raw.readDocument('project');
  assert.equal(stored.value.lanes[0].illustration,id);
  // The frozen package carries the picture with its lane, and only as an illustration.
  const pack=buildPresentationPackage(stored.value,['studion'],stored.value.layerAssets);
  assert.equal(pack.lanes[0].illustration,id);assert.equal(pack.assets.find(row=>row.id===id).role,'illustration');
  assert.throws(()=>validatePresentationPackage({...pack,assets:pack.assets.map(row=>row.id===id?{...row,role:'background',pathname:layerAssetPath({...row,role:'background'})}:row)}));
  assert.throws(()=>validatePresentationPackage({...pack,assets:pack.assets.filter(row=>row.id!==id)}));
  // Never a layer: not allowed, not a default, not a playback clip; and the lane field must name an illustration.
  const lane=stored.value.lanes[0];
  for (const broken of [
    {...lane,layers:{...lane.layers,background:{...lane.layers.background,allowed:[...lane.layers.background.allowed,id]}}},
    {...lane,layers:{...lane.layers,background:{...lane.layers.background,default:id,allowed:[...lane.layers.background.allowed,id]}}},
    {...lane,layers:{...lane.layers,table:{...lane.layers.table,allowed:[...lane.layers.table.allowed,id]}}},
    {...lane,illustration:f.background.id},
    {...lane,illustration:'00000000-0000-4000-8000-0000000000ff'},
  ]) {
    assert.throws(()=>validateProject({...stored.value,lanes:[broken]}));
    await assert.rejects(f.repository.saveDocument('project',{expectedRevision:stored.revision,value:{...stored.value,lanes:[broken]},actor:'Personal'}));
  }
  // An illustration is an image only and never belongs to a game.
  const picture=stored.value.layerAssets.find(row=>row.id===id);
  assert.throws(()=>layerAssetPath({...picture,contentType:'video/mp4'}));
  assert.throws(()=>validateLayerAsset({...picture,game:'blackjack'}));
  // Archiving the picture clears the choice and keeps the room's layers; nothing else is archived.
  const archived=changeMaterialTrash(stored.value,{id,archived:true,now:()=>1791753600000});
  assert.equal(Object.hasOwn(archived.lanes[0],'illustration'),false);
  assert.deepEqual(archived.lanes[0].layers,stored.value.lanes[0].layers);
  assert.equal(archived.layerAssetTrash[0].asset.id,id);
  assert.equal(illustrationLabel('Studion',archived),'Studion · lobbybild v2','an archived picture keeps its version number');
});

test('repeated exports keep the shown picture, archive the rest and never fill the shared library',async t=>{
  const other={...material(9,'illustration',Buffer.alloc(4096,1),1920,1080),label:'Annan miljö · miljöbild v1',contentType:'image/webp'};other.pathname=layerAssetPath(other);
  const f=await fixture(t,{extraAssets:[other]}),export_=async()=>{const current=await f.raw.readDocument('project');const response=await f.api().handle(f.post({laneId:'studion',expectedRevision:current.revision}));assert.equal(response.status,200);return response.json();};
  const first=await export_(),current=await f.raw.readDocument('project');
  // The environment shows v1 (saved); a pre-existing picture of another environment and its layers are never touched.
  await f.repository.saveDocument('project',{expectedRevision:current.revision,actor:'Personal',
    value:{...current.value,lanes:current.value.lanes.map(lane=>({...lane,illustration:first.id}))}});
  for(let n=0;n<5;n++)await export_();
  const after=await f.raw.readDocument('project'),pictures=after.value.layerAssets.filter(row=>row.role==='illustration');
  assert.deepEqual(pictures.map(row=>row.label).sort(),['Annan miljö · miljöbild v1','Studion · lobbybild v1','Studion · lobbybild v6']);
  assert.deepEqual(after.value.layerAssetTrash.map(row=>row.asset.label),['Studion · lobbybild v2','Studion · lobbybild v3','Studion · lobbybild v4','Studion · lobbybild v5']);
  assert.equal(after.value.lanes[0].illustration,first.id);
  // An archived picture is restored like any material.
  const restored=changeMaterialTrash(after.value,{id:after.value.layerAssetTrash[0].asset.id,archived:false});
  assert.equal(restored.layerAssets.at(-1).label,'Studion · lobbybild v2');
});

test('a save that loses the race removes the new object and keeps the project',async t=>{
  const f=await fixture(t),current=await f.raw.readDocument('project'),deleted=[];
  const racing=createSceneExportApi({authorize:async()=>({user:'Personal',role:'admin',scope}),config,
    repository:{...f.repository,getMedia:f.repository.getMedia},env,imageLibrary:async()=>sharp,
    mutationTransaction:async(work,{presentationMutation}={})=>{
      const latest=await f.raw.readDocument('project');
      await f.raw.saveDocument('project',{expectedRevision:latest.revision,value:{...latest.value,lanes:latest.value.lanes.map(lane=>({...lane,label:'Studion ändrad'}))},actor:'Annan'});
      return f.repository.withMutationContext(work,presentationMutation);
    },
    privateMedia:{get:async storage=>new Response(f.blobs.get(storage.pathname)),async put(pathname,bytes,options){const record=validatePrivateMedia({provider:'vercel-blob',pathname,sha256:options.sha256,size:options.size,contentType:options.contentType});f.puts.push(pathname);f.blobs.set(pathname,Buffer.from(bytes));return record;},
      async delete(storage){deleted.push(storage.pathname);f.blobs.delete(storage.pathname);}}});
  const response=await racing.handle(f.post({laneId:'studion',expectedRevision:current.revision}));
  assert.equal(response.status,409);
  assert.equal(f.puts.length,1);assert.deepEqual(deleted,f.puts,'the ownerless object is removed');assert.equal(f.blobs.has(f.puts[0]),false);
  const after=await f.raw.readDocument('project');
  assert.equal(after.value.layerAssets.some(row=>row.role==='illustration'),false);assert.equal(after.value.lanes[0].label,'Studion ändrad');
});

test('an older game server, a stale editor and foreign or broken input store nothing',async t=>{
  const old=await fixture(t,{version:32}),saved=await old.raw.readDocument('project');
  const refused=await old.api().handle(old.post({laneId:'studion',expectedRevision:saved.revision}));
  assert.equal(refused.status,503);assert.equal((await refused.json()).code,PRESENTATION_RUNTIME_UPDATE_REQUIRED);
  assert.deepEqual(old.puts,[],'no byte is stored before the runtime reads the role');
  assert.equal((await old.raw.readDocument('project')).revision,saved.revision);

  const f=await fixture(t),current=await f.raw.readDocument('project'),frame=await dealerFrame();
  const expect=async(request,status,code,handler=f.api())=>{const response=await handler.handle(request);assert.equal(response.status,status);if(code)assert.equal((await response.json()).error,code);};
  await expect(f.post({laneId:'studion',expectedRevision:'project-0'}),409,'scene_export_stale');
  await expect(f.post({laneId:'other',expectedRevision:current.revision}),404,'scene_export_lane_missing');
  await expect(f.post({laneId:'studion',expectedRevision:current.revision,dealer:{videoId:'00000000-0000-4000-8000-0000000000d9',frame}}),422,'scene_export_dealer_invalid');
  await expect(f.post({laneId:'studion',expectedRevision:current.revision,dealer:{videoId,frame:'data:image/png;base64,AAAA'}}),400,'scene_export_invalid_request');
  await expect(f.post({laneId:'studion',expectedRevision:current.revision,extra:true}),400,'scene_export_invalid_request');
  await expect(f.post({laneId:'studion',expectedRevision:current.revision},{origin:'https://foreign.example.invalid'}),403);
  await expect(f.post({laneId:'studion',expectedRevision:current.revision},{'sec-fetch-site':'cross-site'}),403);
  await expect(f.post({laneId:'studion',expectedRevision:current.revision}),403,undefined,f.api('partner'));
  await expect(new Request(url,{headers:{'sec-fetch-site':'same-origin'}}),405);
  // A clip from a dealer the environment does not allow, or one without keying, cannot lend its frame.
  f.dealerRecord.classification.dealerId='vera';
  await expect(f.post({laneId:'studion',expectedRevision:current.revision,dealer:{videoId,frame}}),422,'scene_export_dealer_invalid');
  f.dealerRecord.classification={dealerId:'astrid',compositing:{mode:'opaque',threshold:0}};
  await expect(f.post({laneId:'studion',expectedRevision:current.revision,dealer:{videoId,frame}}),422,'scene_export_dealer_invalid');
  assert.deepEqual(f.puts,[]);
  assert.equal((await f.raw.readDocument('project')).revision,current.revision);
  assert.throws(()=>validateSceneExportRequest({laneId:'Studion',expectedRevision:current.revision}));
});

test('a dealerSplit still puts her body behind the table edge and her hands in front, like the game',async()=>{
  const background={bytes:await solid(1920,1080,{r:220,g:30,b:30,alpha:1})},table={bytes:await solid(400,200,{r:20,g:40,b:230,alpha:1})};
  // An opaque white actor plane: wherever the dealer is drawn over the table, the pixel is white.
  const dealer={data:Buffer.alloc(1920*1080*4,255),info:{width:1920,height:1080,channels:4}};
  const sizes={background:{width:1920,height:1080},table:{width:400,height:200},dealer:true};
  const layers=desktopSceneStill({composition:defaultCompositionSettings(),...sizes}).layers;
  const [tx,ty,tw,th]=layers.find(row=>row.role==='table').rect,[,dy,,dh]=layers.find(row=>row.role==='dealer').rect;
  // The contact row through the middle of the table graphic, as a fraction of the actor plane.
  const y=(ty+th/2-dy)/dh,x=Math.round(tx+tw/2),above=Math.round(ty+th/4),below=Math.round(ty+th*3/4);
  assert.ok(y>0&&y<1);
  const split=await renderSceneStill({composition:{...defaultCompositionSettings(),dealerSplit:{y}},background,table,dealer},{sharp});
  const body=await pixel(split.bytes,x,above),hands=await pixel(split.bytes,x,below);
  assert.ok(body[2]>180&&body[0]<80,'the table edge covers her body above the contact row: '+body);
  assert.ok(hands.every(value=>value>220),'her hands below it stay in front: '+hands);
  // Without the field the whole dealer stays in front of the table, as before.
  const whole=await renderSceneStill({composition:defaultCompositionSettings(),background,table,dealer},{sharp});
  for(const row of [above,below])assert.ok((await pixel(whole.bytes,x,row)).every(value=>value>220),'the dealer stays in front at row '+row);
});
test("a background's Panorering shows in the still as its zoom at the centre, never a look aside",async()=>{
  // A red background with a blue band at its left edge: the 1.14 zoom around the centre crops the band away.
  const band=await sharp({create:{width:100,height:1080,channels:4,background:{r:20,g:40,b:230,alpha:1}}}).png().toBuffer();
  const background={bytes:await sharp({create:{width:1920,height:1080,channels:4,background:{r:220,g:30,b:30,alpha:1}}}).composite([{input:band,left:0,top:0}]).png().toBuffer()};
  const pan={enabled:true,rangeDesktop:.055,rangeMobile:.72,recenterMs:6000,zoom:1.14};
  const plain=await renderSceneStill({composition:defaultCompositionSettings(),background,table:null,dealer:null},{sharp});
  const zoomed=await renderSceneStill({composition:defaultCompositionSettings(),background,table:null,dealer:null,backgroundPan:pan},{sharp});
  assert.ok((await pixel(plain.bytes,50,540))[2]>180,'the band without pan');
  assert.ok((await pixel(zoomed.bytes,50,540))[0]>180,'cropped by the zoom');
  assert.ok((await pixel(zoomed.bytes,960,540))[0]>180,'the centre stays the centre');
  const off=await renderSceneStill({composition:defaultCompositionSettings(),background,table:null,dealer:null,backgroundPan:null},{sharp});
  assert.ok(off.bytes.equals(plain.bytes),'no pan, the same bytes as before');
});
test('labels stay within the material limit and count only this environment',()=>{
  const project={layerAssets:[{role:'illustration',label:'Studion · miljöbild v4'},{role:'illustration',label:'Studion 2 · miljöbild v9'},{role:'background',label:'Studion · miljöbild v7'}]};
  // Pictures saved as " · miljöbild v<n>" keep their labels and count toward the next Lobbybild number.
  assert.equal(illustrationLabel('Studion',project),'Studion · lobbybild v5');
  assert.equal(illustrationLabel('Studion',{layerAssets:[...project.layerAssets,{role:'illustration',label:'Studion · lobbybild v6'}]}),'Studion · lobbybild v7');
  assert.equal(illustrationLabel('Ny <miljö>',{}),'Ny miljö · lobbybild v1');
  const long='x'.repeat(80),label=illustrationLabel(long,{});
  assert.ok(label.length<=80);assert.match(label,/ · lobbybild v1$/);
  assert.equal(illustrationLabel(long,{layerAssets:[{role:'illustration',label}]}).endsWith('v2'),true);
  assert.equal(illustrationLabel(long,{layerAssets:[{role:'illustration',label:label.replace('lobbybild','miljöbild')}]}).endsWith('lobbybild v2'),true);
});

test('the exported still draws a detail behind the dealer like the game: under her body, over the table below her contact row',async()=>{
  const composition={...defaultCompositionSettings(),dealerSplit:{y:.3925}};
  composition.desktop={...composition.desktop,table:{width:.6,x:0,y:.35}};
  const shoe={kind:'sko',assetId:'11111111-1111-4111-8111-111111111111',x:.68,y:.3,width:.44};
  // The dealer's actor plane: opaque white above her contact row (424 of 1080), nothing below it.
  const data=Buffer.alloc(1920*1080*4);for(let row=0;row<424;row++)data.fill(255,row*1920*4,(row+1)*1920*4);
  const dealer={data,info:{width:1920,height:1080,channels:4}};
  const input={background:{bytes:await solid(1920,1080,{r:255,g:0,b:0,alpha:1})},table:{bytes:await solid(400,200,{r:0,g:0,b:255,alpha:1})},dealer,
    details:{sko:{bytes:await solid(960,550,{r:0,g:255,b:0,alpha:1})}}};
  const at=async(details,x,y)=>pixel((await renderSceneStill({composition:{...composition,details},...input},{sharp})).bytes,x,y);
  // (1100, 350) lies in the shoe above her contact row, (1100, 450) in the shoe below it on the table.
  const [over,under]=[await at([{...shoe,behind:true}],1100,350),await at([{...shoe,behind:true}],1100,450)];
  assert.ok(over.every(value=>value>220),'her body covers the shoe: '+over);
  assert.ok(under[1]>200&&under[2]<60,'the shoe stands on the table below the rail: '+under);
  const front=await at([shoe],1100,350);
  assert.ok(front[1]>200&&front[0]<60,'a shoe in front (saved before v57) still covers her: '+front);
});
