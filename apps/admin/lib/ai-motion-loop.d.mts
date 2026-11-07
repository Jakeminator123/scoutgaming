import type {AiImageDailyLimit} from './ai-background-api.mjs';

export type AiMotionModelId='kling3.0_standard'|'veo3.1_fast'|'gen4.5'|'gen4_turbo';
export type AiMotionErrorCode='ai_motion_disabled'|'ai_motion_misconfigured'|'ai_motion_unavailable'|'ai_motion_invalid_request'|'ai_motion_background_missing'
  |'ai_motion_zone_aspect'|'ai_motion_limit_reached'|'ai_motion_budget_exhausted'|'ai_motion_rejected'|'ai_motion_submit_unknown'|'ai_motion_failed'|'ai_motion_unusable';
export type AiMotionSettings={readonly model:AiMotionModelId;readonly seconds:number;readonly credits:number;readonly usd:number;readonly ratios:readonly string[];
  readonly loop:'first-last'|'prompt';readonly dailyLimit:number};
export type AiMotionZoneRect=[number,number,number,number];
// The motion-clip identity of background-animation-profile.mjs.
export type AiMotionClip={name:string;sha256:string;backgroundSha256:string;width:number;height:number;fps:number;durationMs:number;zoneRect:AiMotionZoneRect};
// collect takes only the ticket start answered; it binds task, background bytes, zone, person and scope.
export type AiMotionRequest={readonly action:'start';readonly backgroundId:string;readonly zoneRect:AiMotionZoneRect|null;readonly prompt:string|null}
  |{readonly action:'collect';readonly ticket:string};
export type AiMotionMeasured={width:number;height:number;contentType:string;video?:{fps?:number;frames?:number;durationMs?:number;hasAudio?:boolean}};
type Background={id:string;role:string;label:string;sha256:string;size:number;contentType:string;pathname:string;width:number;height:number};

export const AI_MOTION_MODELS: Readonly<Record<AiMotionModelId,{readonly creditsPerSecond:number;readonly seconds:number;readonly lastFrame:boolean;readonly audioFlag:boolean;readonly ratios:readonly string[]}>>;
export const AI_MOTION_DEFAULT_MODEL: AiMotionModelId|null;
export const AI_MOTION_USD_PER_CREDIT: number;
export const AI_MOTION_DEFAULT_DAILY_LIMIT: number;
export const AI_MOTION_ERROR_CODES: readonly AiMotionErrorCode[];
export function aiMotionEnabled(env?:Record<string,string|undefined>):boolean;
export function aiMotionSetup(env?:Record<string,string|undefined>):{readonly settings:AiMotionSettings|null;readonly problem:'missing_key'|'missing_model'|'invalid_setting'|null};
export function aiMotionTaskBody(settings:AiMotionSettings,input:{uri:string;promptText:string;ratio:string}):Record<string,unknown>;
export function aiMotionZone(source:{width:number;height:number},ratios:readonly string[],zoneRect?:AiMotionZoneRect|null):{zoneRect:AiMotionZoneRect;ratio:string;size:{width:number;height:number}}|null;
export const AI_MOTION_PROMPT_MAX: number;
export function aiMotionPrompt(staff?:string|null):string;
export function aiMotionLabel(taskId:string,backgroundLabel:string):string;
export function aiMotionTicketKey(env?:Record<string,string|undefined>):Uint8Array|null;
export function signAiMotionTicket(key:Uint8Array,data:{taskId:string;backgroundId:string;backgroundSha256:string;zoneRect:AiMotionZoneRect;model:string;loop:'first-last'|'prompt';actor:string;scope:unknown;expiresAt:number}):string;
export function validateAiMotionRequest(body:unknown):AiMotionRequest;
export function aiMotionClip(background:{sha256:string;width:number;height:number},clip:{sha256:string;width:number;height:number;video:{fps:number;durationMs:number}},zoneRect:AiMotionZoneRect):AiMotionClip|null;
export function logAiMotionEvent(event:Record<string,unknown>):void;
export function measureMotionClip(bytes:Uint8Array):Promise<AiMotionMeasured>;
export function createAiMotionLoopApi(options:{
  authorize:(request:Request)=>Promise<{user:string;role:string;scope:unknown}|null>;
  config:{scope:unknown;apiBase:string;[key:string]:unknown};
  setup?:()=>{settings:AiMotionSettings|null;problem:'missing_key'|'missing_model'|'invalid_setting'|null};
  enabled?:()=>boolean;
  limiter?:AiImageDailyLimit;
  runwayFor?:()=>unknown;
  ticketKey?:()=>Uint8Array|null;
  now?:()=>number;
  readProject:()=>Promise<{layerAssets?:Background[]}|null>;
  readAsset:(asset:Background,request:Request)=>Promise<Uint8Array>;
  measure:(bytes:Uint8Array)=>Promise<AiMotionMeasured>;
  register:(input:{bytes:Uint8Array;sha256:string;label:string;width:number;height:number;video:{fps:number;frames:number;durationMs:number;hasAudio:false};
    actor:string;request:Request;stillAuthorized:()=>Promise<true>})=>Promise<string>;
  imageLibrary?:()=>Promise<unknown>;
  log?:(event:Record<string,unknown>)=>void;
}):{handle(request:Request):Promise<Response>};
export function handleAiMotionLoopRequest(request:Request):Promise<Response>;
