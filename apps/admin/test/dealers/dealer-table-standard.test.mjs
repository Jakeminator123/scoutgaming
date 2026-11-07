import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../fixtures/dealer-forge-fixture.mjs';
import {addDealer,createSeedProject,defaultPresentationLane,validateProject} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {defaultCompositionSettings} from '../../../../packages/presentation/contracts/composition-settings.mjs';
import {NORDIC_J3_MANIFEST,STANDARD_J3_MANIFEST,T2_V2_MANIFEST,tableAssetFor} from '../fixtures/table-standard-manifests.mjs';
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
  assert.equal(read.standard.status,'table-missing');assert.equal(read.standard.table.label,'Djupt olivbord J3 med bricka · oliv läder, valnöt, marker (2048×928)');
  assert.equal(read.prefill,null);assert.equal(read.reset,null);assert.equal(read.prefillReason,'table-missing');
  unchanged(f,before);
});
test('an uploaded standard without a manifest placement for the bank is not prefilled',async()=>{
  const f=setup({manifest:{...STANDARD_J3_MANIFEST,placements:undefined}});
  const read=await f.service.studio.tableStandard('jakob-3',{compositionId:'jakob-3-standard'});
  assert.equal(read.standard.status,'placement-missing');assert.equal(read.prefill,null);
  // A manifest under a dealer of another bank is not the bank's evidence.
  const g=setup({owner:'dragan'});
  assert.equal((await g.service.studio.tableStandard('jakob-3',{compositionId:'jakob-3-standard'})).standard.status,'placement-missing');
});
test('bord-3d-v2 in view uses its own measured placement; a dealer of a bank without standard gets none',async()=>{
  const f=setup({manifest:T2_V2_MANIFEST});
  const read=await f.service.studio.tableStandard('jakob-3',{compositionId:'jakob-3-standard',tableId:T2_ID});
  assert.equal(read.standard.table.alternative,true);assert.deepEqual(read.reset.composition.desktop.table,{width:1,x:0,y:0});
  assert.deepEqual(read.reset.composition.dealerSplit,{y:.381},'its own contact row comes with it');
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
  assert.equal(read.standard.table.alternative,true);assert.equal(read.bankStandard.tableId,OLIVE_ID);
  assert.deepEqual(read.prefill.layers.table,{enabled:true,default:OLIVE_ID,allowed:[OLIVE_ID]});
  assert.deepEqual(read.prefill.composition.desktop.table,{width:.94,x:0,y:.3276});
  assert.deepEqual(read.reset.composition.desktop.table,{width:1,x:0,y:0},'Återställ till standarden sets the table in view');
  unchanged(f,before);
});
test('an environment with the deep Nordic table as default is ready with its own manifest and keeps its table graphic',async()=>{
  const f=setup({extra:[NORDIC_J3_MANIFEST],lane:row=>{row.layers.table={enabled:true,default:NORDIC_ID,allowed:[NORDIC_ID]};}}),before=structuredClone(f.documents.get('project'));
  const bank=await f.service.studio.tableStandard('jakob-3',{compositionId:'jakob-3-standard'});
  assert.equal(bank.standard.tableId,OLIVE_ID);assert.equal(bank.prefillReason,'has-default');assert.equal(bank.resetReason,'other-table');
  const read=await f.service.studio.tableStandard('jakob-3',{compositionId:'jakob-3-standard',tableId:NORDIC_ID});
  assert.equal(read.standard.status,'ready');assert.equal(read.standard.table.alternative,true);assert.equal(read.standard.placement.method,'uppmätt');
  assert.deepEqual(read.reset.layers.table,{enabled:true,default:NORDIC_ID,allowed:[NORDIC_ID]});
  assert.deepEqual(read.reset.composition.desktop.table,{width:.94,x:0,y:.3276});assert.deepEqual(read.reset.composition.blackjackTables.map(row=>row.tableId),[NORDIC_ID]);
  unchanged(f,before);
});
