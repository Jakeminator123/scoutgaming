import { errors, reasonOf, whereOf } from './errors.mjs';   // Kevin o1795173774199: nothing fails silently
// Shared roulette rounds: everyone at a table sees the same spin, the same number and the same winners. Nobody presses PLAY.
//
// The cycle (Emil 3 Nov: betting and the spin apart, so it is simple to follow), per table, round after round:
//   oppnarAt                     betting opens; the countdown shows the whole 20 s from here
//   kastAt = stangerAt - 5 s     she throws the ball while bets are still open (Emil 3 Nov: as on a real table)
//   stangerAt = oppnarAt + 20 s  no more bets: the number is drawn now, never before; Astrid says "No more bets" (in the
//                                calm clip after the throw, made in advance: js/utrop.mjs)
//   next oppnarAt = kastAt + 24 s   the spin, the number, the winners and the payout are done: betting opens again
// Every round spins, with or without bets on the table (Emil 10 Nov: as at a real casino).
// Rounds are advanced on each request and by the server's tick (tick()), so a round settles even when nobody polls.
//
// The page plans the ball from the seed towards a neutral pocket and turns the rotor a whole number of pockets while the
// ball is still on the track (js/spel.mjs), so the ball's path is the same for everyone and it lands in the drawn number.
//
// Server-side state (Kevin o1794935250962): the balance, the bets, the rounds, the draw and the settlement live in SQLite
// (the game's TABLE_DB on the croupier-state volume, the same file as the blackjack), never in the page and never only in
// memory. Every write is one transaction:
//   satsa       the previous bet list is given back and the new one taken, the balance can never go below zero
//   the close   the draw, the result, every player's settlement and their audit events commit together, before any
//               response can show the number (pre-display outcome logging, as the blackjack's wallet.settlement)
//   fyll        a refill, only when the balance is below the table's minimum and nothing is staked
// The audit is the blackjack's hash chain (game-audit.mjs), room "roulette:<table>". A restart picks up where the
// database is: an open round goes on with its bets, a closed one that was not yet settled is drawn and settled once.
// Amounts are kept in whole cents. Players are sha256(guest token), as the blackjack's shared_players and demo_breaks.
//
// Restart and recovery (eCOGRA, roulette): the model is resolve, never void. A round that closed while the server was down
// is drawn and settled once by recover(), at start and on every tick, whether or not anybody opens that table again (before
// this only a request for the table did it, so the stakes could wait for hours). Such a round gets an audit event
// roulette.round.recovered (how late it was drawn), and the guest who bet in it gets a receipt in lage().avbruten for
// 15 minutes, so the page can tell them what happened to the round they lost sight of.
import { randomInt, randomUUID, createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { BET_BY_ID, WHEEL, LIMITS } from "../public/roulette/js/regler.mjs";
import { createGameAudit } from "./game-audit.mjs";
import { rulesFor, monotonic } from "./jurisdiction-timing.mjs";

export const BETTING = 20000, LEAD = 5000, SNURR = 24000;   // Emil 3 nov: 20 s att satsa, kastet 5 s före stängningen; snurret 24 s sedan 4 nov (studsigare kula, vila upp till 16,9 s)
export const RECOVERED_MS = 2000, RECEIPT_MS = 15 * 60000;  // later than this after the close: drawn by recovery; its receipt shows this long
export const START_BALANCE = 2500;                          // katalog.json rl-motor balance: the table's start and refill
const START_HISTORIK = [32, 4, 19, 0, 26, 11, 7, 30, 15, 8, 23, 5];   // as the page's konfig.mjs
const cents = (v) => Math.round(v * 100);
export const playerKey = (token) => createHash("sha256").update(String(token)).digest("hex");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS roulette_rounds (
  room TEXT NOT NULL, nr INTEGER NOT NULL, round_id TEXT NOT NULL UNIQUE,
  opens_at INTEGER NOT NULL, throw_at INTEGER NOT NULL, closes_at INTEGER NOT NULL,
  seed INTEGER NOT NULL, throw_clip INTEGER NOT NULL, previous INTEGER,
  result INTEGER, drawn_at INTEGER, settled_at INTEGER,
  PRIMARY KEY (room, nr));
CREATE TABLE IF NOT EXISTS roulette_bets (
  round_id TEXT NOT NULL, player TEXT NOT NULL, bet_id TEXT NOT NULL, amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  placed_at INTEGER NOT NULL, PRIMARY KEY (round_id, player, bet_id));
CREATE TABLE IF NOT EXISTS roulette_wallets (
  room TEXT NOT NULL, player TEXT NOT NULL, name TEXT, balance_cents INTEGER NOT NULL CHECK (balance_cents >= 0),
  created_at INTEGER NOT NULL, PRIMARY KEY (room, player));
CREATE TABLE IF NOT EXISTS roulette_tx (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL, player TEXT NOT NULL, round_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('open','stake','unstake','win','refill')),
  delta_cents INTEGER NOT NULL, balance_after INTEGER NOT NULL CHECK (balance_after >= 0), at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS roulette_rounds_room ON roulette_rounds(room, nr DESC);
CREATE INDEX IF NOT EXISTS roulette_tx_player ON roulette_tx(room, player, seq);
CREATE INDEX IF NOT EXISTS roulette_rounds_unsettled ON roulette_rounds(closes_at) WHERE result IS NULL;
CREATE INDEX IF NOT EXISTS roulette_bets_player ON roulette_bets(player, round_id);
CREATE TRIGGER IF NOT EXISTS roulette_tx_no_update BEFORE UPDATE ON roulette_tx BEGIN SELECT RAISE(ABORT,'Roulette transactions are append-only'); END;
CREATE TRIGGER IF NOT EXISTS roulette_tx_no_delete BEFORE DELETE ON roulette_tx BEGIN SELECT RAISE(ABORT,'Roulette transactions are append-only'); END;
CREATE TRIGGER IF NOT EXISTS roulette_result_fixed BEFORE UPDATE ON roulette_rounds WHEN OLD.result IS NOT NULL
  BEGIN SELECT RAISE(ABORT,'A drawn roulette result is immutable'); END;
CREATE TRIGGER IF NOT EXISTS roulette_rounds_no_delete BEFORE DELETE ON roulette_rounds BEGIN SELECT RAISE(ABORT,'Roulette rounds are kept'); END;
CREATE TRIGGER IF NOT EXISTS roulette_bets_open_only BEFORE INSERT ON roulette_bets
  WHEN (SELECT result FROM roulette_rounds WHERE round_id = NEW.round_id) IS NOT NULL
  BEGIN SELECT RAISE(ABORT,'Betting is closed'); END;
CREATE TRIGGER IF NOT EXISTS roulette_bets_delete_open_only BEFORE DELETE ON roulette_bets
  WHEN (SELECT result FROM roulette_rounds WHERE round_id = OLD.round_id) IS NOT NULL
  BEGIN SELECT RAISE(ABORT,'Betting is closed'); END;`;

// A database that already has a roulette_rounds table from the earlier roulette (the page-side game's server log on
// staging and the demo: roulette_rounds(room, round_id, number, at, bets) beside roulette_rooms/players/requests/
// transactions) cannot take this schema: CREATE TABLE IF NOT EXISTS keeps the old table and the index on nr fails
// ("no such column: nr", the demo 18 Nov 21:53 UTC). That table is moved aside under its own name, history kept,
// before this schema is created: roulette_rounds_v1 (or _v1_2, _v1_3 ... if that name is taken). Nothing else of the
// earlier roulette is touched (its other tables have other names). Idempotent: a roulette_rounds with nr is left as it is.
// A rename takes the table's indexes and triggers with it under their own names. One that has the name of an object of
// this schema (roulette_rounds_room, roulette_result_fixed, roulette_rounds_no_delete ...) would make that object's
// CREATE ... IF NOT EXISTS a no-op, and the new table would go without it (MR !51 review: DELETE FROM roulette_rounds
// then succeeded). Such an object is recreated on the moved table as <moved table>_<its name> and the original dropped,
// so the new table always gets its own. The check, the rename and that cleanup are one BEGIN IMMEDIATE transaction.
const SCHEMA_NAMES = new Set([...SCHEMA.matchAll(/CREATE (?:TABLE|INDEX|TRIGGER) IF NOT EXISTS (\w+)/g)].map((m) => m[1]));
export function migrera(db) {
  if (db.isTransaction) return flytta(db);   // a caller's open transaction: join it
  db.exec("BEGIN IMMEDIATE");
  try {
    const namn = flytta(db);
    db.exec("COMMIT");
    return namn;
  } catch (e) { try { db.exec("ROLLBACK"); } catch {} throw e; }
}
function flytta(db) {
  const cols = db.prepare("PRAGMA table_info(roulette_rounds)").all().map((c) => c.name);
  if (!cols.length || cols.includes("nr")) return null;
  const finns = (n) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE name=?").get(n));
  let namn = "roulette_rounds_v1";
  for (let i = 2; finns(namn); i++) namn = `roulette_rounds_v1_${i}`;
  db.exec(`ALTER TABLE roulette_rounds RENAME TO "${namn}"`);
  const krockar = db.prepare("SELECT type, name, sql FROM sqlite_master WHERE tbl_name=? AND type IN ('index','trigger') AND sql IS NOT NULL")
    .all(namn).filter((o) => SCHEMA_NAMES.has(o.name));
  for (const o of krockar) {
    let ny = `${namn}_${o.name}`;
    for (let i = 2; finns(ny); i++) ny = `${namn}_${o.name}_${i}`;
    const head = new RegExp(`^(\\s*CREATE\\s+(?:UNIQUE\\s+)?(?:TEMP\\s+|TEMPORARY\\s+)?(?:INDEX|TRIGGER)\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?)(?:"${o.name}"|\\[${o.name}\\]|\`${o.name}\`|${o.name}\\b)`, "i");
    db.exec(`DROP ${o.type.toUpperCase()} "${o.name}"`);
    if (head.test(o.sql)) db.exec(o.sql.replace(head, `$1"${ny}"`));
    console.log(`roulette: the earlier ${o.type} ${o.name} on ${namn} is ${head.test(o.sql) ? `kept as ${ny}` : "dropped"}; the server's own is created`);
  }
  console.log(`roulette: the earlier roulette_rounds (${cols.join(", ")}) is kept as ${namn}; the server's rounds start a new table`);
  return namn;
}

/** db: a DatabaseSync, a file name (the game's TABLE_DB) or nothing (an in-memory database, for tests and tools).
 *  paused(player): true while the player's 24-hour demo break is on (the blackjack's demo_breaks, read by default).
 *  gate({room, player}): the operator's controls (a suspended game or player): null to play, or the reason as text. A gated
 *  player can place no new bets and get no refill, but can take bets back; bets already accepted in the open round stay
 *  and are settled at its close as usual, so a suspension never cuts an accepted round short.
 *  A table switched off (gate({room, player: null}) gives a reason) pauses (eCOGRA ON-033): the round that is open is
 *  settled at its close, then no new round opens until the table is switched on again, when one opens from then.
 *  Both are audit events, roulette.paused and roulette.resumed; a refused bet or refill is roulette.bet.refused /
 *  wallet.refill.refused (once per player and round).
 *  timing(room): the table's jurisdiction rules (jurisdiction-timing.mjs, eCOGRA ON-042): minCycleStartMs between two
 *  openings (GR 2 s, also after a restart or a pause), minRoundMs from the opening to the close and its draw (SE 3 s). mono:
 *  a monotonic clock; inside one process a round is never closed before its time on it either (a wall-clock jump). */
// the last pause/resume of a table: these events carry no round, so round_id IS NULL lets SQLite use audit_events_room_round
// (room, round_id, seq) instead of scanning the room's whole chain (Ian's review, SV2-904)
export const LAST_PAUSE_SQL = "SELECT type, at FROM audit_events WHERE room=? AND round_id IS NULL AND type IN ('roulette.paused','roulette.resumed') ORDER BY seq DESC LIMIT 1";
// when the operator switched roulette (or every game) on again for this table or everywhere, after a pause began: a table
// evicted from the cache is resumed only when it is next visited, and its resumed event names the real switch-on time
export const SWITCHED_ON_SQL = "SELECT at FROM audit_events WHERE room='operator' AND round_id IS NULL AND type='operator.game.on' AND at>=? AND json_extract(payload,'$.game') IN ('roulette','*') AND json_extract(payload,'$.scope') IN ('*',?) ORDER BY seq DESC LIMIT 1";
// SV2-885 part 8: a refusal the player sees carries a fixed key (and values) beside the English; the page looks it up in
// roulette/js/text.mjs (srv) and shows the English when it does not know the key
export function fel(key, message, values = null, extra = {}) { const e = Error(message); if (key) e.key = key; if (values) e.values = values; return Object.assign(e, extra); }

export function createRouletteRounds({ now = Date.now, rnd = randomInt, betting = BETTING, lead = LEAD, snurr = SNURR,
  db = null, paused = null, audit = null, gate = () => null, timing = () => rulesFor(null), mono = null } = {}) {
  mono ??= now === Date.now ? monotonic : now;                       // an injected clock (tests, tools) is its own steady clock
  // SV2-885 part 8: gate() may give the operator's reason as text (as before) or as {key, values, message}; the text goes
  // where it went (pause, audit, state), the key goes with a refusal so the page can show it in its language
  const gateFull = gate, why = (s) => (s && typeof s === 'object' ? s.message : s) ?? null;
  const gateText = (a) => why(gateFull(a));
  const own = !(db instanceof DatabaseSync);
  if (own) { db = new DatabaseSync(db ?? ":memory:"); db.exec("PRAGMA journal_mode=WAL;PRAGMA synchronous=NORMAL;PRAGMA busy_timeout=5000"); }
  migrera(db);
  db.exec(SCHEMA);
  audit ??= createGameAudit(db, now);
  const breakTable = () => db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='demo_breaks'").get();
  paused ??= (player) => breakTable() ? (db.prepare("SELECT until_ms FROM demo_breaks WHERE token=?").get(player)?.until_ms ?? 0) > now() : false;

  // one transaction at a time; a nested call joins the open one (node:sqlite is synchronous, nothing interleaves).
  // Whatever happens (fn throws, COMMIT fails, ROLLBACK fails) the outer call leaves depth at 0 and no transaction open:
  // a COMMIT that threw used to decrement twice, leaving depth at -1, and every later write then ran with no
  // transaction at all (bets stored without their stake taken, review of !55).
  let depth = 0;
  function tx(fn) {
    if (depth) return fn();
    db.exec("BEGIN IMMEDIATE"); depth = 1;
    try { const v = fn(); db.exec("COMMIT"); return v; }
    catch (e) { if (db.isTransaction ?? true) try { db.exec("ROLLBACK"); } catch {} throw e; }   // isTransaction: node >= 22.16
    finally { depth = 0; }
  }
  const auditRoom = (key) => `roulette:${key}`;
  const q = {
    round: db.prepare("SELECT * FROM roulette_rounds WHERE room=? AND nr=?"),
    latest: db.prepare("SELECT * FROM roulette_rounds WHERE room=? ORDER BY nr DESC LIMIT 1"),
    lastPause: db.prepare(LAST_PAUSE_SQL),
    switchedOn: db.prepare(SWITCHED_ON_SQL),
    history: db.prepare("SELECT result FROM roulette_rounds WHERE room=? AND result IS NOT NULL ORDER BY nr DESC LIMIT 100"),
    insertRound: db.prepare("INSERT INTO roulette_rounds (room,nr,round_id,opens_at,throw_at,closes_at,seed,throw_clip,previous) VALUES (?,?,?,?,?,?,?,?,?)"),
    draw: db.prepare("UPDATE roulette_rounds SET result=?, drawn_at=?, settled_at=? WHERE round_id=? AND result IS NULL"),
    bets: db.prepare("SELECT player, bet_id, amount_cents FROM roulette_bets WHERE round_id=? ORDER BY player, bet_id"),
    playerBets: db.prepare("SELECT bet_id, amount_cents FROM roulette_bets WHERE round_id=? AND player=? ORDER BY bet_id"),
    clearBets: db.prepare("DELETE FROM roulette_bets WHERE round_id=? AND player=?"),
    addBet: db.prepare("INSERT INTO roulette_bets (round_id,player,bet_id,amount_cents,placed_at) VALUES (?,?,?,?,?)"),
    wallet: db.prepare("SELECT * FROM roulette_wallets WHERE room=? AND player=?"),
    openWallet: db.prepare("INSERT INTO roulette_wallets (room,player,name,balance_cents,created_at) VALUES (?,?,?,?,?)"),
    setBalance: db.prepare("UPDATE roulette_wallets SET balance_cents=? WHERE room=? AND player=?"),
    setName: db.prepare("UPDATE roulette_wallets SET name=? WHERE room=? AND player=?"),
    addTx: db.prepare("INSERT INTO roulette_tx (room,player,round_id,kind,delta_cents,balance_after,at) VALUES (?,?,?,?,?,?,?)"),
    unsettled: db.prepare("SELECT * FROM roulette_rounds WHERE result IS NULL AND closes_at <= ? ORDER BY room, nr"),
    lastBetRound: db.prepare("SELECT r.* FROM roulette_bets b JOIN roulette_rounds r ON r.round_id = b.round_id WHERE b.player=? AND r.room=? ORDER BY r.nr DESC LIMIT 1"),
    won: db.prepare("SELECT COALESCE(SUM(delta_cents),0) c FROM roulette_tx WHERE round_id=? AND player=? AND kind='win'"),
  };

  // the in-memory view of a room: a cache of what is in the database, rebuilt from it after a restart
  const rooms = new Map();
  const startBalance = (opt) => cents(opt?.limit?.balance ?? opt?.balance ?? START_BALANCE);

  function wallet(key, player, opt, t = now()) {
    let w = q.wallet.get(key, player);
    if (!w) {
      const c = startBalance(opt);
      q.openWallet.run(key, player, null, c, t);
      q.addTx.run(key, player, null, "open", c, c, t);
      w = q.wallet.get(key, player);
    }
    return w;
  }
  function move(key, player, roundId, kind, delta, t) {
    const w = q.wallet.get(key, player), after = w.balance_cents + delta;
    if (after < 0) throw fel("not_enough_balance", "Not enough balance");
    q.setBalance.run(after, key, player);
    q.addTx.run(key, player, roundId, kind, delta, after, t);
    return after;
  }
  // a round row as the cache keeps it: its bets per player as the page and the winners list need them
  function fromRow(row) {
    const insatser = new Map();
    for (const b of q.bets.all(row.round_id)) {
      let s = insatser.get(b.player);
      if (!s) { s = { namn: q.wallet.get(row.room, b.player)?.name || "Guest", lista: [], tot: 0 }; insatser.set(b.player, s); }
      s.lista.push({ id: b.bet_id, amount: b.amount_cents / 100 }); s.tot += b.amount_cents / 100;
    }
    return { nr: row.nr, id: row.round_id, oppnarAt: row.opens_at, stangerAt: row.closes_at, kastAt: row.throw_at, seed: row.seed,
      kast: row.throw_clip, forra: row.previous, spelas: true, mal: row.result, insatser, vinnare: null, settled: row.result !== null };
  }

  function rum(key, { kast = 1, limit = LIMITS, balance } = {}) {
    let R = rooms.get(key);
    if (!R) {
      const hist = q.history.all(key).map((r) => r.result);
      R = { key, kast, limit, balance, historik: hist.length ? hist : [...START_HISTORIK], rundor: new Map(), cur: 0, sistaKast: -1 };
      rooms.set(key, R);
      const last = q.latest.get(key), t = now();
      if (last) {
        const r = fromRow(last);
        R.sistaKast = r.kast; R.rundor.set(r.nr, r); R.cur = r.nr;
        // a round that was open when the server stopped: before its close it goes on with its bets; after its close it is
        // drawn and settled now (once: the result is immutable); a new round then opens from now, no rounds are invented
        if (!r.settled && t >= r.stangerAt) settle(R, r, t);
      }
      const p = q.lastPause.get(auditRoom(key));
      if (p?.type === "roulette.paused") R.paused = { at: p.at };   // paused before the restart: no second paused event
      const cur = R.rundor.get(R.cur);
      if (!cur || cur.settled) { const stop = gateText({ room: key, player: null }); if (stop) pause(R, t, stop); else resume(R, t, cur); }
    }
    R.kast = kast; R.limit = limit; R.balance = balance; R.sett = now();
    return R;
  }
  // round nr, its betting open from oppnarAt; stored before anyone can bet on it
  function ny(R, nr, oppnarAt) {
    // ON-042: never sooner than minCycleStartMs after the table's last opening (stored, so also across a restart), and the
    // close never sooner than minRoundMs after the opening
    const T = timing(R.key), last = T.minCycleStartMs ? q.latest.get(R.key) : null;
    if (last) oppnarAt = Math.max(oppnarAt, last.opens_at + T.minCycleStartMs);
    let kast = 0;
    if (R.kast > 1 && R.sistaKast >= 0) { kast = rnd(0, R.kast - 1); if (kast >= R.sistaKast) kast++; }   // never the same throw twice in a row
    else if (R.kast > 1) kast = rnd(0, R.kast);
    R.sistaKast = kast;
    const stangerAt = oppnarAt + Math.max(betting, T.minRoundMs), kastAt = stangerAt - lead;
    const r = { nr, id: randomUUID(), oppnarAt, stangerAt, kastAt, seed: rnd(1, 100001), kast,
      forra: R.historik[0], spelas: true, mal: null, insatser: new Map(), vinnare: null, settled: false, wallAt: now(), monoAt: mono() };
    const rules = T.codes.length ? { jurisdiction: T.codes, minCycleStartMs: T.minCycleStartMs, minRoundMs: T.minRoundMs } : {};
    tx(() => {
      q.insertRound.run(R.key, nr, r.id, oppnarAt, kastAt, stangerAt, r.seed, kast, r.forra ?? null);
      audit.event(auditRoom(R.key), r.id, "roulette.round.opened", { nr, opensAt: oppnarAt, throwAt: kastAt, closesAt: stangerAt, seed: r.seed, throwClip: kast, ...rules });
    });
    R.rundor.set(nr, r); R.cur = nr;
    return r;
  }
  // the close: draw, result, settlement and audit in one transaction (nothing can show the number before it commits)
  function settle(R, r, t) {
    const done = tx(() => {
      const mal = WHEEL[rnd(0, 37)];
      if (q.draw.run(mal, t, t, r.id).changes !== 1) throw fel("round_drawn", "Round already drawn");
      const resultEvent = audit.event(auditRoom(R.key), r.id, "roulette.result", { nr: r.nr, result: mal, drawnAt: t, bets: r.insatser.size });
      if (r.insatser.size && t - r.stangerAt > RECOVERED_MS)                 // the server was down at the close: say so, with how late
        audit.event(auditRoom(R.key), r.id, "roulette.round.recovered", { nr: r.nr, closedAt: r.stangerAt, drawnAt: t, lateMs: t - r.stangerAt, players: r.insatser.size }, resultEvent);
      const vinnare = [];
      for (const [player, s] of r.insatser) {
        const placed = q.playerBets.all(r.id, player);
        const staked = placed.reduce((a, b) => a + b.amount_cents, 0);
        const returned = placed.reduce((a, b) => a + (BET_BY_ID[b.bet_id].numbers.includes(mal) ? b.amount_cents * (BET_BY_ID[b.bet_id].payout + 1) : 0), 0);
        const balance = returned ? move(R.key, player, r.id, "win", returned, t) : q.wallet.get(R.key, player).balance_cents;
        audit.event(auditRoom(R.key), r.id, "wallet.settlement", { player, result: mal, stake: staked / 100, returned: returned / 100,
          balance: balance / 100, bets: placed.map((b) => ({ id: b.bet_id, amount: b.amount_cents / 100 })) }, resultEvent);
        // belopp: what the winning bets pay back; netto: that minus all the player bet this round (Emil 3 Nov: she only
        // congratulates a player who came out ahead, not one who bet 1000 and got 500 back)
        if (returned > 0) vinnare.push({ namn: s.namn, belopp: returned / 100, netto: (returned - staked) / 100 });
      }
      return { mal, vinnare: vinnare.sort((a, b) => b.belopp - a.belopp) };
    });
    // the cache only after the COMMIT: a failed one leaves the round unsettled, to be drawn again on the next pass
    r.mal = done.mal; r.vinnare = done.vinnare; r.settled = true;
    R.historik.unshift(r.mal); R.historik.length = Math.min(R.historik.length, 100);
  }
  // everything that has happened up to t: closes, draws, settlements, the next rounds; quiet rooms leave the cache
  // (a room nobody asked about for 15 min is rebuilt from the database the next time: its last round is settled and a new
  // round opens from then)
  // ON-042: a round opened in this process closes when both clocks say so: the wall clock and the monotonic time since it was
  // opened (a wall-clock jump forward never shortens it). A round from the database (a restart) has only the wall clock.
  const due = (r, t) => (r.monoAt == null ? t : Math.min(t, r.wallAt + (mono() - r.monoAt)));
  function framat(R, t) {
    let r = R.rundor.get(R.cur);
    while (!r || due(r, t) >= r.stangerAt) {
      if (r && !r.settled) settle(R, r, t);
      // switched off by the operator (eCOGRA ON-033): the open round is settled above, no new one opens
      const stop = gateText({ room: R.key, player: null });
      if (stop) { pause(R, t, stop); break; }
      // the spin is done: betting opens again (a cached room catches up round by round, as the wheel kept spinning:
      // test/roulette-rounds.test.mjs, Emil 10 Nov; a room rebuilt from the database after a restart, or a table switched
      // on again, opens from now)
      r = !r || R.paused ? resume(R, t, r) : ny(R, r.nr + 1, r.kastAt + snurr);
    }
    for (const nr of R.rundor.keys()) if (nr < R.cur - 2) R.rundor.delete(nr);
    for (const [k, x] of rooms) if (t - x.sett > 15 * 60000) rooms.delete(k);
    return R.cur;
  }
  // switched off: one roulette.paused event (not again while it stays paused, also across a restart)
  function pause(R, t, stop) {
    if (R.paused) return;
    tx(() => audit.event(auditRoom(R.key), null, "roulette.paused", { after: R.cur || null, reason: String(stop).slice(0, 200) }));
    R.paused = { at: t };
  }
  // switched on again (or a room with no open round): a new round opens from now; roulette.resumed when it was paused
  function resume(R, t, r) {
    const p = R.paused;
    if (p) {
      const on = q.switchedOn.get(p.at, R.key)?.at ?? null;   // when the operator switched it on (null: not found)
      tx(() => audit.event(auditRoom(R.key), null, "roulette.resumed", { pausedAt: p.at, switchedOnAt: on, resumedAt: t, pausedMs: (on ?? t) - p.at }));
    }
    R.paused = null;
    return ny(R, (r?.nr ?? R.cur ?? 0) + 1, t);
  }
  // a refusal by the operator's controls, once per player and round (a page retrying does not fill the chain)
  // (a paused table has no open round: there it is once per player and pause, the event carries no round). The key is
  // remembered only once the audit row is written, so a failed write is tried again by the next refusal.
  const refusedSeen = new Set();
  function refused(R, player, type, stop, extra = {}) {
    const open = R.paused ? null : R.rundor.get(R.cur);
    const roundId = open && !open.settled ? open.id : null;
    const k = `${type}|${R.key}|${roundId ?? (R.paused ? `pause:${R.paused.at}` : "-")}|${player}`;
    if (refusedSeen.has(k)) return;
    tx(() => audit.event(auditRoom(R.key), roundId, type, { player, reason: String(stop).slice(0, 200), ...(R.paused ? { paused: true } : {}), ...extra }));
    if (refusedSeen.size >= 5000) refusedSeen.clear();
    refusedSeen.add(k);
  }

  // a round as the page sees it: the number and the winners only once betting has closed (and the result is stored)
  function publik(r, t, player) {
    const stangd = t >= r.stangerAt && r.settled;
    return { nr: r.nr, id: r.id, oppnarAt: r.oppnarAt, kastAt: r.kastAt, stangerAt: r.stangerAt, seed: r.seed, kast: r.kast, forra: r.forra,
      spelas: r.spelas, spelare: r.insatser.size,
      mal: stangd ? r.mal : null, vinnare: stangd && r.vinnare ? r.vinnare.slice(0, 60) : null, antalVinnare: stangd && r.vinnare ? r.vinnare.length : null,
      mina: player && r.insatser.get(player) ? r.insatser.get(player).lista : [] };
  }
  // a read never writes (root's review of !47): a guest without a wallet sees the table's start balance; the wallet and its
  // 'open' transaction are created by the first bet or refill (satsa, fyll), never by polling the round
  const walletView = (key, player, opt, t = now()) => {
    if (!player) return {};
    const w = q.wallet.get(key, player);
    return { saldo: (w ? w.balance_cents : startBalance(opt)) / 100, paus: paused(player), ...(() => { const g = gateFull({ room: key, player }); return { stopp: why(g), ...(g?.key ? { stoppKey: g.key } : {}), ...(g?.values ? { stoppValues: g.values } : {}) }; })(),
      avbruten: receipt(key, player, t) };
  };
  // the receipt for a round the guest bet in and lost sight of: drawn by recovery after a restart, at most RECEIPT_MS ago.
  // Only the guest's own latest round with bets counts (a later round with bets means they have seen the table since).
  function receipt(key, player, t) {
    const row = q.lastBetRound.get(player, key);
    if (!row || row.result === null || row.drawn_at - row.closes_at <= RECOVERED_MS || t - row.drawn_at > RECEIPT_MS) return null;
    const placed = q.playerBets.all(row.round_id, player);           // once (SV2-904)
    const insatser = placed.map((b) => ({ id: b.bet_id, amount: b.amount_cents / 100 }));
    const insats = placed.reduce((a, b) => a + b.amount_cents, 0), utbetalt = q.won.get(row.round_id, player).c;
    return { id: row.round_id, nr: row.nr, resultat: row.result, insats: insats / 100, utbetalt: utbetalt / 100, netto: (utbetalt - insats) / 100,
      insatser, stangdeAt: row.closes_at, avgjordAt: row.drawn_at };
  }

  /** The table's state for one guest (token): the previous and the current round, the history, the server's clock and the
   *  guest's balance (saldo, the server's: the page only shows it). */
  function lage(key, gast, opt) {
    const R = rum(key, opt), t = now(), cur = framat(R, t), player = gast ? playerKey(gast) : null;
    return { nu: t, betting, lead, snurr, rundor: [cur - 1, cur].map((nr) => R.rundor.get(nr)).filter(Boolean).map((r) => publik(r, t, player)),
      historik: R.historik.slice(0, 100), ...walletView(key, player, { balance: R.balance, ...opt }, t) };
  }

  /** A guest's bets for the open round (the whole list each time; an empty list takes them back). Throws on invalid bets or
   *  a balance that does not cover them. stanger: when the page believes betting closes; a list that arrives after that is
   *  refused (it never slips into the next round behind the player's back). */
  function satsa(key, gast, { namn, insatser, stanger }, opt) {
    if (!gast) throw fel("no_guest", "No guest");
    if (!Array.isArray(insatser) || insatser.length > 160) throw fel("invalid_bets", "Invalid bets");
    const R = rum(key, opt), L = R.limit, t = now(), player = playerKey(gast);
    const per = new Map();
    for (const b of insatser) {
      const id = String(b?.id ?? ""), amount = Math.round(Number(b?.amount) * 100) / 100;
      if (!Object.hasOwn(BET_BY_ID, id) || !Number.isFinite(amount) || amount < L.min) throw fel("invalid_bet", "Invalid bet");
      per.set(id, (per.get(id) ?? 0) + cents(amount));
      if (per.get(id) > cents(L.maxPerBet)) throw fel("max_per_bet", `Max ${L.maxPerBet} per bet`, { n: L.maxPerBet });
    }
    const lista = [...per].map(([id, c]) => ({ id, amount: c / 100 }));
    const totCents = [...per.values()].reduce((a, b) => a + b, 0);
    if (totCents > cents(L.maxTotal)) throw fel("max_per_round", `Max ${L.maxTotal} per round`, { n: L.maxTotal });
    if (lista.length && paused(player)) throw fel("break_active", "Your demo break is active for 24 hours");
    // under the operator's gate (Ian's review of !50, SV2-901) only a list that raises a stake, or adds a bet, is refused:
    // taking one bet back or lowering one is the player's own money leaving the round and is never blocked
    let stopp = null;
    if (lista.length) {
      const g = gateFull({ room: key, player });
      if (g) {
        framat(R, t);
        const open = R.paused ? null : R.rundor.get(R.cur), mine = new Map();
        if (open && !open.settled) for (const b of open.insatser.get(player)?.lista ?? []) mine.set(b.id, cents(b.amount));
        if ([...per].some(([id, c]) => c > (mine.get(id) ?? 0))) stopp = g;
      }
    }
    if (stopp) { framat(R, t); refused(R, player, "roulette.bet.refused", why(stopp), { bets: lista.length, stake: totCents / 100 }); throw fel(stopp?.key, why(stopp), stopp?.values, { stangd: true }); }
    // checked after the operator's gate (Ian's review, SV2-904): a page on a paused table sends the closed round's time, and
    // the refusal it gets must be the operator's, audited, not a plain 'closed'
    if (Number.isFinite(stanger) && t > stanger + 250) throw fel("betting_closed", "Betting is closed", null, { stangd: true });
    const n = String(namn ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 18) || "Guest";
    const nr = framat(R, t), r = R.rundor.get(nr);                  // the open round (also while the last one spins)
    // a paused table has no open round: its last round is settled and is never touched. Taking bets back (an empty list) is
    // never blocked: there is nothing to take back, so it answers as an empty list does; a bet is refused as closed.
    if (!r || R.paused || r.settled) {
      if (!lista.length) return { nu: t, nr, stangerAt: r?.stangerAt ?? null, antal: 0, saldo: (q.wallet.get(key, player)?.balance_cents ?? startBalance({ balance: R.balance, ...opt })) / 100 };
      throw fel("betting_closed", "Betting is closed", null, { stangd: true });
    }
    const saldo = tx(() => {
      wallet(key, player, { balance: R.balance, ...opt }, t);
      if (lista.length) q.setName.run(n, key, player);
      const before = q.playerBets.all(r.id, player).reduce((a, b) => a + b.amount_cents, 0);
      q.clearBets.run(r.id, player);
      for (const [id, c] of per) q.addBet.run(r.id, player, id, c, t);
      const delta = before - totCents;
      const after = delta ? move(key, player, r.id, delta < 0 ? "stake" : "unstake", delta, t) : q.wallet.get(key, player).balance_cents;
      audit.event(auditRoom(key), r.id, "roulette.bets", { nr, player, bets: lista, stake: totCents / 100, balance: after / 100 });
      return after;
    });
    if (lista.length) r.insatser.set(player, { namn: n, lista, tot: totCents / 100 }); else r.insatser.delete(player);
    return { nu: t, nr, stangerAt: r.stangerAt, antal: lista.length, saldo: saldo / 100 };
  }

  /** A refill of the table's start balance: only when the balance is below the table's minimum, nothing is staked in the
   *  open round and no demo break is on. */
  function fyll(key, gast, opt) {
    if (!gast) throw fel("no_guest", "No guest");
    const R = rum(key, opt), t = now(), player = playerKey(gast), nr = framat(R, t), r = R.rundor.get(nr);
    if (paused(player)) throw fel("break_active", "Your demo break is active for 24 hours");
    const stopp = gateFull({ room: key, player });
    if (stopp) { refused(R, player, "wallet.refill.refused", why(stopp)); throw fel(stopp?.key, why(stopp), stopp?.values); }
    const saldo = tx(() => {
      const w = wallet(key, player, { balance: R.balance, ...opt }, t);
      if (r && !r.settled && r.insatser.has(player)) throw fel("take_bets_back", "Take your bets back first");
      if (w.balance_cents >= cents(R.limit.min)) throw fel("refill_not_empty", "Refill is for an empty balance");
      const c = startBalance({ balance: R.balance, ...opt });
      const after = move(key, player, null, "refill", c, t);
      audit.event(auditRoom(key), null, "wallet.refill", { player, amount: c / 100, balance: after / 100 });
      return after;
    });
    return { nu: t, saldo: saldo / 100 };
  }

  /** Recovery: every round that closed and was never drawn (the server was down at its close) is drawn and settled now, once,
   *  also for a table nobody has opened since. A cached room settles its own rounds (framat); a room that is not cached is
   *  only settled here, without opening a round: its next round opens when somebody asks for the table, from then (rum). */
  function recover(t = now()) {
    let n = 0;
    for (const row of q.unsettled.all(t)) {
      if (rooms.has(row.room)) continue;
      // one round that cannot be settled (its transaction rolls back) never stops the start or the others: it is tried again
      // on the next tick, and a request for its table meets the same error (the routes answer 503)
      try { settle({ key: row.room, historik: [] }, fromRow(row), t); n++; }
      catch (e) { errors.error("roulette", "recover.failed", { room: row.room, round: row.nr, reason: reasonOf(e) }); }
    }
    return n;
  }

  /** The server's tick: settles every cached room's rounds that have closed, also when nobody is polling, and recovers the
   *  rest. */
  // SV2-904 (Ian): one room that fails (its store, its gate) is logged and tried again on the next tick; it never stops the
  // other rooms or the recovery of the tables that are not cached
  function tick() {
    const t = now();
    for (const R of [...rooms.values()]) { try { framat(R, t); } catch (e) { errors.error("roulette", "tick.failed", { table: R.key, reason: reasonOf(e), where: whereOf(e) }); } }
    recover(t);
  }
  function close() { if (own) db.close(); }

  recover();                                                          // at start: a round that closed while the server was down
  return { lage, satsa, fyll, tick, recover, close, db, _rooms: rooms };
}
