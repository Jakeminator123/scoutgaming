// Handens avstånd till kortet i skons mynning.
// Speglad ur games (rorelser/rigg/handmatt.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {MathUtils, Vector3, type SkinnedMesh} from "three";
import {hand,handpunkter,fingertoppar} from './hand.ts';
import {CARD} from './bordet.ts';
import {liveShoeCard} from './bordet.ts';

const kort=liveShoeCard(), c=new Vector3(...kort.centre);
const ut=new Vector3(...kort.out), x=new Vector3(...kort.short), z=new Vector3(...kort.long);
const styrytor=["Middle","Ring"].map(n=>fingertoppar[hand.fingrar.indexOf(n)]);
const ytterled=hand.styrleder.at(-1)!;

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
  const avstand=Math.min(...styrytor.map(i=>tillSkon(new Vector3(...punkter[i!]!))));
  return lage*lut*(1-mjuk(avstand,.014,.052));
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
