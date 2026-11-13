// The dealer talks on her own (Emil 2 Nov): no recorded lines, every line made by the model (roulette-chat.mjs prat) and
// said with her voice and lip sync (roulette-lipsync.mjs tal), to everyone at the table:
//   - after every round someone at the table bet on (every round spins since Emil 10 Nov; a spin nobody bet on is only
//     called by the number, js/spel.mjs ropa): she congratulates the winners by name (or says the number with warmth when nobody won),
//     and comments on the action when something stands out (many of one colour in a row, a number again, zero), as
//     something that happened, never as a sign of what comes next (the chat's guards apply). Said when the picture is back
//     on her (~21 s after the throw clip starts).
//   - when there are players at the table but nobody is chatting: a little small talk to herself, or a polite question to a
//     player by name, now and then (every 45-80 s, never during the spin, not within 25 s of a chat message).
// Only for active players (Emil 2 Nov): someone at the table placed a bet or wrote in the chat within 5 min; a page left
// open is not a player, so a forgotten tab never costs tokens or GPU. And only while her lip sync is up (a worker is warm):
// without it she stays quiet rather than fill the chat with text.
// Driven by the round polls (tick), no timers of its own.
import { valjInslag, paus, taltid } from './show-director.mjs';
const RODA = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const farg = (n) => (n === 0 ? "green" : RODA.has(n) ? "red" : "black");
const SPELAD_TILL = 21_000;      // ms after kastAt: the picture is back on her and the winners are shown (spel.mjs tVinst)
// Emil 13 Nov (the show, show-director.mjs): she hosts the table. Her own lines came every 45-80 s, never within 25 s
// of a chat message, and none could start within 6 s of a throw; now the next one starts a breath after the last one
// ended, 8 s after a chat message, and any line that ends before the throw fits (a short one when the throw is near).
const LUGN_FORE = 500;           // a line ends at least this long before a throw (ms)
const TYST_EFTER_CHATT = 8_000;
const AKTIV_MS = 300_000;        // a player is active 5 min after a bet or a chat message (Emil 2 Nov), an open page is not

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

export function createRoulettePrat({ chat, lip, log = console.log, random = Math.random, now = Date.now, valj = valjInslag }) {
  if (!chat?.prat || !lip?.tal) return null;
  const bord = new Map();
  // the worker connected and approved (roulette-lipsync.mjs redo, the loading screen's test); a lip without it: connected
  const redo = () => (lip.redo ? lip.redo() : lip.ready());
  const tab = (key) => bord.get(key) ?? bord.set(key, { sedda: new Map(), chatt: 0, nasta: now() + 6_000, gjorda: new Set(), igang: false, inslag: [] }).get(key);

  // the slowest active player's time per mouth piece (ms, their pages measure it)
  const styckMax = (key) => { const B = tab(key); return Math.max(0, ...[...B.sedda.values()].filter((v) => now() - v.at < 12_000 && now() - (v.aktiv ?? 0) < AKTIV_MS).map((v) => v.styck ?? 0)); };
  async function sag(key, kind, facts, opt) {
    const B = tab(key);
    B.igang = true;
    try {
      const r = await chat.prat({ tableId: key, kind, facts, lang: opt.lang ?? "en" });
      if (r) B.berattar = (r.historia ?? 0) > 0;   // in the middle of a story: the director brings its next part sooner
      // the slowest active player's time per mouth piece (slow internet): the lead is laid for them, so everyone hears it a
      // little later and all with the mouth in time
      const styck = styckMax(key);
      if (r?.text) await lip.tal({ key, text: r.text, kind, lang: opt.lang ?? "en", startAt: opt.startAt ?? 0, round: opt.round ?? null, styck });
    } catch (e) { log(`roulette prat: ${e.message}`); }
    // the next line: a breath after this one has been said (her talk track is free at lip.ledig)
    finally { B.igang = false; B.nasta = Math.max(now(), lip.ledig(key)) + paus(random); }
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
    /** Someone chatted: her small talk waits. */
    chattat(key) { tab(key).chatt = now(); },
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
      B.nasta = Math.max(B.nasta, Math.max(now(), lip.ledig(key)) + paus(random));   // her show goes on a breath after the welcome
    },

    /** On every round poll: the round's line when a round has been settled, small talk when the table is quiet. */
    tick(key, s, opt = {}) {
      const B = tab(key), t = now();
      for (const [g, v] of B.sedda) if (t - v.at > 60_000 && t - (v.aktiv ?? 0) > AKTIV_MS) B.sedda.delete(g);
      // active players: here now (a poll within 12 s) and a bet or a chat message within 5 min
      const aktiva = [...B.sedda.values()].filter((v) => t - v.at < 12_000 && t - (v.aktiv ?? 0) < AKTIV_MS);
      if (!aktiva.length || !redo() || B.igang) return;
      const [forra, cur] = [s.rundor.find((r) => r.mal != null && r.spelas), s.rundor.at(-1)];
      // the round that just spun: once, as soon as its number is known (said ~21 s after its throw started)
      if (forra && !B.gjorda.has(forra.nr)) {
        B.gjorda.add(forra.nr);
        if (B.gjorda.size > 20) B.gjorda.delete(B.gjorda.values().next().value);
        if (!forra.spelare) return;                                    // nobody bet on it: nothing to say about it
        if (t > forra.kastAt + SPELAD_TILL - 3_000) return;           // too late to say it in time (a worker came up after it)
        // only players who came out ahead this round are congratulated (Emil 3 Nov): a hit that paid back less than the
        // player bet in all is no win
        const ahead = (forra.vinnare ?? []).filter((v) => (v.netto ?? v.belopp) > 0);
        const vinnare = ahead.map((v) => v.namn).filter(Boolean);
        sag(key, "resultat", { nummer: forra.mal, farg: farg(forra.mal), vinnare, antalVinnare: ahead.length, monster: monster(s.historik) },
          { ...opt, startAt: forra.kastAt + SPELAD_TILL, round: cur });
        B.nasta = Math.max(B.nasta, forra.kastAt + SPELAD_TILL + 3_000);   // (sag sets it for real when the line has been said)
        return;
      }
      // small talk: players here, nobody chatting, she is free, and it starts (7 s from now, below) outside every spin
      // (Emil 10 Nov: every round spins, so the time between the winners and the next throw is the only room for it)
      // (7 s ahead, as before: every page gets time to let a gesture end and settle in a calm clip)
      const harSpelare = aktiva.length > 0, start = Math.max(t + 7_000, lip.ledig(key) + 1500);
      if (!harSpelare || t < B.nasta || t - B.chatt < TYST_EFTER_CHATT || lip.ledig(key) > t + 5_000) return;
      // the room before the next throw decides the line's length: a full segment, a short one, or none (she is on the
      // wheel until the winners are shown)
      const iSnurr = s.rundor.some((r) => start > r.kastAt - 4_000 && start < r.kastAt + SPELAD_TILL + 2_500);
      if (iSnurr) return;
      const kommande = Math.min(Infinity, ...s.rundor.filter((r) => r.kastAt > start).map((r) => r.kastAt));
      const rum = kommande - LUGN_FORE - start;
      const medNamn = [...B.sedda.entries()].filter(([, v]) => t - v.at < 12_000 && t - (v.aktiv ?? 0) < AKTIV_MS && v.namn);
      // the show's next segment (show-director.mjs): never the one just done
      const val = valj({ senaste: B.inslag, namngivna: medNamn.length, kort: rum < taltid(20), oppen: B.berattar, random });
      if (taltid(val.ord) > rum) return;                                 // not even a short line fits before the throw
      B.nasta = t + 20_000;   // (sag sets it for real when the line has been said; this only keeps the next poll out)
      const { inslag, ord } = val;
      B.inslag.unshift(inslag); B.inslag.length = Math.min(B.inslag.length, 12);
      const namn = [...new Set(aktiva.filter((v) => v.namn).map((v) => v.namn))];
      // a question goes to one of them by name: her memory of that guest goes with it (roulette-chat.mjs prat), so she
      // never asks again what they already told her
      const vald = inslag === 'fraga' ? medNamn[Math.floor(random() * medNamn.length)] : null;
      const skamt = inslag === 'skamt' ? (random() < 0.7 ? 'roulette' : 'annat') : null;
      // 7 s ahead (Emil 3 Nov: the mouth came late in her lines): nobody waits for small talk, and every page gets time to
      // let a gesture end and settle in a calm clip, which it cuts over to the line's clips when she starts
      sag(key, "smaprat", { spelare: namn, sista: s.historik.slice(0, 6), fraga: vald?.[1].namn ?? null, fragaGast: vald?.[0] ?? null, skamt, inslag, ord }, { ...opt, round: cur, startAt: start });
    },
  };
}
