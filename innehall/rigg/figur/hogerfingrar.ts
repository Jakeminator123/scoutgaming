// Ger höger hands fingrar plats bredvid varandra och vid pekningen.
// Speglad ur games (rorelser/rigg/hogerfingrar.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {Line3,MathUtils,Object3D,Quaternion,SkinnedMesh,Vector3} from "three";
import type {FigurePose} from './figure-model.ts';
import {spretning} from './handmatt.ts';
import {LIVE,liveShoeCard} from './bordet.ts';

type Finger={bones:Object3D[]};
const vid=(b:Object3D)=>b.getWorldPosition(new Vector3());
const upp=new Vector3(0,1,0);
const rad=MathUtils.degToRad;
const sko=new Vector3().fromArray(liveShoeCard().centre);

function frigörDyna(mesh:SkinnedMesh,finger:Finger,granne:Finger,ytor:Map<Object3D,number[]>,
  vrid:(led:Object3D,q:Quaternion)=>void,vikt:number){
  if(!vikt)return;
  const [led,,ytter]=finger.bones,[intill,,andra]=granne.bones;
  const spets=ytter!.children.find(b=>b.name.endsWith("4_End"));
  const slut=andra!.children.find(b=>b.name.endsWith("4_End"));
  const hud=ytor.get(led!),mot=ytor.get(intill!);
  if(!spets||!slut||!hud||!mot)return;
  const a=vid(ytter!),b=vid(spets),c=vid(andra!),d=vid(slut);
  const ab=new Line3(a,b),cd=new Line3(c,d);
  const narmast=(l:Line3,p:Vector3)=>l.closestPointToPoint(p,true,new Vector3());
  const par=[[a,narmast(cd,a)],[b,narmast(cd,b)],[narmast(ab,c),c],[narmast(ab,d),d]];
  const [x,y]=par.reduce((u,v)=>u[0]!.distanceToSquared(u[1]!)<v[0]!.distanceToSquared(v[1]!)?u:v);
  if(x!.distanceToSquared(y!)>.026**2)return;
  const mitt=x!.clone().lerp(y!,.5),rikt=x!.clone().sub(y!).normalize(),q=new Vector3();
  function kant(punkter:number[],tecken:number){
    let min=Infinity;
    for(const n of punkter){
      mesh.getVertexPosition(n,q).applyMatrix4(mesh.matrixWorld).sub(mitt);
      if(q.lengthSq()<.006**2)min=Math.min(min,tecken*q.dot(rikt));
    }
    return min;
  }
  const gap=kant(hud,1)+kant(mot,-1);
  if(gap>=.0002)return;
  const axel=x!.clone().sub(vid(led!)).cross(rikt);
  const arm=axel.length();
  if(arm<.008)return;
  const vinkel=Math.min(rad(3.5),(.0002-gap)/arm);
  vrid(led!,new Quaternion().setFromAxisAngle(axel.normalize(),vikt*vinkel));
}

export function justeraHogerM1(p:FigurePose,mesh:SkinnedMesh,hand:Finger[],ytor:Map<Object3D,number[]>,
  vrid:(led:Object3D,q:Quaternion)=>void){
  const kort=p.card,mjuk=MathUtils.smoothstep;
  if(!p.hands[0]?.points||kort?.stack||kort?.oppningsgrepp!==undefined)return;
  const kant=p.hands[0].kantstod;
  if(kant!==undefined){
    const [bas,mellan]=hand[3]!.bones,[rot,led]=hand[2]!.bones;
    const a=vid(bas!),b=vid(mellan!),c=vid(rot!);
    const d=b.clone().sub(new Line3(c,vid(led!)).closestPointToPoint(b,true,new Vector3()));
    const vikt=4*kant*(1-kant)*(1-mjuk(d.length()/a.distanceTo(c),.92,1.04));
    const axel=b.sub(a).cross(d);
    if(vikt>0&&axel.lengthSq()>1e-12)vrid(bas!,new Quaternion().setFromAxisAngle(axel.normalize(),rad(.4)*vikt));
    return;
  }
  const mitt=kort&&new Vector3().fromArray(kort.c);
  const [,,z]=p.arms[0]!.wrist;
  if((!mitt||mitt.distanceTo(sko)<.005)&&z<LIVE.felt.edgeZ){
    const avstand=(punkt:Vector3,i:number)=>{
      const [a,b]=hand[i]!.bones;
      return punkt.distanceTo(new Line3(vid(a!),vid(b!)).closestPointToPoint(punkt,true,new Vector3()));
    };
    const spets=hand[0]!.bones[2]!.children.find(b=>b.name.endsWith("4_End"));
    if(spets){
      const t=vid(spets),rot=hand[0]!.bones[0],led=vid(hand[0]!.bones[1]!);
      const vikt=(1-mjuk(avstand(t,1),.024,.027))*mjuk(t.y,.030,.044);
      const axel=led.clone().sub(vid(rot!)).cross(led.sub(vid(hand[1]!.bones[1]!)));
      if(vikt&&axel.lengthSq()>1e-12)vrid(rot!,new Quaternion().setFromAxisAngle(axel.normalize(),rad(.8)*vikt));
    }
    const [rot,led]=hand[3]!.bones,a=vid(rot!),b=vid(led!);
    const vikt=(1-mjuk(avstand(b,2)/a.distanceTo(vid(hand[2]!.bones[0]!)),.90,.915))
      *(1-mjuk(vid(hand[3]!.bones[2]!).y,.020,.032));
    const sida=Math.sign(b.clone().sub(a).cross(b.sub(vid(hand[2]!.bones[1]!))).y);
    if(vikt)vrid(rot!,new Quaternion().setFromAxisAngle(upp,rad(.55)*vikt*sida));
  }
  const tumme=vid(hand[0]!.bones[2]!),pek=vid(hand[1]!.bones[2]!);
  if(mitt)frigörDyna(mesh,hand[1]!,hand[0]!,ytor,vrid,
    (1-mjuk(tumme.distanceTo(mitt),.070,.105))*mjuk(pek.y,.018,.035));
  const [bas,mellan,ytter]=hand[4]!.bones.map(vid);
  const boj=bas!.distanceTo(ytter!)/(bas!.distanceTo(mellan!)+mellan!.distanceTo(ytter!));
  frigörDyna(mesh,hand[4]!,hand[3]!,ytor,vrid,
    (1-mjuk(boj,.76,.95))*mjuk(ytter!.y,.010,.015)*(mitt?mjuk(ytter!.distanceTo(mitt),.075,.12):1));
}

export function platsVidPekning(mesh:SkinnedMesh,hand:Finger[],ytor:Map<Object3D,number[]>,
  vrid:(led:Object3D,q:Quaternion)=>void,p:number[][],kort?:number[]){
  const punkt=(i:number)=>new Vector3().fromArray(p[i]!);
  const mellan=punkt(8).distanceTo(punkt(12));
  if(mellan<=.070)return;
  const strackning=(i:number)=>{
    const a=punkt(i),b=punkt(i+1),c=punkt(i+2),d=punkt(i+3);
    return a.distanceTo(d)/Math.max(.001,a.distanceTo(b)+b.distanceTo(c)+c.distanceTo(d));
  };
  const mjuk=MathUtils.smoothstep;
  let andel=mjuk(mellan,.070,.095)*mjuk(strackning(5),.94,.99)
    *(1-mjuk(Math.max(strackning(9),strackning(13)),.62,.84));
  if(!andel)return;
  if(kort){
    const mitt=new Vector3().fromArray(kort);
    andel*=mjuk(Math.min(...p.map((_,i)=>punkt(i).distanceTo(mitt))),.10,.15);
  }
  if(!andel)return;
  const ring=hand[3]!.bones,lang=hand[2]!.bones[0];
  const bas=vid(ring[0]!),ytter=vid(ring[2]!),intill=vid(lang!);
  const axel=ytter.clone().sub(bas).cross(bas.clone().sub(intill)).normalize();
  const behov=spretning(mesh,ytor.get(ring[0]!)!,ytor.get(lang!)!,bas,ytter,intill,axel,1);
  if(behov>0)vrid(ring[0]!,new Quaternion().setFromAxisAngle(axel,andel*Math.min(rad(3),behov)));
}

export function platsForHogerfingrar(mesh:SkinnedMesh,hand:Finger[],ytor:Map<Object3D,number[]>,
  vrid:(led:Object3D,q:Quaternion)=>void,vila:number){
  const andel=1-MathUtils.smoothstep(vila,.97,1);
  if(!andel)return;
  const langspets=hand[2]!.bones[2]!.children.find(b=>b.name.endsWith("4_End"));
  if(!langspets)return;
  const oppet=1-MathUtils.smoothstep(vid(langspets).y,.010,.040);
  let ring=0;
  for(const [i,j] of [[1,2],[3,2],[4,3]]){
    if(i===1&&!oppet)continue;
    const led=hand[i!]!.bones,granne=hand[j!]!.bones[0],hud=ytor.get(led[0]!)!;
    const bas=vid(led[0]!),ytter=vid(led[2]!),intill=vid(granne!);
    const axel=ytter.clone().sub(bas).cross(bas.clone().sub(intill));
    if(axel.lengthSq()<1e-12)continue;
    axel.normalize();
    const behov=spretning(mesh,hud,ytor.get(granne!)!,bas,ytter,intill,axel,1);
    let vinkel:number;
    if(i===1)vinkel=Math.min(rad(10),behov*oppet);
    else if(i===3)vinkel=ring=Math.min(rad(10.5+6*vila),behov*.93);
    else vinkel=MathUtils.clamp(behov*1.13,ring,Math.min(rad(18),ring*1.4+rad(2.5)));
    if(!(vinkel>0))continue;
    vrid(led[0]!,new Quaternion().setFromAxisAngle(axel,vinkel*andel));
    if(bas.y>.10)continue;
    const q=new Vector3(),botten=new Vector3();
    for(let steg=0;steg<8;steg++){
      botten.y=Infinity;
      for(const n of hud){
        mesh.getVertexPosition(n,q).applyMatrix4(mesh.matrixWorld);
        if(q.z>=LIVE.felt.edgeZ&&q.y<botten.y)botten.copy(q);
      }
      if(botten.y>=.00001)break;
      const arm=botten.clone().sub(bas).setY(0);
      const v=Math.min(.05,(.00016-botten.y)/Math.max(.01,arm.length()));
      vrid(led[0]!,new Quaternion().setFromAxisAngle(arm.cross(upp).normalize(),v));
    }
  }
}
