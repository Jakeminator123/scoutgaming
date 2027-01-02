// Studions rutter för filer, personer, dealrar, jobb, provrundan, tagningar och dockor, mot en riktig databas och fillagret på den egna datorn:
// node --test prov/klick/startat/studion/uppladdningen.test.ts
// Det är rutternas egna filer som körs, genom studions egen miljo.ts och som rollen studio, med riktiga inloggningar. Varken
// webben, studion eller Chrome startas. Personerna och dealrarna är påhittade, och filerna är några byte som görs här.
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
import { type Databaspool, type Las, skapaPool, STUDIOGRANSER, transaktion, type Tx } from '@scout/grund-databas';
import { begarRadering, filsokvag, registreraFil, type Slag } from '@scout/grund-filer';
import { koa } from '@scout/grund-jobb';
import { type App, provaSida, type Rutt, skapaApp, type Yta } from '@scout/grund-konton';
import { lasDockor } from '@scout/innehall-dockor/lagring';
import { valbaraFilmer } from '@scout/innehall-filmklipp/foljdval';
import { sparaSnitt, sparaStillbilder, sparaTagning } from '@scout/innehall-filmklipp/lagring';
import { ledkanter } from '@scout/innehall-filmklipp/strecken';
import type { Snitt, Snittled, Tagningsuppgift } from '@scout/innehall-filmklipp/tagning';
import { borjaRadera, lamnaSamtycke, lasPersoner, raderingsfoljd, skapaPerson } from '@scout/innehall-personer/lagring';
import { SAMTYCKESTEXT, UTKAST } from '@scout/innehall-personer/samtyckestext';
import { ID, INLOGGNING, laggInFixtur, PROVLOSENORD } from '@scout/prov-fixtur';
import { provhand, PROVHANDER } from '@scout/spel-blackjack/spelbord/provhand';
import { kravEgenDator, startaDatabas } from '../../startprogram/databasen.ts';
import { LAGERVAG, oppnaFillagret } from '../../startprogram/fillagret.ts';
import { loggaInMed } from '../../startprogram/spelen.ts';
import { type Bestallstudion, provaBestallarkonton, provaBestallarperson, provaGorKlar, provaRaknaFram } from './bestallningen.ts';
import { type Dealerstudion, provaDealerkontona, provaDealerlaget, provaDealerraderingen } from './dealrarutterna.ts';
import { type Klippstudion, provaKlippersonen, provaKlippkontona, provaKlipptagningen, provaKlipptrycken } from './klipprutten.ts';
import { provaDetSomInteGar, provaGorklarsKonton, provaGorklarsPerson, provaGorklarsTryck, type Rorelsestudion } from './gor-klara.ts';
import { type Granskningen, provaBockarna, provaBockensFiler, provaGranskarna, provaGranskningensGrind } from './granskningen.ts';
import {
  provaBeviset, provaFilerna, provaFilmensKnytning, provaHelaVagen, provaKnytningen, provaKontona, provaSammaFil, provaStangdGrind, provaTrycken, type Studion,
} from './mottagningen.ts';

const { konton: KONTON } = ID;

// Databasen, fillagret och studions egen miljö -------------------------------------------------------------------

const databas = await startaDatabas();
const pooler: Databaspool[] = [];
const nyPool = (adress: string): Databaspool => {
  const pool = skapaPool({ adress: kravEgenDator(adress), ca: databas.ca, max: 2, namn: 'prov' });
  pooler.push(pool);
  return pool;
};
const [admin, webbens, studions, arbetarens] = [databas.migrator, databas.webb, databas.studio, databas.dealerworker].map(nyPool) as [Databaspool, Databaspool, Databaspool, Databaspool];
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
const { POST: DEALRAR } = await studionsFil<{ POST: Rutt }>('app/api/dealrar/route.ts');
const { POST: DOCKOR } = await studionsFil<{ POST: Rutt }>('app/api/dockor/route.ts');
const { POST: GRANSKA } = await studionsFil<{ POST: Rutt }>('app/api/dockor/[id]/granska/route.ts');
const { POST: KNYT } = await studionsFil<{ POST: Rutt }>('app/api/dealrar/[id]/person/route.ts');
const FOLJDEN = await studionsFil<{ GET: Rutt; HEAD: Rutt }>('app/api/personer/[id]/foljd/route.ts');
const { POST: RADERA } = await studionsFil<{ POST: Rutt }>('app/api/personer/[id]/radera/route.ts');
const JOBBET = await studionsFil<{ GET: Rutt; HEAD: Rutt }>('app/api/jobb/[id]/route.ts');
const { POST: AVBRYT } = await studionsFil<{ POST: Rutt }>('app/api/jobb/[id]/avbryt/route.ts');
const { POST: PROVRUNDA } = await studionsFil<{ POST: Rutt }>('app/api/provrunda/route.ts');
const { POST: TAGNINGAR } = await studionsFil<{ POST: Rutt }>('app/api/tagningar/route.ts');
const { PUT: SNITTET } = await studionsFil<{ PUT: Rutt }>('app/api/tagningar/[id]/snitt/route.ts');
const { POST: KLIPPEN } = await studionsFil<{ POST: Rutt }>('app/api/tagningar/[id]/klipp/route.ts');
const { POST: TAGNINGEN_BORT } = await studionsFil<{ POST: Rutt }>('app/api/tagningar/[id]/radera/route.ts');
const { POST: GORKLAR } = await studionsFil<{ POST: Rutt }>('app/api/dealrar/[id]/gor-klara/route.ts');
const { koaRorelserna } = await studionsFil<{ koaRorelserna: Rorelsestudion['koa'] }>('gor-klara.ts');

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
const SKRIVER: ReadonlySet<string> = new Set(['POST', 'PUT']);
const anropa = async (rutt: Rutt, metod: string, vag: string, delar: Record<string, string>, vem: Vem | null, kropp?: unknown): Promise<Response> =>
  rutt(new Request(`${URSPRUNG}/api/${vag}`, {
    method: metod,
    headers: { cookie: vem ? await kakaFor(vem) : '', ...(SKRIVER.has(metod) && { origin: URSPRUNG, 'content-type': 'application/json' }) },
    ...(SKRIVER.has(metod) && { body: JSON.stringify(kropp) }),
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

const TYP: Partial<Record<Slag | 'bevis', string>> = { personer: 'application/pdf', bevis: 'application/pdf', filmklipp: 'video/mp4', scener: 'image/webp' };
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

const TABELLER = ['studio.upload_permits', 'studio.assets', 'studio.persons', 'studio.person_consents', 'studio.jobs', 'identity.journal', 'studio.dealers', 'studio.film_takes', 'studio.film_take_cuts',
  'studio.dealer_versions', 'studio.dealer_version_checks'];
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
  await transaktion(studions, (tx) => borjaRadera(tx, { personId: id, namn, kvitto, kontoId: KONTON.scout, nu: new Date() }));
}

const NEKAD: Utfall = [403, 'nekad'];
const SAKNAS: Utfall = [404, 'saknas'];

// Grinden --------------------------------------------------------------------------------------------------------

test('med stängd grind nekas varje fil med en person, också beviset, och bara exakt ja öppnar den', async () => {
  const { id: person } = await nyPerson();
  const fore = await sparat();
  for (const varde of [undefined, '', '1', 'true', 'Ja', 'ja ', 'nej']) {
    grinden(varde);
    for (const slag of ['dockor', 'rorelser', 'filmklipp', 'personer', 'bevis']) {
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

// Molnet ---------------------------------------------------------------------------------------------------------

test('när begäran bär studions egen värd, som bakom webben i molnet, svarar rutten ändå rätt konto och nekar resten', async () => {
  const STUDIONS = 'https://studion-hos-varden.example';
  const vard = (adress: string) => ({ host: new URL(adress).host, 'x-forwarded-host': new URL(adress).host, 'x-forwarded-proto': new URL(adress).protocol.slice(0, -1) });
  const fore = await sparat();
  const nekade: [string, Vem | null, Utfall, { huvuden?: Record<string, string | null>; sok?: string }][] = [
    ['utloggad', null, [401, 'ej_inloggad'], {}],
    ['bolagets kaka', 'a1', [401, 'ej_inloggad'], {}],
    ['utan vyn', 'chef', NEKAD, {}],
    ['en annan sajts origin', 'scout', NEKAD, { huvuden: { origin: 'https://annan.example' } }],
    ['studions egen värd som origin', 'scout', NEKAD, { huvuden: { origin: STUDIONS } }],
    ['utan origin', 'scout', NEKAD, { huvuden: { origin: null } }],
    ['cross-site', 'scout', NEKAD, { huvuden: { 'sec-fetch-site': 'cross-site' } }],
    ['same-site', 'scout', NEKAD, { huvuden: { 'sec-fetch-site': 'same-site' } }],
    ['next-action', 'scout', NEKAD, { huvuden: { 'next-action': 'prov' } }],
    ['en okänd fråga', 'scout', [400, 'felformad'], { sok: '?annat=1' }],
  ];
  // Adressen och huvudena var för sig: det går inte att veta vilket av dem som värden bygger ur sin egen.
  for (const [adress, huvudenas] of [[STUDIONS, STUDIONS], [STUDIONS, URSPRUNG], [URSPRUNG, STUDIONS]] as const) {
    const begarFran = async (vem: Vem | null, { huvuden = {}, sok = '' }: (typeof nekade)[number][3] = {}): Promise<Utfall> => {
      const alla = { origin: URSPRUNG, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', cookie: vem ? await kakaFor(vem) : '', ...vard(huvudenas), ...huvuden };
      return svarade(await TILLSTAND(new Request(`${adress}/studio/api/filer/tillstand${sok}`, {
        method: 'POST', body: JSON.stringify(fragan('dockor', null)),
        headers: Object.entries(alla).filter((rad): rad is [string, string] => rad[1] !== null),
      }), { params: Promise.resolve({}) }));
    };
    const innan = await sparat();
    for (const [vad, vem, nej, val] of nekade) assert.deepEqual(await begarFran(vem, val), nej, `${vad}: ${adress} ${huvudenas}`);
    assert.deepEqual(await sparat(), innan);
    const [status, svaret] = await begarFran('utvecklare');
    assert.equal(status, 200, `${adress} ${huvudenas}: ${JSON.stringify(svaret)}`);
    assert.ok((svaret as Tillstand).adress.startsWith(`${URSPRUNG}/`) && !JSON.stringify(svaret).includes('studion-hos-varden'));
  }
  assert.notDeepEqual(await sparat(), fore);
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
const journalen = async (id: string, slag: 'person' | 'dealer' | 'take' = 'person'): Promise<unknown[]> => (await admin.query(
  "SELECT action, operator_id AS bolag, actor_id AS vem, detail - 'av' AS detalj FROM identity.journal WHERE subject_kind = $2 AND subject_id = $1 ORDER BY id", [id, slag])).rows;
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
  assert.deepEqual((await lasPersoner(studions, new Date())).find(({ id }) => id === person.id), { ...person, lage, leverantor: 'inte-lamnat' });
  const fore = await sparat();
  await medOppenGrind(async () => {
    for (const slag of ['dockor', 'filmklipp', 'personer']) assert.deepEqual(await begar('scout', fragan(slag, person.id)), [409, 'samtycke_saknas'], slag);
  });
  assert.deepEqual(await sparat(), fore);
});

// Dealrarna ------------------------------------------------------------------------------------------------------

const provdealer = () => ({ id: randomUUID(), namn: `Provdealer ${++antal}`, slag: 'film' });
const skapa = (vem: Vem | null, kropp: unknown): Promise<Response> => anropa(DEALRAR, 'POST', 'dealrar', {}, vem, kropp);

test('bara Scouts utvecklare skapar en dealer, och ett nej säger aldrig om dealern finns', async () => {
  const finns = provdealer();
  assert.equal((await skapa('scout', finns)).status, 200);
  const fall: [Vem | null, Utfall][] = [
    [null, [401, 'ej_inloggad']], ['a1', [401, 'ej_inloggad']], ['aAdmin', [401, 'ej_inloggad']], ['bLasare', [401, 'ej_inloggad']], ['chef', NEKAD],
  ];
  const ny = provdealer();
  const fore = await sparat();
  for (const [vem, nej] of fall) {
    const svaret = await skapa(vem, ny);
    assert.deepEqual(await svarade(svaret.clone()), nej, `${vem}`);
    const nejet = await heltSvar(svaret);
    for (const kropp of [finns, {}]) assert.deepEqual(await heltSvar(await skapa(vem, kropp)), nejet, `${vem}`);
  }
  assert.deepEqual(await sparat(), fore);
  // Samma frågor från den som har rätten. Annars hade nejen ovan kunnat bero på något annat.
  for (const { id, ...resten } of [ny, finns]) assert.deepEqual(await svarade(await skapa('utvecklare', { id, ...resten })), [200, { dealer: { id } }]);
  assert.deepEqual(await svarade(await skapa('utvecklare', {})), OGILTIGT);
});

test('dubbla tryck och ett omförsök ger en filmdealer med tom karta, och namnet står varken i svaren eller i journalen', async () => {
  const dealer = { ...provdealer(), namn: 'Provdealer Dolsk' };
  const ja: Utfall = [200, { dealer: { id: dealer.id } }];
  const svaren = await Promise.all([skapa('scout', { ...dealer, namn: ` ${dealer.namn} ` }), skapa('scout', dealer)]);
  for (const svaret of svaren) assert.deepEqual(await svarade(svaret.clone()), ja);
  const raderna = async (): Promise<unknown[]> => (await admin.query(
    `SELECT slug, label, kind, status, person_id AS person,
       (SELECT count(*)::int FROM studio.clip_cards k WHERE k.dealer_id = d.id) AS kort, (SELECT count(*)::int FROM studio.clip_choices v WHERE v.dealer_id = d.id) AS val
     FROM studio.dealers d WHERE id = $1`, [dealer.id])).rows;
  // Slugen är id:ts sista tecken och står kvar för alltid. Den får aldrig bära namnet.
  const raden = { slug: `dealer-${dealer.id.slice(-12)}`, label: dealer.namn, kind: 'film', status: 'draft', person: null, kort: 0, val: 0 };
  assert.deepEqual(await raderna(), [raden]);
  assert.deepEqual(await journalen(dealer.id, 'dealer'), [{ action: 'dealer.created', bolag: null, vem: KONTON.scout, detalj: {} }]);

  const enDealer = await sparat();
  // Svaret kom aldrig fram, och webbläsaren frågar igen. Ett annat namn på samma id sparas inte.
  for (const [vem, namn] of [['scout', dealer.namn], ['utvecklare', dealer.namn], ['scout', `${dealer.namn} Två`]] as const) {
    const svaret = await skapa(vem, { ...dealer, namn });
    assert.deepEqual(await svarade(svaret.clone()), ja);
    svaren.push(svaret);
  }
  const trasiga: object[] = [
    { namn: ' ' }, { namn: `${dealer.namn} `.padEnd(121, 'x') }, { namn: `${dealer.namn}\u200b` }, { slag: 'docka' }, { person: null }, { person: randomUUID() },
    { id: 'x' }, { id: dealer.id.toUpperCase() },
  ];
  for (const fel of trasiga) {
    const svaret = await skapa('scout', { ...dealer, id: randomUUID(), ...fel });
    assert.deepEqual(await svarade(svaret.clone()), OGILTIGT, JSON.stringify(fel));
    svaren.push(svaret);
  }
  const { rows: [docka] } = await admin.query<{ id: string }>("SELECT id FROM studio.dealers WHERE kind = 'docka' ORDER BY id LIMIT 1");
  const dockans = await skapa('scout', { ...dealer, id: docka!.id });
  assert.deepEqual(await svarade(dockans.clone()), [409, 'inaktuell']);
  assert.deepEqual(await sparat(), enDealer);
  for (const svaret of [...svaren, dockans]) assert.doesNotMatch(JSON.stringify(await heltSvar(svaret)), /Dolsk/);
  assert.deepEqual((await admin.query("SELECT FROM identity.journal j WHERE j::text LIKE '%Dolsk%'")).rows, []);
});

test('en dealer får aldrig samma namn som en person i listan, för raderingen av personen når inte dealern', async () => {
  const person = { id: randomUUID(), namn: 'Provperson Åska' };
  // Dealern som fanns före personen, och vars svar aldrig kom fram.
  const tidigare = { ...provdealer(), namn: 'Provperson Dimma' };
  const ja: Utfall = [200, { dealer: { id: tidigare.id } }];
  assert.deepEqual(await svarade(await skapa('scout', tidigare)), ja);
  for (const ny of [person, { id: randomUUID(), namn: tidigare.namn }]) assert.equal((await laggTill('scout', ny)).status, 200);
  const nekas = async (lage: string): Promise<void> => {
    const fore = await sparat();
    for (const namn of [person.namn, person.namn.toUpperCase(), ` ${person.namn.toLowerCase().replace(' ', '   ')} `]) {
      const svaret = await skapa('scout', { ...provdealer(), namn });
      assert.deepEqual(await svarade(svaret.clone()), [409, 'personens_namn'], `${lage}: ${namn}`);
      assert.doesNotMatch(JSON.stringify(await heltSvar(svaret)), /åska/i);
    }
    assert.deepEqual(await svarade(await skapa('scout', tidigare)), ja, 'samma fråga igen ger samma dealer');
    assert.deepEqual(await sparat(), fore);
  };
  await nekas('personen är kvar');
  await radera(person);
  await nekas('personen raderas');
  // Bara samma namn nekas, och en raderad person har inget namn kvar att jämföra med.
  await admin.query("UPDATE studio.persons SET status = 'erased', erased_at = now(), label = 'Raderad person' WHERE id = $1", [person.id]);
  for (const namn of ['Provperson', 'Raderad person']) assert.equal((await skapa('scout', { ...provdealer(), namn })).status, 200, namn);
});

// Raderingen och jobbet ------------------------------------------------------------------------------------------

type Foljden = { foljd: { lage: string; filer: number; dealrar: number; jobb: number; kvitto: string }; spel: { pausas: number; bolag: unknown[] } };
type Metod = 'GET' | 'HEAD';
const visaFoljden = (vem: Vem | null, id: string, metod: Metod = 'GET'): Promise<Response> => anropa(FOLJDEN[metod], metod, `personer/${id}/foljd`, { id }, vem);
const tryckRadera = (vem: Vem | null, id: string, kropp: object): Promise<Response> => anropa(RADERA, 'POST', `personer/${id}/radera`, { id }, vem, kropp);
const visaJobbet = (vem: Vem | null, id: string, metod: Metod = 'GET'): Promise<Response> => anropa(JOBBET[metod], metod, `jobb/${id}`, { id }, vem);
const avbryt = (vem: Vem | null, id: string, kropp: object = {}): Promise<Response> => anropa(AVBRYT, 'POST', `jobb/${id}/avbryt`, { id }, vem, kropp);
const foljden = async (id: string): Promise<Foljden> => (await (await visaFoljden('scout', id)).json()) as Foljden;
/** Det som rutan skickar: namnet och kvittot som den just har läst. */
const raderingen = async ({ id, namn }: { id: string; namn: string }) => ({ namn, kvitto: (await foljden(id)).foljd.kvitto });
const jobbId = async (svaret: Response): Promise<string> => {
  assert.equal(svaret.status, 200);
  return ((await svaret.json()) as { jobb: { id: string } }).jobb.id;
};
/** Bolag B:s öppna spel visar personen: en stillbild av henne, i en egen scen. */
async function visaHosBolagB(personId: string): Promise<void> {
  const [scen, bild] = [randomUUID(), await registrera('scener', personId)];
  await admin.query("INSERT INTO studio.scenes (id, label, created_by) VALUES ($1, 'Provscen', $2)", [scen, KONTON.scout]);
  await admin.query('INSERT INTO publish.operator_scenes (operator_id, scene_id, granted_by) VALUES ($1, $2, $3)', [ID.bolag.b, scen, KONTON.scout]);
  await admin.query(
    `INSERT INTO studio.scene_versions SELECT (jsonb_populate_record(s, $2::jsonb)).* FROM studio.scene_versions s WHERE s.scene_id = $1 AND s.version = 1`,
    [ID.scener.scen1, JSON.stringify({
      scene_id: scen, still_asset_id: bild, dealer_kind: 'stillbild', dealer_id: null, dealer_version: null, bake_version: null, schedule_id: null, schedule_version: null,
    })],
  );
  await admin.query(
    `INSERT INTO publish.game_versions SELECT (jsonb_populate_record(v, $2::jsonb)).* FROM publish.game_versions v JOIN publish.games g ON g.id = v.game_id
     WHERE g.id = $1 AND v.version = g.current_version`,
    [ID.spel.bOppet, JSON.stringify({ version: 99, scene_id: scen, scene_version: 1, background_id: null, table_design_id: null, request_id: randomUUID() })],
  );
  await admin.query('UPDATE publish.games SET current_version = 99 WHERE id = $1', [ID.spel.bOppet]);
}

test('bara Scouts utvecklare ser följden, raderar, följer och avbryter, och ett nej säger aldrig om personen eller jobbet finns', async () => {
  const [finns, raderas] = [await nyPerson(), await nyPerson()];
  await visaHosBolagB(finns.id);
  const jobb = await jobbId(await tryckRadera('scout', raderas.id, await raderingen(raderas)));
  const kropp = await raderingen(finns);
  const rutter: Record<string, [string[], (vem: Vem | null, id: string) => Promise<Response>]> = {
    'följden': [[finns.id, raderas.id], visaFoljden], 'följden, HEAD': [[finns.id, raderas.id], (vem, id) => visaFoljden(vem, id, 'HEAD')],
    'radera': [[finns.id, raderas.id], (vem, id) => tryckRadera(vem, id, kropp)], 'radera, trasig': [[finns.id], (vem, id) => tryckRadera(vem, id, {})],
    'jobbet': [[jobb], visaJobbet], 'jobbet, HEAD': [[jobb], (vem, id) => visaJobbet(vem, id, 'HEAD')], 'avbryt': [[jobb], avbryt],
  };
  const fall: [Vem | null, Utfall][] = [
    [null, [401, 'ej_inloggad']], ['a1', [401, 'ej_inloggad']], ['aAdmin', [401, 'ej_inloggad']], ['bAdmin', [401, 'ej_inloggad']], ['chef', NEKAD],
  ];
  const fore = await sparat();
  for (const [vem, nej] of fall) {
    for (const [vad, [idn, fraga]] of Object.entries(rutter)) {
      const okant = await fraga(vem, randomUUID());
      assert.deepEqual(await svarade(okant.clone()), nej, `${vem} ${vad}`);
      const nejet = await heltSvar(okant);
      for (const id of [...idn, 'inget-id']) assert.deepEqual(await heltSvar(await fraga(vem, id)), nejet, `${vem} ${vad}`);
    }
  }
  assert.deepEqual(await sparat(), fore);

  // Samma frågor från den som har rätten. Då syns också spelen hos ett bolag.
  assert.deepEqual(await svarade(await visaFoljden('utvecklare', finns.id)), [200, {
    foljd: { lage: 'active', filer: 2, dealrar: 0, jobb: 0, kvitto: kropp.kvitto },
    spel: { pausas: 1, bolag: [{ id: ID.bolag.b, namn: 'Bolag B', eget: false, spel: [{ id: ID.spel.bOppet, namn: 'Spel B1', visas: true }] }] },
  }]);
  assert.equal((await visaJobbet('utvecklare', jobb)).status, 200);
  await jobbId(await tryckRadera('utvecklare', finns.id, kropp));
  for (const fraga of [visaFoljden, visaJobbet, avbryt]) assert.deepEqual(await svarade(await fraga('scout', randomUUID())), SAKNAS);
  assert.deepEqual(await svarade(await tryckRadera('scout', randomUUID(), kropp)), SAKNAS);
});

test('fel namn, en trasig kropp och ett gammalt kvitto ändrar inget, och efter en ny läsning går det', async () => {
  const person = await nyPerson();
  const kropp = await raderingen(person);
  const fore = await sparat();
  const FEL_NAMN: Utfall = [422, 'fel_namn'];
  const fall: [object, Utfall][] = [
    [{ ...kropp, namn: `${person.namn}1` }, FEL_NAMN], [{ ...kropp, namn: person.namn.toLowerCase() }, FEL_NAMN], [{ ...kropp, namn: person.id }, FEL_NAMN],
    [{ ...kropp, namn: ' ' }, OGILTIGT], [{ namn: kropp.namn }, OGILTIGT], [{ ...kropp, kvitto: 'x' }, OGILTIGT], [{ ...kropp, spel: [] }, OGILTIGT],
    [{ ...kropp, kvitto: avtryck(nyttInnehall()) }, [409, 'andrad_plan']],
  ];
  for (const [fel, nej] of fall) assert.deepEqual(await svarade(await tryckRadera('scout', person.id, fel)), nej, JSON.stringify(Object.keys(fel)));
  assert.deepEqual(await sparat(), fore);

  // En fil kom till medan rutan stod öppen.
  await registrera('filmklipp', person.id);
  const medFilen = await sparat();
  assert.deepEqual(await svarade(await tryckRadera('scout', person.id, kropp)), [409, 'andrad_plan']);
  assert.deepEqual(await sparat(), medFilen);
  // Blanksteg runt namnet räknas inte.
  await jobbId(await tryckRadera('scout', person.id, { ...(await raderingen(person)), namn: `  ${person.namn} ` }));
  assert.equal((await foljden(person.id)).foljd.lage, 'erasing');
});

test('dubbla tryck, en kollegas tryck och ett omförsök ger ett jobb och en rad i journalen', async () => {
  const person = await nyPerson();
  const kropp = await raderingen(person);
  const [forsta, andra] = await Promise.all([1, 2].map(async () => jobbId(await tryckRadera('scout', person.id, kropp))));
  assert.equal(andra, forsta);
  const starten = { action: 'person.erasure_started', bolag: null, vem: KONTON.scout, detalj: { jobbId: forsta } };
  assert.deepEqual(await journalen(person.id), [starten]);
  const ettJobb = await sparat();
  // Svaret kom aldrig fram, och webbläsaren frågar igen med samma kropp.
  assert.equal(await jobbId(await tryckRadera('scout', person.id, kropp)), forsta);
  assert.equal(await jobbId(await tryckRadera('utvecklare', person.id, kropp)), forsta);
  assert.deepEqual(await svarade(await tryckRadera('scout', person.id, { ...kropp, namn: 'Provperson med annat namn' })), [422, 'fel_namn']);
  assert.deepEqual(await sparat(), ettJobb);
  assert.deepEqual((await admin.query("SELECT id, kind FROM studio.jobs WHERE person_id = $1", [person.id])).rows, [{ id: forsta, kind: 'radera-person' }]);

  // Raderingens sista steg, förbi koden. Ett sent tryck startar inget nytt.
  await admin.query("UPDATE studio.persons SET status = 'erased', erased_at = now(), label = 'Raderad person' WHERE id = $1", [person.id]);
  for (const namn of [person.namn, 'Raderad person']) assert.deepEqual(await svarade(await tryckRadera('scout', person.id, { ...kropp, namn })), [409, 'raderad']);
  assert.deepEqual(await journalen(person.id), [starten]);
});

test('raderingen går inte att avbryta men ett annat jobb går, och namnet finns varken i svaren, journalen eller jobbet', async () => {
  const person = { id: randomUUID(), namn: 'Provperson Dold' };
  await laggTill('scout', person);
  const kropp = await raderingen(person);
  const trycket = await tryckRadera('scout', person.id, kropp);
  const id = await jobbId(trycket.clone());
  const fore = await sparat();
  assert.deepEqual(await svarade(await avbryt('scout', id)), [200, { utfall: 'gar_inte' }]);
  assert.deepEqual(await svarade(await avbryt('scout', id, { utfall: 'begart' })), OGILTIGT);
  assert.deepEqual(await sparat(), fore);

  const svaret = await visaJobbet('scout', id);
  const { jobb } = (await svaret.clone().json()) as { jobb: Record<string, unknown> };
  assert.ok(Date.parse(String(jobb.skapad)) > 0);
  // Hela svaret: varken målet, personen eller kontot.
  assert.deepEqual(jobb, { id, typ: 'radera-person', lage: 'queued', framsteg: null, fel: null, avbryts: false, skapad: jobb.skapad, slut: null });
  const svaren = [
    trycket, svaret, await visaFoljden('scout', person.id), await avbryt('scout', id), await tryckRadera('scout', person.id, kropp),
    await tryckRadera('scout', person.id, { ...kropp, namn: `${person.namn} Två` }), await tryckRadera('scout', person.id, { ...kropp, namn: `${person.namn}\u200b` }),
  ];
  assert.deepEqual(svaren.map(({ status }) => status), [200, 200, 200, 200, 200, 422, 422]);
  for (const ett of svaren) assert.doesNotMatch(JSON.stringify(await heltSvar(ett)), /Dold/);
  for (const tabell of ['identity.journal', 'studio.jobs']) assert.deepEqual((await admin.query(`SELECT FROM ${tabell} t WHERE t::text LIKE '%Dold%'`)).rows, [], tabell);

  const annat = await transaktion(studions, (tx) => koa(tx, {
    typ: 'tvatta-bild', payload: {}, bestallning: null, mal: `dealer/${randomUUID()}/1`, person: null, efter: null, skapadAv: KONTON.scout, nu: new Date(),
  }));
  for (const _ of [1, 2]) assert.deepEqual(await svarade(await avbryt('utvecklare', annat.jobb.id)), [200, { utfall: 'begart' }]);
  assert.equal(((await (await visaJobbet('scout', annat.jobb.id)).json()) as { jobb: { avbryts: boolean } }).jobb.avbryts, true);
});

// Provrundan -----------------------------------------------------------------------------------------------------

const ettSteg = (vem: Vem | null, kropp: unknown): Promise<Response> => anropa(PROVRUNDA, 'POST', 'provrunda', {}, vem, kropp);
/** Varje tabell i spelets och bokföringens schema, och det som studions rutter skriver i. */
const spelet = async (): Promise<unknown> => {
  const { rows } = await admin.query<{ tabell: string }>("SELECT format('%I.%I', schemaname, tablename) AS tabell FROM pg_tables WHERE schemaname = 'play' ORDER BY 1");
  const namnen = rows.map(({ tabell }) => tabell);
  for (const tabell of ['play.ledger', 'play.players', 'play.rounds', 'play.tables']) assert.ok(namnen.includes(tabell), tabell);
  return [await sparat(), (await admin.query(namnen.map((tabell) =>
    `SELECT '${tabell}' AS tabell, count(*)::int AS rader, md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS avtryck FROM ${tabell} t`).join(' UNION ALL '))).rows];
};

test('bara Scouts utvecklare får ett steg av en provrunda, en trasig kropp nekas, och varken spelet eller bokföringen får en rad', async () => {
  const steget = { hand: 'vinst', steg: 1 };
  const fall: [Vem | null, Utfall][] = [
    [null, [401, 'ej_inloggad']], ['a1', [401, 'ej_inloggad']], ['aAdmin', [401, 'ej_inloggad']], ['bLasare', [401, 'ej_inloggad']], ['chef', NEKAD],
  ];
  const fore = await spelet();
  for (const [vem, nej] of fall) {
    const svaret = await ettSteg(vem, steget);
    assert.deepEqual(await svarade(svaret.clone()), nej, `${vem}`);
    const nejet = await heltSvar(svaret);
    for (const kropp of [{ hand: 'finns-inte', steg: 1 }, {}, null]) assert.deepEqual(await heltSvar(await ettSteg(vem, kropp)), nejet, `${vem} ${JSON.stringify(kropp)}`);
  }
  for (const vem of ['scout', 'utvecklare'] as const) assert.equal((await ettSteg(vem, steget)).status, 200, vem);
  for (const fel of [{}, { hand: 'vinst' }, { ...steget, hand: 'finns-inte' }, { ...steget, steg: 0 }, { ...steget, steg: 99 }, { ...steget, steg: 1.5 }, { ...steget, saldo: 1 }]) {
    assert.deepEqual(await svarade(await ettSteg('utvecklare', fel)), OGILTIGT, JSON.stringify(fel));
  }
  for (const fel of [null, [steget], 'vinst']) assert.deepEqual(await svarade(await ettSteg('utvecklare', fel)), [400, 'felformad'], JSON.stringify(fel));
  assert.deepEqual(await spelet(), fore);
});

test('provrundans svar är det som en spelare hade sett: det dolda kortet finns inte före vändningen, och samma fråga ger samma utfall', async () => {
  type Provsvar = ReturnType<typeof provhand>;
  const fore = await spelet();
  let innan = 0;
  for (const { id: hand, antalSteg } of PROVHANDER) {
    const svaren: { text: string; svar: Provsvar }[] = [];
    for (let steg = 1; steg <= antalSteg; steg++) {
      const svaret = await ettSteg('utvecklare', { hand, steg });
      assert.equal(svaret.status, 200, `${hand}, steg ${steg}`);
      const text = await svaret.text();
      svaren.push({ text, svar: JSON.parse(text) as Provsvar });
    }
    const vandningen = ({ svar }: { svar: Provsvar }) => svar.presentation.events.find((h) => h.type === 'reveal');
    const vands = svaren.findIndex(vandningen);
    // Ingen annan har det dolda kortets valör eller färg, se spel/blackjack/prov/provhand.test.ts.
    const { r, s } = vandningen(svaren[vands]!)!.card;
    const syns = ({ text }: { text: string }): boolean => text.includes(s) || text.includes(`"${r}"`);
    assert.ok(syns(svaren[vands]!), `${hand}: sökningen hittar inte kortet som vänds`);
    for (const [i, ett] of svaren.slice(0, vands).entries()) assert.ok(!syns(ett), `${hand}, steg ${i + 1}: det dolda kortet syns`);
    innan += vands;
    for (const [i, { svar }] of svaren.entries()) {
      const { startAt } = svar.presentation;
      // Kort, utfall och tider är spelets egna, räknade från nu. Utfallet står i kvittot, och först när rundan är avräknad.
      assert.ok(Math.abs(Date.now() - startAt) < 60_000, `${hand}, steg ${i + 1}`);
      assert.deepEqual(svar, JSON.parse(JSON.stringify(provhand({ id: hand, steg: i + 1, startAt }))), `${hand}, steg ${i + 1}`);
      assert.equal(svar.lage.me.lastSettlement !== null, i >= antalSteg - 2, `${hand}, steg ${i + 1}`);
    }
  }
  assert.ok(innan > 30, `bara ${innan} steg ligger före en vändning`);
  assert.deepEqual(await spelet(), fore);
});

// Tagningarna ----------------------------------------------------------------------------------------------------

/** En filmdealer i bruk. Med en person är det hon som filmas. */
async function nyFilmdealer(person: string | null = null): Promise<string> {
  const { id, namn } = provdealer();
  await admin.query("INSERT INTO studio.dealers (id, slug, label, kind, person_id) VALUES ($1, $2, $3, 'film', $4)", [id, `dealer-${id.slice(-12)}`, namn, person]);
  return id;
}
type Tagningskropp = { dealer: string; fil: string; kort: boolean; genererad: boolean; foljd: string[] };
const kroppen = (dealer: string, fil: string, andrat: Partial<Tagningskropp> = {}): Tagningskropp => ({ dealer, fil, kort: true, genererad: false, foljd: [], ...andrat });
const las = (vem: Vem | null, kropp: object): Promise<Response> => anropa(TAGNINGAR, 'POST', 'tagningar', {}, vem, kropp);
const last = async (svaret: Response): Promise<{ jobb?: string; tagning?: string }> => {
  const kropp = await svaret.json();
  assert.equal(svaret.status, 200, JSON.stringify(kropp));
  return kropp as { jobb?: string; tagning?: string };
};
const jobben = async (fil: string): Promise<unknown[]> => (await admin.query(
  'SELECT id, kind AS typ, target_key AS mal, person_id AS person, payload, created_by AS av FROM studio.jobs WHERE target_key LIKE $1 ORDER BY created_at', [`%/fil/${fil}`])).rows;

const UPPGIFT: Tagningsuppgift = {
  metod: 'docka-filmad', kvalitet: null, kamera: 'kamera-1', bordsform: 'halvcirkel', rutor: 90, bilderPerSekund: 30, bild: { bredd: 320, hojd: 180 },
  kort: 'syns', gront: { form: 1, kolumner: 1, rader: 1, farger: [0, 177, 64] },
};
/** Det som jobbet sparar när filmen är läst, utan jobbet. */
const sparad = (dealerId: string, original: string, uppgift = UPPGIFT): Promise<string> => transaktion(arbetarens, async (tx) =>
  (await sparaTagning(tx, { dealerId, bestallningId: null, original, bearbetad: null, uppgift, av: KONTON.scout })).id);
const gorKlart = (id: string) => admin.query("UPDATE studio.jobs SET status = 'succeeded', finished_at = now() WHERE id = $1", [id]);

test('bara Scouts utvecklare låter läsa en film, och ett nej säger aldrig om dealern eller filmen finns', async () => {
  const [dealer, fil] = [await nyFilmdealer(), await registrera('filmklipp', null)];
  const fall: [Vem | null, Utfall][] = [
    [null, [401, 'ej_inloggad']], ['a1', [401, 'ej_inloggad']], ['aAdmin', [401, 'ej_inloggad']], ['bLasare', [401, 'ej_inloggad']], ['chef', NEKAD],
  ];
  const fore = await sparat();
  for (const [vem, nej] of fall) {
    const svaret = await las(vem, kroppen(dealer, fil));
    assert.deepEqual(await svarade(svaret.clone()), nej, `${vem}`);
    const nejet = await heltSvar(svaret);
    for (const kropp of [kroppen(randomUUID(), fil), kroppen(dealer, randomUUID()), {}]) assert.deepEqual(await heltSvar(await las(vem, kropp)), nejet, `${vem}`);
  }
  assert.deepEqual(await sparat(), fore);
  // Samma fråga från den som har rätten. Annars hade nejen ovan kunnat bero på något annat.
  assert.deepEqual(Object.keys(await last(await las('utvecklare', kroppen(dealer, fil)))), ['jobb']);
});

test('en trasig kropp köar inget', async () => {
  const [dealer, fil] = [await nyFilmdealer(), await registrera('filmklipp', null)];
  const ratt = kroppen(dealer, fil);
  const val = valbaraFilmer()[0]!.id;
  const { foljd: _, ...utanFoljd } = ratt;
  const trasiga: object[] = [
    {}, utanFoljd, { ...ratt, person: null }, { ...ratt, namn: 'film.mp4' }, { ...ratt, dealer: dealer.toUpperCase() }, { ...ratt, dealer: null }, { ...ratt, fil: 'x' },
    { ...ratt, fil: [fil] }, { ...ratt, kort: 'ja' }, { ...ratt, genererad: null }, { ...ratt, foljd: val }, { ...ratt, foljd: ['inget-id'] }, { ...ratt, foljd: [val, null] },
    // Ett avtryck är aldrig ett id, och en följd har ett tak.
    { ...ratt, foljd: [avtryck(nyttInnehall())] }, { ...ratt, foljd: Array(41).fill(val) },
  ];
  const fore = await sparat();
  for (const [nr, fel] of trasiga.entries()) assert.deepEqual(await svarade(await las('scout', fel)), OGILTIGT, `kropp ${nr}`);
  assert.deepEqual(await sparat(), fore);
  assert.ok((await last(await las('scout', { ...ratt, foljd: [val] }))).jobb);
});

test('med stängd grind läses ingen film av en dealer med en person, och med öppen grind krävs hennes ja', async () => {
  const { id: person } = await nyPerson();
  const [dealer, fil] = [await nyFilmdealer(person), await registrera('filmklipp', person)];
  const fore = await sparat();
  for (const varde of [undefined, '', 'Ja', 'nej']) {
    grinden(varde);
    for (const film of [fil, await registrera('filmklipp', null), randomUUID()]) assert.deepEqual(await svarade(await las('scout', kroppen(dealer, film))), NEKAD, `${varde}`);
  }
  grinden();
  assert.deepEqual(await jobben(fil), []);
  await medOppenGrind(async () => {
    const { jobb } = await last(await las('scout', kroppen(dealer, fil)));
    assert.deepEqual(await jobben(fil), [{
      id: jobb, typ: 'las-tagning', mal: `dealer/${dealer}/fil/${fil}`, person, payload: kroppen(dealer, fil), av: KONTON.scout,
    }]);
    await taTillbaka({ id: person });
    const [annan, innan] = [await registrera('filmklipp', person), await sparat()];
    for (const film of [fil, annan]) assert.deepEqual(await svarade(await las('scout', kroppen(dealer, film))), [409, 'samtycke_saknas']);
    assert.equal(((await sparat()) as unknown[]).length, (fore as unknown[]).length);
    assert.deepEqual(await sparat(), innan);
  });
  // En dealer utan person berörs inte av grinden.
  assert.ok((await last(await las('scout', kroppen(await nyFilmdealer(), await registrera('filmklipp', null))))).jobb);
});

test('en annan dealers film, fel slag och fel person ger exakt samma svar som ett okänt id', () => medOppenGrind(async () => {
  const [a, b, raderas] = [await nyPerson(), await nyPerson(), await nyPerson()];
  const [dealer, granne, med, bort] = [await nyFilmdealer(), await nyFilmdealer(), await nyFilmdealer(a.id), await nyFilmdealer(raderas.id)];
  const [grannens, utan, egen, borttagen, underlag] = [
    await registrera('filmklipp', null), await registrera('filmklipp', null), await registrera('filmklipp', a.id), await registrera('filmklipp', null), await registrera('filmklipp', null),
  ];
  await sparad(granne, grannens);
  await transaktion(studions, (tx) => begarRadering(tx, { ids: [borttagen] }));
  // Omärkt, men den hör till en person genom hennes underlag.
  await admin.query("INSERT INTO studio.person_inputs (person_id, kind, asset_id) VALUES ($1, 'scan', $2)", [b.id, underlag]);
  const raderasFilm = await registrera('filmklipp', raderas.id);
  await radera(raderas);
  const pensionerad = await nyFilmdealer();
  await admin.query("UPDATE studio.dealers SET status = 'retired' WHERE id = $1", [pensionerad]);
  const { rows: [docka] } = await admin.query<{ id: string }>("SELECT id FROM studio.dealers WHERE kind = 'docka' AND person_id IS NULL ORDER BY id LIMIT 1");

  const fall: [string, string, string][] = [
    ['grannens film', dealer, grannens], ['en docka', dealer, await registrera('dockor', null)], ['en publik film', dealer, await registrera('filmklipp', null, 'public')],
    ['en film på väg bort', dealer, borttagen], ['en persons film hos en dealer utan person', dealer, egen], ['en omärkt film i ett underlag', dealer, underlag],
    ['en film utan person hos en dealer med person', med, utan], ['en annan persons film', med, await registrera('filmklipp', b.id)],
    ['en okänd dealer', randomUUID(), utan], ['en docka som dealer', docka!.id, utan], ['en dealer ur bruk', pensionerad, utan], ['en dealer som raderas', bort, raderasFilm],
  ];
  const fore = await sparat();
  const okant = await heltSvar(await las('scout', kroppen(dealer, randomUUID())));
  assert.equal(okant.status, 404);
  for (const [vad, hos, fil] of fall) assert.deepEqual(await heltSvar(await las('scout', kroppen(hos, fil))), okant, vad);
  assert.deepEqual(await sparat(), fore);
  // Samma filmer hos rätt dealer.
  assert.ok((await last(await las('scout', kroppen(med, egen)))).jobb);
  assert.ok((await last(await las('scout', kroppen(granne, grannens)))).tagning);
}));

test('dubbla tryck och en kollegas tryck ger ett jobb, och ett sent tryck ger tagningen', async () => {
  const [dealer, fil] = [await nyFilmdealer(), await registrera('filmklipp', null)];
  const val = valbaraFilmer()[0]!.id;
  const kropp = kroppen(dealer, fil, { foljd: [val, val] });
  const [forsta, andra] = await Promise.all([las('scout', kropp), las('scout', kropp)].map(async (svaret) => last(await svaret)));
  assert.deepEqual(andra, forsta);
  const ettJobb = await sparat();
  assert.deepEqual(await last(await las('utvecklare', kropp)), forsta);
  // Ett annat svar på samma film får aldrig se ut som att det gäller.
  for (const andrat of [{ foljd: [] }, { kort: false }]) assert.deepEqual(await svarade(await las('scout', { ...kropp, ...andrat })), [409, 'pagar_redan']);
  assert.deepEqual(await sparat(), ettJobb);
  const [rad, ...fler] = (await jobben(fil)) as { payload: { foljd: string[] } }[];
  assert.ok(fler.length === 0 && rad!.payload.foljd.length === 2 && rad!.payload.foljd.every((ett) => /^[0-9a-f]{64}$/.test(ett)), 'jobbet får avtrycken, inte sidans id:n');

  const tagning = await sparad(dealer, fil);
  await gorKlart(forsta!.jobb!);
  const klart = await sparat();
  for (const sent of [kropp, { ...kropp, foljd: [] }]) assert.deepEqual(await last(await las('scout', sent)), { tagning });
  assert.deepEqual(await sparat(), klart);

  // Ett jobb som misslyckades står inte i vägen för ett nytt försök.
  const igen = kroppen(dealer, await registrera('filmklipp', null));
  const { jobb } = await last(await las('scout', igen));
  await admin.query("UPDATE studio.jobs SET status = 'failed', last_error = 'underlag', finished_at = now() WHERE id = $1", [jobb]);
  assert.notEqual((await last(await las('scout', igen))).jobb, jobb);
});

/** Det syns kort i UPPGIFT, så den går aldrig att göra klipp av. */
const UTAN_KLIPP = { hinder: 'kort-syns', jobb: null, klart: false, rader: [] };
type Sidan = {
  dealrar: readonly { id: string }[]; vald: unknown; person: unknown; jobb: { id: string; lage: string; fraga: Tagningskropp | null } | null;
  tagningar: readonly { id: string; skapad: Date }[]; oppnad: unknown; filmer: readonly unknown[];
};
const { lasTagningssidan, personlaget } = await studionsFil<{
  lasTagningssidan(db: Las, sok: URLSearchParams): Promise<Sidan>; personlaget(db: Las, personId: string | null, nu: Date): Promise<unknown>;
}>('tagningen.ts');

test('sidan tar emot en film av en person bara med öppen grind och hennes ja, och säger aldrig vad hon heter', async () => {
  const [medJa, utan, utanBevis, tillbaka, raderas] = [await nyPerson(), await nyPerson('inget'), await nyPerson('utan bevis'), await nyPerson(), await nyPerson()];
  await taTillbaka(tillbaka);
  await radera(raderas);
  const laget = (id: string | null) => personlaget(studions, id, new Date());
  for (const { id } of [medJa, utan]) assert.deepEqual(await laget(id), { lage: 'stangd' });
  assert.deepEqual(await laget(null), { lage: 'ingen' });
  await medOppenGrind(async () => {
    assert.deepEqual([await laget(medJa.id), await laget(null)], [{ lage: 'klar', id: medJa.id }, { lage: 'ingen' }]);
    for (const id of [utan.id, utanBevis.id, tillbaka.id, raderas.id, randomUUID()]) assert.deepEqual(await laget(id), { lage: 'ja-saknas' });
  });
  // Hela sidan, ur dealerns id i adressen.
  const sidan = async (dealer: string) => (await lasTagningssidan(studions, new URLSearchParams({ dealer }))).person;
  const [hennes, ingens, utanJa] = [await nyFilmdealer(medJa.id), await nyFilmdealer(), await nyFilmdealer(utan.id)];
  assert.deepEqual([await sidan(hennes), await sidan(ingens)], [{ lage: 'stangd' }, { lage: 'ingen' }]);
  await medOppenGrind(async () => {
    assert.deepEqual([await sidan(hennes), await sidan(ingens), await sidan(utanJa)], [{ lage: 'klar', id: medJa.id }, { lage: 'ingen' }, { lage: 'ja-saknas' }]);
  });
});

test('sidan visar bara den valda dealerns jobb och tagningar, och aldrig en rörelses avtryck', async () => {
  const sidan = (fraga: Record<string, string>) => lasTagningssidan(studions, new URLSearchParams(fraga));
  const [dealer, granne] = [await nyFilmdealer(), await nyFilmdealer()];
  const [fil, tidigare, grannens] = [await registrera('filmklipp', null), await registrera('filmklipp', null), await registrera('filmklipp', null)];
  const { jobb } = await last(await las('scout', kroppen(dealer, fil)));
  const fore = await sparad(dealer, tidigare);
  await sparad(granne, grannens);

  const tom = { person: null, jobb: null, tagningar: [], oppnad: null, filmer: [] };
  for (const [fraga, vald] of [[{}, null], [{ dealer: randomUUID() }, 'saknas'], [{ dealer: 'x' }, 'saknas']] as const) {
    const { dealrar, ...resten } = await sidan({ ...fraga, jobb: jobb!, tagning: fore });
    assert.deepEqual(resten, { ...tom, vald });
    assert.ok([dealer, granne].every((id) => dealrar.some((en) => en.id === id)));
  }
  const pagar = await sidan({ dealer, jobb: jobb! });
  assert.deepEqual([pagar.jobb?.id, pagar.jobb?.lage, pagar.person, pagar.tagningar.map(({ id }) => id), pagar.oppnad], [jobb, 'queued', { lage: 'ingen' }, [fore], null]);
  assert.ok(pagar.filmer.length > 0);

  // Hos grannen syns varken jobbet eller tagningen. Ett jobb av ett annat slag är inte heller sidans.
  const annat = await transaktion(studions, (tx) => koa(tx, {
    typ: 'tvatta-bild', payload: {}, bestallning: null, mal: `dealer/${dealer}/fil/${fil}`, person: null, efter: null, skapadAv: KONTON.scout, nu: new Date(),
  }));
  const fel = await sidan({ dealer: granne, jobb: jobb!, tagning: fore });
  assert.deepEqual([fel.jobb, fel.oppnad, fel.tagningar.length], [null, 'saknas', 1]);
  for (const id of [annat.jobb.id, randomUUID(), 'x']) assert.equal((await sidan({ dealer, jobb: id })).jobb, null);
  for (const id of [randomUUID(), 'x']) assert.equal((await sidan({ dealer, tagning: id })).oppnad, 'saknas');

  // Jobbet blir klart, och då öppnas dess tagning av sig själv.
  const tagning = await sparad(dealer, fil);
  const bilder = [{ ruta: 0, filId: await registrera('filmklipp', null) }, { ruta: 89, filId: await registrera('filmklipp', null) }];
  const hemligt = 'ab'.repeat(32);
  const snitt: Snitt = { form: 1, led: [{
    handling: 'peka', plats: 3, hand: null, kort: null, riktning: null, forsta: 0, sista: 40, fran: { namn: 'PROV', version: 'v1' }, till: { namn: 'PROV', version: 'v1' },
    rorelse: { avtryck: hemligt, forsta: 0, sista: 40 }, knutar: [{ filmruta: 0, rorelseruta: 0 }, { filmruta: 40, rorelseruta: 40 }],
  }] };
  await transaktion(arbetarens, async (tx) => {
    await sparaStillbilder(tx, { tagningId: tagning, bilder });
    await sparaSnitt(tx, { tagningId: tagning, version: 1, snitt, av: KONTON.scout });
  });
  await gorKlart(jobb!);
  const klar = await sidan({ dealer, jobb: jobb! });
  assert.deepEqual(klar.tagningar.map(({ id }) => id), [tagning, fore]);
  const rad = klar.tagningar[0]!;
  assert.deepEqual(rad, {
    id: tagning, metod: 'docka-filmad', rutor: 90, bilderPerSekund: 30, bild: { bredd: 320, hojd: 180 }, kort: 'syns', skapad: rad.skapad, gron: true,
  });
  assert.deepEqual(klar.oppnad, {
    ...rad, film: fil, stillbilder: bilder,
    snitt: [{ forsta: 0, sista: 40, handling: 'peka', plats: 3, hand: null, kort: null, riktning: null, fran: 'PROV', till: 'PROV' }],
    version: 1, kanter: ledkanter(snitt), klipp: [], kapning: UTAN_KLIPP,
  });
  assert.ok(!JSON.stringify(klar).includes(hemligt));
  assert.deepEqual((await sidan({ dealer, tagning: fore })).oppnad, {
    ...klar.tagningar[1], film: tidigare, stillbilder: [], snitt: null, version: 0, kanter: null, klipp: [], kapning: UTAN_KLIPP,
  });

  await admin.query('UPDATE studio.film_takes SET removed_at = now(), removed_by = $2 WHERE id = $1', [fore, KONTON.scout]);
  const efter = await sidan({ dealer, tagning: fore });
  assert.deepEqual([efter.oppnad, efter.tagningar.map(({ id }) => id)], ['saknas', [tagning]]);
});

test('en film vars läsning avbröts står kvar på dealerns sida, och först när samma film är läst går dealern att knyta', () => medOppenGrind(async () => {
  const [{ id: person }, dealer] = [await nyPerson(), await nyFilmdealer()];
  const [avbruten, trasig, ny] = [await registrera('filmklipp', null), await registrera('filmklipp', null), await registrera('filmklipp', null)];
  /** Sidan utan jobb i adressen, som när man har gått därifrån och kommer tillbaka. */
  const sidans = async () => (await lasTagningssidan(studions, new URLSearchParams({ dealer }))).jobb;
  const knytning = async (): Promise<Utfall> => svarade(await anropa(KNYT, 'POST', `dealrar/${dealer}/person`, { id: dealer }, 'scout', { person }));
  const koad = async (kropp: Tagningskropp): Promise<string> => (await last(await las('scout', kropp))).jobb!;
  const sluta = (id: string, lage: 'cancelled' | 'failed', fel: string) =>
    admin.query('UPDATE studio.jobs SET status = $2, last_error = $3, finished_at = now() WHERE id = $1', [id, lage, fel]);

  const val = valbaraFilmer()[0]!.id;
  const fragan = kroppen(dealer, avbruten, { kort: false, genererad: true, foljd: [val, val] });
  const forsta = await koad(fragan);
  assert.equal(await sidans(), null, 'en film som läses står bara i sin egen adress');
  await sluta(forsta, 'cancelled', 'avbruten');
  // En ny film som läses klart, och en som inte duger, ändrar inte att den första är oläst.
  const andra = await koad(kroppen(dealer, ny));
  await sparad(dealer, ny);
  await gorKlart(andra);
  await sluta(await koad(kroppen(dealer, trasig)), 'failed', 'underlag');
  assert.deepEqual(await knytning(), [409, 'inaktuell']);
  const kvar = await sidans();
  assert.deepEqual([kvar?.id, kvar?.lage, kvar?.fraga], [forsta, 'cancelled', fragan]);

  const igen = await koad(kvar!.fraga!);
  assert.notEqual(igen, forsta);
  await sluta(igen, 'failed', 'lagring');
  assert.deepEqual([(await sidans())?.id, await knytning()], [igen, [409, 'inaktuell']]);
  const sist = await koad(fragan);
  await sparad(dealer, avbruten);
  await gorKlart(sist);
  assert.equal(await sidans(), null);
  assert.deepEqual(await knytning(), [200, { dealer: { id: dealer } }]);
  const { rows } = await admin.query('SELECT DISTINCT asset_id AS fil FROM studio.person_files WHERE person_id = $1 AND asset_id = ANY ($2::uuid[])', [person, [avbruten, trasig, ny]]);
  assert.equal(rows.length, 3, 'raderingen av personen når alla tre');
}));

// En egen docka --------------------------------------------------------------------------------------------------

const studion: Studion = {
  rutter: { DOCKOR, KNYT, TILLSTAND, KLAR, TAGNINGAR }, admin, studions, kontoId: KONTON.scout,
  anropa, svarade, heltSvar, sparat, medOppenGrind, nyPerson, radera, registrera, skicka: (tillstand, innehall) => skicka(tillstand as Tillstand, innehall), journalen,
};

test('bara Scouts utvecklare lämnar in en docka och knyter en dealer, och ett nej säger aldrig vad som finns', () => provaKontona(studion));
test('en annan dealers fil, fel slag och fel person ger exakt samma svar som ett okänt id, också när två lämnar in samma fil på samma gång', async () => {
  await provaFilerna(studion);
  await provaSammaFil(studion);
});
test('dubbla tryck ger en dealer och ett jobb, och ett nytt jobb görs bara när det förra inte gick, inget svar kom fram eller en storlek är vald', () => provaTrycken(studion));
test('med stängd grind nekas dockan med en person, bilderna, beviset och knytningen', () => provaStangdGrind(studion));
test('beviset sparar filen och personens ja i samma steg, och utan det nekas filen', () => provaBeviset(studion));
test('med öppen grind går en påhittad person hela vägen: bevis, tre bilder, docka och jobb', () => provaHelaVagen(studion));
test('knytningen når en klar docka, en nekad och en filmdealer, och aldrig en docka vars fil inte är prövad', () => provaKnytningen(studion));
test('en filmdealer knyts först när filmen är läst, och en film som nekades blir personens ändå', () => provaFilmensKnytning(studion));

// Strecken och raderingen av en tagning --------------------------------------------------------------------------

const prov = { namn: 'PROV', version: 'v1' };
const ledet = (forsta: number, sista: number): Snittled => ({
  handling: 'peka', plats: 3, hand: null, kort: null, riktning: null, forsta, sista, fran: prov, till: prov,
  rorelse: { avtryck: 'ab'.repeat(32), forsta: 0, sista: 40 }, knutar: [{ filmruta: forsta, rorelseruta: 0 }, { filmruta: sista, rorelseruta: 40 }],
});
/** Två led som delar ruta 40, så strecken står på 0, 40 och 89. */
const TVA_LED: Snitt = { form: 1, led: [ledet(0, 40), ledet(40, 89)] };

/** En läst tagning med två led i snittet, hos en ny dealer om ingen anges. */
async function kapad(person: string | null = null, dealerId?: string): Promise<{ id: string; dealer: string; film: string }> {
  const [dealer, film] = [dealerId ?? await nyFilmdealer(person), await registrera('filmklipp', person)];
  const id = await sparad(dealer, film);
  await transaktion(arbetarens, (tx) => sparaSnitt(tx, { tagningId: id, version: 1, snitt: TVA_LED, av: KONTON.scout }));
  return { id, dealer, film };
}
const flytta = (vem: Vem | null, id: string, kropp: unknown): Promise<Response> => anropa(SNITTET, 'PUT', `tagningar/${id}/snitt`, { id }, vem, kropp);
const taBort = (vem: Vem | null, id: string, kropp: unknown): Promise<Response> => anropa(TAGNINGEN_BORT, 'POST', `tagningar/${id}/radera`, { id }, vem, kropp);
const TILL_45 = { sedd: 1, strecken: [0, 45, 89] };
/** Varje sparad version: dess nummer, kontot, och rutorna i leden. */
const versionerna = async (id: string): Promise<unknown[]> => (await admin.query<{ version: number; av: string; cuts: Snitt }>(
  'SELECT version, created_by AS av, cuts FROM studio.film_take_cuts WHERE take_id = $1 ORDER BY version', [id])).rows
  .map(({ version, av, cuts }) => [version, av, ...cuts.led.map(({ forsta, sista }) => [forsta, sista])]);
const V1 = [1, KONTON.scout, [0, 40], [40, 89]];
const JA: Utfall = [200, { borttagen: true }];
const version = (nr: number): Utfall => [200, { version: nr }];

test('bara Scouts utvecklare flyttar streck och raderar en tagning, och ett nej säger aldrig om tagningen finns', async () => {
  const { id, dealer } = await kapad();
  const fall: [Vem | null, Utfall][] = [
    [null, [401, 'ej_inloggad']], ['a1', [401, 'ej_inloggad']], ['aAdmin', [401, 'ej_inloggad']], ['bLasare', [401, 'ej_inloggad']], ['chef', NEKAD],
  ];
  const fore = await sparat();
  for (const [vem, nej] of fall) {
    for (const [rutt, kropp] of [[flytta, { dealer, ...TILL_45 }], [taBort, { dealer }]] as const) {
      const svaret = await rutt(vem, id, kropp);
      assert.deepEqual(await svarade(svaret.clone()), nej, `${vem}`);
      const nejet = await heltSvar(svaret);
      for (const [annat, hos] of [[randomUUID(), kropp], ['x', kropp], [id, { ...kropp, dealer: randomUUID() }], [id, {}]] as const) {
        assert.deepEqual(await heltSvar(await rutt(vem, annat, hos)), nejet, `${vem}`);
      }
    }
  }
  assert.deepEqual(await sparat(), fore);
  // Samma frågor från den som har rätten. Annars hade nejen ovan kunnat bero på något annat.
  assert.deepEqual(await svarade(await flytta('utvecklare', id, { dealer, ...TILL_45 })), version(2));
  assert.deepEqual(await svarade(await taBort('utvecklare', id, { dealer })), JA);
});

test('en annan dealers tagning svarar exakt som en okänd, både när strecken flyttas och när den raderas', async () => {
  const [egen, grannens, pensionerad, bort] = [await kapad(), await kapad(), await kapad(), await kapad()];
  await admin.query("UPDATE studio.dealers SET status = 'retired' WHERE id = $1", [pensionerad.dealer]);
  assert.deepEqual(await svarade(await taBort('scout', bort.id, { dealer: bort.dealer })), JA);
  const fore = await sparat();
  const okant = await heltSvar(await flytta('scout', randomUUID(), { dealer: egen.dealer, ...TILL_45 }));
  assert.equal(okant.status, 404);
  const fall: [string, string, string][] = [
    ['grannens tagning', grannens.id, egen.dealer], ['min tagning hos grannen', egen.id, grannens.dealer], ['en okänd dealer', egen.id, randomUUID()],
    ['fel form', 'x', egen.dealer], ['stora bokstäver', egen.id.toUpperCase().replace(/^./, 'A'), egen.dealer],
  ];
  for (const [vad, id, dealer] of fall) {
    assert.deepEqual(await heltSvar(await flytta('scout', id, { dealer, ...TILL_45 })), okant, vad);
    assert.deepEqual(await heltSvar(await taBort('scout', id, { dealer })), okant, `${vad}, radera`);
  }
  for (const [vad, { id, dealer }] of [['en dealer ur bruk', pensionerad], ['en borttagen tagning', bort]] as const) {
    assert.deepEqual(await heltSvar(await flytta('scout', id, { dealer, ...TILL_45 })), okant, vad);
  }
  assert.deepEqual(await sparat(), fore);
  // Att ta bort går också när dealern är tagen ur bruk.
  assert.deepEqual(await svarade(await taBort('scout', pensionerad.id, { dealer: pensionerad.dealer })), JA);
});

test('en trasig fråga och streck som inte ryms ändrar inget', async () => {
  const { id, dealer } = await kapad();
  const val = valbaraFilmer()[0]!.id;
  const [ratt, forHand] = [{ dealer, ...TILL_45 }, { dealer, sedd: 0, foljd: [val] }];
  const trasiga: unknown[] = [
    {}, { dealer, sedd: 1 }, { ...ratt, snitt: TVA_LED }, { ...ratt, foljd: [val] }, { ...ratt, dealer: dealer.toUpperCase().replace(/^./, 'A') }, { ...ratt, dealer: [dealer] },
    { ...ratt, sedd: 0 }, { ...ratt, sedd: '1' }, { ...ratt, sedd: 1.5 }, { ...ratt, sedd: null }, { ...ratt, strecken: '0,45,89' }, { ...ratt, strecken: [0, '45', 89] },
    { ...ratt, strecken: [0, null, 89] }, { ...ratt, strecken: [0, 45.5, 89] }, { ...ratt, strecken: [-1, 45, 89] }, { ...ratt, strecken: Array.from({ length: 152 }, (_, i) => i) },
    // Hela tal, men de ryms inte i filmen eller i snittet.
    { ...ratt, strecken: [] }, { ...ratt, strecken: [0, 89] }, { ...ratt, strecken: [0, 45, 90] }, { ...ratt, strecken: [0, 0, 89] }, { ...ratt, strecken: [45, 0, 89] },
    { ...forHand, sedd: 1 }, { ...forHand, foljd: [] }, { ...forHand, foljd: val }, { ...forHand, foljd: ['inget-id'] }, { ...forHand, foljd: [val, null] },
    { ...forHand, foljd: [avtryck(nyttInnehall())] }, { ...forHand, foljd: Array(41).fill(val) },
  ];
  const fore = await sparat();
  for (const [nr, fel] of trasiga.entries()) assert.deepEqual(await svarade(await flytta('scout', id, fel)), OGILTIGT, `strecken ${nr}`);
  for (const [nr, fel] of [{}, { dealer: null }, { dealer: [dealer] }, { dealer, id }, { dealer, klipp: [] }].entries()) {
    assert.deepEqual(await svarade(await taBort('scout', id, fel)), OGILTIGT, `radera ${nr}`);
  }
  assert.deepEqual(await sparat(), fore);
});

test('dubbla tryck och ett tappat svar ger en version, och den andra av två flikar får inaktuell', async () => {
  const { id, dealer, film } = await kapad();
  const kropp = { dealer, ...TILL_45 };
  const [forsta, andra] = await Promise.all([flytta('scout', id, kropp), flytta('scout', id, kropp)].map(async (svaret) => svarade(await svaret)));
  assert.deepEqual([forsta, andra], [version(2), version(2)]);
  const tva = [V1, [2, KONTON.scout, [0, 45], [45, 89]]];
  assert.deepEqual(await versionerna(id), tva);
  const fore = await sparat();
  assert.deepEqual(await svarade(await flytta('scout', id, kropp)), version(2));
  // Den andra fliken visar version 1 och har flyttat strecket till ett annat ställe. En version som ingen har sparat går inte att bygga på.
  for (const sedd of [1, 7]) assert.deepEqual(await svarade(await flytta('utvecklare', id, { ...kropp, sedd, strecken: [0, 50, 89] })), [409, 'inaktuell']);
  assert.deepEqual([await versionerna(id), await sparat()], [tva, fore]);

  // Två flikar på en gång: en vinner.
  const samtidigt = await Promise.all([50, 51].map(async (ruta) => svarade(await flytta('scout', id, { dealer, sedd: 2, strecken: [0, ruta, 89] }))));
  assert.deepEqual(samtidigt.map(([status]) => status).sort(), [200, 409]);
  const vinnare = samtidigt[0]![0] === 200 ? 50 : 51;
  assert.deepEqual(await versionerna(id), [...tva, [3, KONTON.scout, [0, vinnare], [vinnare, 89]]]);
  // Filmen är orörd.
  assert.deepEqual(await raden(film), { person: null, slag: 'filmklipp', begard: false });
});

test('en tagning utan snitt får sin första version av följden, och en för kort film säger det', async () => {
  const dealer = await nyFilmdealer();
  const [id, kort] = [await sparad(dealer, await registrera('filmklipp', null)), await sparad(dealer, await registrera('filmklipp', null), { ...UPPGIFT, rutor: 3 })];
  const [val, annat] = valbaraFilmer().map((en) => en.id) as [string, string];
  const kropp = { dealer, sedd: 0, foljd: [val, annat] };
  const svaren = await Promise.all([flytta('scout', id, kropp), flytta('scout', id, kropp)].map(async (svaret) => svarade(await svaret)));
  assert.deepEqual([...svaren, await svarade(await flytta('scout', id, kropp))], [version(1), version(1), version(1)]);
  const [[, , forst, sist], ...fler] = (await versionerna(id)) as [[number, string, [number, number], [number, number]]];
  assert.deepEqual([fler.length, forst[0], sist[1]], [0, 0, 89]);
  // Strecken ur det nya snittet går att flytta direkt.
  const delat = sist[0];
  assert.deepEqual(await svarade(await flytta('scout', id, { dealer, sedd: 1, strecken: [0, delat + 1, 89] })), version(2));

  const fore = await sparat();
  assert.deepEqual(await svarade(await flytta('scout', id, { ...kropp, foljd: [annat] })), [409, 'inaktuell']);
  assert.deepEqual(await svarade(await flytta('scout', kort, { ...kropp, foljd: Array(5).fill(val) })), [422, 'ogiltig_data']);
  assert.deepEqual(await sparat(), fore);
});

test('dubbla tryck på radera ger en rad i journalen, och sedan finns varken tagningen på sidan eller filen att hämta', async () => {
  const { fil: { id: film } } = await uppladdad('filmklipp', null);
  const { fil: { id: bild } } = await uppladdad('filmklipp', null);
  const dealer = await nyFilmdealer();
  const [id, granne] = [await sparad(dealer, film), await kapad(null, dealer)];
  await transaktion(arbetarens, async (tx) => {
    await sparaStillbilder(tx, { tagningId: id, bilder: [{ ruta: 0, filId: bild }] });
    await sparaSnitt(tx, { tagningId: id, version: 1, snitt: TVA_LED, av: KONTON.scout });
  });
  for (const fil of [film, bild]) assert.equal((await hamta('scout', fil)).status, 200);

  const svaren = await Promise.all([taBort('scout', id, { dealer }), taBort('utvecklare', id, { dealer })].map(async (svaret) => svarade(await svaret)));
  assert.deepEqual([...svaren, await svarade(await taBort('scout', id, { dealer }))], [JA, JA, JA]);
  const [rad, ...fler] = (await journalen(id, 'take')) as { action: string; bolag: unknown; detalj: unknown }[];
  assert.deepEqual([fler.length, rad!.action, rad!.bolag, rad!.detalj], [0, 'take.removed', null, { dealerId: dealer }]);

  const sidan = await lasTagningssidan(studions, new URLSearchParams({ dealer, tagning: id }));
  assert.deepEqual([sidan.oppnad, sidan.tagningar.map((en) => en.id)], ['saknas', [granne.id]]);
  const okand = await heltSvar(await hamta('scout', randomUUID()));
  for (const fil of [film, bild]) assert.deepEqual([await heltSvar(await hamta('scout', fil)), (await raden(fil))?.begard], [okand, true]);
  assert.equal((await raden(granne.film))?.begard, false);
  // Filmen ger aldrig en ny tagning.
  assert.deepEqual(await svarade(await las('scout', kroppen(dealer, film))), SAKNAS);
  assert.deepEqual(await svarade(await flytta('scout', id, { dealer, ...TILL_45 })), SAKNAS);
});

test('raderas tagningen i en flik medan den andra flyttar ett streck blir den alltid borta', async () => {
  for (let varv = 0; varv < 3; varv++) {
    const { id, dealer, film } = await kapad();
    const fragor = [flytta('scout', id, { dealer, ...TILL_45 }), taBort('scout', id, { dealer })];
    const [flytten, raderingen] = await Promise.all((varv % 2 ? fragor.reverse() : fragor).map(async (svaret) => svarade(await svaret)))
      .then((svaren) => (varv % 2 ? svaren.reverse() : svaren));
    assert.deepEqual(raderingen, JA);
    // Flytten hann före, eller så fanns tagningen inte längre. Aldrig något annat.
    const hann = flytten![0] === 200;
    assert.deepEqual(flytten, hann ? version(2) : SAKNAS);
    assert.equal((await versionerna(id)).length, hann ? 2 : 1);
    assert.deepEqual([(await raden(film))?.begard, (await journalen(id, 'take')).length], [true, 1]);
  }
});

test('stängd grind och ett återkallat ja stoppar flytten men inte raderingen', async () => {
  const person = await nyPerson();
  const { id, dealer, film } = await kapad(person.id);
  const kropp = { dealer, ...TILL_45 };
  const fore = await sparat();
  for (const varde of [undefined, '', 'Ja', 'nej']) {
    grinden(varde);
    for (const vilken of [id, randomUUID()]) assert.deepEqual(await svarade(await flytta('scout', vilken, kropp)), NEKAD, `${varde}`);
  }
  grinden();
  assert.deepEqual(await sparat(), fore);
  await medOppenGrind(async () => {
    assert.deepEqual(await svarade(await flytta('scout', id, kropp)), version(2));
    await taTillbaka(person);
    const innan = await sparat();
    assert.deepEqual(await svarade(await flytta('scout', id, { ...kropp, sedd: 2, strecken: [0, 50, 89] })), [409, 'samtycke_saknas']);
    assert.deepEqual(await sparat(), innan);
  });
  // Grinden är stängd igen, och jaet är tillbakataget.
  assert.deepEqual(await svarade(await taBort('scout', id, { dealer })), JA);
  assert.deepEqual(await raden(film), { person: person.id, slag: 'filmklipp', begard: true });
});

test('klipp som visar tagningen nekar raderingen och står i svaret, och när klippet är raderat går den', async () => {
  const { id, dealer, film } = await kapad();
  const klipp = randomUUID();
  await admin.query(
    `INSERT INTO studio.film_clips (id, dealer_id, action, seat, start_anchor, start_anchor_version, end_anchor, end_anchor_version, original_asset_id,
       first_frame, last_frame, method, frames, fps, camera, table_shape, crop, transparency, generation, film_asset_id, take_id, cut_version, cut_position)
     VALUES ($1, $2, 'peka', 3, 'PROV', 'v1', 'PROV', 'v1', $3, 40, 89, 'docka-filmad', 50, 30, 'kamera-1', 'halvcirkel', '{}', 'mask', 'prov-1', $4, $5, 1, 2)`,
    [klipp, dealer, film, await registrera('filmklipp', null), id]);
  const fore = await sparat();
  const nejet = await taBort('scout', id, { dealer });
  const { begaran, ...kropp } = (await nejet.json()) as Record<string, unknown>;
  const namnen = [{ id: klipp, handling: 'peka', plats: 3, led: 2 }];
  assert.deepEqual([nejet.status, kropp, typeof begaran], [409, { kod: 'anvands', klipp: namnen }, 'string']);
  const { oppnad } = await lasTagningssidan(studions, new URLSearchParams({ dealer, tagning: id }));
  assert.deepEqual((oppnad as { klipp: unknown }).klipp, namnen);
  assert.deepEqual([await sparat(), await raden(film), await journalen(id, 'take')], [fore, { person: null, slag: 'filmklipp', begard: false }, []]);
  // Strecken går att flytta ändå: klippet pekar på sin egen version.
  assert.deepEqual(await svarade(await flytta('scout', id, { dealer, ...TILL_45 })), version(2));

  await admin.query(
    `INSERT INTO studio.clip_choices (dealer_id, clip_id, sha256, choice, removed_at, removed_by) VALUES ($1, $2, $3, 'bortvald', now(), $4)`,
    [dealer, klipp, avtryck(nyttInnehall()), KONTON.scout]);
  assert.deepEqual(await svarade(await taBort('scout', id, { dealer })), JA);
});

// Klippen ur en tagning ------------------------------------------------------------------------------------------

const klippen: Klippstudion = {
  ...studion, rutter: { KLIPPEN, BORT: TAGNINGEN_BORT }, arbetarens, nyFilmdealer,
  kapningen: async (dealer, tagning) => ((await lasTagningssidan(studions, new URLSearchParams({ dealer, tagning }))).oppnad as { kapning: unknown }).kapning,
};

test('bara Scouts utvecklare gör klippen ur en tagning, och ett nej säger aldrig om tagningen finns', () => provaKlippkontona(klippen));
test('en okänd, en borttagen och en annan dealers tagning ger samma svar, och ett hinder eller gamla streck köar inget', () => provaKlipptagningen(klippen));
test('dubbla tryck på Gör klippen ger ett jobb, och ett tryck efter klart inget nytt', () => provaKlipptrycken(klippen));
test('klippen av en person kräver grinden och hennes ja, och jobbet bär henne', () => provaKlippersonen(klippen));

// Rörelserna görs klara ------------------------------------------------------------------------------------------

const rorelserna: Rorelsestudion = { ...studion, rutter: { GORKLAR, AVBRYT }, koa: koaRorelserna };

// Först av de fyra: innan provlistan är inlagd är listan tom.
test('en docka som inte går att göra rörelser för får nej innan något köas, och en som inte finns i listan ger samma svar som ett okänt id', () => provaDetSomInteGar(rorelserna));
test('bara Scouts utvecklare gör en dockas rörelser klara, och ett nej säger aldrig vad som finns', () => provaGorklarsKonton(rorelserna));
test('dubbla tryck på Gör om ger ett jobb, ett nytt först när det förra har slutat, och alltid för den senaste versionen', () => provaGorklarsTryck(rorelserna));
test('en docka som visar en person kräver grinden och personens ja, och jobbet bär personen', () => provaGorklarsPerson(rorelserna));

// Bockarna och godkännandet av en docka -------------------------------------------------------------------------

const granskningen: Granskningen = { ...studion, granska: GRANSKA };

test('bara Scouts utvecklare bockar och godkänner en docka, och ett nej säger aldrig vad som finns', () => provaGranskarna(granskningen));
test('dubbla tryck ger en rad per bock och ett godkännande i journalen, två bockar räcker inte och en äldre version är inaktuell', () => provaBockarna(granskningen));
test('en bock gäller bara filerna som skärmen visade, och görs en rörelse i provet om sparas inget från den gamla fliken', () => provaBockensFiler(granskningen));
test('med stängd grind eller ett återkallat ja går en persons docka varken att bocka eller godkänna', () => provaGranskningensGrind(granskningen));

// Dealrarna i biblioteket ----------------------------------------------------------------------------------------

/** Rutterna och sidans läsning. Filerna laddas av det första fallet. */
async function biblioteket(): Promise<Dealerstudion> {
  const { app: studionsApp } = await studionsFil<{ app(): App }>('miljo.ts');
  const { lasDealrarna } = await studionsFil<Pick<Dealerstudion, 'lasDealrarna'>>('app/(studion)/bibliotek/dealrar/dealerunderlag.ts');
  const { POST: LAGE } = await studionsFil<{ POST: Rutt }>('app/api/dealrar/[id]/lage/route.ts');
  const { POST: DEALERN_BORT } = await studionsFil<{ POST: Rutt }>('app/api/dealrar/[id]/radera/route.ts');
  return {
    rutter: { LAGE, RADERA: DEALERN_BORT }, admin, studions, kontoId: KONTON.scout, anropa, svarade, heltSvar, sparat, nyPerson, registrera, journalen, lasDealrarna,
    sidan: async (vem) => provaSida(
      studionsApp(), { yta: 'scout', vy: 'utvecklare', ratt: 'innehall.lasa' },
      { huvuden: new Headers({ cookie: vem ? await kakaFor(vem) : '', host: new URL(URSPRUNG).host }), vag: '/studio/bibliotek/dealrar' }, lasDealrarna),
  };
}

test('bara Scouts utvecklare ändrar en dealers läge och raderar den, och ett nej säger aldrig om dealern finns', async () => provaDealerkontona(await biblioteket()));
test('två tryck och två flikar ger en dealer ett läge och en rad i journalen, och spelen som har den är orörda', async () => provaDealerlaget(await biblioteket()));
test('en dealer i ett spel raderas aldrig, en ledig raderas en gång, och namnet står varken i svaren, loggen eller journalen', async () =>
  provaDealerraderingen(await biblioteket()));

// Beställ ett klipp från kartan -----------------------------------------------------------------------------------
//
// Fallen går i vilken ordning som helst efter att listan är inlagd. Räkna fram lägger en giv till plats 4 i listan och spår i
// lagret, och lämnar dem kvar: inget annat fall får räkna med hur många rörelser listan har, eller med plats 4.

/** Rutterna, och det som de anropar för avbrottet mellan filen och transaktionen. Filerna laddas av det första fallet. */
async function bestallningen(): Promise<Bestallstudion> {
  const { POST: PLAN } = await studionsFil<{ POST: Rutt }>('app/api/bestallningar/plan/route.ts');
  const { POST: BESTALL } = await studionsFil<{ POST: Rutt }>('app/api/bestallningar/route.ts');
  const { PUT: VALJ } = await studionsFil<{ PUT: Rutt }>('app/api/klippval/route.ts');
  type Underlag = { pool: Databaspool; lager: unknown };
  const { forbered, bestallKlipp } = await studionsFil<{
    forbered(underlag: Underlag, fraga: unknown, nu: Date): Promise<unknown>; bestallKlipp: Bestallstudion['bestall'];
  }>('bestall-klipp.ts');
  const { pool } = await studionsFil<{ pool(): Databaspool }>('miljo.ts');
  const { lagret } = await studionsFil<{
    lagret(): { privat: { spara(fil: unknown, innehall: Uint8Array): Promise<void>; taBort(fil: unknown): Promise<void> } } | null;
  }>('lager.ts');
  type Docka = { id: string; namn: string; version: number | null; telefon: string | null };
  const { lasDealerkarta } = await studionsFil<{
    lasDealerkarta(tx: Tx, dealer: { id: string; namn: string; slag: 'docka' }, egen: Docka): ReturnType<Bestallstudion['karta']>;
  }>('app/(studion)/3-rorelser/underlag.ts');
  return {
    ...studion, rutter: { PLAN, BESTALL, VALJ }, bestall: bestallKlipp,
    karta: (dealerId) => transaktion(pool(), async (tx) => {
      const docka = (await lasDockor(tx)).find(({ id }) => id === dealerId)!;
      return lasDealerkarta(tx, { id: dealerId, namn: docka.namn, slag: 'docka' }, docka);
    }, { lage: 'las', granser: STUDIOGRANSER }),
    forbered: (fraga, nu) => forbered({ pool: pool(), lager: lagret()!.privat }, fraga, nu),
    laggUpp: (fil, innehall) => lagret()!.privat.spara(fil, innehall),
    taBort: (fil) => lagret()!.privat.taBort(fil),
  };
}

test('bara Scouts utvecklare planerar och beställer ett klipp, och ett nej säger aldrig vad som finns', async () => provaBestallarkonton(await bestallningen()));
test('Gör klar: två tryck ger en beställning och ett jobb, samma nyckel med annat innehåll nekas, och ett hål startar aldrig något', async () => provaGorKlar(await bestallningen()));
test('en beställning för en docka som visar en person kräver grinden och personens ja, och bär personen men aldrig namnet', async () => provaBestallarperson(await bestallningen()));
test('Räkna fram: ett avbrott går att köra om, två flikar ger ett jobb, och rörelsen går inte att välja förrän den är färdig', async () => provaRaknaFram(await bestallningen()));
