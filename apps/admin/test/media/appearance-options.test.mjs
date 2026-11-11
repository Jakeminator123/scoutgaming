import test from 'node:test';
import assert from 'node:assert/strict';
import {backgroundFollowsStandard,placementKey,tableFollowsStandard,companyAppearance} from '../../../../packages/presentation/contracts/appearance-options.mjs';
import {laneWithTableStandard,tableStandardFor} from '../../../../packages/presentation/contracts/table-standard.mjs';
import {laneMaterialIds,validatePresentationLane} from '../../../../packages/presentation/contracts/presentation-layers.mjs';
import {addDealer,createSeedProject,defaultPresentationLane,validateProject} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {NORDIC_J3_MANIFEST,STANDARD_J3_MANIFEST,tableAssetFor} from '../fixtures/table-standard-manifests.mjs';
import {cloudPresentationFixture} from '../fixtures/cloud-presentation.mjs';
import {captureFrozenPresentation} from '../../../../packages/presentation/server/frozen-presentation-capture.mjs';
import {canonicalStudioJson} from '../../../../packages/studio-registry/server/document-contract.mjs';
import {assignedLists,companyAssignment,validateAdminAssignment,PARTNER_ASSIGNMENT_KEY} from '../../lib/partner-assignment.mjs';
import {removeMaterialBranding,replaceMaterialBranding} from '../../lib/material-replacement.mjs';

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
  const value=project(),next=companyAppearance(value,['salong','terrass','liten','panorama','ram']).project,lane=id=>next.lanes.find(row=>row.id===id);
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
  const next=companyAppearance(moved,['salong','terrass']).project;
  assert.deepEqual(next.lanes.find(row=>row.id==='salong').layers.table.allowed,[OLIVE]);
  assert.deepEqual(next.lanes.find(row=>row.id==='salong').layers.background.allowed,[HALL,TERRACE],'the background still is');
  assert.equal(companyAppearance(value,['salong']).project,value);
  for(const id of ['liten','panorama','ram'])assert.deepEqual(companyAppearance(value,['salong','terrass']).project.lanes.find(row=>row.id===id),value.lanes.find(row=>row.id===id),`${id} is not selected and does not change`);
});

test('a baked background is part of the dealer\'s film and gets no other backgrounds',()=>{
  const value=project();value.lanes.find(row=>row.id==='liten').layers.background={enabled:true,mode:'baked',default:null,allowed:[]};
  assert.deepEqual(companyAppearance(value,['salong','liten']).project.lanes.find(row=>row.id==='liten').layers.background.allowed,[]);
});

// Tilldelningen (partner-assignment.mjs): Admin's stated lists are the truth for their layer.
const UNKNOWN='00000000-0000-4000-8000-00000000dead';
const lane=(value,id)=>value.lanes.find(row=>row.id===id);

test('stated lists: each scene offers the stated backgrounds and tables and its own default, also alone, a small background too',()=>{
  const value=project(),{project:next,notOffered}=companyAppearance(value,['salong'],{backgrounds:[TERRACE,SMALL],tables:[NORDIC]});
  assert.deepEqual(lane(next,'salong').layers.background.allowed,[HALL,TERRACE,SMALL],'one scene is enough, the default stays and a small background is offered when stated');
  assert.deepEqual(lane(next,'salong').layers.table.allowed,[OLIVE,NORDIC]);
  assert.deepEqual(lane(next,'salong').composition.blackjackTables.find(row=>row.tableId===NORDIC),lane(value,'terrass').composition.blackjackTables[0],
    'the measured row comes from a scene with the same placement, even one the company does not publish');
  assert.deepEqual(notOffered,[]);
  validatePresentationLane(lane(next,'salong'),{dealerIds:['orbit']});
  // Not the other scenes' standard options any more: only what is stated, and each scene's own default.
  const all=companyAppearance(value,['salong','terrass','panorama'],{backgrounds:[TERRACE],tables:[OLIVE]}).project;
  assert.deepEqual(['salong','terrass','panorama'].map(id=>lane(all,id).layers.background.allowed),[[HALL,TERRACE],[TERRACE],[PANORAMA,TERRACE]]);
  assert.deepEqual(['salong','terrass','panorama'].map(id=>lane(all,id).layers.table.allowed),[[OLIVE],[NORDIC,OLIVE],[OLIVE]]);
  for(const row of all.lanes)validatePresentationLane(row,{dealerIds:['orbit']});
  assert.deepEqual(lane(value,'salong').layers.background.allowed,[HALL],'the saved project is not changed');
});

test('a stated table that cannot be placed is reported with its scene and dealer, never dropped silently',()=>{
  const moved=project();lane(moved,'terrass').composition.desktop.table.y+=.01;
  const {project:next,notOffered}=companyAppearance(moved,['salong','terrass'],{tables:[OLIVE,NORDIC,HALL,UNKNOWN]});
  assert.deepEqual(lane(next,'salong').layers.table.allowed,[OLIVE]);
  assert.deepEqual(lane(next,'terrass').layers.table.allowed,[NORDIC]);
  assert.deepEqual(notOffered,[
    {role:'table',id:NORDIC,laneId:'salong',dealerId:'orbit',reason:'placement'},
    {role:'table',id:HALL,laneId:'salong',dealerId:'orbit',reason:'missing'},
    {role:'table',id:UNKNOWN,laneId:'salong',dealerId:'orbit',reason:'missing'},
    {role:'table',id:OLIVE,laneId:'terrass',dealerId:'orbit',reason:'placement'},
    {role:'table',id:HALL,laneId:'terrass',dealerId:'orbit',reason:'missing'},
    {role:'table',id:UNKNOWN,laneId:'terrass',dealerId:'orbit',reason:'missing'}]);
  const baked=project();lane(baked,'liten').layers.background={enabled:true,mode:'baked',default:null,allowed:[]};
  const fixed=companyAppearance(baked,['liten'],{backgrounds:[HALL]});
  assert.deepEqual(lane(fixed.project,'liten').layers.background.allowed,[]);
  assert.deepEqual(fixed.notOffered,[{role:'background',id:HALL,laneId:'liten',dealerId:'orbit',reason:'fixed-background'}]);
});

test('without stated lists nothing changes, per list and for a scene alone',()=>{
  const value=project(),ids=['salong','terrass','liten','panorama','ram'],before=companyAppearance(value,ids);
  for(const assigned of [undefined,null,{},{dealers:['orbit']},{allow:{background:true}}])
    assert.deepEqual(companyAppearance(value,ids,assigned),before,JSON.stringify(assigned));
  assert.equal(companyAppearance(value,['salong'],{dealers:['orbit']}).project,value,'a scene alone without lists is untouched');
  // One stated list leaves the other layer derived exactly as before.
  const backgroundsOnly=companyAppearance(value,ids,{backgrounds:[HALL]}).project;
  for(const id of ids)assert.deepEqual([lane(backgroundsOnly,id).layers.table,lane(backgroundsOnly,id).composition],[lane(before.project,id).layers.table,lane(before.project,id).composition],id);
});

// The whole capture, as a publication runs it: a package without lists freezes exactly what the derivation froze before.
test('a publication without stated lists freezes the same package; with lists the frozen scenes follow them',()=>{
  const value=project(),{snapshot,inventory}=cloudPresentationFixture({project:value}),ids=value.lanes.map(row=>row.id);
  const capture=assigned=>captureFrozenPresentation({snapshot,selectedLaneIds:ids,inventory,requiredIdleDealerIds:['orbit'],...(assigned===undefined?{}:{assigned})});
  const before=capture(undefined),frozen=id=>lane(before.presentation,id);
  // The derivation is really there (the values the derivation gave before the lists existed).
  assert.deepEqual(frozen('salong').layers.background.allowed,[HALL,TERRACE,PANORAMA,FRAME]);
  assert.deepEqual(frozen('salong').layers.table.allowed,[OLIVE,NORDIC]);
  assert.equal(before.notOffered,undefined);
  const allow={dealer:true,tableAsset:false,background:false,language:true,limit:true,pause:true};
  for(const branding of [{},{[PARTNER_ASSIGNMENT_KEY]:{allow,limitPresets:['casual'],languages:['sv']}}])
    assert.equal(canonicalStudioJson(capture(assignedLists({branding}))),canonicalStudioJson(before),JSON.stringify(branding));
  const listed=capture(assignedLists({branding:{[PARTNER_ASSIGNMENT_KEY]:{allow,limitPresets:[],languages:['sv'],backgrounds:[SMALL],tables:[OLIVE,UNKNOWN]}}}));
  assert.deepEqual(lane(listed.presentation,'salong').layers.background.allowed,[HALL,SMALL]);
  assert.deepEqual(lane(listed.presentation,'terrass').layers.table.allowed,[NORDIC,OLIVE]);
  assert.ok(listed.presentation.assets.some(asset=>asset.id===SMALL),'the small background is in the package');
  assert.deepEqual(listed.notOffered.map(row=>[row.laneId,row.id,row.reason]),ids.map(id=>[id,UNKNOWN,'missing']));
  // The company's tilldelning over that package flags the small background and says the lists are Admin's.
  const pack={games:['blackjack'],branding:{[PARTNER_ASSIGNMENT_KEY]:{allow,limitPresets:[],languages:['sv'],backgrounds:[SMALL,HALL]}}};
  const assignment=companyAssignment(pack,listed.presentation);
  assert.deepEqual(assignment.backgrounds,[{id:SMALL,label:'Liten',small:true},{id:HALL,label:'Hall'}]);
  assert.deepEqual([assignment.source.backgrounds,assignment.source.tables,assignment.source.dealers],['explicit','derived','derived']);
  assert.equal(assignment.allow.background,false,'with a list allow alone decides: not granted');
  assert.equal(companyAssignment({branding:{[PARTNER_ASSIGNMENT_KEY]:{...pack.branding[PARTNER_ASSIGNMENT_KEY],allow:{...allow,background:true}}}},listed.presentation).allow.background,true,
    'and granted, although no scene gives the company its background layer');
});

// Bolagsisolering: a company's own material (operator_materials) is merged into its own package only, never into the
// library. Another company's material therefore cannot be stated, even when a presentation carries it.
test('another company\'s own material cannot be assigned or offered',()=>{
  const value=project(),{presentation}=cloudPresentationFixture({project:value});
  const foreign={...value.layerAssets.find(asset=>asset.id===HALL),id:'abababab-abab-4bab-8bab-abababababab',label:'Annat bolags bakgrund'};
  const carried={...structuredClone(presentation),assets:[...presentation.assets,foreign]};
  const allow={dealer:false,tableAsset:false,background:true,language:false,limit:false,pause:false};
  assert.throws(()=>validateAdminAssignment({allow,limitPresets:[],languages:[],backgrounds:[foreign.id]},carried,value),
    error=>error.statusCode===422&&error.field==='backgrounds'&&error.id===foreign.id&&error.reason==='unknown');
  assert.throws(()=>validateAdminAssignment({allow,limitPresets:[],languages:[],tables:[HALL]},carried,value),
    error=>error.statusCode===422&&error.field==='tables'&&error.id===HALL&&error.reason==='role');
  assert.deepEqual(validateAdminAssignment({allow,limitPresets:[],languages:[],backgrounds:[SMALL,HALL]},carried,value),
    {allow,limitPresets:[],languages:[],backgrounds:[SMALL,HALL]},'a library background is assigned, in Admin\'s order');
  const {notOffered}=companyAppearance(value,['salong'],{backgrounds:[foreign.id]});
  assert.deepEqual(notOffered,[{role:'background',id:foreign.id,laneId:'salong',dealerId:'orbit',reason:'missing'}]);
});

// Ta bort och Ersätt (material-replacement.mjs) publicerar bolaget igen med samma branding: Admins listor följer materialet,
// så att listan aldrig pekar på borttaget material och nästa publicering erbjuder ersättaren där originalet erbjöds.
test('Ta bort and Ersätt keep Admin\'s lists on material that exists',()=>{
  const value=project(),asset=id=>value.layerAssets.find(row=>row.id===id);
  const allow={dealer:false,tableAsset:true,background:true,language:false,limit:false,pause:false};
  const branding={background:HALL,roomOverrides:{'bord-1':{background:TERRACE}},[PARTNER_ASSIGNMENT_KEY]:{allow,limitPresets:[],languages:['sv'],backgrounds:[HALL,TERRACE,FRAME],tables:[OLIVE]}};
  const before=structuredClone(branding);
  const replaced=replaceMaterialBranding(branding,asset(TERRACE),asset(PANORAMA));
  assert.deepEqual(replaced[PARTNER_ASSIGNMENT_KEY].backgrounds,[HALL,PANORAMA,FRAME],'the replacement takes the original\'s place');
  assert.deepEqual([replaced[PARTNER_ASSIGNMENT_KEY].tables,replaced.roomOverrides['bord-1'].background],[[OLIVE],PANORAMA]);
  assert.deepEqual(replaceMaterialBranding(branding,asset(TERRACE),asset(HALL))[PARTNER_ASSIGNMENT_KEY].backgrounds,[HALL,FRAME],'never listed twice');
  assert.deepEqual(removeMaterialBranding(branding,asset(FRAME))[PARTNER_ASSIGNMENT_KEY].backgrounds,[HALL,TERRACE],'a removed material leaves the list');
  assert.deepEqual(removeMaterialBranding(branding,asset(OLIVE))[PARTNER_ASSIGNMENT_KEY],{...before[PARTNER_ASSIGNMENT_KEY],tables:[]});
  assert.deepEqual(branding,before,'the published branding is not changed in place');
  // Without lists the assignment is untouched, as before.
  const plain={background:HALL,[PARTNER_ASSIGNMENT_KEY]:{allow,limitPresets:[],languages:['sv']}};
  assert.deepEqual(removeMaterialBranding(plain,asset(HALL)),{[PARTNER_ASSIGNMENT_KEY]:plain[PARTNER_ASSIGNMENT_KEY]});
  assert.deepEqual(replaceMaterialBranding(plain,asset(HALL),asset(TERRACE)),{...plain,background:TERRACE});
  // The next publication offers the replacement; a list still naming the original would not.
  const gone={...value,layerAssets:value.layerAssets.filter(row=>row.id!==TERRACE),lanes:value.lanes.filter(row=>row.id!=='terrass')};
  assert.deepEqual(lane(companyAppearance(gone,['salong'],replaced[PARTNER_ASSIGNMENT_KEY]).project,'salong').layers.background.allowed,[HALL,PANORAMA,FRAME]);
  const stale=companyAppearance(gone,['salong'],before[PARTNER_ASSIGNMENT_KEY]);
  assert.deepEqual([lane(stale.project,'salong').layers.background.allowed,stale.notOffered.map(row=>row.reason)],[[HALL,FRAME],['missing']]);
});
