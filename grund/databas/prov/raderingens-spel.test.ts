// schema/068-raderingens-spel.sql: filen i en databas som redan används, vyn över spelen som raderingen byter, och spärren mot
// ett jobb som köas sent. PGlite. Hela bytet prövas i radera-person.test.ts, och två anslutningar i radera-person-samtidigt.test.ts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { installera, lasSchemafiler, planera } from '@scout/grund-databas/installera';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Fragare, Rad, Schemafil } from '../typer.ts';
import { jobb, nekas } from './hjalp-bestallning.ts';
import { laggIn, scenversion } from './hjalp-film.ts';
import { laggInKlippval } from './hjalp-klippval.ts';
import { A, B, bild, borjaRadera, laggInPersoner, nyttSpel, type Person, radera, skillnad, spelhandelse, taBortFilerna } from './hjalp-person.ts';

const { a: bolagA, b: bolagB, scout } = ID.bolag;
const las = async (fragare: Fragare, sql: string, varden?: readonly unknown[]): Promise<Rad[]> => (await fragare.query(sql, varden)).rows;
/** Spelen i vyn, med om de visar personen nu. */
const ivyn = async (fragare: Fragare, p: Person): Promise<Record<string, unknown>> => Object.fromEntries(
  (await las(fragare, 'SELECT game_id, shown_now FROM studio.person_games WHERE person_id = $1', [p.person])).map((rad) => [rad['game_id'], rad['shown_now']]));

test('filen går in sist i en databas som används: den ändrar ingen rad, och raderingen byter spelen och tömmer texterna', async (t) => {
  const { pool, som } = await nyPglite(t, { tom: true });
  const migrator = som('migrator');
  const filer = await lasSchemafiler();
  const kor = async (dessa: readonly Schemafil[]) => installera(migrator, { mal: (await planera(migrator)).mal, bekrafta: true, commit: '0'.repeat(40), filer: dessa });
  // Databasen har 067. 071 och 074 ersätter samma funktion och hålls också ute, annars körs 068 sist och provet prövar den gamla.
  // Rättigheterna i dag nämner vyn som 068 skapar, så de läggs först i nästa körning.
  await assert.rejects(kor(filer.filter(({ version }) => ![68, 71, 74].includes(version))), /Rättigheterna/);
  await laggInFixtur(pool);
  await laggInPersoner(pool);
  for (const p of [A, B]) await laggInKlippval(pool, p);
  // Raderingen har redan börjat, med ett jobb som bär den gamla listan.
  await borjaRadera(pool, A, { payload: JSON.stringify({ spel: [A.spel.bolagA] }) });
  const fore = await bild(pool);
  assert.equal((await kor(filer)).klar, true);
  assert.deepEqual(skillnad(fore, await bild(pool)), { 'ops.schema_migrations 68': 'ny', 'ops.schema_migrations 71': 'ny', 'ops.schema_migrations 74': 'ny' });

  await taBortFilerna(pool, A);
  const utlovade = await ivyn(som('studio'), A);
  const innan = await bild(pool);
  assert.equal((await radera(som('dealerworker'), A)).done, true);
  const efter = await bild(pool);
  const skiljer = skillnad(innan, efter);
  const spelen = Object.entries(skiljer).filter(([rad]) => rad.startsWith('publish.games '));
  // Vyn nämner precis de spel som sedan bytte namn, och shown_now precis dem som pausades.
  assert.deepEqual(spelen.filter(([, falt]) => falt.includes('name')).map(([rad]) => rad.slice('publish.games '.length)).sort(), Object.keys(utlovade).sort());
  assert.deepEqual(spelen.filter(([, falt]) => falt.includes('paused_by')).map(([rad]) => rad.slice('publish.games '.length)).sort(),
    Object.keys(utlovade).filter((id) => utlovade[id]).sort());
  assert.deepEqual(Object.keys(utlovade).sort(), Object.values(A.spel).sort());
  // Texterna som 064 tömmer, genom sin egen utlösare.
  const texterna = [`studio.clip_cards ${A.id(401)}`, `studio.clip_choices ${A.id(402)}`, `studio.clip_choices ${A.id(403)}`,
    `studio.motion_schedule_items ${A.dealer} 1 1`, `studio.film_dealer_clips ${A.filmdealer} 1 1`];
  for (const rad of texterna) {
    const { description, mood, suffix } = efter.get(rad)!;
    assert.deepEqual([description, mood, suffix ?? null], [null, null, null], rad);
  }
  assert.deepEqual(Object.keys(skiljer).filter((rad) => /^studio\.(clip_|motion_schedule_items|film_dealer_clips)/.test(rad)).sort(), [...texterna].sort());
});

test('vyn har en rad per person och spel, med bolaget, och säger om spelet visar personen nu', async (t) => {
  const { pool, som } = await nyPglite(t);
  await laggInFixtur(pool);
  await laggInPersoner(pool);
  // Person A, grannen och sedan person A igen. Och ett spel som har gått över till grannen.
  await nyttSpel(pool, A.id(901), bolagA, 'Fram och tillbaka', [A.scen.docka, B.scen.film, A.scen.stillbild]);
  await nyttSpel(pool, A.id(902), bolagB, 'Till grannen', [A.scen.film, B.scen.docka]);
  // En scen som har bytt till grannens dealer. Spelet har aldrig visat person A, men kan ha fått scenens namn.
  const bytt = A.id(904);
  await laggIn(pool, 'studio.scenes', { id: bytt, label: A.namn, created_by: ID.konton.scout });
  for (const [nr, p] of [A, B].entries()) {
    await scenversion(pool, nr + 1, { scene_id: bytt, dealer_id: p.dealer, schedule_id: p.schema, still_asset_id: p.fil.stillbild });
  }
  await nyttSpel(pool, A.id(903), bolagA, 'I samma scen', [[bytt, 2]]);
  // En scen som bara har visat grannen, med personens dealer i utkastet. Spelet byts när det bär ett ord ur namnet.
  await pool.query("UPDATE studio.persons SET label = 'Åvia Provsson' WHERE id = $1", [A.person]);
  const paVag = A.id(905);
  await laggIn(pool, 'studio.scenes', { id: paVag, label: 'Kväll', draft: JSON.stringify({ dealerId: A.filmdealer }), created_by: ID.konton.scout });
  await scenversion(pool, 1, { scene_id: paVag, dealer_id: B.dealer, schedule_id: B.schema, still_asset_id: B.fil.stillbild });
  const ettBord = async (nr: number, namn: string, adress: string, iJournalen: string): Promise<void> => {
    await nyttSpel(pool, A.id(nr), bolagA, `Neutralt ${nr}`, [paVag]);
    await pool.query('UPDATE publish.games SET name = $2 WHERE id = $1', [A.id(nr), namn]);
    await pool.query("UPDATE publish.game_addresses SET address = $2 WHERE game_id = $1 AND state = 'previous'", [A.id(nr), adress]);
    await spelhandelse(pool, bolagA, A.id(nr), 'game.renamed', { namn: { fran: iJournalen, till: namn } });
  };
  await ettBord(911, 'Åvias bord', 'kvall-1', 'Kväll 1');
  await ettBord(912, 'Kväll 2', 'hos-avia', 'Kväll 2');
  await ettBord(913, 'Kväll 3', 'kvall-3', 'Kväll med åvia');
  await ettBord(914, 'Kväll 4', 'kvall-4', 'Naviabordet');
  const baraNamnet = { [A.id(911)]: false, [A.id(912)]: false, [A.id(913)]: false };
  const studio = som('studio');
  const nu = (p: Person): Record<string, boolean> => ({
    [p.spel.scout]: true, [p.spel.film]: true, [p.spel.stillbild]: true, [p.spel.utkast]: true, [p.spel.harVisat]: false, [p.spel.borttaget]: false,
    [p.spel.bolagA]: true, [p.spel.bolagB]: true,
  });
  assert.deepEqual(await ivyn(studio, A), { ...nu(A), [A.id(901)]: true, [A.id(902)]: false, [A.id(903)]: false, ...baraNamnet });
  assert.deepEqual(await ivyn(studio, B), { ...nu(B), [A.id(901)]: false, [A.id(902)]: true, [A.id(903)]: true,
    ...Object.fromEntries([911, 912, 913, 914].map((nr) => [A.id(nr), true])) });
  const raderna = await las(studio, `SELECT operator_id, is_house, name, operator_name = (SELECT o.name FROM identity.operators o WHERE o.id = operator_id) AS ratt
    FROM studio.person_games WHERE person_id = $1 AND game_id = ANY ($2::uuid[]) ORDER BY is_house, name`, [A.person, [A.spel.scout, A.spel.bolagA, A.id(902)]]);
  assert.deepEqual(raderna, [
    { operator_id: bolagA, is_house: false, name: 'Bord med Person A', ratt: true },
    { operator_id: bolagB, is_house: false, name: 'Till grannen', ratt: true },
    { operator_id: scout, is_house: true, name: 'Person A', ratt: true },
  ]);
  assert.equal((await las(studio, 'SELECT FROM studio.person_games WHERE person_id = $1', [A.person])).length, 14);
});

test('ett jobb med personen eller en av dess dealrar i målet nekas medan personen raderas och efteråt', async (t) => {
  const { pool, som } = await nyPglite(t);
  await laggInFixtur(pool);
  await laggInPersoner(pool);
  const studio = som('studio');
  const INTE_AKTIV = nekas('only_active_person');
  const koa = async (target_key: string | null, kind = 'baka-rorelser'): Promise<void> => {
    await jobb(studio, 0, { id: A.id(901), kind, target_key });
    await pool.query('DELETE FROM studio.jobs WHERE id = $1', [A.id(901)]);
  };
  const PERSONENS = [
    `dealer/${A.dealer}/3`, `dealer:${A.filmdealer}:3`, `person/${A.person}`, `dealer/${A.dealer.toUpperCase()}/3`, A.dealer,
    `dealer/${B.dealer}/${A.dealer}`,
  ];
  const ANDRAS = [`dealer/${B.dealer}/3`, `person/${B.person}`, `dealer/${A.id(999)}/3`, `scen/${A.scen.docka}`, 'mal-1', 'dealer/3', null];
  for (const mal of [...PERSONENS, ...ANDRAS]) await koa(mal);

  const provaNekat = async (lage: string): Promise<void> => {
    assert.deepEqual(await las(pool, 'SELECT status FROM studio.persons WHERE id = $1', [A.person]), [{ status: lage }]);
    for (const mal of PERSONENS) {
      await assert.rejects(koa(mal), INTE_AKTIV, `${lage}: ${mal}`);
      // Raderingen själv, och det som reder ut ett oklart köp. Utan det blir raderingen aldrig klar.
      for (const kind of ['radera-person', 'red-ut-kop']) await koa(mal, kind);
    }
    for (const mal of ANDRAS) await koa(mal);
  };
  await borjaRadera(pool, A);
  await provaNekat('erasing');
  await taBortFilerna(pool, A);
  assert.equal((await radera(som('dealerworker'), A)).done, true);
  await provaNekat('erased');

  // En ögonblicksbild ser inte det som sparades under väntan. Utan ett id i målet finns inget att vänta på.
  const klient = await studio.connect();
  try {
    for (const [mal, nekat] of [[`dealer/${B.dealer}/3`, true], ['mal-1', false]] as const) {
      await klient.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
      const raden = jobb(klient, 0, { id: A.id(901), target_key: mal });
      if (nekat) await assert.rejects(raden, nekas('scene_lock_read_committed'));
      else await raden;
      await klient.query('ROLLBACK');
    }
  } finally {
    klient.release();
  }
});
