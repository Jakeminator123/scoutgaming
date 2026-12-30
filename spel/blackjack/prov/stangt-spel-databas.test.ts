// Ett stängt spel mot databasen: en paus, ett borttaget spel, ett avstängt bolag och ett borttaget bolag når bordet genom
// publiceringens egen kod. Lagda insatser går tillbaka, inget dras och ingen runda börjar. Vad ett stängt spel gör med
// varje kommando och händelse står i stangt-spel.test.ts. Belopp är hela ören.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FULL_TABLE, RESULT_HOLD_MS } from '../spelbord/koordinator.ts';
import { type Bordet, bordMot, type Klocksvar, SPELARE } from './bordshjalp.ts';
import {
  type Databasbas, lagret, laggSko, laggUtSpel, pglite, sattBolaget, sattSpelet, START, taBortBolaget, taBortSpelet, type Utlagt,
} from './databashjalp.ts';

/**
 * Scouts spelare och en av bolag A:s egna, i spelets valuta. Ett stängt bolag rör inte spelarnas konton: det är tillträdet
 * i steg 7 som ska pröva spelarens bolag.
 */
const { ett: bolagets, tre: scouts } = SPELARE;
const spelare = [scouts, bolagets];
const utfall = (svar: readonly Klocksvar[]): string[] => svar.map((s) => ('kind' in s ? `${s.kind} ${s.outcome}` : s.outcome));

/** Det som är sparat om pengar och rundor vid bordet, läst som ägaren. Startkrediten räknas inte. */
async function sparat(bas: Databasbas, { bordId }: Utlagt) {
  const { rows } = await bas.admin.query<Record<'reservationer' | 'rorelser' | 'rundor' | 'avrakningar', number>>(
    `SELECT (SELECT count(*) FROM play.wallet_reservations WHERE table_id = $1)::int AS reservationer,
       (SELECT count(*) FROM play.ledger WHERE kind <> 'start_credit')::int AS rorelser,
       (SELECT count(*) FROM play.rounds WHERE table_id = $1)::int AS rundor,
       (SELECT count(*) FROM play.settlements WHERE table_id = $1)::int AS avrakningar`,
    [bordId],
  );
  return rows[0]!;
}
/** Bordets rader i kedjan om insatser som släpptes och rundor som började. */
async function slapptaOchStartade(bas: Databasbas, { bordId }: Utlagt): Promise<unknown[]> {
  const { rows } = await bas.admin.query<{ type: string; payload: string }>(
    `SELECT type, payload FROM play.table_audit WHERE table_id = $1 AND type IN ('window.released', 'round.started') ORDER BY seq`, [bordId],
  );
  return rows.map(({ type, payload }) => (type === 'round.started' ? type : [type, JSON.parse(payload)]));
}
const tillgangligt = async (bord: Bordet, vem: string): Promise<number> => (await bord.lager.read.funds(vem)).available;

/** Vinner en hand med 20 mot 17 i det öppna fönstret. Rundan är avräknad. */
async function vinner(bas: Databasbas, bord: Bordet, { bordId }: Utlagt, vem: string): Promise<void> {
  await bord.satsa(vem, 3, 1000);
  await laggSko(bas, bordId, ['10', '10', 'K', '7']);
  await bord.klar(vem);
  assert.equal((await bord.spelaKlart()).phase, 'settled');
}

type Stangning = { vad: string; stang(bas: Databasbas, spel: Utlagt): Promise<void>; oppna?(bas: Databasbas, spel: Utlagt): Promise<void> };
const STANGNINGAR: readonly Stangning[] = [
  { vad: 'en paus', stang: (bas, spel) => sattSpelet(bas, spel, 'paused'), oppna: (bas, spel) => sattSpelet(bas, spel, 'live') },
  { vad: 'ett borttaget spel', stang: taBortSpelet },
  { vad: 'ett avstängt bolag', stang: (bas) => sattBolaget(bas, 'suspended'), oppna: (bas) => sattBolaget(bas, 'active') },
  { vad: 'ett borttaget bolag', stang: taBortBolaget },
];

for (const { vad, stang, oppna } of STANGNINGAR) {
  test(`${vad} med öppet fönster och lagd insats: insatsen släpps, inget dras, och ${oppna ? 'spelet går vidare när det öppnas' : 'inget mer händer'}`, async (t) => {
    const bas = await pglite(t);
    const spel = await laggUtSpel(bas);
    const bord = bordMot(lagret(bas), { start: START, bordId: spel.bordId });
    for (const [nr, vem] of spelare.entries()) {
      await bord.anslut(vem, [3 + nr]);
      await bord.satsa(vem, 3 + nr, 1000);
      await bord.satsa(vem, 3 + nr, 500, { field: 'pp' });
      assert.equal(await tillgangligt(bord, vem), 98_500);
    }
    const oppet = await bord.lage(scouts);
    assert.deepEqual(await sparat(bas, spel), { reservationer: spelare.length, rorelser: 0, rundor: 0, avrakningar: 0 });

    await stang(bas, spel);
    // Den som blir klar startar inget, och insatsen ligger kvar tills fönstrets tid är slut.
    for (const vem of spelare) assert.equal(((await bord.klar(vem)).result as { started: boolean }).started, false);
    bord.tid = oppet.deadline! - 1;
    assert.deepEqual(await bord.tomKlockan(), []);
    assert.equal((await sparat(bas, spel)).reservationer, spelare.length);
    bord.tid += 1;
    assert.deepEqual(utfall(await bord.tomKlockan()), ['window.close applied']);

    const tomt = await bord.lage(scouts);
    assert.deepEqual([tomt.phase, tomt.windowId, tomt.deadline, tomt.roundId, tomt.configVersion], ['bets', oppet.windowId, null, null, 1]);
    assert.ok(tomt.bets.every(({ main, pp, tp }) => main + pp + tp === 0));
    assert.deepEqual(await sparat(bas, spel), { reservationer: 0, rorelser: 0, rundor: 0, avrakningar: 0 });
    for (const vem of spelare) assert.equal(await tillgangligt(bord, vem), 100_000);
    assert.deepEqual(await slapptaOchStartade(bas, spel), [['window.released', { windowId: oppet.windowId, players: [...spelare].sort() }]]);
    assert.equal((await bord.lager.audit.verifyChain()).ok, true);

    if (oppna) {
      // Samma fönster går att spela i, och nästa fönster kommer som vanligt.
      await oppna(bas, spel);
      await vinner(bas, bord, spel, scouts);
      assert.equal(await tillgangligt(bord, scouts), 101_000);
      bord.tid += RESULT_HOLD_MS;
      await bord.tomKlockan();
      const nasta = await bord.lage(scouts);
      assert.deepEqual([nasta.phase, nasta.windowId === oppet.windowId], ['bets', false]);
    } else {
      // Klockan har inget kvar att göra med insatserna. Den som sitter kvar utan att satsa lämnar sina platser som vanligt.
      bord.tid += FULL_TABLE.idleSeatMs;
      assert.deepEqual(utfall(await bord.tomKlockan()), spelare.map(() => 'seat.idle applied'));
      const lamnat = await bord.lage(scouts);
      assert.deepEqual([lamnat.phase, lamnat.windowId, lamnat.players], ['bets', oppet.windowId, []]);
      assert.deepEqual(await sparat(bas, spel), { reservationer: 0, rorelser: 0, rundor: 0, avrakningar: 0 });
    }
  });
}

test('stängs spelet efter en avgjord runda kommer nästa fönster först när både spelet och bolaget är öppna', async (t) => {
  const bas = await pglite(t);
  const spel = await laggUtSpel(bas);
  const bord = bordMot(lagret(bas), { start: START, bordId: spel.bordId });
  await bord.anslut(scouts, [3]);
  /** Spelar en runda, stänger och öppnar i steg. Fönstret kommer efter det sista steget och aldrig före. */
  async function runda(...steg: readonly (() => Promise<void>)[]): Promise<void> {
    await vinner(bas, bord, spel, scouts);
    const avgjord = await bord.lage(scouts);
    bord.tid += RESULT_HOLD_MS;
    for (const gor of steg.slice(0, -1)) {
      await gor();
      assert.deepEqual(await bord.tomKlockan(), []);
      const { phase, windowId, roundId } = await bord.lage(scouts);
      assert.deepEqual([phase, windowId, roundId], ['settled', avgjord.windowId, avgjord.roundId]);
    }
    await steg.at(-1)!();
    assert.deepEqual(utfall(await bord.tomKlockan()), ['round.next applied']);
    const nasta = await bord.lage(scouts);
    assert.deepEqual([nasta.phase, nasta.configVersion, nasta.me.seats], ['bets', 1, [3]]);
    assert.notEqual(nasta.windowId, avgjord.windowId);
  }
  await runda(() => sattBolaget(bas, 'suspended'), () => sattBolaget(bas, 'active'));
  await runda(
    () => sattSpelet(bas, spel, 'paused'), () => sattBolaget(bas, 'suspended'), () => sattBolaget(bas, 'active'), () => sattSpelet(bas, spel, 'live'),
  );
  assert.equal(await tillgangligt(bord, scouts), 102_000);
});
