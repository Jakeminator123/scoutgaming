// Spelserverns kanal: sessionen och skyddet, som rollerna som kör den.
import assert from 'node:assert/strict';
import test, { after, type TestContext } from 'node:test';
import { type Databaspool, type Las, type Roll, transaktion, type Tx } from '@scout/grund-databas';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur, NU } from '@scout/prov-fixtur';
import { nyNyckel } from '../kaka.ts';
import { gallerAnnu, lasSession, oppen, provaUnderLas, skyddad } from '../kanal.ts';
import { stangSessioner } from '../session.ts';
import type { Aktor, Kanalkrav } from '../typer.ts';
import { sessionskaka, URSPRUNG } from './hjalp.ts';

const LASER: readonly Roll[] = ['webb', 'studio', 'spelserver'];
const sqlfel = new Error('hemlig adress');

const db = await nyPglite({ after } as unknown as TestContext);
await laggInFixtur(db.pool);

const kaka = (kontoId: string, yta: 'scout' | 'operator' | 'player'): Promise<string> => sessionskaka(db.som('webb'), kontoId, yta);
const spelarkaka = (): Promise<string> => kaka(ID.spelare.a1, 'player');
const lasSpelare = (las: Las, cookie: string) => lasSession<'player'>(las, new Headers({ cookie }), { yta: 'player', nu: NU });
async function spelare(): Promise<Aktor> {
  return (await lasSpelare(db.som('spelserver'), await spelarkaka()))!;
}
const stang = (aktor: Aktor): Promise<void> => transaktion(db.som('webb'), (tx) => stangSessioner(tx, { session: aktor.session }));
/** Räknar satserna. trasig: databasen svarar med ett fel. */
function inspelad(pool: Databaspool, trasig = false): { las: Las; satser: string[] } {
  const satser: string[] = [];
  return {
    satser,
    las: {
      async query(sql, varden) {
        satser.push(sql);
        if (trasig) throw sqlfel;
        return pool.query(sql, varden);
      },
    },
  };
}

// account-credentials:255
test('en tvetydig eller trasig kaka når aldrig databasen, och en omläsning ser raden som den är nu', async () => {
  const cookie = await spelarkaka();
  const { las, satser } = inspelad(db.som('spelserver'));
  for (const trasig of [
    '', `${cookie}; ${cookie}`, `__Host-spelare=trasig; ${cookie}`, `${cookie}; __Host-spelare=`, `${cookie}; __Host-spelare`,
    `${cookie}x`, cookie.replace('__Host-spelare', '__Host-bolag'),
  ]) assert.equal(await lasSpelare(las, trasig), null, trasig);
  assert.deepEqual(satser, []);

  const aktor = (await lasSpelare(las, `annan=kaka; ${cookie}`))!;
  assert.deepEqual([aktor.slag, aktor.kontoId, aktor.gallerTill], ['player', ID.spelare.a1, new Date(NU.getTime() + 24 * 3_600_000)]);
  assert.equal(satser.length, 1, 'Tiden kommer ur samma rad som prövades.');
  for (const falsk of [{ ...aktor }, { ...aktor, session: 'a'.repeat(64) }]) await assert.rejects(gallerAnnu(las, falsk), { kod: 'lagring' });
  assert.equal(satser.length, 1);

  assert.equal(await gallerAnnu(las, aktor), true);
  await db.pool.query("UPDATE identity.sessions SET created_at = now() - interval '2 hours', last_used_at = now() - interval '2 hours', expires_at = now() - interval '1 hour' WHERE digest = $1", [aktor.session]);
  assert.equal(await gallerAnnu(las, aktor), false, 'utgången');
  await stang(aktor);
  assert.equal(await gallerAnnu(las, aktor), false, 'borttagen');
  assert.equal(await lasSpelare(las, cookie), null);
  assert.equal(await lasSpelare(las, `__Host-spelare=${nyNyckel()}`), null, 'okänd');
});

// account-credentials:286
test('ett databasfel kastas vidare och blir aldrig utloggad', async () => {
  const cookie = await spelarkaka();
  const aktor = (await lasSpelare(db.som('spelserver'), cookie))!;
  const { las } = inspelad(db.som('spelserver'), true);
  const samma = (fel: unknown): boolean => fel === sqlfel;
  await assert.rejects(lasSpelare(las, cookie), samma);
  await assert.rejects(gallerAnnu(las, aktor), samma);
  await transaktion(db.som('spelserver'), async (tx) => {
    const trasig: Tx = { lage: tx.lage, query: las.query };
    await assert.rejects(provaUnderLas(trasig, aktor), samma);
  });
});

test('webb, studio och spelserver läser sessionen och prövar den under lås', async () => {
  for (const roll of LASER) {
    const pool = db.som(roll);
    const aktor = (await lasSpelare(pool, await spelarkaka()))!;
    assert.equal(aktor.kontoId, ID.spelare.a1, roll);
    assert.equal(await transaktion(pool, (tx) => provaUnderLas(tx, aktor)), true, roll);
    assert.equal(await gallerAnnu(pool, aktor), true, roll);
    const scout = await lasSession<'scout'>(pool, new Headers({ cookie: await kaka(ID.konton.scout, 'scout') }), { yta: 'scout', vy: 'utvecklare', nu: NU });
    assert.deepEqual([scout?.slag, scout?.vy], ['scout', 'utvecklare'], roll);
  }
});

test('en återkallad session ger false under lås och i en öppen kanal', async () => {
  const pool = db.som('spelserver');
  const [en, annan] = [await spelare(), await spelare()];
  await stang(en);
  assert.equal(await transaktion(pool, (tx) => provaUnderLas(tx, en)), false);
  assert.equal(await gallerAnnu(pool, en), false);
  assert.equal(await gallerAnnu(pool, annan), true, 'spelarens andra session lever');
  await db.pool.query("UPDATE play.players SET status = 'blocked' WHERE id = $1", [ID.spelare.a1]);
  assert.equal(await transaktion(pool, (tx) => provaUnderLas(tx, annan)), false);
  assert.equal(await gallerAnnu(pool, annan), false);
  await db.pool.query("UPDATE play.players SET status = 'active' WHERE id = $1", [ID.spelare.a1]);
});

test('prövningen under lås kräver en skrivande transaktion, och den öppna kanalen tar inget lås', async () => {
  const pool = db.som('spelserver');
  const aktor = await spelare();
  await assert.rejects(transaktion(pool, (tx) => provaUnderLas(tx, aktor), { lage: 'las' }), { kod: 'lagring' });
  await assert.rejects(provaUnderLas(pool as unknown as Tx, aktor), { kod: 'lagring' });
  const { las, satser } = inspelad(pool);
  await transaktion(pool, async (tx) => {
    const medSpar: Tx = { lage: tx.lage, query: (sql, varden) => { satser.push(sql); return tx.query(sql, varden); } };
    assert.equal(await gallerAnnu(medSpar, aktor), true);
    assert.doesNotMatch(satser.join('\n'), /FOR (?:SHARE|NO KEY)/);
    satser.length = 0;
    assert.equal(await provaUnderLas(medSpar, aktor), true);
    assert.equal(satser.filter((sql) => /FOR SHARE/.test(sql)).length, 2, 'kontot och sessionen');
  });
  const stoppad = AbortSignal.abort(new Error('avbrutet'));
  satser.length = 0;
  await assert.rejects(provaUnderLas({ lage: 'skriv', query: las.query }, aktor, { avbryt: stoppad }), { message: 'avbrutet' });
  assert.deepEqual(satser, []);
});

test('spelservern och studion läser varken lösenord eller länkar och ändrar inte roll, status eller epok', async () => {
  const nekat = { code: '42501' };
  for (const roll of ['spelserver', 'studio'] as const) {
    const pool = db.som(roll);
    for (const sql of [
      'SELECT password_hash FROM identity.accounts', 'SELECT password_salt FROM identity.accounts', 'SELECT * FROM identity.accounts',
      'SELECT digest FROM identity.account_tokens', 'SELECT name_key FROM identity.account_logins', 'SELECT failures FROM identity.login_attempts',
      "UPDATE identity.accounts SET role = 'admin'", "UPDATE identity.accounts SET status = 'active'", 'UPDATE identity.accounts SET epoch = epoch + 1',
      'UPDATE identity.accounts SET (password_salt, password_hash) = (NULL, NULL)', 'DELETE FROM identity.sessions',
      'UPDATE identity.sessions SET expires_at = expires_at', "INSERT INTO identity.sessions (digest) VALUES ('a')",
    ]) await assert.rejects(pool.query(sql), nekat, `${roll}: ${sql}`);
  }
});

// Skyddet ------------------------------------------------------------------------------------------------------

const EGET = { origin: URSPRUNG, 'sec-fetch-site': 'same-origin' };
type Slappt = { status: number; kod: unknown; kropp: string; slapptes: Aktor[]; logg: string[]; satser: string[] };
async function kommando(krav: Kanalkrav, huvuden: Record<string, string>, val: { method?: string; trasig?: boolean; fel?: Error } = {}): Promise<Slappt> {
  const { las, satser } = inspelad(db.som('spelserver'), val.trasig);
  const [slapptes, logg]: [Aktor[], string[]] = [[], []];
  const verk = skyddad(
    { pool: { ...las, connect: () => assert.fail('Kanalen öppnar ingen transaktion.'), end: async () => {} }, ursprung: URSPRUNG, klocka: () => NU, logg: (rad) => logg.push(rad) },
    krav,
    async (aktor) => {
      slapptes.push(aktor);
      if (val.fel) throw val.fel;
      return Response.json({ kod: 'gick' });
    },
  );
  const svar = await verk(new Request(`${URSPRUNG}/ws`, { method: val.method ?? 'GET', headers: huvuden }));
  const kropp = await svar.text();
  return { status: svar.status, kod: (JSON.parse(kropp) as { kod: unknown }).kod, kropp, slapptes, logg, satser };
}

test('spelarens kommando kräver eget origin, också för en GET, och når annars inte databasen', async () => {
  const cookie = await spelarkaka();
  const krav = { yta: 'player' } as const;
  for (const method of ['GET', 'POST']) {
    const { origin, ...utan } = EGET;
    for (const huvuden of [utan, {}, { ...EGET, origin: 'https://annan.example' }, { ...EGET, origin: 'null' }, { origin, 'sec-fetch-site': 'same-site' }]) {
      const nej = await kommando(krav, { ...huvuden, cookie }, { method });
      assert.deepEqual([nej.status, nej.kod, nej.slapptes, nej.satser, nej.logg], [403, 'nekad', [], [], []], `${method} ${JSON.stringify(huvuden)}`);
    }
    const ja = await kommando(krav, { ...EGET, cookie }, { method });
    assert.deepEqual([ja.status, ja.slapptes[0]?.kontoId], [200, ID.spelare.a1]);
  }
  const utloggad = await kommando(krav, EGET);
  assert.deepEqual([utloggad.status, utloggad.kod, utloggad.slapptes], [401, 'ej_inloggad', []]);
});

test('Scouts kommando kräver ytan, vyn och rätten', async () => {
  const cookie = await kaka(ID.konton.scout, 'scout');
  const chef = { yta: 'scout', vy: 'chef', ratt: 'skobevis.lasa' } as const;
  const ja = await kommando(chef, { cookie });
  assert.deepEqual([ja.status, ja.slapptes[0]?.slag], [200, 'scout'], 'en läsning behöver inget origin');
  const nekade: readonly (readonly [Kanalkrav, string])[] = [
    [{ ...chef, ratt: 'spel.publicera' }, cookie],
    [{ yta: 'scout', vy: 'chef' } as unknown as Kanalkrav, cookie],
  ];
  for (const [krav, inne] of nekade) {
    const nej = await kommando(krav, { cookie: inne });
    assert.deepEqual([nej.status, nej.kod, nej.slapptes], [403, 'nekad', []], JSON.stringify(krav));
  }
  assert.equal((await kommando(chef, { cookie: await spelarkaka() })).status, 401, 'spelarens kaka');
  assert.equal((await kommando(chef, { cookie }, { method: 'POST' })).status, 403, 'en skrivning utan origin');
  await db.pool.query("UPDATE identity.accounts SET role = 'developer' WHERE id = $1", [ID.konton.scout]);
  const utvecklare = await kaka(ID.konton.scout, 'scout');
  assert.equal((await kommando(chef, { cookie: utvecklare })).status, 403, 'vyn saknas');
  assert.equal(await lasSession<'scout'>(db.som('webb'), new Headers({ cookie: utvecklare }), { yta: 'scout', vy: 'chef', nu: NU }).catch((fel: { kod?: string }) => fel.kod), 'nekad');
  await db.pool.query("UPDATE identity.accounts SET role = 'admin' WHERE id = $1", [ID.konton.scout]);
});

test('bolagets kommando släpper bara in bolagets egen kaka, och prövar inte medlemskapet', async () => {
  const krav = { yta: 'operator' } as const;
  const cookie = await kaka(ID.konton.aLasare, 'operator');
  for (const huvuden of [{}, EGET]) {
    const ja = await kommando(krav, { ...huvuden, cookie });
    assert.deepEqual([ja.status, ja.slapptes.map(({ slag, kontoId }) => [slag, kontoId])], [200, [['operator', ID.konton.aLasare]]], 'en läsning behöver inget origin');
  }
  const [spelarens, scouts] = [await spelarkaka(), await kaka(ID.konton.scout, 'scout')];
  // Samma nyckel under bolagets namn: sessionen hör till en annan yta.
  const omdopt = [spelarens, scouts].map((ett) => `__Host-bolag=${ett.slice(ett.indexOf('=') + 1)}`);
  for (const inne of [{}, ...[spelarens, scouts, ...omdopt].map((ett) => ({ cookie: ett }))]) {
    const nej = await kommando(krav, { ...EGET, ...inne });
    assert.deepEqual([nej.status, nej.kod, nej.slapptes], [401, 'ej_inloggad', []]);
  }
  for (const annan of [{ yta: 'player' }, { yta: 'scout', vy: 'chef', ratt: 'skobevis.lasa' }] as const) {
    assert.equal((await kommando(annan, { ...EGET, cookie })).status, 401, `bolagets kaka på ytan ${annan.yta}`);
  }
  const frammande: readonly Record<string, string>[] = [{ origin: 'https://annan.example' }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site' }];
  for (const huvuden of frammande) {
    const nej = await kommando(krav, { ...huvuden, cookie });
    assert.deepEqual([nej.status, nej.kod, nej.slapptes, nej.satser], [403, 'nekad', [], []], JSON.stringify(huvuden));
  }
  assert.equal((await kommando(krav, { cookie }, { method: 'POST' })).status, 403, 'en skrivning utan origin');

  await stang((await lasSession<'operator'>(db.som('spelserver'), new Headers({ cookie }), { yta: 'operator', nu: NU }))!);
  const aterkallad = await kommando(krav, { ...EGET, cookie });
  assert.deepEqual([aterkallad.status, aterkallad.kod, aterkallad.slapptes], [401, 'ej_inloggad', []]);
});

test('ett fel i kanalen blir ett säkert svar, och bara våra egna fel loggas', async () => {
  const cookie = await spelarkaka();
  for (const val of [{ trasig: true }, { fel: sqlfel }]) {
    const svar = await kommando({ yta: 'player' }, { ...EGET, cookie }, val);
    assert.deepEqual([svar.status, svar.kod, svar.logg.length], [503, 'lagring', 1]);
    assert.doesNotMatch(svar.kropp, /hemlig/);
    assert.equal((JSON.parse(svar.logg[0]!) as { begaran: string }).begaran, (JSON.parse(svar.kropp) as { begaran: string }).begaran);
  }
});

test('ett öppet kommando prövar ingenting men svarar säkert när det går fel', async (t) => {
  const rader: unknown[] = [];
  t.mock.method(console, 'error', (rad: unknown) => rader.push(rad));
  const begaran = new Request(`${URSPRUNG}/halsa`);
  assert.equal((await oppen(async (inne) => Response.json({ samma: inne === begaran }))(begaran)).status, 200);
  assert.deepEqual(rader, []);
  const svar = await oppen(async () => { throw sqlfel; })(begaran);
  const kropp = await svar.text();
  assert.equal(svar.status, 503);
  assert.equal((JSON.parse(kropp) as { kod: string }).kod, 'lagring');
  assert.doesNotMatch(kropp, /hemlig/);
  assert.equal(rader.length, 1);
});
