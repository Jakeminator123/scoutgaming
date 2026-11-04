import type {DealerSourceFit} from './dealer-source-fit.mjs';
export type ClipFitState='not-applicable'|'missing'|'stale'|'deviating'|'ok';
export interface ClipFitDeviation {scale:number;shiftPx:number;segments:{from:number;to:number|null;s:number;tx:number;ty:number;shiftPx:number;dx:number;dy:number;presented:boolean}[]}
export interface ClipFitDescription {state:ClipFitState;verified:boolean;summary:string;warning?:string;advice?:string;deviation?:ClipFitDeviation}
export const CLIP_FIT_DEVIATION:Readonly<{scale:number;shiftPx:number}>;
export const CLIP_FIT_STATES:readonly ClipFitState[];
export function clipFitEligible(metadata:unknown):boolean;
export function clipFitDeviation(fit:DealerSourceFit):ClipFitDeviation;
export function describeClipFit(video:{classification?:unknown;mediaTiming?:unknown}|null|undefined,options?:{isBase?:boolean}):ClipFitDescription;
export function clipsNeedingFit<T extends {classification?:unknown}>(videos:T[]|null|undefined,dealerId:string):T[];
