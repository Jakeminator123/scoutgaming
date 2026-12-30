// Spelarens egna summor, rundor och konto, lästa som webben.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { type Lasbevis, transaktion, type Tx } from '@scout/grund-databas';
import { ID, laggInRunda, NU } from '@scout/prov-fixtur';
import { spelarhistorik, spelarkonto, spelarrundor } from '../rapport.ts';
import { avraknad, lasbevis, type Provbas, rigga } from './hjalp.ts';

const { a1, a2, b1 } = ID.spelare;
const minut = (nr: number): Date => new Date(NU.getTime() + nr * 60_000);

/** En skrivskyddad transaktion med spelarens eget bevis. */
const som = <T>(bas: Provbas, spelarId: string, las: (tx: Tx, bevis: Lasbevis) => Promise<T>): Promise<T> =>
  transaktion(bas.som('webb'), (tx) => las(tx, lasbevis(tx, { slag: 'spelare', spelarId }, 'egna_pengar.lasa')), { lage: 'las' });

/** En rad i ledgern som ingen avräkning hör till. */
const bokford = (bas: Provbas, slag: string, belopp: number, rundaId: string | null = null) =>
  bas.admin.query(
    `INSERT INTO play.ledger (player_id, table_id, round_id, kind, amount_minor, balance_after_minor, currency, source_key, source_fingerprint)
     VALUES ($1, $2, $3, $4, $5, 100000, 'SEK', $6, repeat('0', 64))`,
    [a1, rundaId && ID.bord.oppet, rundaId, slag, belopp, `prov:${slag}`],
  );

test('summorna skiljer vinst, förlust och oavgjort, och räknar bara avgjorda rundor', async (t) => {
  const bas = await rigga(t);
  const bord = ID.bord.oppet;
  // Den senaste rundan läggs in först: tiden avgör, inte ordningen i tabellen.
  await avraknad(bas.admin, { bord, spelare: a1, insats: 1_250, ater: 1_250, vid: minut(3) });
  await avraknad(bas.admin, { bord, spelare: a1, insats: 500, ater: 1_000, vid: minut(1) });
  await avraknad(bas.admin, { bord, spelare: a1, insats: 1_000, ater: 0, vid: minut(2) });
  await avraknad(bas.admin, { bord, spelare: a2, insats: 200_000, ater: 400_000, vid: minut(4) });
  // Startkrediten, en påfyllning och en runda som pågår är inga resultat.
  await bokford(bas, 'refill', 50_000);
  const pagaende = randomUUID();
  await laggInRunda(bas.admin, { bord, id: pagaende });
  await bokford(bas, 'stake', -4_000, pagaende);

  assert.deepEqual(await som(bas, a1, spelarhistorik), {
    valuta: 'SEK', rundor: 3, vunna: 1, forlorade: 1, insats: 2_750, ater: 2_250, netto: -500,
    senaste: { insats: 1_250, ater: 1_250, netto: 0, utfall: 'push', vid: minut(3) },
  });
  assert.equal((await som(bas, a1, spelarrundor)).length, 3);

  await avraknad(bas.admin, { bord, spelare: a1, insats: 4_000, ater: 0, vid: minut(5), rundaId: pagaende });
  assert.deepEqual(await som(bas, a1, spelarhistorik), {
    valuta: 'SEK', rundor: 4, vunna: 1, forlorade: 2, insats: 6_750, ater: 2_250, netto: -4_500,
    senaste: { insats: 4_000, ater: 0, netto: -4_000, utfall: 'loss', vid: minut(5) },
  });
});

test('två spelare i samma runda ser var sitt resultat, och ingen annans ändras', async (t) => {
  const bas = await rigga(t);
  await avraknad(bas.admin, { bord: ID.bord.bOppet, spelare: b1, insats: 700, ater: 1_000, vid: minut(1) });
  const andras = await som(bas, b1, spelarhistorik);
  assert.deepEqual([andras?.valuta, andras?.netto], ['EUR', 300]);

  const rundaId = await avraknad(bas.admin, { bord: ID.bord.oppet, spelare: a1, insats: 2_500, ater: 5_000, vid: minut(2) });
  const scout = ID.spelare.scout1;
  await avraknad(bas.admin, { bord: ID.bord.oppet, spelare: scout, insats: 1_000, ater: 0, vid: minut(2), rundaId });
  const runda = { rundaId, spelId: ID.spel.oppet, vid: minut(2) };
  const facit = [
    [a1, { insats: 2_500, ater: 5_000, netto: 2_500, valuta: 'SEK' }, 'win'],
    [scout, { insats: 1_000, ater: 0, netto: -1_000, valuta: 'SEK' }, 'loss'],
  ] as const;
  for (const [spelare, tal, utfall] of facit) {
    assert.deepEqual(await som(bas, spelare, spelarrundor), [{ ...runda, ...tal }]);
    const historik = await som(bas, spelare, spelarhistorik);
    assert.deepEqual([historik?.valuta, historik?.rundor, historik?.netto], [tal.valuta, 1, tal.netto]);
    assert.deepEqual([historik?.senaste?.netto, historik?.senaste?.utfall], [tal.netto, utfall]);
  }
  assert.deepEqual(await som(bas, b1, spelarhistorik), andras);

  // Valutan går inte att byta när det finns pengar i den. Därför har en spelare alltid bara en.
  await assert.rejects(bas.admin.query("UPDATE play.players SET currency = 'EUR' WHERE id = $1", [a1]));
  assert.equal((await som(bas, a1, spelarhistorik))?.valuta, 'SEK');
});

test('summorna bär inga id:n', async (t) => {
  const bas = await rigga(t);
  const rundor = [
    await avraknad(bas.admin, { bord: ID.bord.oppet, spelare: a1, insats: 1_000, ater: 2_500, vid: minut(1) }),
    await avraknad(bas.admin, { bord: ID.bord.oppet, spelare: a1, insats: 600, ater: 0, vid: minut(2) }),
    await avraknad(bas.admin, { bord: ID.bord.oppet, spelare: a2, insats: 10_000, ater: 100_000, vid: minut(3) }),
  ];
  const svar = await som(bas, a1, spelarhistorik);
  assert.deepEqual(svar, {
    valuta: 'SEK', rundor: 2, vunna: 1, forlorade: 1, insats: 1_600, ater: 2_500, netto: 900,
    senaste: { insats: 600, ater: 0, netto: -600, utfall: 'loss', vid: minut(2) },
  });
  const text = JSON.stringify(svar);
  for (const id of [...rundor, a1, a2, ID.bolag.a, ID.spel.oppet, ID.bord.oppet]) assert.ok(!text.includes(id), id);
  assert.doesNotMatch(text, /[0-9a-f]{8}-/);
});

test('utan rundor blir det nollor i spelarens valuta, och utan spelare inget svar', async (t) => {
  const bas = await rigga(t);
  const nollor = { rundor: 0, vunna: 0, forlorade: 0, insats: 0, ater: 0, netto: 0, senaste: null };
  assert.deepEqual(await som(bas, a1, spelarhistorik), { valuta: 'SEK', ...nollor });
  assert.deepEqual(await som(bas, b1, spelarhistorik), { valuta: 'EUR', ...nollor });
  assert.deepEqual(await som(bas, a1, spelarrundor), []);

  const okand = randomUUID();
  assert.equal(await som(bas, okand, spelarhistorik), null);
  assert.equal(await som(bas, okand, spelarkonto), null);
  assert.deepEqual(await som(bas, okand, spelarrundor), []);
});

test('rundorna kommer nyast först, och sidorna har varken dubbletter eller luckor', async (t) => {
  const bas = await rigga(t);
  const id = (nr: number): string => `00000000-0000-4000-8000-0000000009${nr}`;
  // 12, 13 och 14 ligger på samma millisekund, och läggs in i en annan ordning än de ska visas.
  const inlagda = [[13, 5], [11, 1], [15, 9], [12, 5], [16, 10], [14, 5]] as const;
  for (const [nr, tid] of inlagda) {
    await avraknad(bas.admin, { bord: ID.bord.oppet, spelare: a1, insats: nr, ater: 0, vid: minut(tid), rundaId: id(nr) });
    await avraknad(bas.admin, { bord: ID.bord.oppet, spelare: a2, insats: 999, ater: 0, vid: minut(tid), rundaId: id(nr) });
  }
  const facit = [16, 15, 14, 13, 12, 11];
  const alla = await som(bas, a1, spelarrundor);
  assert.deepEqual(alla.map((runda) => runda.insats), facit);
  assert.deepEqual(alla[0], {
    rundaId: id(16), spelId: ID.spel.oppet, insats: 16, ater: 0, netto: -16, valuta: 'SEK', vid: minut(10),
  });
  // Varje sidlängd lägger gränsen på ett nytt ställe bland de tre som delar tid.
  for (const antal of [1, 2, 3, 4, 5]) {
    const sett: number[] = [];
    let sida = await som(bas, a1, (tx, bevis) => spelarrundor(tx, bevis, { antal }));
    while (sida.length > 0 && sett.length <= facit.length) {
      assert.ok(sida.length <= antal);
      sett.push(...sida.map((runda) => runda.insats));
      const fore = sida.at(-1)!;
      sida = await som(bas, a1, (tx, bevis) => spelarrundor(tx, bevis, { antal, fore }));
    }
    assert.deepEqual(sett, facit, `sidor om ${antal}`);
  }
});

test('en sida är 50 rundor om inget sägs och aldrig mer än 100', async (t) => {
  const bas = await rigga(t);
  for (let nr = 0; nr < 101; nr += 1) {
    await avraknad(bas.admin, { bord: ID.bord.oppet, spelare: a1, insats: 100 + nr, ater: 0, vid: minut(nr) });
  }
  assert.equal((await som(bas, a1, spelarrundor)).length, 50);
  const flest = await som(bas, a1, (tx, bevis) => spelarrundor(tx, bevis, { antal: 100 }));
  assert.deepEqual([flest.length, flest[0]?.insats, flest.at(-1)?.insats], [100, 200, 101]);
  for (const antal of [0, -1, 101, 1.5, NaN, Infinity]) {
    await assert.rejects(som(bas, a1, (tx, bevis) => spelarrundor(tx, bevis, { antal })), RangeError, String(antal));
  }
  const fore = { vid: new Date(NaN), rundaId: randomUUID() };
  await assert.rejects(som(bas, a1, (tx, bevis) => spelarrundor(tx, bevis, { fore })), RangeError);
  assert.equal((await som(bas, a1, spelarhistorik))?.rundor, 101);
});

test('kontot är spelarens egen rad som den står just nu', async (t) => {
  const bas = await rigga(t);
  const konto = { id: a1, bolagId: ID.bolag.a, valuta: 'SEK', saldo: 100_000, status: 'active' };
  assert.deepEqual(await som(bas, a1, spelarkonto), konto);
  assert.deepEqual(await som(bas, b1, spelarkonto), { ...konto, id: b1, bolagId: ID.bolag.b, valuta: 'EUR' });
  await bas.admin.query("UPDATE play.players SET balance_minor = 1234, status = 'blocked' WHERE id = $1", [a1]);
  assert.deepEqual(await som(bas, a1, spelarkonto), { ...konto, saldo: 1_234, status: 'blocked' });
});
