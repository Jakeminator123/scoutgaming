import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { type Databaspool, type Las, type Rad, type Roll as Databasroll, transaktion } from '@scout/grund-databas';
import { nyPglite } from '@scout/prov-databas';
import { ID, laggInFixtur, NU } from '@scout/prov-fixtur';
import { avtryck, lasKaka, LIVSLANGD, nyNyckel, sattKaka, taBortKaka } from '../kaka.ts';
import type { Yta } from '../roller.ts';
import { lasAktor, utfardaSession } from '../session.ts';

const YTOR = ['scout', 'operator', 'player'] as const;
const NAMN: Record<Yta, string> = { scout: '__Host-scout', operator: '__Host-bolag', player: '__Host-spelare' };
const KONTO: Record<Yta, string> = { scout: ID.konton.scout, operator: ID.konton.aAdmin, player: ID.spelare.a1 };
const utloggad = { name: 'KontoFel', kod: 'ej_inloggad', status: 401 };

type Prov = { pool: Databaspool; som(roll: Databasroll): Databaspool };
async function medFixtur(t: TestContext): Promise<Prov> {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  return db;
}
/** Nyckeln ur en riktig kaka. */
async function nyckelFor(db: Prov, yta: Yta): Promise<string> {
  const { kaka } = await transaktion(db.som('webb'), (tx) => utfardaSession(tx, { kontoId: KONTO[yta], yta, nu: NU }));
  return kaka.slice(kaka.indexOf('=') + 1, kaka.indexOf(';'));
}
const huvuden = (cookie: string): Headers => new Headers(cookie === '' ? {} : { cookie });
const las = (db: Las, yta: Yta, h: Headers): Promise<unknown> =>
  yta === 'scout' ? lasAktor<'scout'>(db, h, { yta, vy: 'chef', nu: NU }) : lasAktor<'operator' | 'player'>(db, h, { yta, nu: NU });

/** En pool som räknar lån och frågor. fel svarar på varje fråga utom start och slut. */
function raknande(fel?: Error): { pool: Databaspool; satser: string[]; lan: { tagna: number; lamnade: number } } {
  const satser: string[] = [];
  const lan = { tagna: 0, lamnade: 0 };
  const query = async <R extends Rad>(sql: string) => {
    satser.push(sql);
    if (fel && !/^(?:BEGIN|COMMIT|ROLLBACK)/.test(sql)) throw fel;
    return { rows: [] as R[], rowCount: 0, command: sql };
  };
  const connect = async () => {
    lan.tagna += 1;
    return { query, release: () => void (lan.lamnade += 1) };
  };
  return { satser, lan, pool: { query, connect, end: async () => {} } };
}

// studio-native-auth:145
test('en dubbel eller ändrad kaka ger aldrig en session, och ingen annan ytas kaka tar över', async (t) => {
  const db = await medFixtur(t);
  const [scout, bolag] = [await nyckelFor(db, 'scout'), await nyckelFor(db, 'operator')];
  const hel = `${NAMN.scout}=${scout}`;
  await las(db.som('webb'), 'scout', huvuden(`annat=1; ${hel}`));
  const { pool, satser } = raknande();
  for (const cookie of [
    `${NAMN.scout}=trasig; ${NAMN.operator}=${bolag}`, `${hel}; ${hel}`, `${hel}.mer`, `${NAMN.scout}=`, NAMN.scout,
    `${hel}; ${NAMN.scout}`, `${hel}; ${NAMN.scout}=`, `${NAMN.scout}=trasig; ${hel}`, `${NAMN.scout}=${scout.toUpperCase()}`,
    `${NAMN.scout}="${scout}"`, `${NAMN.scout}=${scout.slice(1)}`, `scout=${scout}`,
  ]) {
    assert.equal(lasKaka(huvuden(cookie), 'scout'), null, cookie);
    await assert.rejects(las(pool, 'scout', huvuden(cookie)), utloggad, cookie);
  }
  assert.deepEqual(satser, [], 'Inget av dem når databasen.');
});

// studio-native-auth:229
test('utan kaka lånas ingen anslutning, och ett databasfel är aldrig utloggad', async () => {
  const hel = `${NAMN.player}=${nyNyckel()}`;
  const frisk = raknande();
  for (const cookie of ['', `${hel}; ${hel}`]) await assert.rejects(las(frisk.pool, 'player', huvuden(cookie)), utloggad);
  assert.deepEqual([frisk.satser, frisk.lan.tagna], [[], 0]);

  const avbrott = new Error('hemlig adress');
  const trasig = raknande(avbrott);
  await assert.rejects(
    transaktion(trasig.pool, (tx) => las(tx, 'player', huvuden(hel)), { lage: 'las' }),
    (fel) => fel === avbrott,
  );
  assert.deepEqual([trasig.satser.at(-1), trasig.lan], ['ROLLBACK', { tagna: 1, lamnade: 1 }]);
});

// partner-session:154
test('Scouts och bolagets kakor godkänner aldrig varandra', async (t) => {
  const db = await medFixtur(t);
  const nyckel = await nyckelFor(db, 'operator');
  assert.match(nyckel, /^[0-9a-f]{64}$/);
  await assert.rejects(las(db.som('webb'), 'scout', huvuden(`${NAMN.operator}=${nyckel}`)), utloggad);
  await assert.rejects(las(db.som('webb'), 'scout', huvuden(`${NAMN.scout}=${nyckel}`)), utloggad);
  const aktor = await lasAktor<'operator'>(db.som('webb'), huvuden(`${NAMN.operator}=${nyckel}`), { yta: 'operator', nu: NU });
  assert.deepEqual([aktor.slag, aktor.kontoId], ['operator', ID.konton.aAdmin]);
  const { rows } = await db.pool.query('SELECT digest, surface FROM identity.sessions');
  assert.deepEqual(rows, [{ digest: avtryck('operator', nyckel), surface: 'operator' }]);
  assert.notEqual(rows[0]!.digest, createHash('sha256').update(nyckel).digest('hex'), 'Ytans namn ingår i avtrycket.');
});

// player-auth: kakans egenskaper. SameSite var Strict, se plan.md 3.6.
test('spelarens kaka gäller ett dygn, och Scouts och bolagets sju', () => {
  const nyckel = nyNyckel();
  assert.equal(sattKaka('player', nyckel), `__Host-spelare=${nyckel}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=86400`);
  assert.deepEqual(LIVSLANGD, { scout: 7 * 86_400, operator: 7 * 86_400, player: 86_400 });
  assert.notEqual(nyNyckel(), nyckel);
});

test('varje kaka är HttpOnly och Secure, gäller hela värden och har ingen domän', () => {
  for (const yta of YTOR) {
    const nyckel = nyNyckel();
    for (const [kaka, varde, tid] of [[sattKaka(yta, nyckel), nyckel, LIVSLANGD[yta]], [taBortKaka(yta), '', 0]] as const) {
      const [par, ...egenskaper] = kaka.split('; ');
      assert.equal(par, `${NAMN[yta]}=${varde}`);
      assert.match(par!, /^__Host-/);
      assert.deepEqual(egenskaper, ['Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax', `Max-Age=${tid}`]);
    }
    assert.equal(lasKaka(huvuden(sattKaka(yta, nyckel).split(';')[0]!), yta), nyckel);
  }
});

test('ingen kaka gäller på en annan yta', async (t) => {
  const db = await medFixtur(t);
  const webb = db.som('webb');
  let nekade = 0;
  for (const egen of YTOR) {
    const nyckel = await nyckelFor(db, egen);
    await las(webb, egen, huvuden(`${NAMN[egen]}=${nyckel}`));
    for (const annan of YTOR.filter((yta) => yta !== egen)) {
      await assert.rejects(las(webb, annan, huvuden(`${NAMN[annan]}=${nyckel}`)), utloggad, `${egen} som ${annan}`);
      nekade += 1;
      // Avtrycket bär ytan, så samma nyckel hittar ingen rad ens utan jämförelsen av ytan.
      const { rows } = await db.pool.query('SELECT surface FROM identity.sessions WHERE digest = $1', [avtryck(annan, nyckel)]);
      assert.deepEqual(rows, [], `${egen} som ${annan}`);
    }
  }
  assert.equal(nekade, 6);
});

test('en rad med fel yta eller fel roll släpper inte in någon, fast avtrycket stämmer', async (t) => {
  const db = await medFixtur(t);
  const webb = db.som('webb');
  const laggIn = async (kontoId: string, rad: Yta): Promise<Headers> => {
    const nyckel = nyNyckel();
    await db.pool.query(
      "INSERT INTO identity.sessions (digest, account_id, surface, epoch, expires_at) VALUES ($1, $2, $3, 1, $4::timestamptz + interval '1 hour')",
      [avtryck('scout', nyckel), kontoId, rad, NU],
    );
    return huvuden(`${NAMN.scout}=${nyckel}`);
  };
  await las(webb, 'scout', await laggIn(ID.konton.scout, 'scout'));
  await assert.rejects(las(webb, 'scout', await laggIn(ID.konton.scout, 'operator')), utloggad, 'fel yta på raden');
  await assert.rejects(las(webb, 'scout', await laggIn(ID.konton.aAdmin, 'scout')), utloggad, 'en roll från en annan yta');
});
