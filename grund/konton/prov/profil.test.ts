// Spelarens egen profil, genom riktiga rutter och som rollen webb.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Databaspool, type Rad, transaktion } from '@scout/grund-databas';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur, NU } from '@scout/prov-fixtur';
import { lasEgenProfil, sparaProfil } from '../profil.ts';
import { lasProfil } from '../regler.ts';
import { lasAktor } from '../session.ts';
import { skyddad } from '../skydd.ts';
import { svar } from '../svar.ts';
import type { Profil } from '../typer.ts';
import { nyApp, sessionskaka, URSPRUNG } from './hjalp.ts';

const SPELARE = ID.spelare.a1;

const kakaFor = (webb: Databaspool, kontoId: string): Promise<string> => sessionskaka(webb, kontoId, 'player');

type Anrop = (metod: 'GET' | 'PATCH', huvuden: Record<string, string>, kropp?: unknown) => Promise<{ status: number; kropp: unknown }>;
/** Samma rutt som ytan skriver: läs, och spara följt av samma läsning. */
function profilrutt(webb: Databaspool): Anrop {
  const app = nyApp(webb);
  const GET = skyddad(app, { slag: 'las', yta: 'player' }, async ({ tx, aktor }) => svar(200, await lasEgenProfil(tx, aktor)));
  const PATCH = skyddad(app, { slag: 'skriv', yta: 'player', indata: lasProfil }, async ({ tx, aktor, indata }) => {
    await sparaProfil(tx, aktor, indata);
    return svar(200, await lasEgenProfil(tx, aktor));
  });
  return async (metod, huvuden, kropp) => {
    const begaran = new Request(`${URSPRUNG}/api/profil`, {
      method: metod,
      headers: { origin: URSPRUNG, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...huvuden },
      ...(metod === 'PATCH' ? { body: JSON.stringify(kropp) } : {}),
    });
    const ut = await (metod === 'GET' ? GET : PATCH)(begaran, { params: Promise.resolve({}) });
    return { status: ut.status, kropp: await ut.json() };
  };
}
const konto = async (pool: Databaspool): Promise<Rad> =>
  (await pool.query('SELECT display_name, locale, epoch FROM identity.accounts WHERE id = $1', [SPELARE])).rows[0]!;

test('profilen är 401 utan session, 422 för ett dåligt värde och sparar bara namn och språk', async (t) => {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  const webb = db.som('webb');
  const profil = profilrutt(webb);
  const cookie = await kakaFor(webb, SPELARE);
  const spelare = async (): Promise<Rad[]> => (await db.pool.query('SELECT * FROM play.players ORDER BY id')).rows;
  const [fore, orort] = [await spelare(), await konto(db.pool)];
  assert.equal((await profil('PATCH', {}, { visningsnamn: 'Bo', sprak: 'sv' })).status, 401);
  for (const kropp of [
    { visningsnamn: 'A', sprak: 'sv' },
    { visningsnamn: 'Bo', sprak: 'de' },
    { visningsnamn: 'Bo\u0001', sprak: 'sv' },
    { visningsnamn: 'B'.repeat(41), sprak: 'en' },
    { visningsnamn: 'Bo' },
    // Saldo och valuta går aldrig att skicka med.
    { visningsnamn: 'Bo', sprak: 'sv', saldo: 1 },
  ]) assert.equal((await profil('PATCH', { cookie }, kropp)).status, 422, JSON.stringify(kropp));
  assert.deepEqual(await konto(db.pool), orort);

  const vantat = { namn: 'spelare-a1', visningsnamn: 'Bo', sprak: 'en' };
  assert.deepEqual(await profil('PATCH', { cookie }, { visningsnamn: '  Bo  ', sprak: 'en' }), { status: 200, kropp: vantat });
  assert.deepEqual(await profil('GET', { cookie }), { status: 200, kropp: vantat }, 'Ett nytt namn loggar inte ut.');
  assert.deepEqual(await konto(db.pool), { display_name: 'Bo', locale: 'en', epoch: 1 });
  assert.deepEqual(await spelare(), fore);
});

test('ett främmande ursprung stoppas innan profilen skrivs', async (t) => {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  const webb = db.som('webb');
  const [profil, cookie, fore] = [profilrutt(webb), await kakaFor(webb, SPELARE), await konto(db.pool)];
  const ut = await profil('PATCH', { cookie, origin: 'https://annan.example' }, { visningsnamn: 'Bo', sprak: 'sv' });
  assert.equal(ut.status, 403);
  assert.deepEqual(await konto(db.pool), fore);
});

test('utan omläsning går profilen varken att läsa eller spara, och en trasig profil når aldrig databasen', async (t) => {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  const webb = db.som('webb');
  const huvuden = new Headers({ cookie: await kakaFor(webb, SPELARE) });
  const aktor = await lasAktor(webb, huvuden, { yta: 'player', nu: NU });
  await assert.rejects(lasEgenProfil(webb, aktor), { kod: 'lagring' });
  await assert.rejects(transaktion(webb, (tx) => lasEgenProfil(tx, aktor)), { kod: 'lagring' });
  await assert.rejects(transaktion(webb, (tx) => sparaProfil(tx, { ...aktor }, { visningsnamn: 'Bo', sprak: 'sv' })), { kod: 'lagring' });
  await assert.rejects(transaktion(webb, (tx) => sparaProfil(tx, aktor, { visningsnamn: 'B', sprak: 'sv' })), { kod: 'ogiltigt' });
  // Ett konto utan valt språk får svenska.
  await db.pool.query('UPDATE identity.accounts SET locale = NULL WHERE id = $1', [SPELARE]);
  assert.equal((await transaktion(webb, (tx) => lasAktor(tx, huvuden, { yta: 'player', nu: NU }).then((ny) => lasEgenProfil(tx, ny)), { lage: 'las' })).sprak, 'sv');
});

test('två samtidiga sparningar av samma profil blir klara utan att låsa fast sig', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInFixtur(db.admin);
  const pooler = [db.som('webb'), db.som('webb')];
  const huvuden = new Headers({ cookie: await kakaFor(pooler[0]!, SPELARE) });
  const spara = async (pool: Databaspool, u: Profil): Promise<void> => {
    const aktor = await lasAktor(pool, huvuden, { yta: 'player', nu: NU });
    await transaktion(pool, (tx) => sparaProfil(tx, aktor, u));
  };
  for (let varv = 0; varv < 10; varv++) {
    await Promise.all(pooler.map((pool, nr) => spara(pool, { visningsnamn: `Spelare ${varv} ${nr}`, sprak: nr ? 'en' : 'sv' })));
  }
  assert.match((await konto(db.admin)).display_name as string, /^Spelare 9 [01]$/);
});
