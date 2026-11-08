import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../../fixtures/standard-appearance.mjs';
import {createFrozenDealerPresentationContext,createFrozenDealerContextReader} from '../../../../../packages/presentation/server/frozen-dealer-presentation.mjs';
import {createActiveRoomPresentationContext} from '../../../../../services/game/shared-room/shared-room-presentation-context.mjs';
import {readPackagePresentation} from '../../../../../packages/presentation/server/presentation-package.mjs';
import {packageRoomAuthority} from '../../../../../packages/presentation/server/package-rooms.mjs';
import {assertPublishedRoomGameConfig} from '../../../../../packages/presentation/server/room-game-publication.mjs';
import {createPermanentDeletionApi} from '../../../lib/permanent-deletion-api.mjs';
import {archiveOperatorInStore,archiveRoomInStore} from '../../fixtures/archived-lifecycle.mjs';

const body={kind:'composition',id:'target-lane',useStandard:true};
const apply=(f,check)=>f.request('resource-delete',{...body,token:check.token,confirmName:check.name});

// Company packages over 30 720 characters (Nytt spelbord with v50 and the fixture's Studio 026) are
// rewritable at their own size: the scene retirement's check and replacement never answer 413.
test('scene retirement of a published package over 30720 characters checks and applies without 413',async t=>{
 const f=await fixture(t,'background',{large:true,runtimeVersion:50});await f.choose();
 const before=await f.store.getCurrentPackage('target');
 assert.ok(before.branding._scoutPresentation.data.length>30720,'the fixture package is over the legacy limit');
 const checked=await f.request('resource-delete-check',body);assert.equal(checked.status,200,JSON.stringify(checked.body));
 const result=await apply(f,checked.body);assert.equal(result.status,200,JSON.stringify(result.body));
 const current=await f.store.getCurrentPackage('target');
 assert.ok(current.revision>before.revision);assert.ok(current.branding._scoutPresentation.data.length>30720);
 assert.equal(readPackagePresentation(current).lanes.some(lane=>lane.id===body.id),false);
});

test('scene retirement switches only its consumers and preserves immutable configs, pins and media',async t=>{
 const f=await fixture(t,'background',{differentDealer:true});const reference=await f.choose(),before=await f.snapshot();
 const checked=await f.request('resource-delete-check',body);assert.equal(checked.status,200,JSON.stringify(checked.body));
 const check=checked.body;assert.equal(check.allowed,true);assert.deepEqual(check.replacement.standardAppearance,reference);
 assert.deepEqual(check.replacement.rooms.map(row=>row.id),[f.target.room.id]);assert.equal(check.replacement.retainedWindows,1);
 const savedRoom=(await f.raw.readDocument('administration')).value.rooms.find(row=>row.id===f.target.room.id);
 assert.deepEqual(check.affects.rooms.map(({id,state,published})=>({id,state,published})),[{id:f.target.room.id,state:savedRoom.state,published:true}],'the consequence shows the saved room state');
 assert.deepEqual(await f.snapshot(),before,'preview does not write');
 const ordinary=await f.request('resource-delete-check',{kind:'composition',id:body.id});assert.equal(ordinary.status,200);
 assert.equal((await apply(f,{...check,token:ordinary.body.token})).status,409,'ordinary deletion cannot authorize replacement');
 f.failPublication();assert.equal((await apply(f,check)).status,503);assert.deepEqual(await f.snapshot(),before,'rollback includes administration, project, packages, heads');
 const result=await apply(f,check);assert.equal(result.status,200,JSON.stringify(result.body));
 const after=await f.snapshot();
 assert.deepEqual(after.pins,before.pins);
 for(const row of before.configs)assert.deepEqual(after.configs.find(next=>next.room_id===row.room_id&&next.version===row.version),row);
 for(const row of before.packages)assert.deepEqual(after.packages.find(next=>next.operator_id===row.operator_id&&next.package_revision===row.package_revision),row);
 assert.deepEqual(after.heads.filter(row=>row.room_id===f.source.room.id),before.heads.filter(row=>row.room_id===f.source.room.id));
 assert.deepEqual(after.packages.filter(row=>row.operator_id==='source'),before.packages.filter(row=>row.operator_id==='source'));
 const project=(await f.raw.readDocument('project')).value;
 assert.equal(project.lanes.some(lane=>lane.id===body.id),false);assert.deepEqual(project.standardAppearance,reference);
 assert.equal(project.layerAssets.length,2,'original assets remain available');
 const current=await f.store.getCurrentPackage('target');
 assert.equal(current.rooms[0].presentationLaneId,reference.presentationLaneId);
 const old=await f.oldContext();assert.equal(old.config.configVersion,f.target.published.configVersion);
 assert.equal(packageRoomAuthority(old.saved.package,old.saved.roomAuthorityPackage)[0].presentationLaneId,body.id);
 const next=(await f.pool.query('SELECT body FROM croupier_game.shared_table_configs WHERE room_id=$1 AND version=$2',
  [f.target.room.id,current.branding.roomGameConfigVersions[f.target.room.id]])).rows[0].body;
 const config=typeof next==='string'?JSON.parse(next):next;
 assert.equal(config.presentationLaneId,reference.presentationLaneId);
 assert.equal(old.context.dealerId,'dragan');assert.equal(config.material.dealerId,'paow');
 const playback=createFrozenDealerPresentationContext({readCurrentContext:async()=>old.saved,readPresentation:readPackagePresentation,privateMedia:async()=>{throw Error('No provider request expected');}});
 const resolved=await playback.resolve(old.context);assert.equal(resolved.context.dealerId,'dragan');
 const active=createActiveRoomPresentationContext({...old,privateMedia:async()=>{throw Error('No provider request expected');}});
 assert.equal((await active.selection()).dealer,'dragan','the actual engine-pinned selector keeps its old dealer');
 const ordinaryReader=createFrozenDealerPresentationContext({readCurrentContext:createFrozenDealerContextReader({pool:f.pool,scope:f.scope}),
  readPresentation:readPackagePresentation,privateMedia:async()=>{throw Error('No provider request expected');}});
 await assert.rejects(ordinaryReader.resolve(old.context),error=>error.statusCode===409,'a caller-supplied old package version cannot obtain the engine pin authority');
 for(const key of ['language','limitPreset','limits','chips','betMs','actionMs','refill'])assert.deepEqual(config[key],old.config[key]);
 f.setSession(null);await assert.rejects(f.oldContext());
});

test('scene retirement rejects wrong scope, source deletion, neighbours and changed plans without writes',async t=>{
 const f=await fixture(t);await f.choose();const before=await f.snapshot();
 for(const actor of [{user:'partner',role:'partner',scope:f.scope},{user:'admin',role:'admin',scope:{...f.scope,workspaceId:'other'}}]){
  f.setActor(actor);assert.equal((await f.request('resource-delete-check',body)).status,403);
 }
 f.setActor({user:'fixture',role:'admin',scope:f.scope});
 assert.equal((await f.request('resource-delete-check',{...body,id:'standard-lane'})).status,409);
 assert.equal((await f.request('resource-delete-check',{kind:'composition',id:'standard-lane'})).body.allowed,false);
 assert.deepEqual(await f.snapshot(),before);
 const checked=await f.request('resource-delete-check',body);assert.equal(checked.status,200);
 await f.create('target','target-lane');const changed=await f.snapshot();
 assert.equal((await apply(f,checked.body)).status,409);assert.deepEqual(await f.snapshot(),changed);
 const neighbour=await fixture(t,'background',{neighbour:true});await neighbour.choose();const stable=await neighbour.snapshot();
 assert.equal((await neighbour.request('resource-delete-check',body)).status,409);assert.deepEqual(await neighbour.snapshot(),stable);
});

for(const revoke of ['room','operator','archive'])test('old source package cannot undo current '+revoke+' revocation after scene retirement',async t=>{
 const f=await fixture(t);await f.choose();const check=await f.request('resource-delete-check',body);
 assert.equal(check.status,200);assert.equal((await apply(f,check.body)).status,200);
 const pack=await f.store.getCurrentPackage('target'),admin=await f.raw.readDocument('administration');
 const result=revoke==='room'?await f.request('room-state',{operatorId:'target',roomId:f.target.room.id,state:'pending',expectedAdministrationRevision:admin.revision,expectedPackageRevision:pack.revision})
  // Old archived state (the lifecycle endpoints are gone): written directly in the store.
  :{status:200,body:revoke==='operator'?await archiveOperatorInStore({repository:f.raw,operatorId:'target'})
   :await archiveRoomInStore({repository:f.raw,operatorId:'target',roomId:f.target.room.id})};
 assert.equal(result.status,200,JSON.stringify(result.body));await assert.rejects(f.oldContext());
});

test('source changed while acquiring locks and pre-023 frozen pins refuse scene retirement',async t=>{
 const f=await fixture(t);await f.choose();const before=await f.snapshot();
 // PGlite uses one backend. Inject the competing state at the exact lock
 // boundary; the post-lock read must reject it before constructing a plan.
 f.onNextOperatorLock(query=>query('UPDATE croupier_studio.operators SET status=$1 WHERE operator_id=$2',['suspended','source']));
 assert.equal((await f.request('resource-delete-check',body)).status,409);
 assert.deepEqual(await f.snapshot(),before,'rejected plan rolls back the synthetic interleaving');
 await f.create('target','target-lane');
 await f.pool.query('UPDATE croupier_studio.operator_packages SET rooms=NULL WHERE operator_id=$1 AND package_revision=$2',['target',f.target.packageRevision]);
 const legacy=await f.snapshot();assert.equal((await f.request('resource-delete-check',body)).status,409);
 assert.deepEqual(await f.snapshot(),legacy,'legacy frozen source cannot borrow the new scene binding');
});

test('v37 runtime cannot authorize the new scene transition',async t=>{
 const f=await fixture(t,'background',{runtimeVersion:37});await f.choose();const before=await f.snapshot();
 const response=await f.request('resource-delete-check',body);assert.equal(response.status,503,JSON.stringify(response.body));
 assert.deepEqual(await f.snapshot(),before);
});

test('an unconfigured neighbour cannot inherit changed standard defaults',async t=>{
 const f=await fixture(t,'background',{neighbour:'unconfigured'});await f.choose();const before=await f.snapshot();
 const response=await f.request('resource-delete-check',body);assert.equal(response.status,409);
 assert.equal(response.body.code,'studio_scene_replacement_scope_conflict');assert.deepEqual(await f.snapshot(),before);
});

test('valid legacy non-native material is refused before confirmation and rechecked by the locked apply handler',async t=>{
 const f=await fixture(t);await f.choose();const preview=await f.request('resource-delete-check',body);
 assert.equal(preview.status,200);assert.equal(preview.body.allowed,true);
 const current=await f.oldContext(),legacy=structuredClone(current.config);
 legacy.material.revision='legacy-scene-material-1';delete legacy.material.film;
 const pack=current.saved.package,room=pack.rooms.find(row=>row.id===f.target.room.id);
 assertPublishedRoomGameConfig(legacy,{version:legacy.configVersion,pack,room});
 await f.pool.query('UPDATE croupier_game.shared_table_configs SET body=$1 WHERE room_id=$2 AND version=$3',
  [JSON.stringify(legacy),room.id,legacy.configVersion]);
 assert.equal((await f.oldContext()).config.material.revision,legacy.material.revision,'the legacy configuration remains valid and playable');
 const before=await f.snapshot(),code='studio_scene_replacement_material_incompatible';
 const checked=await f.request('resource-delete-check',body);assert.equal(checked.status,409);assert.equal(checked.body.code,code);
 assert.equal(checked.body.allowed,undefined,'no actionable confirmation is returned');
 const attempted=await apply(f,preview.body);assert.equal(attempted.status,409);assert.equal(attempted.body.code,code);
 const direct=createPermanentDeletionApi({repository:f.raw,scope:f.scope}).handlers.get('POST /admin-app/api/admin/resource-delete');
 await assert.rejects(direct({actor:{user:'fixture',role:'admin'},scope:f.scope,
  body:{...body,token:preview.body.token,confirmName:preview.body.name}}),error=>error.code===code&&error.statusCode===409);
 assert.deepEqual(await f.snapshot(),before,'check and both apply paths preserve documents, packages, config heads and pins');
});
