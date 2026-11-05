// Reproducible random port for blackjack core tests only (SHA-256 counter stream).
// Never import this from production code: it is predictable by design.
// rng() is a game-rng generator in replay mode over the same stream, so the regression
// vectors (seed, nonce, commitments) keep their exact words, ids and order.
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { Round, RANKS, SUITS } from '../../../services/game/games/blackjack/round.mjs';
import { streamRng } from '../game-random.mjs';

export function deterministicRandom(seed) {
  let counter = 0, pool = Buffer.alloc(0);
  const fill = bytes => {
    if (pool.length >= bytes) return;
    const blocks = [pool];
    for (let have = pool.length; have < bytes; have += 32) blocks.push(createHash('sha256').update(`${seed}:${counter++}`).digest());
    pool = Buffer.concat(blocks);
  };
  const take = n => {
    fill(n);
    const out = Buffer.from(pool.subarray(0, n));
    pool = pool.subarray(n);
    return out;
  };
  const peek = words => { fill(4 * words); return Array.from({ length: words }, (_, i) => pool.readUInt32BE(4 * i)); };
  return {
    rng: streamRng(peek, words => { take(4 * words); }),
    uint32: () => take(4).readUInt32BE(0),
    nonce: () => take(32).toString('hex'),
    uuid: () => {
      const b = take(16);
      b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
      const h = b.toString('hex');
      return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
    },
  };
}

// A complete, physically valid eight-deck shoe: 77 four-card rounds leave
// 107 low cards, insufficient for a legal seven-box split/hit continuation.
// Supplies actual Fisher-Yates samples; no production shoe state is truncated.
export function capacityShoeFixture() {
  const deck = [];
  for (let d = 0; d < 8; d++) for (const s of SUITS) for (const r of RANKS) deck.push({ r, s, serial: deck.length + 1 });
  const byRank = Object.fromEntries(RANKS.map(rank => [rank, deck.filter(card => card.r === rank)]));
  const remaining = { A: 32, '2': 32, '3': 32, '4': 11 }, tail = [], actions = [];
  let queued = [...Array(7).fill('2'), '4', ...Array(7).fill('2'), '4'];
  const builder = new Round(Array.from({ length: 7 }, () => ({ main: 5, pp: 0, tp: 0 })), { draw() {
    const preferred = queued.shift();
    const rank = preferred && remaining[preferred] > 0 ? preferred : ['3', '4', 'A', '2'].find(r => remaining[r] > 0);
    if (!rank) throw new Error('fixture tail exhausted');
    remaining[rank]--; const card = byRank[rank].pop(); tail.push(card); return { ...card };
  } });
  builder.deal();
  assert.throws(() => {
    for (let i = 0; i < 300 && builder.phase === 'decisions'; i++) {
      const action = builder.legal().includes('split') ? 'split' : 'hit';
      if (action === 'split') {
        const active = builder.live()[builder.active];
        queued = builder.hands.filter(hand => hand.box === active.box).length === 1 ? ['2', '2'] : ['A', 'A'];
      }
      actions.push(action); builder.act(action);
    }
  }, /fixture tail exhausted/);
  assert.equal(tail.length, 107);
  const tailIds = new Set(tail.map(card => card.serial)), rest = deck.filter(card => !tailIds.has(card.serial));
  const high = rest.filter(card => ['9', '10', 'J', 'Q', 'K'].includes(card.r));
  const burn = high.pop(), dealer = high.splice(0, 154), used = new Set([burn, ...dealer].map(card => card.serial));
  const player = rest.filter(card => !used.has(card.serial)), order = [burn];
  assert.equal(player.length, 154);
  for (let i = 0; i < 77; i++) order.push(player[2*i], dealer[2*i], player[2*i+1], dealer[2*i+1]);
  order.push(...tail);
  assert.equal(new Set(order.map(card => card.serial)).size, 416);
  const target = [...order].reverse(), permuted = [...deck], samples = [];
  for (let i = 415; i > 0; i--) {
    const j = permuted.findIndex(card => card.serial === target[i].serial);
    assert(j >= 0 && j <= i); samples.push(j);
    [permuted[i], permuted[j]] = [permuted[j], permuted[i]];
  }
  assert.deepEqual(permuted, target);
  return { order, actions, random() {
    let index = 0, id = 0;
    const peek = words => Array.from({ length: words }, (_, k) => samples[(index + k) % samples.length]);
    return { rng: streamRng(peek, words => { index += words; }),
      uint32: () => samples[index++ % samples.length], nonce: () => '01'.repeat(32),
      uuid: () => `00000000-0000-4000-8000-${(++id).toString(16).padStart(12, '0')}` };
  } };
}
