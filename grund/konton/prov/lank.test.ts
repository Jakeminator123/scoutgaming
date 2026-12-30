// Engångslänkarna, genom en riktig öppen rutt och som rollen webb.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { type Databaspool, type Losenordshash, transaktion, type Tx } from '@scout/grund-databas';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { fastKlocka, ID, INLOGGNING, laggInFixtur, NU, PROVLOSENORD } from '@scout/prov-fixtur';
import { kontonyckel, raknaForsok } from '../forsok.ts';
import { loggaIn } from '../inloggning.ts';
import { avtryck } from '../kaka.ts';
import { hittaInloggning } from '../konto.ts';
import { fornyaInbjudan, skapaInbjudet, skapaLank, valjMedLank } from '../lank.ts';
import { provaLosenord } from '../losenord.ts';
import type { Yta } from '../roller.ts';
import { lasAktor, utfardaSession } from '../session.ts';
import { oppen } from '../skydd.ts';
import type { Konto, Rutt } from '../typer.ts';
import { nyApp, URSPRUNG } from './hjalp.ts';

const EPOST = 'ny.person@bolag.example';
const NYTT = 'ett helt nytt provord';
const TIMME = 3_600_000;
const PERSONAL: readonly Yta[] = ['scout', 'operator'];

type Efter = (tx: Tx, konto: Konto, nu: Date) => Promise<void>;
type Svarat = { status: number; kod: unknown; text: string; kakor: string[]; vanta: string | null };
type Lankval = { ytor?: readonly Yta[]; efter?: Efter; huvuden?: Record<string, string> };
interface Prov {
  admin: Databaspool;
  webb: Databaspool;
  klocka: ReturnType<typeof fastKlocka>;
  valj(nyckel: string, losenord: string, val?: Lankval): Promise<Svarat>;
  logga(namn: string, losenord: string, yta: Yta): Promise<Svarat>;
  /** Länken till ett konto. En inbjudan när kontot saknar lösenord. */
  lank(kontoId: string, slag?: 'invite' | 'reset'): Promise<string>;
  /** En inbjuden person utan lösenord. */
  inbjuden(epost?: string): Promise<{ id: string; nyckel: string }>;
  konto(id: string): Promise<{ epok: number; sparat: Losenordshash | null; sessioner: number; lankar: number }>;
  forsok(): Promise<number>;
}

async function anropa(rutt: Rutt, kropp: object, huvuden: Record<string, string> = {}): Promise<Svarat> {
  const ut = await rutt(new Request(`${URSPRUNG}/api/losenord`, {
    method: 'POST',
    headers: { origin: URSPRUNG, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...huvuden },
    body: JSON.stringify(kropp),
  }), { params: Promise.resolve({}) });
  const text = await ut.text();
  const { kod } = JSON.parse(text) as { kod?: unknown };
  return { status: ut.status, kod, text, kakor: ut.headers.getSetCookie(), vanta: ut.headers.get('retry-after') };
}

function bygg(admin: Databaspool, webb: Databaspool, pool = webb): Prov {
  const klocka = fastKlocka();
  const app = nyApp(pool, { klocka: () => klocka.nu() });
  const indata = (ra: unknown): Record<string, string> => ra as Record<string, string>;
  const prov: Prov = {
    admin, webb, klocka,
    valj: (nyckel, losenord, { ytor = PERSONAL, efter = async () => {}, huvuden } = {}) => anropa(
      oppen(app, { slag: 'skriv', indata }, ({ indata: i, begaran }) =>
        valjMedLank(app, { nyckel: i.nyckel!, losenord: i.losenord!, ytor, begaran }, efter)),
      { nyckel, losenord }, huvuden),
    logga: (namn, losenord, yta) => anropa(
      oppen(app, { slag: 'skriv', indata }, ({ indata: i, begaran }) =>
        loggaIn(app, { namn: i.namn!, losenord: i.losenord!, ytor: [yta], begaran })),
      { namn, losenord }),
    lank: (kontoId, slag = 'reset') =>
      transaktion(webb, (tx) => skapaLank(tx, { kontoId, slag, skapadAv: ID.konton.scout, nu: klocka.nu() })),
    inbjuden: (epost = EPOST) => transaktion(webb, async (tx) => {
      const { konto, lank } = await skapaInbjudet(tx, { epost, roll: 'operator', skapadAv: ID.konton.scout, nu: klocka.nu() });
      return { id: konto.id, nyckel: lank };
    }),
    async konto(id) {
      const { rows: [rad] } = await admin.query<{ epoch: number; salt: string | null; hash: string; sessioner: number; lankar: number }>(
        `SELECT epoch, password_salt AS salt, password_hash AS hash,
                (SELECT count(*) FROM identity.sessions WHERE account_id = a.id) AS sessioner,
                (SELECT count(*) FROM identity.account_tokens WHERE account_id = a.id) AS lankar
         FROM identity.accounts a WHERE id = $1`, [id]);
      const { epoch: epok, salt, hash, sessioner, lankar } = rad!;
      return { epok, sparat: salt === null ? null : { salt, hash }, sessioner, lankar };
    },
    async forsok() {
      const { rows } = await admin.query<{ antal: number }>('SELECT count(*) AS antal FROM identity.login_attempts');
      return rows[0]!.antal;
    },
  };
  return prov;
}
async function nyttProv(t: TestContext): Promise<Prov> {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  return bygg(db.pool, db.som('webb'));
}
const saknas = { status: 404, kod: 'saknas', kakor: [] as string[], vanta: null };
const arSaknas = ({ text, ...svar }: Svarat, vad?: string): void => {
  assert.deepEqual(svar, saknas, vad);
  assert.deepEqual(Object.keys(JSON.parse(text) as object).sort(), ['begaran', 'kod'], vad);
};

// studio-native-auth-actions:268
test('bara avtrycket sparas, en ny länk ersätter den gamla, och tiden beror på slaget', async (t) => {
  const p = await nyttProv(t);
  const { id, nyckel: forsta } = await p.inbjuden();
  const rad = async (): Promise<unknown> => (await p.admin.query('SELECT digest, kind, expires_at, created_by FROM identity.account_tokens WHERE account_id = $1', [id])).rows;
  const vantad = (nyckel: string, kind: string, timmar: number): unknown =>
    [{ digest: avtryck('lank', nyckel), kind, expires_at: new Date(NU.getTime() + timmar * TIMME), created_by: ID.konton.scout }];
  assert.match(forsta, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(await rad(), vantad(forsta, 'invite', 72));
  const andra = await p.lank(id);
  assert.notEqual(andra, forsta);
  assert.deepEqual(await rad(), vantad(andra, 'reset', 2));
  arSaknas(await p.valj(forsta, NYTT));
  assert.equal((await p.valj(andra, NYTT)).status, 200);
});

// studio-native-auth-actions:279
test('länken går att använda en gång, och bytet stänger kontots alla sessioner', async (t) => {
  const p = await nyttProv(t);
  const kontoId = ID.konton.scout;
  const kakor = await Promise.all([1, 2].map(async () => (await p.logga(INLOGGNING.scout, PROVLOSENORD, 'scout')).kakor[0]!.split(';')[0]!));
  const annans = await transaktion(p.webb, (tx) => utfardaSession(tx, { kontoId: ID.konton.aAdmin, yta: 'operator', nu: NU }));
  const fore = await p.konto(kontoId);
  assert.equal(fore.sessioner, 2);

  const nyckel = await p.lank(kontoId);
  const svar = await p.valj(nyckel, NYTT);
  assert.deepEqual([svar.status, svar.text], [200, '{"ok":true}']);
  assert.equal(svar.kakor.length, 1);
  assert.match(svar.kakor[0]!, /^__Host-scout=;.*Max-Age=0/);
  const efter = await p.konto(kontoId);
  assert.deepEqual([efter.epok, efter.sessioner, efter.lankar], [fore.epok + 1, 0, 0]);
  for (const cookie of kakor) {
    await assert.rejects(lasAktor<'scout'>(p.webb, new Headers({ cookie }), { yta: 'scout', vy: 'valfri', nu: NU }), { kod: 'ej_inloggad' });
  }
  const annan = new Headers({ cookie: annans.kaka.split(';')[0]! });
  assert.equal((await lasAktor<'operator'>(p.webb, annan, { yta: 'operator', nu: NU })).kontoId, ID.konton.aAdmin);

  arSaknas(await p.valj(nyckel, 'ett annat nytt provord'));
  assert.equal((await p.logga(INLOGGNING.scout, PROVLOSENORD, 'scout')).kod, 'ej_inloggad');
  assert.equal((await p.logga(INLOGGNING.scout, NYTT, 'scout')).status, 200);
});

// studio-native-auth-actions:294
test('två samtidiga val med samma länk ger ett bytt lösenord', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  const webb = db.som('webb');
  // Båda har läst länken innan någon av dem får låsa kontot.
  let lasta = 0;
  const bada = Promise.withResolvers<void>();
  const pool: Databaspool = {
    query: (sql, varden) => webb.query(sql, varden),
    end: async () => {},
    async connect() {
      const klient = await webb.connect();
      return {
        async query(sql, varden) {
          const svar = await klient.query(sql, varden);
          if (sql.startsWith('SELECT account_id, kind FROM identity.account_tokens')) {
            lasta += 1;
            if (lasta === 2) bada.resolve();
            await bada.promise;
          }
          return svar as never;
        },
        release: (kasta) => klient.release(kasta),
      };
    },
  };
  const p = bygg(db.admin, webb, pool);
  const nyckel = await p.lank(ID.konton.aAdmin);
  const fore = await p.konto(ID.konton.aAdmin);
  const ord = ['det första nya provordet', 'det andra nya provordet'];
  let efterat = 0;
  const svar = await Promise.all(ord.map((losenord) => p.valj(nyckel, losenord, { efter: async () => { efterat += 1; } })));
  assert.deepEqual(svar.map(({ status }) => status).sort(), [200, 404]);
  arSaknas(svar.find(({ status }) => status === 404)!);
  const vinnare = svar.findIndex(({ status }) => status === 200);
  const efter = await p.konto(ID.konton.aAdmin);
  assert.deepEqual([efter.epok, efter.lankar, efterat], [fore.epok + 1, 0, 1]);
  assert.equal((await p.logga(INLOGGNING.aAdmin, ord[vinnare]!, 'operator')).status, 200);
  assert.equal((await p.logga(INLOGGNING.aAdmin, ord[1 - vinnare]!, 'operator')).kod, 'ej_inloggad');
});

test('en öppen inbjudan får en ny länk, men aldrig medan personen väljer sitt lösenord', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  const webb = db.som('webb');
  const p = bygg(db.admin, webb);
  const { id, nyckel } = await p.inbjuden();
  const fornya = (kontoId: string): Promise<string | null> =>
    transaktion(webb, (tx) => fornyaInbjudan(tx, { kontoId, skapadAv: ID.konton.scout, nu: NU }));

  const ny = await fornya(id);
  arSaknas(await p.valj(nyckel, NYTT), 'den gamla länken');
  // Bara bolagets konton, och bara de som finns.
  for (const annat of [ID.konton.scout, ID.spelare.a1, '00000000-0000-4000-8000-0000000009ff', 'x']) {
    await assert.rejects(fornya(annat), { kod: 'saknas' }, annat);
  }

  // Lösenordet är valt men inte sparat än. Den nya inbjudan väntar och ser sedan att kontot är klart.
  const valt = Promise.withResolvers<void>();
  const samtidigt = valt.promise.then(() => fornya(id));
  const vantar = async (): Promise<boolean> => (await db.admin.query<{ antal: number }>(
    "SELECT count(*) AS antal FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
  )).rows[0]!.antal === 1;
  const { status } = await p.valj(ny!, NYTT, {
    efter: async () => {
      valt.resolve();
      for (let varv = 0; varv < 100 && !(await vantar()); varv += 1) await setTimeout(20);
      assert.equal(await vantar(), true, 'den nya inbjudan väntar på kontots lås');
    },
  });
  assert.equal(status, 200);
  assert.equal(await samtidigt, null);
  assert.equal((await p.konto(id)).lankar, 0);
  assert.equal((await p.logga(EPOST, NYTT, 'operator')).status, 200);
});

// studio-native-auth-actions:304
test('ett fel mitt i bytet lämnar länk, lösenord och sessioner orörda och visar inget', async (t) => {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  const webb = db.som('webb');
  const pool: Databaspool = {
    query: (sql, varden) => webb.query(sql, varden),
    end: async () => {},
    async connect() {
      const klient = await webb.connect();
      return {
        async query(sql, varden) {
          if (sql.includes('DELETE FROM identity.sessions')) throw new Error('hemlig adress');
          return klient.query(sql, varden);
        },
        release: (kasta) => klient.release(kasta),
      };
    },
  };
  const p = bygg(db.pool, webb, pool);
  assert.equal((await p.logga(INLOGGNING.aAdmin, PROVLOSENORD, 'operator')).status, 200);
  const nyckel = await p.lank(ID.konton.aAdmin);
  const fore = await p.konto(ID.konton.aAdmin);
  assert.deepEqual([fore.sessioner, fore.lankar], [1, 1]);
  const svar = await p.valj(nyckel, NYTT);
  assert.deepEqual([svar.status, svar.kod, svar.kakor], [503, 'lagring', []]);
  assert.doesNotMatch(svar.text, /hemlig/);
  assert.deepEqual(await p.konto(ID.konton.aAdmin), fore);
  assert.equal((await bygg(db.pool, webb).valj(nyckel, NYTT)).status, 200, 'länken går att använda igen');
});

// studio-native-credentials:168, partner-set-password:221
test('fel yta får samma svar som en okänd länk och förbrukar den inte', async (t) => {
  const p = await nyttProv(t);
  const fall: readonly (readonly [string, string, readonly Yta[], readonly Yta[]])[] = [
    [ID.konton.scout, INLOGGNING.scout, ['operator'], ['scout']],
    [ID.konton.aAdmin, INLOGGNING.aAdmin, ['scout'], ['operator']],
    [ID.spelare.a1, INLOGGNING.a1, ['scout', 'operator'], ['player']],
  ];
  for (const [kontoId, namn, ytor, ratt] of fall) {
    const nyckel = await p.lank(kontoId);
    const fore = await p.konto(kontoId);
    const svar = await p.valj(nyckel, NYTT, { ytor, efter: async () => assert.fail('Bytet gick igenom.') });
    arSaknas(svar, namn);
    assert.ok(!svar.text.includes(nyckel) && !svar.text.includes(namn));
    assert.deepEqual(await p.konto(kontoId), fore, namn);
    assert.equal((await p.valj(nyckel, NYTT, { ytor: ratt })).status, 200, namn);
  }
});

// partner-set-password:195
test('en återställning gäller ett konto med lösenord, en inbjudan bara ett utan', async (t) => {
  const p = await nyttProv(t);
  const sedda: unknown[] = [];
  const { id, nyckel } = await p.inbjuden();
  const svar = await p.valj(nyckel, NYTT, {
    async efter(tx, konto, nu) {
      sedda.push(konto, nu);
      assert.ok(await provaLosenord(NYTT, (await hittaInloggning(tx, EPOST))?.sparat ?? null), 'bytet syns i samma transaktion');
    },
  });
  assert.equal(svar.status, 200);
  assert.deepEqual(sedda, [{ id, roll: 'operator', status: 'active', visningsnamn: 'Inbjuden', klart: true }, NU]);
  assert.equal((await p.logga(EPOST, NYTT, 'operator')).status, 200);

  const reset = await p.lank(id);
  assert.equal((await p.valj(reset, 'ett annat nytt provord')).status, 200);
  arSaknas(await p.valj(reset, NYTT), 'en återställning går en gång');

  const inbjudan = await p.lank(id, 'invite');
  const fore = await p.konto(id);
  arSaknas(await p.valj(inbjudan, NYTT), 'kontot har redan ett lösenord');
  assert.deepEqual(await p.konto(id), fore);
  assert.equal(fore.lankar, 1);
});

// partner-set-password:235
test('ett svagt lösenord och fel ursprung nekas innan något räknas eller förbrukas', async (t) => {
  const p = await nyttProv(t);
  const { id, nyckel } = await p.inbjuden();
  const fore = await p.konto(id);
  for (const svagt of ['kort', 'a'.repeat(129), 'abcdefgh\u0000']) {
    const svar = await p.valj(nyckel, svagt);
    assert.deepEqual([svar.status, svar.kod, svar.kakor], [422, 'ogiltigt', []]);
  }
  assert.equal((await p.valj(nyckel, NYTT, { huvuden: { origin: 'https://annan.example' } })).status, 403);
  arSaknas(await p.valj('en-trasig-nyckel', NYTT));
  assert.equal(await p.forsok(), 0);
  assert.deepEqual(await p.konto(id), fore);

  // En spelares lösenord har en egen, längre gräns. Vem länken gäller syns först i transaktionen.
  const spelarens = await p.lank(ID.spelare.a1);
  assert.equal((await p.valj(spelarens, 'elva tecken', { ytor: ['operator', 'player'] })).kod, 'ogiltigt');
  assert.equal((await p.konto(ID.spelare.a1)).lankar, 1);
});

test('ett nytt lösenord med länk släpper kontots spärr, men bara när bytet går igenom och bara för det kontot', async (t) => {
  const p = await nyttProv(t);
  const personer = [[ID.konton.scout, INLOGGNING.scout, 'scout'], [ID.konton.aAdmin, INLOGGNING.aAdmin, 'operator']] as const;
  // Båda räkningarna är fulla: tio fel från det egna nätet och resten av de femtio från andra.
  for (const [id, namn, yta] of personer) {
    for (let nr = 0; nr < 10; nr += 1) assert.equal((await p.logga(namn, 'fel provord som ingen har', yta)).kod, 'ej_inloggad');
    for (let nr = 0; nr < 40; nr += 1) await raknaForsok(p.webb, { tak: 'inloggning.konto', nyckel: kontonyckel({ id }), nu: NU });
    assert.equal((await p.logga(namn, PROVLOSENORD, yta)).kod, 'for_manga');
  }
  const nyckel = await p.lank(ID.konton.scout);
  arSaknas(await p.valj(nyckel, NYTT, { ytor: ['operator'] }));
  assert.equal((await p.logga(INLOGGNING.scout, PROVLOSENORD, 'scout')).kod, 'for_manga');
  assert.equal((await p.valj(nyckel, NYTT)).status, 200);
  assert.equal((await p.logga(INLOGGNING.scout, NYTT, 'scout')).status, 200);
  assert.equal((await p.logga(INLOGGNING.aAdmin, PROVLOSENORD, 'operator')).kod, 'for_manga');
});

test('går spärren inte att släppa är lösenordet ändå bytt, och svaret säger det', async (t) => {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  const webb = db.som('webb');
  let stoppade = 0;
  const pool: Databaspool = {
    async query(sql, varden) {
      if (!sql.startsWith('DELETE FROM identity.login_attempts WHERE key_digest = ANY')) return webb.query(sql, varden);
      stoppade += 1;
      throw new Error('hemlig adress');
    },
    connect: () => webb.connect(),
    end: async () => {},
  };
  const p = bygg(db.pool, webb, pool);
  const svar = await p.valj(await p.lank(ID.konton.aAdmin), NYTT);
  assert.deepEqual([svar.status, svar.text, stoppade], [200, '{"ok":true}', 1]);
  assert.equal((await p.logga(INLOGGNING.aAdmin, NYTT, 'operator')).status, 200);
});

// partner-set-password:255
test('det elfte försöket stoppas i en kvart', async (t) => {
  const p = await nyttProv(t);
  const okand = 'd'.repeat(43);
  for (let nr = 0; nr < 10; nr += 1) arSaknas(await p.valj(okand, NYTT), String(nr));
  const stopp = await p.valj(okand, NYTT);
  assert.deepEqual([stopp.status, stopp.kod, stopp.vanta], [429, 'for_manga', '900']);
  assert.ok(!stopp.text.includes(NYTT));
  p.klocka.stega(15 * 60_000);
  arSaknas(await p.valj(okand, NYTT));
});

test('utgången, använd, ersatt, okänd och spärrad ger samma svar som fel yta', async (t) => {
  const p = await nyttProv(t);
  const svar: Record<string, Svarat> = {};
  const anvand = await p.lank(ID.konton.aLasare);
  await p.valj(anvand, NYTT);
  svar.anvand = await p.valj(anvand, NYTT);
  const ersatt = await p.lank(ID.konton.bAdmin);
  await p.lank(ID.konton.bAdmin);
  svar.ersatt = await p.valj(ersatt, NYTT);
  svar.okand = await p.valj('d'.repeat(43), NYTT);
  svar.felYta = await p.valj(await p.lank(ID.konton.scout), NYTT, { ytor: ['operator'] });
  const sparrad = await p.lank(ID.konton.bLasare);
  await p.admin.query("UPDATE identity.accounts SET status = 'blocked' WHERE id = $1", [ID.konton.bLasare]);
  svar.sparrad = await p.valj(sparrad, NYTT);
  const utgangen = await p.lank(ID.konton.aAdmin);
  p.klocka.stega(2 * TIMME);
  svar.utgangen = await p.valj(utgangen, NYTT);
  for (const [vad, ett] of Object.entries(svar)) arSaknas(ett, vad);
  for (const id of [ID.konton.bAdmin, ID.konton.scout, ID.konton.bLasare, ID.konton.aAdmin]) assert.equal((await p.konto(id)).lankar, 1);
});

test('ett fel i efter lämnar länken oanvänd och lösenordet orört', async (t) => {
  const p = await nyttProv(t);
  const { id, nyckel } = await p.inbjuden();
  const fore = await p.konto(id);
  const svar = await p.valj(nyckel, NYTT, {
    async efter(tx, konto) {
      assert.equal((await tx.query('SELECT 1 FROM identity.account_tokens WHERE account_id = $1', [konto.id])).rows.length, 0);
      throw new Error('hemlig adress');
    },
  });
  assert.deepEqual([svar.status, svar.kod, svar.kakor], [503, 'lagring', []]);
  assert.doesNotMatch(svar.text, /hemlig/);
  assert.deepEqual(await p.konto(id), fore);
  assert.equal((await p.valj(nyckel, NYTT)).status, 200);
});

test('databasen har aldrig länkens nyckel eller lösenordet, bara avtryck', async (t) => {
  const p = await nyttProv(t);
  const allt = async (): Promise<string> => {
    const delar = await Promise.all(['accounts', 'account_logins', 'account_tokens', 'login_attempts', 'sessions'].map((tabell) =>
      p.admin.query(`SELECT * FROM identity.${tabell}`)));
    return JSON.stringify(delar.map(({ rows }) => rows));
  };
  const { nyckel } = await p.inbjuden();
  const annan = await p.lank(ID.konton.aAdmin);
  assert.ok((await allt()).includes(avtryck('lank', nyckel)));
  await p.valj(nyckel, NYTT);
  await p.valj(annan, NYTT, { ytor: ['scout'] });
  const text = await allt();
  assert.ok(text.includes(avtryck('lank', annan)));
  for (const hemligt of [nyckel, annan, NYTT]) assert.ok(!text.includes(hemligt));
});

test('en inbjuden får ett konto utan lösenord, och en upptagen e-post skapar inget', async (t) => {
  const p = await nyttProv(t);
  const bjud = (epost: string, roll: 'admin' | 'operator' = 'admin'): Promise<{ konto: Konto; lank: string }> =>
    transaktion(p.webb, (tx) => skapaInbjudet(tx, { epost, roll, skapadAv: ID.konton.scout, nu: NU }));
  const antal = async (): Promise<unknown> => (await p.admin.query('SELECT count(*) AS antal FROM identity.accounts')).rows[0]!.antal;
  const { konto } = await bjud(` ${EPOST.toUpperCase()} `);
  assert.deepEqual(konto, { id: konto.id, roll: 'admin', status: 'active', visningsnamn: 'Inbjuden', klart: false });
  assert.equal((await hittaInloggning(p.webb, EPOST))?.id, konto.id);
  assert.equal((await p.logga(EPOST, NYTT, 'scout')).kod, 'ej_inloggad', 'en öppen inbjudan loggar inte in någon');
  const fore = await antal();
  await assert.rejects(bjud(EPOST, 'operator'), { name: 'KontoFel', kod: 'upptaget' });
  for (const trasig of ['', 'utan-snabel-a', 'två@olika@bolag.example', `${'a'.repeat(248)}@b.test`]) {
    await assert.rejects(bjud(trasig), { name: 'KontoFel', kod: 'ogiltigt' });
  }
  assert.equal(await antal(), fore);
});
