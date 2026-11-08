import test from 'node:test';
import assert from 'node:assert/strict';
import {INHERITED_FILM_BANK_ID,STANDARD_FILM_BANK_ID,filmBankLabel,registeredDetails,registeredFilmedProfileById,registeredTableStandard,validateTableStandard} from '../../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import {filmBankFor} from '../../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import {applyTableStandard,followsStandardMeasures,laneHasOwnPlacement,laneWithTableStandard,tablePlacementForTable,tableStandardFor,usesTableStandard} from '../../../../packages/presentation/contracts/table-standard.mjs';
import {defaultCompositionSettings,defaultBlackjackTableGeometry,validateCompositionSettings} from '../../../../packages/presentation/contracts/composition-settings.mjs';
import {addDealer,createSeedProject,defaultPresentationLane,validateProject} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {J3_PLACEMENT,NORDIC_J3_MANIFEST,STANDARD_J3_MANIFEST,
STANDARD_BANK,T2_PLACEMENT,T2_V2_MANIFEST,tableAssetFor} from '../fixtures/table-standard-manifests.mjs';

// Standardbord (Jakob 2026-11-05): the film bank names its table graphic by sha256; the image's V3 manifest
// says how it is placed for the bank; the environment gets that placement when it has none of its own.
// Jakob 2026-11-07: the standard bank has one standard table, bord A (the printed deep olive J3), and no alternatives:
// the deep Nordic table and bord-3d-v2 are tables outside the standard.
const T2_ID='11111111-1111-4111-8111-111111111111',OLIVE_ID='22222222-2222-4222-8222-222222222222',OTHER_ID='33333333-3333-4333-8333-333333333333';
const NORDIC_ID='44444444-4444-4444-8444-444444444444',OLIVE_LABEL='Djupt olivbord J3 med tryck · oliv läder, valnöt, ben (2048×928)';
const other={...tableAssetFor({...T2_V2_MANIFEST,sha256:'d'.repeat(64)},OTHER_ID,'Annan bordsgrafik')};
function project({assets=[tableAssetFor(T2_V2_MANIFEST,T2_ID,'Bord 3D v2'),tableAssetFor(STANDARD_J3_MANIFEST,OLIVE_ID,'Djupt olivbord J3'),
  tableAssetFor(NORDIC_J3_MANIFEST,NORDIC_ID,'Djupt nordiskt bord J3'),other],lane=()=>{}}={}) {
  const value=addDealer(createSeedProject(),'orbit','Orbit'),row=defaultPresentationLane('orbit');
  row.id='orbit-standard';row.label='Orbit standard';lane(row);
  return validateProject({...value,layerAssets:assets,lanes:[row]});
}
const ready=(value,options={})=>tableStandardFor({dealerId:'orbit',project:value,manifests:[T2_V2_MANIFEST,STANDARD_J3_MANIFEST,NORDIC_J3_MANIFEST],...options});

test('the standard bank names bord A by its bytes and nothing beside it; Dragan has none',()=>{
  const standard=registeredTableStandard(STANDARD_BANK);
  assert.deepEqual(standard,{tableSha256:'9b5cd545387065a3a13559eaf41d90aba30963a805b5bc1b48753b07dd0ac0c8',label:OLIVE_LABEL});
  assert.equal(standard.tableSha256,STANDARD_J3_MANIFEST.sha256);
  assert.equal(filmBankLabel(STANDARD_BANK),'Standard');
  assert.equal(registeredTableStandard('kevin-dragan-f15b2af1'),null);assert.equal(registeredTableStandard('okänd'),null);
  assert.ok(Object.isFrozen(standard));
});
test('Standard 2 (astrid2-v1) names the same bord A and shoe; it is the bank new dealers are made from, PAOW the inherited one',()=>{
  assert.notEqual(STANDARD_FILM_BANK_ID,STANDARD_BANK);assert.equal(INHERITED_FILM_BANK_ID,STANDARD_BANK);
  assert.deepEqual(registeredTableStandard(STANDARD_FILM_BANK_ID),registeredTableStandard(STANDARD_BANK),'bord A whatever the bank');
  assert.deepEqual(registeredDetails(STANDARD_FILM_BANK_ID),registeredDetails(STANDARD_BANK),'filmed on the same plate: the same shoe');
  assert.equal(filmBankLabel(STANDARD_FILM_BANK_ID),'Standard 2');
  const bank=registeredFilmedProfileById(STANDARD_FILM_BANK_ID),paow=registeredFilmedProfileById(STANDARD_BANK);
  assert.deepEqual([bank.positions,bank.card,bank.plane],[paow.positions,paow.card,paow.plane],'one landing template for dealers of both banks');
  // Bord A's manifest is measured for PAOW only: a Standard 2 dealer gets no placement until one is measured for the bank.
  assert.equal(STANDARD_J3_MANIFEST.placements.some(row=>row.filmBank===STANDARD_FILM_BANK_ID),false);
});

test('the table standard pointer is exact: one table, unknown keys (alternatives too) and bad hashes are refused',()=>{
  const value={tableSha256:'a'.repeat(64),label:'Bord'};
  assert.deepEqual(validateTableStandard(value),value);
  for(const broken of [{...value,placement:{}},{...value,tableSha256:'A'.repeat(64)},{...value,label:''},{...value,label:' Bord'},{...value,alternatives:[]},
    {...value,alternatives:[{tableSha256:'b'.repeat(64),label:'Alternativ'}]},null,[]])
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
  assert.deepEqual(ready(project({assets:[other]})),{filmBank:STANDARD_BANK,filmBankLabel:'Standard',table:{sha256:STANDARD_J3_MANIFEST.sha256,label:OLIVE_LABEL},status:'table-missing'});
  const value=project();
  assert.equal(tableStandardFor({dealerId:'orbit',project:value}).status,'placement-missing','no manifest');
  // A manifest that declares other bytes (here a different size) describes another file and is ignored.
  assert.equal(tableStandardFor({dealerId:'orbit',project:value,manifests:[{...STANDARD_J3_MANIFEST,size:STANDARD_J3_MANIFEST.size+1}]}).status,'placement-missing');
  assert.equal(tableStandardFor({dealerId:'orbit',project:value,manifests:[{...STANDARD_J3_MANIFEST,placements:undefined},{bad:true}]}).status,'placement-missing');
  const standard=ready(value);
  assert.equal(standard.status,'ready');assert.equal(standard.tableId,OLIVE_ID);assert.deepEqual(standard.placement,J3_PLACEMENT);
  assert.equal(standard.detail,'Uppmätt placering för filmbanken Standard (2026-11-06).');
  // Whatever table graphic is in view, even one with its own measured placement, the standard is bord A.
  for(const tableId of [T2_ID,NORDIC_ID,OTHER_ID])assert.deepEqual(ready(value,{tableId}),standard,tableId);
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
  // A table outside the standard measured with its own contact row (bord-3d-v2's placement).
  const t2={tableId:T2_ID,placement:T2_PLACEMENT};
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
  const prefill=laneWithTableStandard({project:value,compositionId:'orbit-standard',dealerId:'orbit',standard:t2});
  assert.equal(prefill.reason,null);assert.deepEqual(prefill.lane.layers.table,{enabled:true,default:OLIVE_ID,allowed:[OLIVE_ID]},
    'another table open in the preview never becomes the environment\'s table graphic: the standard does');
  for(const tableId of [T2_ID,NORDIC_ID])
    assert.equal(laneWithTableStandard({project:value,compositionId:'orbit-standard',dealerId:'orbit',standard:ready(value,{tableId}),mode:'reset',tableId}).reason,'other-table',
      'a table outside the standard has no standard to reset to');
  const chosen=project({lane:row=>{row.layers.table={enabled:true,default:OLIVE_ID,allowed:[OLIVE_ID]};}});
  assert.equal(laneWithTableStandard({project:chosen,compositionId:'orbit-standard',dealerId:'orbit',standard:ready(chosen)}).reason,'has-default',
    'an environment with a default table graphic is left to Återställ till standarden');
});

test('a table outside the standard has its own placement from a manifest of its bytes, and the standard\'s measures when they are the same (Jakob 2026-11-08)',()=>{
  const value=project(),manifests=[T2_V2_MANIFEST,STANDARD_J3_MANIFEST,NORDIC_J3_MANIFEST];
  const read=(tableId,options={})=>tablePlacementForTable({filmBank:STANDARD_BANK,project:value,manifests,tableId,...options});
  const nordic=read(NORDIC_ID);
  assert.deepEqual([nordic.status,nordic.tableId,nordic.sameMeasures],['ready',NORDIC_ID,true],'bord A recoloured: the same frame, contour and placement');
  assert.deepEqual(nordic.placement,J3_PLACEMENT);
  assert.ok(nordic.contour,'its own frame\'s contour, the J3 rail');
  const t2=read(T2_ID);
  assert.deepEqual([t2.status,t2.sameMeasures],['ready',false],'bord-3d-v2 is measured for the bank, with other measures');
  assert.deepEqual(read(OTHER_ID).status,'placement-missing','no manifest of these bytes');
  assert.deepEqual(read('55555555-5555-4555-8555-555555555555').status,'table-missing');
  const standard=read(OLIVE_ID);
  assert.deepEqual([standard.status,standard.tableId,standard.sameMeasures],['ready',OLIVE_ID,true],'the standard table answers as the standard');
  assert.equal(read(NORDIC_ID,{filmBank:STANDARD_FILM_BANK_ID}).status,'placement-missing','a placement counts only for its own bank');
  const shifted={...NORDIC_J3_MANIFEST,placements:[{...J3_PLACEMENT,desktop:{...J3_PLACEMENT.desktop,table:{...J3_PLACEMENT.desktop.table,y:.33}}}]};
  assert.equal(tablePlacementForTable({filmBank:STANDARD_BANK,project:value,manifests:[STANDARD_J3_MANIFEST,shifted],tableId:NORDIC_ID}).sameMeasures,false,'another place is not the standard\'s measures');
  const dated={...NORDIC_J3_MANIFEST,placements:[{...J3_PLACEMENT,measuredAt:'2026-11-08',note:'Natt: bord A omfärgat.'}]};
  assert.equal(tablePlacementForTable({filmBank:STANDARD_BANK,project:value,manifests:[STANDARD_J3_MANIFEST,dated],tableId:NORDIC_ID}).sameMeasures,true,'when and why it was measured is not a measure');
  assert.equal(tablePlacementForTable({filmBank:STANDARD_BANK,project:value,manifests:[NORDIC_J3_MANIFEST],tableId:NORDIC_ID}).sameMeasures,false,'without a measured standard nothing compares');
  // The own placement is a standard for the scene: the lane takes it, and it is recognized.
  const lane=laneWithTableStandard({project:value,compositionId:'orbit-standard',dealerId:'orbit',standard:nordic,mode:'reset',tableId:NORDIC_ID});
  assert.equal(lane.reason,null);
  assert.equal(lane.lane.layers.table.default,NORDIC_ID);
  assert.equal(usesTableStandard(lane.lane.composition,nordic),true);
});

test('one rule for the standard\'s measures: its own ready placement with sameMeasures, on a graphic of the standard\'s frame',()=>{
  const value=project(),manifests=[STANDARD_J3_MANIFEST,NORDIC_J3_MANIFEST,T2_V2_MANIFEST];
  const read=tableId=>tablePlacementForTable({filmBank:STANDARD_BANK,project:value,manifests,tableId});
  assert.equal(followsStandardMeasures(read(NORDIC_ID),NORDIC_ID,value.layerAssets),true);
  assert.equal(followsStandardMeasures(read(OLIVE_ID),OLIVE_ID,value.layerAssets),true,'bord A itself');
  assert.equal(followsStandardMeasures(read(NORDIC_ID),OLIVE_ID,value.layerAssets),false,'a placement for another table');
  assert.equal(followsStandardMeasures(read(T2_ID),T2_ID,value.layerAssets),false);
  const odd=value.layerAssets.map(row=>row.id===NORDIC_ID?{...row,width:2046}:row);
  assert.equal(followsStandardMeasures({...read(NORDIC_ID)},NORDIC_ID,odd),false,'the graphic itself must have the frame');
  // The bank's own standard answers sameMeasures only on the standard's frame.
  const squeezed=project({assets:value.layerAssets.map(row=>row.id===OLIVE_ID?{...row,height:900}:row)});
  const standard=tablePlacementForTable({filmBank:STANDARD_BANK,project:squeezed,manifests,tableId:OLIVE_ID});
  assert.equal(standard?.sameMeasures??false,false);
  assert.equal(followsStandardMeasures(standard,OLIVE_ID,squeezed.layerAssets),false);
  const once=tableStandardFor({dealerId:'orbit',project:value,manifests});
  assert.deepEqual(tablePlacementForTable({filmBank:STANDARD_BANK,project:value,manifests,tableId:NORDIC_ID,bankStandard:once}),read(NORDIC_ID),'a given bank standard is the same read');
});
