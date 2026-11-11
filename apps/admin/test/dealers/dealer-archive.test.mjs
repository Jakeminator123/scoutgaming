import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture,PNG} from '../fixtures/dealer-forge-fixture.mjs';
import {archiveClearPlan,archiveMaterialUses,holdsPlacementAlone,named,profileWithoutMaterial,refersTo,versionRemovalRequires} from '../../lib/dealers/dealer-archive.mjs';
import {createDealerStudioService} from '../../lib/dealers/dealer-studio-service.mjs';
import {addDealer,createSeedProject} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {STANDARD_FILM_BANK_ID,registeredTableStandard} from '../../../../packages/presentation/contracts/filmed-profiles/registry.mjs';

// Arkivet (Jakob 7 november 2026: "Arkiverade saker ska kunna slängas lika lätt som annat"): Töm arkivet, en sparad
// scen följer med när materialet den pekar på tas bort, och materialet sparat hos en dealer går att ta bort.
const auth={actor:'tester',stillAuthorized:async()=>true};
const draft=(patch={})=>({requestId:randomUUID(),expectedRevision:null,title:'Scen',description:'',...patch});
const asset=(role='background')=>{const id=randomUUID();return {id,role,label:'Lounge',pathname:`croupier/media/backgrounds/${id}/${'b'.repeat(64)}.png`};};
// Standardbordets bytes (filmbankens sha256): bara dess plats skyddar. Ett annat bord med plats skyddar inget.
const STANDARD=registeredTableStandard(STANDARD_FILM_BANK_ID).tableSha256;
const placed={kind:'table',sha256:STANDARD,placements:[{}]},own={kind:'table',sha256:'e'.repeat(64),placements:[{}]};
const version=(id,patch={})=>({id,title:`Scen ${id}`,sequence:1,manifests:{},...patch});

test('en sparad scen stoppas av det som pekar på den och av att den ensam bär bordets plats',()=>{
  const lone=version('a',{manifests:{table:placed}});
  assert.deepEqual(versionRemovalRequires({version:lone}).map(row=>row.code),['version_holds_placement']);
  assert.deepEqual(versionRemovalRequires({version:lone,others:[version('b',{manifests:{table:placed}})]}),[]);
  assert.deepEqual(versionRemovalRequires({version:lone,materials:[{role:'table',manifest:placed}]}),[]);
  assert.deepEqual(versionRemovalRequires({version:version('a'),administration:{rooms:[{source:'a'}]}}).map(row=>row.code),['version_in_administration']);
  assert.deepEqual(versionRemovalRequires({version:version('a'),project:{lanes:[{version:'a'}]}}).map(row=>row.code),['version_in_project']);
  assert.deepEqual(versionRemovalRequires({version:version('a',{manifests:{table:own}})}),[],'ett annat bords plats skyddar inte scenen');
});

test('Töm arkivet tar de äldsta först och lämnar den senaste som bär bordets plats',()=>{
  const versions=[version('a',{manifests:{table:placed}}),version('b'),version('c',{manifests:{table:placed}}),version('d')];
  const plan=archiveClearPlan({versions,administration:{rooms:[{source:'d'}]}});
  assert.deepEqual(plan.removed.map(row=>row.id),['a','b']);
  assert.deepEqual(plan.kept.map(({version:row,requires})=>[row.id,requires[0].code]),[['c','version_holds_placement'],['d','version_in_administration']]);
});

test('materialets sparade scener: tas bort, blir kvar utan materialet eller stoppar',()=>{
  const lounge=asset(),table=asset('table'),other=asset();
  const profile={studioMaterials:[],studioVersions:[
    version('fri',{background:lounge}),
    version('plats',{background:lounge,table,manifests:{table:placed,background:{kind:'background'}}}),
    version('orord',{background:other}),
    version('bord',{table:lounge,manifests:{table:own}}),
  ]};
  const uses=archiveMaterialUses({profiles:[{dealerId:'vera',revision:3,profile}],dealers:[{id:'vera',label:'Vera'}],asset:lounge});
  assert.deepEqual(uses.map(row=>[row.versionId,row.action,row.dealerName,row.revision]),[['fri','remove','Vera',3],['plats','strip','Vera',3],['bord','remove','Vera',3]],
    'scenen som bara bär ett annat bords plats går med materialet');
  const next=profileWithoutMaterial(profile,uses.filter(row=>row.action!=='blocked'),lounge);
  assert.deepEqual(next.studioVersions.map(row=>[row.id,row.sequence]),[['plats',1],['orord',2]]);
  assert.equal(next.studioVersions[0].background,null,'scenen som bär platsen blir kvar utan bakgrunden');
  assert.deepEqual(Object.keys(next.studioVersions[0].manifests),['table'],'bordets plats finns kvar');
  assert.deepEqual(archiveMaterialUses({profiles:[{dealerId:'vera',revision:3,profile:{studioVersions:[],studioMaterials:[{manifest:{binding:{tableId:lounge.id}}}]}}],asset:lounge})
    .map(row=>[row.versionId,row.action]),[[null,'blocked']],'en profil som pekar på filen utanför scenerna stoppar');
});

test('en sparad scen pekar på materialet bara med exakt id eller sökväg: en längre sökväg som börjar med materialets är en annan fil',()=>{
  const lounge=asset();
  assert.equal(refersTo({background:{pathname:lounge.pathname}},lounge),true,'sökvägen ensam räcker');
  assert.equal(refersTo({background:{id:lounge.id}},lounge),true);
  assert.equal(refersTo({table:{pathname:`${lounge.pathname}.v3.json`},chair:{pathname:`${lounge.pathname}-preview`},note:`se ${lounge.pathname}`},lounge),false);
  assert.equal(refersTo({id:`${lounge.id}-2`},lounge),false);
  assert.equal(refersTo({[lounge.id]:true},lounge),true,'en nyckel med materialets id räknas, som förut');
  assert.equal(named({lanes:[{version:'a'}]},'a'),true);assert.equal(named({lanes:[{version:'ab'}]},'a'),false);
  const longer={...version('v3json',{background:{pathname:`${lounge.pathname}.v3.json`}})};
  assert.deepEqual(archiveMaterialUses({profiles:[{dealerId:'vera',revision:1,profile:{studioVersions:[longer]}}],asset:lounge}),[]);
  // Platsregeln är densamma för en sparad scen och ett sparat material (dealer-studio-service.mjs).
  assert.equal(holdsPlacementAlone(placed,[]),true);assert.equal(holdsPlacementAlone(placed,[placed]),false);assert.equal(holdsPlacementAlone({sha256:STANDARD},[]),false);
  assert.equal(holdsPlacementAlone(own,[]),false,'bara Standardbordets plats skyddas');
});

test('en dealerprofil som inte kunde läsas stoppar bara för den dealern',()=>{
  const lounge=asset();
  const uses=archiveMaterialUses({profiles:[{dealerId:'vera',revision:2,profile:null,invalid:true},{dealerId:'orbit',revision:1,profile:{studioVersions:[version('fri',{background:lounge})]}}],
    dealers:[{id:'vera',label:'Vera'}],asset:lounge});
  assert.deepEqual(uses.map(row=>[row.dealerId,row.versionId,row.action]),[['vera',null,'blocked'],['orbit','fri','remove']]);
  assert.match(uses[0].text,/kunde inte läsas/);
});

function twoDealers(){
  const f=fixture({project:addDealer(addDealer(createSeedProject(),'paow','Paow'),'orbit','Orbit')});
  return f;
}

test('Töm arkivet: kontrollen ger en token, raderingen tar alla dealers sparade scener utom de som stoppar',async()=>{
  const f=twoDealers();
  const a=await f.service.studio.create('paow',draft({title:'Ett'}),{...auth,imageBytes:PNG,contentType:'image/png'});
  const b=await f.service.studio.create('paow',draft({expectedRevision:a.revision,title:'Två',sourceVersionId:a.version.id}),auth);
  const c=await f.service.studio.create('orbit',draft({title:'Orbit'}),{...auth,imageBytes:PNG,contentType:'image/png'});
  f.documents.set('administration',{revision:'adm-1',value:{rooms:[{id:'bord',source:b.version.id}]}});
  const plan=await f.service.studio.archiveCheck();
  assert.deepEqual(plan.removed.map(row=>[row.dealerId,row.title]),[['paow','Ett'],['orbit','Orbit']]);
  assert.deepEqual(plan.kept.map(row=>[row.title,row.requires[0].code]),[['Två','version_in_administration']]);
  await assert.rejects(f.service.studio.clearArchive({token:'a'.repeat(64)},auth),{code:'studio_forge_conflict'});
  await assert.rejects(f.service.studio.clearArchive({token:plan.token},{actor:'tester',stillAuthorized:async()=>false}),{code:'studio_request_rejected'});
  await assert.rejects(f.service.studio.clearArchive({token:plan.token,extra:1},auth),{code:'forge_invalid_version'});
  const done=await f.service.studio.clearArchive({token:plan.token},auth);
  assert.deepEqual(done,{removed:[{dealerId:'paow',id:a.version.id},{dealerId:'orbit',id:c.version.id}],kept:1});
  assert.deepEqual((await f.service.studio.state('paow')).versions.map(row=>[row.title,row.sequence]),[['Två',1]]);
  assert.deepEqual((await f.service.studio.state('orbit')).versions,[]);
  assert.equal(f.blobs.has(a.version.source.pathname),true,'filerna i Blob rörs inte');
  await assert.rejects(f.service.studio.clearArchive({token:plan.token},auth),{code:'studio_forge_conflict'},'en gammal kontroll räknas inte');
});

test('Töm arkivet: en ändring efter kontrollen kräver en ny kontroll',async()=>{
  const f=twoDealers(),a=await f.service.studio.create('paow',draft({title:'Ett'}),{...auth,imageBytes:PNG,contentType:'image/png'});
  const plan=await f.service.studio.archiveCheck();
  await f.service.studio.create('orbit',draft({title:'Ny'}),{...auth,imageBytes:PNG,contentType:'image/png'});
  await assert.rejects(f.service.studio.clearArchive({token:plan.token},auth),{code:'studio_forge_conflict'});
  assert.equal((await f.service.studio.state('paow')).versions[0].id,a.version.id);
});

test('ett material sparat hos dealern kan tas bort med sina sparade scener, utom när det ensamt bär bordets plats',async()=>{
  const f=fixture(),material={kind:'studio-material',id:randomUUID(),role:'background',label:'Lounge',pathname:'croupier/media/dealers/paow/source/studio-material/x/'+'d'.repeat(64)+'.png'};
  const stored={revision:4,profile:{studioMaterials:[material],studioVersions:[version('v1',{id:randomUUID(),background:material}),version('v2',{id:randomUUID(),sequence:2})]}};
  const saves=[];
  const service=createDealerStudioService({repository:f.repository,ensureReady:async()=>{},project:async()=>f.documents.get('project'),
    dealerOf:(value,dealerId)=>value.dealers.find(row=>row.id===dealerId),profileOf:async()=>structuredClone(stored),
    saveProfile:async(dealerId,current,next)=>{saves.push({dealerId,expected:current.revision,next});return {revision:current.revision+1};}});
  const plan=await service.materialRemovalCheck('paow',material.id);
  assert.deepEqual([plan.requires,plan.archive.map(row=>row.action)],[[],['remove']]);
  await assert.rejects(service.removeMaterial('paow',material.id,{token:'a'.repeat(64)},auth),{code:'studio_forge_conflict'});
  assert.deepEqual(await service.removeMaterial('paow',material.id,{token:plan.token},auth),{removed:material.id,revision:5});
  assert.deepEqual(saves[0].next.studioMaterials,[]);
  assert.deepEqual(saves[0].next.studioVersions.map(row=>row.sequence),[1],'den sparade scenen gick med materialet');
  stored.profile.studioMaterials=[{...material,role:'table',manifest:placed}];stored.profile.studioVersions=[];
  const held=await service.materialRemovalCheck('paow',material.id);
  assert.deepEqual(held.requires.map(row=>row.code),['material_holds_placement'],'Standardbordets enda plats skyddas');
  await assert.rejects(service.removeMaterial('paow',material.id,{token:held.token},auth),{code:'studio_forge_reference_conflict'});
  stored.profile.studioMaterials=[{...material,role:'table',manifest:own}];
  const free=await service.materialRemovalCheck('paow',material.id);
  assert.deepEqual(free.requires,[],'ett annat bords enda plats hindrar inte');
  await service.removeMaterial('paow',material.id,{token:free.token},auth);assert.deepEqual(saves.at(-1).next.studioMaterials,[]);
  await assert.rejects(service.materialRemovalCheck('paow',randomUUID()),{code:'studio_forge_material_missing'});
});

test('ett bord som inte är Standardbordet tas bort med de sparade scener och dealermaterial som bara bär dess plats; Standardbordet skyddas',()=>{
  const bord={...asset('table'),sha256:'e'.repeat(64)},carrier={kind:'studio-material',id:'m1',role:'table',label:'Eget bord',sha256:bord.sha256,manifest:own};
  const other={kind:'studio-material',id:'m2',role:'table',label:'Annat',sha256:'f'.repeat(64),manifest:{...own,sha256:'f'.repeat(64)}};
  const profile={studioMaterials:[carrier,other],studioVersions:[version('v',{table:bord,manifests:{table:own}})]};
  const uses=archiveMaterialUses({profiles:[{dealerId:'vera',revision:1,profile}],dealers:[{id:'vera',label:'Vera'}],asset:bord,project:{layerAssets:[bord]}});
  assert.deepEqual(uses.map(row=>[row.versionId,row.materialId??null,row.action]),[['v',null,'remove'],[null,'m1','remove']]);
  const next=profileWithoutMaterial(profile,uses,bord);
  assert.deepEqual([next.studioVersions,next.studioMaterials.map(row=>row.id)],[[],['m2']],'dödläget är löst: scenen och platsbäraren går med bordet');
  // Samma bytes finns kvar i biblioteket under ett annat id: dess plats läses fortfarande ur dealermaterialet.
  const twin={...bord,id:randomUUID()};
  assert.deepEqual(archiveMaterialUses({profiles:[{dealerId:'vera',revision:1,profile}],asset:bord,project:{layerAssets:[bord,twin]}}).map(row=>row.materialId??row.versionId),['v']);
  // Standardbordet: scenen som ensam bär dess plats stoppar, och dealermaterialet följer aldrig med.
  const standard={...asset('table'),sha256:STANDARD},scene=version('s',{table:standard,manifests:{table:placed}});
  assert.deepEqual(archiveMaterialUses({profiles:[{dealerId:'vera',revision:1,profile:{studioMaterials:[],studioVersions:[scene]}}],asset:standard,project:{layerAssets:[standard]}})
    .map(row=>[row.versionId,row.action]),[['s','blocked']]);
  const kept=archiveMaterialUses({profiles:[{dealerId:'vera',revision:1,profile:{studioMaterials:[{...carrier,sha256:STANDARD,manifest:placed}],studioVersions:[scene]}}],asset:standard,project:{layerAssets:[standard]}});
  assert.deepEqual(kept.map(row=>[row.versionId,row.materialId??null,row.action]),[['s',null,'remove']],'platsen finns kvar i dealermaterialet, så scenen kan gå men materialet stannar');
});
