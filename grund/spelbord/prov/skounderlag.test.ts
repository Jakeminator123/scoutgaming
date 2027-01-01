// Underlaget till ett skobevis, läst ur databasen som spelservern.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Databaspool, Las } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import { chainRow, GENESIS, verifyChain } from '../kedja.ts';
import { lasSkounderlag } from '../skounderlag.ts';
import type { Kedjerad } from '../typer.ts';
import { rigga, riggaRiktig } from './hjalp.ts';

const { oppet, bOppet } = ID.bord;
const START = 1_700_000_000_123;
const id = (nr: number): string => `00000000-0000-4000-a000-${nr.toString(16).padStart(12, '0')}`;
const atagande = (nr: number): string => nr.toString(16).padStart(64, '0');

/** Nycklarna står inte i bokstavsordning, så att en omsortering syns. */
const BEVIS = { version: 2, shoeId: id(1), nonce: 'a'.repeat(64), draws: [{ position: 1, kind: 'burn', card: { r: '10', s: '♠', serial: 9 } }], closed: true };
const BEVISTEXT = JSON.stringify(BEVIS);

type Sko = { nr: number; bord?: string; oppnad?: number; stangd?: number; bevis?: string };
async function laggSkor(admin: Databaspool, skor: readonly Sko[]): Promise<void> {
  const rader = skor.map(({ nr, bord = oppet, oppnad = START + nr, stangd = null, bevis = null }) => ({
    id: id(nr), table_id: bord, commitment: atagande(nr), oppnad, stangd, bevis,
  }));
  await admin.query(
    `INSERT INTO play.shoes (id, table_id, commitment, opened_at, closed_at, proof)
     SELECT id, table_id, commitment, to_timestamp(oppnad / 1000.0), to_timestamp(stangd / 1000.0), bevis::json
     FROM json_to_recordset($1::json) AS r(id uuid, table_id uuid, commitment text, oppnad bigint, stangd bigint, bevis text)`,
    [JSON.stringify(rader)],
  );
}

/** sko är skons nummer i laggSkor. Det blir kolumnen shoe_id, som inte hör till det som läses. */
type Handelse = { room?: string; parent?: number | null; type?: string; payload?: unknown; sko?: number };
/** Skriver en hel kedja från första raden, och ger den som den ska läsas. Raden med numret struken skrivs aldrig. */
async function laggKedja(admin: Databaspool, handelser: readonly Handelse[], struken?: number): Promise<Kedjerad[]> {
  let fore: string = GENESIS;
  const kedja = handelser.map(({ room = oppet, parent = null, type = 'player.ready', payload = {} }, index): Kedjerad => {
    const rad = { room, roundId: null, at: START + index, parent, type };
    const klar = chainRow(fore, { ...rad, payload });
    fore = klar.hash;
    return { seq: index + 1, ...rad, ...klar };
  });
  await admin.query(
    `INSERT INTO play.table_audit (table_id, seq, shoe_id, at_ms, parent_seq, type, payload, previous_hash, hash)
     SELECT room, seq, sko, at, parent, type, payload, "previousHash", hash
     FROM json_to_recordset($1::json) AS r(room uuid, seq bigint, sko uuid, at bigint, parent bigint, type text, payload text, "previousHash" text, hash text)`,
    [JSON.stringify(kedja.flatMap((rad, index) => {
      const nr = handelser[index]?.sko;
      return rad.seq === struken ? [] : [{ ...rad, sko: nr === undefined ? null : id(nr) }];
    }))],
  );
  return kedja;
}

/** Sko 1 mitt i en kedja: rad 3 till 14. Sko 2 tar över efter den, och sko 3 ligger på ett annat bord hela tiden. */
const MITT_I: readonly Handelse[] = [
  {},
  { room: bOppet, type: 'shoe.opened', sko: 3 },
  { payload: { orsak: 'den första starten' } },
  { room: bOppet },
  { type: 'round.started', payload: { triggerEvent: 3 } },
  { type: 'shoe.opened', sko: 1 },
  { type: 'engine.start', parent: 3, sko: 1 },
  { room: bOppet, type: 'engine.start', parent: 4, sko: 3 },
  { payload: { orsak: 'starten som stänger skon' } },
  { type: 'round.started', payload: { triggerEvent: 9 } },
  { type: 'shoe.closed', parent: 9, sko: 1 },
  // Ett annat bords start efter stängningen är inte den som stängde skon.
  { room: bOppet, type: 'engine.start', parent: 4, sko: 3 },
  { type: 'shoe.opened', sko: 2 },
  { type: 'engine.start', parent: 9, sko: 2 },
  { type: 'presentation.plan', parent: 14 },
  { type: 'engine.start', parent: 15, sko: 2 },
  { room: bOppet },
];
const SKOR_MITT_I: readonly Sko[] = [{ nr: 1, stangd: START + 5_000, bevis: BEVISTEXT }, { nr: 2 }, { nr: 3, bord: bOppet }];

/** Skickar frågorna vidare och sparar deras text. */
const medhor = (db: Las, fragor: string[]): Las => ({
  query(sql, varden) {
    fragor.push(sql);
    return db.query(sql, varden);
  },
});

// Två drivrutiner tolkar json, så det här fallet körs mot båda databaserna.
for (const [databas, uppstallning] of [['PGlite', rigga], ['PostgreSQL', riggaRiktig]] as const) {
  test(`den valda skon, skorna och stycket läses som de skrevs, och beviset behåller texten som hashas (${databas})`, async (t) => {
    const { admin, som } = await uppstallning(t);
    await laggSkor(admin, [{ nr: 1, stangd: START + 5_000, bevis: BEVISTEXT }, { nr: 2 }]);
    const kedja = await laggKedja(admin, [
      { payload: { tecken: '♥ "å"\n', b: 1, a: 2 } },
      { parent: 1, type: 'shoe.closed', payload: { shoeId: id(1) }, sko: 1 },
    ]);
    const vald = { shoeId: id(1), room: oppet, commitment: atagande(1), openedAt: START + 1, closedAt: START + 5_000, proof: BEVIS };
    const oppen = { shoeId: id(2), room: oppet, commitment: atagande(2), openedAt: START + 2, closedAt: null, proof: null };

    const underlag = await lasSkounderlag(som('spelserver'), oppet, id(1));
    // Den nyaste skon först. Beviset ligger bara i den valda skon.
    assert.deepEqual(underlag, { skor: [oppen, { ...vald, proof: null }], vald, kedja, rader: 2 });
    assert.equal(JSON.stringify(underlag.vald?.proof), BEVISTEXT);
    assert.equal(verifyChain(underlag.kedja).ok, true);
    // En öppen sko har inget mer än sitt åtagande.
    assert.deepEqual((await lasSkounderlag(som('spelserver'), oppet, id(2)))?.vald, oppen);
  });
}

test('utan vald sko kommer listan, och en okänd sko eller ett okänt bord ger null', async (t) => {
  const { admin, som } = await rigga(t);
  const db = som('spelserver');
  assert.deepEqual(await lasSkounderlag(db, oppet), { skor: [], vald: null, kedja: [], rader: 0 });
  await laggSkor(admin, [{ nr: 1 }]);
  const utanVal = await lasSkounderlag(db, oppet);
  assert.deepEqual([utanVal?.skor.map((sko) => sko.shoeId), utanVal?.vald], [[id(1)], null]);
  assert.equal(await lasSkounderlag(db, oppet, id(99)), null);
  assert.equal(await lasSkounderlag(db, id(99)), null);
});

test('högst 50 skor kommer med, de nyaste först, och en äldre går ändå att välja', async (t) => {
  const { admin, som } = await rigga(t);
  await laggSkor(admin, Array.from({ length: 52 }, (_, index) => ({ nr: index + 1 })));
  const underlag = await lasSkounderlag(som('spelserver'), oppet, id(1));
  assert.deepEqual(underlag?.skor.map((sko) => sko.shoeId), Array.from({ length: 50 }, (_, index) => id(52 - index)));
  assert.equal(underlag?.vald?.shoeId, id(1));
});

test('stycket börjar vid orsaken före shoe.opened och slutar vid nästa betalda start, med alla bords rader däremellan', async (t) => {
  const { admin, som } = await rigga(t);
  await laggSkor(admin, SKOR_MITT_I);
  const kedja = await laggKedja(admin, MITT_I);
  const underlag = await lasSkounderlag(som('spelserver'), oppet, id(1));
  assert.ok(underlag);
  assert.deepEqual(underlag.kedja, kedja.slice(2, 14));
  assert.equal(underlag.rader, 12);
  // Stycket går att räkna om för sig. Utan de andra bordens rader går det inte, så varje rad säger sitt bord.
  assert.equal(verifyChain(underlag.kedja, underlag.kedja[0]?.previousHash).ok, true);
  const egna = underlag.kedja.filter((rad) => rad.room === oppet);
  assert.equal(egna.length, 9);
  assert.equal(verifyChain(egna, egna[0]?.previousHash).ok, false);
});

test('en struken första rad syns: stycket är kortare än antalet', async (t) => {
  const { admin, som } = await rigga(t);
  await laggSkor(admin, SKOR_MITT_I);
  const kedja = await laggKedja(admin, MITT_I, 3);
  const underlag = await lasSkounderlag(som('spelserver'), oppet, id(1));
  assert.deepEqual([underlag?.kedja, underlag?.rader], [kedja.slice(3, 14), 12]);
});

test('listan frågar aldrig efter kedjan, och en öppen sko läser ingen', async (t) => {
  const { admin, som } = await rigga(t);
  await laggSkor(admin, SKOR_MITT_I);
  await laggKedja(admin, MITT_I);
  const las = async (skoId?: string) => {
    const fragor: string[] = [];
    const underlag = await lasSkounderlag(medhor(som('spelserver'), fragor), oppet, skoId);
    return { rader: underlag?.rader, lasta: underlag?.kedja.length, kedjan: fragor.map((sql) => /table_audit/i.test(sql)) };
  };
  assert.deepEqual(await las(), { rader: 0, lasta: 0, kedjan: [false] });
  assert.deepEqual(await las(id(1)), { rader: 12, lasta: 12, kedjan: [true] });
  const oppen = await las(id(2));
  assert.deepEqual([oppen.rader, oppen.lasta], [0, 0]);
});

test('ett stycke över taket ger de första 10 000 raderna och det riktiga antalet, så att en avkortad läsning syns', async (t) => {
  const { admin, som } = await rigga(t);
  await laggSkor(admin, [{ nr: 1, stangd: START + 5_000, bevis: BEVISTEXT }]);
  await laggKedja(admin, [
    {}, { type: 'shoe.opened', sko: 1 }, ...Array.from({ length: 9_999 }, () => ({})), { type: 'shoe.closed', sko: 1 }, {},
  ]);
  const underlag = await lasSkounderlag(som('spelserver'), oppet, id(1));
  assert.ok(underlag);
  assert.deepEqual([underlag.kedja.length, underlag.kedja[0]?.seq, underlag.kedja.at(-1)?.seq, underlag.rader], [10_000, 2, 10_001, 10_001]);
});

test('ett annat bords sko följer aldrig med, och går inte att välja', async (t) => {
  const { admin, som } = await rigga(t);
  const db = som('spelserver');
  await laggSkor(admin, [{ nr: 1 }, { nr: 2, bord: bOppet, stangd: START + 5_000, bevis: BEVISTEXT }]);
  await laggKedja(admin, [{ type: 'shoe.opened', sko: 1 }, { room: bOppet, type: 'shoe.closed', sko: 2 }]);
  assert.equal(await lasSkounderlag(db, oppet, id(2)), null);
  for (const skoId of [undefined, id(1)]) assert.deepEqual((await lasSkounderlag(db, oppet, skoId))?.skor.map((sko) => sko.room), [oppet]);
});
