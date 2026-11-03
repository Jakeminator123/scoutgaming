import type {LayerAsset} from '../../../../packages/presentation/contracts/studio-model.mjs';
import type {MediaStandardV3,V3Report} from '../../../../packages/presentation/contracts/media-standard-v3.mjs';
export type StudioFraming={fit:'contain'|'cover';zoom:number;x:number;y:number};
export type StudioSource={kind:'image';pathname:string;sha256:string;size:number;contentType:string;width:number;height:number}|{kind:'video';id:string;pathname:string;sha256:string;size:number;contentType:string;revision:string};
export type DealerStudioVersion={id:string;standardVersion:3;sequence:number;title:string;description:string;createdAt:number;requestHash:string;source:StudioSource|null;framing:StudioFraming;background:LayerAsset|null;table:LayerAsset|null;manifests:Partial<Record<'source'|'background'|'table',MediaStandardV3>>};
export function studioText(value:unknown,max:number,required?:boolean):string;
export function validateStudioFraming(value?:Partial<StudioFraming>):StudioFraming;
export function validateStudioVersions(value?:unknown):DealerStudioVersion[];
export function studioVersionCompatibility(value:DealerStudioVersion):Record<'source'|'background'|'table',V3Report>;
