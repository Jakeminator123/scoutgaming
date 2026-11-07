import type {MediaStandardV3} from '../../../../packages/presentation/contracts/media-standard-v3.mjs';
export type StudioMaterialRole='background'|'table'|'chair';
export type StudioMaterialVersion={kind:'studio-material';id:string;role:StudioMaterialRole;label:string;pathname:string;sha256:string;size:number;contentType:string;width:number;height:number;createdAt:number;requestHash:string;manifest:MediaStandardV3|null};
export const STUDIO_MATERIAL_ROLES:readonly StudioMaterialRole[];
export function validateStudioMaterial(value:unknown):StudioMaterialVersion;
export function validateStudioMaterials(value?:unknown):StudioMaterialVersion[];
