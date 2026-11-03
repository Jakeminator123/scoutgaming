/** Bounded metadata projection. No writers, product mutations, URLs or profile payloads in output. */
import {createHash} from 'node:crypto';
import {readPackagePresentation, PRESENTATION_PACKAGE_KEY} from '../../packages/presentation/server/presentation-package.mjs';

const ID=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/, HASH=/^[a-f0-9]{64}$/;
export const MAX_ROWS=5000;
export const BOUNDARIES=Object.freeze({packages:'latest-and-room-bound',rooms:'package-binding-head-and-persisted',
  assets:'current-register-and-referenced-snapshots',roomAssets:'material-media-and-lane-allowlists',
  excluded:['draft-selection','unbound-history','other-scopes','runtime-playback','blob-bytes']});
export class ObservationExportError extends Error { constructor(code){super(code);this.code=code;} }
const need=(ok,code='atlas_export_invalid_projection')=>{if(!ok)throw new ObservationExportError(code);};
const id=value=>typeof value==='string'&&ID.test(value);
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join()===keys.slice().sort().join();
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const revision=value=>{need(typeof value==='number'||typeof value==='string'&&/^[1-9][0-9]*$/.test(value));const number=Number(value);need(Number.isSafeInteger(number)&&number>0);return number;};
const ids=(values,max)=>Array.isArray(values)&&values.length<=max&&values.every(id)&&new Set(values).size===values.length;
const rows=result=>{need(Array.isArray(result?.rows)&&result.rows.length<=MAX_ROWS,'atlas_export_limit_or_response');return result.rows;};

export function validateTarget(value){
  need(exact(value,['schemaVersion','environment','hostname','database','environmentId','workspaceId','operatorIds','roomIds']), 'atlas_export_target');
  need(value.schemaVersion===1&&['preview','production'].includes(value.environment),'atlas_export_target');
  need(typeof value.hostname==='string'&&/^ep-[a-z0-9-]+(?:\.[a-z0-9-]+)*\.neon\.tech$/.test(value.hostname),'atlas_export_target');
  need(id(value.database)&&typeof value.environmentId==='string'&&/^[a-z][a-z0-9_-]{0,62}$/.test(value.environmentId)&&id(value.workspaceId),'atlas_export_target');
  need(ids(value.operatorIds,64)&&ids(value.roomIds,256)&&(!value.roomIds.length||value.operatorIds.length),'atlas_export_target');
  return structuredClone(value);
}

export function verifyConnection(value,target){
  validateTarget(target);
  let url;try{url=new URL(value);}catch{throw new ObservationExportError('atlas_export_connection_target');}
  need(['postgres:','postgresql:'].includes(url.protocol)&&url.hostname===target.hostname&&decodeURIComponent(url.pathname.slice(1))===target.database
    &&url.username&&url.password&&!url.hash&&(!url.port||url.port==='5432')
    &&['require','verify-ca','verify-full'].includes(url.searchParams.get('sslmode'))
    &&[...url.searchParams.keys()].every(key=>['sslmode','channel_binding'].includes(key))
    &&new Set(url.searchParams.keys()).size===[...url.searchParams.keys()].length, 'atlas_export_connection_target');
  return value;
}

const packageColumns=`p.operator_id,p.package_revision,
  CASE WHEN octet_length(p.lanes)<=8192 THEN p.lanes::jsonb END AS lanes,
  CASE WHEN octet_length(p.tables)<=150000 THEN p.tables::jsonb END AS tables,
  CASE WHEN octet_length(p.branding)<=32768 THEN p.branding::jsonb->'${PRESENTATION_PACKAGE_KEY}' END AS presentation`;
// Only current packages grant room scope. Historical packages supply frozen media.
const currentRoomColumns=`(SELECT COALESCE(jsonb_object_agg(key,value),'{}'::jsonb)
   FROM jsonb_each(COALESCE(p.branding::jsonb->'roomGameConfigVersions','{}'::jsonb)) WHERE key=ANY($4::text[])) AS config_versions,
  CASE WHEN jsonb_typeof((to_jsonb(p)->>'rooms')::jsonb)='array' THEN
   (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',r->>'id','operatorId',r->>'operatorId','presentationLaneId',r->>'presentationLaneId')),'[]'::jsonb)
    FROM (SELECT r FROM jsonb_array_elements((to_jsonb(p)->>'rooms')::jsonb) r
     WHERE r->>'operatorId'=p.operator_id AND r->>'id'=ANY($4::text[]) LIMIT 257) selected)
   END AS rooms`;

export const SQL=Object.freeze({
  identity:`SELECT current_database() AS database, current_setting('transaction_read_only') AS read_only,
    current_setting('transaction_isolation') AS isolation, transaction_timestamp() AS observed_at`,
  operators:`SELECT operator_id FROM croupier_studio.operators WHERE environment_id=$1 AND workspace_id=$2 AND operator_id=ANY($3::text[]) ORDER BY operator_id LIMIT 5001`,
  project:`SELECT revision,(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',a->>'id','kind',a->>'role','sha256',a->>'sha256')),'[]'::jsonb)
    FROM (SELECT a FROM jsonb_array_elements(COALESCE(value->'layerAssets','[]'::jsonb)) a WHERE a->>'role' IN ('background','table') LIMIT 5001) selected) AS assets
    FROM croupier_studio.documents WHERE environment_id=$1 AND workspace_id=$2 AND kind='project' LIMIT 2`,
  media:`SELECT id::text,revision,record->>'sha256' AS sha256 FROM croupier_studio.media_records
    WHERE environment_id=$1 AND workspace_id=$2 AND NOT(record ? 'deletion') ORDER BY id LIMIT 5001`,
  latest:`SELECT DISTINCT ON(p.operator_id) ${packageColumns},${currentRoomColumns} FROM croupier_studio.operator_packages p
    WHERE p.environment_id=$1 AND p.workspace_id=$2 AND p.operator_id=ANY($3::text[])
    ORDER BY p.operator_id,p.package_revision DESC LIMIT 5001`,
  heads:`SELECT room_id,version FROM croupier_game.shared_table_config_heads WHERE room_id=ANY($1::text[]) ORDER BY room_id LIMIT 5001`,
  persisted:`SELECT room_id,body::jsonb->>'configVersion' AS version FROM croupier_game.shared_table_rooms WHERE room_id=ANY($1::text[]) ORDER BY room_id LIMIT 5001`,
  configs:`SELECT c.room_id,c.version,c.body::jsonb->>'roomId' AS body_room_id,c.body::jsonb->>'configVersion' AS body_version,
    c.body::jsonb->>'operatorId' AS operator_id,c.body::jsonb->>'packageRevision' AS package_revision,
    c.body::jsonb->>'presentationLaneId' AS lane_id,c.body::jsonb->'material'->'media' AS media
    FROM croupier_game.shared_table_configs c JOIN unnest($1::text[],$2::text[]) AS b(room_id,version) USING(room_id,version) ORDER BY c.room_id,c.version LIMIT 5001`,
  packages:`SELECT ${packageColumns} FROM croupier_studio.operator_packages p
    JOIN unnest($3::text[],$4::bigint[]) AS b(operator_id,package_revision) USING(operator_id,package_revision)
    WHERE p.environment_id=$1 AND p.workspace_id=$2 ORDER BY p.operator_id,p.package_revision LIMIT 5001`,
});

const packageKey=(operator,rev)=>`${operator}\0${rev}`;
const configKey=(room,version)=>`${room}\0${version}`;

/** Receives one already connected client. Every SELECT uses one READ ONLY snapshot. */
export async function exportObservation(client,{target,readerRevision}){
  target=validateTarget(target);
  need(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(readerRevision),'atlas_export_reader_revision');
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try{
    await client.query("SET LOCAL statement_timeout='15000ms'");
    await client.query("SET LOCAL lock_timeout='3000ms'");
    const [identity]=rows(await client.query(SQL.identity));
    need(identity?.database===target.database&&identity.read_only==='on'&&identity.isolation==='repeatable read','atlas_export_database_identity');
    const observed=new Date(identity.observed_at);need(Number.isFinite(observed.valueOf()),'atlas_export_database_identity');
    const scope=[target.environmentId,target.workspaceId],operators=new Set(target.operatorIds),requestedRooms=new Set(target.roomIds);
    const found=rows(await client.query(SQL.operators,[...scope,target.operatorIds]));
    need(found.length===operators.size&&found.every(row=>operators.has(row.operator_id))&&new Set(found.map(row=>row.operator_id)).size===found.length,'atlas_export_operator_scope');
    const projects=rows(await client.query(SQL.project,scope));need(projects.length===1&&id(projects[0].revision),'atlas_export_project_missing');
    const project=projects[0],media=rows(await client.query(SQL.media,scope));
    const latest=rows(await client.query(SQL.latest,[...scope,target.operatorIds,target.roomIds]));
    need(latest.length===operators.size&&new Set(latest.map(row=>row.operator_id)).size===latest.length,'atlas_export_package_missing');
    const packages=new Map(),roomOwners=new Map(),bindings=new Map();
    const addBinding=(room,version,selection)=>{
      need(requestedRooms.has(room)&&roomOwners.has(room)&&id(version),'atlas_export_room_scope');
      const key=configKey(room,version),entry=bindings.get(key)??{room,version,selections:new Set()};entry.selections.add(selection);bindings.set(key,entry);
    };
    for(const pack of latest){
      need(Array.isArray(pack.rooms),'atlas_export_room_authority_unavailable');
      need(operators.has(pack.operator_id)&&ids(pack.tables,1000)&&pack.rooms.length<=256,'atlas_export_package_scope');
      pack.package_revision=revision(pack.package_revision);pack.selections=['latest-package'];
      packages.set(packageKey(pack.operator_id,pack.package_revision),pack);
      for(const room of pack.rooms){
        if(!requestedRooms.has(room.id))continue;
        need(room.operatorId===pack.operator_id&&pack.tables.includes(room.id)&&!roomOwners.has(room.id),'atlas_export_room_scope');
        roomOwners.set(room.id,pack.operator_id);
      }
    }
    need(roomOwners.size===requestedRooms.size,'atlas_export_room_scope');
    for(const pack of latest)for(const room of target.roomIds)if(roomOwners.get(room)===pack.operator_id&&pack.config_versions?.[room])addBinding(room,pack.config_versions[room],'package-binding');
    if(target.roomIds.length){
      for(const [sql,selection] of [[SQL.heads,'config-head'],[SQL.persisted,'persisted-room']]){
        const result=rows(await client.query(sql,[target.roomIds]));need(new Set(result.map(row=>row.room_id)).size===result.length);
        for(const row of result)addBinding(row.room_id,row.version,selection);
      }
    }
    need(target.roomIds.every(room=>[...bindings.values()].some(row=>row.room===room)),'atlas_export_room_config_missing');
    const refs=[...bindings.values()],configs=refs.length?rows(await client.query(SQL.configs,[refs.map(r=>r.room),refs.map(r=>r.version)])):[];
    need(configs.length===refs.length&&new Set(configs.map(row=>configKey(row.room_id,row.version))).size===configs.length,'atlas_export_config_missing');
    const missing=new Map();
    for(const config of configs){
      need(bindings.has(configKey(config.room_id,config.version))&&config.body_room_id===config.room_id&&config.body_version===config.version
        &&roomOwners.get(config.room_id)===config.operator_id&&id(config.lane_id),'atlas_export_config_scope');
      config.package_revision=revision(config.package_revision);
      const current=latest.find(pack=>pack.operator_id===config.operator_id);need(config.package_revision<=current.package_revision,'atlas_export_config_revision');
      const key=packageKey(config.operator_id,config.package_revision);if(!packages.has(key))missing.set(key,{operator:config.operator_id,revision:config.package_revision});
    }
    if(missing.size){
      const wanted=[...missing.values()],old=rows(await client.query(SQL.packages,[...scope,wanted.map(r=>r.operator),wanted.map(r=>r.revision)]));
      need(old.length===missing.size,'atlas_export_package_missing');
      for(const pack of old){const key=packageKey(pack.operator_id,revision(pack.package_revision));need(missing.has(key)&&!packages.has(key),'atlas_export_package_scope');
        pack.package_revision=revision(pack.package_revision);pack.selections=['room-bound-package'];packages.set(key,pack);}
    }
    return mapObservation({target,readerRevision,observedAt:observed.toISOString().replace(/\.\d{3}Z$/,'Z'),project,media,packages:[...packages.values()],configs,bindings});
  }finally{await client.query('ROLLBACK');}
}

export function mapObservation({target,readerRevision,observedAt,project,media,packages,configs,bindings}){
  const assets=new Map(),consumers=new Map(),relations=new Map(),decoded=new Map();
  const asset=(kind,value,projectRevision=null,recordRevision=null)=>{
    need(['video','background','table'].includes(kind)&&id(value.id)&&typeof value.sha256==='string'&&HASH.test(value.sha256)
      &&(projectRevision===null||id(projectRevision))&&(recordRevision===null||id(recordRevision)));
    const row={id:value.id,kind,recordRevision,projectRevision,sha256:value.sha256},key='asset-'+digest(row);assets.set(key,{key,...row});need(assets.size<=MAX_ROWS,'atlas_export_limit_or_response');return key;
  };
  const consumer=(kind,idValue,operatorId,packageRevision,configVersion,selections)=>{
    need(id(idValue)&&target.operatorIds.includes(operatorId));
    const row={kind,id:idValue,operatorId,packageRevision,configVersion,selections:[...selections].sort()},key='consumer-'+digest([kind,idValue,operatorId,packageRevision,configVersion]);
    consumers.set(key,{key,...row});need(consumers.size<=MAX_ROWS,'atlas_export_limit_or_response');return key;
  };
  const relate=(assetKey,consumerKey,kind)=>{const row={asset:assetKey,consumer:consumerKey,kind};relations.set(JSON.stringify(row),row);need(relations.size<=15000,'atlas_export_limit_or_response');};
  need(Array.isArray(project.assets)&&project.assets.length<=MAX_ROWS);
  for(const row of project.assets)asset(row.kind,row,project.revision);
  for(const row of media)asset('video',row,null,row.revision);
  for(const pack of packages){
    need(target.operatorIds.includes(pack.operator_id)&&ids(pack.lanes,32)&&ids(pack.tables,1000),'atlas_export_package_scope');
    const presentation=readPackagePresentation({lanes:pack.lanes,branding:{[PRESENTATION_PACKAGE_KEY]:pack.presentation}});
    need(presentation,'atlas_export_presentation_missing');
    const key=consumer('published-package',pack.operator_id,pack.operator_id,pack.package_revision,null,pack.selections);
    const videos=new Map(),layers=new Map();
    for(const row of [...(presentation.playback?.media??[]),...(presentation.registeredDealers??[]).flatMap(dealer=>dealer.idle?[dealer.idle]:[])]){
      const prior=videos.get(row.id);need(!prior||prior.sha256===row.sha256);const entry={key:asset('video',row,presentation.projectRevision),sha256:row.sha256};videos.set(row.id,entry);relate(entry.key,key,'frozen-package');
    }
    for(const row of presentation.assets)if(['background','table'].includes(row.role)){const entry=asset(row.role,row,presentation.projectRevision);layers.set(row.id,entry);relate(entry,key,'frozen-package');}
    decoded.set(packageKey(pack.operator_id,pack.package_revision),{pack,presentation,videos,layers});
  }
  for(const config of configs){
    const source=decoded.get(packageKey(config.operator_id,config.package_revision));need(source&&source.pack.tables.includes(config.room_id),'atlas_export_config_scope');
    const lane=source.presentation.lanes.find(row=>row.id===config.lane_id);need(lane&&Array.isArray(config.media)&&config.media.length>0&&config.media.length<=256,'atlas_export_config_material');
    const key=consumer('room-config',config.room_id,config.operator_id,config.package_revision,config.version,bindings.get(configKey(config.room_id,config.version)).selections);
    for(const row of config.media){const found=source.videos.get(row.id);need(found&&found.sha256===row.sha256,'atlas_export_config_material');relate(found.key,key,'room-config');}
    for(const role of ['background','table'])for(const idValue of lane.layers[role].allowed){const found=source.layers.get(idValue);need(found,'atlas_export_config_material');relate(found,key,'room-config');}
  }
  need(assets.size<=MAX_ROWS&&consumers.size<=MAX_ROWS&&relations.size<=15000,'atlas_export_limit_or_response');
  return {schemaVersion:2,observedAt,environment:target.environment,
    source:{kind:'neon-readonly-projection',readerPath:'tools/system-map/export-observation.mjs',readerRevision,projectionSha256:null},
    target:{environmentId:target.environmentId,workspaceId:target.workspaceId,database:target.database,
      endpointSha256:digest([target.hostname,target.database]),verification:'caller-pinned-endpoint-and-scope'},
    evidence:{kind:'stored-reference',transaction:'repeatable-read-read-only',runtimeObserved:false},
    coverage:{operatorIds:[...target.operatorIds].sort(),roomIds:[...target.roomIds].sort(),assetIds:[...new Set([...assets.values()].map(row=>row.id))].sort(),
      checkedRelations:['frozen-package','room-config'],completeness:'scoped',boundaries:structuredClone(BOUNDARIES)},
    assets:[...assets.values()].sort((a,b)=>a.key.localeCompare(b.key)),consumers:[...consumers.values()].sort((a,b)=>a.key.localeCompare(b.key)),relations:[...relations.values()].sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))};
}
