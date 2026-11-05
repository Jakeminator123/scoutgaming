import {createHash} from 'node:crypto';
import {StudioStorageError,canonicalStudioJson,validateStudioScope} from '../../packages/studio-registry/server/storage-contract.mjs';
import {validatePrivateMedia} from '../../packages/studio-registry/server/private-media-contract.mjs';
import {normalizeDealerSpeechProfile} from '../../packages/presentation/contracts/dealer-speech-profile.mjs';
import {verifyMovingSpeechBinding} from '../../services/game/speech/moving/moving-speech-binding.mjs';
import {validateMovingBankArtifacts} from '../../services/game/speech/moving/moving-speech-bank-artifacts.mjs';
import workerRelease from '../../services/moving-gpu-worker/release.json' with {type:'json'};

const fail=()=>{throw new StudioStorageError('studio_runtime_retirement_speech_provenance_incomplete',503);};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const same=(a,b)=>canonicalStudioJson(a)===canonicalStudioJson(b);
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===[...keys].sort().join(',');
const files=['pool.mp4','takes.json','sources.json','prep/meta.json','prep/latents.pt','prep/masks.npz','prep/bias.npz'];
const key=value=>value.environment+'\0'+value.sessionId;

/** The port returns bytes, never a boolean readiness claim. Only the two small
 * hash/size-bound JSON objects are read, before any SQL/advisory lock is held.
 * Archive bytes are not fetched: this proves the closed input reference set,
 * not provider terminality, archive playback, visual acceptance or process drain. */
export async function loadRuntimeSpeechInputs({boundSpeechBanks=[],readSpeechBankObject,signal}={}){
 try{
  if(!Array.isArray(boundSpeechBanks)||boundSpeechBanks.length>1000)fail();
  const keys=new Set(),loaded=[];
  async function read(record){
   record=validatePrivateMedia(record);
   if(record.contentType!=='application/json'||record.size>128*1024||typeof readSpeechBankObject!=='function')fail();
   signal?.throwIfAborted();
   const bytes=await readSpeechBankObject(Object.freeze({...record}),{signal});
   if(!(bytes instanceof Uint8Array)||bytes.byteLength!==record.size||sha(bytes)!==record.sha256)fail();
   return JSON.parse(Buffer.from(bytes).toString('utf8'));
  }
  for(const item of boundSpeechBanks){
   if(!exact(item,['environment','sessionId','manifest'])||!/^[a-f0-9]{32}$/.test(item.sessionId??''))fail();
   validateStudioScope({environment:item.environment,workspaceId:'provenance'});
   if(keys.has(key(item)))fail();keys.add(key(item));
   const manifestRecord=validatePrivateMedia(structuredClone(item.manifest)),raw=await read(manifestRecord);
   if(!exact(raw,['schemaVersion','sourceSet','archive','receipt']))fail();
   const manifest=validateMovingBankArtifacts(raw);
   if(!manifestRecord.pathname.startsWith(`croupier/media/dealers/${manifest.sourceSet.dealerId}/runtime/moving-bank/`))fail();
   const receipt=await read(manifest.receipt);
   if(!exact(receipt,['status','dealerId','workerAvatar','sourceSetSha256','clips','poolFrames','visualApproval','files','avatarSha256','inputReceiptSha256'])
    ||receipt.status!=='prepared'||typeof receipt.visualApproval!=='boolean'||!Number.isInteger(receipt.poolFrames)||receipt.poolFrames<1||receipt.poolFrames>4096
    ||receipt.clips!==manifest.sourceSet.clips.length||!exact(receipt.files,files)
    ||[...Object.values(receipt.files),receipt.inputReceiptSha256].some(hash=>!/^[a-f0-9]{64}$/.test(hash??''))
    ||receipt.dealerId!==manifest.sourceSet.dealerId||receipt.workerAvatar!==manifest.sourceSet.workerAvatar
    ||receipt.sourceSetSha256!==manifest.sourceSet.sourceSetSha256||receipt.avatarSha256!==manifest.archive.sha256)fail();
   loaded.push({environment:item.environment,sessionId:item.sessionId,manifestRecord,manifest,receipt});
  }
  return loaded.sort((a,b)=>key(a).localeCompare(key(b)));
 }catch{fail();}
}

/** Called inside the consumer transaction. SQL rows are intentionally retained
 * in the private plan hash: recovery fence, holder, endpoint, state, request,
 * bound profile/media revisions and every bank identity must remain identical. */
export async function inspectRuntimeSpeechInputs(client,inputs,mediaRows,add){
 try{
  async function rows(name,sql){const result=await client.query(`/* runtime-retirement:${name} */ ${sql} LIMIT 10001`);if(!Array.isArray(result.rows)||result.rows.length>10000)fail();return result.rows;}
  const sessions=await rows('speech-sessions',`SELECT to_jsonb(s) AS session,to_jsonb(b) AS bound,to_jsonb(r) AS request
   FROM croupier_studio.gpu_sessions s LEFT JOIN croupier_studio.moving_speech_bindings b
    ON b.environment_id=s.environment_id AND b.session_id=s.session_id
   LEFT JOIN croupier_studio.speech_requests r ON r.environment_id=b.environment_id AND r.request_key=b.request_key
   WHERE s.released_at_ms IS NULL ORDER BY s.environment_id,s.session_id`);
  if(sessions.length!==inputs.length)fail();
  const profiles=await rows('speech-profiles',`SELECT b.environment_id,b.workspace_id,b.session_id,b.project_revision,d.value
   FROM croupier_studio.moving_speech_bindings b JOIN croupier_studio.gpu_sessions s
    ON s.environment_id=b.environment_id AND s.session_id=b.session_id
   JOIN (SELECT environment_id,workspace_id,kind,revision,value FROM croupier_studio.documents
    UNION ALL SELECT environment_id,workspace_id,kind,revision,value FROM croupier_studio.document_history) d
    ON d.environment_id=b.environment_id AND d.workspace_id=b.workspace_id AND d.kind='project' AND d.revision=b.project_revision
   WHERE s.released_at_ms IS NULL`);
  const coverage=(await client.query(`/* runtime-retirement:speech-coverage */ SELECT
   EXISTS(SELECT 1 FROM croupier_studio.speech_execution_leases WHERE expires_at_ms>(extract(epoch FROM clock_timestamp())*1000)::bigint) AS live_lease,
   EXISTS(SELECT 1 FROM croupier_studio.speech_requests WHERE capability='fullfile' AND state NOT IN ('completed','failed')) AS unresolved_fullfile`)).rows?.[0];
  // A live lease still fails, including one belonging to an otherwise bound job.
  if(!coverage||coverage.live_lease!==false||coverage.unresolved_fullfile!==false)fail();
  const snapshot=[];
  for(const row of sessions){
   const {session:s,bound:b,request:r}=row;
   if(!s||!b||!r)fail();
   validateStudioScope({environment:s.environment_id,workspaceId:b.workspace_id});
   const binding=verifyMovingSpeechBinding(b.binding),input=inputs.find(item=>item.environment===s.environment_id&&item.sessionId===s.session_id);
   if(!input||b.environment_id!==s.environment_id||b.session_id!==s.session_id||binding.sessionId!==s.session_id
    ||r.environment_id!==s.environment_id||r.request_key!==b.request_key||r.capability!=='stream'
    ||s.lease_resource!=='stream-session'||!s.endpoint_id||!s.holder_id||!Number.isSafeInteger(s.lease_fence)||s.lease_fence<1||s.worker_id!=='croupier-'+s.session_id
    ||!['reserved','submission_started','submission_uncertain','running','cancelling','terminal'].includes(s.state)
    ||!['reserved','submission_started','submission_uncertain','completed','failed'].includes(r.state))fail();
   // This audited worker contract has a closed bank/PCM/frame input surface.
   // Unknown releases retain conservative coverage; callers cannot opt one in.
   if(binding.releaseSha256!==workerRelease.releaseSha256||sha(JSON.stringify({schemaVersion:workerRelease.schemaVersion,files:workerRelease.files}))!==workerRelease.releaseSha256)fail();
   const {manifest,manifestRecord,receipt}=input,source=manifest.sourceSet;
   if(source.dealerId!==binding.dealerId||source.workerAvatar!==binding.workerAvatar||source.sourceSetSha256!==binding.sourceSetSha256
    ||manifest.archive.sha256!==binding.avatarSha256||manifest.receipt.sha256!==binding.bankReceiptSha256)fail();
   const refs=b.media_references;
   if(!Array.isArray(refs)||refs.length!==source.clips.length||new Set(refs.map(ref=>ref.id)).size!==refs.length)fail();
   const records=[];
   for(const ref of refs){
    if(!exact(ref,['id','pathname','revision','sha256']))fail();
    const clip=source.clips.find(clip=>clip.videoId===ref.id&&clip.sha256===ref.sha256);
    const matches=mediaRows.filter(m=>m.environment_id===s.environment_id&&m.workspace_id===b.workspace_id&&m.id===ref.id);
    if(!clip||matches.length!==1)fail();
    const m=matches[0],record=m.record;
    if(!record||m.revision!==ref.revision||record.id!==ref.id||record.pathname!==ref.pathname||record.sha256!==ref.sha256||record.size!==clip.bytes
     ||record.contentType!=='video/mp4'||record.classification?.dealerId!==binding.dealerId||record.classification?.archived===true
     ||record.classification?.recordedSpeech||record.deletion||!['idle','action'].includes(record.classification?.kind))fail();
    records.push(m);
   }
   const boundProfiles=profiles.filter(p=>p.environment_id===s.environment_id&&p.workspace_id===b.workspace_id&&p.session_id===s.session_id&&p.project_revision===b.project_revision)
    .map(p=>{const project=typeof p.value==='string'?JSON.parse(p.value):p.value;const dealers=project?.dealers?.filter(d=>d.id===binding.dealerId);if(dealers?.length!==1)fail();return normalizeDealerSpeechProfile(dealers[0].speechProfile);});
   if(!boundProfiles.length||boundProfiles.some(p=>!same(p,boundProfiles[0])))fail();
   const profile=boundProfiles[0],ref=profile.reference,clip=source.clips.find(c=>c.videoId===ref?.videoId&&c.sha256===ref?.sha256);
   if(profile.state!=='enabled'||ref?.kind!=='motion-video'||sha(JSON.stringify(profile))!==binding.profileRevision
    ||!clip||Math.floor(ref.offsetMs*clip.fps/1000)>=clip.frameCount)fail();
   const value={session:s,bound:b,request:r,profile,records:records.sort((a,b)=>a.id.localeCompare(b.id)),bank:{manifestRecord,manifest,receipt}};
   add(value);snapshot.push(value);
  }
  return {sessions:snapshot,complete:true};
 }catch{fail();}
}

// Admission takes Studio -> speech; recovery takes speech alone. Retirement
// takes its existing Studio/global writer/object fences before sorted speech
// fences, and never acquires a second Studio scope while holding speech.
export async function lockRuntimeSpeechEnvironments(client,scope){
 const result=await client.query(`/* runtime-retirement:speech-environments */ SELECT environment_id FROM (
  SELECT $1::text AS environment_id UNION SELECT environment_id FROM croupier_studio.gpu_sessions
  UNION SELECT environment_id FROM croupier_studio.speech_execution_leases UNION SELECT environment_id FROM croupier_studio.speech_requests
  UNION SELECT environment_id FROM croupier_studio.gpu_budget_policies UNION SELECT environment_id FROM croupier_studio.documents
  UNION SELECT environment_id FROM croupier_studio.media_records UNION SELECT environment_id FROM croupier_studio.runtime_media_catalogs
 ) environments ORDER BY environment_id LIMIT 10001`,[scope.environment]);
 if(!Array.isArray(result.rows)||result.rows.length>10000)fail();
 for(const row of result.rows){validateStudioScope({environment:row.environment_id,workspaceId:'provenance'});
  await client.query('/* runtime-retirement:speech-lock */ SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['croupier:speech:'+row.environment_id]);}
}
