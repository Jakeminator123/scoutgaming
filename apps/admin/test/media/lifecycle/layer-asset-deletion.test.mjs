import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {partnerPostgresFixture} from '../../fixtures/partner-postgres.mjs';
import {createLayerAssetDeletion} from '../../../lib/layer-asset-deletion.mjs';
import {createStudioMediaApi} from '../../../lib/studio-media-api.mjs';
import {changeMaterialTrash} from '../../../lib/material-trash.mjs';
import {createStudioRepository} from '../../../../../packages/studio-registry/server/document-repository.mjs';
import {layerMeasurementAuthority} from '../../../../../packages/studio-registry/server/layer-measurement-authority.mjs';
import {createOperatorStore} from '../../../../../packages/operators/server/operator-store.mjs';
import {createOperatorMaterialStore} from '../../../lib/operator-material-store.mjs';
import {createDealerForgeStore} from '../../../lib/dealers/dealer-forge-store.mjs';
import {createLayerUploadService} from '../../../lib/layer-upload-service.mjs';
import {layerAssetPath,validateLayerAssetDeletion} from '../../../../../packages/presentation/contracts/layer-asset-contract.mjs';
import {createSeedProject} from '../../../../../packages/presentation/contracts/studio-model.mjs';
import {StudioStorageError} from '../../../../../packages/studio-registry/server/document-contract.mjs';
import {withPackagePresentation,readPackagePresentation} from '../../../../../packages/presentation/server/presentation-package.mjs';
import {purgeLayerAsset} from '../../../lib/cloud-media-store.mjs';
import {runtimeCatalogJsonFixture} from '../../../../../test/fixtures/runtime-media-catalog.mjs';
import {runtimeCatalogJson,runtimeCatalogRevision} from '../../../../../packages/studio-registry/server/runtime-catalog.mjs';
import {prepareRuntimeMediaImport,planRuntimeMediaImport,applyRuntimeMediaImport} from '../../../../../ops/neon-studio/runtime-media-import.mjs';
import {fileURLToPath} from 'node:url';
import {runLayerAssetLockOrderChecks} from '../../../../../test/fixtures/layer-lock-sql-checks.mjs';
import {createResourceLifecycleApi} from '../../../lib/resource-lifecycle-api.mjs';
import {resolveNativeRoomGameMaterial} from '../../../../../packages/presentation/server/native-room-game-material.mjs';
import {withNativeFilmedPlanningReadiness} from '../../../../../packages/presentation/server/native-filmed-readiness-context.mjs';
import {registeredDesignCatalog} from '../../../lib/design-preview-catalog.mjs';
import {galleryModel} from '../../../components/admin/material-gallery.mjs';
import {createDeletionClient} from '../../../components/admin/lib/deletion.mjs';

const origin='https://layer.fixture.invalid',actor='layer-admin';
const env={BLOB_READ_WRITE_TOKEN:'synthetic-private-blob'};
function asset(id='eb000000-0000-4000-8000-000000000001',overrides={}){
 const value={schemaVersion:1,id,role:'background',label:'Synthetic background',sha256:'b'.repeat(64),size:128,contentType:'image/png',width:1920,height:1080,...overrides};
 return {...value,pathname:layerAssetPath(value)};
}
function withAsset(presentation,target){
 const next=structuredClone(presentation);next.assets.push(target);
 const layer=next.lanes[0].layers.background;layer.allowed.push(target.id);layer.enabled=true;layer.default=target.id;layer.mode=target.contentType.startsWith('video/')?'video':'image';return next;
}
async function fixture(t,{active=false,published=false,target=asset(),purge=async()=>{}}={}){
 const f=await partnerPostgresFixture(t);let clock=f.config.now();const saved=await f.raw.readDocument('project'),initialBranding=(await f.direct.getCurrentPackage('north')).branding;
 await f.raw.saveDocument('project',{value:{...saved.value,layerAssets:[...(saved.value.layerAssets??[]),target]},expectedRevision:saved.revision,actor,layerMeasurementAuthority});
 // Capture the package and its exact restore source before archival; new writes must then fail closed.
 if(published){const pack=await f.direct.getCurrentPackage('north');await f.direct.publishPackage({actor,operatorId:'north',expectedRevision:pack.revision,lanes:pack.lanes,games:pack.games,tables:pack.tables,
  branding:withPackagePresentation(pack.branding,withAsset(readPackagePresentation(pack),target),{allowExtended:true})});
  const current=await f.direct.getCurrentPackage('north');await f.direct.saveBrandingDraft({actor,operatorId:'north',expectedPackageRevision:current.revision,expectedDraftRevision:0,sourcePackageRevision:current.revision,branding:current.branding});}
 if(!active){const current=await f.raw.readDocument('project');await f.raw.saveDealerLifecycle(changeMaterialTrash(current.value,{id:target.id,archived:true,now:()=>clock-16*60*1000}),{expectedRevision:current.revision,actor});}
 const purges=[],fault={provider:false,pending:false,final:false,before:null};
 const repository={...f.repository,saveLayerAssetDeletion:async(value,options)=>{
  if(fault.final&&value.layerAssetDeletions?.some(row=>row.state==='deleted'))throw Error('synthetic final failure');
  if(fault.pending&&value.layerAssetDeletions?.some(row=>row.state==='pending'))throw Error('synthetic pending failure');
  return f.repository.saveLayerAssetDeletion(value,options);
 }};
 const service=createLayerAssetDeletion({repository,mutationTransaction:f.config.presentationTransaction,env,now:()=>clock,purge:async(entry)=>{
  purges.push(structuredClone(entry));
  const persisted=await f.raw.readDocument('project');assert.equal(persisted.value.layerAssetDeletions[0].state,'pending','pending commits before provider');
  if(fault.before)await fault.before();if(fault.provider)throw Error('synthetic provider failure');
  await purge(entry);
 }});
 const body=async()=>({id:target.id,pathname:target.pathname,sha256:target.sha256,size:target.size,expectedRevision:(await f.raw.readDocument('project')).revision});
 const apply=async()=>{const input=await body(),plan=await service.check(input);return service.remove({...input,planHash:plan.planHash},{stillAuthorized:async()=>actor});};
 return {...f,service,target,purges,fault,body,apply,repository,initialBranding,advance:ms=>{clock+=ms;}};
}

test('safe layer deletion persists pending, fences stale and foreign writers, resumes provider/final failures and retains an immutable tombstone',async t=>{
 const f=await fixture(t),alias=asset('eb000000-0000-4000-8000-000000000002'),initial=await f.raw.readDocument('project');
 assert.deepEqual(await runLayerAssetLockOrderChecks({pool:f.pool,concurrency:false}),{setup:true,concurrency:false},'real SQL race setup uses an active dealer and valid ordinary media');
 await f.raw.saveDocument('project',{value:{...initial.value,layerAssets:[...(initial.value.layerAssets??[]),alias]},expectedRevision:initial.revision,actor,layerMeasurementAuthority});
 const before=await f.raw.readDocument('project'),input=await f.body(),plan=await f.service.check(input);
 assert.equal(plan.allowed,true);assert.equal((await f.raw.readDocument('project')).revision,before.revision,'check is read only');
 await assert.rejects(f.service.remove({...input,planHash:'0'.repeat(64)},{stillAuthorized:async()=>actor}),{code:'studio_conflict'});assert.equal(f.purges.length,0);
 await assert.rejects(f.service.remove({...input,planHash:plan.planHash},{stillAuthorized:async()=>{throw new StudioStorageError('studio_request_rejected',403);}}),{statusCode:403});
 f.fault.pending=true;await assert.rejects(f.apply());assert.equal((await f.raw.readDocument('project')).revision,before.revision);assert.equal(f.purges.length,0,'pending transaction rollback precedes provider');f.fault.pending=false;
 f.fault.provider=true;assert.deepEqual(await f.apply(),{deleted:true,id:f.target.id,cleanupPending:true});f.advance(16*60*1000);
 const pending=await f.raw.readDocument('project');assert.equal(pending.value.layerAssetTrash.length,0);assert.equal(pending.value.layerAssetDeletions[0].state,'pending');
 await assert.rejects(f.raw.saveDocument('project',{value:{...pending.value,layerAssetDeletions:[]},expectedRevision:pending.revision,actor}),{code:'studio_layer_asset_lifecycle_required'});
 await assert.rejects(f.raw.saveDealerLifecycle({...pending.value,layerAssetDeletions:[]},{expectedRevision:pending.revision,actor}),{code:'studio_layer_asset_lifecycle_required'});
 const late={...pending.value,layerAssets:[...(pending.value.layerAssets??[]),f.target]};delete late.layerAssetDeletions;
 await assert.rejects(f.raw.saveDocument('project',{value:late,expectedRevision:pending.revision,actor}));
 const foreign=createStudioRepository({pool:f.pool,scope:{environment:'foreign',workspaceId:'other'}});
 await assert.rejects(foreign.initializeDocument('project',{value:{...createSeedProject(),layerAssets:[f.target]},actor}),{code:'studio_layer_asset_deletion_pending'});
 await assert.rejects(foreign.initializeDocument('project',{value:{...createSeedProject(),layerAssetDeletions:pending.value.layerAssetDeletions},actor}),{code:'studio_layer_asset_lifecycle_required'});
 const pack=await f.direct.getCurrentPackage('north'),presentation=readPackagePresentation(pack);
 const changed=withAsset(presentation,f.target);
 await assert.rejects(f.direct.publishPackage({actor,operatorId:'north',expectedRevision:pack.revision,lanes:pack.lanes,games:pack.games,tables:pack.tables,branding:withPackagePresentation(pack.branding,changed,{allowExtended:true})}),{code:'studio_layer_asset_deletion_pending'});
 const materialStore=createOperatorMaterialStore({sql:f.pool,scope:f.scope,now:f.config.now});
 await assert.rejects(materialStore.appendMaterial({operatorId:'north',materialId:f.target.id,expectedRevision:0,state:'pending',source:'upload',asset:f.target,actor}),{code:'studio_layer_asset_deletion_pending'});
 const forge=createDealerForgeStore({repository:f.raw,scope:f.scope});
 await assert.rejects(forge.saveProfile('dragan',{anchors:{vila:f.target}},{actor}),{code:'studio_layer_asset_deletion_pending'});
 await assert.rejects(f.raw.assertLayerAssetsAvailable(f.target),{code:'studio_layer_asset_deletion_pending'});
 // Restore snapshots and new drafts cannot manufacture a new binding after pending.
 await assert.rejects(f.direct.saveBrandingDraft({actor,operatorId:'north',expectedPackageRevision:pack.revision,expectedDraftRevision:0,
  branding:{...pack.branding,background:f.target.id}}),{code:'studio_layer_asset_deletion_pending'});
 const prepared=structuredClone(await prepareRuntimeMediaImport({scope:f.scope,sourceRoot:fileURLToPath(new URL('../../../../../',import.meta.url))}));
 // The import is additive: keep the stored rows and add only the row that binds the pending pathname.
 const binding=runtimeCatalogJsonFixture({storage:{pathname:f.target.pathname}}),catalog=structuredClone(prepared.value);
 catalog.layout.files.push(...binding.layout.files);Object.assign(catalog.legacy.entries,binding.legacy.entries);
 prepared.value=catalog;prepared.revision=runtimeCatalogRevision(catalog);
 const review=await planRuntimeMediaImport({pool:f.pool,prepared});
 await assert.rejects(applyRuntimeMediaImport({pool:f.pool,prepared,expectedPlan:review,confirm:true,actor}),{code:'studio_layer_asset_deletion_pending'});
 // The tombstone stands, so Ta bort is done; the failed final commit only leaves the bytes to the cleanup.
 f.fault.provider=false;f.fault.final=true;assert.deepEqual(await f.apply(),{deleted:true,id:f.target.id,cleanupPending:true});assert.equal((await f.raw.readDocument('project')).value.layerAssetDeletions[0].state,'pending');
 f.fault.final=false;f.fault.before=async()=>{
  const concurrent=await f.raw.readDocument('project'),value=structuredClone(concurrent.value);value.dealers[0].label='Concurrent retained label';
  await f.raw.saveDocument('project',{value,expectedRevision:concurrent.revision,actor});
  await assert.rejects(f.raw.assertLayerAssetsAvailable(f.target),{code:'studio_layer_asset_deletion_pending'});
 };
 assert.deepEqual(await f.apply(),{deleted:true,id:f.target.id});
 const deleted=await f.raw.readDocument('project');assert.equal(deleted.value.layerAssetDeletions[0].state,'deleted');validateLayerAssetDeletion(deleted.value.layerAssetDeletions[0]);
 assert.ok(deleted.value.layerAssets.some(row=>row.id===alias.id),'same hash at a different immutable path remains usable');
 assert.equal(deleted.value.dealers[0].label,'Concurrent retained label','finalization preserves concurrent unrelated changes');
 const count=f.purges.length;await f.apply();assert.equal(f.purges.length,count,'completed retry does no provider IO');
 await assert.rejects(foreign.initializeDocument('project',{value:{...createSeedProject(),layerAssets:[f.target]},actor}),{code:'studio_layer_asset_deletion_pending'});
 assert.deepEqual(await f.raw.listLifecyclePackages(),await f.repository.listLifecyclePackages());
});

test('archived MP4 and WebM backgrounds and tables use the typed pending lifecycle and exact Blob delete',async t=>{
 for(const role of ['background','table'])for(const contentType of ['video/mp4','video/webm'])await t.test(`${role} ${contentType}`,async t=>{
  const target=asset(undefined,{role,contentType}),paths=[];
  const f=await fixture(t,{target,purge:entry=>purgeLayerAsset(entry,{env,blobClient:{del:async path=>paths.push(path)}})});
  const input=await f.body(),plan=await f.service.check(input);assert.equal(plan.allowed,true);assert.equal(plan.state,'archived');
  assert.deepEqual(plan.asset,target);assert.deepEqual(await f.apply(),{deleted:true,id:target.id});
  assert.deepEqual(paths,[target.pathname]);assert.equal(f.purges.length,1);assert.deepEqual(f.purges[0].asset,target);
  const saved=await f.raw.readDocument('project'),entry=saved.value.layerAssetDeletions[0];
  assert.equal(entry.state,'deleted');assert.deepEqual(entry.asset,target);assert.equal(saved.value.layerAssetTrash.length,0);
  await assert.rejects(f.raw.assertLayerAssetsAvailable(target),{code:'studio_layer_asset_deletion_pending'});
  await f.apply();assert.deepEqual(paths,[target.pathname],'completed retries do not delete again');
 });
});

test('failed physical SQL coverage cannot poison logical deletion of active or archived material and retry needs no manual unlock',async t=>{
 for(const active of [true,false])await t.test(active?'active':'archived',async t=>{
  const f=await fixture(t,{active}),connect=f.pool.connect.bind(f.pool);let broken=true;
  f.pool.connect=async()=>{const client=await connect();return {...client,query:(sql,...args)=>{
   if(broken&&sql.includes('studio:media-current-owners'))throw new StudioStorageError('studio_media_delete_coverage_incomplete',503);
   return client.query(sql,...args);
  },release:()=>client.release()};};
  const body=await f.body(),check=await f.service.check(body);
  assert.equal(check.allowed,true);assert.equal(check.cleanupPending,true);assert.deepEqual(check.physicalBlockers,['studio_media_delete_coverage_incomplete']);
  assert.deepEqual(await f.service.remove({...body,planHash:check.planHash},{stillAuthorized:async()=>actor}),{deleted:true,id:f.target.id,cleanupPending:true});
  const saved=await f.raw.readDocument('project');assert.equal(saved.value.layerAssetDeletions[0].state,'pending');
  assert.ok(!saved.value.layerAssets.some(row=>row.id===f.target.id));assert.ok(!saved.value.layerAssetTrash?.some(row=>row.asset.id===f.target.id));assert.equal(f.purges.length,0);
  broken=false;f.advance(16*60*1000);await f.service.drain({stillAuthorized:async()=>actor});
  assert.equal(f.purges.length,1);assert.equal((await f.raw.readDocument('project')).value.layerAssetDeletions[0].state,'deleted');
 });
});

test('active assets, stale revisions and exact identity mismatches never reach the provider; ordinary clients cannot mint tombstones',async t=>{
 const f=await fixture(t,{active:true,target:asset(undefined,{contentType:'video/mp4'})}),input=await f.body();assert.equal((await f.service.check(input)).allowed,true);
 for(const change of [{pathname:f.target.pathname+'x'},{sha256:'a'.repeat(64)},{size:129}])await assert.rejects(f.service.check({...input,...change}),{code:'studio_conflict'});
 const saved=await f.raw.readDocument('project'),next={...saved.value,layerAssetDeletions:[{asset:asset('eb000000-0000-4000-8000-000000000099'),state:'pending',requestedAt:new Date(f.config.now()).toISOString()}]};
 await assert.rejects(f.raw.saveDocument('project',{value:next,expectedRevision:saved.revision,actor}),{code:'studio_layer_asset_lifecycle_required'});
 await f.raw.saveDocument('project',{value:saved.value,expectedRevision:saved.revision,actor});await assert.rejects(f.service.check(input),{code:'studio_conflict'});assert.equal(f.purges.length,0);
});

test('frozen own packages and restore drafts do not block logical or physical layer deletion',async t=>{
 const f=await fixture(t,{published:true}),pack=await f.direct.getCurrentPackage('north'),before=structuredClone(pack);
 const check=await f.service.check(await f.body());assert.equal(check.allowed,true);assert.deepEqual(check.physicalBlockers,[]);
 assert.deepEqual(await f.apply(),{deleted:true,id:f.target.id});assert.equal(f.purges.length,1);
 assert.deepEqual(await f.direct.getCurrentPackage('north'),before);
});

test('Ta bort shows the active material environments, companies and published tables, a published table stops it (Ersätt first) and a new publication after the check is a conflict',async t=>{
 const f=await fixture(t,{active:true,published:true});
 const check=await f.service.check(await f.body());
 assert.equal(check.allowed,false);assert.deepEqual(check.requires.map(row=>row.code),['studio_material_published']);assert.equal(check.kind,'material');assert.equal(check.state,'active');
 assert.deepEqual(check.requires[0].items.map(row=>row.id).sort(),check.affects.rooms.map(row=>row.id).sort());assert.deepEqual(check.affects.archive,[]);
 assert.deepEqual(check.keeps,['journal','ledger','publicationHistory']);assert.equal(check.affects.coverage,'complete');
 assert.deepEqual(check.affects.operators,[{id:'north',name:'north'}]);
 const pack=await f.direct.getCurrentPackage('north');
 assert.deepEqual(check.affects.versions,[{operatorId:'north',packageRevision:pack.revision}]);
 assert.deepEqual(check.affects.rooms.map(row=>row.id).sort(),[f.id('north-a'),f.id('north-b')].sort());
 assert.ok(check.affects.rooms.every(row=>row.operatorId==='north'&&row.published));
 // Bolagsisolering: south's version does not show the material and is not listed.
 assert.equal(check.affects.rooms.some(row=>row.operatorId==='south'),false);
 await f.direct.publishPackage({actor,operatorId:'north',expectedRevision:pack.revision,lanes:pack.lanes,games:pack.games,tables:pack.tables,rooms:pack.rooms,branding:pack.branding});
 await assert.rejects(f.service.remove({...await f.body(),planHash:check.planHash},{stillAuthorized:async()=>actor}),{code:'studio_conflict'});
 assert.equal(f.purges.length,0);assert.ok((await f.raw.readDocument('project')).value.layerAssets.some(row=>row.id===f.target.id));
 // A fresh check still stops: the published tables keep the material until it is replaced; nothing changes.
 const current=await f.direct.getCurrentPackage('north');
 await assert.rejects(f.apply(),{code:'studio_material_published'});
 assert.deepEqual(await f.direct.getCurrentPackage('north'),current);
 assert.equal((await f.raw.readDocument('project')).value.layerAssets.some(row=>row.id===f.target.id),true);
});

test('Ta bort: a material that only saved scenes in the Archive use is removed together with them in one transaction',async t=>{
 const f=await fixture(t,{active:true}),forge=createDealerForgeStore({repository:f.raw,scope:f.scope});
 const saved=(id,sequence,title)=>({id,standardVersion:3,sequence,title,description:'',createdAt:1,requestHash:'a'.repeat(64),framing:{},background:f.target});
 const keep={id:'ee000000-0000-4000-8000-000000000003',standardVersion:3,sequence:3,title:'Utan',description:'',createdAt:1,requestHash:'a'.repeat(64),framing:{}};
 await forge.saveProfile('dragan',{studioVersions:[saved('ee000000-0000-4000-8000-000000000001',1,'Lounge vila'),saved('ee000000-0000-4000-8000-000000000002',2,'Lounge redo'),keep]},{actor});
 const check=await f.service.check(await f.body());
 assert.equal(check.allowed,true);assert.deepEqual(check.requires,[]);
 assert.deepEqual(check.affects.archive.map(row=>[row.dealerId,row.name,row.action]),[['dragan','Lounge vila','remove'],['dragan','Lounge redo','remove']]);
 assert.ok(check.physicalBlockers.includes('studio_media_in_use'),'before: the saved scenes hold the bytes');
 // A changed profile after the check is a conflict.
 const before=await forge.getProfile('dragan');await forge.saveProfile('dragan',before.profile,{expectedRevision:before.revision,actor});
 await assert.rejects(f.service.remove({...await f.body(),planHash:check.planHash},{stillAuthorized:async()=>actor}),{code:'studio_conflict'});
 assert.equal((await forge.getProfile('dragan')).profile.studioVersions.length,3);
 assert.deepEqual(await f.apply(),{deleted:true,id:f.target.id,cleanupPending:true});
 const after=await forge.getProfile('dragan');
 assert.deepEqual(after.profile.studioVersions.map(row=>[row.title,row.sequence]),[['Utan',1]]);
 assert.equal((await f.raw.readDocument('project')).value.layerAssets.some(row=>row.id===f.target.id),false);
 // The profile no longer points at the tombstone, so the dealer's next save works.
 await forge.saveProfile('dragan',after.profile,{expectedRevision:after.revision,actor});
 f.advance(16*60*1000);
 const pending=(await f.raw.readDocument('project')).value.layerAssetDeletions.find(row=>row.asset.id===f.target.id);
 const rescan=await f.service.check({id:f.target.id,pathname:f.target.pathname,sha256:f.target.sha256,size:f.target.size,expectedRevision:(await f.raw.readDocument('project')).revision});
 assert.equal(pending.state,'pending');assert.equal(rescan.physicalBlockers.includes('studio_media_in_use'),false,'nothing in the Archive holds the bytes any more');
});

test('Ta bort: a dealer profile that cannot be read stops only the material it points at, and only for that dealer',async t=>{
 const f=await fixture(t,{active:true}),forge=createDealerForgeStore({repository:f.raw,scope:f.scope});
 // paow's saved profile is invalid (a broken anchor) and does not point at the material: it changes nothing here.
 await forge.saveProfile('paow',{anchors:{vila:{pathname:'croupier/media/other.png'}}},{actor});
 const scene={id:'ee000000-0000-4000-8000-000000000011',standardVersion:3,sequence:1,title:'Lounge vila',description:'',createdAt:1,requestHash:'a'.repeat(64),framing:{},background:f.target};
 await forge.saveProfile('dragan',{studioVersions:[scene]},{actor});
 const check=await f.service.check(await f.body());
 assert.equal(check.allowed,true);assert.deepEqual(check.affects.archive.map(row=>[row.dealerId,row.action]),[['dragan','remove']]);
 // Once the invalid profile points at the material, that dealer stops the removal with a plain reason; nothing is saved.
 const broken=await forge.getProfile('paow');
 await forge.saveProfile('paow',{anchors:{vila:{pathname:f.target.pathname}}},{expectedRevision:broken.revision,actor});
 const stopped=await f.service.check(await f.body());
 assert.equal(stopped.allowed,false);assert.deepEqual(stopped.requires.map(row=>row.code),['studio_material_in_archived_scene']);
 assert.deepEqual(stopped.affects.archive.map(row=>[row.dealerId,row.versionId,row.action]),[['dragan',scene.id,'remove'],['paow',null,'blocked']]);
 assert.match(stopped.requires[0].items[0].name,/^Paow: Dealerns sparade scener kunde inte läsas/);
 await assert.rejects(f.apply(),{code:'studio_material_in_archived_scene'});
 assert.equal((await forge.getProfile('dragan')).profile.studioVersions.length,1);
 assert.ok((await f.raw.readDocument('project')).value.layerAssets.some(row=>row.id===f.target.id));
});

test('foreign owners defer physical cleanup while logical deletion succeeds, then rescan drains automatically',async t=>{
 const f=await fixture(t,{published:true,target:asset(undefined,{contentType:'video/mp4'})});
 const foreign=createStudioRepository({pool:f.pool,scope:{environment:'foreign-live',workspaceId:'other'}});
 const foreignDoc=await foreign.initializeDocument('project',{value:{...createSeedProject(),layerAssets:[f.target]},actor});
 const check=await f.service.check(await f.body());assert.equal(check.allowed,true);assert.ok(check.physicalBlockers.includes('studio_media_in_use'));
 assert.deepEqual(await f.apply(),{deleted:true,id:f.target.id,cleanupPending:true});assert.equal(f.purges.length,0);
 assert.equal((await f.raw.readDocument('project')).value.layerAssetTrash.length,0);
 await foreign.saveDealerLifecycle({...foreignDoc.value,layerAssets:[]},{expectedRevision:foreignDoc.revision,actor});
 f.advance(16*60*1000);
 const api=createStudioMediaApi({repository:f.repository,authorize:async()=>({user:actor,role:'admin',scope:f.scope}),config:{unifiedUi:true,apiBase:'/admin-app/api/admin',scope:f.scope,allowedOrigins:[origin],publicHosts:[new URL(origin).host]},layerDeletion:f.service,videoRegistry:async()=>({videos:[]})});
 const response=await api.handle(new Request(origin+'/admin-app/api/videos/rescan',{method:'POST',headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},body:'{}'}));
 assert.equal(response.status,200);assert.equal(f.purges.length,1);assert.equal((await f.raw.readDocument('project')).value.layerAssetDeletions[0].state,'deleted');
});

test('non-layer roles and malformed persisted video MIME references fail closed before pending or provider IO',async t=>{
 const f=await fixture(t,{target:asset(undefined,{role:'illustration'})}),input=await f.body();
 assert.equal((await f.service.check(input)).allowed,true,'illustrations use the same exact owned deletion contract');
 const saved=await f.raw.readDocument('project');
 for(const contentType of ['video/quicktime','application/octet-stream','video/mp4']){
  // A MIME/path mismatch is invalid even for an otherwise supported video type.
  const value=structuredClone(saved.value);value.layerAssetTrash[0].asset={...asset(),contentType};
  const service=createLayerAssetDeletion({repository:{...f.repository,readDocument:async()=>({...saved,value})},mutationTransaction:f.config.presentationTransaction,env,purge:async()=>{assert.fail('invalid media reached provider');}});
  await assert.rejects(service.check(input),{code:'studio_storage_unavailable'});
 }
 assert.equal((await f.raw.readDocument('project')).revision,saved.revision);assert.equal(f.purges.length,0);
});

test('layer Blob adapter accepts only pending lifecycle records and deletes exactly the immutable pathname',async()=>{
 const target=asset(),paths=[],entry={asset:target,state:'pending',requestedAt:'2026-11-02T00:00:00.000Z'},options={env,blobClient:{del:async path=>paths.push(path)}};
 await assert.rejects(purgeLayerAsset({...entry,state:'deleted',completedAt:entry.requestedAt},options));assert.deepEqual(paths,[]);
 await purgeLayerAsset(entry,options);assert.deepEqual(paths,[target.pathname]);
 await assert.rejects(purgeLayerAsset({...entry,asset:{...target,pathname:'croupier/media/backgrounds/'}},options));assert.equal(paths.length,1);
});

test('active and recently terminal Forge layer outputs block purge by their deterministic future ID',async t=>{
 const jobId='ed000000-0000-4000-8000-000000000001',hex=createHash('sha256').update(`dealer-forge:${jobId}:layer`).digest('hex');
 const id=`${hex.slice(0,8)}-${hex.slice(8,12)}-5${hex.slice(13,16)}-${((Number.parseInt(hex[16],16)&3)|8).toString(16)}${hex.slice(17,20)}-${hex.slice(20,32)}`;
 const f=await fixture(t,{target:asset(id)}),forge=createDealerForgeStore({repository:f.raw,scope:f.scope,now:f.config.now});
 await forge.insertJob({jobId,dealerId:'dragan',slotId:'layer/background',kind:'background',status:'committing',request:{},actor});
 const check=await f.service.check(await f.body());assert.equal(check.allowed,true);assert.ok(check.physicalBlockers.includes('studio_media_in_use'));assert.equal(f.purges.length,0);
 await forge.updateJob(jobId,{expectedStatus:'committing',status:'cancelled'});
 assert.ok((await f.service.check(await f.body())).physicalBlockers.includes('studio_media_in_use'),'terminal transition drains outstanding byte writers too');
 await f.pool.query('UPDATE croupier_studio.forge_jobs SET updated_at_ms=$3 WHERE environment_id=$1 AND workspace_id=$2 AND job_id=$4::uuid',
  [f.scope.environment,f.scope.workspaceId,f.config.now()-16*60*1000,jobId]);
 assert.equal((await f.service.check(await f.body())).allowed,true);await f.apply();
 await assert.rejects(forge.updateJob(jobId,{expectedStatus:'cancelled',status:'committing',result:{assetId:id}}),{code:'studio_layer_asset_deletion_pending'});
});

test('server archive drains an actual signed upload grant before any delete; expired commit cannot recreate the retired asset',async t=>{
 const f=await fixture(t,{active:true});let clock=f.config.now(),tokenOptions,purges=0;
 const uploads=createLayerUploadService({repository:f.repository,scope:f.scope,ticketKey:new Uint8Array(32).fill(8),env,now:()=>clock,
  clientToken:async args=>{tokenOptions=args;return 'isolated-capability';},inspectMedia:async()=>({contentType:'image/png',width:1920,height:1080})});
 const grant=await uploads.prepare({operation:'prepare',role:'background',label:'Grant-backed layer',sha256:'c'.repeat(64),size:128,contentType:'image/png',width:1920,height:1080},{actor});
 assert.equal(tokenOptions.allowOverwrite,false);assert.equal(tokenOptions.validUntil,grant.expiresAt);assert.equal(grant.expiresAt,clock+15*60*1000);
 const context={actor,request:new Request(origin+'/admin-app/api/layer-assets/upload'),stillAuthorized:async()=>true,mutationTransaction:f.config.presentationTransaction};
 await uploads.commit({operation:'commit',ticket:grant.ticket},context);
 const saved=await f.raw.readDocument('project'),target=saved.value.layerAssets.find(row=>row.id===grant.id);
 await f.raw.saveDealerLifecycle(changeMaterialTrash(saved.value,{id:target.id,archived:true,now:()=>clock}),{expectedRevision:saved.revision,actor});
 const deletion=createLayerAssetDeletion({repository:f.repository,mutationTransaction:f.config.presentationTransaction,env,now:()=>clock,purge:async()=>{purges++;}});
 const body=async()=>({id:target.id,pathname:target.pathname,sha256:target.sha256,size:target.size,expectedRevision:(await f.raw.readDocument('project')).revision});
 const early=await body(),check=await deletion.check(early);assert.ok(check.physicalBlockers.includes('studio_media_upload_grant_active'));
 assert.deepEqual(await deletion.remove({...early,planHash:check.planHash},{stillAuthorized:async()=>actor}),{deleted:true,id:target.id,cleanupPending:true});assert.equal(purges,0);
 await assert.rejects(uploads.commit({operation:'commit',ticket:grant.ticket},context),'still-valid replay cannot restore an archived asset');
 clock=grant.expiresAt+1;const input=await body(),ready=await deletion.check(input);assert.equal(ready.allowed,true);
 await deletion.remove({...input,planHash:ready.planHash},{stillAuthorized:async()=>actor});assert.equal(purges,1);
 await assert.rejects(uploads.commit({operation:'commit',ticket:grant.ticket},context),{code:'studio_upload_grant_invalid'});
 assert.equal((await f.raw.readDocument('project')).value.layerAssets.some(row=>row.id===target.id),false);
});

test('HTTP deletion retains native authorization, origin, scope and current-session reauthorization',async t=>{
 const f=await fixture(t);let session={user:actor,role:'admin',scope:f.scope};
 const api=createStudioMediaApi({repository:f.repository,authorize:async()=>session,config:{unifiedUi:true,apiBase:'/admin-app/api/admin',scope:f.scope,allowedOrigins:[origin],publicHosts:[new URL(origin).host]},
  baseOverride:'/admin-app/api/layer-assets',layerDeletion:f.service});
 async function post(action,body,headers={}){return api.handle(new Request(origin+'/admin-app/api/layer-assets/'+action,{method:'POST',headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json',...headers},body:JSON.stringify(body)}));}
 const input=await f.body();assert.equal((await post('delete-check',input,{origin:'https://foreign.invalid'})).status,403);
 for(const invalid of [null,{...session,role:'viewer'},{...session,scope:{...f.scope,workspaceId:'foreign'}}]){const before=session;session=invalid;assert.equal((await post('delete-check',input)).status,403);session=before;}
 const response=await post('delete-check',input);assert.equal(response.status,200);const plan=await response.json();assert.equal(plan.allowed,true);
 assert.equal((await post('delete',{...input,planHash:plan.planHash})).status,200);assert.equal(f.purges.length,1);
});

// En misslyckad Ta bort lämnade sidan med en gammal revision (Jakob 11 november 2026). Tombstonen var redan sparad när ett
// senare steg föll (till exempel ett lås som städkörningen höll), så dialogen sa att borttagningen inte gjordes medan
// projektets revision hade höjts, och varje följande kort nekades med "Uppgifterna har ändrats" tills sidan lästes om.
// Nu säger Ta bort att materialet är borttaget och att filen raderas senare, och nästa kort kontrolleras mot projektets
// aktuella revision; Bekräfta skickar den revision kontrollen läste.
test('Ta bort: a step failing after the tombstone says removed, and the next card goes through with the page\'s old revision',async t=>{
 const f=await fixture(t),second=asset('eb000000-0000-4000-8000-000000000003',{sha256:'d'.repeat(64),label:'Second background'});
 const saved=await f.raw.readDocument('project');
 await f.raw.saveDocument('project',{value:{...saved.value,layerAssets:[...saved.value.layerAssets,second]},expectedRevision:saved.revision,actor,layerMeasurementAuthority});
 const page=(await f.raw.readDocument('project')).revision;
 const api=createStudioMediaApi({repository:f.repository,authorize:async()=>({user:actor,role:'admin',scope:f.scope}),
  config:{unifiedUi:true,apiBase:'/admin-app/api/admin',scope:f.scope,allowedOrigins:[origin],publicHosts:[new URL(origin).host]},baseOverride:'/admin-app/api/layer-assets',layerDeletion:f.service});
 const client=createDeletionClient({fetchImpl:(path,init)=>api.handle(new Request(origin+path,{...init,headers:{...init.headers,origin,'sec-fetch-site':'same-origin'}})),
  currentRevision:async()=>(await f.raw.readDocument('project')).revision});
 const card=row=>({id:row.id,pathname:row.pathname,sha256:row.sha256,size:row.size,expectedRevision:page});
 f.fault.final=true;
 const first=await client.check('material',card(f.target));
 assert.deepEqual(await client.remove('material',card(f.target),first).then(({project,...receipt})=>receipt),{deleted:true,id:f.target.id,cleanupPending:true});
 assert.equal((await f.raw.readDocument('project')).value.layerAssetDeletions.find(row=>row.asset.id===f.target.id).state,'pending','the cleanup finishes the bytes');
 f.fault.final=false;
 assert.notEqual((await f.raw.readDocument('project')).revision,page,'the page now carries an old revision');
 const next=await client.check('material',card(second));
 assert.equal(next.allowed,true);assert.equal(next.expectedRevision,(await f.raw.readDocument('project')).revision);
 assert.deepEqual(await client.remove('material',card(second),next).then(({project,...receipt})=>receipt),{deleted:true,id:second.id,cleanupPending:true});
 assert.equal((await f.raw.readDocument('project')).value.layerAssets.some(row=>row.id===second.id),false);
 // Kontrollera igen on the first card, still with the page's revision, is a new check with a new token.
 const again=await client.check('material',card(f.target));
 assert.equal(again.state,'pending');assert.notEqual(again.planHash,first.planHash);
});

// Gamla Admin återupptog väntande raderingar varje minut; när den raderades (6 november) gjorde inget det längre, och
// Ta bort på ett aktivt material väntar alltid en kvart. Nu kör Admins skal cleanup, som säger varför och slutför.
test('a pending deletion is finished by Admin cleanup once its holder is gone, and says what holds it until then',async t=>{
 const f=await fixture(t,{active:true}),foreign=createStudioRepository({pool:f.pool,scope:{environment:'foreign-hold',workspaceId:'other'}});
 const held=await foreign.initializeDocument('project',{value:{...createSeedProject(),layerAssets:[f.target]},actor});
 assert.deepEqual(await f.apply(),{deleted:true,id:f.target.id,cleanupPending:true});assert.equal(f.purges.length,0);
 let session={user:actor,role:'admin',scope:f.scope};
 const api=createStudioMediaApi({repository:f.repository,authorize:async()=>session,config:{unifiedUi:true,apiBase:'/admin-app/api/admin',scope:f.scope,allowedOrigins:[origin],publicHosts:[new URL(origin).host]},
  baseOverride:'/admin-app/api/layer-assets',layerDeletion:f.service,videoRegistry:async()=>({assets:[]})});
 const post=(body,headers={})=>api.handle(new Request(origin+'/admin-app/api/layer-assets/cleanup',{method:'POST',headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json',...headers},body:JSON.stringify(body)}));
 assert.equal((await post({},{origin:'https://foreign.invalid'})).status,403);
 assert.equal((await post({id:'x'})).status,422);assert.equal((await post({other:1})).status,400);
 session={...session,role:'viewer'};assert.equal((await post({})).status,403);session={...session,role:'admin'};
 // Försök igen inside the quarter: the reasons and who holds the bytes.
 const early=await (await post({id:f.target.id})).json();
 assert.deepEqual(early.materials.map(row=>[row.id,row.name,row.waitingFor]),[[f.target.id,f.target.label,['studio_media_upload_grant_active','studio_media_in_use']]]);
 assert.deepEqual(early.materials[0].holders,['workspace:other']);
 assert.equal(early.clips,0);
 // The automatic run leaves it alone until the quarter has passed, and still lists it.
 assert.deepEqual((await (await post({})).json()).materials.map(row=>[row.id,row.waitingFor??null]),[[f.target.id,null]]);
 f.advance(16*60*1000);
 assert.deepEqual((await (await post({})).json()).materials.map(row=>row.waitingFor),[['studio_media_in_use']]);
 assert.equal(f.purges.length,0);assert.equal((await f.raw.readDocument('project')).value.layerAssetDeletions[0].state,'pending');
 // The holder lets go: the next automatic run finishes it, with nobody pressing anything.
 await foreign.saveDealerLifecycle({...held.value,layerAssets:[]},{expectedRevision:held.revision,actor});
 assert.deepEqual(await (await post({})).json(),{materials:[],clips:0});
 assert.equal(f.purges.length,1);assert.equal((await f.raw.readDocument('project')).value.layerAssetDeletions[0].state,'deleted');
});

test('Ta bort: a material that is only an allowed choice is released and its company is published again in the same step; a default still needs Ersätt',async t=>{
 const f=await fixture(t,{active:true}),keep=asset('eb000000-0000-4000-8000-000000000007',{sha256:'c'.repeat(64),label:'Kept background'});
 const saved=await f.raw.readDocument('project');
 await f.raw.saveDocument('project',{value:{...saved.value,layerAssets:[...saved.value.layerAssets,keep]},expectedRevision:saved.revision,actor,layerMeasurementAuthority});
 const before=await f.direct.getCurrentPackage('north'),south=await f.direct.getCurrentPackage('south');
 // north offers the target as a choice next to its default; no table shows it.
 const offered=withAsset(readPackagePresentation(before),keep);offered.assets.push(f.target);offered.lanes[0].layers.background.allowed.push(f.target.id);
 await f.direct.publishPackage({actor,operatorId:'north',expectedRevision:before.revision,lanes:before.lanes,games:before.games,tables:before.tables,
  branding:withPackagePresentation(before.branding,offered,{allowExtended:true})});
 const published=await f.direct.getCurrentPackage('north');
 const check=await f.service.check(await f.body());
 assert.equal(check.allowed,true);assert.deepEqual(check.requires,[]);
 assert.ok(check.affects.rooms.length>0&&check.affects.rooms.every(row=>row.operatorId==='north'&&row.published&&row.shows===false));
 assert.deepEqual(check.affects.republish,[{operatorId:'north',name:'north',packageRevision:published.revision}]);
 assert.deepEqual(await f.apply(),{deleted:true,id:f.target.id,cleanupPending:true});
 const after=await f.direct.getCurrentPackage('north'),presentation=readPackagePresentation(after);
 assert.equal(after.revision,published.revision+1,'the company is published again');
 assert.equal(presentation.lanes[0].layers.background.allowed.includes(f.target.id),false);assert.equal(presentation.assets.some(row=>row.id===f.target.id),false);
 assert.equal(presentation.lanes[0].layers.background.default,keep.id,'the table keeps what it shows');
 assert.deepEqual(after.tables,published.tables);
 assert.deepEqual(await f.direct.getPackage('north',published.revision),published,'publication history stays');
 assert.deepEqual(await f.direct.getCurrentPackage('south'),south,'another company is not touched');
 const journal=(await f.pool.query(`SELECT action,after_revision FROM croupier_studio.operator_audit_events WHERE environment_id=$1 AND workspace_id=$2 AND operator_id='north' AND action='package.publish' ORDER BY after_revision`,
  [f.scope.environment,f.scope.workspaceId])).rows;
 assert.equal(Number(journal.at(-1).after_revision),after.revision,'the journal has the publication');
 assert.equal((await f.raw.readDocument('project')).value.layerAssetDeletions[0].state,'pending');
 // keep is now the default on the published tables: it needs a replacement, and nothing is republished.
 const body={id:keep.id,pathname:keep.pathname,sha256:keep.sha256,size:keep.size,expectedRevision:(await f.raw.readDocument('project')).revision};
 const stopped=await f.service.check(body);
 assert.deepEqual(stopped.requires.map(row=>row.code),['studio_material_published']);assert.deepEqual(stopped.affects.republish,[]);
 await assert.rejects(f.service.remove({...body,planHash:stopped.planHash},{stillAuthorized:async()=>actor}),{code:'studio_material_published'});
 assert.deepEqual(await f.direct.getCurrentPackage('north'),after);
});

// Andra delen av Ta bort som fungerar (granskningens fynd 2–4): kontrollen och Bekräfta säger samma sak, en ändrad
// administration är en konflikt, och kortet i Material följer serverns regel (lib/material-shown.mjs).
async function offerOnly(f){
 const keep=asset('eb000000-0000-4000-8000-000000000007',{sha256:'c'.repeat(64),label:'Kept background'}),saved=await f.raw.readDocument('project');
 await f.raw.saveDocument('project',{value:{...saved.value,layerAssets:[...saved.value.layerAssets,keep]},expectedRevision:saved.revision,actor,layerMeasurementAuthority});
 const before=await f.direct.getCurrentPackage('north'),offered=withAsset(readPackagePresentation(before),keep);
 offered.assets.push(f.target);offered.lanes[0].layers.background.allowed.push(f.target.id);
 await f.direct.publishPackage({actor,operatorId:'north',expectedRevision:before.revision,lanes:before.lanes,games:before.games,tables:before.tables,
  branding:withPackagePresentation(before.branding,offered,{allowExtended:true})});
 return {keep,published:await f.direct.getCurrentPackage('north')};
}
// Admins väg för spelbordets läge (room-state), genom samma nativa grind som i partner-table-actions.test.mjs.
function roomState(f){
 const lifecycle=createResourceLifecycleApi({repository:f.repository,scope:f.scope,now:f.config.now});
 return async(roomId,state)=>{
  const body={operatorId:'north',roomId,state,expectedAdministrationRevision:(await f.raw.readDocument('administration')).revision,expectedPackageRevision:(await f.direct.getCurrentPackage('north')).revision};
  return f.config.presentationTransaction(()=>lifecycle.handlers.get('POST /admin-app/api/admin/room-state')({actor:f.admin,scope:f.scope,body}),
   {presentationDocuments:['project','administration'],presentationOperatorIds:['north'],presentationMutation:{kind:'resource-lifecycle',value:{}}});
 };
}
async function publishSettings(f,roomId){
 const current=await f.direct.getCurrentPackage('north'),room=current.rooms.find(row=>row.id===roomId);
 const material=resolveNativeRoomGameMaterial({package:current,room,language:'sv'});
 return withNativeFilmedPlanningReadiness(true,()=>f.direct.publishRoomGameConfig({actor,operatorId:'north',expectedRevision:current.revision,lanes:current.lanes,games:current.games,
  tables:current.tables,rooms:current.rooms,branding:current.branding},{roomId,gameConfig:{language:'sv',limitPreset:'prive'},material}));
}
// Kortet i Material för filen, ur samma katalog som Admins sida läser (design-preview-catalog.mjs).
async function card(f,id=f.target.id){
 const policy={readSaved:async()=>{const project=await f.raw.readDocument('project'),administration=await f.raw.readDocument('administration');
  return {project:project.value,administration:administration.value,projectRevision:project.revision,administrationRevision:administration.revision};}};
 const catalog=await registeredDesignCatalog({store:f.direct,policy}),project=(await f.raw.readDocument('project')).value;
 return galleryModel({project,rooms:catalog.administration.rooms}).items.find(row=>row.key===id);
}

test('Ta bort: a paused table with published game settings stops the check and Bekräfta alike, nothing is written; opened again it goes through',async t=>{
 const f=await fixture(t,{active:true}),tableA=f.id('north-a');await offerOnly(f);
 await publishSettings(f,tableA);
 const state=roomState(f);await state(tableA,'pending');
 const before={pack:await f.direct.getCurrentPackage('north'),project:await f.raw.readDocument('project')};
 const check=await f.service.check(await f.body());
 assert.equal(check.allowed,false);
 assert.deepEqual(check.requires.map(row=>[row.code,row.items.map(item=>item.id)]),[['studio_material_table_paused',[tableA]]]);
 assert.deepEqual(check.affects.settings,[{id:tableA,name:tableA,paused:true,operatorId:'north'}]);
 await assert.rejects(f.service.remove({...await f.body(),planHash:check.planHash},{stillAuthorized:async()=>actor}),{code:'studio_material_table_paused'});
 assert.deepEqual(await f.direct.getCurrentPackage('north'),before.pack,'no publication');
 assert.deepEqual(await f.raw.readDocument('project'),before.project,'nothing removed halfway');
 // The card says the same, with the table's name.
 const paused=await card(f);
 assert.equal(paused.remove,null);assert.match(paused.blocked,new RegExp(`^Spelbordet ${tableA} är pausat`));
 await state(tableA,'live');
 const open=await f.service.check(await f.body());
 assert.equal(open.allowed,true,JSON.stringify(open.requires));assert.ok((await card(f)).remove,'the card offers Ta bort again');
 assert.deepEqual(await f.apply(),{deleted:true,id:f.target.id,cleanupPending:true});
 const after=await f.direct.getCurrentPackage('north');
 assert.equal(readPackagePresentation(after).lanes[0].layers.background.allowed.includes(f.target.id),false);
 assert.equal(typeof after.branding.roomGameConfigVersions[tableA],'string','the open table keeps published settings');
});

test('Ta bort: an archived material, and one no current publication has, is removed without any new publication',async t=>{
 const f=await fixture(t,{active:true}),{published}=await offerOnly(f),south=await f.direct.getCurrentPackage('south');
 const loose=asset('eb000000-0000-4000-8000-000000000008',{sha256:'d'.repeat(64),label:'Loose background'});
 let saved=await f.raw.readDocument('project');
 await f.raw.saveDocument('project',{value:{...saved.value,layerAssets:[...saved.value.layerAssets,loose]},expectedRevision:saved.revision,actor,layerMeasurementAuthority});
 const body=async row=>({id:row.id,pathname:row.pathname,sha256:row.sha256,size:row.size,expectedRevision:(await f.raw.readDocument('project')).revision});
 const nowhere=await f.service.check(await body(loose));
 assert.deepEqual([nowhere.allowed,nowhere.affects.operators,nowhere.affects.republish],[true,[],[]]);
 await f.service.remove({...await body(loose),planHash:nowhere.planHash},{stillAuthorized:async()=>actor});
 assert.deepEqual(await f.direct.getCurrentPackage('north'),published,'no company is published for a material it does not have');
 // The target is offered in north's publication, then archived (the old trash): Ta bort publishes nothing.
 saved=await f.raw.readDocument('project');
 await f.raw.saveDealerLifecycle(changeMaterialTrash(saved.value,{id:f.target.id,archived:true,now:()=>f.config.now()}),{expectedRevision:saved.revision,actor});
 const archived=await f.service.check(await f.body());
 assert.deepEqual([archived.allowed,archived.state,archived.affects.operators.map(row=>row.id),archived.affects.republish],[true,'archived',['north'],[]]);
 await f.service.remove({...await f.body(),planHash:archived.planHash},{stillAuthorized:async()=>actor});
 assert.deepEqual(await f.direct.getCurrentPackage('north'),published,'the archived material leaves no new publication');
 assert.deepEqual(await f.direct.getCurrentPackage('south'),south,'another company is not touched');
 assert.equal((await f.raw.readDocument('project')).value.layerAssetDeletions.find(row=>row.asset.id===f.target.id).state,'pending');
 // The company's next publication of the same version still goes through: the retained choice blocks nothing.
 const next=await f.direct.publishPackage({actor,operatorId:'north',expectedRevision:published.revision,lanes:published.lanes,games:published.games,tables:published.tables,rooms:published.rooms,branding:published.branding});
 assert.equal(next.revision,published.revision+1);
});

test('Ta bort: a changed administration between the check and Bekräfta is a conflict, and nothing is published',async t=>{
 const f=await fixture(t,{active:true}),{published}=await offerOnly(f);
 const input=await f.body(),check=await f.service.check(input);assert.equal(check.allowed,true);
 const administration=await f.raw.readDocument('administration');
 await f.raw.saveDocument('administration',{value:{...administration.value,gameLanes:administration.value.gameLanes.map(row=>({...row,label:row.label+' ändrad'}))},
  expectedRevision:administration.revision,actor});
 await assert.rejects(f.service.remove({...input,planHash:check.planHash},{stillAuthorized:async()=>actor}),{code:'studio_conflict'});
 assert.deepEqual(await f.direct.getCurrentPackage('north'),published);
 assert.ok((await f.raw.readDocument('project')).value.layerAssets.some(row=>row.id===f.target.id));
 assert.deepEqual(await f.apply(),{deleted:true,id:f.target.id,cleanupPending:true},'a fresh check goes through');
});

test('Ta bort: the card offers Ta bort exactly when the server allows it, for an allowed choice and the company\'s and a table\'s own choice',async t=>{
 const f=await fixture(t,{active:true}),{published}=await offerOnly(f),tableB=f.id('north-b');
 const agree=async label=>{const server=await f.service.check(await f.body()),item=await card(f);
  assert.equal(Boolean(item.remove),server.allowed,`${label}: ${item.blocked} / ${JSON.stringify(server.requires)}`);return {server,item};};
 assert.equal((await agree('an allowed choice')).server.allowed,true);
 const choose=async branding=>{const current=await f.direct.getCurrentPackage('north');
  await f.direct.publishPackage({actor,operatorId:'north',expectedRevision:current.revision,lanes:current.lanes,games:current.games,tables:current.tables,branding});};
 await choose({...published.branding,background:f.target.id});
 const company=await agree('the company\'s own choice');
 assert.deepEqual(company.server.requires.map(row=>row.code),['studio_material_published']);assert.match(company.item.blocked,/Ersätt den först/);
 await choose({...published.branding,roomOverrides:{...published.branding.roomOverrides,[tableB]:{...published.branding.roomOverrides?.[tableB],background:f.target.id}}});
 const table=await agree('a table\'s own choice');
 assert.deepEqual(table.server.requires[0].items.map(row=>row.id),[tableB]);assert.equal(table.item.blocked,`Visas på spelbordet ${tableB}. Ersätt den först.`);
});

test('Ta bort: lobby media a dealer shows stops the check, Bekräfta and the card alike',async t=>{
 const target=asset('eb000000-0000-4000-8000-000000000009',{role:'portrait',contentType:'image/jpeg',width:720,height:720,label:'Dragan · lobbybild v1'});
 const f=await fixture(t,{active:true,target}),saved=await f.raw.readDocument('project');
 const value=structuredClone(saved.value);value.dealers.find(row=>row.id==='dragan').lobby={still:target.id,loop:null,source:{id:'ed000000-0000-4000-8000-000000000009',sha256:'e'.repeat(64)}};
 await f.raw.saveDocument('project',{value,expectedRevision:saved.revision,actor});
 const check=await f.service.check(await f.body());
 assert.deepEqual(check.requires.map(row=>[row.code,row.items.map(item=>item.id)]),[['studio_material_in_dealer_lobby',['dragan']]]);
 const item=await card(f);assert.equal(item.remove,null);assert.match(item.blocked,/visar den i lobbyn/);
 await assert.rejects(f.service.remove({...await f.body(),planHash:check.planHash},{stillAuthorized:async()=>actor}),{code:'studio_material_in_dealer_lobby'});
 assert.ok((await f.raw.readDocument('project')).value.layerAssets.some(row=>row.id===target.id));
});
