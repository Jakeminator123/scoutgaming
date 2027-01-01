// Studions fyra rutter för scener, mot en riktig databas: node --test prov/klick/startat/studion/scenrutterna.test.ts
// Det är rutternas egna filer som körs, genom studions egen miljo.ts och som rollen studio, med riktiga inloggningar. Varken
// webben, studion eller Chrome startas. Reglerna i lagringen provas i innehall/scener. Här provas vem som kommer in, det som
// rutterna tar emot och det de svarar.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import process from 'node:process';
import { after, test, type TestContext } from 'node:test';
import tls from 'node:tls';
import { pathToFileURL } from 'node:url';
import { type Databaspool, skapaPool } from '@scout/grund-databas';
import { type Rutt, skapaApp, type Yta } from '@scout/grund-konton';
import { ID, INLOGGNING, laggInFixtur, PROVLOSENORD } from '@scout/prov-fixtur';
import { kravEgenDator, startaDatabas } from '../../startprogram/databasen.ts';
import { loggaInMed } from '../../startprogram/spelen.ts';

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
});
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

// Före importen av rutterna: de läser adressen en gång, och poolen tar Nodes egna certifikat.
tls.setDefaultCACertificates([...tls.getCACertificates('default'), databas.ca]);
for (const namn of ['VERCEL', 'VERCEL_PROJECT_PRODUCTION_URL', 'PORT']) delete process.env[namn];
Object.assign(process.env, { PUBLIK_ADRESS: URSPRUNG, STUDIO_DATABAS_URL: kravEgenDator(databas.studio) });

// Studion är inget paket som andra läser. Därför laddas filerna, och dörrarna står här en gång till. Varje sökväg står hel, så att
// verktyg/ciplan.ts ser den.
const ladda = async <T>(fil: string): Promise<T> => (await import(pathToFileURL(fil).href)) as T;
const { pool: studionsPool } = await ladda<{ pool(): Databaspool }>(join(import.meta.dirname, '../../../../ytor/studio/miljo.ts'));
pooler.push(studionsPool());
const { POST: NY } = await ladda<{ POST: Rutt }>(join(import.meta.dirname, '../../../../ytor/studio/app/api/scener/route.ts'));
const { PUT: SPARA } = await ladda<{ PUT: Rutt }>(join(import.meta.dirname, '../../../../ytor/studio/app/api/scener/[scen]/route.ts'));
const SPARAD = await ladda<{ GET: Rutt; HEAD: Rutt }>(join(import.meta.dirname, '../../../../ytor/studio/app/api/scener/[scen]/sparad/route.ts'));
const { POST: LAGET } = await ladda<{ POST: Rutt }>(join(import.meta.dirname, '../../../../ytor/studio/app/api/scener/[scen]/lage/route.ts'));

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
  // Bara krocken och ett ja bär scenen.
  if (svaret.status !== 200 && resten.kod !== 'krock') {
    assert.ok(!texten.includes(DOLT), `namnet står i ett nej: ${svaret.status}`);
    assert.deepEqual(Object.keys(resten), ['kod']);
  }
  return [svaret.status, resten];
}
type Vems = Vem | null;
const ny = (vem: Vems, kropp: unknown) => anropa(NY, 'POST', '', vem, kropp);
const spara = (vem: Vems, id: string, kropp: unknown) => anropa(SPARA, 'PUT', `/${id}`, vem, kropp);
const sparad = (vem: Vems, id: string, metod: 'GET' | 'HEAD' = 'GET') => anropa(SPARAD[metod], metod, `/${id}/sparad`, vem);
const lagg = (vem: Vems, id: string, kropp: unknown) => anropa(LAGET, 'POST', `/${id}/lage`, vem, kropp);

const UTKAST = { dealer: 'docka', bakgrund: 'farg-1a2b3c', bord: 'grafit', sko: 'sko', slask: 'slask' };
const nyScen = () => ({ id: randomUUID(), namn: `${DOLT} ett`, utkast: UTKAST });
const sparningen = (revision = 1, bord = 'vinrod') => ({ namn: `${DOLT} två`, utkast: { ...UTKAST, bord }, revision });
const nej = (status: number, kod: string) => [status, { kod }];

/** Tabellerna som rutterna skriver i eller kunde ha skrivit i. Scenens låsta versioner och bolagens tilldelningar är alltid orörda. */
const TABELLER = ['studio.scenes', 'studio.scene_versions', 'publish.operator_scenes', 'identity.journal'];
const allt = async (): Promise<unknown> => (await admin.query(TABELLER.map((tabell) =>
  `SELECT '${tabell}' AS tabell, count(*)::int AS rader, md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS avtryck FROM ${tabell} t`).join(' UNION ALL '))).rows;
/** Raderna som rutterna skriver på standard error. */
function medLogg(t: TestContext): () => string {
  const logg = t.mock.method(console, 'error', () => {});
  return () => logg.mock.calls.map(({ arguments: delar }) => delar.join(' ')).join('\n');
}

// Proven ---------------------------------------------------------------------------------------------------------

test('bara Scouts utvecklare kommer in, och nejet är detsamma för en scen som finns och en som inte finns', async () => {
  const egen = nyScen();
  assert.equal((await ny('scout', egen))[0], 200);
  const fall: [Vems, unknown[]][] = [
    [null, nej(401, 'ej_inloggad')], ['a1', nej(401, 'ej_inloggad')], ['aAdmin', nej(401, 'ej_inloggad')], ['bLasare', nej(401, 'ej_inloggad')], ['chef', nej(403, 'nekad')],
  ];
  const fore = await allt();
  for (const [vem, svaret] of fall) {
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
