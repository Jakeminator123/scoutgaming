import type {BlackjackTableLayout,CompositionPlane,CompositionTable,DealerSplit} from './composition-settings.mjs';
export const MEDIA_STANDARD_V3:Readonly<{id:'scoutgaming-media-v3';revision:1}>;
export type TablePlacementMethod='uppmätt'|'förslag';
export const TABLE_PLACEMENT_METHODS:readonly TablePlacementMethod[];
export const MAX_TABLE_PLACEMENTS:number;
/** A table graphic's placement for one film bank, measured on the manifest's exact bytes. */
export type TablePlacementV3={filmBank:string;desktop:{table:CompositionTable;dealer:CompositionPlane};mobile:{table:CompositionTable;dealer:CompositionPlane};
  geometry:{desktop:BlackjackTableLayout;mobile:BlackjackTableLayout};measuredAt:string;method:TablePlacementMethod;dealerSplit?:DealerSplit;contactY?:number;note?:string};
export type MediaStandardV3={schemaVersion:1;standard:typeof MEDIA_STANDARD_V3;kind:'dealer-reference'|'dealer-video'|'background'|'table'|'chair';assetVersion:string;sha256:string;size:number;contentType:string;width:number;height:number;
  video?:{fps:number;frames:number;durationMs:number;hasAudio:boolean};binding:{sceneCanvas:{width:1920;height:1080};dealerVersion?:string;tableId?:string;calibrationId?:string;transform?:number[]};provenance?:{recipeId:string;recipeVersion:number;sourceSha256?:string};placements?:TablePlacementV3[]};
export type V3Check={id:string;status:'passed'|'failed'|'unverified';detail:string};
export type V3Report={status:V3Check['status'];checks:V3Check[]};
export function validateMediaStandardV3(value:unknown):MediaStandardV3;
export function checkMediaStandardV3(value:unknown,measured?:Partial<Omit<MediaStandardV3,'video'|'placements'>>&{video?:Partial<NonNullable<MediaStandardV3['video']>>},binding?:{dealerVersion?:string;tableId?:string;calibrationId?:string;requireSilent?:boolean;filmBank?:string;filmBankLabel?:string}):V3Report;
export function tablePlacementFor(manifest:MediaStandardV3|null|undefined,filmBank:string|null|undefined):TablePlacementV3|null;
