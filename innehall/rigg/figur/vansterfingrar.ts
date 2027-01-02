// Skiljer vänster hands fingrar åt när de vilar.
// Speglad ur games (rorelser/rigg/vansterfingrar.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {MathUtils,Object3D,Quaternion,SkinnedMesh,Vector3} from "three";
import {spretning} from './handmatt.ts';
import {LIVE} from './bordet.ts';

type Finger={bones:Object3D[]};
const vid=(b:Object3D)=>b.getWorldPosition(new Vector3());
const rad=MathUtils.degToRad;

export function friaVansterfingrar(mesh:SkinnedMesh,hand:Finger[],ytor:Map<Object3D,number[]>,
  vrid:(led:Object3D,q:Quaternion)=>void,vila:number){
  const vikt=1-MathUtils.smootherstep(vila,.1,.95);
  if(!vikt)return;
  for(const i of [3,4]){
    const [knoge,mellan,ytter]=hand[i]!.bones,granne=hand[i-1]!.bones[0];
    const hud=ytor.get(knoge!),intill=ytor.get(granne!);
    if(!hud?.length||!intill?.length)continue;
    const bas=vid(knoge!),mot=vid(granne!),slut=vid(ytter!);
    const fram=vid(mellan!).lerp(slut,.45).sub(bas);
    const axel=fram.cross(bas.clone().sub(mot)).normalize();
    const behov=spretning(mesh,hud,intill,bas,slut,mot,axel,1);
    const vinkel=vikt*Math.min(rad(i===3?10:14),behov*1.08);
    if(!(vinkel>0))continue;
    vrid(knoge!,new Quaternion().setFromAxisAngle(axel,vinkel));
    if(i===4){
      const spets=ytter!.children.find(b=>b.name.endsWith("4_End"));
      if(spets){
        const tip=vid(spets),normal=tip.clone().sub(bas).cross(bas.clone().sub(mot)).normalize();
        const kvar=spretning(mesh,hud,intill,bas,tip,mot,normal,1);
        const korr=vikt*Math.min(rad(7),kvar*1.2);
        if(korr>0)vrid(knoge!,new Quaternion().setFromAxisAngle(normal,korr));
      }
    }
    if(bas.y>.11)continue;
    const q=new Vector3(),botten=new Vector3();
    for(let n=0;n<4;n++){
      botten.y=Infinity;
      for(const j of hud){
        mesh.getVertexPosition(j,q).applyMatrix4(mesh.matrixWorld);
        if(q.z>=LIVE.felt.edgeZ&&q.y<botten.y)botten.copy(q);
      }
      if(botten.y>=0)break;
      const arm=botten.clone().sub(bas).setY(0);
      if(arm.lengthSq()<1e-6)break;
      const lyft=Math.min(.05,(.00015-botten.y)/arm.length());
      vrid(knoge!,new Quaternion().setFromAxisAngle(arm.cross(new Vector3(0,1,0)).normalize(),lyft));
    }
  }
}
