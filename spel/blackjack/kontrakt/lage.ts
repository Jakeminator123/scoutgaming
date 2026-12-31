// Läget som servern skickar och klienten visar, och urvalet av vad en spelare får se.
// Varje belopp är i enheten som bordets gränser har. I drift är den hela ören, se Enheten i LAS-MIG.md.
import type { Sprak } from './granser.ts';

export type Valor = 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K';
export type Farg = '♠' | '♥' | '♦' | '♣';
/** serial är kortets nummer i skon före blandningen, shoeDraw platsen det drogs på. */
export type Kort = { r: Valor; s: Farg; serial?: number; shoeDraw?: number };
export type Atgard = 'hit' | 'stand' | 'double' | 'split';
export type Fas = 'dealing' | 'insurance' | 'decisions' | 'dealer' | 'settled';
/** Insatsen på en plats, alltid hela tal: huvudinsats, Perfect Pairs och 21+3. */
export type Insats = { main: number; pp: number; tp: number };
export type Sidoresultat = { stake: number; returned: number; profit: number; label: string; draws: (number | undefined)[] };
export type Hand = {
  box: number; splitFrom: number | null;
  stake: number; pp: number; tp: number;
  cards: Kort[]; done: boolean; doubled: boolean; busted?: boolean;
  /** Försäkringens belopp, halva insatsen. 0 utan försäkring. */
  insured: number;
  /** Allt som huvudhanden och försäkringen ger tillbaka, insatsen inräknad. null tills rundan är avgjord. */
  result: number | null;
  /** Den del av result som är försäkringens, insatsen inräknad. Saknas när spelservern är äldre än fältet. */
  insuranceReturn?: number;
  /** Det sidoinsatserna ger tillbaka. */
  sideReturn: number; sideLabels: string[]; sideResults?: { pp?: Sidoresultat; tp?: Sidoresultat };
};
export type Skovy = {
  id: string; total: number; remaining: number; dealt: number; cutAfter: number; cutReached: boolean;
  commitment: string; shufflePending: boolean; decks: number; burn: number;
};
export type Rundvy = {
  boxes: Hand[]; hands: Hand[]; dealer: Kort[]; phase: Fas; active: number;
  /** Platsen i skon för dealerns dolda kort. Själva kortet står aldrig här. */
  holeDraw?: number;
  legalActions: Atgard[];
};
export type Spelvy = { version: number; roundId: string | null; turnSeq: number; shoe: Skovy | null; round: Rundvy | null };

// Bordet ---------------------------------------------------------------------------------------------------------

/** Handens nummer på sin plats. Det ges när handen skapas och följer den hela rundan, också när platsen delas. */
export type HandNr = 1 | 2 | 3 | 4;
export type Bordshand = Hand & { handNr: HandNr };
/** Posterna i boxes är platsernas första händer och bär alltid nummer 1. */
export type Bordsrunda = Omit<Rundvy, 'boxes' | 'hands'> & { boxes: readonly Bordshand[]; hands: readonly Bordshand[] };
/** Kärnans vy där varje hand bär sitt nummer. */
export type Bordsvy = Omit<Spelvy, 'round'> & { round: Bordsrunda | null };

/** Det en spelare får se av bordet. Belopp är hela ören, tider millisekunder och configVersion spelversionens nummer. */
export type Bordslage = {
  contract: 'blackjack-table/1'; roomId: string; version: number; configVersion: number; windowId: string;
  phase: 'bets' | 'round' | 'settled'; roundId: string | null; turnSeq: number;
  /** Sant på ett bord som ingen har öppnat. */
  unopened: boolean;
  owners: readonly (string | null)[]; seatGen: readonly number[]; bets: readonly Insats[];
  deadline: number | null; actionDeadline: number | null;
  plan: { id: string; startAt: number; endAt: number; turnAt: number } | null;
  round: Bordsrunda | null; shoe: Skovy | null;
  /** Versionen av den senaste presentationen som är sparad. Bara för återanslutningen. */
  presentationVer: number;
  serverNow: number;
  players: readonly { id: string; seats: readonly number[]; ready: boolean; leaving: boolean; online: boolean }[];
  settings: {
    configVersion: number; language: Sprak; betMs: number; actionMs: number;
    limits: { min: number; max: number; sideMax: number }; chips: readonly number[]; refill: number;
  };
  me: {
    id: string; seats: readonly number[]; memberGen: number; active: boolean; available: number; currency: string;
    pausedUntil: number | null; insuranceDue: boolean;
    /** Sant när Ångra har något att ta tillbaka i det öppna insatsfönstret, också efter Rensa. Saknas när spelservern är äldre än fältet. */
    kanAngra?: boolean;
    /**
     * Spelarens eget svar om försäkring: beloppet per egen ruta, och en tom lista för nej. Finns från svaret tills alla har
     * svarat. Sedan står beloppet i handens insured, som alla ser. Saknas också när spelservern är äldre än fältet.
     */
    insurance?: readonly { box: number; insats: number }[];
    /**
     * Rundan som senast bokfördes för spelaren. insats är allt som drogs i den och ater allt som kom tillbaka. hands är
     * spelarens egna händer med utfallet, i rundans ordning, och dealer dealerns alla kort. De två saknas i ett läge som
     * sparades innan de fanns.
     */
    lastSettlement: { roundId: string; insats: number; ater: number; hands?: readonly Bordshand[]; dealer?: readonly Kort[] } | null;
  };
};

// Urvalet --------------------------------------------------------------------------------------------------------

export type Kontraktskod = 'lage_ogiltigt' | 'kommando_ogiltigt' | 'svar_ogiltigt';
/** Når aldrig en användare med sin text: kanalen svarar 400 för ett kommando och 503 för ett läge eller ett svar. */
export class KontraktFel extends Error {
  override readonly name = 'KontraktFel';
  readonly kod: Kontraktskod;

  constructor(kod: Kontraktskod) {
    super(kod);
    this.kod = kod;
  }
}

/** Bordet och spelaren som läget ska gälla. */
export type Lagesbindning = Readonly<{ bordId: string; spelareId: string }>;

/** Sju platser med högst fyra händer var. */
export const FLEST_HANDER = 28;
/** Åtta lekar ger aldrig en hand med fler kort än 21. */
const FLEST_KORT = 32;

/**
 * Läser ett värde som kan vara vad som helst och lämnar en egen kopia. Allt som inte har rätt form kastar KontraktFel med
 * koden. Ett fält som ingen frågar efter läses aldrig. Bara för kontraktets egna filer.
 */
export function lasare(kod: Kontraktskod) {
  const fel = (): never => {
    throw new KontraktFel(kod);
  };
  const prova = <T>(varde: unknown, ok: boolean): T => (ok ? (varde as T) : fel());
  const formen = (form: RegExp) => (varde: unknown): string => prova(varde, typeof varde === 'string' && form.test(varde));
  const ett = <T extends string | number>(...tillatna: readonly T[]) => (varde: unknown): T => prova(varde, tillatna.includes(varde as T));
  const plats = ett(0, 1, 2, 3, 4, 5, 6);
  function lista<T>(varde: unknown, las: (del: unknown) => T, hogst: number, minst = 0): T[] {
    if (!Array.isArray(varde) || varde.length < minst || varde.length > hogst) return fel();
    return Array.from(varde as unknown[], (del) => las(del));
  }
  return {
    fel, formen, ett, plats, lista,
    /** Ett vanligt objekt, som JSON.parse ger det. */
    post: (varde: unknown): Readonly<Record<string, unknown>> =>
      prova(varde, typeof varde === 'object' && varde !== null && Object.getPrototypeOf(varde) === Object.prototype),
    text: (varde: unknown): string => prova(varde, typeof varde === 'string' && varde.length <= 256),
    id: formen(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/),
    uuid: formen(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/),
    ja: (varde: unknown): boolean => prova(varde, typeof varde === 'boolean'),
    /** Ett helt tal: ett belopp i ören, en tid, ett nummer eller ett antal. */
    tal: (varde: unknown, minst = 0): number => prova(varde, Number.isSafeInteger(varde) && (varde as number) >= minst),
    kanske: <T>(varde: unknown, las: (varde: unknown) => T): T | null => (varde === null ? null : las(varde)),
    /** En till sju platser, var och en högst en gång. */
    platser(varde: unknown, minst: 0 | 1): number[] {
      const valda = lista(varde, plats, 7, minst);
      return new Set(valda).size === valda.length ? valda : fel();
    },
    handNr: ett(1, 2, 3, 4),
    /** Handens plats i rundans lista. */
    handIndex: (varde: unknown): number => prova(varde, Number.isInteger(varde) && (varde as number) >= 0 && (varde as number) < FLEST_HANDER),
    valor: ett<Valor>('A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'),
    farg: ett<Farg>('♠', '♥', '♦', '♣'),
    atgard: ett<Atgard>('hit', 'stand', 'double', 'split'),
  };
}

const { fel, formen, ett, post, text, id, ja, tal, kanske, lista, plats, platser, handNr, valor, farg, atgard } = lasare('lage_ogiltigt');
const valuta = formen(/^[A-Z]{3}$/);
const fasen = ett('bets', 'round', 'settled');
const rundfasen = ett<Fas>('dealing', 'insurance', 'decisions', 'dealer', 'settled');
const spraket = ett<Sprak>('en', 'sv');
const belopp = (varde: unknown): number => tal(varde);

/** Aldrig serial: den säger var kortet låg före blandningen. */
function kortet(varde: unknown): Kort & { shoeDraw: number } {
  const { r, s, shoeDraw } = post(varde);
  return { r: valor(r), s: farg(s), shoeDraw: tal(shoeDraw, 1) };
}
function sidoresultatet(varde: unknown): Sidoresultat {
  const { stake, returned, profit, label, draws } = post(varde);
  return { stake: tal(stake), returned: tal(returned), profit: tal(profit, -Infinity), label: text(label), draws: lista(draws, (drag) => tal(drag, 1), 3) };
}
function utfallet(varde: Readonly<Record<string, unknown>>): Pick<Hand, 'result' | 'insuranceReturn' | 'sideReturn' | 'sideLabels' | 'sideResults'> {
  const { result, insuranceReturn, sideReturn, sideLabels, sideResults } = varde;
  const ut = {
    result: kanske(result, belopp), ...(insuranceReturn === undefined ? {} : { insuranceReturn: tal(insuranceReturn) }),
    sideReturn: tal(sideReturn), sideLabels: lista(sideLabels, text, 4),
  };
  if (sideResults === undefined) return ut;
  const { pp, tp } = post(sideResults);
  return { ...ut, sideResults: { ...(pp === undefined ? {} : { pp: sidoresultatet(pp) }), ...(tp === undefined ? {} : { tp: sidoresultatet(tp) }) } };
}
function handen(varde: unknown, dolt: boolean): Bordshand {
  const hand = post(varde);
  const { box, splitFrom, stake, pp, tp, cards, done, doubled, busted, insured } = hand;
  return {
    box: plats(box), splitFrom: kanske(splitFrom, plats), handNr: handNr(hand.handNr), stake: tal(stake), pp: tal(pp), tp: tal(tp),
    cards: lista(cards, kortet, FLEST_KORT), done: ja(done), doubled: ja(doubled), ...(busted === undefined ? {} : { busted: ja(busted) }),
    insured: tal(insured),
    // Rundan kan vara avgjord här, men pengarna är inte bokförda. Sidoinsatserna avgörs redan vid given.
    ...(dolt ? { result: null, sideReturn: 0, sideLabels: [] } : utfallet(hand)),
  };
}
/** dolt är sant tills pengarna är bokförda. */
function rundan(varde: unknown, dolt: boolean): Bordsrunda {
  const runda = post(varde);
  const phase = rundfasen(runda.phase);
  const legalActions = lista(runda.legalActions, atgard, 4);
  const holeDraw = runda.holeDraw === undefined ? undefined : tal(runda.holeDraw, 1);
  const dealer = lista(runda.dealer, kortet, FLEST_KORT);
  // Korten före det dolda. Säger läget inte vilket som är dolt räknas alla som dolda.
  const oppna = dealer.filter(({ shoeDraw }) => holeDraw !== undefined && shoeDraw < holeDraw);
  const avgjord = phase === 'settled';
  if (!avgjord && oppna.length < dealer.length) fel();
  const dolj = dolt && avgjord;
  const boxes = lista(runda.boxes, (hand) => handen(hand, dolt), 7);
  const hands = lista(runda.hands, (hand) => handen(hand, dolt), FLEST_HANDER);
  // Rundan är densamma för alla vid bordet. Ett svar här innan alla har svarat är någons som de andra inte får se.
  if (phase === 'insurance' && [...boxes, ...hands].some(({ insured }) => insured > 0)) fel();
  return {
    boxes, hands,
    dealer: dolj ? oppna : dealer, phase: dolj ? 'dealer' : phase, active: tal(runda.active, -1),
    ...(holeDraw === undefined ? {} : { holeDraw }), legalActions: dolj ? [] : legalActions,
  };
}
function skon(varde: unknown): Skovy {
  const sko = post(varde);
  return {
    id: id(sko.id), total: tal(sko.total), remaining: tal(sko.remaining), dealt: tal(sko.dealt), cutAfter: tal(sko.cutAfter),
    cutReached: ja(sko.cutReached), commitment: text(sko.commitment), shufflePending: ja(sko.shufflePending), decks: tal(sko.decks), burn: tal(sko.burn),
  };
}
function insatsen(varde: unknown): Insats {
  const { main, pp, tp } = post(varde);
  return { main: tal(main), pp: tal(pp), tp: tal(tp) };
}
function planen(varde: unknown): NonNullable<Bordslage['plan']> {
  const plan = post(varde);
  return { id: id(plan.id), startAt: tal(plan.startAt), endAt: tal(plan.endAt), turnAt: tal(plan.turnAt) };
}
/** De som har en plats, och spelaren själv: högst åtta. Koordinatorn skickar med alla som är med vid bordet. */
function spelarna(varde: unknown, spelareId: string): Bordslage['players'] {
  if (!Array.isArray(varde)) return fel();
  const synliga = varde.map(post).filter((en) => en.id === spelareId || platser(en.seats, 0).length > 0);
  return lista(synliga, (en) => {
    const { id: vem, seats, ready, leaving, online } = post(en);
    return { id: id(vem), seats: platser(seats, 0), ready: ja(ready), leaving: ja(leaving), online: ja(online) };
  }, 8);
}
function installningarna(varde: unknown, spelversion: number): Bordslage['settings'] {
  const val = post(varde);
  const granser = post(val.limits);
  const [min, max, sideMax] = [tal(granser.min, 1), tal(granser.max, 1), tal(granser.sideMax)];
  const chips = lista(val.chips, (marke) => tal(marke, 1), 64, 1);
  if (tal(val.configVersion) !== spelversion || max < min || new Set(chips).size !== chips.length) fel();
  return {
    configVersion: spelversion, language: spraket(val.language), betMs: tal(val.betMs, 1), actionMs: tal(val.actionMs, 1),
    limits: { min, max, sideMax }, chips, refill: tal(val.refill),
  };
}
/** En hand i kvittot är alltid avgjord. */
function avraknadHand(varde: unknown): Bordshand {
  const hand = handen(varde, false);
  return hand.result === null ? fel() : hand;
}
/**
 * Kvittot för en bokförd runda, med händerna och dealerns kort där de finns. pagar är rundan på bordet så länge dess
 * pengar inte är bokförda: ett kvitto för den fäller läget, för det bär resultatet och dealerns dolda kort.
 */
function kvittot(varde: unknown, pagar: string | null): NonNullable<Bordslage['me']['lastSettlement']> {
  const { roundId, insats, ater, hands, dealer } = post(varde);
  if (roundId === pagar) fel();
  return {
    roundId: id(roundId), insats: tal(insats), ater: tal(ater),
    ...(hands === undefined ? {} : { hands: lista(hands, avraknadHand, FLEST_HANDER) }),
    ...(dealer === undefined ? {} : { dealer: lista(dealer, kortet, FLEST_KORT) }),
  };
}
/** Spelarens eget svar. En ruta som inte är hans fäller läget, för då är svaret någon annans. */
function forsakringssvaret(varde: unknown, egna: readonly number[]): NonNullable<Bordslage['me']['insurance']> {
  const rader = lista(varde, (rad) => {
    const { box, insats } = post(rad);
    return { box: plats(box), insats: tal(insats, 1) };
  }, 7);
  return platser(rader.map(({ box }) => box), 0).every((box) => egna.includes(box)) ? rader : fel();
}
function spelaren(varde: unknown, spelareId: string, pagar: string | null): Bordslage['me'] {
  const jag = post(varde);
  if (jag.id !== spelareId) fel();
  const { kanAngra, insurance } = jag;
  const seats = platser(jag.seats, 0);
  return {
    id: id(jag.id), seats, memberGen: tal(jag.memberGen), active: ja(jag.active), available: tal(jag.available),
    currency: valuta(jag.currency), pausedUntil: kanske(jag.pausedUntil, belopp), insuranceDue: ja(jag.insuranceDue),
    ...(kanAngra === undefined ? {} : { kanAngra: ja(kanAngra) }),
    ...(insurance === undefined ? {} : { insurance: forsakringssvaret(insurance, seats) }),
    lastSettlement: kanske(jag.lastSettlement, (kvitto) => kvittot(kvitto, pagar)),
  };
}

/**
 * Bara fälten i listan. Kastar vid fel bord, fel spelare, eller om dealerns dolda kort finns med före rundans slut.
 *
 * Så länge phase är 'round' är pengarna inte bokförda, och då är resultatet dolt: handens utfall och sidoinsatsernas. Är
 * rundan redan avgjord visas den som dealerns tur, utan dealerns kort från det dolda och framåt. Presentationen visar dem.
 * Kvittot i me.lastSettlement gäller då aldrig rundan på bordet. Efter bokföringen bär det spelarens händer och dealerns kort.
 *
 * En ny webb möter en gammal spelserver, och tvärtom: ett nytt fält får därför saknas, och ett okänt läses aldrig.
 *
 * Urvalet av ett urval är samma värde, så klienten kör det igen på det som kommer in.
 */
export function synligtLage(ratt: unknown, { bordId, spelareId }: Lagesbindning): Bordslage {
  const lage = post(ratt);
  if (lage.contract !== 'blackjack-table/1' || lage.roomId !== bordId) fel();
  const phase = fasen(lage.phase);
  const configVersion = tal(lage.configVersion);
  const roundId = kanske(lage.roundId, id);
  return {
    contract: 'blackjack-table/1', roomId: id(lage.roomId), version: tal(lage.version), configVersion, windowId: id(lage.windowId),
    phase, roundId, turnSeq: tal(lage.turnSeq), unopened: ja(lage.unopened),
    owners: lista(lage.owners, (vem) => kanske(vem, id), 7, 7), seatGen: lista(lage.seatGen, belopp, 7, 7), bets: lista(lage.bets, insatsen, 7, 7),
    deadline: kanske(lage.deadline, belopp), actionDeadline: kanske(lage.actionDeadline, belopp), plan: kanske(lage.plan, planen),
    round: kanske(lage.round, (runda) => rundan(runda, phase === 'round')), shoe: kanske(lage.shoe, skon),
    presentationVer: tal(lage.presentationVer), serverNow: tal(lage.serverNow), players: spelarna(lage.players, spelareId),
    settings: installningarna(lage.settings, configVersion), me: spelaren(lage.me, spelareId, phase === 'round' ? roundId : null),
  };
}
