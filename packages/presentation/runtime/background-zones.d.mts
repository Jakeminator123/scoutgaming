import type {BackgroundZone} from './background-experience.mjs';
export type BackgroundZoneButtons={update(visible:boolean,place?:(fractions:BackgroundZone['rect'])=>[number,number,number,number]|null):void;close():void};
export function mountBackgroundZones(document:Document,host:HTMLElement,player:{zones():BackgroundZone[];trigger(id:string):boolean},
  options?:{onTrigger?:(effectId:string)=>void;uncovered?:(clientX:number,clientY:number)=>boolean}):BackgroundZoneButtons;
