// Spelar rundor genom kärnans newGame, step och publicView med en liten plånboksmodell.
// Provet räknar reglerna själv, utan kärnans hjälpare, och jämför efter varje kommando.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { RandomPort } from '@scout/grund-slump/kvitto';
import { seededRandom } from '@scout/prov-fixtur/slump';
import { BlackjackCoreError, newGame, publicView, step } from '../karna/regler.ts';
import type { Effekt, Felkod, Kommando, Rundlage, Spelinstallning, Spellage, Tackning, Utfall } from '../karna/regler.ts';
import type { Atgard, Hand, Insats, Kort, Rundvy, Spelvy, Valor } from '../kontrakt/lage.ts';
import { FACITGRANSER } from './beteende.ts';
import { handsumma, kort, korttext, styrning } from './facit.ts';
import type { Styrning } from './facit.ts';

// ---- Reglerna, räknade en gång till ----

const RANG: Record<Valor, number> = { A: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, J: 11, Q: 12, K: 13 };
/** Fast vektor för en till sju platser, oberoende av roundCardReserve. */
const RESERV = [80, 114, 141, 164, 184, 202, 219];

const summa = (hand: readonly Kort[]): number => handsumma(hand).total;
const arTio = (k: Kort | undefined): boolean => k !== undefined && RANG[k.r] >= 10;
const arRod = (k: Kort): boolean => k.s === '♥' || k.s === '♦';
const arNaturlig = (h: Hand): boolean => h.splitFrom === null && !h.doubled && h.cards.length === 2 && summa(h.cards) === 21;

function perfektPar(k1: Kort, k2: Kort): [string, number] | null {
  if (k1.r !== k2.r) return null;
  if (k1.s === k2.s) return ['Perfect Pair', 25];
  return arRod(k1) === arRod(k2) ? ['Colored Pair', 12] : ['Mixed Pair', 6];
}
function tjugoettPlusTre(tre: readonly Kort[]): [string, number] | null {
  const sammaFarg = new Set(tre.map((k) => k.s)).size === 1;
  const rang = tre.map((k) => RANG[k.r]).sort((a, b) => a - b).join(' ');
  if (new Set(tre.map((k) => k.r)).size === 1) return sammaFarg ? ['Suited Three of a Kind', 100] : ['Three of a Kind', 30];
  const stegar = ['1 12 13', ...Array.from({ length: 11 }, (_, i) => `${i + 1} ${i + 2} ${i + 3}`)];
  if (stegar.includes(rang)) return sammaFarg ? ['Straight Flush', 40] : ['Straight', 10];
  return sammaFarg ? ['Flush', 5] : null;
}
function sidovinst(h: Hand, upp: Kort): { tillbaka: number; namn: string[] } {
  const [k1, k2] = h.cards;
  if (!k1 || !k2) assert.fail('given gav en hand färre än två kort');
  let tillbaka = 0;
  const namn: string[] = [];
  for (const [insats, traff] of [[h.pp, perfektPar(k1, k2)], [h.tp, tjugoettPlusTre([k1, k2, upp])]] as const) {
    if (!insats || !traff) continue;
    tillbaka += insats * (traff[1] + 1);
    namn.push(`${traff[0]} ${traff[1]}:1`);
  }
  return { tillbaka, namn };
}
/** Huvudhanden och försäkringen, insatsen inräknad. */
function utbetalning(h: Hand, dealer: readonly Kort[]): number {
  const p = summa(h.cards);
  const d = summa(dealer);
  const dealerBJ = dealer.length === 2 && d === 21;
  const forsakring = dealerBJ ? h.insured * 3 : 0;
  if (p > 21) return forsakring;
  if (arNaturlig(h)) return forsakring + (dealerBJ ? h.stake : h.stake * 2.5);
  if (dealerBJ) return forsakring;
  if (d > 21 || p > d) return forsakring + h.stake * 2;
  return forsakring + (p === d ? h.stake : 0);
}
function lagligaDrag(h: Hand, hander: readonly Hand[]): Atgard[] {
  const drag: Atgard[] = ['hit', 'stand'];
  if (h.cards.length !== 2 || h.doubled) return drag;
  drag.push('double');
  const [k1, k2] = h.cards;
  const par = k1?.r === k2?.r || (arTio(k1) && arTio(k2));
  if (par && hander.filter((x) => x.box === h.box).length < 4) drag.push('split');
  return drag;
}

// ---- Bordet och plånboken ----

export type Bord = {
  state: Spellage;
  /** Läget som text när det kom, om granska är på. Kärnan får aldrig ändra ett läge den redan har lämnat. */
  text: string;
  vy: Utfall['view'];
  /** Plånboksmodellen. Kärnan får bara täckningen och lämnar effekter tillbaka. */
  saldo: number;
  /** Rundans kommandon och effekter. Nollställs vid start. */
  kommandon: Kommando[];
  effekter: Effekt[];
  readonly random: RandomPort;
  /** true prövar kort, vy, händelser och pengar efter varje kommando. false tömmer också skobevisets historik, se utanHistorik. */
  readonly granska: boolean;
  /** Varje kort som har synts i en runda, efter platsen i skon. */
  sedda: { sko: string | undefined; kort: Map<number, Kort> };
  efter?: (kommando: Kommando, utfall: Utfall, delta: number) => void;
};

function satt(bord: Bord, state: Spellage): void {
  bord.state = bord.granska ? state : utanHistorik(state);
  if (bord.granska) bord.text = JSON.stringify(state);
}
/**
 * Kärnan kopierar hela läget i varje kommando, och skobevisets ord och gamla drag är mer än halva läget.
 * Kärnan läser dem aldrig tillbaka för att välja kort eller räkna pengar. Utan dem går fröna i facit nästan
 * dubbelt så fort, och beviset finns kvar, så kärnan går samma väg som i spelet.
 */
function utanHistorik(state: Spellage): Spellage {
  const { shoe } = state;
  return shoe ? { ...state, shoe: { ...shoe, proof: { ...shoe.proof, samples: [], draws: [] } } } : state;
}
function granskaOrort(bord: Bord): void {
  if (bord.granska && JSON.stringify(bord.state) !== bord.text) assert.fail('kärnan ändrade läget som skickades in');
}

export function skapaBord(random: RandomPort, { granska = true, saldo = 1_000_000_000_000 } = {}): Bord {
  const ut = newGame({ random });
  const bord: Bord = {
    state: ut.state, text: '', vy: ut.view, saldo, kommandon: [], effekter: [], random, granska,
    sedda: { sko: undefined, kort: new Map() },
  };
  satt(bord, ut.state);
  if (granska) {
    assert.deepEqual([ut.effects, ut.view.round, ut.view.version, ut.view.shuffled], [[], null, 0, false]);
    assert.deepEqual(ut.events.map((h) => h.type), ['shoe.opened']);
    granskaSko(bord);
  }
  return bord;
}

/** Sju platser där bara de uppräknade har en insats. */
export function platser(lista: readonly ({ box: number } & Partial<Insats>)[]): Insats[] {
  return Array.from({ length: 7 }, (_, box) => {
    const { main = 0, pp = 0, tp = 0 } = lista.find((x) => x.box === box) ?? {};
    return { main, pp, tp };
  });
}

/** Lägger skons nästa kort i ordning: '10♠ A♥' dras som tian först. Korten tas ur samma sko. */
export function laggSko(bord: Bord, ordning: string): void {
  const sko = bord.state.shoe ?? assert.fail('skon saknas');
  const kvar = [...sko.cards];
  const valda = ordning.split(' ').map(kort).map((k) => {
    const i = kvar.findIndex((x) => x.r === k.r && x.s === k.s);
    return kvar.splice(i, 1)[0] ?? assert.fail(`${korttext(k)} finns inte i skon`);
  });
  satt(bord, { ...bord.state, shoe: { ...sko, cards: [...kvar, ...valda.reverse()] } });
}

export function oppenRunda(bord: Bord): Rundvy {
  return bord.vy.round ?? assert.fail('ingen öppen runda');
}
export function aktivHand(runda: Rundvy): Hand {
  return runda.hands[runda.active] ?? assert.fail('ingen aktiv hand');
}
const roundId = (bord: Bord): string => bord.state.roundId ?? '';

/** Spelarens drag på den hand som är i tur. */
export function drag(bord: Bord, action: Atgard): Kommando {
  const runda = bord.vy.round;
  const handIndex = runda?.active ?? 0;
  return { op: 'act', roundId: roundId(bord), turnSeq: bord.state.turnSeq, handIndex, box: runda?.hands[handIndex]?.box ?? 0, action };
}

const tar = (kommando: Kommando, plats: number): boolean =>
  kommando.op === 'insurance' && (kommando.takeBoxes ? kommando.takeBoxes.includes(plats) : kommando.take);

/** De effekter kommandot ska ge, räknade ur vyn före kommandot. */
function vantadeEffekter(runda: Rundvy | null, kommando: Kommando): Effekt[] {
  if (kommando.op === 'start') {
    return kommando.bets.flatMap((b, box): Effekt[] => {
      const amount = b.main + b.pp + b.tp;
      return amount ? [{ kind: 'stake', direction: 'debit', source: 'reservation', box, amount }] : [];
    });
  }
  const hander = runda?.hands ?? assert.fail('ingen öppen runda');
  if (kommando.op === 'collect') {
    return hander.map((h, hand) => ({ kind: 'payout', direction: 'credit', box: h.box, hand, amount: (h.result ?? NaN) + h.sideReturn }));
  }
  if (kommando.op === 'insurance') {
    return hander.flatMap((h, hand): Effekt[] => (tar(kommando, h.box)
      ? [{ kind: 'insurance', direction: 'debit', source: 'reservation', box: h.box, hand, amount: h.stake / 2 }] : []));
  }
  const kind = kommando.action;
  if (kind !== 'double' && kind !== 'split') return [];
  return [{ kind, direction: 'debit', source: 'available', box: kommando.box, hand: kommando.handIndex, amount: hander[kommando.handIndex]?.stake ?? NaN }];
}
/** Insats och försäkring är reserverade i förväg, så de dras av från det spelaren har kvar att använda. */
function tackning(saldo: number, effekter: readonly Effekt[]): Tackning {
  const reserved: Tackning['reserved'] = { stake: {}, insurance: {} };
  let available = saldo;
  for (const e of effekter) {
    if (e.kind !== 'stake' && e.kind !== 'insurance') continue;
    reserved[e.kind][e.box] = e.amount;
    available -= e.amount;
  }
  return { available, reserved };
}

/** Kör ett kommando som ska godkännas, bokför effekterna och prövar det nya läget. */
export function skicka(bord: Bord, kommando: Kommando): Utfall {
  const fore = bord.vy;
  if (kommando.op === 'start') Object.assign(bord, { kommandon: [], effekter: [] });
  bord.kommandon.push(kommando);

  const vantat = vantadeEffekter(fore.round, kommando);
  const ut = step(bord.state, kommando, FACITGRANSER, { random: bord.random, funding: tackning(bord.saldo, vantat) });
  granskaOrort(bord);
  assert.deepEqual(ut.effects, vantat, 'effekterna');
  const delta = ut.effects.reduce((summan, e) => summan + (e.direction === 'debit' ? -e.amount : e.amount), 0);
  bord.saldo += delta;
  assert.ok(bord.saldo >= 0, 'saldot blev negativt');
  bord.effekter.push(...ut.effects);
  satt(bord, ut.state);
  bord.vy = ut.view;
  bord.efter?.(kommando, ut, delta);

  if (bord.granska) {
    granskaSteg(bord, fore, kommando, ut);
    granskaSko(bord);
    granskaVy(bord);
  }
  return ut;
}

// ---- Nekade kommandon ----

const STANGD_SLUMP: RandomPort = {
  rng: () => assert.fail('ett nekat kommando drog slump'),
  nonce: () => assert.fail('ett nekat kommando tog en nonce'),
  uuid: () => assert.fail('ett nekat kommando tog ett id'),
};
const PENGAR_FINNS = Object.fromEntries(Array.from({ length: 7 }, (_, box) => [box, 1_000_000]));

export type Forsok = { kommando: unknown; kod: Felkod; funding?: Tackning | null; installning?: Spelinstallning };

/** Kommandot ska nekas med `kod`, utan att dra slump och utan att läget ändras. */
export function nekas(bord: Bord, kommando: unknown, kod: Felkod, { funding, installning = FACITGRANSER }: Partial<Forsok> = {}): void {
  const pengar = funding === undefined ? { available: bord.saldo, reserved: { stake: PENGAR_FINNS, insurance: PENGAR_FINNS } } : funding;
  let fel: unknown = null;
  try {
    step(bord.state, kommando as Kommando, installning, { random: STANGD_SLUMP, ...(pengar && { funding: pengar }) });
  } catch (fangat) {
    fel = fangat;
  }
  if (!(fel instanceof BlackjackCoreError)) assert.fail(`${JSON.stringify(kommando)} skulle ge ${kod} men gav ${String(fel)}`);
  assert.equal(fel.code, kod, `${JSON.stringify(kommando)}: ${fel.message}`);
  granskaOrort(bord);
}

/** Samma kommando en gång till får aldrig flytta pengar igen. */
function felVidUpprepning(bord: Bord, kommando: Kommando): Felkod {
  if (kommando.op === 'collect') return 'NO_ACTIVE_ROUND';
  if (kommando.op === 'start') return 'ROUND_IN_PROGRESS';
  if (kommando.op === 'insurance') return 'INSURANCE_UNAVAILABLE';
  return bord.vy.round?.phase === 'decisions' ? 'STALE_COMMAND' : 'ILLEGAL_ACTION';
}

/** Kommandon som alla ska nekas i det läge bordet är i. */
export function nekadeForsok(bord: Bord): Forsok[] {
  const runda = bord.vy.round;
  const id = roundId(bord);
  const start = { op: 'start', bets: platser([{ box: 0, main: 5 }]) };
  const hit = drag(bord, 'hit');
  const collect = { op: 'collect', roundId: id };
  const forsakring = { op: 'insurance', roundId: id, take: true };
  const senaste = bord.kommandon.at(-1);
  const lista: Forsok[] = [
    { kommando: null, kod: 'UNKNOWN_COMMAND' },
    { kommando: { ...hit, op: 'fold' }, kod: 'UNKNOWN_COMMAND' },
    { kommando: { ...hit, roundId: 'en annan runda' }, kod: runda ? 'STALE_COMMAND' : 'NO_ACTIVE_ROUND' },
    ...(senaste ? [{ kommando: senaste, kod: felVidUpprepning(bord, senaste) }] : []),
  ];
  if (!runda) {
    const ingen = { stake: {}, insurance: {} };
    return [...lista,
      { kommando: hit, kod: 'NO_ACTIVE_ROUND' },
      { kommando: collect, kod: 'NO_ACTIVE_ROUND' },
      { kommando: forsakring, kod: 'NO_ACTIVE_ROUND' },
      { kommando: { op: 'start', bets: platser([{ box: 0, main: 2001 }]) }, kod: 'INVALID_STAKE' },
      { kommando: { op: 'start', bets: platser([]) }, kod: 'INVALID_BETS' },
      { kommando: start, kod: 'INVALID_CONFIG', installning: { limits: { ...FACITGRANSER.limits, min: 0 } } },
      { kommando: start, kod: 'FUNDING_REQUIRED', funding: null },
      { kommando: start, kod: 'RESERVATION_INSUFFICIENT', funding: { available: bord.saldo, reserved: ingen } },
      { kommando: start, kod: 'RESERVATION_INSUFFICIENT', funding: { available: bord.saldo, reserved: { stake: { 0: 4.5 }, insurance: {} } } },
    ];
  }
  lista.push({ kommando: start, kod: 'ROUND_IN_PROGRESS' });
  if (runda.phase === 'insurance') {
    return [...lista,
      { kommando: hit, kod: 'ILLEGAL_ACTION' },
      { kommando: drag(bord, 'stand'), kod: 'ILLEGAL_ACTION' },
      { kommando: collect, kod: 'ROUND_NOT_SETTLED' },
      { kommando: { op: 'insurance', roundId: id }, kod: 'INSURANCE_UNAVAILABLE' },
      { kommando: { op: 'insurance', roundId: id, takeBoxes: [7] }, kod: 'INSURANCE_UNAVAILABLE' },
      { kommando: forsakring, kod: 'RESERVATION_INSUFFICIENT', funding: { available: bord.saldo, reserved: { stake: PENGAR_FINNS, insurance: {} } } },
    ];
  }
  lista.push({ kommando: forsakring, kod: 'INSURANCE_UNAVAILABLE' });
  if (runda.phase === 'settled') {
    return [...lista,
      { kommando: hit, kod: 'ILLEGAL_ACTION' },
      { kommando: drag(bord, 'double'), kod: 'ILLEGAL_ACTION' },
    ];
  }
  const hand = aktivHand(runda);
  const nastan = { available: hand.stake - 0.5, reserved: { stake: PENGAR_FINNS, insurance: PENGAR_FINNS } };
  return [...lista,
    { kommando: collect, kod: 'ROUND_NOT_SETTLED' },
    { kommando: { ...hit, action: 'surrender' }, kod: 'ILLEGAL_ACTION' },
    { kommando: { ...hit, turnSeq: bord.state.turnSeq - 1 }, kod: 'STALE_COMMAND' },
    { kommando: { ...hit, handIndex: runda.active + 1 }, kod: 'STALE_COMMAND' },
    { kommando: { ...hit, box: hand.box + 1 }, kod: 'STALE_COMMAND' },
    ...(['double', 'split'] as const).map((action): Forsok => ({
      kommando: drag(bord, action), funding: nastan,
      kod: runda.legalActions.includes(action) ? 'INSUFFICIENT_BALANCE' : 'ILLEGAL_ACTION',
    })),
  ];
}

// ---- Prövningen efter varje kommando ----

const dragnr = (k: Kort | undefined): number => k?.shoeDraw ?? assert.fail('ett kort i rundan saknar shoeDraw');

/** Version, tur, runda, skobyte och händelser. */
function granskaSteg(bord: Bord, fore: Spelvy, kommando: Kommando, ut: Utfall): void {
  const { state, view } = ut;
  const start = kommando.op === 'start';
  assert.equal(state.version, fore.version + 1);
  assert.equal(state.turnSeq, start ? 1 : fore.turnSeq + (kommando.op === 'collect' ? 0 : 1));
  assert.equal(state.roundId === fore.roundId, !start, 'bara start byter runda');

  const skoFore = fore.shoe ?? assert.fail('skon saknas');
  const antal = start ? kommando.bets.filter((b) => b.main > 0).length : 0;
  const skaBytas = start && (skoFore.cutReached || skoFore.remaining < (RESERV[antal - 1] ?? NaN));
  assert.equal(view.shuffled, skaBytas, 'skon byts vid skärkortet eller när reserven inte räcker, aldrig annars');
  assert.equal(view.shoe?.id === skoFore.id, !skaBytas);
  assert.deepEqual(ut.events.map((h) => h.type), [...(skaBytas ? ['shoe.closed', 'shoe.opened'] : []), `engine.${kommando.op}`]);
  const [stangd] = ut.events;
  if (stangd?.type === 'shoe.closed') {
    assert.equal(stangd.payload.shoeId, skoFore.id);
    assert.equal(stangd.payload.proof.reason, skoFore.cutReached ? 'cut-card' : 'round-reserve');
  }

  // Händelsen bär kommandots alla drag, och den öppna kopian döljer korten tills rundan är avgjord.
  const handelse = ut.events.at(-1);
  const oppen = ut.publicEvents.at(-1);
  if (!handelse || !oppen || !('draws' in handelse.payload)) assert.fail('kommandot gav ingen händelse');
  const { draws, phase } = handelse.payload;
  const dragna = view.shoe?.dealt ?? NaN;
  const forsta = (skaBytas ? 1 : skoFore.dealt) + 1;
  assert.deepEqual(draws.map((d) => d.position), Array.from({ length: dragna - forsta + 1 }, (_, i) => forsta + i));
  assert.equal(phase, view.round?.phase ?? 'collected');
  const synligt = phase === 'settled' || phase === 'collected';
  assert.deepEqual(oppen.payload.draws, synligt ? draws : draws.map((d) => ({ ...d, card: 'hidden until settlement' })));
  for (const h of ut.publicEvents) assert.ok(!('rng' in h.payload), 'slumpens kvitto står i en öppen händelse');
}

/** 416 fysiska kort: varje kort dras högst en gång, och det brända kommer aldrig i spel. */
function granskaSko(bord: Bord): void {
  const sko = bord.state.shoe ?? assert.fail('skon saknas');
  const bevis = sko.proof ?? assert.fail('skons bevis saknas');
  if (bord.sedda.sko !== sko.id) bord.sedda = { sko: sko.id, kort: new Map() };
  const { kort: sedda } = bord.sedda;
  assert.equal(sko.cards.length + sko.dealt, 416);
  assert.equal(sko.cutReached, sko.dealt >= 312);

  const runda = bord.state.round;
  for (const k of runda ? [...runda.hands.flatMap((h) => h.cards), ...runda.dealer, ...(runda.holeCard ? [runda.holeCard] : [])] : []) {
    const nr = dragnr(k);
    const tidigare = sedda.get(nr);
    if (tidigare && tidigare.serial !== k.serial) assert.fail(`plats ${nr} i skon gav två olika kort`);
    if (nr < 2 || nr > sko.dealt) assert.fail(`plats ${nr} ligger utanför de dragna korten`);
    sedda.set(nr, k);
  }
  assert.equal(sedda.size, sko.dealt - 1, 'varje draget kort utom det brända ska ha synts i en runda');

  // Beviset har samma kort på samma plats som bordet visade.
  assert.equal(bevis.draws.length, sko.dealt);
  bevis.draws.forEach(({ position, kind, card }, i) => {
    const synt = sedda.get(position);
    if (position !== i + 1 || kind !== (i ? 'deal' : 'burn')) assert.fail(`draget ${i + 1} ligger fel i beviset`);
    if (i && (synt?.serial !== card.serial || synt?.r !== card.r || synt.s !== card.s)) assert.fail(`plats ${position}: beviset har ett annat kort än bordet`);
  });
  const alla = [...bevis.draws.map((d) => d.card), ...sko.cards];
  assert.equal(new Set(alla.map((k) => k.serial)).size, 416);
  const perKort = new Map<string, number>();
  for (const k of alla) perKort.set(korttext(k), (perKort.get(korttext(k)) ?? 0) + 1);
  assert.equal(perKort.size, 52);
  for (const [namn, antal] of perKort) if (antal !== 8) assert.fail(`${antal} av ${namn} i åtta lekar`);

  assert.deepEqual(publicView(bord.state).shoe, {
    id: sko.id, total: 416, remaining: sko.cards.length, dealt: sko.dealt, cutAfter: 312, cutReached: sko.cutReached,
    commitment: bevis.commitment, shufflePending: sko.cutReached, decks: 8, burn: 1,
  });
}

const HEMLIGT = new Set(['holeCard', 'events', 'proof', 'samples', 'nonce', 'rng', 'draws']);
function hemligaNycklar(nod: unknown): string[] {
  if (nod === null || typeof nod !== 'object') return [];
  return Object.entries(nod).flatMap(([nyckel, varde]) => [
    // sideResults.draws är platsnumren för spelarens egna synliga kort.
    ...(HEMLIGT.has(nyckel) && !(nyckel === 'draws' && 'returned' in nod) ? [nyckel] : []),
    ...hemligaNycklar(varde),
  ]);
}

/** Det spelaren ser: aldrig det dolda kortet före avräkningen, och bara lagliga drag. */
function granskaVy(bord: Bord): void {
  const { shuffled: _, ...vy } = bord.vy;
  assert.equal(JSON.stringify(publicView(bord.state)), JSON.stringify(vy), 'vyn i svaret skiljer sig från publicView');
  assert.deepEqual(hemligaNycklar(vy), []);
  const { round: runda } = vy;
  if (!runda) {
    assert.equal(bord.state.paid, true, 'rundan försvann innan den betalades ut');
    return;
  }
  assert.equal(runda.boxes.length, 7);
  const dolt = bord.state.round?.holeCard ?? assert.fail('det dolda kortet saknas i läget');
  if (runda.phase === 'settled') {
    assert.deepEqual(runda.dealer[1], dolt, 'det dolda kortet vändes inte');
  } else {
    assert.ok(runda.phase === 'insurance' || runda.phase === 'decisions', runda.phase);
    assert.equal(runda.dealer.length, 1);
    const synliga = [...runda.hands, ...runda.boxes].flatMap((h) => h.cards).concat(runda.dealer);
    assert.ok(synliga.every((k) => k.serial !== dolt.serial && k.shoeDraw !== dolt.shoeDraw), 'det dolda kortet syns');
    assert.equal(runda.holeDraw, dolt.shoeDraw);
  }
  for (const h of runda.hands) {
    const { total, soft } = handsumma(h.cards);
    assert.ok(total >= 4 && total <= 30 && (!soft || (total >= 12 && total <= 21)), `handsumman ${total}`);
  }
  if (runda.phase !== 'decisions') {
    assert.deepEqual(runda.legalActions, []);
    return;
  }
  const hand = aktivHand(runda);
  assert.equal(runda.active, runda.hands.findLastIndex((h) => !h.done), 'handen längst till höger spelar först');
  assert.ok(summa(hand.cards) < 21, 'ett val erbjuds på 21 eller mer');
  assert.deepEqual(runda.legalActions, lagligaDrag(hand, runda.hands));
}

// ---- En hel runda ----

type Givhand = Pick<Hand, 'box' | 'pp' | 'tp' | 'sideReturn' | 'sideLabels'>;

/** Dragordningen i given och sidoinsatserna, som avgörs direkt. Nyckeln är handens första kort. */
function granskaGiv(runda: Rundvy): Map<number, Givhand> {
  const n = runda.hands.length;
  const forsta = dragnr(runda.hands[n - 1]?.cards[0]);
  const upp = runda.dealer[0] ?? assert.fail('dealern saknar öppet kort');
  runda.hands.forEach((h, i) => {
    const fran = n - 1 - i;
    assert.deepEqual([dragnr(h.cards[0]), dragnr(h.cards[1])], [forsta + fran, forsta + n + 1 + fran], 'given går från höger till vänster');
  });
  assert.equal(upp.shoeDraw, forsta + n);
  assert.equal(runda.holeDraw, forsta + 2 * n + 1);
  return new Map(runda.hands.map((h) => {
    const { tillbaka, namn } = sidovinst(h, upp);
    assert.deepEqual([h.sideReturn, h.sideLabels], [tillbaka, namn], 'sidoinsatsen');
    assert.equal((h.sideResults?.pp?.returned ?? 0) + (h.sideResults?.tp?.returned ?? 0), tillbaka);
    const { box, pp, tp, sideReturn, sideLabels } = h;
    return [dragnr(h.cards[0]), { box, pp, tp, sideReturn, sideLabels }];
  }));
}

/** Vad draget gjorde med handen, jämfört med handen före. */
function granskaDrag(action: Atgard, fore: Rundvy, efter: Rundvy, dragnaFore: number): void {
  const forr = aktivHand(fore);
  const hitta = (k: Kort | undefined): Hand =>
    efter.hands.find((h) => h.cards[0]?.shoeDraw === dragnr(k)) ?? assert.fail('handen försvann');
  const hand = hitta(forr.cards[0]);
  if (action === 'split') {
    const ny = hitta(forr.cards[1]);
    assert.equal(efter.hands.length, fore.hands.length + 1);
    assert.equal(efter.hands.indexOf(ny), efter.hands.indexOf(hand) + 1, 'den nya handen ligger direkt till höger');
    assert.deepEqual([hand, ny].map((h) => h.cards.map(dragnr)),
      [[dragnr(forr.cards[0]), dragnaFore + 1], [dragnr(forr.cards[1]), dragnaFore + 2]]);
    assert.deepEqual([hand.stake, ny.stake], [forr.stake, forr.stake]);
    assert.deepEqual([hand.splitFrom, ny.splitFrom, ny.box], [forr.box, forr.box, forr.box]);
    assert.deepEqual([hand.pp, hand.tp, hand.sideReturn, hand.insured], [forr.pp, forr.tp, forr.sideReturn, forr.insured]);
    assert.deepEqual([ny.pp, ny.tp, ny.sideReturn, ny.insured, ny.sideLabels], [0, 0, 0, 0, []]);
    if (forr.cards[0]?.r === 'A') assert.ok(hand.done && ny.done, 'delade ess får bara ett kort var');
    return;
  }
  assert.equal(efter.hands.length, fore.hands.length);
  assert.equal(hand.stake, action === 'double' ? forr.stake * 2 : forr.stake);
  assert.deepEqual(hand.cards.map(dragnr), [...forr.cards.map(dragnr), ...(action === 'stand' ? [] : [dragnaFore + 1])]);
  assert.equal(hand.doubled, action === 'double');
  assert.equal(hand.done, action !== 'hit' || summa(hand.cards) >= 21);
}

/** Dealerns drag, sidoinsatserna, försäkringen och varje hands utbetalning. */
function granskaAvrakning(runda: Rundvy, giv: Map<number, Givhand>, forsakrade: ReadonlySet<number>, insatt: number): void {
  const { hands, dealer } = runda;
  if (hands.some((h) => summa(h.cards) <= 21 && !arNaturlig(h))) {
    assert.ok(summa(dealer) >= 17, `dealern stannade på ${summa(dealer)}`);
    for (let i = 2; i < dealer.length; i++) assert.ok(summa(dealer.slice(0, i)) < 17, 'dealern drog på 17 eller mer');
  } else {
    assert.equal(dealer.length, 2, 'dealern drog utan en hand att spela mot');
  }
  for (const h of hands) {
    const bild = `${h.cards.map(korttext).join(' ')} mot ${dealer.map(korttext).join(' ')}`;
    assert.equal(h.result, utbetalning(h, dealer), bild);
    const original = giv.get(dragnr(h.cards[0]));
    const { box, pp, tp, sideReturn, sideLabels } = h;
    assert.deepEqual({ box, pp, tp, sideReturn, sideLabels }, original ?? { box, pp: 0, tp: 0, sideReturn: 0, sideLabels: [] }, bild);
    if (!original || !forsakrade.has(box)) assert.equal(h.insured, 0, bild);
  }
  assert.equal(hands.reduce((summan, h) => summan + h.stake, 0), insatt, 'händernas insatser är inte det som drogs');
}

export type Drag = 'forsakra' | 'avsta' | Atgard;
type Rundval = {
  insatser: Insats[];
  /** Skons nästa kort, i den ordning de dras. */
  lagg?: string;
  /** Antingen en färdig plan eller en styrning som väljer. */
  plan?: readonly Drag[];
  styr?: Styrning;
  /** Vad rundan ska göra med saldot, räknat för hand. */
  netto?: number;
  /** Körs före varje val. */
  fore?: (bord: Bord, fas: Rundvy['phase']) => void;
  /** Körs när rundan är avgjord men inte utbetald. */
  avgjord?: (bord: Bord) => void;
};

/** Ordningen på dragen ur styrningen är låst av facit. */
function valjDrag(bord: Bord, runda: Rundvy, styr: Styrning): Drag {
  if (runda.phase === 'insurance') return styr.andel() < 0.5 ? 'forsakra' : 'avsta';
  const lov = runda.legalActions;
  if ((bord.state.shoe?.cards.length ?? 0) < 16 || !lov.includes('hit')) return 'stand';
  if (lov.includes('split') && styr.andel() < 0.45) return 'split';
  if (lov.includes('double') && styr.andel() < 0.35) return 'double';
  return lov[styr.heltal(lov.length)] ?? assert.fail('inget drag att välja');
}

/** Spelar en runda från start till utbetalning och lämnar den avgjorda rundan. */
export function spelaRunda(bord: Bord, val: Rundval): Rundlage {
  const saldoFore = bord.saldo;
  const plan = [...(val.plan ?? [])];
  if (val.lagg) laggSko(bord, val.lagg);
  skicka(bord, { op: 'start', bets: val.insatser });
  const giv = granskaGiv(oppenRunda(bord));
  let insatt = val.insatser.reduce((summan, b) => summan + b.main, 0);
  let forsakrade = new Set<number>();

  for (let varv = 0; oppenRunda(bord).phase !== 'settled'; varv++) {
    assert.ok(varv < 48, 'rundan tog inte slut');
    val.fore?.(bord, oppenRunda(bord).phase);
    const runda = oppenRunda(bord);
    const nasta = val.styr ? valjDrag(bord, runda, val.styr) : plan.shift() ?? assert.fail('planen är slut före rundan');
    const dragna = bord.vy.shoe?.dealt ?? NaN;
    if (nasta === 'forsakra' || nasta === 'avsta') {
      const take = nasta === 'forsakra';
      if (take) forsakrade = new Set(runda.hands.map((h) => h.box));
      skicka(bord, { op: 'insurance', roundId: roundId(bord), take });
      assert.equal(bord.vy.shoe?.dealt, dragna, 'försäkringen drog ett kort');
      assert.deepEqual(oppenRunda(bord).hands.map((h) => h.insured), runda.hands.map((h) => (take ? h.stake / 2 : 0)));
    } else {
      if (nasta === 'double' || nasta === 'split') insatt += aktivHand(runda).stake;
      skicka(bord, drag(bord, nasta));
      if (bord.granska) granskaDrag(nasta, runda, oppenRunda(bord), dragna);
    }
  }
  assert.deepEqual(plan, [], 'planen räckte längre än rundan');
  val.avgjord?.(bord);
  granskaAvrakning(oppenRunda(bord), giv, forsakrade, insatt);
  skicka(bord, { op: 'collect', roundId: roundId(bord) });
  assert.ok(bord.vy.round === null && bord.state.paid, 'rundan syns efter utbetalningen');
  if (val.netto !== undefined) assert.equal(bord.saldo - saldoFore, val.netto, 'rundans netto');
  return bord.state.round ?? assert.fail('läget tappade rundan');
}

// ---- Slumpade rundor ----

export type Slumputfall = { rader: string[]; kommandon: number; satsat: number; tillbaka: number; spar: string };

/**
 * `rundor` slumpade rundor på ett bord. Samma frö ger samma avtryck som i den gamla koden, så ordningen är låst:
 * tolv spel öppnas före bordet, och varje försök med ett nekat kommando drar ett enda ord ur styrningen.
 */
export function korSlumprundor(fro: number, rundor: number, { granska }: { granska: boolean }): Slumputfall {
  const random = seededRandom(`fuzz-blackjack:${fro}`);
  for (let i = 0; i < 12; i++) newGame({ random });
  const styr = styrning(fro);
  const bord = skapaBord(random, { granska });
  const antal = { doubles: 0, splits: 0, dealerBJ: 0, naturals: 0, shuffles: 0, rejects: 0 };
  const spar = createHash('sha256');
  let kommandon = 0;
  let satsat = 0;
  let tillbaka = 0;

  bord.efter = (kommando, { view }, delta) => {
    const r = view.round;
    kommandon++;
    if (delta < 0) satsat -= delta;
    if (delta > 0) tillbaka += delta;
    if (view.shuffled) antal.shuffles++;
    if (kommando.op === 'act' && kommando.action === 'double') antal.doubles++;
    if (kommando.op === 'act' && kommando.action === 'split') antal.splits++;
    // Raden är avtryckets form i facit. Ändras den stämmer inget frö.
    spar.update(JSON.stringify([
      kommando.op, kommando.op === 'act' ? kommando.action : kommando.op === 'insurance' ? kommando.take : null,
      delta, view.shoe?.dealt, view.shuffled,
      r && [r.phase, r.dealer.map(korttext), r.hands.map((h) => [h.box, h.stake, h.cards.map(korttext), h.result, h.sideReturn])],
    ]) + '\n');
  };
  const provaNekat = (): void => {
    const lista = nekadeForsok(bord);
    const { kommando, kod, ...mer } = lista[styr.heltal(lista.length)] ?? assert.fail('inget försök att välja');
    nekas(bord, kommando, kod, mer);
    antal.rejects++;
  };

  for (let n = 0; n < rundor; n++) {
    try {
      if (n > 0 && styr.andel() < 0.5) provaNekat();
      const provade = new Set<string>();
      const runda = spelaRunda(bord, {
        insatser: slumpadeInsatser(styr),
        styr,
        fore(_, fas) {
          if (provade.has(fas) || styr.andel() > 0.35) return;
          provade.add(fas);
          provaNekat();
        },
        avgjord() {
          if (styr.andel() < 0.35) provaNekat();
        },
      });
      if (runda.dealer.length === 2 && summa(runda.dealer) === 21) antal.dealerBJ++;
      if (runda.hands.some(arNaturlig)) antal.naturals++;
    } catch (fel) {
      throw new Error(`frö ${fro}, runda ${n}, kommandon ${JSON.stringify(bord.kommandon)}: ${String(fel)}`, { cause: fel });
    }
  }
  return {
    rader: [
      `rounds=${rundor}`,
      Object.entries(antal).map(([namn, n]) => `${namn}=${n}`).join(' '),
      `RTP ${(satsat ? (tillbaka / satsat) * 100 : 0).toFixed(2)}%`,
    ],
    kommandon, satsat, tillbaka, spar: spar.digest('hex'),
  };
}

function slumpadeInsatser(styr: Styrning): Insats[] {
  const ordning = [0, 1, 2, 3, 4, 5, 6];
  for (let i = ordning.length - 1; i > 0; i--) {
    const j = styr.heltal(i + 1);
    [ordning[i], ordning[j]] = [ordning[j] ?? 0, ordning[i] ?? 0];
  }
  const belopp = [5, 10, 25, 50, 100];
  const insats = (): number => belopp[styr.heltal(belopp.length)] ?? 0;
  const antal = 1 + styr.heltal(3);
  return platser(ordning.slice(0, antal).map((box) => ({
    box, main: insats(), pp: styr.andel() < 0.25 ? insats() : 0, tp: styr.andel() < 0.25 ? insats() : 0,
  })));
}
