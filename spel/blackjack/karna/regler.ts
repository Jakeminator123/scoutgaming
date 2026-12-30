// Spelets steg: läge och kommando in, nytt läge, händelser och effekter ut.
// Kärnan rör ingen databas, inget nät, ingen klocka och ingen plånbok. Varje blandning är en dragning med kvitto ur
// inputs.random, och alla id:n och engångstal kommer ur samma port. Den som anropar äger saldon, revision och tid.
import { RandomPortError, journaledDraw, rngReceipt } from '@scout/grund-slump/kvitto';
import type { JournaledDraw, RandomPort, RngReceipt } from '@scout/grund-slump/kvitto';
import type { Atgard, Fas, Insats, Kort, Skovy, Spelvy } from '../kontrakt/lage.ts';
import { RANKS, Round, SUITS } from './runda.ts';
import { SHOE_RESERVE_POLICY, SHOE_RULES, roundCardReserve } from './sko.ts';
import type { Skoregler } from './sko.ts';
import { openProof, replayShuffle } from './skobevis.ts';
import type { Skobevis, Skodrag, Skoreserv } from './skobevis.ts';

export const CONTRACT_VERSION = 'blackjack-core/1';
export { SHOE_RULES } from './sko.ts';

export type Felkod =
  | 'INPUTS_REQUIRED' | 'INVALID_INPUT' | 'INVALID_CONFIG' | 'INVALID_STATE' | 'UNKNOWN_COMMAND' | 'ROUND_IN_PROGRESS'
  | 'INVALID_BETS' | 'INVALID_STAKE' | 'NO_ACTIVE_ROUND' | 'STALE_COMMAND' | 'ILLEGAL_ACTION' | 'INSURANCE_UNAVAILABLE'
  | 'ROUND_NOT_SETTLED' | 'SHOE_EXHAUSTED' | 'FUNDING_REQUIRED' | 'RESERVATION_REQUIRED' | 'RESERVATION_INSUFFICIENT'
  | 'AVAILABLE_REQUIRED' | 'INSUFFICIENT_BALANCE';

export class BlackjackCoreError extends Error {
  // declare: fältet är bara en typ och sätts i konstruktorn.
  declare code: Felkod;
  constructor(code: Felkod, message: string) { super(message); this.name = 'BlackjackCoreError'; this.code = code; }
}
function fail(code: Felkod, message: string): never { throw new BlackjackCoreError(code, message); }

/** cards ligger med nästa kort sist. */
export type Sko = { id: string; cards: Kort[]; dealt: number; cutReached: boolean; proof: Skobevis };
/** Rundan som den sparas: Round utan dragkällan. */
export type Rundlage = Pick<Round, 'boxes' | 'hands' | 'dealer' | 'phase' | 'active' | 'events' | 'holeCard'>;
/** Hemligt: innehåller skons ordning och det dolda kortet. Skickas aldrig till en klient. */
export type Spellage = {
  contract: 'blackjack-core/1'; version: number; shoe: Sko | null; round: Rundlage | null;
  paid: boolean; roundId: string | null; turnSeq: number;
};
/** bets har alltid sju platser. take gäller alla händer, takeBoxes bara de uppräknade platserna. */
export type Kommando =
  | { op: 'start'; bets: readonly Insats[] }
  | { op: 'act'; roundId: string; turnSeq: number; handIndex: number; box: number; action: Atgard }
  | { op: 'insurance'; roundId: string; take: boolean; takeBoxes?: undefined }
  | { op: 'insurance'; roundId: string; take?: undefined; takeBoxes: readonly number[] }
  | { op: 'collect'; roundId: string };
/** Insatsgränserna. Kärnan räknar i den enhet de har, i drift spelversionens hela ören, och räknar aldrig om den. */
export type Granser = { min: number; max: number; sideMax: number };
/** Spelversionens frysta gränser. Saknas ett av talen nekas starten: kärnan fyller aldrig i ett eget. */
export type Spelinstallning = { limits: Granser };
/** Läses på servern ur plånboken, i samma enhet som gränserna. Nyckeln i reserved är platsens nummer. */
export type Tackning = {
  available: number;
  reserved: { stake: Record<number, number>; insurance: Record<number, number> };
};
/** amount är i samma enhet som insatsen. Försäkring och utbetalning är hela när insatsen är jämn, och det är den alltid i drift. */
export type Effekt =
  | { kind: 'stake'; direction: 'debit'; source: 'reservation'; box: number; amount: number }
  | { kind: 'insurance'; direction: 'debit'; source: 'reservation'; box: number; hand: number; amount: number }
  | { kind: 'double' | 'split'; direction: 'debit'; source: 'available'; box: number; hand: number; amount: number }
  | { kind: 'payout'; direction: 'credit'; box: number; hand: number; amount: number };
type Skostangning = { reason: 'cut-card' | 'round-reserve'; reserve?: Skoreserv };
/** Det som bara vissa kommandon lägger till i sin händelse. */
type Stegdata = {
  bets?: Insats[]; limits?: Granser; rng?: RngReceipt;
  action?: Atgard; take?: boolean; takeBoxes?: number[];
};
export type Handelse =
  | { type: 'shoe.closed'; roundId: null; payload: { shoeId: string; proof: Skobevis } }
  | { type: 'shoe.opened'; roundId: null; payload: {
      shoeId: string; commitment: string; rules: Skoregler; policy: string; coverage: string; rng?: RngReceipt } }
  | { type: `engine.${Kommando['op']}`; roundId: string; payload: Stegdata & {
      shoeId: string; version: number; draws: Skodrag[]; phase: Fas | 'collected' } };
/** Samma händelse utan rng. Korten i draws är 'hidden until settlement' tills rundan är avgjord. */
export type OppenHandelse = { type: Handelse['type']; roundId: string | null; payload: Record<string, unknown> };
export type Utfall = {
  state: Spellage; events: Handelse[]; effects: Effekt[]; publicEvents: OppenHandelse[]; view: Spelvy & { shuffled: boolean };
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_SHUFFLE_SAMPLES = 10000; // replayShuffle nekar längre utskrifter

type Blandning = { cards: Kort[]; samples: number[]; rng: RngReceipt };
type ProvadPort = { shuffle(deck: readonly Kort[]): Blandning; nonce(): string; uuid(): string };

// Prövar porten { rng, nonce, uuid }. Det finns inget förval och ingen reservkälla.
function randomPort(random: RandomPort | undefined): ProvadPort {
  if (!random || typeof random.rng !== 'function' || typeof random.nonce !== 'function' || typeof random.uuid !== 'function') {
    fail('INPUTS_REQUIRED', 'Explicit random, nonce and id inputs are required');
  }
  return {
    // En blandning med sparade ord. Kvittot måste gå att räkna om, och skobevisets egen omräkning måste ge samma ordning.
    // Ett fel i själva slumpkällan kastas vidare som det är. Kärnan drar aldrig om.
    shuffle(deck) {
      let drawn: JournaledDraw<Kort[]>;
      try { drawn = journaledDraw(random, rng => rng.shuffle(deck)); }
      catch (error) { if (error instanceof RandomPortError) fail('INVALID_INPUT', error.message); throw error; }
      const { result: cards, entry } = drawn;
      if (entry.samples.length > MAX_SHUFFLE_SAMPLES) fail('INVALID_INPUT', 'Random source exceeded the shuffle transcript limit');
      let replayed: Kort[] | null = null;
      try { replayed = replayShuffle(entry.samples).reverse(); } catch { /* nekas på nästa rad */ }
      if (JSON.stringify(replayed) !== JSON.stringify(cards)) fail('INVALID_INPUT', 'The shuffle does not replay from its recorded samples');
      return { cards, samples: [...entry.samples], rng: rngReceipt(entry) };
    },
    nonce() {
      const value = random.nonce();
      if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) fail('INVALID_INPUT', 'Random source returned an invalid shoe nonce');
      return value;
    },
    uuid() {
      const value = random.uuid();
      if (typeof value !== 'string' || !UUID.test(value)) fail('INVALID_INPUT', 'Random source returned an invalid id');
      return value;
    },
  };
}

function readLimits(config: Spelinstallning): Granser {
  // Raden kan komma ur databasen med fel form. Ett tal som saknas är undefined, och det är inte ändligt.
  const { min, max, sideMax } = (config?.limits ?? {}) as Granser;
  if ([min, max, sideMax].some(v => !Number.isFinite(v) || v <= 0) || min > max) fail('INVALID_CONFIG', 'Invalid table limits');
  return { min, max, sideMax };
}

// Stänger den gamla skon, om det finns en, och öppnar en ny. Alla dragna ord sparas, också de förkastade, så att
// replayShuffle kan bygga om ordningen. proof.rng är dragningens kvitto och blir, liksom orden, öppet först när skon stängs.
function shuffle(g: Spellage, rnd: ProvadPort, events: Handelse[], closure: Skostangning = { reason: 'cut-card' }): void {
  if (g.shoe) {
    const old = g.shoe;
    const proof: Skobevis = { ...old.proof, closed: true, ...closure, remaining: [...old.cards].reverse() };
    events.push({ type: 'shoe.closed', roundId: null, payload: { shoeId: old.id, proof } });
  }
  const deck: Kort[] = [];
  for (let d = 0; d < SHOE_RULES.decks; d++) for (const s of SUITS) for (const r of RANKS) deck.push({ r, s, serial: deck.length + 1 });
  const { cards, samples, rng } = rnd.shuffle(deck);
  const id = rnd.uuid(), proof = openProof(id, SHOE_RULES, samples, rnd.nonce(), SHOE_RESERVE_POLICY);
  proof.rng = rng;
  // Åtagandet finns före det brända kortet och före varje givet kort.
  proof.draws.push({ position: 1, kind: 'burn', card: cards.pop()! });
  g.shoe = { id, cards, dealt: 1, cutReached: false, proof };
  events.push({ type: 'shoe.opened', roundId: null,
    payload: { shoeId: id, commitment: proof.commitment, rules: SHOE_RULES, policy: SHOE_RESERVE_POLICY, coverage: 'complete from shuffle', rng } });
}

function restoreRound(g: Spellage): Round {
  const r = Object.assign(Object.create(Round.prototype), g.round) as Round;
  const shoe = g.shoe!;
  r.boxes = r.boxes.map(b => r.hands.find(h => h.box === b.box) ?? b);
  r.shoe = { draw() {
    if (!shoe.cards.length) fail('SHOE_EXHAUSTED', 'Shoe exhausted; round paused. No mid-round shuffle.');
    const card = shoe.cards.pop()!; shoe.dealt++;
    shoe.proof.draws.push({ position: shoe.dealt, kind: 'deal', card: { ...card } });
    if (shoe.dealt >= SHOE_RULES.cutAfter) shoe.cutReached = true;
    return { ...card, shoeDraw: shoe.dealt };
  } };
  return r;
}

function shoeView(g: Spellage): Skovy | null {
  const s = g.shoe;
  return s && { id: s.id, total: SHOE_RULES.total, remaining: s.cards.length,
    dealt: s.dealt, cutAfter: SHOE_RULES.cutAfter, cutReached: s.cutReached,
    commitment: s.proof.commitment, shufflePending: s.cutReached, decks: SHOE_RULES.decks, burn: SHOE_RULES.burn };
}

/** Det enda spelarna får se av läget: aldrig skons ordning, det brända kortet, orden, engångstalet, det dolda kortet eller rundans egen logg. */
export function publicView(state: Spellage): Spelvy {
  const g = state;
  let round = null;
  if (g.round && !g.paid) {
    const r = restoreRound(g);
    round = { boxes: r.boxes, hands: r.hands, dealer: r.dealer, phase: r.phase,
      active: r.active, holeDraw: r.holeCard?.shoeDraw, legalActions: r.phase === 'decisions' ? r.legal() : [] };
  }
  return JSON.parse(JSON.stringify({ version: g.version, roundId: g.roundId, turnSeq: g.turnSeq, shoe: shoeView(g), round })) as Spelvy;
}

// Dragningarna är dolda tills rundan är avgjord. Kvittot pekar ut skons hemliga ordning och följer aldrig med i
// klartext. Spelarna ser det i den stängda skons bevis.
function publicEvent(event: Handelse): OppenHandelse {
  const { rng: _rng, ...payload } = event.payload as { rng?: RngReceipt; phase?: string; draws?: Skodrag[] } & Record<string, unknown>, phase = payload.phase;
  if (!event.type.startsWith('engine.') || phase === 'settled' || phase === 'collected') return { ...event, payload };
  return { ...event, payload: { ...payload,
    draws: payload.draws!.map(d => ({ position: d.position, kind: d.kind, card: 'hidden until settlement' })) } };
}

function result(g: Spellage, events: Handelse[], effects: Effekt[], shuffled: boolean): Utfall {
  const out = JSON.parse(JSON.stringify({ state: g, events, effects })) as Pick<Utfall, 'state' | 'events' | 'effects'>;
  return { ...out, publicEvents: out.events.map(publicEvent), view: { ...publicView(out.state), shuffled } };
}

function load(state: Spellage): Spellage {
  if (!state || state.contract !== CONTRACT_VERSION || !Number.isInteger(state.version)) fail('INVALID_STATE', 'Unsupported game state');
  // Varje sko öppnas med ett åtagande. Saknas det är läget skadat eller ändrat, och då går skon inte att spela på.
  if (state.shoe && !state.shoe.proof?.commitment) fail('INVALID_STATE', 'The shoe has no proof');
  return JSON.parse(JSON.stringify(state)) as Spellage;
}

// Täckningen för ett kommando. Den som anropar läser den på servern ur plånboken. Ett saldo från klienten är aldrig
// indata, och kärnan sparar eller ändrar aldrig ett saldo.
//   available:           saldot minus öppna reservationer. Täcker bara nya debiteringar.
//   reserved.stake:      öppen reservation per plats, förbrukas när rundan startar.
//   reserved.insurance:  öppen reservation per plats, förbrukas när försäkringen avgörs.
// source i effekten säger vilken del som gäller. Ett reserverat belopp prövas aldrig mot available.
function fund(inputs: { funding?: Tackning }, effects: readonly Effekt[]): void {
  const funding = inputs?.funding;
  const needed: { stake?: Record<number, number>; insurance?: Record<number, number>; available?: number } = {};
  for (const e of effects) if (e.direction === 'debit') {
    if (e.source === 'reservation') (needed[e.kind] ??= {})[e.box] = (needed[e.kind]?.[e.box] ?? 0) + e.amount;
    else needed.available = (needed.available ?? 0) + e.amount;
  }
  if (!Object.keys(needed).length) return;
  if (!funding || typeof funding !== 'object') fail('FUNDING_REQUIRED', 'Server-side command funding is required');
  for (const kind of ['stake', 'insurance'] as const) {
    if (!needed[kind]) continue;
    const reserved: Record<string, unknown> | undefined = funding.reserved?.[kind];
    if (!reserved || typeof reserved !== 'object') fail('RESERVATION_REQUIRED', `Server-side ${kind} reservations are required`);
    for (const [box, amount] of Object.entries(needed[kind])) {
      const have = reserved[box] ?? 0;
      if (typeof have !== 'number' || !Number.isFinite(have) || have < 0) fail('INVALID_INPUT', `Invalid ${kind} reservation for box ${box}`);
      if (have < amount) fail('RESERVATION_INSUFFICIENT', `The ${kind} reservation for box ${box} does not cover ${amount}`);
    }
  }
  if (needed.available) {
    const available = funding.available;
    if (typeof available !== 'number' || !Number.isFinite(available)) fail('AVAILABLE_REQUIRED', 'Server-side available balance is required');
    if (available - needed.available < 0) fail('INSUFFICIENT_BALANCE', 'Insufficient balance');
  }
}

/** Skapar ett spel och öppnar den första skon med ett åtagande, före varje insats och varje kort. */
export function newGame(inputs: { random: RandomPort }): Utfall {
  const rnd = randomPort(inputs?.random), events: Handelse[] = [];
  const g: Spellage = { contract: CONTRACT_VERSION, version: 0, shoe: null, round: null, paid: false, roundId: null, turnSeq: 0 };
  shuffle(g, rnd, events);
  return result(g, events, [], false);
}

/** Läget som skickas in ändras aldrig. Ett nekat kommando kastar BlackjackCoreError och lämnar inget efter sig. */
export function step(
  state: Spellage, command: Kommando, config: Spelinstallning, inputs: { random: RandomPort; funding?: Tackning },
): Utfall {
  const g = load(state);
  if (!command || typeof command !== 'object') fail('UNKNOWN_COMMAND', 'Unknown table command');
  const events: Handelse[] = [], effects: Effekt[] = [], prior = g.shoe?.id, drawn = g.shoe?.dealt ?? 1;
  let params: Stegdata, shuffled = false;
  if (command.op === 'start') {
    if (g.round && !g.paid) fail('ROUND_IN_PROGRESS', 'Finish the current round first');
    const limits = readLimits(config), b = command.bets;
    if (!Array.isArray(command.bets) || b.length !== 7 || !b.some(x => x?.main > 0)) fail('INVALID_BETS', 'Place a main bet');
    const cap = (key: keyof Insats): number => key === 'main' ? limits.max : limits.sideMax;
    for (const x of b) {
      // Insatser är hela tal. Ur en udda insats blir försäkring och utbetalning halva, och det hindrar spelbordet.
      for (const key of ['main', 'pp', 'tp'] as const) if (!Number.isInteger(x?.[key]) || x[key] < 0 || x[key] > cap(key)) fail('INVALID_STAKE', 'Invalid stake');
      if ((x.main > 0 && x.main < limits.min) || (!x.main && (x.pp || x.tp))) fail('INVALID_STAKE', `Side bets require a main bet of at least ${limits.min}`);
    }
    const bets = b.map(x => ({ main: x.main, pp: x.pp, tp: x.tp }));
    bets.forEach((x, box) => { const amount = x.main + x.pp + x.tp; if (amount) effects.push({ kind: 'stake', direction: 'debit', source: 'reservation', box, amount }); });
    fund(inputs, effects);
    const rnd = randomPort(inputs?.random);
    const boxes = bets.filter(bet => bet.main > 0).length, minimum = roundCardReserve(boxes);
    if (!g.shoe) shuffle(g, rnd, events);
    else if (g.shoe.cutReached || g.shoe.cards.length < minimum) {
      const closure: Skostangning = g.shoe.cutReached ? { reason: 'cut-card' }
        : { reason: 'round-reserve', reserve: { policy: SHOE_RESERVE_POLICY, boxes, minimum } };
      shuffle(g, rnd, events, closure); shuffled = true;
    }
    g.roundId = rnd.uuid(); g.turnSeq = 0;
    g.round = new Round(bets, []); g.paid = false;
    const live = restoreRound(g); live.deal(); g.round = live;
    // Utfallets kvitto: rundan, vars id står på engine.start, drar ur skon med det här kvittot.
    // En sko från tiden före grund/slump har inget.
    const { rng } = g.shoe!.proof;
    params = { bets, limits, ...(rng ? { rng } : {}) };
  } else {
    if (!['act', 'insurance', 'collect'].includes(command.op)) fail('UNKNOWN_COMMAND', 'Unknown table command');
    if (!g.round || g.paid) fail('NO_ACTIVE_ROUND', 'No active round');
    if (command.roundId !== g.roundId) fail('STALE_COMMAND', 'Command belongs to another round');
    const r = restoreRound(g);
    if (command.op === 'act') {
      if (r.phase !== 'decisions') fail('ILLEGAL_ACTION', 'Illegal action');
      const hand = r.live()[r.active]!;
      if (command.turnSeq !== g.turnSeq || command.handIndex !== r.active || command.box !== hand.box) fail('STALE_COMMAND', 'Turn changed; reload to resume');
      if (!r.legal().includes(command.action)) fail('ILLEGAL_ACTION', 'Illegal action');
      if (command.action === 'double' || command.action === 'split') effects.push({ kind: command.action, direction: 'debit', source: 'available', box: hand.box, hand: r.active, amount: hand.stake });
      fund(inputs, effects);
      r.act(command.action);
      params = { action: command.action };
    } else if (command.op === 'insurance') {
      const boxes = command.takeBoxes;
      if (r.phase !== 'insurance' || (boxes == null ? typeof command.take !== 'boolean' : !Array.isArray(boxes) || boxes.some(i => !Number.isInteger(i) || !r.live().some(h => h.box === i)))) fail('INSURANCE_UNAVAILABLE', 'Insurance is not available');
      const choices = r.live().map(h => boxes == null ? command.take! : boxes.includes(h.box));
      r.live().forEach((h, i) => { if (choices[i]) effects.push({ kind: 'insurance', direction: 'debit', source: 'reservation', box: h.box, hand: i, amount: h.stake / 2 }); });
      fund(inputs, effects);
      r.resolveInsurance(choices);
      params = boxes == null ? { take: command.take } : { takeBoxes: [...boxes] };
    } else {
      if (r.phase !== 'settled') fail('ROUND_NOT_SETTLED', 'Round is not settled');
      // Exakt en avräkning: sedan är rundan betald, och varje nytt collect nekas.
      r.live().forEach((h, i) => effects.push({ kind: 'payout', direction: 'credit', box: h.box, hand: i, amount: h.result! + h.sideReturn }));
      g.paid = true;
      params = {};
    }
    g.round = r;
  }
  // Dragkällan byggs om vid varje kommando och sparas aldrig.
  if (g.round) delete (g.round as Round).shoe;
  g.version++;
  if (command.op !== 'collect') g.turnSeq++;
  const shoe = g.shoe!;
  const phase = g.round && !g.paid ? g.round.phase : 'collected';
  events.push({ type: `engine.${command.op}`, roundId: g.roundId!, payload: { ...params, shoeId: shoe.id, version: g.version,
    draws: shoe.proof.draws.filter(d => d.position > (prior === shoe.id ? drawn : 1)), phase } });
  return result(g, events, effects, shuffled);
}
