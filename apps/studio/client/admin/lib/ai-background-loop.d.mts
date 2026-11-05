import type {StudioProject} from '../../../../../packages/presentation/contracts/studio-model.mjs';
import type {BackgroundAnimationProfile} from '../../../../../packages/presentation/contracts/background-animation-profile.mjs';

export const AI_LOOP_ENDPOINT:string;
export const AI_LOOP_PROMPT_MAX:number;
export const AI_LOOP_POLL_MS:number;
export const AI_LOOP_WAIT_MS:number;
export const AI_LOOP_CODES:readonly string[];
export type AiLoopStep='status'|'start'|'collect';
export type AiLoopErrorCode='ai_motion_disabled'|'ai_motion_misconfigured'|'ai_motion_unavailable'|'ai_motion_invalid_request'|'ai_motion_background_missing'
  |'ai_motion_zone_aspect'|'ai_motion_limit_reached'|'ai_motion_budget_exhausted'|'ai_motion_rejected'|'ai_motion_submit_unknown'|'ai_motion_failed'|'ai_motion_unusable'
  |'network'|'unknown'|'timeout'|'refused';
export class AiLoopError extends Error {
  readonly code:AiLoopErrorCode;readonly step:AiLoopStep;readonly taskId:string|null;readonly uncertain:boolean;readonly retry:boolean;
  constructor(code:string,options?:{step?:AiLoopStep;taskId?:string|null});
}
export function aiLoopErrorMessage(error:unknown):string;
export type AiLoopOffer={model:string;seconds:number;credits:number;usd:number;loop:'first-last'|'prompt'};
export type AiLoopStatus={enabled:boolean;problem:'missing_key'|'missing_model'|'invalid_setting'|null;dailyLimit:number;remaining:number;offer:AiLoopOffer|null};
export type AiLoopAvailability='checking'|'off'|'missing_key'|'missing_model'|'invalid_setting'|'limit'|'ready';
export function readAiLoopStatus(options?:{fetchImpl?:typeof fetch;signal?:AbortSignal}):Promise<AiLoopStatus>;
export function aiLoopAvailability(status:AiLoopStatus|null|undefined):AiLoopAvailability;
export type AiLoopZoneRect=[number,number,number,number];
export type AiLoopOrder={taskId:string;ticket:string;zoneRect:AiLoopZoneRect;model:string|null;remaining:number;startedAt:number};
export function startAiLoop(input:{backgroundId:string;zoneRect:readonly number[];prompt?:string},options?:{fetchImpl?:typeof fetch;signal?:AbortSignal}):Promise<AiLoopOrder>;
export type AiLoopClip={name:string;sha256:string;backgroundSha256:string;width:number;height:number;fps:number;durationMs:number;zoneRect:AiLoopZoneRect};
export type AiLoopCollected={status:'registered';assetId:string;clip:AiLoopClip;duplicate:boolean};
export function collectAiLoop(order:Pick<AiLoopOrder,'taskId'|'ticket'>,options?:{fetchImpl?:typeof fetch;signal?:AbortSignal}):Promise<{status:'running';progress:number|null}|AiLoopCollected>;
export function aiLoopWait(ms:number,signal?:AbortSignal):Promise<void>;
export function pollAiLoop(order:Pick<AiLoopOrder,'taskId'|'ticket'>,options?:{fetchImpl?:typeof fetch;signal?:AbortSignal;first?:number;intervalMs?:number;maxMs?:number;
  wait?:(ms:number,signal?:AbortSignal)=>Promise<void>;now?:()=>number;onProgress?:(progress:number|null)=>void}):Promise<AiLoopCollected>;
export function aiLoopClipFits(clip:AiLoopClip|null|undefined,target:{backgroundSha256:string;zoneRect:readonly number[]}):boolean;
export function aiLoopFillEffect(profile:BackgroundAnimationProfile,effectId:string,clip:AiLoopClip):BackgroundAnimationProfile;
export function aiLoopZoneSize(background:{width:number;height:number},zoneRect:readonly number[]):{width:number;height:number};
export function readSavedProject(options?:{fetchImpl?:typeof fetch;signal?:AbortSignal}):Promise<StudioProject>;
export function aiLoopKey(backgroundId:string,zoneRect:readonly number[]):string;
export function rememberAiLoop(key:string,order:AiLoopOrder):void;
export function recallAiLoop(key:string,options?:{now?:()=>number}):AiLoopOrder|null;
export function forgetAiLoop(key:string):void;
