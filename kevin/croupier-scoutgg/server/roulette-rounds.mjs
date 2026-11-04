// Shared roulette rounds: everyone at a table sees the same spin, the same number and the same winners. Nobody presses PLAY.
//
// The cycle (Emil 3 Nov: betting and the spin apart, so it is simple to follow), per table, round after round:
//   oppnarAt                     betting opens; the countdown shows the whole 20 s from here
//   beslutAt = kastAt - 1.5 s    bets on the table now: the round spins and she throws at kastAt
//   kastAt = stangerAt - 5 s     she throws the ball while bets are still open (Emil 3 Nov: as on a real table)
//   (no bets at beslutAt: the countdown still runs to 0 and bets are taken to the last second (Emil 3 Nov); a bet came:
//   she throws just after the close (kastAt = stangerAt + 1 s, the round says sen); none: 20 s more open at once)
//   stangerAt = oppnarAt + 20 s  no more bets: the number is drawn now, never before; Astrid says "No more bets" (in the
//                                calm clip after the throw, made in advance: js/utrop.mjs)
//   next oppnarAt = kastAt + 24 s   the spin, the number, the winners and the payout are done: betting opens again
// Rounds are advanced lazily, on each request.
//
// The page plans the ball from the seed towards a neutral pocket and turns the rotor a whole number of pockets while the
// ball is still on the track (js/spel.mjs), so the ball's path is the same for everyone and it lands in the drawn number.
// Bets are play money: the balance lives in the page; the server keeps each guest's bets per round to know whether to spin
// and to list the round's winners.
import { randomInt } from "node:crypto";
import { BET_BY_ID, WHEEL, LIMITS } from "../public/roulette/js/regler.mjs";

export const BETTING = 20000, LEAD = 5000, BESLUT = 1500, SNURR = 24000, SEN_KAST = 1000;   // Emil 3 nov: 20 s att satsa, kastet 5 s före stängningen; snurret 24 s sedan 4 nov (studsigare kula, vila upp till 16,9 s)
const START_HISTORIK = [32, 4, 19, 0, 26, 11, 7, 30, 15, 8, 23, 5];   // as the page's konfig.mjs
const cents = (v) => Math.round(v * 100);

export function createRouletteRounds({ now = Date.now, rnd = randomInt, betting = BETTING, lead = LEAD, beslut = BESLUT, snurr = SNURR } = {}) {
  const rooms = new Map();

  function rum(key, { kast = 1, limit = LIMITS } = {}) {
    let R = rooms.get(key);
    if (!R) {
      R = { key, kast, limit, historik: [...START_HISTORIK], rundor: new Map(), cur: 0, sistaKast: -1 };
      rooms.set(key, R);
      ny(R, 1, now());
    }
    R.kast = kast; R.limit = limit; R.sett = now();
    return R;
  }
  // round nr, its betting open from oppnarAt
  function ny(R, nr, oppnarAt) {
    let kast = 0;
    if (R.kast > 1 && R.sistaKast >= 0) { kast = rnd(0, R.kast - 1); if (kast >= R.sistaKast) kast++; }   // never the same throw twice in a row
    else if (R.kast > 1) kast = rnd(0, R.kast);
    R.sistaKast = kast;
    const stangerAt = oppnarAt + betting, kastAt = stangerAt - lead;
    const r = { nr, oppnarAt, stangerAt, beslutAt: kastAt - beslut, kastAt, seed: rnd(1, 100001), kast,
      forra: R.historik[0], spelas: null, mal: null, insatser: new Map(), vinnare: null };
    R.rundor.set(nr, r); R.cur = nr;
    return r;
  }
  // everything that has happened up to t: closes, draws, settlements, the next rounds; old rounds and quiet rooms dropped
  function framat(R, t) {
    let r = R.rundor.get(R.cur);
    // a quiet table (nobody bet for a long while): straight to the betting window that is open at t
    if (!r.insatser.size && t - r.stangerAt > 2 * betting) { const n = Math.floor((t - r.oppnarAt) / betting); R.rundor.delete(r.nr); r = ny(R, r.nr, r.oppnarAt + n * betting); }
    for (;;) {
      // bets placed before the decision point: the throw at kastAt (bets that came after it are late: r.sena)
      if (r.spelas === null && t >= r.beslutAt && r.insatser.size > 0 && !r.sena) r.spelas = true;
      if (t < r.stangerAt) break;
      if (r.spelas === null) {                                          // nobody had bet in time for the throw
        r.spelas = r.insatser.size > 0;
        if (r.spelas) { r.kastAt = r.stangerAt + SEN_KAST; r.sen = true; }   // a late bet: she throws just after the close
      }
      if (r.spelas) {
        r.mal = WHEEL[rnd(0, 37)];
        R.historik.unshift(r.mal); R.historik.length = Math.min(R.historik.length, 100);
        // belopp: what the winning bets pay back; netto: that minus all the player bet this round (Emil 3 Nov: she only
        // congratulates a player who came out ahead, not one who bet 1000 and got 500 back)
        r.vinnare = [...r.insatser.values()].map((s) => {
          const ut = s.lista.reduce((a, b) => a + (BET_BY_ID[b.id].numbers.includes(r.mal) ? cents(b.amount) * (BET_BY_ID[b.id].payout + 1) : 0), 0);
          return { namn: s.namn, belopp: ut / 100, netto: (ut - s.lista.reduce((a, b) => a + cents(b.amount), 0)) / 100 };
        }).filter((v) => v.belopp > 0).sort((a, b) => b.belopp - a.belopp);
      }
      // the spin is done: betting opens again; nobody bet: 20 s more at once
      r = ny(R, r.nr + 1, r.spelas ? r.kastAt + snurr : r.stangerAt);
    }
    for (const nr of R.rundor.keys()) if (nr < R.cur - 2) R.rundor.delete(nr);
    for (const [k, x] of rooms) if (t - x.sett > 15 * 60000) rooms.delete(k);
    return R.cur;
  }
  // a round as the page sees it: the number and the winners only once betting has closed
  function publik(r, t, gast) {
    const stangd = t >= r.stangerAt;
    return { nr: r.nr, oppnarAt: r.oppnarAt, kastAt: r.kastAt, beslutAt: r.beslutAt, stangerAt: r.stangerAt, seed: r.seed, kast: r.kast, forra: r.forra,
      spelas: r.spelas, sen: Boolean(r.sen), spelare: r.insatser.size,
      mal: stangd ? r.mal : null, vinnare: stangd && r.vinnare ? r.vinnare.slice(0, 60) : null, antalVinnare: stangd && r.vinnare ? r.vinnare.length : null,
      mina: gast && r.insatser.get(gast) ? r.insatser.get(gast).lista : [] };
  }

  /** The table's state for one guest: the previous and the current round, the history and the server's clock. */
  function lage(key, gast, opt) {
    const R = rum(key, opt), t = now(), cur = framat(R, t);
    return { nu: t, betting, lead, snurr, rundor: [cur - 1, cur].map((nr) => R.rundor.get(nr)).filter(Boolean).map((r) => publik(r, t, gast)), historik: R.historik.slice(0, 100) };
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
    const n = String(namn ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 18) || "Guest";
    const nr = framat(R, t), r = R.rundor.get(nr);                  // the open round (also while the last one spins)
    if (lista.length) r.insatser.set(gast, { namn: n, lista, tot }); else r.insatser.delete(gast);
    if (lista.length && r.spelas === null && t >= r.beslutAt) r.sena = true;   // no throw yet: she throws after the close
    return { nu: t, nr, stangerAt: r.stangerAt, antal: lista.length };
  }

  return { lage, satsa, _rooms: rooms };
}
