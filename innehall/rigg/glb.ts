// Prövar leder och hudvikter i en dockas 3D-fil, och gör en kopia för scenen.
// Speglad ur games (rorelser/rigg/glb.ts) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.

import standard from './leder.json' with { type: "json" };
import games from './standard.json' with { type: "json" };

type Nod = { name?: string; mesh?: number; skin?: number; children?: number[] };
type Dokument = {
  asset?: {extras?: {gamesGrundperson?:unknown;gamesDocka?:number;gamesDockaHud?:number;
    gamesRiggprov?:{typ?:string;grund?:string;givare?:string;axelProcent?:number}}};
  accessors?: {type:string;componentType:number;count:number;normalized?:boolean;
    bufferView:number;byteOffset?:number;sparse?:unknown}[];
  bufferViews?: {buffer:number;byteLength:number;byteStride?:number;byteOffset?:number}[];
  nodes: Nod[];
  meshes?: { extras?:{targetNames?:string[]}; primitives: { attributes: Record<string, number>;targets?:{POSITION?:number}[] }[] }[];
  skins?: { joints: number[] }[];
  buffers?: { uri?: string }[];
  images?: { uri?: string }[];
  materials?: unknown[];
  textures?: unknown[];
};

function las(data: Uint8Array) {
  const d = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (
    data.length < 28 ||
    d.getUint32(0, true) !== 0x46546c67 ||
    d.getUint32(4, true) !== 2 ||
    d.getUint32(8, true) !== data.length ||
    d.getUint32(16, true) !== 0x4e4f534a ||
    d.getUint32(12, true) > data.length - 28
  )
    throw Error("Välj en komplett GLB 2.0.");
  const slut = 20 + d.getUint32(12, true);
  const doc: Dokument = JSON.parse(new TextDecoder().decode(data.subarray(20, slut)));
  if (!doc.buffers?.length || [...doc.buffers, ...(doc.images ?? [])].some((x) => x.uri !== undefined))
    throw Error("Bädda in alla texturer och buffertar i GLB-filen.");
  if (!doc.nodes?.length || !doc.skins?.length) throw Error("GLB:n saknar skelett. Rigga modellen först.");
  return { doc, slut };
}

export function kontrolleraHud(data:Uint8Array) {
  const {doc,slut,antal}=kontrolleraLeder(data);
  const bin=new DataView(data.buffer,data.byteOffset,data.byteLength);
  if(bin.getUint32(slut+4,true)!==0x004e4942||bin.getUint32(slut,true)!==data.length-slut-8)
    throw Error("Ofullständig modellbuffert.");
  const las=(id:number,antal:number,vikt:boolean)=>{
    const a=doc.accessors?.[id], v=a&&doc.bufferViews?.[a.bufferView];
    if(!a||!v||a.type!=="VEC4"||a.count!==antal||a.sparse||v.buffer!==0)
      throw Error("Kontrollera ledindex och hudvikter i varje yta.");
    const bredd=a.componentType===5121?1:a.componentType===5123?2:a.componentType===5126?4:0;
    if(!bredd||(vikt?(bredd!==4)!==!!a.normalized:bredd===4||a.normalized))
      throw Error("Fel talformat för hudvikter eller ledindex.");
    const steg=v.byteStride??4*bredd, offset=a.byteOffset??0, start=v.byteOffset??0;
    if(![start,offset,steg,v.byteLength].every(x=>Number.isSafeInteger(x)&&x>=0)||
      steg<4*bredd||start+v.byteLength>data.length-slut-8||offset+(antal-1)*steg+4*bredd>v.byteLength)
      throw Error("Ofullständiga hudvikter.");
    const bas=slut+8+start+offset;
    return (i:number,j:number)=>{
      const p=bas+i*steg+j*bredd;
      if(bredd===4)return bin.getFloat32(p,true);
      return (bredd===1?bin.getUint8(p):bin.getUint16(p,true))/(vikt?(bredd===1?255:65535):1);
    };
  };
  let ytor=0,former=0;
  for(const n of doc.nodes){
    if(n.mesh==null||n.skin==null)continue;
    const leder=doc.skins![n.skin]!.joints.length;
    for(const p of doc.meshes![n.mesh]!.primitives){
      const a=p.attributes, count=doc.accessors?.[a.POSITION!]?.count;
      if(!count||!Number.isSafeInteger(count)||count<=0||a.WEIGHTS_1!=null)
        throw Error("Välj en rigg med en till fyra ledvikter per hörn.");
      const vikt=las(a.WEIGHTS_0!,count,true), led=las(a.JOINTS_0!,count,false);
      for(let i=0;i<count;i++){
        let summa=0;
        for(let j=0;j<4;j++){
          const w=vikt(i,j);
          if(!(w>=0&&w<=1)||led(i,j)>=leder)throw Error("Ogiltig hudvikt eller led.");
          summa+=w;
        }
        if(Math.abs(summa-1)>2e-6)throw Error("Hudvikterna summerar inte till ett.");
      }
      ytor++;
      former=Math.max(former,p.targets?.length??0);
    }
  }
  const info=doc.asset?.extras, prov=info?.gamesRiggprov;
  const exporterbar=!!info?.gamesGrundperson && prov===undefined;
  if(prov!==undefined){
    if(!info?.gamesGrundperson||prov?.typ!=="axel-nacke"||!prov.grund||!prov.givare||
       ![prov.grund,prov.givare].every(h=>/^[a-f0-9]{64}$/.test(h))||prov.grund===prov.givare)
      throw Error("Ogiltig källa för ledprovet.");
    const procent=prov.axelProcent??100;
    if(!Number.isInteger(procent)||procent<0||procent>100)throw Error("Ogiltig andel för axelprovet.");
    return {leder:antal,ytor,former,exporterbar,ledprov:{grund:prov.grund,givare:prov.givare,procent}};
  }
  return {leder:antal,ytor,former,exporterbar};
}

export function kontrolleraStandard(data:Uint8Array, grunddocka=false) {
  const {doc}=kontrolleraLeder(data);
  const info=doc.asset?.extras;
  const ben=doc.skins?.[0]?.joints;
  if(info?.gamesRiggprov!==undefined)throw Error("En provrigg är enbart till för jämförelse.");
  if(!info?.gamesGrundperson || doc.skins?.length!==1 || ben?.length!==games.leder.length)
    throw Error("Välj en grundperson med Games fullständiga rigg.");
  if(grunddocka && (info.gamesDocka!==games.version || !info.gamesDockaHud))
    throw Error("Bygg Games-grunddockan med npm run docka.");
  const index=new Set(ben);
  const foralder=new Map<number,number>();
  for(const i of ben)for(const barn of doc.nodes[i]!.children??[])foralder.set(barn,i);
  for(const [j,[namn,pappa]] of games.leder.entries()){
    const i=ben[j],p=foralder.get(i!);
    if(index.size!==ben.length || doc.nodes[i!]!.name!==namn ||
        (p===undefined?null:doc.nodes[p]!.name)!==pappa)
      throw Error("Kontrollera ledens namn, ordning och förälder i Games-standarden vid "+namn+".");
  }
  const mesh=doc.meshes?.[0],former=mesh?.extras?.targetNames;
  if(doc.meshes?.length!==1 || !mesh || former?.length!==games.mimik.length ||
     games.mimik.some((namn,i)=>former[i]!==namn) ||
     mesh.primitives.some(p=>p.targets?.length!==games.mimik.length))
    throw Error("Mimikens namn eller ordning avviker från Games-standarden.");
  const vanster=former.indexOf("eyeBlinkLeft"), hoger=former.indexOf("eyeBlinkRight");
  if(!mesh.primitives.some(p=>{
    const v=p.targets![vanster]?.POSITION, h=p.targets![hoger]?.POSITION;
    return v!=null && h!=null && v!==h && doc.accessors?.[v] && doc.accessors[h];
  }))throw Error("Vänster och höger blinkning behöver skilda positionsfält.");
}

export function kontrolleraLeder(data: Uint8Array) {
  const { doc, slut } = las(data);
  const namn = doc.nodes.map((n) => (n.name ?? "").replace(/^mixamorig\d*[:_]?/i, ""));
  const krav = [...standard.leder];
  const parent = new Map<number, number>();
  doc.nodes.forEach((n, i) =>
    n.children?.forEach((c) => {
      if (parent.has(c)) throw Error("Riggen har flera föräldrar för samma led.");
      parent.set(c, i);
    }),
  );
  function kedja(fran: string, till: string) {
    const fore = namn.indexOf(fran);
    let pos = namn.indexOf(till);
    const sedda = new Set<number>();
    while (parent.has(pos) && !sedda.has(pos)) {
      sedda.add(pos);
      pos = parent.get(pos)!;
      if (pos === fore) return;
    }
    throw Error("Fel ledkedja mellan " + fran + " och " + till + ".");
  }
  let saknas: string[] | undefined;
  let antal = 0;
  for (const n of doc.nodes) {
    if(n.mesh==null) continue;
    const ytor=doc.meshes?.[n.mesh]?.primitives;
    if(n.skin==null||!ytor?.length||!ytor.every(p=>p.attributes?.POSITION!=null &&
        p.attributes.WEIGHTS_0!=null&&p.attributes.JOINTS_0!=null))
      throw Error("Alla ytor behöver hudvikter kopplade till skelettet.");
    const leder = new Set(doc.skins?.[n.skin]?.joints.map((i) => namn[i]));
    const hals = standard.hals.find((k) => leder.has(k));
    const fel = krav.filter((k) => !leder.has(k));
    if (!hals) fel.push("Neck");
    if (!saknas || fel.length < saknas.length) saknas = fel;
    if (fel.length || !hals) { saknas=fel;break; }
    for (const k of [...krav, hals])
      if (namn.indexOf(k) !== namn.lastIndexOf(k)) throw Error("Tvetydigt lednamn " + k + ".");
    kedja("Hips", "Spine");
    kedja("Spine", hals);
    kedja(hals, "Head");
    for (const sida of ["Left", "Right"]) {
      kedja("Spine", sida + "Arm");
      kedja(sida + "Arm", sida + "ForeArm");
      kedja(sida + "ForeArm", sida + "Hand");
      kedja("Hips", sida + "UpLeg");
      kedja(sida + "UpLeg", sida + "Leg");
      kedja(sida + "Leg", sida + "Foot");
      for (const finger of standard.hand.fingrar) {
        const rot = sida + "Hand" + finger;
        let fore = sida + "Hand";
        for (const nr of standard.hand.styrleder) {
          kedja(fore, rot + nr);
          fore = rot + nr;
        }
        const spets = rot + standard.hand.spets;
        if (leder.has(spets)) {
          if (namn.indexOf(spets) !== namn.lastIndexOf(spets)) throw Error("Tvetydig fingerspets " + spets);
          kedja(fore, spets);
        }
      }
    }
    antal = Math.max(antal,leder.size);
  }
  if (!saknas) throw Error("Inget nät med hudvikter kopplat till skelettet.");
  if (saknas.length)
    throw Error("Saknar " + saknas.length + " leder, bland annat " + saknas.slice(0, 4).join(", ") + ".");
  const prefix = doc.nodes.some((n, i) => n.name && n.name !== namn[i]);
  if (prefix)
    doc.nodes.forEach((n, i) => {
      if (n.name) n.name = namn[i];
    });
  return { antal, prefix, doc, slut };
}

export function forScen(data: Uint8Array, utanTexturer = false) {
  const { prefix, doc, slut } = kontrolleraLeder(data);
  if (
    !prefix &&
    !utanTexturer &&
    data.buffer instanceof ArrayBuffer &&
    data.byteOffset === 0 &&
    data.byteLength === data.buffer.byteLength
  )
    return data.buffer;
  if (utanTexturer) {
    doc.materials = doc.materials?.map(() => ({}));
    delete doc.textures;
    delete doc.images;
  }
  const json = new TextEncoder().encode(JSON.stringify(doc));
  const size = Math.ceil(json.length / 4) * 4;
  const ny = new Uint8Array(20 + size + data.length - slut);
  ny.set(data.subarray(0, 20));
  ny.fill(32, 20, 20 + size);
  ny.set(json, 20);
  ny.set(data.subarray(slut), 20 + size);
  const view = new DataView(ny.buffer);
  view.setUint32(8, ny.length, true);
  view.setUint32(12, size, true);
  return ny.buffer;
}
