import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../fixtures/dealer-forge-fixture.mjs';
import {addDealer,createSeedProject,defaultPresentationLane,validateProject} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {defaultCompositionSettings} from '../../../../packages/presentation/contracts/composition-settings.mjs';
import {J3_PLACEMENT,NORDIC_J3_MANIFEST,STANDARD_J3_MANIFEST,T2_V2_MANIFEST,tableAssetFor} from '../fixtures/table-standard-manifests.mjs';
import {STANDARD_FILM_BANK_ID} from '../../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import {studioCopyProfile} from '../../../../test/fixtures/native-room-game-material.mjs';
import {fixtureDatabaseUrl} from '../../../../test/fixtures/database-url.mjs';
import {createDealerForgeApi} from '../../lib/dealers/dealer-forge-api.mjs';
import {normalizeNativeStudioRequest} from '../../lib/studio-native-request.mjs';
import {assertNativeStudioRequest,nativeStudioAdminConfiguration} from '../../lib/studio-native-runtime.mjs';

// GET /api/forge/<dealer>/studio/table-standard: the server reads the bank's Standardbord and the
// environment as it would be prefilled; nothing is written (Admin applies it to its own draft).
const T2_ID='11111111-1111-4111-8111-111111111111',OLIVE_ID='22222222-2222-4222-8222-222222222222',NORDIC_ID='33333333-3333-4333-8333-333333333333';
const MATERIAL_ID='44444444-4444-4444-8444-444444444444';
function setup({assets=[tableAssetFor(T2_V2_MANIFEST,T2_ID,'Bord 3D v2'),tableAssetFor(STANDARD_J3_MANIFEST,OLIVE_ID,'Djupt olivbord J3'),tableAssetFor(NORDIC_J3_MANIFEST,NORDIC_ID,'Djupt nordiskt bord J3')],
  lane=()=>{},owner='robot',manifest=STANDARD_J3_MANIFEST,extra=[]}={}) {
  let value=addDealer(addDealer(addDealer(addDealer(createSeedProject(),'paow','Paow'),'dragan','Dragan'),'robot','Orbit'),'jakob-3','Jakob 3');
  const row=defaultPresentationLane('jakob-3');row.id='jakob-3-standard';row.label='Jakob 3 standard';lane(row);
  value=validateProject({...value,layerAssets:assets,lanes:[row]});
  const f=fixture({project:value});
  // The measured table graphic was uploaded under another dealer of the same bank (Orbit's Dealer Studio).
  const material=(row,index)=>{const id=MATERIAL_ID.slice(0,-1)+index;return {kind:'studio-material',id,role:'table',label:row.assetVersion,
    pathname:`croupier/media/dealers/${owner}/source/studio-material/${id}/${row.sha256}.${row.contentType==='image/webp'?'webp':'png'}`,sha256:row.sha256,size:row.size,
    contentType:row.contentType,width:row.width,height:row.height,createdAt:1,requestHash:'c'.repeat(64),manifest:row};};
  const rows=[...(manifest?[manifest]:[]),...extra];
  if(rows.length)f.store.profiles.set(owner,{dealerId:owner,revision:1,profile:{studioMaterials:rows.map(material)}});
  return f;
}
const unchanged=(f,before)=>{assert.equal(f.projectSaves.length,0);assert.deepEqual(f.documents.get('project'),before);};

test('a new environment for a dealer of the standard bank is prefilled from the standard table\'s manifest',async()=>{
  const f=setup(),before=structuredClone(f.documents.get('project'));
  const read=await f.service.studio.tableStandard('jakob-3',{compositionId:'jakob-3-standard'});
  assert.equal(read.standard.status,'ready');assert.equal(read.standard.tableId,OLIVE_ID);assert.equal(read.standard.filmBankLabel,'Standard');
  assert.equal(read.standard.detail,'Uppmätt placering för filmbanken Standard (2026-11-06).');
  assert.deepEqual(read.prefill.composition.desktop.table,{width:.94,x:0,y:.3276});assert.deepEqual(read.prefill.composition.mobile.table,{width:3.35,x:0,y:.21});
  assert.deepEqual(read.prefill.composition.blackjackTables.map(row=>row.tableId),[OLIVE_ID]);
  assert.deepEqual(read.prefill.layers.table,{enabled:true,default:OLIVE_ID,allowed:[OLIVE_ID]},'the standard table graphic is chosen');
  assert.deepEqual(read.prefill.composition.dealerSplit,{y:.3925},'the placement\'s contact row comes with it');
  assert.equal(read.inUse,false);assert.ok(read.reset);assert.deepEqual(read.bankStandard,read.standard);
  unchanged(f,before);
});
test('an environment with its own placement is left alone; Återställ till standarden is still offered',async()=>{
  const own={...defaultCompositionSettings(),desktop:{...defaultCompositionSettings().desktop,table:{width:1.1,x:0,y:.05}}};
  const f=setup({lane:row=>{row.composition=own;}}),before=structuredClone(f.documents.get('project'));
  const read=await f.service.studio.tableStandard('jakob-3',{compositionId:'jakob-3-standard'});
  assert.equal(read.prefill,null);assert.equal(read.prefillReason,'own-placement');
  assert.deepEqual(read.reset.composition.desktop.table,{width:.94,x:0,y:.3276});
  unchanged(f,before);
});
test('without the standard table graphic nothing is prefilled and the row names the missing table',async()=>{
  const f=setup({assets:[tableAssetFor(T2_V2_MANIFEST,T2_ID,'Bord 3D v2')]}),before=structuredClone(f.documents.get('project'));
  const read=await f.service.studio.tableStandard('jakob-3',{compositionId:'jakob-3-standard'});
  assert.equal(read.standard.status,'table-missing');assert.equal(read.standard.table.label,'Djupt olivbord J3 med tryck · oliv läder, valnöt, ben (2048×928)');
  assert.equal(read.prefill,null);assert.equal(read.reset,null);assert.equal(read.prefillReason,'table-missing');
  unchanged(f,before);
});
test('an uploaded standard without a manifest placement for the bank is not prefilled',async()=>{
  const f=setup({manifest:{...STANDARD_J3_MANIFEST,placements:undefined}});
  const read=await f.service.studio.tableStandard('jakob-3',{compositionId:'jakob-3-standard'});
  assert.equal(read.standard.status,'placement-missing');assert.equal(read.prefill,null);
  // The placement is per bank in the manifest, so a manifest under a dealer of another bank (Dragan) counts for the bank it names.
  const g=setup({owner:'dragan'});
  assert.equal((await g.service.studio.tableStandard('jakob-3',{compositionId:'jakob-3-standard'})).standard.status,'ready');
});
test('bord-3d-v2 in view is no standard of its own, even with a measured manifest; a dealer of a bank without standard gets none',async()=>{
  const f=setup({extra:[T2_V2_MANIFEST]});
  const read=await f.service.studio.tableStandard('jakob-3',{compositionId:'jakob-3-standard',tableId:T2_ID});
  assert.equal(read.standard.tableId,OLIVE_ID);assert.deepEqual(read.standard,read.bankStandard,'one standard table: bord A');
  assert.equal(read.reset,null);assert.equal(read.resetReason,'other-table');
  const g=setup();
  assert.equal((await g.service.studio.tableStandard('dragan',{})).standard,null);
  await assert.rejects(g.service.studio.tableStandard('jakob-3',{compositionId:'saknas'}),{code:'forge_version_missing'});
  await assert.rejects(g.service.studio.tableStandard('jakob-3',{compositionId:'Jakob 3 standard'}),{code:'forge_invalid_version'});
});
test('the read is a GET on path segments that both native request guards admit; no write and no query string',async()=>{
  const environment={CROUPIER_PUBLIC_ORIGIN:'https://public.example.invalid',CROUPIER_STUDIO_ENVIRONMENT_ID:'fixture',CROUPIER_STUDIO_WORKSPACE_ID:'croupier',
    CROUPIER_GAME_DATABASE_URL:fixtureDatabaseUrl('postgres://fixture.neon.tech/fixture?sslmode=require','fixture')};
  const config=nativeStudioAdminConfiguration(environment),scope={environment:'fixture',workspaceId:'croupier'},calls=[];
  const service={studio:{tableStandard:async(id,options)=>{calls.push([id,options]);return {standard:null};}}};
  const api=createDealerForgeApi({config,authorize:async()=>({user:'fixture',role:'admin',scope})},{service});
  const base='https://public.example.invalid/admin-app/api/forge/jakob-3/studio/table-standard';
  for(const path of [base,base+'/jakob-3-standard',base+'/jakob-3-standard/'+T2_ID]){
    const request=new Request(path);
    assert.doesNotThrow(()=>assertNativeStudioRequest(request,config));assert.equal(normalizeNativeStudioRequest(request,config).url,path);
    assert.equal((await api.handle(request)).status,200,path);
  }
  assert.deepEqual(calls,[['jakob-3',{compositionId:null,tableId:null}],['jakob-3',{compositionId:'jakob-3-standard',tableId:null}],['jakob-3',{compositionId:'jakob-3-standard',tableId:T2_ID}]]);
  assert.throws(()=>assertNativeStudioRequest(new Request(base+'?composition=jakob-3-standard'),config));
  assert.equal((await api.handle(new Request(base,{method:'POST',headers:{origin:'https://public.example.invalid','sec-fetch-site':'same-origin'}}))).status>=400,true,'no write route');
  assert.equal(calls.length,3);
});

test('with bord-3d-v2 in view the prefill still takes the bank\'s standard table graphic',async()=>{
  const f=setup({extra:[T2_V2_MANIFEST]}),before=structuredClone(f.documents.get('project'));
  const read=await f.service.studio.tableStandard('jakob-3',{compositionId:'jakob-3-standard',tableId:T2_ID});
  assert.equal(read.bankStandard.tableId,OLIVE_ID);
  assert.deepEqual(read.prefill.layers.table,{enabled:true,default:OLIVE_ID,allowed:[OLIVE_ID]});
  assert.deepEqual(read.prefill.composition.desktop.table,{width:.94,x:0,y:.3276});
  unchanged(f,before);
});
test('an environment with the deep Nordic table as default is outside the standard, even with its own manifest',async()=>{
  const f=setup({extra:[NORDIC_J3_MANIFEST],lane:row=>{row.layers.table={enabled:true,default:NORDIC_ID,allowed:[NORDIC_ID]};}}),before=structuredClone(f.documents.get('project'));
  for(const tableId of [null,NORDIC_ID]){
    const read=await f.service.studio.tableStandard('jakob-3',{compositionId:'jakob-3-standard',tableId});
    assert.equal(read.standard.tableId,OLIVE_ID);assert.equal(read.prefillReason,'has-default');assert.equal(read.resetReason,'other-table');assert.equal(read.reset,null);
  }
  unchanged(f,before);
});
test('the table in view gets its own placement from a manifest of its bytes, for the table picker on the scene page (Jakob 2026-11-08)',async()=>{
  const f=setup({extra:[NORDIC_J3_MANIFEST]}),before=structuredClone(f.documents.get('project'));
  const read=await f.service.studio.tableStandard('jakob-3',{compositionId:'jakob-3-standard',tableId:NORDIC_ID});
  assert.deepEqual([read.table.status,read.table.tableId,read.table.sameMeasures],['ready',NORDIC_ID,true]);
  assert.deepEqual(read.table.placement,J3_PLACEMENT);
  assert.equal(read.standard.tableId,OLIVE_ID,'the standard stays bord A');
  assert.equal((await f.service.studio.tableStandard('jakob-3',{compositionId:'jakob-3-standard',tableId:T2_ID})).table.status,'placement-missing','no manifest of these bytes here');
  assert.equal((await f.service.studio.tableStandard('jakob-3',{compositionId:'jakob-3-standard'})).table,null,'without a table in view there is none');
  unchanged(f,before);
});

// Standard 2 (2026-11-07) has no dealer yet when its first /snabb chain starts: the bank's placement is read from bord A's
// manifests under any dealer (here Orbit, a PAOW dealer, as vera-v1 in production), and only a placement for that bank counts.
const S2_PLACEMENT={...J3_PLACEMENT,filmBank:STANDARD_FILM_BANK_ID,measuredAt:'2026-11-07'};
const S2_MANIFEST={...STANDARD_J3_MANIFEST,assetVersion:'bord-a-K1-9b5cd5453870-standard-2',placements:[S2_PLACEMENT]};
test('a Standard 2 placement uploaded under a PAOW dealer makes Standard 2 ready, and PAOW still reads its own placement',async()=>{
  const without=setup();
  assert.equal((await without.service.studio.bankTableStandard(STANDARD_FILM_BANK_ID)).status,'placement-missing','bord A alone has only PAOW\'s placement');
  const f=setup({extra:[S2_MANIFEST]}),before=structuredClone(f.documents.get('project'));
  const s2=await f.service.studio.bankTableStandard(STANDARD_FILM_BANK_ID);
  assert.deepEqual([s2.status,s2.filmBankLabel,s2.tableId,s2.placement.filmBank],['ready','Standard 2',OLIVE_ID,STANDARD_FILM_BANK_ID]);
  assert.equal(s2.detail,'Uppmätt placering för filmbanken Standard 2 (2026-11-07).');
  // PAOW: the newer manifest of the same bytes has no placement for PAOW, so the PAOW placement of the older one stays.
  const paow=(await f.service.studio.tableStandard('jakob-3',{compositionId:'jakob-3-standard'})).standard;
  assert.deepEqual([paow.status,paow.placement.filmBank,paow.placement.measuredAt,paow.detail],['ready','kevin-paow-c7138759','2026-11-06','Uppmätt placering för filmbanken Standard (2026-11-06).']);
  assert.deepEqual(await f.service.studio.bankTableStandard('kevin-paow-c7138759'),paow);
  assert.equal(await f.service.studio.bankTableStandard('kevin-dragan-f15b2af1'),null,'a bank without a standard table has none');
  unchanged(f,before);
});
test('a Standard 2 dealer (a copy of the bank) gets the Standard 2 placement in its environment',async()=>{
  const f=setup({extra:[S2_MANIFEST]});
  const value=structuredClone(f.documents.get('project').value),copy=studioCopyProfile('jakob-3',STANDARD_FILM_BANK_ID);
  value.dealers=value.dealers.map(row=>row.id==='jakob-3'?{...row,filmedProfile:copy}:row);
  f.documents.set('project',{...f.documents.get('project'),value:validateProject(value)});
  const read=await f.service.studio.tableStandard('jakob-3',{compositionId:'jakob-3-standard'});
  assert.deepEqual([read.standard.status,read.standard.filmBank,read.standard.placement.filmBank],['ready',STANDARD_FILM_BANK_ID,STANDARD_FILM_BANK_ID]);
  assert.deepEqual(read.prefill.composition.desktop.table,{width:.94,x:0,y:.3276});
});
