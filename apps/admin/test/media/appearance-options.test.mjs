import test from 'node:test';
import assert from 'node:assert/strict';
import {backgroundFollowsStandard,placementKey,tableFollowsStandard,withCompanyAppearance} from '../../../../packages/presentation/contracts/appearance-options.mjs';
import {laneWithTableStandard,tableStandardFor} from '../../../../packages/presentation/contracts/table-standard.mjs';
import {laneMaterialIds,validatePresentationLane} from '../../../../packages/presentation/contracts/presentation-layers.mjs';
import {addDealer,createSeedProject,defaultPresentationLane,validateProject} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {NORDIC_J3_MANIFEST,STANDARD_J3_MANIFEST,tableAssetFor} from '../fixtures/table-standard-manifests.mjs';

// Utseende (Jakob 2026-11-07): a spelbord offers the company's standard backgrounds and tables; the publication carries them.
const OLIVE='22222222-2222-4222-8222-222222222222',NORDIC='44444444-4444-4444-8444-444444444444';
const HALL='55555555-5555-4555-8555-555555555555',TERRACE='66666666-6666-4666-8666-666666666666',SMALL='77777777-7777-4777-8777-777777777777';
const PANORAMA='88888888-8888-4888-8888-888888888888',FRAME='99999999-9999-4999-8999-999999999999';
const background=(id,label,width=1920,height=1080)=>({schemaVersion:1,id,role:'background',label,sha256:id.replaceAll('-','').padEnd(64,'a').slice(0,64),size:1000,
  contentType:'image/webp',pathname:`croupier/media/backgrounds/${id}/${id.replaceAll('-','').padEnd(64,'a').slice(0,64)}.webp`,width,height});
const manifests=[STANDARD_J3_MANIFEST,NORDIC_J3_MANIFEST];

function project() {
  const assets=[tableAssetFor(STANDARD_J3_MANIFEST,OLIVE,'Olivbordet'),tableAssetFor(NORDIC_J3_MANIFEST,NORDIC,'Nordiska bordet'),
    background(HALL,'Hall'),background(TERRACE,'Terrass'),background(SMALL,'Liten',1280,720),background(PANORAMA,'Vegas panorama',3840,1080),background(FRAME,'Ram',1920,1440)];
  let value=validateProject({...addDealer(createSeedProject(),'orbit','Orbit'),layerAssets:assets,lanes:[]});
  const scene=(id,backgroundId,tableId)=>{
    const lane=defaultPresentationLane('orbit');lane.id=id;lane.label=id;
    lane.layers.background={...lane.layers.background,enabled:true,mode:'image',default:backgroundId,allowed:[backgroundId]};
    value={...value,lanes:[...value.lanes,lane]};
    // The standard table is bord A (OLIVE here); the Nordic table, of the same size, is placed on the standard's planes
    // with the same measured row, as an option of the same geometry.
    const standard={...tableStandardFor({dealerId:'orbit',project:value,manifests}),tableId};
    const next=laneWithTableStandard({project:value,compositionId:id,dealerId:'orbit',standard,mode:'reset',tableId});
    assert.equal(next.reason,null);
    value={...value,lanes:value.lanes.map(row=>row.id===id?next.lane:row)};
  };
  scene('salong',HALL,OLIVE);scene('terrass',TERRACE,NORDIC);scene('liten',SMALL,OLIVE);scene('panorama',PANORAMA,OLIVE);scene('ram',FRAME,OLIVE);
  return validateProject(value);
}

// One rule for the background (scene-standard.mjs backgroundFitsBand): at least the band's 1920 × 1080 both ways, whatever the
// width, so Admin's scene badge, its material badge and the player's choice agree (Jakob's panoramas, 7 Nov 2026).
test('the standard: backgrounds of at least 1920 × 1080 (16:9, the 4:3 frame or a panorama), tables of the deep wide size',()=>{
  const value=project(),asset=id=>value.layerAssets.find(row=>row.id===id);
  assert.deepEqual([HALL,TERRACE,SMALL,PANORAMA,FRAME].map(id=>backgroundFollowsStandard(asset(id))),[true,true,false,true,true]);
  assert.equal(backgroundFollowsStandard({...asset(HALL),width:1774,height:887}),false,'a panorama smaller than the band is not the standard');
  assert.equal(backgroundFollowsStandard({...asset(HALL),contentType:'video/mp4'}),false,'a film is not');
  assert.deepEqual([OLIVE,NORDIC].map(id=>tableFollowsStandard(asset(id))),[true,true]);
  assert.equal(tableFollowsStandard(asset(HALL)),false);
});

test('each published scene offers the company\'s other standard backgrounds and tables, its own first, with the measured row',()=>{
  const value=project(),next=withCompanyAppearance(value,['salong','terrass','liten','panorama','ram']),lane=id=>next.lanes.find(row=>row.id===id);
  assert.deepEqual(lane('salong').layers.background.allowed,[HALL,TERRACE,PANORAMA,FRAME],'a background outside the standard is not offered to others; a panorama and the 4:3 frame are');
  assert.deepEqual(lane('liten').layers.background.allowed,[SMALL,HALL,TERRACE,PANORAMA,FRAME],'a scene keeps its own background');
  assert.deepEqual(lane('panorama').layers.background.allowed,[PANORAMA,HALL,TERRACE,FRAME],'the panorama scene offers the others and keeps its own first');
  assert.equal(lane('salong').layers.background.default,HALL,'the scene still shows its own');
  const same=placementKey(lane('salong').composition)===placementKey(lane('terrass').composition);
  assert.equal(same,true,'the standard places the dealer and the table alike for both tables');
  assert.deepEqual(lane('salong').layers.table.allowed,[OLIVE,NORDIC]);
  assert.deepEqual(lane('salong').composition.blackjackTables.map(row=>row.tableId),[OLIVE,NORDIC]);
  assert.deepEqual(lane('salong').composition.blackjackTables[1],value.lanes.find(row=>row.id==='terrass').composition.blackjackTables[0],'the row comes as measured');
  assert.deepEqual(value.lanes.find(row=>row.id==='salong').layers.background.allowed,[HALL],'the saved project is not changed');
  // Each frozen scene validates and names every offered file, so the package carries and serves them.
  for(const row of next.lanes)validatePresentationLane(row,{dealerIds:['orbit']});
  assert.deepEqual(laneMaterialIds(lane('salong')).sort(),[HALL,NORDIC,OLIVE,TERRACE,PANORAMA,FRAME].sort());
});

test('a table placed differently is not offered, and a single scene or another company\'s scene changes nothing',()=>{
  const value=project(),moved=structuredClone(value);
  moved.lanes.find(row=>row.id==='terrass').composition.desktop.table.y+=.01;
  const next=withCompanyAppearance(moved,['salong','terrass']);
  assert.deepEqual(next.lanes.find(row=>row.id==='salong').layers.table.allowed,[OLIVE]);
  assert.deepEqual(next.lanes.find(row=>row.id==='salong').layers.background.allowed,[HALL,TERRACE],'the background still is');
  assert.equal(withCompanyAppearance(value,['salong']),value);
  for(const id of ['liten','panorama','ram'])assert.deepEqual(withCompanyAppearance(value,['salong','terrass']).lanes.find(row=>row.id===id),value.lanes.find(row=>row.id===id),`${id} is not selected and does not change`);
});

test('a baked background is part of the dealer\'s film and gets no other backgrounds',()=>{
  const value=project();value.lanes.find(row=>row.id==='liten').layers.background={enabled:true,mode:'baked',default:null,allowed:[]};
  assert.deepEqual(withCompanyAppearance(value,['salong','liten']).lanes.find(row=>row.id==='liten').layers.background.allowed,[]);
});
