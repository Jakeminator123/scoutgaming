// Mäter hur mycket av en flyttad armbåge som syns på dockan. Kör: node innehall/rigg/prov/armbagen.ts
//
// Figurmodellen läser armbågens punkt som en ledtråd och söker sedan en egen vinkel. Därför flyttas punkten här med justera, så
// som studion gör, och matJustering mäter var dockans armbåge hamnade. Rörelserna är påhittade och dockan är provdockan.
import { MATT } from '@scout/innehall-bord/matt';
import type { Andring, Rorelse } from '@scout/innehall-rorelser/format';
import { justera } from '@scout/innehall-rorelser/justera';
import { helGiv, kallkort, markerUt, overlapp } from '@scout/innehall-rorelser/prov/provspar';
import { provdocka } from '@scout/prov-klick/provdocka';
import { Vector3 } from 'three';
import { dealerlage, forScen, fotstod, loadFigure, lyftkurva, type Figure, type FigurePose } from '../figur/index.ts';
import { matJustering } from '../matjustering.ts';
import { PERSON, provperson } from './gor-facit.ts';
import { LANGD_CM, rorelseUr, rutorUr } from './provrorelse.ts';

export const RIKTNINGAR = ['cirkeln', 'axlarna'] as const;
export type Riktning = (typeof RIKTNINGAR)[number];
type Sida = 'R' | 'L';
type Tre = readonly [number, number, number];

/** Så långt flyttas armbågen, i meter. */
const FLYTT = 0.05;
/** Var så här många rutor mäts. */
const VAR = 10;
/** Minst så stor del av flytten ska bli av i median, annars visas armbågen inte i finliret (förplan 6-4, avsnitt 2). */
export const GRANSEN = 0.5;
/** Provflytten som visar om armen är fri, i meter, och hur stor del av den som då ska gå igenom. */
const PROVFLYTT = 0.001;
const HELT = 0.99;
const AXLAR: readonly Tre[] = [[FLYTT, 0, 0], [0, FLYTT, 0], [0, 0, FLYTT]];

export type Docka = { readonly figur: Figure; readonly tillagg: (rorelse: Rorelse) => (ruta: number) => Partial<FigurePose> };
export type Spridning = { readonly minst: number; readonly nedre: number; readonly median: number; readonly ovre: number; readonly storst: number };
export type Sammanraknat = Spridning & { readonly rorelser: number; readonly punkter: number };

/** Den neutrala dockan ställs bara med rutans pose. */
export const neutral = async (): Promise<Docka> => ({ figur: await loadFigure(forScen(provdocka())), tillagg: () => () => ({}) });

/** En persons docka får bakningens tillägg: fotstödet, och armbågens lyft vid skon. */
export const person = async (): Promise<Docka> => ({
  figur: await loadFigure(forScen(provperson()), PERSON),
  tillagg: ({ spar, bilderPerSekund }) => {
    // Lyftet läser bara handens punkter, och dem rör en flyttad armbåge inte.
    const lyft = lyftkurva(spar.frames, bilderPerSekund);
    return (ruta) => dealerlage(lyft, ruta, fotstod(LANGD_CM));
  },
});

/** Provdockans tre spår. Bakningens nyckel är inte ett vanligt id, så justera får ett eget. */
export const dockansTre = (): Rorelse[] =>
  (['vila', 'ge-kort', 'lag-hand'] as const).map((id) => ({ ...rorelseUr(rutorUr(id)), id: `prov-${id}`, namn: `Provdockan: ${id}` }));

/** Hel giv till varje plats med kort 1 och 2, ett överlapp och en marker ut. */
export const provsparen = (): Rorelse[] => [
  ...([1, 2, 3, 4, 5, 6, 7] as const).flatMap((plats) =>
    ([1, 2] as const).map((kort) => ({ ...helGiv(kallkort(`P${plats}H1C${kort}`)), namn: `Hel giv: plats ${plats}, kort ${kort}` }))),
  overlapp(kallkort('P4H1C1')),
  markerUt(4),
];

const flyttad = (rorelse: Rorelse, sida: Sida, ruta: number, flytt: Tre): Rorelse => {
  const andring: Andring = { del: 'armbage', sida, tid: ruta / rorelse.bilderPerSekund, varar: 0.2, flytt, huvud: false };
  return justera(rorelse, [andring], { id: 'prov-armbage', version: 1, namn: 'Flyttad armbåge' }, MATT);
};

/** Om justera släpper igenom en liten flytt helt. Nära ett grepp tonas den ned, och då mäts greppet och inte dockan. */
function arFri(rorelse: Rorelse, sida: Sida, ruta: number): boolean {
  const [fore, efter] = [rorelse, flyttad(rorelse, sida, ruta, [0, PROVFLYTT, 0])].map((r) => r.spar.frames[ruta]![sida].e[1]!);
  return efter! - fore! >= PROVFLYTT * HELT;
}

/** Flytten åt båda håll längs cirkeln som armbågen kan gå på: runt linjen från axeln till handleden. */
export function langsCirkeln({ s, e, w }: { readonly s: readonly number[]; readonly e: readonly number[]; readonly w: readonly number[] }): Tre[] {
  const [axel, armbage, handled] = [s, e, w].map((p) => new Vector3().fromArray(p)) as [Vector3, Vector3, Vector3];
  const linje = handled.sub(axel).normalize();
  const ut = armbage.sub(axel).projectOnPlane(linje);
  const halva = FLYTT / 2 / ut.length();
  // En nästan rak arm har en så liten cirkel att flytten inte ryms.
  if (!(halva <= 1)) return [];
  return [1, -1].map((hall) => ut.clone().applyAxisAngle(linje, hall * 2 * Math.asin(halva)).sub(ut).toArray());
}

/** Andelen som blev av i varje mätpunkt i en rörelse, 0 till 1. `varje` säger hur glest rutorna mäts. */
export function matRorelse({ figur, tillagg }: Docka, rorelse: Rorelse, riktning: Riktning, varje = VAR): number[] {
  const { frames } = rorelse.spar;
  const laget = tillagg(rorelse);
  return frames.flatMap((ruta, n) => (n % varje ? [] : (['R', 'L'] as const).flatMap((sida) => {
    if (!arFri(rorelse, sida, n)) return [];
    const flyttar = riktning === 'cirkeln' ? langsCirkeln(ruta[sida]) : AXLAR;
    return flyttar.map((flytt) => {
      const efter = flyttad(rorelse, sida, n, flytt);
      // Stoppar handgränsen hela flytten svarar justera med källan. Då blev inget av den.
      return efter === rorelse ? 0 : matJustering(figur, rorelse, efter, (_, nr) => laget(nr))[0]!.andel;
    });
  })));
}

/** Talet vid en del av den sorterade listan, 0 till 1, med en rak linje mellan grannarna. */
function vid(sorterade: readonly number[], del: number): number {
  const plats = (sorterade.length - 1) * del;
  const fore = sorterade[Math.floor(plats)]!;
  return fore + (sorterade[Math.ceil(plats)]! - fore) * (plats % 1);
}

export function spridning(tal: readonly number[]): Spridning {
  if (!tal.length) throw Error('Det finns inget att räkna på.');
  const s = tal.toSorted((a, b) => a - b);
  return { minst: s[0]!, nedre: vid(s, 0.25), median: vid(s, 0.5), ovre: vid(s, 0.75), storst: s.at(-1)! };
}

/** Medianen per rörelse först, så att en lång rörelse inte väger mer. En rörelse utan mätpunkter räknas inte. */
export function rakna(perRorelse: readonly (readonly number[])[]): Sammanraknat {
  const matta = perRorelse.filter((andelar) => andelar.length);
  return { ...spridning(matta.map((andelar) => spridning(andelar).median)), rorelser: matta.length, punkter: matta.flat().length };
}

export const nas = ({ median }: Spridning): boolean => median >= GRANSEN;

if (import.meta.main) {
  const tal = (x: number): string => x.toFixed(2).replace('.', ',');
  const grupper = [['Provdockans', dockansTre()], ['Provspåren', provsparen()]] as const;
  const alla = grupper.flatMap(([, rorelser]) => rorelser);
  const rader: string[] = [];
  let avgor: Sammanraknat | undefined;
  for (const [namn, docka] of [['neutral', await neutral()], ['person', await person()]] as const) {
    for (const riktning of RIKTNINGAR) {
      const matt = new Map(alla.map((rorelse) => [rorelse, matRorelse(docka, rorelse, riktning)]));
      const rad = (vilka: string, rorelser: readonly Rorelse[]): Sammanraknat => {
        const r = rakna(rorelser.map((rorelse) => matt.get(rorelse)!));
        rader.push(`| ${[namn, riktning, vilka, r.rorelser, r.punkter, ...[r.median, r.nedre, r.ovre, r.minst, r.storst].map(tal)].join(' | ')} |`);
        return r;
      };
      for (const [vilka, rorelser] of grupper) rad(vilka, rorelser);
      const hela = rad('Alla', alla);
      if (namn === 'person' && riktning === 'cirkeln') avgor = hela;
    }
  }
  console.log([
    `Andelen av ${FLYTT * 100} cm flyttad armbåge som syns på dockan. Först medianen per rörelse, sedan spridningen över rörelserna.`,
    '',
    '| Docka | Längs | Rörelser | Antal | Mätpunkter | Median | Nedre kvartil | Övre kvartil | Minst | Störst |',
    '|---|---|---|---:|---:|---:|---:|---:|---:|---:|',
    ...rader,
    '',
    `Gränsen är minst ${tal(GRANSEN)} i median på personens docka längs cirkeln. Den ${nas(avgor!) ? 'nås' : 'nås inte'}: ${tal(avgor!.median)}.`,
  ].join('\n'));
}
