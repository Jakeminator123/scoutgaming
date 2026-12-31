// Allt som bordet visar, räknat ur läget, klockan och spelarens val.
// Ren kod. Uppspelaren är med flit inget argument: en film som hänger eller kastar kan aldrig hålla kvar ett kort, en
// knapp eller ett utfall. Tiderna är serverns, och nu är klockans nu(). Belopp är hela ören och visas som servern sagt dem.
import type { Sprak } from '@scout/spel-blackjack/kontrakt/granser';
import type { Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Bordslage, HandNr, Insats, Kort } from '@scout/spel-blackjack/kontrakt/lage';
import { korttider, nastaTid, turOppen, utfallSyns } from './klocka.ts';
import { rundansNetto } from './netto.ts';
import { handtext, insatsruta, type Knappar, ledigRuta, markstapel, mojligaKnappar, platsutfall, sidoutfall, type Utfall } from './regler.ts';
import { konsolen, type Konsolbild } from './tryck.ts';

export type Val = Readonly<{ ruta: number | null }>;
/** plan är presentationen som rundans kort följer. Den kan vara äldre än läget: taEmot i bordslage.ts väljer den. */
export type Underlag = Readonly<{ lage: Bordslage; plan: Presentation | null }>;
/**
 * utan_plats och fullt gäller bara medan insatserna är öppna. Den som tittar ser annars rundan som alla andra, och
 * rutornas ledig säger om det finns plats.
 */
export type Bordsfas = 'utan_plats' | 'fullt' | 'insats' | 'given' | 'min_tur' | 'annans_tur' | 'forsakring' | 'avgjord';
/** nyckel är kortets shoeDraw och byts aldrig. null är baksidan. */
export type Kortbild = Readonly<{ nyckel: number; kort: Kort | null }>;
/** utfall är null tills servern har sagt det och planen är slut. Andras händer får aldrig något. */
export type Handbild = Readonly<{
  utfall: Utfall | null;
  handNr: HandNr; iTur: boolean; kort: readonly Kortbild[]; summa: string; sprucken: boolean; dubblad: boolean; insats: number; forsakring: number;
}>;
/** insats och marker är det som lades i fönstret. Det en dubbling och en delning la till står på händerna. Hand 1 ligger sist. */
export type Rutbild = Readonly<{
  ruta: number; agare: 'jag' | 'annan' | null; ledig: boolean; vald: boolean; redo: boolean; borta: boolean;
  insats: Insats; marker: readonly number[]; hander: readonly Handbild[];
}>;
export type Avgjord = Readonly<{ netto: ReturnType<typeof rundansNetto>; platser: ReturnType<typeof platsutfall>; sido: ReturnType<typeof sidoutfall> }>;
export type Bordsbild = Readonly<{
  fas: Bordsfas; rutor: readonly Rutbild[]; dealer: Readonly<{ kort: readonly Kortbild[]; summa: string }>;
  sekunder: number | null; saldo: number; valuta: string; sprak: Sprak; pausadTill: number | null; knappar: Knappar; avgjord: Avgjord | null;
  /** Det som går att trycka på. knappar är serverns regler, konsol är det som visas. */
  konsol: Konsolbild;
  /** Jag har valt att lämna, och är kvar tills handen är klar. */
  lamnar: boolean;
}>;

/**
 * Rundan ur kvittot, när servern har bokfört den och utfallet får synas. Då bär läget ingen runda. Mina händer och dealerns
 * kort är kvittots, i samma form som en pågående rundas, så att de ritas med samma kod. Andras händer ligger kvar om de
 * syntes. Annars är underlaget orört: ett kvitto för en annan runda, eller utan händer, ritar ingenting.
 */
function medKvittot(underlag: Underlag, nu: number): Underlag {
  const { lage, plan } = underlag;
  const { hands: mina = [], dealer = [], roundId } = lage.me.lastSettlement ?? {};
  if (mina.length === 0 || roundId !== lage.roundId || !utfallSyns(lage, nu)) return underlag;
  const { round } = lage;
  const andras = (round?.hands ?? []).filter(({ box, handNr }) => !mina.some((min) => min.box === box && min.handNr === handNr));
  const hands = [...andras, ...mina];
  return {
    plan,
    lage: {
      ...lage,
      round: { ...round, boxes: hands.filter(({ handNr }) => handNr === 1), hands, dealer: dealer.length > 0 ? [...dealer] : round?.dealer ?? [], phase: 'settled', active: -1, legalActions: [] },
    },
  };
}

/** Säger om kortet ligger på bordet. Ett kort i planen kommer på sin tid. Ett kort utanför planen låg där redan före den. */
type Ligger = (shoeDraw: number | undefined) => boolean;
function liggande(plan: Presentation | null, nu: number): Ligger {
  const vantar = new Set((plan ? korttider(plan) : []).filter(({ vand, syns }) => !vand && syns > nu).map(({ shoeDraw }) => shoeDraw));
  return (shoeDraw) => shoeDraw === undefined || !vantar.has(shoeDraw);
}

const bilden = ({ r, s, shoeDraw }: Kort, i: number): Kortbild => ({ nyckel: shoeDraw ?? -1 - i, kort: { r, s } });
const summan = (kort: readonly Kortbild[]): string => handtext(kort.flatMap(({ kort: k }) => k ?? []));

/**
 * Dealerns kort i den ordning de drogs. Läget bär bara det öppna kortet tills pengarna är bokförda, så det vända kortet och
 * extrakorten läses ur planen.
 */
function dealerkorten({ round }: Bordslage, plan: Presentation | null, ligger: Ligger, nu: number): readonly Kortbild[] {
  if (!round) return [];
  const { holeDraw, dealer } = round;
  const kort = new Map(dealer.map((k, i) => bilden(k, i)).filter(({ nyckel }) => ligger(nyckel)).map((k) => [k.nyckel, k.kort]));
  const vandning = plan ? korttider(plan).find(({ vand }) => vand) : undefined;
  for (const h of plan?.events ?? []) {
    if (h.type === 'deal' && h.to === 'dealer' && h.card && ligger(h.shoeDraw)) kort.set(h.shoeDraw, bilden(h.card, 0).kort);
    if (h.type === 'reveal' && vandning && nu >= vandning.syns) kort.set(h.shoeDraw, bilden(h.card, 0).kort);
  }
  // Baksidan tills det vänds, också om läget redan bär kortet.
  if (holeDraw !== undefined && ligger(holeDraw) && (!kort.has(holeDraw) || (vandning && nu < vandning.syns))) kort.set(holeDraw, null);
  return [...kort].sort(([a], [b]) => a - b).map(([nyckel, k]) => ({ nyckel, kort: k }));
}

function handerna(lage: Bordslage, ruta: number, ligger: Ligger, nu: number): readonly Handbild[] {
  const { round } = lage;
  if (!round) return [];
  const active = turOppen(lage, nu) && round.phase === 'decisions' ? round.active : -1;
  return round.hands.map((hand, i) => ({ hand, i })).filter(({ hand }) => hand.box === ruta).sort((a, b) => b.hand.handNr - a.hand.handNr)
    .map(({ hand, i }): Handbild => {
      const kort = hand.cards.filter(({ shoeDraw }) => ligger(shoeDraw)).map(bilden);
      return {
        // Samma regel som platsens utfall, för en hand i taget. En hand utan resultat får inget.
        utfall: platsutfall({ ...lage, round: { ...round, hands: [hand] } }, nu)[0]?.utfall ?? null,
        handNr: hand.handNr, iTur: i === active, kort, summa: summan(kort),
        // Läget säger det redan när kortet är draget. Före kortet hade ordet avslöjat det.
        sprucken: hand.busted === true && kort.length === hand.cards.length,
        dubblad: hand.doubled, insats: hand.stake, forsakring: hand.insured,
      };
    });
}

function fasen(lage: Bordslage, nu: number): Bordsfas {
  const { phase, round, owners, me } = lage;
  if (phase === 'bets') {
    if (me.seats.length > 0) return 'insats';
    return owners.some((_, box) => ledigRuta(lage, box)) ? 'utan_plats' : 'fullt';
  }
  if (phase === 'settled') return utfallSyns(lage, nu) ? 'avgjord' : 'given';
  if (!turOppen(lage, nu)) return 'given';
  if (round?.phase === 'insurance') return me.insuranceDue ? 'forsakring' : 'annans_tur';
  const iTur = round?.hands[round.active];
  return iTur && owners[iTur.box] === me.id ? 'min_tur' : 'annans_tur';
}

/** Tiden som räknas ner just nu. null när ingen väntar på någon. */
function nedrakningen(lage: Bordslage, nu: number): number | null {
  if (lage.phase === 'bets') return lage.deadline;
  return turOppen(lage, nu) ? lage.actionDeadline : null;
}
const helaSekunder = (till: number, nu: number): number => Math.max(0, Math.ceil((till - nu) / 1000));

export function bordsvy(underlag: Underlag, nu: number, val: Val): Bordsbild {
  const { lage, plan } = medKvittot(underlag, nu);
  const { phase, owners, bets, players, me, settings } = lage;
  const ligger = liggande(plan, nu);
  const till = nedrakningen(lage, nu);
  // Medan insatserna är öppna är det rutan som nästa marker hamnar på.
  const vald = phase !== 'bets' ? val.ruta : me.seats.length > 0 ? insatsruta(lage, val.ruta) : null;
  const kort = dealerkorten(lage, plan, ligger, nu);
  return {
    fas: fasen(lage, nu),
    rutor: owners.map((agare, ruta): Rutbild => {
      const spelare = agare === null ? undefined : players.find(({ id }) => id === agare);
      const insats = bets[ruta] ?? { main: 0, pp: 0, tp: 0 };
      return {
        ruta, agare: agare === null ? null : agare === me.id ? 'jag' : 'annan', ledig: ledigRuta(lage, ruta), vald: ruta === vald,
        redo: spelare?.ready ?? false, borta: spelare ? !spelare.online : false,
        insats, marker: markstapel(insats.main, settings.chips), hander: handerna(lage, ruta, ligger, nu),
      };
    }),
    dealer: { kort, summa: summan(kort) },
    sekunder: till === null ? null : helaSekunder(till, nu), saldo: me.available, valuta: me.currency, sprak: settings.language,
    pausadTill: me.pausedUntil !== null && me.pausedUntil > nu ? me.pausedUntil : null,
    knappar: mojligaKnappar(lage, nu), avgjord: avgjord(underlag, nu), konsol: konsolen(lage, nu, val),
    lamnar: players.some(({ id, leaving }) => id === me.id && leaving),
  };
}

/**
 * Rundans resultat från planens slut, annars null. Bara det servern har sagt: klienten räknar aldrig ut ett utfall. platser
 * och sido är mina, ur kvittot. De är tomma för den som inte var med, och när servern är för gammal för att skicka händerna.
 */
export function avgjord(underlag: Underlag, nu: number): Avgjord | null {
  const { lage, plan } = medKvittot(underlag, nu);
  if (!utfallSyns(lage, nu)) return null;
  const ligger = liggande(plan, nu);
  const synliga = [...(lage.round?.hands ?? []).flatMap(({ cards }) => cards), ...(lage.round?.dealer ?? [])]
    .flatMap(({ shoeDraw }) => (shoeDraw !== undefined && ligger(shoeDraw) ? shoeDraw : []));
  return { netto: rundansNetto(lage, nu), platser: platsutfall(lage, nu), sido: sidoutfall(lage, new Set(synliga)) };
}

/** Nästa tid efter nu då bilden kan ändras utan ett nytt läge: nastaTid, och varje hel sekund i nedräkningen. */
export function nastaAndring({ lage, plan }: Underlag, nu: number): number | null {
  const till = nedrakningen(lage, nu);
  const sekund = till === null || till <= nu ? null : till - (helaSekunder(till, nu) - 1) * 1000;
  const tid = nastaTid(lage, plan, nu);
  return sekund === null ? tid : Math.min(sekund, tid ?? sekund);
}
