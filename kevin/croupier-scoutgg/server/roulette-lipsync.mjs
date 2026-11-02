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
import { readFileSync } from "node:fs";
import path from "node:path";
import { RorligLipsync, LJUD_FORE } from "./rorlig-lipsync.mjs";
import { laggKedja, kartaAv, rutaVid, langd, FPS } from "../public/roulette/js/kedja.mjs";

export const AVATAR = "astrid2r";
// ms from the reply to the voice: the worker's first patch comes ~0.4–0.7 s after the job. ROULETTE_LIP_LEAD_MS only for
// the local bridge (verktyg/lapp-brygga.mjs), whose test jobs deliver the whole reply at once after ~4 s
const LEAD = +(process.env.ROULETTE_LIP_LEAD_MS ?? 1800);
const VOICE_MS = 6000;          // the voice must be made within this, otherwise text only

export function createRouletteLipsync({ apiKey, endpointId, publicBase, publicDir, katalog, voice, on = () => true, log = console.log, alert = null }) {
  if (!apiKey || !endpointId || !voice) return null;
  const rorlig = new RorligLipsync({ endpointId, apiKey, publicBase, publicDir, dealers: [AVATAR], log, alert,
    ...(process.env.ROULETTE_LIP_LEAD_MS ? { horizonMs: LEAD + 2000 } : {}) });   // the bridge: the job goes at once
  const d = katalog.dealers[katalog.standard.dealer];
  const idle = d.idle.klipp.filter((f) => !Object.hasOwn(d.idle.uteslutna ?? {}, f));
  const kastFil = [].concat(d.kast).map((u) => JSON.parse(readFileSync(path.join(publicDir, u), "utf8")).klipp);   // index -> clip file
  const talks = new Map();      // id -> { talk, kedja, karta info, round: {key, nr, antog} }

  const kastFor = (U, antog) => (antog ? { at: U.kastAt, fil: kastFil[U.kast] ?? kastFil[0] } : null);
  // the throw is in the chain when the round spins (decided), or before the decision when someone has bets
  const antagande = (U) => (U.spelas === null ? U.spelare > 0 : U.spelas);

  function karta(t, kedja) {
    const n = Math.ceil(((t.endAt - t.kartaStart) * FPS) / 1000) + 20;
    return kartaAv(kedja, t.kartaStart, n);
  }

  return {
    avatar: AVATAR,
    handles: (a) => a === AVATAR,
    adopt: (ws, url) => rorlig.adoptWorker(ws, url),
    warm() { if (on()) rorlig.activity(AVATAR); },
    ready: () => on() && rorlig.ready(AVATAR),
    status: () => rorlig.status()[AVATAR],

    /**
     * A reply with lip sync, or null (text only). vila: what the page shows now, { fil, startAt (server ms), lugn }
     * (lugn: during the spin only calm clips); round: the table's current round (roulette-rounds.mjs, public form).
     */
    async svar({ text, lang = "en", vila, round, key }) {
      if (!on() || !rorlig.ready(AVATAR) || !vila?.fil || !/^(idle|kast|reak)_[a-z0-9_]+\.mp4$/.test(vila.fil)) return null;
      rorlig.activity(AVATAR);
      let pcm;
      try { pcm = await Promise.race([voice(text, lang), new Promise((_, no) => setTimeout(() => no(Error("voice timeout")), VOICE_MS))]); }
      catch (e) { log(`roulette läppsynk: rösten: ${e.message}`); return null; }
      const dur = pcm.length / 48000, now = Date.now(), startAt = now + LEAD, endAt = startAt + dur * 1000;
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
      return { ...talk, kedja };
    },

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
    piece: (id, del, ver) => rorlig.piece(id, del, ver),
    wav: (id) => rorlig.wav(id),
    _rorlig: rorlig, _talks: talks, _rutaVid: rutaVid,
  };
}
