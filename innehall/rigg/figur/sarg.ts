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

function sargfonster(antal:number,krav:(i:number)=>Par,fps:number,vilor:readonly number[]) {
  const radie=Math.max(1,Math.round(fps*.2));
  const fri=new Float64Array(antal).fill(1);
  for(const n of vilor){
    for(let i=Math.max(0,n-radie);i<=Math.min(antal-1,n+radie);i++){
      fri[i]=Math.min(fri[i]!,MathUtils.smoothstep(Math.abs(i-n),0,radie));
    }
  }
  return (n:number):Par=>{
    const mal:Par=[0,0];
    if(n===0||n===antal-1||!fri[n])return mal;
    for(let i=Math.max(0,n-radie+1);i<=Math.min(antal-1,n+radie-1);i++){
      const par=krav(i);
      const vikt=1-MathUtils.smoothstep(Math.abs(i-n),0,radie);
      for(const sida of [0,1] as const){
        const v=par[sida]*vikt;
        if(Math.abs(v)>Math.abs(mal[sida]))mal[sida]=v;
      }
    }
    return [mal[0]*fri[n],mal[1]*fri[n]];
  };
}

export function sargkurva(vinklar:readonly Par[],fps:number,vilor:readonly number[]=[]) {
  const vid=sargfonster(vinklar.length,i=>vinklar[i]!,fps,vilor);
  return vinklar.map((_,n)=>vid(n));
}

function naraKant(w:number[]){
  return w[1]!<.115 && Math.abs(w[2]!-LIVE.felt.edgeZ)<.11;
}

export function sargVidRuta(figur:Figure,bild:Bild,lyft:readonly number[],fps:number,stod:number,hand?:Handplan,vilor:readonly number[]=[]){
  const cache:Par[]=[];
  function mat(i:number):Par{
    if(!i||i===lyft.length-1)return [0,0];
    const {f,spar}=bild(i);
    const pass=[naraKant(f.R.w),naraKant(f.L.w)];
    if(!pass.some(Boolean))return [0,0];
    figur.pose({...poseOfFrame(f,spar.hip),...dealerlage(lyft,i,stod),handlage:hand?.(i)});
    const {sargRad}=figur.measure();
    return [pass[0]?sargRad[0]:0,pass[1]?sargRad[1]:0];
  }
  return sargfonster(lyft.length,i=>cache[i]??=mat(i),fps,vilor);
}

export function planeraSarg(...args:Parameters<typeof sargVidRuta>){
  const vid=sargVidRuta(...args);
  return args[2].map((_,n)=>vid(n));
}
