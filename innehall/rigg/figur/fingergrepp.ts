// Böjer ett finger mot greppet med dockans egna längder.
// Speglad ur games (rorelser/rigg/fingergrepp.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {MathUtils, Quaternion, Vector3} from "three";

import {kortgrepp,lattaGreppet,type Greppkort} from './kortgrepp.ts';

export function falangplan(ben:Vector3[],handflata:Vector3){
  const [a,b,c]=ben,spets=a!.clone().add(b!).add(c!);
  const rak=spets.length(),l=a!.length(),m=b!.length(),s=c!.length();
  if(Math.min(rak,l,m,s)<1e-7)return ben;
  const fram=spets.clone().normalize();
  const axel=fram.clone().cross(handflata);
  const boj=a!.clone().cross(b!).add(b!.clone().cross(c!));
  boj.projectOnPlane(fram);
  if(boj.lengthSq()<1e-15)return ben;
  const plan=boj.normalize();
  if(plan.dot(axel)>0){
    const andel=.35*MathUtils.smoothstep(axel.length(),.30,.90);
    plan.lerp(axel.normalize(),andel).normalize();
  }
  const dip=b!.angleTo(c!),pip=a!.angleTo(b!);
  const d=Math.min(dip,MathUtils.lerp(dip,pip*.65,.35));
  const sista=Math.sqrt(m*m+s*s+2*m*s*Math.cos(d));
  if(sista<1e-7||rak<Math.abs(l-sista)-1e-8||rak>l+sista+1e-8)return ben;
  const acos=(q:number)=>Math.acos(MathUtils.clamp(q,-1,1));
  const start=acos((l*l+rak*rak-sista*sista)/(2*l*rak));
  const p=acos((rak*rak-l*l-sista*sista)/(2*l*sista))-Math.atan2(s*Math.sin(d),m+s*Math.cos(d));
  if(p<0||p+d>Math.PI)return ben;
  const rikt=(v:number,langd:number)=>fram.clone().applyAxisAngle(plan,v-start).multiplyScalar(langd);
  return [rikt(0,l),rikt(p,m),rikt(p+d,s)];
}

export function fingergrepp(knoge:Vector3, punkter:Vector3[], start:number, langder:number[], skala:number, vila=0, referensspets=0, kort?:Greppkort) {
  const ben=langder.map((_,i)=>punkter[start+i+1]!.clone().sub(punkter[start+i]!));
  const spetslangd=ben[2]!.length();
  if(spetslangd<referensspets && ben[1]!.lengthSq()>1e-10){
    const fram=ben[1]!.clone().normalize();
    const q=new Quaternion().setFromUnitVectors(fram,ben[2]!.normalize());
    ben[2]!.copy(fram).applyQuaternion(new Quaternion().slerp(q,MathUtils.smoothstep(spetslangd/referensspets,.05,1)));
  }
  ben.forEach((v,i)=>v.setLength(langder[i]!*skala));
  if(vila===1)return ben;
  const mal=punkter[start+3]!.clone().sub(knoge);
  if(mal.lengthSq()<1e-8 || ben.some(b=>b.lengthSq()<1e-10))return ben;
  const [a,b,c]=ben;
  const kontakt=kort&&(start===1||start===13||start===17)
    ? kortgrepp(kort,punkter,start)*(1-vila):0;
  const tum=start===1?kontakt:0;
  const ledaxel=a!.clone().cross(b!);
  const boj=a!.angleTo(b!);
  const rad=MathUtils.degToRad;
  if(ledaxel.lengthSq()>1e-14) {
    ledaxel.normalize();
    const sista=b!.clone().add(c!);
    const cos=(mal.lengthSq()-a!.lengthSq()-sista.lengthSq())/(2*a!.length()*sista.length());
    const diff=Math.acos(MathUtils.clamp(cos,-1,1))-a!.angleTo(sista);
    const max=rad(6+4*tum);
    const tak=rad(MathUtils.lerp(105,60,tum));
    const v=MathUtils.clamp(diff,-Math.min(boj,max),Math.min(max,Math.max(0,tak-boj)))
      * MathUtils.smoothstep(boj,rad(2),rad(15));
    b!.applyAxisAngle(ledaxel,v*(1-vila));
    c!.applyAxisAngle(ledaxel,v*(1-vila));
  }
  const spets=a!.clone().add(b!).add(c!);
  if(spets.lengthSq()>1e-8) {
    const mot=new Quaternion().setFromUnitVectors(spets.normalize(),mal.normalize());
    const q=new Quaternion().rotateTowards(mot,rad(9+15*tum));
    if(vila>0)q.slerp(new Quaternion(),vila);
    for(const del of ben)del.applyQuaternion(q);
  }
  if(kontakt>0&&start>=13)lattaGreppet(ben,kontakt*(start===17 ? .7 : 1));
  return ben;
}
