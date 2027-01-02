// schema/074-bibliotekets-namn.sql: raderingen av en person tvättar namnet ur en egen bakgrund och ett eget bord, och spärrarna
// släpper precis den ändringen. PGlite. Hela vägen genom dörrarna, i en riktig PostgreSQL, prövas i innehall/scener.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { installera, lasSchemafiler, planera } from '@scout/grund-databas/installera';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Fragare, Rad, Schemafil } from '../typer.ts';
import { nekas } from './hjalp-bestallning.ts';
import { kopiera } from './hjalp-film.ts';
import { A, B, bild, borjaRadera, laggInPersoner, type Person, radera, skillnad, taBortFilerna } from './hjalp-person.ts';

const av = ID.konton.scout;
const FAST = nekas('append_only');
const SLUTLIG = nekas('background_licence_is_final');
const [BAKGRUND, BORD] = ['Raderad bakgrund', 'Raderat bord'];

type Texter = { label: string; source?: string; licence?: string | null };
/** En egen bakgrund i biblioteket, som fixturens rum utom texterna. */
const egenBakgrund = (fragare: Fragare, id: string, texter: Texter, andrat: Rad = {}): Promise<unknown> =>
  kopiera(fragare, 'studio.backgrounds', "r.label = 'Bakgrund 1'", { id, created_by: av, ...texter, ...andrat });
/** Ett eget bord i biblioteket, som fixturens bord utom namnet. */
const egetBord = (fragare: Fragare, id: string, label: string, andrat: Rad = {}): Promise<unknown> =>
  kopiera(fragare, 'studio.table_designs', "r.label = 'Bord 1'", { id, label, created_by: av, ...andrat });
const texterna = async (fragare: Fragare, tabell: 'backgrounds' | 'table_designs', id: string): Promise<Rad> =>
  (await fragare.query(`SELECT ${tabell === 'backgrounds' ? 'label, source, licence' : 'label'} FROM studio.${tabell} WHERE id = $1`, [id])).rows[0]!;
const iBiblioteket = (skiljer: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(skiljer).filter(([rad]) => /^studio\.(backgrounds|table_designs) /.test(rad)));

/** Fixturen, person A och grannen B, och raderna som bär A:s namn. De sparades innan personen fanns. */
async function medBiblioteket(t: TestContext) {
  const prov = await nyPglite(t);
  await laggInFixtur(prov.pool);
  await laggInPersoner(prov.pool);
  return prov;
}
/** Raderingen från början till slut, som dealerworkern kör den. */
async function raderaHelt(pool: Fragare, arbetare: Fragare, p: Person): Promise<void> {
  await borjaRadera(pool, p);
  assert.equal((await radera(arbetare, p)).done, false);
  await taBortFilerna(pool, p);
  assert.equal((await radera(arbetare, p)).done, true);
}

test('namnet byts och tas bort ur källan och licensen, också bland andra ord, och resten av texten står kvar', async (t) => {
  const { pool, som } = await medBiblioteket(t);
  const rader: readonly (readonly [nr: number, fore: Required<Texter>, efter: Required<Texter>])[] = [
    // Hela namnet, och namnet bland andra ord.
    [901, { label: A.namn, source: `Foto: ${A.namn}, 2026`, licence: `Ja från ${A.namn}` }, { label: BAKGRUND, source: 'Foto: , 2026', licence: 'Ja från' }],
    // Versaler, genitiv och andra tecken mellan orden. En text som bara var namnet får ett neutralt ord.
    [902, { label: `Hos ${A.namn.toUpperCase()}s vän`, source: A.namn.replace(' ', '\u00a0'), licence: `${A.namn.replace(' ', '-')}s` },
      { label: BAKGRUND, source: 'Raderad källa', licence: 'Raderad licens' }],
    // Bara licensen bär namnet: radens namn och källa är orörda. Namnet två gånger tas bort två gånger.
    [903, { label: 'Salongen', source: 'källa-1', licence: `CC BY 4.0, ${A.namn} och ${A.namn}` }, { label: 'Salongen', source: 'källa-1', licence: 'CC BY 4.0, och' }],
    // En licens som saknas är fortfarande tom.
    [904, { label: 'Hallen', source: `Ur arkivet hos ${A.namn}`, licence: null }, { label: 'Hallen', source: 'Ur arkivet hos', licence: null }],
    // Dealerns namn, som är längre än personens: hela det tas bort.
    [905, { label: 'Verandan', source: `Bild ur ${A.namn} film nr 2`, licence: 'licens-1' }, { label: 'Verandan', source: 'Bild ur nr 2', licence: 'licens-1' }],
  ];
  for (const [nr, fore] of rader) await egenBakgrund(pool, A.id(nr), fore);
  // Ett eget bord, och raden som Lägg ut räknade fram åt det: samma bord, ett annat id och ingen created_by.
  await egetBord(pool, A.id(911), `${A.namn}s bord`);
  await egetBord(pool, A.id(912), `${A.namn}s bord`, { created_by: null });

  const ororda = {
    // Grannens rader, med samma texter.
    grannen: [B.id(901), { label: B.namn, source: `Foto: ${B.namn}, 2026`, licence: `Ja från ${B.namn}` }],
    // Bara en del av namnet, ett längre ord, fel ordning och ett annat ord emellan.
    delar: [A.id(921), { label: 'Person', source: 'Person Anna, A Person', licence: 'Person och A' }],
    utanNamn: [A.id(922), { label: 'Matsalen', source: 'källa-2', licence: null }],
  } as const;
  for (const [id, texter] of Object.values(ororda)) await egenBakgrund(pool, id, texter);
  await egetBord(pool, B.id(911), `${B.namn}s bord`);
  await egetBord(pool, B.id(912), `${B.namn}s bord`, { created_by: null });
  await egetBord(pool, A.id(923), 'Hörnbordet');
  // En rad utan created_by som inte är ett eget bords kopia är startinnehållets. Den byter aldrig namn.
  await egetBord(pool, A.id(924), `${A.namn}s bord`, { created_by: null, felt: '#000000' });

  const arbetare = som('dealerworker');
  await borjaRadera(pool, A);
  await taBortFilerna(pool, A);
  const fore = await bild(pool);
  assert.equal((await radera(arbetare, A)).done, true);
  const efter = await bild(pool);
  assert.deepEqual(iBiblioteket(skillnad(fore, efter)), {
    [`studio.backgrounds ${A.id(901)}`]: 'label licence source', [`studio.backgrounds ${A.id(902)}`]: 'label licence source',
    [`studio.backgrounds ${A.id(903)}`]: 'licence', [`studio.backgrounds ${A.id(904)}`]: 'source', [`studio.backgrounds ${A.id(905)}`]: 'source',
    [`studio.table_designs ${A.id(911)}`]: 'label', [`studio.table_designs ${A.id(912)}`]: 'label',
  });
  for (const [nr, , vantat] of rader) assert.deepEqual(await texterna(pool, 'backgrounds', A.id(nr)), vantat, String(nr));
  for (const nr of [911, 912]) assert.deepEqual(await texterna(pool, 'table_designs', A.id(nr)), { label: BORD });

  // Ett anrop till ändrar inget.
  assert.equal((await radera(arbetare, A)).done, true);
  assert.deepEqual(skillnad(efter, await bild(pool)), {});

  // Grannen raderas efteråt, och då är det grannens rader som tvättas.
  await raderaHelt(pool, arbetare, B);
  assert.deepEqual(iBiblioteket(skillnad(efter, await bild(pool))), {
    [`studio.backgrounds ${B.id(901)}`]: 'label licence source', [`studio.table_designs ${B.id(911)}`]: 'label', [`studio.table_designs ${B.id(912)}`]: 'label',
  });
});

test('spärrarna släpper bara precis tvätten, och bara medan personen raderas', async (t) => {
  const { pool, som } = await medBiblioteket(t);
  const [bakgrund, bord, grannens, utan] = [A.id(901), A.id(911), B.id(901), A.id(922)];
  const texter = { label: `Hos ${A.namn}`, source: `Foto: ${A.namn}`, licence: `Ja från ${A.namn}` };
  const tvattad = { label: BAKGRUND, source: 'Foto:', licence: 'Ja från' };
  await egenBakgrund(pool, bakgrund, texter);
  await egenBakgrund(pool, grannens, { label: `Hos ${B.namn}`, source: `Foto: ${B.namn}`, licence: `Ja från ${B.namn}` });
  await egenBakgrund(pool, utan, { label: 'Matsalen', source: 'källa-2', licence: 'licens-2' });
  await egetBord(pool, bord, `${A.namn}s bord`);

  const andra = (tabell: string, id: string, varden: Rad): Promise<unknown> => {
    const kolumner = Object.keys(varden);
    return pool.query(`UPDATE studio.${tabell} SET ${kolumner.map((kolumn, nr) => `${kolumn} = $${nr + 2}`).join(', ')} WHERE id = $1`, [id, ...Object.values(varden)]);
  };
  /** Som ägaren, så att spärren svarar och inte rättigheten. Ingen av ändringarna är hela tvätten av en rad som bär namnet. */
  const nekade = async (lage: string): Promise<void> => {
    const fore = await bild(pool);
    const forsok: readonly (readonly [tabell: string, id: string, varden: Rad, regel: object])[] = [
      // Ett annat namn, bordets neutrala namn på en bakgrund, en del av tvätten och tvätten med ett fält till.
      ['backgrounds', bakgrund, { label: 'Nytt namn' }, FAST], ['backgrounds', bakgrund, { ...tvattad, label: BORD }, FAST],
      ['backgrounds', bakgrund, { label: BAKGRUND }, FAST], ['backgrounds', bakgrund, { label: BAKGRUND, source: 'Foto:' }, FAST],
      ['backgrounds', bakgrund, { ...tvattad, blur: 2 }, FAST], ['backgrounds', bakgrund, { ...tvattad, created_by: null }, FAST],
      // Andra ord i källan och licensen, och en licens som töms eller byts.
      ['backgrounds', bakgrund, { source: 'Foto: någon annan' }, FAST], ['backgrounds', bakgrund, { ...tvattad, source: 'Raderad källa' }, FAST],
      ['backgrounds', bakgrund, { ...tvattad, licence: 'Raderad licens' }, FAST],
      ['backgrounds', bakgrund, { licence: null }, SLUTLIG], ['backgrounds', bakgrund, { licence: 'Ja från någon annan' }, SLUTLIG],
      // Grannens rad och en rad utan namnet, tvättade så som raderingen hade gjort med dem.
      ['backgrounds', grannens, { label: BAKGRUND, source: 'Foto:', licence: 'Ja från' }, FAST], ['backgrounds', grannens, { licence: 'Ja från' }, SLUTLIG],
      ['backgrounds', utan, { label: BAKGRUND }, FAST], ['backgrounds', utan, { source: 'Raderad källa' }, FAST], ['backgrounds', utan, { licence: 'Raderad licens' }, SLUTLIG],
      ['table_designs', bord, { label: 'Nytt namn' }, FAST], ['table_designs', bord, { label: BAKGRUND }, FAST],
      ['table_designs', bord, { label: BORD, felt: '#000000' }, FAST], ['table_designs', bord, { label: `${A.namn}s bord` }, FAST],
    ];
    for (const [tabell, id, varden, regel] of forsok) await assert.rejects(andra(tabell, id, varden), regel, `${lage}: ${tabell} ${JSON.stringify(varden)}`);
    for (const tabell of ['backgrounds', 'table_designs']) await assert.rejects(pool.query(`DELETE FROM studio.${tabell}`), FAST, `${lage}: DELETE ${tabell}`);
    assert.deepEqual(skillnad(fore, await bild(pool)), {}, lage);
  };

  // Ingen raderas: inte heller tvätten går igenom.
  await nekade('före raderingen');
  await assert.rejects(andra('backgrounds', bakgrund, tvattad), FAST);
  await assert.rejects(andra('backgrounds', bakgrund, { licence: tvattad.licence }), SLUTLIG);
  await assert.rejects(andra('table_designs', bord, { label: BORD }), FAST);
  // Studion får fylla i en licens, och får spärrens nej när licensen redan finns. Rättigheten räcker alltså till spärrens frågor.
  await assert.rejects(som('studio').query('UPDATE studio.backgrounds SET licence = $2 WHERE id = $1', [bakgrund, tvattad.licence]), SLUTLIG);

  await borjaRadera(pool, A);
  await nekade('medan personen raderas');
  // Precis tvätten går igenom, en kolumn för sig där bara den bär namnet kvar. Raderingen gör den annars själv.
  await andra('table_designs', bord, { label: BORD });
  await taBortFilerna(pool, A);
  assert.equal((await radera(som('dealerworker'), A)).done, true);
  assert.deepEqual(await texterna(pool, 'backgrounds', bakgrund), tvattad);
  assert.deepEqual(await texterna(pool, 'table_designs', bord), { label: BORD });

  // Efteråt är det tvättade lika fast som allt annat, och grannens rader går fortfarande inte att tvätta.
  const efter = await bild(pool);
  for (const varden of [texter, { label: 'Nytt namn' }, { source: 'Foto: någon annan' }, { label: BAKGRUND, source: 'Raderad källa' }]) {
    await assert.rejects(andra('backgrounds', bakgrund, varden), FAST, JSON.stringify(varden));
  }
  for (const licence of [texter.licence, 'Raderad licens', null]) await assert.rejects(andra('backgrounds', bakgrund, { licence }), SLUTLIG, String(licence));
  await assert.rejects(andra('backgrounds', grannens, { label: BAKGRUND, source: 'Foto:', licence: 'Ja från' }), FAST);
  for (const label of [`${A.namn}s bord`, 'Nytt namn', BORD]) await assert.rejects(andra('table_designs', bord, { label }), FAST, label);
  assert.deepEqual(skillnad(efter, await bild(pool)), {});
});

test('raden utan namnen: varje text för sig, och en rad utan något av namnen är orörd', async (t) => {
  const { pool } = await medBiblioteket(t);
  const monster = async (p: Person): Promise<string[]> =>
    (await pool.query<{ namn: string[] }>('SELECT studio.person_name_patterns($1) AS namn', [p.person])).rows[0]!.namn.toSorted();
  assert.deepEqual(await monster(A), ['\\mperson\\W+a\\W+films?\\M', '\\mperson\\W+as?\\M']);
  const namn = await monster(A);
  const utan = async (rad: Rad, monstren: readonly string[] = namn): Promise<unknown> =>
    (await pool.query('SELECT studio.library_row_without($1::jsonb, $2::text[], $3) AS rad', [JSON.stringify(rad), monstren, 'Neutralt'])).rows[0]!['rad'];

  const orord = { id: A.id(901), label: 'Salongen', source: 'Person Anna', licence: null, blur: 0.5 };
  assert.deepEqual(await utan(orord), orord);
  assert.deepEqual(await utan({ ...orord, label: 'person  a' }), { ...orord, label: 'Neutralt' });
  assert.deepEqual(await utan({ ...orord, source: 'Av Person A.\nOch av PERSON A film' }), { ...orord, source: 'Av . Och av' });
  assert.deepEqual(await utan({ ...orord, licence: 'person a' }), { ...orord, licence: 'Raderad licens' });
  // Ett bord har varken källa eller licens, och får inga sådana fält.
  assert.deepEqual(await utan({ id: A.id(911), label: 'Person As bord', felt: '#0f5540' }), { id: A.id(911), label: 'Neutralt', felt: '#0f5540' });
  // Utan namn att söka, som för en person vars namn är ett enda tecken, är varje rad orörd.
  const medNamn = { label: A.namn, source: A.namn, licence: A.namn };
  assert.deepEqual(await utan(medNamn, []), medNamn);
  // Går namnet inte att få bort, för att det som blir kvar bildar det igen, skrivs det neutrala ordet.
  assert.deepEqual(await utan({ label: 'x', source: 'Person Person A A' }), { label: 'x', source: 'Raderad källa' });
});

test('filen går in där 073 är körd, mitt i en radering, utan att ändra en rad, och raderingen tvättar sedan biblioteket', async (t) => {
  const { pool, som } = await nyPglite(t, { tom: true });
  const migrator = som('migrator');
  const filer = await lasSchemafiler();
  const kor = async (dessa: readonly Schemafil[]) => installera(migrator, { mal: (await planera(migrator)).mal, bekrafta: true, commit: '0'.repeat(40), filer: dessa });
  // Filerna sparas var för sig. Rättigheterna i dag nämner funktionerna som 074 skapar, så de läggs först i nästa körning. En fil
  // med högre nummer får vara med: då är 074 ändå den enda som är ny sedan.
  await assert.rejects(kor(filer.filter(({ version }) => version !== 74)), /Rättigheterna/);
  await laggInFixtur(pool);
  await laggInPersoner(pool);
  const texter = { label: `Hos ${A.namn}`, source: `Foto: ${A.namn}`, licence: `Ja från ${A.namn}` };
  await egenBakgrund(pool, A.id(901), texter);
  await egetBord(pool, A.id(911), `${A.namn}s bord`);
  await borjaRadera(pool, A);
  // Rollerna har inga rättigheter än, så ägaren frågar.
  assert.equal((await radera(pool, A)).done, false);
  // Före filen är varje ändring av texterna nekad, också den som raderingen behöver.
  await assert.rejects(pool.query("UPDATE studio.backgrounds SET label = 'Raderad bakgrund' WHERE id = $1", [A.id(901)]), FAST);
  await assert.rejects(pool.query("UPDATE studio.table_designs SET label = 'Raderat bord' WHERE id = $1", [A.id(911)]), FAST);

  const raderingen = async (): Promise<Rad[]> => (await pool.query(
    `SELECT proowner::regrole::text AS agare, proacl::text AS ratt, prosecdef AS definer, proconfig::text AS installningar
     FROM pg_proc WHERE oid = 'studio.erase_person(uuid, uuid)'::regprocedure`)).rows;
  const [fore, innan] = [await bild(pool), await raderingen()];
  assert.equal((await kor(filer)).klar, true);
  assert.deepEqual(skillnad(fore, await bild(pool)), { 'ops.schema_migrations 74': 'ny' });
  // Raderingen har samma ägare och kör med ägarens rätt som förut. Rättigheterna läggs om av samma körning.
  assert.deepEqual((await raderingen()).map(({ agare, definer, installningar }) => [agare, definer, installningar]),
    innan.map(({ agare, definer, installningar }) => [agare, definer, installningar]));
  assert.deepEqual(innan.map(({ agare, definer }) => [agare, definer]), [['migrator', true]]);
  // Spärrarna mot tömning är kvar, och varje tabell har en enda spärr med namnet.
  const sparrar = (await pool.query<{ rad: string }>(
    `SELECT tgrelid::regclass || ' ' || tgname || ' ' || tgfoid::regproc AS rad FROM pg_trigger
     WHERE tgrelid IN ('studio.backgrounds'::regclass, 'studio.table_designs'::regclass) AND NOT tgisinternal
       AND tgname IN ('append_only', 'append_only_truncate', 'background_licence_is_final')`)).rows.map(({ rad }) => rad).toSorted();
  assert.deepEqual(sparrar, [
    'studio.backgrounds append_only studio.library_row_is_fixed', 'studio.backgrounds append_only_truncate ops.append_only',
    'studio.backgrounds background_licence_is_final studio.background_licence_is_final',
    'studio.table_designs append_only studio.library_row_is_fixed', 'studio.table_designs append_only_truncate ops.append_only',
  ]);

  await taBortFilerna(pool, A);
  assert.equal((await radera(som('dealerworker'), A)).done, true);
  assert.deepEqual(await texterna(pool, 'backgrounds', A.id(901)), { label: BAKGRUND, source: 'Foto:', licence: 'Ja från' });
  assert.deepEqual(await texterna(pool, 'table_designs', A.id(911)), { label: BORD });
});

test('bara studion får köra de två funktionerna som spärrarna frågar, och ingen annan roll ändrar en rad', async (t) => {
  const { pool, som } = await medBiblioteket(t);
  await egenBakgrund(pool, A.id(901), { label: `Hos ${A.namn}`, source: 'källa-1', licence: null });
  await egetBord(pool, A.id(911), `${A.namn}s bord`);
  await borjaRadera(pool, A);
  const NEKAD = { code: '42501' };
  const fragor = ['SELECT studio.person_name_patterns($1)', "SELECT studio.library_row_without('{}', studio.person_name_patterns($1), 'x')"];
  for (const roll of ['webb', 'dealerworker', 'spelserver', 'lasning'] as const) {
    for (const sql of fragor) await assert.rejects(som(roll).query(sql, [A.person]), NEKAD, `${roll}: ${sql}`);
  }
  for (const sql of fragor) await som('studio').query(sql, [A.person]);
  // Tvätten är raderingens. Rollerna saknar rätten till namnet, också medan personen raderas.
  for (const roll of ['webb', 'dealerworker', 'spelserver', 'lasning', 'studio'] as const) {
    await assert.rejects(som(roll).query("UPDATE studio.backgrounds SET label = 'Raderad bakgrund' WHERE id = $1", [A.id(901)]), NEKAD, roll);
    await assert.rejects(som(roll).query("UPDATE studio.table_designs SET label = 'Raderat bord' WHERE id = $1", [A.id(911)]), NEKAD, roll);
  }
});
