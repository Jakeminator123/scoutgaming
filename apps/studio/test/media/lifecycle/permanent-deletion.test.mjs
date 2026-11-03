// Radera permanent (bolag, spelbord, scenmallar) på riktig PostgreSQL-SQL (PGlite, en session):
// produktens Studio-repository, operatörsbutik och Admin-API:t med den nativa grinden.
// Bolagen north och south har publicerade paket och spelbord (partner-postgres-fixturen).
// Syntetiska data; ingen produktionsdatabas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {partnerPostgresFixture} from '../../fixtures/partner-postgres.mjs';
import {createResourceLifecycleApi} from '../../../lib/resource-lifecycle-api.mjs';
import {createPermanentDeletionApi} from '../../../lib/permanent-deletion-api.mjs';
import {createStudioAdminApi} from '../../../lib/studio-admin-api.mjs';
import {readOperatorLifecycle,withOperatorLifecycle} from '../../../../../packages/operators/server/operator-lifecycle.mjs';
import {STANDARD_OPERATOR_ROLES} from '../../../lib/operator-admin-api.mjs';
import {addDealer} from '../../../../../packages/presentation/contracts/studio-model.mjs';
import {createRetainedStudioMedia,RETAINED_BANK_VARIANTS} from '../../../../../packages/studio-registry/server/document-contract.mjs';
import {createStudioRepository} from '../../../../../packages/studio-registry/server/document-repository.mjs';
import {changeDealerLifecycle,checkDealerArchive} from '../../../lib/dealers/dealer-lifecycle.mjs';
import {createStudioMediaDeletion} from '../../../lib/studio-media-deletion.mjs';
import {runtimeCatalogJsonFixture} from '../../../../../test/fixtures/runtime-media-catalog.mjs';
import {runtimeCatalogJson,runtimeCatalogRevision,validateRuntimeMediaCatalog} from '../../../../../packages/studio-registry/server/runtime-catalog.mjs';

const origin='https://admin.fixture.invalid';
async function fixture(t,role='admin'){
 const f=await partnerPostgresFixture(t);
 const actor={user:'delete-admin',role,scope:f.scope};
 const handlers=new Map([...createResourceLifecycleApi({repository:f.repository,scope:f.scope,now:f.config.now}).handlers,
  ...createPermanentDeletionApi({repository:f.repository,scope:f.scope,now:f.config.now}).handlers]);
 const api=createStudioAdminApi({handlers,authorize:async()=>actor,allowedOrigins:[origin],publicHosts:[new URL(origin).host],mutationTransaction:f.config.presentationTransaction});
 const send=async(action,body)=>{const response=await api.handle(new Request(origin+'/studio/api/admin/'+action,body===undefined?{}:{method:'POST',
  headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},body:JSON.stringify(body)}));return {status:response.status,body:await response.json()};};
 const lifecycle=async()=>(await send('resource-lifecycle')).body;
 const pack=operatorId=>f.direct.getCurrentPackage(operatorId);
 const administrationRevision=async()=>(await f.repository.readDocument('administration')).revision;
 async function archiveOperator(operatorId){
  const result=await send('operator-lifecycle',{operatorId,archived:true,expectedPackageRevision:(await pack(operatorId))?.revision??null,expectedAdministrationRevision:await administrationRevision()});
  assert.equal(result.status,200,JSON.stringify(result.body));
 }
 async function archiveRoom(operatorId,roomId){
  const result=await send('room-lifecycle',{operatorId,roomId,archived:true,expectedPackageRevision:(await pack(operatorId)).revision,expectedAdministrationRevision:await administrationRevision()});
  assert.equal(result.status,200,JSON.stringify(result.body));
 }
 async function remove(target,confirmName){
  const check=await send('resource-delete-check',target);assert.equal(check.status,200,JSON.stringify(check.body));
  return {check:check.body,result:await send('resource-delete',{...target,confirmName:confirmName??check.body.name,token:check.body.token})};
 }
 const count=async(table,operatorId)=>Number((await f.rows(`SELECT count(*)::integer AS n FROM croupier_studio.${table} WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3`,
  [f.scope.environment,f.scope.workspaceId,operatorId]))[0].n);
 return {...f,send,lifecycle,pack,archiveOperator,archiveRoom,remove,count};
}

test('six retained originals archive, restore and resume permanent purge through real SQL while other dealers and packages stay intact',async t=>{
 const f=await fixture(t),saved=await f.raw.readDocument('project'),originals=RETAINED_BANK_VARIANTS.map(row=>createRetainedStudioMedia(row.id));
 let project=(await f.raw.saveDocument('project',{value:addDealer(saved.value,'astrid','Astrid'),expectedRevision:saved.revision,actor:'fixture'})).value;
 for(const row of originals)await f.raw.registerMedia(row,{actor:'explicit-import'});
 const otherRows=(await f.raw.listMedia()).filter(row=>row.classification.dealerId!=='astrid');
 const packages=await f.raw.listLifecyclePackages();
 async function change(archived){
  const body={dealerId:'astrid',archived,expectedRevision:project.revision};
  if(archived)body.impactToken=(await checkDealerArchive({repository:f.repository,body:{dealerId:'astrid',expectedRevision:project.revision}})).impact.token;
  project=await changeDealerLifecycle({repository:f.repository,mutationTransaction:f.config.presentationTransaction,stillAuthorized:async()=> 'fixture',body});
 }
 await change(true);assert.deepEqual([...project.dealerTrash[0].activeMediaIds].sort(),originals.map(row=>row.id).sort());
 await change(false);
 for(const original of originals){const {revision,updatedAt,...row}=await f.raw.getMedia(original.id);assert.deepEqual(row,{...original,classification:{...original.classification,archived:false}});}
 await change(true);
 const clock=Date.parse(project.dealerTrash[0].archivedAt)+16*60*1000,paths=[];
 const late=createStudioRepository({pool:f.pool,scope:{...f.scope,workspaceId:'late-retained-import'}});
 const deletion=createStudioMediaDeletion({repository:f.repository,mutationTransaction:f.config.presentationTransaction,now:()=>clock,readIndex:()=>new Map(),
  env:{BLOB_READ_WRITE_TOKEN:'fixture-private-blob'},options:{blobClient:{del:async pathname=>{
   paths.push(pathname);
   const original=originals.find(row=>row.pathname===pathname),current=await f.raw.getMedia(original.id);
   assert.equal(current.deletion.state,'pending');
   await assert.rejects(late.registerMedia(original,{actor:'late-import'}),{code:'studio_media_owned_elsewhere'});
   if(paths.length===2)throw Error('fixture-provider-error');
  }}}});
 const input=()=>({dealerId:'astrid',expectedRevision:project.revision});
 // Runtime legacy JSON is decoded before deciding ownership; labels/prose and
 // bare content hashes alone do not name a media identity or pathname.
 for(const {metadata,encoding,corruptHash} of [
  {metadata:{videoId:originals[0].id}},
  {metadata:{storage:{pathname:originals[0].pathname}}},
  {metadata:{videoId:originals[0].id},encoding:'unicode'},
  {metadata:{storage:{pathname:originals[0].pathname}},encoding:'slashes'},
  {metadata:{notes:'unrelated source'},corruptHash:true},
  {metadata:{notes:`old media ${originals[0].id}`,sha256:originals[0].sha256}},
 ]){
  const catalog=runtimeCatalogJsonFixture(metadata);
  if(encoding){
   const [path]=Object.keys(catalog.legacy.entries);
   let encoded=catalog.legacy.entries[path].replaceAll('-','\\u002d');
   if(encoding==='slashes')encoded=encoded.replaceAll('/','\\/');
   catalog.legacy.entries[path]=encoded;
   catalog.layout.files[0].sha256=createHash('sha256').update(encoded).digest('hex');
   catalog.layout.files[0].size=Buffer.byteLength(encoded);
   validateRuntimeMediaCatalog(catalog);
   assert.deepEqual(JSON.parse(encoded),metadata);
  }
  if(corruptHash)catalog.layout.files[0].sha256='0'.repeat(64);
  await f.pool.query(`INSERT INTO croupier_studio.runtime_media_catalogs(environment_id,workspace_id,revision,value) VALUES($1,'foreign',$2,$3::jsonb)
    ON CONFLICT(environment_id,workspace_id) DO UPDATE SET revision=excluded.revision,value=excluded.value`,
    ['runtime-owner',runtimeCatalogRevision(catalog),runtimeCatalogJson(catalog)]);
  if(corruptHash){
   await assert.rejects(deletion.checkDealer(input()),{code:'studio_media_delete_coverage_incomplete'});
   await assert.rejects(deletion.removeDealer(input(),{stillAuthorized:async()=> 'fixture'}),{code:'studio_media_delete_coverage_incomplete'});
   assert.equal(paths.length,0);assert.ok((await f.raw.listMedia()).every(row=>!row.deletion));
   continue;
  }
  const check=await deletion.checkDealer(input());
  if(metadata.notes)assert.deepEqual(check,{allowed:true,count:6});
  else{
   assert.deepEqual(check,{allowed:false,reason:'studio_media_in_use',count:6});
   await assert.rejects(deletion.removeDealer(input(),{stillAuthorized:async()=> 'fixture'}),{code:'studio_media_in_use'});
   assert.equal(paths.length,0);assert.ok((await f.raw.listMedia()).every(row=>!row.deletion));
  }
 }
 assert.deepEqual(await deletion.checkDealer(input()),{allowed:true,count:6});
 await assert.rejects(deletion.removeDealer(input(),{stillAuthorized:async()=> 'fixture'}),{code:'studio_dealer_delete_pending'});
 project=(await f.raw.readDocument('project')).value;
 await assert.rejects(change(false),{code:'studio_dealer_delete_pending'});
 project=await deletion.removeDealer(input(),{stillAuthorized:async()=> 'fixture'});
 assert.equal(paths.length,7);assert.deepEqual([...new Set(paths)].sort(),originals.map(row=>row.pathname).sort());
 assert.equal(project.dealers.some(row=>row.id==='astrid'),false);assert.deepEqual(project.dealerTrash,[]);
 for(const original of originals){const {revision,updatedAt,deletion,...row}=await f.raw.getMedia(original.id);assert.equal(deletion.state,'deleted');assert.deepEqual(row,{...original,classification:{...original.classification,archived:true}});}
 assert.deepEqual((await f.raw.listMedia()).filter(row=>row.classification.dealerId!=='astrid'),otherRows);
 assert.deepEqual(await f.raw.listLifecyclePackages(),packages);
});

test('an empty company in the trash is deleted with its own rows; an active one and a wrong name are refused',async t=>{
 const f=await fixture(t);
 await f.direct.createOperator({actor:'fixture',operatorId:'empty',slug:'empty',name:'Tomt bolag'});
 for(const role of STANDARD_OPERATOR_ROLES)await f.direct.upsertRole({actor:'fixture',operatorId:'empty',roleId:role.id,label:role.label,permissions:[...role.permissions],delegable:role.delegable});
 const active=await f.send('resource-delete-check',{kind:'operator',id:'empty'});
 assert.equal(active.body.allowed,false);assert.deepEqual(active.body.blockers.map(row=>row.code),['operator_active']);
 await f.archiveOperator('empty');
 const wrong=await f.remove({kind:'operator',id:'empty'},'Fel namn');
 assert.equal(wrong.check.allowed,true,JSON.stringify(wrong.check));assert.equal(wrong.result.status,409);assert.equal(wrong.result.body.code,'studio_delete_name_mismatch');
 assert.equal(await f.count('operators','empty'),1);
 const {result}=await f.remove({kind:'operator',id:'empty'});
 assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.deleted.name,'Tomt bolag');
 for(const table of ['operators','operator_roles','operator_memberships','operator_packages','operator_audit_events','operator_branding_drafts'])assert.equal(await f.count(table,'empty'),0,table);
 assert.equal((await f.lifecycle()).operators.some(row=>row.id==='empty'),false);
 // The other companies are untouched.
 assert.ok(await f.count('operator_packages','north')>0);assert.ok(await f.count('operator_audit_events','south')>0);
});

test('a suspended company without an archive marker is neither in the trash nor permanently deletable',async t=>{
 const f=await fixture(t),target={kind:'operator',id:'suspended'};
 await f.direct.createOperator({actor:'fixture',operatorId:target.id,slug:target.id,name:'Avstängt bolag',status:'suspended'});
 assert.equal((await f.lifecycle()).operators.find(row=>row.id===target.id).archivedAt,null);
 const before=await f.rows(`SELECT * FROM croupier_studio.operators WHERE operator_id='suspended'`);
 const {check,result}=await f.remove(target);
 assert.equal(check.allowed,false);assert.deepEqual(check.blockers,[{code:'operator_not_in_trash',items:[]}]);
 assert.equal(result.status,409);assert.equal(result.body.code,'studio_resource_delete_blocked');
 assert.deepEqual(await f.rows(`SELECT * FROM croupier_studio.operators WHERE operator_id='suspended'`),before);
});

test('removing the archive marker after a check invalidates deletion even when the company stays suspended',async t=>{
 const f=await fixture(t),target={kind:'operator',id:'empty'};
 await emptyCompanyInTrash(f);await f.archiveOperator(target.id);
 const check=(await f.send('resource-delete-check',target)).body;assert.equal(check.allowed,true);
 const pack=await f.pack(target.id),lifecycle=readOperatorLifecycle(pack.branding);lifecycle.operator=null;
 await f.direct.publishPackage({actor:'fixture',operatorId:target.id,expectedRevision:pack.revision,
  lanes:pack.lanes,games:pack.games,tables:pack.tables,branding:withOperatorLifecycle(pack.branding,lifecycle),
  lifecycle:{resourceType:'operator',resourceId:target.id,archived:false}});
 const before=await f.count('operator_packages',target.id);
 const stale=await f.send('resource-delete',{...target,confirmName:check.name,token:check.token});
 assert.equal(stale.status,409);assert.equal(stale.body.code,'studio_conflict');
 const fresh=await f.remove(target);assert.equal(fresh.check.allowed,false);
 assert.deepEqual(fresh.check.blockers,[{code:'operator_not_in_trash',items:[]}]);
 assert.equal(fresh.result.status,409);assert.equal(fresh.result.body.code,'studio_resource_delete_blocked');
 assert.equal(await f.count('operators',target.id),1);assert.equal(await f.count('operator_packages',target.id),before);
 assert.equal((await f.lifecycle()).operators.find(row=>row.id===target.id).status,'suspended');
});

test('a company with a published package is refused with the published versions and its archived rooms listed',async t=>{
 const f=await fixture(t);
 await f.archiveOperator('north');
 const before=await f.rows('SELECT operator_id,package_revision FROM croupier_studio.operator_packages ORDER BY 1,2');
 const {check,result}=await f.remove({kind:'operator',id:'north'});
 assert.equal(check.allowed,false);
 const codes=check.blockers.map(row=>row.code);assert.ok(codes.includes('operator_published'));assert.ok(codes.includes('operator_rooms_in_trash'));
 assert.ok(check.blockers.find(row=>row.code==='operator_published').items.length>0);
 assert.deepEqual(check.blockers.find(row=>row.code==='operator_rooms_in_trash').items.map(row=>row.id).sort(),[f.id('north-a'),f.id('north-b')]);
 assert.equal(result.status,409);assert.equal(result.body.code,'studio_resource_delete_blocked');
 assert.deepEqual(await f.rows('SELECT operator_id,package_revision FROM croupier_studio.operator_packages ORDER BY 1,2'),before);
 assert.equal(await f.count('operators','north'),1);
});

// Ett tomt bolag i papperskorgen med standardroller; varje prov nedan lägger till precis ett hinder.
async function emptyCompanyInTrash(f,operatorId='empty'){
 await f.direct.createOperator({actor:'fixture',operatorId,slug:operatorId,name:'Tomt bolag'});
 for(const role of STANDARD_OPERATOR_ROLES)await f.direct.upsertRole({actor:'fixture',operatorId,roleId:role.id,label:role.label,permissions:[...role.permissions],delegable:role.delegable});
}

test('a published package alone refuses the deletion, without any room in the trash',async t=>{
 const f=await fixture(t);
 await emptyCompanyInTrash(f,'solo');
 const pack=await f.pack('solo');
 await f.direct.publishPackage({actor:'fixture',operatorId:'solo',expectedRevision:pack?.revision??null,lanes:[f.lane.id],games:pack?.games??[],tables:[],branding:pack?.branding??{}});
 await f.archiveOperator('solo');
 const before=await f.count('operator_packages','solo');
 const {check,result}=await f.remove({kind:'operator',id:'solo'});
 assert.deepEqual(check.blockers.map(row=>row.code),['operator_published'],JSON.stringify(check));
 assert.equal(result.status,409);assert.equal(result.body.code,'studio_resource_delete_blocked');
 assert.equal(await f.count('operators','solo'),1);assert.equal(await f.count('operator_packages','solo'),before);
});

test('direct player company links block after game-014; an unlinked player alone does not block before 014',async t=>{
 const f=await fixture(t);
 await emptyCompanyInTrash(f);await f.archiveOperator('empty');
 // Before game-014: the engine's players table (product schema) has no operator_id.
 await f.pool.query(`INSERT INTO croupier_game.players (id,name,created_at) VALUES ('p-1','Spelare ett','fixture')`);
 const before=(await f.send('resource-delete-check',{kind:'operator',id:'empty'})).body;
 assert.equal(before.allowed,true,JSON.stringify(before));
 // After game-014: one of this company's players and one of another's.
 await f.pool.query(`ALTER TABLE croupier_game.players ADD COLUMN operator_id text;UPDATE croupier_game.players SET operator_id='empty';
  INSERT INTO croupier_game.players (id,name,created_at,operator_id) VALUES ('p-2','Annans spelare','fixture','north')`);
 const {check,result}=await f.remove({kind:'operator',id:'empty'});
 assert.deepEqual(check.blockers,[{code:'operator_players',items:[{id:'p-1',name:'Spelare ett'}]}]);
 assert.equal(result.status,409);assert.equal(result.body.code,'studio_resource_delete_blocked');
 assert.equal(await f.count('operators','empty'),1);
 // The players move elsewhere: nothing points at the company and it is deleted.
 await f.pool.query(`UPDATE croupier_game.players SET operator_id='north'`);
 const after=await f.remove({kind:'operator',id:'empty'});
 assert.equal(after.check.allowed,true,JSON.stringify(after.check));assert.equal(after.result.status,200,JSON.stringify(after.result.body));
 assert.equal(await f.count('operators','empty'),0);
});

test('global roulette history blocks check and apply before game-014, including a reference added after the check',async t=>{
 const f=await fixture(t),target={kind:'operator',id:'empty'};
 await emptyCompanyInTrash(f);await f.archiveOperator('empty');
 await emptyCompanyInTrash(f,'unrelated');await f.archiveOperator('unrelated');
 await f.pool.query(`INSERT INTO croupier_game.players(id,name,created_at) VALUES ('p-roulette','Roulettspelare','fixture')`);
 const allowed=await f.send('resource-delete-check',target);
 assert.equal(allowed.status,200);assert.equal(allowed.body.allowed,true);
 // No API key or players.operator_id; roulette's global identity is the only link.
 await f.pool.query(`INSERT INTO croupier_game.roulette_tables(player_id,operator_id,room_id,state)
  VALUES ('p-roulette','empty','retained-room','{"receipt":"preserve"}'),('p-roulette','empty','second-room','{"receipt":"second"}'),
   ('p-roulette','north','other-room','{"receipt":"other"}')`);
 const history=await f.rows('SELECT * FROM croupier_game.roulette_tables ORDER BY operator_id,room_id');
 const company=await f.rows(`SELECT * FROM croupier_studio.operators WHERE operator_id='empty'`);
 const late=await f.send('resource-delete',{...target,confirmName:allowed.body.name,token:allowed.body.token});
 assert.equal(late.status,409);assert.equal(late.body.code,'studio_resource_delete_blocked');
 const {check,result}=await f.remove(target);
 assert.equal(check.allowed,false);
 assert.deepEqual(check.blockers,[{code:'operator_players',items:[{id:'p-roulette',name:'Roulettspelare'}]}]);
 assert.equal(result.status,409);assert.equal(result.body.code,'studio_resource_delete_blocked');
 // A different company is still deletable; no roulette state is removed as a side effect.
 const other=await f.remove({kind:'operator',id:'unrelated'});
 assert.equal(other.check.allowed,true);assert.equal(other.result.status,200);
 assert.deepEqual(await f.rows('SELECT * FROM croupier_game.roulette_tables ORDER BY operator_id,room_id'),history);
 assert.deepEqual(await f.rows(`SELECT * FROM croupier_studio.operators WHERE operator_id='empty'`),company);
});

test('missing old roulette schema is compatible, but missing reference columns fail closed',async t=>{
 const f=await fixture(t),target={kind:'operator',id:'empty'};
 await emptyCompanyInTrash(f);await f.archiveOperator('empty');
 await f.pool.query('ALTER TABLE croupier_game.roulette_tables RENAME COLUMN operator_id TO unknown_operator');
 const malformed=await f.remove(target);
 assert.deepEqual(malformed.check.blockers,[{code:'operator_check_unreadable',items:[{id:'croupier_game.roulette_tables',name:'Roulettens spelhistorik'}]}]);
 assert.equal(malformed.result.status,409);assert.equal(malformed.result.body.code,'studio_resource_delete_blocked');
 assert.equal(await f.count('operators','empty'),1);
 await f.pool.query('DROP TABLE croupier_game.roulette_tables');
 const absent=await f.remove(target);
 assert.equal(absent.check.allowed,true);assert.equal(absent.result.status,200);
});

test('unreadable roulette history refuses check and apply and preserves the company and game state',async t=>{
 const f=await fixture(t),target={kind:'operator',id:'empty'};
 await emptyCompanyInTrash(f);await f.archiveOperator('empty');
 await f.pool.query(`INSERT INTO croupier_game.players(id,name,created_at) VALUES ('p-roulette','Roulettspelare','fixture');
  INSERT INTO croupier_game.roulette_tables VALUES ('p-roulette','empty','retained-room','{"receipt":"preserve"}');
  CREATE ROLE studio_no_roulette NOLOGIN;GRANT USAGE ON SCHEMA croupier_studio,croupier_auth,croupier_game TO studio_no_roulette;
  GRANT SELECT ON ALL TABLES IN SCHEMA croupier_game,croupier_auth TO studio_no_roulette;
  GRANT ALL ON ALL TABLES IN SCHEMA croupier_studio TO studio_no_roulette;GRANT ALL ON ALL SEQUENCES IN SCHEMA croupier_studio TO studio_no_roulette;
  REVOKE ALL ON croupier_game.roulette_tables FROM studio_no_roulette`);
 const history=await f.rows('SELECT * FROM croupier_game.roulette_tables');
 await f.pool.query('SET ROLE studio_no_roulette');t.after(()=>f.pool.query('RESET ROLE').catch(()=>{}));
 const {check,result}=await f.remove(target);
 assert.equal(check.allowed,false);
 assert.deepEqual(check.blockers,[{code:'operator_check_unreadable',items:[{id:'croupier_game.roulette_tables',name:'Roulettens spelhistorik'}]}]);
 assert.equal(result.status,409);assert.equal(result.body.code,'studio_resource_delete_blocked');
 await f.pool.query('RESET ROLE');
 assert.equal(await f.count('operators','empty'),1);
 assert.deepEqual(await f.rows('SELECT * FROM croupier_game.roulette_tables'),history);
});

test('a partner player reached through the company key blocks even when the player row has no company (written after game-014)',async t=>{
 const f=await fixture(t);
 await emptyCompanyInTrash(f);await f.archiveOperator('empty');
 await f.pool.query(`ALTER TABLE croupier_game.players ADD COLUMN operator_id text;ALTER TABLE croupier_auth.api_keys ADD COLUMN operator_id text;
  INSERT INTO croupier_auth.api_keys (id,name,key,secret,scopes,created_at,operator_id) VALUES ('k-empty','Partnernyckel','pk-empty','s','play','fixture','empty');
  INSERT INTO croupier_game.players (id,name,created_at,operator_id) VALUES ('p-1','Spelare ett','fixture','empty'),('p-3','Ny partnerspelare','fixture',NULL);
  INSERT INTO croupier_game.partner_players VALUES ('k-empty','ext-1','p-1'),('k-empty','ext-3','p-3')`);
 const {check,result}=await f.remove({kind:'operator',id:'empty'});
 assert.deepEqual(check.blockers,[{code:'operator_api_keys',items:[{id:'k-empty',name:'Partnernyckel'}]},
  {code:'operator_players',items:[{id:'p-1',name:'Spelare ett'},{id:'p-3',name:'Ny partnerspelare'}]}]);
 assert.equal(result.status,409);assert.equal(result.body.code,'studio_resource_delete_blocked');
 assert.equal(await f.count('operators','empty'),1);
});

test('an own FK table that exists but cannot be read is a named blocker, not an FK error at deletion',async t=>{
 const f=await fixture(t);
 await emptyCompanyInTrash(f);await f.archiveOperator('empty');
 // The fixture has studio-021: the policy table has an FK to the company.
 await f.pool.query(`INSERT INTO croupier_studio.operator_material_policies (environment_id,workspace_id,operator_id,revision,daily_ai_limit,blocked,actor_id,access_class,updated_at_ms)
  VALUES ('${f.scope.environment}','${f.scope.workspaceId}','empty',1,5,false,'fixture','system',0);
  CREATE ROLE studio_policy NOLOGIN;GRANT USAGE ON SCHEMA croupier_studio, croupier_auth, croupier_game TO studio_policy;
  GRANT SELECT ON ALL TABLES IN SCHEMA croupier_game, croupier_auth TO studio_policy;
  GRANT ALL ON ALL TABLES IN SCHEMA croupier_studio TO studio_policy;GRANT ALL ON ALL SEQUENCES IN SCHEMA croupier_studio TO studio_policy;
  REVOKE ALL ON croupier_studio.operator_material_policies FROM studio_policy`);
 await f.pool.query('SET ROLE studio_policy');t.after(()=>f.pool.query('RESET ROLE').catch(()=>{}));
 const {check,result}=await f.remove({kind:'operator',id:'empty'});
 assert.deepEqual(check.blockers,[{code:'operator_check_unreadable',items:[{id:'croupier_studio.operator_material_policies',name:'Bolagets materialpolicyer'}]}]);
 assert.equal(result.status,409);assert.equal(result.body.code,'studio_resource_delete_blocked');
 await f.pool.query('RESET ROLE');
 assert.equal(await f.count('operators','empty'),1);
});

test('a key table that exists but cannot be read refuses the deletion instead of counting as absent',async t=>{
 const f=await fixture(t);
 await emptyCompanyInTrash(f);await f.archiveOperator('empty');
 // The engine's key table exists (product schema); this role may read Studio and the players, not the keys.
 await f.pool.query(`CREATE ROLE studio_limited NOLOGIN;GRANT USAGE ON SCHEMA croupier_studio, croupier_auth, croupier_game TO studio_limited;
  GRANT SELECT ON croupier_game.players,croupier_game.roulette_tables TO studio_limited;
  GRANT ALL ON ALL TABLES IN SCHEMA croupier_studio TO studio_limited;GRANT ALL ON ALL SEQUENCES IN SCHEMA croupier_studio TO studio_limited`);
 await f.pool.query('SET ROLE studio_limited');t.after(()=>f.pool.query('RESET ROLE').catch(()=>{}));
 const {check,result}=await f.remove({kind:'operator',id:'empty'});
 assert.deepEqual(check.blockers,[{code:'operator_check_unreadable',items:[{id:'croupier_auth.api_keys',name:'API-nycklar'}]}]);
 assert.equal(result.status,409);assert.equal(result.body.code,'studio_resource_delete_blocked');
 await f.pool.query('RESET ROLE');
 assert.equal(await f.count('operators','empty'),1);
 // Readable and empty: the same company is allowed.
 assert.equal((await f.send('resource-delete-check',{kind:'operator',id:'empty'})).body.allowed,true);
});

test('a room in the trash is deleted, leaves every list and is journalled; a live room is refused',async t=>{
 const f=await fixture(t),roomId=f.id('north-a');
 const live=await f.send('resource-delete-check',{kind:'room',id:roomId,operatorId:'north'});
 assert.deepEqual(live.body.blockers.map(row=>row.code),['room_not_in_trash']);
 await f.archiveRoom('north',roomId);
 const archivedRevision=(await f.pack('north')).revision;
 assert.ok((await f.lifecycle()).rooms.some(row=>row.id===roomId&&row.archivedAt));
 const {check,result}=await f.remove({kind:'room',id:roomId,operatorId:'north'});
 assert.equal(check.allowed,true,JSON.stringify(check));assert.equal(result.status,200,JSON.stringify(result.body));
 assert.equal(result.body.packageRevision,archivedRevision+1);
 const listed=await f.lifecycle();
 assert.equal(listed.rooms.some(row=>row.id===roomId),false);assert.equal(listed.operators.find(row=>row.id==='north').archivedRoomCount,0);
 const pack=await f.pack('north');
 assert.equal(readOperatorLifecycle(pack.branding).rooms.length,0);assert.equal(pack.tables.includes(roomId),false);
 assert.equal((await f.repository.readDocument('administration')).value.rooms.some(row=>row.id===roomId),false);
 // The package history keeps the archived version; the journal names the deletion.
 assert.equal(readOperatorLifecycle((await f.direct.getPackage('north',archivedRevision)).branding).rooms[0].room.id,roomId);
 const [event]=await f.rows(`SELECT action,changes FROM croupier_studio.operator_audit_events WHERE environment_id=$1 AND operator_id='north' AND after_revision=$2`,[f.scope.environment,pack.revision]);
 assert.equal(event.action,'package.publish');assert.deepEqual(JSON.parse(event.changes).after.lifecycle,{resourceType:'room',resourceId:roomId,archived:true,deleted:true});
 // The other room and company keep playing.
 assert.ok((await f.repository.readDocument('administration')).value.rooms.some(row=>row.id===f.id('north-b')));
 assert.equal((await f.send('resource-delete-check',{kind:'room',id:roomId,operatorId:'north'})).status,404);
});

test('a scene template used by a room is refused; an unused one is deleted and journalled in the document history',async t=>{
 const f=await fixture(t);
 const used=await f.remove({kind:'composition',id:f.lane.id});
 assert.equal(used.check.allowed,false);
 const codes=used.check.blockers.map(row=>row.code);assert.ok(codes.includes('composition_used_by_rooms'));assert.ok(codes.includes('composition_assigned'));
 assert.equal(used.check.blockers.find(row=>row.code==='composition_used_by_rooms').items.length,3);
 assert.equal(used.result.status,409);assert.equal(used.result.body.code,'studio_resource_delete_blocked');
 const saved=await f.repository.readDocument('project'),spare={...structuredClone(f.lane),id:'spare-template',label:'Reservmall'};
 await f.raw.saveDocument('project',{value:{...saved.value,lanes:[...saved.value.lanes,spare]},expectedRevision:saved.revision,actor:'fixture'});
 const {check,result}=await f.remove({kind:'composition',id:'spare-template'});
 assert.equal(check.allowed,true,JSON.stringify(check));assert.equal(result.status,200,JSON.stringify(result.body));
 const after=await f.repository.readDocument('project');
 assert.equal(after.value.lanes.some(row=>row.id==='spare-template'),false);assert.ok(after.value.lanes.some(row=>row.id===f.lane.id));
 const [audit]=await f.rows(`SELECT action,subject,actor FROM croupier_studio.audit_events WHERE environment_id=$1 AND revision=$2`,[f.scope.environment,after.revision]);
 assert.deepEqual(audit,{action:'save_document',subject:'project',actor:'delete-admin'});
 const history=await f.rows(`SELECT value FROM croupier_studio.document_history WHERE environment_id=$1 AND kind='project' AND replaced_by=$2`,[f.scope.environment,after.revision]);
 assert.ok(history[0].value.lanes.some(row=>row.id==='spare-template'));
});

test('a stale check token and a non-admin are refused without writes',async t=>{
 const f=await fixture(t);
 await f.archiveRoom('north',f.id('north-a'));
 const check=(await f.send('resource-delete-check',{kind:'room',id:f.id('north-a'),operatorId:'north'})).body;
 await f.archiveRoom('north',f.id('north-b'));
 const stale=await f.send('resource-delete',{kind:'room',id:f.id('north-a'),operatorId:'north',confirmName:check.name,token:check.token});
 assert.equal(stale.status,409);assert.equal(stale.body.code,'studio_conflict');
 assert.equal(readOperatorLifecycle((await f.pack('north')).branding).rooms.length,2);
 const viewer=await fixture(t,'viewer');
 assert.equal((await viewer.send('resource-delete-check',{kind:'composition',id:viewer.lane.id})).status,403);
});
