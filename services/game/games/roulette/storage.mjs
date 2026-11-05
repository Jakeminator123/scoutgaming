import { roomCommand, newRoom, cents, ROOM } from './room.mjs';

const unavailable = () => Object.assign(Error('roulette_not_ready'), { statusCode:503 });
function playerBalance(player) {
  if (!player || player.status && player.status !== 'active') throw Error('player_unavailable');
  const balance = Number(player.balance); cents(balance); return balance;
}
function response(result, player, balance, availableBalance, requestId) {
  return { ...result.view, player:{ id:player.id, name:player.name }, balance, availableBalance, currency:player.currency,
    requestId:requestId ?? null, replayed:result.replayed ?? false, round:result.round ?? null };
}
// The ledger row is the durable outcome log: round id, pocket and the game-rng journal
// entry (receipt, chain and drawn words), written in the same transaction as the money.
function ledger(round) {
  return JSON.stringify({ game:'roulette', roomId:round.event.roomId, roundId:round.id,
    number:round.event.outcome.number, wagered:round.wagered, returned:round.returned, rng:round.event.rng });
}
// `random` is the game-rng port; omitted (production) it is the secure port.
export function createPostgresRouletteCommand({ pool, random }) {
  return async ({ id, ...request }, {room = ROOM, recheck = async()=>{}} = {}) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN; SET LOCAL statement_timeout = '15000ms'; SET LOCAL lock_timeout = '5000ms'");
      // Shared with blackjack, deposits and currency changes: one wallet writer at a time.
      const player = (await client.query('SELECT id,name,currency,balance,status FROM players WHERE id=$1 FOR UPDATE',[id])).rows[0];
      const before = playerBalance(player);
      const saved = (await client.query('SELECT state FROM croupier_game.roulette_tables WHERE player_id=$1 AND operator_id=$2 AND room_id=$3',[id,room.operatorId,room.id])).rows[0];
      const state = saved ? JSON.parse(saved.state) : newRoom();
      // Read after acquiring P: a reservation may have committed while we waited for the lock.
      const held = (await client.query('SELECT COALESCE(sum(amount),0) AS reserved FROM croupier_game.shared_wallet_reservations WHERE player_id=$1',[id])).rows[0];
      const availableBalance = (cents(before)-cents(Number(held.reserved)))/100;
      const result = roomCommand(state,request,before,{ random, currency:player.currency, room, availableBalance });
      let balance = before;
      if (result.changed) {
        balance = result.round.balanceAfter;
        await client.query('INSERT INTO croupier_game.roulette_tables (player_id,operator_id,room_id,state) VALUES ($1,$2,$3,$4) ON CONFLICT(player_id,operator_id,room_id) DO UPDATE SET state=EXCLUDED.state',[id,room.operatorId,room.id,JSON.stringify(state)]);
        await client.query('UPDATE players SET balance=$1 WHERE id=$2',[balance,id]);
        const insert = 'INSERT INTO transactions (player_id,type,amount,currency,meta,at) VALUES ($1,$2,$3,$4,$5,$6)';
        await client.query(insert,[id,'roulette_bet',-result.round.wagered,player.currency,ledger(result.round),result.round.event.occurredAt]);
        if (result.round.returned) await client.query(insert,[id,'roulette_payout',result.round.returned,player.currency,ledger(result.round),result.round.event.occurredAt]);
      }
      await recheck(client);
      await client.query('COMMIT');
      // Reservations remain unchanged by roulette. Project current funds even for
      // an old receipt: its historical balanceAfter is not the wallet's balance.
      return response(result,player,balance,(cents(balance)-cents(Number(held.reserved)))/100,request.requestId);
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* Preserve original failure. */ }
      if (error.code === '42P01') throw unavailable();
      throw error;
    } finally { client.release(); }
  };
}
