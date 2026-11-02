import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {partnerPostgresFixture} from '../../fixtures/partner-postgres.mjs';
import {createLayerAssetDeletion} from '../../../lib/layer-asset-deletion.mjs';
import {createStudioMediaApi} from '../../../lib/studio-media-api.mjs';
import {changeMaterialTrash} from '../../../lib/material-trash.mjs';
import {createStudioRepository} from '../../../../../packages/studio-registry/server/document-repository.mjs';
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
 const f=await partnerPostgresFixture(t),clock=f.config.now(),saved=await f.raw.readDocument('project'),initialBranding=(await f.direct.getCurrentPackage('north')).branding;
 await f.raw.saveDocument('project',{value:{...saved.value,layerAssets:[...(saved.value.layerAssets??[]),target]},expectedRevision:saved.revision,actor});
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
 return {...f,service,target,purges,fault,body,apply,repository,initialBranding};
}

test('safe layer deletion persists pending, fences stale and foreign writers, resumes provider/final failures and retains an immutable tombstone',async t=>{
 const f=await fixture(t),alias=asset('eb000000-0000-4000-8000-000000000002'),initial=await f.raw.readDocument('project');
 assert.deepEqual(await runLayerAssetLockOrderChecks({pool:f.pool,concurrency:false}),{setup:true,concurrency:false},'real SQL race setup uses an active dealer and valid ordinary media');
 await f.raw.saveDocument('project',{value:{...initial.value,layerAssets:[...(initial.value.layerAssets??[]),alias]},expectedRevision:initial.revision,actor});
 const before=await f.raw.readDocument('project'),input=await f.body(),plan=await f.service.check(input);
 assert.equal(plan.allowed,true);assert.equal((await f.raw.readDocument('project')).revision,before.revision,'check is read only');
 await assert.rejects(f.service.remove({...input,planHash:'0'.repeat(64)},{stillAuthorized:async()=>actor}),{code:'studio_conflict'});assert.equal(f.purges.length,0);
 await assert.rejects(f.service.remove({...input,planHash:plan.planHash},{stillAuthorized:async()=>{throw new StudioStorageError('studio_request_rejected',403);}}),{statusCode:403});
 f.fault.pending=true;await assert.rejects(f.apply());assert.equal((await f.raw.readDocument('project')).revision,before.revision);assert.equal(f.purges.length,0,'pending transaction rollback precedes provider');f.fault.pending=false;
 f.fault.provider=true;await assert.rejects(f.apply(),{code:'studio_layer_asset_delete_pending'});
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
 const catalog=runtimeCatalogJsonFixture({storage:{pathname:f.target.pathname}});prepared.value=catalog;prepared.revision=runtimeCatalogRevision(catalog);prepared.sourceIndexCount=catalog.blobIndex.files.length;
 const review=await planRuntimeMediaImport({pool:f.pool,prepared});
 await assert.rejects(applyRuntimeMediaImport({pool:f.pool,prepared,expectedPlan:review,confirm:true,actor}),{code:'studio_layer_asset_deletion_pending'});
 f.fault.provider=false;f.fault.final=true;await assert.rejects(f.apply());assert.equal((await f.raw.readDocument('project')).value.layerAssetDeletions[0].state,'pending');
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

test('active assets, stale revisions and exact identity mismatches never reach the provider; ordinary clients cannot mint tombstones',async t=>{
 const f=await fixture(t,{active:true,target:asset(undefined,{contentType:'video/mp4'})}),input=await f.body();assert.ok((await f.service.check(input)).blockers.includes('studio_media_archive_required'));
 await assert.rejects(f.apply(),{code:'studio_media_archive_required'});
 for(const change of [{pathname:f.target.pathname+'x'},{sha256:'a'.repeat(64)},{size:129}])await assert.rejects(f.service.check({...input,...change}),{code:'studio_conflict'});
 const saved=await f.raw.readDocument('project'),next={...saved.value,layerAssetDeletions:[{asset:asset('eb000000-0000-4000-8000-000000000099'),state:'pending',requestedAt:new Date(f.config.now()).toISOString()}]};
 await assert.rejects(f.raw.saveDocument('project',{value:next,expectedRevision:saved.revision,actor}),{code:'studio_layer_asset_lifecycle_required'});
 await f.raw.saveDocument('project',{value:saved.value,expectedRevision:saved.revision,actor});await assert.rejects(f.service.check(input),{code:'studio_conflict'});assert.equal(f.purges.length,0);
});

test('surviving frozen packages, restore drafts, foreign current documents, aliases and decoded runtime JSON block layers',async t=>{
 const f=await fixture(t,{published:true}),pack=await f.direct.getCurrentPackage('north'),presentation=readPackagePresentation(pack);
 const allowed=await f.service.check(await f.body()),staleInput=await f.body();
 await assert.rejects(f.direct.saveBrandingDraft({actor,operatorId:'north',expectedPackageRevision:pack.revision,expectedDraftRevision:1,branding:{...pack.branding,background:f.target.id}}),{code:'studio_presentation_resource_unavailable'});
 assert.ok((await f.service.check(await f.body())).blockers.includes('studio_media_in_use'),'restore draft retains its material');
 const changed=await f.raw.readDocument('project');await f.raw.saveDocument('project',{value:changed.value,expectedRevision:changed.revision,actor});
 await assert.rejects(f.service.remove({...staleInput,planHash:allowed.planHash},{stillAuthorized:async()=>actor}),{code:'studio_conflict'});
 await assert.rejects(f.direct.publishPackage({actor,operatorId:'north',expectedRevision:pack.revision,lanes:pack.lanes,games:pack.games,tables:pack.tables,
  branding:withPackagePresentation(pack.branding,presentation,{allowExtended:true})}),{code:'studio_presentation_resource_unavailable'});
 assert.ok((await f.service.check(await f.body())).blockers.includes('studio_media_published'));
 await assert.rejects(f.apply(),{code:'studio_media_published'});assert.equal(f.purges.length,0);
 // The historical package remains reachable through the saved restore source after a newer head drops its asset.
 const current=await f.direct.getCurrentPackage('north');await f.direct.publishPackage({actor,operatorId:'north',expectedRevision:current.revision,lanes:pack.lanes,games:pack.games,tables:pack.tables,branding:f.initialBranding});
 assert.ok((await f.service.check(await f.body())).blockers.includes('studio_media_published'));
 const foreign=createStudioRepository({pool:f.pool,scope:{environment:'foreign-live',workspaceId:'other'}});
 await foreign.initializeDocument('project',{value:{...createSeedProject(),layerAssets:[f.target]},actor});
 assert.ok((await f.service.check(await f.body())).blockers.includes('studio_media_in_use'));
 const catalog=runtimeCatalogJsonFixture({storage:{pathname:f.target.pathname}});
 await f.pool.query('INSERT INTO croupier_studio.runtime_media_catalogs(environment_id,workspace_id,revision,value) VALUES($1,$2,$3,$4::jsonb)',
  ['foreign-runtime','other',runtimeCatalogRevision(catalog),runtimeCatalogJson(catalog)]);
 assert.ok((await f.raw.inspectLayerAssetDeletion(f.target)).references.some(row=>row.source==='runtime-catalog'));
 const ownerScope={environment:'company-owned',workspaceId:'other'},operators=await createOperatorStore({sql:f.pool,scope:ownerScope});
 await operators.createOperator({actor,operatorId:'north',slug:'north',name:'Other company'});
 const materials=createOperatorMaterialStore({sql:f.pool,scope:ownerScope});
 await materials.appendMaterial({actor,operatorId:'north',materialId:f.target.id,expectedRevision:0,state:'pending',source:'upload',asset:f.target});
 assert.ok((await f.service.check(await f.body())).blockers.includes('studio_media_owned_elsewhere'),'all company material revisions are owners');
});

test('archived video backgrounds retained by restore drafts and frozen packages never reach Blob',async t=>{
 const f=await fixture(t,{published:true,target:asset(undefined,{contentType:'video/mp4'})}),pack=await f.direct.getCurrentPackage('north');
 await assert.rejects(f.direct.saveBrandingDraft({actor,operatorId:'north',expectedPackageRevision:pack.revision,expectedDraftRevision:1,branding:{...pack.branding,background:f.target.id}}),{code:'studio_presentation_resource_unavailable'});
 assert.ok((await f.service.check(await f.body())).blockers.includes('studio_media_in_use'));
 await assert.rejects(f.apply(),{code:'studio_media_published'});assert.equal(f.purges.length,0);
 await assert.rejects(f.direct.publishPackage({actor,operatorId:'north',expectedRevision:pack.revision,lanes:pack.lanes,games:pack.games,tables:pack.tables,
  branding:pack.branding}),{code:'studio_presentation_resource_unavailable'});
 assert.ok((await f.service.check(await f.body())).blockers.includes('studio_media_published'));
 await assert.rejects(f.apply());assert.equal(f.purges.length,0);
});

test('non-layer roles and malformed persisted video MIME references fail closed before pending or provider IO',async t=>{
 const f=await fixture(t,{target:asset(undefined,{role:'illustration'})}),input=await f.body();
 assert.deepEqual((await f.service.check(input)).blockers,['studio_invalid_media']);
 await assert.rejects(f.apply(),{code:'studio_invalid_media'});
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
 const check=await f.service.check(await f.body());assert.ok(check.blockers.includes('studio_media_in_use'));await assert.rejects(f.apply());assert.equal(f.purges.length,0);
 await forge.updateJob(jobId,{expectedStatus:'committing',status:'cancelled'});
 assert.ok((await f.service.check(await f.body())).blockers.includes('studio_media_in_use'),'terminal transition drains outstanding byte writers too');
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
 const context={actor,request:new Request(origin+'/studio/api/layer-assets/upload'),stillAuthorized:async()=>true,mutationTransaction:f.config.presentationTransaction};
 await uploads.commit({operation:'commit',ticket:grant.ticket},context);
 const saved=await f.raw.readDocument('project'),target=saved.value.layerAssets.find(row=>row.id===grant.id);
 await f.raw.saveDealerLifecycle(changeMaterialTrash(saved.value,{id:target.id,archived:true,now:()=>clock}),{expectedRevision:saved.revision,actor});
 const deletion=createLayerAssetDeletion({repository:f.repository,mutationTransaction:f.config.presentationTransaction,env,now:()=>clock,purge:async()=>{purges++;}});
 const body=async()=>({id:target.id,pathname:target.pathname,sha256:target.sha256,size:target.size,expectedRevision:(await f.raw.readDocument('project')).revision});
 const early=await body(),check=await deletion.check(early);assert.ok(check.blockers.includes('studio_media_upload_grant_active'));
 await assert.rejects(deletion.remove({...early,planHash:check.planHash},{stillAuthorized:async()=>actor}),{code:'studio_media_upload_grant_active'});assert.equal(purges,0);
 await assert.rejects(uploads.commit({operation:'commit',ticket:grant.ticket},context),'still-valid replay cannot restore an archived asset');
 clock=grant.expiresAt+1;const input=await body(),ready=await deletion.check(input);assert.equal(ready.allowed,true);
 await deletion.remove({...input,planHash:ready.planHash},{stillAuthorized:async()=>actor});assert.equal(purges,1);
 await assert.rejects(uploads.commit({operation:'commit',ticket:grant.ticket},context),{code:'studio_upload_grant_invalid'});
 assert.equal((await f.raw.readDocument('project')).value.layerAssets.some(row=>row.id===target.id),false);
});

test('HTTP deletion retains native authorization, origin, scope and current-session reauthorization',async t=>{
 const f=await fixture(t);let session={user:actor,role:'admin',scope:f.scope};
 const api=createStudioMediaApi({repository:f.repository,authorize:async()=>session,config:{unifiedUi:true,apiBase:'/studio/api/admin',scope:f.scope,allowedOrigins:[origin],publicHosts:[new URL(origin).host]},
  baseOverride:'/studio/api/layer-assets',layerDeletion:f.service});
 async function post(action,body,headers={}){return api.handle(new Request(origin+'/studio/api/layer-assets/'+action,{method:'POST',headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json',...headers},body:JSON.stringify(body)}));}
 const input=await f.body();assert.equal((await post('delete-check',input,{origin:'https://foreign.invalid'})).status,403);
 for(const invalid of [null,{...session,role:'viewer'},{...session,scope:{...f.scope,workspaceId:'foreign'}}]){const before=session;session=invalid;assert.equal((await post('delete-check',input)).status,403);session=before;}
 const response=await post('delete-check',input);assert.equal(response.status,200);const plan=await response.json();assert.equal(plan.allowed,true);
 assert.equal((await post('delete',{...input,planHash:plan.planHash})).status,200);assert.equal(f.purges.length,1);
});
