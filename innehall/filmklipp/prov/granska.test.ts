// Granskningen av ett filmklipp, och dealerns val som en låst version, med rollernas riktiga rättigheter. Det som ännu saknar en
// dörr läggs in med superanvändaren. De tre sista proven kör två anslutningar mot en riktig PostgreSQL.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as vila } from 'node:timers/promises';
import { type Databaspool, type Las, type Rad, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import type { Klippref, Klippval } from '@scout/innehall-rorelsescheman/format';
import { lasKlippval, sparaDirektiv, sparaKlippval, taBortKlipp } from '@scout/innehall-rorelsescheman/lagring';
import { eftertradaren } from '@scout/innehall-rorelsescheman/urval';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Filmklipp } from '../format.ts';
import { frysFilmdealer, granskaFilmklipp, lasDealernsFilmklipp, lasFilmuppgift, sparaFilmdealerversion } from '../lagring.ts';
import { KLIPP } from './provklipp.ts';

const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000a${nr}`;
const [DEALER, ANNAN, DOCKA] = [nyttId(701), nyttId(702), nyttId(703)];
const [FILM, SPAR, GRANNFILM, SCHEMA, PERSON] = [nyttId(711), nyttId(712), nyttId(713), nyttId(714), nyttId(715)];
/** Versionens tre klipp, två nya för samma kort som ETTAN, och ett hos en annan dealer. SVEPET krävs inte i en runda. */
const [ETTAN, TVAAN, SVEPET, NYA, ANDRA, GRANNENS] = [731, 732, 733, 734, 735, 736].map(nyttId) as [string, string, string, string, string, string];
const [KONTO, ANNAT_KONTO] = [ID.konton.scout, ID.konton.aAdmin];

const ettan: Filmklipp = { ...KLIPP, id: ETTAN, dealer: DEALER, plats: 1, rorelse: null };
const svepet: Filmklipp = {
  ...ettan, id: SVEPET, handling: 'svep', plats: null, hand: null, kort: null, handbyte: null, slappruta: null,
  fran: { namn: 'A1', version: 'v1' }, till: { namn: 'A1', version: 'v1' },
};
const ge = (plats: number) => ({ handling: 'ge-kort', mal: { plats, hand: 1, kort: 1 } });
const SVEP = { handling: 'svep', mal: {} };
const SVEPKORTET = { ...SVEP, fran: 'A1', till: 'A1' };

async function laggIn(pool: Databaspool, tabell: string, rad: Rad): Promise<void> {
  const kolumner = Object.keys(rad);
  await pool.query(`INSERT INTO ${tabell} (${kolumner.join(', ')}) VALUES (${kolumner.map((_, nr) => `$${nr + 1}`).join(', ')})`, Object.values(rad));
}
/** En vanlig transaktion med gott om tid, så att en lastad dator inte ger ett falskt fel. */
const gor = <T>(pool: Databaspool, arbete: (tx: Tx) => Promise<T>): Promise<T> =>
  transaktion(pool, arbete, { granser: { satsMs: 60_000, lasMs: 60_000 } });

/** Filmdealern med den första versionen, och de andra klippen. */
async function varld(admin: Databaspool, studio: Databaspool, { godkand = true } = {}) {
  await laggInFixtur(admin);
  for (const [id, kind] of [[DEALER, 'film'], [ANNAN, 'film'], [DOCKA, 'docka']] as const) {
    await laggIn(admin, 'studio.dealers', { id, kind, slug: `provdealer-${id.slice(-3)}`, label: 'Provdealer' });
  }
  for (const [id, content_type] of [[FILM, 'video/mp4'], [SPAR, 'application/json'], [GRANNFILM, 'video/mp4']] as const) {
    await laggIn(admin, 'studio.assets', { id, kind: 'filmklipp', store: 'public', path: `prov/film/${id}`, sha256: 'ab'.repeat(32), bytes: 1, content_type });
  }
  await laggIn(admin, 'studio.motion_schedules', { id: SCHEMA, version: 1, game_kind: 'blackjack', label: 'Provschema', table_shape: KLIPP.bordsform });
  const spara = (version: number, ...klipp: readonly Filmklipp[]) => gor(studio, (tx) => sparaFilmdealerversion(tx, {
    dealerId: DEALER, version, schema: { id: SCHEMA, version: 1 }, klipp: klipp.map((ett) => ({ klipp: ett, film: FILM, spar: SPAR })),
  }));
  await spara(1, ettan, { ...ettan, id: TVAAN, plats: 2 }, svepet);
  const granskaVersion = (version: number, review: string) => admin.query(
    'UPDATE studio.film_dealer_versions SET review = $2, reviewed_by = $3, reviewed_at = now() WHERE version = $1', [version, review, KONTO]);
  if (godkand) await granskaVersion(1, 'approved');
  /** Ett nytt klipp utanför versionen: en kopia av ETTAN. */
  const kopia = (id: string, andrat: Rad = {}) => admin.query(
    'INSERT INTO studio.film_clips SELECT (jsonb_populate_record(c, $2::jsonb)).* FROM studio.film_clips c WHERE c.id = $1', [ETTAN, JSON.stringify({ id, ...andrat })]);
  await kopia(NYA);
  await kopia(ANDRA);
  await kopia(GRANNENS, { dealer_id: ANNAN, film_asset_id: GRANNFILM, track_asset_id: null });

  const valTx = async (tx: Tx, id: string, val: Klippval, falt: Partial<Parameters<typeof sparaKlippval>[1]> = {}) => {
    const klipp: Klippref = { slag: 'film', id };
    const revision = (await lasKlippval(tx, DEALER)).val.find((rad) => rad.klipp.id === id)?.revision ?? null;
    return sparaKlippval(tx, { dealerId: DEALER, klipp, revision, val, ...falt }, lasFilmuppgift);
  };
  const granskaTx = (tx: Tx, klippId: string, sag: 'ny' | 'godkand' | 'underkand', svar: 'godkand' | 'underkand', av = KONTO) =>
    granskaFilmklipp(tx, { dealerId: DEALER, klippId, sag, svar, av });
  return {
    admin, studio, spara, granskaVersion, kopia, valTx, granskaTx,
    valj: async (id: string, val: Klippval, falt?: Parameters<typeof valTx>[3]) => assert.equal((await gor(studio, (tx) => valTx(tx, id, val, falt))).utfall, 'sparat'),
    granska: (...argument: Parameters<typeof granskaTx> extends [Tx, ...infer R] ? R : never) => gor(studio, (tx) => granskaTx(tx, ...argument)),
    frys: (av = KONTO) => gor(studio, (tx) => frysFilmdealer(tx, { dealerId: DEALER, av })),
    karta: async () => new Map((await lasDealernsFilmklipp(studio, DEALER)).map((ett) => [ett.klipp.id, ett])),
    /** Vem och när på ett klipp. */
    granskat: async (id: string) => (await admin.query('SELECT review, reviewed_by, reviewed_at FROM studio.film_clips WHERE id = $1', [id])).rows[0],
    /** Versionen som den står i databasen, med varje kolumn. */
    version: async (version: number) => JSON.stringify(await Promise.all(
      ['SELECT * FROM studio.film_dealer_versions WHERE dealer_id = $1 AND version = $2', 'SELECT * FROM studio.film_dealer_clips WHERE dealer_id = $1 AND dealer_version = $2 ORDER BY position']
        .map(async (sql) => (await admin.query(sql, [DEALER, version])).rows))),
    valen: async (version: number) => (await admin.query<{ rad: string }>(
      `SELECT concat_ws(' ', clip_id, choice, frequency, suffix, description, mood, CASE WHEN steerable THEN 'styrs' END, CASE WHEN calm THEN 'lugn' END) AS rad
      FROM studio.film_dealer_clips WHERE dealer_id = $1 AND dealer_version = $2 ORDER BY position`, [DEALER, version])).rows.map(({ rad }) => rad),
    antal: async () => (await admin.query('SELECT FROM studio.film_dealer_versions')).rows.length,
  };
}
async function start(t: TestContext, val?: { godkand?: boolean }) {
  const { pool, som } = await nyPglite(t);
  return { som, ...await varld(pool, som('studio'), val) };
}

/** Koden, och att felet inte bär något värde. */
const nekas = (arbete: Promise<unknown>, kod: string, vad?: string): Promise<void> =>
  assert.rejects(arbete, (fel: unknown) => {
    assert.ok(fel instanceof SakertFel, `${vad ?? ''} ${String(fel)}`);
    assert.deepEqual([fel.kod, fel.message], [kod, kod], vad);
    return true;
  }, vad);

test('samma svar en gång till ändrar varken vem eller när, och godkänt och underkänt går att byta', async (t) => {
  const { granska, granskat, studio } = await start(t);
  const underkant = async () => (await lasFilmuppgift(studio, { id: NYA, dealerId: DEALER }))?.underkant;
  assert.deepEqual(await granska(NYA, 'ny', 'godkand'), { utfall: 'sparat', granskning: 'godkand' });
  const fore = await granskat(NYA);
  assert.deepEqual([fore?.review, fore?.reviewed_by, fore?.reviewed_at instanceof Date], ['approved', KONTO, true]);
  assert.equal(await underkant(), false);
  // Den andra såg klippet som nytt, och svaret är ändå detsamma.
  for (const sag of ['ny', 'godkand'] as const) {
    assert.deepEqual(await granska(NYA, sag, 'godkand', ANNAT_KONTO), { utfall: 'oforandrat', granskning: 'godkand' });
  }
  assert.deepEqual(await granskat(NYA), fore);

  assert.deepEqual(await granska(NYA, 'godkand', 'underkand', ANNAT_KONTO), { utfall: 'sparat', granskning: 'underkand' });
  const efter = await granskat(NYA);
  assert.deepEqual([efter?.review, efter?.reviewed_by], ['rejected', ANNAT_KONTO]);
  assert.equal(await underkant(), true);
  assert.equal((await granska(NYA, 'underkand', 'godkand')).utfall, 'sparat');
});

test('ett gammalt läge är inaktuellt, och ett okänt klipp, en annan dealers klipp och fel form nekas', async (t) => {
  const { som, admin, studio, granska, granskaTx, granskat } = await start(t);
  await nekas(granska(NYA, 'godkand', 'underkand'), 'inaktuell', 'klippet är nytt');
  await granska(NYA, 'ny', 'underkand');
  const fore = await granskat(NYA);
  await nekas(granska(NYA, 'ny', 'godkand'), 'inaktuell', 'klippet är underkänt');

  await laggIn(admin, 'studio.orders', {
    id: nyttId(721), request_key: nyttId(721), dealer_id: ANNAN, method: 'filma-docka', recipe: '{}', plan_hash: 'ab'.repeat(32), created_by: KONTO,
  });
  await admin.query(`INSERT INTO studio.film_clips SELECT (jsonb_populate_record(c, $2::jsonb)).* FROM studio.film_clips c WHERE c.id = $1`,
    [ETTAN, JSON.stringify({ id: nyttId(737), order_id: nyttId(721) })]);
  for (const [id, vad] of [[GRANNENS, 'en annan dealers klipp'], [nyttId(737), 'en annan dealers beställning'], [nyttId(799), 'ett okänt klipp']] as const) {
    await nekas(granska(id, 'ny', 'godkand'), 'saknas', vad);
  }
  const med = (andrat: object) => gor(studio, (tx) => granskaFilmklipp(tx, { dealerId: DEALER, klippId: NYA, sag: 'underkand', svar: 'godkand', av: KONTO, ...andrat }));
  for (const andrat of [{ svar: 'ny' }, { sag: 'pending' }, { av: 'x' }, { klippId: 'x' }, { dealerId: DOCKA }]) await nekas(med(andrat), 'ogiltigt', JSON.stringify(andrat));
  await nekas(med({ dealerId: nyttId(798) }), 'saknas', 'en okänd dealer');
  await nekas(gor(som('dealerworker'), (tx) => granskaTx(tx, NYA, 'underkand', 'godkand')), 'otillganglig', 'bara studion granskar');
  assert.deepEqual(await granskat(NYA), fore);
  assert.equal((await granskat(GRANNENS))?.review, 'pending');
});

test('ett ogranskat klipp låses inte, och godkänt blir valet en ny godkänd version medan den gamla är orörd', async (t) => {
  const { studio, valj, granska, frys, version, valen, antal } = await start(t);
  const forsta = await version(1);
  await valj(NYA, 'forval', { beskrivning: 'Mjukt', styrs: true });
  await valj(ETTAN, 'variant', { hurOfta: 'ofta', slutord: 'rakt' });
  await gor(studio, (tx) => sparaDirektiv(tx, { dealerId: DEALER, kort: SVEPKORTET, revision: null, beskrivning: 'Över duken', stamning: 'stilla', lugn: true }));
  assert.deepEqual(await frys(), { utfall: 'brister', brister: [{ slag: 'ogranskat', uppgift: ge(1) }] });
  assert.equal(await antal(), 1);

  await granska(NYA, 'ny', 'godkand');
  assert.deepEqual(await frys(ANNAT_KONTO), { utfall: 'ny', version: 2, tomma: [] });
  assert.deepEqual(await valen(2), [
    `${ETTAN} variant ofta rakt`, `${TVAAN} forval`, `${SVEPET} forval Över duken stilla lugn`, `${NYA} forval Mjukt styrs`,
  ]);
  const [huvud] = JSON.parse(await version(2)) as [Rad[]];
  const { review, reviewed_by, schedule_id, schedule_version, camera, table_shape } = huvud[0]!;
  assert.deepEqual([review, reviewed_by, schedule_id, schedule_version, camera, table_shape], ['approved', ANNAT_KONTO, SCHEMA, 1, KLIPP.kamera, KLIPP.bordsform]);
  assert.equal(await version(1), forsta);
});

test('oförändrade val ger ingen ny version, och tillbaka till de förra ger den förra versionen', async (t) => {
  const { studio, valj, granska, frys, version, antal } = await start(t);
  assert.deepEqual(await frys(), { utfall: 'oforandrad', version: 1, tomma: [] }, 'utan egna val');
  await valj(ETTAN, 'forval');
  assert.deepEqual(await frys(), { utfall: 'oforandrad', version: 1, tomma: [] }, 'samma val som versionen');

  // ETTAN har ett eget val, TVAAN har det inte. Båda får vika och kommer tillbaka.
  await granska(NYA, 'ny', 'godkand');
  await valj(NYA, 'forval');
  assert.deepEqual(await frys(), { utfall: 'ny', version: 2, tomma: [] });
  const andra = await version(2);
  assert.deepEqual(await frys(ANNAT_KONTO), { utfall: 'oforandrad', version: 2, tomma: [] });
  await valj(NYA, 'bortvald');
  await valj(ETTAN, 'forval');
  assert.deepEqual(await frys(), { utfall: 'oforandrad', version: 1, tomma: [] });

  // En text som töms är borta, också när den senaste versionen har den.
  const direktiv = (revision: number | null, beskrivning: string | null) =>
    gor(studio, (tx) => sparaDirektiv(tx, { dealerId: DEALER, kort: SVEPKORTET, revision, beskrivning, stamning: null, lugn: false }));
  await direktiv(null, 'Över duken');
  assert.deepEqual(await frys(), { utfall: 'ny', version: 3, tomma: [] });
  await direktiv(1, null);
  assert.deepEqual(await frys(), { utfall: 'oforandrad', version: 1, tomma: [] });
  assert.equal(await antal(), 3);
  assert.equal(await version(2), andra, 'en version ändras aldrig');
});

test('versionens förval utan eget val viker för dealerns, och kommer tillbaka också när en ny version har låst det som variant', async (t) => {
  const { kopia, valj, granska, frys, valen, karta } = await start(t);
  const nytt = nyttId(738);
  await kopia(nytt, { seat: 2 });
  await granska(nytt, 'ny', 'godkand');
  await valj(nytt, 'forval');
  assert.deepEqual(await frys(), { utfall: 'ny', version: 2, tomma: [] });
  assert.deepEqual(await valen(2), [`${ETTAN} forval`, `${TVAAN} variant`, `${SVEPET} forval`, `${nytt} forval`]);
  await valj(nytt, 'bortvald');
  const { val, listans, rad } = (await karta()).get(TVAAN)!;
  assert.deepEqual([val, listans, rad], ['forval', 'variant', null]);
  assert.deepEqual(await frys(), { utfall: 'oforandrad', version: 1, tomma: [] });
});

test('följden före raderingen är den som händer, också när versionen har låst förvalet som vek som variant', async (t) => {
  const { studio, valj, granska, frys, valen, karta } = await start(t);
  for (const id of [NYA, ANDRA]) await granska(id, 'ny', 'godkand');
  await valj(ANDRA, 'variant');
  await valj(NYA, 'forval');
  assert.deepEqual(await frys(), { utfall: 'ny', version: 2, tomma: [] });
  assert.ok((await valen(2)).includes(`${ETTAN} variant`));

  const radera = async (id: string) => {
    const [klipp, kartan] = [{ slag: 'film', id } as const, (db: Las) => lasDealernsFilmklipp(db, DEALER)];
    const fore = await kartan(studio);
    const [vantad, revision] = [eftertradaren(fore, klipp), fore.find((ett) => ett.klipp.id === id)!.rad?.revision ?? null];
    const svar = await gor(studio, (tx) => taBortKlipp(tx, { dealerId: DEALER, klipp, revision, lage: 'raderad', av: KONTO, vantad }, { film: lasFilmuppgift, kartan }));
    const nu = [...(await karta()).values()].filter((ett) => ett.val === 'forval' && ett.uppgift.mal.plats === 1);
    return { foljd: vantad.slag === 'tar-over' ? vantad.klipp.id : vantad.slag, rader: svar.andrade.length, forval: nu.map((ett) => [ett.klipp.id, ett.rad?.val ?? null]) };
  };
  assert.deepEqual(await radera(NYA), { foljd: ETTAN, rader: 1, forval: [[ETTAN, null]] }, 'före den godkända varianten, och utan rad');
  assert.deepEqual(await radera(ETTAN), { foljd: ANDRA, rader: 2, forval: [[ANDRA, 'forval']] });
  assert.deepEqual(await radera(ANDRA), { foljd: 'hal', rader: 1, forval: [] });
});

test('ett underkänt klipp låses aldrig, och ett tömt kort är en brist bara när handlingen krävs', async (t) => {
  const { admin, valj, granska, frys, version, valen, antal } = await start(t);
  const forsta = await version(1);
  // TVAAN står i en godkänd version och är ensamt på sitt kort.
  await granska(TVAAN, 'ny', 'underkand');
  await valj(SVEPET, 'bortvald');
  assert.deepEqual(await frys(), { utfall: 'brister', brister: [{ slag: 'utan-klipp', uppgift: ge(2) }] });
  await granska(TVAAN, 'underkand', 'godkand');
  await valj(ETTAN, 'variant');
  assert.deepEqual(await frys(), { utfall: 'brister', brister: [{ slag: 'utan-forval', uppgift: ge(1) }] });
  assert.equal(await antal(), 1);

  await valj(ETTAN, 'forval');
  assert.deepEqual(await frys(), { utfall: 'ny', version: 2, tomma: [SVEP] });
  assert.deepEqual(await valen(2), [`${ETTAN} forval`, `${TVAAN} forval`]);
  // Ett spärrat klipp räknas som borta, med samma brist.
  await admin.query("UPDATE studio.film_clips SET rights = 'blocked' WHERE id = $1", [ETTAN]);
  assert.deepEqual(await frys(), { utfall: 'brister', brister: [{ slag: 'utan-klipp', uppgift: ge(1) }] });
  assert.equal(await version(1), forsta);
});

test('klarade den godkända versionen vägen hem får dealerns val inte ta bort den', async (t) => {
  const { spara, granskaVersion, valj, frys, antal } = await start(t);
  const [vilan, skon] = [svepet.fran, ettan.fran];
  const steg = (nr: number, handling: string, fran: Filmklipp['fran'], till: Filmklipp['till']): Filmklipp => ({ ...svepet, id: nyttId(nr), handling, fran, till });
  await spara(2, steg(741, 'vila', vilan, vilan), steg(742, 'till-skon', vilan, skon), ettan, steg(743, 'fran-skon', skon, vilan));
  await granskaVersion(2, 'approved');
  assert.deepEqual(await frys(), { utfall: 'oforandrad', version: 2, tomma: [] });
  await valj(nyttId(743), 'bortvald');
  assert.deepEqual(await frys(), { utfall: 'brister', brister: [{ slag: 'utan-klipp', uppgift: { handling: 'fran-skon', mal: {} } }] });
  assert.equal(await antal(), 2);
});

test('en version som väntar är en brist, en underkänd hoppas över, och utan version eller i en dealer ur bruk nekas låsningen', async (t) => {
  const { admin, studio, spara, granskaVersion, frys, version } = await start(t, { godkand: false });
  assert.deepEqual(await frys(), { utfall: 'brister', brister: [ge(1), ge(2), SVEP].map((uppgift) => ({ slag: 'ogranskat', uppgift })) });
  await granskaVersion(1, 'approved');
  await spara(2, svepet);
  assert.deepEqual(await frys(), { utfall: 'brister', brister: [{ slag: 'ogranskat', uppgift: SVEP }] });
  await granskaVersion(2, 'rejected');
  assert.deepEqual(await frys(), { utfall: 'oforandrad', version: 1, tomma: [] });

  const hos = (dealerId: string, av: string = KONTO) => gor(studio, (tx) => frysFilmdealer(tx, { dealerId, av }));
  await nekas(hos(ANNAN), 'saknas', 'en dealer utan version');
  await nekas(hos(DOCKA), 'ogiltigt', 'en docka');
  await nekas(hos(DEALER, 'x'), 'ogiltigt', 'inget konto');
  const fore = await version(1);
  await admin.query("UPDATE studio.dealers SET status = 'retired' WHERE id = $1", [DEALER]);
  await nekas(frys(), 'inaktuell', 'ur bruk');
  assert.equal(await version(1), fore);
});

test('kartan visar det som låses, med granskningen och valen, och inget om underlaget', async (t) => {
  const { admin, studio, kopia, valj, granska, frys, karta, valen } = await start(t);
  await admin.query("UPDATE studio.film_clips SET remarks = 'Provperson A blinkar' WHERE dealer_id = $1", [DEALER]);
  const [sparrat, kameran] = [nyttId(738), nyttId(739)];
  await kopia(sparrat, { rights: 'blocked' });
  await kopia(kameran, { camera: 'kamera-2' });
  await valj(kameran, 'variant');
  await granska(NYA, 'ny', 'godkand');
  await valj(NYA, 'forval');
  await valj(ANDRA, 'variant');
  await granska(ANDRA, 'ny', 'underkand');
  await valj(SVEPET, 'bortvald');

  const fore = await karta();
  assert.deepEqual([...fore].map(([id, { granskning, val, listans, rad, foljerMed, garAttValja }]) => [id, granskning, val, listans, rad?.val ?? null, foljerMed, garAttValja]), [
    [ETTAN, 'ny', 'variant', 'forval', null, true, true],
    [TVAAN, 'ny', 'forval', 'forval', null, true, true],
    [SVEPET, 'ny', 'bortvald', 'forval', 'bortvald', false, true],
    [NYA, 'godkand', 'forval', null, 'forval', true, true],
    // Valet står kvar i raden, men ett underkänt klipp spelas aldrig och går inte att välja.
    [ANDRA, 'underkand', 'bortvald', null, 'variant', false, false],
    // Versionen har en enda kamera.
    [kameran, 'ny', 'bortvald', null, 'variant', false, true],
  ]);
  assert.deepEqual(fore.get(NYA)!.uppgift, (await lasFilmuppgift(studio, { id: NYA, dealerId: DEALER }))?.uppgift);
  for (const ett of fore.values()) assert.deepEqual(Object.keys(ett).toSorted(), ['foljerMed', 'garAttValja', 'granskning', 'klipp', 'kort', 'listans', 'rad', 'uppgift', 'val', 'viker']);
  assert.ok(!JSON.stringify([...fore]).includes('blinkar'));

  assert.deepEqual(await frys(), { utfall: 'ny', version: 2, tomma: [SVEP] });
  assert.deepEqual(await valen(2), [...fore.values()].filter(({ foljerMed }) => foljerMed).map(({ klipp, val }) => `${klipp.id} ${val}`));
  await admin.query('UPDATE studio.clip_choices SET removed_at = now(), removed_by = $2 WHERE clip_id = $1', [SVEPET, KONTO]);
  assert.equal((await karta()).has(SVEPET), false, 'raderat');
  assert.deepEqual((await lasDealernsFilmklipp(studio, ANNAN)).map(({ klipp }) => klipp.id), [GRANNENS]);
  for (const okand of [nyttId(798), 'x']) assert.deepEqual(await lasDealernsFilmklipp(studio, okand), []);
});

test('en dealer vars person raderas går varken att granska eller låsa', async (t) => {
  const { admin, granska, valj, frys, granskat, antal } = await start(t);
  await granska(NYA, 'ny', 'godkand');
  await valj(NYA, 'forval');
  await laggIn(admin, 'studio.persons', { id: PERSON, slug: 'provperson-a', label: 'Provperson A', created_by: KONTO });
  await admin.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [PERSON, DEALER]);
  await granska(ANDRA, 'ny', 'underkand');
  const fore = await granskat(ANDRA);
  await admin.query("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [PERSON]);
  await nekas(granska(ANDRA, 'underkand', 'godkand'), 'ogiltigt');
  await nekas(granska(ANDRA, 'underkand', 'underkand'), 'ogiltigt', 'också samma svar');
  await nekas(frys(), 'ogiltigt');
  assert.deepEqual(await granskat(ANDRA), fore);
  assert.equal(await antal(), 1);
});

// Två samtidigt -----------------------------------------------------------------------------------------------------------

/** Den första är gjord men inte sparad när den andra börjar. Att den andra väntar läses i databasens låskö, aldrig med en paus. */
async function samtidigt<A, B>(admin: Databaspool, pool: Databaspool, forst: (tx: Tx) => Promise<A>, sedan: (tx: Tx) => Promise<B>) {
  const [gjort, grind] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const forsta = gor(pool, async (tx) => {
    const svar = await forst(tx);
    gjort.resolve();
    await grind.promise;
    return svar;
  });
  await Promise.race([gjort.promise, forsta]);
  const andra = gor(pool, sedan);
  andra.catch(() => undefined);
  const sql = "SELECT FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'";
  for (const slut = Date.now() + 30_000; (await admin.query(sql)).rows.length !== 1; await vila(10)) {
    assert.ok(Date.now() < slut, 'den andra skulle vänta på den första');
  }
  grind.resolve();
  await forsta;
  return andra;
}
async function startRiktig(t: TestContext) {
  const { admin, som } = await nyProvdatabas(t);
  return varld(admin, som('studio'));
}

test('ett val på ett klipp som just underkändes är inaktuellt, och bortvald går', async (t) => {
  const { admin, studio, granskaTx, valTx, karta } = await startRiktig(t);
  for (const val of ['forval', 'variant'] as const) {
    const id = val === 'forval' ? NYA : ANDRA;
    await nekas(samtidigt(admin, studio, (tx) => granskaTx(tx, id, 'ny', 'underkand'), (tx) => valTx(tx, id, val)), 'inaktuell', val);
    assert.equal((await karta()).get(id)!.rad, null, 'inget är sparat');
  }
  assert.equal((await gor(studio, (tx) => valTx(tx, NYA, 'bortvald'))).utfall, 'sparat');
  // Två som granskar samtidigt: den andra såg klippet som nytt.
  await nekas(samtidigt(admin, studio, (tx) => granskaTx(tx, TVAAN, 'ny', 'godkand'), (tx) => granskaTx(tx, TVAAN, 'ny', 'underkand', ANNAT_KONTO)), 'inaktuell');
  assert.equal((await karta()).get(TVAAN)!.granskning, 'godkand');
});

test('två samtidiga val på samma kort ger ett förval', async (t) => {
  const { admin, studio, valTx, karta } = await startRiktig(t);
  const svar = await samtidigt(admin, studio, (tx) => valTx(tx, NYA, 'forval'), (tx) => valTx(tx, ANDRA, 'forval'));
  assert.equal(svar.utfall, 'sparat');
  const nu = await karta();
  assert.deepEqual([ETTAN, NYA, ANDRA].map((id) => nu.get(id)!.val), ['variant', 'variant', 'forval']);
});

test('låsningen väntar på ett val som sparas, och två som låser samtidigt får samma version', async (t) => {
  const { admin, studio, granska, valTx, valen, antal } = await startRiktig(t);
  await granska(NYA, 'ny', 'godkand');
  const las = (tx: Tx) => frysFilmdealer(tx, { dealerId: DEALER, av: KONTO });
  assert.deepEqual(await samtidigt(admin, studio, (tx) => valTx(tx, NYA, 'forval'), las), { utfall: 'ny', version: 2, tomma: [] });
  assert.deepEqual(await valen(2), [`${ETTAN} variant`, `${TVAAN} forval`, `${SVEPET} forval`, `${NYA} forval`]);
  await gor(studio, (tx) => valTx(tx, ETTAN, 'bortvald'));
  assert.deepEqual(await samtidigt(admin, studio, las, las), { utfall: 'oforandrad', version: 3, tomma: [] });
  assert.equal(await antal(), 3);
});
