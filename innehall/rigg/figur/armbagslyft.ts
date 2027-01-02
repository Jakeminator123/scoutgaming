// Lyfter vänster armbåge vid skon, och räknar ut fotstödet.
// Speglad ur games (rorelser/rigg/armbagslyft.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {BORDSKALIBRERING_CM, REFERENSHOJD_CM} from './hojd.ts';
import {MathUtils,Vector3} from "three";
import {LIVE} from './bordet.ts';
import {tillSkon} from './handmatt.ts';
import {fingertoppar} from './hand.ts';

export const dealerstandard = {
  revision: 3, anpassning: "individuell", roll: "staende-dealer",
  lyftCm: 4, kontaktMm: 20, mjukTid: 7/30,
} as const;

export const midjeniva = LIVE.rail.above - .044;
export function fotstod(cm:number|null) {
  const hojd=cm??REFERENSHOJD_CM;
  const stod=100*(LIVE.floor.feltOverFloor+midjeniva)-.585*hojd;
  return Math.round(MathUtils.clamp(Math.min(stod,BORDSKALIBRERING_CM-hojd),0,25)*10)/10;
}

export function hojArmbage(riktning:Vector3,axel:Vector3,radie:number,cm:number) {
  if(!(cm>0) || radie<1e-6) return;
  const tangentY=axel.z*riktning.x-axel.x*riktning.z;
  const spann=Math.hypot(riktning.y,tangentY);
  if(spann<1e-6) return;
  const start=Math.acos(MathUtils.clamp(riktning.y/spann,-1,1));
  const slut=Math.acos(MathUtils.clamp((riktning.y+cm/(100*radie))/spann,-1,1));
  riktning.applyAxisAngle(axel,(tangentY<0?-1:1)*(start-slut));
}

export function vidSkon(p:number[][]) {
  return fingertoppar.some(i=>tillSkon(new Vector3().fromArray(p[i]!))<=dealerstandard.kontaktMm/1000);
}

export function lyftkurva(frames:readonly {L:{p:number[][]}}[],fps:number) {
  if(!(fps>0) || !Number.isFinite(fps)) throw Error("Fel bildtakt för armbågslyft.");
  const radie=Math.max(1,Math.round(fps*dealerstandard.mjukTid));
  const lyft=frames.map(()=>0);
  frames.forEach((f,n)=>{
    if(!vidSkon(f.L.p))return;
    for(let i=Math.max(0,n-radie);i<=Math.min(lyft.length-1,n+radie);i++) {
      const t=Math.abs(i-n)/radie;
      lyft[i]=Math.max(lyft[i]!,dealerstandard.lyftCm*(1-t*t*(3-2*t)));
    }
  });
  return lyft;
}

export function dealerlage(kurva:readonly number[],ruta:number,plattformCm:number) {
  if(!Number.isFinite(ruta)||ruta<0||ruta>kurva.length-1) throw Error("Utanför rörelsespåret.");
  const i=Math.floor(ruta);
  const vansterLyftCm=MathUtils.lerp(kurva[i]!,kurva[Math.ceil(ruta)]!,ruta-i);
  const {anpassning,roll}=dealerstandard;
  return {anpassning,roll,plattformCm,vansterLyftCm};
}
