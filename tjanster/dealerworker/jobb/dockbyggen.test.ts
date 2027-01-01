// Dockbyggets dörrar i innehall/dockor mot databasen, med rollernas riktiga rättigheter. Paketet får inte ha prov med en databas, så
// proven ligger här, hos den som ska köra stegen. Databasens egna regler provas i grund/databas/prov/schema-dockbygge.test.ts. De två
// sista proven kör två anslutningar mot en riktig PostgreSQL.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, type Rad, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { lasBygge, lasByggen, sparaByggfil, stangBygge, startaBygge, valjByggfil } from '@scout/innehall-dockor/lagring';
import { lamnaSamtycke } from '@scout/innehall-personer/lagring';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';

type Nytt = Parameters<typeof startaBygge>[1];
type Nyfil = Parameters<typeof sparaByggfil>[1];

/** Bokstaven gör att inget id är fixturens. */
const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000a${nr}`;
const [RIGG, RIGG_2, OKAND] = [nyttId(601), nyttId(602), nyttId(699)];
const [PERSON_A, PERSON_B] = [nyttId(611), nyttId(612)];
/** En påhittad docka utan person, en docka av Provperson A, en av Provperson B som aldrig har sagt ja, en film och en ur bruk. */
const [DOCKA, PERSONDOCKA, UTAN_JA, FILM, UR_BRUK] = [621, 622, 623, 624, 625].map(nyttId) as [string, string, string, string, string];
const [JOBB, JOBB_2] = [nyttId(631), nyttId(632)];
const [YTA, YTA_2, KROPP, PUBLIK, BORTA, BILD] = [641, 642, 643, 645, 646, 647].map(nyttId) as [
  string, string, string, string, string, string];
/** Filer med Provperson A:s märke, och en med Provperson B:s. */
const [FRAM, FRAM_2, BAK, MATNING, PERSONYTA, GRANNENS] = [651, 652, 653, 654, 655, 656].map(nyttId) as [string, string, string, string, string, string];
const [av, annan] = [ID.konton.scout, ID.konton.aAdmin];

const NYTT: Nytt = { dealerId: DOCKA, kalla: 'yta', riggId: RIGG, handprofil: 'grund', av, nu: new Date() };
const UNDERLAG: Nytt = { ...NYTT, dealerId: PERSONDOCKA, kalla: 'underlag' };

async function laggIn(pool: Databaspool, tabell: string, rad: Rad): Promise<void> {
  const kolumner = Object.keys(rad);
  await pool.query(`INSERT INTO ${tabell} (${kolumner.join(', ')}) VALUES (${kolumner.map((_, nr) => `$${nr + 1}`).join(', ')})`, Object.values(rad));
}

/** En vanlig transaktion med gott om tid, så att en lastad dator inte ger ett falskt fel. */
const gor = <T>(pool: Databaspool, arbete: (tx: Tx) => Promise<T>): Promise<T> =>
  transaktion(pool, arbete, { granser: { satsMs: 60_000, lasMs: 60_000 } });

/** Riggarna, personerna, dealrarna, jobben och filerna. Provperson A har sagt ja, med en bevisfil. Jaet räknas från NYTT.nu: klockan kan ha gått långt. */
async function laggInVarld(admin: Databaspool, studio: Databaspool): Promise<void> {
  await laggInFixtur(admin);
  const fil = (id: string, kind: string, content_type: string, andrat: Rad = {}): Promise<void> =>
    laggIn(admin, 'studio.assets', { id, kind, store: 'blob', path: `prov/bygge/${id}`, sha256: 'ab'.repeat(32), bytes: 1, content_type, ...andrat });
  await fil(nyttId(600), 'rigg', 'application/json', { store: 'repo' });
  for (const id of [RIGG, RIGG_2]) await laggIn(admin, 'studio.rigs', { id, name: `provrigg-${id.slice(-3)}`, joints: 46, morphs: 51, definition_asset_id: nyttId(600) });
  for (const [id, label] of [[PERSON_A, 'Provperson A'], [PERSON_B, 'Provperson B']] as const) {
    await laggIn(admin, 'studio.persons', { id, slug: `person-${id.slice(-3)}`, label, created_by: av });
  }
  for (const [id, andrat] of [
    [DOCKA, {}], [PERSONDOCKA, { person_id: PERSON_A }], [UTAN_JA, { person_id: PERSON_B }], [FILM, { kind: 'film' }], [UR_BRUK, { status: 'retired' }],
  ] as const) await laggIn(admin, 'studio.dealers', { id, kind: 'docka', slug: `provdealer-${id.slice(-3)}`, label: 'Provdealer', ...andrat });
  for (const id of [JOBB, JOBB_2]) {
    await laggIn(admin, 'studio.jobs', { id, kind: 'provjobb', payload: '{}', target_key: `dealer/${id}`, max_attempts: 3, lease_seconds: 60, created_by: av });
  }
  const glb = 'model/gltf-binary';
  for (const id of [YTA, YTA_2, KROPP]) await fil(id, 'dockor', glb);
  await fil(PUBLIK, 'dockor', glb, { store: 'public' });
  await fil(BORTA, 'dockor', glb, { delete_requested_at: new Date() });
  await fil(BILD, 'dockor', 'image/png');
  const mark = { person_id: PERSON_A };
  for (const id of [FRAM, FRAM_2, BAK]) await fil(id, 'personer', 'image/webp', mark);
  await fil(MATNING, 'personer', 'application/json', mark);
  await fil(PERSONYTA, 'dockor', glb, mark);
  await fil(GRANNENS, 'personer', 'image/webp', { person_id: PERSON_B });
  const bevisFilId = nyttId(661);
  await fil(bevisFilId, 'personer', 'application/pdf', mark);
  await gor(studio, (tx) => lamnaSamtycke(tx, {
    personId: PERSON_A, samtycke: 'bygga-och-visa', textversion: 'prov-1', satt: 'papper', bevisFilId, kontoId: av, nu: new Date(NYTT.nu.getTime() - 60_000),
  }));
}

/** Dörrarna som den roll som kör dem i drift: studion startar, väljer och stänger, och dealerworkern sparar stegens filer. */
function dorrarna(studio: Databaspool, arbetare: Databaspool) {
  return {
    starta: (andrat: Partial<Nytt> = {}, pool = studio) => gor(pool, (tx) => startaBygge(tx, { ...NYTT, ...andrat })),
    spara: (byggId: string, slag: Nyfil['slag'], filId: string, andrat: Partial<Nyfil> = {}, pool = arbetare) =>
      gor(pool, (tx) => sparaByggfil(tx, { byggId, slag, vy: null, filId, jobbId: null, ...andrat })),
    valj: (byggId: string, byggfilId: string, vem = av, pool = studio) => gor(pool, (tx) => valjByggfil(tx, { byggId, byggfilId, av: vem })),
    stang: (byggId: string, pool = studio) => gor(pool, (tx) => stangBygge(tx, byggId)),
    /** De valda filerna, sorterade. */
    valda: async (byggId: string) => (await lasBygge(studio, byggId))!.filer.filter(({ vald }) => vald).map(({ filId }) => filId).sort(),
  };
}

async function varld(t: TestContext) {
  const { pool: admin, som } = await nyPglite(t);
  const [studio, arbetare] = [som('studio'), som('dealerworker')];
  await laggInVarld(admin, studio);
  const antal = async (tabell: 'doll_builds' | 'doll_build_files') => (await admin.query(`SELECT FROM studio.${tabell}`)).rows.length;
  return { admin, som, studio, arbetare, antal, ...dorrarna(studio, arbetare) };
}

/** Koden, och att felet inte bär något värde: högst namnet på ett fält. */
const nekas = (arbete: Promise<unknown>, kod: string, vad?: string): Promise<void> =>
  assert.rejects(arbete, (fel: unknown) => {
    assert.ok(fel instanceof SakertFel, `${vad ?? ''} ${String(fel)}`);
    assert.equal(fel.kod, kod, vad);
    assert.match(fel.message, /^[a-z_]+(?:: [a-zA-Z]+)?$/, vad);
    return true;
  }, vad);

test('studion startar, båda rollerna sparar filer, och bygget går att läsa', async (t) => {
  const { studio, arbetare, starta, spara, valj, valda, stang } = await varld(t);
  const { id, utfall } = await starta();
  assert.equal(utfall, 'ny');
  const yta = await spara(id, 'yta', YTA, {}, studio);
  const kropp = await spara(id, 'kropp', KROPP, { jobbId: JOBB });
  assert.deepEqual([yta.utfall, kropp.utfall], ['ny', 'ny']);
  await valj(id, yta.id);

  const bygget = await lasBygge(arbetare, id);
  assert.ok(bygget?.skapad instanceof Date);
  const [nyast, forst] = bygget.filer;
  assert.deepEqual(bygget, {
    id, dealerId: DOCKA, personId: null, kalla: 'yta', riggId: RIGG, handprofil: 'grund', skapad: bygget.skapad, stangt: null,
    filer: [
      { id: kropp.id, slag: 'kropp', vy: null, filId: KROPP, jobbId: JOBB, skapad: nyast!.skapad, vald: false },
      { id: yta.id, slag: 'yta', vy: null, filId: YTA, jobbId: null, skapad: forst!.skapad, vald: true },
    ],
  });

  const personens = await starta(UNDERLAG);
  const fram = await spara(personens.id, 'vy', FRAM, { vy: 'fram' }, studio);
  await spara(personens.id, 'matning', MATNING, { jobbId: JOBB });
  await spara(personens.id, 'yta', PERSONYTA);
  await valj(personens.id, fram.id);
  assert.deepEqual(await valda(personens.id), [FRAM]);
  const deras = await lasBygge(studio, personens.id);
  assert.deepEqual([deras?.kalla, deras?.personId, deras?.filer.map(({ slag, vy }) => [slag, vy])], [
    'underlag', PERSON_A, [['yta', null], ['matning', null], ['vy', 'fram']],
  ]);

  await stang(id);
  const nasta = await starta();
  assert.deepEqual((await lasByggen(studio, DOCKA)).map((ett) => [ett.id, ett.stangt === null, ett.filer.length]), [[nasta.id, true, 0], [id, false, 2]]);
  assert.deepEqual(await lasByggen(studio, FILM), []);
  assert.deepEqual(await lasByggen(studio, 'x'), []);
  for (const okant of [OKAND, 'x']) assert.equal(await lasBygge(studio, okant), null);
});

test('en dealer har ett öppet bygge: samma en gång till ger samma, och ett annat väntar tills det är stängt', async (t) => {
  const { antal, starta, stang } = await varld(t);
  const { id } = await starta();
  assert.deepEqual(await starta({ av: annan }), { id, utfall: 'fanns' });
  await nekas(starta({ riggId: RIGG_2 }), 'inaktuell', 'en annan rigg');
  await nekas(starta({ handprofil: 'annan-1' }), 'inaktuell', 'en annan handprofil');
  const personens = await starta(UNDERLAG);
  await nekas(starta({ ...UNDERLAG, kalla: 'yta' }), 'inaktuell', 'en annan källa');
  assert.notEqual(personens.id, id);
  await stang(id);
  const nasta = await starta({ riggId: RIGG_2 });
  assert.deepEqual([nasta.utfall, nasta.id === id, await antal('doll_builds')], ['ny', false, 3]);
});

test('ett bygge som inte går att göra startar aldrig', async (t) => {
  const { admin, antal, starta } = await varld(t);
  for (const [kod, vad, andrat] of [
    ['ogiltigt', 'en filmdealer', { dealerId: FILM }], ['ogiltigt', 'underlag utan person', { kalla: 'underlag' }],
    ['ogiltigt', 'en okänd källa', { kalla: 'surface' as 'yta' }], ['ogiltigt', 'en handprofil i versaler', { handprofil: 'Grund' }],
    ['ogiltigt', 'ingen handprofil', { handprofil: '' }], ['ogiltigt', 'ett id i versaler', { dealerId: DOCKA.toUpperCase() }],
    ['ogiltigt', 'en rigg som inte är ett id', { riggId: 'rigg' }], ['inaktuell', 'en dealer ur bruk', { dealerId: UR_BRUK }],
    ['saknas', 'en okänd dealer', { dealerId: OKAND }], ['saknas', 'en okänd rigg', { riggId: OKAND }],
    ['samtycke_saknas', 'en person som inte har sagt ja', { dealerId: UTAN_JA }],
    ['samtycke_saknas', 'ett ja som lämnas senare', { ...UNDERLAG, nu: new Date(Date.now() - 3_600_000) }],
  ] as const) await nekas(starta(andrat), kod, vad);

  await admin.query('UPDATE studio.person_consents SET withdrawn_at = now() WHERE person_id = $1', [PERSON_A]);
  for (const kalla of ['yta', 'underlag'] as const) await nekas(starta({ ...UNDERLAG, kalla }), 'samtycke_saknas', `ett återkallat ja, ${kalla}`);
  await admin.query("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [PERSON_A]);
  await nekas(starta(UNDERLAG), 'person_raderas');
  assert.equal(await antal('doll_builds'), 0);
});

test('ett steg som körs om ger samma rad, och något annat på samma fil är inaktuellt', async (t) => {
  const { antal, starta, spara } = await varld(t);
  const { id } = await starta(UNDERLAG);
  const fram = await spara(id, 'vy', FRAM, { vy: 'fram', jobbId: JOBB });
  assert.deepEqual(await spara(id, 'vy', FRAM, { vy: 'fram', jobbId: JOBB }), { id: fram.id, utfall: 'fanns' });
  await nekas(spara(id, 'vy', FRAM, { vy: 'bak', jobbId: JOBB }), 'inaktuell', 'en annan vinkel');
  await nekas(spara(id, 'vy', FRAM, { vy: 'fram', jobbId: JOBB_2 }), 'inaktuell', 'ett annat jobb');
  await nekas(spara(id, 'vy', FRAM, { vy: 'fram' }), 'inaktuell', 'utan jobbet');
  await nekas(spara(id, 'matning', FRAM, { jobbId: JOBB }), 'inaktuell', 'ett annat slag');
  assert.equal(await antal('doll_build_files'), 1);
});

test('en fil som inte hör dit sparas aldrig', async (t) => {
  const { admin, antal, starta, spara, valj } = await varld(t);
  const { id } = await starta();
  for (const [kod, vad, slag, filId, andrat] of [
    ['ogiltigt', 'en publik fil', 'yta', PUBLIK, {}], ['ogiltigt', 'en bild som yta', 'yta', BILD, {}],
    ['ogiltigt', 'en yta med en vinkel', 'yta', YTA, { vy: 'fram' }], ['ogiltigt', 'ett okänt slag', 'hel' as 'yta', YTA, {}],
    ['ogiltigt', 'en vy hos en dealer utan person', 'vy', FRAM, { vy: 'fram' }], ['ogiltigt', 'en mätning hos en dealer utan person', 'matning', MATNING, {}],
    ['ogiltigt', 'en persons yta hos en dealer utan person', 'yta', PERSONYTA, {}], ['ogiltigt', 'ett jobb som inte är ett id', 'yta', YTA, { jobbId: 'x' }],
    ['saknas', 'en fil på väg bort', 'yta', BORTA, {}], ['saknas', 'en okänd fil', 'yta', OKAND, {}], ['saknas', 'en persons bild som yta', 'yta', FRAM, {}],
    ['saknas', 'ett okänt bygge', 'yta', YTA, { byggId: OKAND }], ['konflikt', 'ett okänt jobb', 'yta', YTA, { jobbId: OKAND }],
  ] as const) await nekas(spara(id, slag, filId, andrat), kod, vad);

  const personens = (await starta(UNDERLAG)).id;
  await nekas(spara(personens, 'vy', FRAM), 'ogiltigt', 'en vy utan vinkel');
  await nekas(spara(personens, 'vy', GRANNENS, { vy: 'fram' }), 'ogiltigt', 'en annan persons bild');
  await nekas(spara(personens, 'yta', YTA), 'ogiltigt', 'en yta utan personens märke');
  await nekas(spara(personens, 'matning', FRAM), 'ogiltigt', 'en bild som mätning');
  assert.equal(await antal('doll_build_files'), 0);

  const fram = await spara(personens, 'vy', FRAM, { vy: 'fram' });
  await admin.query("UPDATE studio.persons SET status = 'erasing' WHERE id = $1", [PERSON_A]);
  await nekas(spara(personens, 'vy', BAK, { vy: 'bak' }), 'ogiltigt', 'en person som raderas');
  await nekas(valj(personens, fram.id), 'ogiltigt', 'ett val om en person som raderas');
  assert.equal(await antal('doll_build_files'), 1);
});

test('det senaste valet gäller, ett per vinkel, och samma val en gång till ändrar varken vem eller när', async (t) => {
  const { admin, studio, starta, spara, valj, valda } = await varld(t);
  const { id } = await starta(UNDERLAG);
  const [fram, fram2, bak, yta] = [
    await spara(id, 'vy', FRAM, { vy: 'fram' }), await spara(id, 'vy', FRAM_2, { vy: 'fram' }), await spara(id, 'vy', BAK, { vy: 'bak' }), await spara(id, 'yta', PERSONYTA),
  ];
  for (const fil of [fram, bak, yta]) await valj(id, fil.id);
  await valj(id, fram2.id);
  assert.deepEqual(await valda(id), [FRAM_2, BAK, PERSONYTA]);

  const valet = async () => (await admin.query('SELECT chosen_at, chosen_by FROM studio.doll_build_files WHERE id = $1', [fram2.id])).rows;
  const fore = await valet();
  await valj(id, fram2.id, annan);
  assert.deepEqual(await valet(), fore);

  const matning = await spara(id, 'matning', MATNING);
  await nekas(valj(id, matning.id), 'ogiltigt', 'en mätning');
  await nekas(valj(id, OKAND), 'saknas', 'en okänd fil');
  await nekas(valj(OKAND, fram.id), 'saknas', 'ett okänt bygge');
  await nekas(valj((await starta()).id, fram.id), 'saknas', 'en fil i ett annat bygge');
  await admin.query('UPDATE studio.assets SET delete_requested_at = now() WHERE id = ANY ($1::uuid[])', [[FRAM, BAK]]);
  await nekas(valj(id, fram.id), 'saknas', 'en fil på väg bort');
  assert.deepEqual(await valda(id), [FRAM_2, PERSONYTA], 'en fil på väg bort är inte med');
  assert.equal((await lasByggen(studio, PERSONDOCKA))[0]?.filer.length, 3);
});

test('ett stängt bygge tar emot en sen fil men inget val, och stängs bara en gång', async (t) => {
  const { studio, starta, spara, valj, stang, valda } = await varld(t);
  const { id } = await starta();
  const yta = await spara(id, 'yta', YTA);
  await valj(id, yta.id);
  await stang(id);
  const stangt = (await lasBygge(studio, id))?.stangt;
  assert.ok(stangt instanceof Date);
  const sen = await spara(id, 'yta', YTA_2, { jobbId: JOBB });
  assert.equal(sen.utfall, 'ny');
  await nekas(valj(id, sen.id), 'inaktuell');
  assert.deepEqual(await valda(id), [YTA]);
  await stang(id);
  assert.deepEqual((await lasBygge(studio, id))?.stangt, stangt);
  await nekas(stang(OKAND), 'saknas');
  await nekas(stang('x'), 'ogiltigt');
});

test('dealerworkern startar, väljer och stänger inget, och webben och spelservern når inget av det', async (t) => {
  const { som, arbetare, antal, starta, spara, valj, stang, valda } = await varld(t);
  const { id } = await starta();
  const yta = await spara(id, 'yta', YTA);
  await nekas(starta(UNDERLAG, arbetare), 'otillganglig');
  await nekas(valj(id, yta.id, av, arbetare), 'otillganglig');
  await nekas(stang(id, arbetare), 'otillganglig');
  for (const roll of ['webb', 'spelserver'] as const) {
    const pool = som(roll);
    await nekas(lasBygge(pool, id), 'otillganglig', roll);
    await nekas(lasByggen(pool, DOCKA), 'otillganglig', roll);
    await nekas(starta(UNDERLAG, pool), 'otillganglig', roll);
    await nekas(spara(id, 'kropp', KROPP, {}, pool), 'otillganglig', roll);
    await nekas(valj(id, yta.id, av, pool), 'otillganglig', roll);
    await nekas(stang(id, pool), 'otillganglig', roll);
  }
  assert.deepEqual([await antal('doll_builds'), await antal('doll_build_files'), await valda(id)], [1, 1, []]);
});

/** Den första är gjord men inte sparad när den andra börjar. Att den andra väntar läses i databasens låskö, aldrig med en paus. */
async function samtidigt<T>(admin: Databaspool, pool: Databaspool, forst: (tx: Tx) => Promise<T>, sedan: (tx: Tx) => Promise<T>): Promise<[T, T]> {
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
  return Promise.all([forsta, andra]);
}

test('två som startar samtidigt får samma bygge', async (t) => {
  const { admin, som } = await nyProvdatabas(t);
  const studio = som('studio');
  await laggInVarld(admin, studio);
  const starta = (tx: Tx) => startaBygge(tx, UNDERLAG);
  const [forsta, andra] = await samtidigt(admin, studio, starta, starta);
  assert.deepEqual([forsta.utfall, andra], ['ny', { id: forsta.id, utfall: 'fanns' }]);
  assert.equal((await admin.query('SELECT FROM studio.doll_builds')).rows.length, 1);
});

test('två val samtidigt ger ett val: det senaste', async (t) => {
  const { admin, som } = await nyProvdatabas(t);
  const studio = som('studio');
  await laggInVarld(admin, studio);
  const { starta, spara, valda } = dorrarna(studio, som('dealerworker'));
  const byggId = (await starta(UNDERLAG)).id;
  const [fram, fram2] = [await spara(byggId, 'vy', FRAM, { vy: 'fram' }), await spara(byggId, 'vy', FRAM_2, { vy: 'fram' })];
  const valj = (byggfilId: string) => (tx: Tx) => valjByggfil(tx, { byggId, byggfilId, av });
  await samtidigt(admin, studio, valj(fram.id), valj(fram2.id));
  assert.deepEqual(await valda(byggId), [FRAM_2]);
});
