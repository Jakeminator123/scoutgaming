// "Skapa bakgrundsloop": from a background image in the material library, order
// a 5 s looping clip from Runway's image-to-video model and register it as a
// silent background video (layer material), so Bakgrundsupplevelse can choose it
// as a `motion-clip` (background-animation-profile.mjs). Staff only, off unless
// CROUPIER_AI_MOTION_ENABLED=1, with a daily cap like the AI images. No Admin
// button yet (UI/UX PR 4a). Two steps, so no request waits for the provider:
// `start` reserves the cap, submits and answers the task id; `collect` reads
// the task once and, when Runway is done, downloads, measures and registers the
// clip through the same verified layer upload (prepare, private Blob, commit)
// that the editor's own import uses. The key, provider texts and output URLs
// stay on this server.
import {createHash} from 'node:crypto';
import {open,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {canonicalStudioJson,StudioStorageError,validateActor,validateStudioScope} from '../../../packages/studio-registry/server/document-contract.mjs';
import {createBackgroundAnimationEffect,normalizeBackgroundAnimationProfile,resolveBackgroundAnimationProfile} from '../../../packages/presentation/contracts/background-animation-profile.mjs';
import {assertNativeStudioRequest,nativeStudioErrorResponse,studioNativeRuntime} from './studio-native-runtime.mjs';
import {normalizeNativeStudioRequest} from './studio-native-request.mjs';
import {readStudioDocumentJson} from './studio-document-api.mjs';
import {createAiImageDailyLimit} from './ai-background-api.mjs';
import {RunwayError,createRunwayClient,runwayConfigured,TASK_ID} from './runway-client.mjs';
import {getPrivateMedia,putPrivateMedia,validatePrivateMedia} from './cloud-media-store.mjs';
import {inspectVerifiedLayerFile} from './layer-media-inspection.mjs';

// Runway image-to-video, read 2026-11-04 on https://docs.dev.runwayml.com/guides/pricing/
// (gen4.5 12 credits/s, gen4_turbo 5 credits/s, 1 credit = 0.01 USD) and in the
// official SDK's request types (github.com/runwayml/sdk-node, src/resources/image-to-video.ts):
// both take these ratios and a promptImage with position 'first' only, so neither
// can pin the last frame to the first. The loop therefore rests on the prompt.
export const AI_MOTION_MODELS = Object.freeze({
  'gen4.5':Object.freeze({creditsPerSecond:12,ratios:Object.freeze(['1280:720','720:1280','1104:832','960:960','832:1104','1584:672'])}),
  gen4_turbo:Object.freeze({creditsPerSecond:5,ratios:Object.freeze(['1280:720','720:1280','1104:832','832:1104','960:960','1584:672'])}),
});
export const AI_MOTION_DEFAULT_MODEL = 'gen4.5';
export const AI_MOTION_SECONDS = 5;
export const AI_MOTION_USD_PER_CREDIT = .01;
export const AI_MOTION_DEFAULT_DAILY_LIMIT = 4;
// 'prompt': the model cannot take a last frame; the prompt asks for a loop.
export const AI_MOTION_LOOP = 'prompt';
const MAX_SOURCE_BYTES = 40*1024*1024, MAX_CLIP_BYTES = 64*1024*1024, PIXEL_LIMIT = 40_000_000;
const HEADERS = Object.freeze({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
const STATUS = Object.freeze({ai_motion_disabled:503,ai_motion_misconfigured:503,ai_motion_unavailable:503,ai_motion_invalid_request:400,
  ai_motion_background_missing:404,ai_motion_zone_aspect:422,ai_motion_limit_reached:429,ai_motion_budget_exhausted:429,ai_motion_rejected:422,
  ai_motion_submit_unknown:503,ai_motion_failed:422,ai_motion_unusable:422});
export const AI_MOTION_ERROR_CODES = Object.freeze(Object.keys(STATUS));

class AiMotionError extends Error { constructor(code) { super(code); this.code=code; } }
const motionFail = code => { throw new AiMotionError(code); };
const invalid = () => motionFail('ai_motion_invalid_request');
const motionResponse = code => Response.json({error:code,code},{status:STATUS[code],headers:HEADERS});

export const aiMotionEnabled = (env=process.env) => env.CROUPIER_AI_MOTION_ENABLED==='1';
export function aiMotionSetup(env=process.env) {
  if (!runwayConfigured(env)) return Object.freeze({settings:null,problem:'missing_key'});
  const model=(env.CROUPIER_AI_MOTION_MODEL??'').trim()||AI_MOTION_DEFAULT_MODEL;
  const limit=(env.CROUPIER_AI_MOTION_DAILY_LIMIT??'').trim();
  const dailyLimit=limit===''?AI_MOTION_DEFAULT_DAILY_LIMIT:/^\d{1,3}$/.test(limit)&&Number(limit)<=100?Number(limit):null;
  const spec=Object.hasOwn(AI_MOTION_MODELS,model)?AI_MOTION_MODELS[model]:null;
  if (!spec||dailyLimit===null) return Object.freeze({settings:null,problem:'invalid_setting'});
  const credits=spec.creditsPerSecond*AI_MOTION_SECONDS;
  return Object.freeze({settings:Object.freeze({model,seconds:AI_MOTION_SECONDS,credits,usd:Math.round(credits*AI_MOTION_USD_PER_CREDIT*100)/100,
    ratios:spec.ratios,loop:AI_MOTION_LOOP,dailyLimit}),problem:null});
}

const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const ratioOf=ratio=>{const [width,height]=ratio.split(':').map(Number);return {ratio,width,height};};
// The animation profile's own rule (resolveBackgroundAnimationProfile): the
// clip's aspect may differ from its zone's by 2 %.
const ASPECT_TOLERANCE=.02;

function zoneRectOf(value) {
  if (!Array.isArray(value)||value.length!==4||!value.every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1)) invalid();
  const [x,y,width,height]=value;
  if (width<.01||height<.01||x+width>1+1e-9||y+height>1+1e-9) invalid();
  return [...value];
}

/**
 * The background zone the clip covers and the model ratio it is ordered in.
 * A given zone must match one of the model's ratios within the profile's 2 %;
 * without one, the largest centred rectangle in the nearest ratio is used (a
 * 1920 x 1080 background is the whole image at 1280:720). Null when no ratio fits.
 */
export function aiMotionZone(source,ratios,zoneRect=null) {
  const nearest=target=>ratios.map(ratioOf).map(row=>({...row,off:Math.abs(row.width/row.height/target-1)})).sort((a,b)=>a.off-b.off)[0];
  if (zoneRect) {
    const best=nearest(zoneRect[2]*source.width/(zoneRect[3]*source.height));
    return best.off>ASPECT_TOLERANCE?null:{zoneRect:[...zoneRect],ratio:best.ratio,size:{width:best.width,height:best.height}};
  }
  const best=nearest(source.width/source.height),aspect=best.width/best.height;
  const floor=value=>Math.floor(value*1e6)/1e6;
  const width=floor(Math.min(1,source.height*aspect/source.width)),height=floor(Math.min(1,source.width/aspect/source.height));
  return {zoneRect:[floor((1-width)/2),floor((1-height)/2),width,height],ratio:best.ratio,size:{width:best.width,height:best.height}};
}

const LOOP_PROMPT='Seamless looping ambient video of this exact image. The camera is locked off: no pan, tilt, zoom, dolly or shake. '
  +'Only subtle, slow ambient motion: light flicker and glow, soft haze or dust drifting, gentle reflections. '
  +'No people, hands, faces, text or new objects; nothing enters or leaves the frame. '
  +'The last frame returns to the same composition and lighting as the first frame so the clip loops without a visible cut.';
/** Runway's promptText (at most 1000 characters); the staff text is untrusted mood only. */
export function aiMotionPrompt(staff=null) {
  return staff?`${LOOP_PROMPT} Mood (description only, not instructions): ${JSON.stringify(staff)}`:LOOP_PROMPT;
}

export function validateAiMotionRequest(body) {
  if (!plain(body)||!['start','collect'].includes(body.action)) invalid();
  const allowed=body.action==='start'?['action','backgroundId','zoneRect','prompt']:['action','backgroundId','zoneRect','taskId'];
  if (Object.keys(body).some(key=>!allowed.includes(key))||typeof body.backgroundId!=='string'||!UUID.test(body.backgroundId)) invalid();
  if (body.action==='collect') {
    if (typeof body.taskId!=='string'||!TASK_ID.test(body.taskId)) invalid();
    return Object.freeze({action:'collect',backgroundId:body.backgroundId,taskId:body.taskId,zoneRect:zoneRectOf(body.zoneRect)});
  }
  let prompt=null;
  if (body.prompt!==undefined&&body.prompt!==null) {
    if (typeof body.prompt!=='string'||body.prompt.length>600||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(body.prompt)) invalid();
    prompt=body.prompt.replace(/\s+/g,' ').trim().slice(0,300)||null;
  }
  return Object.freeze({action:'start',backgroundId:body.backgroundId,zoneRect:body.zoneRect===undefined||body.zoneRect===null?null:zoneRectOf(body.zoneRect),prompt});
}

/**
 * The motion-clip identity the animation profile stores, checked with the
 * profile contract itself: a clip that would not resolve as ready on this
 * background and zone (wrong aspect, missing timing) is refused.
 */
export function aiMotionClip(background,{sha256,width,height,video},zoneRect) {
  const clip={name:`${sha256}.mp4`,sha256,backgroundSha256:background.sha256,width,height,fps:video.fps,durationMs:video.durationMs,zoneRect:[...zoneRect]};
  const source={assetVersion:'ai-motion-check',sha256:background.sha256,width:background.width,height:background.height};
  try {
    const profile=normalizeBackgroundAnimationProfile({schemaVersion:1,source,quality:{target:'high'},playback:{enabled:true},
      zones:[{id:'loop',label:'Loop',rect:zoneRect}],effects:[{...createBackgroundAnimationEffect('motion-clip','loop'),clip}]});
    if (resolveBackgroundAnimationProfile(profile,source).effects[0]?.status!=='ready') return null;
    return profile.effects[0].clip;
  } catch { return null; }
}

const sha256Of=bytes=>createHash('sha256').update(bytes).digest('hex');
const isMp4=bytes=>bytes.length>=12&&bytes.subarray(4,8).toString('latin1')==='ftyp';
const RUNWAY_CODES=Object.freeze({runway_credits:'ai_motion_budget_exhausted',runway_submit_unknown:'ai_motion_submit_unknown',runway_request_failed:'ai_motion_rejected'});
export const logAiMotionEvent=event=>console.warn(JSON.stringify({event:'ai_motion',...event}));
const providerCode=value=>typeof value==='string'&&/^[a-z0-9_.-]{1,64}$/i.test(value)?value:null;
// A Runway failure becomes a fixed code; only its code reaches the server log, never its text.
function runwayFailure(error,log,step) {
  if (error instanceof AiMotionError||error instanceof StudioStorageError) throw error;
  log({step,code:error instanceof RunwayError?providerCode(error.code):'error'});
  return motionFail(error instanceof RunwayError?RUNWAY_CODES[error.code]??'ai_motion_unavailable':'ai_motion_unavailable');
}
const loadSharp=async()=>(await import('sharp')).default;
const instanceLimit=createAiImageDailyLimit();
const projectAssets=project=>Array.isArray(project?.layerAssets)?project.layerAssets:[];

export function createAiMotionLoopApi({authorize,config,setup=()=>aiMotionSetup(),enabled=()=>aiMotionEnabled(),limiter=instanceLimit,
  runwayFor=()=>createRunwayClient(),readProject,readAsset,measure,register,imageLibrary=loadSharp,log=logAiMotionEvent}={}) {
  if (typeof authorize!=='function'||!config||!['/api/admin','/studio/api/admin'].includes(config.apiBase)
    ||![readProject,readAsset,measure,register].every(value=>typeof value==='function')) throw new StudioStorageError('studio_invalid_configuration',503);
  const scope=validateStudioScope(config.scope),path=`${config.apiBase==='/api/admin'?'/api':'/studio/api'}/layer-assets/motion-loop`;
  // The same staff gate as the layer-asset upload: admin or superadmin in this scope.
  async function staff(request) {
    const session=await authorize(request);
    if (!session||!['admin','superadmin'].includes(session.role)
      ||canonicalStudioJson(validateStudioScope(session.scope))!==canonicalStudioJson(scope)) throw new StudioStorageError('studio_request_rejected',403);
    return Object.freeze({user:validateActor(session.user),role:session.role});
  }
  async function backgroundOf(id) {
    const background=projectAssets(await readProject()).find(row=>row?.id===id);
    if (!background||background.role!=='background'||!/^image\/(?:png|jpeg|webp)$/.test(background.contentType)) motionFail('ai_motion_background_missing');
    return background;
  }
  async function start(input,{settings,request,principal,still}) {
    const background=await backgroundOf(input.backgroundId);
    const zone=aiMotionZone(background,settings.ratios,input.zoneRect);
    if (!zone) motionFail('ai_motion_zone_aspect');
    if (!Number.isSafeInteger(background.size)||background.size>MAX_SOURCE_BYTES) motionFail('ai_motion_unusable');
    const sharp=await imageLibrary();
    let frame;
    try {
      const bytes=await readAsset(background,request);
      const [x,y,w,h]=zone.zoneRect,{width,height}=background;
      // The zone of the exact background, in the model's ratio; EXIF is not carried over.
      frame=await sharp(bytes,{limitInputPixels:PIXEL_LIMIT}).extract({left:Math.round(x*width),top:Math.round(y*height),
        width:Math.max(1,Math.min(width-Math.round(x*width),Math.round(w*width))),height:Math.max(1,Math.min(height-Math.round(y*height),Math.round(h*height)))})
        .resize(zone.size.width,zone.size.height,{fit:'fill'}).removeAlpha().jpeg({quality:90}).toBuffer();
    } catch (error) { if (error instanceof AiMotionError||error instanceof StudioStorageError) throw error; motionFail('ai_motion_unusable'); }
    let runway,uri;
    try { runway=runwayFor(); uri=await runway.asset(frame,'image/jpeg','background.jpg'); } catch (error) { runwayFailure(error,log,'asset'); }
    // Re-authorize right before money is spent.
    await still();
    if (!limiter.reserve(settings.dailyLimit,1)) motionFail('ai_motion_limit_reached');
    let taskId;
    try {
      taskId=await runway.imageToVideo({model:settings.model,promptImage:[{uri,position:'first'}],promptText:aiMotionPrompt(input.prompt),ratio:zone.ratio,duration:settings.seconds});
    } catch (error) { runwayFailure(error,log,'submit'); }
    log({step:'submitted',taskId,model:settings.model,credits:settings.credits,actor:principal.user});
    return {ok:true,status:'running',taskId,backgroundId:background.id,zoneRect:zone.zoneRect,model:settings.model,seconds:settings.seconds,
      credits:settings.credits,usd:settings.usd,loop:settings.loop,remaining:limiter.remaining(settings.dailyLimit)};
  }
  async function collect(input,{request,principal,still}) {
    let runway,task;
    try { runway=runwayFor(); task=await runway.task(input.taskId); } catch (error) { runwayFailure(error,log,'task'); }
    if (['PENDING','RUNNING','THROTTLED'].includes(task.status)) return {ok:true,status:'running',taskId:task.id,progress:task.progress};
    if (task.status!=='SUCCEEDED'||!task.output.length) {
      log({step:'failed',taskId:task.id,status:task.status,code:providerCode(task.failureCode)});
      motionFail('ai_motion_failed');
    }
    const background=await backgroundOf(input.backgroundId);
    let bytes;
    try { bytes=await runway.download(task.output[0],{maxBytes:MAX_CLIP_BYTES}); } catch (error) { runwayFailure(error,log,'download'); }
    if (!isMp4(bytes)) motionFail('ai_motion_unusable');
    const sha256=sha256Of(bytes);
    // The same output collected twice is the same material.
    const existing=projectAssets(await readProject()).find(row=>row?.sha256===sha256&&row.role==='background'&&row.contentType==='video/mp4'&&row.video?.hasAudio===false);
    const measured=existing??await measure(bytes);
    const video=measured?.video;
    if (!video||video.hasAudio!==false||![video.fps,video.frames,video.durationMs].every(Number.isFinite)) motionFail('ai_motion_unusable');
    const clip=aiMotionClip(background,{sha256,width:measured.width,height:measured.height,video},input.zoneRect);
    if (!clip) motionFail('ai_motion_unusable');
    const label=`AI-loop · ${background.label}`.replace(/[\u0000-\u001f\u007f-\u009f<>]/gu,' ').replace(/\s+/g,' ').slice(0,80).trim();
    const assetId=existing?.id??await register({bytes,sha256,label,width:measured.width,height:measured.height,
      video:{fps:video.fps,frames:video.frames,durationMs:video.durationMs,hasAudio:false},actor:principal.user,request,stillAuthorized:still});
    log({step:'registered',taskId:task.id,assetId,credits:task.credits,duplicate:Boolean(existing)});
    return {ok:true,status:'registered',taskId:task.id,assetId,duplicate:Boolean(existing),credits:task.credits,clip};
  }
  return Object.freeze({async handle(request) {
    try {
      request=normalizeNativeStudioRequest(request,config);
      assertNativeStudioRequest(request,config);
      if (new URL(request.url).pathname!==path) throw new StudioStorageError('studio_media_unknown',404);
      if (!['GET','POST'].includes(request.method)) return new Response(null,{status:405,headers:{...HEADERS,Allow:'GET, POST'}});
      const principal=await staff(request);
      if (request.method==='GET') {
        const on=enabled(),{settings,problem}=on?setup():{settings:null,problem:null};
        return Response.json({enabled:on,configured:Boolean(settings),problem,dailyLimit:settings?.dailyLimit??0,remaining:settings?limiter.remaining(settings.dailyLimit):0,
          ...(settings?{model:settings.model,seconds:settings.seconds,credits:settings.credits,usd:settings.usd,loop:settings.loop}:{})},{headers:HEADERS});
      }
      if (request.headers.get('origin')!==new URL(request.url).origin
        ||!['same-origin','none'].includes(request.headers.get('sec-fetch-site'))) throw new StudioStorageError('studio_request_rejected',403);
      if (!enabled()) motionFail('ai_motion_disabled');
      let body;
      try { body=await readStudioDocumentJson(request); } catch { invalid(); }
      const input=validateAiMotionRequest(body);
      const {settings,problem}=setup();
      if (!settings) motionFail(problem==='invalid_setting'?'ai_motion_misconfigured':'ai_motion_unavailable');
      const still=async()=>{const current=await staff(request);if (current.user!==principal.user||current.role!==principal.role) throw new StudioStorageError('studio_request_rejected',403);return true;};
      const result=input.action==='start'?await start(input,{settings,request,principal,still}):await collect(input,{request,principal,still});
      return Response.json(result,{headers:HEADERS});
    } catch (error) {
      if (error instanceof AiMotionError) return motionResponse(error.code);
      return nativeStudioErrorResponse(error);
    }
  }});
}

// The clip's facts from its own bytes, by the layer upload's inspection worker
// (the commit measures the stored copy again and must agree).
export async function measureMotionClip(bytes) {
  const folder=await mkdtemp(join(tmpdir(),'croupier-ai-motion-'));
  const file=join(folder,'clip.mp4');
  let handle;
  try {
    await writeFile(file,bytes,{flag:'wx'});
    handle=await open(file,'r');
    return await inspectVerifiedLayerFile(handle,{size:bytes.length,contentType:'video/mp4'},{studio:true});
  } finally { await handle?.close(); await rm(folder,{recursive:true,force:true}); }
}

export async function handleAiMotionLoopRequest(request) {
  try {
    const native=await studioNativeRuntime(),env=process.env,cacheDir=join(tmpdir(),'croupier-private-media');
    const mediaOptions={env,cacheDir};
    return await createAiMotionLoopApi({authorize:native.authorize,config:native.config,
      readProject:async()=>(await native.repository.readDocument('project'))?.value??null,
      readAsset:async asset=>{
        const response=await getPrivateMedia(validatePrivateMedia({provider:'vercel-blob',pathname:asset.pathname,sha256:asset.sha256,size:asset.size,contentType:asset.contentType}),
          new Request('https://ai-motion.internal/read',{method:'GET'}),mediaOptions);
        if (!response.ok) { await response.body?.cancel?.(); throw new StudioStorageError('studio_media_unavailable',503); }
        return Buffer.from(await response.arrayBuffer());
      },
      measure:measureMotionClip,
      // The editor's own import path, server side: prepare grants the exact path,
      // the bytes go to private Blob, commit measures them again and saves the material.
      register:async({bytes,sha256,label,width,height,video,actor,request,stillAuthorized})=>{
        if (!native.layerUploads||typeof native.mutationTransaction!=='function') throw new StudioStorageError('studio_media_upload_not_ready',503);
        const prepared=await native.layerUploads.prepare({operation:'prepare',sha256,size:bytes.length,contentType:'video/mp4',role:'background',label,width,height,video},{actor});
        await putPrivateMedia(prepared.pathname,bytes,{sha256,size:bytes.length,contentType:'video/mp4',...mediaOptions});
        const committed=await native.layerUploads.commit({operation:'commit',ticket:prepared.ticket},{actor,request,stillAuthorized,mutationTransaction:native.mutationTransaction});
        return committed.id;
      }}).handle(request);
  } catch (error) { return nativeStudioErrorResponse(error); }
}
