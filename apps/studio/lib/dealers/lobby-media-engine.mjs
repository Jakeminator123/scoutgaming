// Lobbymedia without a browser: Studio's server asks the engine to derive a dealer's lobby still and silent loop
// from the base loop (POST /api/studio-lobby-media, ffmpeg on Render) with the administrator's own session, exactly
// as Admin's browser does, over the private ingress (CROUPIER_BACKEND_ORIGIN with the ingress secret, like
// studio-game-authority.mjs). Nothing is stored here: the caller verifies the files and binds them on the dealer
// (dealer-lobby-media-api.mjs), so a failed derivation leaves no bytes and no binding behind.
import {platformConfiguration} from '../../../../packages/server-transport/configuration.mjs';
import {LOBBY_LOOP_TYPES,LOBBY_STILL_TYPES} from '../../../../packages/presentation/contracts/lobby-media.mjs';

export const LOBBY_MEDIA_ENGINE_PATH='/api/studio-lobby-media';
// The engine bounds one derivation at 110 s (lobby-media-derivation.mjs totalMs); the answer carries at most a 1 MB
// still and a 2 MB loop as base64 (4/3 of 3 MB) plus a few facts.
export const LOBBY_MEDIA_ENGINE_LIMITS=Object.freeze({timeoutMs:130_000,responseBytes:4_600_000,cookieBytes:16_384});
const STATUSES=new Set([400,401,403,404,408,409,413,415,422,503]);
const CODE=/^(?:studio_lobby_media|lobby_media)_[a-z0-9_]{1,80}$/;

export class LobbyMediaEngineError extends Error {
  constructor(code,status=503) { super(code); this.name='LobbyMediaEngineError'; this.code=code; this.status=status; }
}
const engineFail=(code,status)=>{ throw new LobbyMediaEngineError(code,status); };
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);

async function boundedJson(response) {
  const reader=response.body?.getReader();
  if (!reader) return null;
  const chunks=[];let size=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();if (done) break;
      size+=value.byteLength;
      if (size>LOBBY_MEDIA_ENGINE_LIMITS.responseBytes) { await reader.cancel().catch(()=>{});return null; }
      chunks.push(Buffer.from(value));
    }
  } catch { return null; } finally { reader.releaseLock?.(); }
  try { return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))); } catch { return null; }
}
function filePart(value,types) {
  if (value===null||value===undefined) return null;
  if (!plain(value)||typeof value.data!=='string'||!types.includes(value.contentType)) engineFail('lobby_media_derivation_invalid',503);
  return value;
}

/**
 * `configured` is false where the engine transport is not set up (local runs, tests without it); `derive` then
 * answers lobby_media_unavailable. The answer is the engine's own: {media, source, still, loop, warnings}.
 */
export function createEngineLobbyMediaDeriver({env=process.env,fetchImpl=fetch,timeoutMs=LOBBY_MEDIA_ENGINE_LIMITS.timeoutMs}={}) {
  let transport=null;
  try { transport=platformConfiguration(env); } catch { transport=null; }
  return Object.freeze({configured:Boolean(transport),async derive({id,sha256,expectedRevision,cookie,signal}={}) {
    if (!transport) engineFail('lobby_media_unavailable',503);
    if (typeof cookie!=='string'||!cookie||cookie.length>LOBBY_MEDIA_ENGINE_LIMITS.cookieBytes||/[\r\n]/.test(cookie)) engineFail('lobby_media_session_required',401);
    const deadline=AbortSignal.timeout(timeoutMs),combined=signal?AbortSignal.any([signal,deadline]):deadline;
    let response;
    try {
      response=await fetchImpl(transport.backendOrigin+LOBBY_MEDIA_ENGINE_PATH,{method:'POST',cache:'no-store',redirect:'error',signal:combined,
        body:JSON.stringify({id,sha256,expectedRevision}),
        headers:{cookie,origin:transport.publicOrigin,'sec-fetch-site':'same-origin','content-type':'application/json',accept:'application/json',
          'x-croupier-vercel-secret':transport.secret,'x-croupier-public-origin':transport.publicOrigin,
          'x-forwarded-host':new URL(transport.publicOrigin).host,'x-forwarded-proto':'https'}});
    } catch {
      if (deadline.aborted) engineFail('lobby_media_timeout',422);
      if (signal?.aborted) engineFail('lobby_media_cancelled',408);
      engineFail('studio_lobby_media_unavailable',503);
    }
    const body=await boundedJson(response);
    if (!response.ok) {
      const code=typeof body?.error==='string'&&CODE.test(body.error)?body.error:'studio_lobby_media_unavailable';
      engineFail(code,STATUSES.has(response.status)?response.status:503);
    }
    if (!plain(body)||!plain(body.media)||!plain(body.source)) engineFail('lobby_media_derivation_invalid',503);
    return {media:body.media,source:body.source,still:filePart(body.still,LOBBY_STILL_TYPES),loop:filePart(body.loop,LOBBY_LOOP_TYPES),
      warnings:Array.isArray(body.warnings)?body.warnings.filter(row=>typeof row==='string').slice(0,8):[]};
  }});
}
