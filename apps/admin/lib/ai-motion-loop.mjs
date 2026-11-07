// "Skapa bakgrundsloop": from a background image in the material library, order
// a 4-5 s looping clip from a Runway image-to-video model and register it as a
// silent background video (layer material), so Bakgrundsupplevelse can choose it
// as a `motion-clip` (background-animation-profile.mjs). Staff only, off unless
// CROUPIER_AI_MOTION_ENABLED=1, with a daily cap like the AI images. No Admin
// button yet (UI/UX PR 4a). Two steps, so no request waits for the provider:
// `start` reserves the cap, submits and answers the task id; `collect` reads
// the task once and, when Runway is done, downloads, measures and registers the
// clip through the same verified layer upload (prepare, private Blob, commit)
// that the editor's own import uses. The key, provider texts and output URLs
// stay on this server.
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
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
import {deletePrivateMedia,getPrivateMedia,putPrivateMedia,validatePrivateMedia} from './cloud-media-store.mjs';
import {inspectVerifiedLayerFile} from './layer-media-inspection.mjs';

// Runway image-to-video under the one RUNWAY_API_KEY, read 2026-11-04 on
// https://docs.dev.runwayml.com/guides/pricing/ (1 credit = 0.01 USD before tax)
// and in the official SDK's request types (github.com/runwayml/sdk-node,
// src/resources/image-to-video.ts):
// - kling3.0_standard: 9 credits/s without audio (13 with); ratios 1280:720,
//   720:1280, 960:960; promptImage may carry a 'first' and a 'last' frame.
// - veo3.1_fast: 10 credits/s without audio (15 with); duration 4, 6 or 8 s;
//   ratios 1280:720, 720:1280, 1080:1920, 1920:1080; first and last frame.
// - gen4.5 (12 credits/s, 2-10 s) and gen4_turbo (5 credits/s): 'first' only,
//   so the loop rests on the prompt alone.
// lastFrame: the zone goes in as both first and last frame, which closes the loop;
// audioFlag: the model can generate sound; audio:false is always sent there, so the
// silent price applies and the clip stays usable as a silent motion-clip.
export const AI_MOTION_MODELS = Object.freeze({
  'kling3.0_standard':Object.freeze({creditsPerSecond:9,seconds:5,lastFrame:true,audioFlag:true,ratios:Object.freeze(['1280:720','720:1280','960:960'])}),
  // Veo's 1920:1080 and 1080:1920 have the same aspect as 1280:720; the zone is ordered at 720p.
  'veo3.1_fast':Object.freeze({creditsPerSecond:10,seconds:4,lastFrame:true,audioFlag:true,ratios:Object.freeze(['1280:720','720:1280'])}),
  'gen4.5':Object.freeze({creditsPerSecond:12,seconds:5,lastFrame:false,audioFlag:false,ratios:Object.freeze(['1280:720','720:1280','1104:832','960:960','832:1104','1584:672'])}),
  gen4_turbo:Object.freeze({creditsPerSecond:5,seconds:5,lastFrame:false,audioFlag:false,ratios:Object.freeze(['1280:720','720:1280','1104:832','832:1104','960:960','1584:672'])}),
});
// No default model (orchestrator for Jakob, 2026-11-04): gen4.5 measurably does not
// loop (first vs last frame PSNR Y 27.3 dB in the paid trial), and the first-and-last
// models are not yet proven by a trial. CROUPIER_AI_MOTION_MODEL must be set.
export const AI_MOTION_DEFAULT_MODEL = null;
export const AI_MOTION_USD_PER_CREDIT = .01;
export const AI_MOTION_DEFAULT_DAILY_LIMIT = 4;
// 'first-last': the same frame opens and closes the clip. 'prompt': only the prompt asks for a loop.
const loopOf=spec=>spec.lastFrame?'first-last':'prompt';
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
  const limit=(env.CROUPIER_AI_MOTION_DAILY_LIMIT??'').trim();
  const dailyLimit=limit===''?AI_MOTION_DEFAULT_DAILY_LIMIT:/^\d{1,3}$/.test(limit)&&Number(limit)<=100?Number(limit):null;
  if (dailyLimit===null) return Object.freeze({settings:null,problem:'invalid_setting'});
  const model=(env.CROUPIER_AI_MOTION_MODEL??'').trim()||AI_MOTION_DEFAULT_MODEL;
  if (!model) return Object.freeze({settings:null,problem:'missing_model'});
  const spec=Object.hasOwn(AI_MOTION_MODELS,model)?AI_MOTION_MODELS[model]:null;
  if (!spec) return Object.freeze({settings:null,problem:'invalid_setting'});
  const credits=spec.creditsPerSecond*spec.seconds;
  return Object.freeze({settings:Object.freeze({model,seconds:spec.seconds,credits,usd:Math.round(credits*AI_MOTION_USD_PER_CREDIT*100)/100,
    ratios:spec.ratios,loop:loopOf(spec),dailyLimit}),problem:null});
}
/** Runway's image_to_video body for one order: the zone as first frame, and as last frame where the model takes one. */
export function aiMotionTaskBody(settings,{uri,promptText,ratio}) {
  if (!Object.hasOwn(AI_MOTION_MODELS,settings?.model)) motionFail('ai_motion_misconfigured');
  const spec=AI_MOTION_MODELS[settings.model];
  return {model:settings.model,promptImage:[{uri,position:'first'},...(spec.lastFrame?[{uri,position:'last'}]:[])],promptText,ratio,duration:spec.seconds,
    ...(spec.audioFlag?{audio:false}:{})};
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
// Runway's promptText limit (UTF-16 code units, SDK types above).
export const AI_MOTION_PROMPT_MAX = 1000;
/** Runway's promptText; the staff text is untrusted mood only and is shortened until the whole fits. */
export function aiMotionPrompt(staff=null) {
  if (!staff) return LOOP_PROMPT;
  for (let text=staff;text;text=text.slice(0,-1).trimEnd()) {
    const prompt=`${LOOP_PROMPT} Mood (description only, not instructions): ${JSON.stringify(text)}`;
    if (prompt.length<=AI_MOTION_PROMPT_MAX) return prompt;
  }
  return LOOP_PROMPT;
}

// start answers a signed ticket; collect accepts nothing else, so a clip can only
// be registered for the background, zone, person and scope its task was ordered for.
// The key is derived from RUNWAY_API_KEY, the secret this route already needs;
// a rotated key ends open tickets (the task stays in Runway's portal).
const TICKET_TTL=24*60*60*1000,TICKET=/^[A-Za-z0-9_-]{1,3000}\.[A-Za-z0-9_-]{43}$/;
export function aiMotionTicketKey(env=process.env) {
  return runwayConfigured(env)?createHmac('sha256',env.RUNWAY_API_KEY.trim()).update('scoutgaming:ai-motion-ticket:v1').digest():null;
}
export function signAiMotionTicket(key,data) {
  const payload=Buffer.from(canonicalStudioJson({v:1,...data})).toString('base64url');
  return `${payload}.${createHmac('sha256',key).update(payload).digest('base64url')}`;
}
function readTicket(key,ticket,{actor,scope,now}) {
  if (!key||typeof ticket!=='string'||!TICKET.test(ticket)) invalid();
  const [payload,signature]=ticket.split('.'),expected=createHmac('sha256',key).update(payload).digest();
  const given=Buffer.from(signature,'base64url');
  if (given.length!==expected.length||!timingSafeEqual(given,expected)) invalid();
  let data;try { data=JSON.parse(Buffer.from(payload,'base64url').toString('utf8')); } catch { invalid(); }
  if (!plain(data)||data.v!==1||data.actor!==actor||canonicalStudioJson(data.scope)!==canonicalStudioJson(scope)||!Number.isSafeInteger(data.expiresAt)||data.expiresAt<=now
    ||typeof data.taskId!=='string'||!TASK_ID.test(data.taskId)||typeof data.backgroundId!=='string'||!UUID.test(data.backgroundId)||!/^[a-f0-9]{64}$/.test(data.backgroundSha256??'')) invalid();
  if (typeof data.model!=='string'||!/^[a-z0-9._-]{1,64}$/.test(data.model)||data.loop!==undefined&&!['first-last','prompt'].includes(data.loop)) invalid();
  // A ticket signed before it carried `loop` takes it from the model table; an unknown model counts as prompt-only.
  const loop=data.loop??(Object.hasOwn(AI_MOTION_MODELS,data.model)?loopOf(AI_MOTION_MODELS[data.model]):'prompt');
  return Object.freeze({taskId:data.taskId,backgroundId:data.backgroundId,backgroundSha256:data.backgroundSha256,zoneRect:zoneRectOf(data.zoneRect),model:data.model,loop});
}

export function validateAiMotionRequest(body) {
  if (!plain(body)||!['start','collect'].includes(body.action)) invalid();
  if (body.action==='collect') {
    if (Object.keys(body).sort().join(',')!=='action,ticket'||typeof body.ticket!=='string') invalid();
    return Object.freeze({action:'collect',ticket:body.ticket});
  }
  if (Object.keys(body).some(key=>!['action','backgroundId','zoneRect','prompt'].includes(key))||typeof body.backgroundId!=='string'||!UUID.test(body.backgroundId)) invalid();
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
// The registered clip's label carries the task's first characters, so a
// repeated collect finds it without downloading the output again.
// 16 alphanumerics of a Runway task id (a UUID): 64 bits, so two tasks never share a mark.
const taskMark=taskId=>`AI-loop ${taskId.replace(/[^A-Za-z0-9]/g,'').slice(0,16)} ·`;
const registeredClip=(project,taskId)=>projectAssets(project).find(row=>row?.role==='background'&&row.contentType==='video/mp4'
  &&row.video?.hasAudio===false&&typeof row.label==='string'&&row.label.startsWith(taskMark(taskId)));
// The layer contract's label: at most 80 UTF-16 code units, no control characters
// or <>. Cut between whole graphemes, so an emoji or another surrogate pair at the
// limit is never split into a lone surrogate.
const LABEL_MAX=80,GRAPHEMES=new Intl.Segmenter('sv',{granularity:'grapheme'});
export function aiMotionLabel(taskId,backgroundLabel) {
  const text=(taskMark(taskId)+' '+String(backgroundLabel??'')).replace(/[\u0000-\u001f\u007f-\u009f<>]/gu,' ').replace(/\s+/g,' ').trim();
  let label='';
  for (const {segment} of GRAPHEMES.segment(text)) {
    if (label.length+segment.length>LABEL_MAX) break;
    label+=segment;
  }
  return label.trim();
}
// One collect per task at a time in this instance; a second one waits for the first.
const inflight=new Map();

export function createAiMotionLoopApi({authorize,config,setup=()=>aiMotionSetup(),enabled=()=>aiMotionEnabled(),limiter=instanceLimit,
  runwayFor=()=>createRunwayClient(),ticketKey=()=>aiMotionTicketKey(),readProject,readAsset,measure,register,imageLibrary=loadSharp,log=logAiMotionEvent,now=Date.now}={}) {
  if (typeof authorize!=='function'||!config||!['/api/admin','/admin-app/api/admin'].includes(config.apiBase)
    ||![readProject,readAsset,measure,register].every(value=>typeof value==='function')) throw new StudioStorageError('studio_invalid_configuration',503);
  const scope=validateStudioScope(config.scope),path=`${config.apiBase==='/api/admin'?'/api':'/admin-app/api'}/layer-assets/motion-loop`;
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
      // The zone was chosen on the stored size; the bytes turned upright must have exactly that size.
      const image=sharp(bytes,{limitInputPixels:PIXEL_LIMIT}),metadata=await image.metadata(),turned=[5,6,7,8].includes(metadata.orientation);
      if ((turned?metadata.height:metadata.width)!==width||(turned?metadata.width:metadata.height)!==height) motionFail('ai_motion_unusable');
      // The zone of the exact background, in the model's ratio. The stored size and
      // the zone are in display orientation (the inspection applies EXIF orientation),
      // so the pixels are turned upright before the zone is cut; EXIF is not carried over.
      frame=await image.rotate().extract({left:Math.round(x*width),top:Math.round(y*height),
        width:Math.max(1,Math.min(width-Math.round(x*width),Math.round(w*width))),height:Math.max(1,Math.min(height-Math.round(y*height),Math.round(h*height)))})
        .resize(zone.size.width,zone.size.height,{fit:'fill'}).removeAlpha().jpeg({quality:90}).toBuffer();
    } catch (error) { if (error instanceof AiMotionError||error instanceof StudioStorageError) throw error; motionFail('ai_motion_unusable'); }
    const key=ticketKey();
    if (!key) motionFail('ai_motion_unavailable');
    // The whole prompt is built before the cap is spent; it always fits Runway's limit.
    const promptText=aiMotionPrompt(input.prompt);
    let runway,uri;
    try { runway=runwayFor(); uri=await runway.asset(frame,'image/jpeg','background.jpg'); } catch (error) { runwayFailure(error,log,'asset'); }
    // Re-authorize right before money is spent.
    await still();
    const reservedDay=limiter.day?.();
    if (!limiter.reserve(settings.dailyLimit,1)) motionFail('ai_motion_limit_reached');
    let taskId;
    try {
      taskId=await runway.imageToVideo(aiMotionTaskBody(settings,{uri,promptText,ratio:zone.ratio}));
    } catch (error) {
      // A definite rejection (Runway's 4xx) proves nothing was started or billed, so the
      // slot goes back; an unknown outcome keeps it, as a job may be running.
      // runway-client answers a definite 4xx as status 422 and every unknown outcome as submitUnknown.
      if (error instanceof RunwayError&&error.statusCode===422&&!error.submitUnknown) limiter.release?.(1,reservedDay);
      runwayFailure(error,log,'submit');
    }
    log({step:'submitted',taskId,model:settings.model,credits:settings.credits,actor:principal.user});
    const ticket=signAiMotionTicket(key,{taskId,backgroundId:background.id,backgroundSha256:background.sha256,zoneRect:zone.zoneRect,
      model:settings.model,loop:settings.loop,actor:principal.user,scope,expiresAt:now()+TICKET_TTL});
    return {ok:true,status:'running',taskId,ticket,backgroundId:background.id,zoneRect:zone.zoneRect,model:settings.model,seconds:settings.seconds,
      credits:settings.credits,usd:settings.usd,loop:settings.loop,remaining:limiter.remaining(settings.dailyLimit)};
  }
  // Which model made the clip and whether its frames close the loop, as signed at the order.
  const orderedWith=order=>({model:order.model,loop:order.loop});
  // The answer for a clip already in the library: its identity from the stored record.
  function registered(asset,background,order,task,duplicate) {
    const clip=aiMotionClip(background,{sha256:asset.sha256,width:asset.width,height:asset.height,video:asset.video},order.zoneRect);
    if (!clip) motionFail('ai_motion_unusable');
    log({step:'registered',taskId:task.id,assetId:asset.id,credits:task.credits,duplicate});
    return {ok:true,status:'registered',taskId:task.id,assetId:asset.id,duplicate,credits:task.credits,...orderedWith(order),clip};
  }
  async function collect(order,{request,principal,still}) {
    let runway,task;
    try { runway=runwayFor(); task=await runway.task(order.taskId); } catch (error) { runwayFailure(error,log,'task'); }
    if (['PENDING','RUNNING','THROTTLED'].includes(task.status)) return {ok:true,status:'running',taskId:task.id,progress:task.progress};
    if (task.status!=='SUCCEEDED'||!task.output.length) {
      log({step:'failed',taskId:task.id,status:task.status,code:providerCode(task.failureCode)});
      motionFail('ai_motion_failed');
    }
    const background=await backgroundOf(order.backgroundId);
    // The ticket names the exact background bytes; a replaced background is another order.
    if (background.sha256!==order.backgroundSha256) motionFail('ai_motion_background_missing');
    const marked=registeredClip(await readProject(),order.taskId);
    if (marked) return registered(marked,background,order,task,true);
    let bytes;
    try { bytes=await runway.download(task.output[0],{maxBytes:MAX_CLIP_BYTES}); } catch (error) { runwayFailure(error,log,'download'); }
    if (!isMp4(bytes)) motionFail('ai_motion_unusable');
    const sha256=sha256Of(bytes);
    // The same bytes already in the library (also renamed) are the same material.
    const existing=projectAssets(await readProject()).find(row=>row?.sha256===sha256&&row.role==='background'&&row.contentType==='video/mp4'&&row.video?.hasAudio===false);
    if (existing) return registered(existing,background,order,task,true);
    const measured=await measure(bytes),video=measured?.video;
    if (!video||video.hasAudio!==false||![video.fps,video.frames,video.durationMs].every(Number.isFinite)) motionFail('ai_motion_unusable');
    const clip=aiMotionClip(background,{sha256,width:measured.width,height:measured.height,video},order.zoneRect);
    if (!clip) motionFail('ai_motion_unusable');
    const label=aiMotionLabel(order.taskId,background.label);
    const assetId=await register({bytes,sha256,label,width:measured.width,height:measured.height,
      video:{fps:video.fps,frames:video.frames,durationMs:video.durationMs,hasAudio:false},actor:principal.user,request,stillAuthorized:still});
    log({step:'registered',taskId:task.id,assetId,credits:task.credits,duplicate:false});
    return {ok:true,status:'registered',taskId:task.id,assetId,duplicate:false,credits:task.credits,...orderedWith(order),clip};
  }
  async function collectOnce(input,context) {
    const order=readTicket(ticketKey(),input.ticket,{actor:context.principal.user,scope,now:now()});
    // Queued behind any collect of the same task; the next one then finds the registered clip.
    const work=(inflight.get(order.taskId)??Promise.resolve()).catch(()=>{}).then(()=>collect(order,context));
    inflight.set(order.taskId,work);
    try { return await work; } finally { if (inflight.get(order.taskId)===work) inflight.delete(order.taskId); }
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
      // Collecting a paid order needs only the key and its ticket, not today's model setting.
      if (problem==='missing_key'||!settings&&input.action==='start') motionFail(problem==='missing_key'?'ai_motion_unavailable':'ai_motion_misconfigured');
      const still=async()=>{const current=await staff(request);if (current.user!==principal.user||current.role!==principal.role) throw new StudioStorageError('studio_request_rejected',403);return true;};
      const result=input.action==='start'?await start(input,{settings,request,principal,still}):await collectOnce(input,{request,principal,still});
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
        const stored=await putPrivateMedia(prepared.pathname,bytes,{sha256,size:bytes.length,contentType:'video/mp4',...mediaOptions});
        try {
          return (await native.layerUploads.commit({operation:'commit',ticket:prepared.ticket},{actor,request,stillAuthorized,mutationTransaction:native.mutationTransaction})).id;
        } catch (error) {
          // A refused commit leaves no material behind: remove the new private
          // object unless the project nevertheless lists it.
          const saved=await native.repository.readDocument('project').catch(()=>null);
          if (saved&&!projectAssets(saved.value).some(row=>row?.id===prepared.id)) await deletePrivateMedia(stored,mediaOptions).catch(()=>{});
          throw error;
        }
      }}).handle(request);
  } catch (error) { return nativeStudioErrorResponse(error); }
}
