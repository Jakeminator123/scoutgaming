// Försökstaken och nätets nyckel. Allt körs som rollen webb.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Databaspool } from '@scout/grund-databas';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { fastKlocka, ID, INLOGGNING, laggInFixtur, NU, PROVLOSENORD } from '@scout/prov-fixtur';
import { kontonyckel, lamnaTillbaka, nollstall, raknaForsok } from '../forsok.ts';
import { begarNyttLosenord, loggaIn } from '../inloggning.ts';
import { natnyckel } from '../nat.ts';
import type { App } from '../typer.ts';
import { nyApp as provapp, URSPRUNG } from './hjalp.ts';

const FEL = 'fel provord som ingen har';
const MINUT = 60_000;
const nekas = (kod: string): { kod: string } => ({ kod });

const nyApp = (pool: Databaspool, val: { nu?: () => Date } = {}): App => provapp(pool, {
  mejl: { skicka: async () => ({ skickat: true }) },
  klientadress: (begaran) => begaran.headers.get('x-provadress'),
  klocka: val.nu ?? (() => NU),
});
const fran = (adress?: string): Request =>
  new Request(`${URSPRUNG}/api/logga-in`, { method: 'POST', headers: adress ? { 'x-provadress': adress } : {} });

type Inloggning = (namn: string, losenord?: string, adress?: string) => Promise<string>;
/** Ger 'inne' eller koden för nejet. */
const inloggning = (app: App): Inloggning => async (namn, losenord = PROVLOSENORD, adress = '192.0.2.1') => {
  try {
    await loggaIn(app, { namn, losenord, ytor: ['scout', 'operator', 'player'], begaran: fran(adress) });
    return 'inne';
  } catch (fel) {
    return (fel as { kod: string }).kod;
  }
};
/** Så många misslyckade försök på kontot från andra nät, utan att räkna ut ett lösenord för vart och ett. */
async function andraNat(pool: Databaspool, id: string, gissningar: number): Promise<void> {
  for (let nr = 0; nr < gissningar; nr++) await raknaForsok(pool, { tak: 'inloggning.konto', nyckel: kontonyckel({ id }), nu: NU });
}
const antal = async (pool: Databaspool, tabell: string): Promise<number> =>
  (await pool.query<{ antal: number }>(`SELECT count(*) AS antal FROM ${tabell}`)).rows[0]!.antal;

test('nätets nyckel: IPv4, inbäddad IPv4 och IPv6 per /64. Allt annat är samma okända nät', () => {
  for (const [adress, nyckel] of [
    ['203.0.113.7', '203.0.113.7'],
    ['::ffff:203.0.113.7', '203.0.113.7'],
    ['203.0.113.7, 198.51.100.1', '203.0.113.7'],
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64'],
    ['2001:DB8:1:2::9', '2001:db8:1:2::/64'],
    ['2001:db8::1', '2001:db8:0:0::/64'],
    ['fe80::1%eth0', 'fe80:0:0:0::/64'],
    ['64:ff9b::1.2.3.4', '64:ff9b:0:0::/64'],
  ] as const) assert.deepEqual(natnyckel(adress), { nyckel, okant: false }, adress);
  for (const adress of ['', '1.2.3', 'ingen-adress', null, undefined, ['203.0.113.7']]) {
    assert.deepEqual(natnyckel(adress as string | null), { nyckel: 'okant', okant: true }, String(adress));
  }
});

test('namn och e-post för samma konto delar tak, andra konton på samma nät spärras inte', async (t) => {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  const epost = 'a-admin@bolag-a.example';
  await db.pool.query("INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES ($1, $2, 'email')", [epost, ID.konton.aAdmin]);
  const logga = inloggning(nyApp(db.som('webb')));
  for (let nr = 0; nr < 9; nr++) assert.equal(await logga(INLOGGNING.aAdmin, FEL), 'ej_inloggad');
  // En riktig inloggning nollställer nätets räkning på kontot, och lyckade inloggningar förbrukar inget.
  for (let nr = 0; nr < 12; nr++) assert.equal(await logga(epost.toUpperCase()), 'inne');
  for (let nr = 0; nr < 10; nr++) assert.equal(await logga(nr % 2 ? epost : INLOGGNING.aAdmin, FEL), 'ej_inloggad');
  for (const namn of [INLOGGNING.aAdmin, epost]) assert.equal(await logga(namn), 'for_manga');
  assert.equal(await logga(INLOGGNING.bAdmin, FEL), 'ej_inloggad');
  assert.equal(await logga(INLOGGNING.bAdmin), 'inne');
});

test('ett angrepp från ett nät låser inte ut ägaren, hur länge det än håller på', async (t) => {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  const klocka = fastKlocka();
  const logga = inloggning(nyApp(db.som('webb'), { nu: klocka.nu }));
  for (let fonster = 0; fonster < 2; fonster++) {
    const svaren: string[] = [];
    // Fler än kontots tak. Räknades de nekade där vore ägaren ute.
    for (let nr = 0; nr < 60; nr++) svaren.push(await logga(INLOGGNING.scout, FEL, '203.0.113.66'));
    assert.deepEqual([svaren.lastIndexOf('ej_inloggad'), svaren.indexOf('for_manga')], [9, 10]);
    assert.equal(await logga(INLOGGNING.scout, PROVLOSENORD, '203.0.113.66'), 'for_manga');
    assert.equal(await logga(INLOGGNING.scout, PROVLOSENORD, '192.0.2.10'), 'inne');
    klocka.stega(15 * MINUT);
  }
});

test('gissningar från många nät stannar vid femtio på kontot, också när ägaren loggar in emellan', async (t) => {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  const epost = 'chefen@scout.example';
  await db.pool.query("INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES ($1, $2, 'email')", [epost, ID.konton.scout]);
  const webb = db.som('webb');
  const klocka = fastKlocka();
  const logga = inloggning(nyApp(webb, { nu: klocka.nu }));
  await andraNat(webb, ID.konton.scout, 40);
  const gissa = (nr: number): Promise<string> => logga(nr % 2 ? epost : INLOGGNING.scout, FEL, `198.51.100.${nr}`);
  for (let nr = 0; nr < 5; nr++) assert.equal(await gissa(nr), 'ej_inloggad');
  assert.equal(await logga(INLOGGNING.scout), 'inne');
  for (let nr = 5; nr < 10; nr++) assert.equal(await gissa(nr), 'ej_inloggad', `gissning ${41 + nr}`);
  assert.equal(await gissa(10), 'for_manga');
  assert.equal(await logga(epost), 'for_manga');
  assert.equal(await logga(INLOGGNING.aAdmin), 'inne');
  klocka.stega(15 * MINUT);
  assert.equal(await logga(epost), 'inne');
});

test('en spelares misslyckade försök spärrar inte en annan spelare på samma nät', async (t) => {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  const logga = inloggning(nyApp(db.som('webb')));
  for (let nr = 0; nr < 10; nr++) assert.equal(await logga(INLOGGNING.a1.toUpperCase(), FEL), 'ej_inloggad');
  assert.equal(await logga(INLOGGNING.a1), 'for_manga');
  assert.equal(await logga(INLOGGNING.a2), 'inne');
});

test('taket finns kvar i databasen, visar inget namn, säger när det släpper och börjar om efter fönstret', async (t) => {
  const { som } = await nyPglite(t);
  const pool = som('webb');
  const klocka = fastKlocka();
  const rakna = (nyckel = 'namn:scout-admin'): Promise<unknown> => raknaForsok(pool, { tak: 'inloggning.kontonat', nyckel, nu: klocka.nu() });
  const forsta = await Promise.allSettled(Array.from({ length: 11 }, () => rakna()));
  assert.equal(forsta.filter(({ status }) => status === 'fulfilled').length, 10);
  klocka.stega(5 * MINUT);
  await assert.rejects(rakna(), { kod: 'for_manga', status: 429, vanta: 600 });
  assert.doesNotMatch(JSON.stringify((await pool.query('SELECT * FROM identity.login_attempts')).rows), /scout-admin|inloggning/);
  // Fönstret flyttas inte av nya försök.
  klocka.stega(10 * MINUT);
  for (let nr = 0; nr < 10; nr++) await rakna();
  await assert.rejects(rakna(), { kod: 'for_manga', vanta: 900 });
});

test('varje tak räknas för sig, och ett okänt nät får tio gånger så mycket', async (t) => {
  const { som } = await nyPglite(t);
  const pool = som('webb');
  const TAK = {
    'inloggning.konto': [50, 15], 'inloggning.kontonat': [10, 15], 'inloggning.nat': [100, 15],
    'lank.begaran': [3, 15], 'lank.val': [10, 15], 'lank.nat': [10, 15],
    'registrering.skapade': [20, 60], 'registrering.forsok': [60, 60], 'inbjudan.person': [5, 60],
  } as const;
  for (const tak of Object.keys(TAK) as (keyof typeof TAK)[]) {
    const [hogst, minuter] = TAK[tak];
    for (let nr = 0; nr < hogst; nr++) await raknaForsok(pool, { tak, nyckel: 'samma', nu: NU });
    await assert.rejects(raknaForsok(pool, { tak, nyckel: 'samma', nu: NU }), { kod: 'for_manga', vanta: minuter * 60 }, tak);
  }
  const okant = { tak: 'lank.nat', ...natnyckel(null), nu: NU } as const;
  for (let nr = 0; nr < 100; nr++) await raknaForsok(pool, okant);
  await assert.rejects(raknaForsok(pool, okant), nekas('for_manga'));
});

test('ett återlämnat försök ger en plats, men avvisade försök ger aldrig fler platser än taket', async (t) => {
  const { som } = await nyPglite(t);
  const pool = som('webb');
  const rakna = (): ReturnType<typeof raknaForsok> => raknaForsok(pool, { tak: 'lank.begaran', nyckel: 'konto:x', nu: NU });
  const [forsta] = [await rakna(), await rakna(), await rakna()];
  for (let nr = 0; nr < 5; nr++) await assert.rejects(rakna(), nekas('for_manga'));
  // Räknaren står ett steg över taket. Två återlämnade försök ger därför en plats, aldrig två.
  await lamnaTillbaka(pool, forsta);
  await assert.rejects(rakna(), nekas('for_manga'));
  await lamnaTillbaka(pool, forsta);
  await lamnaTillbaka(pool, forsta);
  await rakna();
  await assert.rejects(rakna(), nekas('for_manga'));
  await nollstall(pool, forsta);
  await lamnaTillbaka(pool, forsta);
  await rakna();
  assert.deepEqual((await pool.query('SELECT failures FROM identity.login_attempts')).rows, [{ failures: 1 }]);
});

test('en ström av okända namn stoppas av nätets tak och växer inte i databasen', async (t) => {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  const webb = db.som('webb');
  const app = nyApp(webb);
  const begar = (namn: string): Promise<unknown> => begarNyttLosenord(app, { namn, begaran: fran('192.0.2.7') });
  for (let nr = 0; nr < 10; nr++) await begar(`okand-${nr}`);
  for (let nr = 10; nr < 30; nr++) await assert.rejects(begar(`okand-${nr}`), nekas('for_manga'));
  assert.equal(await antal(webb, 'identity.login_attempts'), 11, 'Tio namn och ett nät.');
});

test('går räkningen inte att skriva nekas inloggningen, och ingen räkning nollställs', async (t) => {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  const webb = db.som('webb');
  const logga = inloggning(nyApp(webb));
  for (let nr = 0; nr < 10; nr++) await logga(INLOGGNING.scout, FEL);
  await db.pool.query('REVOKE INSERT ON identity.login_attempts FROM webb');
  await assert.rejects(
    loggaIn(nyApp(webb), { namn: INLOGGNING.aAdmin, losenord: PROVLOSENORD, ytor: ['operator'], begaran: fran() }),
    { code: '42501' },
  );
  assert.equal(await antal(webb, 'identity.sessions'), 0);
  await db.pool.query('GRANT INSERT ON identity.login_attempts TO webb');
  assert.equal(await logga(INLOGGNING.scout), 'for_manga');
});

test('tolv samtidiga gissningar från två anslutningar ger tio svar och två nej, och taket överlever en ny app', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  const [ena, andra] = [inloggning(nyApp(db.som('webb', { max: 6 }))), inloggning(nyApp(db.som('webb', { max: 6 })))];
  // Fyrtio gissningar är redan gjorda. Varje ny kommer från ett eget nät, så att bara kontots räkning är gemensam.
  await andraNat(db.som('webb'), ID.konton.scout, 40);
  const gissa = (nr: number): Promise<string> => (nr % 2 ? ena : andra)(INLOGGNING.scout, FEL, `198.51.100.${nr}`);
  const svaren = [await gissa(0)];
  // Raden hålls låst tills alla elva står vid den. Den som hade läst räkningen för sig hade då läst samma gamla tal.
  const sparr = await db.admin.connect();
  await sparr.query('BEGIN');
  await sparr.query('SELECT 1 FROM identity.login_attempts FOR UPDATE');
  const samtidiga = Promise.all(Array.from({ length: 11 }, (_, nr) => gissa(nr + 1)));
  let vantar = 0;
  for (const slut = Date.now() + 20_000; vantar < 11 && Date.now() < slut;) {
    vantar = (await db.admin.query<{ antal: number }>(
      "SELECT count(*) AS antal FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
    )).rows[0]!.antal;
  }
  await sparr.query('COMMIT');
  sparr.release();
  assert.equal(vantar, 11);
  svaren.push(...await samtidiga);
  assert.equal(svaren.filter((svar) => svar === 'ej_inloggad').length, 10);
  assert.equal(svaren.filter((svar) => svar === 'for_manga').length, 2);
  assert.equal(await inloggning(nyApp(db.som('webb')))(INLOGGNING.scout), 'for_manga');
});

test('en inloggning som rullas tillbaka räknas ändå', async (t) => {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  const webb = db.som('webb');
  const app = nyApp(webb);
  const logga = (): Promise<unknown> => loggaIn(app, { namn: INLOGGNING.scout, losenord: PROVLOSENORD, ytor: ['scout'], begaran: fran() });
  await db.pool.query('REVOKE INSERT ON identity.sessions FROM webb');
  for (let nr = 0; nr < 10; nr++) await assert.rejects(logga(), { code: '42501' });
  await db.pool.query('GRANT INSERT ON identity.sessions TO webb');
  await assert.rejects(logga(), nekas('for_manga'));
});

test('två samtidiga anrop städar utgångna rader utan att låsa fast sig, och högst hundra var', async (t) => {
  const db = await nyProvdatabas(t);
  await db.admin.query(
    `INSERT INTO identity.login_attempts (key_digest, failures, window_started_at)
     SELECT encode(sha256(nr::text::bytea), 'hex'), 3, $1::timestamptz - make_interval(mins => CASE WHEN nr <= 250 THEN 60 ELSE 59 END)
     FROM generate_series(1, 260) nr`,
    [NU],
  );
  const pooler = [db.som('webb'), db.som('webb')];
  await Promise.all(pooler.map((pool, nr) => raknaForsok(pool, { tak: 'lank.val', nyckel: `ny-${nr}`, nu: NU })));
  assert.equal(await antal(db.admin, 'identity.login_attempts'), 260 - 200 + 2);
  // Ett försök till på samma nyckel växer inte och städar inte. Nästa nya nyckel tar resten, men inte de som gäller än.
  await raknaForsok(pooler[0]!, { tak: 'lank.val', nyckel: 'ny-0', nu: NU });
  assert.equal(await antal(db.admin, 'identity.login_attempts'), 62);
  await raknaForsok(pooler[0]!, { tak: 'lank.val', nyckel: 'ny-2', nu: NU });
  assert.equal(await antal(db.admin, 'identity.login_attempts'), 10 + 3);
});
