// Starten: inställningen prövas direkt, databasen först vid det första anropet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SUMMOR, type Databaspool, type Rad, type Svar as Databassvar } from '@scout/grund-databas';
import { inre, skapaApp } from '../app.ts';
import { oppen, provaSida, skyddad } from '../skydd.ts';
import { svar } from '../svar.ts';
import type { App, Appval, Rutt } from '../typer.ts';

const URSPRUNG = 'https://prov.exempel.invalid';
const params = { params: Promise.resolve({}) };
const VAL: Appval = {
  ursprung: URSPRUNG,
  pool: () => Promise.reject(new Error('ingen databas')),
  mejl: null,
  lankvag: '/valj',
  sidor: [{ vag: '/valj', sok: ['t'] }, { vag: '/chef', sok: [] }],
  klientadress: () => null,
  logg: () => {},
};

/** En databas som bara kan svara på frågan om schemat. versioner byts av provet, och varje version har filens riktiga summa. */
function provpool(versioner: () => readonly number[]) {
  const antal = { fragor: 0, stangda: 0 };
  const rader = (sql: string): Rad[] =>
    sql.includes('EXISTS') ? [{ finns: versioner().length > 0 }] : versioner().map((version) => ({ version, checksum: SUMMOR[version] ?? '' }));
  const pool: Databaspool = {
    async query<R extends Rad>(sql: string): Promise<Databassvar<R>> {
      antal.fragor += 1;
      return { rows: rader(sql) as R[], rowCount: 1, command: 'SELECT' };
    },
    connect: () => Promise.reject(new Error('ingen transaktion i det här provet')),
    async end() {
      antal.stangda += 1;
    },
  };
  return { pool, antal };
}

/** En läsande och en skrivande rutt, och en räknare som visar om någon av dem kom fram. */
function rutter(app: App): { las: Rutt; skriv: Rutt; kort: () => number } {
  let kort = 0;
  const gor = async () => {
    kort += 1;
    return svar(200, { ok: true });
  };
  const krav = { yta: 'scout', vy: 'chef', ratt: 'konto.lasa' } as const;
  return { las: skyddad(app, { ...krav, slag: 'las' }, gor), skriv: skyddad(app, { ...krav, slag: 'skriv' }, gor), kort: () => kort };
}
const anrop = (metod: string, huvuden: Record<string, string> = {}): Request =>
  new Request(`${URSPRUNG}/api/chef/konton`, { method: metod, headers: { origin: URSPRUNG, 'sec-fetch-site': 'same-origin', ...huvuden } });
const kod = async (ut: Response): Promise<unknown> => ((await ut.json()) as { kod?: unknown }).kod;

test('utan databas eller utan rätt schema är varje rutt stängd, och starten hämtar aldrig en pool till', async () => {
  let hamtad = 0;
  let versioner: readonly number[] = [];
  const { pool, antal } = provpool(() => versioner);
  const app = skapaApp({
    ...VAL,
    async pool() {
      hamtad += 1;
      if (hamtad === 1) throw new Error('databasen svarar inte');
      return pool;
    },
  });
  const { las, kort } = rutter(app);
  // Först svarar databasen inte. Sedan är den tom, och sedan har den fel version.
  assert.deepEqual([await kod(await las(anrop('GET'), params)), hamtad, antal.fragor], ['lagring', 1, 0]);
  assert.deepEqual([await kod(await las(anrop('GET'), params)), hamtad], ['saknar_schema', 2]);
  versioner = [2, 3];
  assert.deepEqual([await kod(await las(anrop('GET'), params)), hamtad], ['saknar_schema', 2]);
  assert.deepEqual([kort(), antal.stangda], [0, 0]);
  // När schemat är på plats går nästa anrop förbi starten: utan kaka blir svaret inte längre 503.
  versioner = [1, 2];
  assert.equal(await inre(app).pool(), pool);
  assert.equal((await las(anrop('POST'), params)).status, 405);
  assert.equal(hamtad, 2);
});

test('fel värd, ursprung eller next-action nekas innan databasen hämtas', async () => {
  let hamtad = 0;
  const app = skapaApp({ ...VAL, pool: () => Promise.reject(new Error(`hämtad ${(hamtad += 1)}`)) });
  const { las, kort } = rutter(app);
  for (const [namn, varde] of [
    ['origin', 'https://annan.exempel.invalid'], ['host', 'annan.exempel.invalid'], ['x-forwarded-host', 'annan.exempel.invalid'],
    ['sec-fetch-site', 'cross-site'], ['next-action', 'prov'],
  ] as const) {
    const ut = await las(anrop('GET', { [namn]: varde }), params);
    assert.deepEqual([ut.status, await kod(ut)], [403, 'nekad'], namn);
  }
  assert.deepEqual([hamtad, kort()], [0, 0]);
  assert.equal((await las(anrop('GET'), params)).status, 503);
  assert.equal(hamtad, 1);
});

test('utan inställd databas svarar en skrivning 503 och låtsas aldrig att den gick', async () => {
  const { skriv, kort } = rutter(skapaApp(VAL));
  const ut = await skriv(anrop('POST'), params);
  assert.deepEqual([ut.status, ut.headers.get('cache-control'), kort()], [503, 'private, no-store', 0]);
  const { kod: nej, begaran } = (await ut.json()) as Record<string, string>;
  assert.equal(nej, 'lagring');
  assert.match(begaran ?? '', /^[0-9a-f-]{36}$/);
});

test('ett främmande ursprung och fel metod får sitt nej före starten, i varje slags rutt', async () => {
  const app = skapaApp({ ...VAL, pool: () => assert.fail('ett nekat anrop får inte starta databasen') });
  const { las, skriv, kort } = rutter(app);
  const oppna = oppen(app, { slag: 'skriv' }, async () => assert.fail('ett nekat anrop får inte köra rutten'));
  for (const [rutt, ratt, fel] of [[las, 'GET', 'POST'], [skriv, 'POST', 'GET'], [oppna, 'POST', 'GET']] as const) {
    const frammande = await rutt(anrop(ratt, { origin: 'https://annan.exempel.invalid' }), params);
    assert.deepEqual([frammande.status, await kod(frammande)], [403, 'nekad']);
    const metod = await rutt(anrop(fel), params);
    assert.deepEqual([metod.status, await kod(metod), metod.headers.get('cache-control')], [405, 'fel_metod', 'private, no-store']);
  }
  assert.equal(kort(), 0);
});

test('två samtidiga anrop delar en pool, och efter ett fel börjar starten om', async () => {
  let hamtad = 0;
  let trasig = true;
  const { pool, antal } = provpool(() => [1]);
  const app = skapaApp({
    ...VAL,
    async pool() {
      hamtad += 1;
      await Promise.resolve();
      if (trasig) throw new Error('inte uppe än');
      return pool;
    },
  });
  assert.equal(hamtad, 0, 'starten är lat');
  const hamta = () => inre(app).pool();
  const forsta = await Promise.allSettled([hamta(), hamta(), hamta()]);
  assert.deepEqual([forsta.map(({ status }) => status), hamtad], [['rejected', 'rejected', 'rejected'], 1]);
  trasig = false;
  assert.deepEqual(await Promise.all([hamta(), hamta(), hamta()]), [pool, pool, pool]);
  const fragor = antal.fragor;
  assert.equal(await hamta(), pool);
  assert.deepEqual([hamtad, antal.fragor], [2, fragor], 'schemat prövas en gång');
});

test('en felaktig inställning stoppar starten', () => {
  const start = (andring: Partial<Appval>) => () => skapaApp({ ...VAL, ...andring });
  for (const ursprung of ['http://localhost:3000', 'http://localhost', 'https://prov.exempel.invalid:8443']) assert.doesNotThrow(start({ ursprung }), ursprung);
  for (const ursprung of [
    '', 'prov.exempel.invalid', 'http://prov.exempel.invalid', 'http://127.0.0.1:3000', 'http://localhost.exempel.invalid', `${URSPRUNG}/`,
    `${URSPRUNG}/chef`, 'https://PROV.exempel.invalid', 'https://prov.exempel.invalid:443', 'ftp://localhost', 'null',
  ]) {
    assert.throws(start({ ursprung }), /Ursprunget/, ursprung);
  }
  assert.doesNotThrow(start({ annanVard: true }));
  for (const annanVard of [false, 'ja', 1, null]) assert.throws(start({ annanVard } as unknown as Partial<Appval>), /annanVard/, String(annanVard));
  const lank = { vag: '/valj', sok: ['t'] };
  for (const vag of ['/a', '/a/[b]', '/[a]/[b]', '/a-b_c.d~e/[f]', '/', '/a/[spelId]']) assert.doesNotThrow(start({ sidor: [lank, { vag, sok: [] }] }), vag);
  for (const vag of ['', 'a', '/a/', '//a', '/a//b', '/a b', '/å', '/%61', '/a?b', '/a#b', '/[a', '/a]', '/x[a]', '/[a]x', '/[]', '/[...a]', '/[[a]]', '/[a]/[a]', '/..', '/a/./b']) {
    assert.throws(start({ sidor: [lank, { vag, sok: [] }] }), /trasig väg/, vag);
  }
  for (const [en, annan] of [['/a', '/a'], ['/a/[b]', '/a/[c]']] as const) {
    assert.throws(start({ sidor: [lank, { vag: en, sok: [] }, { vag: annan, sok: [] }] }), /två gånger/);
  }
  assert.throws(start({ sidor: [lank, { vag: '/a', sok: ['x', 'x'] }] }), /sökfrågor/);
  for (const [lankvag, sidor] of [
    ['/okand', [lank]], ['/valj', []], ['/valj', [{ vag: '/valj', sok: [] }]], ['/valj', [{ vag: '/valj', sok: ['t', 'mer'] }]],
    ['/valj', [{ vag: '/valj', sok: ['nyckel'] }]], ['/[valj]', [{ vag: '/[valj]', sok: ['t'] }]], ['/valj?t=1', [lank]],
  ] as const) {
    assert.throws(start({ lankvag, sidor }), /lankvag/, lankvag);
  }
});

test('appen visar bara sitt ursprung, och en hemgjord app duger inte', async () => {
  const sidor = [{ vag: '/valj', sok: ['t'] }];
  const app = skapaApp({ ...VAL, sidor });
  assert.deepEqual(app, { ursprung: URSPRUNG });
  for (const falsk of [{ ursprung: URSPRUNG }, { ...app }] as App[]) {
    assert.throws(() => inre(falsk), { kod: 'lagring' });
    assert.throws(() => skyddad(falsk, { slag: 'las', yta: 'player' }, async () => svar(200, {})), { kod: 'lagring' });
    await assert.rejects(provaSida(falsk, { yta: 'player' }, { huvuden: new Headers(), vag: '/valj' }), { kod: 'lagring' });
  }
  // Listan är låst när appen är startad.
  sidor.push({ vag: '/okand', sok: [] });
  sidor[0]!.sok.push('mer');
  assert.deepEqual(inre(app).sidor, [{ vag: '/valj', sok: ['t'] }]);
});

test('klockan och loggen kommer ur inställningen, och en trasig logg döljer inte svaret', async () => {
  const nar = new Date(5);
  const app = skapaApp({ ...VAL, klocka: () => nar, logg: () => { throw new Error('loggen är full'); } });
  assert.equal(inre(app).nu(), nar);
  assert.equal((await rutter(app).las(anrop('GET'), params)).status, 503);
  const fore = Date.now();
  const nu = inre(skapaApp(VAL)).nu().getTime();
  assert.ok(nu >= fore && nu <= Date.now());
});
