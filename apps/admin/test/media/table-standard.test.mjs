import test from 'node:test';
import assert from 'node:assert/strict';
import {filmBankLabel,registeredFilmedProfileById,registeredTableStandard,validateTableStandard} from '../../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import {filmBankFor} from '../../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import {applyTableStandard,laneHasOwnPlacement,laneWithTableStandard,tableStandardFor,usesTableStandard} from '../../../../packages/presentation/contracts/table-standard.mjs';
import {defaultCompositionSettings,defaultBlackjackTableGeometry,validateCompositionSettings} from '../../../../packages/presentation/contracts/composition-settings.mjs';
import {addDealer,createSeedProject,defaultPresentationLane,validateProject} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {J3_PLACEMENT,NORDIC_J3_MANIFEST,OLIVE_J3_MANIFEST,STANDARD_J3_MANIFEST,STANDARD_BANK,T2_PLACEMENT,T2_V2_MANIFEST,tableAssetFor} from '../fixtures/table-standard-manifests.mjs';

// Standardbord (Jakob 2026-11-05): the film bank names its table graphic by sha256; the image's V3 manifest
// says how it is placed for the bank; the environment gets that placement when it has none of its own.
// Jakob 2026-11-06: the standard bank's table is the deep wide olive table (J3); the deep Nordic table and bord-3d-v2 are alternatives.
const T2_ID='11111111-1111-4111-8111-111111111111',OLIVE_ID='22222222-2222-4222-8222-222222222222',OTHER_ID='33333333-3333-4333-8333-333333333333';
const NORDIC_ID='44444444-4444-4444-8444-444444444444',OLIVE_LABEL='Djupt olivbord J3 med bricka · oliv läder, valnöt, marker (2048×928)';
const other={...tableAssetFor({...T2_V2_MANIFEST,sha256:'d'.repeat(64)},OTHER_ID,'Annan bordsgrafik')};
function project({assets=[tableAssetFor(T2_V2_MANIFEST,T2_ID,'Bord 3D v2'),tableAssetFor(STANDARD_J3_MANIFEST,OLIVE_ID,'Djupt olivbord J3'),
  tableAssetFor(NORDIC_J3_MANIFEST,NORDIC_ID,'Djupt nordiskt bord J3'),other],lane=()=>{}}={}) {
  const value=addDealer(createSeedProject(),'orbit','Orbit'),row=defaultPresentationLane('orbit');
  row.id='orbit-standard';row.label='Orbit standard';lane(row);
  return validateProject({...value,layerAssets:assets,lanes:[row]});
}
const ready=(value,options={})=>tableStandardFor({dealerId:'orbit',project:value,manifests:[T2_V2_MANIFEST,STANDARD_J3_MANIFEST,NORDIC_J3_MANIFEST],...options});

test('the standard bank names the deep table with the tray by its bytes with bord A, the unprinted one, the deep Nordic table and bord-3d-v2 as alternatives; Dragan has none',()=>{
  const standard=registeredTableStandard(STANDARD_BANK);
  assert.equal(standard.tableSha256,STANDARD_J3_MANIFEST.sha256);assert.equal(standard.label,OLIVE_LABEL);
  assert.deepEqual(standard.alternatives,[{tableSha256:'dd38731ee53958f01f1ab7ddc480bb64a803815b505cadb8c7291fcaa052787a',label:'Djupt olivbord J3 med tryck · oliv läder, valnöt, ben (2048×928)'},{tableSha256:OLIVE_J3_MANIFEST.sha256,label:'Djupt olivbord J3 · oliv läder, valnöt, ben (2048×928)'},{tableSha256:NORDIC_J3_MANIFEST.sha256,label:'Djupt nordiskt bord J3 · sandbeige läder, salvia, ljus ek (2048×928)'},
    {tableSha256:T2_V2_MANIFEST.sha256,label:'bord-3d-v2 (valnöt och smaragd, 1920×1080)'}]);
  assert.equal(filmBankLabel(STANDARD_BANK),'Standard');
  assert.equal(registeredTableStandard('kevin-dragan-f15b2af1'),null);assert.equal(registeredTableStandard('okänd'),null);
  assert.ok(Object.isFrozen(standard)&&Object.isFrozen(standard.alternatives[0]));
});
test('the table standard pointer is exact: unknown keys, bad hashes, empty or repeated tables are refused',()=>{
  const value={tableSha256:'a'.repeat(64),label:'Bord'};
  assert.deepEqual(validateTableStandard(value),value);
  assert.deepEqual(validateTableStandard({...value,alternatives:[{tableSha256:'b'.repeat(64),label:'Alternativ'}]}).alternatives.length,1);
  for(const broken of [{...value,placement:{}},{...value,tableSha256:'A'.repeat(64)},{...value,label:''},{...value,label:' Bord'},{...value,alternatives:[]},
    {...value,alternatives:[{tableSha256:'a'.repeat(64),label:'Samma'}]},{...value,alternatives:[{tableSha256:'b'.repeat(64),label:'B',extra:1}]},null,[]])
    assert.throws(()=>validateTableStandard(broken),{code:'filmed_table_standard_invalid'});
});
test('a dealer\'s film bank: its code profile, the base of its studio copy, the standard bank without a profile, none for a broken profile',()=>{
  const value=addDealer(createSeedProject(),'orbit','Orbit');
  assert.equal(filmBankFor('dragan',{project:value}),'kevin-dragan-f15b2af1');
  assert.equal(filmBankFor('orbit',{project:value}),STANDARD_BANK,'a dealer without a profile inherits the standard bank\'s landings');
  const copy={schemaVersion:1,id:'studio-orbit-0123abcd',kind:'copy',base:'kevin-dragan-f15b2af1',takes:{}};
  const dragan=registeredFilmedProfileById('kevin-dragan-f15b2af1').takes[0].key;
  copy.takes[dragan]={sha256:'e'.repeat(64)};
  assert.equal(filmBankFor('orbit',{registeredDealers:[{id:'orbit',filmedProfile:copy}]}),'kevin-dragan-f15b2af1');
  assert.equal(filmBankFor('orbit',{registeredDealers:[{id:'orbit',filmedProfile:{...copy,kind:'copy',base:'okänd'}}]}),null);
  assert.equal(filmBankFor('',{project:value}),null);
});
test('a newer manifest of the same bytes corrects the placement: the last one wins',()=>{
  const value=project(),older=structuredClone(STANDARD_J3_MANIFEST);delete older.placements[0].dealerSplit;
  const read=manifests=>tableStandardFor({dealerId:'orbit',project:value,manifests}).placement.dealerSplit;
  assert.deepEqual(read([older,STANDARD_J3_MANIFEST]),{y:.3925});assert.equal(read([STANDARD_J3_MANIFEST,older]),undefined);
});

test('the standard is found by sha256 in the library and by a manifest of exactly those bytes',()=>{
  assert.deepEqual(ready(project({assets:[other]})),{filmBank:STANDARD_BANK,filmBankLabel:'Standard',table:{sha256:STANDARD_J3_MANIFEST.sha256,label:OLIVE_LABEL,alternative:false},status:'table-missing'});
  const value=project();
  assert.equal(tableStandardFor({dealerId:'orbit',project:value}).status,'placement-missing','no manifest');
  // A manifest that declares other bytes (here a different size) describes another file and is ignored.
  assert.equal(tableStandardFor({dealerId:'orbit',project:value,manifests:[{...STANDARD_J3_MANIFEST,size:STANDARD_J3_MANIFEST.size+1}]}).status,'placement-missing');
  assert.equal(tableStandardFor({dealerId:'orbit',project:value,manifests:[{...STANDARD_J3_MANIFEST,placements:undefined},{bad:true}]}).status,'placement-missing');
  const standard=ready(value);
  assert.equal(standard.status,'ready');assert.equal(standard.tableId,OLIVE_ID);assert.deepEqual(standard.placement,J3_PLACEMENT);
  assert.equal(standard.detail,'Uppmätt placering för filmbanken Standard (2026-11-06).');
  // An alternative in view uses its own measured placement; another table graphic falls back to the standard.
  const t2=ready(value,{tableId:T2_ID});
  assert.equal(t2.table.alternative,true);assert.deepEqual(t2.placement,T2_PLACEMENT);
  const nordic=ready(value,{tableId:NORDIC_ID});
  assert.equal(nordic.status,'ready');assert.equal(nordic.tableId,NORDIC_ID);assert.equal(nordic.table.alternative,true);assert.deepEqual(nordic.placement,J3_PLACEMENT);
  assert.equal(ready(value,{tableId:OTHER_ID}).tableId,OLIVE_ID);
  assert.equal(tableStandardFor({dealerId:'dragan',project:value,manifests:[STANDARD_J3_MANIFEST]}),null,'a bank without standard has none');
});
test('the standard sets both layouts\' planes and its own row; other rows, the background, game UI and dealerSplit stay',()=>{
  const value=project(),standard=ready(value),before=defaultCompositionSettings();
  before.desktop.background={scale:1.2,x:.1,y:0};before.desktop.gameUi={actions:null,chat:{x:1,y:0,width:.28,height:.45}};
  before.blackjackTables=[defaultBlackjackTableGeometry(T2_ID),defaultBlackjackTableGeometry(OLIVE_ID)];
  const after=applyTableStandard(before,standard);
  assert.deepEqual(after.desktop.table,{width:.94,x:0,y:.3276});assert.deepEqual(after.mobile.table,{width:3.35,x:0,y:.21});
  assert.deepEqual(after.desktop.dealer,{scale:1.1,x:0,y:.105256});assert.deepEqual(after.mobile.dealer,{scale:1,x:0,y:0});assert.deepEqual(after.desktop.background,before.desktop.background);
  assert.deepEqual(after.desktop.gameUi,before.desktop.gameUi);
  assert.deepEqual(after.blackjackTables.map(row=>row.tableId),[T2_ID,OLIVE_ID]);
  assert.deepEqual(after.blackjackTables[0],before.blackjackTables[0],'another table graphic\'s row stays');
  assert.deepEqual(after.blackjackTables[1].desktop,J3_PLACEMENT.geometry.desktop);assert.deepEqual(after.blackjackTables[1].mobile,J3_PLACEMENT.geometry.mobile);
  // The contact row belongs to the table: taken with the standard, removed with a placement that has none, and it
  // makes no difference to whether an environment counts as using the standard.
  const t2=ready(value,{tableId:T2_ID});
  assert.equal(Object.hasOwn(applyTableStandard(before,t2),'dealerSplit'),false,'left alone unless asked for');
  assert.deepEqual(applyTableStandard(before,standard,{dealerSplit:true}).dealerSplit,{y:.3925});
  assert.deepEqual(applyTableStandard(before,t2,{dealerSplit:true}).dealerSplit,{y:.381});
  const without={...standard,placement:{...standard.placement}};delete without.placement.dealerSplit;
  assert.equal(Object.hasOwn(applyTableStandard({...before,dealerSplit:{y:.381}},without,{dealerSplit:true}),'dealerSplit'),false,'another table\'s row does not stay');
  assert.equal(usesTableStandard({...after,dealerSplit:{y:.3925}},standard),true);
  assert.deepEqual(applyTableStandard(before,t2).blackjackTables[0].desktop.autoScale.adjust,{chips:{dx:0,dy:-.021123,scale:1}});
  assert.equal(usesTableStandard(after,standard),true);assert.equal(usesTableStandard(before,standard),false);
  assert.doesNotThrow(()=>validateCompositionSettings(after,{tableIds:[OLIVE_ID,T2_ID]}));
});
test('a new environment of the bank is prefilled: placement, row and the standard table graphic as default',()=>{
  const value=project(),standard=ready(value);
  assert.equal(laneHasOwnPlacement(value.lanes[0]),false);
  const result=laneWithTableStandard({project:value,compositionId:'orbit-standard',dealerId:'orbit',standard});
  assert.equal(result.reason,null);assert.equal(result.changed,true);
  assert.deepEqual(result.lane.layers.table,{enabled:true,default:OLIVE_ID,allowed:[OLIVE_ID]});
  assert.deepEqual(result.lane.composition.blackjackTables.map(row=>row.tableId),[OLIVE_ID]);
  assert.deepEqual(result.lane.composition.desktop.table,{width:.94,x:0,y:.3276});assert.deepEqual(result.lane.composition.mobile.table,{width:3.35,x:0,y:.21});
  assert.doesNotThrow(()=>validateProject({...value,lanes:[result.lane]}));
  // Applying again changes nothing.
  const again=laneWithTableStandard({project:{...value,lanes:[result.lane]},compositionId:'orbit-standard',dealerId:'orbit',standard,mode:'reset'});
  assert.equal(again.reason,null);assert.equal(again.changed,false);
});
test('an environment with its own placement, another table or no measured standard is not prefilled',()=>{
  const own=project({lane:row=>{row.composition={...defaultCompositionSettings(),desktop:{...defaultCompositionSettings().desktop,table:{width:1.1,x:0,y:.05}}};}});
  const standard=ready(own);
  assert.equal(laneWithTableStandard({project:own,compositionId:'orbit-standard',dealerId:'orbit',standard}).reason,'own-placement');
  const reset=laneWithTableStandard({project:own,compositionId:'orbit-standard',dealerId:'orbit',standard,mode:'reset'});
  assert.equal(reset.reason,null);assert.deepEqual(reset.lane.composition.desktop.table,{width:.94,x:0,y:.3276},'Återställ till standarden sets it');
  const rows=project({lane:row=>{row.layers.table={enabled:true,default:T2_ID,allowed:[T2_ID]};row.composition={...defaultCompositionSettings(),blackjackTables:[defaultBlackjackTableGeometry(T2_ID)]};}});
  assert.equal(laneWithTableStandard({project:rows,compositionId:'orbit-standard',dealerId:'orbit',standard:ready(rows)}).reason,'has-default');
  const foreign=project({lane:row=>{row.layers.table={enabled:true,default:OTHER_ID,allowed:[OTHER_ID]};}});
  assert.equal(laneWithTableStandard({project:foreign,compositionId:'orbit-standard',dealerId:'orbit',standard:ready(foreign)}).reason,'has-default');
  assert.equal(laneWithTableStandard({project:foreign,compositionId:'orbit-standard',dealerId:'orbit',standard:ready(foreign),mode:'reset'}).reason,'other-table');
  const missing=project({assets:[other]});
  const none=laneWithTableStandard({project:missing,compositionId:'orbit-standard',dealerId:'orbit',standard:ready(missing)});
  assert.equal(none.reason,'table-missing');assert.equal(none.changed,false);assert.deepEqual(none.lane,missing.lanes[0]);
  const unmeasured=project();
  assert.equal(laneWithTableStandard({project:unmeasured,compositionId:'orbit-standard',dealerId:'orbit',standard:tableStandardFor({dealerId:'orbit',project:unmeasured})}).reason,'placement-missing');
  const proposal=structuredClone(STANDARD_J3_MANIFEST);proposal.placements[0].method='förslag';
  assert.equal(laneWithTableStandard({project:unmeasured,compositionId:'orbit-standard',dealerId:'orbit',standard:tableStandardFor({dealerId:'orbit',project:unmeasured,manifests:[proposal]})}).reason,'proposal');
  assert.equal(laneWithTableStandard({project:unmeasured,compositionId:'orbit-standard',dealerId:'paow',standard:ready(unmeasured)}).reason,'dealer-not-allowed');
  assert.equal(laneWithTableStandard({project:unmeasured,compositionId:'saknas',dealerId:'orbit',standard:ready(unmeasured)}).reason,'lane-missing');
});

test('the standard keeps its row in place, so an environment that has it is recognized whatever the row order',()=>{
  const value=project(),standard=ready(value),base=defaultCompositionSettings();
  base.blackjackTables=[defaultBlackjackTableGeometry(OLIVE_ID),defaultBlackjackTableGeometry(T2_ID)];
  const applied=applyTableStandard(base,standard,{dealerSplit:true});
  assert.deepEqual(applied.blackjackTables.map(row=>row.tableId),[OLIVE_ID,T2_ID],'the row keeps its place');
  assert.equal(usesTableStandard(applied,standard),true);
  const reordered={...applied,blackjackTables:[...applied.blackjackTables].reverse()};
  assert.equal(usesTableStandard(reordered,standard),true,'row order carries no meaning');
  const used=project({lane:row=>{row.layers.table={enabled:true,default:OLIVE_ID,allowed:[OLIVE_ID,T2_ID]};row.composition=reordered;}});
  const reset=laneWithTableStandard({project:used,compositionId:'orbit-standard',dealerId:'orbit',standard:ready(used),mode:'reset'});
  assert.equal(reset.reason,null);assert.equal(reset.changed,false,'nothing to reset, so Återställ till standarden is not offered');
});
test('prefill takes only the bank\'s standard table graphic, and only in an environment without a default',()=>{
  const value=project(),t2=ready(value,{tableId:T2_ID});
  assert.equal(laneWithTableStandard({project:value,compositionId:'orbit-standard',dealerId:'orbit',standard:t2}).reason,'alternative',
    'an alternative open in the preview never becomes the environment\'s table graphic by itself');
  const nordic=ready(value,{tableId:NORDIC_ID});
  assert.equal(laneWithTableStandard({project:value,compositionId:'orbit-standard',dealerId:'orbit',standard:nordic}).reason,'alternative');
  const nordicReset=laneWithTableStandard({project:value,compositionId:'orbit-standard',dealerId:'orbit',standard:nordic,mode:'reset',tableId:NORDIC_ID});
  assert.equal(nordicReset.reason,null);assert.deepEqual(nordicReset.lane.composition.blackjackTables.map(row=>row.tableId),[NORDIC_ID]);
  const asked=laneWithTableStandard({project:value,compositionId:'orbit-standard',dealerId:'orbit',standard:t2,mode:'reset',tableId:T2_ID});
  assert.equal(asked.reason,null);assert.deepEqual(asked.lane.composition.desktop.table,{width:1,x:0,y:0},'Återställ till standarden sets the alternative in view on request');
  const chosen=project({lane:row=>{row.layers.table={enabled:true,default:OLIVE_ID,allowed:[OLIVE_ID]};}});
  assert.equal(laneWithTableStandard({project:chosen,compositionId:'orbit-standard',dealerId:'orbit',standard:ready(chosen)}).reason,'has-default',
    'an environment with a default table graphic is left to Återställ till standarden');
});
