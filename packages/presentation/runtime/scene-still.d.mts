import type {CompositionSettings} from '../contracts/composition-settings.mjs';
import type {BackgroundPan} from '../contracts/background-pan.mjs';
export type StillRect = [number, number, number, number];
/** rows: a band of the dealer's actor plane, [from, to) as fractions of its height from the top (dealerSplit); absent is the
 * whole plane. kind: a detail's kind (composition.details). rail: a detail behind the dealer is drawn only below this
 * polyline (still px, left to right, reaching both sides of its rect); absent is the whole detail. */
export type StillLayer = {role:'background'|'table'|'dealer'|'detail'; rect:StillRect; rows?:[number, number]; kind?:string; rail?:[number, number][]};
export const SCENE_STILL_SIZE: Readonly<{width:1920;height:1080}>;
export function desktopSceneStill(input?:{composition?:CompositionSettings|null;background?:{width:number;height:number}|null;table?:{width:number;height:number}|null;dealer?:boolean;details?:Record<string,{width:number;height:number}>;tableId?:string|null;backgroundPan?:BackgroundPan|null}):{width:number;height:number;layers:StillLayer[]};
export function stillRectPercent(rect:StillRect, frame?:{width:number;height:number}):{left:number;top:number;width:number;height:number};
