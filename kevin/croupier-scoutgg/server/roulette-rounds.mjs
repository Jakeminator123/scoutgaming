// Shared roulette rounds (Emil 2 Nov): every table (and the demo without a table) runs one round every 35 seconds on the
// server's clock, and everyone at the table sees the same spin, the same number and the same winners. Nobody presses PLAY.
//
// The cycle of round nr (wall-clock grid, so every table and every server agrees without timers):
//   kastAt    = nr · 35 s            Astrid starts the throw clip (the wheel gets its push ~2 s in, the ball ~2.2 s)
//   beslutAt  = kastAt − 1.5 s       the round spins only if someone has bets on the table then; otherwise nothing happens
//                                    and bets placed from now on go to the next round
//   stangerAt = kastAt + 5 s         no more bets: the wheel has turned for ~3 s; the number is drawn here, never before
// The spin, the result and the payout take ~22.5 s from kastAt, so betting is open again ~12.5 s before the next kastAt
// (~17.5 s before its close) and the countdown (the last 15 s before stangerAt) starts ~2.5 s after.
//
// The number is drawn at stangerAt, so nothing the page gets before then (seed, throw clip, previous number) tells it. The
// page plans the ball from the seed towards a neutral pocket and turns the rotor a whole number of pockets while the ball is
// still on the track (js/spel.mjs), so the ball's path is the same for everyone and it lands in the drawn number.
// Bets are play money: the balance lives in the page; the server keeps each guest's bets per round to know whether to spin
// and to list the round's winners. Rounds are advanced lazily, on each request.
import { randomInt } from "node:crypto";
import { BET_BY_ID, WHEEL, LIMITS } from "../public/roulette/js/regler.mjs";

export const PERIOD = 35000, LEAD = 5000, BESLUT = 1500;   // 35 s (Emil 2 nov): ~17,5 s att satsa, nedräkningen hela 15 s
const START_HISTORIK = [32, 4, 19, 0, 26, 11, 7, 30, 15, 8, 23, 5];   // as the page's konfig.mjs
const cents = (v) => Math.round(v * 100);

export function createRouletteRounds({ now = Date.now, rnd = randomInt, period = PERIOD, lead = LEAD, beslut = BESLUT } = {}) {
  const rooms = new Map();
  const kastAt = (nr) => nr * period;
  const aktuell = (t) => Math.floor((t - lead) / period) + 1;           // the first round whose bets are not closed at t

  function rum(key, { kast = 1, limit = LIMITS } = {}) {
    let R = rooms.get(key);
    if (!R) {
      R = { key, kast, limit, historik: [...START_HISTORIK], rundor: new Map(), klar: aktuell(now()) - 1, sistaKast: -1 };
      rooms.set(key, R);
    }
    R.kast = kast; R.limit = limit; R.sett = now();
    return R;
  }
  function runda(R, nr) {
    let r = R.rundor.get(nr);
    if (!r) {
      let kast = 0;
      if (R.kast > 1 && R.sistaKast >= 0) { kast = rnd(0, R.kast - 1); if (kast >= R.sistaKast) kast++; }   // never the same throw twice in a row
      else if (R.kast > 1) kast = rnd(0, R.kast);
      R.sistaKast = kast;
      r = { nr, kastAt: kastAt(nr), beslutAt: kastAt(nr) - beslut, stangerAt: kastAt(nr) + lead, seed: rnd(1, 100001), kast,
        forra: R.klar >= nr - 1 ? R.historik[0] : null, spelas: null, mal: null, insatser: new Map(), vinnare: null };
      R.rundor.set(nr, r);
    }
    return r;
  }
  // everything that has happened up to t: decisions, draws, settlements; old rounds and quiet rooms are dropped
  function framat(R, t) {
    const cur = aktuell(t);
    if (cur - R.klar > 4) R.klar = cur - 2;                             // a quiet room: nothing in between had bets
    for (let nr = R.klar + 1; nr <= cur; nr++) {
      const r = runda(R, nr);
      if (r.forra === null && R.klar >= nr - 1) r.forra = R.historik[0];
      if (t < r.beslutAt) break;
      if (r.spelas === null) r.spelas = r.insatser.size > 0;
      if (t < r.stangerAt) break;
      if (r.spelas && r.mal === null) {
        r.mal = WHEEL[rnd(0, 37)];
        R.historik.unshift(r.mal); R.historik.length = Math.min(R.historik.length, 100);
        r.vinnare = [...r.insatser.values()].map((s) => ({ namn: s.namn, belopp: s.lista.reduce((a, b) => a + (BET_BY_ID[b.id].numbers.includes(r.mal) ? cents(b.amount) * (BET_BY_ID[b.id].payout + 1) : 0), 0) / 100 }))
          .filter((v) => v.belopp > 0).sort((a, b) => b.belopp - a.belopp);
      }
      R.klar = nr;
    }
    runda(R, cur);
    if (R.klar >= cur - 1 && R.rundor.get(cur).forra === null) R.rundor.get(cur).forra = R.historik[0];
    for (const nr of R.rundor.keys()) if (nr < cur - 2) R.rundor.delete(nr);
    for (const [k, x] of rooms) if (t - x.sett > 15 * 60000) rooms.delete(k);
    return cur;
  }
  // a round as the page sees it: the number and the winners only once betting has closed
  function publik(r, t, gast) {
    const stangd = t >= r.stangerAt;
    return { nr: r.nr, kastAt: r.kastAt, beslutAt: r.beslutAt, stangerAt: r.stangerAt, seed: r.seed, kast: r.kast, forra: r.forra,
      spelas: r.spelas, spelare: r.insatser.size,
      mal: stangd ? r.mal : null, vinnare: stangd && r.vinnare ? r.vinnare.slice(0, 60) : null, antalVinnare: stangd && r.vinnare ? r.vinnare.length : null,
      mina: gast && r.insatser.get(gast) ? r.insatser.get(gast).lista : [] };
  }

  /** The table's state for one guest: the previous and the current round, the history and the server's clock. */
  function lage(key, gast, opt) {
    const R = rum(key, opt), t = now(), cur = framat(R, t);
    return { nu: t, period, lead, rundor: [cur - 1, cur].map((nr) => R.rundor.get(nr)).filter(Boolean).map((r) => publik(r, t, gast)), historik: R.historik.slice(0, 100) };
  }

  /** A guest's bets for the open round (the whole list each time; an empty list takes them back). Throws on invalid bets.
   *  stanger: when the page believes betting closes; a list that arrives after that is refused (it never slips into the
   *  next round behind the player's back). */
  function satsa(key, gast, { namn, insatser, stanger }, opt) {
    if (!gast) throw Error("No guest");
    if (!Array.isArray(insatser) || insatser.length > 160) throw Error("Invalid bets");
    const R = rum(key, opt), L = R.limit, t = now();
    if (Number.isFinite(stanger) && t > stanger + 250) { const e = Error("Betting is closed"); e.stangd = true; throw e; }
    const lista = [], per = new Map();
    for (const b of insatser) {
      const id = String(b?.id ?? ""), amount = Math.round(Number(b?.amount) * 100) / 100;
      if (!Object.hasOwn(BET_BY_ID, id) || !Number.isFinite(amount) || amount < L.min) throw Error("Invalid bet");
      per.set(id, (per.get(id) ?? 0) + amount);
      if (per.get(id) > L.maxPerBet) throw Error(`Max ${L.maxPerBet} per bet`);
    }
    for (const [id, amount] of per) lista.push({ id, amount });
    const tot = lista.reduce((a, b) => a + b.amount, 0);
    if (tot > L.maxTotal) throw Error(`Max ${L.maxTotal} per round`);
    let nr = framat(R, t), r = runda(R, nr);
    if (t >= r.beslutAt && r.spelas === false) { nr += 1; r = runda(R, nr); }   // this round does not spin: the next one
    const n = String(namn ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 18) || "Guest";
    if (lista.length) r.insatser.set(gast, { namn: n, lista, tot }); else r.insatser.delete(gast);
    return { nu: t, nr, stangerAt: r.stangerAt, antal: lista.length };
  }

  return { lage, satsa, _rooms: rooms };
}
