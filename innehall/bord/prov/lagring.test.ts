// Borden och tillbehören mot databasen, som rollen studio. Superanvändaren lägger bara in filer och läser facit.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { type Databaspool, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { nyPglite } from '@scout/prov-databas';
import { BORDEN } from '../filtar.ts';
import type { Bord, Tillbehor } from '../format.ts';
import { sparaBord, sparaTillbehor, type Sparat } from '../lagring.ts';
import { MATT } from '../matt.ts';

const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000${nr}`;
const BORD: Bord = { ...BORDEN[0], id: nyttId(2001) };
const SKO: Tillbehor = { id: nyttId(2002), namn: 'Svart sko', slag: 'sko', form: MATT.form };
const KAMEROR = ['kamera-1', 'kamera-2'];
const FIL = { bordet: nyttId(2010), skon: nyttId(2011), raderad: nyttId(2012), bakgrund: nyttId(2013) };

async function medFiler(t: TestContext): Promise<{ pool: Databaspool; spara: (gor: (tx: Tx) => Promise<Sparat>) => Promise<Sparat> }> {
  const { pool, som } = await nyPglite(t);
  for (const [vad, id] of Object.entries(FIL)) {
    await pool.query(
      `INSERT INTO studio.assets (id, kind, store, path, sha256, bytes, content_type, delete_requested_at)
      VALUES ($1, $2, 'public', $3, $4, 1, 'model/gltf-binary', $5)`,
      [id, vad === 'bakgrund' ? 'bakgrunder' : 'bord', `prov/${vad}`, 'a'.repeat(64), vad === 'raderad' ? new Date(0) : null],
    );
  }
  const studio = som('studio');
  return { pool, spara: (gor) => transaktion(studio, gor) };
}

const medKod = (kod: string, status: number) => (fel: unknown): boolean =>
  fel instanceof SakertFel && fel.kod === kod && fel.status === status;
const OGILTIGT = medKod('ogiltigt', 422);
const INAKTUELL = medKod('inaktuell', 409);
const SAKNAS = medKod('saknas', 404);

test('ett bord sparas med måtten och filen, och samma bord en gång till är ingen ny rad', async (t) => {
  const { pool, spara } = await medFiler(t);
  assert.equal(await spara((tx) => sparaBord(tx, BORD, { fil: FIL.bordet })), 'ny');
  assert.equal(await spara((tx) => sparaBord(tx, BORD, { fil: FIL.bordet })), 'fanns');
  const { rows } = await pool.query('SELECT * FROM studio.table_designs');
  assert.equal(rows.length, 1);
  const { created_at: _, ...rad } = rows[0]!;
  assert.deepEqual(rad, {
    id: BORD.id, label: BORD.namn, table_shape: BORD.form, felt: BORD.filt, print: BORD.tryck, surface: BORD.tra,
    measures: structuredClone(MATT), asset_id: FIL.bordet, replaces_id: null, created_by: null,
  });
});

test('de fyra borden som alltid finns går att spara utan fil, två gånger i samma transaktion', async (t) => {
  const { pool, spara } = await medFiler(t);
  for (const [nr, bord] of BORDEN.entries()) {
    const med = { ...bord, id: nyttId(2100 + nr) };
    await spara(async (tx) => {
      assert.equal(await sparaBord(tx, med), 'ny', bord.namn);
      return sparaBord(tx, med);
    });
  }
  const { rows } = await pool.query('SELECT label, asset_id FROM studio.table_designs ORDER BY id');
  assert.deepEqual(rows, BORDEN.map(({ namn }) => ({ label: namn, asset_id: null })));
});

test('annat innehåll på samma bord nekas, ett fält i taget, och raden står kvar', async (t) => {
  const { pool, spara } = await medFiler(t);
  await spara((tx) => sparaBord(tx, BORD));
  for (const andrat of [{ namn: 'Annat' }, { filt: '#000000' }, { tryck: '#000000' }, { tra: '#000000' }]) {
    await assert.rejects(spara((tx) => sparaBord(tx, { ...BORD, ...andrat })), INAKTUELL, Object.keys(andrat)[0]);
  }
  await assert.rejects(spara((tx) => sparaBord(tx, BORD, { fil: FIL.bordet })), INAKTUELL, 'filen');
  const { rows } = await pool.query('SELECT label, felt, print, surface, asset_id FROM studio.table_designs');
  assert.deepEqual(rows, [{ label: BORD.namn, felt: BORD.filt, print: BORD.tryck, surface: BORD.tra, asset_id: null }]);
  // En rad bär måtten den sparades med. Har de ändrats sedan dess är det ett annat bord.
  const aldre = nyttId(2003);
  await pool.query(
    `INSERT INTO studio.table_designs (id, label, table_shape, felt, print, surface, measures)
    SELECT $1, label, table_shape, felt, print, surface, jsonb_set(measures, '{version}', '"bord-0"') FROM studio.table_designs`,
    [aldre],
  );
  await assert.rejects(spara((tx) => sparaBord(tx, { ...BORD, id: aldre })), INAKTUELL, 'måtten');
});

test('tillbehör av alla tre slagen sparas, och annat innehåll på samma id nekas', async (t) => {
  const { pool, spara } = await medFiler(t);
  const alla = (['sko', 'slask', 'stol'] as const).map((slag, nr): Tillbehor => ({ ...SKO, id: nyttId(2200 + nr), namn: `Provets ${slag}`, slag }));
  for (const svar of ['ny', 'fanns'] as const) {
    for (const del of alla) assert.equal(await spara((tx) => sparaTillbehor(tx, del, { kameror: KAMEROR, fil: FIL.skon })), svar, del.slag);
  }
  const { rows } = await pool.query('SELECT id, kind AS slag, label AS namn, table_shape AS form, cameras, asset_id FROM studio.table_props ORDER BY id');
  assert.deepEqual(rows, alla.map((del) => ({ ...del, cameras: KAMEROR, asset_id: FIL.skon })));

  const skon = alla[0]!;
  const val = { kameror: KAMEROR, fil: FIL.skon };
  for (const andrat of [{ namn: 'Annan' }, { slag: 'slask' as const }, { form: 'annan' }]) {
    await assert.rejects(spara((tx) => sparaTillbehor(tx, { ...skon, ...andrat }, val)), INAKTUELL, Object.keys(andrat)[0]);
  }
  await assert.rejects(spara((tx) => sparaTillbehor(tx, skon, { ...val, kameror: ['kamera-1'] })), INAKTUELL, 'kamerorna');
  await assert.rejects(spara((tx) => sparaTillbehor(tx, skon, { kameror: KAMEROR })), INAKTUELL, 'filen');
});

test('en brist nekas innan databasen får en fråga, så att transaktionen går att använda efteråt', async (t) => {
  const { pool, spara } = await medFiler(t);
  const felaktiga: readonly [string, (tx: Tx) => Promise<Sparat>][] = [
    ['färgen', (tx) => sparaBord(tx, { ...BORD, filt: 'grön' })],
    ['ett id som inte är databasens', (tx) => sparaBord(tx, BORDEN[0])],
    ['en form utan mått', (tx) => sparaBord(tx, { ...BORD, form: 'oval' })],
    ['namnet', (tx) => sparaTillbehor(tx, { ...SKO, namn: '' }, { kameror: KAMEROR })],
    ['tillbehörets id', (tx) => sparaTillbehor(tx, { ...SKO, id: 'sko' }, { kameror: KAMEROR })],
    ['ingen kamera', (tx) => sparaTillbehor(tx, SKO, { kameror: [] })],
    ['en kamera utan namn', (tx) => sparaTillbehor(tx, SKO, { kameror: ['kamera-1', ''] })],
    ['tretton kameror', (tx) => sparaTillbehor(tx, SKO, { kameror: Array.from({ length: 13 }, (_, nr) => `kamera-${nr}`) })],
  ];
  for (const [vad, gor] of felaktiga) {
    const svar = await spara(async (tx) => {
      await assert.rejects(gor(tx), OGILTIGT, vad);
      return sparaBord(tx, BORD);
    });
    assert.equal(svar, vad === 'färgen' ? 'ny' : 'fanns', vad);
  }
  assert.deepEqual((await pool.query('SELECT id FROM studio.table_props')).rows, []);
});

test('en raderad fil, en okänd fil och en fil av fel slag nekas, och ingen rad blir kvar', async (t) => {
  const { pool, spara } = await medFiler(t);
  for (const fil of [FIL.raderad, FIL.bakgrund, nyttId(2099)]) {
    await assert.rejects(spara((tx) => sparaBord(tx, BORD, { fil })), SAKNAS, fil);
    await assert.rejects(spara((tx) => sparaTillbehor(tx, SKO, { kameror: KAMEROR, fil })), SAKNAS, fil);
  }
  const { rows } = await pool.query('SELECT id FROM studio.table_designs UNION ALL SELECT id FROM studio.table_props');
  assert.deepEqual(rows, []);
});
