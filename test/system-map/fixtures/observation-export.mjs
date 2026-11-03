/** Real PostgreSQL semantics in isolated PGlite; no remote endpoint or product data. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,mkdir,readFile,writeFile,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PRESENTATION_PACKAGE_KEY,encodePresentationPackage} from '../../../packages/presentation/server/presentation-package.mjs';
import {layerAssetPath} from '../../../packages/presentation/contracts/presentation-layers.mjs';
import {filmedPresentationFixture} from '../../fixtures/filmed-presentation.mjs';
import {SQL,MAX_ROWS,exportObservation,validateTarget,verifyConnection} from '../../../tools/system-map/observation-export.mjs';
import {cachePath,parseArgs,parseUniqueJson,writeObservation} from '../../../tools/system-map/export-observation.mjs';
const requireGame=createRequire(new URL('../../../services/game/package.json',import.meta.url));
const {PGlite}=requireGame('@electric-sql/pglite');
const db=new PGlite(),temp=await mkdtemp(join(tmpdir(),'atlas-export-'));
const expectCode=code=>error=>error?.code===code;
try{
  await db.exec(`CREATE SCHEMA croupier_studio; CREATE SCHEMA croupier_game;
    CREATE TABLE croupier_studio.documents(environment_id text,workspace_id text,kind text,revision text,value jsonb);
    CREATE TABLE croupier_studio.operators(environment_id text,workspace_id text,operator_id text);
    CREATE TABLE croupier_studio.media_records(environment_id text,workspace_id text,id text,revision text,record jsonb);
    CREATE TABLE croupier_studio.operator_packages(environment_id text,workspace_id text,operator_id text,package_revision bigint,lanes text,tables text,branding text,rooms text);
    CREATE TABLE croupier_game.shared_table_config_heads(room_id text,version text);
    CREATE TABLE croupier_game.shared_table_rooms(room_id text,body text);
    CREATE TABLE croupier_game.shared_table_configs(room_id text,version text,body text);`);
  const database=(await db.query('SELECT current_database() AS name')).rows[0].name;
  const target={schemaVersion:1,environment:'preview',hostname:'ep-fixture.eu-central-1.aws.neon.tech',database,environmentId:'fixture',workspaceId:'fixture',operatorIds:['op'],roomIds:['room']};
  const old=filmedPresentationFixture();old.projectRevision='project-old';
  const current=structuredClone(old);current.projectRevision='project-current';
  current.assets[0].sha256='a'.repeat(64);current.assets[0].pathname=layerAssetPath(current.assets[0]);
  const idle=old.registeredDealers[0].idle,media=[{id:idle.id,sha256:idle.sha256}],lane=old.lanes[0].id;
  const rooms=[{id:'room',operatorId:'op',presentationLaneId:lane,label:'PRIVATE_SENTINEL'}];
  await db.query('INSERT INTO croupier_studio.operators VALUES ($1,$2,$3),($4,$2,$3)', ['fixture','fixture','op','foreign']);
  await db.query('INSERT INTO croupier_studio.documents VALUES ($1,$2,$3,$4,$5),($1,$2,$6,$4,$7)',
    ['fixture','fixture','project','project-current',JSON.stringify({layerAssets:current.assets,private:'PRIVATE_SENTINEL'}),'administration',JSON.stringify({rooms})]);
  await db.query('INSERT INTO croupier_studio.media_records VALUES ($1,$2,$3,$4,$5),($1,$2,$6,$4,$7),($8,$2,$9,$4,$5)',
    ['fixture','fixture',idle.id,'video-current',JSON.stringify({sha256:'d'.repeat(64),url:'PRIVATE_SENTINEL'}),'deleted',JSON.stringify({sha256:'e'.repeat(64),deletion:{}}),'foreign','foreign-media']);
  for(const [scope,rev,presentation] of [['fixture',1,old],['fixture',2,null],['fixture',3,current],['foreign',99,null]]){
    const branding={[PRESENTATION_PACKAGE_KEY]:presentation?encodePresentationPackage(presentation,{allowExtended:true}):{invalid:'unbound-history'},
      roomGameConfigVersions:rev===3?{room:'config-new'}:{},private:'PRIVATE_SENTINEL'};
    await db.query('INSERT INTO croupier_studio.operator_packages VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [scope,'fixture','op',rev,JSON.stringify([lane]),JSON.stringify(['room']),JSON.stringify(branding),rev===1?null:JSON.stringify(rooms)]);
  }
  for(const [version,packageRevision] of [['config-old',1],['config-new',3]])await db.query('INSERT INTO croupier_game.shared_table_configs VALUES ($1,$2,$3)',
    ['room',version,JSON.stringify({roomId:'room',configVersion:version,operatorId:'op',packageRevision,presentationLaneId:lane,material:{media,private:'PRIVATE_SENTINEL'}})]);
  await db.query('INSERT INTO croupier_game.shared_table_config_heads VALUES ($1,$2)',['room','config-new']);
  await db.query('INSERT INTO croupier_game.shared_table_rooms VALUES ($1,$2)',['room',JSON.stringify({configVersion:'config-old',players:['PRIVATE_SENTINEL']})]);
  const calls=[],client={async query(sql,params){calls.push(sql);return db.query(sql,params);}};
  const run=(overrides={},port=client)=>exportObservation(port,{target:{...target,...overrides},readerRevision:'1'.repeat(40)});
  const result=await run();
  assert.equal(result.schemaVersion,2);assert.equal(result.evidence.runtimeObserved,false);
  assert.deepEqual(result.consumers.filter(c=>c.kind==='published-package').map(c=>c.packageRevision).sort(),[1,3]);
  assert.deepEqual(result.consumers.find(c=>c.configVersion==='config-new').selections,['config-head','package-binding']);
  assert.deepEqual(result.consumers.find(c=>c.configVersion==='config-old').selections,['persisted-room']);
  assert.ok(result.assets.some(a=>a.id===old.assets[0].id&&a.sha256===old.assets[0].sha256&&a.projectRevision==='project-old'));
  assert.ok(result.assets.some(a=>a.id===old.assets[0].id&&a.sha256===current.assets[0].sha256&&a.projectRevision==='project-current'));
  assert.ok(result.assets.some(a=>a.id===idle.id&&a.sha256==='d'.repeat(64)&&a.recordRevision==='video-current'&&a.projectRevision===null));
  assert.ok(result.assets.some(a=>a.id===idle.id&&a.sha256===idle.sha256&&a.recordRevision===null));
  assert.ok(!JSON.stringify(result).includes('PRIVATE_SENTINEL'));
  assert.ok(!result.assets.some(a=>['deleted','foreign-media'].includes(a.id)));
  assert.equal(calls[0],'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');assert.equal(calls.at(-1),'ROLLBACK');
  assert.ok(calls.every(sql=>/^(SELECT|BEGIN|SET LOCAL|ROLLBACK)/.test(sql)));
  assert.equal((await db.query("SELECT current_setting('transaction_read_only') AS value")).rows[0].value,'off');

  // Fail closed on wrong caller target, unavailable metadata and foreign/global room references.
  await assert.rejects(run({database:'wrong'}),expectCode('atlas_export_database_identity'));
  await assert.rejects(run({workspaceId:'wrong'}),expectCode('atlas_export_operator_scope'));
  await assert.rejects(run({operatorIds:['missing']}),expectCode('atlas_export_operator_scope'));
  await assert.rejects(run({roomIds:['foreign-room']}),expectCode('atlas_export_room_scope'));
  const badConfig=patch=>({async query(sql,params){const value=await db.query(sql,params);if(sql===SQL.configs)value.rows[0]={...value.rows[0],...patch};return value;}});
  await assert.rejects(run({},badConfig({operator_id:'foreign'})),expectCode('atlas_export_config_scope'));
  await assert.rejects(run({},badConfig({package_revision:4})),expectCode('atlas_export_config_revision'));
  await assert.rejects(run({},badConfig({media:[{id:idle.id,sha256:'f'.repeat(64)}]})),expectCode('atlas_export_config_material'));
  for(const sqlToBreak of [SQL.media,SQL.configs,SQL.packages]){
    const port={async query(sql,params){if(sql===sqlToBreak)return {rows:sql===SQL.media?Array(MAX_ROWS+1).fill({}):[]};return db.query(sql,params);}};
    await assert.rejects(run({},port));
    assert.equal((await db.query("SELECT current_setting('transaction_read_only') AS value")).rows[0].value,'off');
  }
  // With no explicit operators/rooms the registry alone is the full declared scope.
  const registry=await run({operatorIds:[],roomIds:[]});assert.equal(registry.consumers.length,0);assert.equal(registry.assets.length,3);
  // Latest package rooms alone own scope. The bound old package above has no rooms,
  // but its exact frozen media remains readable through that current authority.
  const setLatestRooms=value=>db.query('UPDATE croupier_studio.operator_packages SET rooms=$1 WHERE environment_id=$2 AND package_revision=3',[value,'fixture']);
  const setAdmin=value=>db.query("UPDATE croupier_studio.documents SET value=$1 WHERE environment_id=$2 AND kind='administration'",[JSON.stringify(value),'fixture']);
  const rejectAuthority=async(code='atlas_export_room_authority_unavailable')=>{
    await assert.rejects(run(),expectCode(code));
    assert.equal((await db.query("SELECT current_setting('transaction_read_only') AS value")).rows[0].value,'off');
  };
  await setLatestRooms(null);
  await rejectAuthority(); // SQL NULL must not borrow still-stored Admin rooms.
  await setAdmin({});
  await rejectAuthority(); // Today's stored Admin document has no room registry.
  await setAdmin({rooms});
  await setLatestRooms('[]');
  await rejectAuthority('atlas_export_room_scope');
  for(const value of ['null','{}','"not-an-array"']){
    await setLatestRooms(value);
    await rejectAuthority(); // Invalid JSON shapes give the same explicit authority error.
  }
  await setLatestRooms(JSON.stringify([{...rooms[0],operatorId:'foreign'}]));
  await rejectAuthority('atlas_export_room_scope');
  await setLatestRooms(JSON.stringify(rooms));
  await setAdmin({});
  const withoutAdminRooms=await run();
  assert.deepEqual(withoutAdminRooms.consumers,result.consumers);
  assert.deepEqual(withoutAdminRooms.assets,result.assets);
  assert.deepEqual(withoutAdminRooms.relations,result.relations);
  await setAdmin({rooms});
  await db.exec('ALTER TABLE croupier_studio.operator_packages DROP COLUMN rooms');
  await rejectAuthority(); // Missing column cannot revive the retired fallback.
  assert.deepEqual((await run({operatorIds:[],roomIds:[]})).consumers,[]);

  const connection=`postgresql://fixture:PRIVATE_SENTINEL@${target.hostname}/${database}?sslmode=require`;
  assert.equal(verifyConnection(connection,target),connection);
  for(const url of [connection.replace(target.hostname,'ep-wrong.eu-central-1.aws.neon.tech'),connection.replace(database+'?', 'wrong?'),connection.replace('require','disable'),connection+'&options=secret',connection+'&sslmode=disable']){
    assert.throws(()=>verifyConnection(url,target),expectCode('atlas_export_connection_target'));
  }
  assert.throws(()=>validateTarget({...target,operatorIds:['op','op']}));
  assert.throws(()=>validateTarget({...target,hostname:'localhost'}));
  assert.throws(()=>parseArgs(['--environment','preview','--target','x']));
  assert.throws(()=>parseUniqueJson('{"environment":"preview","environment":"production"}'),expectCode('atlas_export_duplicate_key'));
  assert.throws(()=>parseUniqueJson('{"scope":{"id":1,"i\\u0064":2}}'),expectCode('atlas_export_duplicate_key'));
  assert.deepEqual(parseUniqueJson('{"a":[{"id":"x"},{"id":"y"}]}'),{a:[{id:'x'},{id:'y'}]});
  assert.equal(parseArgs(['--environment','production','--target','x','--output','y']).environment,'production');
  await mkdir(join(temp,'.cache'));
  const output=join(temp,'.cache','snapshot.json');
  await writeObservation(temp,output,result);assert.deepEqual(JSON.parse(await readFile(output,'utf8')),result);
  const before=await readFile(output,'utf8');
  await assert.rejects(writeObservation(temp,output,{...result,environment:'production'}),expectCode('atlas_export_output_environment'));
  await assert.rejects(writeObservation(temp,output,{...result,oversize:'x'.repeat(2_000_000)}),expectCode('atlas_export_output_limit'));
  assert.equal(await readFile(output,'utf8'),before);
  await writeFile(join(temp,'.cache','report.json'),'{}');
  await assert.rejects(writeObservation(temp,'.cache/report.json',result),expectCode('atlas_export_output_environment'));
  await writeFile(join(temp,'.cache','target.json'),JSON.stringify(target));
  await assert.rejects(writeObservation(temp,'.cache/target.json',result),expectCode('atlas_export_output_environment'));
  await assert.rejects(cachePath(temp,'../outside.json'),expectCode('atlas_export_private_path'));
  const external=join(temp,'external');await mkdir(external);
  await symlink(external,join(temp,'.cache','linked'),process.platform==='win32'?'junction':'dir');
  await assert.rejects(writeObservation(temp,'.cache/linked/out.json',result),expectCode('atlas_export_private_path'));
  console.log(JSON.stringify(result));
}finally{await db.close();await rm(temp,{recursive:true,force:true});}
