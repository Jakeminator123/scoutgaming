// Inloggning, utloggning och begäran om nytt lösenord, genom riktiga rutter och som rollen webb.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { test, type TestContext } from 'node:test';
import { type Databaspool, hashaLosenord, type Rad } from '@scout/grund-databas';
import { skapaForstaScoutkonto } from '@scout/grund-databas/installera';
import { nyPglite } from '@scout/prov-databas';
import { ID, INLOGGNING, laggInFixtur, NU, PROVLOSENORD } from '@scout/prov-fixtur';
import { lasOmAktor } from '../aktor.ts';
import { begarNyttLosenord, loggaIn, loggaUt } from '../inloggning.ts';
import type { Yta } from '../roller.ts';
import { lasAktor } from '../session.ts';
import { oppen, skyddad } from '../skydd.ts';
import { svar } from '../svar.ts';
import type { App, Brev, Mejl, Rutt } from '../typer.ts';
import { nyApp as provapp, URSPRUNG } from './hjalp.ts';

const FEL = 'fel provord som ingen har';
const EPOST = 'chefen@scout.example';
const KAKA: Readonly<Record<Yta, string>> = { scout: '__Host-scout', operator: '__Host-bolag', player: '__Host-spelare' };
const FRAMMANDE: readonly Record<string, string>[] = [
  { origin: 'https://annan.example' },
  { 'x-forwarded-host': 'annan.example' },
  { 'sec-fetch-site': 'cross-site' },
];
const EGNA = { origin: URSPRUNG, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' };

interface Svarat {
  status: number;
  kropp: Record<string, unknown>;
  kakor: string[];
  text: string;
}
interface Prov {
  admin: Databaspool;
  webb: Databaspool;
  brev: Brev[];
  app: App;
  nyApp(): App;
  logga(yta: Yta, namn: string, losenord?: string, huvuden?: Record<string, string>): Promise<Svarat>;
  ut(yta: Yta, huvuden: Record<string, string>): Promise<Svarat>;
  begar(namn: string): Promise<Svarat>;
  /** Kakan som en inloggning ger, som webbläsaren skickar den. */
  kaka(yta: Yta, namn: string, losenord?: string): Promise<string>;
  inne(yta: Yta, kaka: string): Promise<boolean>;
}

async function anropa(rutt: Rutt, kropp: unknown, huvuden: Record<string, string> = {}): Promise<Svarat> {
  const begaran = new Request(`${URSPRUNG}/api/konto`, {
    method: 'POST',
    headers: { ...EGNA, ...huvuden },
    body: typeof kropp === 'string' ? kropp : JSON.stringify(kropp),
  });
  const ut = await rutt(begaran, { params: Promise.resolve({}) });
  const text = await ut.text();
  return { status: ut.status, kropp: JSON.parse(text) as Record<string, unknown>, kakor: ut.headers.getSetCookie(), text };
}

type Uppgifter = { namn: string; losenord: string };
function lasUppgifter(ra: unknown): Uppgifter | null {
  const { namn, losenord } = ra as Record<string, unknown>;
  const ratt = Object.keys(ra as object).sort().join() === 'losenord,namn' && typeof namn === 'string' && typeof losenord === 'string';
  return ratt ? { namn, losenord } : null;
}

async function prov(t: TestContext, val: { mejl?: Mejl | null; tom?: boolean } = {}): Promise<Prov> {
  const db = await nyPglite(t);
  if (!val.tom) {
    await laggInFixtur(db.pool);
    await db.pool.query("INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES ($1, $2, 'email')", [EPOST, ID.konton.scout]);
  }
  const webb = db.som('webb');
  const brev: Brev[] = [];
  const skicka = async (ett: Brev): Promise<{ skickat: boolean }> => ({ skickat: brev.push(ett) > 0 });
  const nyApp = (): App => provapp(webb, { mejl: val.mejl === undefined ? { skicka } : val.mejl });
  const app = nyApp();
  const inrutt = (yta: Yta): Rutt =>
    oppen(app, { slag: 'skriv', indata: lasUppgifter, storst: 8192 }, ({ indata, begaran }) => loggaIn(app, { ...indata, ytor: [yta], begaran }));
  const logga: Prov['logga'] = (yta, namn, losenord = PROVLOSENORD, huvuden) => anropa(inrutt(yta), { namn, losenord }, huvuden);
  return {
    admin: db.pool,
    webb,
    brev,
    app,
    nyApp,
    logga,
    ut: (yta, huvuden) => anropa(oppen(app, { slag: 'skriv' }, ({ begaran }) => loggaUt(app, { yta, begaran })), '', huvuden),
    begar: (namn) => {
      const rutt = oppen(app, { slag: 'skriv', indata: (ra) => ra as { namn: string } }, ({ indata, begaran }) =>
        begarNyttLosenord(app, { namn: indata.namn, begaran }));
      return anropa(rutt, { namn });
    },
    async kaka(yta, namn, losenord) {
      const { status, kakor } = await logga(yta, namn, losenord);
      assert.equal(status, 200);
      return kakor[0]!.split(';')[0]!;
    },
    async inne(yta, kaka) {
      const huvuden = new Headers({ cookie: kaka });
      const las = yta === 'scout' ? lasAktor(webb, huvuden, { yta, vy: 'valfri', nu: NU }) : lasAktor(webb, huvuden, { yta, nu: NU });
      return las.then(() => true, (fel: { kod?: string }) => {
        assert.equal(fel.kod, 'ej_inloggad');
        return false;
      });
    },
  };
}
const rader = async (pool: Databaspool, sql: string, varden?: readonly unknown[]): Promise<Rad[]> => (await pool.query(sql, varden)).rows;
const sessioner = (pool: Databaspool): Promise<Rad[]> => rader(pool, 'SELECT * FROM identity.sessions ORDER BY digest');
const nekat = (ut: Svarat, status: number, kod: string): void => {
  assert.deepEqual([ut.status, ut.kropp.kod, Object.keys(ut.kropp).sort().join()], [status, kod, 'begaran,kod']);
  assert.deepEqual(ut.kakor, []);
};

test('namnet och e-posten ger samma konto, i valfri skrivning, och ändrar inget på kontot', async (t) => {
  const p = await prov(t);
  const konton = (): Promise<Rad[]> => rader(p.admin, 'SELECT * FROM identity.accounts ORDER BY id');
  const fore = await konton();
  for (const namn of [INLOGGNING.scout, ` ${INLOGGNING.scout.toUpperCase()} `, EPOST, ` ${EPOST.toUpperCase()}`]) {
    const ut = await p.logga('scout', namn);
    assert.equal(ut.status, 200, namn);
    assert.deepEqual(ut.kropp, { yta: 'scout', vyer: ['chef', 'utvecklare'] });
    assert.equal(ut.kakor.length, 1);
    assert.match(ut.kakor[0]!, /^__Host-scout=[0-9a-f]{64}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800$/);
    const huvuden = new Headers({ cookie: ut.kakor[0]!.split(';')[0]! });
    const aktor = await lasAktor(p.webb, huvuden, { yta: 'scout', vy: 'chef', nu: NU });
    assert.deepEqual([aktor.kontoId, aktor.roll], [ID.konton.scout, 'admin']);
  }
  assert.deepEqual(await konton(), fore);
  assert.deepEqual(await p.logga('operator', INLOGGNING.aLasare).then(({ kropp }) => kropp), { yta: 'operator', vyer: [] });
  assert.deepEqual(await p.logga('player', INLOGGNING.a1).then(({ kropp }) => kropp), { yta: 'player', vyer: [] });
});

test('sessionen bär rätten, främmande begäran når ingen skrivning, och en återkallelse mitt i stoppar den', async (t) => {
  const p = await prov(t);
  const cookie = await p.kaka('scout', INLOGGNING.scout);
  let skrivningar = 0;
  const rutt = skyddad(p.app, { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'konto.roll', indata: (ra) => ra as object }, async ({ tx, aktor }) => {
    await lasOmAktor(tx, aktor);
    skrivningar += 1;
    return svar(200, { ok: true });
  });
  assert.equal((await anropa(rutt, {}, { cookie })).status, 200);
  for (const huvuden of [...FRAMMANDE, { 'next-action': 'x' }]) {
    nekat(await anropa(rutt, {}, { cookie, ...huvuden }), 403, 'nekad');
  }
  assert.equal(skrivningar, 1);

  // Kroppen läses efter den första prövningen och före transaktionen. Där hinner kontot byta roll.
  const kropp = new ReadableStream<Uint8Array>({
    async pull(ut) {
      await p.admin.query("UPDATE identity.accounts SET role = 'chief' WHERE id = $1", [ID.konton.scout]);
      ut.enqueue(new TextEncoder().encode('{}'));
      ut.close();
    },
  }, { highWaterMark: 0 });
  const begaran = new Request(`${URSPRUNG}/api/konto`, { method: 'POST', headers: { ...EGNA, cookie }, body: kropp, duplex: 'half' });
  assert.equal((await rutt(begaran, { params: Promise.resolve({}) })).status, 401);
  nekat(await anropa(rutt, {}, { cookie }), 401, 'ej_inloggad');
  assert.equal(skrivningar, 1);
});

test('en Scoutinloggning rör varken spelarens kaka, session eller saldo', async (t) => {
  const p = await prov(t);
  const spelare = await p.kaka('player', INLOGGNING.a1);
  const saldo = (): Promise<Rad[]> => rader(p.admin, 'SELECT * FROM play.players ORDER BY id');
  const fore = await saldo();
  const ut = await p.logga('scout', INLOGGNING.scout, PROVLOSENORD, { cookie: spelare });
  assert.equal(ut.status, 200);
  assert.deepEqual(ut.kakor.map((kaka) => kaka.split('=')[0]), [KAKA.scout]);
  assert.equal(await p.inne('player', spelare), true);
  assert.deepEqual(await saldo(), fore);
});

test('fel lösenord och främmande ursprung varken rensar eller stänger en session', async (t) => {
  const p = await prov(t);
  const spelare = await p.kaka('player', INLOGGNING.a1);
  const fore = await sessioner(p.admin);
  nekat(await p.logga('scout', INLOGGNING.scout, FEL, { cookie: spelare }), 401, 'ej_inloggad');
  nekat(await p.logga('player', INLOGGNING.a1, FEL, { cookie: spelare }), 401, 'ej_inloggad');
  nekat(await p.logga('player', INLOGGNING.a1, PROVLOSENORD, { cookie: spelare, origin: 'https://annan.example' }), 403, 'nekad');
  assert.deepEqual(await sessioner(p.admin), fore);
});

test('Scout och bolag loggar ut överallt, och bara den ytans kaka rensas', async (t) => {
  const p = await prov(t);
  for (const [yta, namn] of [['scout', INLOGGNING.scout], ['operator', INLOGGNING.aAdmin]] as const) {
    const [har, dar] = [await p.kaka(yta, namn), await p.kaka(yta, namn)];
    const annan = await p.kaka('operator', INLOGGNING.bAdmin);
    const spelare = await p.kaka('player', INLOGGNING.a1);
    const ut = await p.ut(yta, { cookie: `${har}; ${spelare}` });
    assert.deepEqual([ut.status, ut.kropp], [200, { ok: true }]);
    assert.deepEqual(ut.kakor, [`${KAKA[yta]}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`]);
    assert.deepEqual([await p.inne(yta, har), await p.inne(yta, dar)], [false, false]);
    assert.deepEqual([await p.inne('operator', annan), await p.inne('player', spelare)], [true, true]);
    // Den som redan är utloggad får samma svar.
    assert.equal((await p.ut(yta, { cookie: har })).status, 200);
  }
  assert.equal((await p.ut('scout', {})).status, 200);
});

test('en spelare loggar bara ut den egna sessionen, och sessionen överlever en omstart av appen', async (t) => {
  const p = await prov(t);
  const [telefon, dator] = [await p.kaka('player', INLOGGNING.a1), await p.kaka('player', INLOGGNING.a1)];
  const efterOmstart = skyddad(p.nyApp(), { slag: 'skriv', yta: 'player' }, async ({ tx, aktor }) => {
    await lasOmAktor(tx, aktor);
    return svar(200, { id: aktor.kontoId });
  });
  assert.deepEqual((await anropa(efterOmstart, '', { cookie: telefon })).kropp, { id: ID.spelare.a1 });
  assert.equal((await p.ut('player', { cookie: telefon })).status, 200);
  assert.deepEqual([await p.inne('player', telefon), await p.inne('player', dator)], [false, true]);
});

test('främmande ursprung och tvetydiga kakor stänger aldrig en session vid utloggning', async (t) => {
  const p = await prov(t);
  const kaka = await p.kaka('player', INLOGGNING.a1);
  const annan = `${KAKA.player}=${'c'.repeat(64)}`;
  const fore = await sessioner(p.admin);
  nekat(await p.ut('player', { cookie: kaka, origin: 'https://annan.example' }), 403, 'nekad');
  for (const cookie of [`${kaka}; ${annan}`, `${kaka}x`, kaka.replace(KAKA.player, KAKA.scout)]) {
    assert.equal((await p.ut('player', { cookie })).status, 200);
  }
  assert.deepEqual(await sessioner(p.admin), fore);
});

test('okänt konto, fel lösenord, öppen inbjudan, spärrat och stängt konto och fel yta är samma nej', async (t) => {
  const p = await prov(t);
  await p.admin.query('UPDATE identity.accounts SET password_salt = NULL, password_hash = NULL WHERE id = $1', [ID.konton.bAdmin]);
  await p.admin.query("UPDATE identity.accounts SET status = 'blocked' WHERE id = $1", [ID.konton.aLasare]);
  await p.admin.query("UPDATE identity.accounts SET status = 'closed', closed_at = now() WHERE id = $1", [ID.konton.bLasare]);
  let berakningar = 0;
  const riktig = crypto.scrypt;
  t.after(() => {
    crypto.scrypt = riktig;
    syncBuiltinESMExports();
  });
  crypto.scrypt = ((...argument: Parameters<typeof riktig>) => {
    berakningar += 1;
    riktig(...argument);
  }) as typeof riktig;
  syncBuiltinESMExports();

  const lika = new Set<string>();
  for (const [namn, losenord] of [
    ['finns-inte', PROVLOSENORD],
    ['namn med blanksteg', PROVLOSENORD],
    [INLOGGNING.aAdmin, FEL],
    [INLOGGNING.bAdmin, PROVLOSENORD],
    [INLOGGNING.aLasare, PROVLOSENORD],
    [INLOGGNING.bLasare, PROVLOSENORD],
    [INLOGGNING.scout, PROVLOSENORD],
    [INLOGGNING.a1, PROVLOSENORD],
  ] as const) {
    await p.admin.query('DELETE FROM identity.login_attempts');
    berakningar = 0;
    const ut = await p.logga('operator', namn, losenord);
    nekat(ut, 401, 'ej_inloggad');
    assert.equal(berakningar, 1, namn);
    assert.doesNotMatch(ut.text, new RegExp(`${losenord}|losenord|status|roll`));
    const raknat = await rader(p.admin, 'SELECT failures FROM identity.login_attempts');
    lika.add(JSON.stringify([ut.status, ut.kropp.kod, raknat]));
  }
  assert.equal(lika.size, 1, 'Svaren och räkningen skiljer sig åt.');
  assert.deepEqual(await sessioner(p.admin), []);
});

test('rätt lösenord på fel yta ger ingen kaka, och den som loggar in väljer inte sin roll', async (t) => {
  const p = await prov(t);
  const personer = { scout: INLOGGNING.scout, operator: INLOGGNING.aAdmin, player: INLOGGNING.a1 } as const;
  const ytor = ['scout', 'operator', 'player'] as const;
  for (const person of ytor) {
    for (const yta of ytor.filter((en) => en !== person)) nekat(await p.logga(yta, personer[person]), 401, 'ej_inloggad');
  }
  const rutt = oppen(p.app, { slag: 'skriv', indata: lasUppgifter }, ({ indata, begaran }) => loggaIn(p.app, { ...indata, ytor: ['scout'], begaran }));
  nekat(await anropa(rutt, { namn: INLOGGNING.a1, losenord: PROVLOSENORD, roll: 'admin' }), 422, 'ogiltigt');
  assert.deepEqual(await sessioner(p.admin), []);
});

test('en inbjudan som väntar äger sitt namn, och ingen annans lösenord prövas i stället', async (t) => {
  const p = await prov(t);
  const satt = (salt: string | null, hash: string | null): Promise<unknown> =>
    p.admin.query('UPDATE identity.accounts SET password_salt = $2, password_hash = $3 WHERE id = $1', [ID.konton.scout, salt, hash]);
  await satt(null, null);
  for (const namn of [INLOGGNING.scout, EPOST]) nekat(await p.logga('scout', namn), 401, 'ej_inloggad');
  await assert.rejects(
    p.admin.query("INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES ($1, $2, 'email')", [EPOST, ID.spelare.a1]),
    { code: '23505' },
  );
  const { salt, hash } = await hashaLosenord(PROVLOSENORD);
  await satt(salt, hash);
  assert.equal((await p.logga('scout', EPOST)).status, 200);
});

test('främmande sajt, förfalskad värd, okända fält och stora kroppar stoppas innan något räknas', async (t) => {
  const p = await prov(t);
  for (const huvuden of FRAMMANDE) {
    nekat(await p.logga('scout', INLOGGNING.scout, PROVLOSENORD, huvuden), 403, 'nekad');
  }
  nekat(await p.logga('scout', INLOGGNING.scout, PROVLOSENORD, { 'content-type': 'text/plain' }), 415, 'fel_typ');
  nekat(await p.logga('scout', INLOGGNING.scout, 'x'.repeat(9000)), 413, 'for_stor');
  nekat(await p.logga('scout', INLOGGNING.scout, 'x'.repeat(257)), 422, 'ogiltigt');
  nekat(await p.logga('scout', INLOGGNING.scout, ''), 422, 'ogiltigt');
  nekat(await p.logga('scout', '  '), 422, 'ogiltigt');
  assert.deepEqual(await rader(p.admin, 'SELECT * FROM identity.login_attempts'), []);
});

test('bytt lösenord, ändrad roll och borttaget konto stänger sessionen direkt', async (t) => {
  const p = await prov(t);
  const nytt = 'ett helt annat provord 2';
  const { salt, hash } = await hashaLosenord(nytt);
  const andra = (sats: string, ...varden: string[]): Promise<unknown> =>
    p.admin.query(`UPDATE identity.accounts SET ${sats} WHERE id = $1`, [ID.konton.scout, ...varden]);
  const granne = await p.kaka('operator', INLOGGNING.aAdmin);

  let kaka = await p.kaka('scout', INLOGGNING.scout);
  await andra('password_salt = $2, password_hash = $3', salt, hash);
  assert.equal(await p.inne('scout', kaka), false);
  nekat(await p.logga('scout', INLOGGNING.scout), 401, 'ej_inloggad');

  kaka = await p.kaka('scout', INLOGGNING.scout, nytt);
  await andra("role = 'chief'");
  assert.equal(await p.inne('scout', kaka), false);
  assert.deepEqual((await p.logga('scout', INLOGGNING.scout, nytt)).kropp, { yta: 'scout', vyer: ['chef'] });

  kaka = await p.kaka('scout', INLOGGNING.scout, nytt);
  await andra("status = 'closed', closed_at = now()");
  assert.equal(await p.inne('scout', kaka), false);
  nekat(await p.logga('scout', INLOGGNING.scout, nytt), 401, 'ej_inloggad');
  assert.equal(await p.inne('operator', granne), true);
});

test('det första Scoutkontot loggar in med 64 tecken i namnet och 256 i lösenordet', async (t) => {
  const db = await prov(t, { tom: true });
  const namn = `a${'b'.repeat(63)}`;
  const losenord = `Prov ${'é'.repeat(251)}`;
  assert.equal(losenord.length, 256);
  assert.deepEqual(await skapaForstaScoutkonto(db.admin, { anvandarnamn: namn, visningsnamn: 'Första kontot', losenord }), { skapat: true });
  assert.equal((await db.logga('scout', namn, losenord)).status, 200);
  nekat(await db.logga('scout', namn, losenord.slice(0, 255)), 401, 'ej_inloggad');
});

test('begäran om nytt lösenord svarar likadant för alla, och bara ett klart konto med e-post får ett brev', async (t) => {
  const p = await prov(t);
  const epost = (konto: string, namn: string): Promise<unknown> =>
    p.admin.query("INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES ($1, $2, 'email')", [namn, konto]);
  await epost(ID.konton.bAdmin, 'inbjuden@bolag-b.example');
  await epost(ID.konton.bLasare, 'sparrad@bolag-b.example');
  await epost(ID.spelare.a1, 'spelare@bolag-a.example');
  await p.admin.query('UPDATE identity.accounts SET password_salt = NULL, password_hash = NULL WHERE id = $1', [ID.konton.bAdmin]);
  await p.admin.query("UPDATE identity.accounts SET status = 'blocked' WHERE id = $1", [ID.konton.bLasare]);
  for (const namn of ['finns-inte', INLOGGNING.aAdmin, 'inbjuden@bolag-b.example', 'sparrad@bolag-b.example', 'spelare@bolag-a.example']) {
    const ut = await p.begar(namn);
    assert.deepEqual([ut.status, ut.kropp, ut.kakor], [200, { ok: true }, []], namn);
  }
  assert.deepEqual([p.brev, await rader(p.admin, 'SELECT * FROM identity.account_tokens')], [[], []]);

  const ut = await p.begar(` ${INLOGGNING.scout.toUpperCase()}`);
  assert.deepEqual([ut.status, ut.kropp], [200, { ok: true }]);
  const { lank, ...resten } = p.brev[0]!;
  assert.deepEqual(resten, { till: EPOST, slag: 'reset', mottagare: 'scout' });
  assert.match(lank, /^[A-Za-z0-9_-]{43}$/);
  const [rad, ...fler] = await rader(p.admin, 'SELECT account_id, kind, created_by, digest FROM identity.account_tokens');
  assert.deepEqual([rad!.account_id, rad!.kind, rad!.created_by, fler], [ID.konton.scout, 'reset', ID.konton.scout, []]);
  assert.notEqual(rad!.digest, lank);
  assert.equal(await p.inne('scout', await p.kaka('scout', INLOGGNING.scout)), true, 'Det gamla lösenordet gäller tills ett nytt är valt.');
});

test('ett mejl som inte går iväg syns inte för den som frågar', async (t) => {
  for (const skicka of [async () => ({ skickat: false }), async () => { throw new Error('leverantörens egen text'); }]) {
    const p = await prov(t, { mejl: { skicka } });
    const ut = await p.begar(EPOST);
    assert.deepEqual([ut.status, ut.kropp], [200, { ok: true }]);
  }
});

test('utan mejl är begäran stängd för alla, innan databasen läses', async (t) => {
  const p = await prov(t, { mejl: null });
  for (const namn of [EPOST, 'finns-inte']) nekat(await p.begar(namn), 503, 'lagring');
  assert.deepEqual(await rader(p.admin, 'SELECT * FROM identity.login_attempts'), []);
});
