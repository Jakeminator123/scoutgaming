// Studions rutter för filer och personer, mot en riktig databas och fillagret på den egna datorn:
// node --test prov/klick/startat/sidan/uppladdningen.test.ts
// Det är rutternas egna filer som körs, genom studions egen miljo.ts och som rollen studio, med riktiga inloggningar. Varken
// webben, studion eller Chrome startas. Personerna är påhittade, och filerna är några byte som görs här.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { after, test } from 'node:test';
import tls from 'node:tls';
import { pathToFileURL } from 'node:url';
import { type Databaspool, skapaPool, transaktion } from '@scout/grund-databas';
import { begarRadering, filsokvag, registreraFil, type Slag } from '@scout/grund-filer';
import { type Rutt, skapaApp, type Yta } from '@scout/grund-konton';
import { borjaRadera, lamnaSamtycke, lasPersoner, raderingsfoljd, skapaPerson } from '@scout/innehall-personer/lagring';
import { SAMTYCKESTEXT, UTKAST } from '@scout/innehall-personer/samtyckestext';
import { ID, INLOGGNING, laggInFixtur, PROVLOSENORD } from '@scout/prov-fixtur';
import { kravEgenDator, startaDatabas } from '../../startprogram/databasen.ts';
import { LAGERVAG, oppnaFillagret } from '../../startprogram/fillagret.ts';
import { loggaInMed } from '../../startprogram/spelen.ts';

const { konton: KONTON } = ID;

// Databasen, fillagret och studions egen miljö -------------------------------------------------------------------

const databas = await startaDatabas();
const pooler: Databaspool[] = [];
const nyPool = (adress: string): Databaspool => {
  const pool = skapaPool({ adress: kravEgenDator(adress), ca: databas.ca, max: 2, namn: 'prov' });
  pooler.push(pool);
  return pool;
};
const [admin, webbens, studions] = [databas.migrator, databas.webb, databas.studio].map(nyPool) as [Databaspool, Databaspool, Databaspool];
const mapp = await realpath(await mkdtemp(join(tmpdir(), 'scout-uppladdningen-')));
const lager = await oppnaFillagret();
const server = createServer(lager.framfor((_fraga, ut) => void ut.writeHead(404).end())).listen(0, '127.0.0.1');
await once(server, 'listening');
after(async () => {
  server.close();
  server.closeAllConnections();
  await lager.stang();
  for (const pool of pooler) await pool.end();
  await databas.stang();
  await rm(mapp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});
const URSPRUNG = `http://localhost:${(server.address() as AddressInfo).port}`;

await laggInFixtur(admin);
// Två konton till hos Scout, med samma lösenord som fixturens: en utvecklare, och en chef som inte har utvecklarens vy.
for (const [roll, namn] of [['developer', 'utvecklare-prov'], ['chief', 'chef-prov']]) {
  await admin.query(
    `WITH ny AS (
       INSERT INTO identity.accounts (role, display_name, password_salt, password_hash)
       SELECT $2, 'Extra prov', a.password_salt, a.password_hash FROM identity.accounts a WHERE a.id = $1 RETURNING id
     ) INSERT INTO identity.account_logins (name_key, account_id, kind) SELECT $3, id, 'name' FROM ny`,
    [KONTON.scout, roll, namn],
  );
}

// Allt före importen av rutterna: de läser adressen en gång, och poolen tar Nodes egna certifikat. Kopiorna av filerna som
// lämnas ut hamnar i den tillfälliga mappen, så den är provets egen.
tls.setDefaultCACertificates([...tls.getCACertificates('default'), databas.ca]);
for (const namn of ['VERCEL', 'VERCEL_PROJECT_PRODUCTION_URL', 'PORT', 'PERSONFILER_OPPNA']) delete process.env[namn];
Object.assign(process.env, {
  PUBLIK_ADRESS: URSPRUNG, STUDIO_DATABAS_URL: kravEgenDator(databas.studio), FILLAGER: `${URSPRUNG}${LAGERVAG}`, FILLAGER_NYCKEL: lager.nyckel,
  TEMP: mapp, TMP: mapp, TMPDIR: mapp,
});

// Studion är inget paket som andra läser. Därför laddas filerna, och dörrarna står här en gång till.
const studionsFil = async <T>(fil: string): Promise<T> =>
  (await import(pathToFileURL(join(import.meta.dirname, '../../../../ytor/studio', fil)).href)) as T;
pooler.push((await studionsFil<{ pool(): Databaspool }>('miljo.ts')).pool());
const { POST: TILLSTAND } = await studionsFil<{ POST: Rutt }>('app/api/filer/tillstand/route.ts');
const { POST: KLAR } = await studionsFil<{ POST: Rutt }>('app/api/filer/[tillstand]/klar/route.ts');
const FILEN = await studionsFil<{ GET: Rutt; HEAD: Rutt }>('app/api/fil/[id]/route.ts');
const { POST: PERSONER } = await studionsFil<{ POST: Rutt }>('app/api/personer/route.ts');
const { POST: SAMTYCKET } = await studionsFil<{ POST: Rutt }>('app/api/personer/[id]/samtycke/route.ts');

/** Grinden, i den här processen. Varje prov börjar med den stängd. */
const grinden = (varde?: string): void => {
  if (varde === undefined) delete process.env.PERSONFILER_OPPNA;
  else process.env.PERSONFILER_OPPNA = varde;
};
async function medOppenGrind<T>(gor: () => Promise<T>): Promise<T> {
  grinden('ja');
  try {
    return await gor();
  } finally {
    grinden();
  }
}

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
const anropa = async (rutt: Rutt, metod: string, vag: string, delar: Record<string, string>, vem: Vem | null, kropp?: unknown): Promise<Response> =>
  rutt(new Request(`${URSPRUNG}/api/${vag}`, {
    method: metod,
    headers: { cookie: vem ? await kakaFor(vem) : '', ...(metod === 'POST' && { origin: URSPRUNG, 'content-type': 'application/json' }) },
    ...(metod === 'POST' && { body: JSON.stringify(kropp) }),
  }), { params: Promise.resolve(delar) });

type Fil = { id: string; sha256: string; bytes: number; typ: string };
type Tillstand = { id: string; adress: string; huvuden: Record<string, string>; gallerTill: string };
type Utfall = [number, unknown];
/** Statusen, och felets kod eller hela svaret. */
const svarade = async (svaret: Response): Promise<Utfall> => {
  const kropp = (await svaret.json()) as Record<string, unknown>;
  return [svaret.status, kropp.kod ?? kropp];
};
/** Allt som den som frågar kan se, utom begärans eget id. */
const heltSvar = async (svaret: Response) =>
  ({ status: svaret.status, huvuden: [...svaret.headers], kropp: (await svaret.text()).replace(/"begaran":"[^"]+"/, '') });

const TYP: Partial<Record<Slag, string>> = { personer: 'application/pdf', filmklipp: 'video/mp4' };
let antal = 0;
/** Några påhittade byte, nya varje gång. */
const nyttInnehall = (): Buffer => Buffer.from(`påhittad fil nummer ${++antal}`);
const avtryck = (innehall: Uint8Array): string => createHash('sha256').update(innehall).digest('hex');
const fragan = (slag: string, person: string | null, innehall: Buffer = nyttInnehall()) =>
  ({ slag, person, sha256: avtryck(innehall), bytes: innehall.length, typ: TYP[slag as Slag] ?? 'model/gltf-binary' });

const begar = async (vem: Vem | null, fraga: object): Promise<Utfall> => svarade(await anropa(TILLSTAND, 'POST', 'filer/tillstand', {}, vem, fraga));
const klar = async (vem: Vem | null, id: string): Promise<Utfall> => svarade(await anropa(KLAR, 'POST', `filer/${id}/klar`, { tillstand: id }, vem, {}));
const hamta = (vem: Vem | null, id: string, metod: 'GET' | 'HEAD' = 'GET'): Promise<Response> => anropa(FILEN[metod], metod, `fil/${id}`, { id }, vem);
/** Som webbläsaren: utan kaka, med adressen och huvudena ur tillståndet. */
const skicka = async ({ adress, huvuden }: Tillstand, innehall: Buffer): Promise<number> =>
  (await fetch(adress, { method: 'PUT', headers: huvuden, body: new Uint8Array(innehall) })).status;

async function tillstandet(slag: Slag, person: string | null, innehall: Buffer, vem: Vem = 'scout'): Promise<Tillstand> {
  const [status, svaret] = await begar(vem, fragan(slag, person, innehall));
  assert.equal(status, 200, `${slag}: ${JSON.stringify(svaret)}`);
  return svaret as Tillstand;
}
/** Tillståndet, och filen som ligger uppe men inte är klar. */
async function uppe(slag: Slag, person: string | null, vem: Vem = 'scout'): Promise<Tillstand & { innehall: Buffer }> {
  const innehall = nyttInnehall();
  const tillstand = await tillstandet(slag, person, innehall, vem);
  assert.equal(await skicka(tillstand, innehall), 201);
  return { ...tillstand, innehall };
}
/** Hela vägen. */
async function uppladdad(slag: Slag, person: string | null): Promise<Tillstand & { innehall: Buffer; fil: Fil }> {
  const klart = await uppe(slag, person);
  const [status, svaret] = await klar('scout', klart.id);
  assert.equal(status, 200, `${slag}: ${JSON.stringify(svaret)}`);
  return { ...klart, fil: (svaret as { fil: Fil }).fil };
}

// Det som är sparat, och personerna ------------------------------------------------------------------------------

const TABELLER = ['studio.upload_permits', 'studio.assets', 'studio.persons', 'studio.person_consents', 'studio.jobs', 'identity.journal'];
/** Antalet rader och ett avtryck av dem, för varje tabell som rutterna och raderingen skriver i. */
const sparat = async (): Promise<unknown> => (await admin.query(TABELLER.map((tabell) =>
  `SELECT '${tabell}' AS tabell, count(*)::int AS rader, md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS avtryck FROM ${tabell} t`).join(' UNION ALL '))).rows;
const raden = async (id: string): Promise<{ person: string | null; slag: string; begard: boolean } | undefined> =>
  (await admin.query<{ person: string | null; slag: string; begard: boolean }>(
    'SELECT person_id AS person, kind AS slag, delete_requested_at IS NOT NULL AS begard FROM studio.assets WHERE id = $1', [id])).rows[0];

/** En rad i registret utan en fil i lagret. */
async function registrera(slag: Slag, personId: string | null, store: 'blob' | 'public' = 'blob'): Promise<string> {
  const [id, sha256, contentType] = [randomUUID(), avtryck(nyttInnehall()), TYP[slag] ?? 'model/gltf-binary'];
  await transaktion(admin, (tx) => registreraFil(tx, { id, slag, store, sha256, bytes: 4, contentType, personId, path: filsokvag(slag, id, sha256, contentType) }));
  return id;
}
const FORE = new Date(Date.now() - 60_000);
/** En påhittad person. ja: ett samtycke med bevis, ett utan bevisfil, eller inget. */
async function nyPerson(ja: 'med bevis' | 'utan bevis' | 'inget' = 'med bevis'): Promise<{ id: string; namn: string }> {
  const person = { id: randomUUID(), namn: `Provfigur ${++antal}` };
  const vem = { kontoId: KONTON.scout, nu: FORE };
  await transaktion(studions, (tx) => skapaPerson(tx, { ...person, ...vem }));
  if (ja === 'inget') return person;
  const bevisFilId = ja === 'med bevis' ? await registrera('personer', person.id) : null;
  await transaktion(studions, (tx) => lamnaSamtycke(tx, {
    personId: person.id, samtycke: 'bygga-och-visa', textversion: 'text-1', satt: 'papper', bevisFilId, ...vem,
  }));
  return person;
}
const taTillbaka = ({ id }: { id: string }) => admin.query('UPDATE studio.person_consents SET withdrawn_at = now() WHERE person_id = $1', [id]);
/** Trycket på Radera. Personen är sedan på väg bort. */
async function radera({ id, namn }: { id: string; namn: string }): Promise<void> {
  const { kvitto } = await raderingsfoljd(studions, id);
  await transaktion(studions, (tx) => borjaRadera(tx, { personId: id, namn, kvitto, spelIds: [], kontoId: KONTON.scout, nu: new Date() }));
}

const NEKAD: Utfall = [403, 'nekad'];
const SAKNAS: Utfall = [404, 'saknas'];

// Grinden --------------------------------------------------------------------------------------------------------

test('med stängd grind nekas varje fil med en person, också beviset, och bara exakt ja öppnar den', async () => {
  const { id: person } = await nyPerson();
  const fore = await sparat();
  for (const varde of [undefined, '', '1', 'true', 'Ja', 'ja ', 'nej']) {
    grinden(varde);
    for (const slag of ['dockor', 'rorelser', 'filmklipp', 'personer']) {
      // En okänd person får samma nej, så svaret säger inte vilka som finns.
      for (const vems of [person, randomUUID()]) assert.deepEqual(await begar('scout', fragan(slag, vems)), NEKAD, `${varde} ${slag}`);
    }
  }
  grinden();
  assert.deepEqual(await sparat(), fore);
  // Samma frågor med öppen grind. Annars hade nejen ovan kunnat bero på något annat.
  await medOppenGrind(async () => {
    for (const slag of ['dockor', 'rorelser', 'filmklipp', 'personer'] as const) await tillstandet(slag, person, nyttInnehall());
  });
});

test('stängs grinden efter tillståndet nekas slutanropet, och också ett slutanrop som redan har lyckats', async () => {
  const { id: person } = await nyPerson();
  const { id } = await medOppenGrind(() => uppe('filmklipp', person));
  const fore = await sparat();
  for (const _ of [1, 2]) assert.deepEqual(await klar('scout', id), NEKAD);
  assert.deepEqual(await sparat(), fore);

  const ja = await medOppenGrind(() => klar('scout', id));
  assert.equal(ja[0], 200);
  assert.deepEqual(await raden(id), { person, slag: 'filmklipp', begard: false });
  assert.deepEqual(await klar('scout', id), NEKAD);
  assert.deepEqual(await medOppenGrind(() => klar('scout', id)), ja);
});

test('öppen grind kräver ett ja som gäller, både när tillståndet begärs och i slutanropet', () => medOppenGrind(async () => {
  const [utan, utanBevis, tillbaka, raderas] = [await nyPerson('inget'), await nyPerson('utan bevis'), await nyPerson(), await nyPerson()];
  await taTillbaka(tillbaka);
  await radera(raderas);
  const fall: [string, string, Utfall][] = [
    ['utan ja', utan.id, [409, 'samtycke_saknas']], ['utan bevis', utanBevis.id, [409, 'samtycke_saknas']],
    ['återkallat', tillbaka.id, [409, 'samtycke_saknas']], ['raderas', raderas.id, [409, 'person_raderas']], ['okänd', randomUUID(), SAKNAS],
  ];
  const fore = await sparat();
  for (const [vad, person, nej] of fall) {
    for (const slag of ['dockor', 'personer']) assert.deepEqual(await begar('scout', fragan(slag, person)), nej, `${vad} ${slag}`);
  }
  assert.deepEqual(await sparat(), fore);

  // Mellan stegen: tillståndet gavs medan jaet gällde, och filen ligger redan uppe. Raderas personen är det databasens egen
  // spärr som säger nej, redan när filen registreras.
  for (const [andra, nej] of [[taTillbaka, [409, 'samtycke_saknas']], [radera, [422, 'ogiltig_data']]] as const) {
    const person = await nyPerson();
    const { id } = await uppe('filmklipp', person.id);
    await andra(person);
    const innan = await sparat();
    assert.deepEqual(await klar('scout', id), nej);
    assert.deepEqual([await sparat(), await raden(id)], [innan, undefined]);
  }
}));

test('en docka utan person går hela vägen med stängd grind, och slaget personer utan person nekas alltid', async () => {
  for (const slag of ['dockor', 'rorelser', 'filmklipp'] as const) {
    const { id, adress, innehall, fil } = await uppladdad(slag, null);
    assert.deepEqual(fil, { id, sha256: avtryck(innehall), bytes: innehall.length, typ: TYP[slag] ?? 'model/gltf-binary' });
    assert.deepEqual(await raden(id), { person: null, slag, begard: false });
    assert.ok(adress.startsWith(`${URSPRUNG}${LAGERVAG}/${slag}/${id}/`) && !adress.includes(lager.nyckel));

    const svaret = await hamta('utvecklare', id);
    assert.deepEqual([svaret.status, svaret.headers.get('content-type'), Buffer.from(await svaret.arrayBuffer())], [200, fil.typ, innehall]);
    assert.match(svaret.headers.get('cache-control') ?? '', /private/);
  }
  const fore = await sparat();
  const utanPerson = async (): Promise<Utfall> => begar('scout', fragan('personer', null));
  assert.deepEqual([await utanPerson(), await medOppenGrind(utanPerson)], [[400, 'felformad'], [400, 'felformad']]);
  for (const fel of [{ slag: 'bord' }, { slag: 'rigg' }, { person: 'person-1' }, { sha256: 'x' }, { bytes: 0 }, { filnamn: 'namn.glb' }]) {
    assert.deepEqual(await begar('scout', { ...fragan('dockor', null), ...fel }), [422, 'ogiltigt'], JSON.stringify(fel));
  }
  assert.deepEqual(await begar('scout', { ...fragan('dockor', null), typ: 'image/svg+xml' }), [415, 'fel_typ']);
  assert.deepEqual(await begar('scout', { ...fragan('dockor', null), bytes: 251 * 1024 * 1024 }), [413, 'for_stor']);
  assert.deepEqual(await sparat(), fore);
});

// Slutanropet ----------------------------------------------------------------------------------------------------

test('två samtidiga slutanrop ger en fil, och ett till ger samma svar', async () => {
  const { id } = await uppe('dockor', null);
  const [forsta, andra] = await Promise.all([klar('scout', id), klar('scout', id)]);
  assert.equal(forsta[0], 200);
  assert.deepEqual(andra, forsta);
  const fore = await sparat();
  assert.deepEqual(await klar('scout', id), forsta);
  assert.deepEqual(await sparat(), fore);
});

test('en fil som saknas, är för kort eller har fel innehåll blir aldrig klar', async () => {
  const innehall = nyttInnehall();
  const tillstand = await tillstandet('dockor', null, innehall);
  const fore = await sparat();
  assert.deepEqual(await klar('scout', tillstand.id), SAKNAS);
  assert.equal(await skicka(tillstand, innehall.subarray(1)), 400);
  assert.deepEqual(await klar('scout', tillstand.id), SAKNAS);
  // Rätt antal byte men fel fil. Den ligger uppe, och adressen skriver aldrig över den.
  assert.equal(await skicka(tillstand, Buffer.alloc(innehall.length, 1)), 201);
  assert.equal(await skicka(tillstand, innehall), 409);
  for (const _ of [1, 2]) assert.deepEqual(await klar('scout', tillstand.id), [409, 'inaktuell']);
  assert.deepEqual([await sparat(), await raden(tillstand.id)], [fore, undefined]);
});

test('ett gammalt tillstånd väcker inget: varken en fil som är begärd bort eller en vars tid har gått ut', async () => {
  const { id, adress, huvuden, gallerTill, innehall } = await uppladdad('dockor', null);
  await transaktion(studions, (tx) => begarRadering(tx, { ids: [id] }));
  const borttagen = await sparat();
  assert.deepEqual(await klar('scout', id), SAKNAS);
  // Filen är borta ur lagret, och samma adress lägger upp den igen så länge tiden räcker.
  assert.equal((await fetch(adress.split('?')[0]!, { method: 'DELETE', headers: { authorization: `Bearer ${lager.nyckel}` } })).status, 204);
  assert.deepEqual(await klar('scout', id), SAKNAS);
  assert.equal(await skicka({ id, adress, huvuden, gallerTill }, innehall), 201);
  assert.deepEqual(await klar('scout', id), SAKNAS);
  assert.deepEqual([await sparat(), (await raden(id))?.begard], [borttagen, true]);

  const sent = await uppe('dockor', null);
  await admin.query("UPDATE studio.upload_permits SET created_at = now() - interval '1 hour', expires_at = now() - interval '1 second' WHERE id = $1", [sent.id]);
  const fore = await sparat();
  assert.deepEqual(await klar('scout', sent.id), [409, 'inaktuell']);
  assert.deepEqual([await sparat(), await raden(sent.id)], [fore, undefined]);
});

// Kontona --------------------------------------------------------------------------------------------------------

test('varje rutt säger nej till alla utom Scouts utvecklare, lika för en fil som finns och en som inte finns', async () => {
  const { id: person } = await nyPerson();
  const [oppet, neutral, personens] = await medOppenGrind(async () => [await uppe('dockor', null), await uppladdad('dockor', null), await uppladdad('filmklipp', person)] as const);
  const fall: [Vem | null, Utfall][] = [
    [null, [401, 'ej_inloggad']], ['a1', [401, 'ej_inloggad']], ['aAdmin', [401, 'ej_inloggad']], ['bLasare', [401, 'ej_inloggad']], ['chef', NEKAD],
  ];
  const fore = await sparat();
  for (const [vem, nej] of fall) {
    assert.deepEqual(await begar(vem, fragan('dockor', null)), nej, `${vem} tillstånd`);
    for (const id of [oppet.id, neutral.id, randomUUID()]) assert.deepEqual(await klar(vem, id), nej, `${vem} slutanrop`);
    for (const id of [neutral.id, personens.id, randomUUID(), 'inget-id']) {
      assert.deepEqual(await svarade(await hamta(vem, id)), nej, `${vem} fil`);
      assert.equal((await hamta(vem, id, 'HEAD')).status, nej[0], `${vem} fil`);
    }
  }
  assert.deepEqual(await sparat(), fore);

  // En kollega med samma rätt når filerna, men aldrig tillståndet som någon annan har begärt.
  for (const id of [oppet.id, neutral.id, randomUUID()]) assert.deepEqual(await klar('utvecklare', id), SAKNAS);
  assert.deepEqual(await sparat(), fore);
  for (const vem of ['scout', 'utvecklare'] as const) {
    for (const { id, innehall } of [neutral, personens]) assert.deepEqual(Buffer.from(await (await hamta(vem, id)).arrayBuffer()), innehall);
  }
  assert.equal((await klar('scout', oppet.id))[0], 200);
});

test('en person som raderas och en fil som är begärd bort ger exakt samma svar som ett okänt id', async () => {
  const [person, tillbaka] = [await nyPerson(), await nyPerson()];
  const [personens, beviset, neutral, kvar] = await medOppenGrind(async () => [
    await uppladdad('filmklipp', person.id), await uppladdad('personer', person.id), await uppladdad('dockor', null), await uppladdad('dockor', tillbaka.id),
  ] as const);
  // Hämtade en gång, så att en kopia ligger i processens egen cache.
  for (const { id } of [personens, beviset, neutral]) assert.equal((await hamta('scout', id)).status, 200);
  await radera(person);
  await transaktion(studions, (tx) => begarRadering(tx, { ids: [neutral.id] }));

  const allt = async (id: string, metod: 'GET' | 'HEAD') => heltSvar(await hamta('scout', id, metod));
  const [annatSlag, publik] = [await registrera('bord', null), await registrera('dockor', null, 'public')];
  for (const metod of ['GET', 'HEAD'] as const) {
    const okant = await allt(randomUUID(), metod);
    assert.equal(okant.status, 404);
    for (const id of [personens.id, beviset.id, neutral.id, annatSlag, publik, 'inget-id']) assert.deepEqual(await allt(id, metod), okant, metod);
  }
  assert.equal((await raden(personens.id))?.begard, false, 'det är personens läge som nekar, inte filens');
  // En annan persons fil berörs inte.
  assert.equal((await hamta('scout', kvar.id)).status, 200);
});

test('en omärkt fil i en persons underlag visas, men aldrig när raderingen har börjat', async () => {
  const [person, granne] = [await nyPerson(), await nyPerson()];
  const [underlag, grannens] = [await uppladdad('dockor', null), await uppladdad('dockor', null)];
  for (const [{ id }, vems] of [[underlag, person], [grannens, granne]] as const) {
    await admin.query("INSERT INTO studio.person_inputs (person_id, kind, asset_id) VALUES ($1, 'scan', $2)", [vems.id, id]);
  }
  const fragor: Record<string, (id: string) => Promise<Response>> = {
    GET: (id) => hamta('scout', id),
    HEAD: (id) => hamta('scout', id, 'HEAD'),
    slutanropet: (id) => anropa(KLAR, 'POST', `filer/${id}/klar`, { tillstand: id }, 'scout', {}),
  };
  for (const [vad, fraga] of Object.entries(fragor)) assert.equal((await fraga(underlag.id)).status, 200, vad);

  await radera(person);
  assert.deepEqual(await raden(underlag.id), { person: null, slag: 'dockor', begard: false }, 'det är personens läge som nekar, inte filens');
  for (const [vad, fraga] of Object.entries(fragor)) {
    const okant = await heltSvar(await fraga(randomUUID()));
    assert.equal(okant.status, 404, vad);
    assert.deepEqual(await heltSvar(await fraga(underlag.id)), okant, vad);
    assert.equal((await fraga(grannens.id)).status, 200, `${vad}: grannens fil berörs inte`);
  }
});

// Personerna och samtycket ---------------------------------------------------------------------------------------

const TEXTEN = { textversion: SAMTYCKESTEXT.version };
const provperson = () => ({ id: randomUUID(), namn: `Provperson ${++antal}` });
const laggTill = (vem: Vem | null, kropp: object): Promise<Response> => anropa(PERSONER, 'POST', 'personer', {}, vem, kropp);
const sagJa = (vem: Vem | null, id: string, kropp: object = TEXTEN): Promise<Response> => anropa(SAMTYCKET, 'POST', `personer/${id}/samtycke`, { id }, vem, kropp);
const journalen = async (id: string): Promise<unknown[]> => (await admin.query(
  "SELECT action, operator_id AS bolag, actor_id AS vem, detail - 'av' AS detalj FROM identity.journal WHERE subject_kind = 'person' AND subject_id = $1 ORDER BY id", [id])).rows;
const OGILTIGT: Utfall = [422, 'ogiltigt'];

test('bara Scouts utvecklare lägger till en person och sparar ett ja, och ett nej säger aldrig om personen finns', async () => {
  const [finns, raderas] = [await nyPerson('inget'), await nyPerson('inget')];
  await radera(raderas);
  const fall: [Vem | null, Utfall][] = [
    [null, [401, 'ej_inloggad']], ['a1', [401, 'ej_inloggad']], ['aAdmin', [401, 'ej_inloggad']], ['bLasare', [401, 'ej_inloggad']], ['chef', NEKAD],
  ];
  const fore = await sparat();
  for (const [vem, nej] of fall) {
    const okant = provperson();
    const [nyOkand, jaOkand] = [await laggTill(vem, okant), await sagJa(vem, okant.id)];
    assert.deepEqual([await svarade(nyOkand.clone()), await svarade(jaOkand.clone())], [nej, nej], `${vem}`);
    const [nyttNej, jaNej] = [await heltSvar(nyOkand), await heltSvar(jaOkand)];
    for (const person of [finns, raderas]) {
      for (const kropp of [person, { ...person, namn: okant.namn }, {}]) assert.deepEqual(await heltSvar(await laggTill(vem, kropp)), nyttNej, `${vem} ny person`);
      for (const kropp of [TEXTEN, { textversion: 'text-0' }, {}]) assert.deepEqual(await heltSvar(await sagJa(vem, person.id, kropp)), jaNej, `${vem} samtycke`);
    }
  }
  assert.deepEqual(await sparat(), fore);
  // Samma frågor från den som har rätten. Annars hade nejen ovan kunnat bero på något annat.
  const ny = provperson();
  assert.deepEqual(await svarade(await laggTill('utvecklare', ny)), [200, { person: { id: ny.id } }]);
  assert.equal((await sagJa('utvecklare', ny.id)).status, 200);
});

test('dubbla tryck och ett omförsök ger en person, ett samtycke och en rad var i journalen', async () => {
  const person = provperson();
  const ja: Utfall = [200, { person: { id: person.id } }];
  const tryck = async (): Promise<Utfall> => svarade(await laggTill('scout', person));
  assert.deepEqual(await Promise.all([tryck(), tryck()]), [ja, ja]);
  const skapad = { action: 'person.created', bolag: null, vem: KONTON.scout, detalj: {} };
  assert.deepEqual(await journalen(person.id), [skapad]);
  const enPerson = await sparat();
  // Svaret kom aldrig fram, och webbläsaren frågar igen.
  assert.deepEqual(await tryck(), ja);
  assert.deepEqual(await svarade(await laggTill('scout', { ...person, namn: 'Provperson med annat namn' })), [409, 'annan_person']);
  for (const fel of [{ id: person.id }, { ...person, id: 'x' }, { ...person, id: person.id.toUpperCase() }, { ...person, namn: ' ' }, { ...person, kontoId: KONTON.aAdmin }]) {
    assert.deepEqual(await svarade(await laggTill('scout', fel)), OGILTIGT, JSON.stringify(fel));
  }
  assert.deepEqual(await sparat(), enPerson);

  const samtyck = async (): Promise<Utfall> => svarade(await sagJa('scout', person.id));
  const [forsta, andra] = await Promise.all([samtyck(), samtyck()]);
  const { rows } = await admin.query<{ id: string }>(
    'SELECT id, scope, text_version, how, document_asset_id, withdrawn_at, recorded_by FROM studio.person_consents WHERE person_id = $1', [person.id]);
  const samtyckeId = rows[0]?.id;
  assert.deepEqual(rows, [{
    id: samtyckeId, scope: 'bygga-och-visa', text_version: SAMTYCKESTEXT.version, how: 'last-pa-skarmen', document_asset_id: null, withdrawn_at: null, recorded_by: KONTON.scout,
  }]);
  assert.deepEqual([forsta, andra], [[200, { samtycke: { id: samtyckeId } }], [200, { samtycke: { id: samtyckeId } }]]);
  assert.deepEqual(await journalen(person.id), [skapad, { ...skapad, action: 'person.consented', detalj: { samtyckeId } }]);
  const ettJa = await sparat();
  assert.deepEqual(await samtyck(), forsta);
  for (const fel of [{}, { ...TEXTEN, satt: 'papper' }, { ...TEXTEN, bevisFilId: randomUUID() }, { textversion: 'Text 1' }]) {
    assert.deepEqual(await svarade(await sagJa('scout', person.id, fel)), OGILTIGT, JSON.stringify(fel));
  }
  assert.deepEqual(await svarade(await sagJa('scout', 'inget-id')), OGILTIGT);
  assert.deepEqual(await sparat(), ettJa);
});

test('en person som raderas, är raderad eller inte finns får inget samtycke, och id:t går inte att använda igen', async () => {
  const [raderas, raderad] = [await nyPerson('inget'), await nyPerson('inget')];
  for (const person of [raderas, raderad]) await radera(person);
  // Raderingens sista steg, förbi koden.
  await admin.query("UPDATE studio.persons SET status = 'erased', erased_at = now(), label = 'Raderad person' WHERE id = $1", [raderad.id]);
  const fore = await sparat();
  assert.deepEqual(await svarade(await sagJa('scout', randomUUID())), SAKNAS);
  for (const [person, nej] of [[raderas, [409, 'person_raderas']], [raderad, [409, 'raderad']]] as const) {
    assert.deepEqual(await svarade(await sagJa('scout', person.id)), nej);
    for (const namn of [person.namn, 'Raderad person', 'Provperson med annat namn']) assert.deepEqual(await svarade(await laggTill('scout', { id: person.id, namn })), nej, namn);
  }
  assert.deepEqual(await sparat(), fore);
});

test('den som läste en annan version av texten får inaktuell, och inget sparas', async () => {
  const { id } = await nyPerson('inget');
  const fore = await sparat();
  for (const textversion of ['text-1', `${UTKAST}0`, `${SAMTYCKESTEXT.version}.1`]) {
    for (const vems of [id, randomUUID()]) assert.deepEqual(await svarade(await sagJa('scout', vems, { textversion })), [409, 'inaktuell'], textversion);
  }
  assert.deepEqual(await sparat(), fore);
});

test('ett ja på sidan i dag räcker inte till något, och namnet står varken i svaren eller i journalen', async () => {
  const person = { id: randomUUID(), namn: 'Provperson Hemlig' };
  const svaren = [
    await laggTill('scout', person), await laggTill('scout', { ...person, namn: `${person.namn} Två` }), await laggTill('scout', { ...person, namn: `${person.namn}\u200b` }),
    await sagJa('scout', person.id), await sagJa('scout', person.id, { textversion: 'text-1' }),
  ];
  assert.deepEqual(svaren.map(({ status }) => status), [200, 409, 422, 200, 409]);
  for (const svaret of svaren) assert.doesNotMatch(JSON.stringify(await heltSvar(svaret)), /Hemlig/);
  assert.equal((await journalen(person.id)).length, 2);
  assert.deepEqual((await admin.query("SELECT FROM identity.journal j WHERE j::text LIKE '%Hemlig%'")).rows, []);

  // Med en godkänd text saknas beviset i stället. Inget av dem öppnar vägen för en fil.
  const lage = SAMTYCKESTEXT.version.startsWith(UTKAST) ? 'samtycke-saknas' : 'bevis-saknas';
  assert.deepEqual((await lasPersoner(studions, new Date())).find(({ id }) => id === person.id), { ...person, lage });
  const fore = await sparat();
  await medOppenGrind(async () => {
    for (const slag of ['dockor', 'filmklipp', 'personer']) assert.deepEqual(await begar('scout', fragan(slag, person.id)), [409, 'samtycke_saknas'], slag);
  });
  assert.deepEqual(await sparat(), fore);
});
