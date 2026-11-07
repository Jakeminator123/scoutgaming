import type {AiImagePresetId,AiImageRequestRole} from './ai-image-contract.mjs';
import type {FilmedTableTemplate} from './filmed-table-template.mjs';
import type {FilmedChairTemplate} from './filmed-chair-template.mjs';
import type {CompositionSettings} from '../../../packages/presentation/contracts/composition-settings.mjs';
import type {MediaStandardV3} from '../../../packages/presentation/contracts/media-standard-v3.mjs';

export type AiImageConfiguration={readonly apiKey:string;readonly endpoint:string;readonly model:string;readonly renderer:string;
  readonly renderers:Readonly<Record<AiImageRequestRole,string>>;readonly reasoning:string;readonly dailyLimit:number};
// What a role orders, shown before ordering ("modell · pris"); estimateUsd is approximate, null for an unknown renderer.
export type AiImageRoleModel={model:string;renderer:string;reasoning:string;quality:'high'|'xhigh'|'max';estimateUsd:number|null};
export const AI_IMAGE_QUALITIES:readonly ['high','xhigh','max'];
export function aiImageQuality(renderer:string,chosen?:'high'|'xhigh'|'max'):'high'|'xhigh'|'max';
export function aiRenderSize(size:{width:number;height:number}):{width:number;height:number};
export type AiImageRequest={readonly role:AiImageRequestRole;readonly prompt:string;readonly preset:AiImagePresetId;readonly count:number;readonly dealerId:string|null;
  readonly sceneTemplate:{readonly id:string;readonly composition:CompositionSettings|null}|null;
  readonly reference:{contentType:string;bytes:Uint8Array}|null;readonly tableId:string|null};
// The landing check from ai-table-landing-check.mjs; it only warns.
export type AiLandingCheck={ok:boolean;worst:{zone:string;score:number;reason:'busy'|'edges'|'low_contrast'};
  zones:{zone:string;ok:boolean;score:number;reason:'busy'|'edges'|'low_contrast';spread:number;edges:number;contrast:number|null}[];
  // Backgrounds only: the floor line check; null when it could not be measured.
  floor?:{ok:boolean;code:'no_floor'|null;message:string|null;sides:{side:'left'|'right';difference:number}[]}|null};
export type AiImageDailyLimit={remaining(limit:number):number;reserve(limit:number,count:number):boolean;day?():string;release?(count:number,reservedDay:string|undefined):void};

export const AI_IMAGE_DEFAULT_MODEL: string;
export const AI_IMAGE_DEFAULT_REASONING: string;
export const AI_IMAGE_REASONING_LEVELS: readonly string[];
export const AI_IMAGE_DEFAULT_DAILY_LIMIT: number;
export const AI_IMAGE_RENDERER: string;
export const AI_IMAGE_ESTIMATE_USD: Readonly<Record<string,number>>;
export const AI_CHAIR_RECIPE: Readonly<{recipeId:string;recipeVersion:number}>;
export function aiImageEnabled(env?:Record<string,string|undefined>):boolean;
export function logAiProviderFailure(event:{status:number|null;code:string|null}):void;
export function aiImageSetup(env?:Record<string,string|undefined>):{readonly settings:AiImageConfiguration|null;readonly problem:'missing_key'|'invalid_setting'|null};
export function aiImageConfiguration(env?:Record<string,string|undefined>):AiImageConfiguration|null;
export function aiImageModels(settings:AiImageConfiguration):Record<AiImageRequestRole,AiImageRoleModel>;
export function createAiImageDailyLimit(options?:{clock?:()=>number}):AiImageDailyLimit;
export function validateAiImageRequest(body:unknown):AiImageRequest;
export function aiImageProviderBody(settings:AiImageConfiguration,input:{text:string;images:string[];size:{width:number;height:number};action:'generate'|'edit';renderer?:string}):Record<string,unknown>;
export function renderAiProposal(bytes:Uint8Array,input:{role:AiImageRequestRole;template:FilmedTableTemplate|FilmedChairTemplate|null;preset:AiImagePresetId},options:{sharp:unknown}):Promise<{width:number;height:number;bytes:Uint8Array;check:AiLandingCheck|null}>;
export function aiChairManifest(bytes:Uint8Array,input:{template:FilmedChairTemplate;width:number;height:number;tableId?:string|null;sourceSha256?:string|null}):MediaStandardV3;
export function createAiBackgroundApi(options:{
  authorize:(request:Request)=>Promise<{user:string;role:string;scope:unknown}|null>;
  config:{scope:unknown;apiBase:string;[key:string]:unknown};
  setup?:()=>{settings:AiImageConfiguration|null;problem:'missing_key'|'invalid_setting'|null};
  limiter?:AiImageDailyLimit;
  fetchImpl?:typeof fetch;
  imageLibrary?:()=>Promise<unknown>;
  templateFor?:(dealerId:string,composition:CompositionSettings|null,profileFor?:(dealerId:string)=>unknown)=>FilmedTableTemplate|null;
  chairTemplateFor?:(dealerId:string,composition:CompositionSettings|null,profileFor?:(dealerId:string)=>unknown)=>FilmedChairTemplate|null;
  readProject?:(()=>Promise<{dealers:readonly {id:string;filmedProfile?:unknown}[]}|null>)|null;
  enabled?:()=>boolean;
  log?:(event:{status:number|null;code:string|null})=>void;
}):{handle(request:Request):Promise<Response>};
export function handleAiBackgroundRequest(request:Request):Promise<Response>;
