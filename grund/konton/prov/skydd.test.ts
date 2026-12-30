// Skyddet hela vägen: en riktig session, rollen webb och riktiga transaktioner.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { SakertFel, type Databaspool, type Roll as Databasroll } from '@scout/grund-databas';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { fastKlocka, ID, laggInFixtur, NU } from '@scout/prov-fixtur';
import { kravScoutratt, lasOmAktor } from '../aktor.ts';
import { skapaApp } from '../app.ts';
import { KontoFel } from '../fel.ts';
import { RATTER, scoutHarRatt, type Ratt, type Vy, type Yta } from '../roller.ts';
import { oppen, provaSida, skyddad } from '../skydd.ts';
import { svar } from '../svar.ts';
import type { AktorFor, Anrop, Krav, Rutt, ScoutAktor, Svar } from '../typer.ts';
import { sessionskaka } from './hjalp.ts';

const URSPRUNG = 'https://prov.exempel.invalid';
const EGNA = { origin: URSPRUNG, 'sec-fetch-site': 'same-origin' };
const JSONTYP = { 'content-type': 'application/json' };
const params = { params: Promise.resolve({}) };
const CHEF = ID.konton.scout;
const OK = svar(200, { ok: true });

type Db = { admin: Databaspool; som(roll: Databasroll): Databaspool };
const pglite = async (t: TestContext): Promise<Db> => {
  const db = await nyPglite(t);
  return { admin: db.pool, som: db.som };
};

async function varld(t: TestContext, starta: (t: TestContext) => Promise<Db> = pglite) {
  const db = await starta(t);
  await laggInFixtur(db.admin);
  const webb = db.som('webb');
  const rader: string[] = [];
  /** Körs en gång, precis innan rutten öppnar sin transaktion. */
  let foreTransaktionen: (() => Promise<unknown>) | undefined;
  const pool: Databaspool = {
    query: (sql, varden) => webb.query(sql, varden),
    async connect() {
      const gor = foreTransaktionen;
      foreTransaktionen = undefined;
      await gor?.();
      return webb.connect();
    },
    end: async () => {},
  };
  const klocka = fastKlocka();
  const app = skapaApp({
    ursprung: URSPRUNG, pool: async () => pool, mejl: null, lankvag: '/valj', klientadress: () => null, klocka: klocka.nu, logg: (rad) => rader.push(rad),
    sidor: [{ vag: '/valj', sok: ['t'] }, { vag: '/chef', sok: [] }, { vag: '/spelbolag/[bolag]', sok: ['vy'] }],
  });
  return {
    app, klocka, rader, admin: db.admin,
    fore: (gor: () => Promise<unknown>) => (foreTransaktionen = gor),
    /** Ger huvudet cookie för en ny session. */
    loggaIn: (kontoId: string, yta: Yta = 'scout'): Promise<string> => sessionskaka(webb, kontoId, yta),
    async nyttKonto(roll: 'admin' | 'chief' | 'developer'): Promise<string> {
      const { rows } = await db.admin.query<{ id: string }>(
        "INSERT INTO identity.accounts (role, display_name, password_salt, password_hash) VALUES ($1, 'Provkonto', $2, $3) RETURNING id",
        [roll, 'ab'.repeat(16), 'cd'.repeat(64)],
      );
      return rows[0]!.id;
    },
    async namn(kontoId = CHEF): Promise<string | undefined> {
      return (await db.admin.query<{ display_name: string }>('SELECT display_name FROM identity.accounts WHERE id = $1', [kontoId])).rows[0]?.display_name;
    },
    async forsok(): Promise<number[]> {
      return (await db.admin.query<{ failures: number }>('SELECT failures FROM identity.login_attempts')).rows.map((rad) => rad.failures);
    },
  };
}

const hamta = (rutt: Rutt, cookie = '', huvuden: Record<string, string> = {}, vag = '/api/prov'): Promise<Response> =>
  rutt(new Request(URSPRUNG + vag, { headers: { ...EGNA, cookie, ...huvuden } }), params);
const skicka = (rutt: Rutt, cookie = '', val: { kropp?: RequestInit['body']; huvuden?: Record<string, string>; metod?: string } = {}): Promise<Response> =>
  rutt(new Request(`${URSPRUNG}/api/prov`, {
    method: val.metod ?? 'POST',
    headers: { ...EGNA, cookie, ...(val.kropp === undefined ? {} : JSONTYP), ...val.huvuden },
    ...(val.kropp === undefined ? {} : { body: val.kropp, duplex: 'half' }),
  }), params);
const nej = async (ut: Response): Promise<[number, unknown]> => [ut.status, ((await ut.json()) as { kod: unknown }).kod];

type Chefsanrop<I = undefined> = Anrop<ScoutAktor, I>;
const LAS = { slag: 'las', yta: 'scout', vy: 'chef', ratt: 'konto.lasa' } as const;
const SKRIV = { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'bolag.andra' } as const;
/** Som en funktion i domänen: läser om aktören och skriver sedan. */
async function bytNamn({ tx, aktor }: Pick<Chefsanrop, 'tx' | 'aktor'>, namn: string): Promise<void> {
  await lasOmAktor(tx, aktor);
  await skrivNamn({ tx }, namn);
}
const skrivNamn = ({ tx }: Pick<Chefsanrop, 'tx'>, namn: string) =>
  tx.query('UPDATE identity.accounts SET display_name = $1 WHERE id = $2', [namn, CHEF]);

// Vem som kommer in ----------------------------------------------------------------------------------------------

test('rätt metod svarar, fel metod nekas, och ett fel i databasen säger aldrig varför', async (t) => {
  const { app, loggaIn } = await varld(t);
  const kaka = await loggaIn(CHEF);
  const las = skyddad(app, LAS, async ({ aktor, delar, sok, nu }) => {
    assert.throws(() => Object.assign(delar, { mer: '1' }), TypeError);
    return svar(200, { konto: aktor.kontoId, vy: aktor.vy, delar, sok: [...sok], nu });
  });
  const ut = await las(new Request(`${URSPRUNG}/api/konton/norr`, { headers: { cookie: kaka } }), { params: Promise.resolve({ bolag: 'norr' }) });
  assert.deepEqual([ut.status, await ut.json()], [200, { konto: CHEF, vy: 'chef', delar: { bolag: 'norr' }, sok: [], nu: NU.toISOString() }]);
  assert.equal(ut.headers.get('cache-control'), 'private, no-store');
  assert.equal((await las(new Request(`${URSPRUNG}/api/prov`, { method: 'HEAD', headers: { cookie: kaka } }), params)).status, 200);
  assert.deepEqual(await nej(await skicka(las, kaka)), [405, 'fel_metod']);

  const trasig: Databaspool = {
    query: () => Promise.reject(new Error('inloggningen till databasen')), connect: () => Promise.reject(new Error('inloggningen till databasen')), end: async () => {},
  };
  const stangd = skapaApp({
    ursprung: URSPRUNG, pool: async () => trasig, mejl: null, lankvag: '/valj', sidor: [{ vag: '/valj', sok: ['t'] }], klientadress: () => null, logg: () => {},
  });
  const fel = await hamta(skyddad(stangd, LAS, async () => OK), kaka);
  assert.equal(fel.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await nej(fel), [503, 'lagring']);
});

test('sessionen, rollen och rätten prövas i varje rutt, och bara ytans egen kaka räknas', async (t) => {
  const { app, loggaIn, nyttKonto, klocka } = await varld(t);
  let kort = 0;
  const gor = async ({ tx, aktor }: { tx: Anrop<unknown, undefined>['tx']; aktor: AktorFor<Yta> }): Promise<Svar> => {
    kort += 1;
    await lasOmAktor(tx, aktor);
    return OK;
  };
  const las = skyddad(app, LAS, gor);
  const skriv = skyddad(app, SKRIV, gor);
  const kakor = {
    admin: await loggaIn(CHEF),
    chief: await loggaIn(await nyttKonto('chief')),
    developer: await loggaIn(await nyttKonto('developer')),
    operator: await loggaIn(ID.konton.aAdmin, 'operator'),
    player: await loggaIn(ID.spelare.a1, 'player'),
  };
  for (const [vem, kaka, status] of [
    ['ingen', '', 401], ['trasig kaka', '__Host-scout=x', 401], ['bolaget', kakor.operator, 401], ['spelaren', kakor.player, 401],
    ['samma nyckel på Scouts kaka', kakor.operator.replace('__Host-bolag', '__Host-scout'), 401],
    ['två kakor', `${kakor.admin}; ${kakor.admin}`, 401], ['utvecklaren', kakor.developer, 403],
    ['chefen', kakor.chief, 200], ['administratören', kakor.admin, 200],
  ] as const) {
    const fore = kort;
    assert.equal((await hamta(las, kaka)).status, status, `läsning, ${vem}`);
    assert.equal((await skicka(skriv, kaka)).status, status, `skrivning, ${vem}`);
    assert.equal(kort - fore, status === 200 ? 2 : 0, vem);
  }
  for (const [yta, egen] of [['operator', kakor.operator], ['player', kakor.player]] as const) {
    const rutt = skyddad(app, { slag: 'las', yta }, gor);
    for (const kaka of Object.values(kakor)) assert.equal((await hamta(rutt, kaka)).status, kaka === egen ? 200 : 401, yta);
    // Alla kakor på en gång: rutten väljer ytan, inte kakan.
    assert.equal((await hamta(rutt, `${kakor.admin}; ${kakor.operator}; ${kakor.player}`)).status, 200);
  }
  klocka.stega(8 * 24 * 60 * 60 * 1000);
  assert.deepEqual(await nej(await hamta(las, kakor.admin)), [401, 'ej_inloggad']);
});

test('en påhittad värd eller ett främmande ursprung når aldrig en skrivning, inte ens med en giltig session', async (t) => {
  const { app, loggaIn, namn } = await varld(t);
  const kaka = await loggaIn(CHEF);
  const fore = await namn();
  let kort = 0;
  const rutt = skyddad(app, SKRIV, async (a) => {
    kort += 1;
    await bytNamn(a, 'Ändrat');
    return OK;
  });
  const prova = (huvuden: Record<string, string>) =>
    rutt(new Request(`${URSPRUNG}/api/prov`, { method: 'POST', headers: { cookie: kaka, ...huvuden } }), params);
  for (const huvuden of [
    { origin: 'https://annan.exempel.invalid' }, { ...EGNA, 'sec-fetch-site': 'cross-site' }, { ...EGNA, 'sec-fetch-site': 'same-site' },
    { ...EGNA, host: 'annan.exempel.invalid' }, { ...EGNA, 'x-forwarded-host': 'annan.exempel.invalid' }, { 'sec-fetch-site': 'same-origin' }, {},
  ] as Record<string, string>[]) {
    assert.deepEqual(await nej(await prova(huvuden)), [403, 'nekad'], JSON.stringify(huvuden));
  }
  const annan = await rutt(new Request('https://annan.exempel.invalid/api/prov', { method: 'POST', headers: { ...EGNA, cookie: kaka } }), params);
  assert.equal(annan.status, 403);
  assert.deepEqual([kort, await namn()], [0, fore]);
  // En äldre telefon skickar origin men inte sec-fetch-site.
  assert.equal((await prova({ origin: URSPRUNG })).status, 200);
  assert.deepEqual([kort, await namn()], [1, 'Ändrat']);
});

test('varje rätt som en rutt kan kräva släpper in just den vy som har den', async (t) => {
  const { app, loggaIn, nyttKonto } = await varld(t);
  const konton = { admin: await loggaIn(CHEF), chief: await loggaIn(await nyttKonto('chief')), developer: await loggaIn(await nyttKonto('developer')) };
  for (const ratt of RATTER) {
    for (const vy of ['chef', 'utvecklare'] as const) {
      const rutt = skyddad(app, { slag: 'las', yta: 'scout', vy, ratt }, async ({ aktor }) => svar(200, { vy: aktor.vy }));
      for (const [roll, kaka] of Object.entries(konton)) {
        assert.equal((await hamta(rutt, kaka)).status, scoutHarRatt(roll, vy, ratt) ? 200 : 403, `${roll} ${vy} ${ratt}`);
      }
    }
  }
  // valfri är kontots första vy. En rutt utan rätt i kravet släpper inte in någon.
  const valfri = skyddad(app, { slag: 'las', yta: 'scout', vy: 'valfri', ratt: 'bolag.lasa' }, async ({ aktor }) => svar(200, aktor.vy));
  const vyer = await Promise.all([konton.admin, konton.developer].map(async (kaka) => (await hamta(valfri, kaka)).json()));
  assert.deepEqual(vyer, ['chef', 'utvecklare']);
  const utan = skyddad(app, { slag: 'las', yta: 'scout', vy: 'chef' } as unknown as Krav<'scout', undefined>, async () => OK);
  assert.equal((await hamta(utan, konton.admin)).status, 403);
});

test('rätten hör till vyn: samma konto nekas i den ena och släpps in i den andra', async (t) => {
  const { app, loggaIn } = await varld(t);
  const kaka = await loggaIn(CHEF);
  let kort = 0;
  const rutt = (vy: Vy, ratt: Ratt) => skyddad(app, { slag: 'skriv', yta: 'scout', vy, ratt }, async ({ tx, aktor }) => {
    await lasOmAktor(tx, aktor);
    kravScoutratt(tx, aktor, ratt);
    kort += 1;
    return OK;
  });
  assert.deepEqual(await nej(await skicka(rutt('chef', 'spel.publicera'), kaka)), [403, 'nekad']);
  assert.deepEqual(await nej(await skicka(rutt('utvecklare', 'konto.roll'), kaka)), [403, 'nekad']);
  assert.equal(kort, 0);
  assert.equal((await skicka(rutt('utvecklare', 'spel.publicera'), kaka)).status, 200);
  assert.equal(kort, 1);
});

// Provet över alla rätter räknar sitt facit med scoutHarRatt. Här står svaren utskrivna.
test('bara en administratör kommer in i en rutt som köper', async (t) => {
  const { app, loggaIn, nyttKonto } = await varld(t);
  const kakor = { admin: await loggaIn(CHEF), chief: await loggaIn(await nyttKonto('chief')), developer: await loggaIn(await nyttKonto('developer')) };
  const kort: string[] = [];
  const rutt = (ratt: Ratt) => skyddad(app, { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt }, async ({ tx, aktor }) => {
    kort.push(`${aktor.roll} ${ratt}`);
    await lasOmAktor(tx, aktor);
    return OK;
  });
  const kop = rutt('jobb.kopa');
  for (const roll of ['developer', 'chief'] as const) assert.deepEqual(await nej(await skicka(kop, kakor[roll])), [403, 'nekad'], roll);
  assert.deepEqual(kort, []);
  assert.equal((await skicka(kop, kakor.admin)).status, 200);
  assert.equal((await skicka(rutt('innehall.skriva'), kakor.developer)).status, 200);
  assert.deepEqual(kort, ['admin jobb.kopa', 'developer innehall.skriva']);
});

test('en öppen rutt har ingen aktör och ingen transaktion, och tar bara sin egen metod', async (t) => {
  const { app, loggaIn, admin } = await varld(t);
  const kaka = await loggaIn(CHEF);
  const sett: string[][] = [];
  const rutt = oppen(app, { slag: 'skriv', sok: ['sida'], indata: (ra) => ra as { n: number } }, async (a) => {
    sett.push(Object.keys(a).sort());
    assert.equal(a.begaran.headers.get('cookie'), kaka);
    return svar(200, { n: a.indata.n, nu: a.nu });
  });
  const ut = await skicka(rutt, kaka, { kropp: '{"n":1}' });
  assert.deepEqual([ut.status, await ut.json()], [200, { n: 1, nu: NU.toISOString() }]);
  assert.deepEqual(sett, [['begaran', 'delar', 'indata', 'nu', 'sok']]);
  assert.deepEqual(await nej(await hamta(rutt, kaka)), [405, 'fel_metod']);
  assert.deepEqual(await nej(await skicka(rutt, kaka, { kropp: '{"n":1}', huvuden: { origin: 'https://annan.exempel.invalid' } })), [403, 'nekad']);
  // Sessionen läses aldrig: rutten svarar likadant när den är borta.
  await admin.query('DELETE FROM identity.sessions');
  assert.equal((await skicka(rutt, kaka, { kropp: '{"n":2}' })).status, 200);
});

test('okända metoder och otydliga vägar nekas också med en giltig session', async (t) => {
  const { app, loggaIn } = await varld(t);
  const kaka = await loggaIn(CHEF);
  let kort = 0;
  const gor = async ({ tx, aktor }: Chefsanrop) => {
    kort += 1;
    await lasOmAktor(tx, aktor);
    return OK;
  };
  const las = skyddad(app, LAS, gor);
  const skriv = skyddad(app, SKRIV, gor);
  const prova = async (rutt: Rutt, method: string, vag = '/api/prov') =>
    (await rutt(new Request(URSPRUNG + vag, { method, headers: { ...EGNA, cookie: kaka } }), params)).status;
  for (const metod of ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'PROPFIND', 'patch']) assert.equal(await prova(las, metod), 405, metod);
  for (const metod of ['GET', 'HEAD', 'OPTIONS', 'PROPFIND', 'patch']) assert.equal(await prova(skriv, metod), 405, metod);
  for (const [vag, status] of [['/api/%70rov', 404], ['/api//prov', 404], ['/api/prov#x', 404], ['/api/prov?x=1', 400], ['//api/prov', 404]] as const) {
    assert.equal(await prova(las, 'GET', vag), status, vag);
    assert.equal(await prova(skriv, 'POST', vag), status, vag);
  }
  assert.equal(kort, 0);
  for (const metod of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.equal(await prova(skriv, metod), 200, metod);
  assert.equal(kort, 4);
});

test('kravet på en rutt är låst när den är skapad', async (t) => {
  const { app, loggaIn, nyttKonto } = await varld(t);
  const kaka = await loggaIn(await nyttKonto('developer'));
  const sok = ['sida'];
  const krav: { slag: 'las'; yta: 'scout'; vy: Vy; ratt: Ratt; sok: string[] } = { ...LAS, sok };
  const rutt = skyddad(app, krav, async () => OK);
  Object.assign(krav, { vy: 'utvecklare', ratt: 'bolag.lasa' });
  sok.push('mer');
  assert.equal((await hamta(rutt, kaka)).status, 403);
  assert.deepEqual(await nej(await hamta(rutt, kaka, {}, '/api/prov?mer=1')), [400, 'felformad']);
  // En läsande rutt läser aldrig en kropp och räknar aldrig ett försök. Ett sådant krav är ett fel i koden.
  for (const mer of [{ indata: () => 1 }, { tak: 'inbjudan' }]) {
    assert.throws(() => skyddad(app, { ...LAS, ...mer } as unknown as Krav<'scout', number>, async () => OK), /läsande rutt/);
  }
});

test('bara en öppen läsande rutt får svara på varje värd', async (t) => {
  const { app, loggaIn } = await varld(t);
  const kaka = await loggaIn(CHEF);
  const annan = (rutt: Rutt, metod = 'GET'): Promise<Response> =>
    rutt(new Request('http://127.0.0.1:3000/api/prov', { method: metod, headers: { cookie: kaka } }), { params: Promise.resolve({}) });
  const vanlig = oppen(app, { slag: 'las' }, async () => OK);
  const overallt = oppen(app, { slag: 'las', varjeVard: true }, async () => OK);
  assert.deepEqual(await nej(await annan(vanlig)), [403, 'nekad']);
  assert.equal((await annan(overallt)).status, 200);
  assert.deepEqual(await nej(await annan(overallt, 'POST')), [405, 'fel_metod']);
  // Valet går aldrig att ge en skrivning eller en rutt med aktör. Ett sådant krav är ett fel i koden.
  type Oppet = Parameters<typeof oppen>[1];
  for (const fel of [{ slag: 'skriv', varjeVard: true }, { slag: 'las', varjeVard: false }, { slag: 'las', varjeVard: 'ja' }]) {
    assert.throws(() => oppen(app, fel as unknown as Oppet, async () => OK), /varje värd/, JSON.stringify(fel));
  }
  assert.throws(() => skyddad(app, { ...LAS, varjeVard: true } as unknown as Krav<'scout', undefined>, async () => OK), /varje värd/);
});

// Kroppen --------------------------------------------------------------------------------------------------------

test('kroppen är ett JSON-objekt i strikt UTF-8 under taket, och den läses först när aktören är prövad', async (t) => {
  const { app, loggaIn } = await varld(t);
  const kaka = await loggaIn(CHEF);
  let kort = 0;
  const gor = async ({ tx, aktor }: Pick<Chefsanrop, 'tx' | 'aktor'>) => {
    kort += 1;
    await lasOmAktor(tx, aktor);
    return OK;
  };
  const rutt = skyddad(app, { ...SKRIV, indata: (ra) => ra as object }, gor);
  for (const [vad, kropp, status, kod] of [
    ['null', 'null', 400, 'felformad'], ['lista', '[]', 400, 'felformad'], ['sant', 'true', 400, 'felformad'], ['text', '"x"', 400, 'felformad'],
    ['trasig', '{trasig}', 400, 'felformad'], ['tom', '', 400, 'felformad'],
    ['trasig UTF-8', new Uint8Array([0x7b, 0x22, 0xc3, 0x28, 0x22, 0x3a, 0x31, 0x7d]), 400, 'felformad'],
    ['för stor', JSON.stringify({ text: 'x'.repeat(65_536) }), 413, 'for_stor'],
  ] as const) {
    assert.deepEqual(await nej(await skicka(rutt, kaka, { kropp })), [status, kod], vad);
  }
  for (const typ of ['text/plain', 'application/x-www-form-urlencoded', 'application/json, text/plain', 'application/jsonx', 'application/json; charset=latin1']) {
    assert.deepEqual(await nej(await skicka(rutt, kaka, { kropp: '{}', huvuden: { 'content-type': typ } })), [415, 'fel_typ'], typ);
  }
  // Taket räknas i byte och gäller också en ström som inte säger hur lång den är, eller som ljuger.
  const strom = (antal: number) => new ReadableStream<Uint8Array>({
    pull(styr) {
      if (antal <= 0) styr.close();
      else styr.enqueue(new Uint8Array(1024).fill(0x20));
      antal -= 1;
    },
  });
  assert.deepEqual(await nej(await skicka(rutt, kaka, { kropp: strom(1_000_000) })), [413, 'for_stor']);
  assert.deepEqual(await nej(await skicka(rutt, kaka, { kropp: strom(70), huvuden: { 'content-length': '5' } })), [413, 'for_stor']);
  assert.deepEqual(await nej(await skicka(rutt, kaka, { kropp: '{}', huvuden: { 'content-length': '5x' } })), [400, 'felformad']);
  assert.equal(kort, 0);
  const tio = '{"a":"åå"}';
  const litet = skyddad(app, { ...SKRIV, storst: 12, indata: (ra) => ra as object }, gor);
  assert.equal((await skicka(litet, kaka, { kropp: tio })).status, 200);
  assert.equal((await skicka(litet, kaka, { kropp: `${tio} ` })).status, 413);
  assert.equal((await skicka(rutt, kaka, { kropp: '{}', huvuden: { 'content-type': 'application/json;charset=UTF-8' } })).status, 200);

  // En rutt utan indata tar ingen kropp. En tom ström är ingen kropp: så ser varje POST ut hos servern.
  const utan = skyddad(app, SKRIV, gor);
  assert.deepEqual(await nej(await skicka(utan, kaka, { kropp: '{}' })), [400, 'felformad']);
  assert.deepEqual(await nej(await skicka(utan, kaka, { kropp: strom(3) })), [400, 'felformad']);
  assert.equal((await skicka(utan, kaka, { kropp: strom(0) })).status, 200);

  const olast = new Request(`${URSPRUNG}/api/prov`, { method: 'POST', headers: { ...EGNA, ...JSONTYP }, body: '[]' });
  assert.deepEqual(await nej(await rutt(olast, params)), [401, 'ej_inloggad']);
  assert.equal(olast.bodyUsed, false);
});

test('en kropp kan aldrig säga vem som gör något', async (t) => {
  const { app, loggaIn, nyttKonto } = await varld(t);
  const kaka = await loggaIn(await nyttKonto('chief'));
  const form = (ra: unknown): { n: number } | null => {
    const { n, ...rest } = ra as Record<string, unknown>;
    return typeof n === 'number' && Object.keys(rest).length === 0 ? { n } : null;
  };
  const sett: unknown[] = [];
  const gor = async ({ tx, aktor, indata }: Chefsanrop<object>) => {
    await lasOmAktor(tx, aktor);
    sett.push([aktor.roll, aktor.vy, indata]);
    return OK;
  };
  const strikt = skyddad(app, { ...SKRIV, indata: form }, gor);
  const slapp = skyddad(app, { ...SKRIV, indata: (ra) => ra as object }, gor);
  for (const falt of ['aktor', 'session', '__proto__']) {
    const kropp = `{"n":1,"${falt}":{"roll":"admin"}}`;
    for (const rutt of [strikt, slapp]) assert.deepEqual(await nej(await skicka(rutt, kaka, { kropp })), [400, 'felformad'], falt);
  }
  // roll är ett vanligt fält när någon bjuds in. Rutten avgör om det hör hit, och aktörens roll är alltid databasens.
  for (const kropp of ['{"n":1,"roll":"admin"}', '{"n":1,"okant":1}', '{"n":"1"}', '{}']) {
    assert.deepEqual(await nej(await skicka(strikt, kaka, { kropp })), [422, 'ogiltigt'], kropp);
  }
  assert.deepEqual(sett, []);
  assert.equal((await skicka(slapp, kaka, { kropp: '{"n":1,"roll":"admin"}' })).status, 200);
  assert.equal((await skicka(strikt, kaka, { kropp: '{"n":1}' })).status, 200);
  assert.deepEqual(sett, [['chief', 'chef', { n: 1, roll: 'admin' }], ['chief', 'chef', { n: 1 }]]);
});

// Transaktionen --------------------------------------------------------------------------------------------------

test('ett nej ur domänen gäller fast rutten har rätten, och rullar tillbaka det som redan är skrivet', async (t) => {
  const { app, loggaIn, namn } = await varld(t);
  const kaka = await loggaIn(CHEF);
  const fore = await namn();
  const kastar = skyddad(app, SKRIV, async (a) => {
    await bytNamn(a, 'Kastat');
    throw new KontoFel('nekad');
  });
  const svarar = skyddad(app, SKRIV, async (a) => {
    await bytNamn(a, 'Svarat');
    return svar(409, { kod: 'eget', plats: 'scenen' });
  });
  assert.deepEqual(await nej(await skicka(kastar, kaka)), [403, 'nekad']);
  // Ett returnerat nej skickas som det är. Det är till för sidor som behöver veta mer än en kod.
  const ut = await skicka(svarar, kaka);
  assert.deepEqual([ut.status, await ut.json()], [409, { kod: 'eget', plats: 'scenen' }]);
  assert.equal(await namn(), fore);
});

test('en rutt som inte svarar har inte lyckats, och varje anrop prövar sessionen igen', async (t) => {
  const { app, loggaIn, namn, admin } = await varld(t);
  const kaka = await loggaIn(CHEF);
  const fore = await namn();
  for (const inget of [undefined, { status: 200 }, new Response('x')]) {
    const gor = async (a: Chefsanrop) => {
      if (a.tx.lage === 'skriv') await bytNamn(a, 'Utan svar');
      return inget as unknown as Svar;
    };
    assert.deepEqual(await nej(await hamta(skyddad(app, LAS, gor), kaka)), [503, 'lagring']);
    assert.deepEqual(await nej(await skicka(skyddad(app, SKRIV, gor), kaka)), [503, 'lagring']);
  }
  assert.equal(await namn(), fore);
  const las = skyddad(app, LAS, async () => OK);
  assert.equal((await hamta(las, kaka)).status, 200);
  await admin.query('DELETE FROM identity.sessions');
  assert.deepEqual(await nej(await hamta(las, kaka)), [401, 'ej_inloggad']);
});

test('ett nej ur databasen får en säker kod, och aktören går inte att ändra', async (t) => {
  const { app, loggaIn, rader } = await varld(t);
  const kaka = await loggaIn(CHEF);
  const rutt = (sql: string) => skyddad(app, SKRIV, async ({ tx, aktor }) => {
    await lasOmAktor(tx, aktor);
    // Felet fälls också när det fångas.
    await tx.query(sql).catch(() => {});
    return OK;
  });
  for (const [sql, status, kod] of [
    ["UPDATE identity.accounts SET display_name = ''", 422, 'ogiltig_data'],
    ["SELECT 'privat'::uuid", 422, 'ogiltig_data'],
    ["INSERT INTO identity.account_logins (name_key, account_id, kind) SELECT name_key, account_id, kind FROM identity.account_logins", 409, 'konflikt'],
    ["DO $$ BEGIN RAISE EXCEPTION 'privat' USING ERRCODE = '55P03'; END $$", 423, 'upptaget'],
  ] as const) {
    const ut = await skicka(rutt(sql), kaka);
    const text = await ut.text();
    assert.deepEqual([ut.status, (JSON.parse(text) as { kod: string }).kod], [status, kod], sql);
    assert.doesNotMatch(text, /privat|identity|account/);
  }
  assert.deepEqual(rader, []);
  const las = skyddad(app, LAS, async ({ aktor }) => {
    assert.throws(() => Object.assign(aktor, { roll: 'developer', vy: 'utvecklare' }), TypeError);
    return svar(200, [aktor.roll, aktor.vy]);
  });
  assert.deepEqual(await (await hamta(las, kaka)).json(), ['admin', 'chef']);
});

test('ett annat pakets säkra fel går ut med sin kod och status och inget annat', async (t) => {
  const { app, loggaIn, rader } = await varld(t);
  const kaka = await loggaIn(CHEF);
  const fel = Object.assign(new SakertFel('paketet_for_stort', 413), { detalj: { storlek: 30_812, vag: 'privat' } });
  fel.message = 'privat text';
  const ut = await hamta(skyddad(app, LAS, () => Promise.reject(fel)), kaka);
  const { begaran, ...kropp } = (await ut.json()) as Record<string, unknown>;
  assert.deepEqual([ut.status, kropp, typeof begaran, rader], [413, { kod: 'paketet_for_stort' }, 'string', []]);
});

test('bara våra egna fel loggas, en rad var, och raden har aldrig kroppen, kakan eller namnet', async (t) => {
  const { app, loggaIn, rader } = await varld(t);
  const kaka = await loggaIn(CHEF);
  const kasta = (fel: unknown) => skyddad(app, { ...SKRIV, indata: (ra) => ra as object }, () => Promise.reject(fel));
  for (const [fel, status, namn] of [
    [new KontoFel('lagring'), 503, 'KontoFel'], [new SakertFel('eget', 500), 500, 'SakertFel'], [new TypeError('fel i koden'), 503, 'TypeError'],
  ] as const) {
    rader.length = 0;
    const ut = await skicka(kasta(fel), kaka, { kropp: '{"hemligt":"kroppens-text"}' });
    const { begaran } = (await ut.json()) as { begaran: string };
    assert.deepEqual([ut.status, rader.length], [status, 1]);
    const rad = JSON.parse(rader[0]!) as Record<string, unknown>;
    assert.deepEqual([rad.namn, rad.begaran, rad.metod, rad.vag], [namn, begaran, 'POST', '/api/prov']);
    for (const privat of ['kroppens-text', kaka.split('=')[1]!, 'Scout administratör', CHEF]) assert.equal(rader[0]!.includes(privat), false, privat);
  }
  rader.length = 0;
  for (const kod of ['felformad', 'nekad', 'saknas', 'upptaget', 'ogiltigt', 'for_manga'] as const) {
    assert.ok((await skicka(kasta(new KontoFel(kod)), kaka, { kropp: '{}' })).status < 500);
  }
  assert.deepEqual(rader, []);
  // Ett returnerat serverfel syns också.
  assert.equal((await hamta(skyddad(app, LAS, async () => svar(503, { kod: 'eget' })), kaka)).status, 503);
  assert.equal(rader.length, 1);
});

test('en läsande rutt kan inte skriva', async (t) => {
  const { app, loggaIn, namn } = await varld(t);
  const kaka = await loggaIn(CHEF);
  const fore = await namn();
  const rutt = skyddad(app, LAS, async (a) => {
    assert.equal(a.tx.lage, 'las');
    await skrivNamn(a, 'Skrivet i en läsning');
    return OK;
  });
  assert.deepEqual(await nej(await hamta(rutt, kaka)), [503, 'otillganglig']);
  assert.equal(await namn(), fore);
});

test('en skrivande rutt som aldrig läser om aktören rullas tillbaka och ger 503', async (t) => {
  const { app, loggaIn, namn, rader } = await varld(t);
  const kaka = await loggaIn(CHEF);
  const annan = await loggaIn(CHEF);
  const fore = await namn();
  let andra: ScoutAktor | undefined;
  await hamta(skyddad(app, LAS, async ({ aktor }) => {
    andra = aktor;
    return OK;
  }), annan);
  let skickat = 0;
  const efter = async () => {
    skickat += 1;
    return OK;
  };
  for (const [vad, gor] of [
    ['glömd', async (a: Chefsanrop) => void (await skrivNamn(a, 'Glömt'))],
    // Omläsningen av en annan aktör, också för samma konto, räknas inte.
    ['fel aktör', async (a: Chefsanrop) => {
      await lasOmAktor(a.tx, andra!);
      await skrivNamn(a, 'Fel aktör');
    }],
  ] as const) {
    for (const resultat of [OK, efter]) {
      rader.length = 0;
      const ut = await skicka(skyddad(app, SKRIV, async (a) => {
        await gor(a);
        return resultat;
      }), kaka);
      assert.deepEqual(await nej(ut), [503, 'lagring'], vad);
      assert.equal(rader.length, 1, 'felet syns i loggen');
    }
  }
  assert.deepEqual([await namn(), skickat], [fore, 0]);
  assert.equal((await skicka(skyddad(app, SKRIV, async (a) => {
    await bytNamn(a, 'Omläst');
    return OK;
  }), kaka)).status, 200);
  assert.equal(await namn(), 'Omläst');
});

test('en session som återkallas medan kroppen är på väg stoppar skrivningen', async (t) => {
  const { app, loggaIn, admin, namn } = await varld(t);
  const kaka = await loggaIn(CHEF);
  const fore = await namn();
  let kort = 0;
  const rutt = skyddad(app, { ...SKRIV, indata: (ra) => ra as object }, async (a) => {
    await bytNamn(a, 'För sent');
    kort += 1;
    return OK;
  });
  // Strömmen läses först när aktören är prövad. Då tas sessionen bort, och sedan kommer resten av kroppen.
  const kropp = new ReadableStream<Uint8Array>({
    async pull(styr) {
      await admin.query('DELETE FROM identity.sessions');
      styr.enqueue(new TextEncoder().encode('{}'));
      styr.close();
    },
  }, { highWaterMark: 0 });
  assert.deepEqual(await nej(await skicka(rutt, kaka, { kropp })), [401, 'ej_inloggad']);
  assert.deepEqual([kort, await namn()], [0, fore]);
});

test('kontot och sessionen prövas igen inne i transaktionen, var för sig', async (t) => {
  const { app, loggaIn, admin, fore, namn } = await varld(t);
  const ursprungligt = await namn();
  let kort = 0;
  const rutt = skyddad(app, SKRIV, async (a) => {
    await bytNamn(a, 'För sent');
    kort += 1;
    return OK;
  });
  const konto = (andring: string) => () => admin.query(`UPDATE identity.accounts SET ${andring} WHERE id = $1`, [CHEF]);
  for (const [vad, andra, aterstall] of [
    ['sessionen', () => admin.query('DELETE FROM identity.sessions'), null],
    ['rollen', konto("role = 'developer'"), konto("role = 'admin'")],
    ['spärren', konto("status = 'blocked'"), konto("status = 'active'")],
    ['lösenordet', () => admin.query(
      'UPDATE identity.accounts SET (password_salt, password_hash) = ($2, $3) WHERE id = $1', [CHEF, 'ef'.repeat(16), 'ef'.repeat(64)]), null],
    ['kontot bakom sessionen', async () => admin.query(
      'UPDATE identity.sessions SET account_id = $1', [ID.konton.aAdmin]), () => admin.query('DELETE FROM identity.sessions')],
  ] as const) {
    const kaka = await loggaIn(CHEF);
    fore(andra);
    assert.deepEqual(await nej(await skicka(rutt, kaka)), [401, 'ej_inloggad'], vad);
    await aterstall?.();
  }
  assert.deepEqual([kort, await namn()], [0, ursprungligt]);
  assert.equal((await skicka(rutt, await loggaIn(CHEF))).status, 200);
  assert.deepEqual([kort, await namn()], [1, 'För sent']);
});

test('det som ska ske efter commit körs bara när allt är sparat, och ett försök utan resultat räknas inte', async (t) => {
  const { app, loggaIn, namn, forsok, klocka } = await varld(t);
  const kaka = await loggaIn(CHEF);
  const fore = await namn();
  const handelser: string[] = [];
  const rutt = (gor: (a: Chefsanrop) => Promise<void>, status = 200) => skyddad(app, { ...SKRIV, tak: 'inbjudan' }, async (a) => {
    // Försöket är räknat innan arbetet börjar.
    handelser.push('gor');
    await gor(a);
    if (status !== 200) return svar(status, { kod: 'eget' });
    return async () => {
      // Kommer den här raden fram är transaktionen sparad: admin läser på en egen anslutning.
      handelser.push(`efter ${await namn()}`);
      return svar(200, { skickat: true });
    };
  });
  const misslyckade: readonly (readonly [string, Rutt, number])[] = [
    ['ett kast', rutt(async (a) => {
      await bytNamn(a, 'Kastat');
      throw new KontoFel('upptaget');
    }), 409],
    ['ett returnerat nej', rutt((a) => bytNamn(a, 'Nekat'), 422), 422],
    ['ingen omläsning', rutt(async (a) => void (await skrivNamn(a, 'Glömt'))), 503],
    ['ett fel vid commit', rutt(async (a) => {
      await bytNamn(a, 'Vid commit');
      // Kopplingen mellan konto och spelare prövas först vid commit.
      await a.tx.query("INSERT INTO identity.accounts (role, display_name) VALUES ('player', 'Utan spelare')");
    }), 422],
  ];
  for (const [vad, fall, status] of misslyckade) {
    handelser.length = 0;
    assert.equal((await skicka(fall, kaka)).status, status, vad);
    assert.deepEqual([handelser, await namn(), await forsok()], [['gor'], fore, [0]], vad);
  }
  handelser.length = 0;
  const lyckas = rutt((a) => bytNamn(a, 'Sparat'));
  const ut = await skicka(lyckas, kaka);
  assert.deepEqual([ut.status, await ut.json(), handelser, await forsok()], [200, { skickat: true }, ['gor', 'efter Sparat'], [1]]);
  // Fem per timme. Det sjätte når aldrig rutten, också när funktionen efter commit har fallit.
  const faller = skyddad(app, { ...SKRIV, tak: 'inbjudan' }, async (a) => {
    await bytNamn(a, 'Sparat ändå');
    return () => Promise.reject(new Error('mejlet gick inte'));
  });
  assert.equal((await skicka(faller, kaka)).status, 503);
  assert.deepEqual([await namn(), await forsok()], ['Sparat ändå', [2]]);
  for (let nr = 3; nr <= 5; nr += 1) assert.equal((await skicka(lyckas, kaka)).status, 200);
  handelser.length = 0;
  const for_manga = await skicka(lyckas, kaka);
  assert.equal(Number(for_manga.headers.get('retry-after')), 3600);
  assert.deepEqual([await nej(for_manga), handelser], [[429, 'for_manga'], []]);
  klocka.stega(60 * 60 * 1000);
  assert.equal((await skicka(lyckas, kaka)).status, 200);
});

// Sidorna --------------------------------------------------------------------------------------------------------

test('en sida släpper bara in vyn och rätten som den kräver, och säger vad som ska hända annars', async (t) => {
  const { app, loggaIn, nyttKonto, admin, rader } = await varld(t);
  const sida = (cookie: string, vag = '/chef', huvuden: Record<string, string> = {}) => ({ huvuden: new Headers({ cookie, ...huvuden }), vag });
  const CHEFENS = { yta: 'scout', vy: 'chef', ratt: 'konto.lasa' } as const;
  const kakor = { admin: await loggaIn(CHEF), chief: await loggaIn(await nyttKonto('chief')), developer: await loggaIn(await nyttKonto('developer')) };
  let last = 0;
  const las = async () => (last += 1);
  for (const roll of ['admin', 'chief'] as const) {
    const ut = await provaSida(app, CHEFENS, sida(kakor[roll]), las);
    assert.ok('aktor' in ut);
    assert.deepEqual([ut.aktor.roll, ut.aktor.vy, ut.data], [roll, 'chef', last]);
  }
  assert.equal(last, 2);
  const nekade: readonly (readonly [string, Promise<unknown>, string])[] = [
    ['utvecklaren i vyn Chef', provaSida(app, CHEFENS, sida(kakor.developer), las), 'nekad'],
    ['ett konto utan rätten', provaSida(app, { ...CHEFENS, ratt: 'spel.publicera' }, sida(kakor.admin), las), 'nekad'],
    ['utan rätt i kravet', provaSida(app, { yta: 'scout', vy: 'chef' } as never, sida(kakor.admin), las), 'nekad'],
    ['okänd sida', provaSida(app, CHEFENS, sida(kakor.admin, '/okand'), las), 'nekad'],
    ['okänd sökfråga', provaSida(app, CHEFENS, sida(kakor.admin, '/chef?x=1'), las), 'nekad'],
    ['fel värd', provaSida(app, CHEFENS, sida(kakor.admin, '/chef', { host: 'annan.exempel.invalid' }), las), 'nekad'],
    ['ram från en annan sajt', provaSida(app, CHEFENS, sida(kakor.admin, '/chef', { 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'iframe' }), las), 'nekad'],
    ['utan kaka', provaSida(app, CHEFENS, sida(''), las), 'logga_in'],
    ['fel ytas kaka', provaSida(app, { yta: 'operator' }, sida(kakor.admin), las), 'logga_in'],
  ];
  for (const [vad, utfall, vantat] of nekade) assert.deepEqual(await utfall, { nej: vantat }, vad);
  assert.deepEqual([last, rader], [2, []]);

  const utanLas = await provaSida(app, { yta: 'operator' }, sida(await loggaIn(ID.konton.aAdmin, 'operator'), '/spelbolag/norr?vy=1'));
  assert.deepEqual('aktor' in utanLas && [utanLas.aktor.slag, utanLas.data], ['operator', undefined]);
  // Ett nej ur sidans egen läsning är ett nej. Ett fel är aldrig utloggad.
  const kasta = (fel: unknown) => provaSida(app, CHEFENS, sida(kakor.admin), () => Promise.reject(fel));
  assert.deepEqual(await kasta(new KontoFel('saknas')), { nej: 'nekad' });
  assert.deepEqual(rader, []);
  assert.deepEqual(await kasta(new Error('fel i koden')), { nej: 'fel' });
  assert.deepEqual(await provaSida(app, CHEFENS, sida(kakor.admin), (tx) => tx.query('SELECT 1 FROM identity.finns_inte')), { nej: 'fel' });
  assert.deepEqual(await provaSida(app, CHEFENS, sida(kakor.admin), (tx) => tx.query("SELECT 'x'::uuid")), { nej: 'fel' });
  assert.equal(rader.length, 3);
  await admin.query('DELETE FROM identity.sessions');
  assert.deepEqual(await provaSida(app, CHEFENS, sida(kakor.admin), las), { nej: 'logga_in' });
});

test('sidans data och prövningen kommer ur samma ögonblicksbild, och aktören räknas som läst där', async (t) => {
  const { app, loggaIn, admin, namn } = await varld(t, async (prov) => {
    const db = await nyProvdatabas(prov);
    return { admin: db.admin, som: (roll) => db.som(roll) };
  });
  const huvuden = new Headers({ cookie: await loggaIn(CHEF) });
  const fore = await namn();
  const ut = await provaSida(app, { yta: 'scout', vy: 'chef', ratt: 'konto.lasa' }, { huvuden, vag: '/chef' }, async (tx, aktor) => {
    // Någon annan sparar nytt namn och återkallar rollen medan sidan läser.
    await admin.query("UPDATE identity.accounts SET display_name = 'Under tiden', role = 'developer' WHERE id = $1", [CHEF]);
    kravScoutratt(tx, aktor, 'konto.lasa');
    const { rows } = await tx.query('SELECT display_name, role FROM identity.accounts WHERE id = $1', [CHEF]);
    return rows[0];
  });
  assert.ok('data' in ut);
  assert.deepEqual([ut.aktor.namn, ut.data], [fore, { display_name: fore, role: 'admin' }]);
  assert.equal(await namn(), 'Under tiden');
  assert.deepEqual(await provaSida(app, { yta: 'scout', vy: 'chef', ratt: 'konto.lasa' }, { huvuden, vag: '/chef' }), { nej: 'logga_in' });
});
