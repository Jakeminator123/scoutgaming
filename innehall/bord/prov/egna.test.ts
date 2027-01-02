// Utvecklarens egna bord mot databasen, som rollen studio. Superanvändaren lägger bara in filer och konton och läser facit.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import type { Bord } from '../format.ts';
import { HOGSTA_BORDSFIL } from '../kontroll.ts';
import { harEgetBord, lasSparatBord, sparaBord, sparaEgetBord } from '../lagring.ts';
import { MATT } from '../matt.ts';

const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000${nr}`;
const avtryck = (tecken: string): string => tecken.repeat(64);
const [ANNA, BO] = [nyttId(6001), nyttId(6002)];
const FIL = {
  bordet: nyttId(6010), annan: nyttId(6011), raderad: nyttId(6012), bakgrund: nyttId(6013), privat: nyttId(6014), repo: nyttId(6015),
  stor: nyttId(6016),
};
const SHA = { bordet: avtryck('a'), annan: avtryck('b') };
const BORD: Bord = { id: nyttId(6101), namn: 'Provbordet', form: MATT.form, filt: '#102030', tryck: '#405060', tra: '#708090' };
const MED_FIL = { fil: FIL.bordet, skapadAv: ANNA };
const UTAN_FIL = { fil: null, skapadAv: ANNA };

async function laggInUnderlag(admin: Databaspool): Promise<void> {
  for (const [nr, id] of [ANNA, BO].entries()) {
    await admin.query(`INSERT INTO identity.accounts (id, role, display_name) VALUES ($1, 'developer', $2)`, [id, `Provperson ${'AB'[nr]}`]);
  }
  for (const [vad, id] of Object.entries(FIL)) {
    await admin.query(
      `INSERT INTO studio.assets (id, kind, store, path, sha256, bytes, content_type, delete_requested_at)
      VALUES ($1, $2, $3, $4, $5, $6, 'model/gltf-binary', $7)`,
      [
        id, vad === 'bakgrund' ? 'bakgrunder' : 'bord', { privat: 'blob', repo: 'repo' }[vad] ?? 'public', `prov/${vad}`,
        SHA[vad as keyof typeof SHA] ?? avtryck('c'), HOGSTA_BORDSFIL + (vad === 'stor' ? 1 : 0), vad === 'raderad' ? new Date(0) : null,
      ],
    );
  }
}

async function medFiler(t: TestContext) {
  const { pool, som } = await nyPglite(t);
  await laggInUnderlag(pool);
  const studio = som('studio');
  const gor = <T>(arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(studio, arbete);
  return {
    pool, studio, gor,
    spara: (bord: Bord, val: { fil: string | null; skapadAv: string }) => gor((tx) => sparaEgetBord(tx, bord, val)),
    rader: async () =>
      (await pool.query(`SELECT to_jsonb(t) - 'created_at' AS rad FROM studio.table_designs t ORDER BY id`)).rows.map(({ rad }) => rad),
  };
}

const medKod = (kod: string, status: number) => (fel: unknown): boolean =>
  fel instanceof SakertFel && fel.kod === kod && fel.status === status;
const OGILTIGT = medKod('ogiltigt', 422);
const INAKTUELL = medKod('inaktuell', 409);
const SAKNAS = medKod('saknas', 404);

test('ett eget bord sparas med fil eller utan, med kontot på raden, och en gång till är ingen ny rad', async (t) => {
  const { spara, rader } = await medFiler(t);
  const utan = { ...BORD, id: nyttId(6102), namn: 'Andra provbordet' };
  for (const svar of ['ny', 'fanns']) {
    assert.equal(await spara(BORD, MED_FIL), svar);
    assert.equal(await spara(utan, { fil: null, skapadAv: BO }), svar);
  }
  const lika = { table_shape: MATT.form, felt: '#102030', print: '#405060', surface: '#708090', measures: structuredClone(MATT), replaces_id: null };
  assert.deepEqual(await rader(), [
    { ...lika, id: BORD.id, label: 'Provbordet', asset_id: FIL.bordet, created_by: ANNA },
    { ...lika, id: utan.id, label: 'Andra provbordet', asset_id: null, created_by: BO },
  ]);
});

test('ett annat fält, en annan fil eller ett annat konto på samma id nekas, och läsningen till redan hittar bara den egna raden', async (t) => {
  const { studio, spara, rader } = await medFiler(t);
  const har = (andrat: Partial<Bord> = {}, sha: string | null = SHA.bordet, skapadAv = ANNA) =>
    transaktion(studio, (tx) => harEgetBord(tx, { ...BORD, ...andrat }, { avtryck: sha, skapadAv }), { lage: 'las' });
  assert.equal(await har(), false, 'före sparningen');
  await spara(BORD, MED_FIL);
  const utan = { ...BORD, id: nyttId(6102) };
  await spara(utan, UTAN_FIL);
  const fore = await rader();
  assert.equal(await har(), true);
  assert.equal(await har(utan, null), true, 'ett bord utan fil');

  for (const andrat of [{ namn: 'Annat' }, { filt: '#000000' }, { tryck: '#000000' }, { tra: '#000000' }]) {
    await assert.rejects(spara({ ...BORD, ...andrat }, MED_FIL), INAKTUELL, Object.keys(andrat)[0]);
    assert.equal(await har(andrat), false, Object.keys(andrat)[0]);
  }
  for (const fil of [FIL.annan, null]) await assert.rejects(spara(BORD, { ...MED_FIL, fil }), INAKTUELL, 'filen');
  for (const sha of [SHA.annan, null]) assert.equal(await har({}, sha), false, 'avtrycket');
  await assert.rejects(spara(utan, MED_FIL), INAKTUELL, 'en fil till ett bord utan');
  assert.equal(await har(utan), false, 'en fil till ett bord utan');
  await assert.rejects(spara(BORD, { ...MED_FIL, skapadAv: BO }), INAKTUELL, 'kontot');
  assert.equal(await har({}, SHA.bordet, BO), false, 'kontot');
  assert.equal(await har({ id: nyttId(6199) }), false, 'id:t');
  // Det som inte går att spara ger falskt och aldrig ett databasfel.
  for (const andrat of [{ id: 'grafit' }, { form: 'oval' }, { filt: 'grön' }]) assert.equal(await har(andrat), false);
  assert.equal(await har({}, SHA.bordet, 'inget-konto'), false);
  assert.deepEqual(await rader(), fore);
});

test('en rad ur startinnehållet är inget eget bord', async (t) => {
  const { studio, gor, spara } = await medFiler(t);
  await gor((tx) => sparaBord(tx, BORD, { fil: FIL.bordet }));
  assert.equal(await harEgetBord(studio, BORD, { avtryck: SHA.bordet, skapadAv: ANNA }), false);
  await assert.rejects(spara(BORD, MED_FIL), INAKTUELL);
});

test('en brist, ett uträknat id och en fil som inte duger nekas, och transaktionen går att använda efteråt', async (t) => {
  const { pool, gor } = await medFiler(t);
  const fall: readonly (readonly [string, (fel: unknown) => boolean, Partial<Bord>, { fil?: string; skapadAv?: string }])[] = [
    ['färgen', OGILTIGT, { filt: 'grön' }, {}],
    ['en form utan mått', OGILTIGT, { form: 'oval' }, {}],
    ['ett uträknat id', OGILTIGT, { id: '00000000-0000-8000-8000-000000006101' }, {}],
    ['ett kort id', OGILTIGT, { id: 'grafit' }, {}],
    ['filens id', OGILTIGT, {}, { fil: 'bord' }],
    ['kontots id', OGILTIGT, {}, { skapadAv: 'inget-konto' }],
    ['en privat fil', OGILTIGT, {}, { fil: FIL.privat }],
    ['en fil i repot', OGILTIGT, {}, { fil: FIL.repo }],
    ['en byte för stor', OGILTIGT, {}, { fil: FIL.stor }],
    ['en raderad fil', SAKNAS, {}, { fil: FIL.raderad }],
    ['en bakgrunds fil', SAKNAS, {}, { fil: FIL.bakgrund }],
    ['en okänd fil', SAKNAS, {}, { fil: nyttId(6099) }],
  ];
  await gor(async (tx) => {
    for (const [vad, fel, bord, val] of fall) await assert.rejects(sparaEgetBord(tx, { ...BORD, ...bord }, { ...MED_FIL, ...val }), fel, vad);
    assert.equal(await sparaEgetBord(tx, BORD, MED_FIL), 'ny');
  });
  assert.equal((await pool.query('SELECT FROM studio.table_designs')).rows.length, 1);
});

test('ett sparat bord går att läsa med sin fil, men inte om det har andra mått', async (t) => {
  const { pool, studio, spara } = await medFiler(t);
  const utan = { ...BORD, id: nyttId(6102) };
  await spara(BORD, MED_FIL);
  await spara(utan, UTAN_FIL);
  const lasta = await lasSparatBord(studio, BORD.id);
  assert.deepEqual(lasta?.bord, BORD);
  assert.equal(typeof lasta.fil === 'object' && lasta.fil?.path, 'prov/bordet');
  assert.deepEqual(await lasSparatBord(studio, utan.id), { bord: utan, fil: null });
  for (const id of [nyttId(6199), 'grafit']) assert.equal(await lasSparatBord(studio, id), null, id);

  await pool.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [FIL.bordet]);
  assert.deepEqual(await lasSparatBord(studio, BORD.id), { bord: BORD, fil: 'borttagen' });
  assert.equal(await harEgetBord(studio, BORD, { avtryck: SHA.bordet, skapadAv: ANNA }), true, 'raden är sparad fast filen är borta');

  const kopiera = (id: string, form: string, version: string) =>
    pool.query(
      `INSERT INTO studio.table_designs (id, label, table_shape, felt, print, surface, measures)
      SELECT $1, label, $2, felt, print, surface, jsonb_set(measures, '{version}', to_jsonb($3::text)) FROM studio.table_designs WHERE id = $4`,
      [id, form, version, BORD.id],
    );
  await kopiera(nyttId(6103), MATT.form, MATT.version);
  await kopiera(nyttId(6104), MATT.form, 'bord-0');
  await kopiera(nyttId(6105), 'oval', MATT.version);
  assert.equal((await lasSparatBord(studio, nyttId(6103)))?.bord.namn, BORD.namn);
  for (const id of [nyttId(6104), nyttId(6105)]) assert.equal(await lasSparatBord(studio, id), null, id);
});

// Koden rullas ut strax innan databasfil 073 är körd i molnet.
test('startinnehållets väg och läsningen av ett bord fungerar utan kolumnen created_by', async (t) => {
  const { pool, gor, studio } = await medFiler(t);
  await pool.query('ALTER TABLE studio.table_designs DROP COLUMN created_by');
  for (const svar of ['ny', 'fanns']) assert.equal(await gor((tx) => sparaBord(tx, BORD, { fil: FIL.bordet })), svar);
  assert.deepEqual((await lasSparatBord(studio, BORD.id))?.bord, BORD);
});

// Två anslutningar mot en riktig PostgreSQL. Tiderna är långa, så att en lastad dator inte ger ett falskt fel.
test('samma sparning samtidigt ger en rad, och en fil som begärs bort i samma stund ger saknas', async (t) => {
  const { admin, som } = await nyProvdatabas(t);
  await laggInUnderlag(admin);
  const studio = som('studio');
  const granser = { satsMs: 60_000, lasMs: 60_000 };
  const spara = (pool: Databaspool, bord: Bord, skapadAv = ANNA) =>
    transaktion(pool, (tx) => sparaEgetBord(tx, bord, { fil: FIL.bordet, skapadAv }), { granser });
  const iKo = async (): Promise<void> => {
    const fraga = "SELECT FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'";
    for (const slut = Date.now() + 30_000; (await admin.query(fraga)).rows.length === 0; await vanta(10)) {
      assert.ok(Date.now() < slut, 'den andra väntade aldrig på den första');
    }
  };
  /** Den första sparas först när den andra står och väntar på den. Svaret är den andras. */
  const efter = async (pool: Databaspool, forsta: (tx: Tx) => Promise<unknown>, andra: () => Promise<string>): Promise<string> => {
    const [gjord, grind] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const ett = transaktion(pool, async (tx) => {
      await forsta(tx);
      gjord.resolve();
      await grind.promise;
    }, { granser });
    await Promise.race([gjord.promise, ett]);
    const tva = andra().catch((fel: SakertFel) => fel.kod);
    await iKo().finally(grind.resolve);
    await ett;
    return tva;
  };

  const [samma, annans, sent] = [BORD, { ...BORD, id: nyttId(6102) }, { ...BORD, id: nyttId(6103) }];
  const forst = (bord: Bord) => (tx: Tx) => sparaEgetBord(tx, bord, MED_FIL);
  assert.equal(await efter(studio, forst(samma), () => spara(studio, samma)), 'fanns');
  assert.equal(await efter(studio, forst(annans), () => spara(studio, annans, BO)), 'inaktuell');
  const radera = (tx: Tx) => tx.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [FIL.bordet]);
  assert.equal(await efter(admin, radera, () => spara(studio, sent)), 'saknas');
  const { rows } = await admin.query('SELECT id, created_by FROM studio.table_designs ORDER BY id');
  assert.deepEqual(rows, [samma, annans].map(({ id }) => ({ id, created_by: ANNA })));
});
