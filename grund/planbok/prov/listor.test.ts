// Spelarlistan, antalet och pengajournalen, lästa som webben.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { type Lasbevis, type Lasomfang, transaktion, type Tx } from '@scout/grund-databas';
import { ID, NU } from '@scout/prov-fixtur';
import { antalSpelare, pengajournal, spelarlista } from '../rapport.ts';
import { avraknad, lasbevis, type Provbas, rigga } from './hjalp.ts';

const { a1, a2, b1 } = ID.spelare;
const ALLA: Lasomfang = { slag: 'alla' };
const BOLAG_A: Lasomfang = { slag: 'bolag', bolagId: ID.bolag.a };
const SKAPAD = new Date(NU.getTime() - 86_400_000);
const FEL_ANTAL = [0, -1, 1.5, NaN, Infinity];

const som = <T>(bas: Provbas, omfang: Lasomfang, las: (tx: Tx, bevis: Lasbevis) => Promise<T>): Promise<T> =>
  transaktion(bas.som('webb'), (tx) => las(tx, lasbevis(tx, omfang, 'spelare.lasa')), { lage: 'las' });

/** Fler spelare i bolag A. Var och en är en sekund nyare än den förra. */
const flerSpelare = (bas: Provbas, antal: number) =>
  transaktion(bas.admin, async (tx) => {
    const id = "('00000000-0000-4000-9000-' || lpad(nr::text, 12, '0'))::uuid";
    const nummer = `generate_series(1, ${antal}) AS nr`;
    await tx.query(`INSERT INTO identity.accounts (id, role, display_name) SELECT ${id}, 'player', 'Spelare ' || nr FROM ${nummer}`);
    await tx.query(
      `INSERT INTO play.players (id, operator_id, currency, balance_minor, created_at)
       SELECT ${id}, $1::uuid, 'SEK', 0, $2::timestamptz + nr * interval '1 second' FROM ${nummer}`,
      [ID.bolag.a, NU.toISOString()],
    );
  });

const pafyllningar = (bas: Provbas, spelarId: string, antal: number) =>
  bas.admin.query(
    `INSERT INTO play.ledger (player_id, kind, amount_minor, balance_after_minor, currency, source_key, source_fingerprint, at)
     SELECT $1::uuid, 'refill', nr, 100000 + nr, 'SEK', 'prov:' || $1 || nr, repeat('0', 64), $3::timestamptz
     FROM generate_series(1, $2::integer) AS nr`,
    [spelarId, antal, NU.toISOString()],
  );

test('listan bär spelarens pengar och läge men inga kontouppgifter', async (t) => {
  const bas = await rigga(t);
  const { rader, fler } = await som(bas, ALLA, spelarlista);
  assert.equal(fler, false);
  assert.deepEqual(rader.map((rad) => rad.id).sort(), Object.values(ID.spelare).sort());
  assert.deepEqual(rader.find((rad) => rad.id === b1), {
    id: b1, bolagId: ID.bolag.b, valuta: 'EUR', saldo: 100_000, status: 'active', skapad: SKAPAD,
  });
  // Varken namn, inloggning, hash eller något om lösenordet.
  for (const rad of rader) assert.deepEqual(Object.keys(rad), ['id', 'bolagId', 'valuta', 'saldo', 'status', 'skapad']);
});

test('bolagets lista och antal gäller bara dess egna spelare', async (t) => {
  const bas = await rigga(t);
  const ids = async (omfang: Lasomfang, spelarIds?: readonly string[]) =>
    (await som(bas, omfang, (tx, bevis) => spelarlista(tx, bevis, spelarIds && { spelarIds }))).rader.map((rad) => rad.id).sort();
  assert.deepEqual(await ids(BOLAG_A), [a1, a2]);
  assert.equal(await som(bas, BOLAG_A, antalSpelare), 2);
  assert.equal(await som(bas, ALLA, antalSpelare), 8);
  // Urvalet gäller inom beviset. En tom lista är ingen spelare, inte alla.
  assert.deepEqual(await ids(BOLAG_A, [a1, b1]), [a1]);
  assert.deepEqual(await ids(ALLA, [a1, b1]), [a1, b1]);
  for (const omfang of [BOLAG_A, ALLA]) assert.deepEqual(await ids(omfang, []), []);
  // Ett bevis som tappat sitt bolag visar ingen, aldrig alla.
  const utanBolag = { slag: 'bolag' } as Lasomfang;
  assert.deepEqual(await ids(utanBolag), []);
  assert.equal(await som(bas, utanBolag, antalSpelare), 0);
  assert.deepEqual((await som(bas, utanBolag, pengajournal)).rader, []);
});

test('spelarlistan är nyast först, högst 500, och säger till när den är avkortad', async (t) => {
  const bas = await rigga(t);
  await flerSpelare(bas, 498);
  const hela = await som(bas, BOLAG_A, spelarlista);
  assert.deepEqual([hela.rader.length, hela.fler], [500, false]);
  assert.deepEqual(hela.rader.slice(-2).map((rad) => rad.id), [a2, a1], 'samma tid sorteras på id');
  const tider = hela.rader.map((rad) => rad.skapad.getTime());
  assert.deepEqual(tider, tider.toSorted((x, y) => y - x));

  // En spelare till: den äldsta faller bort, och svaret säger det.
  await transaktion(bas.admin, async (tx) => {
    const id = randomUUID();
    await tx.query("INSERT INTO identity.accounts (id, role, display_name) VALUES ($1, 'player', 'Spelare 501')", [id]);
    await tx.query("INSERT INTO play.players (id, operator_id, currency, created_at) VALUES ($1, $2, 'SEK', $3)", [
      id, ID.bolag.a, new Date(NU.getTime() + 86_400_000).toISOString(),
    ]);
  });
  const avkortad = await som(bas, BOLAG_A, spelarlista);
  assert.deepEqual([avkortad.rader.length, avkortad.fler], [500, true]);
  assert.deepEqual([avkortad.rader.at(-1)?.id, avkortad.rader.some((rad) => rad.id === a1)], [a2, false]);
  assert.equal(await som(bas, BOLAG_A, antalSpelare), 501);

  const kort = (antal: number) => som(bas, BOLAG_A, (tx, bevis) => spelarlista(tx, bevis, { spelarIds: [a1, a2], antal }));
  assert.deepEqual([(await kort(2)).fler, (await kort(1)).fler, (await kort(1)).rader.length], [false, true, 1]);
  for (const antal of [...FEL_ANTAL, 501]) await assert.rejects(kort(antal), RangeError, String(antal));
});

test('pengajournalen har bara rörelser på saldot, nyast först', async (t) => {
  const bas = await rigga(t);
  await pafyllningar(bas, a1, 2);
  // En förlorad runda är ingen rörelse. Den står i spelarens rundor och i rapporten.
  await avraknad(bas.admin, { bord: ID.bord.oppet, spelare: a1, insats: 77_700, ater: 0, vid: NU });
  const { rader, fler } = await som(bas, BOLAG_A, pengajournal);
  const start = { slag: 'start_credit', belopp: 100_000, saldoEfter: 100_000, valuta: 'SEK', vid: SKAPAD };
  const pafylld = { spelarId: a1, slag: 'refill', valuta: 'SEK', vid: NU };
  assert.deepEqual(rader, [
    { ...pafylld, belopp: 2, saldoEfter: 100_002 },
    { ...pafylld, belopp: 1, saldoEfter: 100_001 },
    { spelarId: a2, ...start },
    { spelarId: a1, ...start },
  ]);
  assert.equal(fler, false);
  // Databasen tar bara emot pengaslag. Rundor och skor har egna tabeller.
  await assert.rejects(
    bas.admin.query(
      `INSERT INTO play.ledger (player_id, kind, amount_minor, balance_after_minor, currency, source_key, source_fingerprint)
       VALUES ($1, 'blackjack_round', 1, 1, 'SEK', 'prov:runda', repeat('0', 64))`,
      [a1],
    ),
    { code: '23514' },
  );
});

test('pengajournalen för en spelare stannar inom beviset, har högst 100 rader och säger till när den är avkortad', async (t) => {
  const bas = await rigga(t);
  const journal = (omfang: Lasomfang, i: { spelarId?: string; antal?: number }) =>
    som(bas, omfang, (tx, bevis) => pengajournal(tx, bevis, i));
  assert.deepEqual((await journal(BOLAG_A, { spelarId: a2 })).rader.map((rad) => rad.spelarId), [a2]);
  assert.deepEqual((await journal(BOLAG_A, { spelarId: b1 })).rader, [], 'ett annat bolags spelare');
  assert.equal((await journal(ALLA, { spelarId: b1 })).rader.length, 1);

  await pafyllningar(bas, a1, 99);
  const hela = await journal(BOLAG_A, { spelarId: a1 });
  assert.deepEqual([hela.rader.length, hela.fler, hela.rader.at(-1)?.slag], [100, false, 'start_credit']);
  const allas = await journal(BOLAG_A, {});
  assert.deepEqual([allas.rader.length, allas.fler, allas.rader[0]?.belopp], [100, true, 99]);
  for (const antal of [...FEL_ANTAL, 101]) await assert.rejects(journal(BOLAG_A, { antal }), RangeError, String(antal));
});
