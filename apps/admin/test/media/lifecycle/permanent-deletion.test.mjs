// Ta bort (bolag, spelbord, miljöer; Jakobs beslut Q7) på riktig PostgreSQL-SQL (PGlite, en session):
// produktens Studio-repository, operatörsbutik och Admin-API:t med den nativa grinden.
// Bolagen north och south har publicerade paket och spelbord (partner-postgres-fixturen).
// Syntetiska data; ingen produktionsdatabas.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import {partnerPostgresFixture} from '../../fixtures/partner-postgres.mjs';
import {StudioStorageError} from '../../../../../packages/studio-registry/server/document-contract.mjs';
import {createResourceLifecycleApi} from '../../../lib/resource-lifecycle-api.mjs';
import {archiveOperatorInStore,archiveRoomInStore} from '../../fixtures/archived-lifecycle.mjs';
import {createPermanentDeletionApi} from '../../../lib/permanent-deletion-api.mjs';
import {createStudioAdminApi} from '../../../lib/studio-admin-api.mjs';
import {readOperatorLifecycle,withOperatorLifecycle} from '../../../../../packages/operators/server/operator-lifecycle.mjs';
import {STANDARD_OPERATOR_ROLES} from '../../../lib/operator-admin-api.mjs';
import {addDealer} from '../../../../../packages/presentation/contracts/studio-model.mjs';
import {createStudioRepository} from '../../../../../packages/studio-registry/server/document-repository.mjs';
import {changeDealerLifecycle} from '../../../lib/dealers/dealer-lifecycle.mjs';
import {readDealerArchiveImpact} from '../../../lib/dealers/dealer-archive-impact.mjs';
import {createStudioMediaDeletion} from '../../../lib/studio-media-deletion.mjs';
import {checkDealerDeletion,deleteDealer} from '../../../lib/dealers/dealer-deletion.mjs';
import {runtimeCatalogJsonFixture} from '../../../../../test/fixtures/runtime-media-catalog.mjs';
import {runtimeCatalogJson,runtimeCatalogRevision,validateRuntimeMediaCatalog} from '../../../../../packages/studio-registry/server/runtime-catalog.mjs';
import {PARTNER_ORIGIN} from '../../fixtures/partner-postgres.mjs';
import {layerAssetPath} from '../../../../../packages/presentation/contracts/layer-asset-contract.mjs';
import {layerMeasurementAuthority} from '../../../../../packages/studio-registry/server/layer-measurement-authority.mjs';
import {createDealerForgeStore} from '../../../lib/dealers/dealer-forge-store.mjs';
import {profileHoldsSomething,profileSummary} from '../../../lib/dealers/dealer-remains.mjs';
import {createDealerForgeApi} from '../../../lib/dealers/dealer-forge-api.mjs';
import {createDeletionClient} from '../../../components/admin/lib/deletion.mjs';
import {galleryModel,unusedEntries} from '../../../components/admin/material-gallery.mjs';
import {bulkRemovalView,checkMaterials,removeMaterials} from '../../../components/admin/material-bulk-removal.mjs';

const origin='https://admin.fixture.invalid';
async function fixture(t,role='admin'){
 const f=await partnerPostgresFixture(t);
 const actor={user:'delete-admin',role,scope:f.scope};
 const handlers=new Map([...createResourceLifecycleApi({repository:f.repository,scope:f.scope,now:f.config.now}).handlers,
  ...createPermanentDeletionApi({repository:f.repository,scope:f.scope,now:f.config.now}).handlers]);
 const api=createStudioAdminApi({handlers,authorize:async()=>actor,allowedOrigins:[origin],publicHosts:[new URL(origin).host],mutationTransaction:f.config.presentationTransaction});
 const send=async(action,body)=>{const response=await api.handle(new Request(origin+'/admin-app/api/admin/'+action,body===undefined?{}:{method:'POST',
  headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},body:JSON.stringify(body)}));return {status:response.status,body:await response.json()};};
 const lifecycle=async()=>(await send('resource-lifecycle')).body;
 const pack=operatorId=>f.direct.getCurrentPackage(operatorId);
 const administrationRevision=async()=>(await f.repository.readDocument('administration')).revision;
 // Old archived state (the lifecycle endpoints are gone): written directly in the store.
 const archiveOperator=operatorId=>archiveOperatorInStore({repository:f.raw,operatorId,now:f.config.now});
 const archiveRoom=(operatorId,roomId)=>archiveRoomInStore({repository:f.raw,operatorId,roomId,now:f.config.now});
 async function remove(target,confirmName){
  const check=await send('resource-delete-check',target);assert.equal(check.status,200,JSON.stringify(check.body));
  return {check:check.body,result:await send('resource-delete',{...target,confirmName:confirmName??check.body.name,token:check.body.token})};
 }
 const count=async(table,operatorId)=>Number((await f.rows(`SELECT count(*)::integer AS n FROM croupier_studio.${table} WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=$3`,
  [f.scope.environment,f.scope.workspaceId,operatorId]))[0].n);
 return {...f,send,lifecycle,pack,archiveOperator,archiveRoom,remove,count,administrationRevision};
}

// Six ordinary uploads for one dealer: three deals and three idle clips.
const dealerUploads=dealerId=>[['deal.player.left','box0','action'],['deal.player.left','box1','action'],['deal.player.centre','box3','action'],
 ['idle.ready','','idle'],['idle.ready','','idle'],['idle.ready','','idle']].map(([eventId,situation,kind],index)=>{
 const id=`00000000-0000-4000-8000-0000000002${String(index).padStart(2,'0')}`,sha256='bcdef9'[index].repeat(64);
 return {id,sha256,size:32,contentType:'video/mp4',pathname:`croupier/media/dealers/${dealerId}/review/uploads/${id}/${sha256}.mp4`,
  classification:{dealerId,eventId,kind,role:'alternative',situation,label:`Klipp ${index+1}`,notes:''}};
});
test('six uploads archive and resume permanent purge through real SQL while other dealers and packages stay intact',async t=>{
 const f=await fixture(t),saved=await f.raw.readDocument('project'),originals=dealerUploads('tova');
 let project=(await f.raw.saveDocument('project',{value:addDealer(saved.value,'tova','Tova'),expectedRevision:saved.revision,actor:'fixture'})).value;
 for(const row of originals)await f.raw.registerMedia(row,{actor:'operator'});
 const otherRows=(await f.raw.listMedia()).filter(row=>row.classification.dealerId!=='tova');
 const packages=await f.raw.listLifecyclePackages();
 const body={dealerId:'tova',archived:true,expectedRevision:project.revision};
 body.impactToken=(await readDealerArchiveImpact({repository:f.repository,dealerId:'tova',expectedRevision:project.revision})).impact.token;
 project=await changeDealerLifecycle({repository:f.repository,mutationTransaction:f.config.presentationTransaction,stillAuthorized:async()=> 'fixture',body});
 assert.deepEqual([...project.dealerTrash[0].activeMediaIds].sort(),originals.map(row=>row.id).sort());
 for(const original of originals){const {revision,updatedAt,...row}=await f.raw.getMedia(original.id);assert.deepEqual(row,{...original,classification:{...original.classification,archived:true}});}
 let clock=Date.parse(project.dealerTrash[0].archivedAt)+16*60*1000;const paths=[];
 const late=createStudioRepository({pool:f.pool,scope:{...f.scope,workspaceId:'late-import'}});
 const deletion=createStudioMediaDeletion({repository:f.repository,mutationTransaction:f.config.presentationTransaction,now:()=>clock,readIndex:()=>new Map(),
  env:{BLOB_READ_WRITE_TOKEN:'fixture-private-blob'},options:{blobClient:{del:async pathname=>{
   paths.push(pathname);
   const original=originals.find(row=>row.pathname===pathname),current=await f.raw.getMedia(original.id);
   assert.equal(current.deletion.state,'pending');
   await assert.rejects(late.registerMedia(original,{actor:'late-import'}),{code:'studio_media_owned_elsewhere'});
   if(paths.length===2)throw Error('fixture-provider-error');
  }}}});
 const input=()=>({dealerId:'tova',expectedRevision:project.revision});
 assert.deepEqual(await deletion.checkDealer(input()),{allowed:true,cleanupPending:true,count:6});
 project=await deletion.removeDealer(input(),{stillAuthorized:async()=> 'fixture'});
 assert.deepEqual(project.dealerTrash,[]);assert.equal(paths.length,0);
 clock+=16*60*1000;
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
   const count=paths.length;await deletion.drain({stillAuthorized:async()=> 'fixture'});assert.equal(paths.length,count);
   continue;
  }
  for(let retry=0;retry<7;retry++){clock+=60_000;await deletion.drain({stillAuthorized:async()=> 'fixture'});}
  if(!metadata.notes){
   assert.equal((await f.raw.getMedia(originals[0].id)).deletion.state,'pending');
   assert.ok(!paths.includes(originals[0].pathname));
  }
 }
 assert.equal(paths.length,7);assert.deepEqual([...new Set(paths)].sort(),originals.map(row=>row.pathname).sort());
 assert.equal(project.dealers.some(row=>row.id==='tova'),false);assert.deepEqual(project.dealerTrash,[]);
 for(const original of originals){const {revision,updatedAt,deletion,...row}=await f.raw.getMedia(original.id);assert.equal(deletion.state,'deleted');assert.deepEqual(row,{...original,classification:{...original.classification,archived:true}});}
 assert.deepEqual((await f.raw.listMedia()).filter(row=>row.classification.dealerId!=='tova'),otherRows);
 assert.deepEqual(await f.raw.listLifecyclePackages(),packages);
});

// Ta bort (Q7): ett steg, ingen papperskorg, ingen spärr. Journal, paket och spelmotorns rader blir kvar.
const KEEPS=['journal','ledger','publicationHistory'];
async function company(f,operatorId='empty',name='Tomt bolag'){
 await f.direct.createOperator({actor:'fixture',operatorId,slug:operatorId,name});
 for(const role of STANDARD_OPERATOR_ROLES)await f.direct.upsertRole({actor:'fixture',operatorId,roleId:role.id,label:role.label,permissions:[...role.permissions],delegable:role.delegable});
}
const tables=['operators','operator_roles','operator_memberships','operator_packages','operator_audit_events','operator_branding_drafts'];
async function counts(f,operatorId){const value={};for(const table of tables)value[table]=await f.count(table,operatorId);return value;}
const journal=(f,operatorId,revision)=>f.rows(`SELECT action,changes FROM croupier_studio.operator_audit_events WHERE environment_id=$1 AND operator_id=$2 AND after_revision=$3`,[f.scope.environment,operatorId,revision]);

test('an active company is removed in one step: suspended, gone from every list, its journal and rows kept; a wrong name is refused',async t=>{
 const f=await fixture(t);
 await company(f);
 const check=await f.send('resource-delete-check',{kind:'operator',id:'empty'});
 assert.equal(check.status,200,JSON.stringify(check.body));
 assert.equal(check.body.allowed,true);assert.deepEqual(check.body.requires,[]);assert.deepEqual(check.body.blockers,[]);
 assert.deepEqual(check.body.keeps,KEEPS);assert.deepEqual(check.body.affects.operators,[{id:'empty',name:'Tomt bolag'}]);
 const before=await counts(f,'empty');
 const wrong=await f.send('resource-delete',{kind:'operator',id:'empty',confirmName:'Fel namn',token:check.body.token});
 assert.equal(wrong.status,409);assert.equal(wrong.body.code,'studio_delete_name_mismatch');
 assert.deepEqual(await counts(f,'empty'),before);
 // The confirmation is the server's token; the typed name is optional.
 const result=await f.send('resource-delete',{kind:'operator',id:'empty',token:check.body.token});
 assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.deleted.name,'Tomt bolag');assert.deepEqual(result.body.keeps,KEEPS);
 const after=await counts(f,'empty');
 for(const table of ['operators','operator_roles','operator_memberships','operator_branding_drafts'])assert.equal(after[table],before[table],table);
 assert.equal(after.operator_packages,before.operator_packages+1);assert.ok(after.operator_audit_events>before.operator_audit_events);
 const [row]=await f.rows(`SELECT status FROM croupier_studio.operators WHERE operator_id='empty'`);assert.equal(row.status,'suspended');
 const pack=await f.pack('empty'),lifecycle=readOperatorLifecycle(pack.branding);
 assert.equal(typeof lifecycle.operator.deletedAt,'string');assert.deepEqual(pack.tables,[]);
 const [event]=await journal(f,'empty',pack.revision);
 assert.equal(event.action,'package.publish');assert.deepEqual(JSON.parse(event.changes).after.lifecycle,{resourceType:'operator',resourceId:'empty',archived:true,deleted:true});
 // Gone: not listed, no second check, and the id is never reused.
 assert.equal((await f.lifecycle()).operators.some(row=>row.id==='empty'),false);
 assert.equal((await f.send('resource-delete-check',{kind:'operator',id:'empty'})).status,404);
 await assert.rejects(f.direct.createOperator({actor:'fixture',operatorId:'empty',slug:'empty-again',name:'Igen'}));
 // No later write can drop the marker or reactivate the company.
 const unmarked=withOperatorLifecycle(pack.branding,{...lifecycle,operator:{archivedAt:lifecycle.operator.archivedAt}});
 await assert.rejects(f.direct.publishPackage({actor:'fixture',operatorId:'empty',expectedRevision:pack.revision,lanes:pack.lanes,games:pack.games,tables:[],branding:unmarked,
  lifecycle:{resourceType:'operator',resourceId:'empty',archived:true}}),{code:'studio_conflict'});
 await assert.rejects(f.direct.changeOperatorStatus({actor:'fixture',operatorId:'empty',expectedRevision:pack.revision,lanes:pack.lanes,games:pack.games,tables:[],
  branding:withOperatorLifecycle(pack.branding,{...lifecycle,operator:null}),status:'active',expectedStatus:'suspended',lifecycle:{resourceType:'operator',resourceId:'empty',archived:false}}));
 assert.equal((await f.rows(`SELECT status FROM croupier_studio.operators WHERE operator_id='empty'`))[0].status,'suspended');
 // The other companies are untouched.
 assert.ok(await f.count('operator_packages','north')>0);assert.ok(await f.count('operator_audit_events','south')>0);
});

test('a published company with live tables is removed in one step; its tables leave the lobby, the other company keeps playing',async t=>{
 const f=await fixture(t),north=[f.id('north-a'),f.id('north-b')];
 const history=await f.rows(`SELECT operator_id,package_revision,tables FROM croupier_studio.operator_packages ORDER BY 1,2`);
 const journalBefore=await f.rows(`SELECT event_id FROM croupier_studio.operator_audit_events ORDER BY event_id`);
 const check=(await f.send('resource-delete-check',{kind:'operator',id:'north'})).body;
 assert.equal(check.allowed,true,JSON.stringify(check));
 assert.deepEqual(check.affects.rooms.map(row=>row.id).sort(),north.sort());assert.ok(check.affects.rooms.every(row=>row.published&&row.state==='live'));
 assert.ok(check.affects.publishedVersions>=1);assert.deepEqual(check.removes,{company:true,rooms:2,trashRooms:0});
 const result=await f.send('resource-delete',{kind:'operator',id:'north',token:check.token});
 assert.equal(result.status,200,JSON.stringify(result.body));
 const administration=(await f.repository.readDocument('administration')).value;
 assert.equal(administration.rooms.some(row=>north.includes(row.id)),false);assert.ok(administration.rooms.some(row=>row.id===f.id('south')));
 // Publication history and the journal only grow; every earlier version is still there unchanged.
 const now=await f.rows(`SELECT operator_id,package_revision,tables FROM croupier_studio.operator_packages ORDER BY 1,2`);
 assert.equal(now.length,history.length+1);assert.deepEqual(now.filter(row=>row.operator_id==='south'),history.filter(row=>row.operator_id==='south'));
 for(const row of history)assert.ok(now.some(item=>item.operator_id===row.operator_id&&item.package_revision===row.package_revision&&canonical(item.tables)===canonical(row.tables)));
 const journalNow=await f.rows(`SELECT event_id FROM croupier_studio.operator_audit_events ORDER BY event_id`);
 assert.ok(journalBefore.every(row=>journalNow.some(item=>item.event_id===row.event_id)));
 assert.equal((await f.lifecycle()).operators.some(row=>row.id==='north'),false);
 assert.deepEqual((await f.pack('south')).tables,[f.id('south')]);
});
const canonical=value=>JSON.stringify(typeof value==='string'?JSON.parse(value):value);

test('players, keys and game history are shown as what stays, never block, and are never touched',async t=>{
 const f=await fixture(t);
 await company(f);
 await f.pool.query(`ALTER TABLE croupier_game.players ADD COLUMN operator_id text;ALTER TABLE croupier_auth.api_keys ADD COLUMN operator_id text;
  INSERT INTO croupier_auth.api_keys (id,name,key,secret,scopes,created_at,operator_id) VALUES ('k-empty','Partnernyckel','pk-empty','s','play','fixture','empty');
  INSERT INTO croupier_game.players (id,name,created_at,operator_id) VALUES ('p-1','Spelare ett','fixture','empty'),('p-3','Ny partnerspelare','fixture',NULL);
  INSERT INTO croupier_game.partner_players VALUES ('k-empty','ext-1','p-1'),('k-empty','ext-3','p-3');
  INSERT INTO croupier_game.roulette_tables(player_id,operator_id,room_id,state) VALUES ('p-1','empty','retained-room','{"receipt":"preserve"}')`);
 const game=async()=>({players:await f.rows('SELECT * FROM croupier_game.players ORDER BY id'),keys:await f.rows('SELECT * FROM croupier_auth.api_keys ORDER BY id'),
  partners:await f.rows('SELECT * FROM croupier_game.partner_players ORDER BY 1,2'),roulette:await f.rows('SELECT * FROM croupier_game.roulette_tables ORDER BY 1,2,3')});
 const before=await game();
 const check=(await f.send('resource-delete-check',{kind:'operator',id:'empty'})).body;
 assert.equal(check.allowed,true,JSON.stringify(check));
 assert.equal(check.affects.players,2);assert.deepEqual(check.affects.apiKeys,[{id:'k-empty',name:'Partnernyckel'}]);assert.equal(check.affects.coverage,'complete');
 const result=await f.send('resource-delete',{kind:'operator',id:'empty',token:check.token});
 assert.equal(result.status,200,JSON.stringify(result.body));
 assert.deepEqual(await game(),before);
});

test('an unreadable game table makes the consequence incomplete, not the removal impossible',async t=>{
 const f=await fixture(t);
 await company(f);
 await f.pool.query(`CREATE ROLE studio_limited NOLOGIN;GRANT USAGE ON SCHEMA croupier_studio, croupier_auth, croupier_game TO studio_limited;
  GRANT SELECT ON croupier_game.players,croupier_game.roulette_tables TO studio_limited;
  GRANT ALL ON ALL TABLES IN SCHEMA croupier_studio TO studio_limited;GRANT ALL ON ALL SEQUENCES IN SCHEMA croupier_studio TO studio_limited`);
 await f.pool.query('SET ROLE studio_limited');t.after(()=>f.pool.query('RESET ROLE').catch(()=>{}));
 const check=(await f.send('resource-delete-check',{kind:'operator',id:'empty'})).body;
 assert.equal(check.allowed,true,JSON.stringify(check));assert.equal(check.affects.coverage,'incomplete');
 // The removal itself writes no row outside croupier_studio.
 const result=await f.send('resource-delete',{kind:'operator',id:'empty',token:check.token});
 assert.equal(result.status,200,JSON.stringify(result.body));
 await f.pool.query('RESET ROLE');
 assert.equal((await f.rows(`SELECT status FROM croupier_studio.operators WHERE operator_id='empty'`))[0].status,'suspended');
});

test('a company in the old trash, and one suspended without a marker, are both removable; a check token goes stale on any company change',async t=>{
 const f=await fixture(t);
 await company(f);await f.archiveOperator('empty');
 await company(f,'paused','Pausat bolag');
 await f.direct.changeOperatorStatus({actor:'fixture',operatorId:'paused',expectedRevision:null,lanes:[],games:[],tables:[],
  branding:withOperatorLifecycle({},{schemaVersion:1,operator:{archivedAt:new Date().toISOString()},rooms:[]}),status:'suspended',expectedStatus:'active',
  lifecycle:{resourceType:'operator',resourceId:'paused',archived:true}});
 const check=(await f.send('resource-delete-check',{kind:'operator',id:'empty'})).body;
 assert.equal(check.allowed,true,JSON.stringify(check));
 // Any company's new version after the check invalidates its token.
 const pack=await f.pack('north');
 await f.direct.publishPackage({actor:'fixture',operatorId:'north',expectedRevision:pack.revision,lanes:pack.lanes,games:pack.games,tables:pack.tables,rooms:pack.rooms,branding:pack.branding});
 const stale=await f.send('resource-delete',{kind:'operator',id:'empty',token:check.token});
 assert.equal(stale.status,409);assert.equal(stale.body.code,'studio_conflict');
 assert.equal(readOperatorLifecycle((await f.pack('empty')).branding).operator.deletedAt,undefined);
 for(const id of ['empty','paused']){
  const {check:fresh,result}=await f.remove({kind:'operator',id});
  assert.equal(fresh.allowed,true);assert.equal(result.status,200,JSON.stringify(result.body));
  assert.equal(typeof readOperatorLifecycle((await f.pack(id)).branding).operator.deletedAt,'string');
 }
});

test('a company and a table that the standard appearance reads require another standard first',async t=>{
 const f=await fixture(t),pack=await f.pack('north'),saved=await f.raw.readDocument('project');
 await f.raw.saveStandardAppearance({operatorId:'north',roomId:f.id('north-a'),packageRevision:pack.revision,configVersion:'room-config-00000000-0000-4000-8000-000000000001',
  presentationLaneId:f.lane.id},{expectedRevision:saved.revision,actor:'fixture'});
 const room=await f.remove({kind:'room',id:f.id('north-a'),operatorId:'north'});
 assert.equal(room.check.allowed,false);assert.deepEqual(room.check.requires,[{code:'room_standard_appearance',items:[]}]);
 assert.equal(room.result.status,409);assert.equal(room.result.body.code,'studio_resource_delete_blocked');
 const operator=await f.remove({kind:'operator',id:'north'});
 assert.deepEqual(operator.check.requires,[{code:'operator_standard_appearance',items:[]}]);assert.equal(operator.result.status,409);
 // The neighbour table is not the standard's source and goes in one step.
 const other=await f.remove({kind:'room',id:f.id('north-b'),operatorId:'north'});
 assert.equal(other.result.status,200,JSON.stringify(other.result.body));
 assert.equal((await f.pack('north')).tables.includes(f.id('north-a')),true);
});

test('a live table is removed in one step, leaves every list and the journal names it; its history stays',async t=>{
 const f=await fixture(t),roomId=f.id('north-a'),before=(await f.pack('north')).revision;
 const check=(await f.send('resource-delete-check',{kind:'room',id:roomId,operatorId:'north'})).body;
 assert.equal(check.allowed,true,JSON.stringify(check));assert.deepEqual(check.requires,[]);
 assert.deepEqual(check.affects.rooms,[{id:roomId,name:roomId,operatorId:'north',state:'live',published:true}]);
 assert.deepEqual(check.affects.versions,[{operatorId:'north',packageRevision:before}]);
 assert.deepEqual(check.removes,{room:true,trashEntry:false,gameSettingsDrafts:0});
 const result=await f.send('resource-delete',{kind:'room',id:roomId,operatorId:'north',token:check.token});
 assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(result.body.packageRevision,before+1);
 const pack=await f.pack('north');
 assert.equal(pack.tables.includes(roomId),false);assert.equal(readOperatorLifecycle(pack.branding).rooms.length,0,'no trash entry');
 assert.equal((await f.repository.readDocument('administration')).value.rooms.some(row=>row.id===roomId),false);
 const listed=await f.lifecycle();assert.equal(listed.rooms.some(row=>row.id===roomId),false);
 const [event]=await journal(f,'north',pack.revision);
 assert.equal(event.action,'package.publish');assert.deepEqual(JSON.parse(event.changes).after.lifecycle,{resourceType:'room',resourceId:roomId,archived:true,deleted:true});
 assert.ok((await f.direct.getPackage('north',before)).tables.includes(roomId),'the earlier version still names the table');
 assert.ok((await f.repository.readDocument('administration')).value.rooms.some(row=>row.id===f.id('north-b')));
 assert.equal((await f.send('resource-delete-check',{kind:'room',id:roomId,operatorId:'north'})).status,404);
 // Bolagsisolering: the same table id under another company is not found.
 assert.equal((await f.send('resource-delete-check',{kind:'room',id:f.id('north-b'),operatorId:'south'})).status,404);
});

test('a table in the old trash is removed the same way',async t=>{
 const f=await fixture(t),roomId=f.id('north-a');
 await f.archiveRoom('north',roomId);
 const archivedRevision=(await f.pack('north')).revision;
 const {check,result}=await f.remove({kind:'room',id:roomId,operatorId:'north'});
 assert.equal(check.allowed,true,JSON.stringify(check));assert.equal(check.removes.trashEntry,true);assert.equal(check.affects.rooms[0].state,'archived');
 assert.equal(result.status,200,JSON.stringify(result.body));
 assert.equal(readOperatorLifecycle((await f.pack('north')).branding).rooms.length,0);
 assert.equal(readOperatorLifecycle((await f.direct.getPackage('north',archivedRevision)).branding).rooms[0].room.id,roomId);
});

test('an environment shown by tables requires today\'s replacement; an unused one is removed and journalled in the document history',async t=>{
 const f=await fixture(t);
 const used=await f.remove({kind:'composition',id:f.lane.id});
 assert.equal(used.check.allowed,false);
 const codes=used.check.requires.map(row=>row.code);assert.ok(codes.includes('composition_used_by_rooms'));assert.ok(codes.includes('composition_assigned'));
 assert.equal(used.check.requires.find(row=>row.code==='composition_used_by_rooms').items.length,3);assert.equal(used.check.affects.rooms.length,3);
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
 const check=(await f.send('resource-delete-check',{kind:'room',id:f.id('north-a'),operatorId:'north'})).body;
 await f.archiveRoom('north',f.id('north-b'));
 const before=await f.pack('north');
 const stale=await f.send('resource-delete',{kind:'room',id:f.id('north-a'),operatorId:'north',token:check.token});
 assert.equal(stale.status,409);assert.equal(stale.body.code,'studio_conflict');
 assert.equal((await f.pack('north')).revision,before.revision);
 const viewer=await fixture(t,'viewer');
 assert.equal((await viewer.send('resource-delete-check',{kind:'composition',id:viewer.lane.id})).status,403);
 assert.equal((await viewer.send('resource-delete',{kind:'operator',id:'north',token:'0'.repeat(64)})).status,403);
 assert.equal((await viewer.direct.getOperatorById('north')).status,'active');
});

test('Ta bort of a dealer: tables whose published version shows it need a replacement; a dealer no table shows goes in one step and no version changes',async t=>{
 const f=await fixture(t),paths=[];
 const mediaDeletion=createStudioMediaDeletion({repository:f.repository,mutationTransaction:f.config.presentationTransaction,readIndex:()=>new Map(),
  env:{BLOB_READ_WRITE_TOKEN:'fixture-private-blob'},options:{blobClient:{del:async pathname=>{paths.push(pathname);}}}});
 const videoRegistry=async()=>({videos:await f.raw.listMedia()}),stillAuthorized=async()=> 'delete-admin';
 const services={repository:f.repository,videoRegistry,mediaDeletion,mutationTransaction:f.config.presentationTransaction,stillAuthorized};
 const project=await f.raw.readDocument('project'),tables=[f.id('north-a'),f.id('north-b'),f.id('south')].sort();
 const shown=await checkDealerDeletion({...services,body:{dealerId:'dragan',expectedRevision:project.revision}});
 assert.equal(shown.allowed,false);
 assert.deepEqual(shown.requires.find(row=>row.code==='studio_dealer_replacement_required')?.items.map(row=>row.id).sort(),tables,JSON.stringify(shown.requires));
 assert.deepEqual(shown.affects.rooms.map(row=>row.id).sort(),tables);
 assert.ok(Array.isArray(shown.replacements));
 await assert.rejects(deleteDealer({...services,body:{dealerId:'dragan',expectedRevision:project.revision,impactToken:shown.token}}),{code:'studio_dealer_replacement_required'});
 const versions=async()=>f.rows('SELECT operator_id,package_revision,lanes,tables,branding FROM croupier_studio.operator_packages ORDER BY 1,2');
 const journal=async()=>f.rows('SELECT event_id FROM croupier_studio.operator_audit_events ORDER BY event_id');
 const before={versions:await versions(),journal:await journal()};
 assert.equal((await f.raw.readDocument('project')).revision,project.revision,'a refused deletion writes nothing');
 const check=await checkDealerDeletion({...services,body:{dealerId:'paow',expectedRevision:project.revision}});
 assert.equal(check.allowed,true,JSON.stringify(check.requires));assert.deepEqual(check.keeps,['journal','ledger','publicationHistory']);
 const after=await deleteDealer({...services,body:{dealerId:'paow',expectedRevision:project.revision,impactToken:check.token}});
 assert.equal(after.dealers.some(row=>row.id==='paow'),false);assert.equal((after.dealerTrash??[]).some(row=>row.dealer.id==='paow'),false);
 assert.ok(after.dealers.some(row=>row.id==='dragan'));
 for(const row of (await f.raw.listMedia()).filter(row=>row.classification.dealerId==='paow'))assert.equal(row.deletion?.state,'pending',row.id);
 assert.equal(paths.length,0,'bytes wait for the drain and its reference gate');
 assert.deepEqual(await versions(),before.versions,'publication history unchanged');assert.deepEqual(await journal(),before.journal,'journal unchanged');
 assert.deepEqual((await f.repository.readDocument('administration')).value.rooms.map(row=>row.id).sort(),tables,'tables keep playing');
});

// Admins skal kör städningen när en sida öppnas (pending-deletions.tsx): utan något som väntar läses inget register.
test('the clip cleanup reads only waiting rows: with nothing waiting it lists no media and reads no index',async()=>{
 let listed=0,indexed=0,waiting=[];
 const repository={listMedia:async()=>{listed++;return [];},listPendingMediaDeletions:async()=>waiting,readDocument:async()=>({revision:'r',value:{}})};
 const deletion=createStudioMediaDeletion({repository,mutationTransaction:work=>work(),readIndex:async()=>{indexed++;return new Map();},env:{BLOB_READ_WRITE_TOKEN:'fixture-private-blob'}});
 assert.deepEqual(await deletion.drain({stillAuthorized:async()=> 'fixture'}),{pending:0});
 assert.deepEqual([listed,indexed],[0,0],'no media listing and no Blob index when nothing waits');
 waiting=[{id:'00000000-0000-4000-8000-0000000003a1',deletion:{state:'pending'}}];
 assert.deepEqual(await deletion.drain({stillAuthorized:async()=> 'fixture'}),{pending:1});
 assert.deepEqual([listed,indexed],[0,1],'a waiting clip is tried; the register is still not listed');
});

// Städkörningen fällde en samtidig Ta bort (Jakob 11 november 2026): referenssökningen för en väntande klippfil läser alla
// dokument, paket och journaler i alla arbetsytor och tog sekunder, och den gick i en mutationstransaktion med objektlåset.
// Medan den pågick höll den produktens mutationslås och Studio-scopets lås, så en kontroll eller Ta bort som väntade ut
// lock_timeout (3 s för scopet, 5 s för mutationslåset) nekades med studio_busy (423). PGlite har en session och kan inte
// visa ett advisory-lås som väntar ut sin timeout (test/fixtures/pglite-pool.mjs), så här byggs repositoryts regel
// (packages/studio-registry/server/repository.mjs): en transaktion som kan skriva tar scopets lås, en läsande ögonblicksbild
// gör det inte, och mutationstransaktionen tar mutationslåset (packages/storage/server/postgres-store.mjs). Sökningen står
// still tills provet släpper den; under tiden kontrollerar och tar en administratör bort.
const LOCK_TIMEOUT_MS=25;
function advisoryLock(){
 let owner=null;const waiting=[];
 const release=token=>()=>{if(owner!==token)return;owner=null;waiting.shift()?.grant();};
 return {acquire:()=>{
  if(!owner){owner={};return Promise.resolve(release(owner));}
  return new Promise((resolve,reject)=>{
   const entry={grant:()=>{clearTimeout(timer);owner={};resolve(release(owner));}};
   const timer=setTimeout(()=>{waiting.splice(waiting.indexOf(entry),1);reject(new StudioStorageError('studio_busy',423));},LOCK_TIMEOUT_MS);
   waiting.push(entry);
  });
 }};
}
function lockedClipRegistry(record,scan){
 const scopeLock=advisoryLock(),mutationLock=advisoryLock(),inside=new AsyncLocalStorage(),rows=new Map([[record.id,structuredClone(record)]]);
 const transaction=async(work,{readOnly=false}={})=>{
  if(inside.getStore())return work();
  if(readOnly)return inside.run({readOnly},work);
  const release=await scopeLock.acquire();
  try{return await inside.run({readOnly},work);}finally{release();}
 };
 const repository={scope:{environment:'fixture',workspaceId:'main'},transaction,
  listPendingMediaDeletions:async()=>[...rows.values()].filter(row=>row.deletion?.state==='pending').map(row=>structuredClone(row)),
  getMedia:id=>transaction(async()=>structuredClone(rows.get(id)??null),{readOnly:true}),
  withMediaObjectLock:(id,work)=>transaction(async()=>work(structuredClone(rows.get(id)))),
  inspectMediaDeletion:row=>transaction(async()=>{await scan(row);return {documents:[],packages:[],aliases:[],references:[],coverage:{complete:true,unresolved:[]}};},{readOnly:true}),
  mediaRegisteredAt:async()=>null,
  readDocument:async()=>({kind:'project',revision:'r1',value:{}}),
  setMediaDeletion:(id,{deletion})=>transaction(async()=>{const row=rows.get(id);row.deletion=deletion;row.revision=row.revision+'+';return structuredClone(row);}),
 };
 const mutationTransaction=async work=>{const release=await mutationLock.acquire();try{return await work();}finally{release();}};
 return {repository,mutationTransaction,row:id=>structuredClone(rows.get(id))};
}
test('the clip cleanup reads references without a write lock: a check and a Ta bort during it go through, and the file still goes',async()=>{
 const record={id:'00000000-0000-4000-8000-0000000003b1',revision:'m1',sha256:'e'.repeat(64),size:32,contentType:'video/mp4',
  pathname:'croupier/media/dealers/tova/review/uploads/00000000-0000-4000-8000-0000000003b1/'+'e'.repeat(64)+'.mp4',
  classification:{dealerId:'tova',eventId:'idle.ready',kind:'idle',role:'alternative',situation:'',label:'Klipp',notes:'',archived:true},
  deletion:{state:'pending',requestedAt:'2026-11-11T00:00:00.000Z'}};
 let scanning,release;const started=new Promise(resolve=>{scanning=resolve;}),gate=new Promise(resolve=>{release=resolve;});
 const registry=lockedClipRegistry(record,async()=>{scanning();await gate;}),purged=[];
 const deletion=createStudioMediaDeletion({repository:registry.repository,mutationTransaction:registry.mutationTransaction,readIndex:async()=>new Map(),
  now:()=>Date.parse('2026-11-11T01:00:00.000Z'),env:{BLOB_READ_WRITE_TOKEN:'fixture-private-blob'},purge:async row=>{purged.push(row.pathname);}});
 const drained=deletion.drain({stillAuthorized:async()=> 'fixture'});
 await started;
 // The material's and the dealer material's delete-check open a Studio transaction that can write; Bekräfta opens a
 // mutation transaction around it.
 const during=await Promise.allSettled([registry.repository.transaction(async()=> 'checked'),
  registry.mutationTransaction(()=>registry.repository.transaction(async()=> 'removed'))]);
 release();
 assert.deepEqual(await drained,{pending:1});
 assert.deepEqual(during.map(result=>result.status==='fulfilled'?result.value:result.reason.code),['checked','removed'],'Ta bort is not refused while the cleanup scans');
 assert.deepEqual(purged,[record.pathname],'the cleanup still deletes the file nothing points at');
 assert.equal(registry.row(record.id).deletion.state,'deleted','the tombstone is finished under the object lock');
});

// Det som är dealerns följer med (lib/dealers/dealer-remains.mjs): lobbymedia får pending genom referensgrinden och raden i
// forge_dealers töms. En rad vars dealer redan saknas syns i Material och töms där, också med Ta bort allt.
test('Ta bort of a dealer takes its lobby media and its Forge row; a row whose dealer is gone shows in Material and is removed there',async t=>{
 const f=await fixture(t),actor='delete-admin';
 const mediaDeletion=createStudioMediaDeletion({repository:f.repository,mutationTransaction:f.config.presentationTransaction,readIndex:()=>new Map(),
  env:{BLOB_READ_WRITE_TOKEN:'fixture-private-blob'},options:{blobClient:{del:async()=>{assert.fail('bytes wait for the reference gate');}}}});
 const services={repository:f.repository,videoRegistry:async()=>({videos:await f.raw.listMedia()}),mediaDeletion,mutationTransaction:f.config.presentationTransaction,stillAuthorized:async()=>actor};
 const still={schemaVersion:1,id:'eb000000-0000-4000-8000-0000000000a1',role:'portrait',label:'Paow · lobbybild v1',sha256:'a'.repeat(64),size:128,contentType:'image/jpeg',width:720,height:720};
 still.pathname=layerAssetPath(still);
 const saved=await f.raw.readDocument('project'),value=structuredClone(saved.value);
 value.layerAssets=[...(value.layerAssets??[]),still];
 value.dealers.find(row=>row.id==='paow').lobby={still:still.id,loop:null,source:{id:'ed000000-0000-4000-8000-0000000000a1',sha256:'e'.repeat(64)}};
 await f.raw.saveDocument('project',{value,expectedRevision:saved.revision,actor:'fixture',layerMeasurementAuthority});
 const forge=createDealerForgeStore({repository:f.raw,scope:f.scope});
 const scene=id=>({id,title:'Lounge',sequence:1}),material=id=>({kind:'studio-material',id,role:'background',label:'Lounge',pathname:`croupier/media/dealers/x/source/studio-material/${id}/${'f'.repeat(64)}.png`,sha256:'f'.repeat(64)});
 await forge.saveProfile('paow',{studioVersions:[scene('ee000000-0000-4000-8000-0000000000a1')],studioMaterials:[material('ee000000-0000-4000-8000-0000000000a2')]},{actor});
 const dragan=await forge.saveProfile('dragan',{studioVersions:[scene('ee000000-0000-4000-8000-0000000000a3')]},{actor});
 const versions=async()=>f.rows('SELECT operator_id,package_revision FROM croupier_studio.operator_packages ORDER BY 1,2');
 const journal=async()=>f.rows('SELECT event_id FROM croupier_studio.operator_audit_events ORDER BY event_id');
 const before={versions:await versions(),journal:await journal()};
 const body=async()=>({dealerId:'paow',expectedRevision:(await f.raw.readDocument('project')).revision});
 const check=await checkDealerDeletion({...services,body:await body()});
 assert.equal(check.allowed,true,JSON.stringify(check.requires));
 assert.deepEqual([check.affects.lobbyMedia,check.affects.saved,check.removes.lobbyMedia,check.removes.savedProfile],[[{id:still.id,name:still.label}],{materials:1,versions:1},1,true]);
 // A change to what goes with the dealer after the check is a conflict, and nothing is written.
 const profile=await forge.getProfile('paow');await forge.saveProfile('paow',profile.profile,{expectedRevision:profile.revision,actor});
 const project=await f.raw.readDocument('project');
 await assert.rejects(deleteDealer({...services,body:{...await body(),impactToken:check.token}}),{code:'studio_conflict'});
 assert.deepEqual(await f.raw.readDocument('project'),project);assert.equal((await forge.getProfile('paow')).profile.studioMaterials.length,1);
 const fresh=await checkDealerDeletion({...services,body:await body()});
 const after=await deleteDealer({...services,body:{...await body(),impactToken:fresh.token}});
 assert.equal(after.dealers.some(row=>row.id==='paow'),false);assert.equal(after.layerAssets.some(row=>row.id===still.id),false,'the lobby picture left the library');
 assert.deepEqual(after.layerAssetDeletions.filter(row=>row.asset.id===still.id).map(row=>row.state),['pending'],'its bytes wait for the reference gate');
 assert.deepEqual((await forge.getProfile('paow')).profile,{},'the Forge row holds nothing');
 assert.deepEqual(await forge.getProfile('dragan'),dragan,'another dealer\'s row is untouched');
 assert.deepEqual(await versions(),before.versions,'publication history unchanged');assert.deepEqual(await journal(),before.journal,'journal unchanged');
 assert.deepEqual((await f.raw.listPendingMediaDeletions()).map(row=>row.id).sort(),(await f.raw.listMedia()).filter(row=>row.deletion?.state==='pending').map(row=>row.id).sort());
 assert.ok((await f.raw.listPendingMediaDeletions()).length>0&&(await f.raw.listPendingMediaDeletions()).every(row=>row.classification.dealerId==='paow'));
 // A row left by a dealer removed before this (an orphan): Material lists it under Används inte and Ta bort empties it.
 await f.pool.query(`INSERT INTO croupier_studio.forge_dealers(environment_id,workspace_id,dealer_id,revision,profile,actor_id) VALUES($1,$2,'ghost',3,$3::jsonb,'old')`,
  [f.scope.environment,f.scope.workspaceId,JSON.stringify({studioVersions:[scene('ee000000-0000-4000-8000-0000000000b1')],studioMaterials:[material('ee000000-0000-4000-8000-0000000000b2')]})]);
 const known=new Set(after.dealers.map(row=>row.id)),orphans=(await forge.listProfiles()).filter(row=>!known.has(row.dealerId)&&profileHoldsSomething(row.profile)).map(row=>({dealerId:row.dealerId,...profileSummary(row)}));
 assert.deepEqual(orphans,[{dealerId:'ghost',revision:3,materials:1,versions:1}],'the emptied row of the removed dealer is not listed');
 const model=galleryModel({project:after,orphans}),item=model.items.find(row=>row.key==='forge:ghost');
 assert.deepEqual([item.section,item.where,item.badges.map(row=>row.label),item.used],['utan-dealer','Dealern finns inte',['Dealern finns inte'],false]);
 const api=createDealerForgeApi({authorize:async()=>({user:actor,role:'admin',scope:f.scope}),config:f.config,repository:f.repository},{service:{}});
 const client=createDeletionClient({fetchImpl:(path,init)=>api.handle(new Request(PARTNER_ORIGIN+path,{...init,headers:{...init.headers,origin:PARTNER_ORIGIN,'sec-fetch-site':'same-origin'}}))});
 const entries=unusedEntries(model.items,after.revision).filter(row=>row.kind==='dealer-profile');
 const rows=await checkMaterials(client,entries),view=bulkRemovalView(rows);
 assert.deepEqual([view.ready.length,view.sections.find(row=>row.label==='Sparat hos dealern')?.items],[1,['1 dealermaterial','1 sparad scen']]);
 await assert.rejects(client.check('dealer-profile',{dealerId:'dragan'}),{code:'studio_forge_dealer_active'},'a dealer that exists is removed under Dealers');
 const outcome=await removeMaterials(client,view.ready,{readRevision:async()=>(await f.raw.readDocument('project')).revision});
 assert.deepEqual([outcome.removed.length,outcome.stopped],[1,null]);
 assert.deepEqual((await forge.getProfile('ghost')).profile,{});
 await assert.rejects(client.check('dealer-profile',{dealerId:'ghost'}),{code:'studio_forge_profile_missing'});
});
