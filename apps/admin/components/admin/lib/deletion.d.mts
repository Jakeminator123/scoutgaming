export type DeletionKind='dealer'|'material'|'composition'|'operator'|'room'|'clip'|'dealer-material'|'dealer-profile';
export type DeletionTarget=
  |{dealerId:string;expectedRevision:string;active:boolean}
  |{id:string;pathname:string;sha256:string;size:number;expectedRevision:string}
  |{id:string;sha256:string;expectedRevision:string}
  |{id:string;operatorId?:string}
  |{dealerId:string;materialId:string}
  |{dealerId:string};
export type DeletionChoice={replacementDealerId?:string|null;useStandard?:boolean};
export type DeletionItem={id:string;name?:string};
export type DeletionRequirement={code:string;items:DeletionItem[];replacementsUnavailable?:string;text?:string};
export type DeletionRoom={id:string;name:string;operatorId?:string|null;state?:string|null;published?:boolean};
export type DeletionAffects={
  rooms?:DeletionRoom[];operators?:{id:string;name:string;deleted?:boolean}[];versions?:{operatorId:string;packageRevision:number|null}[];
  compositions?:{id:string;name:string}[];clips?:number;lines?:{id:string;name:string}[];families?:{id:string;name:string}[];
  publishedVersions?:number;players?:number;apiKeys?:{id:string;name:string}[];materials?:number;coverage?:'complete'|'incomplete';
  archive?:{dealerId:string;dealerName?:string;revision?:number|null;versionId:string|null;materialId?:string;name:string;action:'remove'|'strip'|'blocked';text?:string}[];
  republish?:{operatorId:string;name?:string;packageRevision:number}[];settings?:{id:string;name:string;operatorId:string;paused:boolean}[];
  lobby?:{id:string;name:string}[];lobbyMedia?:{id:string;name:string}[];saved?:{materials:number;versions:number};
};
export type DeletionCheck={
  kind?:DeletionKind;id:string;name?:string;allowed:boolean;requires:DeletionRequirement[];affects?:DeletionAffects|null;
  keeps:string[];cleanupPending?:boolean;token?:string|null;planHash?:string;expectedRevision?:string;replacementAvailable?:boolean;
  replacements?:{id:string;label:string;compatible:boolean;blockers:string[]}[];
  replacement?:{rooms:DeletionRoom[];retainedWindows:number};
};
export type DeletionReceipt=Record<string,unknown>&{cleanupPending?:boolean};
export type DeletionSection={label:string;items:string[];note:string};
export type DeletionView={
  name:string;summary:string;sections:DeletionSection[];
  requires:{code:string;text:string;items:string[];replaceable:boolean;unavailable:string}[];
  keeps:string[];keepsText:string;cleanupPending:boolean;cleanupText:string;coverage:string;ready:boolean;
  replacement:null|{kind:'dealer';chosen:string;options:{id:string;label:string;compatible:boolean;reason:string}[]}
    |{kind:'standard';chosen:boolean;available:boolean;retainedWindows:number|null};
};
export const REPLACEABLE_REQUIREMENTS:Readonly<Partial<Record<DeletionKind,string>>>;
export function deletionCheckRequest(kind:DeletionKind,target:DeletionTarget,choice?:DeletionChoice):{path:string;body:Record<string,unknown>};
export function deletionApplyRequest(kind:DeletionKind,target:DeletionTarget,check:DeletionCheck,choice?:DeletionChoice):{path:string;body:Record<string,unknown>};
export function deletionToken(kind:DeletionKind,check:DeletionCheck|null|undefined):string|null;
export function validDeletionCheck(kind:DeletionKind,target:DeletionTarget,value:unknown,choice?:DeletionChoice):value is DeletionCheck;
export function validDeletionReceipt(kind:DeletionKind,target:DeletionTarget,value:unknown,choice?:DeletionChoice):value is DeletionReceipt;
export function deletionMessage(code:unknown,status?:number):string;
export function requirementText(code:string):string;
export function deletionNotice(name:string,receipt?:DeletionReceipt|null,check?:DeletionCheck|null):string;
export function deletionView(kind:DeletionKind,check:DeletionCheck|null,options?:{choice?:DeletionChoice;target?:DeletionTarget|Record<string,unknown>}):DeletionView;
export function createDeletionClient(options?:{fetchImpl?:typeof fetch;currentRevision?:()=>Promise<string>}):{
  check(kind:DeletionKind,target:DeletionTarget,choice?:DeletionChoice):Promise<DeletionCheck>;
  remove(kind:DeletionKind,target:DeletionTarget,check:DeletionCheck,choice?:DeletionChoice):Promise<DeletionReceipt>;
};
