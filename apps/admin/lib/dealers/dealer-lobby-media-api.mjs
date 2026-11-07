// Lobbymedia (capability v47): one staff-only route that stores a dealer's lobby still and silent lobby loop, derived
// by the engine from the dealer's base loop (POST /api/studio-lobby-media), as two `portrait` materials and binds them
// on the dealer (dealers[].lobby) with the base loop they came from. The browser carries the derived bytes here because
// the engine writes nothing; this server verifies the bytes (format, dimensions, no sound) before anything is stored,
// like the layer upload. The dealer's earlier lobbymedia move to the material archive (Material › Arkiverat), so a
// renewed picture never fills the shared library. Published rooms show the new pictures after their next publication.
// Automatic lobbymedia: a dealer that gets its base loop and has no lobbymedia gets them without anyone pressing
// (runAfterSave after the project save or the classification, POST …/lobby-media/auto on request, and
// tools/lobby-media-auto.mjs for existing dealers). The server then asks the engine itself (lobby-media-engine.mjs)
// and binds through the same path as the manual route; an existing pair is never replaced there.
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
import {LOBBY_LOOP_TYPES,LOBBY_MEDIA_ROLE,LOBBY_STILL_TYPES,lobbyMediaAssetIds,lobbyMediaStatus,validateDealerLobbyMedia} from '../../../../packages/presentation/contracts/lobby-media.mjs';
import {isDealerId} from '../../../../packages/presentation/contracts/dealer-identity.mjs';
import {ownDealerIdle} from '../../../../packages/presentation/runtime/registered-idle.mjs';
import {createEngineLobbyMediaDeriver,LobbyMediaEngineError} from './lobby-media-engine.mjs';

const HEADERS=Object.freeze({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
// Vercel's request body ceiling is 4.5 MB; the still is at most 1 MB and the loop at most 2 MB before base64, so
// both fit one request (4/3 of 3 MB) with room for the rest of the body. The engine applies the same ceilings.
export const LOBBY_MEDIA_LIMITS=Object.freeze({body:4_400_000,still:1_000_000,loop:2_000_000,label:80});
// The project's archive holds at most this many materials (studio-model layerAssetTrash).
const TRASH_LIMIT=128;
const STATUS=Object.freeze({lobby_media_invalid_request:400,lobby_media_dealer_missing:404,lobby_media_stale:409,lobby_media_source_invalid:422,
  lobby_media_invalid_file:415,lobby_media_loop_audio:422,lobby_media_unavailable:503,
  // Automatic path: the base loop is not an MP4, the engine's answer did not match the base loop, or the dealer got
  // lobbymedia meanwhile (never answered: the automatic path then reports where the dealer stands).
  studio_lobby_media_unsupported:422,lobby_media_derivation_invalid:503,lobby_media_exists:409});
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

const IDLE_EVENT='idle.ready';
/** The clip the dealer's saved idle line binds as its standard variant (the base loop), or null. ownDealerIdle verifies it. */
export function lobbyBaseVideoId(project,dealerId) {
  const line=(Array.isArray(project?.lines)?project.lines:[]).find(row=>row?.dealerId===dealerId&&row.eventId===IDLE_EVENT);
  const variant=Array.isArray(line?.variants)?line.variants.find(row=>row?.id===`${dealerId}.${IDLE_EVENT}.standard`):null;
  return typeof variant?.videoGenerationId==='string'&&UUID.test(variant.videoGenerationId)?variant.videoGenerationId:null;
}
/** Dealers that lobbymedia could be made for without anyone asking: a bound base loop and no lobbymedia yet. */
export function lobbyMediaAutoCandidates(project) {
  return (Array.isArray(project?.dealers)?project.dealers:[]).filter(dealer=>isDealerId(dealer?.id)&&!dealer.lobby&&lobbyBaseVideoId(project,dealer.id)).map(dealer=>dealer.id);
}
/** Of those, the dealers whose base loop is new in `after` (the dealer gets its first, or another, base loop). */
export function lobbyMediaBaseChanges(before,after) {
  return lobbyMediaAutoCandidates(after).filter(id=>lobbyBaseVideoId(after,id)!==lobbyBaseVideoId(before,id));
}
/** The dealer a classification makes a clip the idle.ready clip of (new dealer, new event or back from the archive), or null. */
export function lobbyMediaClassifiedDealer(previous,next) {
  if (!plain(next)||next.eventId!==IDLE_EVENT||next.archived===true||!isDealerId(next.dealerId)) return null;
  return plain(previous)&&previous.eventId===IDLE_EVENT&&previous.dealerId===next.dealerId&&previous.archived!==true?null:next.dealerId;
}
/** {dealerId, dryRun?}: dryRun only reads where the dealer stands. */
export function validateLobbyMediaAutoRequest(body) {
  if (!plain(body)||!Object.hasOwn(body,'dealerId')||Object.keys(body).some(key=>!['dealerId','dryRun'].includes(key))
    ||!isDealerId(body.dealerId)||Object.hasOwn(body,'dryRun')&&typeof body.dryRun!=='boolean') invalid();
  return Object.freeze({dealerId:body.dealerId,dryRun:body.dryRun===true});
}
// The automatic run after a save waits so an open clip map, which makes its own lobbymedia when the saved draft
// lacks them (connected-clip-map.tsx), goes first; then it tries once more if the engine was busy with that.
export const LOBBY_MEDIA_AUTO_TIMING=Object.freeze({delayMs:10_000,busyRetryMs:20_000,dealerMs:150_000,dealers:8});
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const codeOf=error=>typeof error?.code==='string'&&/^[a-z][a-z0-9_]{0,99}$/.test(error.code)?error.code:'lobby_media_unavailable';

/**
 * Admins väg för att spara och binda en dealers lobbymedia, utan session: aktören och omprövningen kommer från den som
 * anropar. Routen nedan ger sessionens administratör; snabbimporten (snabb-import.mjs) ger kedjans aktör och jobbets
 * omprövning. Samma kontroller i båda: källan är dealerns sparade grundloop, filerna mäts efter lagringen, och bindningen
 * görs med CAS på projektets revision.
 */
export function createLobbyMediaBinder({repository,mutationTransaction,env=process.env,inspectMedia=inspectLayerMedia,
  privateMedia={get:getPrivateMedia,put:putPrivateMedia,delete:deletePrivateMedia},newId=randomUUID,now=()=>new Date().toISOString()}={}) {
  if (!repository?.readDocument||!repository?.saveDocument||!repository?.getMedia||typeof mutationTransaction!=='function') throw new StudioStorageError('studio_invalid_configuration',503);
  const mediaOptions={env:Object.freeze({...env}),cacheDir:join(tmpdir(),'croupier-private-media')};
  /** The source must be the dealer's saved base loop: the lobby shows the dealer as the table does. */
  async function assertSource(project,dealerId,source) {
    const record=await repository.getMedia(source.id),metadata=record?.classification;
    if (!record||record.deletion||metadata?.archived||record.sha256!==source.sha256||metadata?.dealerId!==dealerId||metadata.eventId!=='idle.ready') lobbyFail('lobby_media_source_invalid');
    const inventory={families:[],videos:[{id:record.id,dealer:dealerId,sha256:record.sha256,bytes:record.size,available:true,integrity:'verified',eventId:metadata.eventId,playbackType:'once',fileName:metadata.label,classification:metadata}]};
    if (ownDealerIdle(project,inventory,dealerId)?.id!==record.id) lobbyFail('lobby_media_source_invalid');
    return record;
  }
  /** Store one derived file and read its facts back from the stored bytes, as the layer upload does. */
  async function store(part,label,signal,stored) {
    const sha256=createHash('sha256').update(part.bytes).digest('hex');
    const draft={schemaVersion:1,id:newId(),role:LOBBY_MEDIA_ROLE,label,sha256,size:part.bytes.length,contentType:part.contentType};
    const pathname=layerAssetPath(draft);
    const storage=await privateMedia.put(pathname,part.bytes,{sha256,size:draft.size,contentType:draft.contentType,env:mediaOptions.env,cacheDir:mediaOptions.cacheDir});
    stored.push(storage??validatePrivateMedia({provider:'vercel-blob',pathname,sha256,size:draft.size,contentType:draft.contentType}));
    const video=part.contentType.startsWith('video/');
    // Inspect the stored record itself: the private-media reader refuses a reference without its provider.
    const inspected=await inspectMedia(stored.at(-1),{...mediaOptions,signal,studio:video});
    if (inspected.contentType!==draft.contentType||!inspected.width||!inspected.height) lobbyFail('lobby_media_invalid_file');
    if (video&&inspected.video?.hasAudio!==false) lobbyFail('lobby_media_loop_audio');
    try { return validateLayerAsset({...draft,pathname,width:inspected.width,height:inspected.height,...(video?{video:inspected.video}:{})}); }
    catch { return lobbyFail('lobby_media_invalid_file'); }
  }
  /**
   * Stores the files as `portrait` materials and binds them on the dealer with CAS on input.expectedRevision; the one
   * path for the manual route, the automatic one and the snabb import. `onlyMissing` refuses a dealer that already has
   * lobbymedia (lobby_media_exists). `stillAuthorized()` runs before anything is stored and again inside the commit; it
   * throws to refuse. What was stored is removed again when the binding does not commit: no half-bound post.
   */
  async function bind({actor,stillAuthorized,input,signal,onlyMissing=false}) {
    if (typeof stillAuthorized!=='function') throw new StudioStorageError('studio_request_rejected',403);
    const stored=[];
    try {
      const captured=await repository.readDocument('project');
      if (!captured) throw new StudioStorageError('studio_document_missing',404);
      // Bind against exactly the project the caller read; a newer save asks it to reload first.
      if (captured.revision!==input.expectedRevision) lobbyFail('lobby_media_stale');
      const project=captured.value,dealer=project.dealers?.find(row=>row.id===input.dealerId);
      if (!dealer) lobbyFail('lobby_media_dealer_missing');
      if (onlyMissing&&dealer.lobby) lobbyFail('lobby_media_exists');
      await assertSource(project,input.dealerId,input.source);
      // Re-authorize right before anything is stored, as the upload does before its commit.
      await stillAuthorized();
      // The game server must read the material role and the dealer binding before any byte is stored (capability v47).
      if (typeof repository.withMutationContext==='function') await repository.withMutationContext(()=>{},{kind:'project',value:{layerAssets:[{schemaVersion:1,role:LOBBY_MEDIA_ROLE}],dealers:[{id:input.dealerId,lobby:null}]}});
      const labels=lobbyMediaLabels(dealer,project);
      const still=await store(input.still,labels.still,signal,stored);
      const loop=input.loop?await store(input.loop,labels.loop,signal,stored):null;
      const lobby=validateDealerLobbyMedia({still:still.id,loop:loop?.id??null,source:input.source}),records=[still,...(loop?[loop]:[])];
      // Archiving changes the project's material archive, which only the server's lifecycle save may write.
      const archive=typeof repository.saveDealerLifecycle==='function',archivedAt=now();
      const replaced=value=>withLobbyMedia(value,input.dealerId,{records,lobby},archivedAt,{archive});
      const presentationMutation={kind:'project',value:replaced(project)};
      // The save is the receipt: the project journal (document_history, audit_events save_document) keeps the
      // previous value with this actor, and the materials carry "<Dealer> · lobbybild v<n>".
      const saved=await mutationTransaction(async()=>{
        await stillAuthorized();
        return repository.transaction(async()=>{
          const current=await repository.readDocument('project');
          if (!current) throw new StudioStorageError('studio_document_missing',404);
          if (current.revision!==captured.revision) throw new StudioStorageError('studio_conflict',409);
          const next=replaced(current.value),options={expectedRevision:current.revision,actor,layerMeasurementAuthority};
          return (next.layerAssetTrash??[]).length!==(current.value.layerAssetTrash??[]).length
            ?repository.saveDealerLifecycle(next,options):repository.saveDocument('project',{...options,value:next});
        },{presentationMutation});
      },{presentationMutation});
      return {lobby,still:{id:still.id,label:still.label},loop:loop?{id:loop.id,label:loop.label}:null,project:saved.value,revision:saved.revision};
    } catch (error) {
      // Nothing refers to the new objects unless the project already lists them: remove them, keep the original error.
      // A failed cleanup (or an unreadable project) leaves an object in place rather than risk a listed one.
      if (stored.length) {
        try {
          const current=await repository.readDocument('project'),listed=new Set((current?.value.layerAssets??[]).map(row=>row.pathname));
          if (current) for (const storage of stored) if (!listed.has(storage.pathname)) await privateMedia.delete?.(storage,{env:mediaOptions.env,cacheDir:mediaOptions.cacheDir});
        } catch {}
      }
      throw error;
    }
  }
  return Object.freeze({bind,assertSource,configured:()=>isCloudMediaConfigured(mediaOptions.env)});
}

export function createDealerLobbyMediaApi({authorize,config,repository,mutationTransaction,env=process.env,inspectMedia=inspectLayerMedia,
  privateMedia={get:getPrivateMedia,put:putPrivateMedia,delete:deletePrivateMedia},newId=randomUUID,now=()=>new Date().toISOString(),
  deriver,sleep=wait,log=message=>console.warn(message)}={}) {
  if (typeof authorize!=='function'||!config||!['/api/admin','/admin-app/api/admin'].includes(config.apiBase)
    ||!repository?.readDocument||!repository?.saveDocument||!repository?.getMedia||typeof mutationTransaction!=='function') throw new StudioStorageError('studio_invalid_configuration',503);
  const scope=validateStudioScope(config.scope),path=`${config.apiBase==='/api/admin'?'/api':'/admin-app/api'}/dealers/lobby-media`,autoPath=`${path}/auto`;
  const mediaOptions={env:Object.freeze({...env})};
  const engine=deriver??createEngineLobbyMediaDeriver({env});
  const binder=createLobbyMediaBinder({repository,mutationTransaction,env,inspectMedia,privateMedia,newId,now}),assertSource=binder.assertSource;
  // The same staff gate as the layer-asset upload and the scene export: admin or superadmin in this scope.
  async function staff(request) {
    const session=await authorize(request);
    if (!session||!['admin','superadmin'].includes(session.role)
      ||canonicalStudioJson(validateStudioScope(session.scope))!==canonicalStudioJson(scope)) throw new StudioStorageError('studio_request_rejected',403);
    return Object.freeze({user:validateActor(session.user),role:session.role});
  }
  /** The session's administrator binds; the same administrator must still be signed in before the store and the commit. */
  function bind({principal,request,input,signal,onlyMissing=false}) {
    const stillAuthorized=async()=>{ const current=await staff(request);if (current.user!==principal.user||current.role!==principal.role) throw new StudioStorageError('studio_request_rejected',403);return true; };
    return binder.bind({actor:principal.user,stillAuthorized,input,signal,onlyMissing});
  }
  /** The dealer's saved base loop record when it is a valid source, otherwise null. */
  async function baseRecord(project,dealerId) {
    const id=lobbyBaseVideoId(project,dealerId);
    if (!id) return null;
    const record=await repository.getMedia(id);
    if (!record) return null;
    try { return await assertSource(project,dealerId,{id:record.id,sha256:record.sha256}); }
    catch (error) { if (error instanceof LobbyMediaError&&error.code==='lobby_media_source_invalid') return null;throw error; }
  }
  /**
   * Automatic lobbymedia for one dealer: derived from the saved base loop by the engine with this administrator's
   * session and bound like the manual route, only while the dealer has none (idempotent; an existing or stale pair is
   * left alone). Answers where the dealer stands: status missing (dryRun), current, stale or unavailable.
   */
  async function auto({principal,request,dealerId,dryRun=false,signal}) {
    const captured=await repository.readDocument('project');
    if (!captured) throw new StudioStorageError('studio_document_missing',404);
    const dealer=captured.value.dealers?.find(row=>row.id===dealerId);
    if (!dealer) lobbyFail('lobby_media_dealer_missing');
    const base=await baseRecord(captured.value,dealerId),lobby=dealer.lobby??null,source=base?{id:base.id,sha256:base.sha256}:null;
    const status=lobbyMediaStatus(lobby,base);
    if (dryRun||status!=='missing') return {ok:true,dealerId,status,changed:false,source,lobby,...(dryRun?{dryRun:true}:{})};
    if (base.contentType!=='video/mp4') lobbyFail('studio_lobby_media_unsupported');
    if (!isCloudMediaConfigured(mediaOptions.env)) lobbyFail('lobby_media_unavailable');
    const files=await engine.derive({id:base.id,sha256:base.sha256,expectedRevision:base.revision,cookie:request.headers.get('cookie'),signal});
    if (files?.media?.id!==base.id||files.media.sha256!==base.sha256||files.source?.id!==base.id||files.source.sha256!==base.sha256||!files.still) lobbyFail('lobby_media_derivation_invalid');
    const part=file=>file?{data:file.data,contentType:file.contentType}:null;
    // The derivation takes a while and the project may be saved meanwhile: bind against the project as it is now
    // (once more after a conflict), and only while the dealer still has no lobbymedia.
    for (let attempt=0;;attempt++) {
      const current=await repository.readDocument('project');
      if (!current) throw new StudioStorageError('studio_document_missing',404);
      try {
        const input=validateLobbyMediaRequest({dealerId,expectedRevision:current.revision,source,still:part(files.still),loop:part(files.loop)});
        const bound=await bind({principal,request,input,signal,onlyMissing:true});
        return {ok:true,dealerId,status:'current',changed:true,source,...bound,warnings:files.warnings??[]};
      } catch (error) {
        if (error instanceof LobbyMediaError&&error.code==='lobby_media_exists') {
          const existing=current.value.dealers?.find(row=>row.id===dealerId)?.lobby??null;
          return {ok:true,dealerId,status:lobbyMediaStatus(existing,base),changed:false,source,lobby:existing};
        }
        if (attempt<1&&['lobby_media_stale','studio_conflict'].includes(error?.code)) continue;
        throw error;
      }
    }
  }
  function errorResponse(error) {
    if (error instanceof LobbyMediaError) return Response.json({error:error.code,code:error.code},{status:STATUS[error.code],headers:HEADERS});
    if (error instanceof LobbyMediaEngineError) return Response.json({error:error.code,code:error.code},{status:error.status,headers:HEADERS});
    return nativeStudioErrorResponse(error);
  }
  return Object.freeze({path,autoPath,async handle(request) {
    try {
      request=normalizeNativeStudioRequest(request,config);
      assertNativeStudioRequest(request,config);
      const pathname=new URL(request.url).pathname;
      if (pathname!==path&&pathname!==autoPath) throw new StudioStorageError('studio_media_unknown',404);
      if (request.method!=='POST') return new Response(null,{status:405,headers:{...HEADERS,Allow:'POST'}});
      if (request.headers.get('origin')!==new URL(request.url).origin
        ||!['same-origin','none'].includes(request.headers.get('sec-fetch-site'))) throw new StudioStorageError('studio_request_rejected',403);
      const principal=await staff(request);
      if (pathname===autoPath) {
        // POST …/lobby-media/auto {dealerId, dryRun?}: the same automatic path as after a save, on request (import
        // scripts, tools/lobby-media-auto.mjs, a future button). dryRun only reads.
        const body=validateLobbyMediaAutoRequest(await readBounded(request));
        return Response.json(await auto({principal,request,dealerId:body.dealerId,dryRun:body.dryRun,signal:request.signal}),{headers:HEADERS});
      }
      if (!isCloudMediaConfigured(mediaOptions.env)) lobbyFail('lobby_media_unavailable');
      const input=validateLobbyMediaRequest(await readBounded(request));
      const bound=await bind({principal,request,input,signal:request.signal});
      return Response.json({ok:true,lobby:bound.lobby,still:bound.still,loop:bound.loop,project:bound.project},{headers:HEADERS});
    } catch (error) { return errorResponse(error); }
  },
  /**
   * After a save that gave dealers a base loop (the project save or the classification): makes their missing
   * lobbymedia with the saving administrator's session, without anyone pressing. Runs after the response (Next's
   * after()), waits first, retries once when the engine is busy, and leaves a dealer that has lobbymedia by then as
   * it is. Never throws; a failure is logged with the dealer and the code only and binds nothing.
   */
  async runAfterSave({request,dealerIds,delayMs=LOBBY_MEDIA_AUTO_TIMING.delayMs,busyRetryMs=LOBBY_MEDIA_AUTO_TIMING.busyRetryMs}={}) {
    const results=[],ids=[...new Set(Array.isArray(dealerIds)?dealerIds:[])].filter(isDealerId).slice(0,LOBBY_MEDIA_AUTO_TIMING.dealers);
    if (!ids.length||!engine.configured||!isCloudMediaConfigured(mediaOptions.env)) return results;
    try {
      const principal=await staff(request);
      await sleep(delayMs);
      for (const dealerId of ids) for (let attempt=0;;attempt++) {
        try { results.push(await auto({principal,request,dealerId,signal:AbortSignal.timeout(LOBBY_MEDIA_AUTO_TIMING.dealerMs)}));break; }
        catch (error) {
          if (attempt<1&&codeOf(error)==='lobby_media_busy') { await sleep(busyRetryMs);continue; }
          results.push({ok:false,dealerId,code:codeOf(error)});break;
        }
      }
    } catch (error) { results.push({ok:false,dealerId:null,code:codeOf(error)}); }
    for (const row of results) if (!row.ok) { try { log(`lobbymedia auto: ${row.dealerId??'-'} ${row.code}`); } catch {} }
    return results;
  }});
}

export async function handleDealerLobbyMediaRequest(request) {
  try { const native=await studioNativeRuntime();return await createDealerLobbyMediaApi({authorize:native.authorize,config:native.config,repository:native.repository,mutationTransaction:native.mutationTransaction}).handle(request); }
  catch (error) { return nativeStudioErrorResponse(error); }
}

/**
 * For the project and classification routes: `schedule` is Next's after(). The routes ask `candidates`/`changes`
 * (project save) or `classified` (classification) which dealers just got a base loop and schedule the automatic run
 * for them on the native runtime, after the response.
 */
export function lobbyMediaAutoScheduler(schedule) {
  if (typeof schedule!=='function') return undefined;
  return Object.freeze({candidates:lobbyMediaAutoCandidates,changes:lobbyMediaBaseChanges,classified:lobbyMediaClassifiedDealer,
    schedule({request,dealerIds}) {
      if (!Array.isArray(dealerIds)||!dealerIds.length) return;
      schedule(async()=>{
        try { const native=await studioNativeRuntime();await createDealerLobbyMediaApi({authorize:native.authorize,config:native.config,repository:native.repository,mutationTransaction:native.mutationTransaction}).runAfterSave({request,dealerIds}); }
        catch {}
      });
    }});
}
