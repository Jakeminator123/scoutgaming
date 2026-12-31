// Vad läget betyder för den som tittar: summor, markstaplar, utfall och möjliga knappar.
// Ren kod. Servern har redan avgjort varje utfall och varje belopp, och den har sista ordet om en knapp går att trycka på.
import { arBlackjack, handsumma } from '@scout/spel-blackjack/kontrakt/hand';
import type { Atgard, Bordshand, Bordslage, Kort } from '@scout/spel-blackjack/kontrakt/lage';
import { turOppen, utfallSyns } from './klocka.ts';

export type Utfall = 'vinst' | 'lika' | 'forlust';

/** Ett belopp som går att lita på: hela ören och aldrig under noll. Allt annat visas inte. */
export const arBelopp = (varde: unknown): varde is number => Number.isSafeInteger(varde) && (varde as number) >= 0;
/** ater är allt som kom tillbaka, insatsen inräknad. */
export const jamfor = (insats: number, ater: number): Utfall => (ater > insats ? 'vinst' : ater === insats ? 'lika' : 'forlust');

/** '14', eller '7/17' när ett ess kan räknas på två sätt. Tomt utan kort. */
export function handtext(kort: readonly Kort[]): string {
  if (kort.length === 0) return '';
  const { total, soft } = handsumma(kort);
  return soft && total < 21 ? `${total - 10}/${total}` : String(total);
}

/** Så många marker syns i insatsens och i vinstens stapel. Beloppet bredvid säger resten. */
const STAPEL = 5;
const VINSTSTAPEL = 8;

/** Insatsen som marker, den största underst. Bara de översta syns. Ett belopp under den minsta markern är en marker. */
export function markstapel(belopp: number, marker: readonly number[]): number[] {
  const valorer = marker.filter((varde) => varde > 0).sort((a, b) => b - a);
  if (!arBelopp(belopp) || belopp === 0 || valorer.length === 0) return [];
  const stapel: number[] = [];
  let rest = belopp;
  for (const varde of valorer) {
    stapel.push(...Array<number>(Math.min(Math.floor(rest / varde), STAPEL)).fill(varde));
    rest %= varde;
  }
  return stapel.length > 0 ? stapel.slice(-STAPEL) : [valorer.at(-1)!];
}

/** Vinsten som en egen stapel, i insatsens minsta marker. Tom utan vinst. */
export function vinststapel(insats: number, ater: number, marker: readonly number[]): number[] {
  const enhet = markstapel(insats, marker).at(-1);
  if (enhet === undefined || !arBelopp(ater) || ater <= insats) return [];
  const vinst = ater - insats;
  const hela = Array<number>(Math.min(Math.floor(vinst / enhet), VINSTSTAPEL)).fill(enhet);
  return [...hela, ...markstapel(vinst % enhet, marker)].slice(-VINSTSTAPEL);
}

/**
 * Servern tar bort rundan ur läget när den är betald, i samma stund som utfallet får synas. Klienten behåller därför
 * händerna från läget före, om det är samma runda vid samma bord och ingen hade något kvar att välja. Servern visar en
 * avgjord men obetald runda som dealerns tur. I decisions kan kort saknas. Allt annat är det nya läget.
 */
export function behallRundan(forra: Bordslage | null, nytt: Bordslage): Bordslage {
  const samma = forra !== null && nytt.phase === 'settled' && nytt.round === null && nytt.roundId !== null
    && forra.roundId === nytt.roundId && forra.roomId === nytt.roomId
    && (forra.round?.phase === 'dealer' || forra.round?.phase === 'settled');
  return samma ? { ...nytt, round: forra.round } : nytt;
}

/**
 * Försäkringens del av handens result, insatsen inräknad: serverns belopp. Reserv mot en äldre spelserver, och mot ett kvitto
 * från före fältet: tre gånger beloppet när dealern har blackjack, annars inget.
 */
const forsakringensDel = ({ insured, insuranceReturn }: Bordshand, dealer: readonly Kort[]): number =>
  insuranceReturn ?? (arBlackjack(dealer) ? insured * 3 : 0);

/**
 * Huvudinsatsen per plats när utfallet får synas, delade händer ihop. Försäkringen är ett eget vad och räknas inte med: dess
 * del av handens result dras av. Saknar en hand sitt resultat får platsen ingen rad.
 */
export function platsutfall(lage: Bordslage, nu: number): readonly { box: number; insats: number; ater: number; utfall: Utfall }[] {
  if (!lage.round || !utfallSyns(lage, nu)) return [];
  const { hands, dealer } = lage.round;
  return [...new Set(hands.map(({ box }) => box))].sort((a, b) => a - b).flatMap((box) => {
    let insats = 0, ater = 0;
    for (const hand of hands.filter((en) => en.box === box)) {
      const { stake, result } = hand;
      const huvuddel = result === null ? null : result - forsakringensDel(hand, dealer);
      if (!arBelopp(stake) || !arBelopp(huvuddel)) return [];
      insats += stake;
      ater += huvuddel;
    }
    return insats > 0 && arBelopp(insats) && arBelopp(ater) ? [{ box, insats, ater, utfall: jamfor(insats, ater) }] : [];
  });
}

/**
 * Försäkringen per plats när utfallet får synas: den del som platsutfall drar av. Saknar platsen resultat blir det ingen rad.
 * Reserven kräver också dealerns kort: med bara det öppna vet ingen om det blev blackjack.
 */
export function forsakringsutfall(lage: Bordslage, nu: number): ReturnType<typeof platsutfall> {
  const { hands = [], dealer = [] } = lage.round ?? {};
  return platsutfall(lage, nu).flatMap(({ box }) => {
    const platsens = hands.filter((hand) => hand.box === box);
    if (dealer.length < 2 && platsens.some(({ insuranceReturn }) => insuranceReturn === undefined)) return [];
    const insats = platsens.reduce((summa, { insured }) => summa + insured, 0);
    const ater = platsens.reduce((summa, hand) => summa + forsakringensDel(hand, dealer), 0);
    return insats > 0 && arBelopp(insats) && arBelopp(ater) ? [{ box, insats, ater, utfall: jamfor(insats, ater) }] : [];
  });
}

/**
 * Sidoinsatserna, var och en när alla kort den lästes ur syns. synliga är kortens shoeDraw. De ligger på platsens första
 * hand, också efter en delning.
 */
export function sidoutfall(
  { round }: Bordslage, synliga: ReadonlySet<number>,
): readonly { box: number; falt: 'pp' | 'tp'; insats: number; ater: number; utfall: Utfall }[] {
  return (round?.hands ?? []).filter(({ handNr }) => handNr === 1).flatMap(({ box, sideResults }) =>
    (['pp', 'tp'] as const).flatMap((falt) => {
      const svar = sideResults?.[falt];
      if (!svar || !arBelopp(svar.stake) || svar.stake === 0 || !arBelopp(svar.returned)) return [];
      const syns = svar.draws.length > 0 && svar.draws.every((drag) => typeof drag === 'number' && synliga.has(drag));
      return syns ? [{ box, falt, insats: svar.stake, ater: svar.returned, utfall: jamfor(svar.stake, svar.returned) }] : [];
    }));
}

/** En ruta som spelaren kan ta: utan ägare, eller vald av någon som inte har satsat medan insatserna är öppna. */
export function ledigRuta({ phase, owners, bets, me }: Bordslage, box: number): boolean {
  const agare = owners[box], insats = bets[box];
  if (agare === undefined || !insats || agare === me.id) return false;
  return agare === null || (phase === 'bets' && insats.main === 0 && insats.pp === 0 && insats.tp === 0);
}

/** Rutan som nästa marker läggs på: den valda om den går, annars den första egna, annars den första lediga. */
export function insatsruta(lage: Bordslage, vald: number | null): number | null {
  const { phase, owners, me } = lage;
  if (!me.active) return null;
  const gar = (box: number): boolean => owners[box] === me.id || (phase === 'bets' && ledigRuta(lage, box));
  if (vald !== null && gar(vald)) return vald;
  const forsta = me.seats[0] ?? owners.findIndex((_, box) => gar(box));
  return forsta < 0 ? null : forsta;
}

/** Försäkringens belopp för alla mina händer: halva insatsen på var och en. null utan hand, och när det inte går jämnt ut. */
export function forsakringsbelopp({ round, owners, me }: Bordslage): number | null {
  const halvor = (round?.hands ?? []).filter(({ box }) => owners[box] === me.id).map(({ stake }) => stake / 2);
  return halvor.length > 0 && halvor.every(arBelopp) ? halvor.reduce((summa, halva) => summa + halva, 0) : null;
}

/**
 * Handens försäkring. Medan de andra väljer står den bara i mitt eget svar, per ruta, och hör till rutans första hand. Sedan
 * har handen den själv. De två är samma pengar och läggs aldrig ihop.
 */
export function handensForsakring({ me }: Bordslage, { box, handNr, insured }: Bordshand): number {
  if (insured > 0 || handNr !== 1) return insured;
  return me.insurance?.find((svar) => svar.box === box)?.insats ?? 0;
}

export type Knappar = Readonly<{
  drag: readonly Atgard[]; forsakraJa: boolean; forsakraNej: boolean; satsa: boolean; angra: boolean; rensa: boolean;
  dubbla: boolean; allaRutor: boolean; upprepa: boolean; redo: boolean; nasta: boolean; lamna: boolean; pafyllning: boolean; paus: boolean;
}>;
const INGA: Knappar = Object.freeze({
  drag: Object.freeze([]), forsakraJa: false, forsakraNej: false, satsa: false, angra: false, rensa: false, dubbla: false, allaRutor: false,
  upprepa: false, redo: false, nasta: false, lamna: false, pafyllning: false, paus: false,
});

/**
 * Knapparna som gör något just nu, efter samma regler som servern prövar. Saldot och bordets högsta insats räknas inte
 * här, så servern kan ändå säga nej. Anslutningen och ett kommando på väg läggs till av den som ritar.
 */
export function mojligaKnappar(lage: Bordslage, nu: number): Knappar {
  const { phase, roundId, owners, bets, deadline, round, me, players, settings } = lage;
  const spelare = players.find(({ id }) => id === me.id);
  const pausad = me.pausedUntil !== null && me.pausedUntil > nu;
  // Den som lämnar har sagt sitt: servern spelar klart handen och svarar nej på allt annat. Pausen gäller kontot, inte bordet.
  if (spelare?.leaving) return { ...INGA, paus: !pausad };
  const tur = turOppen(lage, nu);
  const iTur = round?.hands[round.active];
  const minTur = tur && round?.phase === 'decisions' && iTur !== undefined && owners[iTur.box] === me.id;
  const forsakring = tur && round?.phase === 'insurance' && me.insuranceDue;

  const mina = me.active && phase === 'bets' ? me.seats.flatMap((box) => bets[box] ?? []) : [];
  const satsat = mina.some(({ main, pp, tp }) => main > 0 || pp > 0 || tp > 0);
  const satsa = phase === 'bets' && !pausad && !spelare?.ready && (deadline === null || nu < deadline) && insatsruta(lage, null) !== null;
  return {
    drag: minTur ? round.legalActions.filter((drag) => !pausad || drag === 'stand') : [],
    forsakraJa: forsakring && !pausad,
    forsakraNej: forsakring,
    satsa,
    // Bordet minns varje insatskommando i fönstret, också Rensa, och Ångra tar tillbaka det senaste. Här prövas bara att
    // fönstret är öppet för den som har en ruta. Om något finns kvar att ångra säger me.kanAngra, och det läser tryck.ts.
    angra: satsa && mina.length > 0,
    // Den som inte kunde dras får alltid ta tillbaka sin insats: också klar, pausad och efter tiden.
    rensa: satsat,
    dubbla: satsa && satsat,
    allaRutor: satsa && mina.length > 1,
    // Bordet upprepar bara det som låg på en ruta som spelaren har kvar. Ett äldre kvitto saknar händer, och då avgör servern.
    upprepa: satsa && mina.length > 0 && !satsat && me.lastSettlement !== null
      && (!me.lastSettlement.hands?.length || me.lastSettlement.hands.some(({ box }) => me.seats.includes(box))),
    redo: satsa && mina.some(({ main }) => main > 0),
    // Vem som helst vid bordet får öppna nästa fönster, också den som bara tittar.
    nasta: roundId !== null && utfallSyns(lage, nu),
    lamna: me.active,
    pafyllning: me.active && !pausad && settings.refill > 0,
    paus: !pausad,
  };
}
