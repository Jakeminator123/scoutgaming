// En hel, fysiskt giltig sko på åtta lekar: 77 rundor med fyra kort lämnar 107 låga kort.
// Det räcker inte till en tillåten fortsättning med sju platser som delas och tar kort.
// Fixturen lämnar riktiga Fisher–Yates-ord, så ingen sko kapas i förväg.
import assert from 'node:assert/strict';
import type { RandomPort } from '@scout/grund-slump/kvitto';
import { streamRng } from '@scout/prov-fixtur/slump';
import { RANKS, Round, SUITS } from '../karna/runda.ts';
import type { Atgard, Kort, Valor } from '../kontrakt/lage.ts';

type Skokort = Kort & { serial: number };
export type FullSko = {
  /** Skons kort i dragordning, det brända kortet först. */
  order: Kort[];
  /** Åtgärderna i den sista rundan tills korten tar slut. */
  actions: Atgard[];
  /** En ny port vars första blandning ger exakt order. */
  random(): RandomPort & { uint32(): number };
};

export function capacityShoeFixture(): FullSko {
  const deck: Skokort[] = [];
  for (let d = 0; d < 8; d++) for (const s of SUITS) for (const r of RANKS) deck.push({ r, s, serial: deck.length + 1 });
  const byRank = new Map(RANKS.map((rank) => [rank, deck.filter((card) => card.r === rank)]));
  const remaining = new Map<Valor, number>([['A', 32], ['2', 32], ['3', 32], ['4', 11]]);
  const left = (rank: Valor): number => remaining.get(rank) ?? 0;
  const tail: Skokort[] = [];
  const actions: Atgard[] = [];
  let queued: Valor[] = [...Array<Valor>(7).fill('2'), '4', ...Array<Valor>(7).fill('2'), '4'];
  const builder = new Round(Array.from({ length: 7 }, () => ({ main: 5, pp: 0, tp: 0 })), {
    draw() {
      const preferred = queued.shift();
      const rank = preferred && left(preferred) > 0 ? preferred : (['3', '4', 'A', '2'] as const).find((r) => left(r) > 0);
      if (!rank) throw new Error('fixture tail exhausted');
      remaining.set(rank, left(rank) - 1);
      const card = byRank.get(rank)!.pop()!;
      tail.push(card);
      return { ...card };
    },
  });
  builder.deal();
  assert.throws(() => {
    for (let i = 0; i < 300 && builder.phase === 'decisions'; i++) {
      const action = builder.legal().includes('split') ? 'split' : 'hit';
      if (action === 'split') {
        const active = builder.live()[builder.active]!;
        queued = builder.hands.filter((hand) => hand.box === active.box).length === 1 ? ['2', '2'] : ['A', 'A'];
      }
      actions.push(action);
      builder.act(action);
    }
  }, /fixture tail exhausted/);
  assert.equal(tail.length, 107);

  const tailIds = new Set(tail.map((card) => card.serial));
  const rest = deck.filter((card) => !tailIds.has(card.serial));
  const high = rest.filter((card) => ['9', '10', 'J', 'Q', 'K'].includes(card.r));
  const burn = high.pop()!;
  const dealer = high.splice(0, 154);
  const used = new Set([burn, ...dealer].map((card) => card.serial));
  const player = rest.filter((card) => !used.has(card.serial));
  const order = [burn];
  assert.equal(player.length, 154);
  for (let i = 0; i < 77; i++) order.push(player[2 * i]!, dealer[2 * i]!, player[2 * i + 1]!, dealer[2 * i + 1]!);
  order.push(...tail);
  assert.equal(new Set(order.map((card) => card.serial)).size, 416);

  // Räkna ut orden som får Fisher–Yates att ge just den ordningen. Skon dras bakifrån.
  const target = [...order].reverse();
  const permuted = [...deck];
  const samples: number[] = [];
  for (let i = 415; i > 0; i--) {
    const j = permuted.findIndex((card) => card.serial === target[i]!.serial);
    assert.ok(j >= 0 && j <= i);
    samples.push(j);
    [permuted[i], permuted[j]] = [permuted[j]!, permuted[i]!];
  }
  assert.deepEqual(permuted, target);

  return {
    order,
    actions,
    random() {
      let index = 0;
      let id = 0;
      const peek = (words: number): number[] => Array.from({ length: words }, (_, k) => samples[(index + k) % samples.length]!);
      return {
        allowDeterministic: true,
        rng: streamRng(peek, (words) => { index += words; }),
        uint32: () => samples[index++ % samples.length]!,
        nonce: () => '01'.repeat(32),
        uuid: () => `00000000-0000-4000-8000-${(++id).toString(16).padStart(12, '0')}`,
      };
    },
  };
}
