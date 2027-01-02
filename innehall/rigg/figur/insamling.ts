// Håller isär händerna när korten samlas in.
// Speglad ur games (rorelser/rigg/insamling.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {Line3,MathUtils,Object3D,Quaternion,Vector3} from "three";
import type {FigurePose} from './figure-model.ts';
import {LIVE,liveShoeCard} from './bordet.ts';

type Finger={bones:Object3D[]};
const vid=(led:Object3D)=>led.getWorldPosition(new Vector3());
const upp=new Vector3(0,1,0),sko=new Vector3().fromArray(liveShoeCard().centre);
const mjuk=MathUtils.smootherstep;
const nara=(d:number,fullt:number,borta:number)=>1-mjuk(d,fullt,borta);
const spets=(f:Finger)=>f.bones[2]!.children.find(b=>b.name.endsWith("4_End"));

function avstand(q:Vector3,f:Finger){
  const [bas,mellan,yttre]=f.bones,linje=new Line3(vid(bas!)),punkt=new Vector3();
  let d=Infinity;
  for(const led of [mellan,yttre,spets(f)]){
    if(!led)break;
    led.getWorldPosition(linje.end);
    d=Math.min(d,q.distanceTo(linje.closestPointToPoint(q,true,punkt)));
    linje.start.copy(linje.end);
  }
  return d;
}

export function skyddaInsamling(p:FigurePose,fingrar:(Finger[]|null)[],
  vrid:(led:Object3D,q:Quaternion)=>void,m1=false){
  const [h,v]=fingrar,r=p.hands[0]?.points,l=p.hands[1]?.points;
  if(!h||!v||!r?.length||!l?.length||p.hands[0]?.kantstod!==undefined||
     p.card?.oppningsgrepp!==undefined)return;
  const ht=spets(h[0]!),hp=spets(h[1]!),vt=spets(v[0]!);
  if(!ht||!hp||!vt)return;
  const vinkla=(led:Object3D,axel:Vector3,grader:number)=>{
    if(grader>0&&axel.lengthSq()>1e-12)
      vrid(led,new Quaternion().setFromAxisAngle(axel.normalize(),MathUtils.degToRad(grader)));
  };
  if(p.card&&!p.card.stack){
    const kort=new Vector3().fromArray(p.card.c);
    if(kort.distanceTo(sko)>.03){
      const tumme=vid(ht),d=avstand(tumme,h[1]!);
      const vikt=nara(kort.z-LIVE.felt.edgeZ,.24,.31)*mjuk(p.card.n[1]!,-.36,.04)
        *nara(tumme.distanceTo(kort),.056,.080)*nara(d,.024,.029)
        *mjuk(tumme.distanceTo(vid(hp))-d,.0005,.004);
      const [bas,mellan,ytter]=h[1]!.bones;
      const undan=vid(ytter!).sub(vid(bas!)).cross(vid(ytter!).sub(tumme));
      vinkla(bas!,undan,1.5*vikt);
      if(m1){
        const nyp=nara(kort.z-LIVE.felt.edgeZ,.23,.29)*nara(tumme.distanceTo(kort),.052,.070)
          *mjuk(r[0]![1],.06,.08)*nara(Math.abs(r[0]![0]),.055,.11);
        const motTum=nyp*nara(d,.017,.024)*nara(p.card.n[1]!,-.57,-.30);
        vinkla(bas!,undan,1.5*motTum);
        const kant=nyp*nara(d,.017,.034)*mjuk(p.card.n[1]!,-.57,.01);
        vinkla(mellan!,new Vector3(.18,0,-1),14*kant);
      }
      return;
    }
  }
  const hojd=Math.min(r[0]![1],l[0]![1]),motMitt=mjuk(r[0]![0],-.085,-.010);
  const lyft=mjuk(hojd,.055,.067)*motMitt;
  const peklyft=m1?mjuk(hojd,.032,.067)*motMitt:0;
  if(!lyft&&!peklyft)return;
  const q=new Vector3();
  const tillSko=Math.min(...[...r,...l].map(punkt=>q.fromArray(punkt).distanceTo(sko)));
  const utanfor=mjuk(tillSko,.065,.115),fri=lyft*utanfor;
  if(!utanfor)return;
  const tumme=vid(vt),d=Math.min(avstand(tumme,h[1]!),avstand(tumme,h[2]!));
  const [bas,,ytter]=v[0]!.bones;
  vinkla(bas!,vid(ytter!).sub(vid(bas!)).cross(upp),19*fri*nara(d,.010,.140));
  vinkla(v[1]!.bones[0]!,upp,3.5*fri*nara(avstand(vid(ht),v[1]!),.016,.064));
  if(m1){
    const vp=spets(v[1]!),hl=spets(h[2]!);
    if(!vp||!hl)return;
    const kvar=Math.min(avstand(vid(vt),h[1]!),avstand(vid(vt),h[2]!));
    vinkla(bas!,vid(ytter!).sub(vid(bas!)).cross(upp),7*fri*nara(kvar,.020,.060));
    const av=Math.min(avstand(vid(vp),h[1]!),avstand(vid(vp),h[2]!),
      avstand(vid(hp),v[1]!),avstand(vid(hl),v[1]!));
    vinkla(v[1]!.bones[0]!,new Vector3(.18,0,1),18*peklyft*utanfor*nara(av,.014,.060));
  }
}
