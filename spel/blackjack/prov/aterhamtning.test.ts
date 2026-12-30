// En omstart mitt i en runda med två spelare, efter en delning och ett ja till försäkring. Belopp är hela ören.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bordslage } from '../kontrakt/lage.ts';
import type { Bordstillstand } from '../spelbord/typer.ts';
import { BORD, kommandoId, nekas, nyttBord, SPELARE } from './bordshjalp.ts';

const { ett, tva } = SPELARE;

test('omstart efter en delning och en försäkring: läget kommer tillbaka helt, inget dras två gånger, kommandot svarar igen och var och en får en avräkning', async () => {
  const bord = nyttBord();
  const iTur = ({ roundId, turnSeq, round }: Bordslage) => ({ roundId, turnSeq, box: round!.hands[round!.active]!.box, handIndex: round!.active });
  const rorelser = (vem: string, slag?: string): number[] =>
    bord.kontroll.ledger().filter((r) => r.spelarId === vem && (slag === undefined || r.slag === slag)).map(({ belopp }) => belopp);
  await bord.anslut(ett, [3]);
  await bord.anslut(tva, [4]);
  await bord.satsa(ett, 3, 1000);
  await bord.satsa(tva, 4, 1000);
  // Platserna får kort från höger: plats 4, plats 3, dealerns öppna, plats 4, plats 3, dealerns dolda. Båda får ett par, och
  // dealern visar ett ess men har inte blackjack. Sedan korten till de delade händerna och till dealern.
  bord.laggSko(['8', '9', 'A', '8', '9', '6', '3', '4', 'K', 'K', 'K']);
  await bord.klar(ett);
  await bord.klar(tva);
  assert.equal((await bord.lage()).round!.phase, 'insurance');
  await bord.forsakra(ett, true);
  await bord.forsakra(tva, false);
  const givet = await bord.lage();
  assert.equal(givet.round!.phase, 'decisions', 'dealern har inte blackjack, så rundan går vidare');
  assert.deepEqual(rorelser(ett, 'insurance'), [-500], 'jaet dras när fasen är slut');
  assert.equal(iTur(givet).box, 4);
  await bord.gor(tva, 'stand');
  const par = await bord.lage();
  assert.equal(iTur(par).box, 3);
  assert.ok(par.round!.legalActions.includes('split'));
  bord.tidigast(par.plan!.turnAt);
  const delning = { commandId: kommandoId(40_001) };
  assert.equal((await bord.skicka(ett, 'act', { action: 'split', ...iTur(par) }, delning)).replay, false);
  const fore = await bord.lage();
  assert.deepEqual(fore.round!.hands.map(({ box, splitFrom, handNr }) => [box, splitFrom, handNr]), [[3, 3, 1], [3, 3, 2], [4, null, 1]]);
  assert.deepEqual(rorelser(ett, 'split'), [-1000], 'den andra insatsen dras en gång');
  const kommande = await bord.koordinator.dueTicks(fore.actionDeadline!, {});
  assert.ok(kommande.length > 0);

  bord.starta();

  const efter = await bord.lage();
  assert.deepEqual(efter, fore);
  assert.equal((await bord.lage(tva)).me.insuranceDue, false);
  assert.deepEqual(await bord.koordinator.dueTicks(fore.actionDeadline!, {}), kommande, 'klockan ser samma händelser');
  assert.deepEqual(bord.kontroll.reservations(), [], 'försäkringens reservation är använd och kommer inte tillbaka');
  // Kvittot svarar på samma id efter omstarten: ingen andra delning och ingen andra dragning.
  assert.equal((await bord.skicka(ett, 'act', { action: 'split', ...iTur(par) }, delning)).replay, true);
  assert.equal((await bord.lage()).round!.hands.length, 3);
  assert.equal(rorelser(ett, 'split').length, 1);
  bord.tidigast(efter.plan!.turnAt);
  await nekas(bord.skicka(ett, 'act', { action: 'stand', ...iTur(par) }), 'STALE_COMMAND');
  await nekas(bord.skicka(tva, 'act', { action: 'stand', ...iTur(efter) }), 'NOT_YOUR_TURN');

  assert.equal((await bord.spelaKlart()).phase, 'settled');
  const { lastSettlement } = (await bord.lager.read.room(BORD))!.tillstand as Bordstillstand;
  assert.deepEqual([ett, tva].map((vem) => lastSettlement[vem]!.hander.map(({ box }) => box)), [[3, 3], [4]], 'båda händerna i samma kvitto');
  // En utbetalning finns precis när kvittot ger något tillbaka, och insatsen är varje dragning i rundan.
  for (const [vem, insats] of [[ett, 2500], [tva, 1000]] as const) {
    const kvitto = (await bord.lage(vem)).me.lastSettlement!;
    assert.equal(kvitto.insats, insats, 'insats, delning och försäkring');
    assert.deepEqual(rorelser(vem, 'payout'), kvitto.ater > 0 ? [kvitto.ater] : []);
    assert.deepEqual(rorelser(vem, 'stake'), [-1000]);
    assert.deepEqual(bord.kontroll.settlements().filter(({ spelarId }) => spelarId === vem).map((a) => [a.insats, a.ater]), [[insats, kvitto.ater]]);
    assert.equal(bord.kontroll.balance(vem), 100_000 + rorelser(vem).reduce((n, belopp) => n + belopp, 0), 'saldot följer ledgern');
  }
  assert.equal(rorelser(ett, 'insurance').length, 1);
  const delningar = bord.kontroll.audit().filter(({ type, payload }) => type === 'engine.act' && (JSON.parse(payload) as { action: string }).action === 'split');
  assert.equal(delningar.length, 1);
});
