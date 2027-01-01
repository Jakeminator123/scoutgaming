// Personen i schema/062-person.sql: spärrarna, vyerna och formkraven, i PGlite. Rollerna och två anslutningar provas i
// roller-person.test.ts, och raderingen i radera-person.test.ts.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { installera, lasSchemafiler, planera } from '@scout/grund-databas/installera';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Fragare, Rad } from '../typer.ts';
import { bestallning, jobb, KORS, nekas } from './hjalp-bestallning.ts';
import { FILMDEALER, iVersion, KLIPP, kopiera, laggIn, nyVersion } from './hjalp-film.ts';
import { egetSchema, schemarad } from './hjalp-klippval.ts';
import {
  A, B, borjaRadera, dealerUtanPerson, FILNAMN, iTransaktion, laggInPersoner, nyFil, nyttKop, nyttTillstand, type Person, radera, SAMTYCKE, spelhandelse, taBortFilerna,
} from './hjalp-person.ts';

const av = ID.konton.scout;
const { scen1, scen2 } = ID.scener;
const FAST = nekas('append_only');
const INTE_AKTIV = nekas('only_active_person');
const FEL_FIL = nekas('file_person_follows_dealer');
const TVA_PERSONER = nekas('file_has_one_person');
const FEL_KOPIA = nekas('motion_copy_follows_dealer');
const TOMD = nekas('erased_is_final');
const FEL_BESTALLNING = nekas('order_person_follows_dealer');
const OGONBLICKSBILD = nekas('scene_lock_read_committed');

async function medPersoner(t: TestContext) {
  const prov = await nyPglite(t);
  await laggInFixtur(prov.pool);
  await laggInPersoner(prov.pool);
  return prov;
}
const las = async (fragare: Fragare, sql: string, varden?: readonly unknown[]): Promise<Rad[]> => (await fragare.query(sql, varden)).rows;
const antal = async (fragare: Fragare, tabell: string): Promise<unknown> => (await las(fragare, `SELECT count(*)::int AS n FROM studio.${tabell}`))[0]!['n'];
const satt = (fragare: Fragare, tabell: string, id: string, p: Person): Promise<unknown> =>
  fragare.query(`UPDATE studio.${tabell} SET person_id = $1 WHERE id = $2`, [p.person, id]);
/** Fixturens dockor saknar person, och det gör deras filer också. */
const dockan = async (fragare: Fragare, scen: string): Promise<string> =>
  String((await las(fragare, 'SELECT dealer_id FROM studio.scene_versions WHERE scene_id = $1 AND version = 1', [scen]))[0]!['dealer_id']);

// Installationen --------------------------------------------------------------------------------------------------

test('filen kräver att samtyckena är tomma: annars faller den med tabellens namn, och inget är sparat', async (t) => {
  const { pool, som } = await nyPglite(t, { tom: true });
  const migrator = som('migrator');
  for (const { version, namn, kontrollsumma, sql } of (await lasSchemafiler()).filter((ett) => ett.version < 62)) {
    await migrator.query(`BEGIN; SET LOCAL search_path = pg_catalog; ${sql};
      INSERT INTO ops.schema_migrations (version, name, checksum, commit_sha) VALUES (${version}, '${namn}', '${kontrollsumma}', '${'0'.repeat(40)}'); COMMIT`);
  }
  await pool.query(`INSERT INTO identity.accounts (id, role, display_name) VALUES ('${av}', 'admin', 'Konto 1')`);
  await laggIn(pool, 'studio.persons', { id: A.person, slug: A.slug, label: A.namn, created_by: av });
  await laggIn(pool, 'studio.person_consents', { person_id: A.person, scope: 'hemlig-omfattning', given_at: '2026-01-01', recorded_by: av });
  const samtyckena = (): Promise<Rad[]> => las(pool, 'SELECT * FROM studio.person_consents');
  const fore = await samtyckena();

  const { mal, attKora } = await planera(migrator);
  assert.equal(attKora[0]?.version, 62);
  const kor = () => installera(migrator, { mal, bekrafta: true, commit: '0'.repeat(40) });
  await assert.rejects(kor(), (fel: Error) => {
    assert.match(fel.message, /^062-person föll \(P0001\): studio\.person_consents har rader/);
    assert.ok(!fel.message.includes('hemlig') && !fel.message.includes(A.person), 'Radens innehåll står inte i felet.');
    return true;
  });
  assert.deepEqual(await samtyckena(), fore, 'Samma rad och samma kolumner.');
  assert.deepEqual(
    await las(pool, `SELECT to_regclass('studio.person_files') AS vy, to_regprocedure('studio.erase_person(uuid, uuid)') AS funktion,
      (SELECT max(version) FROM ops.schema_migrations) AS version`), [{ vy: null, funktion: null, version: 61 }]);

  await pool.query('DELETE FROM studio.person_consents');
  assert.equal((await kor()).klar, true);
});

// Bara en aktiv person --------------------------------------------------------------------------------------------

/** En ny rad om personen i varje tabell som spärren vaktar. Några av dem når personen bara genom dealern. */
const NY_RAD: Readonly<Record<string, (fragare: Fragare, p: Person, nr: number) => Promise<unknown>>> = {
  assets: (f, p, nr) => nyFil(f, p.id(nr), 'personer', p.person),
  clip_cards: (f, p, nr) => laggIn(f, 'studio.clip_cards', { dealer_id: p.dealer, action: 'vinka', card: nr, start_anchor: 'A2.3', end_anchor: 'A2.3' }),
  // Ett nytt klipp i samma sats: paketets rörelse har ingen person, så det är valets egen spärr som nekar.
  clip_choices: (f, p, nr) => f.query(`
    WITH ny AS (
      INSERT INTO studio.motion_versions SELECT (jsonb_populate_record(v, $2::jsonb)).* FROM studio.motion_versions v
        JOIN studio.motions m ON m.id = v.motion_id WHERE m.slug = 'vila' AND v.version = 1 RETURNING motion_id, version, $3::text AS sha256)
    INSERT INTO studio.clip_choices (dealer_id, motion_id, motion_version, sha256, choice) SELECT $1, motion_id, version, sha256, 'bortvald' FROM ny`,
  [p.dealer, JSON.stringify({ version: nr }), 'a'.repeat(64)]),
  dealer_versions: (f, p, nr) => kopiera(f, 'studio.dealer_versions', `r.dealer_id = '${p.dealer}' AND r.version = 1`, { version: nr }),
  dealers: (f, p, nr) => laggIn(f, 'studio.dealers', { id: p.id(nr), slug: `${p.slug}-${nr}`, label: 'Ny', person_id: p.person }),
  // Filen är en av personens privata filer som bygget inte har. En ny fil hade nekats av sin egen spärr.
  doll_build_files: (f, p, nr) => f.query(`
    INSERT INTO studio.doll_build_files SELECT (jsonb_populate_record(r, jsonb_build_object('id', $2::text, 'asset_id', ledig.id))).*
    FROM studio.doll_build_files r CROSS JOIN LATERAL (
      SELECT a.id FROM studio.assets a WHERE a.person_id = $1 AND a.store = 'blob'
        AND NOT EXISTS (SELECT FROM studio.doll_build_files b WHERE b.asset_id = a.id) ORDER BY a.id LIMIT 1) AS ledig
    WHERE r.id = $3`, [p.person, p.id(nr), p.byggrad.vy]),
  doll_builds: (f, p, nr) => kopiera(f, 'studio.doll_builds', `r.id = '${p.dockbygge}'`, { id: p.id(nr) }),
  // Jobbet är utan person, så det är tabellens egen spärr som nekar.
  film_anchor_images: async (f, p, nr) => {
    await jobb(f, 0, { id: p.id(nr) });
    await kopiera(f, 'studio.film_anchor_images', `r.id = '${p.ankarbild}'`, { id: p.id(nr), job_id: p.id(nr) });
  },
  film_clips: (f, p, nr) => kopiera(f, 'studio.film_clips', `r.id = '${p.klipp}'`, { id: p.id(nr) }),
  film_dealer_clips: async (f, p, nr) => {
    await kopiera(f, 'studio.film_dealer_versions', `r.dealer_id = '${p.filmdealer}' AND r.version = 1`, { version: nr });
    await laggIn(f, 'studio.film_dealer_clips', { dealer_id: p.filmdealer, dealer_version: nr, position: 1, clip_id: p.klipp });
  },
  film_take_cuts: (f, p, nr) => kopiera(f, 'studio.film_take_cuts', `r.take_id = '${p.tagning}' AND r.version = 1`, { version: nr }),
  film_take_stills: (f, p, nr) => kopiera(f, 'studio.film_take_stills', `r.take_id = '${p.tagning}' AND r.frame = 10`, { frame: nr }),
  // Originalet är en av personens privata filer som ingen tagning har. En ny fil hade nekats av sin egen spärr.
  film_takes: (f, p, nr) => f.query(`
    INSERT INTO studio.film_takes SELECT (jsonb_populate_record(r, jsonb_build_object('id', $2::text, 'original_asset_id', ledig.id))).*
    FROM studio.film_takes r CROSS JOIN LATERAL (
      SELECT a.id FROM studio.assets a WHERE a.person_id = $1 AND a.store = 'blob' AND a.id <> r.processed_asset_id
        AND NOT EXISTS (SELECT FROM studio.film_takes t WHERE t.original_asset_id = a.id) ORDER BY a.id LIMIT 1) AS ledig
    WHERE r.id = $3`, [p.person, p.id(nr), p.tagning]),
  jobs: (f, p, nr) => jobb(f, 0, { id: p.id(nr), person_id: p.person }),
  motion_bakes: (f, p, nr) => kopiera(f, 'studio.motion_bakes', `r.dealer_id = '${p.dealer}' AND r.motion_id = '${p.rorelse}' AND r.bake_version = 1`, { bake_version: nr }),
  // Dealerns eget schema har dealerns id. Version 1 finns sedan innan.
  motion_schedule_items: (f, p, nr) => schemarad(f, p, nr),
  motion_schedules: (f, p, nr) => egetSchema(f, p, nr),
  motion_versions: (f, p, nr) => kopiera(f, 'studio.motion_versions', `r.motion_id = '${p.rorelse}' AND r.version = 1`, { version: nr }),
  motions: (f, p, nr) => laggIn(f, 'studio.motions', { id: p.id(nr), slug: `${p.slug}-${nr}`, label: 'Ny', action: 'vinka', dealer_id: p.dealer }),
  orders: (f, p, nr) => bestallning(f, 0, { id: p.id(nr), request_key: p.id(nr), dealer_id: p.filmdealer, person_id: p.person }),
  person_consents: (f, p, nr) => kopiera(f, 'studio.person_consents', `r.id = '${p.samtycke}'`, { id: p.id(nr) }),
  person_inputs: (f, p, nr) => kopiera(f, 'studio.person_inputs', `r.id = '${p.underlag.bild}'`, { id: p.id(nr) }),
  purchases: (f, p, nr) => nyttKop(f, p, nr),
  scene_versions: (f, p, nr) => kopiera(f, 'studio.scene_versions', `r.scene_id = '${p.scen.film}' AND r.version = 1`, { version: nr }),
  upload_permits: (f, p, nr) => nyttTillstand(f, p, p.id(nr)),
};

test('en person som raderas eller är raderad får ingen ny rad i någon tabell, men grannen får det', async (t) => {
  const { pool } = await medPersoner(t);
  const vaktade = await las(pool, `SELECT c.relname AS tabell FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid WHERE g.tgname = 'only_active_person' ORDER BY 1`);
  assert.deepEqual(vaktade.map(({ tabell }) => tabell), Object.keys(NY_RAD).sort(), 'Listan i provet är inte densamma som i databasen.');
  for (const p of [A, B]) await egetSchema(pool, p, 1);
  // Samma rader går in så länge personen är aktiv. Då är det personens läge som nekar nedan, och inget annat i raden.
  let nr = 900;
  for (const [tabell, ny] of Object.entries(NY_RAD)) await ny(pool, A, (nr += 1)).catch((fel) => assert.fail(`${tabell}: ${String(fel)}`));
  for (const lage of [`status = 'erasing'`, `status = 'erased', erased_at = now()`]) {
    await pool.query(`UPDATE studio.persons SET ${lage} WHERE id = $1`, [A.person]);
    for (const [tabell, ny] of Object.entries(NY_RAD)) {
      nr += 1;
      const fore = await antal(pool, tabell);
      await assert.rejects(ny(pool, A, nr), INTE_AKTIV, `${tabell}, ${lage}`);
      assert.equal(await antal(pool, tabell), fore, tabell);
      await ny(pool, B, nr);
      assert.equal(await antal(pool, tabell), Number(fore) + 1, `${tabell}: grannen`);
    }
  }
});

test('raderingens eget jobb och en fil som är begärd bort från början går in, och det som finns går att avsluta', async (t) => {
  const { pool } = await medPersoner(t);
  const tom = { id: A.id(901), slug: 'dealer-901', label: 'Utan person' };
  await laggIn(pool, 'studio.dealers', tom);
  await nyFil(pool, A.id(902), 'scener', null);
  await jobb(pool, 0, { id: A.id(903), person_id: A.person });
  await borjaRadera(pool, A);
  assert.deepEqual(await las(pool, 'SELECT status FROM studio.jobs WHERE id = $1', [A.jobb.radera]), [{ status: 'running' }]);

  await nyFil(pool, A.id(904), 'personer', A.person, { delete_requested_at: '2026-01-01' });
  await assert.rejects(nyFil(pool, A.id(905), 'personer', A.person), INTE_AKTIV);
  await assert.rejects(jobb(pool, 0, { id: A.id(906), kind: 'radera-dealer', person_id: A.person }), INTE_AKTIV);

  // Ingen dealer och ingen fil kommer till genom att ett tomt värde fylls.
  const fyll = (tabell: string, id: string, p: Person): Promise<unknown> => pool.query(`UPDATE studio.${tabell} SET person_id = $1 WHERE id = $2`, [p.person, id]);
  for (const [tabell, id] of [['dealers', tom.id], ['assets', A.id(902)]] as const) {
    await assert.rejects(fyll(tabell, id, A), INTE_AKTIV, tabell);
    await fyll(tabell, id, B);
  }

  // Raderingen måste kunna skriva i raderna som redan finns.
  await pool.query('UPDATE studio.person_consents SET withdrawn_at = now() WHERE person_id = $1', [A.person]);
  await pool.query('UPDATE studio.assets SET delete_requested_at = now(), person_id = person_id WHERE id = $1', [A.fil.skanning]);
  await pool.query(`UPDATE studio.dealers SET status = 'retired', person_id = person_id WHERE id = $1`, [A.dealer]);
  await pool.query(`UPDATE studio.jobs SET ${KORS} WHERE id = $1`, [A.id(903)]);
});

// Personen följer dealern -----------------------------------------------------------------------------------------

test('beställningens person är alltid dealerns, också när dealern saknar person', async (t) => {
  const { pool, som } = await medPersoner(t);
  const studio = som('studio');
  const utan = await dockan(pool, scen1);
  const bestall = (nr: number, dealer_id: string, person_id: string | null): Promise<void> =>
    bestallning(studio, 0, { id: A.id(nr), request_key: A.id(nr), dealer_id, person_id });
  await assert.rejects(bestall(901, A.dealer, B.person), FEL_BESTALLNING, 'Fel person.');
  await assert.rejects(bestall(901, A.dealer, null), FEL_BESTALLNING, 'Personen är glömd.');
  await assert.rejects(bestall(901, utan, A.person), FEL_BESTALLNING, 'Dealern saknar person.');
  await assert.rejects(bestall(901, A.id(999), null), nekas('orders_dealer_id_fkey', '23503'));
  await bestall(901, A.dealer, A.person);
  await bestall(902, utan, null);

  // Dealern får sin person senare. Den gamla beställningen är fast, och nästa måste ha personen.
  await studio.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [B.person, utan]);
  await assert.rejects(bestall(903, utan, null), FEL_BESTALLNING);
  await bestall(903, utan, B.person);
  assert.deepEqual(await las(pool, 'SELECT person_id FROM studio.orders WHERE dealer_id = $1 ORDER BY number', [utan]), [{ person_id: null }, { person_id: B.person }]);
});

interface Agare {
  docka: string;
  rorelse: string;
  klipp: string;
}
/** En ny rad i tabellen med filen i kolumnen. Raden är annars en kopia av en som ägaren redan har. */
const medFil = (fragare: Fragare, tabell: string, agare: Agare, nr: number, kolumn: string, fil: string): Promise<unknown> => {
  const [urval, nyckel] = ({
    dealer_versions: [`r.dealer_id = '${agare.docka}' AND r.version = 1`, { version: nr }],
    motion_bakes: [`r.dealer_id = '${agare.docka}' AND r.dealer_version = 1 AND r.bake_version = 1 AND r.motion_id = (SELECT id FROM studio.motions WHERE slug = 'vila')`, { bake_version: nr }],
    motion_versions: [`r.motion_id = '${agare.rorelse}' AND r.version = 1`, { version: nr }],
    film_clips: [`r.id = '${agare.klipp}'`, { id: B.id(nr) }],
  } as Record<string, [string, Rad]>)[tabell]!;
  return kopiera(fragare, `studio.${tabell}`, urval, { ...nyckel, [kolumn]: fil });
};

/** Dealrarna och varje kolumn med en fil i de fyra tabellerna, läst ur nycklarna och inte ur spärren. */
async function medFilkolumner(t: TestContext) {
  const { pool } = await medPersoner(t);
  const kolumner = (await las(pool,
    `SELECT c.relname AS tabell, a.attname AS kolumn FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
       JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
     WHERE k.contype = 'f' AND k.confrelid = 'studio.assets'::regclass
       AND c.relname IN ('dealer_versions', 'motion_bakes', 'motion_versions', 'film_clips') ORDER BY 1, 2`)) as { tabell: string; kolumn: string }[];
  assert.equal(kolumner.length, 11);
  // En egen rörelse till fixturens docka, som inte har någon person.
  const docka = await dockan(pool, scen1);
  const utan = { docka, rorelse: B.id(801), klipp: KLIPP.forsta };
  await laggIn(pool, 'studio.motions', { id: utan.rorelse, slug: 'egen-801', label: 'Egen', action: 'vinka', dealer_id: docka });
  await nyFil(pool, B.id(802), 'rorelser', null);
  await kopiera(pool, 'studio.motion_versions', "r.motion_id = (SELECT id FROM studio.motions WHERE slug = 'vila')", { motion_id: utan.rorelse, asset_id: B.id(802) });
  const medA: Agare = { docka: A.dealer, rorelse: A.rorelse, klipp: A.klipp };
  let nr = 100;
  /** En ny fil för varje rad, så att bara märket avgör. */
  const skriv = async (tabell: string, kolumn: string, agare: Agare, person_id: string | null, innan?: (fil: string) => Promise<unknown>, andrat: Rad = {}): Promise<void> => {
    nr += 1;
    const fil = `00000000-0000-4000-8000-0000000c0${nr}`;
    await nyFil(pool, fil, 'dockor', person_id, andrat);
    await innan?.(fil);
    await medFil(pool, tabell, agare, nr, kolumn, fil);
  };
  return { pool, kolumner, utan, medA, skriv };
}

test('en privat fil i en dealers rad har dealerns person, i varje kolumn med en fil', async (t) => {
  const { kolumner, utan, medA, skriv } = await medFilkolumner(t);
  for (const { tabell, kolumn } of kolumner) {
    const vad = `${tabell}.${kolumn}`;
    await assert.rejects(skriv(tabell, kolumn, medA, B.person), FEL_FIL, `${vad}: fel person`);
    await assert.rejects(skriv(tabell, kolumn, medA, null), FEL_FIL, `${vad}: glömd person`);
    await skriv(tabell, kolumn, medA, A.person);
    await assert.rejects(skriv(tabell, kolumn, utan, A.person), FEL_FIL, `${vad}: dealern saknar person`);
    await skriv(tabell, kolumn, utan, null);
  }
});

test('en publik fil bär inget märke, och en fil i paketets rörelser hör aldrig till en persons dealer', async (t) => {
  const { pool, kolumner, utan, medA, skriv } = await medFilkolumner(t);
  let version = 700;
  const iRorelse = (slug: string, kolumn: string) => (fil: string): Promise<unknown> =>
    kopiera(pool, 'studio.motion_versions', `r.version = 1 AND r.motion_id = (SELECT id FROM studio.motions WHERE slug = '${slug}')`, { version: (version += 1), [kolumn]: fil });
  for (const { tabell, kolumn } of kolumner) {
    const vad = `${tabell}.${kolumn}`;
    await skriv(tabell, kolumn, medA, null, undefined, { store: 'public' });
    for (const store of ['blob', 'public']) {
      for (const del of ['asset_id', 'reference_asset_id']) {
        await assert.rejects(skriv(tabell, kolumn, medA, null, iRorelse('vila', del), { store }), TVA_PERSONER, `${vad}: ${del} i ${store}`);
      }
    }
    await assert.rejects(skriv(tabell, kolumn, medA, null, iRorelse('egen-801', 'asset_id')), FEL_FIL, vad);
  }
  // Paketets egen rörelse har ingen dealer, så dess fil jämförs inte med någon.
  await skriv('motion_versions', 'asset_id', { ...utan, rorelse: String((await las(pool, "SELECT id FROM studio.motions WHERE slug = 'vila'"))[0]!['id']) }, null);
});

test('en dealer med en fil i paketets rörelser går inte att knyta till en person, i vilken kolumn filen än står', async (t) => {
  const { pool, kolumner, utan } = await medFilkolumner(t);
  // Dealern i raden: klippet hör till filmdealern och resten till dockan.
  const dealern = (tabell: string): string => (tabell === 'film_clips' ? FILMDEALER : utan.docka);
  const klient = await pool.connect();
  try {
    let nr = 950;
    for (const { tabell, kolumn } of kolumner) {
      for (const [forst, del] of [['dealern', 'asset_id'], ['paketet', 'reference_asset_id']] as const) {
        const vad = `${tabell}.${kolumn}, ${forst} först`;
        const fil = B.id((nr += 1));
        const steg = [
          () => medFil(klient, tabell, utan, nr, kolumn, fil),
          () => kopiera(klient, 'studio.motion_versions', "r.version = 1 AND r.motion_id = (SELECT id FROM studio.motions WHERE slug = 'vila')", { version: nr, [del]: fil }),
        ];
        await klient.query('BEGIN');
        await nyFil(klient, fil, 'dockor', null);
        const [ett, tva] = forst === 'dealern' ? steg : steg.toReversed();
        await ett!();
        // Med bara det ena går det bra, så det är delningen som nekas.
        await klient.query('SAVEPOINT ensam');
        await satt(klient, 'dealers', dealern(tabell), A);
        await klient.query('ROLLBACK TO SAVEPOINT ensam');
        await tva!();
        await assert.rejects(satt(klient, 'dealers', dealern(tabell), A), TVA_PERSONER, vad);
        await klient.query('ROLLBACK');
      }
    }
  } finally {
    klient.release();
  }
});

test('ett tomt person_id går att fylla men aldrig att byta eller tömma', async (t) => {
  const { pool, som } = await medPersoner(t);
  const studio = som('studio');
  await laggIn(pool, 'studio.dealers', { id: A.id(901), slug: 'dealer-901', label: 'Utan person' });
  await nyFil(pool, A.id(902), 'dockor', null);
  for (const [tabell, id, regel] of [['dealers', A.id(901), 'dealer_person_is_final'], ['assets', A.id(902), 'asset_person_is_final']] as const) {
    const satt = (person: string | null): Promise<unknown> => studio.query(`UPDATE studio.${tabell} SET person_id = $1 WHERE id = $2`, [person, id]);
    await satt(null);
    await satt(A.person);
    // Samma person en gång till är ingen ändring, så ett omförsök faller inte.
    await satt(A.person);
    for (const person of [B.person, null]) await assert.rejects(satt(person), nekas(regel), `${tabell}: ${person}`);
    assert.deepEqual(await las(pool, `SELECT person_id FROM studio.${tabell} WHERE id = $1`, [id]), [{ person_id: A.person }]);
  }
  await assert.rejects(studio.query('UPDATE studio.assets SET person_id = $1 WHERE id = $2', [A.person, A.fil.dator]), nekas('assets_person_private'), 'En publik fil bär aldrig en person.');
});

test('en dealer och dess filer får samma person, i vilken ordning de än märks', async (t) => {
  const { pool, som } = await medPersoner(t);
  const studio = som('studio');
  const [ett, tva] = [await dockan(pool, scen1), await dockan(pool, scen2)];
  const kallan = async (dealer: string): Promise<string> => String((await las(pool, 'SELECT source_asset_id AS id FROM studio.dealer_versions WHERE dealer_id = $1', [dealer]))[0]!['id']);
  const knyt = (dealer: string, p: Person, f: Fragare = studio): Promise<unknown> => satt(f, 'dealers', dealer, p);
  const mark = (fil: string, p: Person, f: Fragare = studio): Promise<unknown> => satt(f, 'assets', fil, p);

  // Filen först: dealern kan sedan bara bli samma person, och det i samma transaktion. En halv knytning sparas inte, för då
  // hade raderingen svarat klart med dealerns namn och publika filer kvar.
  const original = await kallan(ett);
  await assert.rejects(mark(original, B), FEL_FIL);
  await assert.rejects(iTransaktion(studio, async (tx) => {
    await mark(original, B, tx);
    await knyt(ett, A, tx);
  }), FEL_FIL);
  assert.deepEqual(await las(pool, 'SELECT person_id FROM studio.assets WHERE id = $1', [original]), [{ person_id: null }]);
  await iTransaktion(studio, async (tx) => {
    await mark(original, B, tx);
    await knyt(ett, B, tx);
  });
  // Dealern först: filen kan sedan bara få dealerns.
  await knyt(tva, A);
  await assert.rejects(mark(await kallan(tva), B), FEL_FIL);
  await mark(await kallan(tva), A);
  // De andra filerna är omärkta än, men hittas genom dealern.
  const { rows } = await pool.query(
    `SELECT f.person_id, count(*)::int AS n FROM studio.person_files f JOIN studio.dealer_files d USING (asset_id) JOIN studio.assets a ON a.id = asset_id
     WHERE d.dealer_id IN ($1, $2) AND a.person_id IS NULL GROUP BY 1 ORDER BY 1`, [ett, tva]);
  assert.deepEqual(rows.map(({ person_id }) => person_id), [A.person, B.person]);
  assert.ok(rows.every(({ n }) => Number(n) >= 4));
});

// En fil, en person ------------------------------------------------------------------------------------------------

test('en publik fil hör till högst en person, i varje kolumn med en fil och i scenens stillbild', async (t) => {
  const { pool, kolumner, utan, medA } = await medFilkolumner(t);
  const medB: Agare = { docka: B.dealer, rorelse: B.rorelse, klipp: B.klipp };
  let nr = 400;
  const publik = async (): Promise<[number, string]> => {
    const fil = `00000000-0000-4000-8000-0000000c0${(nr += 1)}`;
    await nyFil(pool, fil, 'scener', null, { store: 'public' });
    return [nr, fil];
  };
  for (const { tabell, kolumn } of kolumner) {
    const [rad, fil] = await publik();
    await medFil(pool, tabell, medB, rad, kolumn, fil);
    await assert.rejects(medFil(pool, tabell, medA, (nr += 1), kolumn, fil), TVA_PERSONER, `${tabell}.${kolumn}`);
    await medFil(pool, tabell, medB, (nr += 1), kolumn, fil);
  }

  // Scenen byter dealer men behåller bilden. Så blev grannens spel personens.
  const stillbild = (scen: string, still_asset_id: string, andrat: Rad = {}): Promise<unknown> =>
    kopiera(pool, 'studio.scene_versions', `r.scene_id = '${scen}' AND r.version = 1`, { version: (nr += 1), still_asset_id, ...andrat });
  for (const [p, granne] of [[A, B], [B, A]] as const) {
    for (const scen of [p.scen.docka, p.scen.film]) {
      await assert.rejects(stillbild(scen, granne.fil.stillbild), TVA_PERSONER);
      await assert.rejects(stillbild(scen, granne.fil.filmstillbild), TVA_PERSONER);
      await stillbild(scen, p.fil.stillbild);
    }
  }

  // En dealer utan person får visa bilden. Sedan kan den bara bli samma person.
  await stillbild(scen1, B.fil.stillbild);
  await assert.rejects(satt(pool, 'dealers', utan.docka, A), FEL_FIL);
  await satt(pool, 'dealers', utan.docka, B);
});

const underlag = (f: Fragare, p: Person, fil: string): Promise<void> => laggIn(f, 'studio.person_inputs', { person_id: p.person, kind: 'image', asset_id: fil });
const samtycke = (f: Fragare, p: Person, fil: string): Promise<void> =>
  laggIn(f, 'studio.person_consents', { person_id: p.person, scope: 'prov', document_asset_id: fil, given_at: '2026-01-01', recorded_by: av, ...SAMTYCKE });

test('underlaget och samtyckets dokument bär personens märke eller inget, åt båda hållen', async (t) => {
  const { pool, som } = await medPersoner(t);
  const paketets = String((await las(pool, "SELECT v.asset_id AS id FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id WHERE m.slug = 'vila'"))[0]!['id']);
  let nr = 900;
  for (const [vad, f, skriv] of [
    ['studions underlag', som('studio'), underlag], ['dealerworkerns underlag', som('dealerworker'), underlag], ['samtycket', som('studio'), samtycke],
  ] as const) {
    // Grannens märke, grannens publika docka och en fil som alla dockor delar.
    for (const fil of [B.fil.original, B.fil.dator, paketets]) await assert.rejects(skriv(f, A, fil), TVA_PERSONER, vad);
    await skriv(f, A, A.fil.original);

    // En omärkt fil som sedan får ett märke: bara samma persons.
    const fil = A.id((nr += 1));
    await nyFil(pool, fil, 'personer', null);
    await skriv(f, A, fil);
    await assert.rejects(skriv(f, B, fil), TVA_PERSONER, vad);
    await assert.rejects(satt(pool, 'assets', fil, B), FEL_FIL, vad);
    await satt(pool, 'assets', fil, A);
  }
  await laggIn(pool, 'studio.person_consents', { person_id: A.person, scope: 'prov', given_at: '2026-01-01', recorded_by: av, ...SAMTYCKE });
});

// Hela knytningen -------------------------------------------------------------------------------------------------

test('ett underlag eller ett samtycke på en dealers fil kräver att dealern har samma person, senast vid commit', async (t) => {
  const { pool, som } = await medPersoner(t);
  const personens = async (fil: string): Promise<unknown[]> => (await las(pool, 'SELECT person_id FROM studio.person_files WHERE asset_id = $1', [fil])).map(({ person_id }) => person_id);
  let nr = 900;
  for (const [vad, f, skriv] of [
    ['studions underlag', som('studio'), underlag], ['dealerworkerns underlag', som('dealerworker'), underlag], ['samtycket', som('studio'), samtycke],
  ] as const) {
    // Ensamt blir filen personens, men dealern med sitt namn och sina andra filer blir det inte. Det gäller varje del.
    const ny = await dealerUtanPerson(pool, A, (nr += 10));
    const delar = [ny.original, ny.dator, ny.telefon];
    for (const fil of delar) await assert.rejects(skriv(f, A, fil), FEL_FIL, vad);
    // En annan person till dealern nekas direkt, och rätt person räcker inte om den inte sparas.
    await assert.rejects(iTransaktion(pool, async (tx) => {
      await skriv(tx, A, ny.original);
      await satt(tx, 'dealers', ny.dealer, B);
    }), FEL_FIL, vad);
    for (const fil of delar) assert.deepEqual(await personens(fil), [], vad);

    // I samma transaktion går det, med underlaget först.
    await iTransaktion(pool, async (tx) => {
      await skriv(tx, A, ny.original);
      await satt(tx, 'dealers', ny.dealer, A);
    });
    for (const fil of delar) assert.deepEqual(await personens(fil), [A.person], `${vad}: också de publika filerna`);
    // Med dealern först går varje del in för sig, som rollen själv.
    for (const fil of [ny.dator, ny.telefon]) await skriv(f, A, fil);
  }
  // Också en scen som visar filen: dealern i scenen saknar person.
  const stillbild = String((await las(pool, 'SELECT still_asset_id AS id FROM studio.scene_versions WHERE scene_id = $1 AND version = 1', [scen1]))[0]!['id']);
  for (const skriv of [underlag, samtycke]) await assert.rejects(skriv(pool, A, stillbild), FEL_FIL);
});

test('en dealer utan person får ingen fil som är en persons, och personens dealer ingen som är en del av en dealer utan', async (t) => {
  const { pool, kolumner, utan, medA } = await medFilkolumner(t);
  const medB: Agare = { docka: B.dealer, rorelse: B.rorelse, klipp: B.klipp };
  let nr = 500;
  const publik = async (): Promise<string> => {
    const fil = `00000000-0000-4000-8000-0000000c0${(nr += 1)}`;
    await nyFil(pool, fil, 'dockor', null, { store: 'public' });
    return fil;
  };
  const rad = (tabell: string, agare: Agare, kolumn: string, fil: string): Promise<unknown> => medFil(pool, tabell, agare, (nr += 1), kolumn, fil);
  let enDel = '';
  for (const { tabell, kolumn } of kolumner) {
    const vad = `${tabell}.${kolumn}`;
    // Filen är redan personens: genom underlaget, samtycket eller personens dealer.
    for (const knyt of [underlag, samtycke, (_: Fragare, __: Person, fil: string) => rad(tabell, medA, kolumn, fil)]) {
      const fil = await publik();
      await knyt(pool, A, fil);
      await assert.rejects(rad(tabell, utan, kolumn, fil), FEL_FIL, `${vad}: dealern saknar person`);
      await assert.rejects(rad(tabell, medB, kolumn, fil), TVA_PERSONER, vad);
      await rad(tabell, medA, kolumn, fil);
    }
    // Filen är redan en del av en dealer utan person. Då blir den inte personens genom en rad hos personens dealer.
    enDel = await publik();
    await rad(tabell, utan, kolumn, enDel);
    await assert.rejects(rad(tabell, medA, kolumn, enDel), FEL_FIL, `${vad}: en del av en dealer utan person`);
    await rad(tabell, utan, kolumn, enDel);
  }

  // Scenens stillbild. Fixturens scen har en dealer utan person.
  const stillbild = (scen: string, still_asset_id: string): Promise<unknown> =>
    kopiera(pool, 'studio.scene_versions', `r.scene_id = '${scen}' AND r.version = 1`, { version: (nr += 1), still_asset_id });
  for (const knyt of [underlag, samtycke]) {
    const fil = await publik();
    await knyt(pool, A, fil);
    await assert.rejects(stillbild(scen1, fil), FEL_FIL);
    await stillbild(A.scen.docka, fil);
  }
  await assert.rejects(stillbild(A.scen.docka, enDel), FEL_FIL, 'En del av en dealer utan person blir inte personens bild.');
  // En bild som de bara visar får delas åt båda hållen: raderingen tömmer scenen, och dealern utan person är orörd.
  const visad = String((await las(pool, 'SELECT still_asset_id AS id FROM studio.scene_versions WHERE scene_id = $1 AND version = 1', [scen1]))[0]!['id']);
  await stillbild(A.scen.docka, visad);
  await stillbild(scen1, A.fil.filmstillbild);
});

test('en dealer som delar en fil med en annan dealer får sin person bara ihop med den', async (t) => {
  const { pool, som } = await medPersoner(t);
  const studio = som('studio');
  const knyt = (dealer: string, p: Person, f: Fragare = studio): Promise<unknown> => satt(f, 'dealers', dealer, p);
  const [ett, tva, tre] = [await dealerUtanPerson(pool, A, 910), await dealerUtanPerson(pool, A, 920), await dealerUtanPerson(pool, A, 930)];
  // Den andra dockans telefonvariant är den förstas datorvariant.
  await kopiera(pool, 'studio.dealer_versions', `r.dealer_id = '${tva.dealer}' AND r.version = 1`, { version: 2, play_mobile_asset_id: ett.dator });
  const personer = async (): Promise<unknown[]> =>
    (await las(pool, 'SELECT person_id FROM studio.dealers WHERE id = ANY ($1::uuid[]) ORDER BY id', [[ett.dealer, tva.dealer]])).map(({ person_id }) => person_id);

  // Ensam hade raderingen tagit den delade filen och lämnat den andra dealerns namn och övriga filer.
  for (const dealer of [ett.dealer, tva.dealer]) await assert.rejects(knyt(dealer, A), FEL_FIL);
  await assert.rejects(iTransaktion(studio, async (tx) => {
    await knyt(ett.dealer, A, tx);
    await knyt(tva.dealer, B, tx);
  }), FEL_FIL);
  assert.deepEqual(await personer(), [null, null]);
  await iTransaktion(studio, async (tx) => {
    await knyt(tva.dealer, A, tx);
    await knyt(ett.dealer, A, tx);
  });
  assert.deepEqual(await personer(), [A.person, A.person]);

  // En scen som bara visar filen som stillbild hindrar inte: den töms av raderingen.
  await kopiera(pool, 'studio.scene_versions', `r.scene_id = '${scen1}' AND r.version = 1`, { version: 9, still_asset_id: tre.dator });
  await knyt(tre.dealer, B);
});

test('det som är gjort ur en persons rörelse hör till samma person', async (t) => {
  const { pool, utan, medA } = await medFilkolumner(t);
  const medB: Agare = { docka: B.dealer, rorelse: B.rorelse, klipp: B.klipp };
  let nr = 600;
  /** En bakning, ett klipp och en ny version av en rörelse, alla gjorda ur källan. */
  const KOPIOR: Readonly<Record<string, (agare: Agare, p: Person | null, kalla: string) => Promise<unknown>>> = {
    bakningen: async (agare, p, kalla) => {
      await nyFil(pool, B.id((nr += 1)), 'rorelser', p?.person ?? null);
      return kopiera(pool, 'studio.motion_bakes', `r.dealer_id = '${agare.docka}' AND r.dealer_version = 1 AND r.bake_version = 1 AND r.motion_id = (SELECT id FROM studio.motions WHERE slug = 'vila')`,
        { bake_version: nr, motion_id: kalla, asset_id: B.id(nr) });
    },
    klippet: (agare, _, kalla) => kopiera(pool, 'studio.film_clips', `r.id = '${agare.klipp}'`, { id: B.id((nr += 1)), motion_id: kalla }),
    rorelsen: (agare, _, kalla) => kopiera(pool, 'studio.motion_versions', `r.motion_id = '${agare.rorelse}' AND r.version = 1`,
      { version: (nr += 1), derived_motion_id: kalla, derived_motion_version: 1, derived_by: 'justerad' }),
  };
  for (const [vad, gor] of Object.entries(KOPIOR)) {
    await assert.rejects(gor(medB, B, A.rorelse), FEL_KOPIA, `${vad}: en annan person`);
    await assert.rejects(gor(utan, null, A.rorelse), FEL_KOPIA, `${vad}: ingen person`);
    await gor(medA, A, A.rorelse);
  }

  // Källans dealer får sin person sist. Kopians dealer måste redan ha den, eller få den i samma transaktion.
  for (const [vad, gor] of Object.entries(KOPIOR)) {
    const [dealer, rorelse, fil] = [B.id((nr += 1)), B.id((nr += 1)), B.id((nr += 1))];
    await laggIn(pool, 'studio.dealers', { id: dealer, slug: `dealer-${nr}`, label: 'Utan person' });
    await laggIn(pool, 'studio.motions', { id: rorelse, slug: `egen-${nr}`, label: 'Egen', action: 'vinka', dealer_id: dealer });
    await nyFil(pool, fil, 'rorelser', null);
    await kopiera(pool, 'studio.motion_versions', "r.motion_id = (SELECT id FROM studio.motions WHERE slug = 'vila')", { motion_id: rorelse, asset_id: fil });
    await gor(medB, B, rorelse);
    await assert.rejects(satt(pool, 'dealers', dealer, A), FEL_KOPIA, vad);
    await satt(pool, 'dealers', dealer, B);
  }
});

test('paketets rörelser har aldrig en persons fil, och en kopia blir aldrig paketets', async (t) => {
  const { pool, som } = await medPersoner(t);
  const studio = som('studio');
  let nr = 900;
  const paketets = (andrat: Rad): Promise<unknown> =>
    kopiera(studio, 'studio.motion_versions', "r.version = 1 AND r.motion_id = (SELECT id FROM studio.motions WHERE slug = 'vila')", { version: (nr += 1), ...andrat });
  // Ägaren är glömd: filen bär ett märke, eller hör till personens dealer. Annars hade den sluppit undan raderingen.
  for (const fil of [A.fil.egen, A.fil.original, A.fil.dator, A.fil.bakadVila]) {
    for (const kolumn of ['asset_id', 'reference_asset_id']) await assert.rejects(paketets({ [kolumn]: fil }), TVA_PERSONER, `${kolumn} ${fil}`);
  }
  // Märket kan inte heller komma efteråt.
  const fil = A.id((nr += 1));
  await nyFil(pool, fil, 'rorelser', null);
  await paketets({ asset_id: fil });
  await assert.rejects(satt(studio, 'assets', fil, A), TVA_PERSONER);

  const ur = { derived_motion_version: 1, derived_by: 'baklanges' };
  const vila = String((await las(pool, "SELECT id FROM studio.motions WHERE slug = 'vila'"))[0]!['id']);
  await assert.rejects(paketets({ ...ur, derived_motion_id: A.rorelse }), FEL_KOPIA);
  await assert.rejects(paketets({ ...ur, derived_motion_id: vila, derived_by: 'justerad' }), FEL_KOPIA);
  await paketets({ ...ur, derived_motion_id: vila });
  assert.deepEqual(await personens(pool, A), Object.values(A.fil).sort());
});

test('det som raderingen har tömt går inte att skriva i igen, men grannens gör det', async (t) => {
  const { pool, som } = await medPersoner(t);
  const studio = som('studio');
  const FALT = (p: Person): readonly (readonly [string, string])[] => [
    ['persons', `label = 'Åter' WHERE id = '${p.person}'`],
    ...[p.dealer, p.filmdealer].flatMap((id) => [['dealers', `label = 'Åter' WHERE id = '${id}'`], ['dealers', `status = 'ready' WHERE id = '${id}'`]] as const),
    ['motions', `label = 'Åter' WHERE id = '${p.rorelse}'`],
    ['motion_versions', `remarks = 'Åter' WHERE motion_id = '${p.rorelse}'`],
    ['film_clips', `remarks = 'Åter' WHERE id = '${p.klipp}'`],
    ...Object.values(p.scen).flatMap((id) => ["label = 'Åter'", `draft = '{"dealerId": "${p.dealer}"}'`, "status = 'active'"].map((sats) => ['scenes', `${sats} WHERE id = '${id}'`] as const)),
  ];
  // Så länge raderingen pågår går det: då töms fälten efteråt.
  await borjaRadera(pool, A);
  for (const [tabell, sats] of FALT(A)) assert.equal((await studio.query(`UPDATE studio.${tabell} SET ${sats}`)).rowCount, 1, sats);
  await taBortFilerna(pool, A);
  assert.equal((await radera(som('dealerworker'), A)).done, true);
  for (const [tabell, sats] of FALT(A)) await assert.rejects(studio.query(`UPDATE studio.${tabell} SET ${sats}`), TOMD, `${tabell}: ${sats}`);
  for (const [tabell, sats] of FALT(B)) assert.equal((await studio.query(`UPDATE studio.${tabell} SET ${sats}`)).rowCount, 1, sats);
});

test('i en ögonblicksbild nekas allt som prövar en person eller en dealer', async (t) => {
  const { pool } = await medPersoner(t);
  const utan = await dockan(pool, scen1);
  await nyFil(pool, A.id(901), 'dockor', null);
  const satser: readonly (readonly [string, (f: Fragare) => Promise<unknown>])[] = [
    ['en rad om personen', (f) => NY_RAD['person_inputs']!(f, A, 911)],
    ['en rad om dealern', (f) => NY_RAD['motions']!(f, A, 912)],
    ['en beställning utan person', (f) => bestallning(f, 0, { id: A.id(913), request_key: A.id(913), dealer_id: utan })],
    ['en docka utan person', (f) => kopiera(f, 'studio.dealer_versions', `r.dealer_id = '${utan}' AND r.version = 1`, { version: 9 })],
    ['personens läge', (f) => f.query(`UPDATE studio.persons SET status = 'erasing' WHERE id = $1`, [A.person])],
    ['dealerns person', (f) => f.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [A.person, utan])],
    ['filens person', (f) => f.query('UPDATE studio.assets SET person_id = $1 WHERE id = $2', [A.person, A.id(901)])],
  ];
  const EGNA = ['en beställning utan person', 'en docka utan person', 'dealerns person', 'filens person'];
  for (const [niva, utanGemensam] of [['REPEATABLE READ', false], ['SERIALIZABLE', false], ['READ COMMITTED', false], ['REPEATABLE READ', true]] as const) {
    // Den sista gången är den gemensamma spärren avstängd, så att det är tabellens egen som nekar.
    if (utanGemensam) for (const tabell of ['orders', 'dealer_versions', 'dealers', 'assets']) await pool.query(`ALTER TABLE studio.${tabell} DISABLE TRIGGER only_active_person`);
    for (const [vad, gor] of satser.filter(([vad]) => !utanGemensam || EGNA.includes(vad))) {
      const klient = await pool.connect();
      try {
        await klient.query(`BEGIN ISOLATION LEVEL ${niva}`);
        if (niva === 'READ COMMITTED') await gor(klient);
        else await assert.rejects(gor(klient), OGONBLICKSBILD, `${niva}: ${vad}`);
        await klient.query('ROLLBACK');
      } finally {
        klient.release();
      }
    }
  }
});

// De fasta raderna som kan bära ett namn --------------------------------------------------------------------------

test('bara de tre texterna på ett filmklipp i en version går att tömma', async (t) => {
  const { pool } = await medPersoner(t);
  await nyVersion(pool, 2);
  await iVersion(pool, 2, 1, KLIPP.forsta, { choice: 'variant', frequency: 'ibland', description: 'Ger kortet', mood: 'glad', suffix: 'nick' });
  await iVersion(pool, 2, 2, KLIPP.andra);
  const andra = (position: number, sats: string, ...varden: unknown[]): Promise<unknown> =>
    pool.query(`UPDATE studio.film_dealer_clips SET ${sats} WHERE dealer_id = '${FILMDEALER}' AND dealer_version = 2 AND position = $1`, [position, ...varden]);
  const raderna = (): Promise<Rad[]> => las(pool, `SELECT * FROM studio.film_dealer_clips WHERE dealer_id = '${FILMDEALER}' AND dealer_version = 2 ORDER BY position`);
  const fore = await raderna();
  const TEXTER = ['description', 'mood', 'suffix'];
  const annat: Rad = {
    dealer_id: A.filmdealer, dealer_version: 1, position: 7, clip_id: A.klipp, choice: 'bortvald', frequency: 'ofta', description: 'Annat', mood: 'arg',
    steerable: true, calm: true, suffix: 'vink',
  };
  assert.deepEqual(Object.keys(annat).sort(), Object.keys(fore[0]!).sort(), 'Varje kolumn i tabellen prövas.');
  for (const [falt, varde] of Object.entries(annat)) {
    await assert.rejects(andra(1, `${falt} = $2`, varde), FAST, falt);
    const tomda = TEXTER.filter((text) => text !== falt).map((text) => `${text} = NULL`).join(', ');
    await assert.rejects(andra(1, `${tomda}, ${falt} = $2`, varde), FAST, `${falt} med tömningen`);
  }
  await assert.rejects(andra(1, 'mood = mood'), FAST, 'en ändring utan skillnad');
  for (const text of TEXTER) {
    for (const varde of [null, 'ny']) await assert.rejects(andra(2, `${text} = $2`, varde), FAST, `${text} är redan tom: ${varde}`);
  }
  await assert.rejects(pool.query('DELETE FROM studio.film_dealer_clips'), FAST);
  assert.deepEqual(await raderna(), fore);
  // En text i taget: först är alla tre ifyllda, sist bara en.
  const vantat: Rad = { ...fore[0] };
  for (const text of TEXTER) {
    await andra(1, `${text} = NULL`);
    vantat[text] = null;
    assert.deepEqual(await raderna(), [vantat, fore[1]], text);
  }
});

test('bara namn och adress går att ta bort ur journalen, och bara ur de fyra orden om ett spel', async (t) => {
  const { pool } = await nyPglite(t);
  await laggInFixtur(pool);
  const detalj = { namn: 'Person A', adress: { fran: 'person-a', till: 'person-b' }, valuta: 'SEK' };
  const skriv = async (action: string): Promise<string> => {
    await spelhandelse(pool, ID.bolag.a, ID.spel.oppet, action, detalj);
    return String((await las(pool, 'SELECT max(id) AS id FROM identity.journal'))[0]!['id']);
  };
  const andra = (id: string, sats: string): Promise<unknown> => pool.query(`UPDATE identity.journal SET ${sats} WHERE id = $1`, [id]);
  const kvar = async (id: string): Promise<string[]> => Object.keys((await las(pool, 'SELECT detail FROM identity.journal WHERE id = $1', [id]))[0]!['detail'] as Rad).sort();
  const HELA = ['adress', 'av', 'namn', 'valuta'];

  for (const action of ['game.created', 'game.renamed', 'game.address', 'game.removed']) {
    const id = await skriv(action);
    for (const sats of [
      `detail = detail || '{"namn": "Spel 1"}'`, `detail = detail || '{"namn": null}'`, `detail = detail || '{"nytt": 1}'`, `detail = detail - 'valuta'`,
      `detail = detail - 'namn' - 'valuta'`, `detail = detail - 'av'`, `detail = '{}'`, 'detail = detail', `detail = detail #- '{adress,fran}'`,
      `detail = detail - 'namn', actor_id = '${ID.konton.aAdmin}'`, `detail = detail - 'namn', at = at - interval '1 day'`, `detail = detail - 'namn', action = 'game.paused'`,
      'operator_id = NULL',
    ]) await assert.rejects(andra(id, sats), FAST, `${action}: ${sats}`);
    assert.deepEqual(await kvar(id), HELA);
    await andra(id, `detail = detail - 'namn'`);
    await andra(id, `detail = detail - 'adress'`);
    assert.deepEqual(await kvar(id), ['av', 'valuta']);
    await assert.rejects(andra(id, `detail = detail || '{"namn": "Person A"}'`), FAST, 'Det som är borta kommer inte tillbaka.');
    await assert.rejects(andra(id, 'detail = detail'), FAST, 'En sats som inget tar bort släpps inte igenom.');
    await assert.rejects(pool.query('DELETE FROM identity.journal WHERE id = $1', [id]), FAST);
    const bada = await skriv(action);
    await andra(bada, `detail = detail - 'namn' - 'adress'`);
    assert.deepEqual(await kvar(bada), ['av', 'valuta']);
  }
  for (const action of ['operator.renamed', 'game.published', 'member.add', 'person.erased']) {
    const id = await skriv(action);
    for (const falt of ['namn', 'adress']) await assert.rejects(andra(id, `detail = detail - '${falt}'`), FAST, `${action}: ${falt}`);
    assert.deepEqual(await kvar(id), HELA);
  }
});

// Vyerna ----------------------------------------------------------------------------------------------------------

/** Vyns rader om personens två dealrar, som `del fil`, med filens namn i hjälpfilen. */
async function dealrarnas(fragare: Fragare, p: Person): Promise<Record<string, string[]>> {
  const namnet = new Map(FILNAMN.map((namn) => [p.fil[namn], namn]));
  const svar: Record<string, string[]> = {};
  for (const [vem, id] of [['docka', p.dealer], ['film', p.filmdealer]] as const) {
    const rader = await las(fragare, 'SELECT part, asset_id FROM studio.dealer_files WHERE dealer_id = $1', [id]);
    svar[vem] = rader.map(({ part, asset_id }) => `${String(part)} ${namnet.get(String(asset_id)) ?? String(asset_id)}`).sort();
  }
  return svar;
}
const DELAR = {
  docka: [
    'bake bakadEgen', 'bake bakadKort', 'bake bakadVila', 'build_file byggvy', 'build_file byggyta', 'build_file matning', 'dealer_desktop dator',
    'dealer_mobile telefon', 'dealer_source docka', 'motion egen', 'motion_reference egenReferens', 'still stillbild',
  ],
  film: [
    'anchor_dock dockruta', 'anchor_image ankarbild', 'card_track spar', 'film film', 'film_original tagning', 'film_processed bearbetad',
    'film_reference referens', 'still filmstillbild', 'take_original tagning', 'take_processed bearbetad', 'take_still tagningsbild',
  ],
};
const personens = async (fragare: Fragare, p: Person): Promise<unknown[]> =>
  (await las(fragare, 'SELECT asset_id FROM studio.person_files WHERE person_id = $1 ORDER BY 1', [p.person])).map(({ asset_id }) => asset_id);

test('vyerna har varje del av en dealer och varje fil om en person, också det som redan är borta', async (t) => {
  const { pool } = await medPersoner(t);
  for (const p of [A, B]) {
    assert.deepEqual(await dealrarnas(pool, p), DELAR);
    // Vyn har också det som inte hör till någon dealer: samtyckets dokument, underlagen och en fil som bara är märkt.
    assert.deepEqual(await personens(pool, p), Object.values(p.fil).sort());
  }
  // En fil hittas genom samtycket och underlaget också när märket är glömt.
  for (const [nr, tabell, rad] of [
    [901, 'person_inputs', { kind: 'image', asset_id: A.id(901) }],
    [902, 'person_consents', { scope: 'prov', document_asset_id: A.id(902), given_at: '2026-01-01', recorded_by: av, ...SAMTYCKE }],
  ] as const) {
    await nyFil(pool, A.id(nr), 'personer', null);
    await laggIn(pool, `studio.${tabell}`, { person_id: A.person, ...rad });
  }
  const alla = [...Object.values(A.fil), A.id(901), A.id(902)].sort();
  assert.deepEqual(await personens(pool, A), alla);

  await borjaRadera(pool, A);
  await taBortFilerna(pool, A);
  assert.deepEqual(await dealrarnas(pool, A), DELAR);
  assert.deepEqual(await personens(pool, A), alla);
  assert.deepEqual(await las(pool, 'SELECT DISTINCT person_id, person_status FROM studio.person_files ORDER BY 1'),
    [{ person_id: A.person, person_status: 'erasing' }, { person_id: B.person, person_status: 'active' }]);
});

test('bord, stol, bakgrund, rigg, paketets rörelser och en annan persons fil är aldrig med', async (t) => {
  const { pool } = await medPersoner(t);
  // Scenens delade filer: allt som scenen pekar på och som inte är personens.
  const delade = await las(pool,
    `SELECT DISTINCT a.id, a.kind FROM studio.locked_scene_assets l JOIN studio.assets a ON a.id = l.asset_id
     WHERE l.scene_id = $1 AND NOT a.id = ANY ($2::uuid[]) ORDER BY a.kind`, [A.scen.docka, Object.values(A.fil)]);
  assert.deepEqual(delade.map(({ kind }) => kind), ['bakgrunder', 'bord']);

  // Samma sak om en delad fil väljs på fel plats, som scenens stillbild. Som dockans original nekas den (067).
  let version = 1;
  const stillbild = (fil: string): Promise<unknown> =>
    kopiera(pool, 'studio.scene_versions', `r.scene_id = '${A.scen.docka}' AND r.version = 1`, { version: (version += 1), still_asset_id: fil });
  const paketets = (await las(pool, `SELECT v.asset_id AS id FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id WHERE m.dealer_id IS NULL`)).map(({ id }) => String(id));
  assert.ok(paketets.length >= 2);
  await nyFil(pool, A.id(901), 'rigg', null);
  await nyFil(pool, A.id(902), 'scener', null, { store: 'repo' });
  for (const fil of [...delade.map(({ id }) => String(id)), A.id(901), A.id(902), paketets[0]!]) await stillbild(fil);
  await assert.rejects(
    kopiera(pool, 'studio.dealer_versions', `r.dealer_id = '${A.dealer}' AND r.version = 1`, { version: 2, source_asset_id: paketets[1] }), TVA_PERSONER);
  assert.deepEqual(await dealrarnas(pool, A), DELAR);
  assert.deepEqual(await personens(pool, A), Object.values(A.fil).sort());

  // En fil med grannens märke blir aldrig dealerns. En omärkt blir det, och tas bort med personen.
  await assert.rejects(stillbild(B.fil.bild), FEL_FIL);
  await nyFil(pool, A.id(903), 'scener', null);
  await stillbild(A.id(903));
  assert.deepEqual((await dealrarnas(pool, A))['docka'], [...DELAR.docka, `still ${A.id(903)}`].sort());
  assert.deepEqual(await personens(pool, A), [...Object.values(A.fil), A.id(903)].sort());
  assert.deepEqual(await personens(pool, B), Object.values(B.fil).sort());
});

// Formkraven ------------------------------------------------------------------------------------------------------

test('samtyckets text och sätt, och dockans del, är korta koder och aldrig fri text', async (t) => {
  const { pool } = await medPersoner(t);
  const samtycke = (andrat: Rad): Promise<void> =>
    laggIn(pool, 'studio.person_consents', { person_id: A.person, scope: 'prov', given_at: '2026-01-01', recorded_by: av, ...SAMTYCKE, ...andrat });
  const del = (part: unknown, andrat: Rad = {}): Promise<void> =>
    laggIn(pool, 'studio.dealer_version_checks', { dealer_id: A.dealer, version: 1, part, checked_by: av, ...andrat });

  for (const text_version of ['samtycke-1', '2026-12.v1_a', 'a', 'a'.repeat(40)]) await samtycke({ text_version });
  for (const how of ['skriftligt', 'pa-plats-2', 'a'.repeat(40)]) await samtycke({ how });
  for (const part of ['ansikte', 'hander-2', 'a'.repeat(40)]) await del(part);
  const FEL = ['', 'Stor', 'två ord', 'fri text', 'a\n', 'a'.repeat(41), '-a'];
  for (const varde of FEL) {
    await assert.rejects(samtycke({ text_version: varde }), nekas('person_consents_text_version_check'), JSON.stringify(varde));
    await assert.rejects(samtycke({ how: varde }), nekas('person_consents_how_check'), JSON.stringify(varde));
    await assert.rejects(del(varde), nekas('dealer_version_checks_part_check'), JSON.stringify(varde));
  }
  for (const varde of ['1a', 'a.b', 'a_b']) {
    await assert.rejects(samtycke({ how: varde }), nekas('person_consents_how_check'), varde);
    await assert.rejects(del(varde), nekas('dealer_version_checks_part_check'), varde);
  }
  for (const column of ['text_version', 'how']) await assert.rejects(samtycke({ [column]: null }), { code: '23502', column });
  await assert.rejects(del(null), { code: '23502', column: 'part' });

  // En del godkänns en gång per version, av ett konto, och bara för en version som finns.
  await assert.rejects(del('ansikte'), nekas('dealer_version_checks_pkey', '23505'));
  await assert.rejects(del('kropp', { version: 9 }), nekas('dealer_version_checks_version', '23503'));
  await assert.rejects(del('kropp', { checked_by: null }), { code: '23502', column: 'checked_by' });
});
