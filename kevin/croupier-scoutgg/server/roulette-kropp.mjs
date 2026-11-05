// One Astrid for everyone at a table (Emil 5 Nov: the shared chat). Until then every page chose its own idle clips at
// random, so her body differed from screen to screen: a reply could only be laid on the asker's own clips, and a line to the
// whole table had to wait 6.5 s for every page to settle in a calm clip. Now the server lays one chain of clips per table on
// its own clock and every page follows it (js/vila.mjs folj): the same clip at the same moment on every screen, the throw
// where the round says, and her talk (replies and her own lines) laid on exactly those frames.
//
// The chain is laid ahead (HORISONT) by the same rules the pages used (js/kedja.mjs, js/vila.mjs):
//   - a clip never repeats the one before, and one played recently weighs little (all clips go round)
//   - no gesture spans a moment when she may throw (the round's kastAt while bets can still come in time for it, and just
//     after the close while a late bet can still come): only calm clips there, which the throw cuts (js/spel.mjs R.lugn)
//   - a throw that will happen (decided, or bets on the table before the decision) is in the chain: the calm clip is cut at
//     kastAt, the throw clip, then "No more bets"'s calm clip from 350 ms before the throw clip ends (js/spel.mjs vilaIgen;
//     not after a late throw: then it is said in the throw clip), then only calm clips until the winners are shown
//   - while she talks only calm clips (where the chain is still free to change)
// What lies within LAS from now never changes (a page loads its next clip when the current one starts, so it must know it a
// clip ahead), nor anything a talk was laid on; only the part after a throw that is not yet decided can, when the round is
// decided, and the talks over it get a new map from there (roulette-lipsync.mjs omkarta).
//   kedja(key, rundor)          -> { kedja: [{fil, startAt, endAt, kast?, sen?, nr?}], andrad: ms | null }
//   prata(key, fran, till, rundor) -> the chain over [fran, till], locked, calm where still free
import { readFileSync } from "node:fs";
import path from "node:path";
import { handling, langd, LUGN, slumpAv } from "../public/roulette/js/kedja.mjs";
import { SEN_KAST } from "./roulette-rounds.mjs";

export const LAS = 7500;           // ms ahead that never changes: the longest clip (5.9 s) and a poll
export const HORISONT = 26_000;    // the chain is laid this far ahead
export const LUGN_EFTER = 22_000;  // calm clips after a throw until the winners are shown (js/spel.mjs tVinst, ~21 s)
export const GLID = 350;           // the throw clip glides into "No more bets" this long before its end (js/spel.mjs vilaIgen)
const FRI_KAST = 100;              // a gesture ends at least this long before a moment she may throw
const VIKT = { vantar: 4, lugn: 4, stol: 3 };   // as js/vila.mjs: other actions (gestures) weigh 2
const farskhet = (sedan) => (sedan === undefined ? 1.6 : sedan < 2 ? 0.05 : sedan < 4 ? 0.3 : sedan < 7 ? 0.8 : 1.3);
const lugn = (f) => LUGN.has(handling(f));

/** The throws the chain must hold and the moments it must keep calm, from the table's rounds at time t (server ms).
 *  kast: [{at, nr, kast, sen}] (decided, or assumed: bets on the table); kritiska: every moment she may throw;
 *  osaker: the moments not yet decided (the chain after them may still change). */
export function kastPlan(rundor, t) {
  const kast = [], kritiska = [], osaker = [];
  for (const U of rundor ?? []) {
    if (!U || U.kastAt == null || U.spelas === false) continue;
    if (U.spelas === true) { kast.push({ at: U.kastAt, nr: U.nr, kast: U.kast ?? 0, sen: Boolean(U.sen) }); kritiska.push(U.kastAt); continue; }
    const sent = U.stangerAt + SEN_KAST;                               // roulette-rounds.mjs: a bet after the decision point
    if (t < U.beslutAt) {
      kritiska.push(U.kastAt); osaker.push(U.kastAt);
      if (U.spelare > 0) kast.push({ at: U.kastAt, nr: U.nr, kast: U.kast ?? 0, sen: false });
    }
    if (t < U.stangerAt) {
      kritiska.push(sent); osaker.push(sent);
      if (t >= U.beslutAt && U.spelare > 0) kast.push({ at: sent, nr: U.nr, kast: U.kast ?? 0, sen: true });
    }
  }
  return { kast: kast.sort((a, b) => a.at - b.at), kritiska, osaker };
}

/**
 * The clips after `forst` until `till`. idle: the idle clips; kastFil(i)/kastDur(i): the throw clips; utrop: the clip of
 * "No more bets" (or null); plan: kastPlan; prat: [[from, to]] spans she talks in; historik: the clips played before
 * (newest last, for the variation); seed: the same seed lays the same chain.
 */
export function lagg({ forst, till, idle, kastFil, kastDur, utrop = null, plan, prat = [], historik = [], seed }) {
  const slump = slumpAv(seed), lugna = idle.filter(lugn), ut = [], spelade = [...historik];
  const sedan = (f) => { const i = spelade.lastIndexOf(f); return i < 0 ? undefined : spelade.length - 1 - i; };
  const valj = (kand) => {
    const v = kand.map((f) => (VIKT[handling(f)] ?? 2) * farskhet(sedan(f))), s = v.reduce((a, b) => a + b, 0);
    let r = slump() * s;
    for (let i = 0; i < kand.length; i++) if ((r -= v[i]) < 0) return kand[i];
    return kand[kand.length - 1];
  };
  const kastEfter = (t) => plan.kast.find((k) => k.at >= t) ?? null;
  const iLugn = (a, b) => plan.kast.some((k) => a < k.at + LUGN_EFTER && b > k.at) || prat.some(([x, y]) => a < y && b > x);
  const fri = (a, b) => !plan.kritiska.some((c) => c > a - 1 && c < b + FRI_KAST) && !iLugn(a, b);
  // the throw at k: its clip, then "No more bets"'s clip (not after a late throw)
  const kasta = (k) => {
    const d = kastDur(k.kast), medUtrop = Boolean(utrop) && !k.sen;
    ut.push({ fil: kastFil(k.kast), startAt: k.at, endAt: k.at + d - (medUtrop ? GLID : 0), kast: true, sen: k.sen, nr: k.nr, ki: k.kast });
    if (medUtrop) { const a = k.at + d - GLID; ut.push({ fil: utrop, startAt: a, endAt: a + langd(utrop) }); spelade.push(utrop); }
  };
  let t;
  {
    const f = { ...forst }, k = kastEfter(f.startAt + 1);
    ut.push(f);
    if (f.kast) {                                                      // a throw already laid: "No more bets"'s clip after it
      t = f.endAt;
      if (utrop && !f.sen && f.endAt < f.startAt + kastDur(f.ki ?? 0) - 1) { ut.push({ fil: utrop, startAt: t, endAt: t + langd(utrop) }); spelade.push(utrop); t += langd(utrop); }
    }
    else if (k && k.at < f.endAt) { f.endAt = k.at; kasta(k); t = ut[ut.length - 1].endAt; }   // a calm clip cut at the throw
    else t = f.endAt;
    if (!f.kast) spelade.push(f.fil);
  }
  for (let n = 0; t < till && n < 400; n++) {
    const forra = ut[ut.length - 1].fil, k = kastEfter(t);
    if (k && k.at <= t + 1) { kasta(k); t = ut[ut.length - 1].endAt; continue; }   // the throw right at this moment
    let kand = idle.filter((f) => f !== forra && (lugn(f) ? true : fri(t, t + langd(f))));
    if (!kand.length) kand = lugna.filter((f) => f !== forra);
    if (!kand.length) kand = lugna.length ? lugna : idle;
    const f = valj(kand), slut = t + langd(f);
    spelade.push(f);
    if (k && k.at < slut) {                                            // a calm clip cut at the throw (a gesture never gets here)
      ut.push({ fil: f, startAt: t, endAt: k.at }); kasta(k); t = ut[ut.length - 1].endAt;
    } else { ut.push({ fil: f, startAt: t, endAt: slut }); t = slut; }
  }
  return ut;
}

const lika = (a, b) => a && b && a.fil === b.fil && a.startAt === b.startAt && a.endAt === b.endAt;

export function createKropp({ idle, kastFil, kastDur, utrop = null, now = Date.now }) {
  if (!idle?.length) return null;
  const bord = new Map();   // key -> { kedja, las, prat: [[a, b]] }
  const tab = (key) => bord.get(key) ?? bord.set(key, { kedja: [], las: 0, prat: [] }).get(key);

  function uppdatera(key, rundor, t) {
    const S = tab(key), plan = kastPlan(rundor, t);
    S.las = Math.max(S.las, t + LAS);
    S.prat = S.prat.filter(([, b]) => b > t - 5000);
    const frys = Math.min(S.las, ...plan.osaker.filter((x) => x > t));
    // nothing new (the same throws, moments and talks as last time): the chain stays as it is and only grows at its end, so
    // every poll sees the same future; news: laid again from where it is no longer fixed
    const sig = JSON.stringify([plan.kast.map((k) => [k.at, k.kast, k.sen]), [...plan.kritiska].sort((a, b) => a - b), S.prat]);
    const levande = S.kedja.length && S.kedja[S.kedja.length - 1].endAt > t - 500;
    if (levande && sig === S.sig) {
      if (S.kedja[S.kedja.length - 1].endAt >= t + HORISONT) return { S, andrad: null };
      const keep = S.kedja.filter((e) => e.endAt > t - 20_000), forst = keep.pop();
      S.kedja = [...keep, ...lagg({ forst, till: t + HORISONT, idle, kastFil, kastDur, utrop, plan, prat: S.prat,
        historik: keep.filter((e) => !e.kast).map((e) => e.fil).slice(-12), seed: `${key}:${forst.startAt}:${forst.fil}` })];
      return { S, andrad: null };
    }
    S.sig = sig;
    // what is kept: up to the fixed point, and never a throw that no longer comes (a bet taken back, a round not spun)
    const giltig = (e) => !e.kast || plan.kast.some((k) => k.at === e.startAt && kastFil(k.kast) === e.fil);
    const keep = [];
    if (levande) for (const e of S.kedja) { if (e.startAt >= frys || !giltig(e)) break; if (e.endAt > t - 20_000) keep.push(e); }
    let forst;
    if (!keep.length) {
      // a table nobody has looked at for a while: a new chain from a calm clip starting now
      const lugna = idle.filter(lugn), f = lugna[Math.floor(slumpAv(`${key}:${t}`)() * lugna.length)] ?? idle[0];
      forst = { fil: f, startAt: t, endAt: t + langd(f) };
    } else {
      forst = { ...keep.pop() };
      // cut at a throw that is laid again from here (it may not come): its own length back
      if (!forst.kast && forst.endAt < forst.startAt + langd(forst.fil)) forst.endAt = forst.startAt + langd(forst.fil);
    }
    const historik = keep.filter((e) => !e.kast).map((e) => e.fil).slice(-12);
    const ny = [...keep, ...lagg({ forst, till: t + HORISONT, idle, kastFil, kastDur, utrop, plan, prat: S.prat, historik, seed: `${key}:${forst.startAt}:${forst.fil}` })];
    // what changed (where a talk's frames may need a new map): the first entry that differs, within what was laid before
    let andrad = null;
    const gamla = new Map(S.kedja.map((e) => [e.startAt, e])), slutGammal = S.kedja.length ? S.kedja[S.kedja.length - 1].endAt : 0;
    for (const e of ny) {
      if (e.startAt >= slutGammal) break;
      const g = gamla.get(e.startAt);
      if (lika(g, e)) continue;
      andrad = Math.max(t, g && g.fil === e.fil ? Math.min(g.endAt, e.endAt) : e.startAt);
      break;
    }
    S.kedja = ny;
    return { S, andrad };
  }

  return {
    /** The table's chain from 2 s ago on (for the pages, every round poll) and where it changed since last time. */
    kedja(key, rundor, t = now()) {
      const { S, andrad } = uppdatera(key, rundor, t);
      return { kedja: S.kedja.filter((e) => e.endAt > t - 2000).map(({ fil, startAt, endAt, kast, sen, nr }) => ({ fil, startAt, endAt, ...(kast ? { kast, sen, nr } : {}) })), andrad };
    },
    /** She talks from `fran` to `till`: calm clips there where the chain is still free, locked from now on. → the chain over it */
    prata(key, fran, till, rundor, t = now()) {
      const S = tab(key);
      S.prat.push([fran, till]);
      uppdatera(key, rundor, t);
      S.las = Math.max(S.las, till);
      return this.over(key, fran - 1000, till);
    },
    /** The chain entries over [fran, till] (as laid now). */
    over(key, fran, till) { return tab(key).kedja.filter((e) => e.endAt > fran && e.startAt < till).map((e) => ({ ...e })); },
    _bord: bord,   // (prov)
  };
}

/** The table chain's clips from the catalogue (the standard dealer, as roulette-lipsync.mjs). */
export function kroppFranKatalog(katalog, publicDir, opt = {}) {
  const d = katalog.dealers[katalog.standard.dealer];
  const idle = d.idle.klipp.filter((f) => !Object.hasOwn(d.idle.uteslutna ?? {}, f));
  const kast = [].concat(d.kast).map((u) => JSON.parse(readFileSync(path.join(publicDir, u), "utf8")));
  return createKropp({ idle, kastFil: (i) => (kast[i] ?? kast[0]).klipp, kastDur: (i) => (kast[i] ?? kast[0]).kontrakt?.durationMs ?? 3750,
    utrop: d.utrop?.klipp ?? null, ...opt });
}
