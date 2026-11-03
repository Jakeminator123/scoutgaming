import type {BackgroundExperience} from '../contracts/background-experience.mjs';
import type {LayerAsset} from '../contracts/studio-model.mjs';
export type BackgroundExperienceMedia=Omit<LayerAsset,'pathname'|'schemaVersion'>&{src:string};
export type BackgroundCanvasAsset={el:HTMLImageElement|HTMLVideoElement|(HTMLCanvasElement&{src?:string});width:number;height:number;kind?:string};
export type BackgroundExperiencePlayer={canvas:HTMLCanvasElement;backgroundId:string;setRunning:(active:boolean)=>void;
  setAudioEnabled:(active:boolean)=>void;setMuted:(muted:boolean)=>void;trigger:(id:string)=>boolean;seek:(value:number)=>void;
  toggleTimeline:()=>void;reset:()=>void;snapshot:()=>{elapsed:number;position:number;active:boolean;timelinePlaying:boolean;effects:Record<string,{on:boolean;untilMs?:number;sequence?:number}>;audioEnabled:boolean;muted:boolean};
  paint:(base:BackgroundCanvasAsset,time?:number,options?:{active?:boolean;reducedMotion?:boolean})=>BackgroundCanvasAsset;close:()=>void};
export function createBackgroundExperience(document:Document,value:BackgroundExperience,assets:BackgroundExperienceMedia[],options?:{now?:()=>number;random?:()=>number;onError?:(message:string)=>void}):BackgroundExperiencePlayer;
