// Skriver en påhittad persondocka som är lika tung som en mätt, för minnesprovet:
//   node tjanster/dealerworker/prov/tung-docka.ts <fil.glb utanför repot>
//
// Den är provdockans skelett med en tät, äggformad kropp, alla ansiktsformer och stora bilder av mjukt brus. Ingen
// människa syns i den. Den görs utanför containern, så att bara minne.ts mäts. Svaret är Tungmatt som en rad JSON.
import { writeFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import { type Accessor, type Document, NodeIO, type Texture } from '@gltf-transform/core';
import { prune } from '@gltf-transform/functions';
import { MIMIK } from '@scout/innehall-rigg/format';
import { provdocka, PROVLEDER } from '@scout/prov-klick/provdocka';
import sharp from 'sharp';

export type Tungmatt = { byte: number; trianglar: number; former: number };

/** Så mycket väger de mätta persondockorna. Utanför gränserna säger minnesprovet inget om dem. */
const BYTE = { minst: 56_500_000, hogst: 76_500_000 } as const;
/** Varv runt kroppen och steg längs den. Ger tillsammans med klossarna omkring 340 000 trianglar. */
const VARV = 400;
const STEG = 424;
/**
 * Var på höjden varje del slutar. Händer, hals och huvud hålls täta i den lätta filen, så de får vara små: annars går den
 * över 100 000 trianglar.
 */
const DELAR = [
  { led: 'LeftHand', till: 0.04 },
  { led: 'Spine', till: 0.83 },
  { led: 'neck', till: 0.86 },
  { led: 'Head', till: 1 },
] as const;
const HUVUD = DELAR[2].till;
/** Varje form flyttar en rund fläck på huvudet, högst så här långt i meter. */
const FLYTT = 0.01;
const FORMER = [...MIMIK.gemensam, ...MIMIK.personextra];

/**
 * Mjukt brus: slumpade punkter, alltid desamma, förstorade till hela bilden. Så mjukt att den lätta filen ryms i 3 MB. PNG är
 * det tyngre fallet för minnet, eftersom den inte kan läsas i mindre storlek.
 */
function brus(sida: number, punkter: number, utslag: number, mitt: readonly [number, number, number]): Promise<Uint8Array> {
  let tal = sida;
  const ra = Uint8Array.from({ length: punkter * punkter * 3 }, (_, i) => {
    tal = (Math.imul(tal, 1_664_525) + 1_013_904_223) >>> 0;
    return mitt[i % 3]! + (tal / 2 ** 32 - 0.5) * utslag;
  });
  return sharp(ra, { raw: { width: punkter, height: punkter, channels: 3 } }).resize(sida, sida, { kernel: 'cubic' }).png({ adaptiveFiltering: true, compressionLevel: 3 }).toBuffer();
}

/** Lägger kroppen som filens andra yta. */
function laggKropp(dok: Document, bilder: { farg: Texture; normal: Texture; ovrig: Texture }): void {
  const rot = dok.getRoot();
  const nat = rot.listMeshes()[0]!;
  const lager = rot.listBuffers()[0]!;
  const antal = (VARV + 1) * (STEG + 1);
  const plats = new Float32Array(antal * 3);
  const normal = new Float32Array(antal * 3);
  const uv = new Float32Array(antal * 2);
  const leder = new Uint16Array(antal * 4);
  const vikter = new Float32Array(antal * 4);
  const former = FORMER.map(() => new Float32Array(antal * 3));
  const ledNr = DELAR.map(({ led, till }) => ({ till, nr: PROVLEDER.findIndex((l) => l.namn === led) }));
  for (let j = 0; j <= STEG; j++) {
    const h = j / STEG;
    const nr = ledNr.find(({ till }) => h <= till)!.nr;
    for (let i = 0; i <= VARV; i++) {
      const horn = j * (VARV + 1) + i;
      // Första och sista hörnet i varje varv ligger på samma plats men har olika bildkoordinater: en söm.
      const [a, b] = [(2 * Math.PI * (i % VARV)) / VARV, Math.PI * h];
      const pol = j === 0 || j === STEG;
      const n = pol ? [0, j === 0 ? -1 : 1, 0] : [Math.sin(b) * Math.cos(a), -Math.cos(b), Math.sin(b) * Math.sin(a)];
      plats.set([n[0]! * 0.4, 0.9 + n[1]! * 0.9, n[2]! * 0.4], horn * 3);
      normal.set(n, horn * 3);
      uv.set([i / VARV, h], horn * 2);
      leder[horn * 4] = nr;
      vikter[horn * 4] = 1;
      if (h <= HUVUD || pol) continue;
      for (const [f, flytt] of former.entries()) {
        // Fläckarna ligger jämnt runt huvudet och når en sjättedels varv åt varje håll.
        const bort = Math.abs(((i % VARV) / VARV - f / former.length + 1.5) % 1 - 0.5) * 6;
        const upp = Math.abs((h - HUVUD) / (1 - HUVUD) - 0.5) * 2;
        const kvar = 1 - Math.hypot(bort, upp);
        if (kvar > 0) flytt[horn * 3 + 1] = -FLYTT * kvar;
      }
    }
  }
  const nr = new Uint32Array(VARV * (STEG - 1) * 6);
  let fram = 0;
  for (let j = 0; j < STEG; j++) {
    for (let i = 0; i < VARV; i++) {
      const a = j * (VARV + 1) + i;
      const b = a + VARV + 1;
      for (const horn of [...(j > 0 ? [a, b, a + 1] : []), ...(j < STEG - 1 ? [a + 1, b, b + 1] : [])]) nr[fram++] = horn;
    }
  }

  const lista = (typ: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4', tal: Float32Array<ArrayBuffer> | Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>): Accessor =>
    dok.createAccessor().setBuffer(lager).setType(typ).setArray(tal);
  const material = dok
    .createMaterial('kropp')
    .setBaseColorTexture(bilder.farg)
    .setNormalTexture(bilder.normal)
    .setMetallicRoughnessTexture(bilder.ovrig);
  const yta = dok
    .createPrimitive()
    .setMaterial(material)
    .setAttribute('POSITION', lista('VEC3', plats))
    .setAttribute('NORMAL', lista('VEC3', normal))
    .setAttribute('TEXCOORD_0', lista('VEC2', uv))
    .setAttribute('JOINTS_0', lista('VEC4', leder))
    .setAttribute('WEIGHTS_0', lista('VEC4', vikter))
    .setIndices(lista('SCALAR', nr));

  // Ytorna i ett nät ska ha samma former i samma ordning. Klossarna har fem, och de andra flyttar dem inte.
  const klossar = nat.listPrimitives()[0]!;
  const egna = new Map(klossar.listTargets().map((form) => [form.getName(), form]));
  for (const form of egna.values()) klossar.removeTarget(form);
  const klosshorn = klossar.getAttribute('POSITION')!.getCount();
  for (const [f, namn] of FORMER.entries()) {
    const stilla = (): Accessor => lista('VEC3', new Float32Array(klosshorn * 3)).setSparse(true);
    klossar.addTarget(egna.get(namn) ?? dok.createPrimitiveTarget(namn).setAttribute('POSITION', stilla()));
    yta.addTarget(dok.createPrimitiveTarget(namn).setAttribute('POSITION', lista('VEC3', former[f]!).setSparse(true)));
  }
  nat.addPrimitive(yta).setWeights(FORMER.map(() => 0));
}

async function gorDockan(): Promise<{ fil: Uint8Array; matt: Tungmatt }> {
  const io = new NodeIO();
  const dok = await io.readBinary(provdocka());
  // Provdockans rörelser har fem former. Nu har dockan fler, och då stämmer de inte.
  for (const rorelse of dok.getRoot().listAnimations()) rorelse.dispose();
  const bild = async (namn: string, png: Promise<Uint8Array>): Promise<Texture> => dok.createTexture(namn).setImage(await png).setMimeType('image/png');
  const [farg, normal, ovrig] = await Promise.all([
    bild('farg', brus(8192, 256, 50, [150, 120, 100])),
    bild('normal', brus(4096, 128, 40, [128, 128, 225])),
    bild('ovrig', brus(4096, 128, 40, [128, 128, 128])),
  ]);
  laggKropp(dok, { farg, normal, ovrig });
  await dok.transform(prune({ keepLeaves: true, keepAttributes: true, keepSolidTextures: true }));
  const fil = await io.writeBinary(dok);
  const ytor = dok.getRoot().listMeshes().flatMap((nat) => nat.listPrimitives());
  return {
    fil,
    matt: {
      byte: fil.byteLength,
      trianglar: ytor.reduce((summa, yta) => summa + yta.getIndices()!.getCount() / 3, 0),
      former: Math.min(...ytor.map((yta) => yta.listTargets().length)),
    },
  };
}

async function kor(till: string | undefined): Promise<void> {
  if (!till) throw new Error('Skriv: node tjanster/dealerworker/prov/tung-docka.ts <fil.glb utanför repot>');
  const fran = relative(resolve(import.meta.dirname, '../../..'), resolve(till));
  if (!isAbsolute(fran) && !/^\.\.(?:[\\/]|$)/.test(fran)) throw new Error('Filen ligger i repot. 3D-filer läggs aldrig i Git. Välj en plats utanför.');
  const { fil, matt } = await gorDockan();
  if (matt.byte < BYTE.minst || matt.byte > BYTE.hogst) {
    throw new Error(`Dockan blev ${(matt.byte / 1e6).toFixed(1)} MB. Den ska vara mellan ${BYTE.minst / 1e6} och ${BYTE.hogst / 1e6} MB.`);
  }
  await writeFile(till, fil);
  console.log(JSON.stringify(matt));
}

if (import.meta.main) {
  try {
    await kor(process.argv[2]);
  } catch (fel) {
    console.error(fel instanceof Error ? fel.message : fel);
    process.exitCode = 1;
  }
}
