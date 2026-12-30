import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { type Databaspool, hashaLosenord, type Klient, type Las, type Rad, type Roll as Databasroll, transaktion } from '@scout/grund-databas';
import { nyPglite } from '@scout/prov-databas';
import { fastKlocka, ID, laggInFixtur, NU, PROVLOSENORD } from '@scout/prov-fixtur';
import { avtryck, nyNyckel } from '../kaka.ts';
import type { Vy, Yta } from '../roller.ts';
import { lasAktor, stangSessioner, utfardaSession } from '../session.ts';
import type { Aktor } from '../typer.ts';

const NAMN: Record<Yta, string> = { scout: '__Host-scout', operator: '__Host-bolag', player: '__Host-spelare' };
const utloggad = { name: 'KontoFel', kod: 'ej_inloggad', status: 401 };
const nekad = { name: 'KontoFel', kod: 'nekad', status: 403 };
const DYGN = 86_400_000;

type Prov = { pool: Databaspool; som(roll: Databasroll): Databaspool };
async function medFixtur(t: TestContext): Promise<Prov> {
  const db = await nyPglite(t);
  await laggInFixtur(db.pool);
  return db;
}
const utfarda = async (db: Prov, kontoId: string, yta: Yta, nu = NU): Promise<string> => {
  const { kaka } = await transaktion(db.som('webb'), (tx) => utfardaSession(tx, { kontoId, yta, nu }));
  return kaka.slice(kaka.indexOf('=') + 1, kaka.indexOf(';'));
};
const huvuden = (yta: Yta, nyckel: string): Headers => new Headers({ cookie: `${NAMN[yta]}=${nyckel}` });
const inloggad = async (db: Prov, kontoId: string, yta: Yta, nu = NU): Promise<Headers> => huvuden(yta, await utfarda(db, kontoId, yta, nu));
const las = (db: Las, yta: Yta, h: Headers, nu = NU, vy: Vy | 'valfri' = 'valfri'): Promise<Aktor> =>
  yta === 'scout' ? lasAktor<'scout'>(db, h, { yta, vy, nu }) : lasAktor<'operator' | 'player'>(db, h, { yta, nu });
const andra = (db: Prov, sats: string, id: string): Promise<unknown> => db.pool.query(`UPDATE identity.accounts SET ${sats} WHERE id = $1`, [id]);
const NYTT_LOSENORD = `(password_salt, password_hash) = ('${'cd'.repeat(16)}', '${'cd'.repeat(64)}')`;

interface Inspelning {
  pool: Databaspool;
  satser: string[];
  varden: (readonly unknown[] | undefined)[];
  lan: { tagna: number; lamnade: number };
}
/** Samma pool, med varje sats sparad. fel säger vilka satser som ska misslyckas. */
function inspelad(pool: Databaspool, val: { fel?: (sql: string) => boolean; slappFel?: boolean } = {}): Inspelning {
  const svar: Inspelning = { pool, satser: [], varden: [], lan: { tagna: 0, lamnade: 0 } };
  const genom = (till: Las): Las['query'] => async <R extends Rad>(sql: string, varden?: readonly unknown[]) => {
    svar.satser.push(sql);
    svar.varden.push(varden);
    if (val.fel?.(sql)) throw new Error('hemlig adress');
    return till.query<R>(sql, varden);
  };
  svar.pool = {
    query: genom(pool),
    end: async () => {},
    async connect(): Promise<Klient> {
      const klient = await pool.connect();
      svar.lan.tagna += 1;
      return {
        query: genom(klient),
        release(kasta) {
          svar.lan.lamnade += 1;
          klient.release(kasta);
          if (val.slappFel) throw new Error('hemlig adress');
        },
      };
    },
  };
  return svar;
}
const iBild = (pool: Databaspool, yta: Yta, h: Headers): Promise<Aktor> => transaktion(pool, (tx) => las(tx, yta, h), { lage: 'las' });

// studio-native-auth:124
test('varje roll hos Scout får en fryst aktör med roll och vy ur databasen, och läsningen skriver inget', async (t) => {
  const db = await medFixtur(t);
  for (const [roll, vyer] of [['admin', ['chef', 'utvecklare']], ['chief', ['chef']], ['developer', ['utvecklare']]] as const) {
    await andra(db, `role = '${roll}'`, ID.konton.scout);
    const nyckel = await utfarda(db, ID.konton.scout, 'scout');
    for (const vy of vyer) {
      const { pool, satser } = inspelad(db.som('webb'));
      const aktor = await lasAktor<'scout'>(pool, huvuden('scout', nyckel), { yta: 'scout', vy, nu: NU, begaran: 'begäran-1' });
      const { epok, ...resten } = aktor;
      assert.deepEqual(resten, {
        slag: 'scout', kontoId: ID.konton.scout, namn: 'Scout administratör', session: avtryck('scout', nyckel),
        gallerTill: new Date(NU.getTime() + 7 * DYGN), begaran: 'begäran-1', roll, vy,
      });
      assert.ok(epok >= 1 && Object.isFrozen(aktor));
      assert.ok(satser.every((sats) => sats.startsWith('SELECT')));
    }
    assert.equal((await lasAktor<'scout'>(db.som('webb'), huvuden('scout', nyckel), { yta: 'scout', vy: 'valfri', nu: NU })).vy, vyer[0]);
  }
});

// studio-native-auth:132
test('en annan ytas roll, en okänd vy och en utgången session nekas', async (t) => {
  const db = await medFixtur(t);
  for (const [kontoId, yta] of [[ID.konton.aAdmin, 'scout'], [ID.spelare.a1, 'scout'], [ID.konton.scout, 'operator'], [ID.konton.scout, 'player'],
    ['00000000-0000-4000-8000-000000000999', 'scout']] as const) {
    await assert.rejects(utfarda(db, kontoId, yta), utloggad, `${kontoId} på ${yta}`);
  }
  assert.deepEqual((await db.pool.query('SELECT digest FROM identity.sessions')).rows, []);
  const h = await inloggad(db, ID.konton.scout, 'scout');
  for (const vy of ['admin', '__proto__', '', undefined, null]) {
    await assert.rejects(lasAktor<'scout'>(db.som('webb'), h, { yta: 'scout', vy: vy as Vy, nu: NU }), nekad, String(vy));
  }
  await assert.rejects(las(db.som('webb'), 'scout', h, new Date(NU.getTime() + 7 * DYGN)), utloggad);
});

// studio-native-auth:139
test('ny roll, nytt lösenord, spärrat och stängt konto stänger en session som redan finns', async (t) => {
  const db = await medFixtur(t);
  for (const sats of ["role = 'chief'", NYTT_LOSENORD, "status = 'blocked'", "status = 'closed', closed_at = now()"]) {
    await db.pool.query("UPDATE identity.accounts SET role = 'admin', status = 'active' WHERE id = $1", [ID.konton.scout]);
    const h = await inloggad(db, ID.konton.scout, 'scout');
    await las(db.som('webb'), 'scout', h);
    await andra(db, sats, ID.konton.scout);
    await assert.rejects(las(db.som('webb'), 'scout', h), utloggad, sats);
  }
});

// studio-native-auth:151
test('en session med fel epok nekas, och en roll får bara sina egna vyer', async (t) => {
  const db = await medFixtur(t);
  await andra(db, "role = 'chief'", ID.konton.scout);
  const h = await inloggad(db, ID.konton.scout, 'scout');
  assert.equal((await las(db.som('webb'), 'scout', h, NU, 'chef')).kontoId, ID.konton.scout);
  await assert.rejects(las(db.som('webb'), 'scout', h, NU, 'utvecklare'), nekad);
  await db.pool.query('UPDATE identity.sessions SET epoch = epoch + 1');
  await assert.rejects(las(db.som('webb'), 'scout', h, NU, 'chef'), utloggad);
  assert.equal((await db.pool.query('SELECT role FROM identity.accounts WHERE id = $1', [ID.konton.scout])).rows[0]!.role, 'chief');
});

// studio-native-auth:163
test('ett databasfel går vidare som det är, och den som saknar kaka är utloggad också då', async (t) => {
  const db = await medFixtur(t);
  const h = await inloggad(db, ID.konton.scout, 'scout');
  const { pool } = inspelad(db.som('webb'), { fel: () => true });
  await assert.rejects(las(pool, 'scout', h), { name: 'Error', message: 'hemlig adress' });
  await assert.rejects(las(pool, 'scout', new Headers()), utloggad);
});

// studio-native-auth:190
test('varje anrop läser om allt, och ett nej rullar tillbaka och lämnar anslutningen', async (t) => {
  const db = await medFixtur(t);
  for (const [yta, kontoId, sats] of [
    ['scout', ID.konton.scout, "role = 'developer'"], ['scout', ID.konton.scout, NYTT_LOSENORD],
    ['operator', ID.konton.aAdmin, "role = 'admin'"], ['operator', ID.konton.bAdmin, "status = 'blocked'"],
    ['player', ID.spelare.a1, NYTT_LOSENORD],
  ] as const) {
    const h = await inloggad(db, kontoId, yta);
    const { pool, satser, lan } = inspelad(db.som('webb'));
    await iBild(pool, yta, h);
    assert.equal(satser.at(-1), 'COMMIT');
    await andra(db, sats, kontoId);
    await assert.rejects(iBild(pool, yta, h), utloggad, sats);
    assert.deepEqual([satser.at(-1), lan], ['ROLLBACK', { tagna: 2, lamnade: 2 }]);
    assert.equal(satser.filter((en) => en.startsWith('SELECT')).length, 2, 'en fråga per anrop');
  }
});

// studio-native-auth:241
test('ett konto utan lösenord får ingen session, och en som finns slutar gälla', async (t) => {
  const db = await medFixtur(t);
  const h = await inloggad(db, ID.konton.aLasare, 'operator');
  await las(db.som('webb'), 'operator', h);
  await andra(db, '(password_salt, password_hash) = (NULL, NULL)', ID.konton.aLasare);
  const { pool, satser } = inspelad(db.som('webb'));
  await assert.rejects(iBild(pool, 'operator', h), utloggad);
  assert.ok(satser.every((sats) => /^(?:BEGIN|SELECT|ROLLBACK)/.test(sats)), 'Inget skrivs.');
  await assert.rejects(utfarda(db, ID.konton.aLasare, 'operator'), utloggad, 'en öppen inbjudan');
});

// studio-native-auth:259
test('varje värde skickas bredvid frågan, och aktören bär varken lösenord, nyckel eller inloggningsnamn', async (t) => {
  const db = await medFixtur(t);
  const elakt = "Namn' OR 1=1 --";
  await db.pool.query('UPDATE identity.accounts SET display_name = $2 WHERE id = $1', [ID.spelare.a1, elakt]);
  const nyckel = await utfarda(db, ID.spelare.a1, 'player');
  const { pool, satser, varden } = inspelad(db.som('spelserver'));
  const aktor = await las(pool, 'player', huvuden('player', nyckel));
  assert.equal(aktor.namn, elakt);
  assert.deepEqual(varden, [[avtryck('player', nyckel), 'player', NU]]);
  assert.doesNotMatch(satser.join('\n'), /password|OR 1=1|\*/);
  assert.deepEqual(Object.keys(aktor).sort(), ['begaran', 'epok', 'gallerTill', 'kontoId', 'namn', 'session', 'slag']);
  const text = JSON.stringify(aktor);
  assert.ok(!text.includes(nyckel) && !text.includes('spelare-a1'));
});

// studio-native-auth:301
test('bara exakt samma epok gäller, och databasen tar inte emot en session utan epok', async (t) => {
  const db = await medFixtur(t);
  const h = await inloggad(db, ID.konton.bAdmin, 'operator');
  for (const epok of [0, -1, 2, Number.MAX_SAFE_INTEGER]) {
    await db.pool.query('UPDATE identity.sessions SET epoch = $1', [epok]);
    await assert.rejects(las(db.som('webb'), 'operator', h), utloggad, String(epok));
  }
  await assert.rejects(db.pool.query('UPDATE identity.sessions SET epoch = NULL'), { code: '23502' });
  // Ett tal som inte går att återge exakt är ett fel, aldrig en avrundning som råkar stämma.
  await db.pool.query("UPDATE identity.sessions SET epoch = '9007199254740993'");
  await assert.rejects(las(db.som('webb'), 'operator', h), RangeError);
  await db.pool.query('UPDATE identity.sessions SET epoch = 1');
  assert.equal((await las(db.som('webb'), 'operator', h)).epok, 1);
});

// studio-native-auth:322
test('en borttagen eller utgången session nekas vid nästa anrop', async (t) => {
  const db = await medFixtur(t);
  for (const sats of ['DELETE FROM identity.sessions', "UPDATE identity.sessions SET expires_at = $1"]) {
    const h = await inloggad(db, ID.konton.aAdmin, 'operator');
    await las(db.som('webb'), 'operator', h);
    await db.pool.query(sats, sats.includes('$1') ? [NU] : []);
    const { pool, satser } = inspelad(db.som('webb'));
    await assert.rejects(las(pool, 'operator', h), utloggad, sats);
    assert.equal(satser.length, 1);
  }
});

// studio-native-auth:337
test('ett fel i start, fråga, slut eller tillbakarullning ger aldrig en aktör och lämnar anslutningen', async (t) => {
  const db = await medFixtur(t);
  const h = await inloggad(db, ID.konton.scout, 'scout');
  for (const fel of [
    (sql: string) => sql.startsWith('BEGIN'), (sql: string) => sql.startsWith('SELECT s.'), (sql: string) => sql === 'COMMIT',
    (sql: string) => sql.startsWith('SELECT s.') || sql === 'ROLLBACK',
  ]) {
    const { pool, lan } = inspelad(db.som('webb'), { fel });
    await assert.rejects(iBild(pool, 'scout', h), { name: 'Error', message: 'hemlig adress' });
    assert.deepEqual(lan, { tagna: 1, lamnade: 1 });
  }
  const { pool, lan } = inspelad(db.som('webb'), { slappFel: true });
  assert.equal((await iBild(pool, 'scout', h)).kontoId, ID.konton.scout, 'Läsningen var redan klar.');
  assert.deepEqual(lan, { tagna: 1, lamnade: 1 });
});

// partner-admin-workspace:131
test('rutten väljer kakan: en ogiltig Scoutkaka faller aldrig tillbaka på bolagets', async (t) => {
  const db = await medFixtur(t);
  const [scout, bolag] = [await utfarda(db, ID.konton.scout, 'scout'), await utfarda(db, ID.konton.aAdmin, 'operator')];
  const bada = new Headers({ cookie: `${NAMN.operator}=${bolag}; ${NAMN.scout}=${scout}` });
  assert.equal((await las(db.som('webb'), 'scout', bada)).kontoId, ID.konton.scout);
  assert.equal((await las(db.som('webb'), 'operator', bada)).kontoId, ID.konton.aAdmin);
  for (const scoutkaka of [`${NAMN.scout}=ogiltig`, `${NAMN.scout}=`, `${NAMN.scout}=${nyNyckel()}`, `${NAMN.scout}=${scout}; ${NAMN.scout}=${scout}`]) {
    await assert.rejects(las(db.som('webb'), 'scout', new Headers({ cookie: `${NAMN.operator}=${bolag}; ${scoutkaka}` })), utloggad, scoutkaka);
  }
});

// partner-admin-workspace:143
test('en utgången, återkallad eller nedgraderad Scoutsession nekas också bredvid en giltig bolagskaka', async (t) => {
  const db = await medFixtur(t);
  const bolag = await utfarda(db, ID.konton.aAdmin, 'operator');
  for (const [sats, tid] of [[NYTT_LOSENORD, NU], ["role = 'operator'", NU], ["display_name = 'Nytt namn'", new Date(NU.getTime() + 8 * DYGN)]] as const) {
    await db.pool.query("UPDATE identity.accounts SET role = 'admin' WHERE id = $1", [ID.konton.scout]);
    const scout = await utfarda(db, ID.konton.scout, 'scout');
    await andra(db, sats, ID.konton.scout);
    const bada = new Headers({ cookie: `${NAMN.scout}=${scout}; ${NAMN.operator}=${bolag}` });
    await assert.rejects(las(db.som('webb'), 'scout', bada, tid), utloggad, sats);
    assert.equal((await las(db.som('webb'), 'operator', bada)).kontoId, ID.konton.aAdmin);
  }
});

// player-auth: den utgångna raden
test('spelarens session gäller i ett dygn och inte en millisekund till', async (t) => {
  const db = await medFixtur(t);
  const klocka = fastKlocka();
  const h = await inloggad(db, ID.spelare.a1, 'player', klocka.nu());
  klocka.stega(DYGN - 1);
  assert.equal((await las(db.som('spelserver'), 'player', h, klocka.nu())).kontoId, ID.spelare.a1);
  klocka.stega(1);
  await assert.rejects(las(db.som('spelserver'), 'player', h, klocka.nu()), utloggad);
});

test('byte av roll, lösenord och status stänger var för sig kontots sessioner, och bara kontots', async (t) => {
  const db = await medFixtur(t);
  const webb = db.som('webb');
  const orord = { scout: await inloggad(db, ID.konton.scout, 'scout'), operator: await inloggad(db, ID.konton.aLasare, 'operator'),
    player: await inloggad(db, ID.spelare.a2, 'player') };
  // Rollen och statusen går tillbaka till det de var. Bara epoken säger då att sessionen är gammal.
  const lever: string[] = [];
  for (const [namn, ...satser] of [
    ['roll', "role = 'chief'", "role = 'operator'"], ['lösenord', NYTT_LOSENORD], ['status', "status = 'blocked'", "status = 'active'"],
  ] as const) {
    const gamla = [await inloggad(db, ID.konton.aAdmin, 'operator'), await inloggad(db, ID.konton.aAdmin, 'operator')];
    for (const h of gamla) await las(webb, 'operator', h);
    for (const sats of satser) await andra(db, sats, ID.konton.aAdmin);
    for (const h of gamla) {
      const fel = await las(webb, 'operator', h).then(() => null, (nej: unknown) => nej as { kod: string });
      if (fel?.kod !== utloggad.kod) lever.push(namn);
    }
    await las(webb, 'operator', await inloggad(db, ID.konton.aAdmin, 'operator'));
  }
  assert.deepEqual(lever, []);
  for (const yta of ['scout', 'operator', 'player'] as const) await las(webb, yta, orord[yta]);
});

test('sessionen utfärdas inte om lösenordet byttes efter prövningen', async (t) => {
  const db = await medFixtur(t);
  const sparat = await hashaLosenord(PROVLOSENORD, 'f1'.repeat(16));
  const utfardaMed = (): Promise<unknown> =>
    transaktion(db.som('webb'), (tx) => utfardaSession(tx, { kontoId: ID.konton.aAdmin, yta: 'operator', nu: NU, sparat }));
  await utfardaMed();
  await andra(db, NYTT_LOSENORD, ID.konton.aAdmin);
  await assert.rejects(utfardaMed(), utloggad);
});

test('databasen har kakans avtryck men aldrig nyckeln', async (t) => {
  const db = await medFixtur(t);
  for (const [kontoId, yta] of [[ID.konton.scout, 'scout'], [ID.konton.aAdmin, 'operator'], [ID.spelare.a1, 'player']] as const) {
    const nyckel = await utfarda(db, kontoId, yta);
    const { rows } = await db.pool.query('SELECT s.digest, s::text AS allt FROM identity.sessions s WHERE account_id = $1', [kontoId]);
    assert.deepEqual(rows.map(({ digest }) => digest), [avtryck(yta, nyckel)]);
    assert.ok(!String(rows[0]!.allt).includes(nyckel));
  }
});

test('stangSessioner tar kontots alla sessioner eller bara den ena', async (t) => {
  const db = await medFixtur(t);
  const webb = db.som('webb');
  const [ena, andraKakan, annan] = [await inloggad(db, ID.spelare.a1, 'player'), await inloggad(db, ID.spelare.a1, 'player'),
    await inloggad(db, ID.spelare.a2, 'player')];
  const { session } = await las(webb, 'player', ena);
  await transaktion(webb, (tx) => stangSessioner(tx, { session }));
  await assert.rejects(las(webb, 'player', ena), utloggad);
  await las(webb, 'player', andraKakan);
  await transaktion(webb, (tx) => stangSessioner(tx, { kontoId: ID.spelare.a1 }));
  await assert.rejects(las(webb, 'player', andraKakan), utloggad);
  await las(webb, 'player', annan);
});
