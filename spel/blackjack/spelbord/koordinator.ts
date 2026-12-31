// Bordets kommandon och klockhändelser: låsplanen, kärnan, plånboken, kedjan och läget.
//
// Ren kod. Tiden kommer ur clock, slumpen ur random och allt sparat ur portarna i store. Varje kommando och varje
// händelse är en enhet: antingen sparas allt eller inget. Allt som tiden driver är en klockhändelse, som körningen
// frågar efter med dueTicks och kör med tick. Hur korten visas räknas aldrig här, så ett fel där når inte rundan.
// Belopp är hela ören.
import { ledgerKey, PlanbokFel, WalletDenied, type Planbokslasning } from '@scout/grund-planbok/regler';
import { digest, type RandomPort } from '@scout/grund-slump/kvitto';
import {
  fingerprint, LockSetExceeded, TableError, tickAnchor, tickIdOf, type Bordslager, type Bordsrad, type Bordsskrivning,
  type Klockenhet, type Klockhandelse, type Klockrad, type Klockslag, type Kommandoenhet, type Koordinator, type Lasplan,
  type Medlem, type Spelversion,
} from '@scout/grund-spelbord/portar';
import {
  BlackjackCoreError, newGame, publicView, step, type Handelse as Karnhandelse, type Kommando as Karnkommando, type Tackning,
  type Utfall,
} from '../karna/regler.ts';
import { SHOE_RESERVE_POLICY } from '../karna/sko.ts';
import { type Skobevis, verifyShoe } from '../karna/skobevis.ts';
import type { Atgard, Bordshand, Bordslage, Bordsvy, HandNr, Insats } from '../kontrakt/lage.ts';
import { avrakningsrader } from './avrakning.ts';
import { type Bordsregler, iSpel, regler, SpelversionFel } from './spelversion.ts';
import type { Bord, Bordstillstand, Utkorgsinnehall } from './typer.ts';

export const TABLE_CONTRACT = 'blackjack-table/1';
/**
 * Ett fullt bord där någon väntar: varje spelare behåller högst keepBoxes platser efter rundan. En väntan gäller i
 * waitingMs. Den som sitter utan att satsa lämnar sina platser efter idleSeatMs.
 */
export const FULL_TABLE = Object.freeze({ keepBoxes: 3, waitingMs: 30_000, idleSeatMs: 90_000 } as const);
/**
 * En förnyad väntan skriver inte bordets rad när den förra är yngre än så. Väntan är då högst så här gammal plus
 * klientens tio sekunder mellan två försök, så ett tappat försök ryms ändå i waitingMs.
 */
export const WAIT_WRITE_AFTER_MS = 5000;
/** Så länge står resultatet innan nästa fönster öppnas av sig självt. */
export const RESULT_HOLD_MS = 4000;
const PAUS_MS = 86_400_000;

const INSATSKOMMANDON = ['bet', 'undo', 'clear', 'doubleBets', 'allSeats', 'repeat'] as const;
const KOMMANDON = [...INSATSKOMMANDON, 'join', 'leave', 'ready', 'act', 'insurance', 'next', 'pause', 'refill', 'wait'] as const;
type Op = (typeof KOMMANDON)[number];
type Insatskommando = (typeof INSATSKOMMANDON)[number];
/** Det en pausad spelare inte får göra. Att stanna och att tacka nej till försäkring är alltid tillåtet. */
const PAUSEN_STOPPAR: ReadonlySet<Op> = new Set<Op>(['join', 'refill', 'bet', 'undo', 'doubleBets', 'allSeats', 'repeat', 'ready', 'wait']);
/**
 * Det av kommandot som står i kedjan. Raderna går aldrig att ta bort, så resten av det som spelaren skickade bokförs inte.
 * Fälten här prövar kommandot självt, och ett nekat kommando lämnar ingen rad.
 */
const BOKFORS: Partial<Record<Op, readonly ('action' | 'seat' | 'field' | 'chip' | 'take')[]>> = {
  bet: ['seat', 'field', 'chip'], allSeats: ['chip'], act: ['action'], insurance: ['take'],
};
/** I en dragen runda är varje fel ett driftfel: händelsen är kvar och körs om. Bara försäkringens täckning får vänta. */
const KASTAR: ReadonlySet<Klockslag> = new Set<Klockslag>(['round.settle', 'turn.autostand', 'insurance.timeout', 'round.next']);
/** Ett nej från plånboken blir här blocked, och händelsen prövas igen när kontot eller reservationen har ändrats. */
const KAN_VANTA: ReadonlySet<Klockslag> = new Set<Klockslag>(['window.close', 'insurance.timeout']);
/** De händelser som beror på om spelet är öppet. */
const FOLJER_SPELET: ReadonlySet<Klockslag> = new Set<Klockslag>(['window.close', 'round.next']);

/** Det spelaren skickade. Inget fält utom de tre första är prövat: kommandot jämför själv det som det använder. */
type Indata = Record<
  'memberGen' | 'seats' | 'seatGens' | 'windowId' | 'seat' | 'field' | 'chip' | 'roundId' | 'turnSeq' | 'box' | 'handIndex' | 'action'
  | 'phase' | 'take', unknown
> & { roomId: string; commandId: string; op: Op };
/** Raden i kedjan som utlöste steget, och det som gör dess rörelser i ledgern unika. */
type Orsak = {
  parent: number; cause: { eventId: number; source: 'player request' | 'table tick' };
  origin: { namespace: 'command' | 'tick'; actorId: string; identity: string };
};
/** Allt ett kommando arbetar med efter de gemensamma prövningarna. */
type Kommandolage = Orsak & {
  tx: Kommandoenhet; r: Bord; cfg: Bordsregler; actorId: string; me: Medlem | null; egna: number[]; input: Indata; t: number;
};
type Korthandelse = Extract<Karnhandelse, { payload: { draws: unknown } }>;
/** Ett steg i kärnan som är skrivet i kedjan. seq är radens nummer och kort antalet dragna kort. */
type Steg = { op: Karnkommando['op']; ut: Utfall; seq: number; kort: number; fore: Bordsvy };
/** Det som en händelse väntar på. En reservation som saknas har gen null, också när den jämförs. */
type Hinder = { playerId: string; reservationId: string | null; walletGen: string; reservationGen: string | null };
type Versioner = Readonly<{ version: number; presentationVer: number; spelversion: number }>;

function neka(code: string, message: string): never {
  throw new TableError(code, message);
}
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const arId = (varde: unknown): varde is string => typeof varde === 'string' && UUID.test(varde);
const arPlats = (varde: unknown): varde is number => Number.isInteger(varde) && (varde as number) >= 0 && (varde as number) < 7;

/** Den sista som svarar startar något för alla. Hans svar och kvitto bär ändå bara hans egen rad i ledgern. */
const baraEgen = (ledger: Readonly<Record<string, string>>, p: string): Record<string, string> =>
  Object.fromEntries(Object.entries(ledger).filter(([vem]) => vem === p));

// Bordets tillstånd ------------------------------------------------------------------------------------------------

const tomInsats = (): Insats => ({ main: 0, pp: 0, tp: 0 });
const tommaInsatser = (): Insats[] => Array.from({ length: 7 }, tomInsats);
const summa = ({ main, pp, tp }: Insats): number => main + pp + tp;
const sorterade = (id: readonly (string | null | undefined)[]): string[] => [...new Set(id.filter((ett) => ett != null))].sort();
const platserFor = (r: Bord, p: string): number[] => r.owners.flatMap((agare, plats) => (agare === p ? [plats] : []));
const satsande = (r: Bord): string[] => sorterade(r.owners.filter((_, plats) => summa(r.bets[plats]!) > 0));
const harHuvudinsats = (insatser: readonly Insats[]): boolean => insatser.some(({ main }) => main > 0);
const rundan = (r: Bord): string | null => (r.phase === 'bets' ? null : r.roundId);
const insatsreservation = (r: Bord, p: string): string => `${r.roomId}:${r.windowId}:${p}:stake`;
const forsakringsreservation = (r: Bord, p: string): string => `${r.roomId}:${r.roundId}:${p}:insurance`;

/** Allt som börjar om med ett nytt insatsfönster. */
const tomtFonster = (windowId: string, at: number) => ({
  windowId, windowAt: { windowId, at }, phase: 'bets', roundPhase: null, bets: tommaInsatser(), ready: [], history: {}, deadline: null,
  actionDeadline: null, settledAt: null, plan: null, insurance: {}, leaving: [], boxesAfterRound: {}, unplayed: {}, waiting: {}, lastAct: {},
  handNr: [],
}) satisfies Partial<Bordstillstand>;

/** null: ingen har öppnat bordet. En rad som skrevs innan de fyra första fälten fanns får dem tomma. */
function bordet(rad: Bordsrad | null): Bord | null {
  const tillstand = rad?.tillstand as Bordstillstand | null | undefined;
  if (!rad || !tillstand) return null;
  const senare = { unplayed: {}, waiting: {}, lastAct: {}, windowAt: null };
  return { ...senare, ...tillstand, version: rad.version, configVersion: rad.spelversion, presentationVer: rad.presentationVer };
}
const FASER = { bets: 'open', round: 'running', settled: 'settled' } as const;
const skrivBord = (tx: Klockenhet, { version, configVersion, presentationVer, ...tillstand }: Bord): Promise<void> => {
  const { phase, roundId, roomId } = tillstand;
  const rad: Bordsskrivning = {
    tillstand, fas: FASER[phase], oppenRundaId: phase === 'bets' ? null : roundId, version, spelversion: configVersion, presentationVer,
    iSpel: iSpel(tillstand),
  };
  return tx.rooms.write(roomId, rad);
};

/** Kärnans vy där varje hand bär sitt nummer. Aldrig skons ordning eller det dolda kortet. */
function vyn(r: Bord): Bordsvy {
  const { round, ...vy } = publicView(r.game);
  if (!round) return { ...vy, round };
  const hands = round.hands.map((hand, i) => ({ ...hand, handNr: r.handNr[i]! }));
  return { ...vy, round: { ...round, boxes: round.boxes.map((hand) => ({ ...hand, handNr: 1 as const })), hands } };
}
const handerna = (r: Bord): readonly Bordshand[] => vyn(r).round?.hands ?? [];
const handerFor = (r: Bord, p: string): readonly Bordshand[] => handerna(r).filter(({ box }) => r.owners[box] === p);

/** Handens nummer ges när handen skapas. En delad hand behåller sitt, och den nya, direkt till höger, får platsens nästa. */
function handnummer({ round }: Bordsvy, nu: readonly HandNr[], command: Karnkommando, ut: Utfall): HandNr[] {
  if (command.op === 'start') return ut.view.round!.hands.map(() => 1);
  if (command.op !== 'act' || command.action !== 'split') return [...nu];
  const { hands, active } = round!;
  const paPlatsen = hands.filter(({ box }) => box === hands[active]!.box).length;
  return nu.toSpliced(active + 1, 0, (paPlatsen + 1) as HandNr);
}

function taPlats(r: Bord, plats: number, actorId: string): void {
  const fore = r.owners[plats];
  r.owners[plats] = actorId;
  r.seatGen[plats]!++;
  // Ångra bär hela bordets insatser. En annans insats på platsen får aldrig följa med till den nya ägaren.
  for (const insatser of r.history[actorId] ?? []) insatser[plats] = tomInsats();
  // Den som blev av med sin sista plats utan insats är inte längre klar.
  if (fore && !platserFor(r, fore).some((i) => r.bets[i]!.main > 0)) r.ready = r.ready.filter((p) => p !== fore);
}
function lamnaPlats(r: Bord, plats: number): void {
  r.owners[plats] = null;
  r.seatGen[plats]!++;
}

/** De som väntar på en plats vid tiden at, och fortfarande saknar en. */
const vantande = (r: Bord, at: number): string[] =>
  sorterade(Object.keys(r.waiting).filter((p) => at - r.waiting[p]! < FULL_TABLE.waitingMs && !r.owners.includes(p)));
/** Spelarens platser i rundan som just avgjordes, i den ordning de spelades: från höger till vänster. */
const spelordning = (r: Bord, p: string): number[] => {
  const senast = r.lastSettlement[p];
  return senast?.roundId === r.roundId ? [...new Set(senast.hander.map(({ box }) => box).reverse())] : [];
};
/**
 * Platserna som spelaren behåller till nästa fönster: de han valde under rundan, annars de han har utom dem han inte
 * satsade på. Väntar någon på en plats behåller han högst keepBoxes: de som spelades först, sedan den lägsta han tog under
 * rundan. Taket lämnar alltid minst en plats och avslutar därför aldrig ett medlemskap.
 */
function behaller(r: Bord, p: string, medTak: boolean): number[] {
  const kvar = (r.boxesAfterRound[p] ?? platserFor(r, p).filter((i) => !(r.unplayed[p] ?? []).includes(i))).filter((i) => r.owners[i] === p);
  if (!medTak || kvar.length <= FULL_TABLE.keepBoxes) return kvar;
  const ordning = spelordning(r, p);
  const rang = (i: number): number => (ordning.includes(i) ? ordning.indexOf(i) : ordning.length + i);
  return kvar.sort((a, b) => rang(a) - rang(b)).slice(0, FULL_TABLE.keepBoxes).sort((a, b) => a - b);
}
/** De som blir av med sin sista plats när nästa fönster öppnas. Samma urval som nyttFonster gör, för låsplanen. */
const forlorarSista = (r: Bord): string[] => sorterade(r.owners).filter((p) => behaller(r, p, false).length === 0);

/** Spelarna med en hand som ännu inte har svarat på försäkringen. */
const utanSvar = (r: Bord): string[] => sorterade(handerna(r).map(({ box }) => r.owners[box])).filter((p) => !Object.hasOwn(r.insurance, p));
/**
 * Spelarens eget svar medan de andra väntar: beloppen som forsakra reserverade, en per hand, och en tom lista för nej.
 * Svaret ligger kvar i r.insurance efter frågan, så fasen prövas. Sedan gäller handens insured.
 */
function forsakringssvaret(r: Bord, p: string): Bordslage['me']['insurance'] {
  if (r.roundPhase !== 'insurance' || !Object.hasOwn(r.insurance, p)) return undefined;
  return r.insurance[p] ? handerFor(r, p).map(({ box, stake }) => ({ box, insats: stake / 2 })) : [];
}

/**
 * Har Ångra något att ta tillbaka? Jämför med rutorna spelaren har nu: ett steg som bara rör en ruta som någon annan har
 * tagit, eller en annans insats, ger inget tillbaka. Säger inget om tiden, pausen eller Redo.
 */
const kanAngra = (r: Bord, p: string): boolean =>
  r.phase === 'bets' && platserFor(r, p).some((i) => {
    const { main, pp, tp } = r.bets[i]!;
    return (r.history[p] ?? []).some((steg) => steg[i]!.main !== main || steg[i]!.pp !== pp || steg[i]!.tp !== tp);
  });

export function skapaKoordinator({ store, clock: nu, random, absentMs = 120_000, onlineMs = 15_000, maxLockAttempts = 4 }: {
  store: Bordslager; clock: () => number; random: RandomPort; absentMs?: number; onlineMs?: number; maxLockAttempts?: number;
}): Koordinator {
  // Kedjan och skorna ----------------------------------------------------------------------------------------------

  const bokfor = async (
    tx: Klockenhet, bordId: string, rundaId: string | null, type: string, payload: unknown,
    { parent = null, skoId = null }: { parent?: number | null; skoId?: string | null } = {},
  ): Promise<number> => (await tx.audit.append({ room: bordId, roundId: rundaId, shoeId: skoId, at: nu(), parent, type, payload })).seq;

  async function oppnaSko(tx: Klockenhet, bordId: string, payload: { shoeId: string; commitment: string }): Promise<void> {
    const { shoeId: skoId, commitment } = payload;
    await tx.audit.openShoe({ shoeId: skoId, room: bordId, commitment, openedAt: nu() });
    await bokfor(tx, bordId, null, 'shoe.opened', payload, { skoId });
  }

  /** Beviset prövas mot åtagandet i skons rad och mot kedjans egna dragningar, och binds till starten som utlöste bytet. */
  async function stangSko(
    tx: Klockenhet, bordId: string, { shoeId: skoId, proof }: { shoeId: string; proof: Skobevis }, handelser: readonly Karnhandelse[], parent: number,
  ): Promise<void> {
    const start = handelser.find((h): h is Korthandelse => h.type === 'engine.start');
    const sko = await tx.audit.shoe(skoId);
    if (!start || !sko) throw new Error('En sko stängs bara av en start, och bara om den är öppnad.');
    const bevis = { ...proof, commandDraws: (await tx.audit.engineDraws(bordId, skoId)) as Skobevis['draws'] };
    const closure = {
      proofDigest: digest(bevis), reason: proof.reason, policy: SHOE_RESERVE_POLICY,
      boxes: start.payload.bets!.filter(({ main }) => main > 0).length, nextShoeId: start.payload.shoeId,
      nextRoundId: start.roundId, triggerEvent: parent,
    };
    const verification = verifyShoe(bevis, sko.commitment, { status: 'verified', ...closure });
    await tx.audit.closeShoe({ shoeId: skoId, room: bordId, proof: bevis, closedAt: nu() });
    await bokfor(tx, bordId, null, 'shoe.closed', { shoeId: skoId, verification, closure }, { parent, skoId });
  }

  // Kärnan och presentationen ---------------------------------------------------------------------------------------

  /**
   * Kör kärnan och skriver dess händelser: skorna, sedan det som betala gör i plånboken, sist engine.* i kedjan.
   * Bordet ändras först när allt är skrivet, så ett nej från plånboken lämnar det som det var.
   */
  async function korKarnan(
    tx: Klockenhet, r: Bord, { limits }: Bordsregler, command: Karnkommando, funding: Tackning | undefined, { parent, cause }: Orsak,
    betala: (ut: Utfall) => Promise<readonly string[]> = async () => [],
  ): Promise<Steg> {
    const fore = vyn(r);
    let ut: Utfall;
    try {
      ut = step(r.game, command, { limits }, { random, funding });
    } catch (fel) {
      if (fel instanceof BlackjackCoreError) neka(fel.code, fel.message);
      throw fel;
    }
    let seq = 0;
    let kort = 0;
    for (const handelse of ut.events) {
      if (handelse.type === 'shoe.opened') await oppnaSko(tx, r.roomId, handelse.payload);
      else if (handelse.type === 'shoe.closed') await stangSko(tx, r.roomId, handelse.payload, ut.events, parent);
      else {
        const { shoeId, version, draws, phase, ...falt } = handelse.payload;
        const ledgerIds = await betala(ut);
        kort += draws.length;
        const rad = { ...falt, cause, shoeId, version, draws, phase, ...(ledgerIds.length > 0 ? { ledgerIds } : {}) };
        seq = await bokfor(tx, r.roomId, handelse.roundId, handelse.type, rad, { parent, skoId: shoeId });
      }
    }
    Object.assign(r, {
      game: ut.state, roundId: ut.state.roundId, roundPhase: ut.state.paid ? 'collected' : (ut.view.round?.phase ?? null),
      handNr: handnummer(fore, r.handNr, command, ut),
    } satisfies Partial<Bord>);
    return { op: command.op, ut, seq, kort, fore };
  }

  /** Tiden som rundan väntar på visningen beror bara på antalet kort och versionens två tal. */
  async function planera(tx: Klockenhet, r: Bord, cfg: Bordsregler, { op, ut, seq, kort, fore }: Steg, action: Atgard | null = null): Promise<void> {
    const startAt = nu();
    const endAt = startAt + cfg.leadMs + kort * cfg.cardMs;
    const plan = { id: random.uuid(), startAt, endAt, turnAt: endAt };
    r.plan = plan;
    r.actionDeadline = r.roundPhase === 'decisions' || r.roundPhase === 'insurance' ? endAt + cfg.actionMs : null;
    const auditSeq = await bokfor(
      tx, r.roomId, r.roundId, 'presentation.plan',
      { planId: plan.id, language: cfg.language, startAt, endAt, status: 'scheduled; not a playback acknowledgement' }, { parent: seq },
    );
    await laggIUtkorg(tx, r, cfg, { kind: 'plan', op, action, before: fore }, auditSeq, plan.id, { planId: plan.id, startAt, endAt, events: ut.publicEvents });
  }

  /** Vyn före och efter, i samma transaktion som steget. Den som visar raden räknar själv ut händelserna. */
  async function laggIUtkorg(
    tx: Klockenhet, r: Bord, { language }: Bordsregler,
    { kind, op = null, action = null, before = null }: Pick<Utkorgsinnehall['presentation'], 'kind'> & Partial<Pick<Utkorgsinnehall['presentation'], 'op' | 'action' | 'before'>>,
    auditSeq: number, talkId: string, plan?: Pick<Utkorgsinnehall, 'planId' | 'startAt' | 'endAt' | 'events'>,
  ): Promise<void> {
    const at = nu();
    const payload: Utkorgsinnehall = {
      roundId: kind === 'window' ? null : r.roundId, ...(plan ?? { planId: null, startAt: at, endAt: at, events: [] }), language,
      presentation: {
        contract: 'blackjack-presentation/1', kind, op, action, windowId: r.windowId, configVersion: r.configVersion, before,
        after: kind === 'window' ? null : vyn(r),
      },
    };
    await tx.outbox.put({ roomId: r.roomId, auditSeq, talkId, ver: ++r.presentationVer, payload });
  }

  // Fönstren och platserna ------------------------------------------------------------------------------------------

  /** Den första som sätter sig öppnar bordet. Versionen är prövad, och spelarens valuta också. */
  async function oppnaBord(tx: Klockenhet, bordId: string, configVersion: number): Promise<Bord> {
    const { state: game, events } = newGame({ random });
    const r: Bord = {
      contract: TABLE_CONTRACT, roomId: bordId, version: 0, configVersion, presentationVer: 0, ...tomtFonster(random.uuid(), nu()),
      owners: Array<string | null>(7).fill(null), seatGen: Array<number>(7).fill(0), roundId: null, lastBets: {}, lastSettlement: {}, game,
    };
    for (const { type, payload } of events) if (type === 'shoe.opened') await oppnaSko(tx, bordId, payload);
    return r;
  }

  async function avslutaMedlem(tx: Klockenhet, bordId: string, p: string): Promise<void> {
    const medlem = await tx.members.get(bordId, p);
    if (medlem?.active) await tx.members.put(bordId, { ...medlem, active: false, memberGen: medlem.memberGen + 1 });
  }

  /**
   * Öppnar nästa insatsfönster på versionen som anroparen har läst. Platserna som inte behålls släpps, med en rad i kedjan
   * per spelare. Den som blir utan plats lämnar bordet, och måste därför finnas i låsplanen: se forlorarSista.
   */
  async function nyttFonster(tx: Klockenhet, r: Bord, version: Spelversion, parent: number | null = null): Promise<void> {
    const cfg = regler(version);
    const t = nu();
    const waiting = vantande(r, t);
    for (const p of sorterade(r.owners)) {
      const spelade = behaller(r, p, false);
      const kvar = behaller(r, p, waiting.length > 0);
      const boxes = platserFor(r, p).filter((i) => !spelade.includes(i));
      const forManga = spelade.filter((i) => !kvar.includes(i));
      if (boxes.length + forManga.length === 0) continue;
      for (const i of [...boxes, ...forManga]) lamnaPlats(r, i);
      const memberEnded = platserFor(r, p).length === 0;
      if (memberEnded) await avslutaMedlem(tx, r.roomId, p);
      const reason = Object.hasOwn(r.boxesAfterRound, p) ? 'boxes changed' : 'unplayed';
      if (boxes.length > 0) await bokfor(tx, r.roomId, r.roundId, 'seat.release', { playerId: p, boxes, reason, memberEnded }, { parent });
      if (forManga.length > 0) {
        await bokfor(tx, r.roomId, r.roundId, 'seat.release', { playerId: p, boxes: forManga, reason: 'table full', waiting, memberEnded }, { parent });
      }
    }
    Object.assign(r, { ...tomtFonster(random.uuid(), t), configVersion: version.version } satisfies Partial<Bord>);
    const seq = await bokfor(tx, r.roomId, null, 'presentation.window', { windowId: r.windowId, configVersion: r.configVersion });
    await laggIUtkorg(tx, r, cfg, { kind: 'window' }, seq, `${r.windowId}:window`);
  }

  /** Den som väntar på att få lämna gör det här, innan fönstret öppnas. Hans egen händelse blir sedan inaktuell. */
  async function oppnaNasta(tx: Klockenhet, r: Bord, version: Spelversion, parent: number): Promise<void> {
    for (const p of r.leaving) await slappPlatser(tx, r, p);
    if (r.phase === 'settled') await nyttFonster(tx, r, version, parent);
  }

  /** Insatsens reservation släpps, men aldrig ett ja till försäkring: det är bindande. */
  async function slappPlatser(tx: Klockenhet, r: Bord, p: string): Promise<void> {
    for (const i of platserFor(r, p)) {
      lamnaPlats(r, i);
      r.bets[i] = tomInsats();
    }
    r.ready = r.ready.filter((ett) => ett !== p);
    r.leaving = r.leaving.filter((ett) => ett !== p);
    for (const falt of [r.history, r.boxesAfterRound, r.unplayed, r.lastAct]) delete falt[p];
    if (r.phase === 'bets') await tx.wallet.release(p, { reservationId: insatsreservation(r, p) });
    await avslutaMedlem(tx, r.roomId, p);
    if (r.phase === 'settled' && r.owners.every((agare) => agare === null)) {
      // Den sista lämnar alltid. Går nästa version inte att binda, eller är spelet stängt, står bordet kvar i settled.
      const { version, oppet } = await tx.versioner.aktuell(r.roomId);
      if (oppet && garAttBinda(version)) await nyttFonster(tx, r, version);
    }
    if (r.phase === 'bets' && !harHuvudinsats(r.bets)) r.deadline = null;
  }
  function garAttBinda(version: Spelversion): boolean {
    try {
      regler(version);
      return true;
    } catch (fel) {
      if (fel instanceof SpelversionFel) return false;
      throw fel;
    }
  }

  // Rundan ----------------------------------------------------------------------------------------------------------

  /**
   * Täckningen per plats ur spelarnas öppna reservationer. Saknas en reservation, eller täcker den inte exakt, är det
   * plånbokens nej för den spelaren innan kärnan körs. Händelsen kan då prövas igen när reservationen är hel.
   */
  async function reserverat(tx: Klockenhet, r: Bord, kind: 'stake' | 'insurance'): Promise<Tackning> {
    const reserved: Record<number, number> = {};
    for (const p of sorterade(r.owners)) {
      const poster = kind === 'stake'
        ? platserFor(r, p).map((box) => ({ box, amount: summa(r.bets[box]!) })).filter(({ amount }) => amount > 0)
        : handerFor(r, p).filter(() => r.insurance[p]).map(({ box, stake }) => ({ box, amount: stake / 2 }));
      if (poster.length === 0) continue;
      const reservationId = kind === 'stake' ? insatsreservation(r, p) : forsakringsreservation(r, p);
      const reservation = await tx.wallet.reservation(reservationId);
      if (reservation?.amount !== poster.reduce((n, { amount }) => n + amount, 0)) {
        const reason = reservation ? (`reservation does not cover the ${kind}` as const) : 'no reservation';
        throw new WalletDenied({ playerId: p, reservationId, walletGen: await tx.wallet.gen(p), reason });
      }
      for (const { box, amount } of poster) reserved[box] = (reserved[box] ?? 0) + amount;
    }
    return { available: 0, reserved: { stake: {}, insurance: {}, [kind]: reserved } };
  }
  const nyckel = (r: Bord, { origin }: Orsak, playerId: string, effect: string): string => ledgerKey({ ...origin, roomId: r.roomId, playerId, effect });

  /** Från den sista som blir klar, eller när fönstrets tid är slut. Pengarna dras ur reservationerna, en spelare i taget. */
  async function starta(tx: Klockenhet, r: Bord, cfg: Bordsregler, orsak: Orsak) {
    if (r.phase !== 'bets' || !harHuvudinsats(r.bets)) neka('NO_BETS', 'Det finns ingen insats.');
    const spelare = satsande(r);
    const funding = await reserverat(tx, r, 'stake');
    const startedSeq = await bokfor(
      tx, r.roomId, null, 'round.started', { owners: r.owners, bets: r.bets, configVersion: r.configVersion, triggerEvent: orsak.parent },
    );
    const ledger: Record<string, string> = {};
    const steg = await korKarnan(tx, r, cfg, { op: 'start', bets: r.bets }, funding, orsak, async ({ state }) => {
      const rundaId = state.roundId!;
      await tx.rundor.oppna({ rundaId, bordId: r.roomId, spelversion: r.configVersion, skoId: state.shoe!.id, vid: nu() });
      for (const p of spelare) {
        const key = nyckel(r, orsak, p, 'consume:stake');
        ledger[p] = (await tx.wallet.consume(p, { reservationId: insatsreservation(r, p), key, rundaId })).ledgerId;
      }
      return Object.values(ledger);
    });
    for (const p of spelare) {
      r.lastBets[p] = Object.fromEntries(platserFor(r, p).filter((i) => r.bets[i]!.main > 0).map((i) => [i, { ...r.bets[i]! }]));
    }
    // Platser utan insats släpps när rundan är slut, om ägaren inte väljer platser under den. Inget lämnar en öppen hand.
    r.unplayed = {};
    for (const p of sorterade(r.owners)) {
      const tomma = platserFor(r, p).filter((i) => r.bets[i]!.main === 0);
      if (tomma.length > 0) r.unplayed[p] = tomma;
    }
    Object.assign(r, { phase: 'round', deadline: null, insurance: {}, history: {}, ready: [], settledAt: null } satisfies Partial<Bord>);
    await planera(tx, r, cfg, steg);
    return { roundId: r.roundId, ledger, startedSeq };
  }

  /** Det sista svaret, eller klockan, drar varje ja till försäkring. */
  async function avgorForsakring(tx: Klockenhet, r: Bord, cfg: Bordsregler, orsak: Orsak) {
    const tar = sorterade(Object.keys(r.insurance).filter((p) => r.insurance[p]));
    const takeBoxes = [...new Set(tar.flatMap((p) => handerFor(r, p).map(({ box }) => box)))];
    const rundaId = r.roundId!;
    const funding = await reserverat(tx, r, 'insurance');
    const ledger: Record<string, string> = {};
    const steg = await korKarnan(tx, r, cfg, { op: 'insurance', roundId: rundaId, takeBoxes }, funding, orsak, async () => {
      for (const p of tar) {
        const key = nyckel(r, orsak, p, 'consume:insurance');
        ledger[p] = (await tx.wallet.consume(p, { reservationId: forsakringsreservation(r, p), key, rundaId })).ledgerId;
      }
      return Object.values(ledger);
    });
    await planera(tx, r, cfg, steg);
    return { ledger };
  }

  /** Alla spelare i rundan i samma transaktion och med samma tid. Binder aldrig en ny version: det gör round.next. */
  async function avrakna(tx: Klockenhet, r: Bord, version: Spelversion, orsak: Orsak) {
    const at = nu();
    const rundaId = r.roundId!;
    const cfg = regler(version);
    // Läses före collect: sedan är rundan betald och borta ur vyn. Dealerns dolda kort ligger bland korten först när rundan är avgjord.
    const { hands: hander = [], dealer = [] } = vyn(r).round ?? {};
    const receipts: { playerId: string; returned: number; staked: number; ledgerId: string | null }[] = [];
    const { seq, fore } = await korKarnan(tx, r, cfg, { op: 'collect', roundId: rundaId }, undefined, orsak, async ({ effects }) => {
      const utbetalningar = effects.filter(({ kind }) => kind === 'payout');
      for (const { spelarId: p, insats, ater, hander: egna } of avrakningsrader({ hander, agare: r.owners, utbetalningar })) {
        const { ledgerId, valuta } = await tx.wallet.avrakna(p, {
          rundaId, bordId: r.roomId, spelId: version.gameId, spelbolagId: version.operatorId, insats, ater, vid: new Date(at),
          key: nyckel(r, orsak, p, 'payout'),
        });
        // Det spelaren ser efter rundan. Beloppen är de som just bokfördes, och fasen blir settled i samma enhet.
        r.lastSettlement[p] = { roundId: rundaId, insats, ater, hander: egna, dealer };
        const rad = { playerId: p, roundId: rundaId, settledAt: at, returned: ater, staked: insats, net: ater - insats, hands: egna, currency: valuta, ledgerId };
        await bokfor(tx, r.roomId, rundaId, 'wallet.settlement', rad, { parent: orsak.parent });
        receipts.push({ playerId: p, returned: ater, staked: insats, ledgerId });
      }
      await tx.rundor.avgjord({ rundaId, vid: at });
      return receipts.flatMap(({ ledgerId }) => ledgerId ?? []);
    });
    Object.assign(r, { phase: 'settled', actionDeadline: null, settledAt: at } satisfies Partial<Bord>);
    await laggIUtkorg(tx, r, cfg, { kind: 'collect', op: 'collect', before: fore }, seq, `${rundaId}:collect`);
    return { receipts };
  }

  /** Fönstrets tid är slut på ett stängt spel: insatserna går tillbaka, inget dras och ingen runda börjar. */
  async function slappInsatser(tx: Klockenhet, r: Bord, { parent }: Orsak) {
    const players = satsande(r);
    for (const p of players) await tx.wallet.release(p, { reservationId: insatsreservation(r, p) });
    Object.assign(r, { bets: tommaInsatser(), ready: [], history: {}, deadline: null } satisfies Partial<Bord>);
    await bokfor(tx, r.roomId, null, 'window.released', { windowId: r.windowId, players }, { parent });
    return { released: players };
  }

  // Kommandona ------------------------------------------------------------------------------------------------------

  /** Låsen räknas ut ur en läsning före enheten. Räcker de inte rullas allt tillbaka och görs om med en ny plan. */
  async function medLas<T>(planera: () => Promise<Lasplan>, arbeta: (plan: Lasplan) => Promise<T>): Promise<T> {
    for (let forsok = 1; ; forsok++) {
      const plan = await planera();
      try {
        return await arbeta(plan);
      } catch (fel) {
        if (!(fel instanceof LockSetExceeded) || forsok >= maxLockAttempts) throw fel;
      }
    }
  }

  async function kommandoplan(actorId: string, { op, roomId }: Indata): Promise<Lasplan> {
    if (op === 'pause') return { rooms: sorterade([roomId, ...(await store.read.memberRooms(actorId))]), players: [actorId] };
    const r = bordet(await store.read.room(roomId));
    const players = [actorId];
    if (r && op === 'ready') players.push(...satsande(r));
    if (r && op === 'insurance') players.push(...sorterade(r.owners));
    if (r && op === 'next') players.push(...r.leaving, ...forlorarSista(r));
    return { rooms: [roomId], players: sorterade(players) };
  }

  async function command(
    ctx: { actorId: string; authority?: unknown; clientSnapshot?: boolean }, intag: unknown,
  ): Promise<{ result: unknown; replay: boolean; snapshot: unknown }> {
    const { actorId } = ctx;
    const input = (intag ?? {}) as Indata;
    const { roomId, commandId, op } = input;
    if (!arId(actorId)) neka('ACTOR_REQUIRED', 'Kommandot saknar en inloggad spelare.');
    if (!arId(roomId)) neka('INVALID_ROOM', 'Bordets id är ogiltigt.');
    if (!arId(commandId)) neka('REQUEST_ID_REQUIRED', 'Kommandot saknar ett giltigt id.');
    if (!KOMMANDON.includes(op)) neka('UNKNOWN_COMMAND', 'Okänt kommando.');
    const kvitto = { roomId, actorId, commandId };
    const avtryck = fingerprint({ actorId, input });
    const { result, replay } = await medLas(() => kommandoplan(actorId, input), (plan) => store.runLocked(plan, 'kommando', async (tx) => {
      // Före kvittot, också vid ett omförsök och efter en ny låsplan. Bara exakt true släpper igenom.
      const fraga = { spelareId: actorId, bordId: roomId, commandId, authority: ctx.authority, lockedPlayers: Object.freeze([...plan.players]) };
      if ((await tx.behorighet(Object.freeze(fraga))) !== true) neka('AUTHORITY_REJECTED', 'Kommandot är inte tillåtet.');
      const gjort = await tx.receipts.get(kvitto);
      if (gjort) {
        if (gjort.fingerprint !== avtryck) neka('REQUEST_REUSED', 'Samma id med ett annat innehåll.');
        return { result: gjort.result, replay: true };
      }
      const nytt = await utfor(tx, plan, actorId, input).catch((fel: unknown) => {
        // Bokföringens nej har alltid varit ett av bordets nej i ett kommando. Koden är densamma.
        if (fel instanceof PlanbokFel) neka(fel.code, fel.message);
        throw fel;
      });
      await tx.receipts.put(kvitto, { fingerprint: avtryck, result: nytt });
      return { result: nytt as unknown, replay: false };
    }));
    // Närvaron skrivs för sig, när kommandot är sparat. Ett upprepat kommando skriver inget.
    if (!replay) await store.presence.touch(roomId, actorId, nu());
    return { result, replay, snapshot: await snapshot(roomId, actorId, { client: ctx.clientSnapshot === true }) };
  }

  async function utfor(tx: Kommandoenhet, plan: Lasplan, actorId: string, input: Indata): Promise<object> {
    const t = nu();
    const { op, roomId, commandId } = input;
    const pausadTill = await tx.pause.get(actorId);
    const stoppas = PAUSEN_STOPPAR.has(op) || (op === 'act' && input.action !== 'stand') || (op === 'insurance' && Boolean(input.take));
    if (pausadTill !== null && pausadTill > t && stoppas) neka('PAUSED', 'Spelaren har en paus.');
    if (op === 'pause') return pausa(tx, plan, actorId, input, t);

    const rad = await tx.rooms.read(roomId);
    let r = bordet(rad);
    if (!rad || (!r && op !== 'join')) neka('NO_ROOM', 'Bordet är inte öppnat.');
    if (op === 'wait') return vanta(tx, r!, actorId, commandId, t);
    // Ett orört fönster har ingen spelare att skydda. Den första som sätter sig får den version som är publicerad nu.
    // Versionen läses bara här, aldrig av klockan, och ett fönster som någon sitter i behåller sin.
    let version: Spelversion | null = null;
    if (op === 'join') {
      const orort = !r || (r.phase === 'bets' && r.owners.every((agare) => agare === null) && r.bets.every((insats) => summa(insats) === 0));
      if (orort) ({ version } = await tx.versioner.aktuell(roomId));
      const binds = version !== null && version.version !== r?.configVersion;
      version ??= await tx.versioner.fryst(roomId, r!.configVersion);
      // Enda vägen till ett medlemskap. Prövas innan något är skrivet: en rundas rörelser har alla spelets valuta.
      if ((await tx.wallet.currency(actorId)) !== version.valuta) neka('WRONG_CURRENCY', 'Spelaren har en annan valuta än spelet.');
      if (!r) {
        regler(version);
        r = await oppnaBord(tx, roomId, version.version);
      } else if (binds) await nyttFonster(tx, r, version);
    }
    r = r!;
    const nasta = op === 'next' ? await tx.versioner.aktuell(roomId) : null;
    if (nasta && input.roundId === r.roundId && r.roundId !== null) {
      // Klockan hann före, eller så är spelet stängt. Klicket ändrar då inget och skriver inget.
      if (r.phase === 'bets') return { op, version: r.version };
      if (r.phase === 'settled' && !nasta.oppet && t >= r.plan!.endAt && !r.leaving.includes(actorId)) return { op, version: r.version };
    }
    const cfg = regler(version ?? (await tx.versioner.fryst(roomId, r.configVersion)));
    const me = await tx.members.get(roomId, actorId);
    const { action = null, seat = null, field = null, chip = null, take = null } =
      Object.fromEntries((BOKFORS[op] ?? []).map((falt) => [falt, input[falt]])) as Partial<Indata>;
    const parent = await bokfor(tx, roomId, rundan(r), `player.${op}`, { playerId: actorId, commandId, action, seat, field, chip, take });
    const k: Kommandolage = {
      tx, r, cfg, actorId, me, egna: platserFor(r, actorId), input, t, parent, cause: { eventId: parent, source: 'player request' },
      origin: { namespace: 'command', actorId, identity: commandId },
    };
    const svar = op === 'join' ? await anslut(k) : await spela(k, nasta?.version ?? null);
    // Varje kommando som lyckas börjar om tiden för den som sitter utan att satsa. Den hör till just det här fönstret.
    if (platserFor(r, actorId).length > 0) r.lastAct[actorId] = { windowId: r.windowId, at: t };
    r.version++;
    await skrivBord(tx, r);
    return { op, ...svar, version: r.version };
  }

  async function anslut({ tx, r, actorId, me, egna, input, t }: Kommandolage): Promise<object> {
    if (me?.active && r.leaving.includes(actorId)) neka('LEAVING', 'Spelaren lämnar när handen är klar.');
    // Jämförs alltid med den sparade generationen, också för den som inte är aktiv. Före det första köpet är den 0.
    if (input.memberGen !== (me?.memberGen ?? 0)) neka('STALE_COMMAND', 'Medlemskapet har ändrats.');
    const seats = input.seats as readonly number[];
    if (!Array.isArray(seats) || seats.length === 0 || new Set(seats).size !== seats.length || !seats.every(arPlats)) {
      neka('INVALID_SEATS', 'Välj minst en giltig plats.');
    }
    const seatGens = input.seatGens as Record<number, unknown> | null | undefined;
    for (const i of seats) {
      if (r.owners[i] === actorId) continue;
      // En vald plats utan insats är inte upptagen. Den som hade den är kvar vid bordet och mister bara platsen.
      if (r.owners[i] !== null && (r.phase !== 'bets' || summa(r.bets[i]!) > 0)) neka('SEAT_TAKEN', 'Platsen är tagen.');
      if (seatGens?.[i] !== r.seatGen[i]) neka('STALE_COMMAND', 'Platsen har ändrats.');
    }
    const iRundan = new Set(r.phase === 'round' ? handerna(r).map(({ box }) => box) : []);
    let vantar = false;
    for (const i of egna.filter((plats) => !seats.includes(plats))) {
      if (iRundan.has(i)) vantar = true;
      else if (summa(r.bets[i]!) > 0) neka('CLEAR_FIRST', 'Ta bort insatsen innan platsen byts.');
      else lamnaPlats(r, i);
    }
    // Andra platser än de han har är ett val under rundan, och då behålls varje plats i listan. Samma platser igen är
    // inget val. En plats han lämnade är inte heller längre obespelad, så tar han den igen behålls den.
    const samma = seats.length === egna.length && seats.every((i) => egna.includes(i));
    if (r.unplayed[actorId]) r.unplayed[actorId] = r.unplayed[actorId].filter((i) => r.owners[i] === actorId && (samma || !seats.includes(i)));
    if (vantar) r.boxesAfterRound[actorId] = [...seats].sort((a, b) => a - b);
    else delete r.boxesAfterRound[actorId];
    for (const i of seats) if (r.owners[i] !== actorId) taPlats(r, i, actorId);
    const memberGen = me?.active ? me.memberGen : (me?.memberGen ?? 0) + 1;
    await tx.members.put(r.roomId, { actorId, memberGen, active: true, joinedAt: me?.active ? me.joinedAt : t });
    return { memberGen, seats: platserFor(r, actorId), seatGen: [...r.seatGen] };
  }

  /** Allt utom join, wait och pause. nasta är den aktuella versionen och finns bara för next. */
  async function spela(k: Kommandolage, nasta: Spelversion | null): Promise<object> {
    const { tx, r, cfg, actorId, me, egna, input, t } = k;
    const { op } = input;
    // En avgjord runda väntar aldrig på en viss spelare. Alla som spelservern släpper in till bordet får öppna nästa
    // fönster när rundan har visats klart, också den som aldrig har suttit där. Klockan gör det annars strax efteråt.
    if (op !== 'next' && (!me?.active || (egna.length === 0 && !['bet', 'leave', 'refill'].includes(op)))) neka('NOT_SEATED', 'Spelaren har ingen plats.');
    if (r.leaving.includes(actorId) && op !== 'leave') neka('LEAVING', 'Spelaren lämnar när handen är klar.');
    switch (op) {
      case 'leave':
        if (input.memberGen !== me!.memberGen) neka('STALE_COMMAND', 'Medlemskapet har ändrats.');
        if (r.phase !== 'round' || egna.length === 0) await slappPlatser(tx, r, actorId);
        else if (!r.leaving.includes(actorId)) r.leaving.push(actorId);
        return {};
      case 'refill':
        // Beloppet är versionens. Ett belopp i kommandot läses aldrig.
        if (cfg.refill === 0) neka('REFILL_REFUSED', 'Spelet har ingen påfyllning.');
        try {
          return { ledgerId: (await tx.wallet.credit(actorId, { amount: cfg.refill, kind: 'refill', key: nyckel(r, k, actorId, 'refill') })).ledgerId };
        } catch (fel) {
          if (fel instanceof WalletDenied) neka('REFILL_REFUSED', 'Kontot får inte fyllas på.');
          throw fel;
        }
      case 'ready':
        return klar(k);
      case 'act':
        return agera(k);
      case 'insurance':
        return forsakra(k);
      case 'next':
        if (r.phase !== 'settled' || t < r.plan!.endAt) neka('ROUND_IN_PROGRESS', 'Rundan pågår.');
        if (input.roundId !== r.roundId) neka('STALE_COMMAND', 'Kommandot gäller en annan runda.');
        await oppnaNasta(tx, r, nasta!, k.parent);
        return {};
      default:
        return satsa(k, op as Insatskommando);
    }
  }

  async function satsa({ tx, r, cfg, actorId, egna, input, t }: Kommandolage, op: Insatskommando): Promise<object> {
    const { limits, chips, betMs } = cfg;
    if (r.phase !== 'bets') neka('BETTING_CLOSED', 'Insatserna är stängda.');
    if (input.windowId !== r.windowId) neka('STALE_COMMAND', 'Insatsfönstret har stängt.');
    // Efter tiden startar klockan rundan. Den som inte kunde dras får ändå ta tillbaka sin insats, också om han är klar.
    if (r.deadline !== null && t >= r.deadline && op !== 'clear') neka('BETTING_CLOSED', 'Insatserna är stängda.');
    if (r.ready.includes(actorId) && op !== 'clear') neka('READY', 'Spelaren är klar för rundan.');
    const fore = structuredClone(r.bets);
    const nya = structuredClone(r.bets);
    const mina = [...egna];
    const chip = input.chip as number;
    const seat = input.seat as number;
    const field = input.field as keyof Insats;
    switch (op) {
      case 'bet': {
        // Den första huvudinsatsen tar en tom plats. Nekar plånboken rullas också platsen tillbaka.
        if (!mina.includes(seat) && field === 'main' && arPlats(seat) && summa(r.bets[seat]!) === 0) {
          taPlats(r, seat, actorId);
          mina.push(seat);
        }
        if (!mina.includes(seat) || !['main', 'pp', 'tp'].includes(field)) neka('NOT_YOUR_BOX', 'Välj en av dina platser.');
        if (!chips.includes(chip)) neka('INVALID_CHIP', 'Markern finns inte vid bordet.');
        if (field !== 'main' && nya[seat]!.main === 0) neka('NO_BETS', 'En sidoinsats kräver en huvudinsats.');
        nya[seat]![field] += chip;
        break;
      }
      case 'repeat': {
        const senast = Object.entries(r.lastBets[actorId] ?? {}).filter(([i]) => mina.includes(Number(i)));
        if (senast.length === 0) neka('NO_REPEAT', 'Det finns ingen insats att upprepa.');
        for (const [i, insats] of senast) nya[Number(i)] = { ...insats };
        break;
      }
      case 'undo': {
        const tidigare = r.history[actorId]?.pop();
        if (tidigare) for (const i of mina) nya[i] = tidigare[i]!;
        break;
      }
      case 'clear':
        r.ready = r.ready.filter((p) => p !== actorId);
        for (const i of mina) nya[i] = tomInsats();
        break;
      case 'doubleBets':
        for (const i of mina) nya[i] = { main: nya[i]!.main * 2, pp: nya[i]!.pp * 2, tp: nya[i]!.tp * 2 };
        break;
      case 'allSeats':
        if (!chips.includes(chip)) neka('INVALID_CHIP', 'Markern finns inte vid bordet.');
        for (const i of mina) nya[i]!.main += chip;
        break;
    }
    // Hela kronor, så att försäkringen och 3:2 blir hela ören. Prövas här, innan plånboken och kärnan ser beloppet.
    const ryms = ({ main, pp, tp }: Insats): boolean =>
      main <= limits.max && pp <= limits.sideMax && tp <= limits.sideMax && (main === 0 || main >= limits.min) && [main, pp, tp].every((del) => del % 100 === 0);
    if (!nya.every(ryms)) neka('LIMITS', 'Insatsen är utanför bordets gränser.');
    const amount = mina.reduce((n, i) => n + summa(nya[i]!), 0);
    try {
      await tx.wallet.reserve(actorId, { reservationId: insatsreservation(r, actorId), roomId: r.roomId, kind: 'stake', amount });
    } catch (fel) {
      if (fel instanceof WalletDenied) neka('INSUFFICIENT_BALANCE', 'Saldot räcker inte.');
      throw fel;
    }
    if (op !== 'undo') r.history[actorId] = [...(r.history[actorId] ?? []), fore].slice(-100);
    r.bets = nya;
    if (!harHuvudinsats(nya)) r.deadline = null;
    else r.deadline ??= t + betMs;
    return { reserved: amount };
  }

  async function klar(k: Kommandolage): Promise<object> {
    const { tx, r, cfg, actorId, egna, input, t } = k;
    if (r.phase !== 'bets' || !egna.some((i) => r.bets[i]!.main > 0)) neka('NO_BETS', 'Det finns ingen insats.');
    if (input.windowId !== r.windowId) neka('STALE_COMMAND', 'Insatsfönstret har stängt.');
    if (r.deadline !== null && t >= r.deadline) neka('BETTING_CLOSED', 'Insatserna är stängda.');
    if (!r.ready.includes(actorId)) r.ready.push(actorId);
    // Den som bara tittar, eller har valt en plats utan att satsa, håller inte upp rundan.
    for (const p of sorterade(r.owners.filter((_, i) => r.bets[i]!.main > 0))) {
      if (r.ready.includes(p)) continue;
      if (t - ((await tx.presence.get(r.roomId, p)) ?? -Infinity) < onlineMs) return { started: false };
    }
    if (!(await tx.versioner.aktuell(r.roomId)).oppet) return { started: false };
    // Nekar plånboken en dragning gäller klar ändå, och klockan startar rundan när fönstrets tid är slut.
    // Svaret säger det bara till den som själv saknar täckning. Vem det annars gäller står i klockans rad.
    const punkt = await tx.savepoint();
    try {
      const start = await starta(tx, r, cfg, k);
      return { started: true, ...start, ledger: baraEgen(start.ledger, actorId) };
    } catch (fel) {
      if (!(fel instanceof WalletDenied)) throw fel;
      await tx.rollbackTo(punkt);
      return { started: false, ...(fel.playerId === actorId ? { waitingOn: actorId } : {}) };
    }
  }

  async function agera(k: Kommandolage): Promise<object> {
    const { tx, r, cfg, actorId, input, t } = k;
    if (r.phase !== 'round' || r.roundPhase !== 'decisions' || t < r.plan!.turnAt) neka('NOT_YOUR_TURN', 'Det är inte spelarens tur.');
    if (input.roundId !== r.roundId) neka('STALE_COMMAND', 'Kommandot gäller en annan runda.');
    if (t >= r.actionDeadline!) neka('DEADLINE_PASSED', 'Tiden för beslutet är slut.');
    const { hands, active } = vyn(r).round!;
    if (r.owners[hands[active]!.box] !== actorId) neka('NOT_YOUR_TURN', 'Det är en annan spelares tur.');
    const rundaId = r.roundId!;
    // Kärnan jämför turnSeq, box, handIndex och action med handen som är i tur.
    const { action, turnSeq, box, handIndex } = input as unknown as Extract<Karnkommando, { op: 'act' }>;
    const funding: Tackning = { available: await tx.wallet.available(actorId), reserved: { stake: {}, insurance: {} } };
    const debits: { kind: 'double' | 'split'; amount: number }[] = [];
    const steg = await korKarnan(tx, r, cfg, { op: 'act', action, roundId: rundaId, turnSeq, box, handIndex }, funding, k, async ({ effects }) => {
      const ledgerIds: string[] = [];
      for (const { kind, amount } of effects) {
        if (kind !== 'double' && kind !== 'split') continue;
        try {
          ledgerIds.push((await tx.wallet.debit(actorId, { amount, kind, key: nyckel(r, k, actorId, `debit:${kind}`), rundaId })).ledgerId);
        } catch (fel) {
          if (fel instanceof WalletDenied) neka('INSUFFICIENT_BALANCE', 'Saldot räcker inte.');
          throw fel;
        }
        debits.push({ kind, amount });
      }
      return ledgerIds;
    });
    await planera(tx, r, cfg, steg, action);
    return debits.length > 0 ? { debits } : {};
  }

  async function forsakra(k: Kommandolage): Promise<object> {
    const { tx, r, cfg, actorId, input, t } = k;
    const { take } = input;
    const hander = handerFor(r, actorId);
    if (r.phase !== 'round' || r.roundPhase !== 'insurance' || t < r.plan!.turnAt || typeof take !== 'boolean'
      || Object.hasOwn(r.insurance, actorId) || hander.length === 0) neka('INSURANCE_UNAVAILABLE', 'Försäkring går inte att välja.');
    if (input.roundId !== r.roundId || input.phase !== 'insurance') neka('STALE_COMMAND', 'Kommandot gäller en annan runda.');
    if (t >= r.actionDeadline!) neka('DEADLINE_PASSED', 'Tiden för beslutet är slut.');
    if (take) {
      const amount = hander.reduce((n, { stake }) => n + stake / 2, 0);
      try {
        await tx.wallet.reserve(actorId, { reservationId: forsakringsreservation(r, actorId), roomId: r.roomId, kind: 'insurance', amount });
      } catch (fel) {
        if (fel instanceof WalletDenied) neka('INSUFFICIENT_BALANCE', 'Saldot räcker inte.');
        throw fel;
      }
    }
    r.insurance[actorId] = take;
    if (utanSvar(r).length > 0) return {};
    // Nekar plånboken här faller det sista svaret, utan kvitto. De tidigare svaren står kvar och klockan försöker sedan.
    try {
      const { ledger } = await avgorForsakring(tx, r, cfg, k);
      return { resolved: { ledger: baraEgen(ledger, actorId) } };
    } catch (fel) {
      if (fel instanceof WalletDenied) neka('INSURANCE_NOT_FUNDED', 'Försäkringen går inte att dra än.');
      throw fel;
    }
  }

  /**
   * Väntar på en plats vid ett fullt bord. Samma kommando igen förnyar bara tiden. Inget som någon ser ändras, så bordets
   * version står kvar och kedjan får en rad bara för en ny väntan.
   */
  async function vanta(tx: Klockenhet, r: Bord, actorId: string, commandId: string, t: number) {
    const fullt = r.owners.every((agare, i) => agare !== null && (r.phase !== 'bets' || summa(r.bets[i]!) > 0));
    const waiting = fullt && !r.owners.includes(actorId);
    const svar = { op: 'wait' as const, waiting, version: r.version };
    const nya = Object.fromEntries(vantande(r, t).map((p) => [p, r.waiting[p]!]));
    if (waiting) {
      const sedan = nya[actorId];
      if (sedan !== undefined && t - sedan < WAIT_WRITE_AFTER_MS) return svar;
      if (sedan === undefined) await bokfor(tx, r.roomId, rundan(r), 'player.wait', { playerId: actorId, commandId });
      nya[actorId] = t;
    }
    if (JSON.stringify(nya) !== JSON.stringify(r.waiting)) {
      r.waiting = nya;
      await skrivBord(tx, r);
    }
    return svar;
  }

  /** Ett dygn från nu för kontot, vid varje bord. Bordens lista läses om under låset: har den ändrats görs allt om. */
  async function pausa(tx: Klockenhet, plan: Lasplan, actorId: string, { roomId, commandId }: Indata, t: number) {
    const rooms = await tx.members.roomsOf(actorId);
    const behovs = sorterade([roomId, ...rooms]);
    if (behovs.join() !== plan.rooms.join()) throw new LockSetExceeded({ rooms: behovs });
    const pausedUntil = await tx.pause.extend(actorId, t + PAUS_MS);
    for (const bordId of rooms) {
      const r = bordet(await tx.rooms.read(bordId))!;
      await bokfor(tx, bordId, rundan(r), 'player.pause', { playerId: actorId, commandId, pausedUntil });
      if (r.phase === 'bets') {
        for (const i of platserFor(r, actorId)) r.bets[i] = tomInsats();
        r.ready = r.ready.filter((p) => p !== actorId);
        delete r.history[actorId];
        await tx.wallet.release(actorId, { reservationId: insatsreservation(r, actorId) });
        if (!harHuvudinsats(r.bets)) r.deadline = null;
      }
      r.version++;
      await skrivBord(tx, r);
    }
    return { op: 'pause' as const, pausedUntil, rooms };
  }

  // Klockan ---------------------------------------------------------------------------------------------------------

  /** Närvaron hör till medlemskapet, också för den som blev av med sin sista tomma plats. */
  const bevakas = (r: Bord, { active, actorId }: Medlem): boolean => active && !r.leaving.includes(actorId);

  /** Allt som tiden driver vid bordet, med sin tid och sitt eget id. Samma tillstånd ger alltid samma lista. */
  function kommande(r: Bord, medlemmar: readonly Medlem[], sedd: ReadonlyMap<string, number | null>, oppet: boolean): Klockhandelse[] {
    const ut: Klockhandelse[] = [];
    const lagg = (kind: Klockslag, ankare: readonly (string | number)[], scheduledAt: number, playerId?: string): void => {
      const tickId = tickIdOf({ roomId: r.roomId, kind, anchor: tickAnchor(ankare), scheduledAt });
      ut.push({ tickId, roomId: r.roomId, kind, scheduledAt, ...(playerId === undefined ? {} : { playerId }) });
    };
    const rundaId = r.roundId ?? '';
    if (r.phase === 'bets' && r.deadline !== null) lagg('window.close', oppet ? [r.windowId] : [r.windowId, 'stangt'], r.deadline);
    if (r.phase === 'round') {
      // Bordet väntar aldrig på den som håller på att lämna. Hans hand stannar när turen kommer till den, och ett svar
      // om försäkring som bara sådana är skyldiga blir nej direkt. Den som är kvar har alltid hela sin tid.
      const { plan, actionDeadline } = r;
      const lamnar = (p: string | null | undefined): boolean => p != null && r.leaving.includes(p);
      if (r.roundPhase === 'insurance') {
        const skyldiga = utanSvar(r);
        lagg('insurance.timeout', [rundaId], skyldiga.length > 0 && skyldiga.every(lamnar) ? plan!.turnAt : actionDeadline!);
      }
      if (r.roundPhase === 'decisions') {
        const { turnSeq, round } = vyn(r);
        lagg('turn.autostand', [rundaId, turnSeq], lamnar(r.owners[round!.hands[round!.active]!.box]) ? plan!.turnAt : actionDeadline!);
      }
      if (r.roundPhase === 'settled') lagg('round.settle', [rundaId], plan!.endAt);
    }
    if (r.phase === 'settled') {
      const klart = r.settledAt!;
      for (const p of r.leaving) lagg('seat.release', ['leave', rundaId, p], klart, p);
      if (oppet) lagg('round.next', [rundaId], Math.max(klart, r.plan?.endAt ?? 0) + RESULT_HOLD_MS);
    }
    // Bara ett fönster som är stämplat med sitt eget id har en klocka för den som sitter utan att satsa.
    const oppnat = r.phase === 'bets' && r.windowAt?.windowId === r.windowId ? r.windowAt.at : null;
    for (const medlem of medlemmar) {
      if (!bevakas(r, medlem)) continue;
      const { actorId, memberGen, joinedAt } = medlem;
      const platser = platserFor(r, actorId);
      const borta = Math.max(sedd.get(actorId) ?? -Infinity, joinedAt) + absentMs;
      lagg(r.phase === 'round' && platser.length > 0 ? 'seat.absent' : 'seat.release', ['absent', actorId, memberGen], borta, actorId);
      if (oppnat === null || platser.length === 0 || platser.some((i) => r.bets[i]!.main > 0)) continue;
      const senast = r.lastAct[actorId];
      const sedan = Math.max(oppnat, joinedAt, senast?.windowId === r.windowId ? senast.at : -Infinity);
      lagg('seat.idle', [r.windowId, actorId, memberGen], sedan + FULL_TABLE.idleSeatMs, actorId);
    }
    return ut;
  }

  const generation = async (las: Pick<Planbokslasning, 'reservation'>, id: string | null): Promise<string | null> =>
    id === null ? null : ((await las.reservation(id))?.gen ?? null);
  async function harAndrats(las: Pick<Planbokslasning, 'gen' | 'reservation'>, hinder: readonly Hinder[]): Promise<boolean> {
    for (const { playerId, walletGen, reservationId, reservationGen } of hinder) {
      if ((await las.gen(playerId)) !== walletGen || (await generation(las, reservationId)) !== reservationGen) return true;
    }
    return false;
  }
  const omforsok = (tickId: string, nr: number): string => (nr === 0 ? tickId : `${tickId}:retry:${nr}`);

  /** stilla: ingen är vid bordet och inget är på väg. vilar: raden behöver inte heller prövas igen förrän den har skrivits. */
  type Koll = { stamp: string; bord: Bord | null; versioner: Versioner; stilla: boolean; vilar: boolean };
  let kollade = new Map<string, Koll>();

  /**
   * Det som är i tur vid tiden vid. En händelse som är blocked kommer tillbaka med ett nytt id, och bara när det den
   * väntade på har ändrats. onRoomError håller ett bords fel borta från de andra: utan den fäller felet hela läsningen.
   * Med onIdle läses ett tomt fönster om först när dess rad har skrivits.
   */
  async function dueTicks(vid: number, { onRoomError, observeRoom, onIdle }: Parameters<Koordinator['dueTicks']>[1] = {}): Promise<readonly Klockhandelse[]> {
    const iTur: Klockhandelse[] = [];
    const nya = new Map<string, Koll>();
    const rader = await store.read.schedulingRooms();
    for (const { bordId, stamp, occupied } of rader) {
      const fore = onIdle ? kollade.get(bordId) : undefined;
      const antal = iTur.length;
      try {
        // Ett bord som vilade minns bara sina versioner. Har någon kommit dit läses raden om.
        let koll = fore?.stamp === stamp && !(fore.vilar && occupied) ? fore : null;
        if (!koll) {
          const rad = await store.read.room(bordId);
          if (!rad) continue;
          const { version, presentationVer, spelversion } = rad;
          koll = { stamp, bord: bordet(rad), versioner: Object.freeze({ version, presentationVer, spelversion }), stilla: false, vilar: false };
        }
        try {
          observeRoom?.(bordId, koll.versioner);
        } catch {
          // Den som tittar på kan aldrig ändra vad som är i tur.
        }
        // Stämpeln gäller bara bordets rad. Medlemmar, närvaro, omförsök och tider prövas varje varv tills bordet vilar.
        if (!koll.vilar) {
          const stilla = (!koll.bord || (await laggITur(koll.bord, vid, iTur))) && !occupied;
          // Ett bord som står i settled väntar på att spelet öppnas. Det syns inte i raden, så bordet prövas varje varv.
          const vilar = stilla && koll.bord?.phase !== 'settled';
          koll = { ...koll, bord: vilar ? null : koll.bord, stilla, vilar };
        }
        nya.set(bordId, koll);
      } catch (fel) {
        iTur.length = antal;
        if (!onRoomError) throw fel;
        await onRoomError(bordId, fel);
      }
    }
    if (onIdle) {
      kollade = nya;
      onIdle(rader.every(({ bordId }) => nya.get(bordId)?.stilla));
    }
    return iTur;
  }

  /** Lägger bordets händelser i listan. Sant när ingen är vid bordet och inget är på väg, som i ett stängt spel. */
  async function laggITur(r: Bord, vid: number, iTur: Klockhandelse[]): Promise<boolean> {
    const { read } = store;
    const medlemmar = await read.members(r.roomId, { activeOnly: true });
    const sedd = new Map<string, number | null>();
    for (const medlem of medlemmar) if (bevakas(r, medlem)) sedd.set(medlem.actorId, await read.presence(r.roomId, medlem.actorId));
    let alla = kommande(r, medlemmar, sedd, true);
    if (alla.some(({ kind, scheduledAt }) => FOLJER_SPELET.has(kind) && scheduledAt <= vid) && !(await read.oppet(r.roomId))) {
      alla = kommande(r, medlemmar, sedd, false);
    }
    for (const handelse of alla) {
      if (handelse.scheduledAt > vid) continue;
      const { tickId } = handelse;
      let nr = 0;
      let senast = await read.tick(tickId);
      if (!senast) {
        iTur.push(handelse);
        continue;
      }
      while (senast.outcome === 'blocked') {
        const nasta: Klockrad | null = await read.tick(omforsok(tickId, nr + 1));
        if (!nasta) break;
        senast = nasta;
        nr++;
      }
      const hinder = senast.blockedOn as readonly Hinder[];
      if (senast.outcome !== 'blocked' || !(await harAndrats(read, hinder))) continue;
      iTur.push({ ...handelse, tickId: omforsok(tickId, nr + 1), baseTickId: tickId, retry: nr + 1, blockedPlayers: hinder.map(({ playerId }) => playerId) });
    }
    return r.phase !== 'round' && medlemmar.length === 0 && alla.length === 0;
  }

  async function klockplan({ roomId, kind, playerId, blockedPlayers = [] }: Klockhandelse): Promise<Lasplan> {
    const r = bordet(await store.read.room(roomId));
    const players: (string | null | undefined)[] = [...blockedPlayers];
    if (r) {
      if (kind === 'window.close') players.push(...satsande(r));
      if (kind === 'insurance.timeout' || kind === 'round.settle') players.push(...r.owners);
      if (kind === 'round.next') players.push(...r.leaving, ...forlorarSista(r));
      if (kind.startsWith('seat.')) players.push(playerId);
    }
    return { rooms: [roomId], players: sorterade(players) };
  }

  async function tick(
    handelse: Klockhandelse, { captureActors }: { captureActors?: (spelare: readonly string[]) => unknown } = {},
  ): Promise<(Klockrad & { replay?: boolean }) | { tickId: string; outcome: 'not_due' }> {
    let spelare: readonly string[] = [];
    const svar = await medLas(() => klockplan(handelse), (plan) => store.runLocked(plan, 'klocka', async (tx) => {
      const { tickId, roomId, kind, baseTickId: grund = tickId, retry = 0 } = handelse;
      const gjord = await tx.ticks.get(tickId);
      if (gjord) return { ...gjord, replay: true }; // samma id händer aldrig två gånger
      const t = nu();
      const spara = async (outcome: Klockrad['outcome'], result: unknown = null, blockedOn: readonly Hinder[] | null = null): Promise<Klockrad> => {
        const rad = { tickId, room: roomId, kind, outcome, result, blockedOn, committedAt: t };
        await tx.ticks.put(rad);
        return rad;
      };
      // Inget skrivs, så id:t finns kvar till dess att händelsen är i tur.
      const inteAn = { tickId, outcome: 'not_due' as const };
      const r = bordet(await tx.rooms.read(roomId));
      if (!r) return spara('superseded');
      const medlemmar = await tx.members.list(roomId, { activeOnly: true });
      const sedd = new Map<string, number | null>();
      for (const medlem of medlemmar) if (bevakas(r, medlem)) sedd.set(medlem.actorId, await tx.presence.get(roomId, medlem.actorId));
      const nasta = FOLJER_SPELET.has(kind) ? await tx.versioner.aktuell(roomId) : null;
      const oppet = nasta?.oppet ?? true;
      const just = (medOppet: boolean): Klockhandelse | undefined => kommande(r, medlemmar, sedd, medOppet).find((h) => h.tickId === grund);
      const nuvarande = just(oppet);
      // Spelet stängdes eller öppnades efter att händelsen lades ut. Öppnas det igen ska samma id kunna köras.
      if (!nuvarande) return nasta && just(!oppet) ? inteAn : spara('superseded');
      if (nuvarande.scheduledAt > t) return inteAn;
      if (retry > 0) {
        const fore = await tx.ticks.get(omforsok(grund, retry - 1));
        if (fore?.outcome !== 'blocked') return spara('superseded');
        if (!(await harAndrats(tx.wallet, fore.blockedOn as readonly Hinder[]))) return inteAn;
      }
      const punkt = await tx.savepoint();
      const rundaId = rundan(r);
      const parent = await bokfor(tx, roomId, rundaId, 'table.tick', { tickId, kind, scheduledAt: nuvarande.scheduledAt });
      const orsak: Orsak = { parent, cause: { eventId: parent, source: 'table tick' }, origin: { namespace: 'tick', actorId: 'system', identity: tickId } };
      let result: unknown;
      try {
        result = await korHandelse(tx, r, handelse, orsak, nasta);
      } catch (fel) {
        // Allt som händelsen gjorde rullas tillbaka. Bara utfallet och dess rad i kedjan sparas.
        const angra = async (outcome: 'blocked' | 'rejected'): Promise<void> => {
          await tx.rollbackTo(punkt);
          await bokfor(tx, roomId, rundaId, 'table.tick', { tickId, kind, outcome });
        };
        if (fel instanceof WalletDenied && KAN_VANTA.has(kind)) {
          await angra('blocked');
          const { playerId, reservationId, walletGen } = fel;
          return spara('blocked', { waitingOn: playerId }, [{ playerId, reservationId, walletGen, reservationGen: await generation(tx.wallet, reservationId) }]);
        }
        if (KASTAR.has(kind) || !(fel instanceof TableError || fel instanceof PlanbokFel)) throw fel;
        await angra('rejected');
        return spara('rejected', { code: fel.code });
      }
      r.version++;
      await skrivBord(tx, r);
      spelare = Object.freeze([...plan.players]);
      return spara('applied', result ?? null);
    }));
    if (svar.outcome === 'applied' && !('replay' in svar)) {
      try {
        await captureActors?.(spelare);
      } catch {
        // Händelsen är sparad. Den som bara antecknar kan inte fälla den.
      }
    }
    return svar;
  }

  /** nasta är den aktuella versionen och läget på spelet, och finns för de händelser som beror på det. */
  async function korHandelse(
    tx: Klockenhet, r: Bord, { kind, playerId }: Klockhandelse, orsak: Orsak, nasta: { version: Spelversion; oppet: boolean } | null,
  ): Promise<unknown> {
    const fryst = (): Promise<Spelversion> => tx.versioner.fryst(r.roomId, r.configVersion);
    switch (kind) {
      case 'window.close':
        return nasta!.oppet ? starta(tx, r, regler(await fryst()), orsak) : slappInsatser(tx, r, orsak);
      case 'insurance.timeout':
        for (const p of utanSvar(r)) r.insurance[p] = false;
        return avgorForsakring(tx, r, regler(await fryst()), orsak);
      case 'turn.autostand': {
        const { turnSeq, round } = vyn(r);
        const { active: handIndex, hands } = round!;
        const command: Karnkommando = { op: 'act', action: 'stand', roundId: r.roundId!, turnSeq, box: hands[handIndex]!.box, handIndex };
        const cfg = regler(await fryst());
        return planera(tx, r, cfg, await korKarnan(tx, r, cfg, command, undefined, orsak), 'stand');
      }
      case 'round.settle':
        return avrakna(tx, r, await fryst(), orsak);
      case 'round.next':
        return oppnaNasta(tx, r, nasta!.version, orsak.parent);
      case 'seat.absent':
        r.leaving.push(playerId!);
        return null;
      case 'seat.release':
      case 'seat.idle':
        return slappPlatser(tx, r, playerId!);
    }
  }

  // Läget och utkorgen ----------------------------------------------------------------------------------------------

  /**
   * Allt en spelare behöver för att börja om efter ett avbrott. Bara läsning: ett bord som ingen har öppnat visas som
   * tomt utan att öppnas. client utelämnar andra som är med utan plats.
   *
   * Insatserna, platserna och pengarna kommer ur ett och samma underlag. Läs aldrig något av dem för sig här: sparas en
   * insats däremellan visar läget de gamla insatserna och det nya saldot.
   */
  async function snapshot(
    bordId: string, spelarId: string | null, { client = false }: { client?: boolean } = {},
  ): Promise<(Omit<Bordslage, 'me'> & { me: Bordslage['me'] | null }) | null> {
    const { read } = store;
    const underlag = await read.lagesunderlag(bordId, spelarId);
    if (!underlag) return null;
    const { rad, medlemmar, konto } = underlag;
    const r = bordet(rad);
    if (!r && spelarId === null) return null;
    const { limits, chips, ...ovrigt } = regler(await read.version(bordId, r?.configVersion));
    const { leadMs: _led, cardMs: _kort, ...tal } = ovrigt;
    const settings = { ...tal, limits: { ...limits }, chips: [...chips] };
    if (!r) {
      const p = spelarId!;
      return {
        contract: TABLE_CONTRACT, roomId: bordId, version: rad.version, configVersion: settings.configVersion, windowId: 'unopened', phase: 'bets',
        roundId: null, turnSeq: 0, owners: Array<null>(7).fill(null), seatGen: Array<number>(7).fill(0), bets: tommaInsatser(), deadline: null,
        actionDeadline: null, plan: null, round: null, shoe: null, presentationVer: rad.presentationVer, players: [], serverNow: nu(),
        me: { id: p, seats: [], memberGen: 0, active: false, ...konto!, insuranceDue: false, kanAngra: false, lastSettlement: null },
        unopened: true, settings,
      };
    }
    const { turnSeq, round, shoe } = vyn(r);
    const serverNow = nu();
    const players: Bordslage['players'][number][] = [];
    for (const { actorId: id, active } of medlemmar) {
      const seats = platserFor(r, id);
      if (!active || (client && seats.length === 0 && id !== spelarId)) continue;
      const online = serverNow - ((await read.presence(bordId, id)) ?? -Infinity) < onlineMs;
      players.push({ id, seats, ready: r.ready.includes(id), leaving: r.leaving.includes(id), online });
    }
    let me: Bordslage['me'] | null = null;
    if (spelarId !== null) {
      const medlem = medlemmar.find(({ actorId }) => actorId === spelarId);
      const senast = r.lastSettlement[spelarId];
      const insurance = forsakringssvaret(r, spelarId);
      me = {
        id: spelarId, seats: platserFor(r, spelarId), memberGen: medlem?.memberGen ?? 0, active: medlem?.active ?? false, ...konto!,
        insuranceDue: r.roundPhase === 'insurance' && utanSvar(r).includes(spelarId), kanAngra: kanAngra(r, spelarId),
        ...(insurance ? { insurance } : {}),
        // Bara spelarens egen rad. En rad som sparades före dealerns kort ger en tom lista.
        lastSettlement: senast
          ? { roundId: senast.roundId, insats: senast.insats, ater: senast.ater, hands: senast.hander, dealer: senast.dealer ?? [] }
          : null,
      };
    }
    const { version, configVersion, windowId, phase, roundId, owners, seatGen, bets, deadline, actionDeadline, plan, presentationVer } = r;
    return {
      contract: TABLE_CONTRACT, roomId: bordId, version, configVersion, windowId, phase, roundId, turnSeq, owners, seatGen, bets, deadline,
      actionDeadline, plan, round, shoe, presentationVer, players, serverNow, me, unopened: false, settings,
    };
  }

  /** Efter att allt är sparat. Mottagaren håller ordningen på versionerna. En rad som faller ligger kvar till nästa försök. */
  async function deliverOutbox(
    sink: Parameters<Koordinator['deliverOutbox']>[0], { skipRoom, onRoomError }: Parameters<Koordinator['deliverOutbox']>[1] = {},
  ): Promise<{ delivered: number; superseded: number; failed: number }> {
    const antal = { delivered: 0, superseded: 0, failed: 0 };
    for (const rad of await store.outbox.pending()) {
      if (skipRoom?.(rad.roomId)) continue;
      try {
        // Redan passerad: raden behöver inte skickas.
        const status = rad.ver < (await store.outbox.deliveredVer(rad.roomId)) ? 'stale' : await sink(rad);
        if (status !== 'applied' && status !== 'stale') throw new TypeError('Mottagaren svarade varken applied eller stale.');
        const utfall = status === 'applied' ? 'delivered' : 'superseded';
        await store.outbox.ack(rad, utfall);
        antal[utfall]++;
      } catch (fel) {
        antal.failed++;
        onRoomError?.(rad.roomId, fel);
      }
    }
    return antal;
  }

  return { command, tick, dueTicks, snapshot, deliverOutbox, seen: (bordId, spelarId) => store.presence.touch(bordId, spelarId, nu()) };
}
