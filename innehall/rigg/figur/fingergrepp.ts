// Böjer ett finger mot greppet med dockans egna längder.
// Speglad ur games (rorelser/rigg/fingergrepp.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {MathUtils, Quaternion, Vector3} from "three";

export function fingergrepp(knoge:Vector3, punkter:Vector3[], start:number, langder:number[], skala:number, vila=0, referensspets=0) {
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
  const ledaxel=a!.clone().cross(b!);
  const boj=a!.angleTo(b!);
  const rad=MathUtils.degToRad;
  if(ledaxel.lengthSq()>1e-14) {
    ledaxel.normalize();
    const sista=b!.clone().add(c!);
    const cos=(mal.lengthSq()-a!.lengthSq()-sista.lengthSq())/(2*a!.length()*sista.length());
    const diff=Math.acos(MathUtils.clamp(cos,-1,1))-a!.angleTo(sista);
    const v=MathUtils.clamp(diff,-Math.min(boj,rad(6)),Math.min(rad(6),Math.max(0,rad(105)-boj)))
      * MathUtils.smoothstep(boj,rad(2),rad(15));
    b!.applyAxisAngle(ledaxel,v*(1-vila));
    c!.applyAxisAngle(ledaxel,v*(1-vila));
  }
  const spets=a!.clone().add(b!).add(c!);
  if(spets.lengthSq()>1e-8) {
    const mot=new Quaternion().setFromUnitVectors(spets.normalize(),mal.normalize());
    const q=new Quaternion().rotateTowards(mot,rad(9));
    if(vila>0)q.slerp(new Quaternion(),vila);
    for(const del of ben)del.applyQuaternion(q);
  }
  return ben;
}
