// Personen i schema/062-person.sql: vem som får radera, vad varje roll når, och två anslutningar åt båda hållen. Riktig
// PostgreSQL. Det som nekas står utskrivet här och läses inte ur matrisen: det ska synas om SQL-filen och matrisen ändras ihop.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { Fragare } from '@scout/grund-databas';
import { ROLLER, type Tjansteroll } from '@scout/grund-databas/roller';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Rad } from '../typer.ts';
import { bestallning, nekas } from './hjalp-bestallning.ts';
import { kopiera, laggIn } from './hjalp-film.ts';
import { egetSchema } from './hjalp-klippval.ts';
import { A, B, bild, borjaRadera, laggInPersoner, nyFil, nyttTillstand, radera, skillnad } from './hjalp-person.ts';
import { medOppna, utfall, vantarPa } from './hjalp-las.ts';

const NEKAD = { code: '42501' };
const INTE_AKTIV = nekas('only_active_person');
const av = ID.konton.scout;
const TJANSTER = ROLLER.filter((roll): roll is Tjansteroll => roll !== 'migrator');
const UTANFOR: readonly Tjansteroll[] = ['webb', 'spelserver', 'lasning'];
/** Transaktionslåsens klasser i 062. */
const KLASS = { fil: 9, person: 10, dealer: 11 };

async function medPersoner(t: TestContext) {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  await laggInPersoner(db.admin);
  return db;
}
const las = async (fragare: Fragare, sql: string, varden?: readonly unknown[]): Promise<Rad[]> => (await fragare.query(sql, varden)).rows;

/** lasning är skrivskyddad som förval, och det går att stänga av. Rättigheten är skyddet. */
async function nekasAlla(db: Awaited<ReturnType<typeof medPersoner>>, roll: Tjansteroll, satser: readonly string[]): Promise<void> {
  const klient = await db.som(roll).connect();
  try {
    await klient.query('SET default_transaction_read_only = off');
    for (const sats of satser) await assert.rejects(klient.query(sats), NEKAD, `${roll}: ${sats}`);
  } finally {
    klient.release(true);
  }
}

// Vem som får radera ----------------------------------------------------------------------------------------------

test('bara dealerworkern får köra raderingen, också när personen raderas och studion har ett eget jobb', async (t) => {
  const db = await medPersoner(t);
  // Jobbet är studions: samma konto, rätt typ, rätt person och igång. Bara rätten att köra funktionen saknas.
  await borjaRadera(db.admin, A);
  const fore = await bild(db.admin);
  const kor = `SELECT * FROM studio.erase_person('${A.person}', '${A.jobb.radera}')`;
  const andra = TJANSTER.filter((roll) => roll !== 'dealerworker');
  assert.deepEqual([...andra].sort(), ['lasning', 'spelserver', 'studio', 'webb']);
  for (const roll of andra) await nekasAlla(db, roll, [kor, 'SELECT studio.erase_person(NULL, NULL)', 'SET ROLE dealerworker']);
  assert.deepEqual(skillnad(fore, await bild(db.admin)), {}, 'Inget spel pausades och inget namn tömdes.');

  // Samma anrop går som dealerworker, och det pausar spelen.
  const svar = await radera(db.som('dealerworker'), A);
  assert.equal(svar.done, false);
  assert.equal(svar.files_left, Object.keys(A.fil).length);
  assert.deepEqual(await las(db.admin, 'SELECT status, paused_by FROM publish.games WHERE id = $1', [A.spel.scout]), [{ status: 'paused', paused_by: 'erasure' }]);
});

test('studion börjar en radering men avslutar den aldrig, och ingen annan rör personens läge', async (t) => {
  const db = await medPersoner(t);
  const studio = db.som('studio');
  const avsluta = `UPDATE studio.persons SET status = 'erased', erased_at = now() WHERE id = '${A.person}'`;
  await assert.rejects(studio.query(avsluta), NEKAD);
  await studio.query(`UPDATE studio.persons SET status = 'erasing' WHERE id = $1`, [A.person]);
  await assert.rejects(studio.query(avsluta), NEKAD);
  await assert.rejects(studio.query('UPDATE studio.persons SET erased_at = now() WHERE id = $1', [A.person]), NEKAD);
  // Läget för sig får studion skriva. Då är det tidpunkten som saknas, och vägen tillbaka är stängd.
  await assert.rejects(studio.query(`UPDATE studio.persons SET status = 'erased' WHERE id = $1`, [A.person]), nekas('persons_erased_at_when_erased'));
  await assert.rejects(studio.query(`UPDATE studio.persons SET status = 'active' WHERE id = $1`, [A.person]), nekas('person_erasure_forward'));
  for (const roll of ['dealerworker', ...UTANFOR] as const) await nekasAlla(db, roll, [avsluta, `UPDATE studio.persons SET status = 'erasing'`, `UPDATE studio.persons SET label = 'x'`]);
  assert.deepEqual(await las(db.admin, 'SELECT id, status, erased_at FROM studio.persons ORDER BY id'),
    [{ id: A.person, status: 'erasing', erased_at: null }, { id: B.person, status: 'active', erased_at: null }]);
});

// Vad rollerna når ------------------------------------------------------------------------------------------------

test('studion kan inte låta en egen person raderas för att byta en licens som finns, och kör aldrig raderingens funktioner', async (t) => {
  const db = await medPersoner(t);
  const studio = db.som('studio');
  const SLUTLIG = nekas('background_licence_is_final');
  const [egen, start, utan, person] = [A.id(901), A.id(902), A.id(903), A.id(970)];
  const bakgrund = (id: string, andrat: Rad): Promise<unknown> =>
    kopiera(db.admin, 'studio.backgrounds', "r.label = 'Bakgrund 1'", { id, source: 'källa-1', licence: 'Får inte användas', created_by: av, ...andrat });
  await bakgrund(egen!, { label: 'Salongen' });
  // Startinnehållets rad har ingen created_by.
  await bakgrund(start!, { label: 'Hallen', created_by: null });
  await bakgrund(utan!, { label: 'Matsalen', licence: null });
  // Ordet som ska bort ur licensen blir namnet på en person som raderas. Inget raderingsjobb finns.
  await studio.query("INSERT INTO studio.persons (id, slug, label, status, created_by) VALUES ($1, 'q7-970', 'inte', 'erasing', $2)", [person, av]);
  const fore = await bild(db.admin);
  const byt = (id: string, licence: string): Promise<unknown> => studio.query('UPDATE studio.backgrounds SET licence = $2 WHERE id = $1', [id, licence]);
  for (const id of [egen!, start!]) await assert.rejects(byt(id, 'Får användas'), SLUTLIG, id);
  // Nästa ord på samma sätt: namnet går att byta så länge personen raderas.
  await studio.query("UPDATE studio.persons SET label = 'Får' WHERE id = $1", [person]);
  for (const id of [egen!, start!]) await assert.rejects(byt(id, 'inte användas'), SLUTLIG, id);
  assert.deepEqual(skillnad(fore, await bild(db.admin)), { [`studio.persons ${person}`]: 'label' });
  // En licens som saknas fyller studion i en gång, också medan en person raderas.
  await byt(utan!, 'Egen provbild');
  await assert.rejects(byt(utan!, 'Egen bild'), SLUTLIG);
  // Ingen tjänst kör funktionerna som räknar tvätten. Raderingen gör det med ägarens rätt.
  for (const roll of TJANSTER) {
    for (const sql of ['SELECT studio.person_name_patterns($1)', "SELECT studio.library_row_without('{}', '{}', '{}', 'x') FROM (SELECT $1::uuid) AS p"]) {
      await assert.rejects(db.som(roll).query(sql, [person]), NEKAD, `${roll}: ${sql}`);
    }
  }
});

test('dealerworkern lägger till personens underlag men väljer det aldrig', async (t) => {
  const db = await medPersoner(t);
  const arbetare = db.som('dealerworker');
  const rad = { person_id: A.person, kind: 'image', asset_id: A.fil.bild, view: 'sida' };
  await nyFil(arbetare, A.id(901), 'personer', A.person);
  await laggIn(arbetare, 'studio.person_inputs', { id: A.id(902), ...rad, asset_id: A.id(901) });
  assert.deepEqual(await las(arbetare, 'SELECT asset_id, selected FROM studio.person_inputs WHERE id = $1', [A.id(902)]), [{ asset_id: A.id(901), selected: false }]);
  for (const selected of [true, false]) await assert.rejects(laggIn(arbetare, 'studio.person_inputs', { ...rad, selected }), NEKAD);
  await nekasAlla(db, 'dealerworker', [
    'UPDATE studio.person_inputs SET selected = true', `UPDATE studio.person_inputs SET person_id = '${B.person}'`, 'DELETE FROM studio.person_inputs',
    `UPDATE studio.assets SET person_id = '${A.person}'`, `UPDATE studio.dealers SET person_id = '${A.person}'`, 'UPDATE studio.person_consents SET withdrawn_at = now()',
  ]);
  await db.som('studio').query('UPDATE studio.person_inputs SET selected = true WHERE id = $1', [A.id(902)]);
});

test('studion knyter en dealer och dess fil till en person, och godkänner dockans delar', async (t) => {
  const db = await medPersoner(t);
  const studio = db.som('studio');
  const docka = String((await las(db.admin, 'SELECT dealer_id AS id FROM studio.scene_versions WHERE scene_id = $1 AND version = 1', [ID.scener.scen1]))[0]!['id']);
  // I en transaktion, som i studion. Dealern först: filens spärr läser den.
  await medOppna([studio], async (tx) => {
    await tx.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2 AND person_id IS NULL', [B.person, docka]);
    const { rowCount } = await tx.query(
      `UPDATE studio.assets SET person_id = $1 WHERE store = 'blob' AND person_id IS NULL AND id IN (SELECT asset_id FROM studio.dealer_files WHERE dealer_id = $2)`, [B.person, docka]);
    assert.ok(Number(rowCount) >= 5);
    await tx.query('COMMIT');
  });
  const omarkta = `SELECT FROM studio.person_files f JOIN studio.assets a ON a.id = f.asset_id WHERE f.person_id = $1 AND a.store = 'blob' AND a.person_id IS NULL`;
  assert.deepEqual(await las(studio, omarkta, [B.person]), []);
  for (const part of ['ansikte', 'hander']) await laggIn(studio, 'studio.dealer_version_checks', { dealer_id: docka, version: 1, part, checked_by: av });
  assert.equal((await las(studio, 'SELECT * FROM studio.dealer_version_checks')).length, 2);
  await nekasAlla(db, 'studio', ['UPDATE studio.dealer_version_checks SET checked_at = now()', 'DELETE FROM studio.dealer_version_checks']);
});

test('webben, spelservern och lasning når varken personens filer eller dockans godkännanden', async (t) => {
  const db = await medPersoner(t);
  await laggIn(db.admin, 'studio.dealer_version_checks', { dealer_id: A.dealer, version: 1, part: 'ansikte', checked_by: av });
  const lasa = ['person_files', 'dealer_files', 'dealer_version_checks', 'persons', 'person_inputs', 'person_consents'].map((tabell) => `SELECT FROM studio.${tabell}`);
  const godkann = `INSERT INTO studio.dealer_version_checks (dealer_id, version, part, checked_by) VALUES ('${A.dealer}', 1, 'kropp', '${av}')`;
  for (const roll of UTANFOR) await nekasAlla(db, roll, [...lasa, godkann, 'SELECT text_version FROM studio.person_consents', `UPDATE studio.dealers SET person_id = '${A.person}'`]);
  // Dealerworkern läser vyerna, men en människa godkänner dockan.
  await nekasAlla(db, 'dealerworker', ['SELECT FROM studio.dealer_version_checks', godkann]);
  for (const roll of ['studio', 'dealerworker'] as const) {
    assert.equal((await las(db.som(roll), 'SELECT FROM studio.person_files WHERE person_id = $1', [A.person])).length, Object.keys(A.fil).length, roll);
    assert.ok((await las(db.som(roll), 'SELECT FROM studio.dealer_files WHERE dealer_id = $1', [A.dealer])).length > 0, roll);
  }
});

test('bara studion läser vilka spel som visar personen, och ingen tjänst läser scenerna bakom dem', async (t) => {
  const db = await medPersoner(t);
  // Vyn bär bolagens spelnamn. Webben, där bolagen är inne, når den aldrig.
  for (const roll of TJANSTER) {
    await nekasAlla(db, roll, ['SELECT FROM studio.person_scenes', ...(roll === 'studio' ? [] : ['SELECT FROM studio.person_games'])]);
  }
  const spelen = await las(db.som('studio'), 'SELECT game_id FROM studio.person_games WHERE person_id = $1', [A.person]);
  assert.deepEqual(spelen.map(({ game_id }) => game_id).sort(), Object.values(A.spel).sort());
});

// Två anslutningar ------------------------------------------------------------------------------------------------

test('en ny rad om personen och starten av raderingen: raden finns när raderingen börjar, eller sparas inte', async (t) => {
  const db = await medPersoner(t);
  const [studio, arbetare] = [db.som('studio'), db.som('dealerworker')];
  const borja = (fragare: Fragare, person: string): Promise<unknown> => fragare.query(`UPDATE studio.persons SET status = 'erasing' WHERE id = $1`, [person]);
  /** En egen person med en docka för varje fall. Bakningen når personen bara genom dealern. */
  const ny = async (nr: number) => {
    const p = { ...A, person: A.id(nr), dealer: A.id(nr + 1), fil: { ...A.fil, bakadEgen: A.id(nr + 2) } };
    await laggIn(db.admin, 'studio.persons', { id: p.person, slug: `person-${nr}`, label: 'Person', created_by: av });
    await laggIn(db.admin, 'studio.dealers', { id: p.dealer, slug: `dealer-${nr}`, label: 'Dealer', person_id: p.person });
    await kopiera(db.admin, 'studio.dealer_versions', `r.dealer_id = '${A.dealer}' AND r.version = 1`,
      { dealer_id: p.dealer, source_asset_id: null, play_desktop_asset_id: null, play_mobile_asset_id: null });
    await nyFil(db.admin, p.fil.bakadEgen, 'rorelser', p.person);
    return p;
  };
  type P = Awaited<ReturnType<typeof ny>>;
  const RADER: readonly (readonly [vad: string, vem: typeof studio, skriv: (f: Fragare, p: P, id: string) => Promise<unknown>, sql: string])[] = [
    ['filen', arbetare, (f, p, id) => nyFil(f, id, 'personer', p.person), 'SELECT asset_id AS id FROM studio.person_files WHERE person_id = $1 AND asset_id = $2'],
    ['tillståndet', studio, (f, p, id) => nyttTillstand(f, p, id), 'SELECT id FROM studio.upload_permits WHERE person_id = $1 AND id = $2'],
    ['bakningen', arbetare, (f, p) => kopiera(f, 'studio.motion_bakes', `r.dealer_id = '${A.dealer}' AND r.motion_id = (SELECT id FROM studio.motions WHERE slug = 'vila')`, { dealer_id: p.dealer, asset_id: p.fil.bakadEgen }),
      'SELECT b.dealer_id AS id FROM studio.motion_bakes b JOIN studio.dealers d ON d.id = b.dealer_id WHERE d.person_id = $1 AND $2::uuid IS NOT NULL'],
    // Schemat når personen genom sitt eget id, som är dealerns (064).
    ['dealerns eget schema', studio, (f, p) => egetSchema(f, p, 1),
      'SELECT m.id FROM studio.motion_schedules m JOIN studio.dealers d ON d.id = m.id WHERE d.person_id = $1 AND $2::uuid IS NOT NULL'],
  ];
  let nr = 900;
  for (const [vad, vem, skriv, sql] of RADER) {
    await t.test(`${vad} först`, async () => {
      for (const avslut of ['COMMIT', 'ROLLBACK'] as const) {
        const p = await ny((nr += 5));
        const id = A.id(nr + 3);
        await medOppna([vem], async (tx) => {
          await skriv(tx, p, id);
          // Låset är delat: en rad till om samma person väntar inte.
          await nyFil(arbetare, A.id(nr + 4), 'personer', p.person);
          const start = utfall(borja(studio, p.person));
          await vantarPa(db.admin, KLASS.person);
          assert.deepEqual(await las(db.admin, 'SELECT status FROM studio.persons WHERE id = $1', [p.person]), [{ status: 'active' }]);
          await tx.query(avslut);
          assert.equal(await start, 'sparad', avslut);
        });
        assert.equal((await las(db.admin, sql, [p.person, id])).length, avslut === 'COMMIT' ? 1 : 0, avslut);
        assert.deepEqual(await utfall(skriv(vem, p, A.id(nr + 3))), INTE_AKTIV, 'Efteråt går inget nytt in.');
      }
    });

    await t.test(`raderingen före ${vad}`, async () => {
      for (const avslut of ['COMMIT', 'ROLLBACK'] as const) {
        const p = await ny((nr += 5));
        const id = A.id(nr + 3);
        await medOppna([studio], async (tx) => {
          await borja(tx, p.person);
          const raden = utfall(skriv(vem, p, id));
          await vantarPa(db.admin, KLASS.person);
          await tx.query(avslut);
          assert.deepEqual(await raden, avslut === 'COMMIT' ? INTE_AKTIV : 'sparad', avslut);
        });
        assert.equal((await las(db.admin, sql, [p.person, id])).length, avslut === 'COMMIT' ? 0 : 1, avslut);
      }
    });
  }
});

test('en beställning eller en docka och dealerns person väntar på varandra, så raden får den person som gäller', async (t) => {
  const db = await medPersoner(t);
  const studio = db.som('studio');
  const knyt = (fragare: Fragare, dealer: string): Promise<unknown> => fragare.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [B.person, dealer]);
  const RADER: readonly (readonly [vad: string, fel: object, skriv: (f: Fragare, dealer: string, id: string) => Promise<unknown>, tabell: string])[] = [
    ['beställningen', nekas('order_person_follows_dealer'), (f, dealer_id, id) => bestallning(f, 0, { id, request_key: id, dealer_id }), 'orders'],
    // Originalet är omärkt, som dealern är just då.
    ['dockan', nekas('file_person_follows_dealer'), (f, dealer_id, id) => kopiera(f, 'studio.dealer_versions', `r.dealer_id = '${A.dealer}' AND r.version = 1`,
      { dealer_id, source_asset_id: id, play_desktop_asset_id: null, play_mobile_asset_id: null }), 'dealer_versions'],
  ];
  let nr = 900;
  for (const [vad, FEL, skriv, tabell] of RADER) {
    const raderna = (dealer: string): Promise<Rad[]> => las(db.admin, `SELECT FROM studio.${tabell} WHERE dealer_id = $1`, [dealer]);
    const ny = async (): Promise<[string, string]> => {
      nr += 3;
      const [dealer, id] = [B.id(nr), B.id(nr + 1)];
      await laggIn(db.admin, 'studio.dealers', { id: dealer, slug: `dealer-${nr}`, label: 'Dealer' });
      await nyFil(db.admin, id, 'dockor', null);
      return [dealer, id];
    };
    const personenForst = async (avslut: 'COMMIT' | 'ROLLBACK'): Promise<void> => {
      const [dealer, id] = await ny();
      await medOppna([studio], async (tx) => {
        await knyt(tx, dealer);
        const raden = utfall(skriv(studio, dealer, id));
        await vantarPa(db.admin, KLASS.dealer);
        await tx.query(avslut);
        assert.deepEqual(await raden, avslut === 'COMMIT' ? FEL : 'sparad');
      });
      assert.equal((await raderna(dealer)).length, avslut === 'COMMIT' ? 0 : 1);
    };
    for (const avslut of ['COMMIT', 'ROLLBACK'] as const) {
      await t.test(`${vad} först, ${avslut}`, async () => {
        const [dealer, id] = await ny();
        await medOppna([studio], async (tx) => {
          await skriv(tx, dealer, id);
          const personen = utfall(knyt(studio, dealer));
          await vantarPa(db.admin, KLASS.dealer);
          await tx.query(avslut);
          assert.equal(await personen, 'sparad');
        });
        assert.equal((await raderna(dealer)).length, avslut === 'COMMIT' ? 1 : 0);
      });
      await t.test(`personen före ${vad}, ${avslut}`, () => personenForst(avslut));
    }
    // Den gemensamma spärren tar samma lås. Här är den avstängd, så att det är tabellens egen som väntar.
    await t.test(`personen före ${vad}, bara med den egna spärren`, async () => {
      await db.admin.query(`ALTER TABLE studio.${tabell} DISABLE TRIGGER only_active_person`);
      await personenForst('COMMIT');
    });
  }
});

test('ett underlag och en dealers rad om samma fil väntar på varandra, så ingen halv knytning sparas', async (t) => {
  const db = await medPersoner(t);
  const [studio, arbetare] = [db.som('studio'), db.som('dealerworker')];
  const FEL = nekas('file_person_follows_dealer');
  const underlag = (f: Fragare, fil: string): Promise<void> => laggIn(f, 'studio.person_inputs', { person_id: B.person, kind: 'image', asset_id: fil });
  const dockan = (f: Fragare, dealer_id: string, fil: string): Promise<unknown> => kopiera(f, 'studio.dealer_versions', `r.dealer_id = '${A.dealer}' AND r.version = 1`,
    { dealer_id, source_asset_id: fil, play_desktop_asset_id: null, play_mobile_asset_id: null });
  const sparat = async (dealer: string, fil: string): Promise<unknown> => (await las(db.admin,
    `SELECT (SELECT count(*)::int FROM studio.person_inputs WHERE asset_id = $2) AS underlag,
       (SELECT count(*)::int FROM studio.dealer_versions WHERE dealer_id = $1) AS rader`, [dealer, fil]))[0];
  let nr = 900;
  /** En dealer utan person och en omärkt fil som ingen rad pekar på. */
  const ny = async (): Promise<[string, string]> => {
    nr += 3;
    const [dealer, fil] = [B.id(nr), B.id(nr + 1)];
    await laggIn(db.admin, 'studio.dealers', { id: dealer, slug: `dealer-${nr}`, label: 'Dealer' });
    await nyFil(db.admin, fil, 'dockor', null);
    return [dealer, fil];
  };
  for (const avslut of ['COMMIT', 'ROLLBACK'] as const) {
    const forst = avslut === 'COMMIT';
    await t.test(`underlaget först, ${avslut}`, async () => {
      const [dealer, fil] = await ny();
      await medOppna([arbetare], async (tx) => {
        await underlag(tx, fil);
        const raden = utfall(dockan(studio, dealer, fil));
        await vantarPa(db.admin, KLASS.fil);
        await tx.query(avslut);
        assert.deepEqual(await raden, forst ? FEL : 'sparad');
      });
      assert.deepEqual(await sparat(dealer, fil), forst ? { underlag: 1, rader: 0 } : { underlag: 0, rader: 1 });
    });
    await t.test(`dealerns rad först, ${avslut}`, async () => {
      const [dealer, fil] = await ny();
      await medOppna([studio], async (tx) => {
        await dockan(tx, dealer, fil);
        const raden = utfall(underlag(arbetare, fil));
        await vantarPa(db.admin, KLASS.fil);
        await tx.query(avslut);
        // Underlaget går in efter väntan och nekas vid sin egen commit, när raden hos dealern syns.
        assert.deepEqual(await raden, forst ? FEL : 'sparad');
      });
      assert.deepEqual(await sparat(dealer, fil), forst ? { underlag: 0, rader: 1 } : { underlag: 1, rader: 0 });
    });
  }
});
