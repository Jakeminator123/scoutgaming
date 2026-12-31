// Vad skärmen säger runt bordet: raden, orsaken, vägen ut, och handen som visas stort på telefon.
// Ren kod. Anslutningens text går alltid före fasens, för den senaste bilden ligger kvar när kontakten bryts.
import type { Bordsbild, Handbild, Rutbild } from './bordsvy.ts';
import type { Bordstexter } from './texter.ts';
import type { Oppning } from './uppstart.ts';

export type Utvag = 'ateranslut' | 'laddaOm' | 'loggaIn' | 'lobby';
export type Skarm = Readonly<{
  rad: string; orsak: string | null; larm: boolean; knapp: Readonly<{ val: Utvag; text: string }> | null;
  stor: Readonly<{ ruta: number; hand: Handbild }> | null;
}>;

/** Bordet före det första läget: sju rutor som inte säger något om vem som sitter där. */
export const TOMMA_RUTOR: readonly Rutbild[] = Array.from({ length: 7 }, (_, ruta) => ({
  ruta, agare: null, ledig: false, vald: false, redo: false, borta: false, insats: { main: 0, pp: 0, tp: 0 }, marker: [], hander: [],
}));

/** Min hand, också innan den har fått kort. Annars handen i tur, annars den första med kort, räknat från höger som given. Då byts den inte medan korten delas ut. Hand 1 ligger sist på sin ruta. */
function storaHanden(bild: Bordsbild | null): Skarm['stor'] {
  const alla = (bild?.rutor ?? []).toReversed().flatMap(({ ruta, agare, hander }) => hander.toReversed().map((hand) => ({ ruta, hand, min: agare === 'jag' })));
  const mina = alla.filter(({ min }) => min);
  const vald = mina.find(({ hand }) => hand.iTur) ?? mina.find(({ hand }) => hand.kort.length > 0) ?? mina[0]
    ?? alla.find(({ hand }) => hand.iTur) ?? alla.find(({ hand }) => hand.kort.length > 0);
  return vald ? { ruta: vald.ruta, hand: vald.hand } : null;
}

/** Fasens text. Den som inte har en ruta lovas varken ett tryck eller en tur. */
function fastext({ fas, rutor }: Bordsbild, ord: Bordstexter): string {
  const tittar = !rutor.some(({ agare }) => agare === 'jag') && (fas === 'utan_plats' || fas === 'fullt' || fas === 'annans_tur');
  return tittar ? ord.tittar : ord.faser[fas];
}

/** Har jag en hand som inte är avgjord än? */
const minHand = (bild: Bordsbild | null): boolean =>
  bild !== null && bild.fas !== 'avgjord' && bild.rutor.some(({ agare, hander }) => agare === 'jag' && hander.length > 0);

/** tryck är hur många gånger spelaren har tryckt på Återanslut sedan bordet senast var anslutet. */
export function skarmen({ oppning, tryck, ord }: { oppning: Oppning | null; tryck: number; ord: Bordstexter }): Skarm {
  const { anslutning: texter } = ord;
  const stor = storaHanden(oppning?.bild ?? null);
  const lugn = (rad: string): Skarm => ({ rad, orsak: null, larm: false, knapp: null, stor });
  if (!oppning) return lugn(texter.ansluter);
  const { anslutning, bild, sen } = oppning;
  const laddaOm = { val: 'laddaOm', text: texter.laddaOm } as const;
  if (anslutning.lage === 'slut') {
    const { text, vag } = ord.stangt[anslutning.skal];
    const orsak = anslutning.skal === 'spelet_stangt' && minHand(bild) ? ord.dinHand : null;
    return { rad: text, orsak, larm: true, knapp: { val: vag, text: ord.vagar[vag] }, stor };
  }
  if (anslutning.lage === 'bruten') {
    // Ett nej i handslaget ser ut som ett vanligt avbrott. Därför laddar andra trycket om sidan, och servern får avgöra vägen.
    const knapp = tryck === 0 ? { val: 'ateranslut', text: texter.ateranslut } as const : laddaOm;
    return { rad: texter.bruten, orsak: ord.avbrott[anslutning.kod], larm: true, knapp, stor };
  }
  if (anslutning.lage === 'ansluten' && bild) return lugn(fastext(bild, ord));
  return {
    rad: sen ? texter.sen : anslutning.lage === 'ansluter_igen' ? texter.ansluter_igen : texter.ansluter,
    orsak: anslutning.lage === 'ansluter_igen' ? ord.avbrott[anslutning.kod] : null, larm: false, knapp: sen ? laddaOm : null, stor,
  };
}

/** Räkningen av tryck börjar om först när bordet är anslutet igen, inte när ett nytt försök börjar. */
export const kvarTryck = (tryck: number, oppning: Oppning | null): number => (oppning?.anslutning.lage === 'ansluten' ? 0 : tryck);

/** Nedräkningen, bara medan bordet är anslutet. Utan kontakt vet ingen om tiden gäller. */
export const sekunderKvar = (oppning: Oppning | null): number | null =>
  (oppning?.anslutning.lage === 'ansluten' ? oppning.bild?.sekunder ?? null : null);

/** Huvudinsatsen på rutan i hela ören: det händerna bär, med dubbling och delning, annars det som lades i fönstret. */
export const rutinsats = ({ hander, insats }: Rutbild): number =>
  (hander.length > 0 ? hander.reduce((summa, hand) => summa + hand.insats, 0) : insats.main);

/** Numret spelaren ser. Ruta 6 är nummer 1, närmast skon: där börjar given och turen, och så räknar också scenens platser. */
export const synligtNummer = (ruta: number): number => 7 - ruta;
export const rutnummer = (ruta: number, ord: Bordstexter): string => `${ord.rutor.ruta} ${synligtNummer(ruta)}`;

/** Det skärmläsaren säger om rutan. */
export function rutnamn({ ruta, agare, ledig, vald, redo, borta }: Rutbild, ord: Bordstexter): string {
  const { rutor } = ord;
  const vem = agare === 'jag' ? rutor.min : ledig ? rutor.ledig : agare === 'annan' ? rutor.annans : null;
  return [rutnummer(ruta, ord), vem, vald && rutor.vald, redo && rutor.redo, borta && rutor.borta].filter(Boolean).join(', ');
}
