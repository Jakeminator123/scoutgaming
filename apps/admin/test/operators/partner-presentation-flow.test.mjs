import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultPresentationLane} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {cloudPresentationFixture} from '../fixtures/cloud-presentation.mjs';
import {defaultCompositionSettings} from '../../../../packages/presentation/contracts/composition-settings.mjs';
import {layerAssetPath} from '../../../../packages/presentation/contracts/presentation-layers.mjs';
import {withPackagePresentation,readPackagePresentation} from '../../../../packages/presentation/server/presentation-package.mjs';
import {createPartnerBrandingApi} from '../../lib/partner-branding-api.mjs';
import {publishThroughDraft,withBrandingDrafts} from '../fixtures/branding-draft-store.mjs';
import {partnerPresentationDealerChoices} from '../../lib/partner-presentation-choices.mjs';
import {partnerLaneState} from '../../lib/partner-package-view.mjs';
import {createGameEntrySelector} from '../../../../packages/presentation/server/game-entry-selector.mjs';
import {decorateGameEntryHtml} from '../../../../services/game/public/game-entry-contract.mjs';
import {gameLaneFromDocument} from '../../../../packages/presentation/contracts/game-selection.mjs';
import {resolvePlayerSelection} from '../../../../packages/presentation/runtime/player-choices.mjs';
import {resolveTableLook} from '../../../../packages/presentation/contracts/table-look.mjs';

function fixture({layered=false,fullFrame=false}={}) {
  const dealerIds=layered?['linnea','nora','elin']:['astrid','elin'];
  const assets=['table','table','background','background'].map((role,index)=>{
    const asset={schemaVersion:1,id:'00000000-0000-4000-8000-'+String(index+1).padStart(12,'0'),role,label:role+' '+index,contentType:'image/png',sha256:'a'.repeat(64),size:32,width:720,height:1280};
    return {...asset,pathname:layerAssetPath(asset)};
  });
  const lanes=['first-presentation','vip-presentation'].map((id,index)=>{
    const lane={...defaultPresentationLane(dealerIds[0]),id,dealers:[...dealerIds],operatorAdjustable:['table','table.color','background','dealer','branding'],...(fullFrame?{}:{composition:defaultCompositionSettings()})};
    lane.layers.dealer={enabled:true,default:dealerIds[0],allowed:[...dealerIds]};
    lane.layers.table={enabled:true,default:assets[index].id,allowed:assets.slice(0,2).map(row=>row.id),colors:['#112233','#445566']};
    lane.layers.background={enabled:true,mode:'image',default:assets[index+2].id,allowed:assets.slice(2).map(row=>row.id)};
    return lane;
  });
  const presentation=structuredClone(cloudPresentationFixture({lanes,assets}).presentation);
  let pack={operatorId:'north',revision:1,lanes:lanes.map(row=>row.id),games:['blackjack'],tables:['room-first','room-vip'],branding:withPackagePresentation({name:'North',primary:'#abcdef'},presentation)};
  const gameLanes=[{schemaVersion:1,id:'indexed',label:'Indexed',renderer:'indexed-video',dealer:'astrid',mediaCollection:'legacy-dealers'},
    {schemaVersion:1,id:'portrait-astrid',label:'Astrid',renderer:'portrait-video',dealer:'astrid',mediaCollection:'astrid-presentation'}];
  if(layered)gameLanes.push({schemaVersion:1,id:'portrait-linnea',label:'Linnea',renderer:'portrait-video',dealer:'linnea',mediaCollection:'linnea-presentation'});
  const room=(id,presentationLaneId,gameLaneId=layered?'portrait-linnea':'portrait-astrid',operatorId='north',state='live')=>({schemaVersion:2,id,name:id,presentationLaneId,gameLaneId,operatorId,state});
  const administration={gameLane:layered?'portrait-linnea':'portrait-astrid',gameLanes,rooms:lanes.map((row,index)=>room(index?'room-vip':'room-first',row.id))};
  pack.rooms=structuredClone(administration.rooms);
  const store=withBrandingDrafts({getCurrentPackage:async id=>id==='north'?structuredClone(pack):null,publishPackage:async input=>{
    assert.equal(input.expectedRevision,pack.revision);pack={...pack,...input,revision:pack.revision+1};return structuredClone(pack);
  }});
  const readAdministration=async()=>({revision:'admin-frozen',value:structuredClone(administration)});
  const api=createPartnerBrandingApi({store,readAdministration,readProject:()=>assert.fail('mutable project must not select N2 content'),
    withWriteContext:work=>work({store,readAdministration,reauthorize:async()=>true})});
  const select=createGameEntrySelector({policy:{readGameConfiguration(){},readSaved:async()=>({project:{lanes:[],dealers:[]},administration})},
    packages:{resolve:async()=>({operator:{id:'north',status:'active'},package:structuredClone(pack)})},log:()=>{}});
  function document(selection) {
    const html=decorateGameEntryHtml('<html lang="sv"></html>',selection),dataset={};
    for(const [,attribute,value]of html.matchAll(/data-(game-[a-z-]+)="([^"]*)"/g))dataset[attribute.replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase())]=value.replaceAll('&quot;','"').replaceAll('&amp;','&').replaceAll('&#39;',"'").replaceAll('&lt;','<').replaceAll('&gt;','>');
    return gameLaneFromDocument(dataset);
  }
  // write() published directly; the company now saves a draft, reviews it and publishes it with the review token.
  const publish=(branding,{expectedPackageRevision=1,expectedDraftRevision=0}={})=>publishThroughDraft(api,{operatorId:'north',actor:'partner',branding,expectedPackageRevision,expectedDraftRevision});
  const draft=(branding,{expectedPackageRevision=1,expectedDraftRevision=0}={})=>api.command({operatorId:'north',actor:'partner',action:'save-draft',branding,expectedPackageRevision,expectedDraftRevision});
  return {assets,lanes,presentation,administration,api,publish,draft,select,room,document,pack:()=>structuredClone(pack),setBranding:branding=>{pack={...pack,branding:{...pack.branding,...branding}};},
    setRooms:rooms=>{pack.rooms=structuredClone(rooms);pack.tables=rooms.map(room=>room.id);}};
}

test('N2 frozen allowed choices save once and reach actual HTML/client with N1 geometry and room IDs intact',async()=>{
  const f=fixture({layered:true}),before=f.pack();
  const saved=await f.publish({lane:f.lanes[0].id,dealer:'nora',table:f.assets[1].id,background:f.assets[3].id,color:'#445566'});
  assert.equal(saved.packageRevision,2);assert.deepEqual(saved.dealerChoices[f.lanes[0].id],['linnea','nora','elin']);
  assert.deepEqual(f.pack().tables,before.tables);assert.deepEqual(readPackagePresentation(f.pack()),f.presentation);
  let {selection}=await f.select('operator=north&table=room-first');selection=f.document(selection);
  const actual=resolvePlayerSelection({choices:selection.choices,branding:selection.branding,currentDealer:selection.dealer,composition:selection.composition});
  assert.equal(selection.presentation,'local');assert.equal(selection.composition.dealer.compatibility,'per-clip');
  assert.equal(selection.dealer,'nora');assert.equal(actual.dealer,'nora');assert.equal(actual.navigateDealer,null);
  assert.equal(actual.tableValue,f.assets[1].id);
  assert.equal(actual.backgroundValue,f.assets[3].id);assert.equal(actual.tableColor,'#445566');assert.equal(selection.roomId,'room-first');
  assert.deepEqual(selection.composition.settings,f.lanes[0].composition);
  const switched=f.document((await f.select('operator=north&table=room-first&dealer=nora')).selection);
  const next=resolvePlayerSelection({choices:switched.choices,search:'dealer=nora',branding:switched.branding,currentDealer:switched.dealer,composition:switched.composition});
  assert.equal(switched.dealer,'nora');assert.equal(switched.roomId,'room-first');assert.equal(switched.operator,'north');
  assert.equal(switched.presentation,'local');assert.equal(next.navigateDealer,null);
  assert.equal(next.tableValue,f.assets[1].id);assert.equal(next.backgroundValue,f.assets[3].id);
  assert.equal((await f.api.readState({operatorId:'north'})).branding.dealer,'nora');
});

test('dealer choices require published compatible live rooms and exclude foreign, missing and retired adapters',async()=>{
  const f=fixture(),id=f.lanes[0].id;
  f.setRooms([...f.pack().rooms,f.room('room-portrait',id,'portrait-astrid'),f.room('room-retired',id,'indexed')]);
  assert.deepEqual((await f.api.readState({operatorId:'north'})).dealerChoices[id],['astrid','elin']);
  const before=f.pack();await assert.rejects(f.draft({lane:id,dealer:'foreign'}),error=>error.statusCode===422);
  assert.deepEqual(f.pack(),before);
  f.setRooms(f.pack().rooms.map(room=>room.id==='room-portrait'?{...room,state:'preview'}:room));
  f.administration.rooms.push(f.room('room-foreign',id,'portrait-astrid','south'),f.room('room-unpublished',id,'portrait-astrid'));
  // Stale administration entries cannot grant rooms. Corrupt package ownership or an
  // unmatched table index is rejected as a whole, rather than partially authorizing it.
  const current=f.pack();
  for(const broken of [{...current,tables:[...current.tables,'room-missing']},
    {...current,rooms:current.rooms.map((room,index)=>index===0?{...room,operatorId:'south'}:room)}])
    assert.throws(()=>partnerPresentationDealerChoices({administration:f.administration,package:broken,presentation:f.presentation,operatorId:'north'}),{code:'studio_corrupt_operator'});
  assert.deepEqual((await f.api.readState({operatorId:'north'})).dealerChoices[id],['astrid','elin']);
  f.setRooms(f.pack().rooms.filter(room=>room.presentationLaneId!==id||room.state!=='live'));
  assert.deepEqual((await f.api.readState({operatorId:'north'})).dealerChoices[id],[]);
  // The template's own default dealer is no choice either while no compatible live room offers it.
  const unchanged=f.pack();await assert.rejects(f.draft({lane:id,dealer:'astrid'}),error=>error.statusCode===409);
  assert.deepEqual(f.pack(),unchanged);
});

for(const lane of ['first-presentation','vip-presentation',undefined,'unknown-presentation'])test('runtime layer overrides are bound to '+String(lane)+' while global company branding survives',async()=>{
  const f=fixture({layered:true}),branding={...(lane!==undefined?{lane}:{}),dealer:'nora',table:f.assets[1].id,background:f.assets[3].id,color:'#445566',tableColor:'#445566'};
  f.setBranding(branding);const before=f.pack();
  for(const [index,table]of ['room-first','room-vip'].entries()){
    const {selection:raw}=await f.select('operator=north&table='+table),selection=f.document(raw);
    const matches=(lane??f.lanes[0].id)===f.lanes[index].id;
    const actual=resolvePlayerSelection({choices:selection.choices,branding:selection.branding,currentDealer:selection.dealer,composition:selection.composition});
    assert.equal(actual.tableValue,matches?f.assets[1].id:f.lanes[index].layers.table.default);
    assert.equal(actual.backgroundValue,matches?f.assets[3].id:f.lanes[index].layers.background.default);
    assert.equal(selection.presentation,'local');assert.equal(selection.composition.dealer.compatibility,'per-clip');
    assert.equal(actual.dealer,matches?'nora':'linnea');assert.equal(actual.tableColor,matches?'#445566':null);
    assert.equal(selection.branding.name,'North');assert.equal(selection.branding.primary,'#abcdef');
    assert.deepEqual(selection.composition.settings,f.lanes[index].composition);assert.equal(selection.roomId,table);
  }
  assert.deepEqual(f.pack(),before,'selection never mutates shared package branding');
});

test('spelkonsolen reaches selection.branding: the room override wins, the company default reaches every lane, nothing leaks between rooms',async()=>{
  const f=fixture({layered:true});
  const saved=await f.publish({lane:f.lanes[0].id,console:'noir',chips:'lyx',roomOverrides:{'room-first':{console:'midnatt',chips:'neon'}}});
  assert.equal(saved.packageRevision,2);
  const first=f.document((await f.select('operator=north&table=room-first')).selection);
  const vip=f.document((await f.select('operator=north&table=room-vip')).selection);
  assert.deepEqual(resolveTableLook(first.branding),{console:'midnatt',chips:'neon'});
  // room-vip binds the other lane: the lane-bound company choices stop there, the console does not.
  assert.deepEqual(resolveTableLook(vip.branding),{console:'noir',chips:'lyx'});
  for(const selection of [first,vip])assert.equal(selection.branding.roomOverrides,undefined,'no other room override reaches the client');
  // A room-only override does not leak to its sibling, and without a company choice the sibling gets the default.
  await f.publish({lane:f.lanes[0].id,roomOverrides:{'room-vip':{chips:'modern'}}},{expectedPackageRevision:2,expectedDraftRevision:saved.draftRevision});
  const plain=f.document((await f.select('operator=north&table=room-first')).selection);
  assert.equal(plain.branding.console,undefined);assert.equal(plain.branding.chips,undefined);
  assert.deepEqual(resolveTableLook(plain.branding),{console:'scout',chips:'klassisk'});
  assert.equal(f.document((await f.select('operator=north&table=room-vip')).selection).branding.chips,'modern');
});

test('N2 lane switching publishes the draft as the whole editable surface: old choices left out are dropped, company branding is preserved',async()=>{
  // The API does not strip anything itself (both templates allow these choices); the draft replaces the
  // editable branding, so choices the switch does not send are gone after publication.
  const f=fixture();f.setBranding({lane:f.lanes[0].id,dealer:'elin',table:f.assets[1].id,background:f.assets[3].id,color:'#445566'});
  const saved=await f.publish({lane:f.lanes[1].id,background:f.assets[2].id});
  assert.equal(saved.branding.lane,f.lanes[1].id);assert.equal(saved.branding.background,f.assets[2].id);
  for(const key of ['dealer','table','color'])assert.equal(saved.branding[key],undefined);
  assert.equal(f.pack().branding.name,'North');assert.equal(f.pack().branding.primary,'#abcdef');
  assert.equal(partnerLaneState(f.lanes[0],saved.branding,f.assets).layers.dealer.selected,'astrid');
});

test('permissions remain bound to the selected frozen presentation and fresh package CAS rejects old intent',async()=>{
  const f=fixture();const restricted=f.presentation.lanes[1];restricted.operatorAdjustable=[];
  // Reconstruct a frozen package with this N1 grant, rather than changing latest Studio.
  f.setBranding({_scoutPresentation:withPackagePresentation({},f.presentation)._scoutPresentation});
  const before=f.pack();await assert.rejects(f.draft({lane:restricted.id,background:f.assets[2].id}),error=>error.statusCode===422);
  assert.deepEqual(f.pack(),before);
  await f.publish({lane:f.lanes[0].id,table:f.assets[1].id});
  // The draft chain is current (revision 2 after save and publish); only the package revision is stale.
  await assert.rejects(f.draft({lane:f.lanes[0].id,table:f.assets[0].id},{expectedPackageRevision:1,expectedDraftRevision:2}),error=>error.statusCode===409);
  assert.equal(f.pack().revision,2);assert.equal(f.pack().branding.table,f.assets[1].id);
});

test('legacy full-frame presentations preserve authorized layer choices without changing frozen room grants',async()=>{
  for(const layered of [false,true]) {
    const f=fixture({layered,fullFrame:true});
    f.setBranding({lane:f.lanes[0].id,dealer:'elin',table:f.assets[1].id,background:f.assets[3].id,color:'#445566'});
    const before=f.pack(),selection=f.document((await f.select('operator=north&table=room-first&dealer=elin')).selection);
    const actual=resolvePlayerSelection({choices:selection.choices,search:'dealer=elin',branding:selection.branding,currentDealer:selection.dealer,
      composition:selection.composition,stored:{dealer:'elin',tableAsset:f.assets[1].id,background:f.assets[3].id}});
    assert.equal(selection.dealer,'elin');assert.equal(selection.presentation,'local');
    assert.equal(selection.composition.dealer.compatibility,'full-frame');
    assert.equal(actual.dealer,'elin');assert.equal(actual.navigateDealer,null);
    assert.equal(actual.tableValue,f.assets[1].id);assert.equal(actual.backgroundValue,f.assets[3].id);assert.equal(actual.backgroundDisabled,false);
    assert.equal(actual.nextStored.tableAsset,f.assets[1].id);assert.equal(actual.nextStored.background,f.assets[3].id);
    assert.deepEqual(selection.choices.dealers,layered?['linnea','nora','elin']:['astrid','elin']);
    assert.equal(selection.operator,'north');assert.equal(selection.roomId,'room-first');assert.equal(selection.packageRevision,1);
    assert.deepEqual(selection.composition.settings,f.lanes[0].composition);
    assert.deepEqual(f.pack(),before,'adapter selection must not rewrite or widen the package');
  }
});


test('N2 frozen room choices remain available after a v3 default changes across portrait dealer identities', async () => {
  const f=fixture({layered:true}), game=f.administration.gameLanes.find(row=>row.id==='portrait-linnea');
  game.dealer='nora';game.mediaCollection='nora-presentation';
  const before=f.pack(), choices=partnerPresentationDealerChoices({administration:f.administration,package:before,presentation:f.presentation,operatorId:'north'});
  assert.deepEqual(choices[f.lanes[0].id],['linnea','nora','elin']);
  const {selection}=await f.select('operator=north&table=room-first');
  assert.equal(selection.dealer,'linnea');assert.equal(selection.roomId,'room-first');assert.equal(selection.lane,game.id);
  assert.deepEqual(f.pack(),before);
});

test('N2 dealer choices never add dealers absent from the frozen registry',()=>{
  const f=fixture({layered:true}),presentation=structuredClone(f.presentation);
  presentation.registeredDealers=presentation.registeredDealers.filter(row=>row.id!=='elin');
  const choices=partnerPresentationDealerChoices({administration:f.administration,package:f.pack(),presentation,operatorId:'north'});
  assert.deepEqual(choices[f.lanes[0].id],['linnea','nora']);
  assert.equal(Object.values(choices).some(ids=>ids.includes('elin')),false);
});
