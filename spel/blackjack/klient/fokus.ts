// Konsolens knappar i ordning, vart fokus går, när en dialog stängs, och spärren mot ett dubbeltryck som träffar fel knapp.
// Ren kod: Konsol.tsx mäter och flyttar.
import type { Bordsbild, Bordsfas } from './bordsvy.ts';
import type { Kommandolage } from './spela.ts';
import type { Konsolbild, Tryck } from './tryck.ts';

/** Så länge tar en knapp som hamnade där en annan stod inget pektryck. Detsamma gäller hela bordet när en dialog har bytts, och rutorna när scenen har bytts. */
export const SPARR_MS = 400;

/** Pektrycket som hör till knappen som stod här nyss stoppas. Tangentbordet hålls aldrig tillbaka: där bestämmer fokus. */
export const tarEmot = ({ pekare, bytt, nu }: { pekare: boolean; bytt: number; nu: number }): boolean => !pekare || nu - bytt >= SPARR_MS;
/**
 * Tar bordet emot trycket? Ett dialogbyte gäller överallt. När scenen kommer eller faller flyttar sig bara rutorna, så konsolen
 * tar emot direkt: bilden får aldrig hålla kvar en knapp som servern har öppnat.
 */
export const bordetTarEmot = ({ pekare, iRutan, dialogbyte, scenbyte, nu }: { pekare: boolean; iRutan: boolean; dialogbyte: number; scenbyte: number; nu: number }): boolean =>
  tarEmot({ pekare, bytt: iRutan ? Math.max(dialogbyte, scenbyte) : dialogbyte, nu });

/** En knapps yta på sidan i pixlar. x och y är hörnet uppe till vänster. */
export type Knappyta = Readonly<{ nyckel: string; x: number; y: number; b: number; h: number }>;
/** Knapparna som nu ligger, helt eller delvis, där en annan knapp låg. */
export const byttaPlats = (fore: readonly Knappyta[], efter: readonly Knappyta[]): string[] =>
  efter.filter((ny) => fore.some((gammal) => gammal.nyckel !== ny.nyckel
    && ny.x < gammal.x + gammal.b && gammal.x < ny.x + ny.b && ny.y < gammal.y + gammal.h && gammal.y < ny.y + ny.h)).map(({ nyckel }) => nyckel);

/** Knappens namn i konsolen och i dialogerna, samma så länge den gör samma sak. */
export function knappnyckel(tryck: Tryck): string {
  switch (tryck.slag) {
    case 'mark': case 'alla': return `${tryck.slag}-${tryck.mark}`;
    case 'sido': return `${tryck.falt}-${tryck.mark}`;
    case 'drag': return tryck.drag;
    case 'forsakra': return tryck.ja ? 'ja' : 'nej';
    default: return tryck.slag;
  }
}

/** Finns något under Fler val, och något under Mer? */
export const harFler = ({ sido, alla, rensa, dubblaInsatsen }: Konsolbild): boolean =>
  sido.pp.length > 0 || sido.tp.length > 0 || alla.length > 0 || rensa || dubblaInsatsen;
export const harMer = ({ pafyllning, paus, lamna }: Konsolbild): boolean => pafyllning !== null || paus || lamna;

/** De öppna knapparnas namn, i den ordning de ligger. En mark som inte går att välja är inte öppen. */
export function oppnaKnappar(konsol: Konsolbild): string[] {
  const { marker, drag, forsakra } = konsol;
  return [
    ...marker.filter(({ valbar }) => valbar).map(({ mark }) => knappnyckel({ slag: 'mark', mark })), ...drag,
    ...(forsakra ? [...(forsakra.ja ? ['ja'] : []), 'nej'] : []), ...(['angra', 'upprepa', 'redo', 'nasta'] as const).filter((val) => konsol[val]),
    ...(harFler(konsol) ? ['fler'] : []), ...(harMer(konsol) ? ['mer'] : []),
  ];
}

/** Knapparna som binder pengar eller tar bort något. De får aldrig fokus av sig själva, inte ens när de kommer tillbaka. */
const BINDER: ReadonlySet<string> = new Set(['ja', 'double', 'split', 'rensa', 'lamna']);
/** De två som öppnar en dialog. Bara den som själv gick dit får tillbaka dem. */
const OPPNAR: ReadonlySet<string> = new Set(['fler', 'mer']);
/**
 * Knappen som tar över fokus när en annan försvann. Den som försvann går först om den är tillbaka: efter ett avbrott får
 * Stanna aldrig bli Ta kort. Sedan Ta kort, annars den första öppna, och vid försäkringen Nej. null: fokus väntar i konsolen,
 * så att ett andra Enter aldrig dubblar, delar, försäkrar eller öppnar något.
 */
export function fokusEfter(forsvann: string, finns: readonly string[]): string | null {
  if (finns.includes(forsvann)) return BINDER.has(forsvann) ? null : forsvann;
  return finns.find((nyckel) => nyckel === 'hit') ?? finns.find((nyckel) => !BINDER.has(nyckel) && !OPPNAR.has(nyckel)) ?? null;
}

export type Dialogval = 'fler' | 'mer' | 'paus';
/** Den öppna dialogen. svar är det senaste trycket i den: på väg, eller nekat. insats säger om insatserna var öppna senast. */
export type Dialoglage = Readonly<{ val: Dialogval; svar: 'vantar' | 'nej' | null; insats: boolean }>;
type Bordet = Readonly<{ bild: Pick<Bordsbild, 'fas' | 'konsol'>; kommando: Kommandolage; ansluten: boolean }>;

const OPPET: ReadonlySet<Bordsfas> = new Set(['insats', 'utan_plats', 'fullt']);
export const nyDialog = (val: Dialogval, fas: Bordsfas): Dialoglage => ({ val, svar: null, insats: OPPET.has(fas) });

/**
 * Dialogen efter en ändring, samma objekt när inget är nytt. Den stängs när ett nytt insatsfönster öppnar, när valet är borta,
 * utan anslutning, och när svaret är osäkert eller har en väg ut: Försök igen och Logga in ligger på bordet och får aldrig
 * täckas. Mer och pausfrågan stängs också när trycket gick fram. Ett vanligt nej visas i dialogen.
 */
export function dialogEfter(oppen: Dialoglage | null, { bild: { fas, konsol }, kommando, ansluten }: Bordet): Dialoglage | null {
  if (!oppen) return null;
  const { val } = oppen, insats = OPPET.has(fas), nej = kommando.lage === 'ledig' ? kommando.nej : null;
  const finns = val === 'fler' ? harFler(konsol) : val === 'mer' ? harMer(konsol) : konsol.paus;
  if (!ansluten || !finns || kommando.lage === 'osakert' || nej?.vag || (insats && !oppen.insats)) return null;
  const klart = oppen.svar !== null && kommando.lage === 'ledig';
  if (klart && !nej && oppen.svar === 'vantar' && val !== 'fler') return null;
  const svar = klart ? (nej ? 'nej' : null) : oppen.svar;
  return svar === oppen.svar && insats === oppen.insats ? oppen : { val, svar, insats };
}
