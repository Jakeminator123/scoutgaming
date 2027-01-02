// Utvecklarens egna bakgrunder mot databasen, som rollen studio. Superanvändaren lägger bara in filer och konton och läser facit.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { GRONT } from '../fasta.ts';
import type { Bildljus } from '../format.ts';
import { type EgenBakgrund, harEgenBakgrund, lasBakgrundsfiler, sattLicens, sparaBakgrund, sparaEgenBakgrund } from '../lagring.ts';

const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000${nr}`;
const avtryck = (tecken: string): string => tecken.repeat(64);
const [ANNA, BO] = [nyttId(5001), nyttId(5002)];
const FIL = {
  bild: nyttId(5010), telefonbild: nyttId(5011), annan: nyttId(5012), raderad: nyttId(5013), bord: nyttId(5014), privat: nyttId(5015),
  repo: nyttId(5016),
};
const SHA = { bild: avtryck('a'), telefonbild: avtryck('b'), annan: avtryck('c') };
const LJUS: Bildljus = { riktning: [0.6, 0, -0.8], andel: 0.04, bakom: 1.421, niva: 0.9923 };

const UTAN_LICENS = {
  id: nyttId(5101), namn: 'Provrummet', ursprung: { kalla: 'Provets egen bild', licens: null },
  visning: { slag: 'rum', horisont: -5.5, vridning: -115, speglad: true, oskarpa: 6, ljusstyrka: 0.42, ljus: LJUS },
} as const satisfies EgenBakgrund;
const PLATT = {
  id: nyttId(5102), namn: 'Provbilden', ursprung: { kalla: 'Provets andra bild', licens: 'Egen bild' },
  visning: { slag: 'platt', horisont: 2, oskarpa: 0, ljusstyrka: 1, ljus: null },
} as const satisfies EgenBakgrund;
const BILDER = { bild: FIL.bild, telefonbild: FIL.telefonbild };
const AVTRYCK = { bild: SHA.bild, telefonbild: SHA.telefonbild };
type Ny = Parameters<typeof sparaEgenBakgrund>[1];
const NY: Ny = { ...UTAN_LICENS, filer: BILDER, skapadAv: ANNA };

async function laggInUnderlag(admin: Databaspool): Promise<void> {
  for (const [nr, id] of [ANNA, BO].entries()) {
    await admin.query(`INSERT INTO identity.accounts (id, role, display_name) VALUES ($1, 'developer', $2)`, [id, `Provperson ${'AB'[nr]}`]);
  }
  for (const [vad, id] of Object.entries(FIL)) {
    await admin.query(
      `INSERT INTO studio.assets (id, kind, store, path, sha256, bytes, content_type, delete_requested_at)
      VALUES ($1, $2, $3, $4, $5, 1, 'image/webp', $6)`,
      [
        id, vad === 'bord' ? 'bord' : 'bakgrunder', { privat: 'blob', repo: 'repo' }[vad] ?? 'public', `prov/${vad}.webp`,
        SHA[vad as keyof typeof SHA] ?? avtryck('d'), vad === 'raderad' ? new Date(0) : null,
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
    spara: (en: Ny) => gor((tx) => sparaEgenBakgrund(tx, en)),
    satt: (id: string, licens: string) => gor((tx) => sattLicens(tx, { id, licens })),
    rader: async () => (await pool.query(`SELECT to_jsonb(b) - 'created_at' AS rad FROM studio.backgrounds b ORDER BY id`)).rows.map(({ rad }) => rad),
  };
}

const medKod = (kod: string, status: number) => (fel: unknown): boolean =>
  fel instanceof SakertFel && fel.kod === kod && fel.status === status;
const OGILTIGT = medKod('ogiltigt', 422);
const INAKTUELL = medKod('inaktuell', 409);
const SAKNAS = medKod('saknas', 404);

test('en egen bild sparas med licens eller utan, med kontot på raden, och en gång till är ingen ny rad', async (t) => {
  const { spara, rader, studio } = await medFiler(t);
  for (const svar of ['ny', 'fanns'] as const) {
    assert.equal(await spara(NY), svar);
    assert.equal(await spara({ ...PLATT, filer: { bild: FIL.annan, telefonbild: null }, skapadAv: BO }), svar);
  }
  const tom = { colour: null, replaces_id: null };
  assert.deepEqual(await rader(), [
    {
      ...tom, id: UTAN_LICENS.id, kind: 'rum', label: 'Provrummet', asset_id: FIL.bild, mobile_asset_id: FIL.telefonbild, licence: null,
      source: 'Provets egen bild', light: LJUS, horizon: -5.5, rotation: -115, mirrored: true, blur: 6, brightness: 0.42, created_by: ANNA,
    },
    {
      ...tom, id: PLATT.id, kind: 'platt', label: 'Provbilden', asset_id: FIL.annan, mobile_asset_id: null, licence: 'Egen bild',
      source: 'Provets andra bild', light: null, horizon: 2, rotation: null, mirrored: null, blur: 0, brightness: 1, created_by: BO,
    },
  ]);
  const lasta = [await lasBakgrundsfiler(studio, UTAN_LICENS.id), await lasBakgrundsfiler(studio, PLATT.id)];
  assert.deepEqual(lasta.map((en) => en && [en.namn, en.saknarLicens]), [['Provrummet', true], ['Provbilden', false]]);
});

test('ett annat fält, en annan fil eller ett annat konto på samma id nekas, och läsningen till redan hittar bara den egna raden', async (t) => {
  const { studio, spara, rader } = await medFiler(t);
  const har = (en: Partial<EgenBakgrund> = {}, bilder = AVTRYCK as { bild: string; telefonbild: string | null }, skapadAv = ANNA) =>
    transaktion(studio, (tx) => harEgenBakgrund(tx, { ...UTAN_LICENS, ...en, avtryck: bilder, skapadAv }), { lage: 'las' });
  assert.equal(await har(), false, 'före sparningen');
  await spara(NY);
  const fore = await rader();
  assert.equal(await har(), true);

  const { visning, ursprung } = UTAN_LICENS;
  const andrade: readonly Partial<EgenBakgrund>[] = [
    { namn: 'Annat' },
    { ursprung: { ...ursprung, kalla: 'Annan' } },
    { ursprung: { ...ursprung, licens: 'Egen bild' } },
    { visning: { ...visning, horisont: 0 } },
    { visning: { ...visning, vridning: 0 } },
    { visning: { ...visning, speglad: false } },
    { visning: { ...visning, oskarpa: 5 } },
    { visning: { ...visning, ljusstyrka: 0.43 } },
    { visning: { ...visning, ljus: { ...LJUS, andel: 0.05 } } },
    { visning: PLATT.visning },
  ];
  for (const [nr, en] of andrade.entries()) {
    await assert.rejects(spara({ ...NY, ...en }), INAKTUELL, `ändring ${nr + 1}`);
    assert.equal(await har(en), false, `ändring ${nr + 1}`);
  }
  for (const filer of [{ ...BILDER, bild: FIL.annan }, { ...BILDER, telefonbild: FIL.annan }, { ...BILDER, telefonbild: null }]) {
    await assert.rejects(spara({ ...NY, filer }), INAKTUELL, 'filen');
  }
  for (const bilder of [{ ...AVTRYCK, bild: SHA.annan }, { ...AVTRYCK, telefonbild: SHA.annan }, { ...AVTRYCK, telefonbild: null }]) {
    assert.equal(await har({}, bilder), false, 'avtrycket');
  }
  await assert.rejects(spara({ ...NY, skapadAv: BO }), INAKTUELL, 'kontot');
  assert.equal(await har({}, AVTRYCK, BO), false, 'kontot');
  assert.equal(await har({ id: nyttId(5199) }), false, 'id:t');
  // Det som inte går att spara ger falskt och aldrig ett databasfel.
  assert.equal(await har({ id: 'gron' }), false);
  assert.equal(await har({}, AVTRYCK, 'inget-konto'), false);
  assert.deepEqual(await rader(), fore);
});

test('en rad ur startinnehållet är ingens egen', async (t) => {
  const { studio, gor, spara } = await medFiler(t);
  const en = { ...UTAN_LICENS, ursprung: PLATT.ursprung };
  await gor((tx) => sparaBakgrund(tx, { ...en, filer: BILDER }));
  assert.equal(await harEgenBakgrund(studio, { ...en, avtryck: AVTRYCK, skapadAv: ANNA }), false);
  await assert.rejects(spara({ ...en, filer: BILDER, skapadAv: ANNA }), INAKTUELL);
});

test('en brist, ett uträknat id och en fil som inte duger nekas, och transaktionen går att använda efteråt', async (t) => {
  const { pool, gor } = await medFiler(t);
  const fall: readonly (readonly [string, (fel: unknown) => boolean, unknown])[] = [
    ['en färg', OGILTIGT, { ...NY, visning: { slag: 'farg', farg: GRONT } }],
    ['en tom licens', OGILTIGT, { ...NY, ursprung: { ...NY.ursprung, licens: ' ' } }],
    ['ingen källa', OGILTIGT, { ...NY, ursprung: { ...NY.ursprung, kalla: '' } }],
    ['ett uträknat id', OGILTIGT, { ...NY, id: '00000000-0000-8000-8000-000000005101' }],
    ['ett kort id', OGILTIGT, { ...NY, id: 'gron' }],
    ['bildens id', OGILTIGT, { ...NY, filer: { ...BILDER, bild: 'bild' } }],
    ['kontots id', OGILTIGT, { ...NY, skapadAv: 'inget-konto' }],
    ['en privat bild', OGILTIGT, { ...NY, filer: { ...BILDER, bild: FIL.privat } }],
    ['en privat telefonbild', OGILTIGT, { ...NY, filer: { ...BILDER, telefonbild: FIL.privat } }],
    ['en fil i repot', OGILTIGT, { ...NY, filer: { ...BILDER, bild: FIL.repo } }],
    ['en raderad bild', SAKNAS, { ...NY, filer: { ...BILDER, bild: FIL.raderad } }],
    ['en raderad telefonbild', SAKNAS, { ...NY, filer: { ...BILDER, telefonbild: FIL.raderad } }],
    ['ett bords fil', SAKNAS, { ...NY, filer: { ...BILDER, bild: FIL.bord } }],
    ['en okänd fil', SAKNAS, { ...NY, filer: { ...BILDER, bild: nyttId(5099) } }],
  ];
  await gor(async (tx) => {
    for (const [vad, fel, en] of fall) await assert.rejects(sparaEgenBakgrund(tx, en as Ny), fel, vad);
    assert.equal(await sparaEgenBakgrund(tx, NY), 'ny');
  });
  assert.equal((await pool.query('SELECT FROM studio.backgrounds')).rows.length, 1);
});

test('licensen fylls i en gång, och bara på en bild som saknar den', async (t) => {
  const { studio, gor, spara, satt, rader } = await medFiler(t);
  await spara(NY);
  await spara({ ...PLATT, filer: { bild: FIL.annan, telefonbild: null }, skapadAv: ANNA });
  await gor((tx) => sparaBakgrund(tx, { id: nyttId(5103), namn: 'Grön', visning: { slag: 'farg', farg: GRONT }, ursprung: null, filer: null }));
  const [rummet, ...resten] = await rader();

  for (const licens of ['', ' ', 'l'.repeat(201)]) await assert.rejects(satt(NY.id, licens), OGILTIGT);
  assert.equal(await satt(NY.id, 'CC0'), 'sparat');
  assert.equal(await satt(NY.id, 'CC0'), 'oforandrat');
  await assert.rejects(satt(NY.id, 'Egen bild'), INAKTUELL);
  assert.equal(await satt(PLATT.id, 'Egen bild'), 'oforandrat');
  await assert.rejects(satt(PLATT.id, 'CC0'), INAKTUELL);
  await assert.rejects(satt(nyttId(5103), 'CC0'), OGILTIGT, 'en färg');
  for (const id of [nyttId(5199), 'gron']) await assert.rejects(satt(id, 'CC0'), SAKNAS, id);

  assert.deepEqual(await rader(), [{ ...(rummet as object), licence: 'CC0' }, ...resten]);
  assert.equal((await lasBakgrundsfiler(studio, NY.id))?.saknarLicens, false);
  assert.equal((await lasBakgrundsfiler(studio, nyttId(5103)))?.saknarLicens, false, 'en färg behöver ingen licens');
});

// Koden rullas ut strax innan databasfil 073 är körd i molnet.
test('startinnehållets väg fungerar utan kolumnen created_by', async (t) => {
  const { pool, gor, studio } = await medFiler(t);
  await pool.query('ALTER TABLE studio.backgrounds DROP COLUMN created_by');
  for (const svar of ['ny', 'fanns']) assert.equal(await gor((tx) => sparaBakgrund(tx, { ...PLATT, filer: BILDER })), svar);
  assert.equal((await lasBakgrundsfiler(studio, PLATT.id))?.namn, 'Provbilden');
});

/** Två anslutningar mot en riktig PostgreSQL. Tiderna är långa, så att en lastad dator inte ger ett falskt fel. */
async function tvaAnslutningar(t: TestContext) {
  const granser = { satsMs: 60_000, lasMs: 60_000 };
  const { admin, som } = await nyProvdatabas(t);
  await laggInUnderlag(admin);
  const studio = som('studio');
  const gor = <T>(arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(studio, arbete, { granser });
  const iKo = async (): Promise<void> => {
    const fraga = "SELECT FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'";
    for (const slut = Date.now() + 30_000; (await admin.query(fraga)).rows.length === 0; await vanta(10)) {
      assert.ok(Date.now() < slut, 'den andra väntade aldrig på den första');
    }
  };
  /** Den första gör sitt och sparas först när den andra står och väntar på den. */
  const efterVarandra = async <A, B>(pool: 'studio' | 'admin', forsta: (tx: Tx) => Promise<A>, andra: (tx: Tx) => Promise<B>) => {
    const [gjord, grind] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const ett = transaktion(pool === 'studio' ? studio : admin, async (tx) => {
      const svar = await forsta(tx);
      gjord.resolve();
      await grind.promise;
      return svar;
    }, { granser });
    await Promise.race([gjord.promise, ett]);
    const tva = gor(andra).catch((fel: SakertFel) => fel.kod);
    await iKo().finally(grind.resolve);
    return [await ett, await tva] as const;
  };
  return { admin, gor, efterVarandra };
}

test('samma sparning två gånger samtidigt ger en rad, och ett annat konto får inaktuell', async (t) => {
  const { admin, gor, efterVarandra } = await tvaAnslutningar(t);
  const spara = (en: Ny) => (tx: Tx) => sparaEgenBakgrund(tx, en);
  assert.deepEqual(await efterVarandra('studio', spara(NY), spara(NY)), ['ny', 'fanns']);
  const annan = { ...NY, id: nyttId(5104) };
  assert.deepEqual(await efterVarandra('studio', spara(annan), spara({ ...annan, skapadAv: BO })), ['ny', 'inaktuell']);
  const igen = { ...NY, id: nyttId(5105) };
  assert.deepEqual((await Promise.all([gor(spara(igen)), gor(spara(igen))])).toSorted(), ['fanns', 'ny']);
  const { rows } = await admin.query('SELECT id, created_by FROM studio.backgrounds ORDER BY id');
  assert.deepEqual(rows, [NY, annan, igen].map(({ id }) => ({ id, created_by: ANNA })));
});

test('två licenser samtidigt ger den första, och den andra får inaktuell', async (t) => {
  const { admin, gor, efterVarandra } = await tvaAnslutningar(t);
  await gor((tx) => sparaEgenBakgrund(tx, NY));
  const satt = (licens: string) => (tx: Tx) => sattLicens(tx, { id: NY.id, licens });
  assert.deepEqual(await efterVarandra('studio', satt('CC0'), satt('Egen bild')), ['sparat', 'inaktuell']);
  assert.deepEqual((await admin.query('SELECT licence FROM studio.backgrounds')).rows, [{ licence: 'CC0' }]);
});

test('en bild som begärs bort i samma stund ger saknas, och ingen rad blir kvar', async (t) => {
  const { admin, efterVarandra } = await tvaAnslutningar(t);
  const radera = (tx: Tx) => tx.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [FIL.telefonbild]);
  const [, svar] = await efterVarandra('admin', radera, (tx) => sparaEgenBakgrund(tx, NY));
  assert.equal(svar, 'saknas');
  assert.equal((await admin.query('SELECT FROM studio.backgrounds')).rows.length, 0);
});
