// Beställningen i schema/061-bestallning.sql: vad varje roll får och inte får, och två anslutningar åt båda hållen. Och klippet ur en
// tagning (069), som läggs till med samma rättighet.
// Riktig PostgreSQL. Det som nekas står utskrivet här och läses inte ur matrisen: det ska synas om SQL-filen och matrisen
// ändras ihop.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { Fragare } from '@scout/grund-databas';
import { ROLLER, type Tjansteroll } from '@scout/grund-databas/roller';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Rad } from '../typer.ts';
import {
  andraJobb, bestallning, dealer, DEALER, jobb, KORS, kop, laggInDealrar, LEVERANTOR, nekas, nyttId, PERSON, PLAN, slut, tak,
} from './hjalp-bestallning.ts';
import { FILMDEALER, FILMFIL, KLIPP, laggInFilm } from './hjalp-film.ts';
import { medOppna, utfall, vantarPa, vantarPaRad } from './hjalp-las.ts';

const NEKAD = { code: '42501' };
const av = ID.konton.scout;
const VEM = `'${av}'`;
const TJANSTER = ROLLER.filter((roll): roll is Tjansteroll => roll !== 'migrator');

async function medDealrar(t: TestContext) {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  await laggInDealrar(db.admin);
  return db;
}
const las = async (fragare: Fragare, sql: string, varden?: readonly unknown[]): Promise<Rad[]> => (await fragare.query(sql, varden)).rows;

/** Klippets kolumner som dealerworkern skriver: ett nytt klipp ur ett som finns. Granskningen och rättigheten hör inte dit. */
const KLIPPET = `dealer_id, dealer_kind, action, seat, hand, card, direction, start_anchor, start_anchor_version, end_anchor, end_anchor_version,
  original_asset_id, first_frame, last_frame, motion_id, motion_version, motion_first_frame, motion_last_frame, handover_frame, method, quality,
  derived_clip_id, derived_by, release_frame, track_asset_id, frames, fps, camera, table_shape, crop, transparency, generation,
  reference_asset_id, processed_asset_id, film_asset_id, created_at`;
const laggTillKlipp = (fragare: Fragare, nr: number, extra = '', varden = ''): Promise<unknown> => fragare.query(
  `INSERT INTO studio.film_clips (id, order_id, ${KLIPPET}${extra}) SELECT $1, $2, ${KLIPPET}${varden} FROM studio.film_clips WHERE id = $3`,
  [nyttId(nr), nyttId(821), KLIPP.forsta]);

// Vad rollerna får ------------------------------------------------------------------------------------------------

test('studion beställer, köar, köper, låser taket och sparar beviset, och dealerworkern gör jobbet', async (t) => {
  const db = await medDealrar(t);
  await laggInFilm(db.admin);
  await tak(db.admin);
  const [studio, arbetare] = [db.som('studio'), db.som('dealerworker')];
  const medA = { dealer_id: DEALER.medPersonA, person_id: PERSON.a };

  await bestallning(studio, 821, { ...medA, note: 'Anteckning' });
  await jobb(studio, 831, { order_id: nyttId(821), person_id: PERSON.a, target_key: 'dealer:1' });
  // Ett köp för dealern utan person hör till ett eget jobb.
  await jobb(studio, 832);
  await medOppna([studio], async (tx) => {
    assert.deepEqual(await las(tx, 'SELECT per_purchase, per_day, approver_id FROM studio.purchase_limits WHERE provider = $1 FOR UPDATE', [LEVERANTOR]),
      [{ per_purchase: 10, per_day: 100, approver_id: av }]);
    await kop(tx, 841, 831, medA);
    await kop(tx, 842, 832);
    await tx.query('COMMIT');
  });

  // Dealerworkern hämtar jobbet, läser beställningen och taket, öppnar sin mapp, lägger till klippet och tömmer mappen.
  await andraJobb(arbetare, 831, KORS);
  assert.deepEqual(await las(arbetare, 'SELECT o.method, o.note, j.target_key FROM studio.jobs j JOIN studio.orders o ON o.id = j.order_id'),
    [{ method: 'filma-docka', note: 'Anteckning', target_key: 'dealer:1' }]);
  assert.equal((await las(arbetare, 'SELECT * FROM studio.purchase_limits')).length, 1);
  const oppna = `INSERT INTO studio.job_workdirs (job_id, worker_id) VALUES ('${nyttId(831)}', 'arbetare-1') ON CONFLICT (job_id, worker_id) DO UPDATE SET cleared_at = NULL`;
  const tom = `UPDATE studio.job_workdirs SET cleared_at = now() WHERE job_id = '${nyttId(831)}' AND worker_id = 'arbetare-1'`;
  const mapparna = (): Promise<Rad[]> => las(studio, 'SELECT worker_id, cleared_at IS NOT NULL AS tom FROM studio.job_workdirs');
  for (const [sats, tomd] of [[oppna, false], [tom, true], [oppna, false], [tom, true]] as const) {
    await arbetare.query(sats);
    assert.deepEqual(await mapparna(), [{ worker_id: 'arbetare-1', tom: tomd }]);
  }
  await laggTillKlipp(arbetare, 871);
  assert.deepEqual(await las(arbetare, 'SELECT order_id, rights, remarks, review, reviewed_by, reviewed_at FROM studio.film_clips WHERE id = $1', [nyttId(871)]),
    [{ order_id: nyttId(821), rights: 'unclear', remarks: null, review: 'pending', reviewed_by: null, reviewed_at: null }], 'Klippet väntar på granskning.');
  await laggTillKlipp(studio, 872);
  await andraJobb(arbetare, 831, slut('succeeded'));

  // Köpet avslutas av dealerworkern. Beviset för radering skrivs av den som frågade leverantören, studion eller dealerworkern.
  await arbetare.query(`UPDATE studio.purchases SET state = 'failed', finished_at = now()`);
  for (const [fragare, nr] of [[studio, 841], [arbetare, 842]] as const) {
    await fragare.query(`UPDATE studio.purchases SET provider_erased_at = now(), provider_erasure = '{"svar": 1}' WHERE id = $1`, [nyttId(nr)]);
  }
  assert.deepEqual(await las(studio, 'SELECT person_id, provider_erasure FROM studio.purchases ORDER BY id'),
    [{ person_id: PERSON.a, provider_erasure: { svar: 1 } }, { person_id: null, provider_erasure: { svar: 1 } }]);
});

test('dealerworkern lägger till ett klipp som är kapat ur en tagning, men aldrig med en rättighet, en anmärkning eller en granskning', async (t) => {
  const db = await medDealrar(t);
  await laggInFilm(db.admin);
  await bestallning(db.admin, 821);
  const [studio, arbetare, tagning] = [db.som('studio'), db.som('dealerworker'), nyttId(881)];
  await arbetare.query(
    `INSERT INTO studio.film_takes (id, dealer_id, camera, table_shape, method, original_asset_id, frames, fps, width, height, cards, created_by)
     VALUES ($1, $2, 'kamera-1', 'halvcirkel', 'docka-filmad', $3, 100, 24, 64, 36, 'syns', $4)`, [tagning, FILMDEALER, FILMFIL.original.id, av]);
  await arbetare.query(`INSERT INTO studio.film_take_cuts (take_id, dealer_id, version, cuts, created_by) VALUES ($1, $2, 1, '{}', $3)`, [tagning, FILMDEALER, av]);

  const [SNITTET, VARDEN] = [', take_id, cut_version, cut_position', `, '${tagning}', 1, 2`];
  await laggTillKlipp(arbetare, 873, SNITTET, VARDEN);
  assert.deepEqual(
    await las(arbetare, 'SELECT take_id, cut_version, cut_position, rights, remarks, review, reviewed_by FROM studio.film_clips WHERE id = $1', [nyttId(873)]),
    [{ take_id: tagning, cut_version: 1, cut_position: 2, rights: 'unclear', remarks: null, review: 'pending', reviewed_by: null }]);
  await laggTillKlipp(studio, 874, SNITTET, VARDEN);

  for (const [kolumn, varde] of [
    ['rights', `'unclear'`], ['remarks', `'prov'`], ['review', `'pending'`], ['review, reviewed_by, reviewed_at', `'approved', ${VEM}, now()`],
  ]) await assert.rejects(laggTillKlipp(arbetare, 875, `${SNITTET}, ${kolumn}`, `${VARDEN}, ${varde}`), NEKAD, kolumn);
  // Bara de tre kolumnerna. Den som har rätten stoppas först av att resten av klippet saknas, så ett nej på rätten gäller just dem.
  const bara = `INSERT INTO studio.film_clips (take_id, cut_version, cut_position) VALUES ('${tagning}', 1, 1)`;
  for (const roll of TJANSTER) {
    const klient = await db.som(roll).connect();
    try {
      await klient.query('SET default_transaction_read_only = off');
      await assert.rejects(klient.query(bara), roll === 'studio' || roll === 'dealerworker' ? { code: '23502' } : NEKAD, roll);
      await assert.rejects(klient.query('UPDATE studio.film_clips SET cut_position = 1'), NEKAD, `${roll} ändrar`);
    } finally {
      klient.release(true);
    }
  }
  assert.equal((await las(db.admin, 'SELECT FROM studio.film_clips WHERE take_id IS NOT NULL')).length, 2);
});

// Vad rollerna inte får -------------------------------------------------------------------------------------------

const NY_BESTALLNING = `INSERT INTO studio.orders (request_key, dealer_id, method, recipe, plan_hash, created_by)
  VALUES (gen_random_uuid(), '${DEALER.utanPerson}', 'filma-docka', '{}', '${PLAN}', ${VEM})`;
const NYTT_JOBB = `INSERT INTO studio.jobs (kind, payload, max_attempts, lease_seconds, created_by) VALUES ('prov-steg', '{}', 3, 60, ${VEM})`;
const NYTT_KOP = `INSERT INTO studio.purchases (job_id, step, dealer_id, provider, credits_max, approved_by)
  VALUES ('${nyttId(831)}', 'steg-9', '${DEALER.utanPerson}', '${LEVERANTOR}', 30, ${VEM})`;
const NY_MAPP = `INSERT INTO studio.job_workdirs (job_id, worker_id) VALUES ('${nyttId(831)}', 'arbetare-9')`;
const FAST_FOR_ALLA = [
  'UPDATE studio.orders SET note = NULL', `UPDATE studio.orders SET recipe = '{"a": 1}'`, 'DELETE FROM studio.orders', 'TRUNCATE studio.orders CASCADE',
  `UPDATE studio.jobs SET target_key = 'annat'`, 'UPDATE studio.jobs SET order_id = NULL', 'UPDATE studio.jobs SET person_id = NULL', 'DELETE FROM studio.jobs',
  'UPDATE studio.job_workdirs SET opened_at = now()', `UPDATE studio.job_workdirs SET worker_id = 'annan'`, 'DELETE FROM studio.job_workdirs',
  'UPDATE studio.film_clips SET order_id = NULL', 'DELETE FROM studio.film_clips',
  'UPDATE studio.purchases SET dealer_id = dealer_id', 'UPDATE studio.purchases SET person_id = NULL', 'UPDATE studio.purchases SET credits_max = 1',
  'DELETE FROM studio.purchases',
];
const STANGDA = ['orders', 'job_workdirs', 'jobs', 'purchases', 'purchase_limits'].map((tabell) => `SELECT FROM studio.${tabell}`);
const UTANFOR = [...STANGDA, 'SELECT order_id FROM studio.film_clips', NY_BESTALLNING, NYTT_JOBB, NYTT_KOP, NY_MAPP, ...FAST_FOR_ALLA];
const NEKANDEN: Record<Tjansteroll, readonly string[]> = {
  studio: [
    NY_MAPP, 'UPDATE studio.job_workdirs SET cleared_at = now()', `UPDATE studio.jobs SET status = 'running'`,
    `UPDATE studio.purchases SET state = 'submitted'`, 'UPDATE studio.purchases SET credits_charged = 0', ...FAST_FOR_ALLA,
  ],
  dealerworker: [
    NY_BESTALLNING, NYTT_JOBB, NYTT_KOP, `UPDATE studio.jobs SET cancel_requested_at = now()`,
    `UPDATE studio.film_clips SET review = 'approved', reviewed_by = ${VEM}, reviewed_at = now()`, `UPDATE studio.film_clips SET rights = 'cleared'`,
    `UPDATE studio.film_clips SET remarks = 'prov'`, 'SELECT FROM studio.purchase_limits FOR UPDATE', ...FAST_FOR_ALLA,
  ],
  webb: [...UTANFOR, 'SELECT * FROM studio.film_clips'],
  spelserver: UTANFOR,
  lasning: UTANFOR,
};

test('det som en roll inte får nekas av databasen, också när raderna finns', async (t) => {
  const db = await medDealrar(t);
  await laggInFilm(db.admin);
  await tak(db.admin);
  await bestallning(db.admin, 821);
  await jobb(db.admin, 831, { order_id: nyttId(821), target_key: 'dealer:1' });
  await kop(db.admin, 841, 831);
  await db.admin.query(NY_MAPP);
  const alla = async (): Promise<unknown> => Promise.all(['orders', 'job_workdirs', 'jobs', 'purchases', 'purchase_limits', 'film_clips'].map(
    (tabell) => las(db.admin, `SELECT * FROM studio.${tabell} ORDER BY 1`)));
  const fore = await alla();

  for (const roll of TJANSTER) {
    await t.test(roll, async () => {
      const klient = await db.som(roll).connect();
      try {
        // lasning är skrivskyddad som förval, och det går att stänga av. Rättigheten är skyddet.
        await klient.query('SET default_transaction_read_only = off');
        for (const sats of NEKANDEN[roll]) await assert.rejects(klient.query(sats), NEKAD, `${roll}: ${sats}`);
      } finally {
        klient.release(true);
      }
    });
  }
  // Dealerworkern lägger till ett klipp, men aldrig med en granskning, en rättighet eller en anmärkning.
  for (const [kolumn, varde] of [
    ['review', `'pending'`], ['review, reviewed_by, reviewed_at', `'approved', ${VEM}, now()`], ['rights', `'cleared'`], ['remarks', `'prov'`],
  ]) await assert.rejects(laggTillKlipp(db.som('dealerworker'), 871, `, ${kolumn}`, `, ${varde}`), NEKAD, kolumn);
  assert.deepEqual(await alla(), fore);
  // Webben läser klippet som förut.
  assert.equal((await las(db.som('webb'), 'SELECT id, dealer_id, review FROM studio.film_clips WHERE dealer_id = $1', [FILMDEALER])).length, 2);
});

test('ingen roll ändrar taken, och studion kommer inte förbi genom att låsa raden', async (t) => {
  const db = await medDealrar(t);
  await tak(db.admin);
  const raden = (): Promise<Rad[]> => las(db.admin, 'SELECT * FROM studio.purchase_limits');
  const fore = await raden();
  const satser = [
    `INSERT INTO studio.purchase_limits (provider, per_purchase, per_day, approver_id) VALUES ('leverantor-2', 1, 1, ${VEM})`,
    'DELETE FROM studio.purchase_limits', 'TRUNCATE studio.purchase_limits',
    ...['per_purchase = 9999', 'per_day = 9999', `approver_id = '${ID.konton.aAdmin}'`, `provider = 'leverantor-2'`, 'updated_at = now()']
      .flatMap((sats) => [`UPDATE studio.purchase_limits SET ${sats}`, `UPDATE studio.purchase_limits SET ${sats}, revision = revision + 1`]),
  ];
  const BARA_NUMRET = ['revision = revision + 1', 'revision = revision', 'revision = 1', 'revision = DEFAULT'];
  assert.equal(TJANSTER.length, 5);
  for (const roll of TJANSTER) {
    const klient = await db.som(roll).connect();
    try {
      await klient.query('SET default_transaction_read_only = off');
      for (const sats of satser) await assert.rejects(klient.query(sats), NEKAD, `${roll}: ${sats}`);
      for (const sats of BARA_NUMRET) {
        await assert.rejects(klient.query(`UPDATE studio.purchase_limits SET ${sats}`), roll === 'studio' ? nekas('purchase_limit_revision') : NEKAD, `${roll}: ${sats}`);
      }
    } finally {
      klient.release(true);
    }
  }
  assert.deepEqual(await raden(), fore);
});

// Två anslutningar ------------------------------------------------------------------------------------------------

test('två klick med samma request_key: den andra väntar, och det blir en beställning', async (t) => {
  const db = await medDealrar(t);
  const studio = db.som('studio');
  const bestall = (fragare: Fragare, nr: number, nyckel: number): Promise<Rad[]> => las(fragare,
    `INSERT INTO studio.orders (id, request_key, dealer_id, method, recipe, plan_hash, created_by) VALUES ($1, $2, $3, 'filma-docka', '{}', $4, $5)
     ON CONFLICT (request_key) DO NOTHING RETURNING id`, [nyttId(nr), nyttId(nyckel), DEALER.utanPerson, PLAN, av]);
  const finns = (nyckel: number): Promise<Rad[]> => las(studio, 'SELECT id FROM studio.orders WHERE request_key = $1', [nyttId(nyckel)]);

  for (const [avslut, nyckel, forsta, andra] of [['COMMIT', 881, 821, 822], ['ROLLBACK', 882, 823, 824]] as const) {
    await medOppna([studio], async (tx) => {
      assert.equal((await bestall(tx, forsta, nyckel)).length, 1);
      const klick = bestall(studio, andra, nyckel);
      await vantarPaRad(db.admin);
      await tx.query(avslut);
      const sparad = avslut === 'COMMIT';
      assert.deepEqual(await klick, sparad ? [] : [{ id: nyttId(andra) }], avslut);
      assert.deepEqual(await finns(nyckel), [{ id: nyttId(sparad ? forsta : andra) }], avslut);
    });
  }
});

test('två flikar med samma mål: den andra väntar på hur det går för den första', async (t) => {
  const db = await medDealrar(t);
  const studio = db.som('studio');
  const UPPTAGET = nekas('jobs_active_target', '23505');
  const jobbMed = async (target_key: string): Promise<unknown[]> =>
    (await las(studio, 'SELECT id FROM studio.jobs WHERE target_key = $1 ORDER BY id', [target_key])).map(({ id }) => id);

  await t.test('det första jobbet läggs in', async () => {
    for (const [avslut, forsta, andra] of [['COMMIT', 831, 832], ['ROLLBACK', 833, 834]] as const) {
      const target_key = `nytt-${avslut}`;
      await medOppna([studio], async (tx) => {
        await jobb(tx, forsta, { target_key });
        const nytt = utfall(jobb(studio, andra, { target_key }));
        await vantarPaRad(db.admin);
        // Ett annat mål väntar inte.
        await jobb(studio, andra + 20, { target_key: `annat-${avslut}` });
        await tx.query(avslut);
        const sparad = avslut === 'COMMIT';
        assert.deepEqual(await nytt, sparad ? UPPTAGET : 'sparad', avslut);
        assert.deepEqual(await jobbMed(target_key), [nyttId(sparad ? forsta : andra)], avslut);
      });
    }
  });

  await t.test('det första jobbet blir klart medan det andra väntar', async () => {
    for (const [avslut, forsta, andra] of [['COMMIT', 835, 836], ['ROLLBACK', 837, 838]] as const) {
      const target_key = `klart-${avslut}`;
      await jobb(studio, forsta, { target_key });
      await andraJobb(db.som('dealerworker'), forsta, KORS);
      await medOppna([db.som('dealerworker')], async (arbetare) => {
        await andraJobb(arbetare, forsta, slut('succeeded'));
        const nytt = utfall(jobb(studio, andra, { target_key }));
        await vantarPaRad(db.admin);
        await arbetare.query(avslut);
        const klart = avslut === 'COMMIT';
        assert.deepEqual(await nytt, klart ? 'sparad' : UPPTAGET, avslut);
        assert.deepEqual(await jobbMed(target_key), klart ? [nyttId(forsta), nyttId(andra)] : [nyttId(forsta)], avslut);
      });
    }
  });
});

test('ett köp eller ett jobb och dealerns person väntar på varandra, så raden får alltid den person som gäller', async (t) => {
  const db = await medDealrar(t);
  const studio = db.som('studio');
  await jobb(studio, 831);
  const geDealern = (fragare: Fragare, nr: number): Promise<unknown> =>
    fragare.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [PERSON.b, nyttId(nr)]);
  const dealerns = async (nr: number): Promise<unknown> => (await las(db.admin, 'SELECT person_id FROM studio.dealers WHERE id = $1', [nyttId(nr)]))[0]!['person_id'];

  // Dealern med nummer nr har beställningen nr + 10. Radernas nummer är nr + 40, och nr + 60 för den som skrivs sist.
  type Skriv = (fragare: Fragare, id: number, nr: number, person_id: string | null) => Promise<void>;
  // Dealerns lås är klass 11 (062). Ett köp väntar på det innan det når dealerns rad, och ett jobb väntar på raden först.
  const RADER: readonly (readonly [vad: string, forsta: number, fel: object, skriv: Skriv, sql: string, vantar: (admin: Fragare) => Promise<void>])[] = [
    ['köp', 813, nekas('purchase_person_follows_dealer'), (fragare, id, nr, person_id) => kop(fragare, id, 831, { dealer_id: nyttId(nr), person_id }),
      'SELECT person_id FROM studio.purchases WHERE dealer_id = $1', (admin) => vantarPa(admin, 11)],
    ['jobb', 823, nekas('job_person_follows_dealer'), (fragare, id, nr, person_id) => jobb(fragare, id, { order_id: nyttId(nr + 10), person_id }),
      'SELECT j.person_id FROM studio.jobs j JOIN studio.orders o ON o.id = j.order_id WHERE o.dealer_id = $1', vantarPaRad],
  ];
  for (const [vad, forsta, FEL, skriv, sql, vantar] of RADER) {
    const nyDealer = async (nr: number): Promise<void> => {
      await dealer(db.admin, nr);
      await bestallning(db.admin, nr + 10, { dealer_id: nyttId(nr) });
    };
    const raderna = async (nr: number): Promise<unknown[]> => (await las(db.admin, sql, [nyttId(nr)])).map(({ person_id }) => person_id);

    await t.test(`${vad} kommer först`, async () => {
      for (const [avslut, nr] of [['COMMIT', forsta], ['ROLLBACK', forsta + 1]] as const) {
        await nyDealer(nr);
        await medOppna([studio], async (tx) => {
          await skriv(tx, nr + 40, nr, null);
          const personen = utfall(geDealern(db.admin, nr));
          await vantarPaRad(db.admin);
          assert.equal(await dealerns(nr), null, 'Dealern har ingen person medan raden sparas.');
          await tx.query(avslut);
          assert.equal(await personen, 'sparad', avslut);
        });
        assert.equal(await dealerns(nr), PERSON.b);
        assert.deepEqual(await raderna(nr), avslut === 'COMMIT' ? [null] : [], avslut);
        // Nästa rad utan person nekas.
        assert.deepEqual(await utfall(skriv(studio, nr + 60, nr, null)), FEL);
      }
    });

    await t.test(`personen kommer före ${vad}`, async () => {
      for (const [avslut, steg, person_id, sparas] of [
        ['COMMIT', 2, null, false], ['ROLLBACK', 3, null, true], ['COMMIT', 4, PERSON.b, true], ['ROLLBACK', 5, PERSON.b, false],
      ] as const) {
        const nr = forsta + steg;
        await nyDealer(nr);
        await medOppna([db.admin], async (tx) => {
          await geDealern(tx, nr);
          const raden = utfall(skriv(studio, nr + 40, nr, person_id));
          await vantar(db.admin);
          await tx.query(avslut);
          const fall = `${avslut}, ${vad} ${person_id === null ? 'utan' : 'med'} person`;
          assert.deepEqual(await raden, sparas ? 'sparad' : FEL, fall);
          assert.deepEqual(await raderna(nr), sparas ? [person_id] : [], fall);
        });
      }
    });
  }
});

test('studion och dealerworkern skriver var sitt bevis för radering: det första som sparas gäller', async (t) => {
  const db = await medDealrar(t);
  const [studio, arbetare] = [db.som('studio'), db.som('dealerworker')];
  const FAST = nekas('purchase_erasure_is_final');
  await jobb(studio, 831);
  const bevisa = (fragare: Fragare, nr: number, vem: string): Promise<unknown> =>
    fragare.query('UPDATE studio.purchases SET provider_erased_at = now(), provider_erasure = $2 WHERE id = $1', [nyttId(nr), { vem }]);
  for (const [nr, avslut, forst, sist, namn] of [
    [841, 'COMMIT', studio, arbetare, ['studion', 'arbetaren']], [842, 'ROLLBACK', studio, arbetare, ['studion', 'arbetaren']],
    [843, 'COMMIT', arbetare, studio, ['arbetaren', 'studion']], [844, 'ROLLBACK', arbetare, studio, ['arbetaren', 'studion']],
  ] as const) {
    await kop(studio, nr, 831);
    await arbetare.query(`UPDATE studio.purchases SET state = 'failed', finished_at = now() WHERE id = $1`, [nyttId(nr)]);
    await medOppna([forst], async (tx) => {
      await bevisa(tx, nr, namn[0]);
      const andra = utfall(bevisa(sist, nr, namn[1]));
      await vantarPaRad(db.admin);
      await tx.query(avslut);
      const sparad = avslut === 'COMMIT';
      const fall = `${namn[0]} först, ${avslut}`;
      assert.deepEqual(await andra, sparad ? FAST : 'sparad', fall);
      assert.deepEqual(await las(db.admin, 'SELECT provider_erasure FROM studio.purchases WHERE id = $1', [nyttId(nr)]),
        [{ provider_erasure: { vem: namn[sparad ? 0 : 1] } }], fall);
    });
  }
});

test('studions lås på taket och kommandots ändring väntar på varandra', async (t) => {
  const db = await medDealrar(t);
  await tak(db.admin);
  const [studio, kommandot] = [db.som('studio'), db.som('migrator')];
  const lasTaket = (fragare: Fragare): Promise<Rad[]> =>
    las(fragare, 'SELECT per_purchase, revision FROM studio.purchase_limits WHERE provider = $1 FOR UPDATE', [LEVERANTOR]);
  const andra = (fragare: Fragare, per_purchase: number): Promise<unknown> =>
    fragare.query('UPDATE studio.purchase_limits SET per_purchase = $1, revision = revision + 1, updated_at = now()', [per_purchase]);

  await t.test('studion låser först', async () => {
    await medOppna([studio], async (tx) => {
      assert.deepEqual(await lasTaket(tx), [{ per_purchase: 10, revision: 1 }]);
      const andring = utfall(andra(kommandot, 5));
      await vantarPaRad(db.admin);
      assert.deepEqual(await lasTaket(tx), [{ per_purchase: 10, revision: 1 }], 'Taket är detsamma tills studion är klar.');
      await tx.query('COMMIT');
      assert.equal(await andring, 'sparad');
    });
    assert.deepEqual(await lasTaket(studio), [{ per_purchase: 5, revision: 2 }]);
  });

  await t.test('kommandot ändrar först', async () => {
    for (const [avslut, vantat] of [['ROLLBACK', { per_purchase: 5, revision: 2 }], ['COMMIT', { per_purchase: 7, revision: 3 }]] as const) {
      await medOppna([kommandot], async (tx) => {
        await andra(tx, 7);
        const taket = lasTaket(studio);
        await vantarPaRad(db.admin);
        await tx.query(avslut);
        assert.deepEqual(await taket, [vantat], avslut);
      });
    }
  });
});
