// Böjer fingrarna i handen som vilar, tills huden möter filten och sargen.
// Speglad ur games (rorelser/rigg/dockan/kropp/vilohand.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {MathUtils,Object3D,Quaternion,SkinnedMesh,Vector3} from "three";
import {hudmatt,vilovikt} from './bordskontakt.ts';
import {LIVE} from './bordet.ts';
import type {FigurePose} from './figure-model.ts';

type Finger={bones:Object3D[]};
const upp=new Vector3(0,1,0);
const {felt,rail}=LIVE;
const radie=rail.width/2,mitt=felt.edgeZ-radie;
const vid=(b:Object3D)=>b.getWorldPosition(new Vector3());
const rad=MathUtils.degToRad;

export function stodhand(p:FigurePose){
  if(p.roll!=="staende-dealer")return 0;
  const z=p.arms[0]!.wrist[2];
  return (1-MathUtils.smoothstep(z-felt.edgeZ,-.006,.010))*vilovikt(p,0);
}

const boj=[[9,7],[14,7],[17,9],[20,11],[23,13]];
function vrid(led:Object3D,q:Quaternion){
  const bas=led.parent!.getWorldQuaternion(new Quaternion());
  led.quaternion.premultiply(bas.clone().invert().multiply(q).multiply(bas));
  led.updateMatrixWorld(true);
}

export function vilohand(mesh:SkinnedMesh,hand:Object3D,fingrar:Finger[],naturlig=false){
  const {skinIndex:index,skinWeight:vikt}=mesh.geometry.attributes;
  const rot:number[]=[];
  const kedjor=fingrar.map(({bones},i)=>({
    leder:bones,spets:bones[2]!.children.find(b=>b.name.endsWith("4_End")),
    hud:[] as number[],pip:rad(naturlig&&i===4?15:boj[i]![0]!),dip:rad(naturlig&&i===4?6:boj[i]![1]!),
  }));
  const agare=mesh.skeleton.bones.map(b=>b===hand||b.name.startsWith("RightForeArm")
    ?rot:kedjor.find(k=>k.leder[2]===b)?.hud);
  for(let n=0;n<index!.count;n++){
    let j=0;
    for(let k=1;k<4;k++)if(vikt!.getComponent(n,k)>vikt!.getComponent(n,j))j=k;
    agare[index!.getComponent(n,j)]?.push(n);
  }
  const mat=hudmatt(mesh,rot.concat(...kedjor.map(k=>k.hud))),q=new Vector3();

  function avstand(){
    const w=vid(hand);
    let min=Infinity;
    mat.uppdatera();
    for(const n of rot){
      mat.punkt(n,q);
      if(q.distanceToSquared(w)>.045**2)continue;
      const u=(q.z-mitt)/radie;
      if(Math.abs(u)<1)min=Math.min(min,q.y-rail.above*Math.sqrt(1-u*u));
    }
    return Number.isFinite(min)?min:0;
  }

  function passaDyna(led:Object3D,hud:number[],fram:Vector3,fri=false){
    const bas=vid(led),axel=upp.clone().cross(fram);
    for(let j=0;j<4;j++){
      mat.uppdatera();
      let min=Infinity,arm=0;
      for(const n of hud){
        mat.punkt(n,q);
        if(q.z<felt.edgeZ||q.y>=min)continue;
        min=q.y;
        arm=q.sub(bas).dot(fram);
      }
      if(!Number.isFinite(min)||(fri&&min>=0))break;
      const fel=min-(fri ? .00005 : .0005);
      if(Math.abs(fel)<.00003)break;
      vrid(led,new Quaternion().setFromAxisAngle(axel,MathUtils.clamp(fel/Math.max(.012,arm),-.18,.18)));
    }
  }

  function bojFingrar(andel:number){
    for(const [i,{leder,spets,hud,pip,dip}] of kedjor.entries()){
      if(!spets||!hud.length)continue;
      const fore=leder.map(b=>b.quaternion.clone());
      const p=[...leder,spets].map(vid),bas=p[0];
      const spridning=naturlig?rad([7,3,0,-1,-2][i]!):0;
      const fram=p[3]!.clone().sub(bas!).setY(0).normalize().applyAxisAngle(upp,spridning);
      if(!fram.lengthSq())continue;
      const ben=leder.map((_,j)=>p[j+1]!.clone().sub(p[j]!));
      const vinklar=[0,pip,pip+dip];
      const sum=new Vector3();
      ben.forEach((v,j)=>sum.addScaledVector(new Vector3(Math.cos(vinklar[j]!),Math.sin(vinklar[j]!),0),v.length()));
      const start=Math.asin(MathUtils.clamp((bas!.y-.007)/sum.length(),-.95,.95))-Math.atan2(sum.y,sum.x);
      for(const [j,led] of leder.entries()){
        const ratt=i===0?ben[j]!.clone().setY(0).normalize().applyAxisAngle(upp,spridning):fram.clone();
        const t=start+vinklar[j]!;
        ratt.multiplyScalar(Math.cos(t)).setY(-Math.sin(t));
        const nu=vid(leder[j+1]??spets).sub(vid(led)).normalize();
        vrid(led,new Quaternion().setFromUnitVectors(nu,ratt));
      }
      passaDyna(leder[0]!,hud,fram);
      if(andel<1){
        leder.forEach((led,j)=>led.quaternion.slerp(fore[j]!,1-andel));
        leder[0]!.updateMatrixWorld(true);
        passaDyna(leder[0]!,hud,fram,true);
      }
    }
  }
  return {avstand,bojFingrar};
}
