// Spelets kedja: hashen är den gamla kodens, och en ändrad, saknad eller omnumrerad rad syns.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chainRow, GENESIS, verifyChain } from '../kedja.ts';
import type { Kedjerad } from '../typer.ts';
import { BORD, lagret, rigga } from './hjalp.ts';

// Räknade av den gamla kodens chainRow ur innehållet nedanför. Rättas aldrig för att ny kod ska bli grön.
const HASHAR = [
  '6b92c7734e55d040760622630a2e8c94cbc7deed60c0f435406985bfe92a56bf',
  '8c111c8a5fd41620beca868c191c7e9292d80501ef8e0443655ae621f39145d5',
  '7708fcb463c499248287ba25845328a2a801f91c4a7f4640c9d014bb177bea0e',
  'b3e267baa25eb124de3617b56389fe9588941f53410e1ae3e37731e7fec89038',
];
const INNEHALL: readonly Parameters<typeof chainRow>[1][] = [
  { room: 'bord-1', roundId: null, at: 1_760_000_000_000, parent: null, type: 'shoe.opened', payload: { shoeId: 'sko-1', commitment: 'a'.repeat(64) } },
  {
    room: 'bord-1', roundId: 'runda-1', at: 1_760_000_000_250, parent: 1, type: 'engine.start',
    payload: { z: 1, a: { ä: 'å"ö', c: [null, true, 0.5] }, draws: [12, 51, 3] },
  },
  { room: 'bord-2', roundId: null, at: 1_760_000_001_000, parent: null, type: 'command.leave', payload: [] },
  { room: 'bord-1', roundId: 'runda-1', at: 1_760_000_009_999, parent: 2, type: 'round.settled', payload: { results: [], borta: undefined, tom: null } },
];

function kedjan(innehall = INNEHALL): Kedjerad[] {
  let fore = GENESIS;
  return innehall.map((rad, i) => {
    const ny = chainRow(fore, rad);
    fore = ny.hash;
    return { ...rad, ...ny, seq: i + 1 };
  });
}

test('raderna får samma text och samma hash som i den gamla koden', () => {
  const rader = kedjan();
  assert.deepEqual(rader.map(({ hash }) => hash), HASHAR);
  assert.deepEqual(rader.map(({ previousHash }) => previousHash), [GENESIS, ...HASHAR.slice(0, 3)]);
  assert.equal(rader[1]!.payload, '{"z":1,"a":{"ä":"å\\"ö","c":[null,true,0.5]},"draws":[12,51,3]}');
  assert.equal(rader[3]!.payload, '{"results":[],"tom":null}');
  assert.deepEqual(verifyChain(rader), { ok: true, head: { seq: 4, hash: HASHAR[3] } });
  assert.deepEqual(verifyChain([]), { ok: true, head: null });
});

test('varje fält i en rad ingår i hashen', () => {
  const andringar: Partial<Kedjerad>[] = [
    { room: 'bord-2' }, { roundId: null }, { at: 1_760_000_000_251 }, { parent: null }, { type: 'engine.act' },
    { payload: '{"a":{"ä":"å\\"ö","c":[null,true,0.5]},"z":1,"draws":[12,51,3]}' }, { hash: HASHAR[0]! },
  ];
  for (const andring of andringar) {
    const rader = kedjan();
    rader[1] = { ...rader[1]!, ...andring };
    assert.deepEqual(verifyChain(rader), { ok: false, seq: 2, reason: 'hash mismatch' }, JSON.stringify(andring));
  }
});

test('en rad som saknas eller har fått ett annat nummer är ett hopp', () => {
  const rader = kedjan();
  assert.deepEqual(verifyChain(rader.toSpliced(1, 1)), { ok: false, seq: 3, reason: 'sequence gap' });
  assert.deepEqual(verifyChain(rader.slice(1)), { ok: false, seq: 2, reason: 'sequence gap' });
  // Numret ingår inte i hashen, så bara följden visar det.
  assert.deepEqual(verifyChain(rader.map((rad) => ({ ...rad, seq: rad.seq + 1 }))), { ok: false, seq: 2, reason: 'sequence gap' });
  assert.deepEqual(verifyChain(rader.map((rad) => (rad.seq === 4 ? { ...rad, seq: 5 } : rad))), { ok: false, seq: 5, reason: 'sequence gap' });
});

test('en rad med fel föregångare upptäcks, och en del av kedjan prövas mot hashen före den', () => {
  const rader = kedjan();
  const annan = kedjan([INNEHALL[2]!, ...INNEHALL.slice(1)]);
  assert.deepEqual(verifyChain([rader[0]!, ...annan.slice(1)]), { ok: false, seq: 2, reason: 'previous hash mismatch' });
  assert.deepEqual(verifyChain(rader.slice(2), HASHAR[1]), { ok: true, head: { seq: 4, hash: HASHAR[3] } });
  assert.deepEqual(verifyChain(rader.slice(2), HASHAR[0]), { ok: false, seq: 3, reason: 'previous hash mismatch' });
});

test('lagret prövar hela kedjan i databasen, också i skarven mellan två omgångar', async (t) => {
  const { admin, som } = await rigga(t);
  const { audit } = lagret(som('spelserver'));
  assert.deepEqual(await audit.verifyChain(), { ok: true, head: null });
  const rader = kedjan(Array.from({ length: 1002 }, (_, i) => ({ ...INNEHALL[0]!, room: BORD, payload: { shoeId: `sko-${i}`, commitment: '' } })));
  await admin.query(
    `INSERT INTO play.table_audit (table_id, seq, at_ms, type, payload, previous_hash, hash)
     SELECT r.room, r.seq, r.at, r.type, r.payload, r."previousHash", r.hash
     FROM json_to_recordset($1::json) AS r (room uuid, seq bigint, at bigint, type text, payload text, "previousHash" text, hash text)`,
    [JSON.stringify(rader)],
  );
  assert.deepEqual(await audit.verifyChain(), { ok: true, head: { seq: 1002, hash: rader.at(-1)!.hash } });
  // Raderna är fasta för spelservern. Den som har stängt av skyddet syns ändå här.
  await admin.query('ALTER TABLE play.table_audit DISABLE TRIGGER append_only');
  await admin.query('UPDATE play.table_audit SET seq = seq + 10 WHERE seq > 1000');
  assert.deepEqual(await audit.verifyChain(), { ok: false, seq: 1011, reason: 'sequence gap' });
  await admin.query('UPDATE play.table_audit SET seq = seq - 10 WHERE seq > 1000');
  await admin.query(`UPDATE play.table_audit SET payload = '{}' WHERE seq = 1001`);
  assert.deepEqual(await audit.verifyChain(), { ok: false, seq: 1001, reason: 'hash mismatch' });
});
