// Skriver facit.ts: var provdockans leder hamnar när games egen kod ställer den, i tre lägen. facit.test.ts jämför speglingen med det.
//
//   node innehall/rigg/prov/gor-facit.ts <mapp med games>
//
// Körs efter ta-in.ts, när games har ändrats. Kommandot jämför också figur/bordet.ts med källan, där två tal är riggens egna.
// Skiljer något skrivs inget facit. Mappen med games ändras inte: koden körs i en tillfällig kopia. Den skriver bara ut tal hit.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROVSPAR, provdocka, type Provhand, type SparId } from '@scout/prov-klick/provdocka';
import type { dealerlage, Spar } from '../figur/index.ts';
import { CARD, LIVE, LIVE_CAMERA, liveShoeCard } from '../figur/bordet.ts';
import handprofiler from '../handprofiler.json' with { type: 'json' };

export type Ruta = Spar['frames'][number];
type Lage = ReturnType<typeof dealerlage>;
/** En pose som facit räknas på. `lage` är det som läggs till när dockan är en person. */
export type Provpose = { namn: string; hoft: number[]; ruta: Ruta; lage: Lage };
/**
 * Dockan som den är, samma docka läst som en person med egna händer, och en grundperson efter games standard:
 * fingrarna slutar i ändmarkörer, handprofilen är naturlig, en pose har kantstöd och en har höger hand i stöd vid sargen.
 */
export const LAGEN = ['docka', 'person', 'grundperson'] as const;
export type Lagesnamn = (typeof LAGEN)[number];
/** Per läge, pose och led: x, y och z i meter. */
export type Facit = Record<Lagesnamn, Record<string, Record<string, number[]>>>;

/** Tretton leder från hjässa till fot. Three tar bort punkten ur ögats namn. */
export const FACITLEDER = [
  'Hips', 'Spine2', 'eyeL', 'LeftArm', 'LeftForeArm', 'LeftForeArmTwist2', 'LeftHand', 'LeftHandThumb3', 'LeftHandIndex3', 'LeftHandMiddle3',
  'RightForeArm', 'RightHandIndex3', 'RightFoot',
] as const;
/** Punkten som mäts sitter 1 cm ut från leden åt tre håll. Då syns det också om leden bara har vridits. */
export const UTANFOR = [0.01, 0.01, 0.01] as const;
/** Grundpersonen mäts också i tre fingrar på höger hand: den vilande handen böjs av egen kod, och lillfingret för sig. */
const GRUNDPERSONENS_LEDER = [...FACITLEDER, 'RightHandThumb3', 'RightHandMiddle3', 'RightHandPinky3'] as const;
export const PERSON = { person: true, provLangdCm: 173 } as const;
const PLATTFORM_CM = 8;

const arm = ({ axel, armbage, handled, punkter }: Provhand) =>
  ({ s: [...axel], e: [...armbage], w: [...handled], p: punkter.map((p) => [...p]) });

/** En ruta ur ett provspår, skriven som games skriver den. */
export function rutaUr(id: SparId, nr: number): Ruta {
  const r = PROVSPAR[id].rutor[nr]!;
  return {
    R: arm(r.hoger), L: arm(r.vanster), h: [...r.huvud], g: [...r.blick],
    card: r.kort && { c: [...r.kort.mitt], l: [...r.kort.langs], n: [...r.kort.normal] },
  };
}

/** Vänster hand flyttad så att långfingrets spets nuddar nästa kort i skon, med kortet i handen. */
function vidSkon(): Ruta {
  const ruta = rutaUr('ge-kort', 15);
  const { centre, long, out } = liveShoeCard();
  const flytt = centre.map((v, i) => v - ruta.L.p[12]![i]!);
  const flyttad = (p: number[]) => p.map((v, i) => v + flytt[i]!);
  return {
    ...ruta,
    L: { ...ruta.L, e: flyttad(ruta.L.e), w: flyttad(ruta.L.w), p: ruta.L.p.map(flyttad) },
    card: { c: centre, l: long, n: out.map((v) => -v) },
  };
}

/** Båda händerna platt på filten, så att de räknas som vilande och fingrarna läggs mot filten. */
function platta(): Ruta {
  const ruta = rutaUr('vila', 0);
  const platt = ({ s, e, w, p }: Ruta['L']) => {
    const [x, , z] = w as [number, number, number];
    return { s, e, w: [x, 0.019, z], p: p.map(([px, , pz], i) => [px!, i ? 0.0095 : 0.019, pz!]) };
  };
  return { ...ruta, R: platt(ruta.R), L: platt(ruta.L) };
}

/** Pekfingrets spets i meter över filten och in från kortets kortsida, och hur mycket av stödet fingret bär. */
const KANTSTOD = { over: 0.006, in: 0.004, vikt: 0.6 } as const;
/** Kortet platt på filten och höger pekfinger strax över dess kant, som när kortet ska vändas. Pekfingret bär stödet. */
function motKanten(): Ruta {
  const ruta = rutaUr('ge-kort', 31);
  const spets = ruta.R.p[8]!;
  const flyttad = (p: number[]) => [p[0]!, p[1]! + KANTSTOD.over - spets[1]!, p[2]!];
  return {
    ...ruta,
    R: { ...ruta.R, w: flyttad(ruta.R.w), p: ruta.R.p.map(flyttad), kantstod: KANTSTOD.vikt },
    card: { c: [spets[0]!, CARD.thickness / 2, spets[2]! - CARD.height / 2 + KANTSTOD.in], l: [0, 0, 1], n: [0, 1, 0] },
  };
}

/** Händerna platt på filten, med höger handled rakt över filtens bakkant. Där stöder handen mot sargen, och handens egen kod böjer fingrarna. */
function vidKanten(): Ruta {
  const ruta = platta();
  const flyttad = ([x, y, z]: number[]) => [x!, y!, z! + LIVE.felt.edgeZ - ruta.R.w[2]!];
  return { ...ruta, R: { ...ruta.R, e: flyttad(ruta.R.e), w: flyttad(ruta.R.w), p: ruta.R.p.map(flyttad) } };
}

const pose = (namn: string, ruta: Ruta, vansterLyftCm = 0): Provpose => ({
  namn, ruta, hoft: [...PROVSPAR.vila.hoft],
  lage: { anpassning: 'individuell', roll: 'staende-dealer', plattformCm: PLATTFORM_CM, vansterLyftCm },
});

export function provposer(): Provpose[] {
  return [
    pose('vila', rutaUr('vila', 30)),
    pose('händerna på filten', platta()),
    pose('vid skon', vidSkon(), 4),
    pose('på väg från skon', rutaUr('ge-kort', 18), 2),
    pose('kortet i luften', rutaUr('ge-kort', 24)),
    pose('kortet på filten', rutaUr('ge-kort', 31)),
    pose('fingrarna mot filten', rutaUr('lag-hand', 14)),
    pose('fingrarna genom filten', rutaUr('lag-hand', 15)),
  ];
}

/** En GLB med ett ändrat dokument. Allt efter dokumentet är detsamma. */
export function medDokument(data: Uint8Array, andra: (dokument: any) => void): Uint8Array<ArrayBuffer> {
  const slut = 20 + new DataView(data.buffer, data.byteOffset).getUint32(12, true);
  const dokument = JSON.parse(new TextDecoder().decode(data.subarray(20, slut)));
  andra(dokument);
  const text = new TextEncoder().encode(JSON.stringify(dokument));
  const langd = Math.ceil(text.length / 4) * 4;
  const ny = new Uint8Array(20 + langd + data.length - slut);
  ny.set(data.subarray(0, 20));
  ny.fill(0x20, 20, 20 + langd);
  ny.set(text, 20);
  ny.set(data.subarray(slut), 20 + langd);
  const vy = new DataView(ny.buffer);
  vy.setUint32(8, ny.length, true);
  vy.setUint32(12, langd, true);
  return ny;
}

/** Provdockan med uppgiften att händerna är personens egna. Då används all kod för kort, sko och filt. */
export const provperson = (): Uint8Array<ArrayBuffer> =>
  medDokument(provdocka(), (d) => { d.asset.extras = { handprofil: 'prov', handprofilVersion: 3 }; });

/** Provdockan som en grundperson efter games standard: ändmarkörer i fingrarna, mätt hud och den naturliga handprofilen. */
export const provgrundperson = (): Uint8Array<ArrayBuffer> =>
  medDokument(provdocka({ andmarkorer: true }), (d) => {
    d.asset.extras = { gamesGrundperson: true, gamesDockaHud: 1, handprofil: 'naturlig', handprofilVersion: handprofiler.naturligVersion };
  });

/** Vad ett läge prövar: filen, om den läses som en person, poserna och lederna som mäts. */
export type Provlage = { fil: Uint8Array<ArrayBuffer>; person: boolean; poser: Provpose[]; leder: readonly string[] };
export function provlage(lage: Lagesnamn): Provlage {
  if (lage === 'docka') return { fil: provdocka(), person: false, poser: provposer(), leder: FACITLEDER };
  if (lage === 'person') return { fil: provperson(), person: true, poser: provposer(), leder: FACITLEDER };
  return {
    fil: provgrundperson(), person: true, leder: GRUNDPERSONENS_LEDER,
    poser: [...provposer(), pose('pekfingret mot kortets kant', motKanten()), pose('höger hand vid filtens kant', vidKanten())],
  };
}

// Körs i den tillfälliga kopian. `medel` är för måtten som games har en post av per förlaga: bara medelvärdet lämnar kopian.
const LASARE = `
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { forScen } from './rorelser/rigg/glb.ts';
import { loadFigure, poseOfFrame } from './rorelser/rigg/dockan/kropp/figure-model.ts';
import { CARD } from './rorelser/rigg/standarden/space.ts';
import { LIVE, LIVE_CAMERA, liveShoeCard } from './rorelser/rigg/standarden/table-live.ts';
const { lagen, utanfor, person } = JSON.parse(readFileSync('poser.json', 'utf8'));
const stilar = Object.values(LIVE.dealer.styles).map((s) => s.shouldersMiddle);
const medel = [0, 1, 2].map((i) => stilar.reduce((s, p) => s + p[i], 0) / stilar.length);
const facit = {};
for (const { lage, somPerson, poser, leder } of lagen) {
  const figur = await loadFigure(forScen(new Uint8Array(readFileSync(lage + '.glb'))), somPerson ? person : {});
  facit[lage] = {};
  for (const p of poser) {
    figur.pose({ ...poseOfFrame(p.ruta, p.hoft), ...(somPerson ? p.lage : {}) });
    figur.root.updateMatrixWorld(true);
    facit[lage][p.namn] = Object.fromEntries(leder.map((led) =>
      [led, figur.root.getObjectByName(led).localToWorld(new Vector3(...utanfor)).toArray()]));
  }
}
process.stdout.write(JSON.stringify({ facit, bordet: {
  CARD, LIVE_CAMERA, LIVE: { ...LIVE, dealer: { styles: { medel: { shouldersMiddle: medel } } } }, skokort: liveShoeCard(),
} }));
`;

/** Något är fel med källan, och felet är en mening som går att visa som den är. */
class Kallfel extends Error {}

const KOPIERAS = ['rorelser/rigg', 'rorelser/spar.ts', 'gemensamt', 'package.json'];

function korGames(mapp: string): { facit: Facit; bordet: unknown } {
  for (const namn of KOPIERAS) {
    if (!existsSync(join(mapp, namn))) throw new Kallfel(`Mappen är inte games: ${namn} saknas i den.`);
  }
  const three = join(fileURLToPath(import.meta.resolve('three')), '../..');
  const kopia = realpathSync.native(mkdtempSync(join(tmpdir(), 'gor-facit-')));
  try {
    for (const namn of KOPIERAS) cpSync(join(mapp, namn), join(kopia, namn), { recursive: true });
    for (const namn of ['package.json', 'build', 'examples/jsm/loaders', 'examples/jsm/utils']) {
      cpSync(join(three, namn), join(kopia, 'node_modules/three', namn), { recursive: true });
    }
    const lagen = LAGEN.map((lage) => {
      const { fil, person, poser, leder } = provlage(lage);
      writeFileSync(join(kopia, `${lage}.glb`), fil);
      return { lage, somPerson: person, poser, leder };
    });
    writeFileSync(join(kopia, 'poser.json'), JSON.stringify({ lagen, utanfor: UTANFOR, person: PERSON }));
    writeFileSync(join(kopia, 'las-ut.mjs'), LASARE);
    // Samma skydd som i innehall/bord/ta-in.ts: koden får bara läsa kopian, och miljön är tom så långt det går.
    const env = process.env['SystemRoot'] ? { SystemRoot: process.env['SystemRoot'] } : {};
    const svar = execFileSync(process.execPath, ['--permission', `--allow-fs-read=${kopia}`, 'las-ut.mjs'], {
      cwd: kopia, env, encoding: 'utf8', timeout: 120_000, maxBuffer: 1 << 24, stdio: ['ignore', 'pipe', 'pipe'],
    });
    return JSON.parse(svar);
  } finally {
    rmSync(kopia, { recursive: true, force: true });
  }
}

/** Alla tal i figur/bordet.ts som inte är desamma i källan. Fält som bara finns i källan räknas inte. */
function skillnader(vart: unknown, dar: any, vag = 'bordet'): string[] {
  if (typeof vart === 'object' && vart !== null) return Object.entries(vart).flatMap(([namn, v]) => skillnader(v, dar?.[namn], `${vag}.${namn}`));
  const lika = typeof vart === 'number' && typeof dar === 'number' ? Math.abs(vart - dar) < 1e-9 : vart === dar;
  return lika ? [] : [`Talet ${vag} är ${vart} här och ${typeof dar === 'number' ? dar : 'inget tal'} i games.`];
}

const skrivet = (facit: Facit): string => [
  '// Var provdockans leder hamnar med games egen kod, i meter. Skriven av gor-facit.ts. Ändra aldrig för hand.',
  "import type { Facit } from './gor-facit.ts';",
  '',
  'export const FACIT: Facit = {',
  ...LAGEN.flatMap((lage) => [
    `  ${lage}: {`,
    ...Object.entries(facit[lage]).flatMap(([pose, leder]) => [
      `    '${pose}': {`,
      ...Object.entries(leder).map(([led, p]) => `      ${led}: [${p.map((v) => {
        if (!Number.isFinite(v)) throw new Kallfel(`Games ger inget tal för ${led} i posen ${pose}.`);
        return Math.round(v * 1e7) / 1e7 + 0;
      }).join(', ')}],`),
      '    },',
    ]),
    '  },',
  ]),
  '};',
  '',
].join('\n');

if (import.meta.main) {
  const [mapp, ...fler] = process.argv.slice(2);
  try {
    if (!mapp || fler.length) throw new Kallfel('Skriv vilken mapp games ligger i: node innehall/rigg/prov/gor-facit.ts <mapp med games>');
    const { facit, bordet } = korGames(mapp);
    const skiljer = skillnader({ CARD, LIVE_CAMERA, LIVE, skokort: liveShoeCard() }, bordet);
    if (skiljer.length) {
      console.log([...skiljer, 'Rätta figur/bordet.ts eller innehall/bord och kör igen. Inget facit är skrivet.'].join('\n'));
      process.exitCode = 1;
    } else {
      writeFileSync(join(import.meta.dirname, 'facit.ts'), skrivet(facit));
      console.log('Måtten i bordet.ts är desamma som i games. Facit är skrivet.');
    }
  } catch (fel) {
    if (!(fel instanceof Kallfel)) throw fel;
    console.error(fel.message);
    process.exitCode = 2;
  }
}
