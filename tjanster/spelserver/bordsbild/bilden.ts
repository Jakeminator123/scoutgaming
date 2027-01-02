// Bordsbildens innehåll, räknat ur det som spelarna vid bordet redan får se. Ren kod.
//
// In kommer bara synliga lägen, ett per spelare, och tiden då presentationen har visat klart. Ett synligt läge har varken
// skon, dealerns dolda kort eller ett utfall som inte är bokfört, så inget av det går att skriva här.
//
// En ny plan säger ändå mer än den har visat: fasen, turen och slutet följer av kort som ligger kvar i rörelsen. Given
// skickas därför utan kort, och allt annat under rundan först när planens tid har gått.
import type { Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Bordshand, Bordslage, Kort as Bordskort } from '@scout/spel-blackjack/kontrakt/lage';
import type { AvgjordHand, Bordsbild, Fas, Hand, Kort, Plats, Utfall } from '@scout/tjanster-sprites/kontrakt';

/** Allt utom det som sätts när bilden skickas. */
export type Innehall = Omit<Bordsbild, 'bolag' | 'bord' | 'dealer' | 'version' | 'skickad'>;
/** Vem som sitter där, så som Sprites får veta det. */
export type Vem = Pick<Plats, 'spelare' | 'namn' | 'historik'>;

/** fas är null medan något visas som inte får berättas än. Då ska bordet läsas om vid igen. */
export type Skede = Readonly<{ fas: Fas | null; synligFran: number; igen: number | null }>;

/** Dealerns dolda kort läggs bara i den första given. */
const arGiven = ({ kind, events }: Presentation): boolean =>
  kind === 'plan' && events.some((handelse) => handelse.type === 'deal' && handelse.to === 'dealer' && handelse.faceDown);

/** null: läget och presentationen hör inte ihop. Nästa varv har levererat den som saknas. */
export function skedet({ phase, plan, round, presentationVer, serverNow }: Bordslage, presentation: Presentation | null, nu: number): Skede | null {
  if ((presentation?.ver ?? 0) !== presentationVer) return null;
  // Ett nytt fönster öppnas först när det förra är visat, och en insats syns i samma stund som den är sparad.
  if (phase === 'bets') return { fas: 'insatser', synligFran: serverNow, igen: null };
  const visat = Math.max(plan?.endAt ?? 0, presentation?.endAt ?? 0);
  if (nu < visat) {
    const giv = phase === 'round' && presentation !== null && arGiven(presentation) && presentation.startAt <= nu;
    return { fas: giv ? 'giv' : null, synligFran: presentation?.startAt ?? visat, igen: visat };
  }
  if (phase === 'settled') return { fas: 'avgjord', synligFran: visat, igen: null };
  const fas = round?.phase === 'insurance' ? 'forsakring' : round?.phase === 'decisions' ? 'spelarens_tur' : 'dealerns_tur';
  return { fas, synligFran: visat, igen: null };
}

const oppet = ({ r, s }: Bordskort): Kort => `${r}${s}`;
const satsat = ({ stake, pp, tp, insured }: Bordshand): number => stake + pp + tp + insured;

/** Handens eget utfall. Försäkringen och sidoinsatserna avgör det aldrig. Bara en blackjack ger mer än dubbla insatsen. */
export function utfallet({ stake, busted, result, insuranceReturn = 0 }: Bordshand): Utfall {
  const ater = (result ?? 0) - insuranceReturn;
  if (busted || ater <= 0) return 'forlorade';
  if (ater <= stake) return 'lika';
  return ater > stake * 2 ? 'blackjack' : 'vann';
}

export const avgjordHand = (hand: Bordshand, runda: string): AvgjordHand =>
  ({ runda, utfall: utfallet(hand), insats: satsat(hand), netto: (hand.result ?? 0) + hand.sideReturn - satsat(hand) });

/** Spelarens kvitto för rundan på bordet, eller null. Det finns först när pengarna är bokförda. */
const kvittot = ({ roundId, me }: Bordslage): Bordslage['me']['lastSettlement'] =>
  (me.lastSettlement?.roundId === roundId ? me.lastSettlement : null);

/**
 * Saldot som bordet får veta. Ett ja till försäkringen drar halva insatsen direkt, men svaret är spelarens eget tills alla har
 * svarat. Så länge läggs beloppet tillbaka. Sedan står det i handens insured, som alla ser.
 */
const saldot = ({ me }: Bordslage): number => (me.insurance ?? []).reduce((summa, { insats }) => summa + insats, me.available);

/** bordet är ett av lägena, eller en åskådares när ingen sitter. agare har ett läge per spelare med en plats, i samma version. */
export function innehallet(
  fas: Fas, synligFran: number, bordet: Bordslage, agare: readonly Bordslage[], vem: (lage: Bordslage) => Vem,
): Innehall {
  const { owners, bets, round, roundId, deadline, actionDeadline, serverNow, settings, me } = bordet;
  const avgjord = fas === 'avgjord';
  /** Händerna som har visats: inga i insatserna och given, och kvittots när rundan är avgjord. */
  const hander = (lage: Bordslage): readonly Bordshand[] =>
    avgjord ? (kvittot(lage)?.hands ?? []) : fas === 'insatser' || fas === 'giv' ? [] : (round?.hands ?? []);
  const handen = (hand: Bordshand): Hand =>
    ({ nr: hand.handNr, kort: hand.cards.map(oppet), ...(avgjord ? { utfall: utfallet(hand) } : {}) });

  const platser = agare.flatMap((lage): Plats[] => {
    const uppgifter = vem(lage);
    return owners.flatMap((vems, plats): Plats[] => {
      if (vems !== lage.me.id) return [];
      const egna = hander(lage).filter(({ box }) => box === plats);
      const { main, pp, tp } = bets[plats]!;
      const insats = egna.length > 0 ? egna.reduce((summa, hand) => summa + satsat(hand), 0) : main + pp + tp;
      return [{ plats, ...uppgifter, saldo: saldot(lage), insats, hander: egna.map(handen) }];
    });
  });

  const slut = { insatser: deadline, forsakring: actionDeadline, spelarens_tur: actionDeadline, giv: null, dealerns_tur: null, avgjord: null }[fas];
  const dealern = avgjord ? agare.map(kvittot).find((kvitto) => kvitto?.dealer?.length)?.dealer : fas === 'insatser' || fas === 'giv' ? [] : round?.dealer;
  return {
    runda: fas === 'insatser' ? null : roundId, fas, sprak: settings.language, valuta: me.currency, synligFran,
    // Tiden kan ha gått ut utan att klockan har hunnit stänga fönstret.
    slut: slut === null ? null : Math.max(slut, synligFran, fas === 'insatser' ? serverNow : 0),
    tur: fas === 'spelarens_tur' ? (round?.hands[round.active]?.box ?? null) : null,
    dealerkort: (dealern ?? []).map(oppet), platser: platser.sort((a, b) => a.plats - b.plats),
  };
}
