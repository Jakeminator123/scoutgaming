import type {VideoEntry,VideoInventory} from './connected-studio.mjs';
import type {StudioProject} from '../../../../../packages/presentation/contracts/studio-model.mjs';
import type {DealerSourceFit} from '../../../../../packages/presentation/contracts/dealer-source-fit.mjs';
import type {ClipFitDescription} from '../../../../../packages/presentation/contracts/clip-fit-status.mjs';
export type FitOptions={fetchImpl?:typeof fetch;signal?:AbortSignal;baseId?:string|null;onTiming?:(video:VideoEntry)=>void};
export type FitResult={video:VideoEntry;inventory:VideoInventory|null;measurement:unknown;description:ClipFitDescription};
export function fitMeasurable(video:VideoEntry|undefined|null):boolean;
export function dealerBase(project:StudioProject|null|undefined,inventory:VideoInventory|null|undefined,dealerId:string):{baseId:string|null;baseFit:DealerSourceFit|null};
export function describeFit(video:VideoEntry|undefined|null,options?:{baseId?:string|null}):ClipFitDescription;
export function clipsToFit(inventory:VideoInventory|null|undefined,dealerId:string):VideoEntry[];
export function clipsToRefit(inventory:VideoInventory|null|undefined,dealerId:string):VideoEntry[];
export function fitErrorMessage(status:number,code?:unknown):string;
export class FitError extends Error{status:number;video:VideoEntry|null;constructor(message:string,status?:number,video?:VideoEntry|null);}
export function measureClipFit(video:VideoEntry,options?:FitOptions):Promise<FitResult>;
export function measureClipsFit(videos:VideoEntry[],options?:Omit<FitOptions,'onTiming'>&{onProgress?:(progress:{done:number;total:number;failed:number})=>void}):Promise<{measured:FitResult[];failed:{id:string;label:string;message:string}[];timed:VideoEntry[];inventory:VideoInventory|null}>;
