// Lip sync for the roulette dealer's chat replies (Emil 2 Nov): the blackjack's moving lip sync (rorlig-lipsync.mjs, the
// same worker and protocol) with Astrid's roulette clips as her own avatar ("astrid2r": idle, throw and reaction clips at
// 1920x1088, packaged in croupier-lipsync-worker's release "avatarer"). Its own serverless endpoint (Emil: not the PROD
// reserve), its own instance of RorligLipsync; the worker dials /lipsync-rorlig like the blackjack's, and server.mjs hands
// the call to this one when the avatar is ours.
//
// A reply: its voice (Cartesia, as the blackjack's Astrid), then a talk on the guest's own screen:
//   startAt = now + LEAD; the worker's map covers the clips the page will show while she talks: the clip playing now (the
//   page sends it), then idle clips laid by js/kedja.mjs (seeded by the talk id), the round's throw if it comes during
//   the reply (the round spins: decided, or bets on the table before the decision), after the throw only calm clips.
//   The page plays exactly that chain, shows the text when the voice starts, and draws the mouth patches.
// When the round's decision differs from what the chain assumed, the chain is laid again from the throw and the worker
// gets a new version of the map from that frame (as the blackjack remaps an answer when the cards change).
// No worker, no voice, or anything slow: the reply is text only (the page shows it at once).
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { RorligLipsync, LJUD_FORE } from "./rorlig-lipsync.mjs";
import { laggKedja, kartaAv, rutaVid, langd, FPS } from "../public/roulette/js/kedja.mjs";

export const AVATAR = "astrid2r";
export { aac as _aac };   // (prov: verktyg/aac-prov.mjs)

// Emil 3 Nov (slow internet: the voice came, the mouth later): the voice as AAC 48 kb/s (~6 kB/s) instead of WAV (48 kB/s),
// so it no longer takes the bandwidth the mouth's pieces need. Made with ffmpeg next to the lip sync; null on any failure
// (the page then gets the WAV, as before).
function aac(pcm) {
  return new Promise((ok) => {
    const ut = path.join(os.tmpdir(), `rost-${randomUUID()}.m4a`);
    let p;
    try {
      p = spawn("ffmpeg", ["-v", "error", "-y", "-f", "s16le", "-ar", "24000", "-ac", "1", "-i", "pipe:0", "-c:a", "aac", "-b:a", "48k", "-movflags", "+faststart", ut],
        { stdio: ["pipe", "ignore", "ignore"] });
    } catch { ok(null); return; }
    const t = setTimeout(() => { p.kill(); ok(null); }, 5000);
    p.on("error", () => { clearTimeout(t); ok(null); });
    p.on("close", (kod) => {
      clearTimeout(t);
      let b = null;
      try { if (kod === 0) b = readFileSync(ut); } catch {}
      try { unlinkSync(ut); } catch {}
      ok(b?.length ? b : null);
    });
    p.stdin.on("error", () => {});
    p.stdin.end(pcm);
  });
}
// ms from the reply to the voice: the worker's first patch comes ~0.4–0.7 s after the job. ROULETTE_LIP_LEAD_MS only for
// the local bridge (verktyg/lapp-brygga.mjs), whose test jobs deliver the whole reply at once after ~4 s
// Emil 2 Nov: 1.8 s gave the voice a start before the page had the first second of mouth (the mouth caught up after a
// moment): 2.4 s, and the pieces now reach the page the moment they exist (a waiting index request, onPiece below)
const LEAD = +(process.env.ROULETTE_LIP_LEAD_MS ?? 2400);
const VOICE_MS = 6000;          // the voice must be made within this, otherwise text only

export function createRouletteLipsync({ apiKey, endpointId, publicBase, publicDir, katalog, voice, on = () => true, log = console.log, alert = null, fetchImpl = fetch }) {
  if (!apiKey || !endpointId || !voice) return null;
  // a page waiting for a talk's next piece is answered the moment the worker sends it (no 400 ms polling at the start)
  const vantare = new Map();     // talk id -> [resolve]
  const vacka = (id) => { for (const f of vantare.get(id) ?? []) f(); vantare.delete(id); };
  // GPU only for active players (Emil 2 Nov): a worker is ordered and kept by a bet or a chat (and the chat field's focus),
  // never by an open page; it leaves 5 min after the last of them (inactivityMs), and at once when nobody has had the
  // game open for 3 min (no round polls). Her own lines never count as activity.
  const AKTIV_MS = 300_000, TOM_MS = 180_000;
  let sistaNarvaro = 0;
  const rorlig = new RorligLipsync({ endpointId, apiKey, publicBase, publicDir, dealers: [AVATAR], log, alert, fetchImpl, onPiece: (room, id) => vacka(id), inactivityMs: AKTIV_MS,
    ...(process.env.ROULETTE_LIP_LEAD_MS ? { horizonMs: LEAD + 2000 } : {}) });   // the bridge: the job goes at once
  // nobody in the game for 3 min: the session's activity is set back, so its next tick (5 s) sends the worker away
  const tom = setInterval(() => {
    const s = rorlig.s.get(AVATAR);
    if (s?.active && Date.now() - sistaNarvaro > TOM_MS && Date.now() - s.active < AKTIV_MS) { s.active = Date.now() - AKTIV_MS - 1; log("roulette läppsynk: ingen i spelet på 3 min, arbetaren släpps"); }
  }, 15_000);
  tom.unref?.();
  const d = katalog.dealers[katalog.standard.dealer];
  const idle = d.idle.klipp.filter((f) => !Object.hasOwn(d.idle.uteslutna ?? {}, f));
  const kastFil = [].concat(d.kast).map((u) => JSON.parse(readFileSync(path.join(publicDir, u), "utf8")).klipp);   // index -> clip file
  const talks = new Map();      // id -> { talk, kedja, karta info, round: {key, nr, antog} }

  const kastFor = (U, antog) => (antog ? { at: U.kastAt, fil: kastFil[U.kast] ?? kastFil[0] } : null);
  // the throw is in the chain when the round spins (decided), or before the decision when someone has bets
  const antagande = (U) => (U.spelas === null ? U.spelare > 0 : U.spelas);

  // one talk track per table: a reply never starts over a line to the table, nor the reverse (ms when she is free again)
  const upptagen = new Map();
  const ledig = (key) => upptagen.get(key) ?? 0;
  const boka = (key, endAt) => upptagen.set(key, Math.max(ledig(key), endAt));
  // the table's own lines (roulette-prat.mjs): every player at the table sees and hears them; listed in the round's state
  const bordTal = new Map();     // key -> [talk]

  function karta(t, kedja) {
    const n = Math.ceil(((t.endAt - t.kartaStart) * FPS) / 1000) + 20;
    return kartaAv(kedja, t.kartaStart, n);
  }

  return {
    avatar: AVATAR,
    handles: (a) => a === AVATAR,
    adopt: (ws, url) => rorlig.adoptWorker(ws, url),
    /** A player did something (a bet, a chat message, the chat field's focus): keep (or order) a worker for 5 min. */
    warm() { if (on()) rorlig.activity(AVATAR); },
    /** Someone has the game open (a round poll): without any for 3 min the worker is sent away at once. */
    narvaro() { sistaNarvaro = Date.now(); },
    ready: () => on() && rorlig.ready(AVATAR),
    status: () => rorlig.status()[AVATAR],

    /**
     * A reply with lip sync, or null (text only). vila: what the page shows now, { fil, startAt (server ms), lugn }
     * (lugn: during the spin only calm clips); round: the table's current round (roulette-rounds.mjs, public form).
     */
    // extra: the asker's own extra lead (its page measured slow internet, 0–3000 ms): the voice waits for its mouth
    async svar({ text, lang = "en", vila, round, key, extra = 0 }) {
      if (!on() || !rorlig.ready(AVATAR) || !vila?.fil || !/^(idle|kast|reak)_[a-z0-9_]+\.mp4$/.test(vila.fil)) return null;
      rorlig.activity(AVATAR);
      let pcm;
      try { pcm = await Promise.race([voice(text, lang), new Promise((_, no) => setTimeout(() => no(Error("voice timeout")), VOICE_MS))]); }
      catch (e) { log(`roulette läppsynk: rösten: ${e.message}`); return null; }
      const lead = LEAD + Math.max(0, Math.min(3000, +extra || 0));
      const dur = pcm.length / 48000, now = Date.now(), startAt = Math.max(now + lead, ledig(key) + 400), endAt = startAt + dur * 1000;
      if (startAt - now > 15_000) return null;                          // she is busy talking to the table: text only
      boka(key, endAt);
      const id = randomUUID(), kartaStart = startAt - LJUD_FORE * 1000;
      const antog = round && round.kastAt > Math.max(now, vila.startAt) && round.kastAt < endAt + 1000 ? antagande(round) : false;
      // what she shows now, from its real start: the page's next clip starts where this one ends (also before the voice
      // starts), so the chain is laid from there; the map only takes the frames from kartaStart on
      const forst = { fil: vila.fil, startAt: Math.max(vila.startAt, now - 60_000) };
      const kedja = laggKedja({ idle: vila.lugn ? idle.filter((f) => /_(vantar|lugn)_/.test(f)) : idle, forst, till: endAt + 1500,
        kast: round && antog ? kastFor(round, true) : null, seed: id });
      const talk = { id, kind: "answer", event: "roulettesvar", text, lang, dur, startAt, endAt, kartaStart, ljud: `/api/roulette/lip/${id}/ljud` };
      talks.set(id, { talk, kedja, idle: vila.lugn ? "lugn" : "alla", round: round ? { key, nr: round.nr, antog, kastAt: round.kastAt, kast: round.kast } : null, at: now });
      for (const [k, v] of talks) if (now - v.at > 600_000) talks.delete(k);
      rorlig.speak(AVATAR, key, talk, karta(talk, kedja), { pcm }).catch(() => {});
        aac(pcm).then((b) => { const v = talks.get(talk.id); if (v && b) v.aac = b; });   // the voice small, for the pages
      return { ...talk, kedja };
    },

    /**
     * A line to the whole table (roulette-prat.mjs): her voice from startAt (not before now + LEAD, never over another talk),
     * the chain from a calm clip at startAt (every page cuts its calm clip there, or lets a gesture end and catches up).
     * Without a worker or a voice: a talk without lip sync (the pages show the text at startAt). → the talk, or null.
     */
    // extra: the slowest active player's extra lead (their pages measured slow internet, 0–3000 ms)
    async tal({ key, text, lang = "en", startAt: vill = 0, kind = "smaprat", round = null, extra = 0 }) {
      if (!on()) return null;
      const now0 = Date.now();
      if (ledig(key) > now0 + 20_000) return null;
      let pcm = null;
      if (rorlig.ready(AVATAR)) {                                        // (her own line: not activity, see warm)
        try { pcm = await Promise.race([voice(text, lang), new Promise((_, no) => setTimeout(() => no(Error("voice timeout")), VOICE_MS))]); }
        catch (e) { log(`roulette läppsynk: rösten: ${e.message}`); pcm = null; }
      }
      const now = Date.now(), dur = pcm ? pcm.length / 48000 : Math.max(2, text.split(/\s+/).length / 2.6);
      const startAt = Math.max(now + (pcm ? LEAD + 700 + Math.max(0, Math.min(3000, +extra || 0)) : 800), vill, ledig(key) + 400), endAt = startAt + dur * 1000;
      if (startAt - now > 25_000) return null;
      boka(key, endAt);
      const id = randomUUID(), kartaStart = startAt - LJUD_FORE * 1000;
      const lugna = idle.filter((f) => /_(vantar|lugn)_/.test(f)), forsta = lugna[Math.floor(Math.random() * lugna.length)];
      const antog = round && round.kastAt > startAt - 3000 && round.kastAt < endAt + 1000 ? antagande(round) : false;
      const kedja = laggKedja({ idle, forst: { fil: forsta, startAt: kartaStart - 300 }, till: endAt + 1500, kast: antog ? kastFor(round, true) : null, seed: id });
      const talk = { id, kind, bord: true, text, lang, dur, startAt, endAt, kartaStart, lapp: Boolean(pcm), ljud: pcm ? `/api/roulette/lip/${id}/ljud` : null, kedja };
      const lista = (bordTal.get(key) ?? []).filter((t) => t.endAt > now - 5000);
      lista.push(talk); bordTal.set(key, lista);
      if (pcm) {
        talks.set(id, { talk, kedja, idle: "alla", round: round ? { key, nr: round.nr, antog, kastAt: round.kastAt, kast: round.kast } : null, at: now });
        rorlig.speak(AVATAR, key, talk, karta(talk, kedja), { pcm }).catch(() => {});
        aac(pcm).then((b) => { const v = talks.get(talk.id); if (v && b) v.aac = b; });   // the voice small, for the pages
      }
      log(`roulette prat [${key}] ${kind}${pcm ? "" : " (text)"} om ${Math.round((startAt - now) / 1000)} s: ${text}`);
      return talk;
    },
    /** The table's lines still to come or being said (for the round's state). */
    bordTal: (key) => (bordTal.get(key) ?? []).filter((t) => t.endAt > Date.now() - 2000),
    ledig,

    /** The round's decision came: a talk whose chain assumed otherwise is laid again from the throw (a new map version). */
    beslut(key, U) {
      if (U.spelas === null) return;
      for (const v of talks.values()) {
        const r = v.round;
        if (!r || r.key !== key || r.nr !== U.nr || r.antog === U.spelas || Date.now() > v.talk.endAt) continue;
        r.antog = U.spelas;
        // the clip that plays at the throw stays; from it the chain is laid again with (or without) the throw
        const i = v.kedja.findIndex((k) => k.endAt > r.kastAt - 1);
        if (i < 0) continue;                                           // the chain ends before the throw: nothing changes
        const forst = v.kedja[i], fore = v.kedja.slice(0, i);
        const ny = laggKedja({ idle: v.idle === "lugn" ? idle.filter((f) => /_(vantar|lugn)_/.test(f)) : idle, forst: { fil: forst.fil, startAt: forst.startAt },
          till: v.talk.endAt + 1500, kast: U.spelas ? kastFor({ kastAt: r.kastAt, kast: r.kast }, true) : null, seed: v.talk.id + "#" + U.spelas });
        v.kedja = [...fore, ...ny];
        const fran = Math.max(0, Math.floor(((Math.min(r.kastAt, forst.startAt) - v.talk.kartaStart) * FPS) / 1000) - 6);
        log(`roulette läppsynk: rundan ${U.spelas ? "spelas" : "spelas inte"}, svaret ${v.talk.id.slice(0, 8)} får ny karta från ruta ${fran}`);
        rorlig.speak(AVATAR, key, v.talk, karta(v.talk, v.kedja), { fran }).catch(() => {});
      }
    },

    index(id) { const i = rorlig.index(id), v = talks.get(id); return i ? { ...i, kedja: v?.kedja ?? null } : null; },
    /** The index once it has more than `efter` pieces (or is done), waiting at most ms for the next piece. */
    async indexEfter(id, efter, ms = 1500) {
      const i = rorlig.index(id);
      if (!i || i.klar || i.fel || i.delar.length > efter) return this.index(id);
      await new Promise((ok) => { const l = vantare.get(id) ?? vantare.set(id, []).get(id); l.push(ok); setTimeout(ok, ms); });
      return this.index(id);
    },
    piece: (id, del, ver) => rorlig.piece(id, del, ver),
    wav: (id) => rorlig.wav(id),
    /** The voice for the pages: AAC when it is made (~8x smaller), else the WAV. → {data, type} or null */
    rost(id) {
      const a = talks.get(id)?.aac;
      if (a) return { data: a, type: "audio/mp4" };
      const w = rorlig.wav(id);
      return w ? { data: w, type: "audio/wav" } : null;
    },
    _rorlig: rorlig, _talks: talks, _rutaVid: rutaVid,
  };
}
