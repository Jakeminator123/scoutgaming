// Raderingens lista mot databasens katalog, och att inget namn är kvar någonstans efteråt.
import assert from 'node:assert/strict';
import test from 'node:test';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { installera, lasSchemafiler, planera } from '../installera.ts';
import { versionsnamn } from '../schemafiler.ts';
import type { Fragare, Rad, Schemafil } from '../typer.ts';
import { kopiera, laggIn, scenversion } from './hjalp-film.ts';
import { laggInKlippval } from './hjalp-klippval.ts';
import { A, B, borjaRadera, laggInPersoner, type Person, radera, spelhandelse, taBortFilerna } from './hjalp-person.ts';
import { type Raderingspost, type Satt, TILL_DEALER, TILL_FIL, TILL_PERSON } from './raderingslista.ts';

const SCHEMAN = "('identity', 'play', 'publish', 'studio', 'ops')";
const LISTOR = [['studio.persons', TILL_PERSON], ['studio.dealers', TILL_DEALER], ['studio.assets', TILL_FIL]] as const;

const lista = async (fragare: Fragare, sql: string, varden?: readonly unknown[]): Promise<string[]> =>
  (await fragare.query<{ rad: string }>(sql, varden)).rows.map(({ rad }) => rad);
const kolumnerMed = (satt: Satt): string[] =>
  LISTOR.flatMap(([, rader]) => Object.entries<Raderingspost>(rader)).filter(([, rad]) => rad.satt.includes(satt)).map(([namn]) => namn);
const tabellerMed = (satt: Satt): string[] => [...new Set(kolumnerMed(satt).map((kolumn) => kolumn.slice(0, kolumn.lastIndexOf('.'))))];

/** Kolumnerna som når tabellens id, direkt eller genom en annan kolumn som gör det. Så hittas också sammansatta nycklar. */
const pekarPa = (fragare: Fragare, tabell: string): Promise<string[]> => lista(fragare, `
  WITH RECURSIVE nyckel AS (
    SELECT c.conrelid AS tabell, c.conkey[plats] AS kolumn, c.confrelid AS mot, c.confkey[plats] AS motkolumn
    FROM pg_constraint c CROSS JOIN LATERAL generate_subscripts(c.conkey, 1) AS plats WHERE c.contype = 'f'
  ), vag AS (
    SELECT attrelid AS tabell, attnum AS kolumn FROM pg_attribute WHERE attrelid = $1::regclass AND attname = 'id'
    UNION SELECT n.tabell, n.kolumn FROM nyckel n JOIN vag v ON v.tabell = n.mot AND v.kolumn = n.motkolumn
  )
  SELECT v.tabell::regclass || '.' || a.attname AS rad FROM vag v JOIN pg_attribute a ON a.attrelid = v.tabell AND a.attnum = v.kolumn
  WHERE v.tabell <> $1::regclass OR a.attname <> 'id' ORDER BY 1`, [tabell]);

test('varje kolumn som pekar på en person, en dealer eller en fil har en rad i listan med ett sätt och ett skäl', async (t) => {
  const { pool } = await nyPglite(t);
  for (const [tabell, rader] of LISTOR) {
    assert.deepEqual(await pekarPa(pool, tabell), Object.keys(rader).sort(), `Listan över ${tabell} i raderingslista.ts`);
    for (const [namn, { satt, skal }] of Object.entries<Raderingspost>(rader)) {
      assert.ok(skal.length > 10, namn);
      assert.equal(new Set(satt).size, satt.length, namn);
      assert.ok(!satt.includes('kvar') || satt.length === 1, `${namn}: kvar står alltid ensamt`);
    }
  }
  // Frågan ser en sammansatt nyckel: en tabell till med dealerns version hittas utan en egen nyckel mot dealern.
  await pool.query(`CREATE TABLE studio.prov_ny (dealer uuid, version integer, nagot integer,
    FOREIGN KEY (dealer, version) REFERENCES studio.film_dealer_versions (dealer_id, version))`);
  assert.deepEqual((await pekarPa(pool, 'studio.dealers')).filter((kolumn) => !(kolumn in TILL_DEALER)), ['studio.prov_ny.dealer']);
});

test('kolumnerna med sättet vyn är precis de som vyerna läser', async (t) => {
  const { pool } = await nyPglite(t);
  const laser = await lista(pool, `SELECT DISTINCT d.refobjid::regclass || '.' || a.attname AS rad
    FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid AND d.classid = 'pg_rewrite'::regclass
      JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
    WHERE d.refclassid = 'pg_class'::regclass AND r.ev_class IN ('studio.dealer_files'::regclass, 'studio.person_files'::regclass)`);
  const alla = LISTOR.flatMap(([, rader]) => Object.keys(rader));
  assert.deepEqual(alla.filter((kolumn) => laser.includes(kolumn)).sort(), kolumnerMed('vyn').sort());
});

/** Kolumnerna med text eller json, i alla scheman, där personens namn eller adressformen av det står. */
async function medNamnet(fragare: Fragare, p: Person): Promise<string[]> {
  const kolumner = await lista(fragare, `SELECT a.attrelid::regclass || '.' || quote_ident(a.attname) AS rad
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_type y ON y.oid = a.atttypid LEFT JOIN pg_type e ON e.oid = y.typelem AND y.typcategory = 'A'
    WHERE n.nspname IN ${SCHEMAN} AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
      AND (coalesce(e.typcategory, y.typcategory) = 'S' OR coalesce(e.typname, y.typname) IN ('json', 'jsonb')) ORDER BY 1`);
  assert.ok(kolumner.length > 100 && kolumner.includes('play.table_audit.payload') && kolumner.includes('studio.table_props.cameras'));
  const funna: string[] = [];
  for (const kolumn of kolumner) {
    const punkt = kolumn.lastIndexOf('.');
    const [tabell, falt] = [kolumn.slice(0, punkt), kolumn.slice(punkt + 1)];
    const { rows } = await fragare.query(`SELECT FROM ${tabell} WHERE ${falt}::text ~* $1 LIMIT 1`, [`${p.adress.replace('-', '[ _-]?')}([^a-zåäö]|$)`]);
    if (rows.length > 0) funna.push(kolumn);
  }
  return funna;
}

/** En scen med en låst version per dealer i ordning. */
async function nyScen(fragare: Fragare, nr: number, label: string, dealrar: readonly Person[], draft: Rad): Promise<string> {
  const id = A.id(nr);
  await laggIn(fragare, 'studio.scenes', { id, label, draft: JSON.stringify(draft), created_by: ID.konton.scout });
  for (const [plats, p] of dealrar.entries()) {
    await scenversion(fragare, plats + 1, { scene_id: id, dealer_id: p.dealer, schedule_id: p.schema, still_asset_id: p.fil.stillbild });
  }
  return id;
}
/** Scenerna där ett id för personen, en av dess dealrar eller en av dess filer står i namnet eller utkastet. */
const medIdn = (fragare: Fragare, p: Person): Promise<string[]> => lista(fragare, `SELECT c.id AS rad FROM studio.scenes c
  WHERE EXISTS (SELECT FROM unnest($1::text[]) AS i WHERE strpos(lower(c.label || ' ' || c.draft::text), i) > 0) ORDER BY 1`,
  [[p.person, p.dealer, p.filmdealer, ...Object.values(p.fil)]]);

test('efter raderingen finns personens namn inte i någon kolumn i något schema', async (t) => {
  const prov = await nyPglite(t);
  const admin = prov.pool;
  await laggInFixtur(admin);
  await laggInPersoner(admin);
  for (const p of [A, B]) await laggInKlippval(admin, p);
  // Scouts spel döptes efter scenen. Sedan byttes både namnet och adressen, och ett annat spel togs bort.
  const { scout } = ID.bolag;
  await admin.query("UPDATE publish.game_addresses SET state = 'previous' WHERE game_id = $1", [A.spel.scout]);
  await laggIn(admin, 'publish.game_addresses', { operator_id: scout, address: 'kvallsbordet', game_id: A.spel.scout, state: 'current' });
  await admin.query("UPDATE publish.games SET name = 'Kvällsbordet' WHERE id = $1", [A.spel.scout]);
  await spelhandelse(admin, scout, A.spel.scout, 'game.renamed', { namn: { fran: A.namn, till: 'Kvällsbordet' } });
  await spelhandelse(admin, scout, A.spel.scout, 'game.address', { adress: { fran: A.adress, till: 'kvallsbordet' } });
  await spelhandelse(admin, scout, A.spel.borttaget, 'game.removed', { namn: `${A.namn} slut`, adress: `${A.adress}-slut` });
  // Scener vars senaste låsta version visar grannen: två där bara utkastet nämner personen, och en som har visat personen.
  const iUtkastet = [
    await nyScen(admin, 901, 'Kvällsscenen', [B], { dealerId: A.filmdealer, namn: `${A.namn} i kväll` }),
    await nyScen(admin, 902, `Hos ${A.namn}`, [B], { dealerId: A.dealer }),
  ];
  await nyScen(admin, 903, 'Nattscenen', [A, B], { dealerId: B.dealer, namn: `${A.namn} i natt` });
  // Två som bytte till grannens dealer före raderingen. Bara namnet är kvar av personen.
  await nyScen(admin, 904, 'Morgonscenen', [B], { dealerId: B.filmdealer, namn: `${A.namn} i morgon` });
  await nyScen(admin, 905, `Sent med ${A.namn}`, [], { dealerId: B.filmdealer });
  // Bibliotekets rader sparades innan personerna fanns: namnet står i radens namn, källan och licensen, och på ett eget bord.
  for (const p of [A, B]) {
    const texter = { label: `Rummet hos ${p.namn}`, source: `Foto: ${p.namn}`, licence: `Ja från ${p.namn}` };
    await kopiera(admin, 'studio.backgrounds', "r.label = 'Bakgrund 1'", { id: p.id(931), ...texter, created_by: ID.konton.scout });
    await kopiera(admin, 'studio.table_designs', "r.label = 'Bord 1'", { id: p.id(932), label: `Bordet hos ${p.namn}`, created_by: ID.konton.scout });
  }

  const overallt = [
    'identity.journal.detail', 'publish.game_addresses.address', 'publish.games.name', 'studio.backgrounds.label', 'studio.backgrounds.licence',
    'studio.backgrounds.source', 'studio.clip_cards.description', 'studio.clip_cards.mood', 'studio.clip_choices.description', 'studio.clip_choices.mood', 'studio.clip_choices.suffix',
    'studio.dealers.label', 'studio.film_clips.remarks', 'studio.film_dealer_clips.description', 'studio.film_dealer_clips.mood',
    'studio.film_dealer_clips.suffix', 'studio.motion_schedule_items.description', 'studio.motion_schedule_items.mood', 'studio.motion_schedule_items.suffix',
    'studio.motion_versions.remarks', 'studio.motions.label', 'studio.orders.note', 'studio.persons.label', 'studio.scenes.draft', 'studio.scenes.label',
    'studio.table_designs.label',
  ];
  assert.deepEqual(await medNamnet(admin, A), overallt, 'Fixturen har namnet i varje fält som människor skriver.');
  assert.deepEqual(await medIdn(admin, A), [A.scen.docka, A.scen.utkast, ...iUtkastet].sort());
  const grannens = await medIdn(admin, B);
  await borjaRadera(admin, A);
  await taBortFilerna(admin, A);
  assert.equal((await radera(prov.som('dealerworker'), A)).done, true);
  assert.deepEqual(await medNamnet(admin, A), []);
  assert.deepEqual(await medIdn(admin, A), []);
  assert.deepEqual(await medNamnet(admin, B), overallt, 'Grannens namn är kvar.');
  assert.deepEqual(await medIdn(admin, B), grannens, 'Grannens utkast är kvar.');
  // Journalen säger fortfarande vad som hände, och vem som gjorde det.
  assert.deepEqual(await lista(admin, `SELECT action || ' ' || detail::text AS rad FROM identity.journal WHERE subject_id = $1 ORDER BY id`, [A.spel.scout]), [
    'game.created {"av": {"slag": "scout"}, "spel": "blackjack", "valuta": "SEK"}', 'game.address {"av": {"slag": "scout"}}',
    'game.renamed {"av": {"slag": "scout"}}', 'game.address {"av": {"slag": "scout"}}',
  ]);
});

/** Filer som gick in efter en fil med högre nummer, i den ordning de gick in: filens nummer och det högsta som redan var inne. */
const SENARE_AN: readonly (readonly [number, number])[] = [[62, 66], [64, 67], [65, 67], [73, 75], [74, 75]];
/** Filer som rättigheterna inte nämner något ur: 073 skapar ingen tabell, och ingen roll kör det som 074 skapar. */
const UTAN_RATTIGHET: readonly number[] = [73, 74];

const FORM = `
  SELECT 'funktion ' || p.oid::regprocedure || ' ' || pg_get_functiondef(p.oid) AS rad
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ${SCHEMAN}
  UNION ALL SELECT 'vy ' || c.oid::regclass || ' ' || pg_get_viewdef(c.oid)
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname IN ${SCHEMAN} AND c.relkind = 'v'
  UNION ALL SELECT 'trigger ' || g.tgrelid::regclass || ' ' || pg_get_triggerdef(g.oid)
    FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname IN ${SCHEMAN} AND NOT g.tgisinternal
  UNION ALL SELECT 'regel ' || k.conrelid::regclass || ' ' || k.conname || ' ' || pg_get_constraintdef(k.oid)
    FROM pg_constraint k JOIN pg_namespace n ON n.oid = k.connamespace WHERE n.nspname IN ${SCHEMAN}
  ORDER BY 1`;

test('en databas byggd i den ordning filerna gick in har samma funktioner och vyer som en ny', async (t) => {
  const ny = await nyPglite(t);
  const byggd = await nyPglite(t, { tom: true });
  const migrator = byggd.som('migrator');
  const filer = await lasSchemafiler();
  const kor = async (dessa: readonly Schemafil[]): Promise<unknown> =>
    installera(migrator, { mal: { ...(await planera(migrator)).mal, vard: 'provet' }, bekrafta: true, commit: '0'.repeat(40), filer: dessa });
  for (const [plats, [sen, efter]] of SENARE_AN.entries()) {
    const inteInne = SENARE_AN.slice(plats).map(([nr]) => nr);
    // Filerna sparas var för sig. Nämner rättigheterna i dag det som en fil utanför skapar läggs de först i en senare körning.
    const arInne = ({ version }: Schemafil): boolean => version <= efter && !inteInne.includes(version);
    const korning = kor(filer.filter(arInne));
    if (filer.every((fil) => arInne(fil) || UTAN_RATTIGHET.includes(fil.version))) await korning;
    else await assert.rejects(korning, /Rättigheterna/);
    const korda = await lista(byggd.pool, 'SELECT version::text AS rad FROM ops.schema_migrations ORDER BY version');
    assert.ok(korda.includes(String(efter)) && !korda.includes(String(sen)), `${sen} ska köras efter ${efter}`);
  }
  await kor(filer);
  assert.deepEqual(await lista(byggd.pool, FORM), await lista(ny.pool, FORM));
});

/** Satsen i filen som skapar eller ersätter det med namnet, fram till slutet. */
function sats(sql: string, sort: 'FUNCTION' | 'VIEW', namn: string): string | null {
  const slut = sort === 'FUNCTION' ? 'END \\$\\$;' : ';\\s*(?:\\n|$)';
  return new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?${sort}\\s+${namn.replace('.', '\\.')}\\b[\\s\\S]*?${slut}`, 'i').exec(sql.replace(/--[^\n]*/g, ''))?.[0] ?? null;
}

test('den fil med högst nummer som skriver raderingen och vyerna har med varje tabell i listan', async () => {
  const filer = await lasSchemafiler();
  const senaste = (sort: 'FUNCTION' | 'VIEW', namn: string): { fil: string; text: string } => {
    const funna = filer.flatMap((fil) => {
      const text = sats(fil.sql, sort, namn);
      return text === null ? [] : [{ fil: versionsnamn(fil), text }];
    });
    assert.ok(funna.length > 0, `Ingen fil skapar ${namn}`);
    return funna.at(-1)!;
  };
  const saknas = (tabeller: readonly string[], { fil, text }: { fil: string; text: string }): string[] =>
    tabeller.filter((tabell) => !new RegExp(`${tabell.replace('.', '\\.')}\\b`).test(text)).map((tabell) => `${tabell} i ${fil}`);
  const funktionen = senaste('FUNCTION', 'studio.erase_person');
  assert.deepEqual(saknas([...tabellerMed('töms'), ...tabellerMed('räknas')], funktionen), []);
  assert.deepEqual(saknas(tabellerMed('följer'), senaste('FUNCTION', 'studio.erase_clip_texts')), []);
  const [dealerns, personens] = [senaste('VIEW', 'studio.dealer_files'), senaste('VIEW', 'studio.person_files')];
  const direkt = Object.entries<Raderingspost>(TILL_PERSON).filter(([, rad]) => rad.satt.includes('vyn')).map(([namn]) => namn.slice(0, namn.lastIndexOf('.')));
  assert.deepEqual(saknas(direkt, personens), []);
  assert.deepEqual(saknas(tabellerMed('vyn').filter((tabell) => !direkt.includes(tabell)), dealerns), []);
});
