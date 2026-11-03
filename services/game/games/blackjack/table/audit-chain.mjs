// K03: the game audit hash chain (O01-svar 2.11). One global chain; every adapter's A-writer
// builds rows with chainRow and verifies with verifyChain. The serialization is Kevin's
// server/game-audit.mjs @ 5aa7ed1 (event()): payload stored as JSON text and
// hash = sha256(JSON.stringify({room, roundId, at, parent, type, payload, previous})).
import { digest } from '../shoe-proof.mjs';
import { SHOE_RESERVE_POLICY } from '../../../../../packages/shared/blackjack-shoe-rules.mjs';

export const GENESIS = 'genesis';

export function chainRow(previous, { room, roundId = null, at, parent = null, type, payload }) {
  const data = JSON.stringify(payload);
  const hash = digest({ room, roundId: roundId ?? null, at, parent, type, payload: data, previous });
  return { room, round_id: roundId ?? null, at, parent, type, payload: data, previous_hash: previous, hash };
}

// rows: contiguous global seq range. `previous` is the hash before rows[0] (GENESIS for seq 1).
export function verifyChain(rows, previous = GENESIS) {
  let prev = previous, seq = rows[0]?.seq;
  for (const row of rows) {
    if (row.seq !== seq) return { ok: false, seq: row.seq, reason: 'sequence gap' };
    if (row.previous_hash !== prev) return { ok: false, seq: row.seq, reason: 'previous hash mismatch' };
    const expect = digest({ room: row.room, roundId: row.round_id, at: row.at, parent: row.parent, type: row.type, payload: row.payload, previous: prev });
    if (row.hash !== expect) return { ok: false, seq: row.seq, reason: 'hash mismatch' };
    prev = row.hash; seq++;
  }
  return { ok: true, head: rows.length ? { seq: rows.at(-1).seq, hash: prev } : null };
}

// Resolve the independent closing context from the complete committed chain.
// A hash of the proof alone is insufficient: the declared boxes must agree
// with the next funded engine.start and its causally bound round.started.
export function shoeClosingEvidence(rows, roomId, shoeId, { complete=true }={}) {
  let required=false;
  const missing = () => ({status:'incomplete',required}), invalid = () => ({status:'failed',required:true});
  if(!Array.isArray(rows) || rows.length && rows[0].seq!==1 || !verifyChain(rows).ok) return invalid();
  if(!complete) return missing();
  const payload = row => { try { return JSON.parse(row.payload); } catch { return null; } };
  const sequence = value => Number.isSafeInteger(value) && value>0;
  const identity = value => typeof value==='string' && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(value);
  const closes = rows.filter(row=>row.type==='shoe.closed' && payload(row)?.shoeId===shoeId);
  if(!closes.length) return missing();
  if(closes.length!==1) return invalid();
  const close=closes[0], context=payload(close)?.closure;
  required=Object.hasOwn(payload(close),'closure');
  if(context==null) return missing();
  if(close.room!==roomId || !/^[a-f0-9]{64}$/.test(context.proofDigest) || !['cut-card','round-reserve'].includes(context.reason)
    || context.policy!==SHOE_RESERVE_POLICY || !identity(context.nextShoeId) || context.nextShoeId===shoeId
    || !identity(context.nextRoundId) || !sequence(context.triggerEvent)
    || close.parent!==context.triggerEvent || close.round_id!=null) return invalid();
  const trigger=rows.find(row=>row.seq===context.triggerEvent);
  if(!trigger) return missing();
  if(trigger.room!==roomId || trigger.seq>=close.seq
    || !(trigger.type==='player.ready' || trigger.type==='table.tick' && payload(trigger)?.kind==='window.close')) return invalid();
  const starts=rows.filter(row=>row.type==='engine.start' && row.round_id===context.nextRoundId);
  if(!starts.length) return rows.some(row=>row.type?.startsWith('engine.') && row.round_id===context.nextRoundId
    || row.type==='engine.start' && row.parent===trigger.seq && payload(row)?.shoeId===context.nextShoeId) ? invalid() : missing();
  if(starts.length!==1) return invalid();
  const start=starts[0], value=payload(start);
  if(start.room!==roomId || start.round_id!==context.nextRoundId || value?.shoeId!==context.nextShoeId
    || start.parent!==trigger.seq || start.seq<=close.seq || value.cause?.eventId!==undefined && value.cause.eventId!==trigger.seq) return invalid();
  const rounds=rows.filter(row=>row.room===roomId && row.type==='round.started' && payload(row)?.triggerEvent===trigger.seq);
  const openings=rows.filter(row=>row.type==='shoe.opened' && payload(row)?.shoeId===context.nextShoeId);
  if(!rounds.length || !openings.length) return missing();
  if(rounds.length!==1 || openings.length!==1) return invalid();
  const round=rounds[0], planned=payload(round), opened=openings[0];
  if(round.seq<=trigger.seq || round.seq>=close.seq || round.round_id!=null && round.round_id!==start.round_id
    || opened.room!==roomId || opened.seq<=close.seq || opened.seq>=start.seq || payload(opened)?.policy!==context.policy) return invalid();
  const bets = values => Array.isArray(values) && values.length===7
    && values.every(b=>b && ['main','pp','tp'].every(k=>Number.isFinite(b[k]) && b[k]>=0)
      && (b.main>0 || b.pp===0 && b.tp===0));
  if(!bets(value.bets) || !bets(planned.bets) || !Array.isArray(planned.owners) || planned.owners.length!==7) return invalid();
  const amounts=values=>values.map(b=>[b.main,b.pp,b.tp]);
  if(JSON.stringify(amounts(value.bets))!==JSON.stringify(amounts(planned.bets))) return invalid();
  const owners=planned.owners.filter((owner,i)=>value.bets[i].main>0);
  const boxes=value.bets.filter(b=>b.main>0).length;
  const ledgerId=value=>typeof value==='string' && value.length>0 || Number.isSafeInteger(value) && value>0;
  if(boxes<1 || boxes!==context.boxes || owners.some(owner=>typeof owner!=='string' || !owner.length)
    || !Array.isArray(value.ledgerIds) || value.ledgerIds.length!==new Set(owners).size
    || value.ledgerIds.some(id=>!ledgerId(id)) || new Set(value.ledgerIds.map(String)).size!==value.ledgerIds.length) return invalid();
  return {status:'verified',required:true,proofDigest:context.proofDigest,reason:context.reason,policy:context.policy,boxes};
}
