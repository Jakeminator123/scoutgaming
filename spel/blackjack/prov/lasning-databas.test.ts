// Läget och medlemskapet mot databasen: vilken anslutning en läsning går på, och att en förlorad plats aldrig ger tillbaka
// någon annans insats. Platsernas fall är samma som i lasning.test.ts, här med riktiga reservationer. Belopp är hela ören.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { skapaSpelare } from '@scout/grund-planbok/konto';
import type { Bordslager, Klockhandelse, Spelversion } from '@scout/grund-spelbord/portar';
import { ID } from '@scout/prov-fixtur';
import { provaRegler } from '../spelbord/index.ts';
import type { Bordstillstand } from '../spelbord/typer.ts';
import { type Bordet, bordMot, nekas, SPELARE } from './bordshjalp.ts';
import { allt, type Databasbas, lagret, laggUtSpel, nyVersion, pglite, sattSpelet, START, type Utlagt } from './databashjalp.ts';

const { ett, tva, tre } = SPELARE;
/** Den fjärde spelaren i spelets valuta. Fixturens fjärde har euro, och databasen läser valutan ur hennes rad. */
const fyra = '00000000-0000-4000-8000-0000000a3a3a';
/** Varken ett bord eller en spelare. */
const OKANT = '00000000-0000-4000-8000-0000000fffff';

// Läsningen -------------------------------------------------------------------------------------------------------

type Anrop = { klient: number | null; sql: string };
/** Databasen bakom en pool som skriver upp varje sats. klient är null när frågan går direkt på poolen. */
function inspelad(pool: Databaspool, faller: (sql: string) => Error | null = () => null) {
  const anrop: Anrop[] = [];
  const slappta: boolean[] = [];
  const notera = (klient: number | null, sql: string): void => {
    anrop.push({ klient, sql });
    const fel = faller(sql);
    if (fel) throw fel;
  };
  const inspelning: Databaspool = {
    async query(sql, varden) {
      notera(null, sql);
      return pool.query(sql, varden);
    },
    async connect() {
      const klient = await pool.connect();
      const nr = slappta.push(false) - 1;
      return {
        async query(sql, varden) {
          notera(nr, sql);
          return klient.query(sql, varden);
        },
        release(kasta) {
          assert.equal(slappta[nr], false, 'klienten lämnas tillbaka en gång');
          slappta[nr] = true;
          klient.release(kasta);
        },
      };
    },
    end: () => pool.end(),
  };
  return { pool: inspelning, anrop, slappta, antal: (monster: RegExp): number => anrop.filter(({ sql }) => monster.test(sql)).length };
}

const VERSIONSLASNING = /\bpublish\.game_versions\b/;
const LAS = /pg_advisory|\bFOR (?:NO KEY UPDATE|UPDATE|KEY SHARE|SHARE)\b/;

test('den aktuella versionen läses direkt på poolen, utan transaktion, skrivning eller lås', async (t) => {
  const bas = await pglite(t);
  const spel = await laggUtSpel(bas);
  assert.equal(await nyVersion(bas, spel, { sprak: 'en', forval: 'prive' }), 2);
  const { pool, anrop } = inspelad(bas.som('spelserver'));
  const { read, presence } = lagret(bas, { pool });
  const fore = await allt(bas);

  // I en skrivskyddad session nekar databasen själv varje skrivning och varje lås på en rad. PGlite har bara en session.
  await bas.admin.query('SET default_transaction_read_only = on');
  let version: Spelversion;
  try {
    version = await read.version(spel.bordId);
    assert.deepEqual(anrop.map(({ klient }) => klient), [null, null], 'bordets spel och sedan versionen, utan en egen klient');
    assert.ok(anrop.every(({ sql }) => !LAS.test(sql)));
    assert.equal(anrop.filter(({ sql }) => VERSIONSLASNING.test(sql)).length, 1);
    // Motprovet: skyddet är på.
    await assert.rejects(presence.touch(spel.bordId, ett, START), { code: '25006' });
    await assert.rejects(bas.admin.query('SELECT FROM play.tables FOR SHARE'), { code: '25006' });
  } finally {
    await bas.admin.query('SET default_transaction_read_only = off');
  }
  const { granser, tider } = provaRegler({ sprak: 'en', forval: 'prive' });
  assert.deepEqual(version, {
    gameId: spel.spelId, operatorId: ID.bolag.a, spel: 'blackjack', valuta: 'SEK', version: 2, sprak: 'en',
    sceneId: ID.scener.scen1, sceneVersion: 1, backgroundId: null, tableDesignId: null, ownTableDesignId: null,
    granser, tider,
  });
  assert.deepEqual(await allt(bas), fore);
});

test('en version läses med sitt nummer. En som saknas ger koden saknas, och ett fel i databasen blir aldrig det', async (t) => {
  const bas = await pglite(t);
  const spel = await laggUtSpel(bas);
  const { bordId } = spel;
  await nyVersion(bas, spel, { sprak: 'en', forval: 'prive' });
  // En runda på version 1 spelas klart också när spelet är pausat och en nyare version är utlagd.
  await sattSpelet(bas, spel, 'paused');
  const { read } = lagret(bas);
  const [forsta, aktuell] = [await read.version(bordId, 1), await read.version(bordId)];
  assert.deepEqual([forsta.version, forsta.sprak, forsta.granser.minMinor], [1, 'sv', 100]);
  assert.deepEqual([aktuell.version, aktuell.sprak, aktuell.granser.minMinor], [2, 'en', 500]);
  for (const nr of [3, 0, 1.5, 2 ** 40]) await assert.rejects(read.version(bordId, nr), { name: 'PubliceringsFel', kod: 'saknas' });
  await assert.rejects(read.version(OKANT), /Bordet finns inte/);

  // Det som ska hända när läsningen faller: utanför enheten når felet fram, och i enheten rullas allt annat tillbaka.
  const fore = await allt(bas);
  const faller = async (pool: Databaspool, nr: number, vantat: { kod: string; cause?: string }): Promise<void> => {
    const inspelning = inspelad(pool);
    const lager = lagret(bas, { pool: inspelning.pool });
    const stammer = (fel: Error & { kod?: string }): boolean => {
      assert.deepEqual([fel.name, fel.kod, fel.cause], ['PubliceringsFel', vantat.kod, vantat.cause]);
      return true;
    };
    await assert.rejects(lager.read.version(bordId, nr), stammer);
    assert.deepEqual(inspelning.slappta, [], 'läsningen tar ingen klient');
    await assert.rejects(lager.runLocked({ rooms: [bordId], players: [ett] }, 'klocka', async (tx) => {
      await tx.pause.extend(ett, START);
      await tx.versioner.fryst(bordId, nr);
    }), stammer);
    assert.deepEqual([inspelning.anrop.at(-1)!.sql, inspelning.antal(/^COMMIT/), inspelning.slappta], ['ROLLBACK', 0, [true]]);
    assert.deepEqual(await allt(bas), fore);
  };
  await faller(bas.som('spelserver'), 3, { kod: 'saknas' });
  const borta = inspelad(bas.som('spelserver'), (sql) =>
    VERSIONSLASNING.test(sql) ? Object.assign(new Error('anslutningen försvann'), { code: '08006' }) : null);
  await faller(borta.pool, 1, { kod: 'lagring', cause: '08006' });
  // Och ett fel som databasen själv ger.
  await bas.admin.query('REVOKE SELECT ON publish.game_versions FROM spelserver');
  await faller(bas.som('spelserver'), 1, { kod: 'lagring', cause: '42501' });
});

test('i en enhet läses versionen på enhetens anslutning, efter låsen, och read går direkt på poolen', async (t) => {
  const bas = await pglite(t);
  const spel = await laggUtSpel(bas);
  const { bordId } = spel;
  await nyVersion(bas, spel);
  const { pool, anrop, slappta, antal } = inspelad(bas.som('spelserver'));
  const lager = lagret(bas, { pool });
  const enheten = (): Promise<void> => lager.runLocked({ rooms: [bordId], players: [ett] }, 'klocka', async (tx) => {
    const { version, oppet } = await tx.versioner.aktuell(bordId);
    assert.deepEqual([version.version, oppet], [2, true]);
    assert.equal((await tx.versioner.fryst(bordId, 1)).version, 1);
  });
  const satt: [string, () => Promise<void>][] = [
    ['ensam', enheten],
    // Klockans enhet i en yttre transaktion delar dess klient, och det yttre sparar.
    ['i en yttre transaktion', () => transaktion(pool, async () => {
      await enheten();
      assert.equal(antal(/^COMMIT/), 0, 'enheten sparar inte själv');
    }, { globalaLas: ['spel'] })],
  ];
  for (const [namn, kor] of satt) {
    anrop.length = 0;
    slappta.length = 0;
    await kor();
    assert.deepEqual(slappta, [true], `${namn}: en enda klient, och den är tillbaka`);
    assert.ok(anrop.every(({ klient }) => klient === 0), `${namn}: ingen fråga går vid sidan av`);
    assert.deepEqual([antal(/^BEGIN/), antal(/^COMMIT/), antal(VERSIONSLASNING)], [1, 1, 2], namn);
    assert.equal(antal(/\bFOR NO KEY UPDATE\b/), 2, `${namn}: bordets och spelarens rad`);
    const forsta = anrop.findIndex(({ sql }) => VERSIONSLASNING.test(sql));
    const sistaLaset = anrop.findLastIndex(({ sql }) => LAS.test(sql));
    assert.ok(sistaLaset >= 0 && sistaLaset < forsta, `${namn}: alla lås är tagna före den första läsningen`);
  }

  anrop.length = 0;
  slappta.length = 0;
  assert.deepEqual([(await lager.read.version(bordId)).version, (await lager.read.version(bordId, 1)).version], [2, 1]);
  assert.deepEqual(slappta, []);
  assert.equal(antal(VERSIONSLASNING), 2);
  assert.ok(anrop.every(({ klient }) => klient === null));
});

test('valutan och det tillgängliga beloppet kommer ur en enda fråga, utan skrivning eller lås', async (t) => {
  const bas = await pglite(t);
  const spel = await laggUtSpel(bas);
  const { bordId } = spel;
  await reservera(bas, spel, ett, 12_500);
  const { pool, anrop } = inspelad(bas.som('spelserver'));
  const lager = lagret(bas, { pool });
  const KONTO = /\bplay\.(?:players|wallet_reservations)\b/;
  const fore = await allt(bas);
  for (const [vem, vantat] of [
    [ett, { available: 87_500, currency: 'SEK' }],
    [ID.spelare.b1, { available: 100_000, currency: 'EUR' }],
  ] as const) {
    anrop.length = 0;
    assert.deepEqual(await lager.read.funds(vem), vantat);
    assert.equal(anrop.length, 1, 'två frågor hade kunnat ge valutan och beloppet ur var sitt läge');
    assert.equal(anrop[0]!.klient, null);
    assert.ok(KONTO.test(anrop[0]!.sql) && !LAS.test(anrop[0]!.sql));
    // Läget som spelaren får läser dem på samma sätt.
    anrop.length = 0;
    const { me } = await bordMot(lager, { start: START, bordId }).lage(vem);
    assert.deepEqual({ available: me.available, currency: me.currency }, vantat);
    assert.equal(anrop.filter(({ sql }) => KONTO.test(sql)).length, 1);
  }
  await nekas(lager.read.funds(OKANT), 'PLAYER_UNAVAILABLE');
  assert.deepEqual(await allt(bas), fore);
});

// Platserna och medlemskapet: medlemskapet hänger inte på den sista tomma platsen -----------------------------------

const tomtInsatsbord = () => Array.from({ length: 7 }, () => ({ main: 0, pp: 0, tp: 0 }));
const lamna = async (bord: Bordet, vem: string) => bord.skicka(vem, 'leave', { memberGen: (await bord.lage(vem)).me.memberGen });
const disponibelt = async (bord: Bordet, vem: string): Promise<number> => (await bord.lager.read.funds(vem)).available;
const kommer = (bord: Bordet): Promise<readonly Klockhandelse[]> => bord.koordinator.dueTicks(bord.tid, {});

/** Pengar som är lovade vid ett annat bord. Reservationen är riktig, så spelarens saldo är oförändrat. */
const reservera = (bas: Databasbas, { bordId }: Utlagt, vem: string, amount: number): Promise<void> => {
  assert.notEqual(bordId, ID.bord.oppet);
  return lagret(bas).runLocked({ rooms: [ID.bord.oppet], players: [vem] }, 'klocka', (tx) =>
    tx.wallet.reserve(vem, { reservationId: 'ett annat bord', roomId: ID.bord.oppet, kind: 'stake', amount }));
};
/** Skriver om bordets sparade tillstånd, genom lagret: ett gammalt tillstånd som inget kommando ger. */
const andra = ({ runLocked }: Bordslager, bordId: string, gor: (tillstand: Bordstillstand) => void): Promise<void> =>
  runLocked({ rooms: [bordId], players: [] }, 'klocka', async (tx) => {
    const rad = (await tx.rooms.read(bordId))!;
    gor(rad.tillstand as Bordstillstand);
    await tx.rooms.write(bordId, { ...rad, version: rad.version + 1, iSpel: [] });
  });
/** Alla reservationer, ur databasen: vem som har lovat vad. */
const lovat = async (bas: Databasbas): Promise<unknown[]> =>
  (await bas.admin.query('SELECT player_id AS vem, kind, amount_minor AS belopp FROM play.wallet_reservations ORDER BY reservation_id')).rows;

/** Ett utlagt spel med fyra spelare i dess valuta. */
async function platserna(t: TestContext) {
  const bas = await pglite(t);
  const spel = await laggUtSpel(bas);
  const { valuta } = await transaktion(bas.som('webb'), (tx) => skapaSpelare(tx, {
    spelarId: fyra, bolagId: ID.bolag.a, namnnyckel: 'spelare-a3', epost: null, visningsnamn: 'Spelare A3', sprak: 'sv',
    losenord: { salt: 'a'.repeat(32), hash: 'b'.repeat(128) }, aktorId: null,
  }));
  assert.equal(valuta, 'SEK');
  const lager = lagret(bas);
  return { bas, spel, lager, bord: bordMot(lager, { start: START, bordId: spel.bordId }) };
}

test('en tagen tom plats tar inte medlemskapet: spelaren är kvar, överlever en omstart och satsar utan att sätta sig igen', async (t) => {
  const { bas, spel: { bordId }, lager, bord } = await platserna(t);
  await bord.anslut(ett, [3]);
  const generation = (await bord.lage(ett)).me.memberGen;
  await andra(lager, bordId, ({ ready }) => void ready.push(ett)); // ett gammalt tillstånd: klar utan insats
  await bord.anslut(tva, [3]);
  const { me, players } = await bord.lage(ett);
  assert.deepEqual([me.seats, me.memberGen, me.active], [[], generation, true]);
  assert.equal(players.find(({ id }) => id === ett)!.ready, false);
  await bord.satsa(ett, 3, 500);
  await nekas(bord.satsa(tva, 3, 500), 'NOT_YOUR_BOX');
  await nekas(bord.anslut(tva, [3]), 'SEAT_TAKEN');
  assert.deepEqual(await lovat(bas), [{ vem: ett, kind: 'stake', belopp: 500 }]);
  bord.starta();
  const utanPlats = await bord.lage(tva);
  assert.deepEqual([utanPlats.me.active, utanPlats.me.seats], [true, []]);
  assert.ok(utanPlats.players.some(({ id, seats }) => id === tva && seats.length === 0));
  await bord.satsa(tva, 4, 500);
  assert.deepEqual((await bord.lage(tva)).me.seats, [4]);
  await bord.anslut(tre, [6]);
  await bord.satsa(ett, 6, 500);
  await bord.anslut(fyra, [2]);
  const startad = async (vem: string): Promise<unknown> => ((await bord.klar(vem)).result as { started: boolean }).started;
  assert.equal(await startad(ett), false, 'den andra som har satsat måste också bli klar');
  assert.equal(await startad(tva), true, 'den som inte har satsat håller inte upp rundan, med eller utan tom plats');
  await lamna(bord, tre);
  assert.equal((await bord.lage(tre)).me.active, false, 'den som inte har en hand lämnar genast');
  await nekas(bord.satsa(tre, 5, 500), 'NOT_SEATED');
  assert.equal((await bord.spelaKlart()).phase, 'settled');
  const { lastSettlement } = (await lager.read.room(bordId))!.tillstand as Bordstillstand;
  assert.deepEqual([ett, tva].map((vem) => lastSettlement[vem]!.hander.map(({ box }) => box).sort()), [[3, 6], [4]]);
  // Bara de två som hade en hand har betalat, och varje spelare för sina egna platser.
  const { rows } = await bas.admin.query(
    "SELECT player_id AS vem, -sum(amount_minor)::bigint AS dragit FROM play.ledger WHERE kind = 'stake' GROUP BY player_id ORDER BY 1",
  );
  assert.deepEqual(rows, [{ vem: ett, dragit: 1000 }, { vem: tva, dragit: 500 }]);
  assert.equal((await bord.lage(tre)).me.active, false);
  for (const vem of [ett, tva, fyra]) await lamna(bord, vem);
  const tomt = await bord.lage(tre);
  assert.deepEqual([tomt.phase, tomt.owners], ['bets', Array(7).fill(null)]);
  await bord.anslut(tre, [2]);
  assert.equal((await bord.lage(tre)).me.active, true, 'det går att sätta sig vid det tomma bordet igen');
});

for (const satt of ['join', 'bet'] as const) {
  test(`den som tar en plats med ${satt} får aldrig tillbaka den förra ägarens insats genom att ångra`, async (t) => {
    const { bas, bord } = await platserna(t);
    await bord.anslut(ett, [0]);
    await bord.anslut(tva, [1]);
    await bord.satsa(ett, 0, 10_000);
    await bord.satsa(tva, 1, 500);
    const falt = { windowId: (await bord.lage()).windowId };
    await bord.skicka(ett, 'clear', falt);
    assert.deepEqual(await lovat(bas), [{ vem: tva, kind: 'stake', belopp: 500 }]);
    if (satt === 'join') await bord.anslut(tva, [0, 1]);
    await bord.satsa(tva, 0, 500);
    assert.deepEqual((await bord.lage(tva)).me.seats, [0, 1]);
    assert.equal(await disponibelt(bord, tva), 99_000);
    await bord.skicka(tva, 'undo', falt);
    assert.deepEqual((await bord.lage(tva)).bets.map(({ main }) => main), [0, 500, 0, 0, 0, 0, 0]);
    assert.deepEqual(await lovat(bas), [{ vem: tva, kind: 'stake', belopp: 500 }]);
    await bord.skicka(tva, 'undo', falt);
    assert.deepEqual((await bord.lage(tva)).bets, tomtInsatsbord());
    assert.deepEqual(await lovat(bas), [], 'de egna insatserna går att ångra, utan någon annans pengar');
    assert.deepEqual([await disponibelt(bord, ett), await disponibelt(bord, tva)], [100_000, 100_000]);
  });
}

test('en nekad insats på en tom plats rullar tillbaka allt i databasen: ägare, generationer, medlemskap, klar, ångra och plånbok', async (t) => {
  const { bas, spel, lager, bord } = await platserna(t);
  await reservera(bas, spel, ett, 99_000);
  await bord.anslut(ett, [0]);
  await bord.anslut(tva, [1]);
  await bord.anslut(tre, [6]);
  await bord.anslut(fyra, [3]);
  const falt = { windowId: (await bord.lage()).windowId };
  await bord.satsa(fyra, 3, 10_000);
  await bord.satsa(ett, 0, 500);
  await bord.skicka(ett, 'clear', falt);
  await bord.skicka(fyra, 'clear', falt);
  await bord.satsa(tre, 6, 500);
  await bord.satsa(tva, 0, 500);
  await bord.klar(tre);
  await andra(lager, spel.bordId, ({ ready }) => void ready.push(fyra));
  assert.equal(await disponibelt(bord, ett), 1000);
  const fore = await allt(bas);
  await nekas(bord.satsa(ett, 3, 2500), 'INSUFFICIENT_BALANCE');
  assert.deepEqual(await allt(bas), fore);
  await bord.satsa(ett, 3, 500);
  assert.deepEqual((await bord.lage(ett)).me.seats, [3]);
  assert.equal((await bord.lage(fyra)).players.find(({ id }) => id === fyra)!.ready, false);
  assert.equal(await disponibelt(bord, ett), 500);
});

test('ett medlemskap utan plats varar så länge spelaren är uppkopplad, tar slut med frånvaron och bryr sig inte om gamla händelser', async (t) => {
  const { spel: { bordId }, lager, bord } = await platserna(t);
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [3]);
  await lamna(bord, tva);
  assert.deepEqual((await bord.lage()).owners, Array(7).fill(null));
  bord.tid += 100_000;
  await bord.koordinator.seen(bordId, ett);
  assert.deepEqual(await kommer(bord), [], 'klockan på 90 s gäller den som har en plats');
  bord.tid += 120_000;
  const [gammal] = await kommer(bord);
  assert.deepEqual([gammal!.playerId, gammal!.kind], [ett, 'seat.release']);
  await bord.koordinator.seen(bordId, ett);
  assert.equal((await bord.koordinator.tick(gammal!)).outcome, 'superseded', 'den som kom tillbaka är inte längre frånvarande');
  bord.tid += 120_000;
  const [iTur] = await kommer(bord);
  assert.equal((await bord.koordinator.tick(iTur!)).outcome, 'applied');
  assert.equal((await bord.lage()).me.active, false);
  await bord.anslut(ett, [0]);
  assert.equal((await bord.koordinator.tick(iTur!)).replay, true, 'den gamla generationens händelse når inte det nya medlemskapet');
  assert.equal((await bord.lage()).me.active, true);
  assert.deepEqual((await lager.read.members(bordId, { activeOnly: true })).map(({ actorId }) => actorId), [ett]);
  assert.equal((await lager.read.members(bordId)).length, 2, 'också de som har lämnat finns kvar med sin generation');
});
