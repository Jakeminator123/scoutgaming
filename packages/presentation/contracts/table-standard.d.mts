import type {BlackjackTableGeometry,BlackjackTableLayout,CompositionSettings,TableContour} from './composition-settings.mjs';
import type {TablePlacementV3} from './media-standard-v3.mjs';
import type {StudioLane, StudioProject} from './studio-model.mjs';

export type TableStandardStatus='table-missing'|'placement-missing'|'ready';
/** The dealer's Standardbord: the film bank's standard table graphic and, when uploaded and measured, its placement. */
export type TableStandard={filmBank:string;filmBankLabel:string;table:{sha256:string;label:string};status:TableStandardStatus;
  tableId?:string;placement?:TablePlacementV3;detail?:string;contour?:TableContour};
export type ReadyTableStandard=TableStandard&{status:'ready';tableId:string;placement:TablePlacementV3};
export type TableStandardReason='lane-missing'|'invalid'|'dealer-not-allowed'|'no-standard'|'table-missing'|'placement-missing'|'other-table'|'has-default'|'proposal'|'own-placement';
/** The bank's one standard table (bord A); tableId, the table in view, is accepted and does not choose another. */
export function tableStandardFor(options:{dealerId:string;
project:Pick<StudioProject,'dealers'|'layerAssets'>;manifests?:unknown[];tableId?:string|null}):TableStandard|null;
/** The Standardbord of a film bank (a /snabb chain before its dealer exists); manifests from any dealer, placements per bank. */
export function tableStandardForBank(options:{filmBank:string|null;project:Pick<StudioProject,'layerAssets'>;manifests?:unknown[]}):TableStandard|null;
/** One table graphic's own placement for a bank, from a manifest of its bytes; sameMeasures: the standard's frame, contour and placement. */
export type TablePlacementForTable=Omit<TableStandard,'table'>&{table:{sha256:string|null;label:string|null};sameMeasures:boolean};
export function tablePlacementForTable(options:{filmBank:string|null;project:Pick<StudioProject,'layerAssets'>;manifests?:unknown[];tableId:string|null|undefined;bankStandard?:TableStandard|null}):TablePlacementForTable|null;
/** The one rule for the standard's measures: the table's own ready placement with sameMeasures, on the standard's frame. */
export function followsStandardMeasures(placement:unknown,tableId:string|null|undefined,assets?:readonly unknown[]):boolean;
export function applyTableStandard(composition:CompositionSettings|null|undefined,standard:{tableId:string;placement:TablePlacementV3;contour?:TableContour},options?:{dealerSplit?:boolean}):CompositionSettings;
export function usesTableStandard(composition:CompositionSettings|null|undefined,standard:TableStandard|null|undefined):boolean;
export function laneHasOwnPlacement(lane:Pick<StudioLane,'composition'>|null|undefined):boolean;
export function laneWithTableStandard(options:{project:StudioProject;compositionId:string;dealerId:string;standard:TableStandard|null;mode?:'prefill'|'reset';tableId?:string|null}):
  {lane:StudioLane|null;changed:boolean;reason:TableStandardReason|null};
/** behind: the detail stands behind the dealer (scene-details.mjs). */
export type DetailPlace={x:number;y:number;width:number;behind?:true};
export const TABLE_STANDARD:Readonly<{seats:7;legacyMobileBoxes:readonly [2,3,4];contactRow:number;spread:number;
  rail:Readonly<{row:number;rows:number;y:number}>;table:Readonly<{width:number;height:number}>;contour:ReadonlyArray<readonly [number,number]>;
  shoe:Readonly<DetailPlace>}>;
export function tableContourFor(asset:{width?:number;height?:number}|null|undefined):TableContour|null;
export function standardDetails(bankId:string):Readonly<Record<string,Readonly<DetailPlace>>>;
export function blackjackLayoutSeats(table:Pick<BlackjackTableGeometry,'mobile'|'desktop'>|null|undefined,layout:'mobile'|'desktop'):BlackjackTableLayout['seats'];
