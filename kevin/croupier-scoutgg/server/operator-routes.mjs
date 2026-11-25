// Back-office routes for the operator controls (operator-controls.mjs, Kevin o1794936117430):
//   GET  /api/operator/state?q=      any BO role: blocked players, games switched off, the player list (search q)
//   POST /api/operator/players       admin/superadmin: { player, action: 'block'|'lift', reason }
//   POST /api/operator/games         admin/superadmin: { game: 'blackjack'|'roulette'|'*' (all games), scope: '*'|<table>, on: bool, reason }
//   POST /api/operator/features      admin/superadmin: { feature: 'perfect-pairs'|'21+3'|'insurance', scope: '*'|<table>, on: bool, reason }
//   POST /api/internal/game-audit/operator-event   server to server (web, GAME_AUDIT_TOKEN on localhost):
//        { type: 'partner.key.revoked'|..., payload, by: { user, role } } appended to the audit chain
// The BO user comes from the existing BO session (bo-session.mjs); the who of every change goes into the audit chain.
import { sameOrigin } from './request-safety.mjs';
import { auditAuthorized } from './audit-access.mjs';

const CHANGE_ROLES = ['admin', 'superadmin'];

export function createOperatorRoutes({ controls, bo, body, json, limit = () => true, address = () => '', auditToken = '', log = console }) {
  async function signedIn(req, res) {
    let who;
    try { who = await bo.user(req.headers); } catch { json(res, 503, { error: 'Sign-in is unavailable. Try again shortly.' }); return null; }
    if (!who) { json(res, 401, { error: 'Sign in to the back office first' }); return null; }
    return who;
  }
  async function input(req, res) {
    try { return await body(req, 4000); } catch (e) { json(res, 400, { error: e.message }); return null; }
  }
  const reply = (res, fn) => {
    try { return json(res, 200, fn()); } catch (e) {
      // only a validation error (operator-controls fail()) carries a status and is the caller's fault (400); anything else -
      // SQLITE_BUSY after the busy timeout, a full disk, I/O - is ours: 500 with a generic text, so web retries (review)
      if (e.status) return json(res, e.status, { error: e.message });
      log.error(`[operator] ${String(e?.code ?? e?.name ?? 'error').slice(0, 40)}: ${String(e?.message ?? e).slice(0, 160)}`);
      return json(res, 500, { error: 'Internal error, try again' });
    }
  };
  /** true when the route was one of these (and has been answered) */
  return async function handle(req, res, route) {
    if (route === 'internal/game-audit/operator-event') {
      if (!auditAuthorized(req, auditToken)) { json(res, 401, { error: 'Internal service authorization required' }); return true; }
      if (req.method !== 'POST') { json(res, 405, { error: 'Use POST' }); return true; }
      const b = await input(req, res); if (!b) return true;
      reply(res, () => controls.record({ type: b.type, payload: b.payload }, b.by));
      return true;
    }
    if (!route.startsWith('operator/')) return false;
    if (req.method === 'GET' && route === 'operator/state') {
      const who = await signedIn(req, res); if (!who) return true;
      const q = new URL(req.url, 'http://localhost').searchParams.get('q') ?? '';
      const canChange = CHANGE_ROLES.includes(who.role);
      // a role that cannot block sees no block-capable identifier: the first 12 characters of the key only (review finding 4)
      const shown = (p) => (canChange ? p : { ...p, player: `${String(p.player).slice(0, 12)}…` });
      reply(res, () => { const st = controls.state(); return { blocked: st.players.map(shown), games: st.games, tables: st.tables, features: st.features, featureList: controls.features, controllable: controls.games, players: controls.players({ q }).map(shown), you: { user: who.user, role: who.role, canChange } }; });
      return true;
    }
    if (req.method !== 'POST' || !['operator/players', 'operator/games', 'operator/features'].includes(route)) { json(res, 404, { error: 'Not found' }); return true; }
    if (!sameOrigin(req)) { json(res, 403, { error: 'Invalid origin' }); return true; }
    const who = await signedIn(req, res); if (!who) return true;
    if (!CHANGE_ROLES.includes(who.role)) { json(res, 403, { error: 'Only an admin can change operator controls' }); return true; }
    if (!limit(address(req))) { json(res, 429, { error: 'Please try again later' }); return true; }
    const b = await input(req, res); if (!b) return true;
    if (route === 'operator/players') {
      if (b.action === 'block') reply(res, () => controls.blockPlayer({ player: b.player, reason: b.reason }, who));
      else if (b.action === 'lift') reply(res, () => controls.liftPlayer({ player: b.player, reason: b.reason }, who));
      else json(res, 400, { error: 'Say block or lift' });
      return true;
    }
    if (route === 'operator/features') { reply(res, () => controls.setFeature({ feature: b.feature, scope: b.scope, on: b.on, reason: b.reason }, who)); return true; }
    reply(res, () => controls.setGame({ game: b.game, scope: b.scope, on: b.on, reason: b.reason }, who));
    return true;
  };
}
