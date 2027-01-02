// Bakgrunderna mot databasen, som rollen studio. Superanvändaren lägger bara in filer och läser facit.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { type Databaspool, SakertFel, transaktion } from '@scout/grund-databas';
import { nyPglite } from '@scout/prov-databas';
import { FASTA } from '../fasta.ts';
import type { Bildljus } from '../format.ts';
import { lasBakgrundsfiler, type NyBakgrund, sparaBakgrund } from '../lagring.ts';

const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000${nr}`;
const FIL = { bild: nyttId(3010), telefonbild: nyttId(3011), annan: nyttId(3012), raderad: nyttId(3013), bord: nyttId(3014) };
const LJUS: Bildljus = { riktning: [0.6, 0, -0.8], andel: 0.04, bakom: 1.421, niva: 0.9923 };
const URSPRUNG = { kalla: 'Provets egen bild', licens: 'Egen bild' };

// Ett eget tal i varje fält, så att två kolumner som har bytt plats syns.
const RUM = {
  id: nyttId(3001), namn: 'Provrummet', ursprung: URSPRUNG, filer: { bild: FIL.bild, telefonbild: FIL.telefonbild },
  visning: { slag: 'rum', horisont: -5.5, vridning: -115, speglad: true, oskarpa: 6, ljusstyrka: 0.42, ljus: LJUS },
} as const satisfies NyBakgrund;
const PLATT = {
  id: nyttId(3002), namn: 'Provbilden', ursprung: URSPRUNG, filer: { bild: FIL.bild, telefonbild: null },
  visning: { slag: 'platt', horisont: 2, oskarpa: 0, ljusstyrka: 1, ljus: null },
} as const satisfies NyBakgrund;
const FARG = { id: nyttId(3003), namn: 'Grön', visning: { slag: 'farg', farg: '#00b140' }, ursprung: null, filer: null } as const satisfies NyBakgrund;
const STUDIO = { id: nyttId(3004), namn: 'Studio', visning: { slag: 'studio' }, ursprung: null, filer: null } as const satisfies NyBakgrund;

async function medFiler(t: TestContext): Promise<{ pool: Databaspool; studio: Databaspool; spara: (en: NyBakgrund) => Promise<'ny' | 'fanns'> }> {
  const { pool, som } = await nyPglite(t);
  for (const [vad, id] of Object.entries(FIL)) {
    await pool.query(
      `INSERT INTO studio.assets (id, kind, store, path, sha256, bytes, content_type, delete_requested_at)
      VALUES ($1, $2, 'public', $3, $4, 1, 'image/webp', $5)`,
      [id, vad === 'bord' ? 'bord' : 'bakgrunder', `prov/${vad}.webp`, 'a'.repeat(64), vad === 'raderad' ? new Date(0) : null],
    );
  }
  const studio = som('studio');
  return { pool, studio, spara: (en) => transaktion(studio, (tx) => sparaBakgrund(tx, en)) };
}

const medKod = (kod: string, status: number) => (fel: unknown): boolean =>
  fel instanceof SakertFel && fel.kod === kod && fel.status === status;
const antal = async (pool: Databaspool): Promise<number> => (await pool.query('SELECT id FROM studio.backgrounds')).rows.length;

test('ett av varje slag sparas i rätt kolumner, och en gång till är ingen ny rad', async (t) => {
  const { pool, spara } = await medFiler(t);
  for (const svar of ['ny', 'fanns'] as const) {
    for (const en of [RUM, PLATT, FARG, STUDIO]) assert.equal(await spara(en), svar, en.namn);
  }
  const tom = {
    colour: null, asset_id: null, mobile_asset_id: null, licence: null, source: null, light: null, horizon: null, rotation: null,
    mirrored: null, blur: null, brightness: null, replaces_id: null, created_by: null,
  };
  const ursprung = { licence: URSPRUNG.licens, source: URSPRUNG.kalla };
  const { rows } = await pool.query(`SELECT to_jsonb(b) - 'created_at' AS rad FROM studio.backgrounds b ORDER BY id`);
  assert.deepEqual(rows.map(({ rad }) => rad), [
    {
      ...tom, ...ursprung, id: RUM.id, kind: 'rum', label: 'Provrummet', asset_id: FIL.bild, mobile_asset_id: FIL.telefonbild,
      light: LJUS, horizon: -5.5, rotation: -115, mirrored: true, blur: 6, brightness: 0.42,
    },
    { ...tom, ...ursprung, id: PLATT.id, kind: 'platt', label: 'Provbilden', asset_id: FIL.bild, horizon: 2, blur: 0, brightness: 1 },
    { ...tom, id: FARG.id, kind: 'farg', label: 'Grön', colour: '#00b140' },
    { ...tom, id: STUDIO.id, kind: 'studio', label: 'Studio' },
  ]);
});

test('annat innehåll på samma id nekas, ett fält i taget', async (t) => {
  const { pool, spara } = await medFiler(t);
  await spara(RUM);
  const { visning, filer } = RUM;
  const andrade: readonly NyBakgrund[] = [
    { ...RUM, namn: 'Annat' },
    { ...RUM, ursprung: { ...URSPRUNG, kalla: 'Annan' } },
    { ...RUM, ursprung: { ...URSPRUNG, licens: 'CC0' } },
    { ...RUM, filer: { ...filer, bild: FIL.annan } },
    { ...RUM, filer: { ...filer, telefonbild: null } },
    { ...RUM, visning: { ...visning, horisont: 0 } },
    { ...RUM, visning: { ...visning, vridning: 0 } },
    { ...RUM, visning: { ...visning, speglad: false } },
    { ...RUM, visning: { ...visning, oskarpa: 5 } },
    { ...RUM, visning: { ...visning, ljusstyrka: 0.43 } },
    { ...RUM, visning: { ...visning, ljus: { ...LJUS, andel: 0.05 } } },
    { ...RUM, visning: { ...visning, ljus: null } },
    { ...FARG, id: RUM.id },
  ];
  for (const [nr, en] of andrade.entries()) await assert.rejects(spara(en), medKod('inaktuell', 409), `ändring ${nr + 1}`);
  await spara(FARG);
  await assert.rejects(spara({ ...FARG, visning: { slag: 'farg', farg: '#00b141' } }), medKod('inaktuell', 409), 'färgen');
  assert.equal(await antal(pool), 2);
});

test('en brist nekas innan databasen får en fråga, så att transaktionen går att använda efteråt', async (t) => {
  const { pool, studio } = await medFiler(t);
  const felaktiga: readonly (readonly [string, NyBakgrund])[] = [
    ['ett id som inte är databasens', { ...FARG, id: FASTA[0].id }],
    ['rum utan ursprung', { ...RUM, ursprung: null }],
    // Databasen godtar en bild utan licens sedan 073, för utvecklarens egna. Startinnehållet får aldrig sakna den.
    ['rum utan licens', { ...RUM, ursprung: { ...URSPRUNG, licens: null as unknown as string } }],
    ['rum utan bild', { ...RUM, filer: null }],
    ['färg med bild', { ...FARG, filer: RUM.filer }],
    ['studio med ursprung', { ...STUDIO, ursprung: URSPRUNG }],
    ['ljuset', { ...RUM, visning: { ...RUM.visning, ljus: { ...LJUS, riktning: [1, 1, 1] } } }],
    ['vridningen', { ...RUM, visning: { ...RUM.visning, vridning: 181 } }],
  ];
  await transaktion(studio, async (tx) => {
    for (const [vad, en] of felaktiga) await assert.rejects(sparaBakgrund(tx, en), medKod('ogiltigt', 422), vad);
    assert.equal(await sparaBakgrund(tx, RUM), 'ny');
  });
  assert.equal(await antal(pool), 1);
});

test('en raderad fil, en okänd fil och en fil av fel slag nekas, som bild och som telefonbild', async (t) => {
  const { pool, spara } = await medFiler(t);
  for (const fil of [FIL.raderad, FIL.bord, nyttId(3099)]) {
    await assert.rejects(spara({ ...RUM, filer: { bild: fil, telefonbild: null } }), medKod('saknas', 404), fil);
    await assert.rejects(spara({ ...RUM, filer: { bild: FIL.bild, telefonbild: fil } }), medKod('saknas', 404), fil);
  }
  assert.equal(await antal(pool), 0);
});

test('bakgrundens filer går att läsa, och en raderad fil skiljer sig från ingen fil', async (t) => {
  const { pool, studio, spara } = await medFiler(t);
  for (const en of [RUM, PLATT, FARG]) await spara(en);
  const vagar = async (id: string): Promise<unknown> => {
    const filer = await lasBakgrundsfiler(studio, id);
    return filer && [filer.bild, filer.telefonbild].map((fil) => (fil === null || fil === 'borttagen' ? fil : fil.path));
  };
  assert.deepEqual(await vagar(RUM.id), ['prov/bild.webp', 'prov/telefonbild.webp']);
  assert.deepEqual(await vagar(PLATT.id), ['prov/bild.webp', null]);
  assert.deepEqual(await vagar(FARG.id), [null, null]);
  assert.equal(await vagar(nyttId(3098)), null);
  assert.equal(await vagar('gron'), null);

  await pool.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [FIL.telefonbild]);
  assert.deepEqual(await vagar(RUM.id), ['prov/bild.webp', 'borttagen']);
  await pool.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = $1', [FIL.bild]);
  assert.deepEqual(await vagar(PLATT.id), ['borttagen', null]);
});
