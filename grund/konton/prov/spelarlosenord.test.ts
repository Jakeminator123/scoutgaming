// Scout sätter en spelares lösenord, som rollen webb.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Databaspool, type Rad, transaktion } from '@scout/grund-databas';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, INLOGGNING, laggInFixtur, laggInRunda, NU, PROVLOSENORD } from '@scout/prov-fixtur';
import { lasOmAktor } from '../aktor.ts';
import { loggaIn } from '../inloggning.ts';
import { lasAktor } from '../session.ts';
import { skyddad } from '../skydd.ts';
import { sattSpelarlosenord } from '../spelarlosenord.ts';
import { svar } from '../svar.ts';
import type { App, Journalrad, SpelarAktor } from '../typer.ts';
import { nyApp, sessionskaka, URSPRUNG } from './hjalp.ts';

const NYTT = 'ett nytt provord 1';
const RUNDA = '00000000-0000-4000-8000-000000000901';

const kakaFor = async (pool: Databaspool, kontoId: string, yta: 'scout' | 'player'): Promise<Headers> =>
  new Headers({ cookie: await sessionskaka(pool, kontoId, yta) });
type Indata = Parameters<typeof sattSpelarlosenord>[2];
type Anropa = (u: Indata, huvuden: Headers) => Promise<{ status: number; text: string; kod: unknown }>;
/** Rutten som ytan skriver den. */
function losenordsrutt(app: App, rader: Journalrad[]): Anropa {
  const rutt = skyddad(app, { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'spelare.losenord', indata: (ra) => ra as Indata },
    async ({ tx, aktor, indata }) => {
      await sattSpelarlosenord(tx, aktor, indata, async (_tx, rad) => { rader.push(rad); });
      return svar(200, { ok: true });
    });
  return async (u, huvuden) => {
    const ut = await rutt(new Request(`${URSPRUNG}/api/spelare/losenord`, {
      method: 'POST', body: JSON.stringify(u),
      headers: { origin: URSPRUNG, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', cookie: huvuden.get('cookie') ?? '' },
    }), { params: Promise.resolve({}) });
    const text = await ut.text();
    return { status: ut.status, text, kod: (JSON.parse(text) as { kod?: unknown }).kod };
  };
}
const kod = (lofte: Promise<unknown>): Promise<unknown> => lofte.then(() => 'inne', (fel: { kod: string }) => fel.kod);
const rader = async (pool: Databaspool, sql: string): Promise<Rad[]> => (await pool.query(sql)).rows;

test('ett nytt lösenord loggar ut spelaren överallt, och saldo, huvudbok och runda är orörda', async (t) => {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  await laggInRunda(db.pool, { id: RUNDA, bord: ID.bord.oppet });
  const webb = db.som('webb');
  const app = nyApp(webb);
  const journal: Journalrad[] = [];
  const pengar = async (): Promise<Rad[][]> => {
    const ut: Rad[][] = [];
    for (const tabell of ['players', 'ledger', 'rounds', 'tables', 'wallet_reservations']) ut.push(await rader(db.pool, `SELECT to_jsonb(r)::text FROM play.${tabell} r ORDER BY 1`));
    return ut;
  };
  const [spelare, telefon, annan] = [
    await kakaFor(webb, ID.spelare.a1, 'player'), await kakaFor(webb, ID.spelare.a1, 'player'), await kakaFor(webb, ID.spelare.a2, 'player'),
  ];
  const fore = await pengar();
  const chef = await kakaFor(webb, ID.konton.scout, 'scout');
  const ut = await losenordsrutt(app, journal)({ kontoId: ID.spelare.a1, losenord: NYTT, skal: ' Spelaren bad om det ' }, chef);
  assert.deepEqual([ut.status, ut.text], [200, '{"ok":true}']);
  assert.deepEqual(await pengar(), fore);

  const las = (huvuden: Headers): Promise<unknown> => kod(lasAktor(webb, huvuden, { yta: 'player', nu: NU }));
  assert.deepEqual([await las(spelare), await las(telefon), await las(annan)], ['ej_inloggad', 'ej_inloggad', 'inne']);
  assert.deepEqual(await rader(db.pool, `SELECT 1 FROM identity.sessions WHERE account_id = '${ID.spelare.a1}'`), []);
  const logga = (losenord: string): Promise<unknown> =>
    kod(loggaIn(app, { namn: INLOGGNING.a1, losenord, ytor: ['player'], begaran: new Request(URSPRUNG) }));
  assert.deepEqual([await logga(PROVLOSENORD), await logga(NYTT)], ['ej_inloggad', 'inne']);

  const { aktor, ...rad } = journal[0]!;
  assert.equal(journal.length, 1);
  assert.equal(aktor.kontoId, ID.konton.scout);
  assert.deepEqual(rad, {
    operatorId: null, handling: 'player.password', slag: 'account', id: ID.spelare.a1, fore: null, efter: null,
    detalj: { skal: 'Spelaren bad om det' }, requestId: aktor.begaran,
  });
  assert.equal(JSON.stringify(journal).includes(NYTT), false);
});

test('ett ogiltigt, okänt eller stängt val ändrar varken lösenord eller sessioner, och en spelares kaka räcker inte', async (t) => {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  const webb = db.som('webb');
  const app = nyApp(webb);
  const journal: Journalrad[] = [];
  const anropa = losenordsrutt(app, journal);
  const [chef, spelare] = [await kakaFor(webb, ID.konton.scout, 'scout'), await kakaFor(webb, ID.spelare.a1, 'player')];
  await kakaFor(webb, ID.spelare.a2, 'player');
  await db.pool.query("UPDATE play.players SET status = 'closed' WHERE id = $1", [ID.spelare.b1]);
  const bild = async (): Promise<Rad[]> => rader(db.pool, `SELECT to_jsonb(a)::text AS rad FROM identity.accounts a
    UNION ALL SELECT to_jsonb(s)::text FROM identity.sessions s ORDER BY 1`);
  const fore = await bild();
  const ratt = { kontoId: ID.spelare.a1, losenord: NYTT, skal: 'Provet' };
  for (const [andrat, status, vantad] of [
    [{ losenord: 'x'.repeat(11) }, 422, 'ogiltigt'], [{ losenord: 'x'.repeat(129) }, 422, 'ogiltigt'], [{ losenord: '' }, 422, 'ogiltigt'],
    [{ skal: ' ' }, 422, 'ogiltigt'], [{ skal: 'x'.repeat(501) }, 422, 'ogiltigt'], [{ skal: 'rad\nbyte' }, 422, 'ogiltigt'],
    [{ kontoId: RUNDA }, 404, 'saknas'], [{ kontoId: 'inte-ett-id' }, 404, 'saknas'],
    // Personalens lösenord sätts aldrig härifrån.
    [{ kontoId: ID.konton.scout }, 404, 'saknas'], [{ kontoId: ID.konton.aAdmin }, 404, 'saknas'],
    [{ kontoId: ID.spelare.b1 }, 409, 'stangt'],
  ] as const) {
    const ut = await anropa({ ...ratt, ...andrat }, chef);
    assert.deepEqual([ut.status, ut.kod], [status, vantad], JSON.stringify(andrat));
  }
  assert.equal((await anropa(ratt, spelare)).status, 401);
  assert.deepEqual(await bild(), fore);
  assert.deepEqual(journal, []);
});

test('bytet väntar på spelarens pågående kommando, och nästa kommando nekas', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  const [spelserver, webb] = [db.som('spelserver'), db.som('webb')];
  const huvuden = await kakaFor(webb, ID.spelare.a1, 'player');
  const spelare: SpelarAktor = await lasAktor(spelserver, huvuden, { yta: 'player', nu: NU });
  const chef = await lasAktor(webb, await kakaFor(webb, ID.konton.scout, 'scout'), { yta: 'scout', vy: 'chef', nu: NU });
  const [igang, slapp] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const kommando = transaktion(spelserver, async (tx) => {
    await lasOmAktor(tx, spelare);
    igang.resolve();
    await slapp.promise;
  });
  await Promise.race([igang.promise, kommando]);
  let klart = false;
  const byte = transaktion(webb, (tx) => sattSpelarlosenord(tx, chef, { kontoId: ID.spelare.a1, losenord: NYTT, skal: 'Provet' }, async () => {}))
    .finally(() => { klart = true; });
  for (const slut = Date.now() + 1000; Date.now() < slut && !klart;) await db.admin.query('SELECT pg_sleep(0.05)');
  assert.equal(klart, false);
  slapp.resolve();
  await kommando;
  await byte;
  assert.equal(await kod(transaktion(spelserver, (tx) => lasOmAktor(tx, spelare))), 'ej_inloggad');
});
