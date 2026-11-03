import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../../fixtures/standard-appearance.mjs';

for(const role of ['background','table'])test('standard '+role+' replacement uses the published reference and preserves old configs/pins',async t=>{
 const f=await fixture(t,role),reference=await f.choose(),body=await f.body(),before=await f.snapshot(),oldContext=await f.oldContext();
 const checked=await f.request('material-replace-check',body);assert.equal(checked.status,200,JSON.stringify(checked.body));
 const impact=checked.body.impact;
 assert.deepEqual(impact.standardAppearance,reference);assert.equal(impact.replacement.id,f.replacement.id);
 assert.equal(impact.retainedWindows,1);assert.equal(impact.archiveBlocked,false);
 assert.deepEqual(impact.rooms.map(row=>row.id),[f.target.room.id]);assert.deepEqual(await f.snapshot(),before,'preview writes nothing');
 const explicit=await f.request('material-replace-check',{id:body.id,replacementId:f.replacement.id,expectedRevision:body.expectedRevision});
 assert.equal(explicit.status,200);assert.notEqual(explicit.body.impact.token,impact.token);
 const wrong=await f.request('material-replace',{...body,impactToken:explicit.body.impact.token});assert.equal(wrong.status,409);
 assert.deepEqual(await f.snapshot(),before,'manual selection token cannot authorize standard fallback');
 f.failPublication();assert.equal((await f.request('material-replace',{...body,impactToken:impact.token})).status,503);
 assert.deepEqual(await f.snapshot(),before,'a publication failure rolls back project, package and configuration writes together');
 const result=await f.request('material-replace',{...body,impactToken:impact.token});assert.equal(result.status,200,JSON.stringify(result.body));
 const after=await f.snapshot();
 for(const row of before.configs)assert.deepEqual(after.configs.find(next=>next.room_id===row.room_id&&next.version===row.version),row);
 assert.deepEqual(after.pins,before.pins);assert.deepEqual(after.heads.filter(row=>row.room_id===f.source.room.id),before.heads.filter(row=>row.room_id===f.source.room.id));
 assert.deepEqual(after.packages.filter(row=>row.operator_id==='source'),before.packages.filter(row=>row.operator_id==='source'));
 const retained=await f.oldContext();assert.deepEqual(retained.config,oldContext.config,'the runtime still resolves the pinned immutable configuration');
 const project=await f.raw.readDocument('project');assert.deepEqual(project.value.standardAppearance,reference);
 assert.equal(project.value.lanes.find(row=>row.id==='target-lane').layers[role].default,f.replacement.id);
 assert.ok(project.value.layerAssets.some(row=>row.id===f.original.id),'source bytes stay available for the old pin');
 const trash=await f.request('material-trash-check',{id:f.original.id,archived:true,expectedRevision:project.revision});
 assert.equal(trash.status,200,JSON.stringify(trash.body));assert.equal(trash.body.impact.archiveBlocked,false);
 const archived=await f.request('material-trash',{id:f.original.id,archived:true,expectedRevision:project.revision,impactToken:trash.body.impact.token});
 assert.equal(archived.status,200,JSON.stringify(archived.body));
 assert.equal((await f.raw.readDocument('project')).value.layerAssets.some(row=>row.id===f.original.id),false);
 assert.deepEqual((await f.oldContext()).config,oldContext.config,'logical archival preserves the immutable game configuration');
});

test('standard fallback rejects missing source, stale plans, unknown pins and source archival',async t=>{
 const f=await fixture(t),missing=await f.body(),beforeMissing=await f.snapshot();
 assert.equal((await f.request('material-replace-check',missing)).status,409);assert.deepEqual(await f.snapshot(),beforeMissing);
 await f.choose();let body=await f.body(),preview=await f.request('material-replace-check',body);assert.equal(preview.status,200,JSON.stringify(preview.body));
 f.setActor({user:'partner',role:'operator',scope:f.scope});assert.equal((await f.request('material-replace',{...body,impactToken:preview.body.impact.token})).status,403);
 f.setActor({user:'fixture',role:'admin',scope:{...f.scope,workspaceId:'foreign'}});
 assert.equal((await f.request('material-replace',{...body,impactToken:preview.body.impact.token})).status,403);
 f.setActor({user:'fixture',role:'admin',scope:f.scope});
 await f.store.createOperator({actor:'fixture',operatorId:'new-consumer',slug:'new-consumer',name:'New consumer'});
 const beforeStale=await f.snapshot();assert.equal((await f.request('material-replace',{...body,impactToken:preview.body.impact.token})).status,409);assert.deepEqual(await f.snapshot(),beforeStale);
 await f.pool.query('UPDATE croupier_game.shared_table_rooms SET body=$2 WHERE room_id=$1',[f.target.room.id,JSON.stringify({roomId:f.target.room.id,configVersion:'missing'})]);
 const beforeUnknown=await f.snapshot();assert.equal((await f.request('material-replace-check',body)).status,503);assert.deepEqual(await f.snapshot(),beforeUnknown);
 await f.pool.query('UPDATE croupier_game.shared_table_rooms SET body=$2 WHERE room_id=$1',[f.target.room.id,f.pin]);
 const mismatched='room-config-00000000-0000-4000-8000-000000000099';
 await f.pool.query("INSERT INTO croupier_game.shared_table_configs(room_id,version,body) SELECT room_id,$2,jsonb_set(body::jsonb,'{configVersion}',to_jsonb($2::text))::text FROM croupier_game.shared_table_configs WHERE room_id=$1 AND version=$3",
  [f.target.room.id,mismatched,f.target.published.configVersion]);
 await f.pool.query('UPDATE croupier_game.shared_table_config_heads SET version=$2 WHERE room_id=$1',[f.target.room.id,mismatched]);
 const beforeUnknownHead=await f.snapshot();assert.equal((await f.request('material-replace-check',body)).status,409);
 assert.deepEqual(await f.snapshot(),beforeUnknownHead,'current heads are checked even while the old runtime pin is valid');
 await f.pool.query('UPDATE croupier_game.shared_table_config_heads SET version=$2 WHERE room_id=$1',[f.target.room.id,f.target.published.configVersion]);
 const sourceBody={id:f.replacement.id,useStandard:true,expectedRevision:body.expectedRevision};assert.equal((await f.request('material-replace-check',sourceBody)).status,409);
 body=await f.body();preview=await f.request('material-replace-check',body);assert.equal(preview.status,200,JSON.stringify(preview.body));
 const archived=await f.request('room-lifecycle',{operatorId:'source',roomId:f.source.room.id,archived:true,
  expectedPackageRevision:(await f.store.getCurrentPackage('source')).revision,expectedAdministrationRevision:(await f.raw.readDocument('administration')).revision});
 assert.equal(archived.status,200,JSON.stringify(archived.body));
 const afterArchive=await f.snapshot();assert.equal((await f.request('material-replace',{...body,impactToken:preview.body.impact.token})).status,409);
 assert.deepEqual(await f.snapshot(),afterArchive,'archived source invalidates the plan before any target write');
});

test('standard fallback cannot rotate an unrelated configured neighbour',async t=>{
 const f=await fixture(t,'background',{neighbour:true});await f.choose();const before=await f.snapshot();
 const result=await f.request('material-replace-check',await f.body());assert.equal(result.status,409,JSON.stringify(result.body));
 assert.deepEqual(await f.snapshot(),before,'the company-wide presentation hash cannot expand the reviewed target set');
});

test('the standard table never borrows the old tables calibration',async t=>{
 const f=await fixture(t,'table',{uncalibrated:true});await f.choose();const before=await f.snapshot();
 assert.equal((await f.request('material-replace-check',await f.body())).status,409);
 assert.deepEqual(await f.snapshot(),before);
});
