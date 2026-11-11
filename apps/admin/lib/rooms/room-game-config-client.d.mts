export type RoomGameConfig={language:'en'|'sv';limitPreset:'casual'|'prive'|'high'};
export type RoomGameContext={operatorId:string;roomId:string};
export type RoomGameReceipt={ok:true;operatorId:string;roomId:string;administrationRevision?:string;packageRevision:number;draft:null|{revision:string;gameConfig:RoomGameConfig};published:null|{configVersion:string;packageRevision:number;gameConfig:RoomGameConfig;betMs:20000;actionMs:15000};publication:{ready:boolean;reason?:string;materialReason?:string}};
export const ROOM_GAME_DEFAULTS:Readonly<RoomGameConfig>;
export function validRoomGameConfig(value:unknown):value is RoomGameConfig;
export class RoomGameConfigError extends Error{status:number;materialReason?:string;constructor(message:string,status?:number,extra?:{materialReason?:string});}
type Previous={packageRevision:number;draft:null|{revision:string;gameConfig:RoomGameConfig};published?:RoomGameReceipt['published'];publication?:RoomGameReceipt['publication']};
export function createRoomGameConfigClient(options?:{fetchImpl?:typeof fetch}):{
read(context:RoomGameContext,options?:{signal?:AbortSignal}):Promise<RoomGameReceipt>;
save(context:RoomGameContext,previous:RoomGameReceipt,fields:RoomGameConfig,options?:{signal?:AbortSignal}):Promise<RoomGameReceipt>;
publish(context:RoomGameContext,previous:RoomGameReceipt,options?:{signal?:AbortSignal}):Promise<RoomGameReceipt>;
};
export function createPartnerRoomSettingsClient(options:{apiBase?:string;operatorSlug:string;fetchImpl?:typeof fetch}):{
save(context:RoomGameContext,previous:Previous,fields:RoomGameConfig,options?:{signal?:AbortSignal}):Promise<RoomGameReceipt>;
publish(context:RoomGameContext,previous:RoomGameReceipt,options?:{signal?:AbortSignal}):Promise<RoomGameReceipt>;
};
