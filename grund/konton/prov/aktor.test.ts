// Omläsningen provas mot riktig PostgreSQL, eftersom det mesta handlar om lås och om vad som händer mellan två frågor.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test, { after, type TestContext } from 'node:test';
import { type Databaspool, hashaLosenord, type Klient, kravLasbevis, type Las, type Rad, transaktion, type Tx } from '@scout/grund-databas';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur, NU } from '@scout/prov-fixtur';
import { egetBevis, kravOmlast, kravScoutratt, lasOmAktor } from '../aktor.ts';
import { lasKontoEnsamt } from '../konto.ts';
import type { Yta } from '../roller.ts';
import { lasAktor, stangSessioner, utfardaSession } from '../session.ts';
import type { Aktor, ScoutAktor, SpelarAktor } from '../typer.ts';

const utloggad = { name: 'KontoFel', kod: 'ej_inloggad', status: 401 };
const kodfel = { name: 'KontoFel', kod: 'lagring', status: 503 };
const nekad = { name: 'KontoFel', kod: 'nekad', status: 403 };
/** Nytt varje gång: samma avtryck igen är ingen ändring, och då höjs inte epoken. */
const nyttLosenord = (): string => `(password_salt, password_hash) = ('${randomBytes(16).toString('hex')}', '${randomBytes(64).toString('hex')}')`;
const KONTO: Record<Yta, string> = { scout: ID.konton.scout, operator: ID.konton.aAdmin, player: ID.spelare.a1 };

// En databas för hela filen. Varje prov loggar in på nytt och lämnar kontona aktiva med sin roll.
const db = await nyProvdatabas({ after } as unknown as TestContext);
await laggInFixtur(db.admin);
/** En pool per roll. Varje db.som() öppnar annars nya anslutningar. */
const POOLER = { webb: db.som('webb'), studio: db.som('studio'), spelserver: db.som('spelserver') };
const som = (roll: keyof typeof POOLER): Databaspool => POOLER[roll];

const las = (fran: Las, yta: Yta, huvuden: Headers, nu = NU): Promise<Aktor> =>
  yta === 'scout' ? lasAktor<'scout'>(fran, huvuden, { yta, vy: 'chef', nu }) : lasAktor<'operator' | 'player'>(fran, huvuden, { yta, nu });
/** En riktig aktör, läst på webbens pool. */
async function inloggad(yta: Yta, kontoId = KONTO[yta], nu = NU): Promise<{ aktor: Aktor; huvuden: Headers }> {
  const { kaka } = await transaktion(som('webb'), (tx) => utfardaSession(tx, { kontoId, yta, nu }));
  const huvuden = new Headers({ cookie: kaka.slice(0, kaka.indexOf(';')) });
  return { aktor: await las(som('webb'), yta, huvuden, nu), huvuden };
}
const spelare = async (): Promise<SpelarAktor> => (await inloggad('player')).aktor as SpelarAktor;
const scout = async (): Promise<ScoutAktor> => (await inloggad('scout')).aktor as ScoutAktor;
const iSkrivning = <T>(pool: Databaspool, arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(pool, arbete);

type Krok = (sql: string, nr: number) => Promise<void> | void;
/** Samma pool. fore och efter körs runt varje sats i en transaktion, och satserna sparas. */
function medKrok(pool: Databaspool, val: { fore?: Krok; efter?: Krok } = {}): { pool: Databaspool; satser: string[]; lan: () => number } {
  const satser: string[] = [];
  let lan = 0;
  return {
    satser,
    lan: () => lan,
    pool: {
      query: async () => assert.fail('Frågan gick utanför transaktionen.'),
      end: async () => {},
      async connect(): Promise<Klient> {
        const klient = await pool.connect();
        lan += 1;
        return {
          async query<R extends Rad>(sql: string, varden?: readonly unknown[]) {
            const nr = satser.push(sql);
            await val.fore?.(sql, nr);
            const svar = await klient.query<R>(sql, varden);
            await val.efter?.(sql, nr);
            return svar;
          },
          release: (kasta) => klient.release(kasta),
        };
      },
    },
  };
}
const lasning = (sql: string): 'konto' | 'session' | null =>
  sql.includes('FROM identity.accounts') ? 'konto' : sql.includes('FROM identity.sessions') ? 'session' : null;
const lasningar = (satser: readonly string[]): string[] =>
  satser.filter(lasning).map((sql) => `${lasning(sql)}${/FOR (?:SHARE|NO KEY UPDATE)/.exec(sql)?.[0].replace('FOR', ':') ?? ''}`);
/** Väntar tills minst så många står i kö för ett lås. */
async function nagonVantar(antal = 1): Promise<void> {
  for (let varv = 0; varv < 200; varv += 1) {
    const { rows } = await db.admin.query('SELECT count(*) AS antal FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = $1', ['Lock']);
    if ((rows[0]!.antal as number) >= antal) return;
    await new Promise((klar) => setTimeout(klar, 25));
  }
  assert.fail('Ingen väntade på ett lås.');
}

// shared-command-auth:72
test('kontot låses före sessionen, båda delat, och lösenordet läses aldrig', async () => {
  const aktor = await spelare();
  const { pool, satser } = medKrok(som('spelserver'));
  assert.equal(await iSkrivning(pool, (tx) => lasOmAktor(tx, aktor)), undefined);
  assert.deepEqual(lasningar(satser), ['konto: SHARE', 'session: SHARE']);
  assert.doesNotMatch(satser.join('\n'), /password|SELECT \*/);
  assert.ok(Object.isFrozen(aktor));
  const ensamt = medKrok(som('webb'));
  await iSkrivning(ensamt.pool, (tx) => lasOmAktor(tx, aktor, { ensamt: true }));
  assert.deepEqual(lasningar(ensamt.satser), ['konto: NO KEY UPDATE', 'session: SHARE']);
});

// shared-command-auth:115
test('utan en öppen transaktion finns ingen omläsning att visa upp', async () => {
  const aktor = await spelare();
  const pool = som('spelserver');
  await lasOmAktor(pool, aktor);
  assert.throws(() => kravOmlast(pool, aktor), kodfel, 'En pool är ingen transaktion.');
  let lackt: Tx | undefined;
  await iSkrivning(pool, async (tx) => {
    lackt = tx;
  });
  await assert.rejects(lasOmAktor(lackt!, aktor), { name: 'Lagringsfel', kod: 'ogiltig_transaktion' });
  assert.throws(() => kravOmlast(lackt!, aktor), kodfel);
});

// shared-command-auth:129
test('aktören måste vara just den som lästes ur sessionen, annars ställs ingen fråga', async () => {
  const aktor = await spelare();
  const { pool, satser } = medKrok(som('spelserver'));
  for (const falsk of [
    { ...aktor }, { ...aktor, kontoId: ID.spelare.a2 }, { ...aktor, session: 'a'.repeat(64) }, { ...aktor, gallerTill: new Date(8.64e15) },
  ]) await assert.rejects(iSkrivning(pool, (tx) => lasOmAktor(tx, falsk)), kodfel);
  assert.deepEqual(lasningar(satser), []);
});

// shared-command-auth:142
test('ett spärrat, stängt eller nedgraderat konto nekas innan sessionen låses', async () => {
  const satt = (sats: string, id: string): Promise<unknown> => db.admin.query(`UPDATE identity.accounts SET ${sats} WHERE id = $1`, [id]);
  for (const [yta, kontoId, sats] of [
    ['operator', ID.konton.aLasare, "status = 'blocked'"], ['operator', ID.konton.bLasare, "role = 'admin'"],
    ['operator', ID.konton.avstangtMedlemskap, "status = 'closed', closed_at = now()"],
    ['scout', ID.konton.scout, "role = 'operator'"], ['scout', ID.konton.scout, "role = 'chief'"],
  ] as const) {
    const { aktor } = await inloggad(yta, kontoId);
    await satt(sats, kontoId);
    const { pool, satser } = medKrok(som('webb'));
    await assert.rejects(iSkrivning(pool, (tx) => lasOmAktor(tx, aktor)), utloggad, sats);
    assert.deepEqual(lasningar(satser), ['konto: SHARE'], sats);
    if (yta === 'scout') await satt("role = 'admin'", kontoId);
  }
});

// shared-command-auth:151
test('ett lösenord som byts innan kontots lås är taget fäller omläsningen', async () => {
  const aktor = await spelare();
  const { pool } = medKrok(som('spelserver'), {
    fore: async (sql) => {
      if (lasning(sql) === 'konto') await som('webb').query(`UPDATE identity.accounts SET ${nyttLosenord()} WHERE id = $1`, [aktor.kontoId]);
    },
  });
  await assert.rejects(iSkrivning(pool, (tx) => lasOmAktor(tx, aktor)), utloggad);
});

// shared-command-auth:160
test('en session gäller aldrig igen när kontot fått tillbaka sin gamla roll eller status', async () => {
  for (const [yta, bort, tillbaka] of [
    ['scout', "role = 'developer'", "role = 'admin'"], ['operator', "status = 'blocked'", "status = 'active'"],
    ['operator', '(password_salt, password_hash) = (NULL, NULL)', nyttLosenord()],
  ] as const) {
    const { aktor } = await inloggad(yta);
    for (const sats of [bort, tillbaka]) await db.admin.query(`UPDATE identity.accounts SET ${sats} WHERE id = $1`, [KONTO[yta]]);
    await assert.rejects(iSkrivning(som('webb'), (tx) => lasOmAktor(tx, aktor)), utloggad, bort);
  }
});

// shared-command-auth:181. Visningsnamnet ligger på kontot nu och jämförs inte: ett namnbyte loggar inte ut någon.
test('den låsta sessionen måste vara lika med första läsningen i varje fält', async () => {
  for (const sats of [`account_id = '${ID.spelare.a2}'`, "surface = 'operator'", 'epoch = epoch + 1', "expires_at = expires_at + interval '1 second'"]) {
    const aktor = await spelare();
    const { pool } = medKrok(som('spelserver'), {
      fore: async (sql) => {
        if (lasning(sql) === 'session') await db.admin.query(`UPDATE identity.sessions SET ${sats} WHERE digest = $1`, [aktor.session]);
      },
    });
    await assert.rejects(iSkrivning(pool, (tx) => lasOmAktor(tx, aktor)), utloggad, sats);
  }
  const aktor = await spelare();
  await db.admin.query("UPDATE identity.accounts SET display_name = 'Nytt namn', locale = 'en' WHERE id = $1", [aktor.kontoId]);
  await iSkrivning(som('spelserver'), (tx) => lasOmAktor(tx, aktor));
});

// shared-command-auth:191
test('en session som tas bort eller går ut medan kontot läses nekas', async () => {
  for (const sats of ['DELETE FROM identity.sessions WHERE digest = $1', "UPDATE identity.sessions SET expires_at = now() - interval '1 second' WHERE digest = $1"]) {
    const aktor = await spelare();
    const { pool, satser } = medKrok(som('spelserver'), {
      efter: async (sql) => {
        if (lasning(sql) === 'konto') await db.admin.query(sats, [aktor.session]);
      },
    });
    await assert.rejects(iSkrivning(pool, (tx) => lasOmAktor(tx, aktor)), utloggad, sats);
    assert.deepEqual(lasningar(satser), ['konto: SHARE', 'session: SHARE']);
  }
});

// shared-command-auth:206
test('ett avbrott före eller mellan frågorna stoppar resten och behåller skälet', async () => {
  const aktor = await spelare();
  const skal = new Error('anslutningen bröts');
  const avbruten = medKrok(som('spelserver'));
  await assert.rejects(iSkrivning(avbruten.pool, (tx) => lasOmAktor(tx, aktor, { avbryt: AbortSignal.abort(skal) })), (fel) => fel === skal);
  assert.deepEqual(lasningar(avbruten.satser), []);
  for (const [under, kvar] of [['konto', ['konto: SHARE']], ['session', ['konto: SHARE', 'session: SHARE']]] as const) {
    const styrning = new AbortController();
    const { pool, satser } = medKrok(som('spelserver'), { fore: (sql) => void (lasning(sql) === under && styrning.abort(skal)) });
    await assert.rejects(iSkrivning(pool, (tx) => lasOmAktor(tx, aktor, { avbryt: styrning.signal })), (fel) => fel === skal, under);
    assert.deepEqual([lasningar(satser), satser.at(-1)], [kvar, 'ROLLBACK']);
  }
});

// shared-command-auth:223
test('ett databasfel i någon av frågorna går vidare som det är, utan fler frågor', async () => {
  const aktor = await spelare();
  for (const [trasig, antal] of [['konto', 1], ['session', 2]] as const) {
    const avbrott = new Error(trasig);
    const { pool, satser } = medKrok(som('spelserver'), {
      fore: (sql) => {
        if (lasning(sql) === trasig) throw avbrott;
      },
    });
    await assert.rejects(iSkrivning(pool, (tx) => lasOmAktor(tx, aktor)), (fel) => fel === avbrott);
    assert.equal(lasningar(satser).length, antal);
  }
});

// shared-command-auth:234
test('tar transaktionen slut mitt i omläsningen blir det aldrig ett ja', async () => {
  const aktor = await spelare();
  const [inne, fri] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const { pool, satser } = medKrok(som('spelserver'), {
    efter: async (sql) => {
      if (lasning(sql) !== 'konto') return;
      inne.resolve();
      await fri.promise;
    },
  });
  let tappad: Promise<unknown> | undefined;
  let tx1: Tx | undefined;
  await iSkrivning(pool, async (tx) => {
    tx1 = tx;
    tappad = lasOmAktor(tx, aktor).then(() => 'ja', (fel: unknown) => fel);
    await inne.promise;
  });
  fri.resolve();
  assert.equal(((await tappad) as { kod?: string }).kod, 'ogiltig_transaktion');
  assert.throws(() => kravOmlast(tx1!, aktor), kodfel);
  assert.deepEqual(lasningar(satser), ['konto: SHARE']);
});

// shared-command-auth:240
test('utgången prövas mot databasens klocka, vad appens klocka än säger', async () => {
  const sent = new Date(Date.now() - 25 * 3_600_000);
  // Appens klocka går ett dygn efter: första läsningen släpper igenom en session som egentligen är slut.
  const { aktor } = await inloggad('player', ID.spelare.a1, sent);
  for (const roll of ['spelserver', 'webb'] as const) await assert.rejects(lasOmAktor(som(roll), aktor), utloggad);
  await assert.rejects(iSkrivning(som('spelserver'), (tx) => lasOmAktor(tx, aktor)), utloggad);
  const giltig = await spelare();
  await iSkrivning(som('spelserver'), (tx) => lasOmAktor(tx, giltig));
});

// shared-command-auth:285
test('i en läsande transaktion läses samma rader utan lås', async () => {
  for (const yta of ['scout', 'operator', 'player'] as const) {
    const { aktor } = await inloggad(yta);
    const { pool, satser } = medKrok(som('webb'));
    await transaktion(pool, async (tx) => {
      await lasOmAktor(tx, aktor);
      kravOmlast(tx, aktor);
    }, { lage: 'las' });
    assert.deepEqual(lasningar(satser), ['konto', 'session'], yta);
    await db.admin.query(`UPDATE identity.accounts SET ${nyttLosenord()} WHERE id = $1`, [aktor.kontoId]);
    await assert.rejects(transaktion(pool, (tx) => lasOmAktor(tx, aktor), { lage: 'las' }), utloggad);
  }
});

// studio-native-auth:204
test('en epok som höjs mellan första läsningen och omläsningen märks', async () => {
  for (const yta of ['scout', 'operator'] as const) {
    const { aktor } = await inloggad(yta);
    const { pool, satser, lan } = medKrok(som('webb'), {
      fore: async (sql) => {
        if (sql.startsWith('BEGIN')) await db.admin.query(`UPDATE identity.accounts SET ${nyttLosenord()} WHERE id = $1`, [aktor.kontoId]);
      },
    });
    await assert.rejects(iSkrivning(pool, (tx) => lasOmAktor(tx, aktor)), utloggad);
    assert.deepEqual([satser.at(-1), lan()], ['ROLLBACK', 1]);
  }
});

// studio-native-auth:217
test('omläsningen sker i den transaktion som redan är öppen och behåller dess lås', async () => {
  const aktor = await scout();
  const { pool, satser, lan } = medKrok(som('webb'));
  await iSkrivning(pool, async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock(2, 0)');
    await lasOmAktor(tx, aktor);
    kravOmlast(tx, aktor);
    // Nästlat arbete är samma transaktion, så märket gäller där också.
    await transaktion(pool, async (inre) => kravOmlast(inre, aktor));
    const { rows } = await db.admin.query('SELECT pg_try_advisory_xact_lock(2, 0) AS fritt');
    assert.equal(rows[0]!.fritt, false);
  });
  assert.deepEqual([lan(), satser.filter((sql) => sql.startsWith('BEGIN')).length], [1, 1]);
});

// studio-native-auth:352
test('ett nej som någon fångar ger ingen rätt att skriva, och allt rullas tillbaka', async () => {
  const aktor = await scout();
  await db.admin.query(`UPDATE identity.accounts SET ${nyttLosenord()} WHERE id = $1`, [aktor.kontoId]);
  const { pool, satser, lan } = medKrok(som('webb'));
  await assert.rejects(iSkrivning(pool, async (tx) => {
    await tx.query("UPDATE identity.accounts SET display_name = 'Skrivet ändå' WHERE id = $1", [ID.konton.bAdmin]);
    await assert.rejects(lasOmAktor(tx, aktor), utloggad);
    kravOmlast(tx, aktor);
  }), kodfel);
  assert.deepEqual([satser.at(-1), lan()], ['ROLLBACK', 1]);
  const { rows } = await db.admin.query('SELECT display_name FROM identity.accounts WHERE id = $1', [ID.konton.bAdmin]);
  assert.equal(rows[0]!.display_name, 'Administratör B');
});

// database-roles:370, delen om konton och epok
test('webben skapar ett konto, loggar in det och byter roll, och databasens trigger höjer epoken åt den', async () => {
  const webb = som('webb');
  const { salt, hash } = await hashaLosenord('ett eget provord');
  const { rows } = await webb.query<{ id: string }>(
    "INSERT INTO identity.accounts (role, display_name, password_salt, password_hash) VALUES ('admin', 'Nytt konto', $1, $2) RETURNING id", [salt, hash]);
  const { aktor } = await inloggad('scout', rows[0]!.id);
  assert.equal(aktor.epok, 1);
  await iSkrivning(webb, (tx) => lasOmAktor(tx, aktor));
  await webb.query("UPDATE identity.accounts SET role = 'developer' WHERE id = $1", [aktor.kontoId]);
  assert.equal((await webb.query('SELECT epoch FROM identity.accounts WHERE id = $1', [aktor.kontoId])).rows[0]!.epoch, 2);
  await assert.rejects(iSkrivning(webb, (tx) => lasOmAktor(tx, aktor)), utloggad);
  await assert.rejects(webb.query('UPDATE identity.accounts SET epoch = 1 WHERE id = $1', [aktor.kontoId]), { code: '42501' });
});

test('en utloggning väntar på det pågående kommandot, som går klart, och nästa kommando nekas', async () => {
  const aktor = await spelare();
  const motor = som('spelserver');
  const handelser: string[] = [];
  const [last, fri] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const kommando = iSkrivning(motor, async (tx) => {
    await lasOmAktor(tx, aktor);
    last.resolve();
    await fri.promise;
    kravOmlast(tx, aktor);
    handelser.push('kommandot klart');
  });
  await last.promise;
  const utloggning = iSkrivning(som('webb'), (tx) => stangSessioner(tx, { session: aktor.session })).then(() => handelser.push('utloggad'));
  await nagonVantar();
  fri.resolve();
  await Promise.all([kommando, utloggning]);
  assert.deepEqual(handelser, ['kommandot klart', 'utloggad']);
  await assert.rejects(iSkrivning(motor, (tx) => lasOmAktor(tx, aktor)), utloggad);
});

// Utan kontots lås går varje nytt delat radlås före den som väntar, och då kan en session hålla sin egen utloggning borta.
test('ett nytt kommando ställer sig bakom utloggningen som redan väntar, och nekas sedan', async () => {
  for (const yta of ['scout', 'operator'] as const) {
    const { aktor } = await inloggad(yta);
    const webb = som('webb');
    const [last, fri] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const pagar = iSkrivning(webb, async (tx) => {
      await lasOmAktor(tx, aktor);
      last.resolve();
      await fri.promise;
    });
    await last.promise;
    const utloggning = iSkrivning(webb, async (tx) => {
      await lasKontoEnsamt(tx, aktor.kontoId.toUpperCase());
      await stangSessioner(tx, { kontoId: aktor.kontoId });
    });
    await nagonVantar();
    const nasta = iSkrivning(webb, (tx) => lasOmAktor(tx, aktor)).then(() => 'gick före', (fel: { kod?: string }) => fel.kod);
    // Går kommandot före är det klart nu. Annars står två i kö.
    await Promise.race([nasta, nagonVantar(2)]);
    fri.resolve();
    await Promise.all([pagar, utloggning]);
    assert.equal(await nasta, 'ej_inloggad', yta);
  }
});

// Inloggningen tar samma lås. Annars går en ny inloggning före utloggningen eller lösenordsbytet som väntar.
// Ordningen läses i databasen, aldrig ur svaren: låset släpps innan svaret på COMMIT har kommit fram, och då kan hela
// inloggningen hinna bli klar. Här hålls det svaret tills inloggningen är klar, så att det händer varje gång.
test('en ny inloggning ställer sig bakom utloggningen som redan väntar', async () => {
  const { aktor } = await inloggad('scout');
  const webb = som('webb');
  const [last, fri, inne] = [Promise.withResolvers<void>(), Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const pagar = iSkrivning(webb, async (tx) => {
    await lasOmAktor(tx, aktor);
    last.resolve();
    await fri.promise;
  });
  await last.promise;
  const sentSvar = medKrok(webb, { efter: (sql) => (sql === 'COMMIT' ? inne.promise : undefined) });
  const utloggning = iSkrivning(sentSvar.pool, async (tx) => {
    await lasKontoEnsamt(tx, aktor.kontoId);
    await stangSessioner(tx, { kontoId: aktor.kontoId });
  });
  await nagonVantar();
  const inloggning = iSkrivning(webb, (tx) => utfardaSession(tx, { kontoId: aktor.kontoId, yta: 'scout', nu: NU }));
  void Promise.allSettled([inloggning]).then(() => inne.resolve());
  // Går inloggningen före är den klar nu. Annars står två i kö.
  await Promise.race([inloggning, nagonVantar(2)]);
  fri.resolve();
  await Promise.all([pagar, utloggning, inloggning]);
  // Utloggningen tar bort varje session som finns när den får låset. Bara en som utfärdas efter den är kvar.
  const { rows } = await db.admin.query(
    'DELETE FROM identity.sessions WHERE account_id = $1 RETURNING digest = $2 AS gammal', [aktor.kontoId, aktor.session]);
  assert.deepEqual(rows, [{ gammal: false }]);
});

test('bara en aktör som är omläst i samma transaktion släpps igenom', async () => {
  const aktor = await scout();
  const webb = som('webb');
  await iSkrivning(webb, async (tx) => {
    assert.throws(() => kravOmlast(tx, aktor), kodfel, 'inte omläst än');
    await lasOmAktor(tx, aktor);
    kravOmlast(tx, aktor);
    kravScoutratt(tx, aktor, 'konto.lasa');
    assert.throws(() => kravScoutratt(tx, aktor, 'spel.publicera'), nekad, 'en rätt som vyn Chef saknar');
    const hemgjord: Aktor = Object.freeze({ ...aktor });
    const bytt = Object.freeze({ ...aktor, vy: 'utvecklare' as const });
    for (const falsk of [hemgjord, bytt]) {
      assert.throws(() => kravOmlast(tx, falsk), kodfel);
      await assert.rejects(lasOmAktor(tx, falsk), kodfel);
    }
    assert.throws(() => kravScoutratt(tx, bytt, 'spel.publicera'), kodfel);
    assert.throws(() => Object.assign(aktor, { vy: 'utvecklare' }), TypeError);
    assert.throws(() => kravOmlast(webb, aktor), kodfel, 'poolen');
  });
  await iSkrivning(webb, async (tx) => assert.throws(() => kravOmlast(tx, aktor), kodfel, 'en annan transaktion'));
});

test('en aktör som läses i en läsande transaktion är omläst där, men inte i en skrivande', async () => {
  const { huvuden } = await inloggad('player');
  await transaktion(som('webb'), async (tx) => kravOmlast(tx, await las(tx, 'player', huvuden)), { lage: 'las' });
  await iSkrivning(som('webb'), async (tx) => {
    const aktor = await las(tx, 'player', huvuden);
    assert.throws(() => kravOmlast(tx, aktor), kodfel, 'Läst utan lås.');
  });
});

test('omläsningen går som webb, studio och spelserver', async () => {
  for (const [roll, yta] of [['webb', 'operator'], ['studio', 'scout'], ['spelserver', 'player']] as const) {
    const { aktor } = await inloggad(yta);
    await iSkrivning(som(roll), (tx) => lasOmAktor(tx, aktor));
    await lasOmAktor(som(roll), aktor);
  }
});

test('en session som går ut medan låset väntar nekas', async () => {
  // Två väntningar: på kontots lås och på sessionens. Raderna ändras inte, bara tiden går.
  for (const tabell of ['accounts', 'sessions'] as const) {
    const { aktor: lang, huvuden } = await inloggad('player');
    await db.admin.query(
      "UPDATE identity.sessions SET expires_at = date_trunc('milliseconds', clock_timestamp()) + interval '1500 ms' WHERE digest = $1", [lang.session]);
    const aktor = await las(som('webb'), 'player', huvuden, new Date());
    const sparr = await db.admin.connect();
    try {
      await sparr.query('BEGIN');
      const [villkor, varde] = tabell === 'accounts' ? ['id', aktor.kontoId] : ['digest', aktor.session];
      await sparr.query(`SELECT FROM identity.${tabell} WHERE ${villkor} = $1 FOR UPDATE`, [varde]);
      const vantar = assert.rejects(iSkrivning(som('spelserver'), (tx) => lasOmAktor(tx, aktor)), utloggad, tabell);
      await nagonVantar();
      await new Promise((klar) => setTimeout(klar, aktor.gallerTill.getTime() - Date.now() + 100));
      await sparr.query('COMMIT');
      await vantar;
    } finally {
      sparr.release();
    }
  }
});

test('spelarens eget läsbevis gäller bara spelaren själv, transaktionen och rätten egna_pengar.lasa', async () => {
  const aktor = await spelare();
  const chef = await scout();
  const webb = som('webb');
  let gammalt: ReturnType<typeof egetBevis> | undefined;
  await iSkrivning(webb, async (tx) => {
    assert.throws(() => egetBevis(tx, aktor), kodfel, 'före omläsningen');
    await lasOmAktor(tx, aktor);
    gammalt = egetBevis(tx, aktor);
    // Exakt det ord som grund/planbok kräver för saldo, historik och rundor. Ett annat ord stänger ute alla spelare.
    assert.deepEqual(kravLasbevis(tx, gammalt, ['egna_pengar.lasa']), { slag: 'spelare', spelarId: ID.spelare.a1 });
    assert.throws(() => kravLasbevis(tx, gammalt!, ['spelare.lasa', 'rapport.lasa']), { kod: 'nekad' });
    assert.throws(() => egetBevis(tx, { ...aktor, kontoId: ID.spelare.a2 }), kodfel, 'en annan spelares id');
    await lasOmAktor(tx, chef);
    assert.throws(() => egetBevis(tx, chef as unknown as SpelarAktor), nekad, 'Scout är ingen spelare');
  });
  await iSkrivning(webb, async (tx) => {
    assert.throws(() => kravLasbevis(tx, gammalt!, ['egna_pengar.lasa']), { kod: 'nekad' });
    assert.throws(() => egetBevis(tx, aktor), kodfel);
  });
});
