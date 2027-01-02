// Skriver facit.ts: var provdockans leder hamnar när riggen ställer den, i fyra lägen. Facit är räknat ur vår egen kod och
// fäller en ändring som ingen har tänkt på.
//
//   node innehall/rigg/prov/gor-facit.ts
//
// Körs när en ändring i riggen är menad. Kommandot visar hur mycket som ändras och raden till kodversioner.ts.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROVSPAR, provdocka, type Provhand, type SparId } from '@scout/prov-klick/provdocka';
import { Vector3 } from 'three';
import { add, CARD, cross, dot, fackMitt, LIVE, liveShoeCard, MARKERBRICKA, mul, sub, unit } from '../figur/bordet.ts';
import { type dealerlage, forScen, loadFigure, poseOfFrame, type Spar } from '../figur/index.ts';
import { KVITTO } from '../figur/kvitto.ts';
import handprofiler from '../handprofiler.json' with { type: 'json' };
import { FACIT } from './facit.ts';

export type Ruta = Spar['frames'][number];
type Lage = ReturnType<typeof dealerlage>;
/** En pose som facit räknas på. `lage` är det som läggs till när dockan är en person. */
export type Provpose = { namn: string; hoft: number[]; ruta: Ruta; lage: Lage };
/**
 * Dockan som den är, samma docka läst som en person med egna händer, en grundperson efter games standard, och samma
 * grundperson med handprofilen m1. Grundpersonens fingrar slutar i ändmarkörer, handprofilen är naturlig, en pose har
 * kantstöd och en har höger hand i stöd vid sargen. Handprofilen m1 har egna poser, där dess egen fingerkod slår till.
 */
export const LAGEN = ['docka', 'person', 'grundperson', 'm1'] as const;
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
/** Handprofilen m1 flyttar också ringfingrarna och vänster lillfinger. */
const M1_LEDER = [...GRUNDPERSONENS_LEDER, 'RightHandRing3', 'LeftHandRing3', 'LeftHandPinky3'] as const;
export const PERSON = { person: true, provLangdCm: 173 } as const;
const PLATTFORM_CM = 8;

const arm = ({ axel, armbage, handled, punkter }: Provhand) =>
  ({ s: [...axel], e: [...armbage], w: [...handled], p: punkter.map((p) => [...p]) });

/** En ruta ur ett provspår, skriven som i ett rörelsespår. */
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

type Arm = Ruta['L'];
type Tal3 = [number, number, number];
const fran = (a: readonly number[], b: readonly number[]): Tal3 => sub(a as Tal3, b as Tal3);

/** Hela armen från armbågen och ut, flyttad. */
function flyttadArm(a: Arm, flytt: readonly number[]): Arm {
  const flyttad = (p: number[]) => p.map((v, i) => v + flytt[i]!);
  return { ...a, e: flyttad(a.e), w: flyttad(a.w), p: a.p.map(flyttad) };
}

/** Handen med nya punkter för de fyra fingrarna. `ny` får punkten, fingrets knoge, fingret (1 till 4) och leden (1 till 3). */
const medFingrar = (a: Arm, ny: (punkt: number[], knoge: Tal3, finger: number, led: number) => number[]): Arm => ({
  ...a, p: a.p.map((p, i) => (i < 5 || i % 4 === 1 ? p : ny(p, a.p[i - ((i - 1) % 4)]! as Tal3, Math.floor((i - 1) / 4), (i - 1) % 4))),
});

/** Handens riktning från handleden mot långfingrets knoge, och tvärs över handen mot pekfingret. */
function riktningar({ p }: Arm): { fram: Tal3; tvars: Tal3 } {
  const fram = unit(fran(p[9]!, p[0]!));
  const sned = fran(p[5]!, p[17]!);
  return { fram, tvars: unit(sub(sned, mul(fram, dot(sned, fram)))) };
}

/** Fingrarna tätt ihop, så att huden på två fingrar går in i varandra. Det är då fingrarna måste vridas isär. */
function tatt(a: Arm): Arm {
  const { tvars } = riktningar(a);
  const mitt = a.p[9]! as Tal3;
  return medFingrar(a, (p, knoge) => {
    const mal = dot(fran(knoge, mitt), tvars) * 0.3;
    return add(p as Tal3, mul(tvars, mal - dot(fran(p, mitt), tvars)));
  });
}

/** Pekfingret rakt fram och de andra krökta in mot handflatan: meter framåt och nedåt från knogen, per led. */
const PEKAR = [[0.04, 0], [0.065, 0], [0.085, 0]] as const;
const KROKT = [[0.03, 0.025], [0.012, 0.045], [-0.008, 0.035]] as const;
function pekande(a: Arm): Arm {
  const { fram, tvars } = riktningar(a);
  const normal = cross(fram, tvars);
  const ned = normal[1] > 0 ? mul(normal, -1) : normal;
  return tatt(medFingrar(a, (_, knoge, finger, led) => {
    const [framat, nedat] = (finger === 1 ? PEKAR : KROKT)[led - 1]!;
    return add(knoge, add(mul(fram, framat), mul(ned, nedat)));
  }));
}

/**
 * Vänster hand öppnar ett kort strax över filten, med höger hand intill. Långfingret griper under kortet och når filten om
 * och om igen, så handen lyfts fler gånger än de tre som räcker annars.
 */
function oppnas(): Ruta {
  const ruta = rutaUr('ge-kort', 31);
  const { c, ...kort } = ruta.card!;
  return {
    ...ruta, mjukOppning: true, R: flyttadArm(ruta.R, [0.04, 0, 0]),
    card: { ...kort, c: add(c as Tal3, [0, 0.016, 0]), oppningsgrepp: 0.5, tumgrepp: 0.3, langgrepp: 1 },
  };
}

/** Ett kort nära filtens bakkant, nypt mellan höger tumme och pekfinger. `upp` är hur mycket framsidan vänder sig uppåt. */
function nypt(upp: number): Ruta {
  const ruta = rutaUr('vila', 0);
  const R = flyttadArm(ruta.R, [0.11, 0.05, -0.05]);
  const [rot, mot] = [R.p[1]! as Tal3, unit(fran(R.p[7]!, R.p[1]!))];
  const p = R.p.map((v, i) => (i < 2 || i > 4 ? v : add(rot, mul(mot, [0.033, 0.058, 0.076][i - 2]!))));
  return { ...ruta, R: { ...R, p }, card: { c: add(p[4]! as Tal3, [0, -0.01, 0.02]), l: [1, 0, 0], n: [0, upp, Math.sqrt(1 - upp ** 2)] } };
}

/** Poserna där handprofilen m1 styr fingrarna med egen kod. I de andra poserna står händerna som med den naturliga. */
function m1Poser(): Provpose[] {
  const [vila, luften, kanten, sargen, nyp] = [rutaUr('vila', 0), rutaUr('ge-kort', 24), motKanten(), vidKanten(), nypt(0)];
  const lyft = [0, 0.1, 0.1];
  const tillX = (a: Arm, x: number) => flyttadArm(a, [x - a.w[0]!, lyft[1]!, lyft[2]!]);
  const spets = vila.R.p[12]!;
  return [
    pose('fingrarna tätt ihop', { ...luften, R: tatt(luften.R), L: tatt(luften.L) }),
    pose('händerna nära varandra', { ...vila, R: tillX(vila.R, -0.07), L: tillX(vila.L, 0.07) }),
    pose('vänster hand pekar', { ...vila, L: pekande(flyttadArm(vila.L, lyft)) }),
    pose('kortet öppnas mjukt', oppnas()),
    pose('kortet nyps med framsidan nedåt', nypt(-0.43)),
    pose('kortet nyps med framsidan uppåt', nypt(0.6)),
    pose('pekfingret mot kortets kant', { ...kanten, R: tatt(kanten.R) }),
    pose('höger hand vid filtens kant', { ...sargen, R: tatt(flyttadArm(sargen.R, [0, 0, -0.01])) }),
    pose('höger nyp bakom filtens kant', { ...nyp, R: flyttadArm(nyp.R, [0, 0, -0.1]), card: null }),
    // Handen når två centimeter under filten, mitt i brickans sjätte fack.
    pose('höger hand i markerbrickan', {
      ...vila, provfack: 6,
      R: flyttadArm(vila.R, fran([fackMitt(6), -0.02, MARKERBRICKA.z + MARKERBRICKA.djup / 2], spets)),
    }),
  ];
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

/** Handprofilerna som en grundperson kan ha, så som en dockas fil säger dem. `gamesProv` 2 styr handen som pekar. */
const GRUNDPERSONENS_HANDER = {
  naturlig: { handprofil: 'naturlig', handprofilVersion: handprofiler.naturligVersion },
  m1: { handprofil: 'm1', handprofilVersion: handprofiler.m1Version, gamesProv: 2 },
} as const;

/** Provdockan som en grundperson efter games standard: ändmarkörer i fingrarna, mätt hud och en av standardens handprofiler. */
export const provgrundperson = (hander: keyof typeof GRUNDPERSONENS_HANDER = 'naturlig'): Uint8Array<ArrayBuffer> =>
  medDokument(provdocka({ andmarkorer: true }), (d) => {
    d.asset.extras = { gamesGrundperson: true, gamesDockaHud: 1, ...GRUNDPERSONENS_HANDER[hander] };
  });

/** Vad ett läge prövar: filen, om den läses som en person, poserna och lederna som mäts. */
export type Provlage = { fil: Uint8Array<ArrayBuffer>; person: boolean; poser: Provpose[]; leder: readonly string[] };
export function provlage(lage: Lagesnamn): Provlage {
  if (lage === 'docka') return { fil: provdocka(), person: false, poser: provposer(), leder: FACITLEDER };
  if (lage === 'person') return { fil: provperson(), person: true, poser: provposer(), leder: FACITLEDER };
  if (lage === 'm1') return { fil: provgrundperson('m1'), person: true, poser: m1Poser(), leder: M1_LEDER };
  return {
    fil: provgrundperson(), person: true, leder: GRUNDPERSONENS_LEDER,
    poser: [...provposer(), pose('pekfingret mot kortets kant', motKanten()), pose('höger hand vid filtens kant', vidKanten())],
  };
}

/** Var lederna hamnar i ett läge, per pose. Talen är inte avrundade. */
export async function raknaLage(lage: Lagesnamn): Promise<Facit[Lagesnamn]> {
  const { fil, person, poser, leder } = provlage(lage);
  const figur = await loadFigure(forScen(fil), person ? PERSON : {});
  const ut: Facit[Lagesnamn] = {};
  for (const p of poser) {
    figur.pose({ ...poseOfFrame(p.ruta, p.hoft), ...(person ? p.lage : {}) });
    figur.root.updateMatrixWorld(true);
    ut[p.namn] = Object.fromEntries(leder.map((led) => {
      const plats = figur.root.getObjectByName(led)!.localToWorld(new Vector3(...UTANFOR)).toArray();
      if (!plats.every(Number.isFinite)) throw Error(`Riggen ger inget tal för ${led} i posen ${p.namn}.`);
      return [led, plats];
    }));
  }
  return ut;
}

/** Facits avtryck, som står bredvid kodversionen i kodversioner.ts. */
export const facitavtryck = (facit: Facit): string => createHash('sha256').update(JSON.stringify(facit)).digest('hex');

const skrivet = (facit: Facit): string => [
  '// Var provdockans leder hamnar, i meter. Skriven av gor-facit.ts. Ändra aldrig för hand.',
  "import type { Facit } from './gor-facit.ts';",
  '',
  'export const FACIT: Facit = {',
  ...LAGEN.flatMap((lage) => [
    `  ${lage}: {`,
    ...Object.entries(facit[lage]).flatMap(([namn, leder]) => [
      `    '${namn}': {`,
      ...Object.entries(leder).map(([led, p]) => `      ${led}: [${p.join(', ')}],`),
      '    },',
    ]),
    '  },',
  ]),
  '};',
  '',
].join('\n');

/** Det största avståndet mellan två facit, i mm. Det som bara finns i det ena räknas inte. */
const storst = (a: Facit, b: Partial<Facit>): number => Math.max(0, ...LAGEN.flatMap((lage) => Object.entries(a[lage]).flatMap(([namn, leder]) =>
  Object.entries(leder).flatMap(([led, p]) => {
    const q = b[lage]?.[namn]?.[led];
    return q ? [1000 * Math.hypot(...p.map((v, i) => v - q[i]!))] : [];
  }))));

const avrundat = (poser: Facit[Lagesnamn]): Facit[Lagesnamn] => Object.fromEntries(Object.entries(poser).map(([namn, leder]) =>
  [namn, Object.fromEntries(Object.entries(leder).map(([led, p]) => [led, p.map((v) => Math.round(v * 1e7) / 1e7 + 0)]))]));

if (import.meta.main) {
  if (process.argv.length > 2) {
    console.error('Kommandot tar inga ord: node innehall/rigg/prov/gor-facit.ts');
    process.exit(2);
  }
  const nytt = {} as Facit;
  for (const lage of LAGEN) nytt[lage] = avrundat(await raknaLage(lage));
  if (facitavtryck(nytt) === facitavtryck(FACIT)) {
    console.log('Facit är oförändrat.');
  } else {
    writeFileSync(join(import.meta.dirname, 'facit.ts'), skrivet(nytt));
    console.log([
      `Facit är skrivet. Det som mäts i båda har flyttats högst ${storst(nytt, FACIT).toFixed(4)} mm.`,
      'Höj siffran sist i KODVERSION i baka.ts, och lägg den nya versionen sist i prov/kodversioner.ts:',
      `  '${KVITTO.fran}-<ny siffra>': '${facitavtryck(nytt)}',`,
    ].join('\n'));
  }
}
