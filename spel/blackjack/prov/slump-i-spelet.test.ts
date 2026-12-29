// Varje kort i spelet kommer ur grund/slump: porten i drift tar inget frö, samma frö ger samma skor bara i prov,
// inspelade ord ger samma sko och samma kvitto, och varje runda pekar på kvittot för den sko den drar ur.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { test } from 'node:test';
import { createRng } from '@scout/grund-slump/generator';
import { secureRandom } from '@scout/grund-slump/kalla';
import { RNG_VERSION, chainOf, digest, genesisOf, verifyJournal } from '@scout/grund-slump/kvitto';
import type { GameRng, RandomPort, RngJournalEntry, RngSettings } from '@scout/grund-slump/kvitto';
import { seededRandom } from '@scout/prov-fixtur/slump';
import type { Kort } from '../kontrakt/lage.ts';
import { BlackjackCoreError, newGame, step } from '../karna/regler.ts';
import type { Handelse, Kommando, OppenHandelse, Spellage, Tackning } from '../karna/regler.ts';
import { RANKS, SUITS } from '../karna/runda.ts';
import { replayShuffle, verifyShoe } from '../karna/skobevis.ts';
import type { Skobevis, Stangningsbevis } from '../karna/skobevis.ts';
import { SHOE_RESERVE_POLICY } from '../karna/sko.ts';
import { FACITGRANSER, closedProof, isEngine } from './beteende.ts';
import { platser } from './slumprundor.ts';

const ONE_BOX = platser([{ box: 0, main: 10 }]);
const deck = (serial = true): Kort[] => {
  const cards: Kort[] = [];
  for (let d = 0; d < 8; d++) for (const s of SUITS) for (const r of RANKS) cards.push(serial ? { r, s, serial: cards.length + 1 } : { r, s });
  return cards;
};
const openProofOf = (state: Spellage): Skobevis => state.shoe!.proof;

type Avgjord = { roundId: string; shoeId: string; positions: number[] };
type Spelat = { state: Spellage; log: Handelse[]; publicLog: OppenHandelse[]; settled: Avgjord[] };
// Spelar rundor med fasta val: ingen försäkring, och varje hand tar kort tills den har så många som hitTo säger.
function play(random: RandomPort, rounds: number, hitTo = 2): Spelat {
  const opened = newGame({ random });
  let { state } = opened;
  const log = [...opened.events], publicLog = [...opened.publicEvents], settled: Avgjord[] = [];
  const send = (command: Kommando): void => {
    const funding: Tackning = { available: 1e6, reserved: { stake: command.op === 'start' ? { 0: 10 } : {}, insurance: {} } };
    const out = step(state, command, FACITGRANSER, { random, funding });
    ({ state } = out); log.push(...out.events); publicLog.push(...out.publicEvents);
  };
  for (let i = 0; i < rounds; i++) {
    send({ op: 'start', bets: ONE_BOX });
    const roundId = state.roundId!;
    if (state.round!.phase === 'insurance') send({ op: 'insurance', take: false, roundId });
    while (state.round!.phase === 'decisions') {
      const r = state.round!, hand = r.hands[r.active]!;
      send({ op: 'act', action: hand.cards.length < hitTo ? 'hit' : 'stand', roundId, turnSeq: state.turnSeq, handIndex: r.active, box: hand.box });
    }
    const cards = [...state.round!.hands.flatMap((hand) => hand.cards), ...state.round!.dealer];
    settled.push({ roundId, shoeId: state.shoe!.id, positions: cards.map((card) => card.shoeDraw!).sort((a, b) => a - b) });
    send({ op: 'collect', roundId });
  }
  return { state, log, publicLog, settled };
}

test('the production port is secure only: it refuses every seed, sample and deterministic flag', () => {
  assert.throws(() => secureRandom({ seed: 'lab' } as never), /takes no seed/);
  const port = secureRandom();
  for (const option of [{ seed: 'lab' }, { samples: [1] }, { allowDeterministic: true }, { mode: 'seeded' }]) {
    assert.throws(() => port.rng(option as RngSettings), TypeError, JSON.stringify(option));
  }
  assert.equal(port.rng().mode, 'secure');
  assert.throws(() => createRng({ mode: 'secure', seed: 'lab' }), /Secure mode takes no seed/);
  assert.throws(() => createRng({ mode: 'seeded', seed: 'lab' }), /allowDeterministic/);
  assert.throws(() => createRng({ mode: 'replay', samples: [1] }), /allowDeterministic/);
  // En sko i drift namnger sin källa. En förutsägbar sko kan alltså aldrig se ut som en säker.
  const rng = openProofOf(newGame({ random: port }).state).rng!;
  assert.equal(rng.mode, 'secure');
  assert.equal(rng.seedHash, undefined);
  assert.equal(rng.rngVersion, RNG_VERSION);
});

test('the same seed in deterministic mode gives the same shoes and outcomes; another seed does not', () => {
  const a = play(seededRandom('lab-seed'), 6), b = play(seededRandom('lab-seed'), 6), c = play(seededRandom('other-seed'), 6);
  assert.deepEqual(b.state, a.state);
  assert.deepEqual(b.log, a.log);
  assert.equal(openProofOf(a.state).rng!.mode, 'seeded');
  assert.match(openProofOf(a.state).rng!.seedHash!, /^[a-f0-9]{64}$/);
  assert.notDeepEqual(c.state.shoe!.cards, a.state.shoe!.cards);
});

test('recorded words replay a secure shoe to the same outcome and receipt', () => {
  const replay = (samples: number[], cards: Kort[]): { result: Kort[]; entry: RngJournalEntry } => {
    const entries: RngJournalEntry[] = [];
    const rng = createRng({ mode: 'replay', samples, allowDeterministic: true, recordSamples: true, journal: (e) => { entries.push(e); } });
    return { result: rng.shuffle(cards), entry: entries[0]! };
  };
  // Orden i skobeviset är samma ord som i slumpens journal.
  const { state } = newGame({ random: secureRandom() }), proof = openProofOf(state);
  const again = replay(proof.samples, deck());
  assert.equal(again.entry.receipt, proof.rng!.receipt, 'same receipt from the recorded words alone');
  assert.deepEqual(again.result.slice(0, 415), state.shoe!.cards);
  assert.deepEqual(again.result[415], proof.draws[0]!.card, 'the burn card is the last word of the order');
  assert.deepEqual([...replayShuffle(proof.samples)].reverse(), again.result, 'game-rng and the shoe proof agree');
  assert.notEqual(replay(proof.samples, deck(false)).entry.receipt, proof.rng!.receipt, 'the receipt covers serial');
});

test('blackjack outcome receipts carry the round id, verify their chain and stay private until the shoe closes', () => {
  const random = seededRandom('receipt'), { state: opened, events } = newGame({ random });
  const receipt = openProofOf(opened).rng!;
  assert.ok(events[0]?.type === 'shoe.opened');
  assert.deepEqual(events[0].payload.rng, receipt, 'shoe.opened records the shuffle receipt');
  const start = step(opened, { op: 'start', bets: ONE_BOX }, FACITGRANSER, { random, funding: { available: 100, reserved: { stake: { 0: 10 }, insurance: {} } } });
  const engine = start.events.filter(isEngine).find((e) => e.type === 'engine.start')!;
  assert.equal(engine.roundId, start.state.roundId);
  assert.match(engine.roundId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(engine.payload.rng, receipt, 'the round names the receipt of the shoe it draws from');
  assert.ok(!JSON.stringify([start.publicEvents, start.view]).includes(receipt.receipt), 'players do not see an open shoe receipt');
  // Kedjan har en post från start, och verifyJournal räknar om både kvitto och kedja.
  const outcome = [...replayShuffle(openProofOf(opened).samples)].reverse();
  assert.equal(receipt.chain, chainOf(genesisOf(receipt.mode, receipt.seedHash), receipt.receipt));
  assert.deepEqual(verifyJournal([{ ...receipt, outcome }]), { verified: true, entries: 1, receipt: receipt.chain, problems: [] });
  const swapped = [...outcome]; [swapped[0], swapped[1]] = [swapped[1]!, swapped[0]!];
  assert.equal(verifyJournal([{ ...receipt, outcome: swapped }]).verified, false, 'another order fails the receipt');
});

test('a closed shoe proves its game-rng receipt; a changed receipt fails verification', () => {
  const { state, log } = play(seededRandom('closing'), 90);
  const closed = closedProof(log.find((e) => e.type === 'shoe.closed'));
  const commandDraws = log.filter(isEngine).filter((e) => e.payload.shoeId === closed.shoeId).flatMap((e) => e.payload.draws);
  const proof: Skobevis = { ...closed, commandDraws };
  const closing = (p: Skobevis): Stangningsbevis => ({ status: 'verified', proofDigest: digest(p), reason: p.reason, policy: SHOE_RESERVE_POLICY, boxes: 1 });
  const verified = verifyShoe(proof, proof.commitment, closing(proof));
  assert.equal(verified.status, 'verified');
  assert.ok(verified.checks.some((c) => c.name === 'game-rng receipt matches the replayed shuffle' && c.pass));
  const tampered = { ...proof, rng: { ...proof.rng!, receipt: 'f'.repeat(64) } };
  assert.equal(verifyShoe(tampered, proof.commitment, closing(tampered)).status, 'failed');
  assert.notEqual(state.shoe!.id, proof.shoeId);
});

test('the core reports every settled round and every closed shoe so a lab can replay them from the events', () => {
  const { state, log, publicLog, settled } = play(seededRandom('native-outcome-log'), 70, 3);
  const closed = log.filter((e) => e.type === 'shoe.closed').map(closedProof), open = openProofOf(state);
  assert.equal(closed.length, 1, 'rundorna går förbi skärkortet en gång');
  assert.equal(closed[0]!.reason, 'cut-card');
  assert.deepEqual([...new Set(settled.map((round) => round.shoeId))], [closed[0]!.shoeId, open.shoeId], 'rounds in both shoes are reported');
  // Labbets omräkning: den stängda skons ord ur händelsen, den öppna skons ur läget.
  for (const { shoeId, samples, rng, draws } of [closed[0]!, open]) {
    const order = replayShuffle(samples); // order[plats - 1]
    assert.equal(verifyJournal([{ ...rng!, outcome: [...order].reverse() }]).verified, true, `receipt of ${shoeId}`);
    const steps = log.filter(isEngine).filter((e) => e.payload.shoeId === shoeId);
    // Platserna följer varandra utan luckor genom hela skon, direkt efter det brända kortet på plats 1.
    const drawn = steps.flatMap((e) => e.payload.draws);
    assert.deepEqual(drawn.map((draw) => draw.position), Array.from({ length: drawn.length }, (_, i) => i + 2));
    assert.deepEqual(drawn, draws.slice(1), 'the shoe counts every reported draw');
    for (const { position, kind, card } of drawn) {
      assert.equal(kind, 'deal');
      assert.deepEqual(card, order[position - 1], `${shoeId} position ${position}`);
    }
    for (const e of steps) {
      assert.deepEqual(e.payload.rng, e.type === 'engine.start' ? rng : undefined, 'every round names its shoe receipt');
      assert.ok(!JSON.stringify(e).includes('"samples"'), 'a round never carries the words');
    }
  }
  // Korten på händerna och hos dealern är exakt de kort som rundans händelser drog.
  for (const { roundId, positions } of settled) {
    const own = log.filter(isEngine).filter((e) => e.roundId === roundId).flatMap((e) => e.payload.draws);
    assert.deepEqual(own.map((draw) => draw.position), positions);
  }
  // Spelarna ser aldrig ett kvitto på en öppen sko, och inga kort ur en runda som pågår.
  assert.equal(publicLog.length, log.length);
  for (const { type, payload } of publicLog) {
    assert.ok(!('rng' in payload), type);
    assert.ok(!JSON.stringify(payload).includes(open.rng!.receipt), type);
    if (!type.startsWith('engine.') || payload['phase'] === 'settled' || payload['phase'] === 'collected') continue;
    for (const draw of payload['draws'] as { card: unknown }[]) assert.equal(draw.card, 'hidden until settlement');
  }
});

test('verifyJournal over a replayed shoe matches its receipt: receipt and replay cover { r, s, serial }', () => {
  for (const random of [secureRandom(), seededRandom('native-replay')]) {
    const { samples, rng } = openProofOf(newGame({ random }).state), receipt = rng!;
    const outcome = [...replayShuffle(samples)].reverse();
    assert.ok(outcome.every((card) => Object.keys(card).sort().join() === 'r,s,serial'));
    assert.deepEqual(verifyJournal([{ ...receipt, outcome }]), { verified: true, entries: 1, receipt: receipt.chain, problems: [] }, receipt.mode);
    // Samma ordning utan serial, eller med två kort bytta, är inte det som kvittot täcker.
    assert.equal(verifyJournal([{ ...receipt, outcome: outcome.map(({ r, s }) => ({ r, s })) }]).verified, false);
    const swapped = [...outcome]; [swapped[0], swapped[1]] = [swapped[1]!, swapped[0]!];
    assert.equal(verifyJournal([{ ...receipt, outcome: swapped }]).verified, false);
  }
});

test('production refuses deterministic generators even when one is wired in', (t) => {
  const previous = process.env['NODE_ENV'];
  t.after(() => { if (previous === undefined) delete process.env['NODE_ENV']; else process.env['NODE_ENV'] = previous; });
  process.env['NODE_ENV'] = 'production';
  assert.throws(() => newGame({ random: seededRandom('wired') }),
    (error: unknown) => error instanceof BlackjackCoreError && error.code === 'INVALID_INPUT' && /refused in production/.test(error.message));
  const { state } = newGame({ random: secureRandom() });
  assert.equal(openProofOf(state).rng!.mode, 'secure', 'the secure port still deals');
});

// S3, kärnans halva: koordinatorn i steg 6 rullar tillbaka transaktionen, och för det måste felet nå fram som det är.
test('ett fel i slumpkällan når anroparen oförändrat, läget är orört och kärnan drar aldrig om', () => {
  const start: Kommando = { op: 'start', bets: ONE_BOX };
  const funding = { available: 0, reserved: { stake: { 0: 10 }, insurance: {} } };
  const { state } = newGame({ random: seededRandom('trasig') });
  state.shoe!.cutReached = true; // nästa start måste blanda om, och rör då alla tre funktionerna
  const before = JSON.stringify(state);
  for (const del of ['rng', 'generatorn', 'nonce', 'uuid']) {
    // Ett RangeError ur en säker generator är källans eget fel. Det får inte göras om till INVALID_INPUT.
    const fel = new RangeError(`${del} är trasig`);
    let anrop = 0;
    const kasta = (): never => { anrop++; throw fel; };
    const hel = secureRandom();
    const trasig: RandomPort = del === 'generatorn'
      ? { ...hel, rng: (settings) => ({ ...hel.rng(settings), shuffle: kasta }) as GameRng }
      : { ...hel, [del]: kasta };
    for (const kor of [() => newGame({ random: trasig }), () => step(state, start, FACITGRANSER, { random: trasig, funding })]) {
      anrop = 0;
      assert.throws(kor, (error: unknown) => error === fel, del);
      assert.equal(anrop, 1, `${del} anropas en gång`);
      assert.equal(JSON.stringify(state), before, `${del} lämnar läget orört`);
    }
  }
});

test('ett fel ur operativsystemets slump stoppar skon: samma fel, ett enda försök och ingen reservkälla', (t) => {
  const fel = new Error('entropin är slut');
  const byte = t.mock.method(crypto, 'randomFillSync', () => { throw fel; });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  assert.throws(() => newGame({ random: secureRandom() }), (error: unknown) => error === fel);
  assert.equal(byte.mock.callCount(), 1);
});
