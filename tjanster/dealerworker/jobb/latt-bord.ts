// Gör bordets 3D-fil lätt nog för en telefon:
//   node tjanster/dealerworker/jobb/latt-bord.ts <casinos standardbord_live.glb> <mapp utanför repot>
//
// Skriver bord.glb i mappen. Filen följer Bordsmaterial i innehall/bord/format.ts: ett nät per material, filten på y = 0 och
// ingen färgbild på den. Filen prövas mot MATT innan den skrivs, och den läggs aldrig i Git.
// Förlaga: casino 27cce132d, studion/entre/verktyg/bord.mjs och färgerna i studion/entre/scen.mjs.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { ColorUtils, type Document, Logger, type Material, NodeIO, type Primitive, type vec2, type vec3 } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions';
import { clearNodeParent, clearNodeTransform, dedup, joinPrimitives, prune, quantize, reorder, weld } from '@gltf-transform/functions';
import type { Bordsmaterial } from '@scout/innehall-bord/format';
import { HOGSTA_BORDSFIL } from '@scout/innehall-bord/kontroll';
import { MATT } from '@scout/innehall-bord/matt';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { MeshoptEncoder } from 'meshoptimizer/encoder';
import sharp from 'sharp';

const HOGSTA_BILD = 1024;

/** Källans origo ligger på golvet under dealerns kant. Så långt ska den punkten flyttas till bordets koordinater. */
const FLYTT: vec3 = [0, -1.05, MATT.filt.bakkant];
/** Källans namn på materialen. Bara delar som heter bord_ följer med, så kort, sko, slask och markeringar faller bort. */
const MATERIAL: Readonly<Record<string, Bordsmaterial>> = { filt: 'filt', lader_brun: 'lader', tra_valnot: 'tra', massing: 'massing' };
const BORDETS_DEL = /^bord_/;

const linjar = (hex: number): vec3 => ColorUtils.hexToFactor(hex, [0, 0, 0]);
const LIME = linjar(0xd6ff3a);

/** Casinos utseende. Filten och träet får sin färg i scenen. */
const UTSEENDE: Readonly<Record<Bordsmaterial, (m: Material) => void>> = {
  filt: (m) => m.setBaseColorTexture(null).setBaseColorFactor([1, 1, 1, 1]).setNormalScale(0.5),
  lader: (m) => m.setBaseColorFactor([...linjar(0x34383b), 1]).setRoughnessFactor(0.55),
  tra: () => undefined,
  massing: (m) =>
    m
      .setBaseColorFactor([...LIME, 1])
      .setEmissiveFactor([LIME[0] * 0.55, LIME[1] * 0.55, LIME[2] * 0.55])
      .setMetallicFactor(0)
      .setRoughnessFactor(0.5),
};

async function skapaIo(): Promise<NodeIO> {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
  return new NodeIO()
    .setLogger(new Logger(Logger.Verbosity.ERROR))
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
}

/** Bordets delar i bordets koordinater, sorterade efter material. Allt annat lämnas kvar och städas bort sedan. */
function samlaDelar(dok: Document): Map<Bordsmaterial, Primitive[]> {
  const delar = new Map<Bordsmaterial, Primitive[]>();
  for (const nod of dok.getRoot().listNodes().filter((n) => n.getMesh() && BORDETS_DEL.test(n.getName()))) {
    clearNodeParent(nod);
    const [x, y, z] = nod.getTranslation();
    clearNodeTransform(nod.setTranslation([x + FLYTT[0], y + FLYTT[1], z + FLYTT[2]]));
    for (const yta of nod.getMesh()!.listPrimitives()) {
      const kallnamn = yta.getMaterial()?.getName() ?? '';
      const namn = Object.hasOwn(MATERIAL, kallnamn) ? MATERIAL[kallnamn] : undefined;
      if (!namn) throw new Error(`Delen ${nod.getName()} har materialet "${kallnamn}", som inte hör till bordet.`);
      delar.set(namn, [...(delar.get(namn) ?? []), yta]);
    }
  }
  return delar;
}

/** Ett nät av alla ytor med samma material. En yta utan bildkoordinater får noll, så att den går att slå ihop med de andra. */
function slaIhop(dok: Document, ytor: readonly Primitive[], namn: Bordsmaterial): Primitive {
  const medBild = ytor.find((yta) => yta.getAttribute('TEXCOORD_0'));
  const material = (medBild ?? ytor[0])!.getMaterial()!;
  for (const yta of ytor) {
    yta.setMaterial(material);
    if (medBild && !yta.getAttribute('TEXCOORD_0')) {
      const antal = yta.getAttribute('POSITION')!.getCount();
      yta.setAttribute('TEXCOORD_0', dok.createAccessor().setType('VEC2').setArray(new Float32Array(antal * 2)));
    }
  }
  UTSEENDE[namn](material.setName(namn).setExtras({}));
  const hel = joinPrimitives([...ytor]);
  if (namn === 'filt') vandUppat(hel);
  return hel;
}

/** Källans filt vänder nedåt. Då räknas ljuset och filtens struktur från fel håll. */
function vandUppat(filt: Primitive): void {
  const platser = filt.getAttribute('POSITION')!;
  const nummer = filt.getIndices()!;
  const horn = (i: number): vec3 => platser.getElement(nummer.getScalar(i), [0, 0, 0]);
  for (let i = 0; i < nummer.getCount(); i += 3) {
    if (ytaUppifran([[horn(i), horn(i + 1), horn(i + 2)]]) >= 0) continue;
    const sista = nummer.getScalar(i + 2);
    nummer.setScalar(i + 2, nummer.getScalar(i + 1)).setScalar(i + 1, sista);
  }
  const normaler = filt.getAttribute('NORMAL')!;
  for (let i = 0; i < normaler.getCount(); i++) normaler.setElement(i, [0, 1, 0]);
}

/** Bilderna som syns på nära håll får full storlek, resten hälften. */
async function krympBilder(material: Material): Promise<void> {
  const stor = material.getName() === 'filt' || material.getName() === 'lader';
  const bilder = [
    { bild: material.getBaseColorTexture(), sort: 'farg', sida: stor ? HOGSTA_BILD : HOGSTA_BILD / 2 },
    { bild: material.getNormalTexture(), sort: 'normal', sida: stor ? HOGSTA_BILD : HOGSTA_BILD / 2 },
    { bild: material.getMetallicRoughnessTexture(), sort: 'matthet', sida: HOGSTA_BILD / 2 },
  ];
  for (const { bild, sort, sida } of bilder) {
    if (!bild) continue;
    const byte = await sharp(bild.getImage()!)
      .resize(sida, sida, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78, effort: 5 })
      .toBuffer();
    bild.setImage(new Uint8Array(byte)).setMimeType('image/webp').setName(`${material.getName()}-${sort}`).setURI('');
  }
}

/** Gör filen lätt. Kastar ett fel som säger allt som är fel om resultatet inte går att använda. */
export async function lattaBord(kalla: Uint8Array): Promise<Uint8Array> {
  const io = await skapaIo();
  const dok = await io.readBinary(kalla);
  const rot = dok.getRoot();
  await dok.transform(weld());
  const delar = samlaDelar(dok);
  const gamla = [...rot.listScenes(), ...rot.listNodes(), ...rot.listMeshes(), ...rot.listAnimations(), ...rot.listSkins()];
  const scen = dok.createScene('bord');
  for (const [namn, ytor] of delar) {
    scen.addChild(dok.createNode(namn).setMesh(dok.createMesh(namn).addPrimitive(slaIhop(dok, ytor, namn))));
  }
  rot.setDefaultScene(scen);
  for (const del of gamla) del.dispose();
  await dok.transform(prune());
  for (const material of rot.listMaterials()) await krympBilder(material);
  if (rot.listTextures().length > 0) dok.createExtension(EXTTextureWebP).setRequired(true);
  // 16 bitar är 0,02 mm på bordets bredd. Filten ligger då kvar på y = 0.
  await dok.transform(dedup(), reorder({ encoder: MeshoptEncoder }), quantize({ quantizePosition: 16 }));
  dok
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  const fil = await io.writeBinary(dok);
  const brister = await provaBordsfil(fil);
  if (brister.length > 0) throw new Error(`Bordet går inte att använda.\n${brister.join('\n')}`);
  return fil;
}

export type Bordsyta = { readonly material: string; readonly horn: readonly vec3[]; readonly trianglar: readonly (readonly [vec3, vec3, vec3])[] };

/** Läser en färdig fil: varje nät med alla hörn i bordets koordinater, och trianglarna i filens ordning. */
export async function lasBord(fil: Uint8Array): Promise<{ dok: Document; ytor: readonly Bordsyta[] }> {
  const dok = await (await skapaIo()).readBinary(fil);
  const ytor = dok.getRoot().listNodes().flatMap((nod) => {
    const m = nod.getWorldMatrix();
    return (nod.getMesh()?.listPrimitives() ?? []).map((yta): Bordsyta => {
      const platser = yta.getAttribute('POSITION')!;
      const horn = Array.from({ length: platser.getCount() }, (_, i): vec3 => {
        const [x, y, z] = platser.getElement(i, [0, 0, 0]);
        return [
          m[0] * x + m[4] * y + m[8] * z + m[12],
          m[1] * x + m[5] * y + m[9] * z + m[13],
          m[2] * x + m[6] * y + m[10] * z + m[14],
        ];
      });
      const nummer = yta.getIndices()?.getArray() ?? horn.map((_, i) => i);
      const trianglar = Array.from({ length: nummer.length / 3 }, (_, i): [vec3, vec3, vec3] => [
        horn[nummer[i * 3]!]!,
        horn[nummer[i * 3 + 1]!]!,
        horn[nummer[i * 3 + 2]!]!,
      ]);
      return { material: yta.getMaterial()?.getName() ?? '', horn, trianglar };
    });
  });
  return { dok, ytor };
}

/** Trianglarnas yta sedd uppifrån. En triangel som vänder nedåt drar ifrån. */
function ytaUppifran(trianglar: readonly (readonly [vec3, vec3, vec3])[]): number {
  return trianglar.reduce((summa, [a, b, c]) => summa + ((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])) / 2, 0);
}

const granser = (horn: readonly vec3[], axel: 0 | 1 | 2): vec2 =>
  horn.reduce<vec2>(([lagst, hogst], p) => [Math.min(lagst, p[axel]), Math.max(hogst, p[axel])], [Infinity, -Infinity]);

/** Filten är MATT.filt, och hyllan bakom dealerns kant. Källans båge stämmer på 2 mm mot den uppmätta. */
function provaFilt({ horn, trianglar }: Bordsyta): string[] {
  const { filt, hylla } = MATT;
  const brister: string[] = [];
  const mm = 0.001;
  if (horn.some((p) => Math.abs(p[1]) > 0.2 * mm)) brister.push('Filten ligger inte på y = 0.');
  const utanfor = horn.some(([x, , z]) =>
    z >= filt.bakkant - 0.2 * mm
      ? Math.hypot(x - filt.mitt[0], z - filt.mitt[2]) > filt.radie + 2 * mm
      : x > hylla.kant || z < filt.bakkant - hylla.djup,
  );
  if (utanfor) brister.push('Filten når utanför måtten.');
  // Halvcirkeln, utan remsan mellan cirkelns mitt och den raka kanten.
  const { radie: r } = filt;
  const d = filt.bakkant - filt.mitt[2];
  const hel = (Math.PI * r * r) / 2 - d * Math.sqrt(r * r - d * d) - r * r * Math.asin(d / r);
  const tackt = ytaUppifran(trianglar.filter((t) => t.every((p) => p[2] >= filt.bakkant - 0.2 * mm)));
  if (Math.abs(tackt / hel - 1) > 0.01) brister.push('Filten täcker inte måtten, eller vänder nedåt.');
  return brister;
}

/** Läderkanten är som i MATT.sarg: samma höjd, och lika långt utanför filten på båda sidor. */
function provaLader(horn: readonly vec3[]): string[] {
  const { filt, sarg } = MATT;
  const brister: string[] = [];
  const topp = granser(horn, 1)[1];
  if (Math.abs(topp - sarg.over) > 0.0015) brister.push(`Läderkanten är ${(topp * 1000).toFixed(1)} mm hög. Den ska vara ${sarg.over * 1000} mm.`);
  const [vanster, hoger] = granser(horn, 0);
  const halv = filt.radie + sarg.bredd;
  if (Math.abs(vanster - filt.mitt[0] + halv) > 0.003 || Math.abs(hoger - filt.mitt[0] - halv) > 0.003) {
    brister.push('Läderkanten har fel bredd eller ligger fel i sidled.');
  }
  return brister;
}

/** Prövar en färdig bordsfil. Varje brist är en mening, och en tom lista betyder godkänt. */
export async function provaBordsfil(fil: Uint8Array): Promise<readonly string[]> {
  const brister: string[] = [];
  if (fil.byteLength > HOGSTA_BORDSFIL) {
    brister.push(`Filen är ${(fil.byteLength / 1e6).toFixed(2)} MB. Den får vara högst ${HOGSTA_BORDSFIL / 1e6} MB.`);
  }
  const { dok, ytor } = await lasBord(fil);
  const rot = dok.getRoot();
  const tillatna = new Set<string>(Object.values(MATERIAL));
  for (const { material, horn } of ytor) {
    if (!tillatna.has(material)) brister.push(`Materialet "${material}" hör inte till bordet.`);
    if (granser(horn, 1)[1] > MATT.sarg.over + 0.0015) brister.push(`Något av "${material}" sticker upp över läderkanten.`);
  }
  if (new Set(ytor.map(({ material }) => material)).size < ytor.length) brister.push('Ett material finns i fler än ett nät.');
  const filt = ytor.find(({ material }) => material === 'filt');
  if (filt) brister.push(...provaFilt(filt));
  else brister.push('Filten saknas.');
  if (rot.listMaterials().some((m) => m.getName() === 'filt' && m.getBaseColorTexture())) brister.push('Filten har en egen färgbild.');
  const lader = ytor.find(({ material }) => material === 'lader');
  if (lader) brister.push(...provaLader(lader.horn));
  for (const bild of rot.listTextures()) {
    if (bild.getMimeType() !== 'image/webp' || Math.max(...(bild.getSize() ?? [Infinity])) > HOGSTA_BILD) {
      brister.push(`Bilden "${bild.getName()}" ska vara WebP på högst ${HOGSTA_BILD} punkter.`);
    }
  }
  return brister;
}

/** Det som avgör hur tungt bordet är att visa. Bilderna räknas uppackade, med alla mindre storlekar. */
async function vagBord(fil: Uint8Array): Promise<{ trianglar: number; ritanrop: number; bilder: number; bildminne: number }> {
  const { dok, ytor } = await lasBord(fil);
  const bilder = dok.getRoot().listTextures().map((bild): vec2 => bild.getSize() ?? [0, 0]);
  return {
    trianglar: ytor.reduce((summa, { trianglar }) => summa + trianglar.length, 0),
    ritanrop: ytor.length,
    bilder: bilder.length,
    bildminne: bilder.reduce((summa, [b, h]) => summa + (b * h * 4 * 4) / 3, 0),
  };
}

async function kor(kalla: string | undefined, mapp: string | undefined): Promise<void> {
  if (!kalla || !mapp) throw new Error('Skriv: node tjanster/dealerworker/jobb/latt-bord.ts <standardbord_live.glb> <mapp utanför repot>');
  const fran = relative(resolve(import.meta.dirname, '../../..'), resolve(mapp));
  if (!isAbsolute(fran) && !/^\.\.(?:[\\/]|$)/.test(fran)) throw new Error('Mappen ligger i repot. 3D-filer läggs aldrig i Git. Välj en mapp utanför.');
  const fil = await lattaBord(await readFile(kalla));
  await mkdir(mapp, { recursive: true });
  await writeFile(join(mapp, 'bord.glb'), fil);
  const { trianglar, ritanrop, bilder, bildminne } = await vagBord(fil);
  console.log(
    `bord.glb är skriven: ${(fil.byteLength / 1e6).toFixed(2)} MB, ${trianglar} trianglar, ${ritanrop} ritanrop, ${bilder} bilder som tar ${(bildminne / 1e6).toFixed(1)} MB i minnet.`,
  );
}

if (import.meta.main) {
  try {
    await kor(process.argv[2], process.argv[3]);
  } catch (fel) {
    console.error(fel instanceof Error ? fel.message : fel);
    process.exitCode = 1;
  }
}
