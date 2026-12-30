// Beställningen i schema/061-bestallning.sql: spärrarna, i PGlite. Rollerna och två anslutningar provas i roller-bestallning.test.ts.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { installera, lasSchemafiler, planera } from '@scout/grund-databas/installera';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Fragare, Rad } from '../typer.ts';
import {
  andraJobb, bestallning, dealer, DEALER, jobb, KORS, kop, laggInDealrar, LEVERANTOR, nekas, nyttId, PERSON, PLAN, slut, tak,
} from './hjalp-bestallning.ts';
import { KLIPP, laggIn, laggInFilm, nyttKlipp } from './hjalp-film.ts';

const av = ID.konton.scout;
const FAST = nekas('append_only');
const UPPTAGET = nekas('jobs_active_target', '23505');
/** Ett värde som måste finnas saknas. Databasen nämner kolumnen, inte en regel. */
const saknas = (column: string): { code: string; column: string } => ({ code: '23502', column });

async function medDealrar(t: TestContext) {
  const prov = await nyPglite(t);
  await laggInFixtur(prov.pool);
  await laggInDealrar(prov.pool);
  return prov;
}
const las = async (fragare: Fragare, sql: string, varden?: readonly unknown[]): Promise<Rad[]> => (await fragare.query(sql, varden)).rows;

// Installationen --------------------------------------------------------------------------------------------------

/** Skrivna som före filen: köpet har ingen dealer och taket inget konto. */
const GAMMALT_JOBB = `
  INSERT INTO identity.accounts (id, role, display_name) VALUES ('${av}', 'admin', 'Konto 1');
  INSERT INTO studio.persons (id, slug, label, created_by) VALUES ('${PERSON.a}', 'person-a', 'Person A', '${av}');
  INSERT INTO studio.jobs (id, kind, payload, max_attempts, lease_seconds, created_by) VALUES
    ('${nyttId(831)}', 'prov-steg', '{"steg": 1}', 3, 60, '${av}'), ('${nyttId(832)}', 'prov-steg', '{"steg": 1}', 3, 60, '${av}')`;
const GAMLA = {
  purchases: `INSERT INTO studio.purchases (job_id, step, person_id, provider, credits_max, approved_by)
    VALUES ('${nyttId(831)}', 'steg-1', '${PERSON.a}', '${LEVERANTOR}', 30, '${av}')`,
  purchase_limits: `INSERT INTO studio.purchase_limits (provider, per_purchase, per_day) VALUES ('${LEVERANTOR}', 10, 100)`,
};

test('filen kräver att köpen och taken är tomma: annars faller den med tabellens namn, och inget är sparat', async (t) => {
  const { pool, som } = await nyPglite(t, { tom: true });
  const migrator = som('migrator');
  for (const { version, namn, kontrollsumma, sql } of (await lasSchemafiler()).filter((ett) => ett.version < 61)) {
    await migrator.query(`BEGIN; SET LOCAL search_path = pg_catalog; ${sql};
      INSERT INTO ops.schema_migrations (version, name, checksum, commit_sha) VALUES (${version}, '${namn}', '${kontrollsumma}', '${'0'.repeat(40)}'); COMMIT`);
  }
  await pool.query(GAMMALT_JOBB);
  const { mal, attKora } = await planera(migrator);
  assert.deepEqual(attKora.filter(({ version }) => version <= 61).map(({ version }) => version), [61]);
  const kor = () => installera(migrator, { mal, bekrafta: true, commit: '0'.repeat(40) });
  const jobben = (): Promise<Rad[]> => las(pool, 'SELECT * FROM studio.jobs ORDER BY id');
  const fore = await jobben();

  for (const [tabell, sats] of Object.entries(GAMLA)) {
    await pool.query(sats);
    const rader = await las(pool, `SELECT * FROM studio.${tabell}`);
    assert.equal(rader.length, 1);
    await assert.rejects(kor(), (fel: Error) => {
      assert.match(fel.message, new RegExp(`^061-bestallning föll \\(P0001\\): studio\\.${tabell} har rader`));
      assert.ok(!fel.message.includes(LEVERANTOR) && !fel.message.includes(av), 'Radens innehåll står inte i felet.');
      return true;
    }, tabell);
    // Samma kolumner som förut, i båda tabellerna.
    assert.deepEqual(await las(pool, `SELECT * FROM studio.${tabell}`), rader);
    assert.deepEqual(await jobben(), fore);
    assert.deepEqual(await las(pool, `SELECT to_regclass('studio.orders') AS tabell, (SELECT max(version) FROM ops.schema_migrations WHERE version >= 61) AS version`),
      [{ tabell: null, version: null }]);
    await pool.query(`DELETE FROM studio.${tabell}`);
  }

  assert.equal((await kor()).klar, true);
  // Två gamla jobb av samma typ är kvar som de var. Utan mål krockar de inte.
  assert.equal(fore.length, 2);
  assert.deepEqual(await jobben(), fore.map((rad) => ({ ...rad, order_id: null, person_id: null, target_key: null })));
});

// Jobbens mål -----------------------------------------------------------------------------------------------------

test('samma typ och mål är aldrig köat eller igång två gånger, och går in igen när det första är klart', async (t) => {
  const { pool } = await medDealrar(t);
  for (const [nr, status] of (['succeeded', 'failed', 'cancelled'] as const).entries()) {
    const target_key = `dealer:${nr}/version.1_a-B`;
    const [forsta, andra, tredje] = [831 + 10 * nr, 832 + 10 * nr, 833 + 10 * nr] as const;
    await jobb(pool, forsta, { target_key });
    await assert.rejects(jobb(pool, andra, { target_key }), UPPTAGET, 'Det första är köat.');
    await andraJobb(pool, forsta, KORS);
    await assert.rejects(jobb(pool, andra, { target_key }), UPPTAGET, 'Det första pågår.');
    await andraJobb(pool, forsta, slut(status));
    await jobb(pool, andra, { target_key });
    // Det nya spärrar i sin tur, både ett tredje och att det första köas om.
    await assert.rejects(jobb(pool, tredje, { target_key }), UPPTAGET, status);
    await assert.rejects(andraJobb(pool, forsta, `status = 'queued', finished_at = NULL`), UPPTAGET, status);
  }
  // En annan typ eller ett annat mål går bredvid, och ett jobb utan mål prövas inte.
  await jobb(pool, 861, { target_key: 'mal-1' });
  await jobb(pool, 862, { target_key: 'mal-1', kind: 'prov-steg-2' });
  await jobb(pool, 863, { target_key: 'mal-2' });
  await jobb(pool, 864);
  await jobb(pool, 865);
});

test('ett mål är 1 till 200 tecken utan blanksteg, och jobbets beställning och person finns', async (t) => {
  const { pool } = await medDealrar(t);
  await jobb(pool, 831, { target_key: 'a'.repeat(200) });
  for (const target_key of ['', 'a'.repeat(201), 'mal 1', 'mål-1', 'mal-1\n']) {
    await assert.rejects(jobb(pool, 832, { target_key }), nekas('jobs_target_key_check'), JSON.stringify(target_key));
  }
  await assert.rejects(jobb(pool, 832, { order_id: nyttId(899) }), nekas('jobs_order_id_fkey', '23503'));
  await assert.rejects(jobb(pool, 832, { person_id: nyttId(899) }), nekas('jobs_person_id_fkey', '23503'));
  await bestallning(pool, 821, { dealer_id: DEALER.medPersonA, person_id: PERSON.a });
  await jobb(pool, 832, { order_id: nyttId(821), person_id: PERSON.a });
});

test('ett jobb ur en beställning har dealerns person, också när dealern saknar person', async (t) => {
  const { pool } = await medDealrar(t);
  const FEL = nekas('job_person_follows_dealer');
  await bestallning(pool, 821, { dealer_id: DEALER.medPersonA, person_id: PERSON.a });
  await bestallning(pool, 822);
  const [medA, utan] = [{ order_id: nyttId(821) }, { order_id: nyttId(822) }];
  await assert.rejects(jobb(pool, 831, medA), FEL, 'Jobbet saknar person.');
  await assert.rejects(jobb(pool, 831, { ...medA, person_id: PERSON.b }), FEL, 'Fel person.');
  await assert.rejects(jobb(pool, 831, { ...utan, person_id: PERSON.a }), FEL, 'Dealern saknar person.');
  await jobb(pool, 831, { ...medA, person_id: PERSON.a });
  await jobb(pool, 832, utan);
  // Utan beställning finns ingen dealer att jämföra med.
  await jobb(pool, 833, { person_id: PERSON.b });

  // Spärren gäller också när raden ändras i efterhand.
  await assert.rejects(andraJobb(pool, 831, 'person_id = NULL'), FEL);
  await assert.rejects(andraJobb(pool, 831, `order_id = '${nyttId(822)}'`), FEL);
  await assert.rejects(andraJobb(pool, 833, `order_id = '${nyttId(821)}'`), FEL);

  // Dealern får sin person senare. Det gamla jobbet går att föra framåt, och nästa jobb ur samma beställning har personen.
  await pool.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [PERSON.b, DEALER.utanPerson]);
  await andraJobb(pool, 832, KORS);
  await assert.rejects(jobb(pool, 834, utan), FEL);
  await jobb(pool, 834, { ...utan, person_id: PERSON.b });
});

// Beställningen ---------------------------------------------------------------------------------------------------

test('samma request_key ger samma beställning, och numret räknas av databasen', async (t) => {
  const { pool } = await medDealrar(t);
  const nyckel = nyttId(820);
  const bestall = (nr: number, plan_hash = PLAN): Promise<Rad[]> => las(pool,
    `INSERT INTO studio.orders (id, request_key, dealer_id, method, recipe, plan_hash, created_by) VALUES ($1, $2, $3, 'filma-docka', '{}', $4, $5)
     ON CONFLICT (request_key) DO NOTHING RETURNING id`, [nyttId(nr), nyckel, DEALER.utanPerson, plan_hash, av]);
  assert.deepEqual(await bestall(821), [{ id: nyttId(821) }]);
  assert.deepEqual(await bestall(822), []);
  assert.deepEqual(await bestall(822, 'cd'.repeat(32)), [], 'Ett annat innehåll ger ändå den första.');
  await assert.rejects(bestallning(pool, 822, { request_key: nyckel }), nekas('orders_request_key', '23505'));
  assert.deepEqual(await las(pool, 'SELECT id, plan_hash FROM studio.orders WHERE request_key = $1', [nyckel]), [{ id: nyttId(821), plan_hash: PLAN }]);

  // Samma innehåll med en ny nyckel är en ny beställning, med ett högre nummer.
  await bestallning(pool, 823);
  const nummer = (await las(pool, 'SELECT id, number FROM studio.orders ORDER BY number')).map(({ id, number }) => ({ id, number }));
  assert.deepEqual(nummer.map(({ id }) => id), [nyttId(821), nyttId(823)]);
  assert.ok(Number(nummer[0]!.number) >= 1 && Number(nummer[1]!.number) > Number(nummer[0]!.number));
  await assert.rejects(bestallning(pool, 824, { number: 900 }), { code: '428C9' }, 'Ingen väljer numret själv.');
  await assert.rejects(
    pool.query(
      `INSERT INTO studio.orders (number, request_key, dealer_id, method, recipe, plan_hash, created_by) OVERRIDING SYSTEM VALUE
       SELECT number, gen_random_uuid(), dealer_id, method, recipe, plan_hash, created_by FROM studio.orders LIMIT 1`), nekas('orders_number_key', '23505'));
});

test('beställningens fält har sina gränser', async (t) => {
  const { pool } = await medDealrar(t);
  // Databasens egen text för fältet är nio tecken utöver värdet. å är ett tecken men två byte.
  const recept = (langd: number): string => JSON.stringify({ a: 'å'.repeat(langd - 9) });
  await bestallning(pool, 821, { recipe: recept(16_384), note: 'å'.repeat(500), dealer_id: DEALER.medPersonA, person_id: PERSON.a });
  assert.deepEqual(await las(pool, 'SELECT char_length(recipe::text) AS langd FROM studio.orders'), [{ langd: 16_384 }]);

  const fel: [Rad, object][] = [
    [{ recipe: recept(16_385) }, nekas('orders_recipe_check')],
    [{ recipe: '[]' }, nekas('orders_recipe_check')],
    [{ recipe: '"text"' }, nekas('orders_recipe_check')],
    [{ recipe: null }, saknas('recipe')],
    [{ note: 'a'.repeat(501) }, nekas('orders_note_check')],
    [{ note: '' }, nekas('orders_note_check')],
    [{ method: 'Filma docka' }, nekas('orders_method_check')],
    [{ method: 'a'.repeat(41) }, nekas('orders_method_check')],
    [{ plan_hash: 'AB'.repeat(32) }, nekas('orders_plan_hash_check')],
    [{ plan_hash: 'ab'.repeat(31) }, nekas('orders_plan_hash_check')],
    [{ request_key: null }, saknas('request_key')],
    [{ dealer_id: null }, saknas('dealer_id')],
    [{ dealer_id: nyttId(899) }, nekas('orders_dealer_id_fkey', '23503')],
    [{ person_id: nyttId(899) }, nekas('order_person_follows_dealer')],
    [{ created_by: null }, saknas('created_by')],
  ];
  for (const [andrat, vantat] of fel) await assert.rejects(bestallning(pool, 822, andrat), vantat, JSON.stringify(vantat));
  // Dealerns person prövas före nyckeln. Spärren stängs av här, så att det är nyckeln som nekar en person som inte finns.
  await pool.query('ALTER TABLE studio.orders DISABLE TRIGGER order_person_follows_dealer');
  await assert.rejects(bestallning(pool, 822, { person_id: nyttId(899) }), nekas('orders_person_id_fkey', '23503'));
});

test('en beställning är fast, men anteckningen går att tömma', async (t) => {
  const { pool } = await medDealrar(t);
  await bestallning(pool, 821, { note: 'Anteckning', dealer_id: DEALER.medPersonA, person_id: PERSON.a });
  const [fore] = await las(pool, 'SELECT * FROM studio.orders');
  for (const sats of [`recipe = '{"a": 1}'`, `method = 'annat'`, `dealer_id = '${DEALER.utanPerson}'`, 'person_id = NULL', `plan_hash = '${'cd'.repeat(32)}'`,
    'request_key = gen_random_uuid()', `created_at = '2026-01-01'`, `created_by = '${ID.konton.aAdmin}'`, `note = NULL, recipe = '{"a": 1}'`]) {
    await assert.rejects(pool.query(`UPDATE studio.orders SET ${sats}`), FAST, sats);
  }
  await assert.rejects(pool.query('DELETE FROM studio.orders'), FAST);
  // Klippen töms med, och de har samma spärr. Den stängs av här, så att det är beställningens egen som nekar.
  for (const tabell of ['film_clips', 'film_dealer_clips']) await pool.query(`ALTER TABLE studio.${tabell} DISABLE TRIGGER append_only_truncate`);
  await assert.rejects(pool.query('TRUNCATE studio.orders CASCADE'), FAST);
  await pool.query('UPDATE studio.orders SET note = NULL');
  assert.deepEqual(await las(pool, 'SELECT * FROM studio.orders'), [{ ...fore, note: null }]);
});

test('klippet vet vilken beställning det kom ur, och det byts aldrig', async (t) => {
  const { pool } = await medDealrar(t);
  await laggInFilm(pool);
  await bestallning(pool, 821);
  await bestallning(pool, 822);
  await nyttKlipp(pool, nyttId(871), { order_id: nyttId(821) });
  await assert.rejects(nyttKlipp(pool, nyttId(872), { order_id: nyttId(899) }), nekas('film_clips_order_id_fkey', '23503'));
  const andra = (id: string, order: string): Promise<unknown> => pool.query(`UPDATE studio.film_clips SET order_id = ${order} WHERE id = $1`, [id]);
  await assert.rejects(andra(nyttId(871), `'${nyttId(822)}'`), FAST);
  await assert.rejects(andra(nyttId(871), 'NULL'), FAST);
  await assert.rejects(andra(KLIPP.forsta, `'${nyttId(821)}'`), FAST, 'Ett äldre klipp får inget nummer i efterhand.');
});

// Arbetarnas mappar -----------------------------------------------------------------------------------------------

test('en mapp är en rad per jobb och arbetare, och samma arbetare öppnar den igen', async (t) => {
  const { pool } = await medDealrar(t);
  await jobb(pool, 831);
  await jobb(pool, 832);
  const mapp = (job: number, worker_id: string, andrat: Rad = {}): Promise<void> =>
    laggIn(pool, 'studio.job_workdirs', { job_id: nyttId(job), worker_id, ...andrat });
  const oppna = (worker_id: string): Promise<unknown> => pool.query(
    `INSERT INTO studio.job_workdirs (job_id, worker_id) VALUES ($1, $2) ON CONFLICT (job_id, worker_id) DO UPDATE SET cleared_at = NULL`, [nyttId(831), worker_id]);
  await mapp(831, 'arbetare-1', { opened_at: '2026-01-01T00:00:00Z' });
  await assert.rejects(mapp(831, 'arbetare-1'), nekas('job_workdirs_pkey', '23505'));
  await mapp(831, 'arbetare-2');
  await mapp(832, 'arbetare-1');

  const tom = (tid: string): Promise<unknown> =>
    pool.query(`UPDATE studio.job_workdirs SET cleared_at = $2 WHERE job_id = $1 AND worker_id = 'arbetare-1'`, [nyttId(831), tid]);
  await assert.rejects(tom('2025-12-31T23:59:59Z'), nekas('job_workdirs_cleared_after_opened'));
  await tom('2026-01-02T00:00:00Z');
  const kvar = async (): Promise<Rad[]> => las(pool, 'SELECT job_id, worker_id FROM studio.job_workdirs WHERE cleared_at IS NULL ORDER BY 1, 2');
  const andras = [{ job_id: nyttId(831), worker_id: 'arbetare-2' }, { job_id: nyttId(832), worker_id: 'arbetare-1' }];
  assert.deepEqual(await kvar(), andras, 'Den andra datorn har filerna kvar.');
  await oppna('arbetare-1');
  assert.deepEqual(await kvar(), [{ job_id: nyttId(831), worker_id: 'arbetare-1' }, ...andras]);
  assert.deepEqual(await las(pool, `SELECT opened_at FROM studio.job_workdirs WHERE job_id = $1 AND worker_id = 'arbetare-1'`, [nyttId(831)]),
    [{ opened_at: new Date('2026-01-01T00:00:00Z') }], 'opened_at är första gången.');

  for (const namn of ['', 'arbetare 1', 'a'.repeat(129)]) await assert.rejects(mapp(832, namn), nekas('job_workdirs_worker_id_check'), namn);
  await assert.rejects(mapp(899, 'arbetare-1'), nekas('job_workdirs_job_id_fkey', '23503'));
});

// Köpen -----------------------------------------------------------------------------------------------------------

test('köpets person är alltid dealerns, också när dealern saknar person', async (t) => {
  const { pool } = await medDealrar(t);
  await jobb(pool, 831);
  const FEL = nekas('purchase_person_follows_dealer');
  const { utanPerson, medPersonA } = DEALER;
  await kop(pool, 841, 831, { dealer_id: utanPerson });
  await assert.rejects(kop(pool, 842, 831, { dealer_id: utanPerson, person_id: PERSON.a }), FEL, 'Dealern saknar person.');
  await assert.rejects(kop(pool, 842, 831, { dealer_id: medPersonA }), FEL, 'Köpet saknar person.');
  await assert.rejects(kop(pool, 842, 831, { dealer_id: medPersonA, person_id: PERSON.b }), FEL, 'Fel person.');
  await kop(pool, 842, 831, { dealer_id: medPersonA, person_id: PERSON.a });
  await assert.rejects(kop(pool, 843, 831, { dealer_id: null }), saknas('dealer_id'));
  await assert.rejects(kop(pool, 843, 831, { dealer_id: nyttId(899) }), nekas('purchases_dealer_id_fkey', '23503'));

  // Spärren gäller också när raden ändras i efterhand.
  const andra = (nr: number, sats: string): Promise<unknown> => pool.query(`UPDATE studio.purchases SET ${sats} WHERE id = $1`, [nyttId(nr)]);
  await assert.rejects(andra(842, 'person_id = NULL'), FEL);
  await assert.rejects(andra(842, `dealer_id = '${utanPerson}'`), FEL);
  await assert.rejects(andra(841, `dealer_id = '${medPersonA}'`), FEL);

  // Dealern får sin person senare. Det gamla köpet går att föra framåt, och nästa köp måste ha personen.
  await pool.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [PERSON.b, utanPerson]);
  await andra(841, `state = 'submitted'`);
  await assert.rejects(kop(pool, 843, 831), FEL);
  await kop(pool, 843, 831, { person_id: PERSON.b });
});

test('köpet har samma dealer och person som jobbet', async (t) => {
  const { pool } = await medDealrar(t);
  const FEL = nekas('purchase_follows_job');
  const medA = { dealer_id: DEALER.medPersonA, person_id: PERSON.a };
  await dealer(pool, 813, PERSON.a);
  await bestallning(pool, 821, medA);
  await bestallning(pool, 822);
  await jobb(pool, 831, { order_id: nyttId(821), person_id: PERSON.a });
  await jobb(pool, 832, { person_id: PERSON.a });
  await jobb(pool, 833, { order_id: nyttId(822) });
  await jobb(pool, 834);

  await assert.rejects(kop(pool, 841, 831), FEL, 'En dealer utan person, i ett jobb för person A.');
  await assert.rejects(kop(pool, 841, 831, { ...medA, dealer_id: nyttId(813) }), FEL, 'Rätt person men en annan dealer än beställningens.');
  await assert.rejects(kop(pool, 841, 832), FEL, 'Jobbet har ingen beställning, men en person.');
  await assert.rejects(kop(pool, 841, 833, medA), FEL, 'Beställningen gäller dealern utan person.');
  await kop(pool, 841, 831, medA);
  await kop(pool, 842, 832, { ...medA, dealer_id: nyttId(813) });
  await kop(pool, 843, 833);
  await kop(pool, 844, 834, medA);

  // Spärren gäller också när raden ändras i efterhand.
  const andra = (nr: number, sats: string): Promise<unknown> => pool.query(`UPDATE studio.purchases SET ${sats} WHERE id = $1`, [nyttId(nr)]);
  await assert.rejects(andra(841, `dealer_id = '${nyttId(813)}'`), FEL);
  await assert.rejects(andra(841, `dealer_id = '${DEALER.utanPerson}', person_id = NULL`), FEL);
  await assert.rejects(andra(844, `job_id = '${nyttId(833)}'`), FEL);

  // Jobbet skrevs innan dealern fick sin person. Köpet har dealerns, och går in.
  await pool.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [PERSON.b, DEALER.utanPerson]);
  await kop(pool, 845, 833, { person_id: PERSON.b });
});

test('beviset för radering finns helt eller inte alls, bara efter köpets slut och bara en gång', async (t) => {
  const { pool } = await medDealrar(t);
  await jobb(pool, 831);
  const andra = (nr: number, sats: string): Promise<unknown> => pool.query(`UPDATE studio.purchases SET ${sats} WHERE id = $1`, [nyttId(nr)]);
  const TID = `provider_erased_at = '2026-01-02T00:00:00Z'`;
  const BEVIS = `provider_erasure = '{"svar": 1}'`;
  const HELT = `${TID}, ${BEVIS}`;
  for (const [nr, avslut] of [
    [841, `state = 'succeeded', credits_charged = 1, finished_at = '2026-01-02T00:00:00Z'`],
    [842, `state = 'failed', finished_at = '2026-01-02T00:00:00Z'`],
  ] as const) {
    await kop(pool, nr, 831);
    for (const sats of ['step = step', `state = 'submitted'`, `state = 'unknown'`]) {
      await andra(nr, sats);
      await assert.rejects(andra(nr, HELT), nekas('purchases_erasure_after_finish'), sats);
    }
    await andra(nr, avslut);
    await assert.rejects(andra(nr, TID), nekas('purchases_erasure_whole'));
    await assert.rejects(andra(nr, BEVIS), nekas('purchases_erasure_whole'));
    for (const fel of ['[]', '1', JSON.stringify({ a: 'a'.repeat(16_376) })]) {
      await assert.rejects(andra(nr, `${TID}, provider_erasure = '${fel}'`), nekas('purchases_provider_erasure_check'), fel.slice(0, 20));
    }
    await assert.rejects(andra(nr, `provider_erased_at = '2026-01-01T23:59:59Z', ${BEVIS}`), nekas('purchases_erasure_after_finish'), 'Före köpets slut.');
    await andra(nr, HELT);
    for (const sats of [`provider_erased_at = '2026-01-03'`, `provider_erasure = '{"svar": 2}'`, 'provider_erased_at = NULL, provider_erasure = NULL']) {
      await assert.rejects(andra(nr, sats), nekas('purchase_erasure_is_final'), sats);
    }
    // Samma bevis en gång till är ingen ändring, så ett steg som körs om faller inte.
    await andra(nr, HELT);
  }
  assert.deepEqual(await las(pool, 'SELECT DISTINCT provider_erased_at, provider_erasure FROM studio.purchases'),
    [{ provider_erased_at: new Date('2026-01-02T00:00:00Z'), provider_erasure: { svar: 1 } }]);
});

// Taken -----------------------------------------------------------------------------------------------------------

test('ett tak har ett konto, och varje ändring höjer numret med ett', async (t) => {
  const { pool } = await medDealrar(t);
  await assert.rejects(tak(pool, { approver_id: null }), saknas('approver_id'));
  await assert.rejects(tak(pool, { approver_id: nyttId(899) }), nekas('purchase_limits_approver_id_fkey', '23503'));
  await tak(pool);
  const andra = (sats: string): Promise<unknown> => pool.query(`UPDATE studio.purchase_limits SET ${sats}`);
  const annat = `approver_id = '${ID.konton.aAdmin}'`;
  for (const sats of [
    'revision = revision', 'revision = revision + 1', 'updated_at = now()', 'revision = revision + 1, updated_at = now()',
    'per_purchase = 11', 'per_day = 101', annat, 'per_purchase = 11, revision = revision + 2', 'per_purchase = 11, revision = revision - 1',
    `provider = 'leverantor-2', per_purchase = 11, revision = revision + 1`,
  ]) await assert.rejects(andra(sats), nekas('purchase_limit_revision'), sats);

  for (const sats of ['per_purchase = 11', 'per_day = 101', annat]) await andra(`${sats}, revision = revision + 1`);
  assert.deepEqual(await las(pool, 'SELECT provider, per_purchase, per_day, approver_id, revision FROM studio.purchase_limits'),
    [{ provider: LEVERANTOR, per_purchase: 11, per_day: 101, approver_id: ID.konton.aAdmin, revision: 4 }]);
});
