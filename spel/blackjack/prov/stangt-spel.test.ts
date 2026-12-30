// Ett stängt spel: lagda insatser går tillbaka och ingen ny runda börjar, men en dragen runda spelas och betalas alltid
// klart. Minneslagret öppnar och stänger direkt. Vad som stänger ett spel i databasen provas mot PostgreSQL.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Valor } from '../kontrakt/lage.ts';
import { RESULT_HOLD_MS } from '../spelbord/koordinator.ts';
import { BORD, type Klocksvar, nyttBord, type Provbord, SPELARE } from './bordshjalp.ts';

const { ett, tva } = SPELARE;
const stang = (bord: Provbord): void => bord.kontroll.sattOppet(BORD, false);
const oppna = (bord: Provbord): void => bord.kontroll.sattOppet(BORD, true);
const utfall = (svar: readonly Klocksvar[]): string[] => svar.map((s) => ('kind' in s ? `${s.kind} ${s.outcome}` : s.outcome));
const saldon = (bord: Provbord): number[] => [ett, tva].map((p) => bord.kontroll.balance(p));
const till = async (bord: Provbord, vad: 'deadline' | 'actionDeadline'): Promise<void> => bord.tidigast((await bord.lage())[vad]);

/** Den första på plats 3 med tio marker och fem på par, den andra på plats 4 med tio. */
async function lagda(): Promise<Provbord> {
  const bord = nyttBord();
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]);
  await bord.satsa(ett, 3, 1000);
  await bord.satsa(ett, 3, 500, { field: 'pp' });
  await bord.satsa(tva, 4, 1000);
  return bord;
}
/** Rundan är dragen. Den andra får 19 och den första 11 med chans att dubbla, mot dealerns 17. */
async function dragen(kort: readonly Valor[] = ['10', '6', '9', '9', '5', '8', 'K']): Promise<Provbord> {
  const bord = await lagda();
  bord.laggSko(kort);
  await bord.klar(ett);
  await bord.klar(tva);
  assert.equal((await bord.lage()).phase, 'round');
  return bord;
}
/** Avgjord runda, där resultatet har stått framme hela sin tid. */
async function avgjord(): Promise<Provbord> {
  const bord = await dragen();
  await bord.spelaKlart();
  bord.tidigast((await bord.lage()).plan!.endAt + RESULT_HOLD_MS);
  return bord;
}

test('lagda insatser går tillbaka när fönstrets tid är slut, inget dras och ingen runda börjar', async () => {
  const bord = await lagda();
  const { windowId } = await bord.lage();
  await bord.klar(tva);
  stang(bord);
  await till(bord, 'deadline');
  assert.deepEqual(utfall(await bord.tomKlockan()), ['window.close applied']);

  const { phase, windowId: samma, deadline, bets, roundId } = await bord.lage();
  assert.deepEqual([phase, samma, deadline, roundId], ['bets', windowId, null, null]);
  assert.ok(bets.every(({ main, pp, tp }) => main + pp + tp === 0));
  const { reservationer, ledger, rundor, avrakningar } = await bord.helaLagret();
  assert.deepEqual([reservationer, ledger, rundor, avrakningar, saldon(bord)], [[], [], [], [], [100_000, 100_000]]);
  const rader = bord.kontroll.audit().filter(({ type }) => type === 'window.released' || type === 'round.started');
  assert.deepEqual(rader.map(({ type, payload }) => [type, JSON.parse(payload)]), [['window.released', { windowId, players: [ett, tva].sort() }]]);

  // Samma fönster går att spela i när spelet öppnar igen. Den som var klar får satsa på nytt.
  oppna(bord);
  await bord.satsa(tva, 4, 1000);
  bord.laggSko(['10', '10', '9', '8']);
  await bord.klar(tva);
  await bord.spelaKlart();
  assert.deepEqual(saldon(bord), [100_000, 101_000]);
});

test('en insats som väntade på täckning släpps också, och händelsen från det öppna spelet kommer aldrig tillbaka', async () => {
  const bord = await lagda();
  bord.kontroll.uncoveredDebit(tva, 99_500);
  await till(bord, 'deadline');
  assert.deepEqual(utfall(await bord.tomKlockan()), ['window.close blocked']);
  stang(bord);
  assert.deepEqual(utfall(await bord.tomKlockan()), ['window.close applied']);
  bord.kontroll.fund(tva, 99_500);
  oppna(bord);
  assert.deepEqual(await bord.tomKlockan(), []);
  assert.deepEqual([bord.kontroll.reservations(), bord.kontroll.rundor(), saldon(bord)], [[], [], [100_000, 100_000]]);
});

test('ready och next startar inget, och nästa fönster kommer när spelet öppnar', async () => {
  const klara = await lagda();
  stang(klara);
  for (const vem of [ett, tva]) assert.deepEqual((await klara.klar(vem)).result, { op: 'ready', started: false, version: (await klara.lage()).version });
  assert.deepEqual([(await klara.lage()).phase, klara.kontroll.ledger()], ['bets', []]);

  const bord = await avgjord();
  stang(bord);
  const { kvitton: _, ...fore } = await bord.helaLagret();
  const { version, windowId } = await bord.lage();
  assert.deepEqual((await bord.nasta(ett)).result, { op: 'next', version });
  const { kvitton: _k, ...efter } = await bord.helaLagret();
  assert.deepEqual(efter, fore, 'bara kvittot är sparat');
  assert.deepEqual(await bord.tomKlockan(), []);
  assert.equal((await bord.lage()).phase, 'settled');

  oppna(bord);
  assert.deepEqual(utfall(await bord.tomKlockan()), ['round.next applied']);
  const nytt = await bord.lage();
  assert.equal(nytt.phase, 'bets');
  assert.notEqual(nytt.windowId, windowId);
});

test('en dragen runda spelas klart och betalas fast spelet är stängt', async () => {
  const bord = await dragen();
  stang(bord);
  // Den andra svarar aldrig. Klockan stannar åt honom, och den första dubblar 11 till 21.
  await till(bord, 'actionDeadline');
  assert.deepEqual(utfall(await bord.tomKlockan()), ['turn.autostand applied']);
  await bord.gor(ett, 'double');
  await bord.spelaKlart();
  // Den första drog 1 000 + 500 + 1 000 och får 4 000. Den andra drog 1 000 och får 2 000.
  assert.deepEqual(saldon(bord), [101_500, 101_000]);
  assert.deepEqual(bord.kontroll.rundor().map(({ avgjord: vid }) => vid !== null), [true]);

  // Försäkringen som någon har sagt ja till dras också: 500, som ger 1 500 mot blackjack.
  const med = await dragen(['10', '10', 'A', '9', '8', 'K']);
  stang(med);
  await med.forsakra(ett, true);
  await till(med, 'actionDeadline');
  assert.deepEqual(utfall(await med.tomKlockan()).at(0), 'insurance.timeout applied');
  await med.spelaKlart();
  assert.deepEqual(saldon(med), [99_500, 99_000]);
});

test('stängs eller öppnas spelet efter att händelsen lades ut sker inget, och samma händelse går att köra senare', async () => {
  const bord = await lagda();
  await till(bord, 'deadline');
  const enda = async () => {
    const [handelse, ...fler] = await bord.koordinator.dueTicks(bord.tid, {});
    assert.deepEqual(fler, []);
    return handelse!;
  };
  const start = await enda();
  stang(bord);
  const slapp = await enda();
  assert.notEqual(slapp.tickId, start.tickId);
  const fore = await bord.helaLagret();
  assert.deepEqual(await bord.koordinator.tick(start), { tickId: start.tickId, outcome: 'not_due' });
  oppna(bord);
  assert.deepEqual(await bord.koordinator.tick(slapp), { tickId: slapp.tickId, outcome: 'not_due' });
  assert.deepEqual(await bord.helaLagret(), fore);
  assert.equal((await bord.koordinator.tick(start)).outcome, 'applied');
  assert.equal((await bord.lage()).phase, 'round');

  const nasta = await avgjord();
  const [oppnar] = await nasta.koordinator.dueTicks(nasta.tid, {});
  stang(nasta);
  const stangt = await nasta.helaLagret();
  assert.deepEqual(await nasta.koordinator.tick(oppnar!), { tickId: oppnar!.tickId, outcome: 'not_due' });
  assert.deepEqual(await nasta.helaLagret(), stangt);
  oppna(nasta);
  assert.equal((await nasta.koordinator.tick(oppnar!)).outcome, 'applied');
  assert.equal((await nasta.lage()).phase, 'bets');
});

test('den sista lämnar ett stängt spel, och bordet öppnar sitt fönster först när spelet är öppet igen', async () => {
  const bord = await avgjord();
  stang(bord);
  for (const vem of [ett, tva]) await bord.skicka(vem, 'leave', { memberGen: (await bord.lage(vem)).me.memberGen });
  assert.deepEqual(await bord.tomKlockan(), []);
  const { phase, players, owners } = await bord.lage();
  assert.deepEqual([phase, players, owners.filter(Boolean)], ['settled', [], []]);
  oppna(bord);
  assert.deepEqual(utfall(await bord.tomKlockan()), ['round.next applied']);
  assert.equal((await bord.lage()).phase, 'bets');
});

test('join och insatsen prövar inte om spelet är stängt: det gör tillträdet, och klockan släpper insatsen utan att något dras', async () => {
  const bord = nyttBord();
  stang(bord);
  await bord.anslut(ett, [3]);
  const forsta = await bord.lage();
  assert.deepEqual([forsta.phase, forsta.configVersion], ['bets', 1]);
  await bord.skicka(ett, 'leave', { memberGen: forsta.me.memberGen });

  // Ett orört fönster binds om till den nya versionen, också nu.
  bord.kontroll.publish(BORD);
  await bord.anslut(tva, [4]);
  const nytt = await bord.lage();
  assert.equal(nytt.configVersion, 2);
  assert.notEqual(nytt.windowId, forsta.windowId);

  await bord.satsa(tva, 4, 1000);
  await till(bord, 'deadline');
  assert.deepEqual(utfall(await bord.tomKlockan()), ['window.close applied']);
  const { reservationer, ledger, rundor } = await bord.helaLagret();
  assert.deepEqual([reservationer, ledger, rundor, bord.kontroll.balance(tva)], [[], [], [], 100_000]);
});
