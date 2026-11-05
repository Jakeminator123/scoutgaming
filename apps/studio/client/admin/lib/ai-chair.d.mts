import type {MediaStandardV3} from '../../../../../packages/presentation/contracts/media-standard-v3.mjs';
import type {AiImagePresetId} from '../../../lib/ai-image-contract.mjs';
import type {StudioMaterialVersion} from '../../../lib/dealers/studio-material-versions.mjs';
import type {AiImageStatus} from './ai-background.mjs';

export const AI_CHAIR_LABEL_MAX:number;
export type AiChairProposal={id:string;dataUrl:string;width:number;height:number;manifest:MediaStandardV3};
export type AiChairOffer={model:string;renderer:string;reasoning:string|null;estimateUsd:number|null;totalUsd:number|null};
export function aiChairDealers<T extends {id:string}>(dealers:readonly T[]|null|undefined):T[];
export function aiChairTableId(value:unknown):string|null;
export function aiChairOffer(status:AiImageStatus|null|undefined,count:number):AiChairOffer|null;
export function requestAiChairs(input:{prompt:string;preset:AiImagePresetId;count:number;dealerId:string;tableId?:string|null},
  options?:{fetchImpl?:typeof fetch;signal?:AbortSignal}):Promise<{images:AiChairProposal[];remaining:number}>;
export function saveAiChair(proposal:AiChairProposal,input:{dealerId:string;expectedRevision:number|null;label:string;requestId:string},
  options?:{fetchImpl?:typeof fetch;signal?:AbortSignal}):Promise<{material:StudioMaterialVersion;revision:number}>;
