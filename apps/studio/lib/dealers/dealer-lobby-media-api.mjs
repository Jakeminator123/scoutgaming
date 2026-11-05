// Lobbymedia (capability v47): one staff-only route that stores a dealer's lobby still and silent lobby loop, derived
// by the engine from the dealer's base loop (POST /api/studio-lobby-media), as two `portrait` materials and binds them
// on the dealer (dealers[].lobby) with the base loop they came from. The browser carries the derived bytes here because
// the engine writes nothing; this server verifies the bytes (format, dimensions, no sound) before anything is stored,
// like the layer upload. The dealer's earlier lobbymedia move to the material archive (Material › Arkiverat), so a
// renewed picture never fills the shared library. Published rooms show the new pictures after their next publication.
import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {canonicalStudioJson,StudioStorageError,validateActor,validateStudioScope} from '../../../../packages/studio-registry/server/document-contract.mjs';
import {layerMeasurementAuthority} from '../../../../packages/studio-registry/server/layer-measurement-authority.mjs';
import {assertNativeStudioRequest,nativeStudioErrorResponse,studioNativeRuntime} from '../studio-native-runtime.mjs';
import {normalizeNativeStudioRequest} from '../studio-native-request.mjs';
import {deletePrivateMedia,getPrivateMedia,isCloudMediaConfigured,putPrivateMedia,validatePrivateMedia} from '../cloud-media-store.mjs';
import {inspectLayerMedia} from '../layer-media-inspection.mjs';
import {layerAssetPath,validateLayerAsset} from '../../../../packages/presentation/contracts/layer-asset-contract.mjs';
import {LOBBY_LOOP_TYPES,LOBBY_MEDIA_ROLE,LOBBY_STILL_TYPES,lobbyMediaAssetIds,validateDealerLobbyMedia} from '../../../../packages/presentation/contracts/lobby-media.mjs';
import {isDealerId} from '../../../../packages/presentation/contracts/dealer-identity.mjs';
import {ownDealerIdle} from '../../../../packages/presentation/runtime/registered-idle.mjs';

const HEADERS=Object.freeze({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
// Vercel's request body ceiling is 4.5 MB; the still is at most 1 MB and the loop at most 2 MB before base64, so
// both fit one request (4/3 of 3 MB) with room for the rest of the body. The engine applies the same ceilings.
export const LOBBY_MEDIA_LIMITS=Object.freeze({body:4_400_000,still:1_000_000,loop:2_000_000,label:80});
// The project's archive holds at most this many materials (studio-model layerAssetTrash).
const TRASH_LIMIT=128;
const STATUS=Object.freeze({lobby_media_invalid_request:400,lobby_media_dealer_missing:404,lobby_media_stale:409,lobby_media_source_invalid:422,
  lobby_media_invalid_file:415,lobby_media_loop_audio:422,lobby_media_unavailable:503});
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/,SHA256=/^[a-f0-9]{64}$/,REVISION=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/;

export class LobbyMediaError extends Error { constructor(code) { super(code); this.code=code; } }
const lobbyFail=code=>{ throw new LobbyMediaError(code); };
const invalid=()=>lobbyFail('lobby_media_invalid_request');
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const signatures={
  'image/jpeg':bytes=>bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff,
  'image/png':bytes=>bytes.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])),
  'image/webp':bytes=>bytes.subarray(0,4).toString('latin1')==='RIFF'&&bytes.subarray(8,12).toString('latin1')==='WEBP',
  'video/mp4':bytes=>bytes.subarray(4,8).toString('latin1')==='ftyp',
  'video/webm':bytes=>bytes[0]===0x1a&&bytes[1]===0x45&&bytes[2]===0xdf&&bytes[3]===0xa3,
};
function filePart(value,types,limit) {
  if (!plain(value)||Object.keys(value).sort().join(',')!=='contentType,data'||!types.includes(value.contentType)
    ||typeof value.data!=='string'||value.data.length>Math.ceil(limit/3)*4+8||!/^[A-Za-z0-9+/]*={0,2}$/.test(value.data)) invalid();
  const bytes=Buffer.from(value.data,'base64');
  if (bytes.length<16||bytes.length>limit||!signatures[value.contentType](bytes)) invalid();
  return {bytes,contentType:value.contentType};
}
/** {dealerId, expectedRevision, source:{id,sha256}, still:{data,contentType}, loop:{data,contentType}|null}, exact fields; data is base64. */
export function validateLobbyMediaRequest(body) {
  if (!plain(body)||Object.keys(body).sort().join(',')!=='dealerId,expectedRevision,loop,source,still'
    ||!isDealerId(body.dealerId)||typeof body.expectedRevision!=='string'||!REVISION.test(body.expectedRevision)
    ||!plain(body.source)||Object.keys(body.source).sort().join(',')!=='id,sha256'||!UUID.test(body.source.id??'')||!SHA256.test(body.source.sha256??'')) invalid();
  return Object.freeze({dealerId:body.dealerId,expectedRevision:body.expectedRevision,source:{id:body.source.id,sha256:body.source.sha256},
    still:filePart(body.still,LOBBY_STILL_TYPES,LOBBY_MEDIA_LIMITS.still),loop:body.loop===null?null:filePart(body.loop,LOBBY_LOOP_TYPES,LOBBY_MEDIA_LIMITS.loop)});
}

// "<Dealer> · lobbybild v<n>" / "<Dealer> · lobbyloop v<n>": the version, or 0 for another label.
function pictureVersion(dealerLabel,kind,label) {
  const clean=String(dealerLabel).replace(/[\u0000-\u001f\u007f-\u009f<>]/gu,'').replace(/\s+/g,' ').trim()||'Dealer';
  const suffix=n=>` · ${kind} v${n}`,named=n=>clean.slice(0,LOBBY_MEDIA_LIMITS.label-suffix(n).length).trim()+suffix(n);
  const match=typeof label==='string'?new RegExp(` · ${kind} v(\\d{1,6})$`).exec(label):null;
  return {version:match&&label===named(Number(match[1]))?Number(match[1]):0,named};
}
/** Labels one past the dealer's highest lobbymedia version, archived ones included. */
export function lobbyMediaLabels(dealer,project) {
  const assets=[...(project.layerAssets??[]),...(project.layerAssetTrash??[]).map(row=>row.asset)].filter(row=>row?.role===LOBBY_MEDIA_ROLE);
  const next=kind=>pictureVersion(dealer.label,kind,'').named(Math.max(0,...assets.map(row=>pictureVersion(dealer.label,kind,row.label).version))+1);
  return {still:next('lobbybild'),loop:next('lobbyloop')};
}
/** The project with the new materials in the library, the dealer bound to them and its earlier lobbymedia archived
 * (while the archive has room; without `archive` they stay in the library). */
export function withLobbyMedia(project,dealerId,{records,lobby},now=new Date().toISOString(),{archive=true}={}) {
  const dealers=(project.dealers??[]).map(dealer=>dealer.id===dealerId?{...dealer,lobby}:dealer);
  const previous=new Set(lobbyMediaAssetIds((project.dealers??[]).find(dealer=>dealer.id===dealerId)?.lobby).filter(id=>!lobbyMediaAssetIds(lobby).includes(id)));
  const trash=project.layerAssetTrash??[];
  const archived=archive?(project.layerAssets??[]).filter(row=>previous.has(row.id)).slice(0,Math.max(0,TRASH_LIMIT-trash.length)):[];
  const gone=new Set(archived.map(row=>row.id));
  return {...project,dealers,layerAssets:[...(project.layerAssets??[]).filter(row=>!gone.has(row.id)),...records],
    ...(archived.length?{layerAssetTrash:[...trash,...archived.map(asset=>({asset,archivedAt:now}))]}:{})};
}

async function readBounded(request) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||'')) invalid();
  const length=request.headers.get('content-length');
  if (length!==null&&(!/^\d+$/.test(length)||Number(length)>LOBBY_MEDIA_LIMITS.body)) invalid();
  const reader=request.body?.getReader();if (!reader) invalid();
  let size=0;const chunks=[];
  try {
    for (;;) { const {done,value}=await reader.read();if (done) break;size+=value.byteLength;if (size>LOBBY_MEDIA_LIMITS.body) { await reader.cancel();invalid(); }chunks.push(Buffer.from(value)); }
  } finally { reader.releaseLock(); }
  try { return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))); } catch { return invalid(); }
}

export function createDealerLobbyMediaApi({authorize,config,repository,mutationTransaction,env=process.env,inspectMedia=inspectLayerMedia,
  privateMedia={get:getPrivateMedia,put:putPrivateMedia,delete:deletePrivateMedia},newId=randomUUID,now=()=>new Date().toISOString()}={}) {
  if (typeof authorize!=='function'||!config||!['/api/admin','/studio/api/admin'].includes(config.apiBase)
    ||!repository?.readDocument||!repository?.saveDocument||!repository?.getMedia||typeof mutationTransaction!=='function') throw new StudioStorageError('studio_invalid_configuration',503);
  const scope=validateStudioScope(config.scope),path=`${config.apiBase==='/api/admin'?'/api':'/studio/api'}/dealers/lobby-media`;
  const mediaOptions={env:Object.freeze({...env}),cacheDir:join(tmpdir(),'croupier-private-media')};
  // The same staff gate as the layer-asset upload and the scene export: admin or superadmin in this scope.
  async function staff(request) {
    const session=await authorize(request);
    if (!session||!['admin','superadmin'].includes(session.role)
      ||canonicalStudioJson(validateStudioScope(session.scope))!==canonicalStudioJson(scope)) throw new StudioStorageError('studio_request_rejected',403);
    return Object.freeze({user:validateActor(session.user),role:session.role});
  }
  /** The source must be the dealer's saved base loop: the lobby shows the dealer as the table does. */
  async function assertSource(project,dealerId,source) {
    const record=await repository.getMedia(source.id),metadata=record?.classification;
    if (!record||record.deletion||metadata?.archived||record.sha256!==source.sha256||metadata?.dealerId!==dealerId||metadata.eventId!=='idle.ready') lobbyFail('lobby_media_source_invalid');
    const inventory={families:[],videos:[{id:record.id,dealer:dealerId,sha256:record.sha256,bytes:record.size,available:true,integrity:'verified',eventId:metadata.eventId,playbackType:'once',fileName:metadata.label,classification:metadata}]};
    if (ownDealerIdle(project,inventory,dealerId)?.id!==record.id) lobbyFail('lobby_media_source_invalid');
  }
  /** Store one derived file and read its facts back from the stored bytes, as the layer upload does. */
  async function store(part,label,request,stored) {
    const sha256=createHash('sha256').update(part.bytes).digest('hex');
    const draft={schemaVersion:1,id:newId(),role:LOBBY_MEDIA_ROLE,label,sha256,size:part.bytes.length,contentType:part.contentType};
    const pathname=layerAssetPath(draft);
    const storage=await privateMedia.put(pathname,part.bytes,{sha256,size:draft.size,contentType:draft.contentType,env:mediaOptions.env,cacheDir:mediaOptions.cacheDir});
    stored.push(storage??validatePrivateMedia({provider:'vercel-blob',pathname,sha256,size:draft.size,contentType:draft.contentType}));
    const video=part.contentType.startsWith('video/');
    // Inspect the stored record itself: the private-media reader refuses a reference without its provider.
    const inspected=await inspectMedia(stored.at(-1),{...mediaOptions,signal:request.signal,studio:video});
    if (inspected.contentType!==draft.contentType||!inspected.width||!inspected.height) lobbyFail('lobby_media_invalid_file');
    if (video&&inspected.video?.hasAudio!==false) lobbyFail('lobby_media_loop_audio');
    try { return validateLayerAsset({...draft,pathname,width:inspected.width,height:inspected.height,...(video?{video:inspected.video}:{})}); }
    catch { return lobbyFail('lobby_media_invalid_file'); }
  }
  return Object.freeze({path,async handle(request) {
    const stored=[];
    try {
      request=normalizeNativeStudioRequest(request,config);
      assertNativeStudioRequest(request,config);
      if (new URL(request.url).pathname!==path) throw new StudioStorageError('studio_media_unknown',404);
      if (request.method!=='POST') return new Response(null,{status:405,headers:{...HEADERS,Allow:'POST'}});
      if (request.headers.get('origin')!==new URL(request.url).origin
        ||!['same-origin','none'].includes(request.headers.get('sec-fetch-site'))) throw new StudioStorageError('studio_request_rejected',403);
      const principal=await staff(request);
      if (!isCloudMediaConfigured(mediaOptions.env)) lobbyFail('lobby_media_unavailable');
      const input=validateLobbyMediaRequest(await readBounded(request));
      const captured=await repository.readDocument('project');
      if (!captured) throw new StudioStorageError('studio_document_missing',404);
      // Bind against exactly the project the clip map shows; a newer save asks it to reload first.
      if (captured.revision!==input.expectedRevision) lobbyFail('lobby_media_stale');
      const project=captured.value,dealer=project.dealers?.find(row=>row.id===input.dealerId);
      if (!dealer) lobbyFail('lobby_media_dealer_missing');
      await assertSource(project,input.dealerId,input.source);
      // Re-authorize right before anything is stored, as the upload does before its commit.
      const stillAuthorized=async()=>{ const current=await staff(request);if (current.user!==principal.user||current.role!==principal.role) throw new StudioStorageError('studio_request_rejected',403);return true; };
      await stillAuthorized();
      // The game server must read the material role and the dealer binding before any byte is stored (capability v47).
      if (typeof repository.withMutationContext==='function') await repository.withMutationContext(()=>{},{kind:'project',value:{layerAssets:[{schemaVersion:1,role:LOBBY_MEDIA_ROLE}],dealers:[{id:input.dealerId,lobby:null}]}});
      const labels=lobbyMediaLabels(dealer,project);
      const still=await store(input.still,labels.still,request,stored);
      const loop=input.loop?await store(input.loop,labels.loop,request,stored):null;
      const lobby=validateDealerLobbyMedia({still:still.id,loop:loop?.id??null,source:input.source}),records=[still,...(loop?[loop]:[])];
      // Archiving changes the project's material archive, which only the server's lifecycle save may write.
      const archive=typeof repository.saveDealerLifecycle==='function',archivedAt=now();
      const replaced=value=>withLobbyMedia(value,input.dealerId,{records,lobby},archivedAt,{archive});
      const presentationMutation={kind:'project',value:replaced(project)};
      const saved=await mutationTransaction(async()=>{
        await stillAuthorized();
        return repository.transaction(async()=>{
          const current=await repository.readDocument('project');
          if (!current) throw new StudioStorageError('studio_document_missing',404);
          if (current.revision!==captured.revision) throw new StudioStorageError('studio_conflict',409);
          const next=replaced(current.value),options={expectedRevision:current.revision,actor:principal.user,layerMeasurementAuthority};
          return (next.layerAssetTrash??[]).length!==(current.value.layerAssetTrash??[]).length
            ?repository.saveDealerLifecycle(next,options):repository.saveDocument('project',{...options,value:next});
        },{presentationMutation});
      },{presentationMutation});
      return Response.json({ok:true,lobby,still:{id:still.id,label:still.label},loop:loop?{id:loop.id,label:loop.label}:null,project:saved.value},{headers:HEADERS});
    } catch (error) {
      // Nothing refers to the new objects unless the project already lists them: remove them, keep the original error.
      // A failed cleanup (or an unreadable project) leaves an object in place rather than risk a listed one.
      if (stored.length) {
        try {
          const current=await repository.readDocument('project'),listed=new Set((current?.value.layerAssets??[]).map(row=>row.pathname));
          if (current) for (const storage of stored) if (!listed.has(storage.pathname)) await privateMedia.delete?.(storage,{env:mediaOptions.env,cacheDir:mediaOptions.cacheDir});
        } catch {}
      }
      if (error instanceof LobbyMediaError) return Response.json({error:error.code,code:error.code},{status:STATUS[error.code],headers:HEADERS});
      return nativeStudioErrorResponse(error);
    }
  }});
}

export async function handleDealerLobbyMediaRequest(request) {
  try { const native=await studioNativeRuntime();return await createDealerLobbyMediaApi({authorize:native.authorize,config:native.config,repository:native.repository,mutationTransaction:native.mutationTransaction}).handle(request); }
  catch (error) { return nativeStudioErrorResponse(error); }
}
