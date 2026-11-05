// Browser side of "Skapa bakgrundsloop" (Bakgrundens händelser › the effect Egen rörelse · videoklipp). The route
// (apps/studio/lib/ai-motion-loop.mjs, POST /api/layer-assets/motion-loop) first answers model, price and the daily
// cap; `start` orders one silent clip of the effect's zone from Runway and answers a signed ticket; `collect` reads
// the task and, when Runway is done, registers the clip in the material library and answers its motion-clip
// identity, which fills the effect's `clip`. Only the server's fixed codes become text.
import {labUrl} from '../../../lib/lab-url.mjs';
import {validateProject} from '../../../../../packages/presentation/contracts/studio-model.mjs';
import {normalizeBackgroundAnimationProfile} from '../../../../../packages/presentation/contracts/background-animation-profile.mjs';

export const AI_LOOP_ENDPOINT='/api/layer-assets/motion-loop';
// The server keeps at most 300 characters of the mood text (validateAiMotionRequest).
export const AI_LOOP_PROMPT_MAX=300;
export const AI_LOOP_POLL_MS=10_000;
export const AI_LOOP_WAIT_MS=15*60_000;
const TASK_ID=/^[A-Za-z0-9._:-]{1,120}$/,TICKET=/^[A-Za-z0-9_-]{1,3000}\.[A-Za-z0-9_-]{43}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/,SHA=/^[a-f0-9]{64}$/,MODEL=/^[a-z0-9._-]{1,64}$/;
export const AI_LOOP_CODES=Object.freeze(['ai_motion_disabled','ai_motion_misconfigured','ai_motion_unavailable','ai_motion_invalid_request',
  'ai_motion_background_missing','ai_motion_zone_aspect','ai_motion_limit_reached','ai_motion_budget_exhausted','ai_motion_rejected',
  'ai_motion_submit_unknown','ai_motion_failed','ai_motion_unusable']);

const MESSAGES=Object.freeze({
  ai_motion_disabled:'Bakgrundsloopen är avstängd på den här servern.',
  ai_motion_misconfigured:'Bakgrundsloopens modell saknas eller är ogiltig på servern. Kontakta den som driftar Scoutgaming.',
  ai_motion_unavailable:'Runway kan inte nås från servern just nu, eller nyckeln saknas. Försök igen senare.',
  ai_motion_invalid_request:`Förfrågan nekades. Beskrivningen får vara högst ${AI_LOOP_PROMPT_MAX} tecken och zonen måste ligga helt i bilden.`,
  ai_motion_background_missing:'Bakgrunden finns inte längre som bild i biblioteket, eller så har den bytts. Välj bakgrunden igen.',
  ai_motion_zone_aspect:'Zonens form passar inte modellens bildformat. Gör zonen liggande 16:9 (passar alla modeller) och försök igen.',
  ai_motion_limit_reached:'Dagens gräns för bakgrundsloopar på den här servern är nådd. Försök igen i morgon.',
  ai_motion_budget_exhausted:'Runway-krediterna är slut. Kontakta den som äger Runway-kontot.',
  ai_motion_rejected:'Runway avvisade beställningen. Ändra beskrivningen eller zonen och försök igen.',
  ai_motion_submit_unknown:'Osäkert utfall: Runway bekräftade inte om jobbet startade. Dagens plats är räknad.',
  ai_motion_failed:'Runway kunde inte skapa klippet. Dagens plats är förbrukad.',
  ai_motion_unusable:'Klippet gick inte att använda (ljudspår, fel format eller fel storlek) och registrerades inte.',
});
// What a code means at the step it came from: `collect` reads a task already paid for, so a lost or unreadable
// answer there means "fetch again", never "order again".
const STEP_MESSAGES=Object.freeze({
  start:{network:'Svaret kom inte fram. Jobbet kan ha startats hos Runway.',unknown:'Servern svarade inte som väntat efter beställningen. Jobbet kan ha startats hos Runway.'},
  collect:{network:'Svaret kom inte fram. Jobbet fortsätter hos Runway; hämta igen om en stund.',
    unknown:'Servern svarade inte som väntat. Jobbet fortsätter hos Runway; hämta igen om en stund.',
    ai_motion_unavailable:'Runway kunde inte läsas just nu. Jobbet fortsätter; hämta igen om en stund.',
    ai_motion_rejected:'Runway svarade inte på frågan om jobbet just nu. Det kan fortfarande bli klart; hämta igen om en stund.',
    ai_motion_disabled:'Bakgrundsloopen är avstängd på servern just nu. Jobbet finns kvar hos Runway; hämta igen när loopen är påslagen.',
    ai_motion_invalid_request:'Biljetten för jobbet gäller inte längre (högst 24 timmar och bara för den som beställde). Klippet registreras inte här.',
    timeout:'Klippet var inte klart efter 15 minuter. Det kan fortfarande bli klart hos Runway; hämta igen senare.'},
  status:{network:'Bakgrundsloopen kunde inte nås. Försök igen.',unknown:'Bakgrundsloopen kunde inte läsas. Försök igen.'},
});
// `refused`: the server said no before anything reached Runway (login, origin or scope); log in again and retry.
const REFUSED='Bakgrundsloopen nekade förfrågan (inloggning eller behörighet). Logga in igen och försök på nytt.';
// After these a job may be running (or billed) at Runway. A collected order stays open until one of the final
// answers: Runway failed the task, the clip is unusable, the ticket no longer holds, or the background changed.
// Any other collect answer (Runway unreadable, the loop switched off, a lost answer) is fetched again.
const UNCERTAIN_START=new Set(['ai_motion_submit_unknown','network','unknown']);
const FINAL_COLLECT=new Set(['ai_motion_failed','ai_motion_unusable','ai_motion_invalid_request','ai_motion_background_missing']);
const uncertainAt=(step,code)=>step==='start'?UNCERTAIN_START.has(code):step==='collect'?!FINAL_COLLECT.has(code):false;

/** A fixed outcome. `uncertain`: a job may be running at Runway; `retry`: the same ticket can be collected again. */
export class AiLoopError extends Error {
  constructor(code,{step='start',taskId=null}={}) {
    const known=AI_LOOP_CODES.includes(code)||['network','unknown','timeout','refused'].includes(code)?code:'unknown';
    super(STEP_MESSAGES[step]?.[known]??MESSAGES[known]??(known==='refused'?REFUSED:STEP_MESSAGES.status.unknown));
    this.name='AiLoopError';this.code=known;this.step=step;this.taskId=typeof taskId==='string'&&TASK_ID.test(taskId)?taskId:null;
    this.uncertain=uncertainAt(step,known);this.retry=step==='collect'&&this.uncertain;
  }
}
export function aiLoopErrorMessage(error) {
  if (error?.name==='AbortError') return 'Avbrutet.';
  return error instanceof Error&&error.message?error.message:STEP_MESSAGES.status.unknown;
}
// The route's own code, or: a 4xx without one is a refusal before Runway, a 5xx an unknown outcome.
async function readCode(response) {
  let code=null;
  try { const body=await response.json(); code=typeof body?.code==='string'?body.code:null; } catch { code=null; }
  return code&&AI_LOOP_CODES.includes(code)?code:response.status<500?'refused':'unknown';
}
const count=value=>Number.isSafeInteger(value)&&value>=0?value:0;
const positive=value=>typeof value==='number'&&Number.isFinite(value)&&value>0;

/** GET: whether the loop is on, why not, and what one order costs (model, seconds, credits, USD, how it loops). */
export async function readAiLoopStatus({fetchImpl=fetch,signal}={}) {
  let response;
  try { response=await fetchImpl(labUrl(AI_LOOP_ENDPOINT),{method:'GET',credentials:'same-origin',cache:'no-store',signal}); }
  catch (cause) { if (cause?.name==='AbortError'||signal?.aborted) throw cause; throw new AiLoopError('network',{step:'status'}); }
  if (!response.ok) throw new AiLoopError(await readCode(response),{step:'status'});
  const body=await response.json().catch(()=>null);
  const problem=['missing_key','missing_model','invalid_setting'].includes(body?.problem)?body.problem:null;
  const offer=body?.enabled===true&&body.configured===true&&MODEL.test(body.model??'')&&positive(body.seconds)&&positive(body.credits)
    &&typeof body.usd==='number'&&Number.isFinite(body.usd)&&body.usd>=0&&['first-last','prompt'].includes(body.loop)
    ?{model:body.model,seconds:body.seconds,credits:body.credits,usd:body.usd,loop:body.loop}:null;
  return {enabled:body?.enabled===true,problem:offer?null:problem,dailyLimit:count(body?.dailyLimit),remaining:count(body?.remaining),offer};
}
/** One honest state per answer; only `ready` offers an order. */
export function aiLoopAvailability(status) {
  if (!status) return 'checking';
  if (!status.enabled) return 'off';
  if (!status.offer) return status.problem??'invalid_setting';
  return status.remaining>0?'ready':'limit';
}

async function post(body,step,{fetchImpl,signal,taskId=null}) {
  let response;
  try {
    response=await fetchImpl(labUrl(AI_LOOP_ENDPOINT),{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
  } catch (cause) { if (cause?.name==='AbortError'||signal?.aborted) throw cause; throw new AiLoopError('network',{step,taskId}); }
  if (!response.ok) throw new AiLoopError(await readCode(response),{step,taskId});
  return response.json().catch(()=>null);
}
const zoneRectOf=value=>Array.isArray(value)&&value.length===4&&value.every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1)?[...value]:null;

/** POST start: one paid order for the background's zone. Answers the task id and the ticket `collect` needs. */
export async function startAiLoop({backgroundId,zoneRect,prompt=''},{fetchImpl=fetch,signal}={}) {
  const text=typeof prompt==='string'?prompt.replace(/\s+/g,' ').trim():'';
  const rect=zoneRectOf(zoneRect);
  if (!UUID.test(backgroundId??'')||!rect||text.length>AI_LOOP_PROMPT_MAX) throw new AiLoopError('ai_motion_invalid_request',{step:'start'});
  const value=await post({action:'start',backgroundId,zoneRect:rect,...(text?{prompt:text}:{})},'start',{fetchImpl,signal});
  const taskId=typeof value?.taskId==='string'&&TASK_ID.test(value.taskId)?value.taskId:null;
  if (value?.ok!==true||value.status!=='running'||!taskId||typeof value.ticket!=='string'||!TICKET.test(value.ticket)) throw new AiLoopError('unknown',{step:'start',taskId});
  return {taskId,ticket:value.ticket,zoneRect:zoneRectOf(value.zoneRect)??rect,model:MODEL.test(value.model??'')?value.model:null,remaining:count(value.remaining),startedAt:Date.now()};
}

// The profile contract's clip identity (background-animation-profile.mjs), checked in shape here; the editor
// normalizes the profile with it again.
function motionClip(value) {
  const zoneRect=zoneRectOf(value?.zoneRect);
  if (!zoneRect||!SHA.test(value.sha256??'')||!SHA.test(value.backgroundSha256??'')||value.name!==`${value.sha256}.mp4`
    ||![value.width,value.height].every(n=>Number.isSafeInteger(n)&&n>0)||!positive(value.fps)||!positive(value.durationMs)) return null;
  return {name:value.name,sha256:value.sha256,backgroundSha256:value.backgroundSha256,width:value.width,height:value.height,fps:value.fps,durationMs:value.durationMs,zoneRect};
}
/** POST collect: still running (with Runway's progress 0-1), or the registered clip. */
export async function collectAiLoop(order,{fetchImpl=fetch,signal}={}) {
  const value=await post({action:'collect',ticket:order.ticket},'collect',{fetchImpl,signal,taskId:order.taskId});
  if (value?.ok===true&&value.status==='running') return {status:'running',progress:typeof value.progress==='number'&&value.progress>=0&&value.progress<=1?value.progress:null};
  const clip=motionClip(value?.clip);
  if (value?.ok!==true||value.status!=='registered'||!UUID.test(value.assetId??'')||!clip) throw new AiLoopError('unknown',{step:'collect',taskId:order.taskId});
  return {status:'registered',assetId:value.assetId,clip,duplicate:value.duplicate===true};
}
const abortError=()=>Object.assign(new Error('Avbrutet.'),{name:'AbortError'});
export function aiLoopWait(ms,signal) {
  return new Promise((resolve,reject)=>{
    if (signal?.aborted) { reject(abortError()); return; }
    const stop=()=>{clearTimeout(timer);reject(abortError());};
    const timer=setTimeout(()=>{signal?.removeEventListener('abort',stop);resolve();},ms);
    signal?.addEventListener('abort',stop,{once:true});
  });
}
/** Collects until the clip is registered: `first` ms before the first read, then every `intervalMs`, for at most `maxMs`. */
export async function pollAiLoop(order,{fetchImpl=fetch,signal,first=0,intervalMs=AI_LOOP_POLL_MS,maxMs=AI_LOOP_WAIT_MS,wait=aiLoopWait,now=Date.now,onProgress}={}) {
  const begun=now();
  if (first>0) await wait(first,signal);
  for (;;) {
    const result=await collectAiLoop(order,{fetchImpl,signal});
    if (result.status==='registered') return result;
    onProgress?.(result.progress);
    if (now()-begun>=maxMs) throw new AiLoopError('timeout',{step:'collect',taskId:order.taskId});
    await wait(intervalMs,signal);
  }
}

/** The clip was made from exactly this background and zone: the only clip the effect may take. */
export function aiLoopClipFits(clip,{backgroundSha256,zoneRect}) {
  return Boolean(clip)&&clip.backgroundSha256===backgroundSha256&&Array.isArray(zoneRect)&&zoneRect.length===4&&clip.zoneRect.every((n,index)=>Math.abs(n-zoneRect[index])<=1e-9);
}
/**
 * The profile with the collected clip in the motion-clip effect it was ordered for, switched on, normalized by the
 * profile contract. Throws an error marked `final` when the effect, its background or its zone changed after the
 * order: collecting again cannot make that clip fit.
 */
export function aiLoopFillEffect(profile,effectId,clip) {
  const effect=profile?.effects?.find(row=>row.id===effectId),zone=profile?.zones?.find(row=>row.id===effect?.zoneId);
  if (!effect||effect.kind!=='motion-clip'||!zone||!aiLoopClipFits(clip,{backgroundSha256:profile.source?.sha256,zoneRect:zone.rect}))
    throw Object.assign(new Error('Klippet är registrerat i biblioteket men passar inte längre effektens bakgrund eller zon. Välj zonen igen och skapa en ny loop.'),{final:true});
  return normalizeBackgroundAnimationProfile({...profile,schemaVersion:3,effects:profile.effects.map(row=>row.id===effectId?{...row,clip:{...clip,zoneRect:[...clip.zoneRect]},enabled:true}:row)});
}
/** The zone in the background's own pixels, as Runway receives it (before it is scaled to the model's size). */
export function aiLoopZoneSize(background,zoneRect) {
  return {width:Math.round(zoneRect[2]*background.width),height:Math.round(zoneRect[3]*background.height)};
}
/** The saved project after the server registered the clip, so the editor can rebase its draft on it. */
export async function readSavedProject({fetchImpl=fetch,signal}={}) {
  let response;
  try { response=await fetchImpl(labUrl('/api/project'),{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',signal}); }
  catch (cause) { if (cause?.name==='AbortError'||signal?.aborted) throw cause; response=null; }
  const value=response?await response.json().catch(()=>null):null;
  if (!response?.ok||!value?.project) throw new Error('Klippet är registrerat, men biblioteket kunde inte läsas. Hämta igen.');
  return validateProject(value.project);
}

// An order already paid for, per background and zone, for this page's lifetime: a closed dialog resumes collecting
// it when opened again on the same zone, instead of offering a second order. The ticket lives at most 24 h.
const TICKET_LIFETIME=24*60*60*1000,orders=new Map();
export const aiLoopKey=(backgroundId,zoneRect)=>backgroundId+':'+zoneRect.map(n=>Number(n).toFixed(6)).join(',');
export function rememberAiLoop(key,order) { orders.set(key,order); }
export function recallAiLoop(key,{now=Date.now}={}) {
  const order=orders.get(key)??null;
  if (order&&now()-order.startedAt>=TICKET_LIFETIME) { orders.delete(key); return null; }
  return order;
}
export function forgetAiLoop(key) { orders.delete(key); }
