// En hel hand i riktig PostgreSQL, inloggad som rollen spelserver: varje slag av rörelse går genom koordinatorn och plånboken
// med bara de rättigheter som spelservern har. PGlite prövar rättigheterna men inte inloggningen. Belopp är hela ören.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bordMot, kvittotal, SPELARE } from './bordshjalp.ts';
import { allt, lagret, laggSko, laggUtSpel, riktig, START } from './databashjalp.ts';

const { ett } = SPELARE;

test('en hel hand går igenom som spelserver, med rader i kedjan och ledgern och inga reservationer kvar', async (t) => {
  const bas = await riktig(t);
  // Webben lägger ut spelet. Allt vid bordet görs sedan av den här poolen.
  const { spelId, bordId } = await laggUtSpel(bas);
  const pool = bas.som('spelserver');
  const { rows: vem } = await pool.query(
    `SELECT session_user::text AS inloggad, current_user::text AS roll, r.rolsuper AS super, s.ssl AS krypterad
     FROM pg_roles r, pg_stat_ssl s WHERE r.rolname = session_user AND s.pid = pg_backend_pid()`,
  );
  assert.deepEqual(vem, [{ inloggad: 'spelserver', roll: 'spelserver', super: false, krypterad: true }]);

  const bord = bordMot(lagret(bas, { pool }), { start: START, bordId });
  await bord.anslut(ett, [1]);
  await bord.satsa(ett, 1, 1000);
  assert.equal((await allt(bas)).wallet_reservations?.length, 1);
  // Två åttor mot dealerns 18 med ess. Delningen ger 11 och 18, från vänster, och dubblingen av 11 en tia.
  await laggSko(bas, bordId, ['8', 'A', '8', '7', '3', '10', '10']);
  await bord.klar(ett);
  await bord.forsakra(ett, true);
  await bord.gor(ett, 'split');
  await bord.gor(ett, 'stand');
  await bord.gor(ett, 'double');
  const { phase, roundId, me } = await bord.spelaKlart();
  // 21 vinner 2 000 mot 18, den andra handen får tillbaka sin insats, och försäkringen är förlorad.
  assert.deepEqual([phase, me.available, kvittotal(me.lastSettlement)], ['settled', 101_500, { roundId, insats: 3500, ater: 5000 }]);

  const { rows: ledger } = await bas.admin.query('SELECT kind, amount_minor FROM play.ledger WHERE round_id = $1 ORDER BY id', [roundId]);
  assert.deepEqual(ledger.map(({ kind, amount_minor }) => [kind, amount_minor]), [
    ['stake', -1000], ['insurance', -500], ['split', -1000], ['double', -1000], ['payout', 5000],
  ]);
  const { rows: avrakningar } = await bas.admin.query('SELECT round_id, game_id, player_id, staked_minor, returned_minor FROM play.settlements');
  assert.deepEqual(avrakningar, [{ round_id: roundId, game_id: spelId, player_id: ett, staked_minor: 3500, returned_minor: 5000 }]);
  const { rows: kedjan } = await bas.admin.query<{ type: string }>('SELECT type FROM play.table_audit WHERE table_id = $1 ORDER BY seq', [bordId]);
  const steg = kedjan.map(({ type }) => type).filter((type) => type.startsWith('engine.') || type === 'wallet.settlement');
  assert.deepEqual(steg, ['engine.start', 'engine.insurance', 'engine.act', 'engine.act', 'engine.act', 'wallet.settlement', 'engine.collect']);
  const { wallet_reservations: reservationer, wallet_hands: hander } = await allt(bas);
  assert.deepEqual([reservationer, hander], [[], []]);
});
