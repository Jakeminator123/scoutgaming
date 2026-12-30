// Planerar armens väg över sargen i förväg.
// Speglad ur games (rorelser/rigg/sarg.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {MathUtils} from "three";
import {LIVE} from './bordet.ts';
import {dealerlage} from './armbagslyft.ts';
import {poseOfFrame,type Figure} from './figure-model.ts';
import type {Spar} from './spar.ts';
import type {Handplan} from './handplan.ts';

type Par=[number,number];
type Bild=(n:number)=>{f:Spar["frames"][number];spar:Spar};

export function sargkurva(vinklar:readonly Par[],fps:number) {
  const radie=Math.max(1,Math.round(fps*.2));
  const mal:Par[]=vinklar.map(()=>[0,0]);
  for(const [i,par] of vinklar.entries()){
    for(const sida of [0,1] as const){
      const krav=par[sida];
      if(!krav)continue;
      for(let j=Math.max(1,i-radie);j<Math.min(mal.length-1,i+radie+1);j++){
        const v=krav*(1-MathUtils.smoothstep(Math.abs(i-j),0,radie));
        if(Math.abs(v)>Math.abs(mal[j]![sida]))mal[j]![sida]=v;
      }
    }
  }
  return mal;
}

function passerar(w:number[],fore:number[],fps:number){
  return w[1]!<.10 && Math.abs(w[2]!-LIVE.felt.edgeZ)<.06 &&
    Math.hypot(w[0]!-fore[0]!,w[1]!-fore[1]!,w[2]!-fore[2]!)*fps>.20;
}

export function planeraSarg(figur:Figure,bild:Bild,lyft:readonly number[],fps:number,stod:number,hand?:Handplan){
  const vinklar:Par[]=lyft.map(()=>[0,0]);
  for(let i=1;i<lyft.length-1;i++){
    const {f,spar}=bild(i),fore=bild(i-1).f;
    const pass=[passerar(f.R.w,fore.R.w,fps),passerar(f.L.w,fore.L.w,fps)];
    if(!pass.some(Boolean))continue;
    figur.pose({...poseOfFrame(f,spar.hip),...dealerlage(lyft,i,stod),handlage:hand?.(i)});
    const {sargRad}=figur.measure();
    for(const sida of [0,1] as const){
      if(pass[sida]&&Math.abs(sargRad[sida])>MathUtils.degToRad(6))vinklar[i]![sida]=sargRad[sida];
    }
  }
  return sargkurva(vinklar,fps);
}
