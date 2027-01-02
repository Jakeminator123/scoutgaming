// studio.erase_person med flera anslutningar: två arbetare, ett avbrott, Lägg ut och ett nytt bolag. Riktig PostgreSQL.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { Fragare, Klient } from '@scout/grund-databas';
import { nyProvdatabas, type Provdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { jobb } from './hjalp-bestallning.ts';
import { kopiera, laggIn } from './hjalp-film.ts';
import { nyttKort, rorelseval, TOMMA_TEXTER } from './hjalp-klippval.ts';
import { medOppna, utfall, vantarPa, vantarPaRad, vantarPaTabell } from './hjalp-las.ts';
import {
  A, B, bild, borjaRadera, laggInPersoner, nyFil, nyttSpel, type Person, type Raderingsrad, radera, skillnad, taBortFilerna,
} from './hjalp-person.ts';

const { a: bolagA, b: bolagB, avstangt: nyttBolag, scout } = ID.bolag;
const KLASS = { bolag: 1, fil: 9, person: 10, dealer: 11 };
const KLAR: Raderingsrad = { done: true, files_left: 0, permits_left: 0, purchases_left: 0, jobs_left: 0, workdirs_left: 0 };

/** Allt är borta utom raderna, så nästa anrop är det som tömmer. merOmA lägger till rader innan raderingen börjar. */
async function redoAttTomma(t: TestContext, merOmA?: (admin: Fragare) => Promise<void>): Promise<Provdatabas> {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  await laggInPersoner(db.admin);
  await merOmA?.(db.admin);
  await borjaRadera(db.admin, A);
  await taBortFilerna(db.admin, A);
  return db;
}
const las = (klient: Fragare, klass: number, id: string, sort = ''): Promise<unknown> =>
  klient.query(`SELECT pg_advisory_xact_lock${sort}($1, hashtext($2))`, [klass, id]);
/** Rader om att personen är raderad. */
const handelser = async (admin: Fragare): Promise<number> =>
  (await admin.query("SELECT FROM identity.journal WHERE action = 'person.erased'")).rows.length;
const spelet = async (admin: Fragare, id: string): Promise<string> => {
  const { rows } = await admin.query<{ rad: string }>("SELECT concat_ws(' ', status, paused_by) AS rad FROM publish.games WHERE id = $1", [id]);
  return rows[0]!.rad;
};

test('två arbetare som anropar samtidigt ger en tömning och en rad i journalen', async (t) => {
  const db = await redoAttTomma(t);
  const arbetare = db.som('dealerworker');
  await medOppna([arbetare, arbetare], async (forsta, andra) => {
    assert.deepEqual(await radera(forsta!, A), KLAR);
    const vantande = radera(andra!, A);
    await vantarPa(db.admin, KLASS.bolag);
    await forsta!.query('COMMIT');
    const efterForsta = await bild(db.admin);
    assert.deepEqual(await vantande, KLAR);
    await andra!.query('COMMIT');
    assert.deepEqual(skillnad(efterForsta, await bild(db.admin)), {}, 'Den andra ändrade inget.');
  });
  assert.equal(await handelser(db.admin), 1);
});

test('bryts anslutningen medan funktionen väntar är inget ändrat, och nästa anrop blir klart', async (t) => {
  const db = await redoAttTomma(t);
  const arbetare = db.som('dealerworker');
  const fore = await bild(db.admin);
  // Scenen töms sent, efter att spelen är pausade och har fått sina nya namn.
  await medOppna([db.admin], async (haller) => {
    await haller!.query('SELECT FROM studio.scenes WHERE id = $1 FOR UPDATE', [A.scen.docka]);
    const klient = await arbetare.connect();
    try {
      const { rows: [min] } = await klient.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
      const avbruten = utfall(radera(klient, A));
      await vantarPaRad(db.admin);
      await db.admin.query('SELECT pg_terminate_backend($1)', [min!.pid]);
      assert.notEqual(await avbruten, 'sparad');
    } finally {
      klient.release(true);
    }
  });
  assert.deepEqual(skillnad(fore, await bild(db.admin)), {});
  assert.deepEqual(await radera(arbetare, A), KLAR);
  assert.equal(await handelser(db.admin), 1);
});

test('funktionen väntar på den som håller bolagets, personens eller dealerns lås, som Lägg ut', async (t) => {
  const db = await redoAttTomma(t);
  const lasen = [
    [KLASS.bolag, scout], [KLASS.bolag, bolagA], [KLASS.bolag, bolagB], [KLASS.person, A.person], [KLASS.dealer, A.dealer], [KLASS.dealer, A.filmdealer],
  ] as const;
  const ledigt = async (fragare: Fragare, klass: number, id: string): Promise<boolean> =>
    (await fragare.query<{ fick: boolean }>('SELECT pg_try_advisory_xact_lock_shared($1, hashtext($2)) AS fick', [klass, id])).rows[0]!.fick;
  for (const [plats, [klass, id]] of lasen.entries()) {
    await medOppna([db.admin, db.som('dealerworker', { max: 1 })], async (laggUt, arbetare) => {
      await las(laggUt!, klass, id, '_shared');
      const vantande = radera(arbetare!, A);
      await vantarPa(db.admin, klass);
      // Låsen tas i listans ordning: de före är tagna och de efter är fria.
      for (const [nr, [k, i]] of lasen.entries()) if (nr !== plats) assert.equal(await ledigt(db.admin, k, i), nr > plats, `${nr} vid ${plats}`);
      await laggUt!.query('COMMIT');
      assert.deepEqual(await vantande, KLAR);
      await arbetare!.query('ROLLBACK');
    });
  }
  // Åt andra hållet: när funktionen har låsen får ingen annan dem. Grannen och ett bolag utan personens spel går fria.
  await medOppna([db.som('dealerworker', { max: 1 }), db.admin], async (arbetare, laggUt) => {
    assert.deepEqual(await radera(arbetare!, A), KLAR);
    for (const [klass, id] of lasen) assert.equal(await ledigt(laggUt!, klass, id), false, `klass ${klass}: ${id}`);
    for (const [klass, id] of [[KLASS.bolag, nyttBolag], [KLASS.person, B.person], [KLASS.dealer, B.dealer], [KLASS.dealer, B.filmdealer]] as const) {
      assert.equal(await ledigt(laggUt!, klass, id), true, `klass ${klass}: ${id}`);
    }
  });
});

test('ett spel som lades ut medan funktionen väntade på bolagets lås pausas också', async (t) => {
  const db = await redoAttTomma(t);
  await medOppna([db.admin], async (laggUt) => {
    await las(laggUt!, KLASS.bolag, scout);
    const vantande = radera(db.som('dealerworker'), A);
    await vantarPa(db.admin, KLASS.bolag);
    await nyttSpel(laggUt!, A.id(901), scout, `${A.namn} sent`, [A.scen.film]);
    await laggUt!.query('COMMIT');
    assert.deepEqual(await vantande, KLAR);
  });
  assert.equal(await spelet(db.admin, A.id(901)), 'paused erasure');
  const { rows } = await db.admin.query('SELECT FROM publish.games WHERE name ILIKE $1 AND operator_id = $2', [`%${A.namn}%`, scout]);
  assert.equal(rows.length, 0, 'Det sena spelet fick också ett nytt namn.');
});

test('ett bolag som lägger ut sitt första spel på en stillbild av personen väntas in, och spelet pausas och byter namn', async (t) => {
  // Bolaget har scenen men inget spel. En stillbild har ingen dealer, så den som lägger ut håller bara bolagets lås.
  const db = await redoAttTomma(t, (admin) =>
    laggIn(admin, 'publish.operator_scenes', { operator_id: nyttBolag, scene_id: A.scen.stillbild, granted_by: ID.konton.scout }));
  await medOppna([db.admin], async (laggUt) => {
    await las(laggUt!, KLASS.bolag, nyttBolag);
    await nyttSpel(laggUt!, A.id(901), nyttBolag, `Nytt med ${A.namn}`, [A.scen.stillbild]);
    const vantande = radera(db.som('dealerworker'), A);
    await vantarPa(db.admin, KLASS.bolag);
    await laggUt!.query('COMMIT');
    assert.deepEqual(await vantande, KLAR);
  });
  assert.equal(await spelet(db.admin, A.id(901)), 'paused erasure');
  const { rows: [spel] } = await db.admin.query<{ name: string }>('SELECT name FROM publish.games WHERE id = $1', [A.id(901)]);
  assert.match(spel!.name, /^Spel [0-9a-f]{6}$/);
});

test('ett namn som sparas medan raderingen pågår kommer inte tillbaka, vem som än hinner först', async (t) => {
  const db = await redoAttTomma(t);
  const [studio, arbetare] = [db.som('studio'), db.som('dealerworker')];
  await db.admin.query('UPDATE studio.motion_versions SET remarks = NULL WHERE motion_id = $1', [A.rorelse]);
  const anmark = (fragare: Fragare): Promise<unknown> => fragare.query('UPDATE studio.motion_versions SET remarks = $1 WHERE motion_id = $2', [A.namn, A.rorelse]);
  const dop = (fragare: Fragare): Promise<unknown> => fragare.query('UPDATE studio.dealers SET label = $1 WHERE id = $2', [A.namn, A.dealer]);
  // Studion först: raden är tom i databasen när tömningen läser den, men någon skriver i den just då.
  await medOppna([studio, arbetare], async (flik, tomning) => {
    await anmark(flik!);
    const vantande = radera(tomning!, A);
    await vantarPaRad(db.admin);
    await flik!.query('COMMIT');
    assert.deepEqual(await vantande, KLAR);
    // Tömningen först: ändringen väntar på raden och ser sedan att personen är raderad.
    const sen = utfall(dop(studio));
    await vantarPaRad(db.admin);
    await tomning!.query('COMMIT');
    assert.deepEqual(await sen, { code: '23514', constraint: 'erased_is_final' });
  });
  const { rows } = await db.admin.query(`SELECT d.label, v.remarks FROM studio.dealers d JOIN studio.motions m ON m.dealer_id = d.id
    JOIN studio.motion_versions v ON v.motion_id = m.id WHERE d.id = $1`, [A.dealer]);
  assert.deepEqual(rows, [{ label: 'Raderad dealer', remarks: null }]);
});

test('en rad i biblioteket som sparas medan raderingen pågår bär inte namnet efteråt, vem som än hinner först', async (t) => {
  const [eget, framraknat, senare, bakgrund] = [911, 912, 913, 901].map((nr) => A.id(nr));
  // Ett eget bord med personens namn, och en egen bakgrund som saknar licens. Båda sparades innan personen fanns.
  const db = await redoAttTomma(t, async (admin) => {
    await kopiera(admin, 'studio.table_designs', "r.label = 'Bord 1'", { id: eget, label: `${A.namn}s bord`, created_by: ID.konton.scout });
    await kopiera(admin, 'studio.backgrounds', "r.label = 'Bakgrund 1'", { id: bakgrund, label: 'Salongen', source: 'källa-1', licence: null, created_by: ID.konton.scout });
  });
  const [studio, arbetare] = [db.som('studio'), db.som('dealerworker')];
  // Som Lägg ut räknar fram bordets rad: samma bord på ett annat id, utan created_by.
  const raknaFram = (fragare: Fragare, id: string): Promise<unknown> => kopiera(fragare, 'studio.table_designs', `r.id = '${eget}'`, { id, created_by: null });
  const fyllI = (fragare: Fragare): Promise<unknown> => fragare.query('UPDATE studio.backgrounds SET licence = $1 WHERE id = $2 AND licence IS NULL', [`Ja från ${A.namn}`, bakgrund]);
  await medOppna([studio, studio, arbetare], async (laggUt, licensen, tomning) => {
    // Studion först: raderna syns inte för raderingen när den börjar, så den väntar på var och en som skriver.
    await raknaFram(laggUt!, framraknat!);
    await fyllI(licensen!);
    const vantande = radera(tomning!, A);
    for (const flik of [laggUt!, licensen!]) {
      await vantarPaTabell(db.admin);
      await flik.query('COMMIT');
    }
    assert.deepEqual(await vantande, KLAR);
    // Raderingen först: den som skriver i biblioteket väntar tills den är sparad, och läser sedan det tvättade.
    const sen = utfall(raknaFram(studio, senare!));
    await vantarPaTabell(db.admin);
    await tomning!.query('COMMIT');
    assert.equal(await sen, 'sparad');
  });
  const { rows } = await db.admin.query(
    `SELECT label AS text FROM studio.table_designs WHERE id = ANY ($1::uuid[]) UNION ALL SELECT licence FROM studio.backgrounds WHERE id = $2 ORDER BY 1`,
    [[eget, framraknat, senare], bakgrund]);
  assert.deepEqual(rows.map(({ text }) => text), ['Ja från', 'Raderat bord', 'Raderat bord', 'Raderat bord']);
});

test('den som har skrivit ett bord och sedan skriver en bakgrund, som Lägg ut, och raderingen väntar aldrig på varandra', async (t) => {
  const [bord, bakgrund] = [921, 922].map((nr) => A.id(nr));
  const db = await redoAttTomma(t);
  const [studio, arbetare] = [db.som('studio'), db.som('dealerworker')];
  await medOppna([studio, arbetare], async (laggUt, tomning) => {
    // En flik som inte rör personens scener delar inget rådgivande lås med raderingen. Bara ordningen på tabellerna håller isär dem.
    await kopiera(laggUt!, 'studio.table_designs', "r.label = 'Bord 1'", { id: bord, label: `${A.namn}s bord`, created_by: ID.konton.scout });
    const vantande = radera(tomning!, A);
    await vantarPaTabell(db.admin);
    // Raderingen väntar på borden och håller inte bakgrunderna, så fliken skriver sin bakgrund och sparar. Ingen av dem avbryts (40P01).
    const [svar] = await Promise.all([vantande, (async () => {
      await kopiera(laggUt!, 'studio.backgrounds', "r.label = 'Bakgrund 1'", { id: bakgrund, label: `Hos ${A.namn}`, created_by: ID.konton.scout });
      await laggUt!.query('COMMIT');
    })()]);
    assert.deepEqual(svar, KLAR);
    await tomning!.query('COMMIT');
  });
  // Båda raderna väntades in och är tvättade.
  const { rows } = await db.admin.query(
    'SELECT label FROM studio.table_designs WHERE id = $1 UNION ALL SELECT label FROM studio.backgrounds WHERE id = $2 ORDER BY 1', [bord, bakgrund]);
  assert.deepEqual(rows.map(({ label }) => label), ['Raderad bakgrund', 'Raderat bord']);
});

test('två personer som raderas samtidigt tvättar biblioteket efter varandra, och ingen av dem avbryts', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  await laggInPersoner(db.admin);
  // Två personer utan scener delar inget bolag, så bara bibliotekets tabeller håller isär dem.
  const ny = (nr: number, namn: string): Person => ({ ...A, namn, person: A.id(nr), jobb: { ...A.jobb, radera: A.id(nr + 1) } });
  const [forsta, andra] = [ny(940, 'Provia Provberg'), ny(942, 'Provia Provek')];
  for (const [nr, p] of [forsta, andra].entries()) {
    await laggIn(db.admin, 'studio.persons', { id: p.person, slug: `q7-94${nr}`, label: p.namn, created_by: ID.konton.scout });
    await kopiera(db.admin, 'studio.backgrounds', "r.label = 'Bakgrund 1'", {
      id: A.id(950 + nr), label: `Hos ${p.namn}`, source: 'Foto: Provia Provberg och Provia Provek', licence: null, created_by: ID.konton.scout,
    });
    await borjaRadera(db.admin, p);
  }
  const arbetare = db.som('dealerworker');
  await medOppna([arbetare, arbetare], async (en, tva) => {
    assert.deepEqual(await radera(en!, forsta), KLAR);
    const vantande = radera(tva!, andra);
    await vantarPaTabell(db.admin);
    await en!.query('COMMIT');
    assert.deepEqual(await vantande, KLAR);
    await tva!.query('COMMIT');
  });
  const { rows } = await db.admin.query('SELECT label, source FROM studio.backgrounds WHERE id = ANY ($1::uuid[]) ORDER BY id', [[A.id(950), A.id(951)]]);
  assert.deepEqual(rows, [{ label: 'Raderad bakgrund', source: 'Foto: och' }, { label: 'Raderad bakgrund', source: 'Foto: och' }]);
  assert.equal(await handelser(db.admin), 2);
});

test('en beskrivning på ett klippkort och ett klippval som sparas medan tömningen väntar finns inte kvar efteråt', async (t) => {
  const db = await redoAttTomma(t, async (admin) => {
    await nyttKort(admin, A, 401, { description: null, mood: null });
    await rorelseval(admin, A, 402, TOMMA_TEXTER);
  });
  const [studio, arbetare] = [db.som('studio'), db.som('dealerworker')];
  const beskriv = (fragare: Fragare, tabell: string, id: string): Promise<unknown> =>
    fragare.query(`UPDATE studio.${tabell} SET description = $1 WHERE id = $2`, [A.namn, id]);
  // Raderna är tomma i databasen när tömningen läser dem. Den väntar ändå på var och en.
  await medOppna([studio, studio, arbetare], async (kortet, valet, tomning) => {
    await beskriv(kortet!, 'clip_cards', A.id(401));
    await beskriv(valet!, 'clip_choices', A.id(402));
    const vantande = radera(tomning!, A);
    for (const flik of [kortet!, valet!]) {
      await vantarPaRad(db.admin);
      await flik.query('COMMIT');
    }
    assert.deepEqual(await vantande, KLAR);
    await tomning!.query('COMMIT');
  });
  const { rows } = await db.admin.query('SELECT description FROM studio.clip_cards UNION ALL SELECT description FROM studio.clip_choices');
  assert.deepEqual(rows, [{ description: null }, { description: null }]);
});

test('två som knyter samma publika fil till var sin person väntar på varandra, och den andra nekas', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  await laggInPersoner(db.admin);
  const studio = db.som('studio');
  const fil = A.id(901);
  await nyFil(db.admin, fil, 'dockor', null, { store: 'public' });
  const docka = (fragare: Fragare, p: Person): Promise<unknown> =>
    kopiera(fragare, 'studio.dealer_versions', `r.dealer_id = '${p.dealer}' AND r.version = 1`, { version: 2, play_desktop_asset_id: fil });
  await medOppna([studio], async (tx) => {
    await docka(tx!, A);
    const andra = utfall(docka(studio, B));
    await vantarPa(db.admin, KLASS.fil);
    await tx!.query('COMMIT');
    assert.deepEqual(await andra, { code: '23514', constraint: 'file_has_one_person' });
  });
});

test('får ett nytt bolag ett spel med dealern under väntan börjar anropet om', async (t) => {
  const db = await redoAttTomma(t);
  const arbetare = db.som('dealerworker');
  const forsok = async (haller: Klient): Promise<unknown> => {
    // Funktionen har redan läst spelen och låst deras bolag när den stannar vid personen.
    await las(haller, KLASS.person, A.person);
    const vantande = utfall(radera(arbetare, A));
    await vantarPa(db.admin, KLASS.person);
    await nyttSpel(haller, A.id(902), nyttBolag, `Hos C med ${A.namn}`, [A.scen.docka]);
    await haller.query('COMMIT');
    return vantande;
  };
  await medOppna([db.admin], async (haller) => {
    assert.deepEqual(((await forsok(haller!)) as { code: string }).code, '40001');
  });
  assert.equal(await handelser(db.admin), 0);
  assert.equal(await spelet(db.admin, A.spel.scout), 'live', 'Det avbrutna anropet pausade inget.');
  assert.deepEqual(await radera(arbetare, A), KLAR);
  assert.equal(await spelet(db.admin, A.id(902)), 'paused erasure');
});

test('ett jobb med bara dealern i målet: raderingen räknar det, eller så sparas det inte', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  await laggInPersoner(db.admin);
  const [studio, arbetare] = [db.som('studio'), db.som('dealerworker')];
  const INTE_AKTIV = { code: '23514', constraint: 'only_active_person' };
  const koa = (fragare: Fragare, nr: number, dealer: string): Promise<unknown> => jobb(fragare, 0, { id: A.id(nr), target_key: `dealer/${dealer}/${nr}` });
  const borja = (fragare: Fragare, p: Person): Promise<unknown> => fragare.query("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [p.person]);
  const finns = async (nr: number): Promise<number> => (await db.admin.query('SELECT FROM studio.jobs WHERE id = $1', [A.id(nr)])).rows.length;

  // Trycket på Radera först. Jobbet väntar på det, och svaret beror på hur det gick.
  for (const [nr, avslut, svar] of [[901, 'ROLLBACK', 'sparad'], [902, 'COMMIT', INTE_AKTIV]] as const) {
    await medOppna([studio], async (trycket) => {
      await borja(trycket!, B);
      const jobbet = utfall(koa(studio, nr, B.dealer));
      await vantarPa(db.admin, KLASS.person);
      await trycket!.query(avslut);
      assert.deepEqual(await jobbet, svar, avslut);
    });
    assert.equal(await finns(nr), avslut === 'COMMIT' ? 0 : 1);
  }

  // Jobbet först. Trycket väntar på det, och raderingen ser sedan jobbet.
  await medOppna([studio], async (jobbet) => {
    await koa(jobbet!, 903, A.dealer);
    const trycket = utfall(borja(studio, A));
    await vantarPa(db.admin, KLASS.person);
    await jobbet!.query('COMMIT');
    assert.equal(await trycket, 'sparad');
  });
  await borjaRadera(db.admin, A);
  assert.equal((await radera(arbetare, A)).jobs_left, 1);

  // Dealern hade ingen person när jobbet kom. Den får en som raderas medan jobbet väntar.
  const sen = { person: B.id(910), dealer: B.id(911) };
  await laggIn(db.admin, 'studio.persons', { id: sen.person, slug: 'person-910', label: 'Person', created_by: ID.konton.scout });
  await laggIn(db.admin, 'studio.dealers', { id: sen.dealer, slug: 'dealer-911', label: 'Dealer' });
  await medOppna([studio], async (tx) => {
    await tx!.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [sen.person, sen.dealer]);
    await tx!.query("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [sen.person]);
    const jobbet = utfall(koa(studio, 904, sen.dealer));
    await vantarPa(db.admin, KLASS.dealer);
    await tx!.query('COMMIT');
    assert.deepEqual(await jobbet, INTE_AKTIV);
  });
});
