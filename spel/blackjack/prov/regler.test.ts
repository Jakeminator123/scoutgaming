// Kärnans regler genom newGame, step och publicView: insatser, täckning, hemliga kort, skobyte, bevis och facit ur den gamla kärnan.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { secureRandom } from '@scout/grund-slump/kalla';
import { chainOf, digest, genesisOf, receiptOf } from '@scout/grund-slump/kvitto';
import type { RandomPort } from '@scout/grund-slump/kvitto';
import { REPLAY_WINDOW, deterministicRandom, streamRng } from '@scout/prov-fixtur/slump';
import { handsumma } from '../kontrakt/hand.ts';
import type { Atgard, Farg, Insats, Kort, Spelvy, Valor } from '../kontrakt/lage.ts';
import { BlackjackCoreError, CONTRACT_VERSION, SHOE_RULES, newGame, publicView, step } from '../karna/regler.ts';
import type { Felkod, Handelse, Kommando, OppenHandelse, Rundlage, Sko, Spelinstallning, Spellage, Tackning, Utfall } from '../karna/regler.ts';
import { openProof, replayShuffle, verifyShoe } from '../karna/skobevis.ts';
import type { Skobevis, Skodrag, Stangningsbevis } from '../karna/skobevis.ts';
import { SHOE_RESERVE_POLICY, roundCardReserve } from '../karna/sko.ts';
import { FACITGRANSER, behaviorObservation, closedProof, isEngine, moneyObservation, openedPayload } from './beteende.ts';
import { capacityShoeFixture } from './full-sko.ts';
import { platser } from './slumprundor.ts';

const EMPTY: Insats = { main: 0, pp: 0, tp: 0 };
const ONE_BOX = platser([{ box: 0, main: 5 }]);
const TWO_BOXES = platser([{ box: 0, main: 10, pp: 5, tp: 5 }, { box: 3, main: 25, tp: 2 }]);
const ALL_BOXES: Insats[] = ONE_BOX.map(() => ({ main: 5, pp: 0, tp: 0 }));
const code = (expected: Felkod) => (error: unknown) => error instanceof BlackjackCoreError && error.code === expected;
const serials = (value: unknown): number[] => JSON.stringify(value).match(/"serial":\d+/g)?.map((s) => Number(s.slice(9))) ?? [];

// Uppgiften om stängningen så som den som skrev den vet den. Den som läser ett sparat bevis måste i stället
// hämta den ur revisionen, från raden om rundan som startade direkt efter.
const closingFor = (proof: Skobevis, bets: readonly Insats[]): Stangningsbevis => ({
  status: 'verified', proofDigest: digest(proof), reason: proof.reason,
  policy: SHOE_RESERVE_POLICY, boxes: bets.filter((b) => b.main > 0).length,
});

// Det koordinatorn har reserverat före kommandot: exakt insatsen per plats före start,
// och exakt försäkringen per plats som tackar ja.
function reservationsFor(state: Spellage, command: Kommando): Tackning['reserved'] {
  const stake: Record<number, number> = {}, insurance: Record<number, number> = {};
  if (command?.op === 'start' && Array.isArray(command.bets)) command.bets.forEach((b: Partial<Insats> | null, box) => {
    const n = (b?.main ?? 0) + (b?.pp ?? 0) + (b?.tp ?? 0);
    if (n > 0) stake[box] = n;
  });
  if (command?.op === 'insurance' && state.round) for (const h of state.round.hands) {
    if (command.takeBoxes ? command.takeBoxes.includes(h.box) : command.take === true) insurance[h.box] = h.stake / 2;
  }
  return { stake, insurance };
}

// Kör kärnan som en koordinator: allt skickas in, plånboken följer effekterna, och anroparens läge får aldrig ändras.
// Kommando och täckning är unknown, eftersom flera prov skickar in sådant som typerna förbjuder.
type Bord = {
  random: RandomPort; config: Spelinstallning; state: Spellage; log: Handelse[]; publicLog: OppenHandelse[]; views: Spelvy[]; wallet: number;
  readonly shoe: Sko; readonly round: Rundlage;
  send(command: unknown, funding?: unknown): Utfall;
  act(action: Atgard): Utfall;
  /** Tackar nej till försäkring, stannar på varje hand och avräknar. */
  complete(): Utfall;
  /** Alla kort som kommandona drog ur en sko, i ordning. */
  commandDraws(shoeId: string): Skodrag[];
};
function table(seed = 'k02', config: Spelinstallning = FACITGRANSER, random: RandomPort = deterministicRandom(seed)): Bord {
  const opened = newGame({ random });
  const t: Bord = {
    random, config, state: opened.state, log: [...opened.events], publicLog: [...opened.publicEvents], views: [opened.view], wallet: 1000,
    get shoe() { return t.state.shoe!; },
    get round() { return t.state.round!; },
    send(command, funding = { available: t.wallet, reserved: reservationsFor(t.state, command as Kommando) }) {
      const before = JSON.stringify(t.state);
      const out = step(t.state, command as Kommando, t.config, { random: t.random, funding: funding as Tackning });
      assert.equal(JSON.stringify(t.state), before, 'input state is not mutated');
      t.state = out.state; t.log.push(...out.events); t.publicLog.push(...out.publicEvents); t.views.push(out.view);
      for (const e of out.effects) t.wallet += e.direction === 'debit' ? -e.amount : e.amount;
      return out;
    },
    act(action) {
      const r = t.round;
      return t.send({ op: 'act', action, roundId: t.state.roundId, turnSeq: t.state.turnSeq, handIndex: r.active, box: r.hands[r.active]!.box });
    },
    complete() {
      if (t.round.phase === 'insurance') t.send({ op: 'insurance', take: false, roundId: t.state.roundId });
      while (t.round.phase === 'decisions') t.act('stand');
      return t.send({ op: 'collect', roundId: t.state.roundId });
    },
    commandDraws(shoeId) {
      return t.log.filter(isEngine).filter((e) => e.payload.shoeId === shoeId).flatMap((e) => e.payload.draws);
    },
  };
  return t;
}

// Byter ut de översta korten i skon. Första kortet i listan ges först.
function stack(t: Bord, cards: readonly [Valor, Farg][]): void {
  const s = structuredClone(t.state);
  s.shoe!.cards.splice(-cards.length, cards.length, ...cards.map(([r, suit]) => ({ r, s: suit })).reverse());
  t.state = s;
}

test('new game commits the shoe before the first draw and exposes only the commitment', () => {
  const t = table();
  assert.equal(t.state.contract, CONTRACT_VERSION);
  assert.equal(t.state.version, 0);
  assert.equal(t.shoe.cards.length, 415, 'one face-down burn');
  const p = t.shoe.proof;
  assert.deepEqual(p.draws.map((d) => d.kind), ['burn']);
  const opened = openedPayload(t.log[0]);
  // Åtagandet täcker bara blandningen, så det är låst före det brända kortet och varje giv.
  assert.equal(p.version, 2);
  assert.equal(opened.policy, SHOE_RESERVE_POLICY);
  assert.equal(opened.commitment, digest({ version: p.version, shoeId: p.shoeId, rules: p.rules, nonce: p.nonce, samples: p.samples, policy: p.policy }));
  assert.equal(t.views[0]!.shoe!.commitment, opened.commitment);
  const text = JSON.stringify([t.views[0], t.publicLog]);
  for (const secret of [p.nonce, '"samples"', '"cards"', '"draws"', '"rng"', p.rng!.receipt]) assert.ok(!text.includes(secret));
  assert.deepEqual(opened.rng, p.rng, 'the private audit event carries the shuffle receipt');
  assert.deepEqual(serials(t.views[0]), [], 'burn card and shoe order are private');
});

test('valid round: stake, decisions, exactly one settlement', () => {
  const t = table();
  const started = t.send({ op: 'start', bets: TWO_BOXES });
  assert.deepEqual(started.effects, [
    { kind: 'stake', direction: 'debit', source: 'reservation', box: 0, amount: 20 },
    { kind: 'stake', direction: 'debit', source: 'reservation', box: 3, amount: 27 },
  ]);
  assert.equal(t.wallet, 953);
  assert.equal(t.state.turnSeq, 1);
  assert.match(t.state.roundId!, /^[0-9a-f-]{36}$/);
  assert.throws(() => t.send({ op: 'start', bets: TWO_BOXES }), code('ROUND_IN_PROGRESS'));
  if (t.round.phase === 'insurance') t.send({ op: 'insurance', take: false, roundId: t.state.roundId });
  while (t.round.phase === 'decisions') t.act('stand');
  assert.throws(() => t.send({ op: 'act', action: 'hit', roundId: t.state.roundId, turnSeq: t.state.turnSeq, handIndex: 0, box: 0 }), code('ILLEGAL_ACTION'));
  const settled = structuredClone(t.round.hands);
  const collected = t.complete();
  assert.deepEqual(collected.effects, settled.map((h, i) => ({ kind: 'payout', direction: 'credit', box: h.box, hand: i, amount: h.result! + h.sideReturn })));
  assert.equal(collected.view.round, null);
  const last = collected.events.at(-1)!;
  assert.ok(isEngine(last));
  assert.equal(last.payload.phase, 'collected');
  assert.throws(() => t.send({ op: 'collect', roundId: t.state.roundId }), code('NO_ACTIVE_ROUND'), 'no second settlement');
  assert.equal(t.log.filter((e) => e.type === 'engine.collect').length, 1);
});

test('new main and side stakes require whole chips while a natural still returns half chips', () => {
  const t = table('whole-chip-stakes');
  const before = JSON.stringify(t.state);
  for (const field of ['main', 'pp', 'tp']) for (const value of [5.01, 5.10, 5.5]) {
    const bets = [{ ...ONE_BOX[0], [field]: value }, ...ONE_BOX.slice(1)];
    assert.throws(() => t.send({ op: 'start', bets }), code('INVALID_STAKE'));
    assert.equal(JSON.stringify(t.state), before);
    assert.equal(t.wallet, 1000);
  }
  stack(t, [['A', '♠'], ['9', '♦'], ['K', '♥'], ['8', '♣']]);
  t.send({ op: 'start', bets: ONE_BOX });
  assert.equal(t.wallet, 995);
  assert.equal(t.round.phase, 'settled');
  assert.equal(t.complete().effects.find((effect) => effect.kind === 'payout')!.amount, 12.5);
  assert.equal(t.wallet, 1007.5);
});

test('invalid commands are rejected with typed errors and leave state untouched', () => {
  const t = table();
  const bad = (bets: unknown) => () => { t.send({ op: 'start', bets }); };
  assert.throws(bad(ONE_BOX.slice(1)), code('INVALID_BETS'));
  assert.throws(bad(Array.from({ length: 7 }, () => ({ ...EMPTY }))), code('INVALID_BETS'));
  assert.throws(bad([{ main: -5, pp: 0, tp: 0 }, ...ONE_BOX.slice(1)]), code('INVALID_BETS'));
  assert.throws(bad([{ main: 5, pp: -1, tp: 0 }, ...ONE_BOX.slice(1)]), code('INVALID_STAKE'));
  assert.throws(bad(ONE_BOX.map((b) => ({ ...b, main: b.main ? 2001 : 0 }))), code('INVALID_STAKE'));
  assert.throws(bad([{ main: 5.001, pp: 0, tp: 0 }, ...ONE_BOX.slice(1)]), code('INVALID_STAKE'));
  assert.throws(bad([{ main: 4, pp: 0, tp: 0 }, ...ONE_BOX.slice(1)]), code('INVALID_STAKE'));
  assert.throws(bad([{ main: 5, pp: 0, tp: 0 }, { main: 0, pp: 5, tp: 0 }, ...ONE_BOX.slice(2)]), code('INVALID_STAKE'));
  assert.throws(() => t.send({ op: 'teleport' }), code('UNKNOWN_COMMAND'));
  assert.throws(() => t.send({ op: 'act', action: 'hit' }), code('NO_ACTIVE_ROUND'));
  for (const fel of [{ contract: 'other' }, { version: 1.5 }, { version: '1' }]) {
    assert.throws(() => step({ ...t.state, ...fel } as unknown as Spellage, { op: 'start', bets: ONE_BOX }, FACITGRANSER,
      { random: t.random, funding: { available: 1000, reserved: { stake: { 0: 5 }, insurance: {} } } }), code('INVALID_STATE'), JSON.stringify(fel));
  }
  // Bordets frysta inställning sätter gränserna, inte kommandot.
  t.config = { limits: { min: 10, max: 100, sideMax: 20 } };
  assert.throws(bad(ONE_BOX), code('INVALID_STAKE'));
  assert.throws(bad([{ main: 10, pp: 21, tp: 0 }, ...ONE_BOX.slice(1)]), code('INVALID_STAKE'));
  // Lagda kort: spelaren 6 + 5 och dealerns öppna 9, så ingen försäkring erbjuds och valen nås alltid.
  stack(t, [['6', '♠'], ['9', '♦'], ['5', '♥'], ['7', '♣']]);
  t.send({ op: 'start', bets: [{ main: 100, pp: 20, tp: 0 }, ...ONE_BOX.slice(1)] });
  assert.equal(t.state.version, 1);
  assert.equal(t.round.phase, 'decisions');
  assert.throws(() => t.send({ op: 'collect', roundId: 'another-round' }), code('STALE_COMMAND'));
  assert.throws(() => t.send({ op: 'insurance', take: true, roundId: t.state.roundId }), code('INSURANCE_UNAVAILABLE'));
  const r = t.round, base = { op: 'act', action: 'stand', roundId: t.state.roundId, turnSeq: t.state.turnSeq, handIndex: r.active, box: r.hands[r.active]!.box };
  assert.throws(() => t.send({ ...base, turnSeq: base.turnSeq - 1 }), code('STALE_COMMAND'), 'late command for an earlier turn');
  assert.throws(() => t.send({ ...base, box: base.box + 1 }), code('STALE_COMMAND'));
  assert.throws(() => t.send({ ...base, handIndex: base.handIndex + 1 }), code('STALE_COMMAND'));
  assert.throws(() => t.send({ ...base, action: 'surrender' }), code('ILLEGAL_ACTION'));
  assert.throws(() => t.send({ op: 'collect', roundId: t.state.roundId }), code('ROUND_NOT_SETTLED'));
  assert.equal(t.state.version, 1, 'rejected commands leave state untouched');
  // Dealerns öppna ess: försäkring för en plats utan hand nekas.
  const i = table('invalid-insurance');
  stack(i, [['8', '♠'], ['A', '♦'], ['8', '♥'], ['K', '♣']]);
  i.send({ op: 'start', bets: ONE_BOX });
  assert.equal(i.round.phase, 'insurance');
  assert.throws(() => i.send({ op: 'insurance', takeBoxes: [4], roundId: i.state.roundId }), code('INSURANCE_UNAVAILABLE'));
  assert.throws(() => i.send({ op: 'act', action: 'stand', roundId: i.state.roundId, turnSeq: i.state.turnSeq, handIndex: 0, box: 0 }), code('ILLEGAL_ACTION'));
});

test('funding: reserved amounts are consumed from reservations, new debits are checked against available', () => {
  // Saldo 100 med 100 reserverat ger 0 tillgängligt. En start som är helt reserverad måste ändå gå igenom.
  const funded = (stake: Record<number, unknown>, available: unknown = 0, insurance: Record<number, number> = {}) => ({ available, reserved: { stake, insurance } });
  const t = table();
  for (const ingen of [null, 1000]) assert.throws(() => t.send({ op: 'start', bets: TWO_BOXES }, ingen), code('FUNDING_REQUIRED'));
  assert.throws(() => t.send({ op: 'start', bets: TWO_BOXES }, { available: 1000 }), code('RESERVATION_REQUIRED'), 'available never funds a stake');
  assert.throws(() => t.send({ op: 'start', bets: TWO_BOXES }, funded({ 0: 20, 3: 26.99 }, 1000)), code('RESERVATION_INSUFFICIENT'), 'reservation smaller than stake');
  assert.throws(() => t.send({ op: 'start', bets: TWO_BOXES }, funded({ 0: 20 }, 1000)), code('RESERVATION_INSUFFICIENT'), 'missing reservation for a staked box');
  // NaN < 27 är falskt, så utan ett eget nej skulle en trasig reservation täcka vilken insats som helst.
  for (const trasig of ['27', Number.NaN, Number.POSITIVE_INFINITY, -1]) {
    assert.throws(() => t.send({ op: 'start', bets: TWO_BOXES }, funded({ 0: 20, 3: trasig }, 1000)), code('INVALID_INPUT'), String(trasig));
  }
  assert.equal(t.state.version, 0);
  const started = t.send({ op: 'start', bets: TWO_BOXES }, funded({ 0: 20, 3: 27 }, 0));
  assert.ok(started.effects.every((e) => e.direction === 'debit' && e.source === 'reservation'));
  assert.ok(!('balance' in t.state) && !('wallet' in t.state) && !('funding' in t.state));

  // Försäkring: tas ur försäkringens reservation, med 0 tillgängligt.
  const ins = table('funding-insurance');
  stack(ins, [['8', '♠'], ['A', '♦'], ['8', '♥'], ['K', '♣']]);
  ins.send({ op: 'start', bets: ONE_BOX }, funded({ 0: 5 }));
  const take = { op: 'insurance', takeBoxes: [0], roundId: ins.state.roundId };
  assert.throws(() => ins.send(take, { available: 1000, reserved: { stake: { 0: 5 } } }), code('RESERVATION_REQUIRED'), 'available never funds insurance');
  assert.throws(() => ins.send(take, funded({ 0: 5 }, 1000)), code('RESERVATION_INSUFFICIENT'), 'a stake reservation never funds insurance');
  assert.throws(() => ins.send(take, funded({}, 1000, { 0: 2.49 })), code('RESERVATION_INSUFFICIENT'));
  assert.deepEqual(ins.send(take, funded({}, 0, { 0: 2.5 })).effects, [{ kind: 'insurance', direction: 'debit', source: 'reservation', box: 0, hand: 0, amount: 2.5 }]);
  // Att tacka nej kräver ingen täckning alls.
  const dec = table('funding-insurance');
  stack(dec, [['8', '♠'], ['A', '♦'], ['8', '♥'], ['K', '♣']]);
  dec.send({ op: 'start', bets: ONE_BOX }, funded({ 0: 5 }));
  assert.deepEqual(dec.send({ op: 'insurance', takeBoxes: [], roundId: dec.state.roundId }, null).effects, []);

  // Dubbling: en ny debitering mot det tillgängliga, aldrig mot en reservation.
  const d = table('funding-double');
  stack(d, [['6', '♠'], ['9', '♦'], ['5', '♥'], ['7', '♣']]);
  d.send({ op: 'start', bets: ONE_BOX }, funded({ 0: 5 }));
  assert.equal(d.round.phase, 'decisions');
  const dbl = { op: 'act', action: 'double', roundId: d.state.roundId, turnSeq: d.state.turnSeq, handIndex: 0, box: 0 };
  assert.throws(() => d.send(dbl, null), code('FUNDING_REQUIRED'));
  assert.throws(() => d.send(dbl, { reserved: { stake: { 0: 5 } } }), code('AVAILABLE_REQUIRED'), 'a reservation never funds a double');
  assert.throws(() => d.send(dbl, funded({ 0: 1000 }, 4.99)), code('INSUFFICIENT_BALANCE'));
  for (const trasigt of ['1000', Number.NaN, Number.POSITIVE_INFINITY, null]) {
    assert.throws(() => d.send(dbl, funded({}, trasigt)), code('AVAILABLE_REQUIRED'), String(trasigt));
  }
  assert.deepEqual(d.send(dbl, funded({}, 5)).effects, [{ kind: 'double', direction: 'debit', source: 'available', box: 0, hand: 0, amount: 5 }]);

  // Delning: samma regel som för dubbling.
  const sp = table('funding-split');
  stack(sp, [['8', '♠'], ['6', '♦'], ['8', '♥'], ['10', '♣'], ['3', '♦'], ['2', '♣']]);
  sp.send({ op: 'start', bets: ONE_BOX }, funded({ 0: 5 }));
  const split = { op: 'act', action: 'split', roundId: sp.state.roundId, turnSeq: sp.state.turnSeq, handIndex: 0, box: 0 };
  assert.throws(() => sp.send(split, funded({ 0: 5 }, 4.99)), code('INSUFFICIENT_BALANCE'));
  assert.deepEqual(sp.send(split, funded({}, 5)).effects, [{ kind: 'split', direction: 'debit', source: 'available', box: 0, hand: 0, amount: 5 }]);

  // Att stanna kostar inget och kräver ingen täckning.
  const st = table('funding-stand');
  stack(st, [['6', '♠'], ['9', '♦'], ['5', '♥'], ['7', '♣']]);
  st.send({ op: 'start', bets: ONE_BOX }, funded({ 0: 5 }));
  assert.deepEqual(st.send({ op: 'act', action: 'stand', roundId: st.state.roundId, turnSeq: st.state.turnSeq, handIndex: 0, box: 0 }, null).effects, []);
});

test('hidden hole card and future cards never reach the public view or public events', () => {
  const t = table('hidden');
  for (let round = 0; round < 40; round++) {
    t.send({ op: 'start', bets: TWO_BOXES });
    while (t.round.phase === 'insurance' || t.round.phase === 'decisions') {
      const hole = t.round.holeCard!, view = t.views.at(-1)!;
      const privateSerials = new Set([hole.serial, ...t.shoe.cards.map((c) => c.serial), t.shoe.proof.draws[0]!.card.serial]);
      assert.ok(serials(view).every((s) => !privateSerials.has(s)), 'no hole, burn or future card in view');
      assert.ok(!JSON.stringify(view).includes('holeCard'));
      assert.equal(view.round!.holeDraw, hole.shoeDraw, 'only the draw position of the hole card is public');
      assert.ok(serials(t.publicLog.at(-1)).every((s) => !privateSerials.has(s)), 'engine draws are hidden until settlement');
      if (t.round.phase === 'insurance') t.send({ op: 'insurance', take: round % 2 === 0, roundId: t.state.roundId });
      else t.act(handsumma(t.round.hands[t.round.active]!.cards).total < 13 ? 'hit' : 'stand');
    }
    // När rundan är avgjord hör det dolda kortet till dealerns hand.
    assert.ok(serials(t.round.dealer).includes(t.round.holeCard!.serial!));
    t.send({ op: 'collect', roundId: t.state.roundId });
  }
  const privateEngine = t.log.filter(isEngine).find((e) => e.type === 'engine.start' && e.payload.phase !== 'settled')!;
  assert.ok(privateEngine.payload.draws.every((d) => typeof d.card === 'object'), 'audit events keep the private draws');
});

test('shoe transition: no mid-round shuffle, closed proof only after cut, new commitment before new draws', () => {
  const t = table('transition');
  const first = t.shoe.id, { nonce } = t.shoe.proof;
  let rounds = 0;
  while (!t.shoe.cutReached) {
    t.send({ op: 'start', bets: ONE_BOX });
    assert.equal(t.shoe.id, first, 'same shoe for every round before the cut, including the round that crosses it');
    assert.ok(!JSON.stringify(t.log).includes(nonce) && !t.log.some((e) => e.type === 'shoe.closed'), 'no early reveal');
    t.complete(); rounds++;
    assert.equal(t.shoe.cards.length + t.shoe.dealt, SHOE_RULES.total, 'card conservation');
  }
  assert.ok(rounds > 10 && t.shoe.dealt >= SHOE_RULES.cutAfter);
  assert.ok(!JSON.stringify([t.views, t.publicLog]).includes(nonce), 'nonce private until close');
  const out = t.send({ op: 'start', bets: ONE_BOX });
  assert.deepEqual(out.events.map((e) => e.type), ['shoe.closed', 'shoe.opened', 'engine.start']);
  assert.equal(out.view.shuffled, true);
  const closed = closedProof(out.events[0]), opened = openedPayload(out.events[1]), engine = out.events[2]!;
  assert.ok(isEngine(engine));
  assert.equal(out.events[0]!.payload.shoeId, first);
  assert.equal(closed.nonce, nonce);
  assert.notEqual(opened.shoeId, first);
  assert.equal(engine.payload.shoeId, opened.shoeId);
  assert.ok(engine.payload.draws.every((d) => d.position > 1), 'new burn is not a command draw');
  assert.equal(t.shoe.cards.length + t.shoe.dealt, SHOE_RULES.total);
  assert.ok(t.shoe.dealt < 20);
  assert.equal(closed.reason, 'cut-card');
  assert.deepEqual(Object.keys(closed), ['version', 'shoeId', 'rules', 'nonce', 'samples', 'draws', 'policy', 'commitment', 'rng', 'closed', 'reason', 'remaining']);
  assert.equal(JSON.stringify(closed.rules), '{"decks":8,"cutAfter":312,"total":416,"burn":1}');
  const proof = { ...closed, commandDraws: t.commandDraws(first) }, { commitment } = openedPayload(t.log[0]);
  assert.equal(verifyShoe(proof, commitment).status, 'incomplete');
  assert.equal(verifyShoe(proof, commitment, closingFor(proof, ONE_BOX)).status, 'verified');
});

test('tampered nonce, draw, remaining shoe or action log fail verification', () => {
  const t = table('tamper');
  while (!t.shoe.cutReached) { t.send({ op: 'start', bets: ONE_BOX }); t.complete(); }
  const { commitment } = openedPayload(t.log[0]), shoeId = t.shoe.id;
  const closed = closedProof(t.send({ op: 'start', bets: ONE_BOX }).events[0]);
  const proof = { ...closed, commandDraws: t.commandDraws(shoeId) };
  const closing = closingFor(proof, ONE_BOX);
  assert.equal(verifyShoe(proof, commitment, closing).status, 'verified');
  const failed = (mutate: (p: Required<Skobevis>) => void, check: string): void => {
    const copy = structuredClone(proof) as Required<Skobevis>; mutate(copy);
    const result = verifyShoe(copy, commitment, closing);
    assert.equal(result.status, 'failed');
    assert.equal(result.checks.find((c) => c.name === check)?.pass, false, check);
  };
  failed((p) => { p.nonce = p.nonce.slice(0, -1) + (p.nonce.endsWith('0') ? '1' : '0'); }, 'Opening commitment');
  failed((p) => { p.samples[0] = (p.samples[0]! + 1) % 0x100000000; }, 'Opening commitment');
  failed((p) => { [p.draws[5]!.card, p.draws[6]!.card] = [p.draws[6]!.card, p.draws[5]!.card]; }, 'Contiguous draws match RNG order');
  failed((p) => { [p.remaining[0], p.remaining[1]] = [p.remaining[1]!, p.remaining[0]!]; }, 'Unused cards match remaining shoe');
  failed((p) => { p.remaining.pop(); }, 'Complete accounting');
  failed((p) => { p.commandDraws.pop(); }, 'Action log matches every dealt card');
  failed((p) => { p.rules = { cutAfter: 312, decks: 8, total: 416, burn: 1 }; }, 'Eight decks / 416 cards / one burn / cut at 312');
  assert.equal(verifyShoe(proof, 'f'.repeat(64)).status, 'failed', 'a different stored commitment is rejected');
});

test('same explicit inputs reproduce outcome and public events; other randomness varies', () => {
  const run = (seed: string): Bord => {
    const t = table(seed);
    for (let i = 0; i < 8; i++) { t.send({ op: 'start', bets: TWO_BOXES }); t.complete(); }
    return t;
  };
  const a = run('seed-a'), b = run('seed-a'), c = run('seed-b');
  assert.deepEqual(b.state, a.state);
  assert.deepEqual(b.log, a.log);
  assert.deepEqual(b.publicLog, a.publicLog);
  assert.deepEqual(b.views, a.views);
  assert.equal(b.wallet, a.wallet);
  assert.notEqual(c.shoe.proof.commitment, a.shoe.proof.commitment);
  assert.notDeepEqual(c.shoe.cards, a.shoe.cards);
  assert.notDeepEqual(c.publicLog, a.publicLog);
});

test('randomness, ids and nonce come only from explicit inputs; production adapter uses crypto', (t) => {
  assert.throws(() => newGame({} as never), code('INPUTS_REQUIRED'));
  assert.throws(() => newGame(undefined as never), code('INPUTS_REQUIRED'));
  for (const del of ['rng', 'nonce', 'uuid']) {
    assert.throws(() => newGame({ random: { ...deterministicRandom('x'), [del]: undefined } }), code('INPUTS_REQUIRED'), del);
  }
  const g = table();
  assert.throws(() => step(g.state, { op: 'start', bets: ONE_BOX }, FACITGRANSER, { funding: { available: 1000, reserved: { stake: { 0: 5 } } } } as never), code('INPUTS_REQUIRED'));
  // En generator som inte är grund/slump, eller vars dragning saknar ett kvitto som går att räkna om, nekas.
  const withRng = (rng: unknown): { random: RandomPort } => ({ random: { ...deterministicRandom('x'), rng: rng as RandomPort['rng'] } });
  const shuffle = (items: readonly unknown[]): unknown[] => [...items];
  assert.throws(() => newGame(withRng(() => ({ mode: 'secure', shuffle }))), code('INVALID_INPUT'));
  assert.throws(() => newGame(withRng(() => ({ mode: 'other', shuffle }))), code('INVALID_INPUT'));
  const stuck = streamRng(() => Array.from({ length: REPLAY_WINDOW }, () => 0xFFFFFFFF), () => {});
  assert.throws(() => newGame(withRng(stuck)), code('INVALID_INPUT'), 'a stuck source cannot loop forever');
  // En lista med ett riktigt värde ser hel ut när den görs om till text.
  for (const nonce of ['short', 'A'.repeat(64), ['a'.repeat(64)]]) {
    assert.throws(() => newGame({ random: { ...deterministicRandom('x'), nonce: () => nonce as string } }), code('INVALID_INPUT'), `nonce ${nonce}`);
  }
  const helt = deterministicRandom('x').uuid();
  for (const id of ['short', helt.toUpperCase(), `${helt}0`, helt.replaceAll('-', ''), [helt]]) {
    assert.throws(() => newGame({ random: { ...deterministicRandom('x'), uuid: () => id as string } }), code('INVALID_INPUT'), `uuid ${id}`);
  }
  // Kärnan läser aldrig omgivningens klocka eller slump.
  for (const [object, name] of [[Math, 'random'], [Date, 'now'], [globalThis.crypto, 'getRandomValues'], [globalThis.crypto, 'randomUUID'], [globalThis, 'setTimeout'], [globalThis, 'fetch']] as unknown as [Record<string, () => unknown>, string][]) {
    t.mock.method(object, name, () => { throw Error(`ambient ${name} used`); });
  }
  const pure = table('ambient');
  for (let i = 0; i < 3; i++) { pure.send({ op: 'start', bets: TWO_BOXES }); pure.complete(); }
  t.mock.restoreAll();
  // Porten i drift ger giltiga skor, och två portar ger aldrig samma sko.
  const one = newGame({ random: secureRandom() }), two = newGame({ random: secureRandom() });
  assert.notEqual(one.state.shoe!.proof.commitment, two.state.shoe!.proof.commitment);
  assert.equal(one.state.shoe!.cards.length, 415);
});

test('split, double and insurance consume the exact stake and settle once', () => {
  const t = table('stacked');
  stack(t, [['8', '♠'], ['6', '♦'], ['8', '♥'], ['10', '♣'], ['3', '♦'], ['2', '♣'], ['9', '♦'], ['K', '♥'], ['5', '♠']]);
  t.send({ op: 'start', bets: ONE_BOX });
  assert.equal(t.wallet, 995);
  assert.deepEqual(t.act('split').effects, [{ kind: 'split', direction: 'debit', source: 'available', box: 0, hand: 0, amount: 5 }]);
  assert.equal(t.shoe.dealt, 7); assert.equal(t.wallet, 990); assert.equal(t.round.hands.length, 2);
  t.act('hit'); t.act('stand');
  assert.deepEqual(t.act('double').effects, [{ kind: 'double', direction: 'debit', source: 'available', box: 0, hand: 0, amount: 5 }]);
  assert.equal(t.shoe.dealt, 10); assert.equal(t.wallet, 985); assert.equal(t.round.phase, 'settled');
  t.send({ op: 'collect', roundId: t.state.roundId });
  assert.equal(t.round.boxes[0]!.sideReturn, t.round.hands[0]!.sideReturn);

  const i = table('insurance');
  stack(i, [['8', '♠'], ['A', '♦'], ['8', '♥'], ['K', '♣']]);
  const started = i.send({ op: 'start', bets: ONE_BOX });
  assert.equal(started.view.round!.dealer.length, 1);
  assert.deepEqual(i.send({ op: 'insurance', takeBoxes: [0], roundId: i.state.roundId }).effects, [{ kind: 'insurance', direction: 'debit', source: 'reservation', box: 0, hand: 0, amount: 2.5 }]);
  assert.equal(i.wallet, 992.5); assert.equal(i.round.dealer.length, 2);
  i.send({ op: 'collect', roundId: i.state.roundId });
  assert.equal(i.wallet, 1000);
});

test('mid-round shoe exhaustion fails without a quiet replacement', () => {
  const t = table();
  stack(t, [['5', '♠'], ['6', '♦'], ['6', '♥'], ['10', '♣']]);
  t.send({ op: 'start', bets: ONE_BOX });
  const s = structuredClone(t.state); s.shoe!.cards = []; t.state = s;
  assert.throws(() => t.act('hit'), code('SHOE_EXHAUSTED'));
  assert.equal(publicView(t.state).shoe!.remaining, 0);
});

test('public eight-deck reserve bounds all supported box counts', () => {
  assert.deepEqual(Array.from({ length: 7 }, (_, i) => roundCardReserve(i + 1)), [80, 114, 141, 164, 184, 202, 219]);
  for (const invalid of [0, 8, -1, 1.5, Number.NaN, '7', null]) assert.throws(() => roundCardReserve(invalid as number), RangeError);
  // Räknat på ett eget sätt: ett kort till spräcker alltid den öppna poängbudgeten
  // (fyra händer med högst 30 per plats, och dealern med högst 26).
  const inventory = [...Array.from({ length: 9 }, (_, i) => Array.from({ length: 32 }, () => i + 1)).flat(), ...Array.from({ length: 128 }, () => 10)];
  const sum = (n: number): number => inventory.slice(0, n).reduce((a, b) => a + b, 0);
  for (let boxes = 1; boxes <= 7; boxes++) {
    const n = roundCardReserve(boxes), budget = boxes * 120 + 26;
    assert.ok(sum(n) <= budget);
    assert.ok(sum(n + 1) > budget);
  }
});

/** Förbrukar kort som om de var givna, tills så här många är kvar. */
function consumed(t: Bord, remaining: number): void {
  while (t.shoe.cards.length > remaining) {
    const shoe = t.shoe, card = shoe.cards.pop()!;
    shoe.proof.draws.push({ position: ++shoe.dealt, kind: 'deal', card });
    shoe.cutReached = shoe.dealt >= SHOE_RULES.cutAfter;
  }
}

test('reserve uses funded boxes and public count: exact minimum survives, one below closes; no hidden-order lookahead', () => {
  for (const boxes of [2, 3, 4, 5, 6, 7]) for (const deficit of [0, 1]) for (const seed of ['reserve-a', 'reserve-b']) {
    const t = table(seed), minimum = roundCardReserve(boxes), { id } = t.shoe;
    consumed(t, minimum - deficit);
    const bets = ONE_BOX.map((b, i) => ({ ...b, main: i < boxes ? 5 : 0 }));
    const out = t.send({ op: 'start', bets });
    assert.equal(out.view.shuffled, Boolean(deficit));
    assert.equal(t.shoe.id === id, !deficit);
    if (deficit) {
      const p = closedProof(out.events[0]);
      assert.equal(p.reason, 'round-reserve');
      assert.deepEqual(p.reserve, { policy: SHOE_RESERVE_POLICY, boxes, minimum });
      const proof = { ...p, commandDraws: p.draws.slice(1) };
      assert.equal(verifyShoe(proof, proof.commitment, closingFor(proof, bets)).status, 'verified');
    }
  }
});

test('full legal shoe: 77 completed rounds then seven funded boxes replace the 107-card reserve before dealing', () => {
  const t = table('capacity', FACITGRANSER, capacityShoeFixture().random()), first = t.shoe.id;
  for (let i = 0; i < 77; i++) { t.send({ op: 'start', bets: ONE_BOX }); t.complete(); }
  assert.equal(t.shoe.dealt, 309); assert.equal(t.shoe.cards.length, 107);
  assert.equal(t.shoe.cutReached, false); assert.equal(t.shoe.id, first);
  const start = t.send({ op: 'start', bets: ALL_BOXES });
  const proof = { ...closedProof(start.events[0]), commandDraws: t.commandDraws(first) };
  assert.equal(proof.reason, 'round-reserve'); assert.equal(proof.reserve!.minimum, 219);
  assert.equal(verifyShoe(proof, openedPayload(t.log[0]).commitment, closingFor(proof, ALL_BOXES)).status, 'verified');
  assert.deepEqual(start.events.map((e) => e.type), ['shoe.closed', 'shoe.opened', 'engine.start']);
  const { id } = t.shoe; t.complete();
  assert.equal(t.shoe.id, id); assert.equal(t.state.paid, true);
  assert.equal(t.shoe.cards.length + t.shoe.dealt, 416);
});

test('insufficient reservation cannot replace a low-reserve shoe or consume randomness', () => {
  const t = table('fund-before-reserve'); consumed(t, 218);
  const before = structuredClone(t.state);
  t.random = { rng() { throw Error('must not shuffle'); }, nonce() { throw Error('must not open'); }, uuid() { throw Error('must not allocate'); } };
  assert.throws(() => t.send({ op: 'start', bets: ALL_BOXES }, { available: 1000, reserved: { stake: {}, insurance: {} } }), code('RESERVATION_INSUFFICIENT'));
  assert.deepEqual(t.state, before);
});

test('v1 open shoes adopt reserve closure without rewriting commitments; policy, reason and accounting are verified', () => {
  for (const version of [1, 2]) {
    const t = table('legacy-reserve');
    if (version === 1) {
      const p = t.shoe.proof;
      t.shoe.proof = { ...openProof(p.shoeId, p.rules, p.samples, p.nonce), draws: p.draws };
    }
    consumed(t, 107);
    const { commitment } = t.shoe.proof;
    const p = closedProof(t.send({ op: 'start', bets: ALL_BOXES }).events[0]);
    const proof = { ...p, commandDraws: p.draws.slice(1) };
    assert.equal(proof.version, version); assert.equal(proof.commitment, commitment);
    const closing = closingFor(proof, ALL_BOXES);
    assert.equal(verifyShoe(proof, commitment).status, 'incomplete');
    assert.equal(verifyShoe(proof, commitment, closing).status, 'verified');
    const changes: ((x: Required<Skobevis>) => void)[] = [
      (x) => { x.reserve.minimum++; }, (x) => { x.reserve.boxes--; }, (x) => { x.reserve.policy = 'unknown'; },
      (x) => { x.reserve.boxes = 6; x.reserve.minimum = 202; },
      (x) => { x.reason = 'cut-card'; }, (x) => { x.remaining.pop(); }, (x) => { x.commandDraws.pop(); }, (x) => { x.policy = 'unknown'; },
    ];
    for (const change of changes) {
      const bad = structuredClone(proof) as Required<Skobevis>; change(bad);
      assert.equal(verifyShoe(bad, commitment, closing).status, 'failed');
    }
  }
});

// Facit kommer ur de gamla källfilerna som fixturen räknar upp (sourceBlobs), inte ur koden som provas.
// Bara det beteende som beteende.ts väljer ut binder dagens kod. Avtrycket trace är bara ursprungets kvitto.
type Regression = { seed: string; nonce: string; rounds: number; proofs: { commitment: string; digest: string; draws: number }[] };
type Skoreservfacit = {
  rounds: number; steps: number; net: number; actions: Atgard[]; insuranceOffers: number; behaviorTrace: string; moneyTrace: string;
  proofs: { draws: number; samplesDigest: string; cardsDigest: string }[];
};
const lasFacit = (fil: string): unknown => JSON.parse(readFileSync(new URL(fil, import.meta.url), 'utf8'));
const migration = lasFacit('./regression.json') as Regression;
const policyVector = lasFacit('./skoreserv.json') as Skoreservfacit;

test('historical v1 commitments and closed-proof bytes remain exactly verifiable', () => {
  const random = deterministicRandom(migration.seed), proofs: Regression['proofs'] = [];
  for (const [i, expected] of migration.proofs.entries()) {
    const samples: number[] = [];
    for (let n = 416; n > 1; n--) {
      const max = Math.floor(0xFFFFFFFF / n) * n;
      let sample: number;
      do { sample = random.uint32(); samples.push(sample); } while (sample >= max);
    }
    const opened = openProof(`00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, SHOE_RULES, samples, migration.nonce);
    const order = replayShuffle(samples), count = expected.draws;
    opened.draws = order.slice(0, count).map((card, index) => ({ position: index + 1, kind: index ? 'deal' : 'burn', card }));
    const proof: Skobevis = { ...opened, closed: true, reason: 'cut-card', remaining: order.slice(count), commandDraws: opened.draws.slice(1) };
    assert.equal(verifyShoe(proof, expected.commitment).status, 'verified');
    proofs.push({ commitment: proof.commitment, digest: digest(proof), draws: proof.draws.length });
    assert.notEqual(digest(Object.fromEntries(Object.entries(proof).reverse())), expected.digest);
  }
  assert.deepEqual(proofs, migration.proofs);
});

type Post = Utfall & { command: Kommando };
type Stangd = { proof: Skobevis; commitment: string; closing: Stangningsbevis };
type Korning = { records: Post[]; proofs: Stangd[] };

function migrationRun(decorate: (out: Utfall) => void = () => {}): Korning {
  const samples = deterministicRandom(migration.seed);
  let shuffling = true, shoes = 0, roundIds = 0;
  const random: RandomPort = {
    ...samples,
    nonce: () => migration.nonce,
    uuid: () => {
      if (!shuffling) return `10000000-0000-4000-8000-${String(++roundIds).padStart(12, '0')}`;
      shuffling = false;
      return `00000000-0000-4000-8000-${String(++shoes).padStart(12, '0')}`;
    },
  };
  const opened = newGame({ random });
  let { state } = opened, rounds = 0, offers = 0;
  const log = [...opened.events], proofs: Stangd[] = [], records: Post[] = [];
  const send = (command: Kommando): void => {
    shuffling = command.op === 'start' && (state.shoe!.cutReached || state.shoe!.cards.length < roundCardReserve(2));
    const out = step(state, command, FACITGRANSER, { random, funding: { available: 1e9, reserved: reservationsFor(state, command) } });
    decorate(out);
    ({ state } = out); log.push(...out.events); records.push({ ...out, command });
    for (const event of out.events.filter((e) => e.type === 'shoe.closed')) {
      const p = closedProof(event);
      const commandDraws = log.filter(isEngine).filter((e) => e.payload.shoeId === p.shoeId).flatMap((e) => e.payload.draws);
      const proof = { ...p, commandDraws };
      const { commitment } = openedPayload(log.find((e) => e.type === 'shoe.opened' && e.payload.shoeId === p.shoeId));
      assert.ok(command.op === 'start');
      proofs.push({ proof, commitment, closing: closingFor(proof, command.bets) });
    }
  };
  while (proofs.length < 2) {
    send({ op: 'start', bets: TWO_BOXES });
    const roundId = state.roundId!;
    for (let guard = 0; state.round!.phase !== 'settled' && guard < 30; guard++) {
      const r = state.round!;
      if (r.phase === 'insurance') {
        send({ op: 'insurance', takeBoxes: offers++ % 2 ? [] : [0, 3], roundId });
        continue;
      }
      const h = r.hands[r.active]!, legal = publicView(state).round!.legalActions, { total } = handsumma(h.cards);
      const action = legal.includes('split') ? 'split' : legal.includes('double') && total >= 9 && total <= 11 ? 'double' : total < 17 ? 'hit' : 'stand';
      send({ op: 'act', action, roundId, turnSeq: state.turnSeq, handIndex: r.active, box: h.box });
    }
    send({ op: 'collect', roundId }); rounds++;
    assert.ok(rounds <= migration.rounds, 'the second cut card must be reached');
  }
  return { records, proofs };
}

const moneyDelta = (record: Pick<Utfall, 'effects'>): number => record.effects.reduce((sum, e) => sum + (e.direction === 'debit' ? -e.amount : e.amount), 0);
const traceOf = (records: readonly Post[], observe: (record: Post) => unknown): string => {
  const hash = createHash('sha256');
  for (const record of records) hash.update(JSON.stringify(observe(record)) + '\n');
  return hash.digest('hex');
};
function assertMigration({ records, proofs }: Korning): void {
  assert.equal(traceOf(records, behaviorObservation), policyVector.behaviorTrace, 'migration behavior: cards, decisions and outcomes');
  assert.equal(traceOf(records, moneyObservation), policyVector.moneyTrace, 'migration money: amount, direction, recipient and funding source');
  assert.deepEqual({
    rounds: records.filter((r) => r.command.op === 'collect').length,
    steps: records.length, net: records.reduce((sum, r) => sum + moneyDelta(r), 0),
    actions: [...new Set(records.flatMap(({ command }) => command.op === 'act' ? [command.action] : []))].sort(),
    insuranceOffers: records.filter((r) => r.command.op === 'insurance').length,
  }, { rounds: policyVector.rounds, steps: policyVector.steps, net: policyVector.net, actions: policyVector.actions, insuranceOffers: policyVector.insuranceOffers });
  // Bevis av version 2 binder regeln för skobytet. Version 1, byte för byte, provas ovan.
  for (const { proof, commitment, closing } of proofs) assert.equal(verifyShoe(proof, commitment, closing).status, 'verified', 'migration proof verifies against its opening commitment and funded closing context');
  assert.deepEqual(proofs.map(({ proof }) => ({ draws: proof.draws.length, samplesDigest: digest(proof.samples), cardsDigest: digest([...proof.draws.map((d) => d.card), ...proof.remaining!]) })), policyVector.proofs, 'policy preserves reference RNG transcript and physical cards');
}

test('independent reserve-policy vectors preserve cards, outcomes and money across two shoes', async (t) => {
  const baseline = migrationRun();
  assertMigration(baseline);

  await t.test('round field order and private diagnostics can change without changing behavior', () => {
    const reversed = (value: object): Record<string, unknown> => Object.fromEntries(Object.entries(value).reverse());
    const decorated = migrationRun((out) => {
      // Det här går också in i nästa stegs läge. Det är alltså en riktig ändring av den inre formen, inte bara av avtrycket.
      out.state.round = { debug: { trace: 'internal-only' }, ...reversed(out.state.round!) } as unknown as Rundlage;
      out.state.round.events = [];
      for (const h of [...out.state.round.hands, ...out.state.round.boxes]) Object.assign(h, { debug: 'internal-only' });
      out.effects = out.effects.map((e) => ({ debug: 'internal-only', ...reversed(e) }) as unknown as Utfall['effects'][number]);
    });
    const legacyObservation = ({ state, effects }: Post) => ({ round: state.round, paid: state.paid, shoe: state.shoe!.cards, dealt: state.shoe!.dealt, delta: moneyDelta({ effects }) });
    assert.notEqual(traceOf(decorated.records, legacyObservation), traceOf(baseline.records, legacyObservation), 'the retired raw-state hash rejects this harmless change');
    assertMigration(decorated);
  });

  const first = (): boolean => true;
  const settled = (r: Post): boolean => r.command.op === 'collect';
  const firstHand = (r: Post) => r.state.round!.hands[0]!;
  const change = (r: Post, values: Record<string, unknown>): void => { Object.assign(r.effects[0]!, values); };
  const mutations: [string, (r: Post) => boolean, (r: Post) => void, 'behavior' | 'money'][] = [
    ['player card rank', first, (r) => { const c = firstHand(r).cards[0]!; c.r = c.r === 'A' ? 'K' : 'A'; }, 'behavior'],
    ['public card suit', first, (r) => { const c = r.view.round!.hands[0]!.cards[0]!; c.s = c.s === '♠' ? '♥' : '♠'; }, 'behavior'],
    ['shoe physical identity', first, (r) => { r.state.shoe!.cards[0]!.serial! += 1; }, 'behavior'],
    ['hole-card draw position', first, (r) => { r.state.round!.holeCard!.shoeDraw! += 1; }, 'behavior'],
    ['hand outcome', settled, (r) => { firstHand(r).result! += 1; }, 'behavior'],
    ['side-bet return', settled, (r) => { firstHand(r).sideReturn += 1; }, 'behavior'],
    ['legal decision', (r) => (r.view.round?.legalActions.length ?? 0) > 0, (r) => { r.view.round!.legalActions.pop(); }, 'behavior'],
    ['paid marker', settled, (r) => { r.state.paid = false; }, 'behavior'],
    ['payout amount', settled, (r) => { change(r, { amount: r.effects[0]!.amount + 1 }); }, 'money'],
    ['payout recipient with unchanged net', settled, (r) => { change(r, { box: 6 }); }, 'money'],
    ['payout hand with unchanged net', settled, (r) => { change(r, { hand: 99 }); }, 'money'],
    ['debit direction', first, (r) => { change(r, { direction: 'credit' }); }, 'money'],
    ['debit source', first, (r) => { change(r, { source: 'available' }); }, 'money'],
  ];
  const rejected = (start: string) => (error: unknown) => error instanceof assert.AssertionError && error.message.startsWith(start);
  for (const [name, where, mutate, category] of mutations) await t.test(`rejects changed ${name}`, () => {
    const records = [...baseline.records], index = records.findIndex(where);
    assert.ok(index >= 0, `mutation exercised: ${name}`);
    const record = structuredClone(records[index]!); mutate(record); records[index] = record;
    assert.throws(() => assertMigration({ ...baseline, records }), rejected(`migration ${category}:`));
  });
  const proofMutations: [string, (p: Skobevis) => void][] = [
    ['commitment', (p) => { p.commitment = 'f'.repeat(64); }],
    ['draw', (p) => { p.draws[1]!.card.serial! += 1; }],
    ['historical serialization', (p) => { p.rules = { cutAfter: 312, decks: 8, total: 416, burn: 1 }; }],
  ];
  for (const [name, mutate] of proofMutations) await t.test(`rejects changed proof ${name}`, () => {
    const proofs = structuredClone(baseline.proofs);
    mutate(proofs[0]!.proof);
    assert.throws(() => assertMigration({ ...baseline, proofs }), rejected('migration proof verifies'));
  });
});

// KRAV 12, regelns halva: klippen i etapp 5 måste kunna visa så här många dealerkort.
test('dealern kan få tolv kort innan handen når 17, och rundan avräknas som vanligt', () => {
  const t = table('tolv-dealerkort');
  const dealer: Valor[] = ['A', 'A', 'A', 'A', 'A', 'A', '6', 'A', 'A', 'A', 'A', 'A'];
  stack(t, [['10', '♠'], [dealer[0]!, '♦'], ['9', '♥'], [dealer[1]!, '♣'], ...dealer.slice(2).map((r): [Valor, Farg] => [r, '♠'])]);
  t.send({ op: 'start', bets: ONE_BOX });
  assert.equal(t.round.phase, 'insurance');
  t.send({ op: 'insurance', takeBoxes: [], roundId: t.state.roundId });
  const out = t.act('stand');
  assert.equal(out.view.round!.phase, 'settled');
  const visade = out.view.round!.dealer;
  assert.deepEqual(visade.map((c) => c.r), dealer);
  assert.deepEqual(visade.map((c) => c.shoeDraw), [3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], 'varje kort har en egen plats i skon');
  assert.deepEqual(handsumma(visade), { total: 17, soft: false });
  assert.equal(handsumma(visade.slice(0, 11)).total, 16, 'dealern måste ta det tolfte kortet');
  const synliga = out.publicEvents.at(-1)!.payload.draws as Skodrag[];
  assert.equal(synliga.length, 10, 'dealerns tio sista kort står öppet i händelsen som avgör rundan');
  assert.deepEqual(t.complete().effects, [{ kind: 'payout', direction: 'credit', box: 0, hand: 0, amount: 10 }], '19 slår 17');
  assert.equal(t.wallet, 1005);
});

test('en sko utan bevis eller åtagande går aldrig att spela på, varken före rundan eller mitt i den', () => {
  const t = table('sko-utan-bevis');
  stack(t, [['6', '♠'], ['9', '♦'], ['5', '♥'], ['7', '♣']]);
  const fore = t.state;
  t.send({ op: 'start', bets: ONE_BOX });
  assert.equal(t.round.phase, 'decisions');
  const mitt = t.state, stanna = { op: 'act', action: 'stand', roundId: mitt.roundId, turnSeq: mitt.turnSeq, handIndex: 0, box: 0 };
  const skada: ((sko: Partial<Sko>) => void)[] = [
    (sko) => { delete sko.proof; }, (sko) => { sko.proof = null as never; }, (sko) => { delete (sko.proof as Partial<Skobevis>).commitment; },
  ];
  for (const [state, command] of [[fore, { op: 'start', bets: ONE_BOX }], [mitt, stanna]] as const) for (const skadaSkon of skada) {
    // Också en sko som ändå ska bytas nekas: den går inte att stänga utan bevis.
    for (const cutReached of [false, true]) {
      t.state = structuredClone(state);
      t.shoe.cutReached = cutReached;
      skadaSkon(t.shoe);
      assert.throws(() => t.send(command), code('INVALID_STATE'), `${command.op} ${String(skadaSkon)}`);
    }
  }
});

test('gränserna kommer ur inställningen: saknas ett tal, eller är det fel, nekas starten', () => {
  const t = table('utan-granser'), { limits } = FACITGRANSER;
  const { min: _min, ...utanMin } = limits, { max: _max, ...utanMax } = limits, { sideMax: _sideMax, ...utanSidotak } = limits;
  const fel: unknown[] = [
    undefined, null, {}, { limits: undefined }, { limits: null }, { limits: {} }, limits,
    { limits: utanMin }, { limits: utanMax }, { limits: utanSidotak },
    { limits: { min_minor: 100, max_minor: 50000, side_max_minor: 5000 } },
    ...(['min', 'max', 'sideMax'] as const).flatMap((falt) =>
      [Number.NaN, Number.POSITIVE_INFINITY, 0, -5, '5', null].map((varde) => ({ limits: { ...limits, [falt]: varde } }))),
    { limits: { min: 101, max: 100, sideMax: 100 } },
  ];
  for (const config of fel) {
    t.config = config as Spelinstallning;
    assert.throws(() => t.send({ op: 'start', bets: ONE_BOX }), code('INVALID_CONFIG'), JSON.stringify(config));
  }
  assert.equal(t.state.version, 0);
  // Samma tal som lägst och högst är tillåtet, och händelsen bär bara de tre talen.
  t.config = { limits: { min: 5, max: 5, sideMax: 1, chips: [5] } } as Spelinstallning;
  const start = t.send({ op: 'start', bets: ONE_BOX }).events.at(-1)!;
  assert.ok(isEngine(start));
  assert.deepEqual(start.payload.limits, { min: 5, max: 5, sideMax: 1 });
});

test('en blandning vars sparade ord inte ger samma ordning nekas, också när kvittot stämmer', () => {
  const medOrd = (andra: (ord: readonly number[]) => number[]): RandomPort => {
    const port = deterministicRandom('andrade-ord');
    return { ...port, rng: (settings) => port.rng({ ...settings, journal: (entry) => {
      const samples = andra(entry.samples!);
      settings?.journal?.({ ...entry, words: samples.length, samples });
    } }) };
  };
  const nekad = (text: string) => (error: unknown) => code('INVALID_INPUT')(error) && (error as Error).message === text;
  assert.doesNotThrow(() => newGame({ random: medOrd((ord) => [...ord]) }));
  assert.throws(() => newGame({ random: medOrd(([forsta, ...resten]) => [forsta! ^ 1, ...resten]) }), nekad('The shuffle does not replay from its recorded samples'));
  assert.throws(() => newGame({ random: medOrd((ord) => ord.slice(1)) }), nekad('The shuffle does not replay from its recorded samples'));
  assert.throws(() => newGame({ random: medOrd(() => Array.from({ length: REPLAY_WINDOW + 1 }, () => 0)) }), nekad('Random source exceeded the shuffle transcript limit'));
});

test('uppgiften om stängningen måste gälla just det här beviset', () => {
  const t = table('stangningens-uppgift');
  consumed(t, 107);
  const p = closedProof(t.send({ op: 'start', bets: ALL_BOXES }).events[0]);
  const proof = { ...p, commandDraws: p.draws.slice(1) }, closing = closingFor(proof, ALL_BOXES);
  assert.equal(verifyShoe(proof, proof.commitment, closing).status, 'verified');
  for (const fel of [{ proofDigest: 'f'.repeat(64) }, { proofDigest: undefined }, { reason: 'cut-card' }, { policy: 'unknown' }, { boxes: 6 }, { boxes: 0 }, { status: 'failed' }] as Partial<Stangningsbevis>[]) {
    const { status, checks } = verifyShoe(proof, proof.commitment, { ...closing, ...fel });
    assert.equal(status, 'failed', JSON.stringify(fel));
    assert.deepEqual(checks.filter((c) => !c.pass).map((c) => c.name), ['Authenticated closing context'], JSON.stringify(fel));
  }
});

// Beviset ändras på ett ställe, och åtagandet och uppgiften om stängningen räknas om. Då är det bara den ändrade saken
// som kan fälla en kontroll. Hela listan med det som föll jämförs, så ett villkor som försvinner gör listan kortare.
const atagande = (p: Skobevis): string => digest({
  version: p.version, shoeId: p.shoeId, rules: p.rules, nonce: p.nonce, samples: p.samples, ...(p.version === 2 ? { policy: p.policy } : {}),
});
/** Namnen på kontrollerna som föll. uppgift byter fält i uppgiften om stängningen. */
function fallna(proof: Skobevis, andra: (p: Required<Skobevis>) => void, uppgift: Partial<Stangningsbevis> = {}): string[] {
  const p = structuredClone(proof) as Required<Skobevis>;
  andra(p);
  p.commitment = atagande(p);
  const { status, checks } = verifyShoe(p, p.commitment, { ...closingFor(p, ALL_BOXES), ...uppgift });
  const namn = checks.filter((c) => !c.pass).map((c) => c.name);
  assert.equal(status, namn.length ? 'failed' : 'verified');
  return namn;
}
/** Skon stängs av en start med sju platser när så här många kort är kvar. 104 är skärkortet. */
function stangd(kvar: number): Skobevis {
  const t = table('stangd-sko');
  consumed(t, kvar);
  const p = closedProof(t.send({ op: 'start', bets: ALL_BOXES }).events[0]);
  return { ...p, commandDraws: p.draws.slice(1) };
}

test('en sko får bara stängas vid skärkortet, eller när reserven inte räckte', () => {
  const skarkort = stangd(104), reserv = stangd(105), sju = { policy: SHOE_RESERVE_POLICY, boxes: 7, minimum: 219 };
  assert.deepEqual([skarkort.reason, skarkort.draws.length, skarkort.reserve], ['cut-card', 312, undefined]);
  assert.deepEqual([reserv.reason, reserv.draws.length, reserv.reserve], ['round-reserve', 311, sju]);
  for (const hel of [skarkort, reserv]) {
    assert.deepEqual(fallna(hel, () => {}), []);
    assert.deepEqual(fallna(hel, (p) => { delete (p as Partial<Skobevis>).closed; }), ['Closed shoe']);
  }
  assert.deepEqual(fallna(reserv, (p) => { p.reason = 'okänd' as never; }), ['Closed shoe']);

  const villkor = ['Closing condition'];
  assert.deepEqual(fallna(reserv, (p) => { p.reason = 'cut-card'; delete (p as Partial<Skobevis>).reserve; }), villkor, 'ett kort före skärkortet');
  assert.deepEqual(fallna(skarkort, (p) => { p.reserve = sju; }), villkor, 'skärkort med en reservuppgift');
  assert.deepEqual(fallna(skarkort, (p) => { p.reason = 'round-reserve'; p.reserve = sju; }), villkor, 'reserv efter skärkortet');
  assert.deepEqual(fallna(reserv, (p) => { p.reserve.minimum++; }), villkor, 'ett annat minimum');
  assert.deepEqual(fallna(reserv, (p) => { Object.assign(p.reserve, { extra: 1 }); }), villkor, 'ett fält för mycket');
  // Två platser behöver 114 kort. Med 113 kvar får skon bytas, med 114 inte.
  const tva = (p: Skobevis): void => { p.reserve = { ...sju, boxes: 2, minimum: 114 }; };
  assert.deepEqual(fallna(stangd(113), tva, { boxes: 2 }), []);
  assert.deepEqual(fallna(stangd(114), tva, { boxes: 2 }), villkor, 'reserven räckte');

  // Regeln och platserna står också i uppgiften om stängningen, så där faller två kontroller.
  const bada = ['Closing condition', 'Authenticated closing context'];
  assert.deepEqual(fallna(reserv, (p) => { p.reserve.policy = 'unknown'; }), bada);
  for (const boxes of [0, 8, 1.5]) assert.deepEqual(fallna(reserv, (p) => { p.reserve.boxes = boxes; }, { boxes }), bada, `${boxes} platser`);
  for (const fel of [{ boxes: 0 }, { boxes: 8 }, { boxes: 1.5 }, { policy: 'unknown' }]) {
    assert.deepEqual(fallna(skarkort, () => {}, fel), ['Authenticated closing context'], JSON.stringify(fel));
  }
});

test('åtagandet kräver en känd version, en känd regel för skobytet och ett helt engångstal', () => {
  const hel = stangd(104), oppning = ['Opening commitment'];
  assert.deepEqual(fallna(hel, (p) => { p.policy = 'unknown'; }), oppning);
  assert.deepEqual(fallna(hel, (p) => { p.version = 1; }), oppning, 'version 1 har ingen regel');
  assert.deepEqual(fallna(hel, (p) => { p.version = 1; delete (p as Partial<Skobevis>).policy; }), []);
  assert.deepEqual(fallna(hel, (p) => { p.version = 3 as never; }), oppning);
  for (const nonce of ['short', 'A'.repeat(64)]) assert.deepEqual(fallna(hel, (p) => { p.nonce = nonce; }), oppning, nonce);
  // Beviset måste själv bära det åtagande som sparades när skon öppnades.
  const annat = { ...hel, commitment: 'f'.repeat(64) };
  assert.deepEqual(verifyShoe(annat, hel.commitment, closingFor(annat, ALL_BOXES)).checks.filter((c) => !c.pass).map((c) => c.name), oppning);
});

test('varje kort, varje plats och varje ord i den stängda skon räknas', () => {
  const hel = stangd(104), drag = 'Contiguous draws match RNG order', kvar = 'Unused cards match remaining shoe';
  const unika = 'Physical card identities are unique', kvitto = 'game-rng receipt matches the replayed shuffle';
  assert.deepEqual(fallna(hel, (p) => { p.remaining[0] = p.remaining[1]!; }), [unika, kvar], 'samma kort två gånger');
  assert.deepEqual(fallna(hel, (p) => { p.draws = []; p.commandDraws = []; p.remaining = replayShuffle(p.samples); }),
    ['Complete accounting', 'Closing condition'], 'ett bränt kort måste ha dragits');
  // Samma ändring i kommandonas logg, så att bara jämförelsen med slumpens ordning kan se den.
  const byt = (andra: (d: Skodrag) => void) => (p: Required<Skobevis>): void => { andra(p.draws[5]!); p.commandDraws = p.draws.slice(1); };
  assert.deepEqual(fallna(hel, byt((d) => { d.position++; })), [drag]);
  assert.deepEqual(fallna(hel, byt((d) => { d.kind = 'burn'; })), [drag]);
  assert.deepEqual(fallna(hel, byt((d) => { d.card.r = d.card.r === 'A' ? 'K' : 'A'; })), [drag]);
  assert.deepEqual(fallna(hel, byt((d) => { d.card.s = d.card.s === '♠' ? '♥' : '♠'; })), [drag]);
  assert.deepEqual(fallna(hel, byt((d) => { d.card.serial! += 1; })), [unika, drag]);
  const kort: ((c: Kort) => void)[] = [(c) => { c.r = c.r === 'A' ? 'K' : 'A'; }, (c) => { c.s = c.s === '♠' ? '♥' : '♠'; }];
  for (const andra of kort) assert.deepEqual(fallna(hel, (p) => { andra(p.remaining[3]!); }), [kvar]);
  assert.deepEqual(fallna(hel, (p) => { p.remaining[3]!.serial! += 1; }), [unika, kvar]);

  for (const andra of [{ op: 'draw' }, { size: 415 }, { sequence: 2 }, { words: hel.samples.length + 1 }, { receipt: 'f'.repeat(64) }, { chain: 'f'.repeat(64) }] as const) {
    assert.deepEqual(fallna(hel, (p) => { Object.assign(p.rng, andra); }), [kvitto], JSON.stringify(andra));
  }
  // Ett kvitto som i sig är helt, men för en annan sorts dragning.
  const receipt = receiptOf('draw', replayShuffle(hel.samples).reverse());
  const chain = chainOf(genesisOf(hel.rng!.mode, hel.rng!.seedHash), receipt);
  assert.deepEqual(fallna(hel, (p) => { Object.assign(p.rng, { op: 'draw', receipt, chain }); }), [kvitto]);

  assert.deepEqual(fallna(hel, (p) => { p.samples.push(0); }), ['Unused random samples']);
  assert.deepEqual(fallna(hel, (p) => { p.samples.pop(); }), ['Missing or invalid random sample']);
});

test('en uppgift om stängningen som inte gick att få fram ger incomplete, aldrig failed eller verified', () => {
  const hel = stangd(104), utan = verifyShoe(hel, hel.commitment, { status: 'incomplete' });
  assert.equal(utan.status, 'incomplete');
  assert.deepEqual(utan.checks.filter((c) => !c.pass), [{ name: 'Authenticated closing context', pass: false, incomplete: true }]);
  // Ett fel i själva beviset väger tyngre än en uppgift som saknas.
  assert.equal(verifyShoe({ ...hel, remaining: [] }, hel.commitment, { status: 'incomplete' }).status, 'failed');
  // Ett bevis av version 1 klarar sig utan uppgift, men finns den måste den stämma.
  const { policy: _policy, ...v1 } = { ...hel, version: 1 as const };
  v1.commitment = atagande(v1);
  assert.equal(verifyShoe(v1, v1.commitment).status, 'verified');
  assert.equal(verifyShoe(v1, v1.commitment, { ...closingFor(v1, ALL_BOXES), proofDigest: 'f'.repeat(64) }).status, 'failed');
});

test('openProof och replayShuffle nekar det som inte går att räkna om', () => {
  const nonce = 'a'.repeat(64), ord = (antal: number, varde = 0): number[] => Array.from({ length: antal }, () => varde);
  for (const fel of ['short', 'A'.repeat(64), `${nonce}0`, undefined]) {
    assert.throws(() => openProof('sko', SHOE_RULES, ord(415), fel as string), { message: 'Invalid shoe nonce' }, String(fel));
  }
  for (const policy of ['unknown', '', 'blackjack-shoe-reserve/2']) {
    assert.throws(() => openProof('sko', SHOE_RULES, ord(415), nonce, policy), { message: 'Unknown shoe policy' }, policy);
  }
  assert.deepEqual([null, SHOE_RESERVE_POLICY].map((policy) => openProof('sko', SHOE_RULES, ord(415), nonce, policy).version), [1, 2]);

  const nekas = (samples: unknown, message: string, decks?: number): void => assert.throws(() => replayShuffle(samples as number[], decks), { message });
  const skon = replayShuffle(ord(415));
  assert.equal(skon.length, 416);
  // Ett ord från och med gränsen kastas, och nästa ord gäller. Ordet precis under används.
  const grans = Math.floor(0xFFFFFFFF / 416) * 416;
  assert.deepEqual(replayShuffle([grans, 0xFFFFFFFF, ...ord(415)]), skon);
  nekas([grans - 1, ...ord(415)], 'Unused random samples');
  for (const fel of [-1, 1.5, 2 ** 32, Number.NaN, '0', null]) nekas([fel, ...ord(415)], 'Missing or invalid random sample');
  nekas(ord(414), 'Missing or invalid random sample');
  nekas(ord(416), 'Unused random samples');
  // Högst 10 000 ord, de kastade inräknade.
  assert.deepEqual(replayShuffle([...ord(9585, 0xFFFFFFFF), ...ord(415)]), skon);
  nekas([...ord(9586, 0xFFFFFFFF), ...ord(415)], 'Invalid shuffle transcript');
  nekas('0'.repeat(415), 'Invalid shuffle transcript');
  nekas(ord(415), 'Invalid shuffle transcript', 6);
});
