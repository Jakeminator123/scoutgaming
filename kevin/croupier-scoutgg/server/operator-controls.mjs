// Operator controls (Kevin o1794936117430, eCOGRA ON-032/ON-033): from the back office an operator can
// - block one player (new bets refused, a hand or round already in play finishes and settles; can be lifted),
// - switch a game off, for one table or for all of them (rounds in play finish, new rounds and bets are refused).
// The current state lives in two small tables; every change is also an event in the game's hash-chained audit
// (game-audit.mjs, audit_events, room 'operator'), written in the same SQLite transaction: who, when and what.
// A player is the game's own key for a browser: sha256 of the astrid_guest token (shared_players.token, and the key
// the server-side roulette's gate gets). Its own connection to the game database: changes happen outside a table command.
import { DatabaseSync } from 'node:sqlite';
import { createGameAudit } from './game-audit.mjs';

export const GAMES = Object.freeze(['blackjack', 'roulette']);
const TITLE = { blackjack: 'Blackjack', roulette: 'Roulette' };
export const MESSAGES = Object.freeze({
  player: 'Your account has been suspended by the operator. A hand or round already in play will finish.',
  game: (game) => `${TITLE[game]} is closed by the operator. Rounds already in play will finish.`,
});
// events other services (web: partner keys) may append through the game's internal route
export const EXTERNAL_EVENTS = Object.freeze(['partner.key.created', 'partner.key.revoked', 'partner.key.rotated']);
const PLAYER = /^[a-f0-9]{64}$/;
const SCOPE = /^(\*|[a-z0-9][a-z0-9:_-]{0,79})$/;
const REASON_MAX = 200;
const clean = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, REASON_MAX);
const fail = (message) => { const e = new Error(message); e.status = 400; throw e; };

// games: the games whose bets actually go through check() in this build. server.mjs passes roulette too, as the
// server-side roulette calls check() through createRouletteRounds({ gate }); a build without it leaves roulette out.
export function createOperatorControls(source, { now = Date.now, games = ['blackjack'] } = {}) {
  const wired = GAMES.filter((g) => games.includes(g));
  const db = typeof source === 'string' ? new DatabaseSync(source) : source;
  if (typeof source === 'string') db.exec('PRAGMA journal_mode=WAL;PRAGMA busy_timeout=5000');
  db.exec(`CREATE TABLE IF NOT EXISTS operator_player_blocks (player TEXT PRIMARY KEY, reason TEXT NOT NULL, by_user TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS operator_game_switches (game TEXT NOT NULL, scope TEXT NOT NULL, reason TEXT NOT NULL, by_user TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (game, scope));`);
  const audit = createGameAudit(db, now);
  // nothing blocked and nothing off (the usual case): check() answers without a lookup. Refreshed after every change.
  let any = true;
  const refresh = () => { any = Boolean(db.prepare('SELECT 1 FROM operator_player_blocks LIMIT 1').get() || db.prepare('SELECT 1 FROM operator_game_switches LIMIT 1').get()); };
  refresh();
  const by = (who) => {
    if (!who || typeof who.user !== 'string' || !who.user) fail('Operator required');
    return { user: who.user.slice(0, 80), role: String(who.role ?? '').slice(0, 30) || null };
  };
  // state and its audit event commit together, or neither does
  function change(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const out = fn(); db.exec('COMMIT'); refresh(); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  const nameOf = (player) => db.prepare("SELECT name, room FROM shared_players WHERE token=? ORDER BY seen DESC LIMIT 1").get(player) ?? null;
  const tableExists = (name) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));

  function blockPlayer({ player, reason }, who) {
    const op = by(who); if (!PLAYER.test(String(player ?? ''))) fail('Unknown player');
    const why = clean(reason) || 'operator decision';
    return change(() => {
      if (db.prepare('SELECT 1 FROM operator_player_blocks WHERE player=?').get(player)) return { ok: true, already: true };
      db.prepare('INSERT INTO operator_player_blocks VALUES (?,?,?,?)').run(player, why, op.user, now());
      const seen = tableExists('shared_players') ? nameOf(player) : null;
      const seq = audit.event('operator', null, 'operator.player.blocked', { player, name: seen?.name ?? null, reason: why, by: op });
      return { ok: true, event: seq };
    });
  }
  function liftPlayer({ player, reason }, who) {
    const op = by(who); if (!PLAYER.test(String(player ?? ''))) fail('Unknown player');
    return change(() => {
      const row = db.prepare('SELECT * FROM operator_player_blocks WHERE player=?').get(player);
      if (!row) return { ok: true, already: true };
      db.prepare('DELETE FROM operator_player_blocks WHERE player=?').run(player);
      const seq = audit.event('operator', null, 'operator.player.lifted', { player, reason: clean(reason) || null, blockedBy: row.by_user, blockedAt: row.at, by: op });
      return { ok: true, event: seq };
    });
  }
  function setGame({ game, scope = '*', on, reason }, who) {
    const op = by(who);
    if (!GAMES.includes(game)) fail('Unknown game');
    if (!wired.includes(game)) fail(`${TITLE[game]} controls arrive with the server-side ${game}: not switchable in this build`);
    scope = String(scope ?? '*').toLowerCase(); if (!SCOPE.test(scope)) fail('Unknown table');
    if (typeof on !== 'boolean') fail('Say on or off');
    return change(() => {
      const row = db.prepare('SELECT * FROM operator_game_switches WHERE game=? AND scope=?').get(game, scope);
      if (on) {
        if (!row) return { ok: true, already: true };
        db.prepare('DELETE FROM operator_game_switches WHERE game=? AND scope=?').run(game, scope);
        return { ok: true, event: audit.event('operator', null, 'operator.game.on', { game, scope, reason: clean(reason) || null, offBy: row.by_user, offAt: row.at, by: op }) };
      }
      if (row) return { ok: true, already: true };
      const why = clean(reason) || 'operator decision';
      db.prepare('INSERT INTO operator_game_switches VALUES (?,?,?,?,?)').run(game, scope, why, op.user, now());
      return { ok: true, event: audit.event('operator', null, 'operator.game.off', { game, scope, reason: why, by: op }) };
    });
  }
  // a service's own event (web: a partner key created, rotated or revoked) into the same chain
  function record({ type, payload }, who) {
    const op = by(who); if (!EXTERNAL_EVENTS.includes(type)) fail('Unknown event');
    const data = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
    const safe = Object.fromEntries(Object.entries(data).slice(0, 12).map(([k, v]) => [String(k).slice(0, 40), typeof v === 'string' ? clean(v) : typeof v === 'number' || typeof v === 'boolean' || v === null ? v : clean(JSON.stringify(v))]));
    return change(() => {
      if (safe.outboxId != null) {
        const seen = db.prepare("SELECT seq FROM audit_events WHERE room='operator' AND type=? AND json_extract(payload,'$.outboxId')=?").get(type, safe.outboxId);
        if (seen) return { ok: true, event: seen.seq, already: true };
      }
      return { ok: true, event: audit.event('operator', null, type, { ...safe, by: op }) };
    });
  }
  /** null when this player may start new bets in this game at this table, else { code, message } */
  function check({ game, room = null, player = null }) {
    if (!any) return null;
    if (player && db.prepare('SELECT 1 FROM operator_player_blocks WHERE player=?').get(player)) return { code: 'player_blocked', message: MESSAGES.player };
    const off = db.prepare("SELECT 1 FROM operator_game_switches WHERE game=? AND (scope='*' OR scope=?)").get(game, String(room ?? '').toLowerCase());
    return off ? { code: 'game_off', message: MESSAGES.game(game) } : null;
  }
  function state() {
    return {
      players: db.prepare('SELECT player, reason, by_user AS by, at FROM operator_player_blocks ORDER BY at DESC').all()
        .map((b) => ({ ...b, name: tableExists('shared_players') ? nameOf(b.player)?.name ?? null : null })),
      games: db.prepare('SELECT game, scope, reason, by_user AS by, at FROM operator_game_switches ORDER BY game, scope').all(),
    };
  }
  // the back office's player list: the most recently seen players first, with whether each is blocked
  function players({ q = '', limit = 50 } = {}) {
    if (!tableExists('shared_players')) return [];
    const like = `%${clean(q).replace(/[%_]/g, '')}%`;
    return db.prepare(`SELECT token AS player, name, room, id, MAX(seen) AS seen FROM shared_players
      WHERE name LIKE ? OR token LIKE ? OR id LIKE ? GROUP BY token ORDER BY seen DESC LIMIT ?`).all(like, like, like, Math.min(200, Math.max(1, Number(limit) || 50)))
      .map((p) => ({ ...p, blocked: Boolean(db.prepare('SELECT 1 FROM operator_player_blocks WHERE player=?').get(p.player)) }));
  }
  return { blockPlayer, liftPlayer, setGame, record, check, state, players, games: wired };
}
