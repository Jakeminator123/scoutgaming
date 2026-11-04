export type FilmedChairTemplate={
  readonly dealerId:string;readonly profileId:string;
  readonly canvas:{width:number;height:number};
  readonly plane:{offset:{x:number;y:number};scale:number};
  // Canvas pixel -> 1920 x 1080 scene, SVG matrix order [a,b,c,d,e,f].
  readonly transform:[number,number,number,number,number,number];
  readonly card:{width:number;height:number};
  readonly chair:{centre:number;top:number;bottom:number;half:number;bottomHalf:number;radius:number;frame:number;tableBack:number};
};
export type FilmedChairLook={frame:string;upholstery:[string,string];highlight:string};
export const CHAIR_SCENE_CANVAS: {readonly width:1920;readonly height:1080};
export function filmedChairTemplate(dealerId:string,options?:{profileFor?:(dealerId:string)=>unknown;composition?:unknown}):FilmedChairTemplate|null;
export function filmedChairRequestSize(template:FilmedChairTemplate):{width:number;height:number};
export function filmedChairBinding(template:FilmedChairTemplate,options:{width:number;height:number;tableId?:string|null}):{
  sceneCanvas:{width:1920;height:1080};calibrationId:string;tableId?:string;transform:[number,number,number,number,number,number]};
export function filmedChairSvg(template:FilmedChairTemplate,part:'reference'|'mask',options?:{look?:Partial<FilmedChairLook>}):string;
