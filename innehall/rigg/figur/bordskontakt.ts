// Håller fingrar och ärmar utanför filten och sargen.
// Speglad ur games (rorelser/rigg/bordskontakt.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {MathUtils, Matrix4, Object3D, Quaternion, SkinnedMesh, Vector3} from "three";
import {LIVE, liveShoeCard} from './bordet.ts';
import {fingertoppar,handpunkter} from './hand.ts';
import type {FigurePose} from './figure-model.ts';

type Arm = {upper: Object3D; fore: Object3D; hand: Object3D};
type Finger = {bones: Object3D[]};
const upp = new Vector3(0,1,0);
const vid = (led:Object3D) => led.getWorldPosition(new Vector3());
const vridning = (led:Object3D) => led.getWorldQuaternion(new Quaternion());
const rad = MathUtils.degToRad;
const sko = liveShoeCard().centre;
const {centre,radius,edgeZ} = LIVE.felt;
const overFilt = (x:number,z:number) => z>=edgeZ && (x-centre[0])**2+(z-centre[2])**2<=radius**2;

export function vilovikt(p:FigurePose, sida:number) {
  const hand=p.hands[sida]?.points;
  if (!hand || hand.length!==handpunkter || p.card?.stack ||
      p.hands[sida]?.kantstod!==undefined) return 0;
  const reling=stodVidReling(hand[0]!);
  const hojd=.035+.010*reling;
  let vikt=1-MathUtils.smoothstep(hand[0]![1],hojd,hojd+.010);
  for(const n of fingertoppar){
    const [x,y,z]=hand[n]!;
    if(!overFilt(x,z))return 0;
    const marginal=n===4 ? .010+.006*reling : n===20 ? .006 : .002;
    vikt=Math.min(vikt,1-MathUtils.smoothstep(Math.max(y-.0095,-y),marginal,marginal+.008));
  }
  if(!vikt)return 0;
  for(const c of [sko,p.card?.c]){
    if(!c)continue;
    for(const a of hand){
      const d=Math.hypot(a[0]-c[0]!,a[1]-c[1]!,a[2]-c[2]!);
      vikt=Math.min(vikt,MathUtils.smoothstep(d,.115,.16));
    }
  }
  return vikt;
}

function rotera(led:Object3D,axel:Vector3,vinkel:number) {
  const lokal=axel.clone().applyQuaternion(vridning(led.parent!).invert());
  led.quaternion.premultiply(new Quaternion().setFromAxisAngle(lokal,vinkel)).normalize();
  led.updateMatrixWorld(true);
}

export function hudmatt(mesh:SkinnedMesh,urval:number[]){
  const {position,skinIndex,skinWeight}=mesh.geometry.attributes;
  const {bones,boneInverses}=mesh.skeleton;
  const rorlig=new Set<number>();
  const leder=new Set<number>();
  for(const n of urval){
    for(let k=0;k<4;k++)if(skinWeight!.getComponent(n,k))leder.add(skinIndex!.getComponent(n,k));
  }
  for(const a of mesh.geometry.morphAttributes.position??[]){
    for(const n of urval){
      if(!mesh.geometry.morphTargetsRelative||a.getX(n)||a.getY(n)||a.getZ(n))rorlig.add(n);
    }
  }
  const matriser=bones.map(()=>new Matrix4());
  const bas=new Matrix4();
  function uppdatera(){
    bas.multiplyMatrices(mesh.matrixWorld,mesh.bindMatrixInverse);
    for(const i of leder)matriser[i]!.multiplyMatrices(bas,bones[i]!.matrixWorld).multiply(boneInverses[i]!).multiply(mesh.bindMatrix);
  }
  function punkt(n:number,q:Vector3){
    if(rorlig.has(n))return mesh.getVertexPosition(n,q).applyMatrix4(mesh.matrixWorld);
    const x=position!.getX(n),y=position!.getY(n),z=position!.getZ(n);
    q.set(0,0,0);
    for(let k=0;k<4;k++){
      const w=skinWeight!.getComponent(n,k);
      if(!w)continue;
      const m=matriser[skinIndex!.getComponent(n,k)]!.elements;
      q.x+=w*(x*m[0]+y*m[4]+z*m[8]+m[12]);
      q.y+=w*(x*m[1]+y*m[5]+z*m[9]+m[13]);
      q.z+=w*(x*m[2]+y*m[6]+z*m[10]+m[14]);
    }
    return q;
  }
  return {uppdatera,punkt};
}
type Hud=ReturnType<typeof hudmatt>;

function fingerkontakt(mat:Hud, led:Object3D[], hud:number[], riktning:Vector3|null, vikt:number, distal=false) {
  if(!hud.length)return;
  const knoge=led[distal?1:0], bas=vid(knoge!);
  const fram=vid(led[2]!).sub(bas).setY(0);
  if(fram.lengthSq()<1e-6)return;
  fram.normalize();
  const tum=(riktning===null?led[0]!:knoge!).name.endsWith("Thumb1");
  if(!distal && riktning){
    const tak=rad(tum?24:8);
    const vinkel=Math.atan2(fram.z*riktning.x-fram.x*riktning.z,fram.dot(riktning));
    const sprid=vikt*MathUtils.clamp(vinkel*.55,-tak,tak);
    rotera(knoge!,upp,sprid);
    fram.applyAxisAngle(upp,sprid);
  }
  const axel=upp.clone().cross(fram);
  const q=new Vector3();
  let mal=0,boj=0;
  for(let steg=0;steg<4;steg++){
    let botten=Infinity,havarm=0;
    mat.uppdatera();
    for(const n of hud){
      mat.punkt(n,q);
      if(q.y>=botten || !overFilt(q.x,q.z))continue;
      botten=q.y;
      havarm=q.sub(bas).dot(fram);
    }
    if(!Number.isFinite(botten))break;
    if(!steg)mal=MathUtils.lerp(Math.max(0,botten),.0005,vikt);
    if(Math.abs(botten-mal)<.0001)break;
    const max=rad(tum?17:12)*vikt;
    const ny=MathUtils.clamp(boj+(botten-mal)/Math.max(.014,havarm),-max,max);
    if(ny===boj)break;
    rotera(knoge!,axel,ny-boj);
    boj=ny;
  }
}

const r=LIVE.rail.width/2, z0=edgeZ-r;
export function stodVidReling(p:readonly number[]){
  return 1-MathUtils.smoothstep(Math.abs(p[2]!-z0),r,r+.035);
}
function marginal(y:number,z:number){
  const t=(z-z0)/r;
  return Math.abs(t)>=1?Infinity:y-LIVE.rail.above*Math.sqrt(1-t*t);
}

export function relingsdjup(mesh:SkinnedMesh,arm:Arm,marginalM=0){
  const {skinIndex:index,skinWeight:weight}=mesh.geometry.attributes;
  const ben=mesh.skeleton.bones.map(b=>b===arm.hand || b.name.startsWith(arm.hand.name)
    || b.name.startsWith(arm.fore.name));
  const hud:number[]=[];
  for(let n=0;n<index!.count;n++){
    let j=0;
    for(let k=1;k<4;k++)if(weight!.getComponent(n,k)>weight!.getComponent(n,j))j=k;
    if(ben[index!.getComponent(n,j)])hud.push(n);
  }
  const mat=hudmatt(mesh,hud),q=new Vector3();
  return ()=>{
    const w=vid(arm.hand);
    if(w.y>.10 || !stodVidReling(w.toArray()))return 0;
    mat.uppdatera();
    let djup=0;
    for(const n of hud){
      mat.punkt(n,q);
      if(Math.abs(q.x-centre[0])<=LIVE.felt.widthAtEdge/2)
        djup=Math.max(djup,marginalM-marginal(q.y,q.z));
    }
    return djup;
  };
}
function armkontakt(mat:Hud, arm:Arm, hud:number[], forvalt:number,mal:number){
  const handled=vid(arm.hand),armbage=vid(arm.fore);
  if(!forvalt && Math.min(handled.y,armbage.y)>LIVE.rail.above+.105)return 0;
  const q=new Vector3(),yta:number[]=[];
  mat.uppdatera();
  let min=Infinity;
  for(const n of hud){
    mat.punkt(n,q);
    if(Math.abs(q.z-z0)>r+.09 || q.y>.115 || Math.abs(q.x-centre[0])>LIVE.felt.widthAtEdge/2)continue;
    min=Math.min(min,marginal(q.y,q.z));
    yta.push(n);
  }
  if(!forvalt && min>=mal)return 0;
  const axel=handled.clone().sub(vid(arm.upper)).normalize();
  if(!axel.lengthSq())return 0;
  const tecken=axel.clone().cross(armbage.sub(handled)).y<0?-1:1;
  axel.multiplyScalar(tecken);
  const hand=vridning(arm.hand),start=arm.upper.quaternion.clone();
  function stall(vinkel:number){
    arm.upper.quaternion.copy(start);
    rotera(arm.upper,axel,vinkel);
    arm.hand.quaternion.copy(vridning(arm.hand.parent!).invert().multiply(hand));
    arm.hand.updateMatrixWorld(true);
  }
  function prova(vinkel:number){
    stall(vinkel);
    mat.uppdatera();
    let avstand=Infinity;
    for(const n of yta){
      mat.punkt(n,q);
      avstand=Math.min(avstand,marginal(q.y,q.z));
    }
    return avstand;
  }
  if(forvalt*tecken>0){
    if(prova(forvalt*tecken)>=mal)return forvalt;
    stall(0);
  }
  if(min>=mal)return 0;
  let bast=0,lo=0,hi=0;
  for(let j=1;j<=12;j++){
    const v=j*rad(3),m=prova(v);
    if(m>min){bast=v;min=m;}
    if(m>=mal){hi=v;break;}
    lo=v;
  }
  if(hi){
    for(let i=0;i<8;i++){
      const v=(lo+hi)/2;
      if(prova(v)<mal)lo=v;else hi=v;
    }
    bast=hi;
  }
  stall(bast);
  return bast*tecken;
}

export function bordskontakt(mesh:SkinnedMesh,arm:Arm,fingrar:Finger[]|null,profilversion=0,marginalM=.0005){
  const {skinIndex:index,skinWeight:weight}=mesh.geometry.attributes;
  const ben=mesh.skeleton.bones;
  const sida=arm.hand.name.slice(0,-"Hand".length);
  const armhud:number[]=[];
  const hand=vridning(arm.hand).invert();
  const fingrarna=(fingrar??[]).map(({bones})=>({
    bones,hud:[] as number[],spets:[] as number[],riktning:vid(bones[2]!).sub(vid(bones[0]!)).applyQuaternion(hand),
  }));
  const grupper=ben.map(b=>{
    if(!b.name.startsWith(sida))return;
    if(/Arm|Elbow/.test(b.name))return armhud;
    return fingrarna.find(f=>f.bones.includes(b))?.hud;
  });
  const tumme=fingrarna[0];
  const toppar=ben.map(b=>fingrarna.find(f=>
    (b===f.bones[2]&&(profilversion>0||f===tumme)) || (f===tumme&&b===f.bones[1]))?.spets);
  for(let n=0;n<index!.count;n++){
    let j=0;
    for(let k=1;k<4;k++)if(weight!.getComponent(n,k)>weight!.getComponent(n,j))j=k;
    const i=index!.getComponent(n,j);
    grupper[i]?.push(n);
    toppar[i]?.push(n);
  }
  const mat=hudmatt(mesh,armhud.concat(...fingrarna.map(f=>f.hud)));
  return (vikt:number,forvalt=0)=>{
    const sarg=armkontakt(mat,arm,armhud,forvalt,marginalM);
    if(!vikt)return sarg;
    const vrid=vridning(arm.hand);
    for(const f of fingrarna){
      const fram=profilversion>=3?null:f.riktning.clone().applyQuaternion(vrid).setY(0).normalize();
      fingerkontakt(mat,f.bones,f.hud,fram,vikt);
      if(f.spets.length)fingerkontakt(mat,f.bones,f.spets,fram,vikt,true);
    }
    return sarg;
  };
}
