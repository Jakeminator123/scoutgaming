// Klippet före och efter ett annat i en runda. Ren kod. Rundans ordning är inte rutnätets: dealern ger kort 1 till varje
// plats och sig själv, och sedan kort 2.
import { SKON, VILAN } from '@scout/innehall-rorelser/paket/graf';
import type { Klippmal } from '@scout/innehall-rorelsescheman/format';
import type { Handling } from '@scout/spel-blackjack/kontrakt/handlingar';
import { dealernsVagar, halskal, harRorelse, iUrvalet, type Ruta, type Urval, type Vag } from './karta.ts';

/** `fil` är filen på klippet som ska spelas. Utan den tar `planera` i leden.ts filen på klippet som vägen visar. */
export type Vald = { readonly ruta: Ruta; readonly vag: Vag; readonly fil?: string | null };

/** Den första vägen som gör att rutan finns. Är rutan ett hål visas den första som har klipp, och utan klipp ingen. */
export const forstaVagen = (ruta: Ruta, urval: Urval): Vag | null => spelbara(ruta, urval)[0] ?? ruta.vagar[0] ?? null;

/**
 * Vägarna som har ett förval inom nivån. Har dealern klipp på rutan är det bara hennes: en väg för sig vet inte att rutan har andra,
 * så listans förval hade annars räknats också när hon har valt bort sitt.
 */
const spelbara = (ruta: Ruta, urval: Urval): readonly Vag[] =>
  dealernsVagar(ruta.vagar).filter((vag) => halskal({ ...ruta, vagar: [vag] }, urval) === null);

/**
 * Vägarna som har något att spela. Har förvalet ingen fil spelas dealerns första väg som har en rörelse, som i en hel hand: kartan
 * säger att rutan finns, och då hoppar grannarna inte över den.
 */
function attSpela(ruta: Ruta, urval: Urval): readonly Vag[] {
  const medForval = spelbara(ruta, urval);
  const fardiga = medForval.filter(harRorelse);
  return fardiga.length > 0 || medForval.length === 0 ? fardiga : dealernsVagar(ruta.vagar).filter(harRorelse).slice(0, 1);
}

/** Tal för tal: det första som skiljer avgör. */
type Nyckel = readonly number[];
/** Dealern kommer efter plats 7. */
const DEALERN = 8;
const riktningen = ({ riktning }: Klippmal): number => (riktning === 'ut' ? 1 : 0);

/** `del` är 0 för given, 1 för rättningen och 2 för vägen hem. Kort 1 i en ny hand är delningen. */
const kortets = (del: number) => ({ plats, hand = 1, kort = 1 }: Klippmal): Nyckel => {
  if (hand > 1) return [11, plats ?? DEALERN, hand, kort, del];
  if (kort <= 2) return [5, kort, plats ?? DEALERN, del];
  return plats === undefined ? [14, kort, del] : [10, plats, kort, del];
};

/** Rundans ordning. En ny handling utan rad fälls av typkontrollen. */
const ORDNINGEN: Readonly<Record<Handling, (mal: Klippmal, vag: Vag) => Nyckel>> = {
  vila: () => [0],
  svep: () => [1],
  'till-skon': () => [2],
  'vanta-vid-skon': () => [3],
  'dra-kort': () => [4],
  'ge-kort': kortets(0),
  'ratta-kort': kortets(1),
  'hand-hem': kortets(2),
  titta: () => [6],
  'erbjud-forsakring': () => [7],
  forsakring: (mal) => [8, riktningen(mal), mal.plats ?? 0],
  peka: ({ plats = 0, hand = 1 }) => [9, plats, hand],
  // Utan källhanden: två delningar till samma hand står på samma ställe i rundan, och blir aldrig varandras grannar.
  dela: ({ plats = 0, hand = 1 }) => [11, plats, hand, 1, 0],
  'fran-skon': () => [12],
  'vand-kort': () => [13],
  // Händerna görs upp innan korten samlas in: spelet flyttar markerna när rundan avgörs, och tar korten först när nästa runda öppnas.
  marker: (mal) => [15, riktningen(mal), mal.plats ?? 0],
  // Utan plats är insamlingen två klipp i samma ruta: från vilan först, och till vilan sist. Rundan slutar där.
  'samla-in': ({ plats }, { till }) => [16, plats ?? (till === VILAN ? DEALERN : 0)],
};

const nyckeln = ({ ruta, vag }: Vald): Nyckel => ORDNINGEN[ruta.handling](ruta.mal, vag);

function jamfor(a: Nyckel, b: Nyckel): number {
  const skiljer = a.findIndex((tal, i) => tal !== b[i]);
  return skiljer < 0 ? a.length - b.length : a[skiljer]! - (b[skiljer] ?? -1);
}

/** En hel giv har redan de här i sig. */
const KORTETS_DELAR: ReadonlySet<Handling> = new Set(['dra-kort', 'hand-hem']);
/** En delning från en annan hand än den närmast före är ett alternativ till den vanliga. Den går att välja, men ingen har den som granne. */
const arAlternativ = ({ mal: { franHand } }: Ruta): boolean => franHand !== undefined;
const mittIKortet = (ankare: string): boolean => ankare !== SKON && ankare !== VILAN;
const sammaMal = (a: Klippmal, b: Klippmal): boolean => a.plats === b.plats && (a.hand ?? 1) === (b.hand ?? 1) && a.kort === b.kort;

/** Null när det valda är rundans första eller sista. */
export function grannarna(rutor: readonly Ruta[], vald: Vald, urval: Urval): { readonly fore: Vald | null; readonly efter: Vald | null } {
  const { ruta: { handling, mal }, vag: { fran, till } } = vald;
  const har = nyckeln(vald);
  // Ett förval utan rörelse har inget att visa. Utan filtret hade `planera` tagit ett bortvalt klipp på samma väg.
  const alla = (bland: readonly Ruta[]): readonly Vald[] => bland.flatMap((ruta) => attSpela(ruta, urval).map((vag) => ({ ruta, vag })));
  const hela = alla(iUrvalet(rutor, urval).filter((ruta) => !KORTETS_DELAR.has(ruta.handling) && !arAlternativ(ruta)));
  // Hemvägen krävs aldrig, men hör till kortet. Därför söks delarna bland alla rutor, också när bara det som krävs är valt.
  const delen = (sokt: Handling, moter: (vag: Vag) => boolean): Vald | undefined =>
    alla(rutor.filter((ruta) => ruta.handling === sokt && (sokt === 'dra-kort' || sammaMal(ruta.mal, mal)))).find(({ vag }) => moter(vag));

  const narmast = (hall: 1 | -1, moter: (vag: Vag) => boolean): Vald | null => {
    const andra = hela.map((en) => ({ en, nyckel: nyckeln(en) })).filter(({ nyckel }) => jamfor(nyckel, har) * hall > 0);
    const forst = andra.toSorted((a, b) => jamfor(a.nyckel, b.nyckel) * hall)[0];
    if (!forst) return null;
    const vagarna = andra.filter(({ nyckel }) => jamfor(nyckel, forst.nyckel) === 0).map(({ en }) => en);
    return vagarna.find(({ vag }) => moter(vag)) ?? forst.en;
  };

  const slutarDar = (vag: Vag): boolean => vag.till === fran;
  const borjarDar = (vag: Vag): boolean => vag.fran === till;
  const delenFore = !mittIKortet(fran) ? undefined
    : handling === 'ge-kort' ? delen('dra-kort', slutarDar) : handling === 'hand-hem' ? delen('ge-kort', slutarDar) : undefined;
  const delenEfter = handling === 'ge-kort' && mittIKortet(till) ? delen('hand-hem', borjarDar) : undefined;
  return { fore: delenFore ?? narmast(-1, slutarDar), efter: delenEfter ?? narmast(1, borjarDar) };
}
