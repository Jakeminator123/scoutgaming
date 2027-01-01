// Gör en dockas 3D-fil lätt nog för en telefon: färre trianglar, mindre bilder och packade tal.
//
// Lederna och ansiktsformerna är desamma, så en bakad rörelse går att spela på den lätta dockan. Allt annat som källan bär
// följer inte med: rörelser, kort, extra uppgifter och egna namn på bilder och material. De kan peka ut en person.
// Förlaga: casino 27cce132d, studion/entre/verktyg/dealer.mjs. Omflyttningen av bildens delar är inte med här.
import { type Accessor, type Document, Logger, NodeIO, type Primitive, type Skin, type Texture } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions';
import { compactPrimitive, dedup, prune, quantize, reorder, weld } from '@gltf-transform/functions';
import type { Lage } from '@scout/innehall-rigg/bakfil';
import { LEDLISTA, MIMIK } from '@scout/innehall-rigg/format';
import { kontrolleraLeder } from '@scout/innehall-rigg/kontroll';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import sharp from 'sharp';

/** En färdig fil över någon av gränserna nekas. */
export const GRANSER = { trianglar: 100_000, bild: 2048, byte: 3_000_000 } as const;

export type Lattval = {
  readonly lage: Lage;
  /** Andelen av kroppens trianglar som blir kvar, över 0 och högst 1. Händer, hals och huvud hålls alltid minst så täta. */
  readonly kropp?: number;
  /** Färgbildens längsta sida i punkter. */
  readonly bild?: number;
};
export type Lattmatt = {
  readonly byte: number;
  readonly trianglar: number;
  readonly leder: number;
  readonly former: number;
  /** Den största bildens längsta sida. Noll utan bilder. */
  readonly storstaBild: number;
};

/** Den neutrala dockan är redan lätt och förenklas inte. Ljusa släta kläder behöver mer än en persons förval, omkring 0,4. */
const KROPP: Readonly<Record<Lage, number>> = { docka: 1, person: 0.12 };
/** Delarna i ordning. En triangel hör till den högsta delen bland sina hörn. */
const DELAR = ['kropp', 'hand', 'hals', 'huvud'] as const;
const ANDEL = { hand: 0.9, hals: 0.45, huvud: 0.92 } as const;
/** Så långt får ytan flyttas, som del av dockans största mått. */
const HOGSTA_FEL = 0.004;
/** Ett hörn som ansiktet flyttar mer än så här, som del av dockans största mått, ligger kvar. Omkring 2 mm. */
const RORLIGT = 0.0011;
/** Det som ytan ska likna förutom formen, och hur mycket det väger. */
const LIKNA = [
  { namn: 'NORMAL', bredd: 3, vikt: 0.25 },
  { namn: 'TEXCOORD_0', bredd: 2, vikt: 0.6 },
  { namn: 'COLOR_0', bredd: 3, vikt: 0.25 },
] as const;
const BILDER = {
  farg: { del: 1, kvalitet: 92 },
  normal: { del: 2, kvalitet: 80 },
  ovrig: { del: 4, kvalitet: 70 },
} as const;
const { fingrar, spets } = LEDLISTA.hand;
const FINGERTOPP = new RegExp(`^(?:Left|Right)Hand(?:${fingrar.join('|')})${spets}$`);
const FORMER: ReadonlySet<string> = new Set([...MIMIK.gemensam, ...MIMIK.personextra]);

export const utanPrefix = (namn: string): string => namn.replace(/^mixamorig\d*[:_]?/i, '');

async function skapaIo(): Promise<NodeIO> {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  return new NodeIO()
    .setLogger(new Logger(Logger.Verbosity.ERROR))
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
}

async function oppna(io: NodeIO, fil: Uint8Array): Promise<Document> {
  try {
    return await io.readBinary(fil);
  } catch (cause) {
    throw new Error('Filen går inte att läsa. Välj en hel 3D-fil som slutar på .glb.', { cause });
  }
}

type Hudyta = { readonly yta: Primitive; readonly hud: Skin };

function hudytor(dok: Document): Hudyta[] {
  return dok.getRoot().listNodes().flatMap((nod) => {
    const hud = nod.getSkin();
    const ytor = nod.getMesh()?.listPrimitives() ?? [];
    return hud ? ytor.filter((y) => y.getAttribute('JOINTS_0') && y.getAttribute('WEIGHTS_0')).map((yta) => ({ yta, hud })) : [];
  });
}

/** Bordet äger alla kort i spelet. Ett kort som ligger i dockans fil hade legat kvar på bordet. */
function taBortKort(dok: Document): void {
  for (const nod of dok.getRoot().listNodes()) {
    const nat = nod.getMesh();
    if (nat && !nod.getSkin() && [nod.getName(), nat.getName()].some((namn) => /spelkort|playing.?card/i.test(namn))) nod.dispose();
  }
}

/** Nycklarna tas bort var för sig. Annars blir källans rörelser kvar i filen som tal utan ägare. */
function taBortRorelser(dok: Document): void {
  for (const rorelse of dok.getRoot().listAnimations()) {
    for (const nycklar of rorelse.listSamplers()) {
      nycklar.getInput()?.dispose();
      nycklar.getOutput()?.dispose();
      nycklar.dispose();
    }
    for (const kanal of rorelse.listChannels()) kanal.dispose();
    rorelse.dispose();
  }
}

/** Extra uppgifter och egna namn bort. Ledernas och formernas namn är de enda som någon läser. */
function taBortUppgifter(dok: Document): void {
  const rot = dok.getRoot();
  for (const tillagg of rot.listExtensionsUsed()) if (tillagg.extensionName === 'KHR_xmp_json_ld') tillagg.dispose();
  for (const kamera of rot.listCameras()) kamera.dispose();
  const uppgifter = rot.getAsset();
  for (const nyckel of ['extras', 'copyright', 'generator'] as const) delete uppgifter[nyckel];
  // En fingertopp kan sitta utanför skelettets lista. Den är också en led.
  const leder = new Set([
    ...rot.listSkins().flatMap((hud) => hud.listJoints()),
    ...rot.listNodes().filter((nod) => FINGERTOPP.test(utanPrefix(nod.getName()))),
  ]);
  for (const nod of rot.listNodes()) if (!leder.has(nod)) nod.setName(nod.getMesh() ? 'docka' : '');
  const utanNamn = [...rot.listScenes(), ...rot.listSkins(), ...rot.listMeshes(), ...rot.listAccessors(), ...rot.listBuffers()];
  for (const del of utanNamn) del.setName('');
  rot.listMaterials().forEach((material, i) => material.setName(`material-${i + 1}`));
  const ytor = rot.listMeshes().flatMap((nat) => nat.listPrimitives());
  const allt = [rot, ...utanNamn, ...rot.listNodes(), ...rot.listMaterials(), ...rot.listTextures(), ...ytor, ...ytor.flatMap((y) => y.listTargets())];
  for (const del of allt) del.setExtras({});
}

/** Bara formerna i MIMIK blir kvar, i källans ordning, och bara det de gör med ytans läge. Namnen skrivs ur formerna själva. */
function gallraFormer(dok: Document): void {
  for (const nat of dok.getRoot().listMeshes()) {
    for (const yta of nat.listPrimitives()) {
      for (const form of yta.listTargets()) {
        if (!FORMER.has(form.getName())) {
          yta.removeTarget(form);
          form.dispose();
          continue;
        }
        for (const slag of form.listSemantics()) if (slag !== 'POSITION') form.setAttribute(slag, null);
      }
    }
    nat.setWeights((nat.listPrimitives()[0]?.listTargets() ?? []).map(() => 0));
  }
  for (const nod of dok.getRoot().listNodes()) nod.setWeights([]);
}

/** Talen som flyttal, de `bredd` första i varje hörn. */
function flyttal(lista: Accessor, bredd: number): Float32Array {
  const ut = new Float32Array(lista.getCount() * bredd);
  const horn: number[] = [];
  for (let i = 0; i < lista.getCount(); i++) {
    lista.getElement(i, horn);
    for (let k = 0; k < bredd; k++) ut[i * bredd + k] = horn[k]!;
  }
  return ut;
}

const hornNr = (yta: Primitive): Uint32Array => new Uint32Array(yta.getIndices()!.getArray()!);

/** Ytans storlek i kvadrat. Antalet trianglar säger inget: hår och ögon kan ha fler än kroppen. */
function storlek(yta: Primitive): number {
  const p = flyttal(yta.getAttribute('POSITION')!, 3);
  const nr = hornNr(yta);
  let summa = 0;
  for (let i = 0; i < nr.length; i += 3) {
    const [a, b, c] = [nr[i]! * 3, nr[i + 1]! * 3, nr[i + 2]! * 3];
    const [ux, uy, uz] = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!];
    const [vx, vy, vz] = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!];
    summa += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  return summa;
}

/** Vilken del varje led hör till. Det som sitter på handen eller huvudet, som fingrar, käke och ögon, hör dit. */
function ledensDel(hud: Skin): number[] {
  const leder = hud.listJoints();
  const egen = (namn: string): number => {
    if (namn === 'Head') return 3;
    if (LEDLISTA.hals.includes(namn)) return 2;
    return namn === 'LeftHand' || namn === 'RightHand' ? 1 : 0;
  };
  return leder.map((led) => {
    for (let nod: typeof led | null = led; nod; nod = nod.getParentNode()) {
      const del = egen(utanPrefix(nod.getName()));
      if (del > 0) return del;
    }
    return 0;
  });
}

/** Varje hörn hör till den del där leden med störst vikt sitter. */
function hornensDel({ yta, hud }: Hudyta): Uint8Array {
  const avLed = ledensDel(hud);
  const leder = yta.getAttribute('JOINTS_0')!;
  const vikter = flyttal(yta.getAttribute('WEIGHTS_0')!, 4);
  const fyra: number[] = [];
  return Uint8Array.from({ length: leder.getCount() }, (_, i) => {
    leder.getElement(i, fyra);
    const v = vikter.subarray(i * 4, i * 4 + 4);
    return avLed[fyra[v.indexOf(Math.max(...v))]!] ?? 0;
  });
}

/** Hörnen som ansiktsformerna flyttar. De ligger kvar, annars blir mun och ögonlock kantiga. */
function lasMimiken(yta: Primitive, lasta: Uint8Array, minst: number): void {
  for (const form of yta.listTargets()) {
    const lista = form.getAttribute('POSITION');
    if (!lista) continue;
    const flytt = flyttal(lista, 3);
    for (let i = 0; i < lasta.length; i++) if (Math.hypot(flytt[i * 3]!, flytt[i * 3 + 1]!, flytt[i * 3 + 2]!) > minst) lasta[i] = 1;
  }
}

/** Hörnen där två delar möts. Hörn på samma plats låses ihop, annars spricker ytan där bilden eller normalen har en söm. */
function lasGranserna(delar: readonly Uint32Array[], sammaPlats: Uint32Array, lasta: Uint8Array): void {
  const finnsI = new Uint8Array(lasta.length);
  delar.forEach((del, nr) => {
    for (const horn of del) finnsI[sammaPlats[horn]!]! |= 1 << nr;
  });
  for (let i = 0; i < lasta.length; i++) {
    const bitar = finnsI[sammaPlats[i]!]!;
    if ((bitar & (bitar - 1)) !== 0) lasta[i] = 1;
  }
}

/** Kroppen blir gles, och händer, hals och huvud hålls tätare. Andra ytor rörs inte. */
function forenkla(dok: Document, kropp: { yta: Primitive; hud: Skin }, andel: number): void {
  const { yta } = kropp;
  const nr = hornNr(yta);
  const platser = flyttal(yta.getAttribute('POSITION')!, 3);
  const antal = platser.length / 3;
  const del = hornensDel(kropp);
  const delar = DELAR.map((_, d) => {
    const ut: number[] = [];
    for (let i = 0; i < nr.length; i += 3) {
      const tre = [nr[i]!, nr[i + 1]!, nr[i + 2]!] as const;
      if (Math.max(del[tre[0]]!, del[tre[1]]!, del[tre[2]]!) === d) ut.push(...tre);
    }
    return Uint32Array.from(ut);
  });

  const lasta = new Uint8Array(antal);
  lasMimiken(yta, lasta, RORLIGT * MeshoptSimplifier.getScale(platser, 3));
  lasGranserna(delar, MeshoptSimplifier.generatePositionRemap(platser, 3), lasta);

  const likna = LIKNA.flatMap(({ namn, bredd, vikt }) => {
    const lista = yta.getAttribute(namn);
    return lista ? [{ tal: flyttal(lista, bredd), bredd, vikt }] : [];
  });
  const bredd = likna.reduce((summa, l) => summa + l.bredd, 0);
  const egenskaper = new Float32Array(antal * bredd);
  let fran = 0;
  for (const l of likna) {
    for (let i = 0; i < antal; i++) egenskaper.set(l.tal.subarray(i * l.bredd, (i + 1) * l.bredd), i * bredd + fran);
    fran += l.bredd;
  }
  const vikter = likna.flatMap((l) => Array.from({ length: l.bredd }, () => l.vikt));

  const nya = delar.map((trianglar, d) => {
    const namn = DELAR[d]!;
    const kvar = namn === 'kropp' ? andel : Math.max(andel, ANDEL[namn]);
    const mal = Math.floor((trianglar.length * kvar) / 3) * 3;
    if (mal >= trianglar.length) return trianglar;
    return MeshoptSimplifier.simplifyWithAttributes(trianglar, platser, 3, egenskaper, bredd, vikter, lasta, mal, HOGSTA_FEL)[0];
  });
  const alla = new Uint32Array(nya.reduce((summa, t) => summa + t.length, 0));
  let plats = 0;
  for (const t of nya) {
    alla.set(t, plats);
    plats += t.length;
  }
  yta.setIndices(dok.createAccessor().setType('SCALAR').setArray(alla));
  // Tar bort hörnen som ingen triangel längre har, också i ansiktsformerna. Ytor som delade tal med kroppen behåller sina.
  compactPrimitive(yta);
}

/** Färgen får full storlek, normalerna hälften och resten en fjärdedel. Källans storlek läses ur bilden, och den förstoras aldrig. */
async function krympBilder(dok: Document, sida: number): Promise<void> {
  const material = dok.getRoot().listMaterials();
  const farger = new Set<Texture | null>(material.flatMap((m) => [m.getBaseColorTexture(), m.getEmissiveTexture()]));
  const normaler = new Set<Texture | null>(material.map((m) => m.getNormalTexture()));
  for (const [i, bild] of dok.getRoot().listTextures().entries()) {
    const kalla = bild.getImage();
    if (!kalla) {
      bild.dispose();
      continue;
    }
    const slag = farger.has(bild) ? 'farg' : normaler.has(bild) ? 'normal' : 'ovrig';
    const hogst = Math.max(1, Math.floor(sida / BILDER[slag].del));
    const webp = await sharp(kalla)
      .resize(hogst, hogst, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: BILDER[slag].kvalitet, smartSubsample: true, effort: 5 })
      .toBuffer();
    bild.setImage(new Uint8Array(webp)).setMimeType('image/webp').setName(`bild-${i + 1}-${slag}`).setURI('');
  }
  if (dok.getRoot().listTextures().length > 0) dok.createExtension(EXTTextureWebP).setRequired(true);
}

/** Måtten på en färdig fil, lästa ur filen själv. */
async function mat(io: NodeIO, fil: Uint8Array): Promise<Lattmatt> {
  const rot = (await io.readBinary(fil)).getRoot();
  const ytor = rot.listNodes().flatMap((nod) => nod.getMesh()?.listPrimitives() ?? []);
  return {
    byte: fil.byteLength,
    trianglar: ytor.reduce((summa, y) => summa + (y.getIndices() ?? y.getAttribute('POSITION')!).getCount() / 3, 0),
    leder: kontrolleraLeder(fil).antal,
    former: Math.max(0, ...ytor.map((y) => y.listTargets().length)),
    storstaBild: Math.max(0, ...rot.listTextures().flatMap((bild) => bild.getSize() ?? [Infinity])),
  };
}

const tusental = (n: number): string => String(n).replace(/\B(?=(\d{3})+$)/g, ' ');
const megabyte = (n: number): string => (n / 1e6).toFixed(2).replace('.', ',');

function provaGranser({ trianglar, storstaBild, byte }: Lattmatt): void {
  const brister: string[] = [];
  if (trianglar > GRANSER.trianglar) {
    brister.push(`Dockan har ${tusental(trianglar)} trianglar. Den får ha högst ${tusental(GRANSER.trianglar)}.`);
  }
  if (storstaBild > GRANSER.bild) brister.push(`En bild är ${storstaBild} punkter. Den får vara högst ${GRANSER.bild}.`);
  if (byte > GRANSER.byte) brister.push(`Filen är ${megabyte(byte)} MB. Den får vara högst ${GRANSER.byte / 1e6} MB.`);
  if (brister.length > 0) throw new Error(brister.join('\n'), { cause: FOR_TUNG });
}

const FOR_TUNG = Symbol('för tung');
/** Är felet ur `lattaDocka` ett nej om gränserna, och inte om filen? */
export const arForTung = (fel: unknown): boolean => fel instanceof Error && fel.cause === FOR_TUNG;

/** Gör dockan lätt. Kastar ett fel som säger vad som är fel om filen inte duger eller hamnar över en gräns. */
export async function lattaDocka(fil: Uint8Array, val: Lattval): Promise<{ fil: Uint8Array; matt: Lattmatt }> {
  const { lage, kropp: andel = KROPP[lage], bild = GRANSER.bild } = val;
  if (!(andel > 0 && andel <= 1)) throw new Error('Andelen för kroppen ska vara över 0 och högst 1.');
  if (!(Number.isInteger(bild) && bild > 0)) throw new Error('Bildens storlek ska vara ett helt antal punkter.');
  const io = await skapaIo();
  const dok = await oppna(io, fil);
  if (lage === 'docka' && dok.getRoot().listTextures().length > 0) {
    throw new Error('Den neutrala dockan har inga bilder, men filen har det. Välj läget person.');
  }
  taBortKort(dok);
  taBortRorelser(dok);
  gallraFormer(dok);
  taBortUppgifter(dok);
  await dok.transform(weld());

  const kropp = hudytor(dok).map((h) => ({ ...h, storlek: storlek(h.yta) })).sort((a, b) => b.storlek - a.storlek)[0];
  if (!kropp) throw new Error('Filen har ingen yta som sitter fast i ett skelett.');
  forenkla(dok, kropp, andel);

  // Fingertopparna är tomma leder och ska vara kvar.
  await dok.transform(prune({ keepLeaves: true, keepSolidTextures: true }), dedup());
  await krympBilder(dok, bild);
  // Handen ligger 0,05 mm över filten. Med 16 bitar flyttas den högst 0,03 mm. Hudvikter med 8 bitar flyttade den 0,4 mm.
  await dok.transform(
    reorder({ encoder: MeshoptEncoder }),
    quantize({ quantizePosition: 16, quantizeTexcoord: 14, quantizeNormal: 10, quantizeWeight: 16 }),
  );
  dok
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  const latt = await io.writeBinary(dok);
  const matt = await mat(io, latt);
  provaGranser(matt);
  return { fil: latt, matt };
}
