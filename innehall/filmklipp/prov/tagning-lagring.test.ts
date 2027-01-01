// Tagningarna, stillbilderna och snitten i databasen, med rollernas riktiga rättigheter. Det som inte hör till dörrarna läggs in
// med superanvändaren. De två sista proven kör två anslutningar mot en riktig PostgreSQL.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, type Rad, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { lasSnitt, lasStillbilder, lasTagning, lasTagningar, sparaSnitt, sparaStillbilder, sparaTagning } from '../lagring.ts';
import type { Snitt, Tagningsuppgift } from '../tagning.ts';

/** Bokstaven gör att inget id är fixturens. */
const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000a${nr}`;
const [DEALER, ANNAN, DOCKA] = [nyttId(701), nyttId(702), nyttId(703)];
const [FILM, FILM_2, DOCKFILM, BILD_1, BILD_2, PUBLIK, BORTA, FEL_SLAG] = [711, 712, 713, 714, 715, 716, 717, 718].map(nyttId) as [
  string, string, string, string, string, string, string, string];
const BESTALLNING = { egen: nyttId(721), annans: nyttId(722) };
const OKAND = nyttId(799);
const av = ID.konton.scout;

const UPPGIFT: Tagningsuppgift = {
  metod: 'filmad-person', kvalitet: null, kamera: 'kamera-1', bordsform: 'halvcirkel', rutor: 200, bilderPerSekund: 24,
  bild: { bredd: 1920, hojd: 1080 }, kort: 'syns-inte', gront: { form: 1, kolumner: 2, rader: 1, farger: [0, 177, 64, 3, 180, 66] },
};
const KOPT: Tagningsuppgift = { ...UPPGIFT, metod: 'genererad-dockfilm', kvalitet: 'prov', kort: 'syns', gront: null };
const NY: Parameters<typeof sparaTagning>[1] = { dealerId: DEALER, bestallningId: null, original: FILM, bearbetad: null, uppgift: UPPGIFT, av };

const snittet = (sista: number): Snitt => ({
  form: 1,
  led: [{
    handling: 'ge-kort', plats: 4, hand: 1, kort: 1, riktning: null, forsta: 0, sista, fran: { namn: 'A1', version: 'v1' },
    till: { namn: 'A1', version: 'v1' }, rorelse: null, knutar: [],
  }],
});

async function laggIn(pool: Databaspool, tabell: string, rad: Rad): Promise<void> {
  const kolumner = Object.keys(rad);
  const platser = kolumner.map((_, nr) => `$${nr + 1}`);
  await pool.query(`INSERT INTO ${tabell} (${kolumner.join(', ')}) VALUES (${platser.join(', ')})`, Object.values(rad));
}
const nyFil = (pool: Databaspool, id: string, andrat: Rad = {}): Promise<void> =>
  laggIn(pool, 'studio.assets', {
    id, kind: 'filmklipp', store: 'blob', path: `prov/film/${id}.mp4`, sha256: 'ab'.repeat(32), bytes: 1, content_type: 'video/mp4', ...andrat,
  });

/** Två filmdealrar med var sin beställning, en docka och filerna. */
async function laggInVarld(admin: Databaspool): Promise<void> {
  await laggInFixtur(admin);
  for (const [id, kind] of [[DEALER, 'film'], [ANNAN, 'film'], [DOCKA, 'docka']] as const) {
    await laggIn(admin, 'studio.dealers', { id, kind, slug: `provdealer-${id.slice(-3)}`, label: 'Provdealer' });
  }
  for (const [id, dealer] of [[BESTALLNING.egen, DEALER], [BESTALLNING.annans, ANNAN]] as const) {
    await laggIn(admin, 'studio.orders', {
      id, request_key: id, dealer_id: dealer, method: 'filma-docka', recipe: '{}', plan_hash: 'ab'.repeat(32), created_by: av,
    });
  }
  for (const id of [FILM, FILM_2, DOCKFILM, BILD_1, BILD_2]) await nyFil(admin, id);
  await nyFil(admin, PUBLIK, { store: 'public' });
  await nyFil(admin, BORTA, { delete_requested_at: new Date() });
  await nyFil(admin, FEL_SLAG, { kind: 'scener' });
}

/** En vanlig transaktion med gott om tid, så att en lastad dator inte ger ett falskt fel. */
const gor = <T>(pool: Databaspool, arbete: (tx: Tx) => Promise<T>): Promise<T> =>
  transaktion(pool, arbete, { granser: { satsMs: 60_000, lasMs: 60_000 } });

async function varld(t: TestContext) {
  const { pool: admin, som } = await nyPglite(t);
  await laggInVarld(admin);
  const [studio, arbetare] = [som('studio'), som('dealerworker')];
  return {
    admin, studio,
    tagning: (andrat: Partial<typeof NY> = {}) => gor(arbetare, (tx) => sparaTagning(tx, { ...NY, ...andrat })),
    bilder: (tagningId: string, ...bilder: readonly (readonly [ruta: number, filId: string])[]) =>
      gor(arbetare, (tx) => sparaStillbilder(tx, { tagningId, bilder: bilder.map(([ruta, filId]) => ({ ruta, filId })) })),
    snitt: (tagningId: string, version: number, snitt = snittet(20), pool = studio) => gor(pool, (tx) => sparaSnitt(tx, { tagningId, version, snitt, av })),
    arbetare,
  };
}

/** Koden, och att felet inte bär något värde. */
const nekas = (arbete: Promise<unknown>, kod: string, vad?: string): Promise<void> =>
  assert.rejects(arbete, (fel: unknown) => {
    assert.ok(fel instanceof SakertFel, `${vad ?? ''} ${String(fel)}`);
    assert.equal(fel.kod, kod, vad);
    assert.equal(fel.message, kod, vad);
    return true;
  }, vad);

test('dealerworkern sparar tagningen, bilderna och det första snittet, och studion läser dem', async (t) => {
  const { studio, arbetare, tagning, bilder, snitt } = await varld(t);
  const { id, utfall } = await tagning();
  assert.equal(utfall, 'ny');
  const kopt = await tagning({ original: FILM_2, bearbetad: DOCKFILM, bestallningId: BESTALLNING.egen, uppgift: KOPT });
  await bilder(id, [40, BILD_2], [0, BILD_1]);
  await snitt(id, 1, snittet(20), arbetare);

  const hel = await lasTagning(studio, { id, dealerId: DEALER });
  assert.ok(hel?.skapad instanceof Date);
  assert.deepEqual(hel, {
    ...UPPGIFT, id, dealerId: DEALER, bestallningId: null, original: FILM, bearbetad: null, skapad: hel.skapad, borttagen: null,
  });
  const alla = await lasTagningar(studio, DEALER);
  assert.deepEqual(alla.map((en) => en.id), [kopt.id, id], 'den nyaste först');
  const { bestallningId, original, bearbetad, metod, kvalitet, kort, gront } = alla[0]!;
  assert.deepEqual([bestallningId, original, bearbetad], [BESTALLNING.egen, FILM_2, DOCKFILM]);
  assert.deepEqual([metod, kvalitet, kort, gront], ['genererad-dockfilm', 'prov', 'syns', null]);
  assert.deepEqual(await lasStillbilder(studio, id), [{ ruta: 0, filId: BILD_1 }, { ruta: 40, filId: BILD_2 }]);
  assert.deepEqual(await lasStillbilder(studio, kopt.id), []);

  await snitt(id, 2, snittet(30));
  assert.deepEqual((await lasSnitt(studio, { tagningId: id }))?.snitt, snittet(30), 'den senaste');
  const forsta = await lasSnitt(studio, { tagningId: id, version: 1 });
  assert.deepEqual([forsta?.version, forsta?.snitt], [1, snittet(20)]);

  assert.equal(await lasTagning(studio, { id, dealerId: ANNAN }), null, 'en annan dealers tagning');
  assert.deepEqual(await lasTagningar(studio, ANNAN), []);
  for (const val of [{ tagningId: kopt.id }, { tagningId: id, version: 3 }, { tagningId: id, version: 0 }, { tagningId: 'x' }]) {
    assert.equal(await lasSnitt(studio, val), null, JSON.stringify(val));
  }
  // Studion lägger aldrig in en tagning, och rollen avgör det.
  await nekas(gor(studio, (tx) => sparaTagning(tx, { ...NY, original: DOCKFILM })), 'otillganglig');
});

test('ett jobb som körs om ger samma tagning, och något annat på samma film är inaktuellt', async (t) => {
  const { admin, tagning, bilder } = await varld(t);
  const { id } = await tagning({ bestallningId: BESTALLNING.egen });
  assert.deepEqual(await tagning({ bestallningId: BESTALLNING.egen, uppgift: structuredClone(UPPGIFT) }), { id, utfall: 'fanns' });
  await nekas(tagning({ bestallningId: BESTALLNING.egen, uppgift: { ...UPPGIFT, rutor: 199 } }), 'inaktuell', 'en annan uppgift');
  await nekas(tagning({ bestallningId: BESTALLNING.egen, uppgift: { ...UPPGIFT, gront: null } }), 'inaktuell', 'en annan mätning');
  await nekas(tagning({ dealerId: ANNAN }), 'inaktuell', 'en annan dealer');
  await nekas(tagning(), 'inaktuell', 'utan beställningen');
  assert.equal((await admin.query('SELECT FROM studio.film_takes')).rows.length, 1);

  await bilder(id, [3, BILD_1]);
  await bilder(id, [3, BILD_1], [4, BILD_2]);
  await nekas(bilder(id, [3, BILD_2]), 'inaktuell', 'en annan bild på samma ruta');
});

test('det som inte finns eller inte hör ihop sparas aldrig', async (t) => {
  const { admin, tagning, bilder, snitt } = await varld(t);
  for (const [vad, andrat] of [
    ['en okänd dealer', { dealerId: OKAND }], ['en annan dealers beställning', { bestallningId: BESTALLNING.annans }],
    ['en okänd beställning', { bestallningId: OKAND }], ['en okänd film', { original: OKAND }], ['en film på väg bort', { original: BORTA }],
    ['en fil av ett annat slag', { original: FEL_SLAG }], ['en okänd dockfilm', { bearbetad: OKAND }],
  ] as const) await nekas(tagning(andrat), 'saknas', vad);
  for (const [vad, andrat] of [
    ['en docka', { dealerId: DOCKA }], ['en publik film', { original: PUBLIK }], ['en publik dockfilm', { bearbetad: PUBLIK }],
    ['samma film två gånger', { bearbetad: FILM }], ['ett id i versaler', { original: FILM.toUpperCase() }],
    ['en uppgift med ett fält för mycket', { uppgift: { ...UPPGIFT, person: 'x' } as Tagningsuppgift }], ['en köpt film utan kvalitet', { uppgift: { ...KOPT, kvalitet: null } }],
  ] as const) await nekas(tagning(andrat), 'ogiltigt', vad);
  assert.equal((await admin.query('SELECT FROM studio.film_takes')).rows.length, 0);

  const { id } = await tagning();
  await nekas(bilder(OKAND, [0, BILD_1]), 'saknas');
  await nekas(bilder(id, [0, BORTA]), 'saknas');
  await nekas(bilder(id, [199, BILD_1], [200, BILD_2]), 'ogiltigt', 'rutan efter filmens sista');
  await nekas(bilder(id, [5, BILD_1], [5, BILD_2]), 'ogiltigt', 'samma ruta två gånger');
  await nekas(bilder(id, [5, PUBLIK]), 'ogiltigt', 'en publik bild');
  assert.equal((await admin.query('SELECT FROM studio.film_take_stills')).rows.length, 0, 'inget av det halva sparas');
  await bilder(id, [199, BILD_1]);

  await nekas(snitt(OKAND, 1), 'saknas');
  await nekas(snitt(id, 1, snittet(200)), 'ogiltigt', 'ett led utanför filmen');
  await nekas(snitt(id, 1, { ...snittet(20), person: 'x' } as Snitt), 'ogiltigt', 'ett trasigt snitt');
  await nekas(snitt(id, 2), 'inaktuell', 'ett hoppat nummer');
  await snitt(id, 1, snittet(199));
  await nekas(snitt(id, 1), 'inaktuell', 'ett taget nummer');
});

test('en borttagen tagning går att läsa men aldrig att skriva på', async (t) => {
  const { studio, tagning, bilder, snitt } = await varld(t);
  const { id } = await tagning();
  await snitt(id, 1);
  await studio.query('UPDATE studio.film_takes SET removed_at = now(), removed_by = $2 WHERE id = $1', [id, av]);
  await nekas(tagning(), 'saknas');
  await nekas(bilder(id, [0, BILD_1]), 'saknas');
  await nekas(snitt(id, 2), 'saknas');
  assert.ok((await lasTagning(studio, { id, dealerId: DEALER }))?.borttagen instanceof Date);
  assert.equal((await lasSnitt(studio, { tagningId: id }))?.version, 1);
});

test('ett snitt som inte längre håller i formatet lämnas aldrig ut', async (t) => {
  const { admin, studio, tagning } = await varld(t);
  const { id } = await tagning();
  // Databasen prövar bara att det är ett objekt.
  await laggIn(admin, 'studio.film_take_cuts', { take_id: id, dealer_id: DEALER, version: 1, cuts: JSON.stringify(snittet(200)), created_by: av });
  await nekas(lasSnitt(studio, { tagningId: id }), 'ogiltigt');
});

test('filerna har dealerns person, och inget sparas om en person som raderas', async (t) => {
  const { admin, tagning, bilder, snitt } = await varld(t);
  const [personA, personB] = [nyttId(731), nyttId(732)];
  const egna = { film: nyttId(741), film2: nyttId(742), bild: nyttId(743) };
  const grannens = nyttId(744);
  for (const [id, label] of [[personA, 'Provperson A'], [personB, 'Provperson B']] as const) {
    await laggIn(admin, 'studio.persons', { id, slug: `person-${id.slice(-3)}`, label, created_by: av });
  }
  await admin.query('UPDATE studio.dealers SET person_id = $2 WHERE id = $1', [ANNAN, personA]);
  for (const id of Object.values(egna)) await nyFil(admin, id, { person_id: personA });
  await nyFil(admin, grannens, { person_id: personB });

  const hos = (original: string) => tagning({ dealerId: ANNAN, original });
  await nekas(hos(FILM), 'ogiltigt', 'en film utan märke');
  await nekas(hos(grannens), 'ogiltigt', 'en annan persons film');
  await nekas(tagning({ original: egna.film }), 'ogiltigt', 'en persons film hos en dealer utan person');
  const { id } = await hos(egna.film);
  await nekas(bilder(id, [0, BILD_1]), 'ogiltigt', 'en bild utan märke');

  await admin.query("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [personA]);
  await nekas(hos(egna.film2), 'ogiltig_data');
  await nekas(bilder(id, [0, egna.bild]), 'ogiltig_data');
  await nekas(snitt(id, 1), 'ogiltig_data');
});

/** Den första är gjord men inte sparad när den andra börjar. Att den andra väntar läses i databasens låskö, aldrig med en paus. */
async function samtidigt<T>(admin: Databaspool, pool: Databaspool, forst: (tx: Tx) => Promise<T>, sedan: (tx: Tx) => Promise<T>) {
  const [gjort, grind] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const forsta = gor(pool, async (tx) => {
    const svar = await forst(tx);
    gjort.resolve();
    await grind.promise;
    return svar;
  });
  await Promise.race([gjort.promise, forsta]);
  const andra = gor(pool, sedan);
  andra.catch(() => undefined);
  const sql = "SELECT FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'";
  for (const slut = Date.now() + 30_000; (await admin.query(sql)).rows.length !== 1; await vanta(10)) {
    assert.ok(Date.now() < slut, 'den andra skulle vänta på den första');
  }
  grind.resolve();
  return Promise.allSettled([forsta, andra]);
}

test('två som sparar samma version samtidigt: den ena vinner, och den andra får inaktuell', async (t) => {
  const { admin, som } = await nyProvdatabas(t);
  await laggInVarld(admin);
  const { id: tagningId } = await gor(som('dealerworker'), (tx) => sparaTagning(tx, NY));
  const spara = (sista: number) => (tx: Tx) => sparaSnitt(tx, { tagningId, version: 1, snitt: snittet(sista), av });
  const [forsta, andra] = await samtidigt(admin, som('studio'), spara(20), spara(30));
  assert.equal(forsta.status, 'fulfilled');
  await nekas(andra.status === 'rejected' ? Promise.reject(andra.reason as Error) : Promise.resolve(), 'inaktuell');
  assert.deepEqual((await admin.query('SELECT version, cuts FROM studio.film_take_cuts')).rows, [{ version: 1, cuts: snittet(20) }]);
});

test('två som sparar samma film samtidigt får samma tagning', async (t) => {
  const { admin, som } = await nyProvdatabas(t);
  await laggInVarld(admin);
  const spara = (tx: Tx) => sparaTagning(tx, NY);
  const [forsta, andra] = await samtidigt(admin, som('dealerworker'), spara, spara);
  assert.ok(forsta.status === 'fulfilled' && andra.status === 'fulfilled');
  assert.deepEqual([forsta.value.utfall, andra.value], ['ny', { id: forsta.value.id, utfall: 'fanns' }]);
});
