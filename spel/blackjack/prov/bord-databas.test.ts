// Bordet mot databasen med två processer: låsen, omtagen, återrullningen och samma pengar från två håll (N23).
// En process är en koordinator med sin egen pool. Det som gäller lås körs i riktig PostgreSQL. Resten körs i PGlite, som
// har en enda session. Belopp är hela ören.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import type { Databaspool, Klient, Rad, Tx } from '@scout/grund-databas';
import { ledgerKey, WalletDenied } from '@scout/grund-planbok/regler';
import { lasSkounderlag, skapaBordskorning } from '@scout/grund-spelbord';
import { type Bordslager, type Klockhandelse, type Kommandoenhet, type Lasplan, LockSetExceeded, type Utkorgsrad } from '@scout/grund-spelbord/portar';
import { nyPglite } from '@scout/prov-databas';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import { type Skobevis, verifyShoe } from '../karna/skobevis.ts';
import { FULL_TABLE, skapaKoordinator } from '../spelbord/koordinator.ts';
import { shoeClosingEvidence } from '../spelbord/skoavslut.ts';
import type { Bordstillstand } from '../spelbord/typer.ts';
import { BORD, type Bordet, bordMot, kommandoId, nekas, SPELARE } from './bordshjalp.ts';
import { allt, type Databasbas, lagret, laggSko, laggUtSpel, pglite, type Riktigbas, riktig, START, vantarPaLas } from './databashjalp.ts';
import { capacityShoeFixture } from './full-sko.ts';

/** Tre spelare i SEK med 100 000 ören var. BORD har nivån prive: 500 till 200 000 ören, och marker till 50 000. */
const { ett, tva, tre } = SPELARE;

/** Två processer mot samma databas. De delar slump, så att inget id kommer två gånger, och har var sin serie kommandon. */
function processer(bas: Databasbas, val: { globaltLas?: boolean; lockTimeoutMs?: number } = {}): [Bordet, Bordet] {
  const random = deterministicRandom('två processer');
  return [bordMot(lagret(bas, val), { start: START, random }), bordMot(lagret(bas, val), { start: START, random, fran: 10_000 })];
}

/** Lagret med något inlagt. fore körs när låsplanen är klar men innan låsen tas, och efter i enheten när allt är gjort. */
function medInlagg(
  lager: Bordslager,
  { fore, enhet = (e) => e, efter }: { fore?: (plan: Lasplan) => unknown; enhet?: (e: Kommandoenhet) => Kommandoenhet; efter?: () => unknown },
): Bordslager {
  type Kor = (plan: Lasplan, slag: string, gor: (e: Kommandoenhet) => Promise<unknown>) => Promise<unknown>;
  const runLocked: Kor = async (plan, slag, gor) => {
    await fore?.(plan);
    return (lager.runLocked as Kor)(plan, slag, async (e) => {
      const svar = await gor(enhet(e));
      await efter?.();
      return svar;
    });
  };
  return { ...lager, runLocked: runLocked as Bordslager['runLocked'] };
}

// Facit, som ägaren ------------------------------------------------------------------------------------------------

async function tal(bas: Databasbas, sql: string, ...varden: unknown[]): Promise<number> {
  const { rows } = await bas.admin.query<{ tal: number }>(`SELECT (${sql})::bigint AS tal`, varden);
  return rows[0]!.tal;
}
const saldot = (bas: Databasbas, vem: string): Promise<number> => tal(bas, 'SELECT balance_minor FROM play.players WHERE id = $1', vem);
const reserverat = (bas: Databasbas, vem: string): Promise<number> =>
  tal(bas, 'SELECT coalesce(sum(amount_minor), 0) FROM play.wallet_reservations WHERE player_id = $1', vem);
/** Spelarens rörelser i ledger, i ordning och utan startkrediten. */
async function rorelser(bas: Databasbas, vem: string): Promise<[string, number][]> {
  const { rows } = await bas.admin.query<{ kind: string; belopp: number }>(
    "SELECT kind, amount_minor AS belopp FROM play.ledger WHERE player_id = $1 AND kind <> 'start_credit' ORDER BY id",
    [vem],
  );
  return rows.map(({ kind, belopp }) => [kind, belopp]);
}
const kedjanHaller = async (bord: Bordet): Promise<void> => assert.equal((await bord.lager.audit.verifyChain()).ok, true);

// Lås som någon annan håller ---------------------------------------------------------------------------------------

type Last = 'play.tables' | 'play.players';
/** En annan anslutning håller raden så länge arbetet pågår. En klient och inte transaktion(): arbetet hade ärvt den. */
async function medLas(bas: Databasbas, tabell: Last, id: string, arbete: (haller: Klient) => Promise<void>): Promise<void> {
  const haller = await bas.admin.connect();
  try {
    await haller.query('BEGIN');
    assert.equal((await haller.query(`SELECT FROM ${tabell} WHERE id = $1 FOR UPDATE`, [id])).rowCount, 1);
    await arbete(haller);
  } finally {
    await haller.query('ROLLBACK');
    haller.release();
  }
}

/** Startar allt medan raden är låst, väntar tills var och en står på ett lås, och släpper dem samtidigt. */
async function samtidigt<T>(bas: Riktigbas, tabell: Last, id: string, starta: () => Promise<T>[]): Promise<PromiseSettledResult<T>[]> {
  let alla: Promise<PromiseSettledResult<T>[]> | undefined;
  try {
    await medLas(bas, tabell, id, async () => {
      const lopp = starta();
      alla = Promise.allSettled(lopp);
      await vantarPaLas(bas, lopp.length);
    });
  } finally {
    await alla;
  }
  return alla!;
}
/** Precis en gick igenom och de andra nekades med koden. Svarar med vilken. */
function enVann(utfall: readonly PromiseSettledResult<unknown>[], kod: string): number {
  const nekade = utfall.flatMap((svar) => (svar.status === 'rejected' ? [(svar.reason as { code?: unknown }).code] : []));
  assert.deepEqual(nekade, Array(utfall.length - 1).fill(kod));
  return utfall.findIndex(({ status }) => status === 'fulfilled');
}
/** Alla gick igenom. Ett fel kastas som det är. */
const allaKlara = <T>(utfall: readonly PromiseSettledResult<T>[]): T[] =>
  utfall.map((svar) => {
    if (svar.status === 'rejected') throw svar.reason;
    return svar.value;
  });

// Två processer i riktig PostgreSQL --------------------------------------------------------------------------------

test('två klienter vid två bord: samma kommando från båda drar en gång, och kedjan är en enda och hel', async (t) => {
  const bas = await riktig(t);
  const { bordId: annat } = await laggUtSpel(bas);
  const [forsta, andra] = processer(bas);
  const iListan = async () => (await andra.lager.read.schedulingRooms()).find(({ bordId }) => bordId === BORD)!;
  await Promise.all([forsta.anslut(ett, [3]), andra.anslut(tva, [4]), andra.anslut(tre, [2], { bordId: annat })]);
  const satt = await iListan();
  assert.equal(satt.occupied, true);
  await Promise.all([forsta.satsa(ett, 3, 2500), andra.satsa(tva, 4, 2500), andra.satsa(tre, 2, 2500, { bordId: annat })]);
  assert.notEqual((await iListan()).stamp, satt.stamp, 'en insats från den andra processen syns i listan');

  const [a, b] = [await forsta.lage(ett), await andra.lage(tva)];
  const gemensamt = ({ owners, bets, shoe, deadline, windowId }: typeof a) => ({ owners, bets, shoe, deadline, windowId });
  assert.deepEqual(gemensamt(a), gemensamt(b));
  assert.deepEqual(a.owners, [null, null, null, ett, tva, null, null]);
  assert.deepEqual((await forsta.lage(tre, { bordId: annat })).owners.filter(Boolean), [tre]);

  await forsta.klar(ett);
  const start = () => [{ windowId: a.windowId }, { commandId: kommandoId(50_001) }] as const;
  const svar = await Promise.all([forsta.skicka(tva, 'ready', ...start()), andra.skicka(tva, 'ready', ...start())]);
  assert.deepEqual(svar.map(({ replay }) => replay).sort(), [false, true]);
  assert.deepEqual(svar[0]!.result, svar[1]!.result);
  assert.equal((svar[0]!.result as { started: boolean }).started, true);
  for (const vem of [ett, tva]) {
    assert.equal(await saldot(bas, vem), 97_500);
    assert.deepEqual(await rorelser(bas, vem), [['stake', -2500]]);
  }
  assert.equal((await forsta.lage(tre, { bordId: annat })).phase, 'bets');
  assert.deepEqual(await rorelser(bas, tre), []);

  const kedja = await forsta.lager.audit.verifyChain();
  assert.ok(kedja.ok);
  assert.equal(kedja.head!.seq, await tal(bas, 'SELECT count(*) FROM play.table_audit'));
  assert.equal(await tal(bas, 'SELECT count(DISTINCT table_id) FROM play.table_audit'), 2, 'båda borden står i samma kedja');
});

test('utkorgens kvittens avbryts av databasens tidsgräns, och nästa försök levererar raden', async (t) => {
  const bas = await riktig(t);
  const granser = async (pool: Databaspool) => {
    const visa = async (namn: string) => (await pool.query<Record<string, string>>(`SHOW ${namn}`)).rows[0]![namn];
    return [await visa('statement_timeout'), await visa('lock_timeout')];
  };
  // Kvittensen är en fråga direkt på poolen. Dess enda gräns är rollens, och den gäller varje ny anslutning.
  assert.deepEqual(await granser(bas.som('spelserver')), ['15s', '5s']);
  // Samma gräns på samma roll, men kortare och bara i provets egen databas.
  await bas.admin.query(`DO $$ BEGIN
    EXECUTE format('ALTER ROLE spelserver IN DATABASE %I SET lock_timeout = ''200ms''', current_database());
  END $$`);
  const pool = bas.som('spelserver');
  assert.deepEqual(await granser(pool), ['15s', '200ms']);

  const bord = bordMot(lagret(bas, { pool }), { start: START });
  const { outbox } = bord.lager;
  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 2500);
  await bord.klar(ett);
  const vantar = await outbox.pending();
  assert.equal(vantar.length, 1);
  const rad = vantar[0]!;
  const visade: Utkorgsrad[] = [], fel: unknown[] = [];
  const leverera = () =>
    bord.koordinator.deliverOutbox(async (den) => {
      visade.push(den);
      return 'applied';
    }, { onRoomError: (_, orsak) => fel.push((orsak as { code?: unknown }).code) });

  const haller = await bas.admin.connect();
  try {
    await haller.query('BEGIN');
    const { rowCount } = await haller.query('SELECT FROM play.presentation_outbox WHERE table_id = $1 AND ver = $2 FOR UPDATE', [BORD, rad.ver]);
    assert.equal(rowCount, 1);
    assert.deepEqual(await leverera(), { delivered: 0, superseded: 0, failed: 1 });
    assert.deepEqual(fel, ['55P03']);
    assert.deepEqual(await outbox.pending(), [rad], 'raden ligger kvar som den var');
    assert.equal(await outbox.deliveredVer(BORD), 0);
  } finally {
    await haller.query('ROLLBACK');
    haller.release();
  }
  assert.deepEqual(await leverera(), { delivered: 1, superseded: 0, failed: 0 });
  assert.deepEqual(visade, [rad, rad]);
  assert.deepEqual(await outbox.pending(), []);
  assert.equal(await outbox.deliveredVer(BORD), rad.ver);
});

test('två vill ha samma plats samtidigt: en får den och den andra får veta att platsen har ändrats', async (t) => {
  const bas = await riktig(t);
  const [forsta, andra] = processer(bas);
  const satt = (bord: Bordet, vem: string) => bord.skicka(vem, 'join', { memberGen: 0, seats: [0], seatGens: { 0: 0 } });
  const vann = enVann(await samtidigt(bas, 'play.tables', BORD, () => [satt(forsta, ett), satt(andra, tva)]), 'STALE_COMMAND');
  const lage = await forsta.lage(ett);
  assert.deepEqual(lage.owners, [[ett, tva][vann], null, null, null, null, null, null]);
  assert.deepEqual(lage.players.map(({ id }) => id), [[ett, tva][vann]], 'den som nekades är ingen medlem');
});

test('två satsar samtidigt på en annans tomma plats: en vinner, och bara en insats finns', async (t) => {
  const bas = await riktig(t);
  const [forsta, andra] = processer(bas);
  await forsta.anslut(ett, [0]);
  await forsta.anslut(tva, [1]);
  await forsta.anslut(tre, [3]);
  const vann = enVann(await samtidigt(bas, 'play.tables', BORD, () => [forsta.satsa(ett, 3, 500), andra.satsa(tva, 3, 500)]), 'NOT_YOUR_BOX');
  const { owners, bets, me } = await andra.lage(tre);
  assert.equal(owners[3], [ett, tva][vann]);
  assert.equal(bets[3]!.main, 500);
  assert.deepEqual([me.active, me.seats, me.memberGen], [true, [], 1], 'den som hade platsen är kvar vid bordet');
  assert.equal((await reserverat(bas, ett)) + (await reserverat(bas, tva)), 500);
  assert.equal(await tal(bas, 'SELECT count(*) FROM play.wallet_reservations'), 1);
  await andra.satsa(tre, 4, 500);
  assert.deepEqual((await forsta.lage(tre)).me.seats, [4]);
});

/** Spelaren har 50 000 ören kvar och satsar dem vid två bord samtidigt, från var sin process. */
async function satsaVidTvaBord(t: TestContext, val: { globaltLas?: boolean }): Promise<void> {
  const bas = await riktig(t);
  const { bordId } = await laggUtSpel(bas, { forval: 'prive' });
  const [forsta, andra] = processer(bas, val);
  await forsta.anslut(ett, [0]);
  await forsta.satsa(ett, 0, 50_000);
  await andra.anslut(ett, [0], { bordId });
  const utfall = await samtidigt(bas, 'play.players', ett, () => [forsta.satsa(ett, 0, 50_000), andra.satsa(ett, 0, 50_000, { bordId })]);
  const vann = enVann(utfall, 'INSUFFICIENT_BALANCE');
  assert.equal(await andra.lager.read.available(ett), 0);
  assert.deepEqual([await saldot(bas, ett), await reserverat(bas, ett)], [100_000, 100_000]);
  const insatser = [(await andra.lage(ett)).bets[0]!.main, (await forsta.lage(ett, { bordId })).bets[0]!.main];
  assert.deepEqual(insatser, vann === 0 ? [100_000, 0] : [50_000, 50_000], 'bordet och plånboken säger samma sak');
  assert.deepEqual(await rorelser(bas, ett), []);
  await kedjanHaller(forsta);
}

test('två bord samtidigt delar på samma saldo: det som är reserverat vid det ena går inte att satsa vid det andra', (t) =>
  satsaVidTvaBord(t, {}));

test('en rad som någon annan låser ger 55P03: inget är sparat, och samma kommando går sedan igenom', async (t) => {
  const bas = await riktig(t);
  const [bord] = processer(bas, { lockTimeoutMs: 250 });
  await bord.anslut(ett, [0]);
  const { windowId } = await bord.lage(ett);
  const rader = [['play.tables', BORD], ['play.players', ett]] as const;
  for (const [nr, [tabell, id]] of rader.entries()) {
    const satsa = () => bord.skicka(ett, 'bet', { windowId, seat: 0, field: 'main', chip: 500 }, { commandId: kommandoId(60_000 + nr) });
    const fore = await allt(bas);
    await medLas(bas, tabell, id, () => nekas(satsa(), '55P03'));
    assert.deepEqual(await allt(bas), fore, tabell);
    assert.equal((await satsa()).replay, false);
    assert.equal(await reserverat(bas, ett), 500 * (nr + 1));
  }
});

test('nekar plånboken mitt i en start rullas den till sparpunkten: spelarens lås hålls kvar, och omtaget väntar på nya pengar', async (t) => {
  const bas = await riktig(t);
  const [forsta, andra] = processer(bas);
  await forsta.anslut(ett, [3]);
  await andra.anslut(tva, [4]);
  await forsta.satsa(ett, 3, 2500);
  await andra.satsa(tva, 4, 2500);
  const fore = await forsta.lage(ett);
  const reservationen = (vem: string) => forsta.lager.read.reservation(`${BORD}:${fore.windowId}:${vem}:stake`);
  const [ettsFore, tvasFore] = [await reservationen(ett), await reservationen(tva)];
  assert.equal(ettsFore!.amount, 2500);

  let dragen = false, provade = 0;
  const konkurrent = bas.som('spelserver');
  const nekande = medInlagg(forsta.lager, {
    enhet: (enhet) => ({
      ...enhet,
      wallet: {
        ...enhet.wallet,
        async consume(vem, i) {
          if (vem === tva) {
            throw new WalletDenied({ playerId: vem, reservationId: i.reservationId, walletGen: await enhet.wallet.gen(vem), reason: 'insufficient balance' });
          }
          const svar = await enhet.wallet.consume(vem, i);
          dragen = true;
          return svar;
        },
      },
      async rollbackTo(punkt) {
        await enhet.rollbackTo(punkt);
        for (const vem of [ett, tva]) {
          await nekas(konkurrent.query('SELECT FROM play.players WHERE id = $1 FOR UPDATE NOWAIT', [vem]), '55P03');
          provade++;
        }
      },
    }),
  });
  const tredje = bordMot(nekande, { start: fore.deadline!, random: deterministicRandom('en tredje process') });
  const [stangning, ...resten] = await tredje.koordinator.dueTicks(tredje.tid, {});
  assert.deepEqual([stangning!.kind, resten], ['window.close', []]);
  assert.equal((await tredje.koordinator.tick(stangning!)).outcome, 'blocked');
  assert.deepEqual([dragen, provade], [true, 2], 'den första var dragen, och båda är låsta efter återrullningen');
  for (const vem of [ett, tva]) assert.deepEqual([await saldot(bas, vem), await rorelser(bas, vem)], [100_000, []]);
  assert.deepEqual([await reservationen(ett), await reservationen(tva)], [ettsFore, tvasFore]);

  // En ny process ser samma fönster, och försöker inte igen förrän plånboken har ändrats.
  andra.starta();
  andra.tid = fore.deadline!;
  const { phase, windowId, deadline, bets } = await andra.lage(ett);
  assert.deepEqual({ phase, windowId, deadline, bets }, { phase: 'bets', windowId: fore.windowId, deadline: fore.deadline, bets: fore.bets });
  assert.deepEqual(await andra.koordinator.dueTicks(andra.tid, {}), []);
  assert.equal((await andra.lager.read.tick(stangning!.tickId))!.outcome, 'blocked');
  await andra.skicka(tva, 'refill');
  const [igen, ...fler] = await andra.koordinator.dueTicks(andra.tid, {});
  assert.deepEqual([igen!.tickId, fler], [`${stangning!.tickId}:retry:1`, []]);
  assert.equal((await andra.koordinator.tick(igen!)).outcome, 'applied');
  assert.equal((await andra.koordinator.tick(igen!)).replay, true);
  assert.deepEqual(await rorelser(bas, ett), [['stake', -2500]]);
  assert.deepEqual(await rorelser(bas, tva), [['refill', 100_000], ['stake', -2500]]);
  assert.deepEqual([await saldot(bas, ett), await saldot(bas, tva)], [97_500, 197_500]);
  assert.equal((await andra.lage(ett)).phase, 'round');
  await kedjanHaller(andra);
});

test('räcker inte låsplanen görs allt om med en ny plan, och omtaget prövar platsen igen', async (t) => {
  const bas = await riktig(t);
  const [forsta, andra] = processer(bas);
  await forsta.anslut(ett, [0]);
  await andra.anslut(tva, [1]);
  await forsta.satsa(ett, 0, 500);
  // Den andra spelaren satsar och blir klar när planen för den första redan är gjord.
  const planer: (readonly string[])[] = [];
  const sen = bordMot(medInlagg(forsta.lager, {
    async fore({ players }) {
      if (planer.push(players) > 1) return;
      await andra.satsa(tva, 1, 500);
      await andra.klar(tva);
    },
  }), { start: START, random: deterministicRandom('den första'), fran: 20_000 });
  assert.equal(((await sen.klar(ett)).result as { started: boolean }).started, true);
  assert.deepEqual(planer, [[ett], [ett, tva]]);
  for (const vem of [ett, tva]) assert.deepEqual(await rorelser(bas, vem), [['stake', -500]]);
  const antal = (typ: string, vem: string) =>
    tal(bas, `SELECT count(*) FROM play.table_audit WHERE type = $1 AND payload::json->>'playerId' = $2`, typ, vem);
  assert.equal(await antal('player.ready', ett), 1, 'det första försöket är helt borta');

  // Platsen är tagen i det första försöket. Den rullas tillbaka, och någon annan hinner sätta sig.
  let forsok = 0;
  const { bordId } = await laggUtSpel(bas);
  const forsenad = bordMot(medInlagg(forsta.lager, {
    fore: async () => (++forsok === 2 ? andra.anslut(tre, [4], { bordId }) : undefined),
    efter() {
      if (forsok === 1) throw new LockSetExceeded({ rooms: [bordId] });
    },
  }), { start: START, bordId, random: deterministicRandom('den försenade'), fran: 30_000 });
  await nekas(forsenad.anslut(ett, [4]), 'STALE_COMMAND');
  assert.equal(forsok, 2);
  const { owners, players } = await andra.lage(tre, { bordId });
  assert.deepEqual([owners[4], players.map(({ id }) => id)], [tre, [tre]]);
  await kedjanHaller(andra);
});

// N23, med bara de finare låsen: bordets, spelarens och kedjans. Det globala låset döljer dem annars -----------------------

test('N23: samma pengar satsas från två bord, och bara det ena får dem', (t) => satsaVidTvaBord(t, { globaltLas: false }));

test('N23: samma pengar till en dubbling vid ett bord och en insats vid ett annat, och bara det ena får dem', async (t) => {
  const bas = await riktig(t);
  const { bordId } = await laggUtSpel(bas, { forval: 'prive' });
  const [forsta, andra] = processer(bas, { globaltLas: false });
  await andra.anslut(ett, [0], { bordId });
  await forsta.anslut(ett, [0]);
  await forsta.satsa(ett, 0, 50_000);
  await laggSko(bas, BORD, ['5', '10', '6', '7']);
  await forsta.klar(ett);
  const { round, plan } = await forsta.lage(ett);
  assert.deepEqual([round!.phase, round!.legalActions.includes('double'), await saldot(bas, ett)], ['decisions', true, 50_000]);
  forsta.tidigast(plan!.turnAt);
  const utfall = await samtidigt(bas, 'play.players', ett, () => [forsta.gor(ett, 'double'), andra.satsa(ett, 0, 50_000, { bordId })]);
  const vann = enVann(utfall, 'INSUFFICIENT_BALANCE');
  assert.equal(await forsta.lager.read.available(ett), 0);
  assert.deepEqual([await saldot(bas, ett), await reserverat(bas, ett)], vann === 0 ? [0, 0] : [50_000, 50_000]);
  assert.deepEqual(await rorelser(bas, ett), [['stake', -50_000], ...(vann === 0 ? [['double', -50_000]] : [])]);
  await kedjanHaller(forsta);
});

test('N23: samma kommando två gånger samtidigt drar en gång, och båda får samma svar', async (t) => {
  const bas = await riktig(t);
  const [forsta, andra] = processer(bas, { globaltLas: false });
  await forsta.anslut(ett, [3]);
  await forsta.satsa(ett, 3, 2500);
  const { windowId, version } = await forsta.lage(ett);
  const klar = (bord: Bordet) => bord.skicka(ett, 'ready', { windowId }, { commandId: kommandoId(70_001) });
  const svar = allaKlara(await samtidigt(bas, 'play.tables', BORD, () => [klar(forsta), klar(andra)]));
  assert.deepEqual(svar.map(({ replay }) => replay).sort(), [false, true]);
  assert.deepEqual(svar[0]!.result, svar[1]!.result);
  assert.deepEqual([await saldot(bas, ett), await rorelser(bas, ett)], [97_500, [['stake', -2500]]]);
  assert.equal(await tal(bas, 'SELECT count(*) FROM play.rounds'), 1);
  assert.equal(await tal(bas, 'SELECT count(*) FROM play.table_receipts WHERE command_id = $1', kommandoId(70_001)), 1);
  assert.equal((await andra.lage(ett)).version, version + 1);
  await kedjanHaller(forsta);
});

test('N23: samma klockhändelse från två processer startar rundan en gång och betalar en gång', async (t) => {
  const bas = await riktig(t);
  const [forsta, andra] = processer(bas, { globaltLas: false });
  await forsta.anslut(ett, [3]);
  await forsta.satsa(ett, 3, 2500);
  // 20 mot dealerns 17.
  await laggSko(bas, BORD, ['10', '10', 'K', '7']);
  /** Båda ser händelsen i tur och kör den samtidigt. Den ena gör den, och den andra får samma rad ur databasen. */
  const korBada = async (kind: Klockhandelse['kind'], vid: number): Promise<void> => {
    [forsta.tid, andra.tid] = [vid, vid];
    const iTur = await Promise.all([forsta, andra].map((bord) => bord.koordinator.dueTicks(vid, {})));
    assert.deepEqual(iTur[0], iTur[1]);
    assert.deepEqual(iTur[0]!.map((handelse) => handelse.kind), [kind]);
    const [handelsen] = iTur[0]!;
    const svar = allaKlara(await samtidigt(bas, 'play.tables', BORD, () => [forsta, andra].map((bord) => bord.koordinator.tick(handelsen!))));
    assert.deepEqual(svar.map(({ outcome, replay = false }) => [outcome, replay]).sort(), [['applied', false], ['applied', true]]);
    assert.deepEqual(svar[0]!.result, svar[1]!.result);
    assert.equal(await tal(bas, 'SELECT count(*) FROM play.table_ticks WHERE tick_id = $1', handelsen!.tickId), 1);
  };
  await korBada('window.close', (await forsta.lage(ett)).deadline!);
  assert.deepEqual(await rorelser(bas, ett), [['stake', -2500]]);
  await forsta.gor(ett, 'stand');
  await korBada('round.settle', (await forsta.lage(ett)).plan!.endAt);
  assert.deepEqual(await rorelser(bas, ett), [['stake', -2500], ['payout', 5000]]);
  assert.equal(await saldot(bas, ett), 102_500);
  assert.deepEqual([await tal(bas, 'SELECT count(*) FROM play.rounds'), await tal(bas, 'SELECT count(*) FROM play.settlements')], [1, 1]);
  assert.equal((await andra.lage(ett)).phase, 'settled');
  await kedjanHaller(forsta);
});

// Återrullningen, i PGlite ------------------------------------------------------------------------------------------

test('nekar plånboken en insats på en tom plats är alla tabeller som före, också vem som har platsen', async (t) => {
  const bas = await pglite(t);
  const { bordId } = await laggUtSpel(bas);
  const [forsta, andra] = processer(bas);
  // Allt som spelaren har ligger reserverat vid det andra bordet.
  await forsta.anslut(ett, [0]);
  for (const _ of [1, 2]) await forsta.satsa(ett, 0, 50_000);
  await forsta.anslut(ett, [0], { bordId });
  await forsta.anslut(tre, [3], { bordId });
  await andra.satsa(tre, 0, 500, { bordId }); // spelaren blir av med sin plats men är kvar vid bordet
  const fore = await allt(bas);
  await nekas(forsta.satsa(ett, 3, 100, { bordId }), 'INSUFFICIENT_BALANCE');
  assert.deepEqual(await allt(bas), fore);
  const { owners, me } = await andra.lage(ett, { bordId });
  assert.deepEqual([owners[3], me.active, me.seats], [tre, true, []]);
  await andra.skicka(ett, 'leave', { memberGen: me.memberGen }, { bordId });
  assert.equal((await forsta.lage(ett, { bordId })).me.active, false);
});

test('den som lämnar med en lagd insats får tillbaka den, med ett kommando och när klockan ser att han är borta', async (t) => {
  const bas = await pglite(t);
  const bord = bordMot(lagret(bas), { start: START, absentMs: 5000 });
  for (const [plats, vem] of [ett, tva, tre].entries()) {
    await bord.anslut(vem, [plats]);
    await bord.satsa(vem, plats, 2500);
  }
  await bord.skicka(ett, 'leave', { memberGen: (await bord.lage(ett)).me.memberGen });
  assert.deepEqual([await reserverat(bas, ett), (await bord.lage(ett)).me.available], [0, 100_000]);

  bord.tid += 5000;
  await bord.koordinator.seen(BORD, tre);
  assert.deepEqual((await bord.tomKlockan()).map((svar) => 'kind' in svar && [svar.kind, svar.outcome]), [['seat.release', 'applied']]);
  assert.deepEqual([await reserverat(bas, tva), (await bord.lage(tva)).me.available], [0, 100_000]);

  // Den som är kvar har sin insats, och rundan drar bara den.
  assert.deepEqual((await bord.lage(tre)).owners, [null, null, tre, null, null, null, null]);
  assert.equal(await reserverat(bas, tre), 2500);
  await bord.klar(tre);
  assert.deepEqual([await rorelser(bas, ett), await rorelser(bas, tva), await rorelser(bas, tre)], [[], [], [['stake', -2500]]]);
});

test('ett fel sist i enheten rullar tillbaka bord, plånbok, kvitto, kedja och utkorg', async (t) => {
  const bas = await pglite(t);
  const [bord] = processer(bas);
  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 2500);
  await bord.klar(ett);
  const commandId = kommandoId(80_001);
  const enheten = (faller: boolean) =>
    bord.lager.runLocked({ rooms: [BORD], players: [ett] }, 'kommando', async (enhet) => {
      assert.equal(await enhet.behorighet({ spelareId: ett, bordId: BORD, commandId, authority: null, lockedPlayers: [ett] }), true);
      const rad = (await enhet.rooms.read(BORD))!;
      const key = ledgerKey({ namespace: 'command', roomId: BORD, actorId: ett, identity: commandId, playerId: ett, effect: 'refill' });
      await enhet.wallet.reserve(ett, { reservationId: 'provets egen', roomId: BORD, kind: 'stake', amount: 500 });
      await enhet.wallet.credit(ett, { amount: 700, kind: 'refill', key });
      await enhet.rooms.write(BORD, { ...rad, version: rad.version + 1, iSpel: [ett] });
      await enhet.receipts.put({ roomId: BORD, actorId: ett, commandId }, { fingerprint: 'a'.repeat(64), result: {} });
      const { seq } = await enhet.audit.append({ room: BORD, roundId: rad.oppenRundaId, shoeId: null, at: START, parent: null, type: 'provets.rad', payload: {} });
      await enhet.outbox.put({ roomId: BORD, auditSeq: seq, talkId: 'provets egen', ver: 999, payload: {} });
      if (faller) throw new Error('felet kommer sist');
    });
  const fore = await allt(bas);
  await assert.rejects(enheten(true), /felet kommer sist/);
  assert.deepEqual(await allt(bas), fore);
  // Utan felet ändrar samma enhet precis de tabellerna.
  await enheten(false);
  const efter = await allt(bas);
  assert.deepEqual(Object.keys(fore).filter((tabell) => JSON.stringify(fore[tabell]) !== JSON.stringify(efter[tabell])),
    ['ledger', 'players', 'presentation_outbox', 'table_audit', 'table_receipts', 'tables', 'wallet_reservations']);
});

test('en sko som inte räcker till sju platser byts en gång, också efter en återrullning, ett omtag och en upprepning', async (t) => {
  const bas = await pglite(t);
  let faller = false;
  const lager = medInlagg(lagret(bas), {
    enhet: (enhet) => ({
      ...enhet,
      outbox: {
        async put(rad) {
          await enhet.outbox.put(rad);
          if (faller) throw new Error('utkorgen föll sist');
        },
      },
    }),
  });
  const bord = bordMot(lager, { start: START, random: capacityShoeFixture().random() });
  const skon = async () => ((await lager.read.room(BORD))!.tillstand as Bordstillstand).game.shoe!;
  await bord.anslut(ett, [0]);
  const { id: forsta } = await skon();
  for (let i = 0; i < 77; i++) {
    await bord.satsa(ett, 0, 500);
    await bord.klar(ett);
    await bord.spelaKlart();
    await bord.nasta(ett);
  }
  const gammal = await skon();
  assert.deepEqual([gammal.id, gammal.dealt, gammal.cards.length, gammal.cutReached], [forsta, 309, 107, false]);

  await bord.anslut(ett, [0, 1, 2, 3, 4, 5, 6]);
  for (let plats = 0; plats < 7; plats++) await bord.satsa(ett, plats, 500);
  const { windowId } = await bord.lage(ett);
  const starta = () => bord.skicka(ett, 'ready', { windowId }, { commandId: kommandoId(90_001) });
  const [fore, saldo] = [await allt(bas), await saldot(bas, ett)];
  faller = true;
  await assert.rejects(starta(), /utkorgen föll sist/);
  faller = false;
  assert.deepEqual(await allt(bas), fore, 'skobytet, pengarna och kvittot rullas tillbaka');
  assert.equal((await starta()).replay, false);
  assert.equal(await saldot(bas, ett), saldo - 3500);
  const sparat = await allt(bas);
  const { id: nasta } = await skon();
  assert.notEqual(nasta, forsta);

  const { vald, kedja, rader } = (await lasSkounderlag(bas.admin, BORD, forsta))!;
  assert.equal(rader, kedja.length);
  const bevis = vald!.proof as Skobevis;
  assert.deepEqual([bevis.reason, bevis.reserve!.minimum], ['round-reserve', 219]);
  const stangning = shoeClosingEvidence(kedja, BORD, forsta, { complete: true });
  assert.deepEqual([stangning.status, stangning.boxes], ['verified', 7]);
  assert.equal(verifyShoe(bevis, vald!.commitment, stangning).status, 'verified');
  const andrat = structuredClone(bevis);
  Object.assign(andrat.reserve!, { boxes: 6, minimum: 202 });
  assert.equal(verifyShoe(andrat, vald!.commitment, stangning).status, 'failed');

  assert.equal((await starta()).replay, true);
  assert.deepEqual(await allt(bas), sparat, 'en upprepning blandar inte om och drar inget');
  await bord.spelaKlart();
  assert.equal((await skon()).id, nasta);
  assert.equal(await tal(bas, "SELECT count(*) FROM play.table_audit WHERE type = 'shoe.closed'"), 1);
  await kedjanHaller(bord);
});

// Starten och behörigheten, i PGlite ----------------------------------------------------------------------------------

test('saknas en databasfil startar körningen inte, och den installerar inget', async (t) => {
  const provaStart = async (pool: Databaspool, filerna: RegExp): Promise<void> => {
    const korning = skapaBordskorning({
      pool, klocka: { nu: () => START }, slump: deterministicRandom('vakten'), behorig: async () => true, skapaKoordinator,
      oversatt: () => null, harLyssnare: () => false, vidFel: () => {},
    });
    t.after(() => korning.stoppa());
    await assert.rejects(korning.starta(), { kod: 'saknar_schema', message: filerna });
    const { lage, failed } = korning.halsa();
    assert.deepEqual([lage, failed], ['stopped', true]);
    await assert.rejects(korning.kommando({ spelareId: ett, authority: null }, { roomId: BORD, commandId: kommandoId(1), op: 'pause' }), { kod: 'inte_igang' });
  };
  const objekt = async (pool: Databaspool): Promise<Rad[]> =>
    (await pool.query(`SELECT n.nspname, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname <> 'information_schema' AND n.nspname NOT LIKE 'pg\\_%' ORDER BY 1, 2`)).rows;

  const tom = await nyPglite(t, { tom: true });
  const fore = await objekt(tom.pool);
  await provaStart(tom.som('spelserver'), /version 001, 032, 040\./);
  assert.deepEqual(await objekt(tom.pool), fore);
  assert.equal(fore.some(({ nspname }) => nspname === 'play'), false);

  // Allt finns utom bordets fil: raden om att den är körd saknas.
  const bas = await pglite(t);
  await bas.admin.query('ALTER TABLE ops.schema_migrations DISABLE TRIGGER USER');
  assert.equal((await bas.admin.query('DELETE FROM ops.schema_migrations WHERE version = 40')).rowCount, 1);
  const sparat = await allt(bas);
  await provaStart(bas.som('spelserver'), /version 040\./);
  assert.equal(await tal(bas, 'SELECT count(*) FROM ops.schema_migrations WHERE version = 40'), 0);
  assert.deepEqual(await allt(bas), sparat);
});

test('låsen tas i ordning på en enda anslutning: bordet, spelaren, kedjan och sedan behörigheten, före kvittot', async (t) => {
  const bas = await pglite(t);
  const inre = bas.som('spelserver');
  const logg: { var: string; sql: string; varden?: readonly unknown[] | undefined }[] = [];
  let klienter = 0;
  const pool: Databaspool = {
    query<R extends Rad>(sql: string, varden?: readonly unknown[]) {
      logg.push({ var: 'poolen', sql, varden });
      return inre.query<R>(sql, varden);
    },
    async connect(): Promise<Klient> {
      const klient = await inre.connect();
      const namn = `klient ${++klienter}`;
      return {
        query<R extends Rad>(sql: string, varden?: readonly unknown[]) {
          logg.push({ var: namn, sql, varden });
          return klient.query<R>(sql, varden);
        },
        release(kasta) {
          logg.push({ var: namn, sql: 'släppt' });
          klient.release(kasta);
        },
      };
    },
    end: () => inre.end(),
  };
  const slag: readonly (readonly [RegExp, string])[] = [
    [/^BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY\b/, 'lägets BEGIN'],
    [/^BEGIN\b/, 'BEGIN'], [/^COMMIT$/, 'COMMIT'], [/^ROLLBACK$/, 'ROLLBACK'], [/^släppt$/, 'släppt'],
    [/^SELECT [^;]* FROM play\.tables t [^;]* FOR NO KEY UPDATE$/, 'bordets lås'],
    [/^SELECT [^;]* FROM play\.players p [^;]* FOR NO KEY UPDATE$/, 'spelarens lås'],
    [/^SELECT pg_advisory_xact_lock\(3, 0\)$/, 'kedjans lås'],
    [/^SELECT 'prövningens egen fråga'$/, 'behörigheten'],
    [/\btable_receipts\b/, 'kvittot'],
  ];
  const steget = (sql: string): string => slag.find(([monster]) => monster.test(sql))?.[1] ?? 'annat';

  let tillaten = false;
  const behorig = async (tx: Tx): Promise<boolean> => {
    await tx.query("SELECT 'prövningens egen fråga'");
    return tillaten;
  };
  const bord = bordMot(lagret(bas, { pool, behorig }), { start: START });
  const satt = () => bord.skicka(ett, 'join', { memberGen: 0, seats: [0], seatGens: { 0: 0 } }, { commandId: kommandoId(40_001) });
  const LASEN = ['BEGIN', 'bordets lås', 'spelarens lås', 'kedjans lås', 'behörigheten'];
  /**
   * Raderna från BEGIN till klienten är tillbaka. Alla står på samma klient, och poolen används inte under tiden. Läget efter
   * kommandot läses i en egen, skrivskyddad transaktion, och bara när kommandot är sparat.
   */
  const enheten = (): string[] => {
    const [fran, till] = [logg.findIndex(({ sql }) => steget(sql) === 'BEGIN'), logg.findIndex(({ sql }) => sql === 'släppt')];
    const rader = logg.slice(fran, till + 1);
    const lasta = logg.slice(till + 1).filter(({ sql }) => steget(sql) === 'lägets BEGIN').length;
    assert.equal(lasta, rader.some(({ sql }) => steget(sql) === 'COMMIT') ? 1 : 0);
    assert.deepEqual([...new Set(rader.map((rad) => rad.var))], [`klient ${klienter - lasta}`]);
    assert.equal(logg.filter(({ sql }) => steget(sql).endsWith('BEGIN')).length, 1 + lasta);
    const [bordet, spelaren] = [rader[1]!, rader[2]!];
    assert.deepEqual([bordet.varden, spelaren.varden], [[[BORD]], [[ett]]]);
    return rader.map(({ sql }) => steget(sql));
  };
  const nekad = async (): Promise<void> => {
    const fore = await allt(bas);
    logg.length = 0;
    await nekas(satt(), 'AUTHORITY_REJECTED');
    assert.deepEqual(enheten(), [...LASEN, 'ROLLBACK', 'släppt']);
    assert.equal(logg.some(({ sql }) => steget(sql) === 'kvittot'), false);
    assert.deepEqual(await allt(bas), fore);
  };

  await nekad();
  tillaten = true;
  logg.length = 0;
  assert.equal((await satt()).replay, false);
  const steg = enheten();
  assert.deepEqual(steg.slice(0, 6), [...LASEN, 'kvittot'], 'kvittot läses direkt efter behörigheten');
  assert.deepEqual(steg.slice(-3), ['kvittot', 'COMMIT', 'släppt'], 'och skrivs sist');
  // Kvittot finns nu. Dras behörigheten in läses det ändå inte.
  tillaten = false;
  await nekad();
});

// Ett sparat läge utan tidsstämplarna, i PGlite -----------------------------------------------------------------------

/** Fälten som kom sist. Den som skrev bordet utan dem gav ett nytt fönster ett nytt windowId och lät de tre stå som de var. */
const NYA_FALT = ['windowAt', 'lastAct', 'waiting'] as const;

async function tidsbord(t: TestContext) {
  const bas = await pglite(t);
  const bord = bordMot(lagret(bas), { start: START });
  const kommer = (): Promise<readonly Klockhandelse[]> => bord.koordinator.dueTicks(bord.tid, {});
  const h = {
    bord,
    kommer,
    tillstand: async (): Promise<Bordstillstand> => (await bord.lager.read.room(BORD))!.tillstand as Bordstillstand,
    /** Skriver bordets läge direkt i raden, som en annan version av motorn. */
    async skriv(andra: (tillstand: Record<string, unknown>) => void): Promise<void> {
      const tillstand = (await h.tillstand()) as unknown as Record<string, unknown>;
      andra(tillstand);
      await bas.admin.query('UPDATE play.tables SET state = $2::json WHERE id = $1', [BORD, JSON.stringify(tillstand)]);
    },
    taBortFalten: (): Promise<void> => h.skriv((tillstand) => {
      for (const falt of NYA_FALT) delete tillstand[falt];
    }),
    /** Nästa fönster, öppnat av den som inte känner fälten. */
    async nastaUtanFalten(vem: string): Promise<void> {
      const fore = (await h.tillstand()) as unknown as Record<string, unknown>;
      await bord.nasta(vem);
      await h.skriv((tillstand) => {
        for (const falt of NYA_FALT) {
          if (Object.hasOwn(fore, falt)) tillstand[falt] = fore[falt];
          else delete tillstand[falt];
        }
      });
    },
    /** De som blir av med sin plats just nu för att de inte har satsat. */
    vilar: async (): Promise<(string | undefined)[]> => (await kommer()).filter(({ kind }) => kind === 'seat.idle').map(({ playerId }) => playerId),
    /** ett satsar på plats 0 och tva på plats 1, och rundan spelas klart. */
    async runda(): Promise<void> {
      await bord.satsa(ett, 0, 500);
      await bord.satsa(tva, 1, 500);
      await bord.klar(ett);
      await bord.klar(tva);
      await bord.spelaKlart();
    },
  };
  return h;
}

test('ett bord som sparades utan tidsstämplarna släpper ingen för att han inte satsar, men frånvaron gäller', async (t) => {
  const h = await tidsbord(t), { bord } = h;
  await bord.anslut(ett, [0, 1]);
  await bord.anslut(tva, [5]);
  bord.tid = START + FULL_TABLE.idleSeatMs + 10_000;
  assert.deepEqual(await h.vilar(), [ett, tva], 'med stämplarna är tiden ute');
  await h.taBortFalten();
  assert.deepEqual(await h.vilar(), []);
  bord.tid = START + 120_000;
  assert.deepEqual((await h.kommer()).map(({ kind, playerId }) => [kind, playerId]), [['seat.release', ett], ['seat.release', tva]]);
});

test('ett fönster som öppnades utan stämpel släpper ingen, men nästa fönster gör det', async (t) => {
  const h = await tidsbord(t), { bord } = h;
  await bord.anslut(ett, [0]);
  await bord.anslut(tva, [1]);
  await h.runda();
  bord.tid = START + 95_000; // rundan och avräkningen tog 95 s
  await h.nastaUtanFalten(tva);
  const utan = await h.tillstand();
  assert.notEqual(utan.windowAt!.windowId, utan.windowId, 'stämpeln gäller fönstret före');
  bord.tid += 250;
  assert.deepEqual(await h.vilar(), [], 'ingen släpps 250 ms in i fönstret');
  bord.tid += FULL_TABLE.idleSeatMs;
  assert.deepEqual(await h.vilar(), [], 'inte heller senare');
  await h.runda();
  await bord.nasta(ett);
  const oppnat = bord.tid, stamplat = await h.tillstand();
  assert.deepEqual(stamplat.windowAt, { windowId: stamplat.windowId, at: oppnat });
  // Ett kommando som är stämplat för ett annat fönster räknas inte i det här.
  await h.skriv((tillstand) => {
    (tillstand as unknown as Bordstillstand).lastAct[tva] = { windowId: utan.windowId, at: oppnat + 60_000 };
  });
  bord.tid = oppnat + FULL_TABLE.idleSeatMs - 1;
  assert.deepEqual(await h.vilar(), []);
  bord.tid = oppnat + FULL_TABLE.idleSeatMs;
  assert.deepEqual(await h.vilar(), [ett, tva]);
});

test('ett bord vars rad aldrig har haft stämplarna släpper ingen, varken 250 ms eller 90 s in i nästa fönster', async (t) => {
  const h = await tidsbord(t), { bord } = h;
  await bord.anslut(ett, [0]);
  await bord.anslut(tva, [1]);
  await h.taBortFalten();
  await h.runda();
  await h.taBortFalten();
  bord.tid = START + 100_000;
  await h.nastaUtanFalten(ett);
  assert.equal(Object.hasOwn(await h.tillstand(), 'windowAt'), false);
  bord.tid += 250;
  assert.deepEqual(await h.vilar(), []);
  bord.tid += FULL_TABLE.idleSeatMs;
  assert.deepEqual(await h.vilar(), []);
});
