// Which clip of a talk's idle chain the table shows now (shared-table.js idleChain, app.js next). Gapless: a clip is
// current from LEAD ms before its start until the next one's lead, so the handover on the previous clip's last frame
// (app.js, 1.5 frames before its end) lands on the next clip and never in a gap where a random idle would start.
// (20 Oct: with a 40 ms gap between clips the handover found nothing, dropped the prepared clip, started a random idle,
// and the interval that cuts random idles then kept killing the chain clip while it loaded.)
export const LEAD = 100;

/**
 * talks: state.talk; now: the table clock (ms); shiftOf(t): ms this viewer started the talk late (flexible answers), or
 * null when it has not started here yet. → {talk, clip, next, shift} or null.
 */
export function chainClipAt(talks, now, shiftOf = () => 0) {
  for (const line of talks ?? []) {
    if (!line.idle?.length) continue;
    const shift = shiftOf(line);
    if (shift === null || shift === undefined) continue;
    // lines that share one chain (shared-table.mjs withIdle: a line at rest goes on with the chain on screen) are one chain:
    // the one laid furthest holds every clip of the others and the ones after them
    const t = line.chain ? talks.filter(o => o.chain?.seed === line.chain.seed && o.idle?.length && shiftOf(o) === shift).reduce((a, b) => (b.idle.at(-1).endAt > a.idle.at(-1).endAt ? b : a), line) : line;
    const at = now - shift;
    let i = -1;
    for (let k = 0; k < t.idle.length; k++) if (at >= t.idle[k].startAt - LEAD) i = k;
    if (i < 0 || at >= t.idle[i].endAt + 40) continue;
    return { talk: t, clip: t.idle[i], next: t.idle[i + 1] ?? null, shift };
  }
  return null;
}

const FPS = 24;
/**
 * A dealer's idle takes laid back to back from `from` to `to` (ms): [{take, startAt, endAt, frames}]. Every take starts
 * and ends on VILA, so the chain joins without a seam and any take can follow it. Deterministic from the seed, weighted
 * like his random idles (vikt), never the same take twice in a row when he has more than one. The same code on the
 * server (a talk's chain, the worker's map) and in every viewer: a longer `to` only extends the same sequence.
 */
/**
 * One of `pool` by weight (vikt, 1 when unset), never the one last picked (by idOf) when there is more than one to choose
 * from (Kevin 21 Oct: never the same clip twice in a row, whatever its weight). rnd: a number in [0, 1).
 */
// Kevin 23 Oct: head movement is rare: a take that turns, glances or nods the head (huvud*, nick*, vrid*, blick*, Mårten's
// glance and smile) never follows another one, and at least HEAD_GAP other takes come between two of them. Only takes
// marked head (dealers.js headMovesRarely: Paow, Astrid 2.0, Mårten) follow the rule; Dragan's are plain idles (Kevin).
export const HEAD_TAKE = /^(huvud|nick|vrid|blick|glance|smile)/;
export const HEAD_GAP = 3;
export const isHead = id => HEAD_TAKE.test(String(id ?? ''));
// sinceHead: takes picked since the last head take (Infinity: none yet). When the gap leaves only the last take, it repeats.
// used: takes marked once already picked in this idle period (Kevin 23 Oct: Dragan's blickhoger once, never again).
export function pickWeighted(pool, last, rnd = Math.random, idOf = x => x.id, { sinceHead = Infinity, used = null } = {}) {
  const open = used ? pool.filter(x => !(x.once && used.has(idOf(x)))) : pool;
  const fresh = open.length ? open : pool;
  const allowed = sinceHead < HEAD_GAP ? fresh.filter(x => !x.head) : fresh;
  const base = allowed.length ? allowed : fresh;
  let cand = base.length > 1 ? base.filter(x => idOf(x) !== last) : base;
  // never twice in a row gives way to a calm take when the only other takes move the head (Astrid 2.0 and Mårten have one)
  if (cand.length && cand.every(x => x.head) && !base.find(x => idOf(x) === last)?.head) cand = base;
  const w = x => (x.vikt > 0 ? x.vikt : 1);
  let r = rnd() * cand.reduce((n, x) => n + w(x), 0), t = cand[cand.length - 1];
  for (const c of cand) if ((r -= w(c)) < 0) { t = c; break; }
  return t;
}

export function layChain(idles, from, to, seed = '', { max = 64 } = {}) {
  const takes = (idles ?? []).filter(i => i?.take && i.frames > 0).map(i => ({ ...i, vikt: i.vikt > 0 ? i.vikt : 1 }));
  if (!takes.length || !(to > from)) return [];
  let h = 2166136261;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const rnd = () => { h = (Math.imul(h ^ (h >>> 15), 2246822519) + 0x9e3779b9) >>> 0; return h / 2 ** 32; };
  const out = [];
  let at = from, last = null, sinceHead = Infinity;
  const used = new Set();   // one chain is one idle period
  while (at < to && out.length < max) {
    const t = pickWeighted(takes, last, rnd, x => x.take, { sinceHead, used });
    sinceHead = t.head ? 0 : sinceHead + 1;
    if (t.once) used.add(t.take);
    const endAt = at + t.frames * 1000 / FPS;
    out.push({ take: t.take, startAt: Math.round(at * 10) / 10, endAt: Math.round(endAt * 10) / 10, frames: t.frames });
    last = t.take; at = endAt;
  }
  return out;
}

// Kevin 20 Oct: while the table waits for a player (hit or stand, insurance) the dealer does not stand still in his
// pose. From the plan's end, back at VILA, his idle takes run as a chain on the table clock (state.waits, from the
// server), the same for every viewer and for the worker's map, until the next take, which the server starts on a clip
// boundary (until). A wait: {from, until|null, seed, takes: [{take, frames, vikt}]}.
const WAIT_MAX = 400;   // clips (~10 min of 1.6 s takes); a longer wait ends on his still

/** The wait's clips that overlap [from, to): the chain is laid from its start, so every caller gets the same clips. */
export function waitClips(wait, from, to) {
  if (!wait || !(to > wait.from)) return [];
  const end = wait.until ? Math.min(to, wait.until) : to;
  return layChain(wait.takes, wait.from, end, wait.seed, { max: WAIT_MAX }).filter(c => c.endAt > from && c.startAt < end);
}

/** The first clip boundary of the wait at or after `at` (ms): where a take may start without a jump in his face. */
export function waitBoundary(wait, at) {
  // a wait put off by a call said on her still (rest, shared-table.mjs): until its first clip she rests on VILA, where a take
  // may start at once
  if (!wait || at <= wait.from) return wait && !wait.rest ? wait.from : at;
  const c = waitClips(wait, at - 1, at + 1).find(c => c.endAt > at);
  return c ? (c.startAt >= at ? c.startAt : c.endAt) : at;
}

/** A talk going on now whose mouth is on his still (no chain of its own): the dealer rests for it, chain or no chain. */
const restingTalk = (talks, now) => (talks ?? []).some(t => !t.idle?.length && now >= (t.kartaStart ?? t.startAt) && now < t.endAt + 300);

/** The wait clip on the table now (same shape as chainClipAt): {talk: 'wait:<seed>', clip, next, shift: 0}, or null. */
export function waitClipAt(waits, now, talks = []) {
  if (restingTalk(talks, now)) return null;
  for (const w of waits ?? []) {
    if (now < w.from - LEAD || (w.until && now >= w.until - LEAD)) continue;
    const clips = waitClips(w, now - 4000, now + 4000);
    let i = -1;
    for (let k = 0; k < clips.length; k++) if (now >= clips[k].startAt - LEAD) i = k;
    if (i < 0 || now >= clips[i].endAt + 40) continue;
    return { talk: { id: 'wait:' + w.seed }, clip: clips[i], next: clips[i + 1] ?? null, shift: 0 };
  }
  return null;
}

/**
 * The idle clip on screen at `at` (ms, table clock) as every page picks it (shared-table.js idleChain: chainClipAt, then
 * waitClipAt), with exact clip boundaries: a talk's chain first, in the order of the room's talks, WHOEVER's talk it is and
 * whether that talk is still being said (its last clip plays out); else the wait's clip; null when the dealer rests (no
 * chain, or a talk said on his still holds the wait off). → {take, startAt, endAt, frames} or null.
 * For the server's map of a line (rorlig-lipsync.mjs kartaFor, body). Kevin 23 Nov (the "21" nobody saw her say, 38 and
 * 51 frames without a mouth; "idle clips are the ones the lip diff is clearly visible"): a line's mouth was mapped on the
 * line's OWN chain (the new wait's clips for a call said after a card), while every page was still showing the chain of
 * a line laid earlier (her table talk, over the wait before the card): the same rule the pages use, here, so the mouth
 * is made for the body they show. A flexible talk is left out: each viewer starts it at its own moment.
 */
export function bodyClipAt(talks, waits, at) {
  for (const line of talks ?? []) {
    if (!line.idle?.length || line.flex) continue;
    const t = line.chain ? talks.filter(o => !o.flex && o.chain?.seed === line.chain.seed && o.idle?.length).reduce((a, b) => (b.idle.at(-1).endAt > a.idle.at(-1).endAt ? b : a), line) : line;
    const c = t.idle.find(x => at >= x.startAt && at < x.endAt);
    if (c) return c;
  }
  if (restingTalk(talks, at)) return null;
  for (const w of waits ?? []) {
    if (at < w.from || (w.until && at >= w.until)) continue;
    const c = waitClips(w, at - 4000, at + 4000).find(x => at >= x.startAt && at < x.endAt);
    if (c) return c;
  }
  return null;
}

/**
 * The idles a dealer rests on when nobody speaks (Kevin 21 Oct: all waiting is calm: the betting countdown, between rounds,
 * hit or stand): the calm takes only (dealers.js calm). A dealer without calm takes keeps all of his. The lively takes
 * (turns of the head, glances, nods, leaning) play only in a chain under speech, where they look natural.
 */
/**
 * Kevin 23 Oct: a phase's own takes dominate it (fas bets: hands clasped while the table bets; fas decide: hands flat or
 * leaning forward while the player decides). Takes of the other phase are left out; the ones of this phase that start on
 * VILA get `share` of the weight picked at VILA, the plain takes (no fas) keep theirs. → the pool, reweighted.
 */
export const PHASE_SHARE = { bets: .32, decide: .7 };
export function phasePool(idles, fas, share = PHASE_SHARE[fas]) {
  const w = i => (i.vikt > 0 ? i.vikt : 1), pool = (idles ?? []).filter(i => !i.fas || i.fas === fas);
  const entry = i => i.fas === fas && (i.from ?? 'vila') === 'vila';
  const plain = pool.filter(i => !i.fas).reduce((n, i) => n + w(i), 0), own = pool.filter(entry).reduce((n, i) => n + w(i), 0);
  if (!plain || !own || !(share > 0 && share < 1)) return pool;
  const k = plain * share / (1 - share) / own;
  return pool.map(i => (entry(i) ? { ...i, vikt: Math.round(w(i) * k * 1000) / 1000 } : i));
}

/**
 * The random idles he may play next while the table bets, from the pose the last one left him in (dealers.js from/to:
 * VILA or the clasped hands). The clasped hands dominate (phasePool bets); a run ends on VILA before the table may need
 * the screen (quietMs; a card cut into it would jump): none starts within 8 s of it, and within 4 s he goes back.
 */
export function bettingIdles(idles, pose = 'vila', quietMs = Infinity) {
  const resting = restingPool(idles);
  let pool = phasePool(resting, 'bets').filter(c => (c.from ?? 'vila') === pose);
  const toVila = pool.filter(c => (c.to ?? 'vila') === 'vila');
  if (quietMs < (pose === 'vila' ? 8000 : 4000) && toVila.length) pool = toVila;
  return pool.length ? pool : resting.filter(c => !c.fas && !c.from && !c.to);
}

export function restingPool(idles) {
  const calm = (idles ?? []).filter(i => i.calm);
  return calm.length ? calm : (idles ?? []);
}

/**
 * The first clip of a chain about to start (a wait, or a talk's chain) within `within` ms, so the player can load it into
 * the hidden video ahead of time; null when none, or when a plan take starts before it (that take needs the element).
 */
export function upcomingChainAt(waits, talks, plan, now, within = 2500, shiftOf = () => 0) {
  const cands = [];
  for (const w of waits ?? []) if (w.from > now && w.from - now < within) { const c = waitClips(w, w.from, w.from + 1)[0]; if (c) cands.push({ talk: { id: 'wait:' + w.seed }, clip: c, shift: 0 }); }
  for (const t of talks ?? []) { if (!t.idle?.length) continue; const shift = shiftOf(t); if (shift === null || shift === undefined) continue; const c = t.idle[0]; if (c.startAt + shift > now && c.startAt + shift - now < within) cands.push({ talk: t, clip: c, shift }); }
  cands.sort((a, b) => (a.clip.startAt + a.shift) - (b.clip.startAt + b.shift));
  const first = cands[0];
  if (!first) return null;
  if ((plan?.steps ?? []).some(s => s.clip && s.startAt > now && s.startAt <= first.clip.startAt + first.shift)) return null;
  return { ...first, next: null };
}
