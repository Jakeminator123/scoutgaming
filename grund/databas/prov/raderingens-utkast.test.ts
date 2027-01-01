// schema/071-raderingens-utkast.sql: en scen vars låsta version visar någon annan ligger kvar när en person raderas, också när
// utkastet nämner personen. Scenerna som visar personen, och de utan låst version, prövas i radera-person.test.ts. Vyn över
// spelen prövas i raderingens-spel.test.ts.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { installera, lasSchemafiler, planera } from '@scout/grund-databas/installera';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Databaspool, Fragare, Rad, Schemafil } from '../typer.ts';
import { laggIn, scenversion } from './hjalp-film.ts';
import { A, B, bild, borjaRadera, laggInPersoner, radera, skillnad, taBortFilerna } from './hjalp-person.ts';

const { a: bolagA, b: bolagB } = ID.bolag;
const av = ID.konton.scout;
/** Utkastet så som studion sparar det: dealern, ett nytt namn som väntar och när scenen lades ut. */
const utkast = (dealerId: string, namn: string): Rad => ({ dealerId, namn, ljus: 'kvall', utlagt: { version: 1 } });

/** En scen vars låsta version visar grannen, tilldelad två bolag. */
async function grannensScen(fragare: Fragare, nr: number, label: string, draft: Rad, andrat: Rad = {}): Promise<string> {
  const id = A.id(nr);
  await laggIn(fragare, 'studio.scenes', { id, label, draft: JSON.stringify(draft), created_by: av, ...andrat });
  await scenversion(fragare, 1, { scene_id: id, dealer_id: B.dealer, schedule_id: B.schema, still_asset_id: B.fil.stillbild });
  for (const operator_id of [bolagA, bolagB]) await laggIn(fragare, 'publish.operator_scenes', { operator_id, scene_id: id, granted_by: av });
  return id;
}
const scenen = async (admin: Fragare, id: string): Promise<Rad> =>
  (await admin.query('SELECT label, draft, status, erased_at, revision::int FROM studio.scenes WHERE id = $1', [id])).rows[0]!;
const kvar = (label: string, status = 'active'): Rad => ({ label, draft: {}, status, erased_at: null, revision: 2 });

async function medPersoner(t: TestContext): Promise<{ admin: Databaspool; arbetare: Databaspool }> {
  const { admin, som } = await nyProvdatabas(t);
  await laggInFixtur(admin);
  await laggInPersoner(admin);
  return { admin, arbetare: som('dealerworker') };
}

test('en scen vars låsta version visar grannen ligger kvar: bara utkastet töms, och ett andra anrop ändrar inget', async (t) => {
  const { admin, arbetare } = await medPersoner(t);
  const vantar = `${A.namn} i kväll`;
  const utlagd = await grannensScen(admin, 901, 'Kvällsscenen', utkast(A.filmdealer, vantar));
  const undanlagd = await grannensScen(admin, 902, 'Morgonscenen', utkast(A.filmdealer, vantar), { status: 'retired' });
  const versaler = await grannensScen(admin, 903, 'Nattscenen', utkast(A.dealer.toUpperCase(), vantar));
  // Grannen i utkastet. Den, grannens egna scener och fixturens ska inte ändras alls.
  await grannensScen(admin, 904, 'Grannscenen', utkast(B.filmdealer, `${B.namn} i kväll`));

  await borjaRadera(admin, A);
  await radera(arbetare, A);
  await taBortFilerna(admin, A);
  const fore = await bild(admin);
  const klar = await radera(arbetare, A);
  assert.equal(klar.done, true);
  const efter = await bild(admin);

  const skiljer = Object.entries(skillnad(fore, efter));
  assert.deepEqual(
    Object.fromEntries(skiljer.filter(([rad]) => /^(studio\.scene|publish\.operator_scenes)/.test(rad))),
    {
      ...Object.fromEntries([utlagd, undanlagd, versaler].map((id) => [`studio.scenes ${id}`, 'draft revision'])),
      // Personens egna scener: två med en låst version av personen, en med en stillbild och en med bara ett utkast.
      ...Object.fromEntries(Object.values(A.scen).map((id) => [`studio.scenes ${id}`, 'draft erased_at label revision status'])),
    },
    'Versionerna, tilldelningarna och alla andra scener är lika.',
  );
  assert.deepEqual(skiljer.map(([rad]) => rad).filter((rad) => /-0000000b0|person-b/.test(rad)), [], 'Grannens rader är orörda.');
  assert.deepEqual(await scenen(admin, utlagd), kvar('Kvällsscenen'));
  assert.deepEqual(await scenen(admin, undanlagd), kvar('Morgonscenen', 'retired'));
  assert.deepEqual(await scenen(admin, versaler), kvar('Nattscenen'));

  assert.deepEqual(await radera(arbetare, A), klar);
  assert.deepEqual(skillnad(efter, await bild(admin)), {});
});

test('ett ord ur personens eller dealerns namn byter scenens eget namn, och utan koppling krävs hela namnet', async (t) => {
  const { admin, arbetare } = await medPersoner(t);
  // Dealern har ett scennamn som inte liknar personens.
  await admin.query("UPDATE studio.persons SET label = 'Åvia Bo Provsson-Test' WHERE id = $1", [A.person]);
  await admin.query("UPDATE studio.dealers SET label = CASE id WHEN $1 THEN 'Dealer (Nio)' ELSE 'Åvia Bo Provsson-Test' END WHERE id IN ($1, $2)", [A.dealer, A.filmdealer]);
  const BYTT = 'Raderad scen';
  // Utkastet nämner personens dealer: ett ord räcker, också bara förnamnet. Ett ord på två tecken inleder inget annat ord.
  const nara = [['Åvias bord', BYTT], ['Kväll med ÅVIA  PROVSSON', BYTT], ['Bos hörna', BYTT], ['Testbordet', BYTT], ['Nio sent', BYTT],
    ['Bordet i kväll', 'Bordet i kväll'], ['Naviabordet', 'Naviabordet']] as const;
  // Utkastet har bytt till grannens dealer, eller har alltid haft den. Då är ett delat ord inte personens.
  const utan = [['Hos åvia bo provsson tests', BYTT], ['Dealer, nio', BYTT], ['Åvias bord', 'Åvias bord'], ['Dealer Nionde', 'Dealer Nionde']] as const;
  const prova: (readonly [id: string, vantat: Rad])[] = [];
  for (const [nr, [label, blir]] of nara.entries()) prova.push([await grannensScen(admin, 901 + nr, label, utkast(A.filmdealer, 'Kväll')), kvar(blir)]);
  for (const [nr, [label, blir]] of utan.entries()) {
    const draft = utkast(B.filmdealer, 'Kväll');
    prova.push([await grannensScen(admin, 911 + nr, label, draft), { ...kvar(blir), draft, revision: blir === label ? 1 : 2 }]);
  }
  // Ett nytt namn som väntar. Resten av utkastet är grannens och ligger kvar.
  const { namn: _, ...resten } = utkast(B.filmdealer, '');
  const vantar = await grannensScen(admin, 921, 'Kvällsscenen', utkast(B.filmdealer, 'Nytt med Åvia Bo Provsson-Test'));
  prova.push([vantar, { ...kvar('Kvällsscenen'), draft: resten }]);
  // Står hela namnet på ett ställe räcker ett ord på det andra.
  const bada = await grannensScen(admin, 922, 'Åvias bord', utkast(B.filmdealer, 'Nytt med Åvia Bo Provsson-Test'));
  const omvant = await grannensScen(admin, 923, 'Hos Åvia Bo Provsson-Test', utkast(B.filmdealer, 'Åvias bord'));
  for (const id of [bada, omvant]) prova.push([id, { ...kvar(BYTT), draft: resten }]);

  await borjaRadera(admin, A);
  await taBortFilerna(admin, A);
  assert.equal((await radera(arbetare, A)).done, true);
  for (const [id, vantat] of prova) assert.deepEqual(await scenen(admin, id), vantat);
});

test('filen går in mitt i en radering utan att ändra en rad, och raderingen går klart med den nya regeln', async (t) => {
  const { pool, som } = await nyPglite(t, { tom: true });
  const [migrator, arbetare] = [som('migrator'), som('dealerworker')];
  const filer = await lasSchemafiler();
  const kor = async (dessa: readonly Schemafil[]): Promise<void> => {
    const { mal } = await planera(migrator);
    assert.equal((await installera(migrator, { mal, bekrafta: true, commit: '0'.repeat(40), filer: dessa })).klar, true);
  };
  // Filerna under 71, som i molnet. En fil som kommer senare får vara med, för rättigheterna i dag nämner det som den skapar.
  await kor(filer.filter(({ version }) => version !== 71));
  await laggInFixtur(pool);
  await laggInPersoner(pool);
  const utlagd = await grannensScen(pool, 901, 'Kvällsscenen', utkast(A.filmdealer, `${A.namn} i kväll`));
  await borjaRadera(pool, A);
  assert.equal((await radera(arbetare, A)).done, false);

  const ersatta = async (): Promise<Rad[]> => (await pool.query(
    `SELECT proowner::regrole::text AS agare, proacl::text AS ratt, prosecdef AS definer, proconfig::text AS installningar
     FROM pg_proc WHERE oid = 'studio.erase_person(uuid, uuid)'::regprocedure
     UNION ALL SELECT relowner::regrole::text, relacl::text, NULL, reloptions::text FROM pg_class WHERE oid = 'studio.person_games'::regclass`)).rows;
  const [fore, innan] = [await bild(pool), await ersatta()];
  await kor(filer);
  assert.deepEqual(skillnad(fore, await bild(pool)), { 'ops.schema_migrations 71': 'ny' });
  assert.deepEqual(await ersatta(), innan);
  assert.deepEqual(innan.map(({ agare, definer }) => [agare, definer]), [['migrator', true], ['migrator', null]]);

  await taBortFilerna(pool, A);
  assert.equal((await radera(arbetare, A)).done, true);
  assert.deepEqual(await scenen(pool, utlagd), kvar('Kvällsscenen'));
});
