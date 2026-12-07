// K03: shared blackjack table coordinator (O01-svar 2.1-2.11). It computes the lock plan, reads
// through the ports in ports.mjs, calls the pure K02 core (`step`) and writes the result in one
// unit of work. No SQL, files, HTTP/WS, timers, media or lipsync: time comes from the injected
// clock, randomness from the injected random port, and every time-driven transition is a tick
// run by an independent scheduler (dueTicks + tick). Behaviour reference: Kevin's
// server/shared-table.mjs @ 5aa7ed1 (`:NNN` below), changed where O01 2.x decides otherwise.
import { BlackjackCoreError, newGame, publicView, step } from '../core.mjs';
import { digest, verifyShoe } from '../shoe-proof.mjs';
import { SHOE_RESERVE_POLICY } from '../../../../../packages/shared/blackjack-shoe-rules.mjs';
import { LockSetExceeded, TableError, WalletDenied, fingerprint, ledgerKey, tickIdOf } from './ports.mjs';
import { presentationEvents } from '../../../presentation/partner-presentation.mjs';
import { assertNativeRoomSequenceBudget, isNativeRoomMaterial, nativeRoomSequenceDurationMs, nativeRoomSilentLines, nativeRoomUnmeasuredLines } from '../../../../../packages/presentation/contracts/native-room-game-budget.mjs';
import { recordDealerPlaybackCondition, consumeDealerPlaybackCondition } from '../../../shared-room/room-playback-condition.mjs';

export const TABLE_CONTRACT = 'blackjack-table/1';
export const PRESENTATION_CONTRACT = 'blackjack-presentation/1';
// K6 full table (Kevin 24 Oct, kevin-staging 7ddb7de4): his values until Jakob decides otherwise. While a viewer
// without a box waits at a full table (a registration counts for waitingMs), each player keeps at most keepBoxes
// boxes after the round. A seat holder who neither bets nor sends a command for idleSeatMs in the betting window
// gives up his boxes.
export const FULL_TABLE = Object.freeze({ keepBoxes: 3, waitingMs: 30000, idleSeatMs: 90000 });
// A renewed wait whose registration is younger than this writes no room row (its receipt is still kept), so
// frequent waits cannot churn the row. A renewal then finds the stored time at most this plus the client's
// 10 s interval old (public/shared-room-waiting.mjs), so one lost renewal still lands inside FULL_TABLE.waitingMs.
export const WAIT_WRITE_AFTER_MS = 5000;
// Jakob 6 Nov 2026: a settled round opens the next betting window by itself once the result has shown this long
// (the round.next tick). Nästa runda (`next`) still opens it at once; resetRound binds the newest config either way.
export const RESULT_HOLD_MS = 4000;
const { keepBoxes: KEEP_BOXES, waitingMs: WAITING_MS, idleSeatMs: IDLE_SEAT_MS } = FULL_TABLE;
const PAUSE_MS = 86400000;                         // :350
const emptyBets = () => Array.from({ length: 7 }, () => ({ main: 0, pp: 0, tp: 0 }));
const clientSettings = cfg => ({ configVersion: cfg.configVersion, language: cfg.language, betMs: cfg.betMs, actionMs: cfg.actionMs,
  limits: { min: cfg.limits.min, max: cfg.limits.max, sideMax: cfg.limits.sideMax }, chips: [...cfg.chips], refill: cfg.refill });
const sum = b => b.main + b.pp + b.tp;
const owned = (r, p) => r.owners.flatMap((o, i) => o === p ? [i] : []);
function claimBox(r, box, actorId) {
  const previous = r.owners[box];
  r.owners[box] = actorId; r.seatGen[box]++;
  // Older table-wide undo snapshots may contain another owner's stake in this box.
  // A new claim starts its history at zero; other owned boxes remain undoable.
  for (const prior of r.history[actorId] ?? []) prior[box] = { main: 0, pp: 0, tp: 0 };
  // A stale ready flag cannot trap a member whose last unbet choice was taken.
  if (previous && !owned(r, previous).some(i => r.bets[i].main > 0)) r.ready = r.ready.filter(p => p !== previous);
}
const sorted = ids => [...new Set(ids.filter(Boolean))].sort();
const fail = (code, message) => { throw new TableError(code, message); };
const ROOM_ID = /^[a-z0-9_-]{1,128}$/;             // Main room-<UUID> ids are 41 chars; ':' remains forbidden for tick identity.
const BET_OPS = new Set(['bet', 'undo', 'clear', 'doubleBets', 'allSeats', 'repeat']);
const OPS = new Set([...BET_OPS, 'join', 'leave', 'ready', 'act', 'insurance', 'next', 'pause', 'refill', 'wait']);
// :348 demo-break block list: stand and declining insurance stay allowed. A paused account does not wait for a box.
const PAUSE_BLOCKS = new Set(['join', 'refill', 'bet', 'undo', 'doubleBets', 'allSeats', 'repeat', 'ready', 'wait']);
const stakeReservation = (r, p) => `${r.roomId}:${r.windowId}:${p}:stake`;
const insuranceReservation = (r, p) => `${r.roomId}:${r.roundId}:${p}:insurance`;
// Ticks whose wallet refusal (reservation or consume) is recorded as `blocked` (O01 2.5).
const BLOCKABLE = new Set(['window.close', 'insurance.timeout']);

export function createTableCoordinator({ store, clock, random, absentMs = 120000, onlineMs = 15000, maxLockAttempts = 4, authorizeCommand, authorizeDealerPlayback, prepareDealerPlaybackChoice, speechDurations, onBudgetFallback }) {
  if (!store?.runLocked || typeof clock?.now !== 'function' || !random) throw new TypeError('store, clock and random are required');
  if (speechDurations !== undefined && typeof speechDurations !== 'function') throw new TypeError('Speech durations must be a function');
  if (onBudgetFallback !== undefined && typeof onBudgetFallback !== 'function') throw new TypeError('Budget fallback reporter must be a function');
  if (authorizeCommand !== undefined && typeof authorizeCommand !== 'function') throw new TypeError('Command authority must be a function');
  if (authorizeDealerPlayback !== undefined && typeof authorizeDealerPlayback !== 'function') throw new TypeError('Playback authority must be a function');
  if (prepareDealerPlaybackChoice !== undefined && typeof prepareDealerPlaybackChoice !== 'function') throw new TypeError('Playback choice must be a function');
  const now = () => clock.now();

  // ---- shared helpers -------------------------------------------------------------------
  const audit = async (tx, room, roundId, type, payload, parent = null) =>
    (await tx.audit.append({ room, roundId: roundId ?? null, at: now(), parent, type, payload })).seq;

  async function openShoe(tx, room, payload) {
    await tx.audit.openShoe({ shoeId: payload.shoeId, room, commitment: payload.commitment, openedAt: now() });
    await audit(tx, room, null, 'shoe.opened', payload);
  }
  // Kevin's audit.sync (game-audit.mjs:9-17): the closed proof is checked against the stored
  // commitment and the engine draws recorded in the global audit.
  async function closeShoe(tx, room, { shoeId, proof }, start, parent) {
    const stored = await tx.audit.shoe(shoeId);
    const full = { ...proof, commandDraws: await tx.audit.engineDraws(room, shoeId) };
    // pay() has consumed the actual reservations in this same transaction.
    // Bind the receipt to that start and to the exact closed proof bytes.
    if(start?.type!=='engine.start') throw Error('Shoe closure requires a funded start');
    const closure = { proofDigest:digest(full), reason:proof.reason, policy:SHOE_RESERVE_POLICY,
      boxes:start.payload.bets.filter(b=>b.main>0).length, nextShoeId:start.payload.shoeId,
      nextRoundId:start.roundId, triggerEvent:parent };
    const verification = stored?.commitment ? verifyShoe(full, stored.commitment, { status:'verified',...closure })
      : { status: 'incomplete', checks: [], disclaimer: 'Shoe began before audit capture; no historical proof is claimed.' };
    await tx.audit.closeShoe({ shoeId, room, proof: full, verdict: verification.status, closedAt: now() });
    await audit(tx, room, null, 'shoe.closed', { shoeId, verification, closure }, parent);
  }

  // K02 funding (core.mjs fund()): stake and insurance are funded only by the open reservation
  // per box; double/split only by free `available`. The wallet itself is never touched here.
  async function reservedFunding(tx, r, kind) {
    const reserved = {};
    const players = sorted(r.owners);
    for (const p of players) {
      const boxes = kind === 'stake' ? owned(r, p).filter(i => sum(r.bets[i]) > 0) : (r.insurance[p] ? handsOf(r, p).map(h => h.box) : []);
      if (!boxes.length) continue;
      const reservationId = kind === 'stake' ? stakeReservation(r, p) : insuranceReservation(r, p);
      const res = await tx.wallet.reservation(reservationId);
      const amounts = boxes.map(i => kind === 'stake' ? sum(r.bets[i]) : handsOf(r, p).filter(h => h.box === i).reduce((n, h) => n + h.stake / 2, 0));
      // Only a reservation that covers this player's boxes funds them; otherwise K02 refuses.
      const covered = res && res.amount === amounts.reduce((a, b) => a + b, 0);
      // A missing or non-matching stake or insurance reservation is a wallet refusal for this
      // player, decided before the core step, so window.close / insurance.timeout record `blocked`
      // (retried once the wallet or reservation generation changes) instead of a permanent
      // RESERVATION_INSUFFICIENT rejection. Never funded as zero: an accepted yes stays paid.
      if (!covered) throw new WalletDenied({ playerId: p, reservationId,
        walletGen: await tx.wallet.gen(p), reason: res ? `reservation does not cover the ${kind}` : 'no reservation' });
      boxes.forEach((b, i) => { reserved[b] = amounts[i]; });
    }
    return { reserved: { [kind]: reserved } };
  }
  const handsOf = (r, p) => (publicView(r.game).round?.hands ?? []).filter(h => r.owners[h.box] === p);

  // Runs K02 and writes its events: shoe.* first, then engine.<op> with Kevin's payload order
  // (:108) plus cause and ledger ids. `pay(out)` performs the wallet effects before the audit.
  async function engine(tx, r, cfg, command, funding, { parent, cause, pay }) {
    const before = publicView(r.game);   // sanitized projection only (K04 outbox), never raw state
    let out;
    try { out = step(r.game, command, { limits: cfg.limits }, { random, funding }); }
    catch (e) { if (e instanceof BlackjackCoreError) fail(e.code, e.message); throw e; }
    const ledgerIds = pay ? await pay(out) : null;
    r.game = out.state; r.roundId = out.state.roundId;
    r.roundPhase = out.state.paid ? 'collected' : out.view.round?.phase ?? null;
    let engineSeq = null, draws = 0;
    for (const e of out.events) {
      if (e.type === 'shoe.opened') await openShoe(tx, r.roomId, e.payload);
      else if (e.type === 'shoe.closed') await closeShoe(tx, r.roomId, e.payload, out.events.find(row=>row.type==='engine.start'), parent);
      else {
        const { shoeId, version, draws: d, phase, ...params } = e.payload;
        draws += d.length;
        engineSeq = await audit(tx, r.roomId, e.roundId, e.type,
          { ...params, cause, shoeId, version, draws: d, phase, ...(ledgerIds?.length ? { ledgerIds } : {}) }, parent);
      }
    }
    return { out, engineSeq, draws, before };
  }

  // K04: the public facts a presentation receiver needs, written with the outbox row in the same
  // transaction: sanitized publicView before/after the committed step (no hole card, shoe order,
  // proof or private audit draws) and explicit public fields. Timing and deadlines stay server rules.
  const publicPresentation = (kind, r, { op = null, action = null, before = null } = {}) => ({
    contract: PRESENTATION_CONTRACT, kind, op, action, windowId: r.windowId, configVersion: r.configVersion,
    before, after: kind === 'window' ? null : publicView(r.game) });

  // Match the outbox reader's raw instruction generator before any durable
  // state/outbox commit. A failure rolls back engine, wallet and audit too.
  function assertNativePresentation(cfg, presentation, draws) {
    if (!isNativeRoomMaterial(cfg.material)) return;
    if (cfg.leadMs !== cfg.material.leadMs || cfg.cardMs !== cfg.material.cardMs || cfg.language !== cfg.material.language)
      throw Object.assign(new Error('native_room_sequence_unsupported'), { code: 'native_room_sequence_unsupported', statusCode: 422 });
    const steps = presentation.kind === 'window' ? presentationEvents(null, null, 'collect')
      : presentationEvents(presentation.before, presentation.after, presentation.op, { action: presentation.action });
    assertNativeRoomSequenceBudget({ material: cfg.material, steps, draws, presentationContract: presentation.contract, kind: presentation.kind });
    return steps;
  }

  // A native plan that speaks is timed by its lines' measured lengths (nativeRoomSequenceDurationMs). The port answers
  // from the config's frozen package as already read outside this transaction, never with SQL here; the service
  // reads it before each command and tick that can present. A line it does not know gets the bounded allowance.
  async function speechLengths(r, cfg, steps) {
    if (!speechDurations || !steps?.some(event => event.type === 'speak')) return null;
    try { return (await speechDurations({ roomId: r.roomId, configVersion: r.configVersion, config: cfg })) ?? null; } catch { return null; }
  }

  // Presentation plan (:201-217) without media: a server rule from the frozen config gives the
  // timing, the plan is stored in room state and written to the outbox in this transaction with
  // a stored version. Delivery happens only after COMMIT (deliverOutbox).
  async function present(tx, r, cfg, { out, engineSeq, draws, before }, action = null) {
    const presentation = publicPresentation('plan', r, { op: out.events.at(-1).type.slice('engine.'.length), action, before });
    const steps = assertNativePresentation(cfg, presentation, draws);
    const speechMs = await speechLengths(r, cfg, steps);
    let durationMs = steps ? nativeRoomSequenceDurationMs(cfg.material, steps, undefined, { speechMs }) : null;
    if (cfg.material?.film?.schemaVersion === 3 && steps?.some(event => event.type === 'deal' && event.to === 'box')
      && r.presentationPlayback?.pending && prepareDealerPlaybackChoice) {
      const proposal = await prepareDealerPlaybackChoice(tx, { roomId: r.roomId, configVersion: r.configVersion,
        config: structuredClone(cfg), presentationPlayback: structuredClone(r.presentationPlayback), events: structuredClone(steps) });
      if (proposal?.choices?.length === 1) {
        let chosenDuration = null;
        try { chosenDuration = nativeRoomSequenceDurationMs(cfg.material, steps, proposal.choices, { speechMs }); } catch { /* optional invalid variant */ }
        if (Number.isSafeInteger(chosenDuration) && chosenDuration >= 0
          && consumeDealerPlaybackCondition(r, proposal.evidence, { now: now() })) {
          presentation.filmedChoices = structuredClone(proposal.choices);
          durationMs = chosenDuration;
        }
      }
    }
    // One decision with the budget: a plan that gave a silent gesture no time tells the client to skip it.
    const silentLines = durationMs === null ? [] : nativeRoomSilentLines(steps, speechMs);
    if (silentLines.length) presentation.silentLines = silentLines;
    const budgetMs = durationMs ?? cfg.leadMs + draws * cfg.cardMs;
    // Turn budget (Jakob 6 Nov 2026): a native plan off its measured lengths is reported with a closed code. The
    // report is an observation only; it never changes the plan, and a failing reporter cannot fail the step.
    const unmeasured = steps ? nativeRoomUnmeasuredLines(steps, speechMs) : [];
    if (onBudgetFallback && steps && (durationMs === null || unmeasured.length)) {
      try { onBudgetFallback(Object.freeze({ code: durationMs === null ? 'frozen_reserve' : 'unmeasured_lines', roomId: r.roomId,
        configVersion: r.configVersion, lines: Object.freeze(unmeasured), budgetMs })); } catch { /* Reporting never fails a plan. */ }
    }
    const startAt = now(), endAt = startAt + budgetMs;
    const plan = { id: random.uuid(), startAt, endAt, turnAt: endAt };
    r.plan = plan;
    r.actionDeadline = ['decisions', 'insurance'].includes(r.roundPhase) ? endAt + cfg.actionMs : null;
    const ver = ++r.presentationVer;
    const seq = await audit(tx, r.roomId, r.roundId, 'presentation.plan',
      { planId: plan.id, language: cfg.language, startAt, endAt, status: 'scheduled; not a playback acknowledgement' }, engineSeq);
    await tx.outbox.put({ roomId: r.roomId, auditSeq: seq, talkId: plan.id, ver,
      payload: { roundId: r.roundId, planId: plan.id, language: cfg.language, startAt, endAt, events: out.publicEvents,
        presentation } });
  }

  // K04: a committed step without a presentation plan (collect, a newly opened betting window). It
  // never touches r.plan or any deadline; talkId is derived from the stored round/window identity.
  async function presentState(tx, r, cfg, kind, auditSeq, extra = {}) {
    const presentation = publicPresentation(kind, r, extra);
    if (kind === 'window') assertNativePresentation(cfg, presentation, 0);
    const ver = ++r.presentationVer, at = now();
    await tx.outbox.put({ roomId: r.roomId, auditSeq, talkId: `${kind === 'window' ? r.windowId : r.roundId}:${kind}`, ver,
      payload: { roundId: kind === 'window' ? null : r.roundId, planId: null, language: cfg.language, startAt: at, endAt: at, events: [],
        presentation } });
  }

  async function createRoom(tx, roomId) {
    const configVersion = await tx.config.latest(roomId);
    await tx.config.frozen(roomId, configVersion);
    const created = newGame({ random });
    const r = { contract: TABLE_CONTRACT, roomId, version: 0, configVersion, windowId: random.uuid(), phase: 'bets',
      owners: Array(7).fill(null), seatGen: Array(7).fill(0), bets: emptyBets(), ready: [], history: {}, deadline: null,
      roundId: null, roundPhase: null, insurance: {}, actionDeadline: null, plan: null, leaving: [], boxesAfterRound: {}, unplayed: {},
      lastBets: {}, lastSettlement: {}, settledAt: null, presentationVer: 0, waiting: {}, lastAct: {}, game: created.state };
    r.windowAt = { windowId: r.windowId, at: now() };
    for (const e of created.events) await openShoe(tx, roomId, e.payload);
    return r;
  }

  // Releasing a player's last seat ends the membership (memberGen); the caller holds P(pid).
  async function endMembership(tx, r, pid) {
    const m = await tx.members.get(r.roomId, pid);
    if (m?.active) await tx.members.put(r.roomId, { ...m, active: false, memberGen: m.memberGen + 1 });
  }

  // K6: the viewers whose wait for a box (command `wait`) still counts at `at`: registered within
  // WAITING_MS and still without a box. A room stored before `waiting` has none.
  const waitingAt = (r, at) => sorted(Object.keys(r.waiting ?? {}).filter(p => at - r.waiting[p] < WAITING_MS && !r.owners.includes(p)));
  // The boxes of p's hands in the round just settled, in the order the dealer played them. round.mjs
  // deals and plays from the rightmost box (deal: reverse, advance: findLastIndex), so the last hand
  // of the settlement's left-to-right list was played first.
  const playOrder = (r, p) => {
    const receipt = r.lastSettlement?.[p];
    return receipt?.roundId === r.roundId ? [...new Set(receipt.hands.map(h => h.box).reverse())] : [];
  };
  // The boxes a player keeps into the next window. A box choice made during the round
  // (boxesAfterRound, join) replaces the set; otherwise it is the boxes held minus those not bet
  // on in the round (unplayed, startRound). A room stored before `unplayed` keeps every box.
  // K6: while a viewer waits, at most KEEP_BOXES of them: the boxes played first, then a box taken
  // during the round (lowest first). The limit leaves at least one box, so it never ends a membership.
  const keptAfterRound = (r, p, waiting = waitingAt(r, now()).length > 0) => {
    const kept = (r.boxesAfterRound[p] ?? owned(r, p).filter(i => !(r.unplayed?.[p] ?? []).includes(i))).filter(i => r.owners[i] === p);
    if (!waiting || kept.length <= KEEP_BOXES) return kept;
    const order = playOrder(r, p), rank = i => order.includes(i) ? order.indexOf(i) : order.length + i;
    return kept.sort((a, b) => rank(a) - rank(b)).slice(0, KEEP_BOXES).sort((a, b) => a - b);
  };
  // The lock plan of `next`: the players resetRound will take the last box from (same predicate
  // as its release loop). Only an owner can lose a box: settle and releaseSeats reset only once no
  // owner is left, where this is empty. The round.next tick locks these players as `next` does (tickPlayers).
  // The K6 limit is part of the predicate but always keeps a box, so a registration that lapses
  // between this plan and the reset cannot change the set (no LockSetExceeded).
  const endingAtReset = r => sorted(r.owners).filter(p => !keptAfterRound(r, p).length);

  // :248-252; a new window binds the newest published configVersion (O01 2.7). The boxes not
  // kept (keptAfterRound) are released, each player's release audited with its cause; one left
  // without a box leaves like releaseSeats. Should this ever differ from endingAtReset, the
  // membership write falls outside the lock plan and the unit rolls back (LockSetExceeded).
  // K6: the reset uses the waiting registrations and clears them; a viewer still without a box
  // registers again (the client renews it while the table is full). The first join of an untouched
  // window (apply) passes the head it has read as configVersion, so the reset does not read it again.
  async function resetRound(tx, r, parent = null, configVersion = null) {
    const t = now(), waiting = waitingAt(r, t);
    for (const p of sorted(r.owners)) {
      const played = keptAfterRound(r, p, false), keep = keptAfterRound(r, p, waiting.length > 0);
      const boxes = owned(r, p).filter(i => !played.includes(i)), full = played.filter(i => !keep.includes(i));
      if (!boxes.length && !full.length) continue;
      for (const i of [...boxes, ...full]) { r.owners[i] = null; r.seatGen[i]++; }
      const memberEnded = !owned(r, p).length;
      if (memberEnded) await endMembership(tx, r, p);
      if (boxes.length) await audit(tx, r.roomId, r.roundId, 'seat.release',
        { playerId: p, boxes, reason: Object.hasOwn(r.boxesAfterRound, p) ? 'boxes changed' : 'unplayed', memberEnded }, parent);
      if (full.length) await audit(tx, r.roomId, r.roundId, 'seat.release', { playerId: p, boxes: full, reason: 'table full', waiting, memberEnded }, parent);
    }
    // K6: the new window is stamped with its own id (the seat.idle clock); commands of the window before it no longer count.
    const windowId = random.uuid();
    Object.assign(r, { boxesAfterRound: {}, unplayed: {}, phase: 'bets', roundPhase: null, plan: null, bets: emptyBets(), ready: [], history: {},
      deadline: null, insurance: {}, leaving: [], actionDeadline: null, settledAt: null, waiting: {}, lastAct: {}, windowAt: { windowId, at: t },
      windowId, configVersion: configVersion ?? await tx.config.latest(r.roomId) });
    const cfg = await tx.config.frozen(r.roomId, r.configVersion);
    // K04: placebets follows the betting window actually opened here, not collect or a poll.
    const seq = await audit(tx, r.roomId, null, 'presentation.window', { windowId: r.windowId, configVersion: r.configVersion });
    await presentState(tx, r, cfg, 'window', seq);
  }

  // A pending exit (leave or seat.absent) is carried out here, before the reset clears `leaving`; the leavers are
  // in the lock plan (next and the round.next tick). Its seat.release tick is then superseded.
  async function openNextWindow(tx, r, parent) {
    for (const p of [...r.leaving]) await releaseSeats(tx, r, p);
    if (r.phase === 'settled') await resetRound(tx, r, parent);
  }

  // :253-259 plus O01 2.5: the actor's open stake reservation in this room is released, a
  // bound insurance reservation is not. Releasing the last seat ends the membership (memberGen).
  async function releaseSeats(tx, r, pid) {
    for (const i of owned(r, pid)) { r.owners[i] = null; r.seatGen[i]++; r.bets[i] = { main: 0, pp: 0, tp: 0 }; }
    r.ready = r.ready.filter(x => x !== pid); delete r.history[pid];
    r.leaving = r.leaving.filter(x => x !== pid); delete r.boxesAfterRound[pid]; delete r.unplayed?.[pid]; delete r.lastAct?.[pid];
    if (r.phase === 'bets') await tx.wallet.release(pid, { reservationId: stakeReservation(r, pid) });
    await endMembership(tx, r, pid);
    if (r.phase === 'settled' && !r.owners.some(Boolean)) await resetRound(tx, r);
    if (r.phase === 'bets' && !r.bets.some(b => b.main)) r.deadline = null;
  }

  // Round start (:221-232), from the last `ready` or the window.close tick. Funding comes from
  // the open stake reservations; consume runs per player and a domain refusal throws WalletDenied.
  async function startRound(tx, r, cfg, { parent, origin, cause }) {
    if (r.phase !== 'bets' || !r.bets.some(b => b.main)) fail('NO_BETS', 'Place your bets please');
    const bettors = sorted(r.owners.filter((p, i) => p && sum(r.bets[i]) > 0));
    const funding = await reservedFunding(tx, r, 'stake');
    const startedSeq = await audit(tx, r.roomId, null, 'round.started',
      { owners: [...r.owners], bets: structuredClone(r.bets), configVersion: r.configVersion, triggerEvent: parent });
    const ledger = {};
    const result = await engine(tx, r, cfg, { op: 'start', bets: r.bets }, funding, { parent, cause, pay: async () => {
      for (const p of bettors) {
        const c = await tx.wallet.consume(p, { reservationId: stakeReservation(r, p), key: ledgerKey({ ...origin, roomId: r.roomId, playerId: p, effect: 'consume:stake' }) });
        ledger[p] = c.ledgerId;
      }
      return bettors.map(p => ledger[p]);
    } });
    for (const p of bettors) r.lastBets[p] = Object.fromEntries(owned(r, p).filter(i => r.bets[i].main).map(i => [i, { ...r.bets[i] }]));
    // Kevin 24 Oct ('Table is full'): the boxes not bet on in this round are released when it
    // ends (resetRound), unless their holder chooses boxes during it (join). Nothing leaves a live hand.
    r.unplayed = {};
    for (const p of sorted(r.owners)) {
      const idle = owned(r, p).filter(i => !r.bets[i].main);
      if (idle.length) r.unplayed[p] = idle;
    }
    Object.assign(r, { phase: 'round', deadline: null, insurance: {}, history: {}, ready: [], settledAt: null });
    await present(tx, r, cfg, result);
    return { roundId: r.roundId, ledger, startedSeq };
  }

  // :233-241; the last decision or insurance.timeout consumes every bound insurance reservation.
  async function resolveInsurance(tx, r, cfg, { parent, origin, cause }) {
    const takers = sorted(Object.entries(r.insurance).filter(([, v]) => v).map(([p]) => p));
    const takeBoxes = [...new Set(takers.flatMap(p => handsOf(r, p).map(h => h.box)))];
    const funding = await reservedFunding(tx, r, 'insurance');
    const ledger = {};
    const result = await engine(tx, r, cfg, { op: 'insurance', roundId: r.roundId, takeBoxes }, funding, { parent, cause, pay: async () => {
      for (const p of takers) ledger[p] = (await tx.wallet.consume(p, { reservationId: insuranceReservation(r, p),
        key: ledgerKey({ ...origin, roomId: r.roomId, playerId: p, effect: 'consume:insurance' }) })).ledgerId;
      return takers.map(p => ledger[p]);
    } });
    await present(tx, r, cfg, result);
    return { ledger };
  }

  // :272-284 as the round.settle tick: wallet -> ledger id -> settlement -> audit (O01 2.5).
  async function settle(tx, r, cfg, { parent, origin, cause }) {
    const at = now(), receipts = [];
    const handsBefore = publicView(r.game).round.hands;
    const collected = await engine(tx, r, cfg, { op: 'collect', roundId: r.roundId }, null, { parent, cause, pay: async out => {
      const ids = [];
      for (const p of sorted(r.owners)) {
        const hands = handsBefore.filter(h => r.owners[h.box] === p);
        if (!hands.length) continue;
        const returned = out.effects.filter(e => e.kind === 'payout' && r.owners[e.box] === p).reduce((n, e) => n + e.amount, 0);
        const staked = hands.reduce((n, h) => n + h.stake + h.pp + h.tp + (h.insured || 0), 0);
        const ledgerId = returned > 0 ? (await tx.wallet.credit(p, { amount: returned, kind: 'payout',
          key: ledgerKey({ ...origin, roomId: r.roomId, playerId: p, effect: 'payout' }) })).ledgerId : null;
        // Keep the round's ledger currency in the reconnect receipt as well as history.
        const currency = typeof tx.wallet.currency === 'function' ? await tx.wallet.currency(p) : undefined;
        const receipt = { roundId: r.roundId, settledAt: at, returned, staked, net: returned - staked, hands, ...(currency ? { currency } : {}) };
        r.lastSettlement[p] = receipt;
        await audit(tx, r.roomId, r.roundId, 'wallet.settlement', { playerId: p, ...receipt, ledgerId }, parent);
        receipts.push({ playerId: p, returned, staked, ledgerId });
        if (ledgerId) ids.push(ledgerId);
      }
      return ids;
    } });
    Object.assign(r, { phase: 'settled', actionDeadline: null, settledAt: at });
    await presentState(tx, r, cfg, 'collect', collected.engineSeq, { op: 'collect', before: collected.before });
    if (!r.owners.some(Boolean)) await resetRound(tx, r);
    return { receipts };
  }

  // ---- commands -------------------------------------------------------------------------
  async function lockPlanFor(actorId, input) {
    const r = await store.read.room(input.roomId);
    const players = [actorId];
    if (r && input.op === 'ready') players.push(...r.owners.filter((p, i) => p && sum(r.bets[i]) > 0));
    if (r && input.op === 'insurance') players.push(...r.owners);
    // next carries out pending exits and the box releases that end a membership (endingAtReset)
    if (r && input.op === 'next') players.push(...r.leaving, ...endingAtReset(r));
    const rooms = input.op === 'pause' ? [input.roomId, ...await store.read.memberRooms(actorId)] : [input.roomId];
    return { global: false, rooms: sorted(rooms), players: sorted(players) };
  }

  async function withLocks(planFn, work) {
    let lastError;
    for (let attempt = 1; attempt <= maxLockAttempts; attempt++) {
      const plan = await planFn(attempt);
      try { return await store.runLocked(plan, tx => work(tx, plan, attempt)); }
      catch (e) { if (!(e instanceof LockSetExceeded)) throw e; lastError = e; }
    }
    throw lastError;
  }

  async function command(ctx, input) {
    const actorId = ctx?.actorId;
    if (typeof actorId !== 'string' || !actorId || actorId === 'system') fail('ACTOR_REQUIRED', 'An authenticated player is required');
    if (!input || typeof input.roomId !== 'string' || !ROOM_ID.test(input.roomId)) fail('INVALID_ROOM', 'Invalid table link');
    if (typeof input.commandId !== 'string' || !input.commandId || input.commandId.length > 100) fail('REQUEST_ID_REQUIRED', 'Request ID required');
    if (!OPS.has(input.op)) fail('UNKNOWN_COMMAND', 'Unknown table command');
    const key = { roomId: input.roomId, actorId, commandId: input.commandId };
    const print = fingerprint({ actorId, input });
    const outcome = await withLocks(() => lockPlanFor(actorId, input), async (tx, plan) => {
      // Optional internal admission port; the existing runtime does not wire it.
      // It runs inside this exact unit after its declared locks, even on replay
      // and each lock-plan retry. Only an explicit true permits receipt access.
      // A future public adapter must bind S/session/publication authority to this
      // same transaction; calling a separate auth/repository pool here is unsafe.
      if (authorizeCommand && await authorizeCommand(tx, Object.freeze({
        actorId, roomId: input.roomId, commandId: input.commandId, authority: ctx.authority,
        lockedPlayers: Object.freeze([...plan.players]),
      })) !== true) fail('AUTHORITY_REJECTED', 'Command authority rejected');
      const prior = await tx.receipts.get(key);
      if (prior) {
        if (prior.fingerprint !== print) fail('REQUEST_REUSED', 'Request ID reused with different input');
        return { replay: true, result: prior.result };
      }
      const result = await apply(tx, plan, { actorId, name: ctx.name ?? null }, input);
      await tx.receipts.put(key, { fingerprint: print, result });
      return { replay: false, result };
    });
    // `seen` is a separate presence write after COMMIT; a replay writes nothing (O01 2.2).
    if (!outcome.replay) await store.presence.touch(input.roomId, actorId, now());
    return { result: outcome.result, replay: outcome.replay, snapshot: await snapshot(input.roomId, actorId, { client: ctx.clientSnapshot === true }) };
  }

  // Internal server callback, never a player command. Store the acknowledged
  // condition without creating a room, advancing a game or publishing a plan.
  async function acknowledgeDealerPlayback(ctx, evidence) {
    const { actorId, roomId } = ctx ?? {};
    if (typeof actorId !== 'string' || !actorId || actorId === 'system') fail('ACTOR_REQUIRED', 'An authenticated player is required');
    if (typeof roomId !== 'string' || !ROOM_ID.test(roomId)) fail('INVALID_ROOM', 'Invalid table link');
    if (!authorizeDealerPlayback) fail('AUTHORITY_REJECTED', 'Playback authority is required');
    return withLocks(async () => {
      const room = await store.read.room(roomId);
      return { global: false, rooms: [roomId], players: sorted([actorId, ...(room?.owners ?? [])]) };
    }, async (tx, plan) => {
      const room = await tx.rooms.read(roomId);
      const authority = await authorizeDealerPlayback(tx, Object.freeze({
        actorId, roomId, authority: ctx.authority, configVersion: room?.configVersion ?? null,
        lockedPlayers: Object.freeze([...plan.players]),
      }));
      if (!authority) return { accepted: false, reason: 'stale' };
      if (!room) return { accepted: false, reason: 'unavailable' };
      const result = recordDealerPlaybackCondition(room, evidence, { ...authority, now: now() });
      if (result.accepted) await tx.rooms.write(roomId, room);
      return result;
    });
  }

  async function apply(tx, plan, { actorId, name }, input) {
    const t = now(), { op, roomId } = input;
    const origin = { namespace: 'command', actorId, identity: input.commandId };
    const pausedUntil = await tx.pause.get(actorId);
    if (pausedUntil > t && (PAUSE_BLOCKS.has(op) || (op === 'act' && input.action !== 'stand') || (op === 'insurance' && input.take)))
      fail('PAUSED', 'Your demo break is active for 24 hours');
    if (op === 'pause') return pause(tx, plan, actorId, input, t);
    let r = await tx.rooms.read(roomId), created = false;
    if (!r) { if (op !== 'join') fail('NO_ROOM', 'This table has not opened yet'); r = await createRoom(tx, roomId); created = true; }
    if (op === 'wait') return waitForBox(tx, r, actorId, input.commandId, t);
    // An untouched betting window (no box taken, no stake) has no player to protect. Without a bet it has
    // no deadline and no tick, so after a republish it would keep the old configVersion until someone plays.
    // The first join rebinds it as a new window on the newest published version (resetRound). The head is
    // read here, in this join only, never in the scheduler. A window someone holds keeps its version.
    if (op === 'join' && !created && r.phase === 'bets' && !r.owners.some(Boolean) && !r.bets.some(b => sum(b) > 0)) {
      const latest = await tx.config.latest(roomId);
      if (latest !== r.configVersion) await resetRound(tx, r, null, latest);
    }
    // The round.next tick opened this round's next window first: a click on its way changes nothing and writes nothing.
    if (op === 'next' && r.phase === 'bets' && r.roundId && input.roundId === r.roundId) return { op, version: r.version };
    const cfg = await tx.config.frozen(roomId, r.configVersion);
    const me = await tx.members.get(roomId, actorId);
    const parent = await audit(tx, roomId, r.phase === 'bets' ? null : r.roundId, `player.${op}`,
      { playerId: actorId, commandId: input.commandId, action: input.action ?? null, seat: input.seat ?? null,
        field: input.field ?? null, chip: input.chip ?? null, take: input.take ?? null });
    const cause = { eventId: parent, source: 'player request' };
    let result = { op };
    const own = owned(r, actorId);
    if (op === 'join') {
      if (me?.active && r.leaving.includes(actorId)) fail('LEAVING', 'Your current hand is finishing before you leave');
      // Always compared with the stored generation (0 before the first join), also when inactive.
      if (input.memberGen !== (me?.memberGen ?? 0)) fail('STALE_COMMAND', 'Your seat changed. Reload the table');
      const seats = input.seats;
      if (!Array.isArray(seats) || !seats.length || seats.length > 7 || new Set(seats).size !== seats.length || seats.some(i => !Number.isInteger(i) || i < 0 || i > 6)) fail('INVALID_SEATS', 'Choose one or more boxes');
      for (const i of seats) {
        if (r.owners[i] === actorId) continue;
        // A selected but completely unbet box is not an exclusive player seat.
        // Its previous member stays at the table; only the box pointer changes.
        if (r.owners[i] && (r.phase !== 'bets' || sum(r.bets[i]) > 0)) fail('SEAT_TAKEN', 'That box was just taken. Choose another');
        if (input.seatGens?.[i] !== r.seatGen[i]) fail('STALE_COMMAND', 'That box was just taken. Choose another');
      }
      const inPlay = new Set(r.phase === 'round' ? (publicView(r.game).round?.hands ?? []).map(h => h.box) : []), later = [];
      for (const i of own) if (!seats.includes(i)) {
        if (inPlay.has(i)) { later.push(i); continue; }
        if (sum(r.bets[i])) fail('CLEAR_FIRST', 'Clear your bets before changing boxes');
        r.owners[i] = null; r.seatGen[i]++;
      }
      // A join that changes the box set is a choice made during the round: every box it lists stays
      // (also when it drops an in-play box). Re-sending the same boxes, e.g. a rename, is no choice.
      // A box given up is no longer unplayed either, so claiming it again later keeps it.
      const resent = seats.length === own.length && seats.every(i => own.includes(i));
      if (r.unplayed?.[actorId]) r.unplayed[actorId] = r.unplayed[actorId].filter(i => r.owners[i] === actorId && (resent || !seats.includes(i)));
      if (later.length) r.boxesAfterRound[actorId] = [...seats].sort(); else delete r.boxesAfterRound[actorId];
      for (const i of seats) if (r.owners[i] !== actorId) claimBox(r, i, actorId);
      const memberGen = me?.active ? me.memberGen : (me?.memberGen ?? 0) + 1;
      await tx.members.put(roomId, { actorId, name: name ?? me?.name ?? null, memberGen, active: true, joinedAt: me?.active ? me.joinedAt : t });
      result = { op, memberGen, seats: owned(r, actorId), seatGen: [...r.seatGen] };
    } else {
      // A finished round never waits for one particular player (preview 28 Oct 2026: a present owner who never
      // pressed Nästa runda held a settled room for an hour, and a player without a box got NOT_SEATED). Anyone
      // at the table may open the next window; `next` keeps its own checks, lock plan and reset below.
      if (op !== 'next' && (!me?.active || !own.length && !['bet', 'leave', 'refill'].includes(op))) fail('NOT_SEATED', 'Choose your boxes and enter your name first');
      if (r.leaving.includes(actorId) && op !== 'leave') fail('LEAVING', 'Your current hand is finishing before you leave');
      if (op === 'leave') {
        if (input.memberGen !== me.memberGen) fail('STALE_COMMAND', 'Your seat changed. Reload the table');
        if (r.phase === 'round' && own.length) { if (!r.leaving.includes(actorId)) r.leaving.push(actorId); }
        else await releaseSeats(tx, r, actorId);
      } else if (op === 'refill') {
        try {
          result.ledgerId = (await tx.wallet.credit(actorId, { amount: cfg.refill, kind: 'refill',
            key: ledgerKey({ ...origin, roomId, playerId: actorId, effect: 'refill' }) })).ledgerId;
        } catch (e) { if (e instanceof WalletDenied) fail('REFILL_REFUSED', 'Demo refill is not available for this account'); throw e; }
      } else if (BET_OPS.has(op)) {
        if (r.phase !== 'bets') fail('BETTING_CLOSED', 'Betting is closed');
        if (input.windowId !== r.windowId) fail('STALE_COMMAND', 'This betting window has closed');
        // After the deadline the window.close tick owns the start; only clearing stays open (O01 2.5 retry).
        if (r.deadline && t >= r.deadline && op !== 'clear') fail('BETTING_CLOSED', 'Betting is closed');
        // Until the round starts, clear also withdraws `ready` and releases the own stake
        // reservation (e.g. after a refused consume); every other bet change waits on READY.
        if (r.ready.includes(actorId) && op !== 'clear') fail('READY', 'You are ready for this round');
        if (op === 'clear') r.ready = r.ready.filter(x => x !== actorId);
        const prior = structuredClone(r.bets), next = structuredClone(r.bets), mine = [...own];
        if (op === 'bet') {
          // The room lock makes the first main bet exclusive. Membership remains;
          // a denied wallet write rolls ownership and stale-ready cleanup back.
          if (!mine.includes(input.seat) && input.field === 'main' && Number.isInteger(input.seat) && input.seat >= 0 && input.seat < 7 && sum(r.bets[input.seat]) === 0) {
            claimBox(r, input.seat, actorId); mine.push(input.seat);
          }
          if (!mine.includes(input.seat) || !['main', 'pp', 'tp'].includes(input.field)) fail('NOT_YOUR_BOX', 'Choose one of your boxes');
          if (!cfg.chips.includes(input.chip)) fail('INVALID_CHIP', 'Choose a chip from this table');
          if (input.field !== 'main' && !next[input.seat].main) fail('NO_BETS', 'Place your bets please');
          next[input.seat][input.field] += input.chip;
        } else if (op === 'repeat') {
          const last = Object.entries(r.lastBets[actorId] ?? {}).filter(([i]) => mine.includes(Number(i)));
          if (!last.length) fail('NO_REPEAT', 'No previous bet to repeat');
          for (const [i, b] of last) next[i] = { ...b };
        } else if (op === 'undo') {
          const old = r.history[actorId]?.pop(); if (old) for (const i of mine) next[i] = old[i];
        } else for (const i of mine) for (const f of ['main', 'pp', 'tp']) {
          if (op === 'clear') next[i][f] = 0;
          if (op === 'doubleBets') next[i][f] *= 2;
          if (op === 'allSeats' && f === 'main') { if (!cfg.chips.includes(input.chip)) fail('INVALID_CHIP', 'Choose a chip from this table'); next[i].main += input.chip; }
        }
        const L = cfg.limits;
        for (const b of next) if (b.main > L.max || b.pp > L.sideMax || b.tp > L.sideMax || (b.main > 0 && b.main < L.min)) fail('LIMITS', 'Outside the table limits');
        const total = mine.reduce((n, i) => n + sum(next[i]), 0);
        try { await tx.wallet.reserve(actorId, { reservationId: stakeReservation(r, actorId), roomId, kind: 'stake', amount: total }); }
        catch (e) { if (e instanceof WalletDenied) fail('INSUFFICIENT_BALANCE', 'Insufficient demo balance'); throw e; }
        if (op !== 'undo') { (r.history[actorId] ??= []).push(prior); r.history[actorId] = r.history[actorId].slice(-100); }
        r.bets = next;
        if (!r.deadline && next.some(b => b.main)) r.deadline = t + cfg.betMs;
        if (!next.some(b => b.main)) r.deadline = null;
        result.reserved = total;
      } else if (op === 'ready') {
        if (r.phase !== 'bets' || !own.some(i => r.bets[i].main)) fail('NO_BETS', 'Place your bets please');
        if (input.windowId !== r.windowId) fail('STALE_COMMAND', 'This betting window has closed');
        if (r.deadline && t >= r.deadline) fail('BETTING_CLOSED', 'Betting is closed');
        if (!r.ready.includes(actorId)) r.ready.push(actorId);
        const seated = [];
        // Merely viewing or selecting an empty box does not hold the betting window.
        for (const p of sorted(r.owners.filter((owner, i) => owner && r.bets[i].main > 0)))
          if (t - ((await tx.presence.get(roomId, p)) ?? -Infinity) < onlineMs || p === actorId) seated.push(p);
        result.started = false;
        if (seated.every(p => r.ready.includes(p))) {
          // A refused consume leaves `ready` accepted and the start to the window.close tick (O01 2.5).
          const sp = await tx.savepoint();
          try { result = { ...result, started: true, ...(await startRound(tx, r, cfg, { parent, origin, cause })) }; }
          catch (e) { if (!(e instanceof WalletDenied)) throw e; await tx.rollbackTo(sp); result.waitingOn = e.playerId; }
        }
      } else if (op === 'act') {
        if (r.phase !== 'round' || r.roundPhase !== 'decisions' || t < r.plan.turnAt) fail('NOT_YOUR_TURN', 'Wait for your turn');
        if (input.roundId !== r.roundId) fail('STALE_COMMAND', 'Command belongs to another round');
        if (t >= r.actionDeadline) fail('DEADLINE_PASSED', 'Time is up for this decision');
        const v = publicView(r.game).round, hand = v.hands[v.active];
        if (r.owners[hand.box] !== actorId) fail('NOT_YOUR_TURN', 'It is another player’s turn');
        const funding = { available: await tx.wallet.available(actorId) };
        const res = await engine(tx, r, cfg, { op: 'act', action: input.action, roundId: input.roundId, turnSeq: input.turnSeq, box: input.box, handIndex: input.handIndex },
          funding, { parent, cause, pay: async out => {
            const ids = [];
            for (const e of out.effects.filter(x => x.direction === 'debit')) {
              try { ids.push((await tx.wallet.debit(actorId, { amount: e.amount, kind: e.kind, key: ledgerKey({ ...origin, roomId, playerId: actorId, effect: `debit:${e.kind}` }) })).ledgerId); }
              catch (err) { if (err instanceof WalletDenied) fail('INSUFFICIENT_BALANCE', 'Insufficient demo balance'); throw err; }
            }
            return ids;
          } });
        await present(tx, r, cfg, res, input.action);
        const debits = res.out.effects.filter(e => e.direction === 'debit');
        if (debits.length) result.debits = debits.map(e => ({ kind: e.kind, amount: e.amount }));
      } else if (op === 'insurance') {
        if (r.phase !== 'round' || r.roundPhase !== 'insurance' || t < r.plan.turnAt || typeof input.take !== 'boolean'
          || Object.hasOwn(r.insurance, actorId) || !handsOf(r, actorId).length) fail('INSURANCE_UNAVAILABLE', 'Insurance is not available');
        if (input.roundId !== r.roundId || input.phase !== 'insurance') fail('STALE_COMMAND', 'Command belongs to another round');
        if (t >= r.actionDeadline) fail('DEADLINE_PASSED', 'Time is up for this decision');
        if (input.take) {
          const cost = handsOf(r, actorId).reduce((n, h) => n + h.stake / 2, 0);
          try { await tx.wallet.reserve(actorId, { reservationId: insuranceReservation(r, actorId), roomId, kind: 'insurance', amount: cost }); }
          catch (e) { if (e instanceof WalletDenied) fail('INSUFFICIENT_BALANCE', 'Insufficient demo balance'); throw e; }
        }
        r.insurance[actorId] = input.take;
        const pending = sorted(r.owners.filter((p, i) => p && handsOf(r, p).length));
        // A wallet refusal while resolving rejects this last choice atomically (no receipt); the
        // choices committed earlier stay, and the insurance.timeout tick records `blocked`.
        if (pending.every(p => Object.hasOwn(r.insurance, p))) {
          try { result.resolved = await resolveInsurance(tx, r, cfg, { parent, origin, cause }); }
          catch (e) { if (e instanceof WalletDenied) fail('INSURANCE_NOT_FUNDED', 'Insurance cannot be settled yet. Try again'); throw e; }
        }
      } else if (op === 'next') {
        if (r.phase !== 'settled' || t < r.plan.endAt) fail('ROUND_IN_PROGRESS', 'The round is still in progress');
        if (input.roundId !== r.roundId) fail('STALE_COMMAND', 'Command belongs to another round');
        await openNextWindow(tx, r, parent);
      }
    }
    // K6: any accepted command of a seat holder restarts his IDLE_SEAT_MS (the seat.idle tick), bound to this window.
    if (owned(r, actorId).length) (r.lastAct ??= {})[actorId] = { windowId: r.windowId, at: t };
    r.version++;
    await tx.rooms.write(roomId, r);
    return { ...result, version: r.version };
  }

  // K6: a viewer without a box at a full table waits for one (resetRound). Sending it again only
  // renews its time, so the command is idempotent. A registration changes nothing a snapshot shows,
  // so the room version stays and no viewer gets a new frame; a new wait is audited, a renewal is
  // not. A renewal of a registration younger than WAIT_WRITE_AFTER_MS writes nothing. A seated
  // actor or a table with a free box registers nothing.
  async function waitForBox(tx, r, actorId, commandId, t) {
    const before = JSON.stringify(r.waiting ?? {});
    const waiting = Object.fromEntries(waitingAt(r, t).map(p => [p, r.waiting[p]]));
    const registered = r.owners.every((owner, i) => owner && (r.phase !== 'bets' || sum(r.bets[i]) > 0)) && !r.owners.includes(actorId);
    if (registered && Object.hasOwn(waiting, actorId) && t - waiting[actorId] < WAIT_WRITE_AFTER_MS) return { op: 'wait', waiting: true, version: r.version };
    if (registered && !Object.hasOwn(waiting, actorId))
      await audit(tx, r.roomId, r.phase === 'bets' ? null : r.roundId, 'player.wait', { playerId: actorId, commandId });
    if (registered) waiting[actorId] = t;
    if (JSON.stringify(waiting) !== before) { r.waiting = waiting; await tx.rooms.write(r.roomId, r); }
    return { op: 'wait', waiting: registered, version: r.version };
  }

  // O01 2.6: never stale; 24 h from commit, MAX with an existing pause, for the account in every
  // room. The room set is re-read under P; a changed set rolls back and replans.
  async function pause(tx, plan, actorId, input, t) {
    const rooms = await tx.members.roomsOf(actorId);
    const wanted = sorted([input.roomId, ...rooms]);
    if (wanted.join() !== plan.rooms.join()) throw new LockSetExceeded({ rooms: wanted });
    const pausedUntil = await tx.pause.extend(actorId, t + PAUSE_MS);
    for (const roomId of rooms) {
      const r = await tx.rooms.read(roomId);
      await audit(tx, roomId, r.phase === 'bets' ? null : r.roundId, 'player.pause', { playerId: actorId, commandId: input.commandId, pausedUntil });
      if (r.phase === 'bets') {
        for (const i of owned(r, actorId)) r.bets[i] = { main: 0, pp: 0, tp: 0 };
        r.ready = r.ready.filter(x => x !== actorId); delete r.history[actorId];
        await tx.wallet.release(actorId, { reservationId: stakeReservation(r, actorId) });
        if (!r.bets.some(b => b.main)) r.deadline = null;
      }
      r.version++;
      await tx.rooms.write(roomId, r);
    }
    return { op: 'pause', pausedUntil, rooms };
  }

  // ---- ticks ----------------------------------------------------------------------------
  // Presence belongs to membership, including a member whose last empty box was taken.
  const watched = (r, m) => m.active && !r.leaving.includes(m.actorId);
  // The owners with a hand whose insurance choice is still open (the ones insurance.timeout declines).
  const owingInsurance = r => {
    const hands = publicView(r.game).round?.hands ?? [];
    return sorted(r.owners).filter(p => hands.some(h => r.owners[h.box] === p) && !Object.hasOwn(r.insurance, p));
  };
  // The time-driven transitions of advance() (:260-292), each with its own identity (O01 2.3).
  function candidates(r, members, seenOf) {
    const out = [], add = (kind, anchor, scheduledAt, extra = {}) =>
      out.push({ tickId: tickIdOf(r.roomId, kind, anchor, scheduledAt), roomId: r.roomId, kind, anchor, scheduledAt, ...extra });
    // Anchors are part lists, encoded by tickIdOf (ports.mjs); per-player ticks carry the actor.
    if (r.phase === 'bets' && r.deadline) add('window.close', [r.windowId], r.deadline);
    // G6 (Jakob 4 Nov 2026): the table never waits actionMs for a leaving owner (leave mid-round or
    // seat.absent), who may only send `leave`. When the turn reaches such an owner's hand (the plan's
    // turnAt), the same autostand tick stands it; an insurance choice owed only by leaving owners is
    // declined by the same timeout tick. A present owner keeps the full action deadline.
    const leavingTurnAt = r.plan?.turnAt ?? r.actionDeadline;
    if (r.phase === 'round' && r.roundPhase === 'insurance') {
      const owing = owingInsurance(r);
      add('insurance.timeout', [r.roundId], owing.length && owing.every(p => r.leaving.includes(p)) ? leavingTurnAt : r.actionDeadline);
    }
    if (r.phase === 'round' && r.roundPhase === 'decisions') {
      const v = publicView(r.game), hand = v.round?.hands?.[v.round.active];
      add('turn.autostand', [r.roundId, v.turnSeq], hand && r.leaving.includes(r.owners[hand.box]) ? leavingTurnAt : r.actionDeadline);
    }
    if (r.phase === 'round' && r.roundPhase === 'settled') add('round.settle', [r.roundId], r.plan.endAt);
    if (r.phase === 'settled') for (const p of r.leaving) add('seat.release', ['leave', r.roundId, p], r.settledAt, { playerId: p });
    if (r.phase === 'settled') add('round.next', [r.roundId], Math.max(r.settledAt, r.plan?.endAt ?? 0) + RESULT_HOLD_MS);
    // K6: only a betting window stamped with its own id (resetRound, createRoom) has an idle clock. A window
    // opened by an engine without that stamp (a room stored before it, the old instance during a Render overlap,
    // a rollback) has none, so no seat.idle; the absence release still covers a player who left.
    const opened = r.phase === 'bets' && r.windowAt?.windowId === r.windowId ? r.windowAt.at : null;
    for (const m of members) {
      if (!watched(r, m)) continue;
      const at = Math.max(seenOf(m.actorId) ?? -Infinity, m.joinedAt) + absentMs;
      const boxes = owned(r, m.actorId);
      add(r.phase === 'round' && boxes.length ? 'seat.absent' : 'seat.release', ['absent', m.actorId, m.memberGen], at, { playerId: m.actorId });
      // A seat holder without a main bet gives up his boxes IDLE_SEAT_MS after the window opened, his join or his
      // last command in this window, whichever is latest.
      if (opened === null || !boxes.length || boxes.some(i => r.bets[i].main)) continue;
      const act = r.lastAct?.[m.actorId], since = Math.max(opened, m.joinedAt, act?.windowId === r.windowId ? act.at : -Infinity);
      add('seat.idle', [r.windowId, m.actorId, m.memberGen], since + IDLE_SEAT_MS, { playerId: m.actorId });
    }
    return out;
  }

  // A missing reservation has generation null, both in the blocked receipt and when compared
  // here, so an unchanged absence never counts as a change.
  const reservationGen = res => res?.gen ?? null;
  async function blockedChanged(read, blockedOn) {
    for (const b of blockedOn) {
      if ((await read.walletGen(b.playerId)) !== b.walletGen) return true;
      if (reservationGen(await read.reservation(b.reservationId)) !== (b.reservationGen ?? null)) return true;
    }
    return false;
  }

  // Scheduler interface: what is due at `at`. A blocked tick is offered again only as a new
  // `…:retry:<n>` id after something in its blockedOn changed (O01 2.5), never in a loop.
  // onRoomError(roomId, error) lets the scheduler isolate one room's failed due-check: it
  // returns to skip that room or throws to fail the whole read (B3). Without it, any throws.
  // observeRoom(roomId, {version, presentationVer}) sees the committed versions this read
  // already loaded (F11: another engine instance's commits); it never changes the result.
  let roomChecks = new Map();
  async function dueTicks(at = now(), { onRoomError, observeRoom, onIdle } = {}) {
    const due = [];
    const scan = onIdle && store.read.schedulingRooms;
    const rows = scan ? await scan() : (await store.read.rooms()).map(room_id => ({ room_id }));
    const nextChecks = new Map();
    let idleCount = 0;
    for (const { room_id: roomId, stamp, occupied } of rows) {
      const cached = roomChecks.get(roomId);
      const unchanged = scan && cached && cached.stamp === stamp;
      if (unchanged && !occupied && cached.versions) {
        nextChecks.set(roomId, cached);
        idleCount++;
        observeVersions(observeRoom, roomId, cached.versions);
        continue;
      }
      const mark = due.length;
      try {
        // The row stamp covers the room body only. Membership, presence, retries and
        // deadlines are checked on each active pass, even when the body is reused.
        const room = unchanged && cached.room ? cached.room : await store.read.room(roomId);
        const versions = await dueForRoom(roomId, room, at, due, observeRoom);
        if (scan) {
          if (!occupied && versions) {
            nextChecks.set(roomId, { stamp, versions });
            idleCount++;
          } else {
            nextChecks.set(roomId, { stamp, room });
          }
        }
      } catch (error) {
        if (!onRoomError) throw error;
        due.length = mark; await onRoomError(roomId, error);
      }
    }
    if (scan) { roomChecks = nextChecks; onIdle(idleCount === rows.length); }
    return due;
  }
  function observeVersions(observer, roomId, versions) {
    try { observer?.(roomId, versions); } catch { /* An observer is a hint only. */ }
  }
  async function dueForRoom(roomId, r, at, due, observeRoom) {
    {
      // A room with no box owners can still have present members. Read only active
      // memberships; historical rows never need presence reads for the scheduler.
      const seen = {};
      const versions = r && Object.freeze({ version: r.version, presentationVer: r.presentationVer ?? 0, configVersion: r.configVersion ?? null });
      if (versions) observeVersions(observeRoom, roomId, versions);
      const members = await store.read.members(roomId, { activeOnly: true });
      for (const m of members) if (watched(r, m)) seen[m.actorId] = await store.read.presence(roomId, m.actorId);
      const scheduled = candidates(r, members, p => seen[p]);
      for (const c of scheduled) {
        if (c.scheduledAt > at) continue;
        let n = 0, last = await store.read.tick(c.tickId);
        if (!last) { due.push(c); continue; }
        while (last.outcome === 'blocked') {
          const next = await store.read.tick(`${c.tickId}:retry:${n + 1}`);
          if (!next) break;
          last = next; n++;
        }
        if (last.outcome === 'blocked' && await blockedChanged(store.read, last.blockedOn))
          due.push({ ...c, tickId: `${c.tickId}:retry:${n + 1}`, baseTickId: c.tickId, retry: n + 1,
            blockedPlayers: last.blockedOn.map(b => b.playerId) });
      }
      return r.phase === 'bets' && members.length === 0 && scheduled.length === 0 ? versions : null;
    }
  }

  function tickPlayers(r, kind, playerId) {
    if (kind === 'window.close') return r.owners.filter((p, i) => p && sum(r.bets[i]) > 0);
    if (kind === 'insurance.timeout' || kind === 'round.settle') return r.owners;
    if (kind === 'seat.absent' || kind === 'seat.release' || kind === 'seat.idle') return [playerId];
    if (kind === 'round.next') return [...r.leaving, ...endingAtReset(r)];
    return [];
  }

  async function tick(desc, { captureActors } = {}) {
    if (captureActors !== undefined && typeof captureActors !== 'function') throw new TypeError('Invalid tick actor capture');
    let actors;
    const result = await withLocks(async () => {
      const r = await store.read.room(desc.roomId);
      return { global: false, rooms: [desc.roomId], players: sorted([...(r ? tickPlayers(r, desc.kind, desc.playerId) : []), ...(desc.blockedPlayers ?? [])]) };
    }, async (tx, plan) => {
      const stored = await tx.ticks.get(desc.tickId);
      if (stored) return { ...stored, replay: true };          // same tickId never runs twice
      const t = now(), base = desc.baseTickId ?? desc.tickId;
      const record = async (outcome, result = null, blockedOn = null) => {
        const row = { tickId: desc.tickId, room: desc.roomId, kind: desc.kind, outcome, result, blockedOn, committedAt: t };
        await tx.ticks.put(row); return row;
      };
      const r = await tx.rooms.read(desc.roomId);
      const members = r ? await tx.members.list(desc.roomId, { activeOnly: true }) : [], seen = {};
      for (const m of members) if (watched(r, m)) seen[m.actorId] = await tx.presence.get(desc.roomId, m.actorId);
      const current = r && candidates(r, members, p => seen[p]).find(c => c.tickId === base);
      if (!current) return record('superseded');
      // Not yet due (an early call, or a retry whose blockedOn has not changed): nothing is
      // written, so the tickId stays available for when it is due.
      const notDue = { tickId: desc.tickId, room: desc.roomId, kind: desc.kind, outcome: 'not_due' };
      if (current.scheduledAt > t) return notDue;
      if (desc.retry) {
        const prev = await tx.ticks.get(desc.retry === 1 ? base : `${base}:retry:${desc.retry - 1}`);
        if (prev?.outcome !== 'blocked') return record('superseded');
        const view = { walletGen: p => tx.wallet.gen(p), reservation: id => tx.wallet.reservation(id) };
        if (!await blockedChanged(view, prev.blockedOn)) return notDue;
      }
      const cfg = await tx.config.frozen(r.roomId, r.configVersion);
      const sp = await tx.savepoint();
      const tickSeq = await audit(tx, r.roomId, r.phase === 'bets' ? null : r.roundId, 'table.tick',
        { tickId: desc.tickId, kind: desc.kind, scheduledAt: current.scheduledAt });
      const ctx = { parent: tickSeq, cause: { eventId: tickSeq, source: 'table tick' },
        origin: { namespace: 'tick', actorId: 'system', identity: desc.tickId } };
      let result = null;
      try {
        if (desc.kind === 'window.close') result = await startRound(tx, r, cfg, ctx);
        else if (desc.kind === 'insurance.timeout') {
          for (const p of owingInsurance(r)) r.insurance[p] = false;
          result = await resolveInsurance(tx, r, cfg, ctx);
        } else if (desc.kind === 'turn.autostand') {
          const v = publicView(r.game);
          const res = await engine(tx, r, cfg, { op: 'act', action: 'stand', roundId: r.roundId, turnSeq: v.turnSeq,
            box: v.round.hands[v.round.active].box, handIndex: v.round.active }, null, ctx);
          await present(tx, r, cfg, res, 'stand');
        } else if (desc.kind === 'round.settle') result = await settle(tx, r, cfg, ctx);
        else if (desc.kind === 'round.next') await openNextWindow(tx, r, ctx.parent);
        else if (desc.kind === 'seat.absent') r.leaving.push(desc.playerId);
        else if (desc.kind === 'seat.release' || desc.kind === 'seat.idle') await releaseSeats(tx, r, desc.playerId);
      } catch (e) {
        const blocked = e instanceof WalletDenied && BLOCKABLE.has(desc.kind);
        if (!blocked && !(e instanceof TableError)) throw e;   // infrastructure error: full rollback
        // Domain refusal: back to the savepoint (wallet, ledger, state, engine events, outbox),
        // then only the tick receipt and its audit row are written before COMMIT.
        await tx.rollbackTo(sp);
        await audit(tx, r.roomId, r.phase === 'bets' ? null : r.roundId, 'table.tick',
          { tickId: desc.tickId, kind: desc.kind, outcome: blocked ? 'blocked' : 'rejected' });
        if (!blocked) return record('rejected', { code: e.code });
        const res = await tx.wallet.reservation(e.reservationId);
        return record('blocked', { waitingOn: e.playerId },
          [{ playerId: e.playerId, reservationId: e.reservationId, walletGen: e.walletGen, reservationGen: reservationGen(res) }]);
      }
      r.version++;
      await tx.rooms.write(r.roomId, r);
      actors = Object.freeze([...plan.players]);
      return record('applied', result);
    });
    // Metadata only; a nested caller may still own an outer transaction. The
    // runtime publishes only when its independently owned tick has committed.
    if (result.outcome === 'applied' && !result.replay) {
      // The durable tick already succeeded. Neither a synchronous diagnostic
      // failure nor a rejected observer promise can turn it into a failed tick.
      try { await captureActors?.(actors); } catch { /* Non-authoritative metadata observer. */ }
    }
    return result;
  }

  // ---- reads and delivery ---------------------------------------------------------------
  // Read-only reconnect snapshot: everything a client needs to resume, incl. stored deadlines.
  async function snapshot(roomId, actorId = null, { client = false } = {}) {
    const r = await store.read.room(roomId);
    if (!r) {
      if (client !== true || !actorId) return null;
      const settings = clientSettings(await store.read.config(roomId));
      return { contract: TABLE_CONTRACT, roomId, version: 0, configVersion: settings.configVersion, windowId: 'unopened',
        phase: 'bets', roundId: null, turnSeq: 0, owners: Array(7).fill(null), seatGen: Array(7).fill(0), bets: emptyBets(),
        deadline: null, actionDeadline: null, plan: null, round: null, shoe: null, presentationVer: 0, players: [], serverNow: now(),
        me: { id: actorId, seats: [], memberGen: 0, active: false, ...await store.read.funds(actorId),
          pausedUntil: await store.read.pausedUntil(actorId), insuranceDue: false, lastSettlement: null }, unopened: true, settings };
    }
    const view = publicView(r.game), members = await store.read.members(roomId), t = now();
    const players = [];
    for (const m of members) if (m.active) {
      const seats = owned(r, m.actorId);
      // Empty-box takeovers retain membership. Clients need the seven owners
      // and their own ready/leaving state, not every seatless member's presence.
      if (client === true && seats.length === 0 && m.actorId !== actorId) continue;
      players.push({ id: m.actorId, seats,
        ready: r.ready.includes(m.actorId), leaving: r.leaving.includes(m.actorId),
        online: t - ((await store.read.presence(roomId, m.actorId)) ?? -Infinity) < onlineMs });
    }
    const m = actorId && members.find(x => x.actorId === actorId);
    const me = actorId ? { id: actorId, seats: owned(r, actorId), memberGen: m?.memberGen ?? 0, active: Boolean(m?.active),
      ...await store.read.funds(actorId), pausedUntil: await store.read.pausedUntil(actorId),
      insuranceDue: r.roundPhase === 'insurance' && handsOf(r, actorId).length > 0 && !Object.hasOwn(r.insurance, actorId),
      lastSettlement: r.lastSettlement[actorId] ?? null } : null;
    const result = { contract: TABLE_CONTRACT, roomId, version: r.version, configVersion: r.configVersion, windowId: r.windowId,
      phase: r.phase, roundId: r.roundId, turnSeq: view.turnSeq, owners: r.owners, seatGen: r.seatGen, bets: r.bets,
      deadline: r.deadline, actionDeadline: r.actionDeadline, plan: r.plan, round: view.round, shoe: view.shoe,
      // K04: the outbox version of the room's latest committed presentation (reconnect check only).
      presentationVer: r.presentationVer, players, serverNow: t, me };
    if (client === true) {
      result.unopened = false;
      result.settings = clientSettings(await store.read.config(roomId, r.configVersion));
    }
    return result;
  }

  // Delivery after COMMIT with the stored talkId/ver (O01 2.9). deliveredVer only skips rows
  // already known to be old; the ordering guarantee is the receiver's atomic version check
  // (sink contract in ports.mjs): a row it answers 'stale' was never applied and is superseded.
  // Failures leave the row for a later attempt; so does skipRoom (an isolated, resting room).
  async function deliverOutbox(sink, { skipRoom } = {}) {
    const delivered = [], superseded = [], failed = [];
    for (const row of await store.outbox.pending()) {
      if (skipRoom?.(row.roomId)) continue;
      if (row.ver < (await store.outbox.deliveredVer(row.roomId))) { await store.outbox.ack(row, 'superseded'); superseded.push(row); continue; }
      try {
        const status = await sink(row);
        if (status === 'applied') { await store.outbox.ack(row, 'delivered'); delivered.push(row); }
        else if (status === 'stale') { await store.outbox.ack(row, 'superseded'); superseded.push(row); }
        else throw new TypeError(`presentation sink must answer 'applied' or 'stale', got ${status}`);
      } catch (error) { failed.push({ row, error }); }
    }
    return { delivered, superseded, failed };
  }

  return { command, acknowledgeDealerPlayback, tick, dueTicks, snapshot, deliverOutbox,
    seen: (roomId, actorId) => store.presence.touch(roomId, actorId, now()) };
}
