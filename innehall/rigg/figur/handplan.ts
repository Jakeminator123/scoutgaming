// Vilken handpose som gäller i en ruta, och hur mycket den får flytta fingrarna.
// Speglad ur games (rorelser/rigg/handplan.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {MathUtils,Vector3} from "three";
import {handankare,type Handankare,type Handsida} from './handankare.ts';
import {LIVE,liveShoeCard} from './bordet.ts';
import {ankarmal,riktpunkterMm,type Axlar} from './handmatt.ts';

type Punkt={namn:string;ruta:number};
type Kort={c:number[];n:number[];l:number[];stack?:number};
type Bild={card?:Kort|null;L:{p:number[][]};R:{p:number[][]}};
type Ram={origo:Vector3;axlar:Axlar};
export type Handlage={namn:string;vikt:number;profil:Handankare;ram:Ram};
export type Handplan=(n:number)=>Handlage|undefined;
const matris:Readonly<Record<string,Handankare>>=handankare.mal;

export function handpunkterIPlan(delar:readonly {ankare:readonly Punkt[]}[]){
  const allt=delar.flatMap(d=>d.ankare).filter(p=>Object.hasOwn(matris,p.namn));
  const rutor=new Map(allt.map(p=>[p.ruta,{namn:p.namn,ruta:p.ruta}]));
  return [...rutor.values()].sort((a,b)=>a.ruta-b.ruta);
}

function referens(typ:Handankare["ram"],kort?:Kort|null):Ram|undefined{
  if(typ==="filt")return {origo:new Vector3(...LIVE.felt.centre),
    axlar:[new Vector3(1,0,0),new Vector3(0,0,1),new Vector3(0,1,0)]};
  if(typ==="sko"){
    const s=liveShoeCard();
    return {origo:new Vector3(...s.centre),axlar:[new Vector3(...s.short),new Vector3(...s.long),new Vector3(...s.out)]};
  }
  if(!kort||kort.stack)return;
  const n=new Vector3(...kort.n).normalize();
  const l=new Vector3(...kort.l).projectOnPlane(n).normalize();
  if(!(n.lengthSq()>.99&&l.lengthSq()>.99))return;
  return {origo:new Vector3(...kort.c),axlar:[n.clone().cross(l),l,n]};
}

export function handplan(punkter:readonly Punkt[],fps:number,bild:(n:number)=>Bild,
  profiler:Readonly<Record<string,Handankare>>=matris):Handplan{
  if(!Number.isFinite(fps)||fps<=0)throw Error("Fel bildtakt för handankare.");
  const unika=new Map<number,string>();
  for(const {namn,ruta} of punkter){
    const forra=unika.get(ruta);
    if(forra&&forra!==namn&&(Object.hasOwn(profiler,namn)||Object.hasOwn(profiler,forra)))
      throw Error("Motstridiga handankare i ruta "+ruta);
    unika.set(ruta,namn);
  }
  const tid=[...unika.keys()].sort((a,b)=>a-b);
  const radie=handankare.toningSekunder*fps;
  const mal=tid.flatMap((ruta,i)=>{
    const namn=unika.get(ruta)!;
    if(!Object.hasOwn(profiler,namn))return [];
    const profil=profiler[namn]!;
    if(profil.ram==="sko")return [];
    const ram=referens(profil.ram,profil.ram==="kort"?bild(ruta).card:undefined);
    if(!ram)return [];
    return [{namn,ruta,profil,ram,
      fore:Math.min(radie,(ruta-(tid[i-1]??-Infinity))/2),
      efter:Math.min(radie,((tid[i+1]??Infinity)-ruta)/2)}];
  });
  return n=>{
    const m=mal.find(a=>n>a.ruta-a.fore&&n<a.ruta+a.efter);
    if(!m)return;
    const vikt=1-MathUtils.smoothstep(Math.abs(n-m.ruta),0,n<m.ruta?m.fore:m.efter);
    return {namn:m.namn,profil:m.profil,ram:m.ram,vikt};
  };
}

export function fingerlage(p:Vector3[],sida:Handsida,lage?:Handlage){
  const mal=lage?.profil.justeringMm[sida];
  return lage&&mal?ankarmal(p,lage.vikt,mal,lage.ram.axlar):p;
}

export function handrapport(punkt:Punkt,f:Bild){
  if(!Object.hasOwn(matris,punkt.namn))return;
  const profil=matris[punkt.namn];
  const ram=referens(profil!.ram,f.card);
  if(!ram)throw Error("Saknar kortets koordinater för "+punkt.namn);
  const hand=(sida:Handsida)=>{
    const mal=profil!.justeringMm[sida];
    if(!mal)return;
    const pos=sida==="Right"?f.R.p:f.L.p;
    return riktpunkterMm(pos,mal,ram.axlar,ram.origo);
  };
  return {namn:punkt.namn,ruta:punkt.ruta,ram:profil!.ram,Left:hand("Left"),Right:hand("Right")};
}
