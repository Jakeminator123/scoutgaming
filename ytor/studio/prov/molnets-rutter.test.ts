// Rutterna för filer när molnets lager är valt. Det är rutternas egna filer som körs, med skyddad(), mot en påhittad leverantör och
// en databas i minnet som bara kan de frågor som står här. Samma rutter mot en riktig databas och det lokala lagret provas i
// prov/klick/startat/studion/uppladdningen.test.ts.
import 'next/dist/server/node-environment-baseline.js';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, afterEach, test } from 'node:test';
import { type Rad, SUMMOR } from '@scout/grund-databas';
import { filsokvag, type Slag } from '@scout/grund-filer/format';
import type { Roll, Rutt, Yta } from '@scout/grund-konton';
import { type WorkStore, workAsyncStorage } from 'next/dist/server/app-render/work-async-storage.external.js';
import { type WorkUnitStore, workUnitAsyncStorage } from 'next/dist/server/app-render/work-unit-async-storage.external.js';
import { TILLATNA, type Tillstandssvar } from '../filrutter.ts';
import { databasadress, PUBLIK, tomMiljo } from './miljohjalp.ts';
import { molnfel, MOLNMILJO, molnnyckel, pahittatMoln } from './pahittat-moln.ts';

const avtryck = (innehall: string | Buffer): string => createHash('sha256').update(innehall).digest('hex');

// Databasen i minnet ---------------------------------------------------------------------------------------------

const konto = (yta: Yta, roll: Roll) => ({ id: randomUUID(), yta, roll, nyckel: avtryck(randomUUID()) });
type Konto = ReturnType<typeof konto>;
const KONTON = { utvecklare: konto('scout', 'developer'), chef: konto('scout', 'chief'), bolag: konto('operator', 'operator'), spelare: konto('player', 'player') };
const KAKA: Readonly<Record<Yta, string>> = { scout: '__Host-scout', operator: '__Host-bolag', player: '__Host-spelare' };
const kakaFor = ({ yta, nyckel }: Konto): string => `${KAKA[yta]}=${nyckel}`;
const PERSON = randomUUID();
const OM_EN_TIMME = new Date(Date.now() + 3_600_000);

let tillstanden = new Map<string, Rad>();
let filerna = new Map<string, Rad>();
/** Som de var när transaktionen började. */
let fore = [tillstanden, filerna] as const;
const satser: string[] = [];
const okanda: string[] = [];
// Ett fel i en fråga blir 503, så en okänd fråga måste fälla provet härifrån.
afterEach(() => assert.deepEqual(okanda.splice(0), [], 'en fråga som databasen i provet inte kan'));

const kontorad = ({ id, yta, roll }: Konto): Rad => ({
  account_id: id, surface: yta, role: roll, status: 'active', epoch: 1, kontots_epok: 1, expires_at: OM_EN_TIMME, galler: true, display_name: 'Provkonto',
});
const kontot = (passar: (k: Konto) => boolean): Rad[] => Object.values(KONTON).filter(passar).map(kontorad);
const medAvtryck = (varde: unknown) => (k: Konto): boolean => avtryck(`${k.yta}:${k.nyckel}`) === varde;
const rader = (rad: Rad | undefined): Rad[] => (rad ? [rad] : []);

/** Varje fråga som rutterna ställer. nya är värdena under sina kolumner i en INSERT. */
const SVAR: readonly [RegExp, (v: readonly unknown[], nya: Rad) => Rad[]][] = [
  [/^SELECT EXISTS \(.* t\.relname = 'schema_migrations'\) AS finns$/, () => [{ finns: true }]],
  [/^SELECT version, checksum FROM ops\.schema_migrations$/, () => Object.entries(SUMMOR).map(([version, checksum]) => ({ version: Number(version), checksum }))],
  [/^BEGIN/, () => { fore = [new Map(tillstanden), new Map(filerna)]; return []; }],
  [/^COMMIT$/, () => []],
  [/^ROLLBACK$/, () => { [tillstanden, filerna] = fore; return []; }],
  [/^SELECT pg_advisory_xact_lock_shared\((?:8|10), hashtext\(\$1\)\)$/, () => []],
  [/^SELECT s\.account_id, .* FROM identity\.sessions s JOIN .* s\.digest = \$1 AND s\.surface = \$2/, ([digest, yta]) => kontot((k) => medAvtryck(digest)(k) && k.yta === yta)],
  [/^SELECT role, status, epoch FROM identity\.accounts WHERE id = \$1/, ([id]) => kontot((k) => k.id === id)],
  [/^WITH rad AS MATERIALIZED \( SELECT .* FROM identity\.sessions WHERE digest = \$1/, ([digest]) => kontot(medAvtryck(digest))],
  [/^INSERT INTO studio\.upload_permits/, (_, nya) => { tillstanden.set(String(nya.id), { ...nya, finished_at: null }); return []; }],
  [/^SELECT .* FROM studio\.upload_permits WHERE id = \$1 AND created_by = \$2/, ([id, vem]) => rader(tillstanden.get(String(id))).filter((rad) => rad.created_by === vem)],
  [/^UPDATE studio\.upload_permits SET finished_at = \$2 WHERE id = \$1$/, ([id, nu]) => { tillstanden.set(String(id), { ...tillstanden.get(String(id)), finished_at: nu }); return []; }],
  [/^INSERT INTO studio\.assets/, (_, nya) => { filerna.set(String(nya.id), nya); return [nya]; }],
  [/^SELECT .* FROM studio\.assets WHERE id = \$1 AND delete_requested_at IS NULL$/, ([id]) => rader(filerna.get(String(id)))],
  [/^SELECT person_status AS lage FROM studio\.person_files WHERE asset_id = \$1$/, ([id]) => (filerna.get(String(id))?.person_id ? [{ lage: 'active' }] : [])],
  [/^SELECT label, status FROM studio\.persons WHERE id = \$1$/, ([id]) => (id === PERSON ? [{ label: 'Provperson A', status: 'active' }] : [])],
  [/^SELECT ja\.scope FROM .* studio\.person_consents/, () => [{ scope: 'bygga-och-visa' }]],
];

async function query(text: string, varden: readonly unknown[] = []): Promise<{ rows: Rad[]; rowCount: number; command: string }> {
  const sql = text.replace(/\s+/g, ' ').trim();
  satser.push(sql);
  const svara = SVAR.find(([monster]) => monster.test(sql))?.[1];
  if (!svara) {
    okanda.push(sql);
    throw new Error('okänd fråga');
  }
  const kolumner = /^INSERT INTO \S+ \(([^)]+)\)/.exec(sql)?.[1]?.split(', ') ?? [];
  const rows = svara(varden, Object.fromEntries(kolumner.map((namn, nr) => [namn, varden[nr]])));
  return { rows, rowCount: rows.length, command: sql.split(/[ ;]/)[0]! };
}

// Rutterna läser miljön en gång, när de importeras.
const MILJO = { ...MOLNMILJO, STUDIO_DATABAS_URL: databasadress('studio') };
const molnet = (annat: object = {}): void => {
  tomMiljo();
  Object.assign(process.env, MILJO, annat);
};
molnet();
after(tomMiljo);
const { pool } = await import('../miljo.ts');
Object.assign(pool(), { query, connect: async () => ({ query, release() {} }) });
const { POST: TILLSTAND } = await import('../app/api/filer/tillstand/route.ts');
const { POST: KLAR } = await import('../app/api/filer/[tillstand]/klar/route.ts');
const { GET, HEAD } = await import('../app/api/fil/[id]/route.ts');

// Anropen --------------------------------------------------------------------------------------------------------

const UTVECKLARE = kakaFor(KONTON.utvecklare);

/** Bakom webben i molnet bär begäran studions egen värd, både i adressen och i huvudena. Bara origin är webbens. */
const STUDIONS = 'https://studion-hos-varden.example';
const STUDIONS_VARD = { host: new URL(STUDIONS).host, 'x-forwarded-host': new URL(STUDIONS).host, 'x-forwarded-proto': 'https' };

/** Som Next kör en rutt: filbegaran.ts läser huvudena ur den begäran som pågår. */
function anropa(rutt: Rutt, metod: string, vag: string, delar: Record<string, string>, kaka: string, { kropp, range, huvuden }: { kropp?: object; range?: string; huvuden?: Record<string, string> } = {}): Promise<Response> {
  const fraga = new Request(`${STUDIONS}/studio/api/${vag}`, {
    method: metod,
    headers: { ...STUDIONS_VARD, cookie: kaka, ...(range && { range }), ...(kropp && { origin: PUBLIK, 'content-type': 'application/json' }), ...huvuden },
    ...(kropp && { body: JSON.stringify(kropp) }),
  });
  const pagar = { type: 'request', phase: 'render', headers: fraga.headers } as unknown as WorkUnitStore;
  return workAsyncStorage.run({ route: vag } as WorkStore, () => workUnitAsyncStorage.run(pagar, () => rutt(fraga, { params: Promise.resolve(delar) })));
}

const TYP: Partial<Record<Slag, string>> = { personer: 'application/pdf', filmklipp: 'video/mp4' };
const typFor = (slag: Slag): string => TYP[slag] ?? 'model/gltf-binary';
let antal = 0;
/** Några påhittade byte, nya varje gång. */
const nyttInnehall = (): Buffer => Buffer.from(`påhittad fil nummer ${++antal}`);

/** Slaget i fillagret. Ett bevis är en persons fil. */
const lagerslag = (slag: keyof typeof TILLATNA): Slag => (slag === 'bevis' ? 'personer' : slag);
const begar = (kaka: string, slag: keyof typeof TILLATNA, person: string | null, innehall = nyttInnehall()): Promise<Response> =>
  anropa(TILLSTAND, 'POST', 'filer/tillstand', {}, kaka, { kropp: { slag, person, sha256: avtryck(innehall), bytes: innehall.length, typ: typFor(lagerslag(slag)) } });
const klar = (kaka: string, id: string, huvuden?: Record<string, string>): Promise<Response> =>
  anropa(KLAR, 'POST', `filer/${id}/klar`, { tillstand: id }, kaka, { kropp: {}, ...(huvuden && { huvuden }) });
const hamta = (kaka: string, id: string, val: { metod?: 'GET' | 'HEAD'; range?: string; huvuden?: Record<string, string> } = {}): Promise<Response> => {
  const metod = val.metod ?? 'GET';
  return anropa({ GET, HEAD }[metod], metod, `fil/${id}`, { id }, kaka, val);
};
/** Statusen, och felets kod. */
const svarade = async (svaret: Response): Promise<[number, string | undefined]> => [svaret.status, ((await svaret.json()) as { kod?: string }).kod];
/** Allt som webbläsaren får se. */
const heltSvar = async (svaret: Response): Promise<string> => JSON.stringify([...svaret.headers]) + (await svaret.text());

type Moln = ReturnType<typeof pahittatMoln>;
/** En fil som ligger uppe: bara med sitt tillstånd, eller klar och registrerad. */
function uppe(
  moln: Moln, slag: Slag, { person = null as string | null, vem = KONTON.utvecklare, registrerad = false, typ: content_type = typFor(slag) } = {},
): { id: string; path: string; sha256: string; innehall: Buffer } {
  const [id, innehall] = [randomUUID(), nyttInnehall()];
  const sha256 = avtryck(innehall);
  const path = filsokvag(slag, id, sha256, content_type);
  const rad = { id, path, kind: slag, person_id: person, sha256, bytes: innehall.length, content_type };
  tillstanden.set(id, { ...rad, created_by: vem.id, expires_at: OM_EN_TIMME, finished_at: registrerad ? new Date() : null });
  if (registrerad) filerna.set(id, { ...rad, store: 'blob' });
  moln.filer.set(path, { typ: content_type, byte: innehall });
  return { id, path, sha256, innehall };
}
const sparat = (): string => JSON.stringify([[...tillstanden], [...filerna]]);

const LAGRETS = `Bearer ${MOLNMILJO.STUDIO_PRIVAT_NYCKEL}`;
const LEVERANTOREN = /vercel|blob/i;

test('en fil går hela vägen, och lämnas ut av servern hel och i delar, utan leverantörens adress eller nyckel', async (t) => {
  const moln = pahittatMoln(t);
  const innehall = nyttInnehall();
  const begart = await begar(UTVECKLARE, 'filmklipp', null, innehall);
  const tillstand = (await begart.json()) as Tillstandssvar;
  assert.equal(begart.status, 200);
  assert.ok(!JSON.stringify(tillstand).includes(MOLNMILJO.STUDIO_PRIVAT_NYCKEL));
  // Som webbläsaren: utan kaka, med adressen och huvudena ur svaret.
  assert.equal((await fetch(tillstand.adress, { method: 'PUT', headers: tillstand.huvuden, body: new Uint8Array(innehall) })).status, 200);
  assert.deepEqual(await (await klar(UTVECKLARE, tillstand.id)).json(), { fil: { id: tillstand.id, sha256: avtryck(innehall), bytes: innehall.length, typ: 'video/mp4' } });

  // Filen i delar är en annan, så att också den hämtas hos leverantören och inte ur kopian på disken.
  const del = uppe(moln, 'dockor', { registrerad: true });
  for (const [id, range, vantat] of [
    [tillstand.id, undefined, [200, null, innehall]],
    [del.id, 'bytes=2-5', [206, `bytes 2-5/${del.innehall.length}`, del.innehall.subarray(2, 6)]],
  ] as const) {
    moln.anrop.length = 0;
    const svaret = await hamta(UTVECKLARE, id, { range });
    const huvuden = JSON.stringify([...svaret.headers]);
    assert.deepEqual([svaret.status, svaret.headers.get('content-range'), Buffer.from(await svaret.arrayBuffer())], vantat);
    assert.doesNotMatch(huvuden, LEVERANTOREN);
    assert.match(svaret.headers.get('cache-control')!, /private/);
    assert.deepEqual(moln.anrop.map(({ metod, adress, huvuden: med }) => [metod, /\.private\./.test(adress.host), med.get('authorization')]), [['GET', true, LAGRETS]]);
  }
});

test('rörelsepaketets spår och filmer ger samma svar som ett okänt id, utan att lagret tillfrågas, och en uppladdad rörelse lämnas ut', async (t) => {
  const moln = pahittatMoln(t);
  // Begärans nummer är nytt i varje svar.
  const allt = async (svaret: Response) => [svaret.status, [...svaret.headers], (await svaret.text()).replace(/(?<="begaran":")[0-9a-f-]{36}/, 'nr')];
  const paketets = ['application/json', 'video/mp4'].map((typ) => uppe(moln, 'rorelser', { registrerad: true, typ }));
  for (const val of [{}, { metod: 'HEAD' }, { range: 'bytes=0-3' }] as const) {
    const okant = await allt(await hamta(UTVECKLARE, randomUUID(), val));
    assert.equal(okant[0], 404);
    for (const { id } of paketets) assert.deepEqual(await allt(await hamta(UTVECKLARE, id, val)), okant, JSON.stringify(val));
  }
  assert.deepEqual(moln.anrop, []);
  const uppladdad = uppe(moln, 'rorelser', { registrerad: true });
  const svaret = await hamta(UTVECKLARE, uppladdad.id);
  assert.deepEqual([svaret.status, Buffer.from(await svaret.arrayBuffer())], [200, uppladdad.innehall]);
});

test('utan konto, med ett bolags eller en spelares kaka och som Scouts chef nekar alla rutterna innan leverantören tillfrågas', async (t) => {
  const moln = pahittatMoln(t);
  const nekade: [string, string, Konto, [number, string]][] = [
    ['utan konto', '', KONTON.utvecklare, [401, 'ej_inloggad']],
    ['bolagets kaka', kakaFor(KONTON.bolag), KONTON.bolag, [401, 'ej_inloggad']],
    ['bolagets nyckel i Scouts kaka', kakaFor({ ...KONTON.bolag, yta: 'scout' }), KONTON.bolag, [401, 'ej_inloggad']],
    ['spelarens kaka', kakaFor(KONTON.spelare), KONTON.spelare, [401, 'ej_inloggad']],
    ['Scouts chef', kakaFor(KONTON.chef), KONTON.chef, [403, 'nekad']],
  ];
  const fil = uppe(moln, 'dockor', { registrerad: true });
  for (const [vad, kaka, vem, nej] of nekade) {
    // Tillståndet är kontots eget, så att nejet inte beror på att det är någon annans.
    const { id } = uppe(moln, 'dockor', { vem });
    const innan = sparat();
    satser.length = 0;
    for (const svaret of [await begar(kaka, 'dockor', null), await klar(kaka, id), await hamta(kaka, fil.id)]) assert.deepEqual(await svarade(svaret), nej, vad);
    assert.equal((await hamta(kaka, fil.id, { metod: 'HEAD' })).status, nej[0], vad);
    assert.deepEqual([satser.filter((sql) => /^(?:INSERT|UPDATE)/.test(sql)), moln.anrop, sparat()], [[], [], innan], vad);
  }
  // Samma frågor från en utvecklare. Annars hade nejen kunnat bero på något annat.
  const { id } = uppe(moln, 'dockor');
  for (const svaret of [await begar(UTVECKLARE, 'dockor', null), await klar(UTVECKLARE, id), await hamta(UTVECKLARE, fil.id), await hamta(UTVECKLARE, fil.id, { metod: 'HEAD' })]) {
    assert.equal(svaret.status, 200);
    await svaret.arrayBuffer();
  }
});

test('en annan sajt når varken slutanropet eller filen, fast värden i begäran aldrig prövas', async (t) => {
  const moln = pahittatMoln(t);
  const fil = uppe(moln, 'dockor', { registrerad: true });
  const { id } = uppe(moln, 'dockor');
  const innan = sparat();
  satser.length = 0;
  const nekade: Record<string, string>[] = [{ origin: 'https://annan.example' }, { origin: STUDIONS }, { 'sec-fetch-site': 'cross-site' }, { 'next-action': 'prov' }];
  for (const huvuden of nekade) {
    const vad = JSON.stringify(huvuden);
    for (const svaret of [await klar(UTVECKLARE, id, huvuden), await hamta(UTVECKLARE, fil.id, { huvuden })]) assert.deepEqual(await svarade(svaret), [403, 'nekad'], vad);
    assert.equal((await hamta(UTVECKLARE, fil.id, { metod: 'HEAD', huvuden })).status, 403, vad);
  }
  assert.deepEqual([satser, moln.anrop, sparat()], [[], [], innan]);
});

test('med stängd grind nekas varje slag med en person, och varken slutanropet eller ett omförsök går förbi', async (t) => {
  t.after(() => molnet());
  const moln = pahittatMoln(t);
  const slagen = Object.keys(TILLATNA) as (keyof typeof TILLATNA)[];
  const alla = async (fragade = slagen) => {
    const svaren: Record<string, [number, string | undefined]> = {};
    for (const slag of fragade) {
      svaren[slag] = await svarade(await begar(UTVECKLARE, slag, PERSON));
      svaren[`${slag}, omförsök`] = await svarade(await klar(UTVECKLARE, uppe(moln, lagerslag(slag), { person: PERSON, registrerad: true }).id));
    }
    return svaren;
  };
  for (const PERSONFILER_OPPNA of ['', '1', 'true', 'Ja']) {
    molnet({ PERSONFILER_OPPNA });
    for (const [vad, svaret] of Object.entries(await alla())) assert.deepEqual(svaret, [403, 'nekad'], `"${PERSONFILER_OPPNA}" ${vad}`);
    assert.deepEqual(moln.anrop, []);
    // Filen kom upp medan grinden var öppen. Registreringen rullas tillbaka.
    const { id } = uppe(moln, 'personer', { person: PERSON });
    const innan = sparat();
    assert.deepEqual(await svarade(await klar(UTVECKLARE, id)), [403, 'nekad']);
    assert.equal(sparat(), innan);
    moln.anrop.length = 0;
  }
  molnet({ PERSONFILER_OPPNA: 'ja' });
  // Med öppen grind läser ett bevis också personens dealrar och samtycken. Det prövas mot en riktig databas i uppladdningens klickprov.
  const utanBevis = slagen.filter((slag) => slag !== 'bevis');
  assert.equal(utanBevis.length, slagen.length - 1);
  for (const [vad, svaret] of Object.entries(await alla(utanBevis))) assert.deepEqual(svaret, [200, undefined], vad);
});

test('utan ett lager svarar alla rutterna 503, och när leverantören nekar bär varken svaret eller loggen nyckeln eller sökvägen', async (t) => {
  t.after(() => molnet());
  const logg = t.mock.method(console, 'error', () => {});
  const nyckel = molnnyckel('leverantoren-nekar');
  const moln = pahittatMoln(t, { nyckel });
  const [fil, halv] = [uppe(moln, 'dockor', { registrerad: true }), uppe(moln, 'dockor')];
  const rutterna: (() => Promise<Response>)[] = [() => begar(UTVECKLARE, 'dockor', null), () => klar(UTVECKLARE, halv.id), () => hamta(UTVECKLARE, fil.id)];
  const hemligt = [nyckel, 'hemligt-slut', fil.path, fil.sha256, halv.path, halv.sha256, 'blob.vercel-storage.com', 'vercel.com/api'];
  const nekat = async (svaret: Response, vad: string): Promise<void> => {
    const text = await heltSvar(svaret);
    assert.deepEqual([svaret.status, text.includes('"kod":"lagring"')], [503, true], vad);
    for (const ord of hemligt) assert.ok(!text.includes(ord), `${vad}: svaret bär ${ord}`);
  };

  const innan = sparat();
  for (const annat of [{ STUDIO_PRIVAT_NYCKEL: '' }, { STUDIO_PRIVAT_NYCKEL: 'fel-form-hemligt-slut' }, { PUBLIK_ADRESS: 'http://localhost:4870' }, { BLOB_STORE_ID: 'hemligt-slut' }]) {
    molnet(annat);
    for (const [nr, rutt] of rutterna.entries()) await nekat(await rutt(), `${Object.keys(annat).join()} ${nr}`);
  }
  assert.deepEqual([moln.anrop, sparat()], [[], innan]);

  molnet({ STUDIO_PRIVAT_NYCKEL: nyckel });
  for (const [nr, rutt] of rutterna.entries()) {
    moln.byt(() => molnfel(403, 'forbidden', `Nej till ${nyckel} för ${fil.path} och ${halv.path}`));
    await nekat(await rutt(), `leverantören nekar ${nr}`);
  }
  assert.ok(moln.anrop.length >= 3);
  assert.equal(filerna.has(halv.id), false);

  const loggat = logg.mock.calls.map(({ arguments: [rad] }) => String(rad)).join('\n');
  assert.ok(logg.mock.callCount() >= 15);
  for (const ord of hemligt) assert.ok(!loggat.includes(ord), `loggen bär ${ord}`);
  // Samma rutter när leverantören svarar.
  for (const rutt of rutterna) assert.equal((await rutt()).status, 200);
});
