import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture,PNG,MP4,sha} from '../fixtures/dealer-forge-fixture.mjs';
import {validateProfile} from '../../lib/dealers/dealer-forge-catalog.mjs';
import {createDealerStudioService} from '../../lib/dealers/dealer-studio-service.mjs';
import {validateStudioVersions} from '../../lib/dealers/dealer-studio-versions.mjs';
import {createSeedProject} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {studioVersionCompatibility} from '../../lib/dealers/dealer-studio-versions.mjs';
import {MEDIA_STANDARD_V3} from '../../../../packages/presentation/contracts/media-standard-v3.mjs';
import {studioStorageFailure} from '../../../../packages/studio-registry/server/storage-contract.mjs';
import {STANDARD_FILM_BANK_ID,registeredTableStandard} from '../../../../packages/presentation/contracts/filmed-profiles/registry.mjs';

const auth={actor:'tester',stillAuthorized:async()=>true};
const draft=(patch={})=>({requestId:randomUUID(),expectedRevision:null,title:'Kevin',description:'Vit skjorta, lugnt uttryck',...patch});
const layer=(role='background')=>{const id=randomUUID(),sha256='b'.repeat(64);return {schemaVersion:1,id,role,label:'Lounge',sha256,size:48,contentType:'image/png',pathname:`croupier/media/${role==='background'?'backgrounds':'tables'}/${id}/${sha256}.png`,width:1920,height:1080};};
async function video(f,overrides={}) {
  const id=randomUUID(),sha256=sha(MP4);
  await f.repository.registerMedia({id,sha256,size:MP4.length,contentType:'video/mp4',pathname:`croupier/media/dealers/${overrides.dealerId??'paow'}/review/uploads/${id}/${sha256}.mp4`,
    classification:{dealerId:'paow',eventId:'idle.ready',kind:'idle',role:'alternative',situation:'',label:'Kandidat',notes:'',...overrides}});
  return id;
}
test('V3 freezes original image bytes, framing and description without publishing, generating or changing anchors',async()=>{
  const f=fixture(),body=draft({framing:{fit:'contain',zoom:1.3,x:.1,y:-.1}});
  const {version,revision}=await f.service.studio.create('paow',body,{...auth,imageBytes:PNG,contentType:'image/png'});
  assert.equal(revision,1);assert.equal(version.standardVersion,3);assert.equal(version.source.sha256,sha(PNG));
  assert.equal(version.source.width,1200);assert.deepEqual(version.framing,body.framing);
  assert.deepEqual(f.blobs.get(version.source.pathname),PNG);
  const response=await f.service.studio.image('paow',version.id,new Request('https://studio.test/image'));
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),PNG);
  assert.equal(f.submitted.length,0);assert.equal(f.projectSaves.length,0);assert.equal(f.registered.length,0);
  assert.deepEqual(f.store.profiles.get('paow').profile.anchors,{});
  assert.deepEqual(validateProfile(f.store.profiles.get('paow').profile).studioVersions,[version]);
});
test('lost responses retry idempotently even after refresh; changed intent cannot reuse the version ID',async()=>{
  const f=fixture(),body=draft();
  const first=await f.service.studio.create('paow',body,auth);
  assert.deepEqual(await f.service.studio.create('paow',{...body,expectedRevision:1},auth),first);
  await assert.rejects(f.service.studio.create('paow',{...body,title:'En annan',expectedRevision:1},auth),{code:'studio_forge_conflict'});
  assert.equal(f.store.profiles.get('paow').profile.studioVersions.length,1);
});
test('stale drafts cannot overwrite saved versions; a new version leaves the previous source and fields unchanged',async()=>{
  const f=fixture(),first=await f.service.studio.create('paow',draft(),{...auth,imageBytes:PNG,contentType:'image/png'});
  await assert.rejects(f.service.studio.create('paow',draft(),auth),{code:'studio_forge_conflict'});
  const second=await f.service.studio.create('paow',draft({expectedRevision:1,sourceVersionId:first.version.id,title:'Kevin · närmare',framing:{zoom:1.5}}),auth);
  const state=await f.service.studio.state('paow');assert.equal(state.versions.length,2);
  assert.deepEqual(state.versions[0],first.version);assert.deepEqual(second.version.source,first.version.source);
  assert.equal(second.version.framing.zoom,1.5);assert.equal(state.versions[0].framing.zoom,1);
});
test('revoked authorization and retired dealers cannot commit after image upload',async()=>{
  for(const reason of ['authorization','retirement']) {
    const f=fixture(),put=f.privateMedia.put;let allowed=true;
    f.privateMedia.put=async(...args)=>{await put(...args);if(reason==='authorization')allowed=false;else f.documents.get('project').value=createSeedProject();};
    await assert.rejects(f.service.studio.create('paow',draft(),{actor:'tester',stillAuthorized:async()=>allowed,imageBytes:PNG,contentType:'image/png'}),e=>['studio_request_rejected','forge_dealer_unknown'].includes(e.code));
    assert.equal(f.store.profiles.size,0);
  }
});
test('V3 accepts only this dealer\'s active video with the exact immutable bytes and current revision',async()=>{
  for(const state of ['foreign','archived','deleted','changed-during-save']) {
    const f=fixture(),id=await video(f,state==='foreign'?{dealerId:'anna-jonsson'}:{});
    if(state==='archived')f.media.get(id).classification.archived=true;
    if(state==='deleted')f.media.get(id).deletion={state:'pending'};
    if(state==='changed-during-save')f.repository.transaction=async work=>{f.media.get(id).revision='m2';return work();};
    await assert.rejects(f.service.studio.create('paow',draft({sourceMediaId:id}),auth),{code:'studio_forge_reference_conflict'});
    assert.equal(f.store.profiles.size,0);
  }
  const f=fixture(),id=await video(f),result=await f.service.studio.create('paow',draft({sourceMediaId:id}),auth);
  assert.equal(result.version.source.id,id);assert.equal(result.version.source.sha256,sha(MP4));
});
test('material snapshots are frozen and removed or changed material cannot be acquired during commit',async()=>{
  const f=fixture(),asset=layer();f.documents.get('project').value.layerAssets=[asset];
  const saved=await f.service.studio.create('paow',draft({backgroundId:asset.id}),auth);
  assert.deepEqual(saved.version.background,asset);
  f.repository.transaction=async work=>{f.documents.get('project').value.layerAssets=[];return work();};
  await assert.rejects(f.service.studio.create('paow',draft({expectedRevision:1,backgroundId:asset.id}),auth),{code:'studio_forge_reference_conflict'});
  assert.equal((await f.service.studio.state('paow')).versions.length,1);
});

test('a saved material remains readable through its version after library archival',async()=>{
  const f=fixture(),asset=layer();f.documents.get('project').value.layerAssets=[asset];f.blobs.set(asset.pathname,PNG);
  const {version}=await f.service.studio.create('paow',draft({backgroundId:asset.id}),auth);
  f.documents.get('project').value.layerAssets=[];
  const response=await f.service.studio.material('paow',version.id,'background',new Request('https://studio.test/material'));
  assert.equal(response.status,200);assert.deepEqual(Buffer.from(await response.arrayBuffer()),PNG);
  await assert.rejects(f.service.studio.material('paow',version.id,'table',new Request('https://studio.test/material')),{code:'forge_version_missing'});
  await assert.rejects(f.service.studio.material('anna-jonsson',version.id,'background',new Request('https://studio.test/material')),{code:'forge_dealer_unknown'});
});
test('invalid, empty, mixed or invented source requests never create a candidate',async()=>{
  for(const patch of [{description:''},{sourceMediaId:'https://evil.test/video.mp4'},{sourceVersionId:randomUUID()},{framing:{zoom:Infinity}},{expectedRevision:undefined},{source:{pathname:'anything'}}]) {
    const f=fixture();await assert.rejects(f.service.studio.create('paow',draft(patch),auth));assert.equal(f.store.profiles.size,0);
  }
  const f=fixture();await assert.rejects(f.service.studio.create('paow',draft({sourceMediaId:randomUUID()}),{...auth,imageBytes:PNG,contentType:'image/png'}));
  assert.equal(f.blobs.size,0);assert.throws(()=>validateStudioVersions([{standardVersion:2}]));
});

test('a V3 declaration must match its exact source and cannot manufacture a calibration pass',async()=>{
  const f=fixture(),manifest={schemaVersion:1,standard:MEDIA_STANDARD_V3,kind:'dealer-reference',assetVersion:randomUUID(),sha256:sha(PNG),size:PNG.length,contentType:'image/png',width:1200,height:800,
    binding:{sceneCanvas:{width:1920,height:1080},calibrationId:'claimed-calibration'}};
  await assert.rejects(f.service.studio.create('paow',draft({manifests:{source:{...manifest,sha256:'f'.repeat(64)}}}),{...auth,imageBytes:PNG,contentType:'image/png'}),{code:'forge_invalid_version'});
  assert.equal(f.blobs.size,0,'invalid metadata does not store unused source bytes');
  const result=await f.service.studio.create('paow',draft({manifests:{source:manifest}}),{...auth,imageBytes:PNG,contentType:'image/png'});
  assert.equal(result.version.manifests.source.assetVersion,manifest.assetVersion);
  const report=studioVersionCompatibility(result.version).source;
  assert.equal(report.status,'unverified');assert.equal(report.checks.find(row=>row.id==='sha256').status,'passed');
  assert.equal(report.checks.find(row=>row.id==='binding.calibrationId').status,'unverified');
  assert.equal(studioVersionCompatibility({...result.version,manifests:undefined}).source.status,'unverified');
  await assert.rejects(f.service.studio.create('paow',draft({expectedRevision:1,sourceVersionId:result.version.id,manifests:{source:{...manifest,binding:{...manifest.binding,calibrationId:'different'}}}}),auth),{code:'forge_invalid_version'});
});

test('source image inspection rejects a truncated pixel payload and preserves EXIF dimensions without changing bytes',async()=>{
  const sharp=(await import('sharp')).default,{inspectStudioImage}=await import('../../lib/dealers/dealer-forge-images.mjs');
  const bytes=await sharp({create:{width:40,height:60,channels:3,background:'#779988'}}).jpeg().withMetadata({orientation:6}).toBuffer();
  assert.deepEqual(await inspectStudioImage(bytes,'image/jpeg'),{width:60,height:40});
  await assert.rejects(inspectStudioImage(bytes.subarray(0,Math.floor(bytes.length*.9)),'image/jpeg'));
});

const materialDraft=(role,patch={})=>({requestId:randomUUID(),expectedRevision:null,label:'Material '+role,role,...patch});
const materialManifest=(kind,tableId='table-a')=>({schemaVersion:1,standard:MEDIA_STANDARD_V3,kind,assetVersion:randomUUID(),sha256:sha(PNG),size:PNG.length,contentType:'image/png',width:1200,height:800,
  binding:{sceneCanvas:{width:1920,height:1080},tableId,transform:[1,0,0,1,200,100]}});
test('private material versions retain exact bytes and manifests without registering playable layers',async()=>{
  const f=fixture(),request=materialDraft('chair',{manifest:materialManifest('chair')});
  const saved=await f.service.studio.createMaterial('paow',request,{...auth,imageBytes:PNG,contentType:'image/png'});
  assert.deepEqual(f.blobs.get(saved.material.pathname),PNG);assert.equal(saved.revision,1);
  assert.deepEqual((await f.service.studio.state('paow')).materials,[saved.material]);
  assert.deepEqual(await f.service.studio.createMaterial('paow',{...request,expectedRevision:1},{...auth,imageBytes:PNG,contentType:'image/png'}),saved);
  await assert.rejects(f.service.studio.createMaterial('paow',{...request,label:'Changed'},{...auth,imageBytes:PNG,contentType:'image/png'}),{code:'studio_forge_conflict'});
  assert.equal(f.projectSaves.length,0);assert.equal(f.submitted.length,0);assert.equal(f.registered.length,0);
  assert.deepEqual(validateProfile(f.store.profiles.get('paow').profile).studioMaterials,[saved.material]);
  const response=await f.service.studio.materialImage('paow',saved.material.id,new Request('https://studio.test/material'));
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),PNG);
});
test('material writes fail closed on stale revisions, forged bytes, changed authorization and retired dealers',async()=>{
  for(const reason of ['revision','hash','role','authorization','retirement']){
    const f=fixture(),request=materialDraft('table',{manifest:materialManifest('table')});
    if(reason==='revision')request.expectedRevision=99;
    if(reason==='hash')request.manifest.sha256='a'.repeat(64);
    if(reason==='role')request.manifest.kind='chair';
    let allowed=true;const put=f.privateMedia.put;
    f.privateMedia.put=async(...args)=>{await put(...args);if(reason==='authorization')allowed=false;if(reason==='retirement')f.documents.get('project').value=createSeedProject();};
    await assert.rejects(f.service.studio.createMaterial('paow',request,{actor:'tester',stillAuthorized:async()=>allowed,imageBytes:PNG,contentType:'image/png'}));
    assert.equal(f.store.profiles.size,0);
    if(['revision','hash','role'].includes(reason))assert.equal(f.blobs.size,0);
  }
});
test('dealer versions freeze a table and chair pair and distinguish incompatible bindings from unverified placement',async()=>{
  const f=fixture(),image={...auth,imageBytes:PNG,contentType:'image/png'};
  const table=await f.service.studio.createMaterial('paow',materialDraft('table',{manifest:materialManifest('table')}),image);
  const chair=await f.service.studio.createMaterial('paow',materialDraft('chair',{expectedRevision:1,manifest:materialManifest('chair','other-table')}),image);
  const {version}=await f.service.studio.create('paow',draft({expectedRevision:2,description:'',tableId:table.material.id,chairId:chair.material.id}),auth);
  assert.deepEqual(version.table,table.material);assert.deepEqual(version.chair,chair.material);
  const report=studioVersionCompatibility(version).chair;
  assert.equal(report.status,'failed');assert.equal(report.checks.find(row=>row.id==='binding.tableId').status,'failed');
  assert.equal(report.checks.find(row=>row.id==='placement').status,'unverified');
  await assert.rejects(f.service.studio.create('paow',draft({expectedRevision:3,chairId:chair.material.id,manifests:{chair:{...chair.material.manifest,assetVersion:randomUUID()}}}),auth),{code:'forge_invalid_version'});
  assert.equal((await f.service.studio.material('paow',version.id,'chair',new Request('https://studio.test/material'))).status,200);
});

test('Studio refuses audible or unmeasured video even when a client manifest claims silence',async()=>{
  for(const hasAudio of [true,undefined]){
    const f=fixture({inspectVideo:async()=>({width:720,height:1280,video:{hasAudio}})}),id=await video(f);
    const manifest={schemaVersion:1,standard:MEDIA_STANDARD_V3,kind:'dealer-video',assetVersion:randomUUID(),sha256:sha(MP4),size:MP4.length,contentType:'video/mp4',width:720,height:1280,
      video:{fps:24,frames:120,durationMs:5000,hasAudio:false},binding:{sceneCanvas:{width:1920,height:1080}}};
    await assert.rejects(f.service.studio.create('paow',draft({sourceMediaId:id,manifests:{source:manifest}}),auth),{code:hasAudio===true?'forge_video_has_audio':'forge_video_unverified'});
    assert.equal(f.store.profiles.size,0);
  }
});
test('video measurements are immutable snapshot facts and copy must still pass silence and fresh authorization',async()=>{
  let audible=false;
  const f=fixture({inspectVideo:async()=>({width:720,height:1280,video:{hasAudio:audible,fps:24,frames:48,durationMs:2000}})}),id=await video(f);
  const first=await f.service.studio.create('paow',draft({sourceMediaId:id}),auth);
  assert.deepEqual(first.version.source.video,{hasAudio:false,fps:24,frames:48,durationMs:2000});
  audible=true;
  await assert.rejects(f.service.studio.create('paow',draft({expectedRevision:1,sourceVersionId:first.version.id}),auth),{code:'forge_video_has_audio'});
  assert.equal((await f.service.studio.state('paow')).versions.length,1);
});

test('Ta bort: kontrollen listar det som blir kvar och raderingen tar bara versionen, med token och nya löpnummer',async()=>{
  const f=fixture(),first=await f.service.studio.create('paow',draft({title:'Ett'}),{...auth,imageBytes:PNG,contentType:'image/png'});
  const second=await f.service.studio.create('paow',draft({expectedRevision:first.revision,title:'Två',sourceVersionId:first.version.id}),auth);
  const third=await f.service.studio.create('paow',draft({expectedRevision:second.revision,title:'Tre',sourceVersionId:first.version.id}),auth);
  const plan=await f.service.studio.removalCheck('paow',second.version.id);
  assert.deepEqual([plan.version.title,plan.requires,plan.source],['Två',[],'image']);
  await assert.rejects(f.service.studio.removeVersion('paow',second.version.id,{token:'a'.repeat(64)},auth),{code:'studio_forge_conflict'},'en påhittad token stoppas');
  await assert.rejects(f.service.studio.removeVersion('paow',second.version.id,{token:plan.token,extra:1},auth),{code:'forge_invalid_version'});
  await assert.rejects(f.service.studio.removeVersion('paow',second.version.id,{token:plan.token},{actor:'tester',stillAuthorized:async()=>false}),{code:'studio_request_rejected'});
  const done=await f.service.studio.removeVersion('paow',second.version.id,{token:plan.token},auth);
  assert.equal(done.removed,second.version.id);
  const state=await f.service.studio.state('paow');
  assert.deepEqual(state.versions.map(row=>[row.id,row.title,row.sequence]),[[first.version.id,'Ett',1],[third.version.id,'Tre',2]]);
  assert.deepEqual(state.versions[1].source,first.version.source,'en version som delar källan behåller den');
  assert.equal(f.blobs.has(first.version.source.pathname),true,'filen i Blob rörs inte');
  await assert.rejects(f.service.studio.removeVersion('paow',second.version.id,{token:plan.token},auth),{code:'studio_forge_version_missing'});
  const next=await f.service.studio.create('paow',draft({expectedRevision:done.revision,title:'Fyra',sourceVersionId:first.version.id}),auth);
  assert.equal(next.version.sequence,3,'nästa version får nästa lediga nummer');
});

test('Ta bort: stoppen når användaren genom transaktionens felfilter, med kod, status och text',async()=>{
  const f=fixture(),first=await f.service.studio.create('paow',draft({title:'Ett'}),{...auth,imageBytes:PNG,contentType:'image/png'}),id=first.version.id,real=f.repository.transaction;
  f.repository.transaction=async work=>{try{return await real(work);}catch(error){throw studioStorageFailure(error);}};
  const refused=(code,statusCode,text)=>error=>error.code===code&&error.statusCode===statusCode&&text.test(error.detail);
  await assert.rejects(f.service.studio.removeVersion('paow',id,{token:'a'.repeat(64)},auth),refused('studio_forge_conflict',409,/har ändrats/));
  await assert.rejects(f.service.studio.removeVersion('paow',randomUUID(),{token:'a'.repeat(64)},auth),refused('studio_forge_version_missing',404,/finns inte/));
  f.documents.set('administration',{revision:'adm-1',value:{rooms:[{id:'bord',source:id}]}});
  const {token}=await f.service.studio.removalCheck('paow',id);
  await assert.rejects(f.service.studio.removeVersion('paow',id,{token},auth),refused('studio_forge_reference_conflict',409,/spelbord pekar/));
});

test('Ta bort: en gammal kontroll räknas inte när dealern eller projektet ändrats',async()=>{
  const f=fixture(),first=await f.service.studio.create('paow',draft({title:'Ett'}),{...auth,imageBytes:PNG,contentType:'image/png'});
  const plan=await f.service.studio.removalCheck('paow',first.version.id);
  await f.service.studio.create('paow',draft({expectedRevision:first.revision,title:'Två',sourceVersionId:first.version.id}),auth);
  await assert.rejects(f.service.studio.removeVersion('paow',first.version.id,{token:plan.token},auth),{code:'studio_forge_conflict'});
  const fresh=await f.service.studio.removalCheck('paow',first.version.id);
  f.documents.set('project',{...f.documents.get('project'),revision:'rev-2'});
  await assert.rejects(f.service.studio.removeVersion('paow',first.version.id,{token:fresh.token},auth),{code:'studio_forge_conflict'});
});

test('Ta bort: det som pekar på versionen stoppar, och J3-placeringen i materialet räcker som reserv',async()=>{
  const f=fixture(),first=await f.service.studio.create('paow',draft({title:'Ett'}),{...auth,imageBytes:PNG,contentType:'image/png'}),id=first.version.id;
  f.documents.set('administration',{revision:'adm-1',value:{rooms:[{id:'bord',source:id}]}});
  const pointed=await f.service.studio.removalCheck('paow',id);
  assert.deepEqual(pointed.requires.map(row=>row.code),['version_in_administration']);
  await assert.rejects(f.service.studio.removeVersion('paow',id,{token:pointed.token},auth),{code:'studio_forge_reference_conflict'});
  f.documents.delete('administration');
  // Bara Standardbordets plats (filmbankens sha256) skyddas; ett annat bords plats går med versionen.
  const stored=f.store.profiles.get('paow'),table={kind:'table',sha256:registeredTableStandard(STANDARD_FILM_BANK_ID).tableSha256,placements:[{}]};
  const holder=profile=>({...stored,profile});
  const service=createDealerStudioService({repository:f.repository,ensureReady:async()=>{},project:async()=>f.documents.get('project'),dealerOf:(value,dealerId)=>value.dealers.find(row=>row.id===dealerId),
    profileOf:async()=>holder(service.profile)});
  service.profile={...stored.profile,studioVersions:stored.profile.studioVersions.map(row=>({...row,manifests:{table:{...table,sha256:'c'.repeat(64)}}}))};
  assert.deepEqual((await service.removalCheck('paow',id)).requires,[],'ett annat bords enda plats hindrar inte');
  service.profile={...stored.profile,studioVersions:stored.profile.studioVersions.map(row=>({...row,manifests:{table}}))};
  assert.deepEqual((await service.removalCheck('paow',id)).requires.map(row=>row.code),['version_holds_placement'],'Standardbordets enda placering får inte försvinna');
  service.profile={...service.profile,studioMaterials:[{id:'j3',role:'table',manifest:table}]};
  assert.deepEqual((await service.removalCheck('paow',id)).requires,[],'materialet bär placeringen och rörs inte');
});
