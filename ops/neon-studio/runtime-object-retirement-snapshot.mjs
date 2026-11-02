import {StudioStorageError} from '../../packages/studio-registry/server/storage-contract.mjs';

// These are the inputs to inspectRuntimeObjectConsumers/inspectRuntimeSpeechInputs,
// including the schema ledger and the environment discovery used by speech locks.
// Tuple versions avoid transferring or decoding large JSON/package bodies while
// holding writer locks. Inserts, updates and deletes in ANY scope change the proof.
const sources=[
 ['croupier_studio.storage_migrations'],['croupier_studio.runtime_media_catalogs'],
 ['croupier_studio.documents'],['croupier_studio.operator_packages'],
 ['croupier_studio.operator_branding_drafts'],['croupier_studio.media_records'],
 ['croupier_studio.forge_dealers'],
 ['croupier_studio.forge_jobs',"WHERE status NOT IN ('succeeded','failed','cancelled')"],
 ['croupier_studio.speech_reply_records'],['croupier_studio.speech_requests'],
 ['croupier_studio.moving_speech_bindings'],['croupier_studio.gpu_sessions'],
 ['croupier_studio.speech_execution_leases'],['croupier_studio.gpu_budget_policies'],
 ['croupier_studio.document_history',`WHERE EXISTS (
  SELECT 1 FROM croupier_studio.moving_speech_bindings b JOIN croupier_studio.gpu_sessions s
   ON s.environment_id=b.environment_id AND s.session_id=b.session_id
  WHERE s.released_at_ms IS NULL AND b.environment_id=source.environment_id
   AND b.workspace_id=source.workspace_id AND source.kind='project' AND b.project_revision=source.revision)`],
 ['croupier_game.shared_table_configs'],['croupier_game.shared_table_config_heads'],
 // Hands update room bodies frequently. Only the room/config pointer is an
 // inspection input; ordinary game state must not invalidate this proof.
 ['croupier_game.shared_table_rooms','',"jsonb_build_array(room_id,body::jsonb->'configVersion')::text"],
];

export async function runtimeRetirementSnapshot(client,schema){
 const tables=[...sources,...(schema.applied.some(row=>row.version==='021')?[['croupier_studio.operator_materials']]:[])];
 const relations=[...new Set([...tables.map(([name])=>name),'croupier_studio.operator_materials','croupier_studio.operator_material_policies','croupier_studio.operator_ai_attempts'])];
 const parts=tables.map(([table,where='',token="tableoid::text||':'||ctid::text||':'||xmin::text"])=>
  `SELECT '${table}' AS name,'${table}'::regclass::oid AS relation,
   encode(sha256(convert_to(COALESCE(string_agg(token,E'\\n' ORDER BY token COLLATE "C"),''),'UTF8')),'hex') AS versions
   FROM (SELECT ${token} AS token FROM ${table} source ${where}) tuples`);
 const rows=(await client.query(`/* runtime-retirement:consumer-versions */ SELECT
  encode(sha256(convert_to(jsonb_build_array(
   (SELECT jsonb_agg(jsonb_build_array(name,relation,versions) ORDER BY name) FROM (${parts.join('\nUNION ALL\n')}) sources),
   (SELECT jsonb_agg(jsonb_build_array(name,to_regclass(name)::oid,a.attnum,a.attname,a.atttypid,a.atttypmod,a.attnotnull,a.attisdropped) ORDER BY name,a.attnum)
    FROM unnest($1::text[]) names(name) LEFT JOIN pg_attribute a ON a.attrelid=to_regclass(name) AND a.attnum>0),
   EXISTS(SELECT 1 FROM croupier_studio.speech_execution_leases WHERE expires_at_ms>(extract(epoch FROM clock_timestamp())*1000)::bigint)
  )::text,'UTF8')),'hex') AS fingerprint`,[relations])).rows;
 if(rows?.length!==1||!(/^[a-f0-9]{64}$/).test(rows[0].fingerprint??''))throw new StudioStorageError('studio_runtime_retirement_coverage_incomplete',503);
 return rows[0].fingerprint;
}
