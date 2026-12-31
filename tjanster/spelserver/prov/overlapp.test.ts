// Två servrar mot samma databas, som under en utrullning: båda tar kommandon, båda har en klocka och båda har lyssnare.
// Raden inom parentes är det gamla provets, shared-room-overlap.mjs. Körs av node prov/databas/kor.ts.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, type Las, transaktion } from '@scout/grund-databas';
import type { Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Kommandosvar } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Bordslage, Valor } from '@scout/spel-blackjack/kontrakt/lage';
import { ID } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import type { Klocka } from '../typer.ts';
import { gaendeKlocka, nyBas, type Provanslutning, type Provbas, type Provserver, type Provsvar, startaSpelserver } from './starta.ts';

const { oppet: BORDET } = ID.bord;
const { a1: A1, a2: A2 } = ID.spelare;
/** Startkrediten i fixturen, och påfyllningen vid bordet. */
const SALDO = 100_000;
const PAFYLLNING = 100_000;
/** Så snart ska det som en server har sparat synas hos den andras lyssnare. */
const GRANS_MS = 2_000;
/** Saldot vid ett annat bord: ett varv, högst två sekunder mellan två frågor och en läsning. Resten är för en lastad dator. */
const SALDOGRANS_MS = 6_000;

type Falt = Record<string, unknown>;
type Ram = Readonly<{ snapshot: Bordslage; presentation: Presentation | null }>;
type Huvuden = Readonly<{ cookie: string }>;

const OMSTART = { kod: 1012, skal: 'omstart' };
const ramarna = ({ ramar }: Provanslutning): readonly Ram[] => ramar as readonly Ram[];
const senaste = (anslutning: Provanslutning): Ram => ramarna(anslutning).at(-1)!;

/** En spelare vid ett bord. Servern väljs för varje kommando, och ett eget commandId används för ett omförsök. */
function spelare({ cookie }: Huvuden, bord: string = BORDET) {
  const fraga = (server: Provserver, op: string, falt: Falt = {}, commandId: string = randomUUID()): Promise<Provsvar> =>
    server.fraga(`/api/shared-room/${bord}/command`, { huvuden: { cookie }, kropp: { op, commandId, ...falt } });
  return {
    fraga,
    async skicka(server: Provserver, op: string, falt?: Falt, commandId?: string): Promise<Kommandosvar> {
      const svar = await fraga(server, op, falt, commandId);
      assert.equal(svar.status, 200, `${op}: ${svar.text}`);
      return svar.json() as Kommandosvar;
    },
    async lyssna(server: Provserver): Promise<Provanslutning> {
      const anslutning = server.anslut(bord, { cookie });
      await anslutning.ram(() => true);
      return anslutning;
    },
  };
}
const inloggad = async (bas: Provbas, vem: 'a1' | 'a2', bord?: string) => spelare({ cookie: (await provaktor(bas, vem)).huvuden.get('cookie')! }, bord);
const platsen = (nr: number, memberGen = 0, seatGen = 0): Falt => ({ memberGen, seats: [nr], seatGens: { [nr]: seatGen } });

/** Serverns egen klocka. Provet kan flytta fram den, så att bara den ena servern ser att något är i tur. */
function egenKlocka(): Klocka & { till(vid: number): void } {
  const gar = gaendeKlocka();
  let fram = 0;
  const nu = (): number => gar.nu() + fram;
  return { nu, till: (vid) => void (fram += Math.max(0, vid - nu())) };
}

/** Varje ram bär läget och presentationen av samma version, och ingen ram är äldre än den förra. */
function provaRamarna(anslutning: Provanslutning, vad: string): void {
  let fore = -1;
  for (const { snapshot, presentation } of ramarna(anslutning)) {
    assert.equal(presentation?.ver ?? 0, snapshot.presentationVer, `${vad}: blandade versioner`);
    assert.ok(snapshot.version >= fore, `${vad}: en äldre ram`);
    fore = snapshot.version;
  }
}

/** Provet får stå före COMMIT i de transaktioner som sparar ett kommando. Klockans egna går som vanligt. */
function medHinder(pool: Databaspool, foreCommit: () => Promise<void>): Databaspool {
  return {
    query: pool.query.bind(pool), end: () => pool.end(),
    async connect() {
      const klient = await pool.connect();
      let kommando = false;
      return {
        query: (async (sql: string, varden?: readonly unknown[]) => {
          kommando ||= sql.includes('INTO play.table_receipts');
          if (kommando && sql === 'COMMIT') await foreCommit();
          return klient.query(sql, varden);
        }) as Las['query'],
        release: (kasta) => klient.release(kasta),
        getTransactionStatus: () => (klient as { getTransactionStatus?: () => unknown }).getTransactionStatus?.(),
      } as Awaited<ReturnType<Databaspool['connect']>>;
    },
  };
}

const raderna = async ({ admin }: Provbas, sql: string, ...varden: unknown[]): Promise<Record<string, unknown>[]> =>
  (await admin.query(sql, varden)).rows;
const versionen = async (bas: Provbas): Promise<unknown> => (await raderna(bas, 'SELECT version FROM play.tables WHERE id = $1', BORDET))[0]?.version;

test('ett kommando i den ena servern syns hos den andras lyssnare inom två sekunder, åt båda hållen', async (t) => {
  const bas = await nyBas(t);
  const [ett, tva] = await Promise.all([inloggad(bas, 'a1'), inloggad(bas, 'a2')]);
  const [ena, andra] = [await startaSpelserver(t, bas), await startaSpelserver(t, bas)];
  const satt = await ett.skicka(ena, 'join', platsen(0));
  await tva.skicka(andra, 'join', platsen(1));
  const { windowId } = satt.snapshot;
  const lyssnare = [await ett.lyssna(ena), await tva.lyssna(andra)];

  for (const [vem, vid, seat, marke] of [[ett, andra, 0, 500], [tva, ena, 1, 1_000]] as const) {
    await vem.skicka(vid, 'bet', { windowId, seat, field: 'main', chip: marke });
    await Promise.all(lyssnare.map((en) => en.ram((ram) => (ram as Ram).snapshot.bets[seat]!.main === marke, GRANS_MS)));
  }
  // Var och en ser sitt eget saldo, vilken server kommandot än gick till.
  assert.deepEqual(lyssnare.map((en) => senaste(en).snapshot.me.available), [SALDO - 500, SALDO - 1_000]);

  // Samma kommando till båda på en gång: ett sparas, och det andra får samma svar.
  const commandId = randomUUID();
  const svar = await Promise.all([ena, andra].map((server) => ett.skicka(server, 'refill', {}, commandId)));
  assert.deepEqual(svar.map(({ replay }) => replay).sort(), [false, true]);
  assert.deepEqual(svar[0]!.result, svar[1]!.result);
  await Promise.all(lyssnare.map((en) => en.ram((ram) => (ram as Ram).snapshot.version === svar[0]!.snapshot.version, GRANS_MS)));
  assert.equal(senaste(lyssnare[0]!).snapshot.me.available, SALDO + PAFYLLNING - 500);
  assert.equal((await raderna(bas, "SELECT id FROM play.ledger WHERE player_id = $1 AND kind = 'refill'", A1)).length, 1);
  for (const en of lyssnare) provaRamarna(en, 'båda servrarna');
});

// En server säger bara till sina egna lyssnare. Insatsen vid det andra bordet sparas av den andra servern, och saldot är ett
// för alla bord. Förut stod det gamla saldot kvar vid det första bordet tills något hände där.
test('en insats vid ett annat bord, sparad av den andra servern, syns i saldot vid spelarens första bord', async (t) => {
  const bas = await nyBas(t);
  const annat = randomUUID();
  await bas.admin.query(
    `INSERT INTO play.tables (id, operator_id, game_id, table_no, game_version, state)
     SELECT $1, operator_id, game_id, 2, game_version, 'null'::json FROM play.tables WHERE id = $2`,
    [annat, BORDET],
  );
  const [ett, tva, ettVidAnnat] = await Promise.all([inloggad(bas, 'a1'), inloggad(bas, 'a2'), inloggad(bas, 'a1', annat)]);
  const [ena, andra] = [await startaSpelserver(t, bas), await startaSpelserver(t, bas)];
  await ett.skicka(ena, 'join', platsen(0));
  await tva.skicka(ena, 'join', platsen(1));
  const lyssnare = [await ett.lyssna(ena), await tva.lyssna(ena)];
  assert.deepEqual(lyssnare.map((en) => senaste(en).snapshot.me.available), [SALDO, SALDO]);
  const fore = lyssnare.map(({ ramar }) => ramar.length);

  const { windowId } = (await ettVidAnnat.skicka(andra, 'join', platsen(0))).snapshot;
  const satsat = (await ettVidAnnat.skicka(andra, 'bet', { windowId, seat: 0, field: 'main', chip: 2_500 })).snapshot;
  assert.deepEqual([satsat.roomId, satsat.me.available], [annat, SALDO - 2_500]);
  await lyssnare[0]!.ram((ram) => (ram as Ram).snapshot.me.available === SALDO - 2_500, SALDOGRANS_MS);
  const { snapshot } = senaste(lyssnare[0]!);
  assert.deepEqual([snapshot.roomId, snapshot.me.seats, snapshot.bets[0]!.main], [BORDET, [0], 0], 'det första bordet är orört');

  // Den andra spelarens saldo står kvar, så frågan kostar den lyssnaren ingen ram. Den förstas kostade en.
  await vanta(700);
  assert.deepEqual(lyssnare.map(({ ramar }, nr) => ramar.length - fore[nr]!), [1, 0]);
  assert.equal(senaste(lyssnare[1]!).snapshot.me.available, SALDO);
  for (const en of lyssnare) provaRamarna(en, 'ett annat bord');
});

test('två klockor vid samma bord: varje händelse gäller en gång, och böckerna har med den som inte fick något tillbaka (130)', async (t) => {
  const bas = await nyBas(t);
  const [ett, tva] = await Promise.all([inloggad(bas, 'a1'), inloggad(bas, 'a2')]);
  const klocka = egenKlocka();
  const [ena, andra] = [await startaSpelserver(t, bas, { klocka }), await startaSpelserver(t, bas, { klocka })];
  const { windowId } = (await ett.skicka(ena, 'join', platsen(0))).snapshot;
  await tva.skicka(andra, 'join', platsen(1));
  await ett.skicka(ena, 'bet', { windowId, seat: 0, field: 'main', chip: 1_000 });
  await tva.skicka(andra, 'bet', { windowId, seat: 1, field: 'main', chip: 1_000 });
  // Korten delas från höger, så plats 1 får det första: 20 och 17 mot dealerns 18.
  await laggSko(bas, ['10', '10', '10', '10', '7', '8']);
  const lyssnare = [await ett.lyssna(ena), await tva.lyssna(andra)];
  const bada = (villkor: (lage: Bordslage) => boolean): Promise<unknown> =>
    Promise.all(lyssnare.map((en) => en.ram((ram) => villkor((ram as Ram).snapshot), GRANS_MS)));

  // Båda klockorna ser samma sak i tur i samma ögonblick: fönstret, den första turen och avräkningen.
  klocka.till(senaste(lyssnare[0]!).snapshot.deadline!);
  await bada(({ phase }) => phase === 'round');
  const { roundId, turnSeq, actionDeadline, round } = senaste(lyssnare[0]!).snapshot;
  assert.deepEqual(round!.hands.map(({ box, cards }) => [box, cards.map(({ r }) => r).join(' ')]).sort(), [[0, '10 7'], [1, '10 10']]);
  klocka.till(actionDeadline!);
  await bada((lage) => lage.turnSeq > turnSeq);
  // Den andra spelaren stannar själv, och trycket går till båda servrarna.
  const { snapshot: nu } = senaste(lyssnare[0]!);
  const hand = nu.round!.hands[nu.round!.active]!;
  klocka.till(nu.plan!.turnAt);
  const vem = nu.owners[hand.box] === A1 ? ett : tva;
  const stanna = { roundId, turnSeq: nu.turnSeq, box: hand.box, handIndex: nu.round!.active, action: 'stand' };
  const commandId = randomUUID();
  const svar = await Promise.all([ena, andra].map((server) => vem.skicka(server, 'act', stanna, commandId)));
  assert.deepEqual(svar.map(({ replay }) => replay).sort(), [false, true]);
  klocka.till(svar[0]!.snapshot.plan!.endAt);
  await bada(({ phase }) => phase === 'settled');
  const slutet = lyssnare.map((en) => ramarna(en).find(({ snapshot }) => snapshot.phase === 'settled')!.snapshot.me);
  const kvitton = slutet.map(({ available, lastSettlement }) => [available, lastSettlement!.roundId, lastSettlement!.insats, lastSettlement!.ater]);
  assert.deepEqual(kvitton, [[SALDO - 1_000, roundId, 1_000, 0], [SALDO + 1_000, roundId, 1_000, 2_000]]);
  // Var och en får sin egen hand i kvittot, och båda samma kort för dealern.
  assert.deepEqual(slutet.map(({ lastSettlement }) => lastSettlement!.hands!.map(({ result }) => result)), [[0], [2_000]]);
  assert.deepEqual(slutet[0]!.lastSettlement!.dealer, slutet[1]!.lastSettlement!.dealer);
  for (const en of lyssnare) provaRamarna(en, 'två klockor');

  // Bokföringen, avräkningen och kedjan säger samma sak, också om den som förlorade allt. nyBas prövar böckerna efteråt.
  const rorelser = await raderna(bas, "SELECT player_id, kind, amount_minor FROM play.ledger WHERE table_id = $1 ORDER BY kind DESC, player_id", BORDET);
  const vantade = [[A1, 'stake', -1_000], [A2, 'stake', -1_000], [A2, 'payout', 2_000]];
  assert.deepEqual(rorelser.map((rad) => [rad.player_id, rad.kind, Number(rad.amount_minor)]).sort(), vantade.sort());
  const avrakningar = await raderna(bas, 'SELECT round_id, player_id, staked_minor, returned_minor FROM play.settlements ORDER BY returned_minor');
  assert.deepEqual(avrakningar.map((rad) => [rad.round_id, rad.player_id, Number(rad.staked_minor), Number(rad.returned_minor)]), [
    [roundId, A1, 1_000, 0], [roundId, A2, 1_000, 2_000],
  ]);
  const kedjan = await raderna(bas, "SELECT round_id, payload FROM play.table_audit WHERE type = 'wallet.settlement' ORDER BY seq");
  const ikedjan = kedjan.map((rad) => {
    const { playerId, returned } = JSON.parse(rad.payload as string) as { playerId: string; returned: number };
    return [rad.round_id, playerId, returned];
  });
  assert.deepEqual(ikedjan.sort((a, b) => Number(a[2]) - Number(b[2])), [[roundId, A1, 0], [roundId, A2, 2_000]]);
});

test('under en utrullning ser den gamla serverns lyssnare den nyas kommandon och klocka, och stoppet låter det påbörjade gå klart (144)', async (t) => {
  const bas = await nyBas(t);
  const [ett, tva] = await Promise.all([inloggad(bas, 'a1'), inloggad(bas, 'a2')]);
  const [inne, slapp] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  // Före servrarna, så att stoppet efter ett fallet prov inte väntar på kommandot som hålls.
  bas.servrar.add(async () => slapp.resolve());
  let haller = false;
  const pool = medHinder(bas.som('spelserver'), async () => {
    if (!haller) return;
    inne.resolve();
    await slapp.promise;
  });
  const nyasKlocka = egenKlocka();
  const gammal = await startaSpelserver(t, bas, { pool });
  const ny = await startaSpelserver(t, bas, { klocka: nyasKlocka });
  const { windowId } = (await ett.skicka(gammal, 'join', platsen(0))).snapshot;
  await tva.skicka(gammal, 'join', platsen(1));
  await ett.skicka(gammal, 'bet', { windowId, seat: 0, field: 'main', chip: 500 });
  const lyssnare = [await ett.lyssna(gammal), await tva.lyssna(gammal)];
  const borjan = senaste(lyssnare[0]!).snapshot;
  assert.deepEqual([borjan.phase, borjan.bets[0]!.main], ['bets', 500]);

  // 1. Ett kommando i den nya. Dess egen notis når bara dess egna lyssnare.
  await tva.skicka(ny, 'bet', { windowId, seat: 1, field: 'main', chip: 500 });
  await Promise.all(lyssnare.map((en) => en.ram((ram) => (ram as Ram).snapshot.bets[1]!.main === 500, GRANS_MS)));

  // 2. En händelse som bara den nyas klocka har nått fram till.
  const antal = lyssnare.map(({ ramar }) => ramar.length);
  nyasKlocka.till(borjan.deadline! + 1);
  await Promise.all(lyssnare.map((en) => en.ram((ram) => (ram as Ram).snapshot.phase === 'round', GRANS_MS)));
  assert.ok(senaste(lyssnare[0]!).presentation, 'given har en presentation');
  lyssnare.forEach(({ ramar }, nr) => assert.ok(ramar.length - antal[nr]! <= 3, `en observation är en läsning, inte ${ramar.length - antal[nr]!} ramar`));
  assert.deepEqual(await raderna(bas, 'SELECT reservation_id FROM play.wallet_reservations'), []);
  const dragna = await raderna(bas, "SELECT round_id, amount_minor FROM play.ledger WHERE kind = 'stake'");
  const { roundId } = senaste(lyssnare[0]!).snapshot;
  assert.deepEqual(dragna.map((rad) => [rad.round_id, Number(rad.amount_minor)]), [[roundId, -500], [roundId, -500]]);
  // Ett bord som inte ändras kostar inga ramar.
  const stilla = lyssnare.map(({ ramar }) => ramar.length);
  await vanta(700);
  assert.deepEqual(lyssnare.map(({ ramar }) => ramar.length), stilla);

  // 3. Den gamla stoppas medan ett av dess kommandon håller bordets lås.
  const fore = Number(await versionen(bas));
  const commandId = randomUUID();
  haller = true;
  const paborjat = ett.fraga(gammal, 'refill', {}, commandId);
  await inne.promise;
  let stoppat = false;
  const stoppet = gammal.stang().then(() => {
    stoppat = true;
  });
  assert.deepEqual(await Promise.all(lyssnare.map(({ stangd }) => stangd)), [OMSTART, OMSTART]);
  const nytt = await tva.fraga(gammal, 'refill');
  assert.deepEqual([nytt.status, (nytt.json() as { kod: string }).kod], [503, 'inte_igang'], 'inget nytt kommando');
  assert.equal(stoppat, false, 'stoppet väntar på det som pågår');
  slapp.resolve();
  const svar = await paborjat;
  assert.equal(svar.status, 200, svar.text);
  await stoppet;
  assert.equal((svar.json() as Kommandosvar).snapshot.me.available, SALDO + PAFYLLNING - 500);
  assert.deepEqual(await raderna(bas, 'SELECT player_id FROM play.table_receipts WHERE command_id = $1', commandId), [{ player_id: A1 }]);
  assert.equal(Number(await versionen(bas)), fore + 1, 'det påbörjade är sparat en gång, och det nekade inte alls');
  for (const en of lyssnare) provaRamarna(en, 'den gamla');

  // 4. Klienten ansluter igen och får samma runda av den nya. Den som inte fick sitt svar får det där.
  const igen = senaste(await ett.lyssna(ny)).snapshot;
  assert.deepEqual([igen.roundId, igen.version, igen.me.available], [roundId, fore + 1, SALDO + PAFYLLNING - 500]);
  assert.equal((await ett.skicka(ny, 'refill', {}, commandId)).replay, true);
});

test('fler än sju vid bordet: läget visar bara dem som sitter, medlemskapet gäller efter en omstart och ett fel efter commit ändrar inget (69)', async (t) => {
  const bas = await nyBas(t);
  let falls = false;
  const riktig = bas.som('spelserver');
  const pool: Databaspool = {
    connect: () => riktig.connect(), end: () => riktig.end(),
    query: ((sql: string, varden?: readonly unknown[]) => {
      if (!falls || !sql.includes('INTO play.table_presence')) return riktig.query(sql, varden);
      falls = false;
      return Promise.reject(new Error('nätet'));
    }) as Databaspool['query'],
  };
  const alla = await nyaSpelare(bas, 14);
  const [forsta, sista, askadaren] = [alla[0]!, alla[12]!, alla[13]!];
  let server = await startaSpelserver(t, bas, { pool });

  // Tolv tar samma tomma plats efter varandra. Den förra mister platsen men är kvar vid bordet.
  let lage: Bordslage | undefined;
  for (const { id, skicka } of alla.slice(0, 12)) {
    lage = (await skicka(server, 'join', platsen(0, 0, lage?.seatGen[0]))).snapshot;
    assert.deepEqual(lage.players.map((en) => en.id), [id]);
  }
  const medlemmarna = (): Promise<unknown[]> => raderna(bas, 'SELECT player_id FROM play.table_members WHERE table_id = $1 AND active', BORDET);
  assert.equal((await medlemmarna()).length, 12);
  for (let nr = 1; nr < 7; nr++) lage = (await alla[nr]!.skicka(server, 'join', platsen(nr, 1, lage!.seatGen[nr]))).snapshot;
  const { me, players } = (await forsta.skicka(server, 'refill')).snapshot;
  assert.deepEqual([players.length, me.active, me.seats], [8, true, []], 'de sju som sitter, och spelaren själv');
  const lyssnare = [await forsta.lyssna(server), await askadaren.lyssna(server)];
  assert.deepEqual(lyssnare.map((en) => senaste(en).snapshot).map((en) => [en.players.length, en.me.active]), [[8, true], [7, false]]);

  await server.stang();
  assert.deepEqual(await Promise.all(lyssnare.map(({ stangd }) => stangd)), [OMSTART, OMSTART]);
  server = await startaSpelserver(t, bas, { pool });
  const igen = await forsta.lyssna(server);
  assert.deepEqual([senaste(igen).snapshot.players.length, senaste(igen).snapshot.me.memberGen], [8, me.memberGen]);
  // Medlemmen utan plats tar tillbaka en tom plats genom att satsa där.
  const ater = (await forsta.skicka(server, 'bet', { windowId: lage!.windowId, seat: 0, field: 'main', chip: 500 })).snapshot;
  assert.deepEqual([ater.me.seats, ater.players.length, ater.me.memberGen], [[0], 7, me.memberGen]);
  await igen.ram((ram) => (ram as Ram).snapshot.me.seats.includes(0), GRANS_MS);
  igen.ws.close();
  await igen.stangd;

  // Förut rullades kommandot tillbaka när svaret inte gick att bygga. Nu står det, och omförsöket ger svaret.
  const commandId = randomUUID();
  const plats = platsen(1, 0, ater.seatGen[1]);
  falls = true;
  assert.equal((await sista.fraga(server, 'join', plats, commandId)).status, 503);
  assert.equal(falls, false, 'felet nådde aldrig svaret');
  assert.equal((await medlemmarna()).length, 13);
  const svar = await sista.skicka(server, 'join', plats, commandId);
  assert.deepEqual([svar.replay, svar.snapshot.me.seats, svar.snapshot.owners[1]], [true, [1], sista.id]);
  assert.equal((await medlemmarna()).length, 13);
});

/** Lägger korten överst i skon, i den ordning de dras: ett kort till varje plats från höger, dealerns öppna, och sedan samma sak igen. */
async function laggSko({ admin }: Provbas, valorer: readonly Valor[]): Promise<void> {
  await transaktion(admin, async (tx) => {
    const { rows: [bord] } = await tx.query<{ state: { game: { shoe: { cards: unknown[] } } } }>(
      'SELECT state FROM play.tables WHERE id = $1 FOR UPDATE', [BORDET],
    );
    const kort = valorer.map((r, nr) => ({ r, s: '♠♦♥♣'[nr % 4], serial: 900 + nr }));
    bord!.state.game.shoe.cards.splice(-kort.length, kort.length, ...kort.toReversed());
    await tx.query('UPDATE play.tables SET state = $2::json WHERE id = $1', [BORDET, JSON.stringify(bord!.state)]);
  });
}

/** Fler inloggade spelare hos bolag A än fixturen har, som kopior av A1 med var sin startkredit och session. */
async function nyaSpelare({ admin }: Provbas, antal: number) {
  return Promise.all(Array.from({ length: antal }, async (_, nr) => {
    const [id, nyckel] = [randomUUID(), randomBytes(32).toString('hex')];
    await transaktion(admin, async (tx) => {
      await tx.query(
        `INSERT INTO identity.accounts (id, role, display_name, locale, status, password_salt, password_hash)
         SELECT $1, role, $2, locale, status, password_salt, password_hash FROM identity.accounts WHERE id = $3`,
        [id, `Extra ${nr + 1}`, A1],
      );
      await tx.query(
        `INSERT INTO play.players (id, operator_id, currency, balance_minor, status)
         SELECT $1, operator_id, currency, $2, status FROM play.players WHERE id = $3`,
        [id, SALDO, A1],
      );
      await tx.query(
        `INSERT INTO play.ledger (player_id, kind, amount_minor, balance_after_minor, currency, source_key, source_fingerprint)
         SELECT $1, 'start_credit', $2, $2, currency, $3, $4 FROM play.players WHERE id = $1`,
        [id, SALDO, `start_credit:${id}`, createHash('sha256').update(id).digest('hex')],
      );
      await tx.query(
        `INSERT INTO identity.sessions (digest, account_id, surface, epoch, expires_at)
         SELECT $1, id, 'player', epoch, '2030-01-02T00:00:00Z' FROM identity.accounts WHERE id = $2`,
        [createHash('sha256').update(`player:${nyckel}`).digest('hex'), id],
      );
    });
    return { id, ...spelare({ cookie: `__Host-spelare=${nyckel}` }) };
  }));
}
