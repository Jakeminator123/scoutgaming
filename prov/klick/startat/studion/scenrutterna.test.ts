// Studions sju rutter för scener, mot en riktig databas: node --test prov/klick/startat/studion/scenrutterna.test.ts
// Det är rutternas egna filer som körs, genom studions egen miljo.ts och som rollen studio, med riktiga inloggningar. Varken
// webben, studion eller Chrome startas. Reglerna i lagringen provas i innehall/scener. Här provas vem som kommer in, det som
// rutterna tar emot och det de svarar. Stegen för Lägg ut och förkontrollen ligger i lagg-ut-rutterna.ts.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import process from 'node:process';
import { after, test, type TestContext } from 'node:test';
import tls from 'node:tls';
import { pathToFileURL } from 'node:url';
import { type Databaspool, skapaPool, transaktion, type Tx } from '@scout/grund-databas';
import { registreraFil } from '@scout/grund-filer';
import { filsokvag } from '@scout/grund-filer/format';
import { type Rutt, skapaApp, type Yta } from '@scout/grund-konton';
import { aterkallaScen, lasSpelMedScen, type Scenprov, type SpelMedScen } from '@scout/grund-publicering';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { sparaBord } from '@scout/innehall-bord/lagring';
import { lasDealernsRorelser } from '@scout/innehall-rorelsescheman/lagring';
import { lasDockansLista } from '@scout/innehall-scener/lagring';
import { bordMedFil } from '@scout/innehall-scener/rader';
import { ID, INLOGGNING, laggInFixtur, PROVLOSENORD } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import { kravEgenDator, startaDatabas } from '../../startprogram/databasen.ts';
import { loggaInMed } from '../../startprogram/spelen.ts';
import { KLART, laggInDealern, oppnaBildlagret, osparad, provbild, skapaSteg } from './lagg-ut-rutterna.ts';

// Databasen och studions egen miljö ------------------------------------------------------------------------------

const databas = await startaDatabas();
const pooler: Databaspool[] = [];
const nyPool = (adress: string): Databaspool => {
  const pool = skapaPool({ adress: kravEgenDator(adress), ca: databas.ca, max: 2, namn: 'prov' });
  pooler.push(pool);
  return pool;
};
after(async () => {
  for (const pool of pooler) await pool.end();
  await databas.stang();
  await bildlagret.stang();
});
const bildlagret = await oppnaBildlagret();
const [admin, webbens] = [nyPool(databas.migrator), nyPool(databas.webb)];
/** Ingen server lyssnar här: rutterna anropas direkt. */
const URSPRUNG = 'http://localhost:4800';

await laggInFixtur(admin);
// Två konton till hos Scout, med samma lösenord som fixturens: en utvecklare, och en chef som inte har utvecklarens vy.
for (const [roll, namn] of [['developer', 'utvecklare-prov'], ['chief', 'chef-prov']]) {
  await admin.query(
    `WITH ny AS (
       INSERT INTO identity.accounts (role, display_name, password_salt, password_hash)
       SELECT $2, 'Extra prov', a.password_salt, a.password_hash FROM identity.accounts a WHERE a.id = $1 RETURNING id
     ) INSERT INTO identity.account_logins (name_key, account_id, kind) SELECT $3, id, 'name' FROM ny`,
    [ID.konton.scout, roll, namn],
  );
}

await laggInDealern(databas);

// Före importen av rutterna: de läser adressen en gång, och poolen tar Nodes egna certifikat.
tls.setDefaultCACertificates([...tls.getCACertificates('default'), databas.ca]);
for (const namn of ['VERCEL', 'VERCEL_PROJECT_PRODUCTION_URL', 'PORT']) delete process.env[namn];
Object.assign(process.env, { PUBLIK_ADRESS: URSPRUNG, STUDIO_DATABAS_URL: kravEgenDator(databas.studio), ...bildlagret.miljo });

// Studion är inget paket som andra läser. Därför laddas filerna, och dörrarna står här en gång till. Varje sökväg står hel, så att
// verktyg/ciplan.ts ser den.
const ladda = async <T>(fil: string): Promise<T> => (await import(pathToFileURL(fil).href)) as T;
const { pool: studionsPool } = await ladda<{ pool(): Databaspool }>(join(import.meta.dirname, '../../../../ytor/studio/miljo.ts'));
pooler.push(studionsPool());
const { POST: NY } = await ladda<{ POST: Rutt }>(join(import.meta.dirname, '../../../../ytor/studio/app/api/scener/route.ts'));
const { PUT: SPARA } = await ladda<{ PUT: Rutt }>(join(import.meta.dirname, '../../../../ytor/studio/app/api/scener/[scen]/route.ts'));
const SPARAD = await ladda<{ GET: Rutt; HEAD: Rutt }>(join(import.meta.dirname, '../../../../ytor/studio/app/api/scener/[scen]/sparad/route.ts'));
const { POST: LAGET } = await ladda<{ POST: Rutt }>(join(import.meta.dirname, '../../../../ytor/studio/app/api/scener/[scen]/lage/route.ts'));
const { POST: KOLLA } = await ladda<{ POST: Rutt }>(join(import.meta.dirname, '../../../../ytor/studio/app/api/scener/[scen]/forkontroll/route.ts'));
const { POST: LAGG_UT } = await ladda<{ POST: Rutt }>(join(import.meta.dirname, '../../../../ytor/studio/app/api/scener/[scen]/lagg-ut/route.ts'));
const { POST: BILDEN } = await ladda<{ POST: Rutt }>(join(import.meta.dirname, '../../../../ytor/studio/app/api/scener/[scen]/stillbild/route.ts'));
const { PUT: VALJ } = await ladda<{ PUT: Rutt }>(join(import.meta.dirname, '../../../../ytor/studio/app/api/klippval/route.ts'));
type Spelrad = { bolag: string; namn: string; bordetByts: boolean };
/** Steget som rör spelen. Rutten lägger inte ut film än, så där provas det direkt. */
const SPELSTEGET = await ladda<{
  lasDeValda(tx: Tx, valda: readonly string[], medSpel: readonly string[]): Promise<readonly unknown[]>;
  lasFoljder(tx: Tx, spelen: readonly SpelMedScen[], scenprov: Scenprov): Promise<Spelrad[]>;
  laggPaSpelen(tx: Tx, aktor: unknown, val: object): Promise<{ spel: Spelrad[]; scoutspel: string | null; nytt: boolean }>;
}>(join(import.meta.dirname, '../../../../ytor/studio/lagg-ut/spelen.ts'));

// Kontona och anropen --------------------------------------------------------------------------------------------

const app = skapaApp({
  ursprung: URSPRUNG, pool: async () => webbens, mejl: null, lankvag: '/lank', sidor: [{ vag: '/lank', sok: ['t'] }], klientadress: () => null,
});
const NAMN = { ...INLOGGNING, utvecklare: 'utvecklare-prov', chef: 'chef-prov' };
type Vem = keyof typeof NAMN;
const YTAN: Partial<Record<Vem, Yta>> = { scout: 'scout', utvecklare: 'scout', chef: 'scout', a1: 'player' };
const kakor = new Map<Vem, Promise<string>>();
/** En inloggning per konto. Kakan stannar i minnet. */
const kakaFor = (vem: Vem): Promise<string> => {
  const inne = kakor.get(vem) ?? loggaInMed(app, { namn: NAMN[vem], losenord: PROVLOSENORD }, YTAN[vem] ?? 'operator')
    .then((svaret) => svaret.headers.getSetCookie().map((kaka) => kaka.split(';')[0]).join('; '));
  kakor.set(vem, inne);
  return inne;
};

/** Står i varje scennamn i provet, så att det går att leta efter. */
const DOLT = 'Provnamn';
/** Statusen, och hela svaret utan begärans id. En kropp som är text skickas som den är. */
async function anropa(rutt: Rutt, metod: string, vag: string, vem: Vem | null, kropp?: unknown): Promise<[status: number, svar: unknown]> {
  const svaret = await rutt(new Request(`${URSPRUNG}/api/scener${vag}`, {
    method: metod,
    headers: { cookie: vem ? await kakaFor(vem) : '', ...(kropp !== undefined && { origin: URSPRUNG, 'content-type': 'application/json' }) },
    ...(kropp !== undefined && { body: typeof kropp === 'string' ? kropp : JSON.stringify(kropp) }),
  }), { params: Promise.resolve({ ...(vag && { scen: vag.split('/')[1]! }) }) });
  const texten = await svaret.text();
  const { begaran: _, ...resten } = JSON.parse(texten) as Record<string, unknown>;
  // Bara krocken och ett ja bär scenen. En brist är en mening, utan namn och id.
  if (svaret.status !== 200 && resten.kod !== 'krock') {
    assert.ok(!texten.includes(DOLT), `namnet står i ett nej: ${svaret.status}`);
    assert.doesNotMatch(JSON.stringify(resten), /[0-9a-f]{8}-|Bolag [A-Z]/);
    assert.deepEqual(Object.keys(resten), resten.kod === 'ofullstandig' ? ['kod', 'brister'] : ['kod']);
  }
  return [svaret.status, resten];
}
type Vems = Vem | null;
const ny = (vem: Vems, kropp: unknown) => anropa(NY, 'POST', '', vem, kropp);
const spara = (vem: Vems, id: string, kropp: unknown) => anropa(SPARA, 'PUT', `/${id}`, vem, kropp);
const sparad = (vem: Vems, id: string, metod: 'GET' | 'HEAD' = 'GET') => anropa(SPARAD[metod], metod, `/${id}/sparad`, vem);
const lagg = (vem: Vems, id: string, kropp: unknown) => anropa(LAGET, 'POST', `/${id}/lage`, vem, kropp);
const kolla = (vem: Vems, id: string, kropp: unknown) => anropa(KOLLA, 'POST', `/${id}/forkontroll`, vem, kropp);
const laggUt = (vem: Vems, id: string, kropp: unknown) => anropa(LAGG_UT, 'POST', `/${id}/lagg-ut`, vem, kropp);

const laggBild = (vem: Vems, id: string, kropp: unknown) => anropa(BILDEN, 'POST', `/${id}/stillbild`, vem, kropp);

const UTKAST = { dealer: 'docka', bakgrund: 'farg-1a2b3c', bord: 'grafit', sko: 'sko', slask: 'slask' };
const nyScen = () => ({ id: randomUUID(), namn: `${DOLT} ett`, utkast: UTKAST });
const sparningen = (revision = 1, bord = 'vinrod') => ({ namn: `${DOLT} två`, utkast: { ...UTKAST, bord }, revision });
const nej = (status: number, kod: string) => [status, { kod }];
/** De som inte kommer in, och svaret de får på allt. */
const UTANFOR: readonly [Vems, unknown[]][] = [
  [null, nej(401, 'ej_inloggad')], ['a1', nej(401, 'ej_inloggad')], ['aAdmin', nej(401, 'ej_inloggad')], ['bLasare', nej(401, 'ej_inloggad')], ['chef', nej(403, 'nekad')],
];

/** Tabellerna som rutterna skriver i eller kunde ha skrivit i. Bara Lägg ut skriver i någon annan än studio.scenes. */
const TABELLER = [
  'studio.scenes', 'studio.scene_versions', 'studio.table_designs', 'studio.backgrounds', 'studio.table_props', 'studio.film_dealer_versions',
  'studio.motion_schedules', 'studio.motion_schedule_items',
  'publish.operator_scenes', 'publish.games', 'publish.game_versions', 'publish.game_addresses', 'identity.journal', 'studio.assets',
];
const allt = async (): Promise<unknown> => (await admin.query(TABELLER.map((tabell) =>
  `SELECT '${tabell}' AS tabell, count(*)::int AS rader, md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS avtryck FROM ${tabell} t`).join(' UNION ALL '))).rows;
/** Raderna som rutterna skriver på standard error. */
function medLogg(t: TestContext): () => string {
  const logg = t.mock.method(console, 'error', () => {});
  return () => logg.mock.calls.map(({ arguments: delar }) => delar.join(' ')).join('\n');
}

// Lägg ut --------------------------------------------------------------------------------------------------------

const { scout, a, b, avstangt } = ID.bolag;
/** Ett tryck på Lägg ut, med en egen nyckel. */
const tryck = (bolag: readonly string[], revision = 1) => ({ nyckel: randomUUID(), revision, bolag, aterkallade: {} });
/** Ett tryck från en sida som är läst nu: det bär när scenen togs bort från de valda bolagen. */
async function lastTryck(id: string, bolag: readonly string[], revision = 1) {
  const [status, svaret] = await kolla('utvecklare', id, { revision });
  assert.equal(status, 200, JSON.stringify(svaret));
  const borta = (svaret as { bolag: { id: string; aterkallad: string | null }[] }).bolag.filter((ett) => ett.aterkallad !== null && bolag.includes(ett.id));
  return { ...tryck(bolag, revision), aterkallade: Object.fromEntries(borta.map((ett) => [ett.id, ett.aterkallad])) };
}
/** En sparad scen som går att lägga ut. */
async function nyKlar(namn: string, andrat: object = {}): Promise<string> {
  const id = randomUUID();
  assert.equal((await ny('utvecklare', { id, namn: `${DOLT} ${namn}`, utkast: { ...KLART, ...andrat } }))[0], 200);
  return id;
}
/** Byter bordet i utkastet, så att nästa utläggning blir en ny. Ger revisionen. */
async function bytBord(id: string, namn: string, bord: string, revision = 1): Promise<number> {
  assert.equal((await spara('utvecklare', id, { namn: `${DOLT} ${namn}`, utkast: { ...KLART, bord }, revision }))[0], 200);
  return revision + 1;
}
/** Lägger ut och kräver ett ja. */
async function utlagd(id: string, kropp: object): Promise<Record<string, unknown>> {
  const [status, kvitto] = await laggUt('utvecklare', id, kropp);
  assert.equal(status, 200, JSON.stringify(kvitto));
  return kvitto as Record<string, unknown>;
}
/** En scen som bolag A redan har. */
async function nyUtlagd(namn: string): Promise<string> {
  const id = await nyKlar(namn);
  await utlagd(id, tryck([a]));
  return id;
}
const steg = skapaSteg({ admin, studio: studionsPool(), arbetare: nyPool(databas.dealerworker) }, { nyScen: nyKlar });
const { aktor: utvecklaren } = await provaktor({ som: () => webbens }, 'scout', { vy: 'utvecklare' });
const { aktor: bolagets } = await provaktor({ som: () => webbens }, 'aAdmin');

// Proven ---------------------------------------------------------------------------------------------------------

test('bara Scouts utvecklare kommer in, och nejet är detsamma för en scen som finns och en som inte finns', async () => {
  const egen = nyScen();
  assert.equal((await ny('scout', egen))[0], 200);
  const fore = await allt();
  for (const [vem, svaret] of UTANFOR) {
    for (const kropp of [nyScen(), egen, {}]) assert.deepEqual(await ny(vem, kropp), svaret, `${vem}`);
    // Scen 1 är utlagd till bolag A, och ändå inte A:s att läsa här.
    for (const id of [egen.id, ID.scener.scen1, randomUUID(), 'x']) {
      for (const kropp of [sparningen(), {}]) assert.deepEqual(await spara(vem, id, kropp), svaret, `${vem} ${id}`);
      for (const metod of ['GET', 'HEAD'] as const) assert.deepEqual(await sparad(vem, id, metod), svaret, `${vem} ${id}`);
      for (const undanlagd of [true, false]) assert.deepEqual(await lagg(vem, id, { undanlagd }), svaret, `${vem} ${id}`);
    }
  }
  assert.deepEqual(await allt(), fore);
  // Samma frågor från den som har rätten. Annars hade nejen ovan kunnat bero på något annat.
  const svaren = [
    await ny('utvecklare', nyScen()), await spara('utvecklare', egen.id, sparningen()), await sparad('utvecklare', egen.id), await sparad('utvecklare', egen.id, 'HEAD'),
    await lagg('utvecklare', egen.id, { undanlagd: true }),
  ];
  assert.deepEqual(svaren.map(([status]) => status), [200, 200, 200, 200, 200]);
});

test('två tryck samtidigt ger en scen och en sparning, och två olika sparningar ger en krock med det sparade', async () => {
  const egen = nyScen();
  const scen = { ...egen, revision: 1 };
  const antal = async (id: string): Promise<unknown> => (await admin.query('SELECT revision, label, draft FROM studio.scenes WHERE id = $1', [id])).rows;
  assert.deepEqual(await Promise.all([ny('scout', egen), ny('scout', { ...egen, namn: `  ${DOLT}   ett ` })]), [[200, { scen }], [200, { scen }]]);
  assert.deepEqual(await antal(egen.id), [{ revision: 1, label: egen.namn, draft: UTKAST }]);
  assert.deepEqual(await ny('scout', { ...egen, namn: `${DOLT} annat` }), [409, { kod: 'krock', scen }]);

  const kropp = sparningen();
  const andrad = { id: egen.id, namn: kropp.namn, utkast: kropp.utkast, revision: 2 };
  assert.deepEqual(await Promise.all([spara('scout', egen.id, kropp), spara('scout', egen.id, kropp)]), [[200, { scen: andrad }], [200, { scen: andrad }]]);
  // Svaret kom aldrig fram, och webbläsaren frågar igen.
  assert.deepEqual(await spara('utvecklare', egen.id, kropp), [200, { scen: andrad }]);
  assert.deepEqual(await sparad('scout', egen.id), [200, { scen: andrad }]);

  const svaren = await Promise.all(['nattbla', 'casinogron'].map((bord) => spara('scout', egen.id, sparningen(2, bord))));
  const [vann, krockade] = svaren.toSorted(([a], [b]) => a - b);
  const { scen: sparat } = vann![1] as { scen: { revision: number } };
  assert.equal(sparat.revision, 3);
  assert.deepEqual(krockade, [409, { kod: 'krock', scen: sparat }]);
  assert.deepEqual(await sparad('scout', egen.id), [200, { scen: sparat }]);
});

test('varje nej i tabellen, och inget av dem sparar något', async () => {
  const [egen, person, pensionerad] = [nyScen(), randomUUID(), randomUUID()];
  await ny('scout', egen);
  await admin.query("INSERT INTO studio.persons (id, slug, label, created_by) VALUES ($1, 'provperson-a', $2, $3)", [person, `${DOLT} på person`, ID.konton.scout]);
  await admin.query("INSERT INTO studio.dealers (id, kind, slug, label, status) VALUES ($1, 'film', 'filmdealer-prov', 'Filmdealer prov', 'retired')", [pensionerad]);
  const raderad = nyScen();
  await ny('scout', raderad);
  await admin.query("UPDATE studio.scenes SET label = 'Raderad scen', draft = '{}', status = 'retired', erased_at = now() WHERE id = $1", [raderad.id]);

  const fore = await allt();
  const OGILTIGT = nej(422, 'ogiltigt');
  const innehall: object[] = [
    { namn: '' }, { namn: ' ' }, { namn: `${DOLT} `.padEnd(121, 'x') }, { namn: null }, { utkast: null }, { utkast: { ...UTKAST, bord: DOLT } }, { utkast: { ...UTKAST, utlagt: UTKAST } },
    { utkast: { ...UTKAST, dealer: randomUUID() } }, { utkast: { ...UTKAST, dealer: pensionerad } }, { kontoId: ID.konton.scout },
  ];
  for (const fel of innehall) {
    assert.deepEqual(await ny('scout', { ...nyScen(), ...fel }), OGILTIGT, JSON.stringify(fel));
    assert.deepEqual(await spara('scout', egen.id, { ...sparningen(), ...fel }), OGILTIGT, JSON.stringify(fel));
  }
  assert.deepEqual(await ny('scout', { ...nyScen(), id: 'x' }), OGILTIGT);
  assert.deepEqual(await spara('scout', egen.id, { ...sparningen(), revision: '1' }), OGILTIGT);
  assert.deepEqual(await lagg('scout', egen.id, { undanlagd: 'ja' }), OGILTIGT);
  for (const kropp of ['', '{', '[]', JSON.stringify({ ...sparningen(), aktor: ID.konton.scout })]) {
    for (const svaret of [await ny('scout', kropp), await spara('scout', egen.id, kropp), await lagg('scout', egen.id, kropp)]) assert.deepEqual(svaret, nej(400, 'felformad'), kropp);
  }

  const SOM_PERSONEN = { namn: ` ${DOLT.toUpperCase()}   PÅ person` };
  assert.deepEqual(await ny('scout', { ...nyScen(), ...SOM_PERSONEN }), nej(409, 'personens_namn'));
  assert.deepEqual(await spara('scout', egen.id, { ...sparningen(), ...SOM_PERSONEN }), nej(409, 'personens_namn'));
  // En okänd och en raderad scen, och ett id med fel form, går inte att skilja åt.
  assert.deepEqual(await ny('scout', raderad), nej(404, 'saknas'));
  for (const id of [randomUUID(), raderad.id, 'x', egen.id.toUpperCase()]) {
    const svaren = [await spara('scout', id, sparningen()), await sparad('scout', id), await lagg('scout', id, { undanlagd: true })];
    assert.deepEqual(svaren, [nej(404, 'saknas'), nej(404, 'saknas'), nej(404, 'saknas')], id);
  }
  const krock = [409, { kod: 'krock', scen: { ...egen, revision: 1 } }];
  assert.deepEqual(await spara('scout', egen.id, sparningen(2)), krock);
  assert.deepEqual(await allt(), fore);
});

test('bara Scouts utvecklare lägger ut och förkontrollerar, och en trasig kropp eller en okänd scen får nej', async () => {
  const id = await nyKlar('behörighet');
  const fore = await allt();
  const bada = async (vem: Vems, scen: string, trycket: unknown, fragan: unknown) => [await laggUt(vem, scen, trycket), await kolla(vem, scen, fragan)];
  for (const [vem, svaret] of UTANFOR) {
    for (const scen of [id, ID.scener.scen1, randomUUID(), 'x']) {
      for (const [trycket, fragan] of [[tryck([scout]), { revision: 1 }], [{}, {}]]) assert.deepEqual(await bada(vem, scen, trycket, fragan), [svaret, svaret], `${vem} ${scen}`);
    }
  }
  const OGILTIGT = nej(422, 'ogiltigt');
  for (const fel of [{ nyckel: 'x' }, { revision: 0 }, { bolag: scout }, { bolag: ['x'] }, { bolag: [scout, scout] }, { kontoId: ID.konton.scout }]) {
    assert.deepEqual(await laggUt('utvecklare', id, { ...tryck([scout]), ...fel }), OGILTIGT, JSON.stringify(fel));
  }
  for (const fragan of [{}, { revision: '1' }, { revision: 1, bolag: [] }]) assert.deepEqual(await kolla('utvecklare', id, fragan), OGILTIGT, JSON.stringify(fragan));
  for (const kropp of ['', '{', '[]', JSON.stringify({ ...tryck([scout]), aktor: ID.konton.scout })]) {
    assert.deepEqual(await bada('utvecklare', id, kropp, kropp), [nej(400, 'felformad'), nej(400, 'felformad')], kropp);
  }
  for (const scen of [randomUUID(), 'x', id.toUpperCase()]) {
    assert.deepEqual(await bada('utvecklare', scen, tryck([scout]), { revision: 1 }), [nej(404, 'saknas'), nej(404, 'saknas')], scen);
  }
  assert.deepEqual(await allt(), fore);
});

test('ett fel i journalen lämnar allt som det var, och samma tryck går sedan igenom', async (t) => {
  const loggen = medLogg(t);
  const id = await nyUtlagd('allt eller inget');
  await steg.spelPa(a, id, 'Följer med');
  const kropp = tryck([scout, b], await bytBord(id, 'allt eller inget', 'vinrod'));
  const fore = await allt();
  // Journalens rad är det sista som skrivs. Då är versionen, tilldelningen och spelen redan skrivna.
  await admin.query(`CREATE FUNCTION identity.provets_fel() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Provets fel: %', NEW; END $$`);
  await admin.query("CREATE TRIGGER provets_fel BEFORE INSERT ON identity.journal FOR EACH ROW WHEN (NEW.action = 'scene.released') EXECUTE FUNCTION identity.provets_fel()");
  const svaret = await laggUt('utvecklare', id, kropp).finally(() => admin.query('DROP FUNCTION identity.provets_fel() CASCADE'));
  assert.deepEqual(await allt(), fore);
  assert.deepEqual(svaret, nej(503, 'otillganglig'));
  assert.match(loggen(), /"slag":"fel"/);
  assert.doesNotMatch(loggen(), new RegExp(`${DOLT}|Bolag [A-Z]|${a}|${kropp.nyckel}`));
  assert.deepEqual(await utlagd(id, kropp), {
    namn: `${DOLT} allt eller inget`, utlaggning: 2, ny: true, bolag: ['Scout', 'Bolag A', 'Bolag B'],
    spel: [{ bolag: 'Bolag A', namn: 'Följer med', bordetByts: false }], scoutspel: `${DOLT} allt eller inget`,
  });
});

test('två tryck samtidigt, och samma tryck igen, ger ett kvitto, en version och ett nytt spel', async () => {
  const id = await nyKlar('två klick');
  const namn = `${DOLT} två klick`;
  const kropp = tryck([scout, a]);
  const kvitto = { namn, utlaggning: 1, ny: true, bolag: ['Scout', 'Bolag A'], spel: [], scoutspel: namn };
  assert.deepEqual(await Promise.all([laggUt('utvecklare', id, kropp), laggUt('utvecklare', id, kropp)]), [[200, kvitto], [200, kvitto]]);
  const [dealern] = await steg.rader("SELECT id FROM studio.dealers WHERE label = 'Standarddealern'");
  assert.deepEqual(await steg.journalen('scene.released', kropp.nyckel), [{ bolag: null, id, detalj: { dealerId: dealern!.id, version: 1, antal: 1 } }]);
  assert.deepEqual([await steg.versioner(id), (await steg.spelen(scout, id)).length], [1, 1]);

  const fore = await allt();
  // Svaret kom aldrig fram, och webbläsaren frågar igen. Ett nytt tryck utan någon ändring skriver inte heller något.
  assert.deepEqual(await utlagd(id, kropp), kvitto);
  assert.deepEqual(await utlagd(id, tryck([scout, a])), { ...kvitto, ny: false, scoutspel: null });
  assert.deepEqual(await allt(), fore);

  // Två flikar, med var sin nyckel.
  const flikar = await nyKlar('två flikar');
  const svaren = await Promise.all([laggUt('utvecklare', flikar, tryck([scout])), laggUt('utvecklare', flikar, tryck([scout]))]);
  assert.deepEqual(svaren.map(([status]) => status), [200, 200]);
  assert.deepEqual([await steg.versioner(flikar), (await steg.spelen(scout, flikar)).length], [1, 1]);
});

test('Scouts nya spel öppnas med scenens namn, och ett pausat öppnas aldrig och får ingen tvilling', async () => {
  const langt = 'x'.repeat(110);
  const id = await nyKlar(langt);
  const namn = `${DOLT} ${langt}`.slice(0, 100);
  assert.equal((await utlagd(id, tryck([scout]))).scoutspel, namn);
  const [spel, ...fler] = await steg.spelen(scout, id);
  assert.deepEqual([spel, fler], [{ id: spel!.id, namn, lage: 'live', sprak: 'sv', forval: 'casual', scenversion: 1 }, []]);

  await admin.query("UPDATE publish.games SET status = 'paused', paused_by = 'operator' WHERE id = $1", [spel!.id]);
  const { scoutspel, spel: foljde } = await utlagd(id, tryck([scout], await bytBord(id, langt, 'vinrod')));
  assert.deepEqual([scoutspel, foljde], [null, [{ bolag: 'Scout', namn, bordetByts: false }]]);
  assert.deepEqual(await steg.spelen(scout, id), [{ ...spel, lage: 'paused', scenversion: 2 }]);
});

test('öppna, pausade och ett avstängt bolags spel följer scenen, och bolagets egna val är desamma', async () => {
  const id = await nyUtlagd('följer');
  const [egna] = await steg.rader('SELECT background_id AS bakgrund, table_design_id AS bord FROM studio.scene_versions WHERE scene_id = $1 AND version = 1', [ID.scener.scen1]);
  const spelen = [
    await steg.spelPa(a, id, 'Ett öppet', { bakgrund: String(egna!.bakgrund), bord: String(egna!.bord) }), await steg.spelPa(a, id, 'Ett pausat', { lage: 'paused' }),
    await steg.spelPa(a, id, 'Ett utkast', { lage: 'draft' }), await steg.spelPa(avstangt, id, 'Ett avstängt'),
  ];
  const borttaget = await steg.spelPa(a, id, 'Ett borttaget', { lage: 'removed' });
  const lasAlla = (): Promise<Awaited<ReturnType<typeof steg.spelet>>[]> => Promise.all([...spelen, borttaget].map(steg.spelet));
  const fore = await lasAlla();

  const rad = (bolag: string, namn: string): Spelrad => ({ bolag, namn, bordetByts: false });
  const foljer = [rad('Bolag A', 'Ett pausat'), rad('Bolag A', 'Ett utkast'), rad('Bolag A', 'Ett öppet'), rad('Bolag C', 'Ett avstängt')];
  const revision = await bytBord(id, 'följer', 'vinrod');
  assert.deepEqual(((await kolla('utvecklare', id, { revision }))[1] as { spel: unknown }).spel, foljer);
  // Inget bolag är valt: bara spelen som redan visar scenen ändras.
  assert.deepEqual(await utlagd(id, tryck([], revision)), {
    namn: `${DOLT} följer`, utlaggning: 2, ny: true, bolag: ['Bolag A', 'Bolag C'], spel: foljer, scoutspel: null,
  });
  assert.deepEqual(await lasAlla(), fore.map((ett) => (ett.lage === 'removed' ? ett : { ...ett, scenversion: 2 })));
});

const aterkalla = (bolag: string, sceneId: string): Promise<void> =>
  transaktion(webbens, (tx) => aterkallaScen(tx, utvecklaren, { operatorId: bolag, sceneId, requestId: randomUUID() }));
/** Bolagen som har scenen nu, i id-ordning. */
const harScenen = async (sceneId: string): Promise<unknown[]> =>
  (await steg.rader('SELECT operator_id AS bolag FROM publish.operator_scenes WHERE scene_id = $1 AND revoked_at IS NULL ORDER BY 1', [sceneId])).map(({ bolag }) => bolag);

test('en återkallad scen följer med i spelet som visar den, och bolaget får den tillbaka bara när det väljs', async () => {
  const id = await nyUtlagd('återkallad');
  const spel = await steg.spelPa(a, id, 'Kvar på scenen');
  await aterkalla(a, id);

  const revision = await bytBord(id, 'återkallad', 'vinrod');
  const { bolag, spel: foljde } = await utlagd(id, tryck([b], revision));
  assert.deepEqual([bolag, foljde], [['Bolag B'], [{ bolag: 'Bolag A', namn: 'Kvar på scenen', bordetByts: false }]]);
  assert.equal((await steg.spelet(spel)).scenversion, 2);
  assert.deepEqual(await harScenen(id), [b]);
  assert.deepEqual((await utlagd(id, await lastTryck(id, [a], revision))).bolag, ['Bolag A', 'Bolag B']);
  assert.deepEqual(await harScenen(id), [a, b]);
});

test('samma tryck en gång till ger inte tillbaka en scen som återkallades emellan, men ett nytt tryck gör det', async () => {
  // Trycket öppnade Scouts spel, eller bytte ett bolags. Bolag B har inget spel.
  const oppnar = await nyKlar('öppnar ett spel');
  const byter = await nyUtlagd('byter ett spel');
  await steg.spelPa(a, byter, 'Följer med');
  for (const [id, kropp, kvar] of [[oppnar, tryck([scout, b]), [scout]], [byter, tryck([b], await bytBord(byter, 'byter ett spel', 'vinrod')), [a]]] as const) {
    const kvitto = await utlagd(id, kropp);
    // Återkallandet och samma tryck står i kö på samma lås, så trycket läste bolagen före det.
    const [aterkallad, upprepat] = await steg.iTurOchOrdning(b, () => aterkalla(b, id), () => laggUt('utvecklare', id, kropp));
    assert.deepEqual([aterkallad.status, upprepat.status === 'fulfilled' && upprepat.value], ['fulfilled', [200, kvitto]]);
    assert.deepEqual(await harScenen(id), kvar);

    const fore = await allt();
    assert.deepEqual(await Promise.all([utlagd(id, kropp), utlagd(id, kropp)]), [kvitto, kvitto]);
    assert.deepEqual(await allt(), fore);
    await utlagd(id, await lastTryck(id, kropp.bolag, kropp.revision));
    assert.deepEqual(await harScenen(id), [...kvar, b].toSorted());
  }
});

test('gav trycket bara ett bolag scenen nekas samma tryck när den togs bort emellan, och inget skrivs', async () => {
  // Inget spel byts och inget öppnas, så nyckeln står ingenstans: en ny scen, en som redan är utlagd, och en som Scout har spel på.
  const [forsta, utlagdForut, medSpel] = [await nyKlar('bara ett bolag'), await nyUtlagd('redan utlagd'), await nyKlar('Scout har spelet')];
  await utlagd(medSpel, tryck([scout]));
  for (const [id, kvar] of [[forsta, []], [utlagdForut, [a]], [medSpel, [scout]]] as const) {
    const ett = await lastTryck(id, [b]);
    await utlagd(id, ett);
    const [aterkallad, upprepat] = await steg.iTurOchOrdning(b, () => aterkalla(b, id), () => laggUt('utvecklare', id, ett));
    assert.deepEqual([aterkallad.status, upprepat.status === 'fulfilled' && upprepat.value], ['fulfilled', nej(422, 'ogiltigt')]);
    assert.deepEqual(await harScenen(id), kvar);

    // Sidan läses om. Då ger ett nytt tryck scenen, också när det skickas två gånger. Tas den bort igen nekas båda trycken.
    const tva = await lastTryck(id, [b]);
    const kvitto = await utlagd(id, tva);
    let fore = await allt();
    assert.deepEqual([await utlagd(id, tva), await harScenen(id)], [kvitto, [...kvar, b].toSorted()]);
    assert.deepEqual(await allt(), fore);
    await aterkalla(b, id);
    fore = await allt();
    for (const kropp of [ett, tva]) assert.deepEqual(await laggUt('utvecklare', id, kropp), nej(422, 'ogiltigt'));
    assert.deepEqual([await allt(), await harScenen(id)], [fore, kvar]);
  }
});

test('samma tryck en gång till skriver inget när Scouts nya spel har bytt scen eller tagits bort', async () => {
  const [id, annan] = [await nyKlar('Scouts spel'), await nyKlar('en annan scen')];
  const kropp = tryck([scout]);
  const kvitto = await utlagd(id, kropp);
  await utlagd(annan, tryck([scout]));
  const [[spel], [granne]] = [await steg.spelen(scout, id), await steg.spelen(scout, annan)];
  await admin.query(
    `INSERT INTO publish.game_versions SELECT (jsonb_populate_record(n, jsonb_build_object('game_id', $1::uuid, 'version', 2, 'request_id', gen_random_uuid()))).*
     FROM publish.game_versions n WHERE n.game_id = $2 AND n.version = 1`, [spel!.id, granne!.id]);
  for (const andring of ['current_version = 2', "status = 'removed', removed_at = now()"]) {
    await admin.query(`UPDATE publish.games SET ${andring} WHERE id = $1`, [spel!.id]);
    const fore = await allt();
    assert.deepEqual(await utlagd(id, kropp), kvitto, andring);
    assert.deepEqual(await allt(), fore, andring);
  }
});

test('en filmad dealer läggs inte ut, och dess granskning rörs inte', async () => {
  const film = await steg.nyFilmdealer({ visad: false });
  const id = await nyKlar('film', { dealer: film });
  const fore = await allt();
  const brister = ['En scen med en filmad dealer går inte att lägga ut än.'];
  assert.deepEqual(await laggUt('utvecklare', id, tryck([scout, a])), [422, { kod: 'ofullstandig', brister }]);
  assert.deepEqual(((await kolla('utvecklare', id, { revision: 1 }))[1] as { brister: unknown }).brister, brister);
  assert.deepEqual(await allt(), fore);
  assert.deepEqual(await steg.rader('SELECT review, reviewed_by FROM studio.film_dealer_versions WHERE dealer_id = $1', [film]), [{ review: 'pending', reviewed_by: null }]);
});

test('passar bolagets bord inte filmen visas scenens så länge, och det egna kommer tillbaka när det passar', async () => {
  const id = await nyKlar('bordet byts');
  const [eget, scenens] = [await steg.nyttBord('provform'), await steg.nyttBord('provform')];
  await steg.lasFilmscen(id, 1, await steg.nyFilmdealer({ form: 'provform' }), scenens);
  const spel = await steg.spelPa(a, id, 'Eget bord', { bord: eget });
  const sprak = (await steg.spelet(spel)).val.language;

  /** Steget så som Lägg ut kör det, och det som förkontrollen hade sagt. */
  const lagg = async (sceneVersion: number, bordsform: string) => {
    const scenprov: Scenprov = { sceneId: id, sceneVersion, godkand: true, rattighet: 'cleared', dealer: 'film', bordsform, valtBordsform: null };
    const sagt = await transaktion(studionsPool(), async (tx) => SPELSTEGET.lasFoljder(tx, await lasSpelMedScen(tx, utvecklaren, id), scenprov), { lage: 'las' });
    const utlagt = await transaktion(studionsPool(), async (tx) => {
      const valda = await SPELSTEGET.lasDeValda(tx, [], [a]);
      return SPELSTEGET.laggPaSpelen(tx, utvecklaren, { scenprov, namn: 'Provscen', valda, aterkallade: {}, nyckel: randomUUID() });
    });
    assert.deepEqual(utlagt.spel, sagt);
    const { val, scenversion } = await steg.spelet(spel);
    assert.equal(val.language, sprak);
    return { bordetByts: sagt[0]?.bordetByts, scenversion, bord: val.table_design_id, sparat: val.own_table_design_id };
  };
  await steg.lasFilmscen(id, 2, await steg.nyFilmdealer());
  assert.deepEqual(await lagg(2, 'halvcirkel'), { bordetByts: true, scenversion: 2, bord: null, sparat: eget });
  await steg.lasFilmscen(id, 3, await steg.nyFilmdealer({ form: 'provform' }), scenens);
  assert.deepEqual(await lagg(3, 'provform'), { bordetByts: false, scenversion: 3, bord: eget, sparat: null });
});

test('en radering av en person och Lägg ut väntar på varandra åt båda hållen, utan dödläge', async () => {
  // Trycket först: scenen byter till dockan, och raderingen hittar spelet på den. Bolag B får scenen medan raderingen väntar.
  const ett = await steg.personensScen(a, 'Provperson B');
  const [lades, raderades] = await steg.iTurOchOrdning(a, () => laggUt('utvecklare', ett.sceneId, tryck([b])), ett.radera);
  assert.deepEqual([lades.status === 'fulfilled' && lades.value[0], raderades.status === 'fulfilled' && raderades.value], [200, 2]);
  const { lage, scenversion } = await steg.spelet(ett.spel);
  assert.deepEqual([lage, scenversion], ['live', 2]);

  // Raderingen först: den tömmer scenen och pausar spelet. Trycket hade läst scenen före, och får samma nej som för en okänd.
  const tva = await steg.personensScen(a, 'Provperson C');
  const [forst, sedan] = await steg.iTurOchOrdning(a, tva.radera, () => laggUt('utvecklare', tva.sceneId, tryck([b])));
  assert.deepEqual([forst.status === 'fulfilled' && forst.value, sedan.status === 'fulfilled' && sedan.value], [1, nej(404, 'saknas')]);
  const { pausadAv, scenversion: kvar } = await steg.spelet(tva.spel);
  assert.deepEqual([pausadAv, kvar], ['erasure', 1]);
  assert.deepEqual(await steg.rader('SELECT operator_id FROM publish.operator_scenes WHERE scene_id = $1', [tva.sceneId]), [{ operator_id: a }]);
});

test('ett bolags publicering och Lägg ut väntar på varandra åt båda hållen, och ett bolag som kom till ger inaktuell', async () => {
  const nyPublicering = async (namn: string) => {
    const id = await nyUtlagd(namn);
    const spel = await steg.spelPa(a, id, 'Bolagets spel');
    const kropp = tryck([], await bytBord(id, namn, 'vinrod'));
    return { spel, lagg: () => laggUt('utvecklare', id, kropp), publicera: () => transaktion(webbens, (tx) => steg.publicera(tx, bolagets, a, spel, id)) };
  };
  // Bolaget först: dess nya språk är kvar när spelet sedan följer scenen.
  const ett = await nyPublicering('publiceringen först');
  const [sparades, lades] = await steg.iTurOchOrdning(a, ett.publicera, ett.lagg);
  assert.deepEqual([sparades.status, lades.status === 'fulfilled' && lades.value[0]], ['fulfilled', 200]);
  const efter = await steg.spelet(ett.spel);
  assert.deepEqual([efter.scenversion, efter.val.language], [2, 'sv']);
  // Lägg ut först: bolaget såg en äldre version av spelet, och får välja om.
  const tva = await nyPublicering('lägg ut först');
  const [forst, sedan] = await steg.iTurOchOrdning(a, tva.lagg, tva.publicera);
  assert.deepEqual([forst.status === 'fulfilled' && forst.value[0], sedan.status === 'rejected' && (sedan.reason as { kod: string }).kod], [200, 'inaktuell']);
  const kvar = await steg.spelet(tva.spel);
  assert.deepEqual([kvar.scenversion, kvar.val.language], [2, 'en']);

  // Bolaget publicerar sitt första spel på scenen efter att trycket har läst bolagen. Dess lås är då inte taget.
  const id = await nyUtlagd('kom till');
  const annat = await steg.spelPa(a, await nyUtlagd('annan scen'), 'Byter scen');
  const kropp = tryck([b], await bytBord(id, 'kom till', 'vinrod'));
  const publicering = await osparad(webbens, (tx) => steg.publicera(tx, bolagets, a, annat, id));
  const trycket = laggUt('utvecklare', id, kropp);
  try {
    await steg.iKo(1);
  } finally {
    publicering.slapp();
  }
  await publicering.klar;
  assert.deepEqual(await trycket, nej(409, 'inaktuell'));
  assert.equal(await steg.versioner(id), 1);
  // Sidan försöker en gång till själv, med samma nyckel.
  assert.deepEqual((await utlagd(id, kropp)).spel, [{ bolag: 'Bolag A', namn: 'Byter scen', bordetByts: false }]);
});

test('ett bolag som inte valdes får inget, och ett okänt, ett borttaget och ett avstängt bolag får samma nej', async () => {
  const id = await nyKlar('valda');
  const borttaget = randomUUID();
  await admin.query("INSERT INTO identity.operators (id, slug, name, status, default_currency) VALUES ($1, 'bolag-d', 'Bolag D', 'removed', 'SEK')", [borttaget]);
  const fore = await allt();
  for (const fel of [randomUUID(), borttaget, avstangt]) {
    for (const bolag of [[fel], [a, fel]]) assert.deepEqual(await laggUt('utvecklare', id, tryck(bolag)), nej(422, 'ogiltigt'));
  }
  assert.deepEqual(await allt(), fore);

  const kropp = tryck([a]);
  await utlagd(id, kropp);
  assert.deepEqual(await steg.rader('SELECT operator_id FROM publish.operator_scenes WHERE scene_id = $1', [id]), [{ operator_id: a }]);
  assert.deepEqual(await steg.rader('SELECT DISTINCT operator_id FROM identity.journal WHERE request_id = $1 AND operator_id IS NOT NULL', [kropp.nyckel]), [{ operator_id: a }]);
  assert.deepEqual([await steg.spelen(scout, id), await steg.spelen(b, id)], [[], []]);
});

test('förkontrollen skriver inget, och säger det som trycket sedan gör', async () => {
  const id = await nyKlar('förkontroll');
  const scen = { id, namn: `${DOLT} förkontroll`, utkast: KLART, revision: 1 };
  const rutor = (scouts: string, bolagA: string) => [
    { id: scout, namn: 'Scout', scout: true, lage: scouts }, { id: a, namn: 'Bolag A', scout: false, lage: bolagA },
    { id: b, namn: 'Bolag B', scout: false, lage: 'valbart' }, { id: avstangt, namn: 'Bolag C', scout: false, lage: 'avstangt' },
  ].map((ruta) => ({ ...ruta, aterkallad: null }));
  const anmarkningar = ['Spelaren ser ett platt bord utan dealer tills bordets fil är inlagd.'];
  let fore = await allt();
  const forsta = { scen, brister: [], anmarkningar, andrad: true, nyttNamn: false, bolag: rutor('valbart', 'valbart'), spel: [] };
  for (const svaret of [await kolla('utvecklare', id, { revision: 1 }), await kolla('utvecklare', id, { revision: 1 })]) assert.deepEqual(svaret, [200, forsta]);
  const krock = [409, { kod: 'krock', scen }];
  assert.deepEqual([await kolla('utvecklare', id, { revision: 2 }), await laggUt('utvecklare', id, tryck([scout], 2))], [krock, krock]);
  assert.deepEqual(await allt(), fore);

  await utlagd(id, tryck([scout, a]));
  assert.deepEqual(await kolla('utvecklare', id, { revision: 1 }), [200, { ...forsta, andrad: false, bolag: rutor('har', 'har') }]);

  // Bristerna är samma ord före och efter trycket.
  const utkast = { ...KLART, bord: 'finns-inte', sko: 'finns-inte' };
  assert.equal((await spara('utvecklare', id, { namn: scen.namn, utkast, revision: 1 }))[0], 200);
  await lagg('utvecklare', id, { undanlagd: true });
  fore = await allt();
  const brister = ['Scenen är undanlagd. Ta tillbaka den först.', 'Bordet går inte att välja längre.', 'Skon går inte att välja längre.'];
  const [, medBrister] = await kolla('utvecklare', id, { revision: 2 });
  assert.deepEqual(medBrister, {
    scen: { ...scen, utkast, revision: 2 }, brister, anmarkningar: [], andrad: true, nyttNamn: false, bolag: rutor('har', 'har'),
    spel: [{ bolag: 'Scout', namn: scen.namn, bordetByts: false }],
  });
  assert.deepEqual(await laggUt('utvecklare', id, tryck([b], 2)), [422, { kod: 'ofullstandig', brister }]);
  assert.deepEqual(await allt(), fore);

  // Startinnehållets bord läggs in med en fil, och scenen får den vid nästa utläggning.
  const [filId, sha256, contentType] = [randomUUID(), 'b'.repeat(64), 'model/gltf-binary'];
  await transaktion(studionsPool(), async (tx) => {
    await registreraFil(tx, { id: filId, slag: 'bord', store: 'public', path: filsokvag('bord', filId, sha256, contentType), sha256, bytes: 1, contentType, personId: null });
    await sparaBord(tx, { ...BORDEN[0]!, id: bordMedFil(BORDEN[0]!.id, filId) }, { fil: filId });
  });
  await lagg('utvecklare', id, { undanlagd: false });
  const revision = await bytBord(id, 'förkontroll', KLART.bord, 2);
  const [, medFil] = await kolla('utvecklare', id, { revision }) as [number, { anmarkningar: unknown; andrad: boolean }];
  assert.deepEqual([medFil.anmarkningar, medFil.andrad], [[], true]);
});

test('dealerns val följer med Lägg ut: ett tömt kort stoppar i båda rutterna, och ett ändrat kort ger en ny version till spelet', async () => {
  const id = await nyUtlagd('klippvalen');
  const spel = await steg.spelPa(a, id, 'Valens spel');
  const [forst] = await steg.rader('SELECT * FROM studio.scene_versions WHERE scene_id = $1', [id]);
  // Skärmens väg till samma lista som trycket låste.
  const listan = (await lasDockansLista(studionsPool()))!;
  const { dealerId } = listan;
  assert.deepEqual([dealerId, listan.lista], [forst!.dealer_id, { id: forst!.schedule_id, version: forst!.schedule_version }]);
  const kortet = async () => (await lasDealernsRorelser(studionsPool(), listan))
    .find(({ kort }) => kort?.handling === 'ge-kort' && kort.mal.plats === 1 && kort.mal.kort === 1)!;
  const valj = async (kropp: object): Promise<number> => {
    const [status, svaret] = await anropa(VALJ, 'PUT', '', 'utvecklare', { dealerId, ...kropp });
    assert.equal(status, 200, JSON.stringify(svaret));
    return status;
  };
  const schemat = async (version: number) => (await steg.rader('SELECT schedule_id AS id FROM studio.scene_versions WHERE scene_id = $1 AND version = $2', [id, version]))[0]?.id;

  const { klipp, kort, rad } = await kortet();
  assert.equal(rad, null);
  await valj({ slag: 'val', klipp, val: 'bortvald', revision: null });
  const tomt = await kortet();
  assert.deepEqual([tomt.val, tomt.listans, tomt.foljerMed], ['bortvald', 'forval', false]);
  let fore = await allt();
  const brister = ['Inget klipp är valt på kortet ge kort 1 till plats 1. Välj ett förval på kartan.'];
  const [status, sagt] = await kolla('utvecklare', id, { revision: 1 });
  assert.deepEqual([status, (sagt as { brister: unknown }).brister], [200, brister]);
  assert.deepEqual(await laggUt('utvecklare', id, tryck([a])), [422, { kod: 'ofullstandig', brister }]);
  assert.deepEqual(await allt(), fore);

  // Ångrat: då gäller listan, och ett tryck ger ingen ny version.
  await valj({ slag: 'val', klipp, val: null, revision: tomt.rad!.revision });
  const { ny: nyUtanVal } = await utlagd(id, tryck([a]));
  assert.deepEqual([nyUtanVal, await steg.versioner(id)], [false, 1]);

  // Ett ändrat kort når spelet först med trycket. Den förra versionen står kvar som den var.
  await valj({ slag: 'direktiv', kort, beskrivning: 'Dealern ger lugnt', stamning: 'lugn', lugn: true, revision: null });
  fore = await allt();
  assert.partialDeepStrictEqual(await kolla('utvecklare', id, { revision: 1 }), [200, { brister: [], andrad: true }]);
  assert.deepEqual(await allt(), fore);
  assert.equal((await steg.spelet(spel)).scenversion, 1);
  assert.equal((await utlagd(id, tryck([a]))).utlaggning, 2);
  assert.deepEqual([(await steg.spelet(spel)).scenversion, await schemat(2)], [2, dealerId]);
  assert.deepEqual(await steg.rader('SELECT * FROM studio.scene_versions WHERE scene_id = $1 AND version = 1', [id]), [forst]);
  assert.equal((await utlagd(id, tryck([a]))).ny, false);
  // De andra fallen delar dealern, så kortet får listans ord igen.
  await valj({ slag: 'direktiv', kort, beskrivning: null, stamning: null, lugn: false, revision: 1 });
});

test('bara ett nytt namn går att lägga ut: bolagen ser det, versionen och spelen är desamma, och journalen får en rad utan namnet', async () => {
  const id = await nyKlar('namnet');
  await utlagd(id, tryck([scout, a]));
  const spelet = await steg.spelen(scout, id);
  const nytt = `${DOLT} nya namnet`;
  assert.equal((await spara('utvecklare', id, { namn: nytt, utkast: KLART, revision: 1 }))[0], 200);
  const namnet = async () => (await steg.rader('SELECT label AS namn FROM studio.scenes WHERE id = $1', [id]))[0]!.namn;
  assert.equal(await namnet(), `${DOLT} namnet`);
  // Det som låser upp knappen på sidan, se hindret i steg 5.
  const sagt = async () => {
    const { andrad, nyttNamn, spel } = (await kolla('utvecklare', id, { revision: 2 }))[1] as Record<string, unknown>;
    return { andrad, nyttNamn, spel };
  };
  assert.deepEqual(await sagt(), { andrad: false, nyttNamn: true, spel: [] });

  const kropp = tryck([], 2);
  const kvitto = { namn: nytt, utlaggning: 1, ny: false, bolag: ['Scout', 'Bolag A'], spel: [], scoutspel: null };
  assert.deepEqual(await utlagd(id, kropp), kvitto);
  assert.deepEqual([await namnet(), await steg.versioner(id), await steg.spelen(scout, id)], [nytt, 1, spelet]);
  const [rad, ...fler] = await steg.rader('SELECT action AS handling, operator_id AS bolag, subject_id AS id, to_jsonb(j)::text AS allt FROM identity.journal j WHERE request_id = $1', [kropp.nyckel]);
  assert.deepEqual([rad?.handling, rad?.bolag, rad?.id, fler], ['scene.released', null, id, []]);
  assert.ok(!String(rad?.allt).includes(DOLT), 'namnet står i journalen');

  const fore = await allt();
  assert.deepEqual(await utlagd(id, kropp), kvitto);
  assert.deepEqual(await sagt(), { andrad: false, nyttNamn: false, spel: [] });
  assert.deepEqual(await allt(), fore);
});

test('femtio spel hos två bolag följer scenen i ett enda tryck', async (t) => {
  const id = await nyKlar('femtio spel');
  await utlagd(id, tryck([a, b]));
  for (let nr = 1; nr <= 50; nr++) await steg.spelPa(nr % 2 === 0 ? a : b, id, `Spel ${nr}`);
  const kropp = tryck([scout], await bytBord(id, 'femtio spel', 'vinrod'));
  const start = performance.now();
  const { spel } = await utlagd(id, kropp);
  // Bara för kvittot. Klockan fäller inget.
  t.diagnostic(`Lägg ut med 50 spel: ${Math.round(performance.now() - start)} ms`);
  assert.equal((spel as unknown[]).length, 50);
  const nya = await steg.rader('SELECT 1 FROM publish.games g JOIN publish.game_versions n ON n.game_id = g.id AND n.version = g.current_version WHERE n.scene_id = $1 AND n.scene_version = 2', [id]);
  assert.equal(nya.length, 51);
  assert.deepEqual((await steg.journalen('scene.released', kropp.nyckel)).map(({ detalj }) => (detalj as { antal: number }).antal), [51]);
});

// Scenens bild ---------------------------------------------------------------------------------------------------

/** Sökvägarna till bilderna i scenens versioner, den första först. */
const bilderna = async (id: string): Promise<unknown[]> => (await steg.rader(
  'SELECT a.path FROM studio.scene_versions s LEFT JOIN studio.assets a ON a.id = s.still_asset_id WHERE s.scene_id = $1 ORDER BY s.version', [id])).map(({ path }) => path);
const SPARAD_BILD = [200, { sparad: true }];

test('bara Scouts utvecklare sparar en bild, och ett nej lämnar varken rad eller fil', async () => {
  const [id, film] = [await nyKlar('bildens rätt'), await nyKlar('bild av film', { dealer: 'film' })];
  const [fore, filerna] = [await allt(), bildlagret.sokvagar()];
  const ratt = { revision: 1, bild: provbild(1) };
  for (const [vem, svaret] of UTANFOR) {
    for (const scen of [id, ID.scener.scen1, randomUUID(), 'x']) {
      for (const kropp of [ratt, {}]) assert.deepEqual(await laggBild(vem, scen, kropp), svaret, `${vem} ${scen}`);
    }
  }
  for (const fel of [{ bild: provbild(1, { hojd: 721 }) }, { bild: 'x' }, { bild: null }, { revision: '1' }, { typ: 'image/jpeg' }]) {
    assert.deepEqual(await laggBild('utvecklare', id, { ...ratt, ...fel }), nej(422, 'ogiltigt'), JSON.stringify(fel));
  }
  // En för stor bild, och en kropp som är större än den största.
  for (const antal of [1_000_000, 1_500_000]) assert.deepEqual(await laggBild('utvecklare', id, { ...ratt, bild: provbild(1, { antal }) }), nej(413, 'for_stor'));
  for (const scen of [randomUUID(), 'x', id.toUpperCase(), ID.scener.scen1]) assert.deepEqual(await laggBild('utvecklare', scen, ratt), nej(404, 'saknas'), scen);
  assert.deepEqual(await laggBild('utvecklare', id, { ...ratt, revision: 2 }), nej(409, 'inaktuell'));
  assert.deepEqual(await laggBild('utvecklare', film, ratt), nej(403, 'nekad'));
  assert.deepEqual([await allt(), bildlagret.sokvagar()], [fore, filerna]);
  assert.deepEqual(await laggBild('utvecklare', id, ratt), SPARAD_BILD);
});

test('den nya versionen får sparningens bild, den gamla behåller sin, och utan bild eller lager läggs scenen ut ändå', async (t) => {
  const loggen = medLogg(t);
  const id = await nyKlar('med bild');
  // Den första bilden gäller. En till för samma sparning är ett omförsök, och inget nytt sparas.
  for (const tecken of [2, 2, 3]) assert.deepEqual(await laggBild('utvecklare', id, { revision: 1, bild: provbild(tecken) }), SPARAD_BILD);
  await utlagd(id, tryck([scout]));
  const [forsta] = await bilderna(id);
  assert.ok(bildlagret.sokvagar().includes(String(forsta)));

  let revision = await bytBord(id, 'med bild', 'vinrod');
  assert.deepEqual(await laggBild('utvecklare', id, { revision, bild: provbild(4) }), SPARAD_BILD);
  // En ny bild är ingen ändring i sig, men bordet är det.
  assert.deepEqual([(await utlagd(id, tryck([], revision))).utlaggning, (await utlagd(id, tryck([], revision))).ny], [2, false]);
  const [ett, tva] = await bilderna(id);
  assert.equal(ett, forsta);
  assert.notEqual(tva, forsta);
  for (const en of [ett, tva]) assert.ok(bildlagret.sokvagar().includes(String(en)));

  // Lagret tar emot bilden men svarar inte. Då läggs ingen rad in, och filen städas.
  revision = await bytBord(id, 'med bild', 'nattbla', revision);
  const [natet, filerna] = [globalThis.fetch, bildlagret.sokvagar()];
  let uppe = 0;
  const tappat = t.mock.method(globalThis, 'fetch', async (...fraga: Parameters<typeof fetch>) => {
    const svaret = await natet(...fraga);
    uppe = Math.max(uppe, bildlagret.sokvagar().length);
    return fraga[1]?.method === 'DELETE' ? svaret : Promise.reject(new Error('Svaret tappades.'));
  });
  assert.deepEqual(await laggBild('utvecklare', id, { revision, bild: provbild(5) }), nej(503, 'lagring'));
  tappat.mock.restore();
  assert.deepEqual([uppe, bildlagret.sokvagar()], [filerna.length + 1, filerna]);

  // Som i molnet innan lagret finns.
  delete process.env.FILLAGER;
  try {
    assert.deepEqual(await laggBild('utvecklare', id, { revision, bild: provbild(5) }), nej(503, 'lagring'));
  } finally {
    Object.assign(process.env, bildlagret.miljo);
  }
  assert.equal((await utlagd(id, tryck([], revision))).utlaggning, 3);
  assert.deepEqual(await bilderna(id), [ett, tva, null]);
  assert.doesNotMatch(loggen(), new RegExp(`${DOLT}|localhost|${bildlagret.miljo.FILLAGER_NYCKEL}`));
});

test('två bilder samtidigt ger en, och sparas scenen om under tiden blir det ingen', async () => {
  /** Båda har prövat platsen innan någon av dem får lägga upp sin bild. */
  const samtidigt = async (id: string, bilder: readonly string[]) => {
    const alla = Promise.withResolvers<void>();
    let antal = 0;
    bildlagret.lage.fore = async () => {
      if (++antal === bilder.length) alla.resolve();
      await alla.promise;
    };
    try {
      return (await Promise.all(bilder.map((bild) => laggBild('utvecklare', id, { revision: 1, bild })))).toSorted(([x], [y]) => x - y);
    } finally {
      bildlagret.lage.fore = null;
    }
  };
  for (const [namn, bilder] of [['två olika bilder', [provbild(6), provbild(7)]], ['två lika bilder', [provbild(8), provbild(8)]]] as const) {
    const id = await nyKlar(namn);
    const fore = bildlagret.sokvagar();
    assert.deepEqual(await samtidigt(id, bilder), [SPARAD_BILD, nej(409, 'inaktuell')], namn);
    await utlagd(id, tryck([scout]));
    const nya = bildlagret.sokvagar().filter((en) => !fore.includes(en));
    assert.deepEqual(nya, await bilderna(id), `${namn}: bara versionens fil ligger kvar`);
    assert.equal(nya.length, 1);
  }

  const id = await nyKlar('sparas om');
  const fore = bildlagret.sokvagar();
  bildlagret.lage.fore = async () => void await bytBord(id, 'sparas om', 'vinrod');
  try {
    assert.deepEqual(await laggBild('utvecklare', id, { revision: 1, bild: provbild(9) }), nej(409, 'inaktuell'));
  } finally {
    bildlagret.lage.fore = null;
  }
  assert.deepEqual(bildlagret.sokvagar(), fore);
  await utlagd(id, tryck([scout], 2));
  assert.deepEqual(await bilderna(id), [null]);
});

/**
 * Det som håller kvar det lyckade anropet, som bildens PUT är framme för: innan det skriver raden läser det scenen, och innan det
 * sparar läser det om sitt konto under kontots lås.
 */
const HALLER_KVAR: readonly [nar: string, las: string, varden: readonly unknown[]][] = [
  ['före raden', 'LOCK TABLE studio.scenes', []], ['före commit', 'SELECT pg_advisory_xact_lock(8, hashtext($1))', [ID.konton.scout]],
];
for (const [nar, las, varden] of HALLER_KVAR) {
  test(`nekas ett av två anrop med samma bild tar dess städning inte det andras fil, när det andra väntar ${nar}`, async () => {
    const id = await nyKlar(`nekad ${nar}`);
    const [fore, kropp] = [bildlagret.sokvagar(), { revision: 1, bild: provbild(10) }];
    const [framme, grind] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    let laset: Awaited<ReturnType<typeof osparad>> | undefined;
    // Den första bilden väntar framför lagret. Den andra går in, och fastnar sedan på låset.
    bildlagret.lage.fore = async () => {
      bildlagret.lage.fore = async () => void (laset = await osparad(admin, (tx) => tx.query(las, varden)));
      framme.resolve();
      await grind.promise;
    };
    try {
      const nekat = laggBild('utvecklare', id, kropp);
      await framme.promise;
      const lyckat = laggBild('scout', id, kropp);
      await steg.iKo(1);
      // Utloggad under förarbetet: anropet nekas när dess bild är uppe, och städar klart medan det andra väntar.
      await admin.query("DELETE FROM identity.sessions WHERE account_id = (SELECT account_id FROM identity.account_logins WHERE name_key = 'utvecklare-prov')");
      kakor.delete('utvecklare');
      grind.resolve();
      assert.deepEqual(await nekat, nej(401, 'ej_inloggad'));
      laset!.slapp();
      assert.deepEqual(await lyckat, SPARAD_BILD);
    } finally {
      bildlagret.lage.fore = null;
      grind.resolve();
      laset?.slapp();
      await laset?.klar;
    }
    await utlagd(id, tryck([scout]));
    const nya = bildlagret.sokvagar().filter((en) => !fore.includes(en));
    assert.deepEqual(nya, await bilderna(id), 'versionens fil ligger i lagret, och ingen annan');
    assert.equal(nya.length, 1);
  });
}

test('en utlagd scen sparas och läggs undan utan att bolagets version eller namn rörs, och det nya namnet når aldrig loggen', async (t) => {
  const loggen = medLogg(t);
  const { scen1: id } = ID.scener;
  const avtrycken = async () => ((await allt()) as { tabell: string }[]).filter(({ tabell }) => tabell !== 'studio.scenes');
  const fore = await avtrycken();
  // Scenen låstes utanför studion och har inget utkast.
  assert.deepEqual(await sparad('scout', id), [200, { scen: { id, namn: 'scen-1', utkast: null, revision: 1 } }]);
  const kropp = sparningen();
  const scen = { id, namn: kropp.namn, utkast: kropp.utkast, revision: 2 };
  assert.deepEqual(await spara('scout', id, kropp), [200, { scen }]);
  for (const undanlagd of [true, true, false]) assert.deepEqual(await lagg('scout', id, { undanlagd }), [200, { undanlagd }]);
  assert.deepEqual(await sparad('scout', id), [200, { scen }]);
  assert.deepEqual(await avtrycken(), fore);
  assert.deepEqual((await admin.query('SELECT label FROM studio.scenes WHERE id = $1', [id])).rows, [{ label: 'scen-1' }]);

  // Databasens eget fel bär hela raden. Det blir en kod, i svaret och i loggen.
  await admin.query(`CREATE FUNCTION studio.provets_fel() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Provets fel: % %', NEW.label, NEW.draft; END $$`);
  await admin.query('CREATE TRIGGER provets_fel BEFORE INSERT OR UPDATE ON studio.scenes FOR EACH ROW EXECUTE FUNCTION studio.provets_fel()');
  assert.deepEqual(await ny('scout', nyScen()), nej(503, 'otillganglig'));
  assert.deepEqual(await spara('scout', id, sparningen(2, 'nattbla')), nej(503, 'otillganglig'));
  assert.match(loggen(), /"kod":"otillganglig"/);
  assert.ok(!loggen().includes(DOLT), 'namnet står i loggen');
});
