// Registreringen från rutt till startkredit, med plånbokens riktiga skapaSpelare och som rollen webb.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Databaspool, type Rad, transaktion } from '@scout/grund-databas';
import { egetBevis, oppen, registreraSpelare, skapaApp, type SkapaSpelare } from '@scout/grund-konton';
import { lasSession } from '@scout/grund-konton/kanal';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur, NU } from '@scout/prov-fixtur';
import { skapaSpelare } from '../konto.ts';
import { spelarkonto } from '../rapport.ts';

const URSPRUNG = 'https://prov.example';
const NYTT = 'ett eget provord 1';

interface Svarat { status: number; kropp: Record<string, unknown>; kakor: string[] }
type Registrera = (namn: string, bolagId: string, skapa?: SkapaSpelare) => Promise<Svarat>;

function registrering(webb: Databaspool): Registrera {
  const app = skapaApp({
    ursprung: URSPRUNG, pool: async () => webb, mejl: null, lankvag: '/v', sidor: [{ vag: '/v', sok: ['t'] }],
    klientadress: () => '192.0.2.1', klocka: () => NU, logg: () => {},
  });
  return async (namn, bolagId, skapa = skapaSpelare) => {
    const rutt = oppen(app, { slag: 'skriv', indata: (ra) => ra as { losenord: string } }, ({ indata, begaran }) =>
      registreraSpelare(app, { ...indata, namn, sprak: 'sv', bolagId, begaran }, skapa));
    const ut = await rutt(new Request(`${URSPRUNG}/api/registrera`, {
      method: 'POST', body: JSON.stringify({ losenord: NYTT }),
      headers: { origin: URSPRUNG, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
    }), { params: Promise.resolve({}) });
    return { status: ut.status, kropp: await ut.json() as Record<string, unknown>, kakor: ut.headers.getSetCookie() };
  };
}
const spar = async (pool: Databaspool): Promise<Rad> => (await pool.query(`SELECT
  (SELECT count(*) FROM identity.accounts) AS konton, (SELECT count(*) FROM identity.account_logins) AS namn,
  (SELECT count(*) FROM identity.sessions) AS sessioner, (SELECT count(*) FROM identity.journal) AS journal,
  (SELECT count(*) FROM play.players) AS spelare, (SELECT count(*) FROM play.ledger) AS rorelser`)).rows[0]!;

test('en registrering ger konto, startkredit, en journalrad och en session i samma transaktion', async (t) => {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  const ut = await registrering(db.som('webb'))('Ny.Spelare', ID.bolag.b);
  assert.deepEqual([ut.status, ut.kropp, ut.kakor.length], [200, { yta: 'player', vyer: [] }, 1]);
  const { rows } = await db.pool.query<{ id: string }>("SELECT account_id AS id FROM identity.account_logins WHERE name_key = 'ny.spelare'");
  const { id } = rows[0]!;
  const facit = async (sql: string): Promise<Rad[]> => (await db.pool.query(sql, [id])).rows;
  assert.deepEqual(await facit('SELECT operator_id, currency, balance_minor, status FROM play.players WHERE id = $1'), [
    { operator_id: ID.bolag.b, currency: 'EUR', balance_minor: 100_000, status: 'active' },
  ]);
  assert.deepEqual(await facit('SELECT kind, amount_minor, balance_after_minor, currency, source_key FROM play.ledger WHERE player_id = $1'), [
    { kind: 'start_credit', amount_minor: 100_000, balance_after_minor: 100_000, currency: 'EUR', source_key: `start_credit:${id}` },
  ]);
  // Spelaren registrerar sig själv och är därför aktören.
  assert.deepEqual(await facit('SELECT operator_id, actor_id, action FROM identity.journal WHERE subject_id = $1::text'), [
    { operator_id: ID.bolag.b, actor_id: id, action: 'player.created' },
  ]);
  assert.deepEqual(await facit('SELECT surface FROM identity.sessions WHERE account_id = $1'), [{ surface: 'player' }]);
  // Spelaren läser sitt eget saldo med sitt eget bevis. Provet faller om konton och plånbok har olika ord för rätten.
  const huvuden = new Headers({ cookie: ut.kakor[0]!.split(';')[0]! });
  const konto = await transaktion(db.som('webb'), async (tx) => {
    const aktor = await lasSession<'player'>(tx, huvuden, { yta: 'player', nu: NU });
    return spelarkonto(tx, egetBevis(tx, aktor!));
  }, { lage: 'las' });
  assert.deepEqual(konto, { id, bolagId: ID.bolag.b, valuta: 'EUR', saldo: 100_000, status: 'active' });
});

test('ett avstängt, ett borttaget och ett okänt bolag ger samma nej, och ingenting sparas', async (t) => {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  await db.pool.query("UPDATE identity.operators SET status = 'removed' WHERE id = $1", [ID.bolag.b]);
  const registrera = registrering(db.som('webb'));
  const fore = await spar(db.pool);
  for (const bolagId of [ID.bolag.avstangt, ID.bolag.b, '00000000-0000-4000-8000-0000000009ff']) {
    const { status, kropp, kakor } = await registrera('ny.spelare', bolagId);
    assert.deepEqual([status, kropp.kod, Object.keys(kropp).sort().join(), kakor], [404, 'saknas', 'begaran,kod', []], bolagId);
  }
  assert.deepEqual(await spar(db.pool), fore);
});

test('ett upptaget namn, eller ett fel efter att spelaren har skapats, lämnar varken konto, startkredit eller session', async (t) => {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  const registrera = registrering(db.som('webb'));
  const fore = await spar(db.pool);
  const upptaget = await registrera('spelare-a1', ID.bolag.b);
  assert.deepEqual([upptaget.status, upptaget.kropp.kod, upptaget.kakor], [409, 'upptaget', []]);
  const halv = await registrera('ny.spelare', ID.bolag.b, async (tx, ny) => {
    await skapaSpelare(tx, ny);
    throw new Error('Provet avbryter.');
  });
  assert.deepEqual([halv.status, halv.kakor], [503, []]);
  assert.deepEqual(await spar(db.pool), fore);
});
