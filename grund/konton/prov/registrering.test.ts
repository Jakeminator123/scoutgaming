// Registreringen av en spelare, som rollen webb. Plånboken finns inte här, så en ersättare lägger in spelaren.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { inspect } from 'node:util';
import { type Databaspool, type Rad, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, INLOGGNING, laggInFixtur, NU, PROVLOSENORD } from '@scout/prov-fixtur';
import { KontoFel } from '../fel.ts';
import { raknaForsok } from '../forsok.ts';
import { loggaIn } from '../inloggning.ts';
import { skapaInbjudet } from '../lank.ts';
import { natnyckel } from '../nat.ts';
import { registreraSpelare } from '../registrering.ts';
import { bjudInScout } from '../scoutkonton.ts';
import { lasAktor, utfardaSession } from '../session.ts';
import { oppen } from '../skydd.ts';
import type { App, SkapaSpelare, Taknamn } from '../typer.ts';
import { nyApp as provapp, URSPRUNG } from './hjalp.ts';

const NAT = '203.0.113.10';
const NYTT = 'ett eget provord 1';
const MINUT = 60_000;

/** Gör det plånbokens funktion gör i kontots tabeller. webb får bara köra den, aldrig skriva i play.players själv. */
const ERSATTARE = `
  CREATE FUNCTION play.provspelare(ny uuid, bolag uuid, namn text, epost text, visning text, sprak text, salt text, hash text)
  RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
    INSERT INTO identity.accounts (id, role, display_name, locale, password_salt, password_hash)
      VALUES (ny, 'player', visning, sprak, salt, hash);
    INSERT INTO identity.account_logins (name_key, account_id, kind) VALUES (namn, ny, 'name');
    INSERT INTO identity.account_logins (name_key, account_id, kind) SELECT epost, ny, 'email' WHERE epost IS NOT NULL;
    INSERT INTO play.players (id, operator_id, currency) VALUES (ny, bolag, 'SEK');
  $$;
  REVOKE ALL ON FUNCTION play.provspelare(uuid, uuid, text, text, text, text, text, text) FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION play.provspelare(uuid, uuid, text, text, text, text, text, text) TO webb;`;

const skapa: SkapaSpelare = async (tx, ny) => {
  await tx.query('SELECT play.provspelare($1, $2, $3, $4, $5, $6, $7, $8)', [
    ny.spelarId, ny.bolagId, ny.namnnyckel, ny.epost, ny.visningsnamn, ny.sprak, ny.losenord.salt, ny.losenord.hash,
  ]);
  return { spelarId: ny.spelarId, skapad: true };
};
const nyApp = (pool: Databaspool, nu: () => Date = () => NU): App =>
  provapp(pool, { klientadress: (begaran) => begaran.headers.get('x-provadress'), klocka: nu });

interface Svarat { status: number; kropp: Record<string, unknown>; kakor: string[]; vanta: string | null }
interface Val { losenord?: string; adress?: string | null; skapa?: SkapaSpelare; huvuden?: Record<string, string> }
type Registrera = (namn: string, val?: Val) => Promise<Svarat>;

function lasUppgifter(ra: unknown): { namn: string; losenord: string } | null {
  const { namn, losenord } = ra as Record<string, unknown>;
  return typeof namn === 'string' && typeof losenord === 'string' ? { namn, losenord } : null;
}
const registrering = (app: App): Registrera => async (namn, val = {}) => {
  const rutt = oppen(app, { slag: 'skriv', indata: lasUppgifter }, ({ indata, begaran }) =>
    registreraSpelare(app, { ...indata, sprak: 'sv', bolagId: ID.bolag.a, begaran }, val.skapa ?? skapa));
  const adress = val.adress === undefined ? NAT : val.adress;
  const ut = await rutt(new Request(`${URSPRUNG}/api/registrera`, {
    method: 'POST',
    headers: {
      origin: URSPRUNG, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json',
      ...(adress === null ? {} : { 'x-provadress': adress }), ...val.huvuden,
    },
    body: JSON.stringify({ namn, losenord: val.losenord ?? NYTT }),
  }), { params: Promise.resolve({}) });
  return {
    status: ut.status, kropp: await ut.json() as Record<string, unknown>,
    kakor: ut.headers.getSetCookie(), vanta: ut.headers.get('retry-after'),
  };
};
const nekat = (ut: Svarat, status: number, kod: string, om?: string): void => {
  assert.deepEqual([ut.status, ut.kropp.kod, Object.keys(ut.kropp).sort().join()], [status, kod, 'begaran,kod'], om);
  assert.deepEqual(ut.kakor, []);
};
async function prov(t: TestContext): Promise<{ admin: Databaspool; webb: Databaspool }> {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  for (const sats of ERSATTARE.split(/(?<=;)\n(?= {2}(?:REVOKE|GRANT))/)) await db.pool.query(sats);
  return { admin: db.pool, webb: db.som('webb') };
}
/** Allt som en registrering kan lämna efter sig. */
const spar = async (pool: Databaspool): Promise<Rad> => (await pool.query(`SELECT
  (SELECT count(*) FROM identity.accounts) AS konton, (SELECT count(*) FROM identity.account_logins) AS namn,
  (SELECT count(*) FROM play.players) AS spelare, (SELECT count(*) FROM identity.sessions) AS sessioner`)).rows[0]!;

test('en ny spelare är inloggad direkt, och lösenordet finns bara som avtryck', async (t) => {
  const { admin, webb } = await prov(t);
  const app = nyApp(webb);
  const ut = await registrering(app)(' Ny.Spelare ');
  assert.deepEqual([ut.status, ut.kropp], [200, { yta: 'player', vyer: [] }]);
  assert.match(ut.kakor.join(), /^__Host-spelare=[^;]+;.*HttpOnly/);
  const aktor = await lasAktor(webb, new Headers({ cookie: ut.kakor[0]!.split(';')[0]! }), { yta: 'player', nu: NU });
  assert.equal(aktor.namn, 'ny.spelare');
  const { rows } = await admin.query(
    `SELECT a.role, a.locale, p.operator_id, l.name_key, a.password_hash, to_jsonb(a)::text AS allt FROM identity.accounts a
     JOIN play.players p USING (id) JOIN identity.account_logins l ON l.account_id = a.id WHERE a.id = $1`, [aktor.kontoId],
  );
  const { password_hash: hash, allt, ...rad } = rows[0]!;
  assert.deepEqual(rad, { role: 'player', locale: 'sv', operator_id: ID.bolag.a, name_key: 'ny.spelare' });
  assert.match(hash as string, /^[0-9a-f]{128}$/);
  assert.equal((allt as string).includes(NYTT), false);
  const inne = await loggaIn(app, { namn: 'NY.SPELARE', losenord: NYTT, ytor: ['player'], begaran: new Request(URSPRUNG) });
  assert.equal(inne.status, 200);
});

test('ett upptaget namn, också personalens, och uppgifter som inte duger ger inget konto', async (t) => {
  const { admin, webb } = await prov(t);
  const registrera = registrering(nyApp(webb));
  const fore = await spar(admin);
  for (const namn of [INLOGGNING.a1.toUpperCase(), INLOGGNING.scout, INLOGGNING.bAdmin]) nekat(await registrera(namn), 409, 'upptaget', namn);
  const ingen: SkapaSpelare = () => assert.fail('Uppgifterna skulle ha stoppats före databasen.');
  for (const [namn, losenord] of [
    ['ny2', 'x'.repeat(11)], ['ny2', 'x'.repeat(129)], ['ny2', `${'x'.repeat(12)}\n`],
    ['ab', NYTT], ['-ny', NYTT], ['åsa', NYTT], ['n'.repeat(33), NYTT], ['ny@bolag.example', NYTT],
  ] as const) nekat(await registrera(namn, { losenord, skapa: ingen }), 422, 'ogiltigt', namn);
  nekat(await registrera('ny2', { skapa: ingen, huvuden: { origin: 'https://annan.example' } }), 403, 'nekad');
  assert.deepEqual(await spar(admin), fore);
});

test('varje nät har ett tak per timme, som aldrig stoppar en inloggning eller ett annat nät', async (t) => {
  const { admin, webb } = await prov(t);
  let nu = NU;
  const app = nyApp(webb, () => nu);
  const registrera = registrering(app);
  const fyll = async (tak: Taknamn, adress: string | null, antal: number): Promise<void> => {
    for (let nr = 0; nr < antal; nr++) await raknaForsok(webb, { tak, ...natnyckel(adress), nu });
  };
  const ok = async (namn: string, adress: string | null): Promise<void> => assert.equal((await registrera(namn, { adress })).status, 200, namn);

  await fyll('registrering.skapade', NAT, 19);
  nekat(await registrera(INLOGGNING.a1), 409, 'upptaget');
  await ok('kontor-20', NAT); // Ett nej tar ingen plats bland de tjugo.
  nu = new Date(NU.getTime() + MINUT);
  const stopp = await registrera('kontor-21');
  nekat(stopp, 429, 'for_manga');
  assert.equal(stopp.vanta, String(59 * 60));
  const huvuden = { 'x-provadress': NAT };
  const inne = await loggaIn(app, { namn: INLOGGNING.a1, losenord: PROVLOSENORD, ytor: ['player'], begaran: new Request(URSPRUNG, { headers: huvuden }) });
  assert.equal(inne.status, 200);
  await ok('hemma-1', '198.51.100.20');

  // En /64 är ett nät, vilken adress maskinen än använder.
  await fyll('registrering.skapade', '2001:db8:1:2::1', 20);
  nekat(await registrera('sex-1', { adress: '2001:db8:1:2:ffff::9' }), 429, 'for_manga');
  await ok('sex-2', '2001:db8:1:3::1');

  // Varje försök räknas, så att ingen prövar sig fram bland namnen.
  await fyll('registrering.forsok', '192.0.2.1', 59);
  nekat(await registrera(INLOGGNING.a1, { adress: '192.0.2.1' }), 409, 'upptaget');
  nekat(await registrera(INLOGGNING.a1, { adress: '192.0.2.1' }), 429, 'for_manga');

  // Alla utan läsbar adress delar på ett tio gånger så stort tak.
  await fyll('registrering.skapade', null, 199);
  await ok('okand-200', null);
  nekat(await registrera('okand-201', { adress: null }), 429, 'for_manga');

  nu = new Date(NU.getTime() + 60 * MINUT);
  await ok('kontor-nasta-timme', NAT);
  assert.equal((await spar(admin)).spelare, 8 + 5);
});

test('ett fel efter att spelaren har skapats lämnar varken konto, namn, spelare eller session', async (t) => {
  const { admin, webb } = await prov(t);
  const registrera = registrering(nyApp(webb));
  const fore = await spar(admin);
  const faller: SkapaSpelare = async (tx, ny) => {
    await skapa(tx, ny);
    throw new Error('HEMLIG text ur databasen');
  };
  nekat(await registrera('halv-1', { skapa: faller }), 503, 'lagring');
  assert.deepEqual(await spar(admin), fore);
  // Sessionen är det sista som skrivs.
  await admin.query(`CREATE FUNCTION identity.provfel() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'HEMLIG'; END $$`);
  await admin.query('CREATE TRIGGER provfel BEFORE INSERT ON identity.sessions FOR EACH ROW EXECUTE FUNCTION identity.provfel()');
  const ut = await registrera('halv-2');
  assert.equal(ut.status, 503);
  assert.deepEqual(ut.kakor, []);
  assert.doesNotMatch(JSON.stringify(ut.kropp), /HEMLIG/);
  assert.deepEqual(await spar(admin), fore);
  await admin.query('DROP TRIGGER provfel ON identity.sessions');
  assert.equal((await registrera('halv-2')).status, 200, 'Namnet är ledigt igen.');
});

test('en spelare som redan fanns loggar aldrig in någon, och plånbokens nej går igenom', async (t) => {
  const { admin, webb } = await prov(t);
  const registrera = registrering(nyApp(webb));
  const fore = await spar(admin);
  for (const [skapad, spelarId] of [[false, ID.spelare.a1], [true, ID.spelare.a1], [false, null]] as const) {
    nekat(await registrera('ny-spelare', { skapa: async (_tx, ny) => ({ skapad, spelarId: spelarId ?? ny.spelarId }) }), 409, 'upptaget');
  }
  class Spelarfel extends SakertFel {}
  nekat(await registrera('ny-spelare', { skapa: () => Promise.reject(new Spelarfel('saknas', 404)) }), 404, 'saknas');
  assert.deepEqual(await spar(admin), fore);
});

test('två som tar samma namn samtidigt, som spelare, bolagskonto och Scoutkonto: en vinner och den andra får upptaget', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  await db.admin.query(ERSATTARE);
  const [ena, andra] = [db.som('webb'), db.som('webb')];
  const { kaka } = await transaktion(ena, (tx) => utfardaSession(tx, { kontoId: ID.konton.scout, yta: 'scout', nu: NU }));
  const scout = await lasAktor(ena, new Headers({ cookie: kaka.split(';')[0]! }), { yta: 'scout', vy: 'valfri', nu: NU });

  // Ett spelarnamn har aldrig @, så spelaren tar det omstridda namnet som sin e-post.
  type Ta = (pool: Databaspool, namn: string, nr: number, efter: () => Promise<void>) => Promise<unknown>;
  const iTransaktion = (gor: (tx: Tx, namn: string) => Promise<unknown>): Ta => (pool, namn, _nr, efter) =>
    transaktion(pool, async (tx) => { await gor(tx, namn); await efter(); });
  const SATT: Readonly<Record<string, Ta>> = {
    spelare: (pool, namn, nr, efter) => registreraSpelare(
      nyApp(pool), { namn: `spelare-${nr}`, losenord: NYTT, sprak: 'sv', bolagId: ID.bolag.a, begaran: new Request(URSPRUNG) },
      async (tx, ny) => { const ut = await skapa(tx, { ...ny, epost: namn }); await efter(); return ut; },
    ),
    bolagskonto: iTransaktion((tx, epost) => skapaInbjudet(tx, { epost, roll: 'operator', skapadAv: ID.konton.scout, nu: NU })),
    scoutkonto: iTransaktion((tx, epost) => bjudInScout(tx, scout, { epost, roll: 'admin' }, async () => {})),
  };
  /** Den första sparar inte förrän den andra väntar på den. */
  const tillsNagonVantar = async (): Promise<void> => {
    for (const slut = Date.now() + 20_000; Date.now() < slut;) {
      const { rows } = await db.admin.query<{ antal: number }>(
        "SELECT count(*) AS antal FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
      );
      if (rows[0]!.antal > 0) return;
    }
    throw new Error('Ingen väntade på namnet.');
  };
  let nr = 0;
  for (const [forst, taForst] of Object.entries(SATT)) {
    for (const [sedan, taSedan] of Object.entries(SATT)) {
      const om = `${forst} före ${sedan}`;
      const namn = `omstritt-${++nr}@prov.example`;
      const fore = await spar(db.admin);
      let tagen = (): void => {};
      const harTagit = new Promise<void>((klar) => { tagen = klar; });
      const vinnare = taForst(ena, namn, nr * 2, async () => { tagen(); await tillsNagonVantar(); });
      await Promise.race([harTagit, vinnare]);
      const forlorare = taSedan(andra, namn, nr * 2 + 1, async () => {});
      const [vann, forlorade] = await Promise.allSettled([vinnare, forlorare]);
      assert.equal(vann.status, 'fulfilled', om);
      assert.equal(forlorade.status, 'rejected', om);
      const fel: unknown = forlorade.reason;
      assert.ok(fel instanceof KontoFel, om);
      assert.deepEqual([fel.kod, fel.message, fel.status], ['upptaget', 'upptaget', 409], om);
      assert.doesNotMatch(inspect(fel), /duplicate|account_logins|omstritt/, om);
      const spelare = forst === 'spelare' ? 1 : 0;
      const antal = fore as Record<string, number>;
      assert.deepEqual(await spar(db.admin), {
        konton: antal.konton! + 1, namn: antal.namn! + 1 + spelare, spelare: antal.spelare! + spelare, sessioner: antal.sessioner! + spelare,
      }, om);
    }
  }
});
