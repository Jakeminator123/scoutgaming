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

/** Rutorna från höger, som de spelas, och varje rutas händer efter numret. Servern spelar en rutas högsta nummer först. */
const iOrdning = (bild: Bordsbild | null): { ruta: number; hand: Handbild; min: boolean }[] =>
  (bild?.rutor ?? []).toReversed().flatMap(({ ruta, agare, hander }) => hander.toReversed().map((hand) => ({ ruta, hand, min: agare === 'jag' })));

/** Min hand, den som är i tur eller får kort före de andra, också innan den har fått kort. Annars någon annans i tur, annars den första med kort, räknat från höger som given. Då byts den inte medan korten delas ut. */
function storaHanden(bild: Bordsbild | null): Skarm['stor'] {
  const alla = iOrdning(bild);
  const mina = alla.filter(({ min }) => min);
  const vald = mina.find(({ hand }) => hand.aktuell) ?? mina.find(({ hand }) => hand.kort.length > 0) ?? mina[0]
    ?? alla.find(({ hand }) => hand.aktuell) ?? alla.find(({ hand }) => hand.kort.length > 0);
  return vald ? { ruta: vald.ruta, hand: vald.hand } : null;
}

/** Handens namn: rutan när jag har flera, och numret när rutan är delad. null när handen är min enda. */
function handnamnet(mina: readonly { ruta: number; hand: Handbild }[], { ruta, hand: { handNr } }: { ruta: number; hand: Handbild }, ord: Bordstexter): string | null {
  const delad = mina.filter((min) => min.ruta === ruta).length > 1, flera = mina.some((min) => min.ruta !== ruta);
  if (!flera) return delad ? ord.delning.hand(handNr) : null;
  return delad ? ord.delning.paRuta(rutnummer(ruta, ord), handNr) : rutnummer(ruta, ord);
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
  const mina = iOrdning(bild).filter(({ min }) => min).map((min, _, alla) => ({ ...min, namn: handnamnet(alla, min, ord) })).filter(({ hand }) => hand.kort.length > 0);
  const vald = mina.find(({ hand }) => hand.iTur);
  const tur = vald ? `${vald.ruta}:${vald.hand.handNr}` : null;
  const summor = [
    ...mina.map(({ namn, hand }) => (namn === null ? jag(hand.summa) : annan(namn, hand.summa))),
    ...(bild && mina.length > 0 && bild.dealer.summa ? [annan(ord.dealern, bild.dealer.summa)] : []),
  ].join(' ');
  if (summor === forra.summor && (tur === null || tur === forra.tur)) return forra;
  return { text: vald?.namn ? `${summor} ${iTur(vald.namn)}` : summor, nr: forra.nr + 1, summor, tur };
}

/** Fasens text. Den som saknar ruta, eller håller på att lämna, lovas aldrig en tur. Ett tryck lovas bara när en ruta går att trycka på. */
function fastext({ fas, rutor, konsol, lamnar, ko }: Bordsbild, ord: Bordstexter): string {
  if (ko) return ord.ko[ko];
  const min = lamnar ? undefined : rutor.find(({ agare }) => agare === 'jag');
  const vantarPaMig = fas === 'fullt' || fas === 'annans_tur' || fas === 'min_tur' || fas === 'forsakring' || fas === 'forsakring_andra' || (fas === 'utan_plats' && konsol.rutor.length === 0);
  if (!min && vantarPaMig) return ord.tittar;
  if (fas !== 'insats') return ord.faser[fas];
  // Ingen mark går att lägga och inget ligger: då är det saldot som saknas, och påfyllningen ligger under Mer.
  const tomt = konsol.pafyllning !== null && !konsol.rensa && konsol.marker.length > 0 && !konsol.marker.some(({ valbar }) => valbar);
  return min?.redo ? ord.vantar : tomt ? ord.mer.tomt : ord.faser.insats;
}

/** Dagen och klockslaget där spelaren är. */
const tidpunkt = (vid: number, sprak: Bordsbild['sprak']): string => new Intl.DateTimeFormat(sprak === 'sv' ? 'sv-SE' : 'en-GB', {
  weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
}).format(vid);

/**
 * Rundans resultat på en rad, med serverns belopp. Under den står handen och försäkringen var för sig när jag har försäkrat, och
 * sidoinsatserna. Raden är hela rundans netto: en vunnen hand med en större förlorad sidoinsats är ingen vinst. Går rundan jämnt
 * upp säger raden Lika bara när varje hand blev lika. null när servern inte har sagt något om mig.
 */
function resultatet({ fas, rutor, avgjord, valuta, sprak }: Bordsbild, ord: Bordstexter): Pick<Skarm, 'rad' | 'utfall' | 'orsak'> | null {
  if (fas !== 'avgjord' || !avgjord?.netto) return null;
  const { netto: { netto, utfall }, platser, forsakring, sido } = avgjord;
  const pengar = (oren: number): string => belopp(Math.abs(oren), valuta, sprak);
  // Servern spelar från höger, så platserna läses baklänges.
  const delar = [
    ...forsakring.toReversed().flatMap((en) => [
      ...platser.filter(({ box }) => box === en.box).map((plats) => ({ ...plats, namn: rutor[en.box]!.hander.length > 1 ? ord.delning.mina : ord.forsakring.hand })),
      { ...en, namn: ord.forsakring.namn },
    ]),
    ...sido.map((en) => ({ ...en, namn: ord.fler[en.falt] })),
  ];
  const flera = delar.some(({ box }) => box !== delar[0]!.box);
  const under = delar.map((en) => ord.sidoutfall(`${flera ? `${rutnummer(en.box, ord)}, ` : ''}${en.namn}`, en.utfall, pengar(en.ater - en.insats)));
  // Andras händer har aldrig ett utfall. Har ingen hand det vet vi inte om den blev lika, och då lovas ingen insats tillbaka.
  const utfallen = rutor.flatMap(({ hander }) => hander.flatMap((hand) => hand.utfall ?? []));
  const jamnt = utfallen.length > 0 && utfallen.every((ett) => ett === 'lika') ? ord.resultat.lika : ord.jamntUpp;
  return { rad: utfall === 'lika' ? jamnt : `${ord.resultat[utfall]} ${pengar(netto)}`, utfall, orsak: under.join(' ') || null };
}

/** Raden vid ett anslutet bord. Pausen tar raden, men inte från en hand som spelas eller ett resultat: då står den under. */
function bordets(bild: Bordsbild, ord: Bordstexter): Pick<Skarm, 'rad' | 'utfall' | 'orsak'> {
  const rad = resultatet(bild, ord) ?? { rad: fastext(bild, ord), utfall: null, orsak: null };
  if (bild.pausadTill === null) return rad;
  const paus = ord.paus.till(tidpunkt(bild.pausadTill, bild.sprak));
  return rad.utfall || minHand(bild) ? { ...rad, orsak: [rad.orsak, `${paus}.`].filter(Boolean).join(' ') } : { ...rad, rad: paus };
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
  if (ansluten) return { ...lugn(''), ...bordets(bild, ord) };
  // Knappen kommer där Försök igen nyss var. Ett dubbeltryck får inte ladda om sidan medan det osäkra trycket skickas om.
  const omforsok = kommando.lage === 'skickar' && kommando.osaker;
  return { ...lugn(vantar), orsak: anslutning.lage === 'ansluter_igen' ? ord.avbrott[anslutning.kod] : null, knapp: sen && !omforsok ? laddaOm : null };
}

/** Räkningen av tryck börjar om först när bordet är anslutet igen, inte när ett nytt försök börjar. */
export const kvarTryck = (tryck: number, oppning: Oppning | null): number => (oppning?.anslutning.lage === 'ansluten' ? 0 : tryck);

/** Nedräkningen, bara medan bordet är anslutet. Utan kontakt vet ingen om tiden gäller. */
export const sekunderKvar = (oppning: Oppning | null): number | null =>
  (oppning?.anslutning.lage === 'ansluten' ? oppning.bild?.sekunder ?? null : null);

/** Huvudinsatsen på rutan i hela ören: det händerna bär, med dubbling och delning, annars det som lades i fönstret. */
export const rutinsats = ({ hander, insats }: Rutbild): number =>
  (hander.length > 0 ? hander.reduce((summa, hand) => summa + hand.insats, 0) : insats.main);

/** Handens valörer i den ordning de kom, för raden med delade händer. Bara kort som syns. */
export const valorerna = ({ kort }: Pick<Handbild, 'kort'>): string => kort.flatMap(({ kort: k }) => k?.r ?? []).join(' ');

/** Numret spelaren ser. Ruta 6 är nummer 1, närmast skon: där börjar given och turen, och så räknar också scenens platser. */
export const synligtNummer = (ruta: number): number => 7 - ruta;
export const rutnummer = (ruta: number, ord: Bordstexter): string => `${ord.rutor.ruta} ${synligtNummer(ruta)}`;

/** Det skärmläsaren säger om rutan. */
export function rutnamn({ ruta, agare, ledig, vald, redo, borta }: Rutbild, ord: Bordstexter): string {
  const { rutor } = ord;
  const vem = agare === 'jag' ? rutor.min : ledig ? rutor.ledig : agare === 'annan' ? rutor.annans : null;
  return [rutnummer(ruta, ord), vem, vald && rutor.vald, redo && rutor.redo, borta && rutor.borta].filter(Boolean).join(', ');
}
