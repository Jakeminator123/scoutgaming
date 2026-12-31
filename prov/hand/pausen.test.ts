// Bolaget pausar spelet mitt i en hand, genom hela kedjan. Spelaren får inte göra fler val, men handen avgörs och betalas en
// gång, och ingen ny runda börjar förrän spelet är öppet igen. Pausen går genom samma dörr som knappen på Era spel.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { transaktion } from '@scout/grund-databas';
import { lasBolagetsSpel, sattLage } from '@scout/grund-publicering';
import { ID } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import { BORDET, type Kedja, laggSko, nyKedja, platsen, SALDO, tills } from './kedja.ts';

const PLATS = 2;
const STANGT = { kod: 1008, skal: 'spelet_stangt' };

/** Bolagets administratör med webbens roll i databasen. Ger läget som sparades. */
async function bolaget(k: Kedja): Promise<(lage: 'live' | 'paused') => Promise<string>> {
  const [webb, { aktor }] = [k.bas.som('webb'), await provaktor(k.bas, 'aAdmin')];
  return (lage) => transaktion(webb, async (tx) => {
    const spel = (await lasBolagetsSpel(tx, aktor, ID.bolag.a)).find(({ id }) => id === ID.spel.oppet)!;
    const efter = await sattLage(tx, aktor, {
      operatorId: ID.bolag.a, gameId: spel.id, lage, expectedRevision: spel.revision, requestId: randomUUID(),
    });
    return efter.lage;
  });
}

type Rabord = {
  phase: 'bets' | 'round' | 'settled'; roundPhase: string | null; roundId: string; windowId: string; owners: (string | null)[]; plan: { endAt: number } | null;
};
/** Bordet i databasen. Under pausen släpps ingen spelare in, så ingen ram berättar hur det går. */
async function bordet({ bas }: Kedja): Promise<Rabord> {
  const { rows: [rad] } = await bas.admin.query<{ state: Rabord }>('SELECT state FROM play.tables WHERE id = $1', [BORDET]);
  return rad!.state;
}

/** Saldot, och allt som plånboken och bordet har skrivit om rundorna vid bordet. */
async function bockerna({ bas }: Kedja, spelareId: string) {
  const rader = async (sql: string, id = BORDET): Promise<unknown[][]> =>
    (await bas.admin.query<Record<string, unknown>>(sql, [id])).rows.map((rad) => Object.values(rad));
  return {
    saldo: (await rader('SELECT balance_minor::int FROM play.players WHERE id = $1', spelareId)).flat()[0],
    rorelser: await rader('SELECT kind, amount_minor::int FROM play.ledger WHERE table_id = $1 ORDER BY id'),
    reservationer: await rader('SELECT kind FROM play.wallet_reservations WHERE table_id = $1'),
    avrakningar: await rader('SELECT staked_minor::int, returned_minor::int FROM play.settlements WHERE table_id = $1'),
    rundor: await rader('SELECT id, settled_at IS NOT NULL FROM play.rounds WHERE table_id = $1'),
  };
}

test('bolaget pausar mitt i en hand: draget nekas, klockan avgör och betalar en gång, och efter öppningen går det att satsa igen', async (t) => {
  const k = await nyKedja(t);
  const [spelaren, satt] = [await k.webblasare('a1'), await bolaget(k)];
  const lyssnaren = await spelaren.lyssna();
  const { snapshot: { windowId } } = await spelaren.skicka('join', platsen(PLATS));
  await spelaren.skicka('bet', { windowId, seat: PLATS, field: 'main', chip: 1_000 });
  // Spelaren får 19. Dealern har 7 och 9 och drar 2: 18. Hade draget gått igenom hade tvåan varit spelarens.
  await laggSko(k, ['10♠', '7♣', '9♦', '9♥', '2♣']);
  await spelaren.skicka('ready', { windowId });
  const { snapshot: { roundId, turnSeq, round, plan, actionDeadline } } = await lyssnaren.ram(({ snapshot }) => snapshot.phase === 'round');

  k.klocka.till(plan!.turnAt);
  assert.equal(await satt('paused'), 'paused');
  const nekad = await spelaren.fraga('act', { roundId, turnSeq, box: PLATS, handIndex: round!.active, action: 'hit' });
  assert.deepEqual([nekad.status, (nekad.json() as { kod: string }).kod], [403, 'spelet_stangt']);

  // Ingen kan välja, så klockan stannar på handen. Den som satt vid bordet får veta varför det tar slut.
  k.klocka.till(actionDeadline!);
  assert.deepEqual(await lyssnaren.stangd, STANGT);
  await tills(async () => (await bordet(k)).roundPhase === 'settled', 'handen avgjordes');
  k.klocka.till((await bordet(k)).plan!.endAt);
  await tills(async () => (await bordet(k)).phase === 'settled', 'rundan avräknades');
  const vantat = {
    saldo: SALDO + 1_000, rorelser: [['stake', -1_000], ['payout', 2_000]], reservationer: [], avrakningar: [[1_000, 2_000]], rundor: [[roundId, true]],
  };
  assert.deepEqual(await bockerna(k, spelaren.kontoId), vantat);
  assert.deepEqual(await spelaren.anslut().stangd, STANGT, 'ingen kommer in under pausen');

  // Tre minuter senare har klockan släppt platsen efter den som är borta. Nästa runda hade börjat långt före det.
  k.klocka.till(k.klocka.nu() + 180_000);
  await tills(async () => (await bordet(k)).owners.every((agare) => agare === null), 'platsen släpptes');
  const pausat = await bordet(k);
  assert.deepEqual([pausat.phase, pausat.roundId, pausat.windowId], ['settled', roundId, windowId]);
  assert.deepEqual(await bockerna(k, spelaren.kontoId), vantat);

  assert.equal(await satt('live'), 'live');
  const igen = await spelaren.lyssna();
  const { snapshot: nytt } = await igen.ram(({ snapshot }) => snapshot.phase === 'bets');
  assert.notEqual(nytt.windowId, windowId);
  await spelaren.skicka('join', platsen(PLATS, nytt.me.memberGen, nytt.seatGen[PLATS]));
  const satsad = await spelaren.skicka('bet', { windowId: nytt.windowId, seat: PLATS, field: 'main', chip: 1_000 });
  assert.deepEqual([satsad.snapshot.bets[PLATS]!.main, satsad.snapshot.me.available], [1_000, SALDO]);
});
