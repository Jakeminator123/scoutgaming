// Hela raderingen av en person med studio.erase_person, inloggad som dealerworker: vad som töms, vad som är kvar och vad som
// stoppar. Riktig PostgreSQL. Proven jämför varje rad i databasen före och efter, så det som inte räknas upp är orört.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { Databaspool } from '@scout/grund-databas';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Rad } from '../typer.ts';
import { bestallning, jobb, KORS, kop, nekas } from './hjalp-bestallning.ts';
import { laggIn, scenversion, somFilm } from './hjalp-film.ts';
import { medOppna } from './hjalp-las.ts';
import {
  A, B, bild, borjaRadera, dealerUtanPerson, laggInPersoner, nyFil, nyttKop, nyttSpel, nyttTillstand, type Person, type Raderingsrad, radera,
  skillnad, SPELNAMN, type Spelnamn, taBortFilerna,
} from './hjalp-person.ts';

const { a: bolagA, b: bolagB, avstangt: bolagC, scout } = ID.bolag;
const KLAR: Raderingsrad = { done: true, files_left: 0, permits_left: 0, purchases_left: 0, jobs_left: 0, workdirs_left: 0 };
const kvar = (antal: Partial<Raderingsrad>): Raderingsrad => ({ ...KLAR, done: false, ...antal } as Raderingsrad);
const ANTAL_FILER = Object.keys(A.fil).length;

async function medPersoner(t: TestContext): Promise<{ admin: Databaspool; arbetare: Databaspool }> {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  await laggInPersoner(db.admin);
  return { admin: db.admin, arbetare: db.som('dealerworker') };
}
const lista = async (admin: Databaspool, sql: string, varden?: readonly unknown[]): Promise<string[]> =>
  (await admin.query<{ rad: string }>(sql, varden)).rows.map(({ rad }) => rad);
const spelrad = async (admin: Databaspool, id: string): Promise<string> =>
  (await lista(admin, "SELECT concat_ws(' ', status, paused_by, revision) AS rad FROM publish.games WHERE id = $1", [id]))[0]!;

/** En scen med personens namn och en version per dealer i ordning. */
async function nyScen(admin: Databaspool, nr: number, dealrar: readonly Person[], draft: Rad): Promise<string> {
  const id = A.id(nr);
  await laggIn(admin, 'studio.scenes', { id, label: `Hos ${A.namn}`, draft: JSON.stringify(draft), created_by: ID.konton.scout });
  for (const [plats, p] of dealrar.entries()) {
    await scenversion(admin, plats + 1, { scene_id: id, dealer_id: p.dealer, schedule_id: p.schema, still_asset_id: p.fil.stillbild });
  }
  return id;
}

/** Kolumnerna som ändras när personens namn töms. Nya rader och spelens adresser räknas för sig. */
function tomt(p: Person): Record<string, string> {
  return {
    [`studio.persons ${p.person}`]: 'erased_at label status',
    [`studio.person_consents ${p.samtycke}`]: 'withdrawn_at',
    [`studio.dealers ${p.dealer}`]: 'label status',
    [`studio.dealers ${p.filmdealer}`]: 'label status',
    [`studio.motions ${p.rorelse}`]: 'label',
    [`studio.motion_versions ${p.rorelse} 1`]: 'remarks',
    [`studio.film_clips ${p.klipp}`]: 'remarks',
    [`studio.film_dealer_clips ${p.filmdealer} 1 1`]: 'description mood suffix',
    [`studio.orders ${p.bestallning}`]: 'note',
    ...Object.fromEntries(Object.values(p.scen).map((id) => [`studio.scenes ${id}`, 'draft erased_at label revision status'])),
    ...Object.fromEntries(Object.values(p.spel).map((id) => [`publish.games ${id}`, 'name revision'])),
  };
}
/** Delar upp skillnaden: det som står i `tomt`, journalens tömda rader, nya rader och borttagna adresser. */
function dela(skiljer: Record<string, string>): { andrat: Record<string, string>; journal: string[]; nytt: string[]; borta: string[] } {
  const rader = Object.entries(skiljer);
  const med = (sort: string): string[] => rader.filter(([, vad]) => vad === sort).map(([namn]) => namn).sort();
  return {
    andrat: Object.fromEntries(rader.filter(([namn, vad]) => vad !== 'ny' && vad !== 'borta' && !namn.startsWith('identity.journal '))),
    journal: rader.filter(([namn, vad]) => namn.startsWith('identity.journal ') && vad !== 'ny').map(([, vad]) => vad),
    nytt: med('ny'),
    borta: med('borta'),
  };
}

test('det första anropet pausar spelen som visar personen, räknar filerna och ändrar inget annat', async (t) => {
  const { admin, arbetare } = await medPersoner(t);
  const filer = 'SELECT asset_id AS rad FROM studio.person_files WHERE person_id = $1 ORDER BY 1';
  assert.deepEqual(await lista(admin, filer, [A.person]), Object.values(A.fil).sort(), 'Alla personens filer, och inga andra.');
  await borjaRadera(admin, A);
  const fore = await bild(admin);
  assert.deepEqual(await radera(arbetare, A), kvar({ files_left: ANTAL_FILER }));
  const pausat = await bild(admin);
  const spel = (namn: Spelnamn): string => `publish.games ${A.spel[namn]}`;
  assert.deepEqual(skillnad(fore, pausat), {
    [spel('scout')]: 'paused_by revision status',
    [spel('film')]: 'paused_by revision status',
    [spel('stillbild')]: 'paused_by revision status',
    [spel('utkast')]: 'paused_by revision status',
    [spel('bolagA')]: 'paused_by revision status',
    // Bolaget hade redan pausat det. Nu kan det inte öppna det igen.
    [spel('bolagB')]: 'paused_by revision',
  });
  assert.equal(await spelrad(admin, A.spel.bolagB), 'paused erasure 2');
  assert.deepEqual(await radera(arbetare, A), kvar({ files_left: ANTAL_FILER }));
  await medOppna([arbetare], async (tx) => {
    await tx!.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await assert.rejects(radera(tx!, A), nekas('scene_lock_read_committed'), 'En ögonblicksbild ser inte det som sparas under väntan.');
  });
  assert.deepEqual(skillnad(pausat, await bild(admin)), {}, 'Samma fråga igen pausar inget en gång till.');
});

test('när filerna är borta tömmer det andra anropet personens namn, och grannens rader och kostnaderna är kvar', async (t) => {
  const { admin, arbetare } = await medPersoner(t);
  await borjaRadera(admin, A);
  await radera(arbetare, A);
  await taBortFilerna(admin, A);
  const fore = await bild(admin);
  assert.deepEqual(await radera(arbetare, A), KLAR);

  const { andrat, journal, nytt, borta } = dela(skillnad(fore, await bild(admin)));
  assert.deepEqual(andrat, tomt(A), 'Alla åtta spelen, hos Scout och hos båda bolagen.');
  assert.deepEqual(journal, Array(SPELNAMN.length * 2).fill('detail'), 'Spelens två rader var.');
  // Spelens båda adresser är borta. Det borttagna spelet hade ingen som gällde och får ingen ny.
  const adresser = (bolag: string, namn: string): string[] => [`publish.game_addresses ${bolag} ${namn}`, `publish.game_addresses ${bolag} ${namn}-forr`];
  const scouts = ['person-a', 'person-a-film', 'person-a-bild', 'person-a-utkast', 'person-a-igen', 'person-a-slut'];
  assert.deepEqual(borta,
    [...scouts.flatMap((namn) => adresser(scout, namn)), ...adresser(bolagA, 'bord-med-person-a'), ...adresser(bolagB, 'hos-b-med-person-a')].sort());
  assert.equal(nytt.filter((rad) => rad.startsWith('publish.game_addresses ')).length, SPELNAMN.length - 1);
  assert.equal(nytt.filter((rad) => rad.startsWith('identity.journal ')).length, 1);
  assert.equal(nytt.length, SPELNAMN.length);

  assert.deepEqual(await lista(admin, `SELECT concat_ws(' ', actor_id, operator_id, subject_kind, subject_id, detail) AS rad
    FROM identity.journal WHERE action = 'person.erased'`), [`${ID.konton.scout} person ${A.person} {"jobbId": "${A.jobb.radera}"}`]);
  assert.deepEqual(await lista(admin, 'SELECT concat_ws(\' \', credits_max, credits_charged) AS rad FROM studio.purchases WHERE id = $1', [A.kop.klart]), ['12 11']);
  assert.deepEqual(await lista(admin, 'SELECT status AS rad FROM studio.persons ORDER BY id'), ['erased', 'active']);
  const namn = await lista(admin, 'SELECT name AS rad FROM publish.games WHERE id = ANY ($1::uuid[])', [Object.values(A.spel)]);
  assert.equal(new Set(namn).size, SPELNAMN.length, 'Varje spel fick ett eget namn.');
  assert.ok(!namn.some((ett) => /person/i.test(ett)));
});

test('det som andras låsta scener och utlagda spel behöver finns kvar, och funktionen begär aldrig bort en fil', async (t) => {
  const { admin, arbetare } = await medPersoner(t);
  const vyn = (): Promise<string[]> => lista(admin, `SELECT concat_ws(' ', scene_id, scene_version, part, asset_id) AS rad FROM studio.scene_files
    WHERE NOT (scene_id = ANY ($1::uuid[])) ORDER BY 1`, [Object.values(A.scen)]);
  const fore = await vyn();
  const delar = new Set(fore.map((rad) => rad.split(' ')[2]));
  for (const del of ['background', 'chair', 'dealer_desktop', 'motion', 'film', 'still']) assert.ok(delar.has(del), del);
  await borjaRadera(admin, A);
  const orort = async (): Promise<string[]> =>
    lista(admin, "SELECT concat_ws(' ', id, delete_requested_at, deleted_at) AS rad FROM studio.assets WHERE delete_requested_at IS NOT NULL ORDER BY 1");
  await radera(arbetare, A);
  assert.deepEqual(await orort(), [], 'Bara arbetaren begär bort filer.');
  await taBortFilerna(admin, A);
  const begarda = await orort();
  assert.equal(begarda.length, ANTAL_FILER);
  assert.deepEqual(await radera(arbetare, A), KLAR);
  assert.deepEqual(await orort(), begarda);
  assert.deepEqual(await vyn(), fore, 'Grannens och fixturens scener visar samma filer.');
  assert.deepEqual(await lista(admin, `SELECT i.position::text AS rad FROM studio.motion_schedule_items i WHERE i.schedule_id = $1 ORDER BY 1`, [A.schema]),
    ['1', '2', '3'], 'Raderna om versionerna ligger kvar.');
  // Spelet och dess version finns kvar, så att gamla rundor går att läsa.
  assert.equal((await lista(admin, 'SELECT game_id::text AS rad FROM publish.game_versions WHERE game_id = ANY ($1::uuid[])', [Object.values(A.spel)])).length,
    Object.keys(A.spel).length + 1);
});

test('varje spel som visar eller har visat personen byter namn och adress hos varje bolag, och inget annat hos bolagen är rört', async (t) => {
  const { admin, arbetare } = await medPersoner(t);
  const [harVisat, efterTrycket, mellanAnropen] = [A.id(901), A.id(902), A.id(903)];
  // Bolag B:s spel har bytt dealer. Bara dess äldre version visar personen.
  await nyttSpel(admin, harVisat, bolagB, `Var ${A.namn}`, [A.scen.docka, ID.scener.scen1]);
  // Listan som ett äldre jobb bar: grannens spel, fixturens spel och ett id som inte finns. Den läses aldrig.
  await borjaRadera(admin, A, { payload: JSON.stringify({ spel: [B.spel.bolagA, ID.spel.bOppet, 'inget-id'] }) });
  await nyttSpel(admin, efterTrycket, bolagA, `Nytt med ${A.namn}`, [A.scen.film]);
  await radera(arbetare, A);
  await taBortFilerna(admin, A);
  await nyttSpel(admin, mellanAnropen, bolagC, `Sist med ${A.namn}`, [A.scen.stillbild]);

  const alla = [...Object.values(A.spel), harVisat, efterTrycket, mellanAnropen];
  const adresser = (falt: string): Promise<string[]> =>
    lista(admin, `SELECT concat_ws(' ', ${falt}) AS rad FROM publish.game_addresses WHERE game_id = ANY ($1::uuid[]) ORDER BY 1`, [alla]);
  const gamla = await adresser("'publish.game_addresses', operator_id, address");
  assert.equal(gamla.length, alla.length * 2);
  const fore = await bild(admin);
  assert.deepEqual(await radera(arbetare, A), KLAR);

  // Hela skillnaden utanför studion. Spelversionerna, med gränser, insatser och språk, är inte med, och inget av grannens eller
  // fixturens spel.
  const { andrat, journal, borta } = dela(skillnad(fore, await bild(admin)));
  assert.deepEqual(Object.fromEntries(Object.entries(andrat).filter(([rad]) => !rad.startsWith('studio.'))), {
    ...Object.fromEntries(alla.map((id) => [`publish.games ${id}`, 'name revision'])),
    [`publish.games ${mellanAnropen}`]: 'name paused_by revision status',
  });
  assert.deepEqual(journal, Array(alla.length * 2).fill('detail'));
  assert.deepEqual(borta, gamla, 'De gamla adresserna är borta, också de som bara var reserverade.');
  const nya = await adresser("state, regexp_replace(address, '[0-9a-f]{12}$', 'nytt')");
  assert.deepEqual(nya, Array(alla.length - 1).fill('current spel-nytt'), 'En ny adress var, utom det borttagna.');
  const namn = await lista(admin, 'SELECT name AS rad FROM publish.games WHERE id = ANY ($1::uuid[])', [alla]);
  assert.ok(namn.every((ett) => /^Spel [0-9a-f]{6}$/.test(ett)), namn.join(', '));

  assert.equal(await spelrad(admin, harVisat), 'live 2', 'Det visar inte personen längre och pausas inte.');
  assert.equal(await spelrad(admin, A.spel.bolagB), 'paused erasure 3');
  assert.equal(await spelrad(admin, efterTrycket), 'paused erasure 3');
  assert.equal(await spelrad(admin, mellanAnropen), 'paused erasure 3');
});

test('ett spel som bara har visat grannen i personens scen byter namn och adress, men pausas inte', async (t) => {
  const { admin, arbetare } = await medPersoner(t);
  // Ett nytt spel får scenens namn som förslag. Den ena scenen har bytt till grannens dealer, och i den andra står personens dealer
  // bara i utkastet. Det tredje spelet är på grannens egen scen.
  const bytt = await nyScen(admin, 901, [A, B], { dealerId: B.dealer });
  const paVag = await nyScen(admin, 902, [B], { dealerId: A.dealer.toUpperCase() });
  const [iBytt, iPaVag, grannens, utanNamn] = [A.id(911), A.id(912), A.id(913), A.id(914)];
  await nyttSpel(admin, iBytt, bolagA, `Hos ${A.namn}`, [[bytt, 2]]);
  await nyttSpel(admin, iPaVag, bolagC, `Hos ${A.namn}`, [paVag]);
  await nyttSpel(admin, grannens, bolagB, 'Grannens', [B.scen.docka]);
  // I den andra scenen, men varken namnet, adresserna eller journalen bär personens namn. Spelet har aldrig haft med den att göra.
  await nyttSpel(admin, utanNamn, bolagA, 'Bordet i salen', [paVag]);
  assert.deepEqual(await lista(admin, `SELECT concat_ws(' ', game_id, shown_now) AS rad FROM studio.person_games
    WHERE person_id = $1 AND game_id = ANY ($2::uuid[]) ORDER BY 1`, [A.person, [iBytt, iPaVag, grannens, utanNamn]]), [`${iBytt} f`, `${iPaVag} f`]);

  await borjaRadera(admin, A);
  await taBortFilerna(admin, A);
  const orort = async (): Promise<Rad[]> => Object.entries(Object.fromEntries(await bild(admin)))
    .filter(([rad, falt]) => /^(publish\.|identity\.journal )/.test(rad) && JSON.stringify(falt).includes(utanNamn)).map(([, falt]) => falt);
  const fore = await orort();
  assert.equal(fore.length, 6, 'Spelet, versionen, två adresser och två rader i journalen.');
  assert.deepEqual(await radera(arbetare, A), KLAR);
  assert.deepEqual(await orort(), fore, 'Bolagets länk fungerar som förut.');
  const sparet = `SELECT concat_ws(' ', g.name, (SELECT string_agg(a.address, ' ' ORDER BY 1) FROM publish.game_addresses a WHERE a.game_id = g.id),
    (SELECT string_agg(j.detail::text, ' ' ORDER BY j.detail::text) FROM identity.journal j WHERE j.subject_id = g.id::text)) AS rad FROM publish.games g WHERE g.id = $1`;
  for (const id of [iBytt, iPaVag]) {
    assert.equal(await spelrad(admin, id), 'live 2');
    const [rad] = await lista(admin, sparet, [id]);
    assert.match(rad!, /^Spel [0-9a-f]{6} spel-[0-9a-f]{12} [{]/);
    assert.doesNotMatch(rad!, /person-a|person a/i, 'Varken namnet, adressen eller journalen bär personens namn.');
  }
  assert.equal(await spelrad(admin, grannens), 'live 1');
});

test('varje sort som är kvar stoppar tömningen var för sig', async (t) => {
  const { admin, arbetare } = await medPersoner(t);
  // En dealer som fick sin person sist. Beställningen, jobbet och köpet skrevs utan person och hittas genom dealern.
  const sen = { dealer: A.id(910), bestallning: A.id(911), jobb: A.id(912), kop: A.id(913) };
  await laggIn(admin, 'studio.dealers', { id: sen.dealer, slug: 'q7a-sen', label: 'Dealer utan person' });
  await bestallning(admin, 0, { id: sen.bestallning, request_key: sen.bestallning, dealer_id: sen.dealer, note: `${A.namn} ska vinka` });
  await jobb(admin, 0, { id: sen.jobb, order_id: sen.bestallning });
  await admin.query(`UPDATE studio.jobs SET ${KORS} WHERE id = $1`, [sen.jobb]);
  await admin.query("UPDATE studio.jobs SET status = 'succeeded', finished_at = now() WHERE id = $1", [sen.jobb]);
  await kop(admin, 0, 0, { id: sen.kop, job_id: sen.jobb, step: 'steg-1', dealer_id: sen.dealer, state: 'failed', finished_at: new Date().toISOString() });
  await admin.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [A.person, sen.dealer]);
  // Ett jobb som bara har personen, och ett som bara har dealerns id i målet.
  await jobb(admin, 0, { id: A.id(914), person_id: A.person });
  await jobb(admin, 0, { id: A.id(915), target_key: `dealer:${A.dealer}:2` });
  await admin.query("UPDATE studio.jobs SET status = 'cancelled', finished_at = now() WHERE id = ANY ($1::uuid[])", [[A.id(914), A.id(915)]]);
  await laggIn(admin, 'studio.job_workdirs', { job_id: sen.jobb, worker_id: 'arbetare-2', cleared_at: new Date(Date.now() + 60_000).toISOString() });
  await nyttKop(admin, A, 916, { state: 'failed', provider_task_id: null, credits_charged: null });
  await nyttTillstand(admin, A, A.id(917));
  await nyFil(admin, A.id(917), 'personer', A.person, { delete_requested_at: new Date().toISOString(), deleted_at: new Date().toISOString() });

  await borjaRadera(admin, A);
  await taBortFilerna(admin, A, ['original']);
  const jobbet = (id: string, pa: boolean): string =>
    `UPDATE studio.jobs SET status = '${pa ? 'running' : 'succeeded'}', finished_at = ${pa ? 'NULL' : 'now()'}, started_at = now(), heartbeat_at = now(),
       worker_id = 'arbetare-1', attempts = 1 WHERE id = '${id}'`;
  const kopet = (id: string, satt: string): string => `UPDATE studio.purchases SET ${satt} WHERE id = '${id}'`;
  const bevisat = "provider_erased_at = now(), provider_erasure = '{}'";
  const mappen = (id: string, tom: boolean): string => `UPDATE studio.job_workdirs SET cleared_at = ${tom ? "now() + interval '1 minute'" : 'NULL'} WHERE job_id = '${id}'`;
  const tillstandet = (gar_ut: string): string => `UPDATE studio.upload_permits SET expires_at = ${gar_ut} WHERE id = '${A.id(917)}'`;
  const original = `UPDATE studio.assets SET %s = now() WHERE id = '${A.fil.original}'`;

  /** Vad som stoppar, satsen som ställer dit det, satsen som löser det och vad funktionen räknar. */
  const steg: readonly (readonly [string, string | null, string | null, Partial<Raderingsrad>])[] = [
    ['en fil som inte är begärd bort', null, original.replace('%s', 'delete_requested_at'), { files_left: 1 }],
    ['en fil som är begärd bort men inte borta', null, original.replace('%s', 'deleted_at'), { files_left: 1 }],
    ['ett tillstånd som gäller', tillstandet("now() + interval '5 minutes'"), tillstandet("now() - interval '1 minute'"), { permits_left: 1 }],
    ['ett köp som ingen vet svaret på', kopet(A.id(916), "state = 'unknown', finished_at = NULL"), null, { purchases_left: 1 }],
    ['ett misslyckat köp med ett nummer', kopet(A.id(916), "state = 'failed', finished_at = now(), provider_task_id = 'uppgift-916'"), null, { purchases_left: 1 }],
    ['ett lyckat köp utan bevis', kopet(A.id(916), "state = 'succeeded', credits_charged = 5"), kopet(A.id(916), bevisat), { purchases_left: 1 }],
    ['dealerns köp utan person', kopet(sen.kop, "provider_task_id = 'uppgift-913'"), kopet(sen.kop, bevisat), { purchases_left: 1 }],
    ['ett jobb som pågår', jobbet(A.jobb.bygge, true), jobbet(A.jobb.bygge, false), { jobs_left: 1 }],
    ['ett köat jobb', `UPDATE studio.jobs SET status = 'queued', finished_at = NULL WHERE id = '${A.id(914)}'`, jobbet(A.id(914), false), { jobs_left: 1 }],
    ['ett jobb med dealern i målet', jobbet(A.id(915), true), jobbet(A.id(915), false), { jobs_left: 1 }],
    ['ett jobb ur dealerns beställning', jobbet(sen.jobb, true), jobbet(sen.jobb, false), { jobs_left: 1 }],
    ['en mapp på en arbetare', mappen(A.jobb.bygge, false), mappen(A.jobb.bygge, true), { workdirs_left: 1 }],
    ['en mapp ur dealerns beställning', mappen(sen.jobb, false), mappen(sen.jobb, true), { workdirs_left: 1 }],
    ['ett utgånget tillstånd utan rad i registret', `DELETE FROM studio.assets WHERE id = '${A.id(917)}'`, null, { permits_left: 1 }],
  ];
  for (const [vad, stall, los, antal] of steg) {
    if (stall) await admin.query(stall);
    const fore = await bild(admin);
    assert.deepEqual(await radera(arbetare, A), kvar(antal), vad);
    const skiljer = Object.keys(skillnad(fore, await bild(admin)));
    assert.deepEqual(skiljer.filter((rad) => !rad.startsWith('publish.games ')), [], vad);
    if (los) await admin.query(los);
  }
  // Gravstenen, som grund/filer skriver den, löser det sista.
  await nyFil(admin, A.id(917), 'personer', A.person, { delete_requested_at: new Date().toISOString(), deleted_at: new Date().toISOString() });
  assert.deepEqual(await radera(arbetare, A), KLAR);
  assert.deepEqual(await lista(admin, 'SELECT id::text AS rad FROM studio.orders WHERE note IS NOT NULL'), [B.bestallning], 'Också den sena dealerns anteckning.');
});

test('en dealer som knöts ihop med sitt underlag raderas hel: namnet töms först när också de publika filerna är borta', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  await laggInPersoner(db.admin);
  const [admin, studio, arbetare] = [db.admin, db.som('studio'), db.som('dealerworker')];
  const ny = await dealerUtanPerson(admin, A, 920, `${A.namn} igen`);
  const underlag = { person_id: A.person, kind: 'image', asset_id: ny.original };
  // Bara underlaget: då hade raderingen tagit originalet och svarat klart, med dealerns namn och publika filer kvar.
  for (const roll of [studio, arbetare]) await assert.rejects(laggIn(roll, 'studio.person_inputs', underlag), nekas('file_person_follows_dealer'));
  assert.deepEqual(await lista(admin, 'SELECT id::text AS rad FROM studio.person_inputs WHERE asset_id = $1', [ny.original]), []);
  await medOppna([studio], async (tx) => {
    await laggIn(tx!, 'studio.person_inputs', underlag);
    await tx!.query('UPDATE studio.dealers SET person_id = $1 WHERE id = $2', [A.person, ny.dealer]);
    await tx!.query('COMMIT');
  });

  const dealerns = [ny.original, ny.dator, ny.telefon].sort();
  const kvarIVyn = (): Promise<string[]> => lista(admin, `SELECT f.asset_id AS rad FROM studio.person_files f JOIN studio.assets a ON a.id = f.asset_id
    WHERE f.person_id = $1 AND a.deleted_at IS NULL ORDER BY 1`, [A.person]);
  const dealern = (): Promise<string[]> => lista(admin, "SELECT concat_ws(' ', label, status) AS rad FROM studio.dealers WHERE id = $1", [ny.dealer]);
  await borjaRadera(admin, A);
  assert.deepEqual(await radera(arbetare, A), kvar({ files_left: ANTAL_FILER + dealerns.length }));
  await taBortFilerna(admin, A);
  assert.deepEqual(await kvarIVyn(), dealerns, 'Arbetaren hittar dealerns filer i vyn, också de publika.');
  for (const [plats, fil] of dealerns.entries()) {
    assert.deepEqual(await radera(arbetare, A), kvar({ files_left: dealerns.length - plats }));
    assert.deepEqual(await dealern(), [`${A.namn} igen draft`], 'Inget töms så länge en fil är kvar.');
    await admin.query('UPDATE studio.assets SET delete_requested_at = now(), deleted_at = now() WHERE id = $1', [fil]);
  }
  assert.deepEqual(await radera(arbetare, A), KLAR);
  assert.deepEqual(await dealern(), ['Raderad dealer retired']);
  assert.deepEqual(await kvarIVyn(), []);
});

test('en scen utan stillbild hittas genom dockan och genom filmdealern', async (t) => {
  const { admin, arbetare } = await medPersoner(t);
  const scener: readonly (readonly [number, Rad])[] = [
    [901, { dealer_id: A.dealer, schedule_id: A.schema, still_asset_id: null }],
    [902, { ...somFilm(1), film_dealer_id: A.filmdealer, still_asset_id: null }],
  ];
  for (const [nr, andrat] of scener) {
    await laggIn(admin, 'studio.scenes', { id: A.id(nr), label: `Scen ${nr}`, created_by: ID.konton.scout });
    await scenversion(admin, 1, { scene_id: A.id(nr), ...andrat });
    await nyttSpel(admin, A.id(nr + 10), scout, `Spel ${nr}`, [A.id(nr)]);
  }
  await borjaRadera(admin, A);
  await taBortFilerna(admin, A);
  assert.deepEqual(await radera(arbetare, A), KLAR);
  for (const [nr] of scener) {
    assert.equal(await spelrad(admin, A.id(nr + 10)), 'paused erasure 3', `scen ${nr}`);
    assert.deepEqual(await lista(admin, "SELECT concat_ws(' ', status, label) AS rad FROM studio.scenes WHERE id = $1", [A.id(nr)]), ['retired Raderad scen']);
  }
});

test('en scen som har bytt till grannens dealer byter bara namn, och grannens utkast och läge är orört', async (t) => {
  const { admin, arbetare } = await medPersoner(t);
  const utkast = { dealerId: B.dealer, ljus: 'kvall' };
  // Ett nytt namn som väntar i utkastet kan bära personens namn, också när dealern är grannens.
  const bytt = await nyScen(admin, 901, [A, B], { ...utkast, namn: `Nya scenen med ${A.namn}` });
  const tillbaka = await nyScen(admin, 902, [B, A], utkast);
  const paVag = await nyScen(admin, 903, [A, B], { dealerId: A.dealer });
  await borjaRadera(admin, A);
  await taBortFilerna(admin, A);
  assert.deepEqual(await radera(arbetare, A), KLAR);
  const scenen = async (id: string): Promise<Rad> =>
    (await admin.query('SELECT label, draft, status, erased_at IS NOT NULL AS tomd, revision::int FROM studio.scenes WHERE id = $1', [id])).rows[0]!;
  assert.deepEqual(await scenen(bytt), { label: 'Raderad scen', draft: utkast, status: 'active', tomd: false, revision: 2 }, 'Bara namnet är borta ur utkastet.');
  const tomd = { label: 'Raderad scen', draft: {}, status: 'retired', tomd: true, revision: 2 };
  assert.deepEqual(await scenen(tillbaka), tomd, 'Den senaste versionen visar personen.');
  assert.deepEqual(await scenen(paVag), { label: 'Raderad scen', draft: {}, status: 'active', tomd: false, revision: 2 }, 'Den låsta versionen visar grannen.');

  // Grannen raderas sedan. Scenerna som redan är tömda är fasta och stoppar inte.
  await borjaRadera(admin, B);
  await taBortFilerna(admin, B);
  assert.deepEqual(await radera(arbetare, B), KLAR);
  for (const id of [bytt, paVag]) assert.deepEqual(await scenen(id), { ...tomd, revision: 3 });
  assert.deepEqual(await scenen(tillbaka), tomd);
});

test('delar två personer ändå en stillbild tas bara den raderades egna spel och scener', async (t) => {
  for (const [p, granne] of [[A, B], [B, A]] as const) {
    const { admin, arbetare } = await medPersoner(t);
    // Spärren nekar raden. Här är den avstängd, så att det är raderingens egen prövning som skyddar grannen.
    await admin.query('ALTER TABLE studio.scene_versions DISABLE TRIGGER scene_still_follows_dealer');
    await scenversion(admin, 2, { scene_id: granne.scen.docka, dealer_id: p.dealer, schedule_id: p.schema, still_asset_id: granne.fil.stillbild });
    const spelen = [granne.spel.scout, granne.spel.utkast, granne.spel.bolagA, granne.spel.bolagB];
    const fore = await Promise.all(spelen.map((id) => spelrad(admin, id)));
    await borjaRadera(admin, p);
    await radera(arbetare, p);
    assert.deepEqual(await Promise.all(spelen.map((id) => spelrad(admin, id))), fore);
    assert.equal(await spelrad(admin, p.spel.scout), 'paused erasure 2');
  }
});

test('ett misslyckat köp utan nummer och en granne med allt kvar stoppar inte', async (t) => {
  const { admin, arbetare } = await medPersoner(t);
  await nyttKop(admin, B, 901);
  await nyttTillstand(admin, B, B.id(902));
  await jobb(admin, 0, { id: B.id(903), person_id: B.person });
  await laggIn(admin, 'studio.job_workdirs', { job_id: B.id(903), worker_id: 'arbetare-1' });
  await nyttKop(admin, A, 901, { id: A.id(901), step: 'steg-9', state: 'failed', provider_task_id: null, credits_charged: null });
  await borjaRadera(admin, A);
  await taBortFilerna(admin, A);
  assert.deepEqual(await radera(arbetare, A), KLAR);
  assert.deepEqual(await lista(admin, 'SELECT id AS rad FROM studio.purchases WHERE provider_erased_at IS NULL AND person_id = $1 ORDER BY 1', [A.person]),
    [A.kop.utanNummer, A.id(901)].sort());
});

test('fel jobb och en person som inte raderas nekas, och inget ändras', async (t) => {
  const { admin, arbetare } = await medPersoner(t);
  const kor = (id: string): Promise<unknown> => admin.query(`UPDATE studio.jobs SET ${KORS} WHERE id = $1`, [id]);
  const nya: readonly (readonly [number, Rad, boolean])[] = [
    [901, { kind: 'radera-person', person_id: A.person }, false],
    [902, { kind: 'bygg-klipp', person_id: A.person }, true],
    [903, { kind: 'radera-person', person_id: B.person }, true],
    [904, { kind: 'radera-person' }, true],
    [905, { kind: 'radera-person', person_id: A.person }, true],
  ];
  for (const [nr, andrat, igang] of nya) {
    await jobb(admin, 0, { id: A.id(nr), ...andrat });
    if (igang) await kor(A.id(nr));
  }
  await admin.query("UPDATE studio.jobs SET status = 'succeeded', finished_at = now() WHERE id = $1", [A.id(905)]);
  await borjaRadera(admin, A);
  await taBortFilerna(admin, A);
  const fore = await bild(admin);
  const fall: readonly (readonly [string, Person, string])[] = [
    ['ett köat jobb', A, A.id(901)], ['ett jobb av en annan typ', A, A.id(902)], ['en annan persons jobb', A, A.id(903)],
    ['ett jobb utan person', A, A.id(904)], ['ett avslutat jobb', A, A.id(905)], ['ett jobb som inte finns', A, A.id(999)],
    ['personens jobb för grannen', B, A.jobb.radera],
  ];
  for (const [vad, person, jobbId] of fall) await assert.rejects(radera(arbetare, person, jobbId), nekas('erase_person_job'), vad);
  await assert.rejects(arbetare.query('SELECT * FROM studio.erase_person(NULL, NULL)'), nekas('erase_person_job'));
  await assert.rejects(radera(arbetare, B, A.id(903)), nekas('erase_person_not_erasing'), 'en aktiv person');
  assert.deepEqual(skillnad(fore, await bild(admin)), {});
});

test('ett anrop efter att allt är klart svarar klart och ändrar inget', async (t) => {
  const { admin, arbetare } = await medPersoner(t);
  await borjaRadera(admin, A);
  await taBortFilerna(admin, A);
  assert.deepEqual(await radera(arbetare, A), KLAR);
  const fore = await bild(admin);
  assert.deepEqual(await radera(arbetare, A), KLAR);
  await assert.rejects(radera(arbetare, A, A.jobb.bygge), nekas('erase_person_job'), 'Svaret kräver fortfarande rätt jobb.');
  assert.deepEqual(skillnad(fore, await bild(admin)), {});
});

test('kommer en fil till mellan anropen töms ingenting förrän den också är borta', async (t) => {
  const { admin, arbetare } = await medPersoner(t);
  await borjaRadera(admin, A);
  await radera(arbetare, A);
  await taBortFilerna(admin, A);
  // En fil som låg i lagret utan rad. Den läggs in som begärd bort.
  await nyFil(admin, A.id(901), 'personer', A.person, { delete_requested_at: new Date().toISOString() });
  const fore = await bild(admin);
  assert.deepEqual(await radera(arbetare, A), kvar({ files_left: 1 }));
  assert.deepEqual(skillnad(fore, await bild(admin)), {});
  await admin.query('UPDATE studio.assets SET deleted_at = now() WHERE id = $1', [A.id(901)]);
  assert.deepEqual(await radera(arbetare, A), KLAR);
});

test('ett spel som lades ut eller öppnades mellan anropen pausas av det andra', async (t) => {
  const { admin, arbetare } = await medPersoner(t);
  await borjaRadera(admin, A);
  await radera(arbetare, A);
  await nyttSpel(admin, A.id(901), scout, `${A.namn} sent`, [A.scen.film]);
  await admin.query("UPDATE publish.games SET status = 'live', paused_by = NULL WHERE id = $1", [A.spel.bolagA]);
  assert.deepEqual(await radera(arbetare, A), kvar({ files_left: ANTAL_FILER }));
  assert.equal(await spelrad(admin, A.id(901)), 'paused erasure 2');
  assert.equal(await spelrad(admin, A.spel.bolagA), 'paused erasure 3');
});

test('grannen går att radera efteråt, med sina egna spel', async (t) => {
  const { admin, arbetare } = await medPersoner(t);
  for (const p of [A, B]) {
    await borjaRadera(admin, p);
    await taBortFilerna(admin, p);
    assert.deepEqual(await radera(arbetare, p), KLAR);
  }
  assert.deepEqual(await lista(admin, 'SELECT status AS rad FROM studio.persons'), ['erased', 'erased']);
  assert.deepEqual(await lista(admin, "SELECT name AS rad FROM publish.games WHERE name ILIKE '%person%'"), []);
  assert.equal((await lista(admin, "SELECT id::text AS rad FROM identity.journal WHERE action = 'person.erased'")).length, 2);
});

test('en person utan dealer, filer och spel blir klar i ett anrop', async (t) => {
  const { admin, arbetare } = await medPersoner(t);
  const id = A.id(901);
  await laggIn(admin, 'studio.persons', { id, slug: 'q7c-p', label: 'Person C', status: 'erasing', created_by: ID.konton.scout });
  await jobb(admin, 0, { id: A.id(902), kind: 'radera-person', person_id: id });
  await admin.query(`UPDATE studio.jobs SET ${KORS} WHERE id = $1`, [A.id(902)]);
  const fore = await bild(admin);
  assert.deepEqual(await radera(arbetare, { ...A, person: id }, A.id(902)), KLAR);
  const { andrat, journal, nytt, borta } = dela(skillnad(fore, await bild(admin)));
  assert.deepEqual([andrat, journal, nytt.length, borta], [{ [`studio.persons ${id}`]: 'erased_at label status' }, [], 1, []]);
});
