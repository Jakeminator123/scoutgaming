// Vad skärmen säger runt bordet: raden, orsaken, vägen ut, och handen som visas stort på telefon.
// Ren kod. Radens ordning är stängt, bruten, osäkert, nej, resultat, fas. Den senaste bilden ligger kvar när kontakten bryts,
// så medan bordet ansluter igen går anslutningens text före allt som bara gäller bilden.
import { belopp } from '@scout/visning-utseende/belopp';
import type { Bordsbild, Handbild, Rutbild } from './bordsvy.ts';
import type { Utfall } from './regler.ts';
import { type Bordstexter, felord, type Vag } from './texter.ts';
import type { Oppning } from './uppstart.ts';

export type Utvag = 'ateranslut' | 'laddaOm' | 'loggaIn' | 'lobby' | 'forsokIgen';
/** vag är vägen till en annan sida, vid sidan av knapp. Den finns när ett tryck fick ett nej som bara den sidan kan lösa. */
export type Skarm = Readonly<{
  rad: string; orsak: string | null; larm: boolean; knapp: Readonly<{ val: Utvag; text: string }> | null;
  vag: Readonly<{ val: Vag; text: string }> | null;
  /** Rundans utfall för mig, när det är det raden säger. */
  utfall: Utfall | null;
  stor: Readonly<{ ruta: number; hand: Handbild }> | null;
}>;

/** Bordet före det första läget: sju rutor som inte säger något om vem som sitter där. */
export const TOMMA_RUTOR: readonly Rutbild[] = Array.from({ length: 7 }, (_, ruta) => ({
  ruta, agare: null, ledig: false, vald: false, redo: false, borta: false, insats: { main: 0, pp: 0, tp: 0 }, marker: [], hander: [],
}));

/** Händerna i den ordning de spelas: från höger, och hand 1 ligger sist på sin ruta. */
const iOrdning = (bild: Bordsbild | null): { ruta: number; hand: Handbild; min: boolean }[] =>
  (bild?.rutor ?? []).toReversed().flatMap(({ ruta, agare, hander }) => hander.toReversed().map((hand) => ({ ruta, hand, min: agare === 'jag' })));

/** Min hand, också innan den har fått kort. Annars handen i tur, annars den första med kort, räknat från höger som given. Då byts den inte medan korten delas ut. */
function storaHanden(bild: Bordsbild | null): Skarm['stor'] {
  const alla = iOrdning(bild);
  const mina = alla.filter(({ min }) => min);
  const vald = mina.find(({ hand }) => hand.iTur) ?? mina.find(({ hand }) => hand.kort.length > 0) ?? mina[0]
    ?? alla.find(({ hand }) => hand.iTur) ?? alla.find(({ hand }) => hand.kort.length > 0);
  return vald ? { ruta: vald.ruta, hand: vald.hand } : null;
}

/** Det skärmläsaren får höra om korten. nr är nytt varje gång det ska sägas, också när orden är desamma. */
export type Upplast = Readonly<{ text: string; nr: number; summor: string; tur: string | null }>;
export const TYST: Upplast = { text: '', nr: 0, summor: '', tur: null };
/**
 * Mina händers summor och dealerns, när ett kort har ändrat en av dem och när min tur öppnar. De kommer ur bilden, så de sägs
 * aldrig före kortet. Ger samma objekt när inget nytt ska sägas, också när turen stänger och nästa kort inte har kommit än.
 */
export function lasUpp(forra: Upplast, bild: Bordsbild | null, ord: Bordstexter): Upplast {
  const { jag, annan, iTur } = ord.upplast;
  const mina = iOrdning(bild).filter(({ hand, min }) => min && hand.kort.length > 0), vald = mina.find(({ hand }) => hand.iTur);
  const tur = vald ? `${vald.ruta}:${vald.hand.handNr}` : null;
  const summor = [
    ...mina.map(({ ruta, hand }) => (mina.length === 1 ? jag(hand.summa) : annan(rutnummer(ruta, ord), hand.summa))),
    ...(bild && mina.length > 0 && bild.dealer.summa ? [annan(ord.dealern, bild.dealer.summa)] : []),
  ].join(' ');
  if (summor === forra.summor && (tur === null || tur === forra.tur)) return forra;
  return { text: vald && mina.length > 1 ? `${summor} ${iTur(rutnummer(vald.ruta, ord))}` : summor, nr: forra.nr + 1, summor, tur };
}

/** Fasens text. Den som saknar ruta, eller håller på att lämna, lovas aldrig en tur. Ett tryck lovas bara när en ruta går att trycka på. */
function fastext({ fas, rutor, konsol, lamnar }: Bordsbild, ord: Bordstexter): string {
  const min = lamnar ? undefined : rutor.find(({ agare }) => agare === 'jag');
  const vantarPaMig = fas === 'fullt' || fas === 'annans_tur' || fas === 'min_tur' || fas === 'forsakring' || (fas === 'utan_plats' && konsol.rutor.length === 0);
  if (!min && vantarPaMig) return ord.tittar;
  return fas === 'insats' && min?.redo ? ord.vantar : ord.faser[fas];
}

/** Rundans resultat på en rad, med serverns belopp. null när servern inte har sagt något om mig. */
function resultatet({ fas, avgjord, valuta, sprak }: Bordsbild, ord: Bordstexter): Pick<Skarm, 'rad' | 'utfall'> | null {
  if (fas !== 'avgjord' || !avgjord?.netto) return null;
  const { netto, utfall } = avgjord.netto;
  return { rad: utfall === 'lika' ? ord.resultat.lika : `${ord.resultat[utfall]} ${belopp(Math.abs(netto), valuta, sprak)}`, utfall };
}

/** Har jag en hand som inte är avgjord än? */
const minHand = (bild: Bordsbild | null): boolean =>
  bild !== null && bild.fas !== 'avgjord' && bild.rutor.some(({ agare, hander }) => agare === 'jag' && hander.length > 0);

/** tryck är hur många gånger spelaren har tryckt på Återanslut sedan bordet senast var anslutet. */
export function skarmen({ oppning, tryck, ord }: { oppning: Oppning | null; tryck: number; ord: Bordstexter }): Skarm {
  const { anslutning: texter } = ord;
  const stor = storaHanden(oppning?.bild ?? null);
  const lugn = (rad: string): Skarm => ({ rad, orsak: null, larm: false, knapp: null, vag: null, utfall: null, stor });
  if (!oppning) return lugn(texter.ansluter);
  const { anslutning, bild, sen, kommando } = oppning;
  const nej = kommando.lage === 'ledig' ? kommando.nej : null;
  const ut = kommando.lage === 'osakert' ? kommando.vag : nej?.vag ?? null;
  /** Vägen ut ligger kvar vad raden än säger, så att ingen låses fast vid ett bord som svarar nej. */
  const vag = ut && { val: ut, text: ord.vagar[ut] };
  const laddaOm = { val: 'laddaOm', text: texter.laddaOm } as const;
  if (anslutning.lage === 'slut') {
    const { text, vag } = ord.stangt[anslutning.skal];
    const orsak = anslutning.skal === 'spelet_stangt' && minHand(bild) ? ord.dinHand : null;
    return { ...lugn(text), orsak, larm: true, knapp: { val: vag, text: ord.vagar[vag] } };
  }
  if (anslutning.lage === 'bruten') {
    // Ett nej i handslaget ser ut som ett vanligt avbrott. Därför laddar andra trycket om sidan, och servern får avgöra vägen.
    const knapp = tryck === 0 ? { val: 'ateranslut', text: texter.ateranslut } as const : laddaOm;
    return { ...lugn(texter.bruten), orsak: ord.avbrott[anslutning.kod], larm: true, knapp, vag };
  }
  const ansluten = anslutning.lage === 'ansluten' && bild !== null;
  const vantar = sen ? texter.sen : anslutning.lage === 'ansluter_igen' ? texter.ansluter_igen : texter.ansluter;
  if (kommando.lage === 'osakert') {
    return { ...lugn(ord.osakert.rad), orsak: ansluten ? null : vantar, larm: true, knapp: { val: 'forsokIgen', text: ord.osakert.forsokIgen }, vag };
  }
  // Ett nej med en väg ut gäller också medan bordet ansluter igen. Ett vanligt nej får vänta på bordet.
  if (nej && (ansluten || vag)) return { ...lugn(felord(ord, nej.kod)), larm: true, vag };
  if (ansluten) return { ...lugn(fastext(bild, ord)), ...resultatet(bild, ord) };
  return { ...lugn(vantar), orsak: anslutning.lage === 'ansluter_igen' ? ord.avbrott[anslutning.kod] : null, knapp: sen ? laddaOm : null };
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
