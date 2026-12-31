// Paketets rörelser mot databasen. Proven ligger hos den enda som anropar sparaRorelse och sparaPaketlistan.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { type TestContext, test } from 'node:test';
import { type Databaspool, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { begarRadering, filsokvag, registreraFil } from '@scout/grund-filer';
import { MATT } from '@scout/innehall-bord/matt';
import { sparaPaketlistan, sparaRorelse } from '@scout/innehall-rorelser/lagring';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { BORDETS_TIDER, FORSTA_RADERNA } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import { frysSchema } from '@scout/innehall-rorelsescheman/lagring';
import { nyPglite } from '@scout/prov-databas';
import { DEALERN, laggInDealern } from './startinnehall/dealern.ts';

type Rorelse = Parameters<typeof sparaRorelse>[1];
type Roll = 'studio' | 'webb' | 'dealerworker';

const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000${nr}`;
const [LISTAN, ANNAN_FIL] = [nyttId(5001), nyttId(5002)];
const KORTET: Rorelse = {
  id: nyttId(5101), slug: 'prov-kortet', namn: 'Provkortet', version: 1, filId: LISTAN, handling: 'ge-kort', mal: { plats: 2, hand: 1, kort: 3 },
  fran: { namn: 'A2.3', version: 'skon-1' }, till: { namn: 'A3', version: 'kortet-1' }, bilderPerSekund: 30, rutor: 40, handbyte: 12,
  bordsform: MATT.form, kalla: 'film', rattighet: 'unclear',
};

const medKod = (kod: string, status: number) => (fel: unknown): boolean => fel instanceof SakertFel && fel.kod === kod && fel.status === status;
const [OGILTIGT, INAKTUELL, SAKNAS] = [medKod('ogiltigt', 422), medKod('inaktuell', 409), medKod('saknas', 404)];
/** Databasens kod för en rätt som saknas. */
const NEKAD = { code: '42501' };

async function start(t: TestContext, medListan = true) {
  const { pool, som } = await nyPglite(t);
  const gor = <T>(arbete: (tx: Tx) => Promise<T>, roll: Roll = 'studio'): Promise<T> => transaktion(som(roll), arbete);
  if (medListan) await gor((tx) => sparaPaketlistan(tx, { filId: LISTAN }));
  return { pool, gor, spara: (andrat: Partial<Rorelse> = {}, roll?: Roll) => gor((tx) => sparaRorelse(tx, { ...KORTET, ...andrat }), roll) };
}

/** Varje rad om filer, rörelser och scheman. */
async function raderna(pool: Databaspool): Promise<Record<string, unknown[]>> {
  const svar: Record<string, unknown[]> = {};
  for (const tabell of ['assets', 'motions', 'motion_versions', 'motion_schedules', 'motion_schedule_items']) {
    svar[tabell] = (await pool.query<{ rad: unknown }>(`SELECT to_jsonb(r) AS rad FROM studio.${tabell} r ORDER BY to_jsonb(r)::text`)).rows.map((en) => en.rad);
  }
  return svar;
}

/** Registrerar en fil i det publika lagret. Bara raden finns. */
async function laggInFil(tx: Tx, slag: 'rorelser' | 'dockor', id = ANNAN_FIL): Promise<void> {
  const [sha256, contentType] = [createHash('sha256').update(id).digest('hex'), 'model/gltf-binary'];
  await registreraFil(tx, { id, slag, store: 'public', path: filsokvag(slag, id, sha256, contentType), sha256, bytes: 4, contentType, personId: null });
}

test('listan i repot är en enda fil med sitt eget avtryck, och en gång till är ingen ny rad', async (t) => {
  const { pool, gor } = await start(t);
  await gor((tx) => sparaPaketlistan(tx, { filId: LISTAN }));
  const listan = readFileSync(new URL('../../../innehall/rorelser/paket/lista.json', import.meta.url));
  const sha256 = createHash('sha256').update(listan).digest('hex');
  const { rows } = await pool.query('SELECT id, kind, store, path, sha256, bytes, content_type, person_id FROM studio.assets');
  assert.deepEqual(rows, [{
    id: LISTAN, kind: 'rorelser', store: 'repo', path: `innehall/rorelser/paket/lista.json@${sha256}`, sha256, bytes: listan.byteLength,
    content_type: 'application/json', person_id: null,
  }]);
  await assert.rejects(gor((tx) => sparaPaketlistan(tx, { filId: ANNAN_FIL })), INAKTUELL, 'samma lista med ett annat id');
  await assert.rejects(gor((tx) => sparaPaketlistan(tx, { filId: 'listan' })), OGILTIGT);
});

test('rörelsen blir paketets, och en gång till ändrar inget, inte heller det som studion har skrivit', async (t) => {
  const { pool, spara } = await start(t);
  assert.equal(await spara(), 'ny');
  const { rows } = await pool.query(
    `SELECT m.id, m.slug, m.label, m.action, m.seat, m.hand, m.card, m.direction, m.dealer_id, v.version, v.asset_id, v.reference_asset_id, v.fps, v.frames,
      v.start_anchor, v.start_anchor_version, v.end_anchor, v.end_anchor_version, v.handover_frame, v.table_shape, v.source, v.rights, v.remarks,
      v.derived_motion_id, v.derived_motion_version, v.derived_by
    FROM studio.motions m JOIN studio.motion_versions v ON v.motion_id = m.id`,
  );
  assert.deepEqual(rows, [{
    id: KORTET.id, slug: 'prov-kortet', label: 'Provkortet', action: 'ge-kort', seat: 2, hand: 1, card: 3, direction: null, dealer_id: null, version: 1,
    asset_id: LISTAN, reference_asset_id: null, fps: 30, frames: 40, start_anchor: 'A2.3', start_anchor_version: 'skon-1', end_anchor: 'A3',
    end_anchor_version: 'kortet-1', handover_frame: 12, table_shape: MATT.form, source: 'film', rights: 'unclear', remarks: null,
    derived_motion_id: null, derived_motion_version: null, derived_by: null,
  }]);
  await pool.query(`UPDATE studio.motions SET label = 'Studions namn'`);
  await pool.query(`UPDATE studio.motion_versions SET rights = 'cleared', remarks = 'Studions anmärkning'`);
  const fore = await raderna(pool);
  assert.equal(await spara(), 'fanns');
  assert.deepEqual(await raderna(pool), fore);
});

test('annat innehåll på samma nummer nekas fält för fält, och en ändring blir en ny version', async (t) => {
  const { pool, gor, spara } = await start(t);
  await gor((tx) => laggInFil(tx, 'rorelser'));
  await spara();
  const fore = await raderna(pool);
  const andra: readonly Partial<Rorelse>[] = [
    { slug: 'prov-ett-annat' }, { handling: 'titta' }, { mal: { ...KORTET.mal, plats: 3 } }, { mal: { ...KORTET.mal, hand: 2 } }, { mal: { ...KORTET.mal, kort: 4 } },
    { mal: { ...KORTET.mal, riktning: 'ut' } }, { mal: {} }, { filId: ANNAN_FIL }, { fran: { ...KORTET.fran, namn: 'A2M' } },
    { fran: { ...KORTET.fran, version: 'skon-2' } }, { till: { ...KORTET.till, namn: 'A1' } }, { till: { ...KORTET.till, version: 'kortet-2' } },
    { bilderPerSekund: 25 }, { rutor: 41 }, { handbyte: 13 }, { handbyte: null }, { bordsform: 'ett annat bord' }, { kalla: 'drawn' },
    // Slugen är upptagen av en annan rörelse.
    { id: nyttId(5102) },
  ];
  for (const andrat of andra) await assert.rejects(spara(andrat), INAKTUELL, JSON.stringify(andrat));
  assert.deepEqual(await raderna(pool), fore);
  assert.equal(await spara({ version: 2, rutor: 41, handbyte: null }), 'ny');
  assert.equal(await spara(), 'fanns', 'version 1 är orörd');

  // En rörelse som hör till en dealer är inte paketets, och får ingen version härifrån.
  await gor((tx) => laggInDealern(tx));
  await pool.query(`INSERT INTO studio.motions (id, slug, label, action, dealer_id) VALUES ($1, 'prov-dealerns', 'Dealerns', 'vila', $2)`, [nyttId(5103), DEALERN.id]);
  await assert.rejects(spara({ id: nyttId(5103), slug: 'prov-dealerns', handling: 'vila', mal: {} }), INAKTUELL);
});

test('fel form nekas före första frågan, och transaktionen går att fortsätta', async (t) => {
  const { pool, gor } = await start(t);
  const { mal, fran, till } = KORTET;
  const fel: readonly Record<string, unknown>[] = [
    { id: 'kortet' }, { id: KORTET.id.replace('5101', 'ABCD') }, { filId: 'listan' }, { slug: 'Kortet' }, { slug: '' }, { slug: 'a'.repeat(64) },
    { namn: ' ' }, { namn: 'å'.repeat(121) }, { version: 0 }, { version: 2 ** 31 }, { handling: '' }, { handling: 'a'.repeat(81) },
    { mal: { ...mal, plats: 0 } }, { mal: { ...mal, plats: 8 } }, { mal: { ...mal, hand: 0 } }, { mal: { ...mal, hand: 5 } }, { mal: { ...mal, kort: 0 } },
    { mal: { ...mal, kort: 1.5 } }, { mal: { riktning: 'upp' } }, { fran: { ...fran, namn: 'a'.repeat(41) } }, { till: { ...till, version: '' } },
    { bilderPerSekund: 0 }, { bilderPerSekund: 29.97 }, { rutor: 0 }, { handbyte: -1 }, { handbyte: KORTET.rutor }, { bordsform: '' },
    { kalla: 'paket' }, { rattighet: 'okej' },
  ];
  await gor(async (tx) => {
    for (const en of fel) await assert.rejects(sparaRorelse(tx, { ...KORTET, ...en } as Rorelse), OGILTIGT, JSON.stringify(en));
    assert.equal(await sparaRorelse(tx, { ...KORTET, handbyte: KORTET.rutor - 1 }), 'ny');
  });
  assert.equal((await pool.query('SELECT FROM studio.motion_versions')).rows.length, 1);
});

test('en okänd eller borttagen fil, och en av ett annat slag, nekas', async (t) => {
  const { pool, gor, spara } = await start(t);
  const fore = await raderna(pool);
  await assert.rejects(spara({ filId: nyttId(5999) }), SAKNAS, 'okänd');
  await gor((tx) => laggInFil(tx, 'dockor'));
  await assert.rejects(spara({ filId: ANNAN_FIL }), SAKNAS, 'fel slag');
  const borta = nyttId(5003);
  await gor((tx) => laggInFil(tx, 'rorelser', borta));
  await gor((tx) => begarRadering(tx, { ids: [borta] }));
  await assert.rejects(spara({ filId: borta }), SAKNAS, 'borttagen');
  assert.deepEqual((await raderna(pool)).motions, fore.motions);
});

test('bara rollen studio sparar en rörelse', async (t) => {
  const { pool, gor, spara } = await start(t);
  const fore = await raderna(pool);
  for (const roll of ['webb', 'dealerworker'] as const) await assert.rejects(spara({}, roll), NEKAD, roll);
  await assert.rejects(gor((tx) => sparaPaketlistan(tx, { filId: LISTAN }), 'webb'), NEKAD, 'listan som webb');
  assert.deepEqual(await raderna(pool), fore);
});

test('en rörelse i ett låst schema ändras aldrig, varken den eller schemat', async (t) => {
  const { pool, gor, spara } = await start(t);
  const rad = FORSTA_RADERNA.find(({ handling }) => handling === 'vila')!;
  const vilan: Partial<Rorelse> = {
    handling: rad.handling, mal: rad.mal, fran: rad.fran, till: rad.till, rutor: rad.rutor, handbyte: null, bilderPerSekund: LISTA.bilderPerSekund,
  };
  assert.equal(await spara(vilan), 'ny');
  const schema = (version: number) => ({
    id: nyttId(5201), version, namn: 'Provschemat', bordsform: MATT.form, tider: BORDETS_TIDER, rader: [{ rad, rorelse: { id: KORTET.id, version: 1 } }],
  });
  assert.equal(await gor((tx) => frysSchema(tx, schema(1))), 'ny');
  const fore = await raderna(pool);
  assert.equal(await spara({ ...vilan, namn: 'Ett nytt namn', rattighet: 'blocked' }), 'fanns');
  await assert.rejects(spara({ ...vilan, rutor: rad.rutor + 1 }), INAKTUELL);
  assert.deepEqual(await raderna(pool), fore);
  assert.equal(await spara({ ...vilan, version: 2, rutor: rad.rutor + 1 }), 'ny');
  assert.deepEqual((await raderna(pool)).motion_schedule_items, fore.motion_schedule_items);
});
