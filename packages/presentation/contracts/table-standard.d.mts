import type {CompositionSettings} from './composition-settings.mjs';
import type {TablePlacementV3} from './media-standard-v3.mjs';
import type {StudioLane, StudioProject} from './studio-model.mjs';

export type TableStandardStatus='table-missing'|'placement-missing'|'ready';
/** The dealer's Standardbord: the film bank's standard table graphic and, when uploaded and measured, its placement. */
export type TableStandard={filmBank:string;filmBankLabel:string;table:{sha256:string;label:string;alternative:boolean};status:TableStandardStatus;
  tableId?:string;placement?:TablePlacementV3;detail?:string};
export type ReadyTableStandard=TableStandard&{status:'ready';tableId:string;placement:TablePlacementV3};
export type TableStandardReason='lane-missing'|'invalid'|'dealer-not-allowed'|'no-standard'|'table-missing'|'placement-missing'|'other-table'|'alternative'|'has-default'|'proposal'|'own-placement';
export function tableStandardFor(options:{dealerId:string;project:Pick<StudioProject,'dealers'|'layerAssets'>;manifests?:unknown[];tableId?:string|null}):TableStandard|null;
export function applyTableStandard(composition:CompositionSettings|null|undefined,standard:{tableId:string;placement:TablePlacementV3},options?:{dealerSplit?:boolean}):CompositionSettings;
export function usesTableStandard(composition:CompositionSettings|null|undefined,standard:TableStandard|null|undefined):boolean;
export function laneHasOwnPlacement(lane:Pick<StudioLane,'composition'>|null|undefined):boolean;
export function laneWithTableStandard(options:{project:StudioProject;compositionId:string;dealerId:string;standard:TableStandard|null;mode?:'prefill'|'reset';tableId?:string|null;dealerSplit?:boolean}):
  {lane:StudioLane|null;changed:boolean;reason:TableStandardReason|null};
