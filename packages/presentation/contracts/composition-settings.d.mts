import type {SceneDetail} from './scene-details.mjs';
export interface CompositionPlane {scale:number; x:number; y:number}
export interface CompositionTable {width:number; x:number; y:number}
export interface TablePoint {x:number; y:number}
export interface AnchorRect {x:number;y:number;width:number;height:number}
export type AnchorTarget='table'|'dealer'|'scene';
export interface TableAnchor {target:AnchorTarget;rect:AnchorRect}
/** Chip dx/dy are fractions of the composited 1080x1920 dealer plane; scales are 0.5-2. */
export interface BlackjackAutoScale {landing:boolean;cardSize:boolean;chips:boolean;adjust?:{cards?:{scale:number};chips?:{dx:number;dy:number;scale:number}}}
export interface BlackjackTableLayout {cardWidth:number; dealer:TablePoint; seats:Array<{card:TablePoint; bet:TablePoint}>; betMode?:'under-cards';anchors?:{cards?:TableAnchor;bets?:TableAnchor};autoScale?:BlackjackAutoScale;cardView?:'table'|'raised';fanSpread?:number}
export interface GameUiLayout {actions:TablePoint|null;chat:TablePoint&{width:number;height:number}}
/** A table graphic's rail contour: [x, y] fractions of the table image, x strictly increasing, 2-16 points. */
export type TableContour=Array<[number,number]>;
/** Seven seats in both layouts; a phone layout saved with three (boxes 2-4) is still read (blackjackLayoutSeats). */
export interface BlackjackTableGeometry {tableId:string; mobile:BlackjackTableLayout; desktop:BlackjackTableLayout; contour?:TableContour}
/** The dealer's contact row (waist at the table edge): y is a fraction of her 16:9 actor plane from the top, 0 < y < 1. */
export interface DealerSplit {y:number}
export interface CompositionSettings {
  mobile:{dealer:CompositionPlane; background:CompositionPlane; table:CompositionTable;gameUi?:GameUiLayout};
  desktop:{dealer:CompositionPlane; background:CompositionPlane; table:CompositionTable;gameUi?:GameUiLayout};
  tableFront:boolean;
  blackjackTables?:BlackjackTableGeometry[];
  dealerSplit?:DealerSplit;
  details?:SceneDetail[];
}
export const BLACKJACK_SEATS:7;
export const LEGACY_MOBILE_BOXES:readonly [2,3,4];
export const TABLE_CONTOUR_POINTS:Readonly<{min:number;max:number}>;
export function blackjackLayoutSeats(table:Pick<BlackjackTableGeometry,'mobile'|'desktop'>|null|undefined,layout:'mobile'|'desktop'):BlackjackTableLayout['seats'];
export function withBlackjackSeats<T extends Pick<BlackjackTableGeometry,'mobile'|'desktop'>|null|undefined>(table:T):T;
export function defaultBlackjackTableGeometry(tableId:string):BlackjackTableGeometry;
export function defaultBlackjackAutoScale():BlackjackAutoScale;
export function defaultCompositionSettings():CompositionSettings;
export function validateCompositionSettings(value:unknown,context?:{tableIds?:string[];assets?:Array<{id:string;role:string;game?:string}>}):CompositionSettings;
export function dealerLayering(settings:Pick<CompositionSettings,'dealerSplit'|'blackjackTables'>|null|undefined,tableId?:string|null):{layerMode:'split'|'full';splitY:number;tableContour?:TableContour};
export function retainBlackjackTableGeometry(settings:CompositionSettings|undefined,tableIds:string[]):void;
export function sceneForComposition(settings:CompositionSettings, layout:'mobile'|'desktop',
  show?:Partial<Record<'background'|'dealer'|'table'|'cards'|'foreground'|'overlay',boolean>>,
  key?:{enabled?:boolean; mode?:string; threshold?:number; softness?:number; despill?:number},
  options?:{tableId?:string|null}):Record<string,unknown>;
