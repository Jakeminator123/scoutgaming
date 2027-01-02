// Vrider isär fingrar vars hud går ihop.
// Speglad ur games (rorelser/rigg/fingerplats.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import {Box3,MathUtils,Object3D,Quaternion,SkinnedMesh,Vector3} from "three";
import {hudmatt} from './bordskontakt.ts';
import {LIVE} from './bordet.ts';
import {hand} from './hand.ts';
import type {FigurePose} from './figure-model.ts';

type Sektion={yta:Vector3[],box:Box3,mitt:Vector3};
type Finger={knoge:Object3D,delar:Sektion[],hud:Map<number,Vector3>,box:Box3};
type Krav={axel:Vector3;djup:number;arm:number};
const marginal=.00042;
const rad=MathUtils.degToRad;
const upp=new Vector3(0,1,0);

function frigang(a:Sektion,b:Sektion){
  const n=a.mitt.clone().sub(b.mitt).normalize(),skillnad=new Vector3();
  if(!n.lengthSq())return;
  let gap=-Infinity;
  const rikt=new Vector3(),punkt=new Vector3();
  for(let steg=0;steg<12;steg++){
    let p=a.yta[0],q=b.yta[0],min=Infinity,max=-Infinity;
    for(const v of a.yta){const d=v.dot(n);if(d<min){min=d;p=v}}
    for(const v of b.yta){const d=v.dot(n);if(d>max){max=d;q=v}}
    const avstand=min-max;
    if(avstand>=marginal)return;
    if(avstand>gap){gap=avstand;rikt.copy(n);punkt.copy(p!)}
    skillnad.subVectors(p!,q!).addScaledVector(n,-avstand);
    if(skillnad.lengthSq()<1e-12)break;
    n.addScaledVector(skillnad,36/(steg+1)).normalize();
  }
  return {rikt,punkt,djup:marginal-gap};
}

function fingerytor(mesh:SkinnedMesh){
  const {skeleton:{bones,boneInverses},geometry:{attributes:{skinIndex,skinWeight,position}}}=mesh;
  const led=(i:number)=>new Vector3().setFromMatrixPosition(boneInverses[i]!.clone().invert());
  const grupper=new Map<number,{f:Finger;start:Vector3;rikt:Vector3;nr:number}>();
  const sidor=["Right","Left"].map(sida=>hand.fingrar.map(namn=>{
    const bas=sida+"Hand"+namn;
    const id=[...hand.styrleder,hand.spets].map(n=>bones.findIndex(b=>b.name===bas+n));
    if(id.some(i=>i<0))return;
    const f:Finger={knoge:bones[id[0]!]!,delar:[],hud:new Map(),box:new Box3()};
    for(let i=0;i<hand.styrleder.length;i++){
      const start=led(id[i]!),rikt=led(id[i+1]!).sub(start);
      rikt.divideScalar(Math.max(1e-10,rikt.lengthSq()));
      grupper.set(id[i]!,{f,start,rikt,nr:i});
      for(let j=0;j<2;j++)f.delar.push({yta:[],box:new Box3(),mitt:new Vector3()});
    }
    return f;
  }));
  const q=new Vector3();
  for(let i=0;i<position!.count;i++){
    let k=0;
    for(let j=1;j<4;j++)if(skinWeight!.getComponent(i,j)>skinWeight!.getComponent(i,k))k=j;
    const info=grupper.get(skinIndex!.getComponent(i,k));
    if(!info)continue;
    const {f,start,rikt,nr}=info;
    const t=q.fromBufferAttribute(position!,i).applyMatrix4(mesh.bindMatrix).sub(start).dot(rikt);
    if(!nr&&t<1/3)continue;
    const p=new Vector3();f.hud.set(i,p);
    const d=nr*2+MathUtils.clamp(t*2,0,2);
    for(let j=Math.max(0,Math.floor(d-.22));j<=Math.min(f.delar.length-1,d+.22);j++)f.delar[j]!.yta.push(p);
  }
  return sidor;
}

function lagst(f:Finger,grans:number){
  let botten:Vector3|undefined;
  for(const p of f.hud.values())if(p.z>=LIVE.felt.edgeZ&&p.y<(botten?.y??grans))botten=p;
  return botten;
}

export function fingerplats(mesh:SkinnedMesh,vrid:(led:Object3D,q:Quaternion)=>void){
  const [h,v]=fingerytor(mesh);
  const alla=[...h!,...v!].filter((f):f is Finger=>!!f);
  const mat=hudmatt(mesh,alla.flatMap(f=>[...f.hud.keys()]));
  function stall(f:Finger){
    f.box.makeEmpty();
    for(const [i,p] of f.hud)f.box.expandByPoint(mat.punkt(i,p));
    f.box.expandByScalar(marginal);
    for(const s of f.delar)s.box.setFromPoints(s.yta).expandByScalar(marginal).getCenter(s.mitt);
  }
  function los(f:Finger|undefined,...grannar:(Finger|undefined)[]){
    if(!f||!grannar.some(g=>g&&f.box.intersectsBox(g.box)))return;
    const bas=new Vector3().setFromMatrixPosition(f.knoge.matrixWorld),axel=new Vector3();
    const golv=Math.min(0,f.box.min.y+marginal);
    const grans=rad(10);
    const pip=f.knoge.children.find(b=>b.name.endsWith("Index2"));
    const dip=pip?.children.find(b=>b.name.endsWith("Index3"));
    const mitt=pip?new Vector3().setFromMatrixPosition(pip.matrixWorld):null;
    const inner=mitt?.clone().sub(bas);
    const ytter=dip&&mitt?new Vector3().setFromMatrixPosition(dip.matrixWorld).sub(mitt):null;
    const boj=inner&&ytter?inner.angleTo(ytter):0;
    const gangjarn=inner&&ytter?inner.cross(ytter).normalize():new Vector3();
    const bojmax=MathUtils.clamp(rad(100)-boj,0,rad(12))*MathUtils.smoothstep(boj,.3,.8)*MathUtils.smoothstep(f.box.min.y,.005,.025);
    let bockat=0;
    const redan=new Vector3(),krav:Krav[]=[];
    for(let steg=0;steg<4;steg++){
      const svar=new Vector3();
      let bocka=0;
      const botten=f.box.min.y<.004?lagst(f,.004):undefined;
      const stod=botten?.clone().sub(bas).cross(upp).normalize();
      for(const g of grannar)if(g&&g.box.intersectsBox(f.box))for(const a of f.delar)for(const b of g.delar){
        if(!a.box.intersectsBox(b.box))continue;
        const kontakt=frigang(a,b);
        if(!kontakt)continue;
        const {rikt,punkt,djup}=kontakt;
        axel.subVectors(punkt,bas).cross(rikt);
        if(stod&&botten&&axel.dot(stod)<0)axel.addScaledVector(stod,
          -axel.dot(stod)*(1-MathUtils.smoothstep(botten.y,.0005,.004)));
        const arm=bojmax&&mitt?punkt.clone().sub(mitt).cross(rikt).dot(gangjarn):0;
        krav.push({axel:axel.clone(),djup:djup+redan.dot(axel)+arm*bockat,arm});
      }
      for(let pass=0;pass<6;pass++)for(const k of krav){
        const behov=k.djup-svar.dot(k.axel)-redan.dot(k.axel)-(bockat+bocka)*k.arm;
        if(behov<=0)continue;
        const andel=behov/Math.max(.00016,k.axel.lengthSq()+k.arm*k.arm);
        svar.addScaledVector(k.axel,andel);
        bocka=MathUtils.clamp(bocka+k.arm*andel,-bockat,bojmax-bockat);
      }
      svar.add(redan).clampLength(0,grans).sub(redan);
      const vinkel=svar.length();
      if(vinkel<.00015&&Math.abs(bocka)<.00015)break;
      redan.add(svar);
      if(pip&&bocka){
        vrid(pip,new Quaternion().setFromAxisAngle(gangjarn,bocka));
        bockat+=bocka;
      }
      const q=new Quaternion().setFromAxisAngle(svar.normalize(),vinkel);
      vrid(f.knoge,q);
      gangjarn.applyQuaternion(q);
      if(pip&&mitt)mitt.setFromMatrixPosition(pip.matrixWorld);
      mat.uppdatera();stall(f);
    }
    if(f.box.min.y+marginal>=golv||!redan.lengthSq())return;
    const botten=lagst(f,golv);
    if(!botten)return;
    axel.subVectors(botten,bas).cross(upp);
    const vinkel=Math.min(.06,(golv+.00008-botten.y)/Math.max(.01,axel.length()));
    vrid(f.knoge,new Quaternion().setFromAxisAngle(axel.normalize(),vinkel));
    mat.uppdatera();stall(f);
  }
  return (pose:Pick<FigurePose,"card">)=>{
    mat.uppdatera();
    for(const f of alla)stall(f);
    const kort=pose.card&&new Vector3().fromArray(pose.card.c);
    for(const [egen,andra] of [[h,v],[v,h]]){
      const tum=egen![0],lang=andra![2],led=tum?.knoge.parent;
      if(!tum||!lang||!led||!tum.box.intersectsBox(lang.box))continue;
      if(kort&&egen!.some(f=>f&&f.box.distanceToPoint(kort)<.085))continue;
      if(egen!.some(f=>f&&f.box.min.y<.012)){los(tum,lang);continue}
      const bas=new Vector3().setFromMatrixPosition(led.matrixWorld);
      const axel=new Vector3().setFromMatrixPosition(tum.knoge.matrixWorld).sub(bas).cross(upp).normalize();
      let krav=0;
      for(const a of tum.delar)for(const b of lang.delar){
        if(!a.box.intersectsBox(b.box))continue;
        const k=frigang(a,b);
        if(!k)continue;
        const arm=k.punkt.sub(bas).cross(k.rikt).dot(axel);
        if(arm>.01)krav=Math.max(krav,k.djup/arm);
      }
      if(krav>0){
        vrid(led,new Quaternion().setFromAxisAngle(axel,Math.min(rad(5),krav)));
        mat.uppdatera();
        for(const f of egen!)if(f)stall(f);
      }
      los(tum,lang);
    }
    los(h![1],h![2],h![0]);
    los(v![1],v![2],v![0],h![1],h![2]);
    for(const sida of [h,v]){
      los(sida![3],sida![2]);los(sida![4],sida![3]);
    }
  };
}
