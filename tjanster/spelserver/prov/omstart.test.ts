// Servern startar om mot samma databas: inget som gäller pengar, kort eller platser får ligga i processens minne.
// Raden inom parentes är det gamla provets, blackjack-entry-http.mjs. Körs av node prov/databas/kor.ts.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import type { Kommandosvar } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Bordslage, Valor } from '@scout/spel-blackjack/kontrakt/lage';
import { ID } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import { kommandoId } from './hjalp.ts';
import { gaendeKlocka, nyBas, type Provbas, type Provserver, type Provsvar, startaSpelserver } from './starta.ts';

const { oppet: BORDET } = ID.bord;
const { a1: A1, a2: A2 } = ID.spelare;
/** Startkrediten i fixturen, och påfyllningen vid bordet. */
const SALDO = 100_000;
const PAFYLLNING = 100_000;
const PLATS = 3;

type Falt = Record<string, unknown>;
type Ram = { snapshot: Bordslage; presentation: unknown };

/** En server i taget mot samma databas. Klockan är världens: den går vidare över omstarten, och provet kan flytta fram den. */
async function driften(t: TestContext) {
  const bas = await nyBas(t);
  const { huvuden } = await provaktor(bas, 'a1');
  const kaka = { cookie: huvuden.get('cookie')! };
  const gar = gaendeKlocka();
  let fram = 0;
  const klocka = { nu: () => gar.nu() + fram };
  let server: Provserver = await startaSpelserver(t, bas, { klocka });

  const fraga = (nr: number, op: string, falt: Falt = {}): Promise<Provsvar> =>
    server.fraga(`/api/shared-room/${BORDET}/command`, { huvuden: kaka, kropp: { op, commandId: kommandoId(nr), ...falt } });
  return {
    bas, klocka, fraga,
    async skicka(nr: number, op: string, falt?: Falt): Promise<Kommandosvar> {
      const svar = await fraga(nr, op, falt);
      assert.equal(svar.status, 200, `${op}: ${svar.text}`);
      return svar.json() as Kommandosvar;
    },
    /** Det som kanalen visar en webbläsare som just har anslutit. */
    async visat(villkor: (lage: Bordslage) => boolean = () => true): Promise<Ram> {
      const anslutning = server.anslut(BORDET, kaka);
      const ram = (await anslutning.ram((en) => villkor((en as Ram).snapshot))) as Ram;
      anslutning.ws.close();
      return ram;
    },
    async startaOm(): Promise<void> {
      await server.stang();
      server = await startaSpelserver(t, bas, { klocka });
    },
    till(vid: number): void {
      fram += Math.max(0, vid - klocka.nu());
    },
  };
}

/** Utan det som får skilja mellan två läsningar av samma sparade läge. */
const utanTid = ({ snapshot, presentation }: Ram): unknown => ({
  presentation, lage: { ...snapshot, serverNow: 0, players: snapshot.players.map((en) => ({ ...en, online: null })) },
});

/** Lägger korten överst i skon, i den ordning de dras: spelarens, dealerns öppna, spelarens och dealerns dolda. */
async function laggSko({ admin }: Provbas, valorer: readonly Valor[]): Promise<void> {
  const { rows: [bord] } = await admin.query<{ state: { game: { shoe: { cards: unknown[] } } } }>(
    'SELECT state FROM play.tables WHERE id = $1', [BORDET],
  );
  const kort = valorer.map((r, nr) => ({ r, s: '♠♦♥♣'[nr % 4], serial: 900 + nr }));
  bord!.state.game.shoe.cards.splice(-kort.length, kort.length, ...kort.toReversed());
  await admin.query('UPDATE play.tables SET state = $2::json WHERE id = $1', [BORDET, JSON.stringify(bord!.state)]);
}

test('kontot, saldot och platsen är desamma efter en omstart, och ett id som klienten skickar nekas (99)', async (t) => {
  const h = await driften(t);
  const join = { memberGen: 0, seats: [PLATS], seatGens: { [PLATS]: 0 } };
  for (const falt of ['spelareId', 'actorId', 'id', 'saldo', 'chip']) {
    const svar = await h.fraga(1, 'join', { ...join, [falt]: A2 });
    assert.deepEqual([svar.status, (svar.json() as { kod: string }).kod], [400, 'felformad'], falt);
  }
  // Spelaren är den som kakan säger.
  const { snapshot } = await h.skicka(1, 'join', join);
  assert.deepEqual([snapshot.me.id, snapshot.owners[PLATS], snapshot.me.available], [A1, A1, SALDO]);
  const pafylld = await h.skicka(2, 'refill');
  assert.equal(pafylld.snapshot.me.available, SALDO + PAFYLLNING);
  const fore = await h.visat();

  await h.startaOm();
  assert.deepEqual(utanTid(await h.visat()), utanTid(fore));
  const igen = await h.skicka(2, 'refill');
  assert.deepEqual([igen.replay, igen.result, igen.snapshot.me.available], [true, pafylld.result, SALDO + PAFYLLNING], 'samma påfyllning, inte en till');

  // Sessionen ligger också i databasen: den gäller över omstarten, tills den tas bort.
  await h.bas.admin.query('DELETE FROM identity.sessions WHERE account_id = $1', [A1]);
  assert.equal((await h.fraga(2, 'refill')).status, 401);
  await h.startaOm();
  assert.equal((await h.fraga(2, 'refill')).status, 401);
});

test('omstart mitt i handen: samma kort, samma insats och rätt saldo efter avräkningen', async (t) => {
  const h = await driften(t);
  const { snapshot: satt } = await h.skicka(1, 'join', { memberGen: 0, seats: [PLATS], seatGens: { [PLATS]: 0 } });
  const { windowId } = satt;
  await h.skicka(2, 'bet', { windowId, seat: PLATS, field: 'main', chip: 10_000 });
  // 11 mot en öppen tia. Dubbleringen drar en tia till: 21 mot dealerns 17.
  await laggSko(h.bas, ['6', '10', '5', '7', '10']);
  const given = await h.skicka(3, 'ready', { windowId });
  assert.ok(given.result.op === 'ready' && given.result.started);
  const fore = await h.visat(({ round }) => round !== null);
  const handen = (lage: Bordslage): unknown => lage.round?.hands.map(({ cards, stake }) => [cards.map(({ r }) => r).join(' '), stake]);
  assert.deepEqual([handen(fore.snapshot), fore.snapshot.round?.dealer.map(({ r }) => r)], [[['6 5', 10_000]], ['10']]);
  assert.equal(fore.snapshot.me.available, SALDO - 10_000);

  await h.startaOm();
  const efter = await h.visat();
  assert.deepEqual(utanTid(efter), utanTid(fore), 'samma runda, kort, insats, tur, tid och presentation');
  // Den som inte fick sitt svar före omstarten försöker igen.
  const igen = await h.skicka(3, 'ready', { windowId });
  assert.deepEqual([igen.replay, igen.result, igen.snapshot.me.available], [true, given.result, SALDO - 10_000]);

  // Handen spelas vidare på den nya servern, med korten som redan låg i skon.
  const { roundId, turnSeq, round, plan } = efter.snapshot;
  h.till(plan!.turnAt);
  const dubbla = { roundId, turnSeq, box: PLATS, handIndex: round!.active, action: 'double' };
  const dubblad = await h.skicka(4, 'act', dubbla);
  assert.deepEqual([handen(dubblad.snapshot), dubblad.snapshot.me.available], [[['6 5 10', 20_000]], SALDO - 20_000]);

  // En omstart till, mellan den sista handlingen och avräkningen. Klockan i den nya servern avräknar.
  await h.startaOm();
  assert.equal((await h.skicka(4, 'act', dubbla)).replay, true);
  h.till(dubblad.snapshot.plan!.endAt);
  const { snapshot: slut } = await h.visat(({ phase }) => phase === 'settled');
  const { hands, dealer, ...kvitto } = slut.me.lastSettlement!;
  assert.deepEqual(kvitto, { roundId, insats: 20_000, ater: 40_000 });
  // Rundan är borta ur läget. Handen och dealerns kort når klienten i kvittot.
  assert.deepEqual([slut.round, hands!.map(({ stake, result }) => [stake, result]), dealer!.map(({ r }) => r)], [null, [[20_000, 40_000]], ['10', '7']]);
  assert.equal(slut.me.available, SALDO + 20_000);
  await h.startaOm();
  assert.equal((await h.visat()).snapshot.me.available, SALDO + 20_000);

  const { rows: rorelser } = await h.bas.admin.query('SELECT kind, amount_minor AS belopp FROM play.ledger WHERE player_id = $1 ORDER BY id', [A1]);
  assert.deepEqual(rorelser.map(({ kind, belopp }) => [kind, Number(belopp)]), [
    ['start_credit', SALDO], ['stake', -10_000], ['double', -10_000], ['payout', 40_000],
  ]);
  const { rows: avrakningar } = await h.bas.admin.query('SELECT round_id FROM play.settlements');
  assert.deepEqual(avrakningar, [{ round_id: roundId }], 'en avräkning, trots tre omstarter');
});
