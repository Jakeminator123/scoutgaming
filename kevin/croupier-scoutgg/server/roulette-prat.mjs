// The dealer talks on her own (Emil 2 Nov): no recorded lines, every line made by the model and said with her voice and
// lip sync (roulette-lipsync.mjs tal), to everyone at the table:
//   - the round's line (roulette-chat.mjs prat): after a round someone at the table bet on (every round spins since Emil
//     10 Nov; a spin nobody bet on is only called by the number, js/spel.mjs ropa), when a player came out ahead (she
//     congratulates them by name) or the zero or the same number twice stands out. Said when the picture is back on her
//     (~21 s after the throw clip starts). Before 18 Nov she commented on every round; a round nobody won had little to
//     say ("the wheel seems to prefer red tonight"), and her own subject now starts there instead (the knob rundreplik:
//     "alltid" gives a line after every round).
//   - the show (Emil 13 and 18 Nov, show-director.mjs): an AUTHOR writes her next subject ahead of time, the whole of it
//     (roulette-chat.mjs amne), and this PLAYER says it in ONE SWEEP in the gap between the winners and the next "No
//     more bets". A subject cut in two by a spin is spoilt (the set-up before the throw, the point 40 s later), so: short
//     lines, as many as the gap holds (the author is told how many, and how many words in all, once the ball is thrown,
//     when the server knows whether the round's line comes first), and a subject that does not fit waits for the next
//     gap. Only a story the gap is too short for is told in two halves with the throw between them (a hook, then the rest).
//     Emil 18 Nov (evening): "she must be able to talk in the clip where she throws the ball", and "many lines one after
//     the other on a subject, then quiet for a while until the next one, as the new blackjack". So the lines of a sweep
//     follow each other half a second apart (svepAndning_s; her mouth is laid on whatever clip the table shows, so the
//     length of the idle clips does not matter), the sweep is laid to END just before "No more bets" moves her mouth
//     (she talks while she throws: the lip sync gives the span, roulette-lipsync.mjs spann), and the spin is the quiet
//     before her next subject (amnespaus_s).
//     One subject at a time: the chat first (a message with something to build on becomes her subject), else the subject
//     she is on to its end, else a story the chat cut off, else something new from the mix.
// Only for active players (Emil 2 Nov): someone at the table placed a bet or wrote in the chat within 5 min; a page left
// open is not a player, so a forgotten tab never costs tokens or GPU. And only while her lip sync is up (a worker is warm):
// without it she stays quiet rather than fill the chat with text.
// Driven by the round polls (tick), no timers of its own. The knobs: server/show/roulette.json (docs/SHOW.md).
import { installningar, paus, pausSpann, amnespaus, taltid, tradSpann, antalOrd, slutarMedFraga, utanNamn, FRAGESORTER } from './show-director.mjs';
const RODA = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const farg = (n) => (n === 0 ? "green" : RODA.has(n) ? "red" : "black");
const SPELAD_TILL = 21_000;      // ms after kastAt: the picture is back on her and the winners are shown (spel.mjs tVinst)
const FORE_UTROP = 2_700;        // without the lip sync's spans: a line of hers ends this long after a throw at the latest ("No more bets" is kept free from 3 s after it, roulette-lipsync.mjs FRI)
const MARGINAL = 800;            // a sweep ends this long before "No more bets" moves her mouth
const FRAMFOR = 7_000;           // a line of hers is ordered this long ahead (Emil 3 Nov: every page gets time to let a gesture end and have the mouth)
const TYST_EFTER_CHATT = 8_000;  // her own line waits this long after a chat message (her answer to it comes in between)
const AKTIV_MS = 300_000;        // a player is active 5 min after a bet or a chat message (Emil 2 Nov), an open page is not
const PARKERAD_HOGST = 150_000;  // a story cut off by the chat is picked up again within this, or not at all
const DEFAULT_NAME = /^(guest|visitor|player|friend|newcomer|regular)\s*\d+$/i;

/** What stands out in the history (newest first): a run of one colour, odd/even or high/low, a number again, zero. */
export function monster(h) {
  if (!h?.length) return null;
  const n = h[0], ut = [];
  const run = (f) => { let k = 0; while (k < h.length && h[k] !== 0 && f(h[k]) === f(n)) k++; return k; };
  if (n === 0) ut.push("zero came up");
  else {
    const c = run(farg); if (c >= 3) ut.push(`${farg(n)} ${c} times in a row`);
    const o = run((x) => x % 2); if (o >= 4 && c < 3) ut.push(`${n % 2 ? "odd" : "even"} ${o} times in a row`);
    const l = run((x) => x <= 18); if (l >= 4 && c < 3 && o < 4) ut.push(`${n <= 18 ? "low (1-18)" : "high (19-36)"} ${l} times in a row`);
  }
  const igen = h.slice(1, 12).indexOf(n);
  if (igen >= 0) ut.push(igen === 0 ? `${n} twice in a row` : `${n} again, it also came ${igen + 1} rounds ago`);
  return ut.length ? ut.join("; ") : null;
}

/**
 * The gap a sweep of hers goes in, from `fran` on: it starts when the picture is back on her after a throw and ends when
 * the next throw's "No more bets" is near. kast: the throws' times (ms). spann: the spans the lip sync keeps free
 * ([from, to] ms), when it gives them: then the gap runs on over the throw until "No more bets" moves her mouth (~4.7 s
 * after the throw starts). → { fran, till }
 */
export function lucka(kast, fran, spann = null) {
  const k = [...kast].sort((a, b) => a - b);
  let f = fran;
  for (const x of k) if (f > x + FORE_UTROP - 4_000 && f < x + SPELAD_TILL + 300) f = x + SPELAD_TILL + 300;   // (a start within 4 s of "No more bets" is no start)
  const nasta = k.find((x) => x + FORE_UTROP > f);
  let till = nasta != null ? nasta + FORE_UTROP : f + 17_000;
  if (spann && nasta != null) { const u = spann.map(([a]) => a).filter((a) => a > nasta && a < nasta + 8_000).sort((a, b) => a - b)[0]; if (u != null) till = Math.max(till, Math.min(u, nasta + 5_000) - 200); }
  return { fran: f, till };
}

export function createRoulettePrat({ chat, lip, cfg = () => installningar('roulette'), log = console.log, random = Math.random, now = Date.now }) {
  if (!chat?.prat || !lip?.tal) return null;
  const bord = new Map();
  // the worker connected and approved (roulette-lipsync.mjs redo, the loading screen's test); a lip without it: connected
  const redo = () => (lip.redo ? lip.redo() : lip.ready());
  const tab = (key) => bord.get(key) ?? bord.set(key, { sedda: new Map(), chatt: 0, gjorda: new Set(), igang: false,
    // the show: the lines written and not yet ordered (ko), those ordered and not yet begun (planerade), the sweep being
    // ordered, the story a conversation cut off, a conversation to write, her questions, the pause before her next sweep
    ko: [], planerade: [], svep: null, skriver: false, skrivTidigast: 0, parkerad: null, samtal: null, sistFraga: 0, fragaVid: 0, obesvarade: 0, vanta: 0, pausMs: 2_000, egetSlut: 0, amnesMs: 0, tur: [], typer: [], sist: null }).get(key);
  const andning = (c) => Math.round((c.svepAndning_s ?? 0.5) * 1000);   // between two lines of one sweep
  const raknad = (text) => Math.round(taltid(antalOrd(text)) * 1.08);   // a line's length counted from its words (when her voice is not made yet), a little long

  // the slowest active player's time per mouth piece (ms, their pages measure it)
  const styckMax = (key) => { const B = tab(key); return Math.max(0, ...[...B.sedda.values()].filter((v) => now() - v.at < 12_000 && now() - (v.aktiv ?? 0) < AKTIV_MS).map((v) => v.styck ?? 0)); };
  // a welcome or the round's line: made and said at once (chat.prat)
  async function sag(key, kind, facts, opt) {
    const B = tab(key);
    B.igang = true;
    try {
      const r = await chat.prat({ tableId: key, kind, facts, lang: opt.lang ?? "en" });
      // the slowest active player's time per mouth piece (slow internet): the lead is laid for them, so everyone hears it a
      // little later and all with the mouth in time
      const styck = styckMax(key);
      if (r?.text) await lip.tal({ key, text: r.text, kind, lang: opt.lang ?? "en", startAt: opt.startAt ?? 0, round: opt.round ?? null, styck });
    } catch (e) { log(`roulette prat: ${e.message}`); }
    // (the round's line belongs to the game: it does not start the pause before her next subject over again, else a table
    // where someone wins every round would never hear a subject)
    finally { B.igang = false; if (kind !== 'resultat') B.egetSlut = Math.max(B.egetSlut, lip.ledig(key)); }
  }
  // a line of hers has begun: it is said (the table's chat and her own latest lines), its subject has begun
  function bekrafta(key, B, r, gaster) {
    if (!r.trad.borjad) { r.trad.borjad = true; B.typer.push(r.typ); B.typer = B.typer.slice(-12); chat.borjat?.({ tableId: key, amne: r.trad.amne, gaster }); }
    r.trad.sagda.push(r.say);
    chat.sagt?.({ tableId: key, text: r.say });
    if (r.till) B.tur = [...B.tur.filter((n) => n !== r.till), r.till];
    if (r.fraga) { B.sistFraga = now(); B.fragaVid = now(); }
    // a story told only to its hook (the author gave no second half): the rest is written when the first half is said
    if (r.trad.halv && r.nr === r.av) { r.trad.halv = false; B.parkerad = { trad: r.trad, vid: now() }; }
  }

  // The author: her next subject when nothing written is left, for the gap after the throw that is spinning now. How
  // many lines the gap holds is known once the round's line is ordered (or it is known that none comes).
  function skriv(key, B, s, aktiva, c, t, opt, cur) {
    if (!chat.amne || B.skriver || B.igang || t < B.skrivTidigast) return;
    const kvar = B.ko.length;
    if (!B.samtal && kvar > 0) return;
    // a round is spinning and its line is not decided yet: wait (the gap depends on it)
    if (s.rundor.some((r) => r.kastAt <= t && t < r.kastAt + SPELAD_TILL && r.spelare && !B.gjorda.has(r.nr))) return;
    const a = andning(c), snitt = taltid(Math.round((c.repliklangd.min + c.repliklangd.max) / 2));
    // a NEW subject waits the subject's pause after the last thing she said herself (the knob amnespaus_s): with a long
    // pause not every round gets a subject
    const nytt = !B.samtal && !B.parkerad && B.amnesMs > 0 && B.sist;
    const borjan = Math.max(lip.ledig(key) + B.pausMs, t + FRAMFOR + 2_500, B.vanta, nytt ? B.egetSlut + B.amnesMs : 0), L = lucka(s.rundor.map((r) => r.kastAt), borjan, lip.spann?.(key, cur ?? null));
    if (s.rundor.some((r) => r.kastAt > t && L.fran > r.kastAt)) return;   // the gap after a throw still to come: written when the ball is thrown
    // how many lines of average length the gap holds (perRunda: at most so many), and the words they may have in all
    const rumMs = L.till - L.fran - MARGINAL, rum = Math.min(c.perRunda ?? 4, Math.floor((rumMs + a) / (snitt + a)));
    const ordMax = Math.max(4, Math.floor(((rumMs - (rum - 1) * a) / 1000 - 0.3 * rum) * 2.44 / 1.08));
    if (rum < (B.samtal ? 1 : 2)) return;                               // too little is left of this gap: the next one
    const sam = B.samtal, park = B.parkerad;
    const fragaOk = t - B.sistFraga >= c.fragaVar_s * 1000 * (1 + Math.min(B.obesvarade, 3)) && t >= B.vanta;
    const medNamn = new Map(aktiva.filter(([, x]) => x.namn && !DEFAULT_NAME.test(x.namn)).map(([g, x]) => [x.namn, g]));
    B.skriver = true;
    chat.amne({ tableId: key, lang: opt.lang ?? "en", cfg: c, kvar, samtal: sam, perRunda: rum, ordMax,
      parkerad: park ? { sagda: [...park.trad.sagda], lore: park.trad.lore ?? null, utanUpptakt: Boolean(park.utanUpptakt) } : null,
      forraTyper: B.typer.slice(-2), spelare: B.tur.filter((n) => medNamn.has(n)).map((n) => ({ namn: n, guest: medNamn.get(n) })),
      onamngivna: aktiva.length - medNamn.size, kvallen: s.historik?.length ? `Last numbers, newest first: ${s.historik.slice(0, 8).map((n) => `${n} ${farg(n)}`).join(', ')}.` : null,
      sticker: [], mellanRundor: false, fragaOk, forra: (B.ko.at(-1) ?? B.sist)?.say ?? null,
    }).then((r) => {
      if (!r) return;
      if (B.samtal !== sam) return;                                     // the chat brought a new subject meanwhile: this one is never said
      if (sam) B.samtal = null;
      if (!r.rader?.length) { B.skrivTidigast = now() + 4_000; if (r.fel) log(`roulette prat: ämnet blev inte skrivet (${r.fel})`); return; }
      if (r.upptar) B.parkerad = null;
      const trad = r.upptar ? park.trad : { typ: r.typ, sagda: [], lore: r.lore ?? null, amne: r };
      // a story in two halves: the lines before the throw, and those after it
      if (!r.upptar && r.typ === 'historia' && r.rader.length <= rum && tradSpann('historia', c.tradlangd, rum).b > rum) trad.halv = true;
      const av = trad.sagda.length + r.rader.length, del0 = r.upptar ? (trad.del ?? 0) + 1 : 0;
      r.rader.forEach((x, i) => {
        const sist = i === r.rader.length - 1;
        B.ko.push({ trad, typ: r.typ, nr: trad.sagda.length + i + 1, av, del: del0 + Math.floor(i / rum), say: x.say, till: x.till ?? null, fraga: sist && FRAGESORTER.includes(r.typ) && slutarMedFraga(x.say) });
      });
      trad.del = B.ko.at(-1).del;
      log(`roulette prat [${key}]: ${r.upptar ? 'historien tas upp igen' : r.typ} skrivet, ${r.rader.length} repliker (rum för ${rum}) på ${r.ms} ms${r.ide ? ` (${r.ide})` : ''}`);
    }).catch((e) => { B.skrivTidigast = now() + 4_000; log(`roulette prat: ${e.message}`); }).finally(() => { B.skriver = false; });
  }

  // The player: the lines of a sweep one after the other, a breath apart, ordered ahead (the mouth's lead) and only when
  // the whole sweep ends before the next "No more bets"; else it waits for the next gap.
  function spela(key, B, s, c, t, opt, cur) {
    if (B.igang || !B.ko.length || t - B.chatt < TYST_EFTER_CHATT) return;
    const rad = B.ko[0], a = andning(c), fri = lip.ledig(key);
    if (fri > t + 19_000) return;                                        // (the lip sync takes no line that far ahead)
    if (!B.svep || B.svep.trad !== rad.trad || B.svep.del !== rad.del) {
      const block = B.ko.filter((x) => x.trad === rad.trad && x.del === rad.del);
      // her voice for the whole sweep first: only the voice says how long a line is (counted from its words, the sweep
      // ended 5 s before "No more bets" on staging 18 Nov), and the sweep is laid from its end
      if (lip.rostFore && block.some((x) => x.durMs == null)) {
        B.igang = true;
        // one voice at a time; a voice that does not come leaves the line's length counted from its words
        // (rostFore, not rost: the lip sync's rost(id, q) is the voice for the pages. 18 Nov the first version asked that
        // one, got nothing, and every sweep was laid from counted lengths, 2-3 s too early)
        (async () => {
          for (const x of block) {
            if (x.durMs != null) continue;
            const pcm = await lip.rostFore(x.say, opt.lang ?? "en").catch(() => null);
            x.pcm = pcm; x.durMs = pcm ? Math.round(pcm.length / 48) : raknad(x.say);
            if (!pcm) log(`roulette prat [${key}]: rösten kom inte i förväg, replikens längd räknas ur orden (${x.say.slice(0, 40)})`);
          }
        })().catch((e) => log(`roulette prat: ${e.message}`)).finally(() => { B.igang = false; });
        return;
      }
      const langd = block.reduce((sum, x) => sum + (x.durMs ?? raknad(x.say)), 0) + a * (block.length - 1);
      const nytt = B.amnesMs > 0 && B.sist && !rad.trad.borjad && rad.typ !== 'samtal' && !B.planerade.some((p) => p.r.trad === rad.trad);
      const borjan = Math.max(fri + B.pausMs, t + FRAMFOR, B.vanta, nytt ? B.egetSlut + B.amnesMs : 0), L = lucka(s.rundor.map((r) => r.kastAt), borjan, lip.spann?.(key, cur ?? null));
      const behov = langd + MARGINAL;
      if (L.fran - t > 24_000) return;
      if (L.fran + behov > L.till && langd <= 23_000) return;          // it does not fit before "No more bets": the next gap (a sweep no gap holds is said as it comes)
      // the sweep ends just before "No more bets": she talks while she throws, and the quiet comes before her subject
      B.svep = { trad: rad.trad, del: rad.del, nasta: Math.max(L.fran, L.till - behov), till: L.till };
    }
    const start = Math.max(B.svep.nasta, t + FRAMFOR, B.vanta), dur = rad.durMs ?? raknad(rad.say);
    if (start - t > 24_000) return;
    // something came in between (an answer in the chat): the line would run into "No more bets", so it waits for the next gap
    if (start + dur > B.svep.till + 300 && dur <= 23_000) { B.vanta = Math.max(B.vanta, B.svep.till); B.svep = null; return; }
    B.ko.shift();
    B.igang = true;
    const pcm = rad.pcm ?? null; rad.pcm = null;                         // (the voice is kept only until the line is ordered)
    lip.tal({ key, text: rad.say, kind: "smaprat", lang: opt.lang ?? "en", startAt: start, round: cur ?? null, styck: styckMax(key), pcm }).then((talk) => {
      if (!talk) { B.ko.unshift(rad); B.svep = null; B.vanta = now() + 3_000; return; }   // she would have had to wait too long: later
      if (!rad.trad.bestalld) { rad.trad.bestalld = true; B.amnesMs = amnespaus(c, random); }   // (the pause before the subject after this one)
      B.planerade.push({ r: rad, talk }); B.sist = rad; B.egetSlut = Math.max(B.egetSlut, talk.endAt ?? talk.startAt + taltid(antalOrd(rad.say)));
      const mer = B.ko[0] && B.ko[0].trad === rad.trad && B.ko[0].del === rad.del;
      if (mer && B.svep) B.svep.nasta = (talk.endAt ?? talk.startAt + taltid(antalOrd(rad.say))) + a;
      else { B.svep = null; B.pausMs = paus(c.pratmangd, random); }
    }).catch((e) => { B.ko.unshift(rad); B.svep = null; log(`roulette prat: ${e.message}`); }).finally(() => { B.igang = false; });
  }

  return {
    /** A guest has the game open (a round poll). Not activity: a page left open for days never makes her talk. */
    sedd(key, guest, styck = 0) {
      if (!guest) return;
      const B = tab(key), g = B.sedda.get(guest) ?? { aktiv: 0, namn: null };
      B.sedda.set(guest, { ...g, at: now(), styck });
    },
    /** A guest did something (a bet, a chat message), with the name they play under: active for 5 min (Emil 2 Nov). */
    aktiv(key, guest, namn = null) {
      if (!guest) return;
      const B = tab(key), g = B.sedda.get(guest) ?? { namn: null };
      B.sedda.set(guest, { ...g, at: now(), aktiv: now(), namn: namn || g.namn || null });
    },
    /** Someone chatted: her own line waits (her answer comes in between). */
    chattat(key) { tab(key).chatt = now(); },
    /**
     * She has answered in the shared chat (roulette-bordchatt.mjs). namn: the player she answered (null: several); text:
     * what they wrote; svar: what she said; more: the chat's brain found something to stay on.
     * A message with something to build on becomes her subject: what was written is dropped, a story she was in the middle
     * of waits. A laugh or a short answer gets its answer only, and she goes on where she was. An answer of hers that ends
     * on a question: she waits for the reply.
     */
    svarat(key, { namn = null, text = '', svar = '', more = false } = {}) {
      const B = bord.get(key);
      if (!B) return;
      const t = now(), c = cfg();
      B.obesvarade = 0; B.fragaVid = 0; B.pausMs = paus(c.pratmangd, random); B.egetSlut = Math.max(B.egetSlut, lip.ledig(key), t);
      if (slutarMedFraga(svar)) { B.vanta = Math.max(lip.ledig(key), t) + c.svarstid_s * 1000; B.sistFraga = t; return; }
      if (!more || !namn || DEFAULT_NAME.test(namn) || antalOrd(text) < 5) return;   // a few words in the chat are a reaction, not a subject
      const pagaende = B.ko[0]?.trad ?? null;
      if (pagaende?.typ === 'historia' && pagaende.sagda.length > 0) B.parkerad = { trad: pagaende, vid: t };
      B.ko = []; B.svep = null;
      B.samtal = { vem: namn, text, svar };
    },
    /** The shared chat (Emil 5 Nov, roulette-bordchatt.mjs): the names of the players at the table now, and the slowest
     *  active page's time per mouth piece (her replies are laid for it, as her own lines). */
    namn(key) { const B = bord.get(key), t = now(); return B ? [...B.sedda.values()].filter((v) => t - v.at < 12_000 && v.namn).map((v) => v.namn) : []; },
    styckMax,

    /**
     * A player opened the game (Emil 3 Nov): a join counts as activity once (a worker is warmed by the caller; a tab left
     * open still costs at most 5 min), and she welcomes them by name as soon as a worker is up (at once when one is warm,
     * ~1 min from cold), welcome back when she has met them. Once per guest per 10 min (a reload is not a new guest).
     */
    async valkommen(key, guest, namn, opt = {}) {
      if (!guest) return;
      const B = tab(key), t = now(), g = B.sedda.get(guest) ?? {};
      B.sedda.set(guest, { ...g, at: t, aktiv: t, namn: namn || g.namn || null });
      B.halsade ??= new Map();
      if (t - (B.halsade.get(guest) ?? 0) < 600_000) return;
      B.halsade.set(guest, t);
      // a cold worker: ~1 min (the page's loading screen, Emil 6 Nov, sends this when the player sits down: the worker is
      // then approved already)
      for (let i = 0; i < 50 && !redo(); i++) await new Promise((r) => setTimeout(r, 2000));
      const da = B.sedda.get(guest);
      if (!redo() || !da || now() - da.at > 15_000) return;                       // no worker, or the player left
      while (B.igang) await new Promise((r) => setTimeout(r, 300));                 // another line is being made
      await sag(key, "valkommen", { namn: da.namn, fraga: da.namn, fragaGast: guest }, opt);
      B.pausMs = paus(cfg().pratmangd, random);                                   // her show goes on a breath after the welcome
    },

    /** On every round poll: the round's line when a round has spun, and the show while players are active. */
    tick(key, s, opt = {}) {
      const B = tab(key), t = now();
      for (const [g, v] of B.sedda) if (t - v.at > 60_000 && t - (v.aktiv ?? 0) > AKTIV_MS) B.sedda.delete(g);
      // active players: here now (a poll within 12 s) and a bet or a chat message within 5 min
      const aktiva = [...B.sedda.entries()].filter(([, v]) => t - v.at < 12_000 && t - (v.aktiv ?? 0) < AKTIV_MS), c = cfg();
      if (!aktiva.length || !redo()) return;
      const gaster = aktiva.map(([g]) => g);
      // her lines that were ordered: begun now (said), or taken off the table's track by a chat answer that went first
      // (roulette-lipsync.mjs avboka): those go back to be said after it
      const kvar = lip.bordTal ? new Set(lip.bordTal(key).map((x) => x.id)) : null;
      for (const p of [...B.planerade]) {
        if (p.talk.startAt <= t) { B.planerade = B.planerade.filter((x) => x !== p); bekrafta(key, B, p.r, gaster); }
        else if (kvar && p.talk.id && !kvar.has(p.talk.id)) { const bort = B.planerade.filter((x) => x.talk.startAt >= p.talk.startAt); B.planerade = B.planerade.filter((x) => !bort.includes(x)); B.ko.unshift(...bort.map((x) => x.r)); B.svep = null; break; }
      }
      if (B.fragaVid && t - B.fragaVid > 30_000) { if (B.chatt < B.fragaVid) B.obesvarade++; B.fragaVid = 0; }   // a question nobody answered: the next one waits longer
      const [forra, cur] = [s.rundor.find((r) => r.mal != null && r.spelas), s.rundor.at(-1)];
      // the round that just spun: once, as soon as its number is known (said ~21 s after its throw started)
      if (forra && !B.gjorda.has(forra.nr) && !B.igang) {
        B.gjorda.add(forra.nr);
        if (B.gjorda.size > 20) B.gjorda.delete(B.gjorda.values().next().value);
        // nobody bet on it: nothing to say about it; a worker that came up after it: too late to say it in time
        if (forra.spelare && t <= forra.kastAt + SPELAD_TILL - 3_000) {
          // only players who came out ahead this round are congratulated (Emil 3 Nov): a hit that paid back less than the
          // player bet in all is no win
          const ahead = (forra.vinnare ?? []).filter((v) => (v.netto ?? v.belopp) > 0);
          const vinnare = ahead.map((v) => v.namn).filter(Boolean), mon = monster(s.historik);
          // Emil 18 Nov: a line only when someone won or the zero or a number twice in a row stands out
          if (c.rundreplik === 'alltid' || (c.rundreplik && (ahead.length || /zero came up|twice in a row/.test(mon ?? '')))) {
            sag(key, "resultat", { nummer: forra.mal, farg: farg(forra.mal), vinnare, antalVinnare: ahead.length, monster: mon }, { ...opt, startAt: forra.kastAt + SPELAD_TILL, round: cur });
            return;
          }
        }
      }
      if (!pausSpann(c.pratmangd)) return;
      // the named players here now, in the order she turns to them: new ones first, the one she just talked to last
      const namn = [...new Set(aktiva.map(([, x]) => x.namn).filter((n) => n && !DEFAULT_NAME.test(n)))];
      B.tur = [...namn.filter((n) => !B.tur.includes(n)), ...B.tur.filter((n) => namn.includes(n))];
      // a line to a player who has left: the name is taken out where it only called for attention, else the subject is dropped
      for (const r of [...B.ko]) {
        if (!B.ko.includes(r) || !r.till || namn.includes(r.till)) continue;
        const ny = r.typ !== 'spelarna' && r.typ !== 'samtal' ? utanNamn(r.say, r.till) : null;
        if (ny) { r.say = ny; r.till = null; } else B.ko = B.ko.filter((x) => x.trad !== r.trad);
      }
      if (B.parkerad && t - B.parkerad.vid > PARKERAD_HOGST) B.parkerad = null;
      skriv(key, B, s, aktiva, c, t, opt, cur);
      spela(key, B, s, c, t, opt, cur);
    },
    _bord: bord,   // (prov)
  };
}
