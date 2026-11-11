import type {BackgroundPan} from '../contracts/background-pan.mjs';
export type BackgroundLook={lookX:number;lookY:number};
export const PAN_DRAG_THRESHOLD_PX:number;
export const PAN_KEY_STEP:number;
export const PAN_CONTROLS:string;
export function dragLook(start:BackgroundLook,delta:{x:number;y:number},travel:{x:number;y:number}):BackgroundLook;
/** host: the scene in the game, the background's SVG group in the video studio. */
export type BackgroundPanControl={view():BackgroundLook;moving():boolean;keyboard(target:HTMLElement|SVGElement|null):void;reset():void;close():void};
/** travelPixels: client px at a full look; lookAround (optional) is what a 16:9 picture would move sideways, for a panorama's slower spring. */
export function createBackgroundPan(host:HTMLElement|SVGElement,pan:BackgroundPan,options:{travelPixels:()=>{x:number;y:number;lookAround?:number};active?:()=>boolean;mouseLook?:boolean;
  reducedMotion?:()=>boolean;now?:()=>number;requestFrame?:(callback:()=>void)=>unknown;cancelFrame?:(id:unknown)=>void;
  setTimer?:(callback:()=>void,ms:number)=>unknown;clearTimer?:(id:unknown)=>void;onChange?:(look:BackgroundLook)=>void}):BackgroundPanControl;
