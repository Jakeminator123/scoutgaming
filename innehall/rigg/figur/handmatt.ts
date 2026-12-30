// Handens avstånd till kortet i skons mynning, och hur fingrarna styrs dit.
// Speglad ur games (rorelser/rigg/handmatt.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {MathUtils, Vector3, type SkinnedMesh} from "three";
import {hand,handpunkter,fingertoppar,fingerkedjor} from './hand.ts';
import {CARD} from './bordet.ts';
import {liveShoeCard} from './bordet.ts';
import {skogrepp} from './skogrepp.ts';
import type {Fingerjustering} from './handankare.ts';

const kort=liveShoeCard(), c=new Vector3(...kort.centre);
const ut=new Vector3(...kort.out), x=new Vector3(...kort.short), z=new Vector3(...kort.long);
const styrytor=["Middle","Ring"].map(n=>fingertoppar[hand.fingrar.indexOf(n)]);
const ytterled=hand.styrleder.at(-1)!;
const nasta={c:kort.centre,l:kort.long,n:kort.out.map(v=>-v)};

type Finger=keyof typeof skogrepp.justeringMm;
export type Axlar=readonly [Vector3,Vector3,Vector3];
const skoaxlar:Axlar=[x,z,ut];
const styrda=(Object.keys(skogrepp.justeringMm) as Finger[]).map(namn=>({
  namn,kedja:fingerkedjor[hand.fingrar.indexOf(namn)],
}));

export function ankarmal(punkter:Vector3[],stod:number,mal:Fingerjustering=skogrepp.justeringMm,axlar:Axlar=skoaxlar) {
  if(!(stod>0)||punkter.length!==handpunkter)return punkter;
  let svar=punkter;
  for(const {namn,kedja} of styrda){
    const [kort,lang,djup]=mal[namn];
    if(!kort&&!lang&&!djup)continue;
    if(svar===punkter)svar=punkter.slice();
    const d=axlar[0].clone().multiplyScalar(kort).addScaledVector(axlar[1],lang).addScaledVector(axlar[2],djup);
    for(let i=1;i<kedja!.length;i++){
      const j=kedja![i];
      svar[j!]=punkter[j!]!.clone().addScaledVector(d,stod*i/((kedja!.length-1)*1000));
    }
  }
  return svar;
}

export function riktpunkterMm(punkter:number[][],justering:Fingerjustering,axlar:Axlar,origo:Vector3){
  const mal=ankarmal(punkter.map(p=>new Vector3(...p)),1,justering,axlar);
  return Object.fromEntries(styrda.map(({namn,kedja})=>{
    const d=mal[kedja!.at(-1)!]!.clone().sub(origo);
    return [namn,axlar.map(axel=>Math.round(d.dot(axel)*1e5)/100)];
  }));
}

export function ankarmalMm(punkter:number[][]){
  return riktpunkterMm(punkter,skogrepp.justeringMm,skoaxlar,c);
}

export function vansterkort<K extends {c:number[]; stack?:number}>(aktivt:K,punkter:number[][]){
  if(aktivt.stack||punkter.length!==handpunkter)return aktivt;
  const avstand=(mitt:Vector3)=>Math.min(...fingertoppar.slice(0,2).map(i=>
    mitt.distanceTo(new Vector3(...punkter[i]!))));
  const byte=skogrepp.kortbyteMm;
  return avstand(c)<byte.tillSkon/1000 && avstand(new Vector3(...aktivt.c))>byte.franKortet/1000
    ? nasta : aktivt;
}

function tillGrepp(punkter:number[][]){
  return Math.min(...styrytor.map(i=>tillSkon(new Vector3(...punkter[i!]!))));
}

export function naraSkon(punkter:number[][]) {
  const {fullt,slut}=skogrepp.fingerspelMm;
  return punkter.length===handpunkter ? 1-MathUtils.smoothstep(tillGrepp(punkter),fullt/1000,slut/1000) : 0;
}

export function tillSkon(p:Vector3) {
  const d=p.clone().sub(c);
  const dx=Math.max(0,Math.abs(d.dot(x))-CARD.width/2);
  const dz=Math.max(0,Math.abs(d.dot(z))-CARD.height/2);
  return Math.hypot(d.dot(ut),dx,dz);
}

export function skostod(mitt:number[], normal:number[], punkter:number[][]) {
  const mjuk=MathUtils.smoothstep;
  const lage=1-mjuk(c.distanceTo(new Vector3(...mitt)),.005,.045);
  if(!lage||punkter.length!==handpunkter)return 0;
  const lut=mjuk(-ut.dot(new Vector3(...normal).normalize()),.91,.99);
  const {fullt,slut}=skogrepp.stodMm;
  return lage*lut*(1-mjuk(tillGrepp(punkter),fullt/1000,slut/1000));
}

export function spretning(mesh:SkinnedMesh,hud:number[],granne:number[],knoge:Vector3,
  ytterled:Vector3,grannknoge:Vector3,normal:Vector3,stod:number) {
  if(!hud.length || !granne.length || !stod || normal.lengthSq()<.99)return 0;
  const fram=ytterled.clone().sub(knoge).projectOnPlane(normal);
  if(fram.lengthSq()<1e-8)return 0;
  fram.normalize();
  const sida=normal.clone().cross(fram);
  const tecken=sida.dot(knoge.clone().sub(grannknoge))<0?-1:1;
  sida.multiplyScalar(tecken);
  const q=new Vector3();
  const punkt=(i:number)=>mesh.getVertexPosition(i,q).applyMatrix4(mesh.matrixWorld).sub(knoge);
  const lutningar=[0,-.5,.5,-1,1,-2,2];
  const kanter=lutningar.map(()=>-Infinity),vinklar=lutningar.map(()=>0);
  for(const i of granne){
    const p=punkt(i),d=p.dot(sida),z=p.dot(normal);
    for(let k=0;k<lutningar.length;k++)kanter[k]=Math.max(kanter[k]!,d+lutningar[k]!*z);
  }
  for(const i of hud){
    const p=punkt(i),d=p.dot(sida),langd=p.dot(fram),z=p.dot(normal);
    if(langd<=.005)continue;
    for(let k=0;k<lutningar.length;k++){
      const kant=kanter[k]!-lutningar[k]!*z+skogrepp.marginalMm/1000;
      if(d>=kant)continue;
      const mal=MathUtils.clamp(kant/Math.hypot(d,langd),-1,1);
      vinklar[k]=Math.max(vinklar[k]!,Math.asin(mal)-Math.atan2(d,langd));
    }
  }
  return tecken*Math.min(...vinklar,MathUtils.degToRad(skogrepp.spretningGrader)*stod);
}

export function vansterVidSkon(mesh:SkinnedMesh) {
  const {skinIndex,skinWeight}=mesh.geometry.attributes;
  const min=new Map(hand.fingrar.map(n=>["LeftHand"+n+ytterled,Infinity]));
  const p=new Vector3();
  mesh.skeleton.update();
  for(let i=0;i<skinIndex!.count;i++){
    let storst=0;
    for(let j=1;j<4;j++) if(skinWeight!.getComponent(i,j)>skinWeight!.getComponent(i,storst))storst=j;
    const namn=mesh.skeleton.bones[skinIndex!.getComponent(i,storst)]!.name;
    const fore=min.get(namn);
    if(fore===undefined)continue;
    mesh.getVertexPosition(i,p).applyMatrix4(mesh.matrixWorld);
    min.set(namn,Math.min(fore,tillSkon(p)));
  }
  return Object.fromEntries(hand.fingrar.map(n=>{
    const d=min.get("LeftHand"+n+ytterled)!;
    return [n,Number.isFinite(d)?d*1000:null];
  }));
}
