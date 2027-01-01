// Spärren i schema/067-dealerns-filslag.sql: en dealer pekar aldrig på en delad fil, så raderingen av en person missar ingen.
// Ankarbilderna har samma regel i 065, med egna utlösare. Tagningarna och dockbyggena har 067:s utlösare genom 069 och 070.
// Kolumnerna läses ur databasens katalog. En ny kolumn prövas av sig själv, och en ny tabell gör provet rött tills den har en rad
// i TABELLER.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { installera, lasSchemafiler, planera } from '@scout/grund-databas/installera';
import { nyPglite } from '@scout/prov-databas';
import { laggInFixtur } from '@scout/prov-fixtur';
import type { Fragare, Rad } from '../typer.ts';
import { nekas } from './hjalp-bestallning.ts';
import { kopiera, scenversion } from './hjalp-film.ts';
import { A, borjaRadera, iTransaktion, laggInPersoner, nyFil, radera, taBortFilerna } from './hjalp-person.ts';

const NEKAD = nekas('dealer_file_kind');
const PAKETETS = nekas('file_has_one_person');
/** Det som delas av alla: de tre slagen, och varje fil i repot. */
const DELADE = [['rigg', 'public'], ['bord', 'public'], ['bakgrunder', 'public'], ['dockor', 'repo']] as const;
const TILLATNA = ['dockor', 'rorelser', 'scener', 'filmklipp'];

type Roll = 'studio' | 'dealerworker';
interface Filtabell {
  urval: string;
  ny: (nr: number) => Rad;
  dealer: string;
  /** Den som provet skriver som när en räcker. */
  roll: Roll;
  /** Filerna ska ligga i det privata lagret, och då bära dealerns person. */
  privat?: true;
  /** Kolumnen där varje rad måste ha en egen fil. */
  egen?: string;
}
/** Tabellerna där en dealer har filer: en rad att utgå från, det som gör den ny, vägen till dealern och vem som skriver. */
const TABELLER: Readonly<Record<string, Filtabell>> = {
  'studio.dealer_versions': { urval: `r.dealer_id = '${A.dealer}' AND r.version = 1`, ny: (nr) => ({ version: nr }), dealer: 'r.dealer_id', roll: 'studio' },
  'studio.motion_bakes': { urval: `r.asset_id = '${A.fil.bakadVila}'`, ny: (nr) => ({ bake_version: nr }), dealer: 'r.dealer_id', roll: 'studio' },
  'studio.motion_versions': {
    urval: `r.motion_id = '${A.rorelse}' AND r.version = 1`, ny: (nr) => ({ version: nr }),
    dealer: '(SELECT m.dealer_id FROM studio.motions m WHERE m.id = r.motion_id)', roll: 'studio',
  },
  'studio.film_clips': { urval: `r.id = '${A.klipp}'`, ny: (nr) => ({ id: A.id(nr) }), dealer: 'r.dealer_id', roll: 'studio' },
  'studio.film_anchor_images': { urval: `r.id = '${A.ankarbild}'`, ny: (nr) => ({ id: A.id(nr) }), dealer: 'r.dealer_id', roll: 'dealerworker', privat: true },
  'studio.film_takes': {
    urval: `r.id = '${A.tagning}'`, ny: (nr) => ({ id: A.id(nr) }), dealer: 'r.dealer_id', roll: 'dealerworker', privat: true, egen: 'original_asset_id',
  },
  'studio.doll_build_files': { urval: `r.id = '${A.byggrad.vy}'`, ny: (nr) => ({ id: A.id(nr) }), dealer: 'r.dealer_id', roll: 'dealerworker', privat: true },
  'studio.film_take_stills': { urval: `r.take_id = '${A.tagning}'`, ny: (nr) => ({ frame: nr }), dealer: 'r.dealer_id', roll: 'dealerworker', privat: true },
};
/** Scenens egna filer. Stolen är delad, och stillbilden är undantagen med flit. */
const SCENENS = ['studio.scene_versions.chair_asset_id', 'studio.scene_versions.still_asset_id'];

const las = async (fragare: Fragare, sql: string, varden?: readonly unknown[]): Promise<Rad[]> => (await fragare.query(sql, varden)).rows;

/** Kolumnerna som pekar på en fil, i varje tabell som når en dealer genom sina nycklar. `utom` är tabellerna som inte finns än. */
async function filkolumner(fragare: Fragare, utom: readonly string[] = []): Promise<{ tabell: string; kolumn: string }[]> {
  const rader = await las(fragare, `
    WITH RECURSIVE nyckel AS (SELECT conrelid AS tabell, confrelid AS mot, conkey FROM pg_constraint WHERE contype = 'f'),
      dealerns AS (
        SELECT 'studio.dealers'::regclass::oid AS tabell UNION SELECT n.tabell FROM nyckel n JOIN dealerns d ON d.tabell = n.mot)
    SELECT n.tabell::regclass::text AS tabell, a.attname::text AS kolumn
    FROM nyckel n JOIN pg_attribute a ON a.attrelid = n.tabell AND a.attnum = ANY (n.conkey)
    WHERE n.mot = 'studio.assets'::regclass AND n.tabell IN (SELECT tabell FROM dealerns) ORDER BY 1, 2`);
  const alla = rader.map(({ tabell, kolumn }) => ({ tabell: String(tabell), kolumn: String(kolumn) }));
  const namn = alla.map(({ tabell, kolumn }) => `${tabell}.${kolumn}`);
  assert.deepEqual(namn.filter((ett) => SCENENS.includes(ett)), SCENENS);
  const dealerns = alla.filter((_, nr) => !SCENENS.includes(namn[nr]!));
  assert.deepEqual([...new Set(dealerns.map(({ tabell }) => tabell))], Object.keys(TABELLER).filter((tabell) => !utom.includes(tabell)).sort(), 'En tabell med dealer och fil behöver spärren och en rad i TABELLER.');
  assert.ok(dealerns.length >= 13);
  return dealerns;
}

async function medPersoner(t: TestContext) {
  const prov = await nyPglite(t);
  await laggInFixtur(prov.pool);
  await laggInPersoner(prov.pool);
  // Nya filer och rader får nummer från 400. Person A har inga egna där.
  let nr = 400;
  const nasta = (): number => (nr += 1);
  /** En fil av det slaget, omärkt om inget annat sägs. Utan märke är det bara slaget eller lagret som kan neka den. */
  const fil = async (slag: string, store = 'public', person: string | null = null): Promise<string> => {
    const id = A.id(nasta());
    await nyFil(prov.pool, id, slag, person, { store });
    return id;
  };
  /** Person A:s rad en gång till, med en annan fil i kolumnen. Skrivs som rollen, med de kolumner den får skriva. */
  const skriv = async (roll: Roll, tabell: string, kolumn: string, asset: string): Promise<void> => {
    const { urval, ny, egen } = TABELLER[tabell]!;
    const [mall] = await las(prov.pool, `SELECT to_jsonb(r) AS rad FROM ${tabell} r WHERE ${urval}`);
    const [far] = await las(prov.pool, `SELECT string_agg(quote_ident(attname), ', ') AS kolumner FROM pg_attribute
      WHERE attrelid = $1::regclass AND attnum > 0 AND NOT attisdropped AND has_column_privilege($2, attrelid, attnum, 'INSERT')`, [tabell, roll]);
    const rad: Rad = { ...(mall!['rad'] as Rad), ...ny(nasta()), [kolumn]: asset };
    const skrivRaden = (fragare: Fragare): Promise<unknown> => fragare.query(
      `INSERT INTO ${tabell} (${String(far!['kolumner'])}) SELECT ${String(far!['kolumner'])} FROM jsonb_populate_record(NULL::${tabell}, $1::jsonb)`,
      [JSON.stringify(rad)]);
    if (!egen || egen === kolumn) return void (await skrivRaden(prov.som(roll)));
    // Raden behöver en egen fil till. De skrivs ihop, så en rad som nekas lämnar ingen fil efter sig.
    await iTransaktion(prov.pool, async (tx) => {
      rad[egen] = A.id(nasta());
      await nyFil(tx, String(rad[egen]), 'filmklipp', A.person);
      await tx.query(`SET LOCAL ROLE ${roll}`);
      await skrivRaden(tx);
    });
  };
  return { ...prov, fil, skriv };
}

test('varje filkolumn hos en dealer nekar en delad fil, för varje roll som skriver där', async (t) => {
  const { pool, fil, skriv } = await medPersoner(t);
  const provade: string[] = [];
  for (const { tabell, kolumn } of await filkolumner(pool)) {
    const skriver = await las(pool, `SELECT r.rolname::text AS roll FROM pg_roles r
      WHERE r.rolname IN ('webb', 'spelserver', 'studio', 'dealerworker', 'lasning') AND has_any_column_privilege(r.rolname, $1, 'INSERT') ORDER BY 1`, [tabell]);
    for (const { roll } of skriver) {
      assert.ok(roll === 'studio' || roll === 'dealerworker', `${String(roll)} skriver i ${tabell}`);
      const vad = `${roll}: ${tabell}.${kolumn}`;
      for (const [slag, store] of DELADE) {
        const asset = await fil(slag, store);
        await assert.rejects(skriv(roll, tabell, kolumn, asset), ({ code, constraint, message, detail }: Error & Rad) => {
          // Texten är fast och detaljen tom, så felet bär inget id och inget namn.
          assert.deepEqual({ code, constraint, message, detail },
            { ...NEKAD, message: 'En dealer pekar inte på en delad fil', detail: undefined }, `${vad}, ${slag} i ${store}`);
          return true;
        });
      }
      // Samma rad med ett annat slag går in, så det var slaget som nekades.
      for (const slag of TILLATNA) await skriv(roll, tabell, kolumn, await (TABELLER[tabell]!.privat ? fil(slag, 'blob', A.person) : fil(slag)));
      provade.push(vad);
    }
  }
  assert.ok(provade.includes('dealerworker: studio.film_clips.film_asset_id') && provade.includes('studio: studio.motion_versions.reference_asset_id'));
  assert.equal(provade.length, 27, 'Studion skriver i tolv kolumner och dealerworkern i femton.');
});

test('paketets rörelse och scenens stillbild får vara en delad fil, men aldrig en docka', async (t) => {
  const { pool, som, fil, skriv } = await medPersoner(t);
  const studio = som('studio');
  const paketets = (version: number, andrat: Rad): Promise<unknown> =>
    kopiera(studio, 'studio.motion_versions', "r.motion_id = (SELECT m.id FROM studio.motions m WHERE m.slug = 'vila') AND r.version = 1", { version, ...andrat });
  for (const [nr, [slag, store]] of DELADE.entries()) {
    const delad = await fil(slag, store);
    await paketets(10 + nr, { asset_id: delad });
    await paketets(20 + nr, { reference_asset_id: delad });
    await scenversion(studio, 10 + nr, { still_asset_id: delad });
    await kopiera(studio, 'studio.scene_versions', `r.scene_id = '${A.scen.docka}' AND r.version = 1`, { version: 10 + nr, still_asset_id: delad });
    await assert.rejects(skriv('studio', 'studio.dealer_versions', 'source_asset_id', delad), NEKAD, slag);
  }
  // En av slaget dockor nekas när paketet har den, i vilken kolumn hos dealern den än hamnar.
  for (const [nr, del] of ['asset_id', 'reference_asset_id'].entries()) {
    const [delad, privat] = [await fil('dockor'), await fil('dockor', 'blob')];
    await paketets(30 + nr, { [del]: delad });
    await paketets(40 + nr, { [del]: privat });
    for (const { tabell, kolumn } of await filkolumner(pool)) {
      const tabellen = TABELLER[tabell]!;
      await assert.rejects(skriv(tabellen.roll, tabell, kolumn, tabellen.privat ? privat : delad), PAKETETS, `${tabell}.${kolumn}`);
    }
    await scenversion(studio, 30 + nr, { still_asset_id: delad });
  }
});

test('när raderingen svarar klart är varje fil som personens dealrar pekar på borta, läst ur tabellerna och inte ur vyn', async (t) => {
  const { pool, som, fil, skriv } = await medPersoner(t);
  const kolumner = await filkolumner(pool);
  // Någon försöker peka på en delad fil i varje kolumn. Svaret prövas i provet ovan. Här räknas bara vad som blev kvar.
  for (const { tabell, kolumn } of kolumner) {
    for (const [slag, store] of DELADE) await skriv(TABELLER[tabell]!.roll, tabell, kolumn, await fil(slag, store)).catch(() => undefined);
  }
  await borjaRadera(pool, A);
  await taBortFilerna(pool, A);
  assert.equal((await radera(som('dealerworker'), A)).done, true);
  for (const { tabell, kolumn } of kolumner) {
    const filer = await las(pool, `SELECT a.kind, a.store, a.deleted_at IS NOT NULL AS borta FROM ${tabell} r JOIN studio.assets a ON a.id = r.${kolumn}
      WHERE ${TABELLER[tabell]!.dealer} IN (SELECT d.id FROM studio.dealers d WHERE d.person_id = $1)`, [A.person]);
    assert.ok(filer.length > 0, `${tabell}.${kolumn} har ingen fil, så provet visar ingenting`);
    assert.deepEqual(filer.filter(({ borta }) => borta !== true), [], `${tabell}.${kolumn}`);
  }
});

test('filen stannar när en dealer redan pekar på en delad fil, med tabellens namn, och inget är sparat', async (t) => {
  const { pool, som } = await nyPglite(t, { tom: true });
  const migrator = som('migrator');
  const filer = await lasSchemafiler();
  const spar = filer.find(({ version }) => version === 67)!;
  // Bara tabellerna som filen själv vaktar. Ankarbilderna har sina spärrar i 065, tagningarna kommer i 069 och dockbyggena i 070.
  const senare = ['studio.film_takes', 'studio.film_take_stills', 'studio.doll_build_files'];
  const vaktade = [...spar.sql.matchAll(/CREATE TRIGGER dealer_file_kind BEFORE INSERT ON (\S+)/g)].map((traff) => traff[1]!);
  assert.deepEqual(vaktade.toSorted(), Object.keys(TABELLER).filter((tabell) => ![...senare, 'studio.film_anchor_images'].includes(tabell)).sort());
  const { mal } = await planera(migrator);
  const kor = (dessa = filer) => installera(migrator, { mal, bekrafta: true, commit: '0'.repeat(40), filer: dessa });
  // 069 och 070 använder funktionerna i 067 och går inte in utan dem. Filerna sparas var för sig, och sist faller rättigheterna:
  // de nämner tagningarna.
  await assert.rejects(kor(filer.filter((ett) => ett !== spar && ![69, 70].includes(ett.version))), /Rättigheterna föll \(42P01\): relation "studio\.film_take/);
  await laggInFixtur(pool);
  await laggInPersoner(pool, { tagningar: false });
  const delade = await Promise.all(DELADE.map(async ([slag, store], nr) => {
    await nyFil(pool, A.id(900 + nr), slag, null, { store });
    return A.id(900 + nr);
  }));
  // Det som är tillåtet hindrar inte: paketets rörelse, stolen och stillbilden.
  await kopiera(pool, 'studio.motion_versions', "r.motion_id = (SELECT m.id FROM studio.motions m WHERE m.slug = 'vila') AND r.version = 1", { version: 2, asset_id: delade[0] });
  await scenversion(pool, 3, { still_asset_id: delade[1], chair_asset_id: delade[2] });

  // Varje kolumn för sig, i en transaktion som rullas tillbaka. Texten körs utan installationen, så att bara filen prövas.
  const kolumner = (await filkolumner(pool, senare)).filter(({ tabell }) => vaktade.includes(tabell));
  const [vila] = await las(pool, "SELECT v.asset_id AS id FROM studio.motion_versions v JOIN studio.motions m ON m.id = v.motion_id WHERE m.slug = 'vila' AND v.version = 1");
  // En dealer utan person får ha en sådan fil, så den hindrar inte.
  await kopiera(pool, 'studio.dealer_versions', "r.version = 1 AND r.dealer_id = (SELECT d.id FROM studio.dealers d WHERE d.slug = 'dealer-1')", { version: 2, source_asset_id: vila!['id'] });
  const klient = await pool.connect();
  try {
    for (const { tabell, kolumn } of kolumner) {
      for (const [nr, asset] of delade.entries()) {
        const { urval, ny } = TABELLER[tabell]!;
        await klient.query('BEGIN');
        await kopiera(klient, tabell, urval, { ...ny(910), [kolumn]: asset });
        await assert.rejects(klient.query(spar.sql),
          { code: 'P0001', message: `${tabell} har en dealer som pekar på en delad fil. Filen 067 kräver att ingen gör det.` }, `${kolumn}, ${DELADE[nr]!.join(' i ')}`);
        await klient.query('ROLLBACK');
      }
      // Samma rad med en fil ur paketets rörelser.
      const { urval, ny } = TABELLER[tabell]!;
      await klient.query('BEGIN');
      await kopiera(klient, tabell, urval, { ...ny(910), [kolumn]: vila!['id'] });
      await assert.rejects(klient.query(spar.sql),
        { code: 'P0001', message: `${tabell} har en persons dealer som pekar på en fil i paketets rörelser. Filen 067 kräver att ingen gör det.` }, kolumn);
      await klient.query('ROLLBACK');
    }
  } finally {
    klient.release();
  }

  // Genom installationen: filen faller, och raden, spärren och versionen är som förut.
  const { urval, ny } = TABELLER['studio.film_clips']!;
  await kopiera(pool, 'studio.film_clips', urval, { ...ny(910), film_asset_id: delade[2] });
  const klippen = (): Promise<Rad[]> => las(pool, 'SELECT * FROM studio.film_clips ORDER BY id');
  const lage = (): Promise<Rad[]> => las(pool, `SELECT to_regproc('studio.dealer_file_kind')::text AS slag, to_regproc('studio.package_file_has_no_person')::text AS paket,
    (SELECT count(*)::int FROM pg_trigger WHERE tgname IN ('dealer_file_kind', 'shared_file_has_no_person')
      AND tgrelid = ANY ($1::text[]::regclass[])) AS triggrar,
    EXISTS (SELECT FROM ops.schema_migrations WHERE version = 67) AS inne`, [[...vaktade, 'studio.dealers']]);
  const fore = await klippen();
  await assert.rejects(kor(), (fel: Error) => {
    assert.match(fel.message, /^067-dealerns-filslag föll \(P0001\): studio\.film_clips har en dealer som pekar på en delad fil/);
    assert.ok(!fel.message.includes(A.id(910)) && !fel.message.includes(A.namn), 'Radens innehåll står inte i felet.');
    return true;
  });
  assert.deepEqual(await klippen(), fore);
  assert.deepEqual(await lage(), [{ slag: null, paket: null, triggrar: 0, inne: false }]);

  // Raden är fast. I provet tas den bort med spärren avslagen, och sedan går samma fil in.
  await pool.query('ALTER TABLE studio.film_clips DISABLE TRIGGER append_only');
  await pool.query('DELETE FROM studio.film_clips WHERE id = $1', [A.id(910)]);
  await pool.query('ALTER TABLE studio.film_clips ENABLE TRIGGER append_only');
  assert.equal((await kor()).klar, true);
  // Båda spärrarna på varje tabell, och den andra också på dealern.
  assert.deepEqual(await lage(), [
    { slag: 'studio.dealer_file_kind', paket: 'studio.package_file_has_no_person', triggrar: 2 * vaktade.length + 1, inne: true },
  ]);
});

test('filen ersätter inget: varje funktion och vy i den är ny, och ingen annan fil skriver dem', async () => {
  const skapar = (sql: string): string[] =>
    [...sql.replace(/--[^\n]*/g, '').matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|VIEW)\s+([a-z_.]+)/gi)].map((traff) => traff[1]!);
  const filer = await lasSchemafiler();
  const har = skapar(filer.find(({ version }) => version === 67)!.sql);
  assert.deepEqual(har, ['studio.dealer_file_kind', 'studio.package_file_has_no_person']);
  const andra = filer.filter(({ version }) => version !== 67).flatMap(({ sql }) => skapar(sql));
  assert.ok(andra.includes('studio.erase_person') && andra.includes('studio.dealer_files'));
  assert.deepEqual(andra.filter((namn) => har.includes(namn)), []);
});
