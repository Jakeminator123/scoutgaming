import type {Catalog} from '../../client/admin/lib/connected-studio.mjs';
import type {RoomReleaseFailure,RoomReleasePreview,RoomReleaseReceipt} from '../../client/admin/lib/room-release.mjs';

export type DealerReleaseRoom = {roomId:string;roomName:string;operatorId:string;operatorName:string};
export type DealerReleaseSkipped = DealerReleaseRoom & {reason:string;href:string};
export type DealerReleaseRead = {ok:true;preview:RoomReleasePreview}|RoomReleaseFailure;
export type DealerReleaseRoomState = 'ready'|'blocked'|'unchanged'|'own'|'error';
export type DealerReleasePlanRoom = DealerReleaseRoom & {state:DealerReleaseRoomState;preview:RoomReleasePreview|null;error:string;
  failure:RoomReleaseFailure|null;key:string;own:string[];href:string};
export type DealerReleasePlanOperator = {operatorId:string;operatorName:string;packageRevision:number|null;targetRoomId:string|null;rooms:DealerReleasePlanRoom[]};
export type DealerReleasePlan = {operators:DealerReleasePlanOperator[];ready:number;publishable:number};
export type DealerReleaseFailure = {ok:false;scope:'all'|'operator'|'room';status:number;code?:string;error:string;failure:unknown;step?:'save';
  /** Set when the dialog was closed after the map's save: what the save did. */
  saved?:DealerDraftSaved;versionSaved?:boolean};
export type DealerReleaseLobby = {state:'none'|'current'|'created'|'failed';text:string};
/** Klippkartans svar på "spara för publicering": utkastet sparat (eller redan sparat) och lobbymedia klara. */
export type DealerDraftSaved = {ok:true;saved:boolean;revision:string;lobby:DealerReleaseLobby}|{ok:false;error:string;status:number;code?:string};
export type DealerReleaseStep = {step:'save'|'lobby'|'version'|'read';state:'running'|'done'|'failed'|'warning';text?:string;done?:number;total?:number};
/** Sidans kontroll (dealer-publish.tsx): läget och de anrop knappen använder. */
export type DealerDraftControl = {
  /** The dealer the map shows; the button only uses a control for its own dealer. */
  dealerId:string;dirty:boolean;revision:string;
  /** Anything unsaved in the map: the draft, an open form, a chosen video or the Lägg till klipp list (the header's chip). */
  unsaved:boolean;
  /** Varför Spara och publicera väntar (öppet formulär, pågående åtgärd, konflikt); tom när knappen kan användas. */
  blockedBy:string;
  /** Sparar utkastet (ett PUT, bara om det är osparat) och väntar ut lobbymedia. */
  saveForPublish(input:{signal?:AbortSignal;onStep?:(step:DealerReleaseStep)=>void}):Promise<DealerDraftSaved>;
  /** Spärrar kartan (ändringar och att lämna sidan) medan publiceringen pågår. */
  hold(busy:boolean):void;
  /** Läser senast sparade och lägger utkastet ovanpå (efter en konflikt). */
  compareRevision():Promise<void>;
};
export type DealerReleaseResult = {state:'publishing'|'reading'|'published'|'live'|'own'|'pending'|'failed'|'changed'|'stopped';text:string;
  receipt?:RoomReleaseReceipt;failure?:RoomReleaseFailure;href?:string};

export function dealerReleaseEligible(room:Catalog['administration']['rooms'][number]|null|undefined):boolean;
export function dealerReleaseRooms(catalog:Catalog|null|undefined,dealerId:string):{eligible:DealerReleaseRoom[];skipped:DealerReleaseSkipped[]};
export function dealerReleaseUnknownOutcome(failure:{status?:number}|null|undefined):boolean;
export function dealerReleaseFailureScope(failure:{status?:number;code?:string;step?:string}|null|undefined,phase?:'read'|'publish'):'all'|'operator'|'room';
export function dealerReleaseKey(preview:RoomReleasePreview|null|undefined):string;
export function dealerReleaseRoomState(read:DealerReleaseRead|null|undefined):DealerReleaseRoomState;
export function planDealerRelease(reads:{room:DealerReleaseRoom;read:DealerReleaseRead}[]):DealerReleasePlan;
/** The Miljö tab's unsaved version (dealer-studio-v3.tsx). */
export type DealerVersionDraft = {dirty:boolean;valid:boolean;reason:string;save:()=>Promise<{ok:true;sequence:number}|{ok:false;error:string}>};
export function prepareDealerRelease(input:{control:DealerDraftControl|null;version?:DealerVersionDraft|null;rooms:DealerReleaseRoom[];
  read?:(input:{operatorId:string;roomId:string;signal?:AbortSignal;fetchImpl?:typeof fetch})=>Promise<DealerReleaseRead>;fetchImpl?:typeof fetch;
  onStep?:(step:DealerReleaseStep)=>void;signal?:AbortSignal}):Promise<{ok:true;saved:Extract<DealerDraftSaved,{ok:true}>;versionSaved?:boolean;plan:DealerReleasePlan;stopped?:string}|DealerReleaseFailure>;
export function runDealerRelease(input:{plan:DealerReleasePlan;
  read?:(input:{operatorId:string;roomId:string;signal?:AbortSignal;fetchImpl?:typeof fetch})=>Promise<DealerReleaseRead>;
  publish?:(input:{preview:RoomReleasePreview;fetchImpl?:typeof fetch})=>Promise<{ok:true;receipt:RoomReleaseReceipt}|RoomReleaseFailure>;fetchImpl?:typeof fetch;
  onStep?:(step:{roomId:string}&DealerReleaseResult)=>void;signal?:AbortSignal}):Promise<{ok:boolean;results:Record<string,DealerReleaseResult>;published?:number;error?:string}>;
export function dealerPublishState(input?:{eligible?:number;reads?:{room:DealerReleaseRoom;read:DealerReleaseRead}[]|null;lobby?:boolean;blockedBy?:string}):{enabled:boolean;reason:string};
