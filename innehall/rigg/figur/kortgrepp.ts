// Mäter fingrarnas avstånd till kortets kant, och stöder tummen när kortet vänds.
// Speglad ur games (rorelser/rigg/kortgrepp.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {MathUtils, Vector3} from "three";
import {CARD} from './bordet.ts';
import {pappretsHojd,punktPaKortet} from './korttumboj.ts';

export type Greppkort={c:number[];n:number[];l:number[];b?:number[];tumfas?:number;stack?:number};
const mjuk=MathUtils.smoothstep;

export function stodForTumme(handled:Vector3,spets:Vector3,basFranHandled:Vector3,langd:number,kort:Greppkort){
  if(kort.stack||kort.c[1]!>=.030)return;
  const tillSpets=spets.clone().sub(handled).sub(basFranHandled);
  const saknas=tillSpets.length()-langd;
  if(saknas<=0)return;
  const rel=spets.clone().sub(new Vector3(...kort.c));
  const n=new Vector3(...kort.n).normalize(),l=new Vector3(...kort.l).normalize();
  const x=rel.dot(n.clone().cross(l)),z=rel.dot(l),[u,v]=punktPaKortet(x,z);
  const avstand=Math.hypot(x-u,z-v,rel.dot(n)-pappretsHojd(u,v,kort.tumfas,kort.b));
  const vikt=(1-mjuk(avstand,.010,.016))*mjuk(Math.abs(z),CARD.height/2-.014,CARD.height/2)
    *(1-mjuk(kort.c[1]!,.014,.030))*mjuk(saknas,0,.006);
  if(!vikt)return;
  handled.addScaledVector(tillSpets.projectOnPlane(n).normalize(),Math.min(.014,saknas*1.25)*vikt);
}

export function kortgrepp(kort:Greppkort,p:Vector3[],start:number){
  if(kort.stack||p.length!==21||p[0]!.y<.024&&[4,8,12,16,20].every(i=>Math.abs(p[i]!.y-.0095)<.002))return 0;
  const c=new Vector3(...kort.c),n=new Vector3(...kort.n).normalize();
  const l=new Vector3(...kort.l).normalize(),a=n.clone().cross(l);
  const d=new Vector3();
  function avstand(i:number){
    d.subVectors(p[i]!,c);
    const x=d.dot(a),z=d.dot(l),[u,v]=punktPaKortet(x,z);
    const y=d.dot(n)-pappretsHojd(u,v,kort.tumfas,kort.b);
    return Math.hypot(x-u,z-v,Math.max(0,Math.abs(y)-CARD.thickness/2));
  }
  if(start===1)return 1-mjuk(avstand(4),.009,.015);
  if(start!==13&&start!==17)return 0;
  const fri=mjuk(avstand(start+3),.015,.040)*mjuk(p[start+3]!.y,.015,.029);
  return fri*(1-mjuk(Math.min(avstand(4),avstand(8),avstand(12)),.010,.024));
}

export function lattaGreppet(ben:Vector3[],vikt:number){
  const [a,b,c]=ben;
  const axel=a!.clone().cross(b!);
  if(axel.lengthSq()<1e-14)return;
  const boj=a!.angleTo(b!);
  const rad=MathUtils.degToRad;
  const v=vikt*mjuk(boj,rad(28),rad(80));
  if(v<=0)return;
  axel.normalize();
  const knoge=rad(2)*v,mitt=rad(4)*v;
  const ytter=Math.min(rad(3),b!.angleTo(c!)*.20)*v;
  a!.applyAxisAngle(axel,-knoge);
  b!.applyAxisAngle(axel,-knoge-mitt);
  c!.applyAxisAngle(axel,-knoge-mitt-ytter);
}
