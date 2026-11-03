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
function aac(pcm, kbps = 48) {
  return new Promise((ok) => {
    const ut = path.join(os.tmpdir(), `rost-${randomUUID()}.m4a`);
    let p;
    try {
      p = spawn("ffmpeg", ["-v", "error", "-y", "-f", "s16le", "-ar", "24000", "-ac", "1", "-i", "pipe:0", "-c:a", "aac", "-b:a", `${kbps}k`, "-movflags", "+faststart", ut],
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
// Emil 3 Nov (players below 1 Mbit/s): the mouth pieces in a lower quality for a page whose internet is slow. The worker
// sends 256x512 at crf 20 (~25 kB a piece of 0.5 s talk, ~400 kbit/s); the server codes a piece again for a page that asks
// for a level (?q=), once per piece and level (cached with the talk). Level 1: the same size at crf 30 (~9 kB, ~150 kbit/s,
// hardly visible); level 2: 128x256 at crf 32 (~3.3 kB, ~55 kbit/s, a little softer: the face is ~260 px on a full HD
// screen and far smaller on a phone). Same format as the worker's (baseline, an access unit delimiter before every frame,
// a key frame first, BT.709), so the page decodes it the same way; ~50 ms of one core a piece. null on any failure (the
// page then gets the original).
export const NIVAER = [null, { w: 256, crf: 30 }, { w: 128, crf: 32 }];
function koda(bytes, q) {
  const n = NIVAER[q];
  if (!n) return Promise.resolve(null);
  return new Promise((ok) => {
    let p;
    try {
      p = spawn("ffmpeg", ["-v", "error", "-r", "24", "-f", "h264", "-i", "pipe:0", "-vf", `scale=${n.w}:${n.w * 2}:flags=bicubic`,
        "-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency", "-profile:v", "baseline", "-level", "3.1", "-crf", String(n.crf),
        "-pix_fmt", "yuv420p", "-g", "12", "-x264-params", "aud=1:keyint=12:min-keyint=12:scenecut=0:repeat-headers=1:sliced-threads=0", "-threads", "1",
        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv", "-f", "h264", "pipe:1"],
      { stdio: ["pipe", "pipe", "ignore"] });
    } catch { ok(null); return; }
    const ut = [], t = setTimeout(() => { p.kill(); ok(null); }, 4000);
    p.stdout.on("data", (d) => ut.push(d));
    p.on("error", () => { clearTimeout(t); ok(null); });
    p.on("close", (kod) => { clearTimeout(t); const b = Buffer.concat(ut); ok(kod === 0 && b.length ? b : null); });
    p.stdin.on("error", () => {});
    p.stdin.end(bytes);
  });
}
export { koda as _koda };   // (prov)

// ms from the reply to the voice: the worker's first patch comes ~0.4–0.7 s after the job. ROULETTE_LIP_LEAD_MS only for
// the local bridge (verktyg/lapp-brygga.mjs), whose test jobs deliver the whole reply at once after ~4 s
// Emil 2 Nov: 1.8 s gave the voice a start before the page had the first second of mouth (the mouth caught up after a
// moment): 2.4 s, and the pieces now reach the page the moment they exist (a waiting index request, onPiece below)
// Emil 3 Nov (a reply lost its mouth: the worker's first piece took 2.8 s instead of ~1.1): 3 s
const LEAD = +(process.env.ROULETTE_LIP_LEAD_MS ?? 3000);
const VOICE_MS = 6000;          // the voice must be made within this, otherwise text only
const MAX_LEAD = 10_000;
// a line to the whole table is said at least this long after it is made (Emil 3 Nov: the welcome had no mouth): every page
// learns of it within a poll (1 s) and a gesture it is in (at most 5.9 s) ends before it starts, so all are in calm clips
const BORD_LEAD = 6_500;        // longer than this nobody waits: the page shows the text (its rule: never the voice without the mouth)

/**
 * B (Emil 3 Nov): the lead a line needs on the slowest page, ms from now to its voice. The worker's first piece comes
 * ~0.75 s after the job (1.2 s with a margin for a busy worker), then the page needs styck ms to fetch and decode each
 * piece (12 frames, 0.5 s of talk); a page slower than 0.5 s a piece falls further behind with every piece, so a long line
 * needs more lead than a short one. The page measures styck (js/lappar.mjs styck()) and sends it.
 */
export function forsprang(durS, styckMs = 0) {
  const p = Math.max(0, Math.min(3000, +styckMs || 0)), bitar = Math.ceil(Math.max(0, +durS || 0) * 2) + 1;
  return Math.round(LJUD_FORE * 1000 + 1200 + p + (bitar - 1) * Math.max(0, p - 450));
}

// The workers' test (Emil 3 Nov, the vakt in createRouletteLipsync): what is wrong with a worker, [] when nothing.
// dc: its data centre; ensam: it is the only one running, so the line timings are its; recent: the lines' timings
// (newest first), fore: the newest one before it came; info: its own measurement when it connected.
export const EUROPA = new Set(["EUR-NO-1", "EUR-IS-1", "EUR-IS-2", "EU-CZ-1", "EU-RO-1"]);
export const GRANS = { rutorPerS: 35, forstaMs: 1800 };
export function bedom({ dc = null, ensam = false, recent = [], fore = null, info = null }) {
  const skal = [];
  if (dc && !EUROPA.has(dc)) skal.push(`utanför Europa (${dc})`);
  if (!ensam) return { skal, matt: null };
  const egna = [];
  for (const x of recent) { if (x === fore) break; egna.push(x); }
  const forsta = egna.slice(0, 6).map((x) => x.first).filter((x) => x != null).sort((x, y) => x - y);
  const median = forsta.length >= 3 ? forsta[forsta.length >> 1] : null;
  const timeouts = egna.slice(0, 3).filter((x) => x.error === "timeout").length;
  if (info?.rutor_per_s && info.rutor_per_s < GRANS.rutorPerS) skal.push(`${info.rutor_per_s} rutor/s`);
  if (median !== null && median > GRANS.forstaMs) skal.push(`första biten ${median} ms (median av ${forsta.length})`);
  if (timeouts) skal.push(`${timeouts} timeout`);
  return { skal, matt: { rutorPerS: info?.rutor_per_s ?? null, forstaBitMs: info?.forsta_bit_ms ?? null, medianForsta: median, repliker: egna.length, timeouts } };
}

export function createRouletteLipsync({ apiKey, endpointId, publicBase, publicDir, katalog, voice, on = () => true, log = console.log, alert = null, fetchImpl = fetch }) {
  if (!apiKey || !endpointId || !voice) return null;
  // a page waiting for a talk's next piece is answered the moment the worker sends it (no 400 ms polling at the start)
  const vantare = new Map();     // talk id -> [resolve]
  // lower quality pieces (NIVAER): talk id -> Map("del:ver:q" -> Promise<Buffer|null>); the levels some page of a talk
  // asked for are made the moment a piece arrives, so the page's request finds it ready
  const lagre = new Map(), onskad = new Map();   // onskad: talk id -> Set(q)
  const lagreAv = (id, del, ver, q) => {
    const p = rorlig.piece(id, del, ver);
    if (!p) return null;
    const m = lagre.get(id) ?? lagre.set(id, new Map()).get(id), k = `${del}:${p.meta?.ver ?? ver}:${q}`;
    if (!m.has(k)) m.set(k, koda(p.bytes, q));
    return m.get(k).then((b) => ({ ...p, bytes: b ?? p.bytes, q: b ? q : 0 }));
  };
  const vacka = (id, meta) => {
    for (const q of onskad.get(id) ?? []) if (meta && meta.del != null) lagreAv(id, meta.del, meta.ver ?? 0, q)?.catch(() => {});
    for (const f of vantare.get(id) ?? []) f(); vantare.delete(id);
  };
  // GPU only for active players (Emil 2 Nov): a worker is ordered and kept by a bet or a chat (and the chat field's focus),
  // never by an open page; it leaves 5 min after the last of them (inactivityMs), and at once when nobody has had the
  // game open for 3 min (no round polls). Her own lines never count as activity.
  const AKTIV_MS = 300_000, TOM_MS = 180_000;
  let sistaNarvaro = 0;
  const rorlig = new RorligLipsync({ endpointId, apiKey, publicBase, publicDir, dealers: [AVATAR], log, alert, fetchImpl, onPiece: (room, id, meta) => vacka(id, meta), inactivityMs: AKTIV_MS,
    horizonMs: Math.max(12_000, LEAD + 2000) });   // a line is made as soon as it is known (a long lead for a slow page is no use if the job waits)
  // nobody in the game for 3 min: the session's activity is set back, so its next tick (5 s) sends the worker away
  const tom = setInterval(() => {
    const s = rorlig.s.get(AVATAR);
    if (s?.active && Date.now() - sistaNarvaro > TOM_MS && Date.now() - s.active < AKTIV_MS) { s.active = Date.now() - AKTIV_MS - 1; log("roulette läppsynk: ingen i spelet på 3 min, arbetaren släpps"); }
  }, 15_000);
  tom.unref?.();

  // Emil 3 Nov: the workers RunPod gives us are tested, and a poor one is replaced. Every 20 s while a worker is up, the
  // endpoint's running workers are read from RunPod (REST, with each one's machine: data centre and GPU from GraphQL) and
  // judged: a data centre outside Europe (the endpoint is limited to EUROPA, but a worker started before that may linger),
  // and for a worker that is alone (so the timings are its): its own speed (frames/s, measured by the worker when it
  // connects), the time from a line sent to its first piece (median of its last lines) and timeouts. A poor one is removed
  // (DELETE /v1/pods/<id>: RunPod then starts another; the session ends with it and the next activity orders a new one),
  // at most once per 10 min, so a bad stretch never turns into a loop of cold starts. GET roulette/lip/status shows it
  // (vakt). Off with ROULETTE_VAKT=0 and in the local bridge.
  const vakt = { arbetare: new Map(), byttVid: 0, logg: [], fel: null };
  async function rp(url, init = {}) {
    const r = await fetchImpl(url, { ...init, headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", ...(init.headers ?? {}) }, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw Error(`${url.replace(/^https:\/\/[^/]+/, "")}: ${r.status}`);
    return r.status === 204 ? null : r.json();
  }
  async function vakta() {
    if (!on() || !rorlig.ready(AVATAR)) return;
    const st = rorlig.status()[AVATAR] ?? {};
    const ep = await rp(`https://rest.runpod.io/v1/endpoints/${endpointId}?includeWorkers=true`);
    const igang = (ep?.workers ?? []).filter((w) => w.desiredStatus === "RUNNING");
    for (const w of igang) {
      if (vakt.arbetare.has(w.id)) continue;
      const q = { query: `query { pod(input: {podId: "${String(w.id).replace(/[^a-z0-9]/gi, "")}"}) { machine { dataCenterId gpuDisplayName } } }` };
      const m = (await rp("https://api.runpod.io/graphql", { method: "POST", body: JSON.stringify(q) }).catch(() => null))?.data?.pod?.machine ?? {};
      // the lines from now on are this worker's (recent is newest first; what was there before belongs to an earlier one)
      vakt.arbetare.set(w.id, { id: w.id, dc: m.dataCenterId ?? null, gpu: m.gpuDisplayName ?? null, pris: w.costPerHr ?? null, sedd: Date.now(), fore: st.recent?.[0] ?? null, betyg: "nytt" });
      log(`roulette läppsynk vakt: arbetare ${w.id} i ${m.dataCenterId ?? "?"} (${m.gpuDisplayName ?? "?"}, ${w.costPerHr ?? "?"} USD/h)`);
    }
    for (const id of [...vakt.arbetare.keys()]) if (!igang.some((w) => w.id === id)) vakt.arbetare.delete(id);
    const ensam = igang.length === 1 ? vakt.arbetare.get(igang[0].id) : null;
    for (const a of vakt.arbetare.values()) {
      const b = bedom({ dc: a.dc, ensam: a === ensam, recent: st.recent ?? [], fore: a.fore, info: st.workers?.[0]?.rutor_per_s ? st.workers[0] : st.info ?? null });
      const skal = b.skal;
      if (b.matt) a.matt = b.matt;
      a.betyg = skal.length ? skal.join(", ") : "ok";
      if (!skal.length || (a !== ensam && EUROPA.has(a.dc)) || Date.now() - vakt.byttVid < 600_000) continue;
      vakt.byttVid = Date.now();
      log(`roulette läppsynk vakt: arbetaren ${a.id} (${a.dc}, ${a.gpu}) byts ut: ${a.betyg}`);
      vakt.logg.unshift({ at: new Date().toISOString(), id: a.id, dc: a.dc, gpu: a.gpu, varfor: a.betyg }); vakt.logg.length = Math.min(vakt.logg.length, 10);
      await rp(`https://rest.runpod.io/v1/pods/${encodeURIComponent(a.id)}`, { method: "DELETE" }).catch((e) => log(`roulette läppsynk vakt: kunde inte ta bort ${a.id}: ${e.message}`));
      vakt.arbetare.delete(a.id);
    }
  }
  const vaktPa = process.env.ROULETTE_VAKT !== "0" && process.env.ROULETTE_BRYGGA !== "1";
  const vaktTimer = vaktPa ? setInterval(() => vakta().then(() => { vakt.fel = null; }, (e) => { vakt.fel = e.message; }), 20_000) : null;
  vaktTimer?.unref?.();
  const d = katalog.dealers[katalog.standard.dealer];
  const idle = d.idle.klipp.filter((f) => !Object.hasOwn(d.idle.uteslutna ?? {}, f));
  const kastFil = [].concat(d.kast).map((u) => JSON.parse(readFileSync(path.join(publicDir, u), "utf8")).klipp);   // index -> clip file
  const talks = new Map();      // id -> { talk, kedja, karta info, round: {key, nr, antog} }

  // "No more bets" (Emil 3 Nov, js/utrop.mjs): she throws 5 s before the close and says it at the close, in the calm clip
  // the throw glides into (made in advance). From just before the throw until she has said it no reply and no line of
  // hers is said; one that would be is said after it (the camera is on the wheel then), and a round that will not spin
  // leaves the time free. runda(key): the table's open round (routes)
  // Emil 3 Nov: "No more bets goes before chat replies" (a reply made before anyone bet ran over it): every throw that can
  // still happen is kept free, the one 5 s before the close while bets can still come in time for it, and the late one just
  // after the close (roulette-rounds.mjs SEN_KAST) while nobody has bet in time
  let runda = () => null;
  const SEN = 1000;
  function undvik(U, startAt, dur) {
    if (!U || U.spelas === false || U.mal != null) return startAt;
    const t = Date.now(), fonster = [];
    if (U.spelas === true || t < U.beslutAt) fonster.push([U.kastAt - 500, U.kastAt + 7200]);           // the throw at kastAt
    // a late throw (a bet in the last seconds) is rare: its time is not kept free in advance (replies waited up to ~14 s
    // for it); a reply it would fall on is laid again after it by the page (igen)
    if (U.sen) fonster.push([U.kastAt - 500, U.kastAt + 7200]);
    for (let i = 0; i < 3; i++) for (const [a, b] of fonster) if (startAt < b && startAt + dur * 1000 > a) startAt = b;
    return startAt;
  }
  const kastFor = (U, antog) => (antog ? { at: U.kastAt, fil: kastFil[U.kast] ?? kastFil[0] } : null);
  // the throw is in the chain when the round spins (decided), or before the decision when someone has bets
  const antagande = (U) => (U.spelas === null ? U.spelare > 0 : U.spelas);

  // one talk track per table: a reply never starts over a line to the table, nor the reverse (ms when she is free again)
  const upptagen = new Map();
  const ledig = (key) => upptagen.get(key) ?? 0;
  const boka = (key, endAt) => upptagen.set(key, Math.max(ledig(key), endAt));
  // the table's own lines (roulette-prat.mjs): every player at the table sees and hears them; listed in the round's state
  const bordTal = new Map();     // key -> [talk]
  // Emil 3 Nov (replies waited 4-12 s behind her own small talk): a reply goes before small talk that has not started; that
  // small talk is taken off the table's track (the pages drop it) and its worker job is never made
  function avboka(key) {
    const now = Date.now(), lista = bordTal.get(key) ?? [];
    const bort = lista.filter((t) => t.kind === "smaprat" && t.startAt > now + 300);
    if (!bort.length) return;
    for (const t of bort) {
      const v = talks.get(t.id); if (v) v.avbruten = true;
      const rec = rorlig.talks?.get(t.id); rec?.abort?.(); rorlig.talks?.delete(t.id);   // a queued job then never runs
      log(`roulette prat [${key}] småprat ${t.id.slice(0, 8)} viker för ett svar`);
    }
    bordTal.set(key, lista.filter((t) => !bort.includes(t)));
    const kvar = [...(bordTal.get(key) ?? []).map((t) => t.endAt), ...[...talks.values()].filter((v) => v.key === key && !v.avbruten && !v.talk.bord).map((v) => v.talk.endAt)];
    upptagen.set(key, Math.max(0, ...kvar));
  }

  function karta(t, kedja) {
    const n = Math.ceil(((t.endAt - t.kartaStart) * FPS) / 1000) + 20;
    return kartaAv(kedja, t.kartaStart, n);
  }

  return {
    avatar: AVATAR,
    /** The table's open round, for "No more bets" (roulette-routes.mjs): fn(key) -> round or null. */
    setRunda(fn) { runda = (key) => { try { return fn(key); } catch { return null; } }; },
    handles: (a) => a === AVATAR,
    adopt: (ws, url) => rorlig.adoptWorker(ws, url),
    /** A player did something (a bet, a chat message, the chat field's focus): keep (or order) a worker for 5 min. */
    warm() { if (on()) rorlig.activity(AVATAR); },
    /** Someone has the game open (a round poll): without any for 3 min the worker is sent away at once. */
    narvaro() { sistaNarvaro = Date.now(); },
    ready: () => on() && rorlig.ready(AVATAR),
    status: () => ({ ...rorlig.status()[AVATAR], vakt: { pa: vaktPa, europa: [...EUROPA], grans: GRANS, fel: vakt.fel,
      arbetare: [...vakt.arbetare.values()].map(({ fore, ...a }) => a), bytta: vakt.logg } }),
    _vakta: () => vakta(),   // (prov)

    /**
     * A reply with lip sync, or null (text only). vila: what the page shows now, { fil, startAt (server ms), lugn }
     * (lugn: during the spin only calm clips); round: the table's current round (roulette-rounds.mjs, public form).
     */
    // styck: the asker's page's time per piece (ms, measured): the lead is laid for its internet (forsprang)
    // gast: who asked (a reply continues the chain of the asker's own reply still being said)
    async svar({ text, lang = "en", vila, round, key, styck = 0, gast = null }) {
      if (!on() || !rorlig.ready(AVATAR) || !vila?.fil || !/^(idle|kast|reak)_[a-z0-9_]+\.mp4$/.test(vila.fil)) return null;
      rorlig.activity(AVATAR);
      let pcm;
      try { pcm = await Promise.race([voice(text, lang), new Promise((_, no) => setTimeout(() => no(Error("voice timeout")), VOICE_MS))]); }
      catch (e) { log(`roulette läppsynk: rösten: ${e.message}`); return null; }
      return this.lagg({ pcm, text, lang, vila, round, key, styck, gast });
    },

    /**
     * Emil 3 Nov ("she may wait with a reply, better than text only, unless the player's internet is slow"): the page had no
     * mouth for a reply when its voice was due, on a fast connection (the worker was late or lost the job). The same voice
     * is laid again from what the page shows now, a little later, as a new talk. Once per reply. → the new talk, or null
     */
    async igen(id, { vila, round, key, styck = 0, gast = null }) {
      const v = talks.get(id), pcm = rorlig.talks?.get(id)?.pcm;
      if (!v || v.igen || !pcm || v.key !== key || (v.gast && gast && v.gast !== gast) || !on() || !rorlig.ready(AVATAR)) return null;
      if (!vila?.fil || !/^(idle|kast|reak)_[a-z0-9_]+\.mp4$/.test(vila.fil)) return null;
      v.igen = true;
      log(`roulette läppsynk: svaret ${id.slice(0, 8)} hade ingen mun i tid: läggs om`);
      return this.lagg({ pcm, text: v.talk.text, lang: v.talk.lang, vila, round, key, styck, gast, omgjord: true });
    },

    // a reply's talk from its voice: when it is said (lead for the asker's internet, clear of her other lines and of No more
    // bets), the chain of clips from what the page shows, the worker's job
    async lagg({ pcm, text, lang, vila, round, key, styck, gast, omgjord = false }) {
      avboka(key);
      const dur = pcm.length / 48000, lead = Math.min(MAX_LEAD, Math.max(LEAD, forsprang(dur, styck)));
      const now = Date.now(), startAt = undvik(round ?? runda(key), Math.max(now + lead, ledig(key) + 400), dur), endAt = startAt + dur * 1000;
      // Emil 3 Nov: she may wait with a reply rather than give text only (busy talking to the table, No more bets)
      if (startAt - now > 25_000) return null;
      boka(key, endAt);
      const id = randomUUID(), kartaStart = startAt - LJUD_FORE * 1000;
      const antog = round && round.kastAt > Math.max(now, vila.startAt) && round.kastAt < endAt + 1000 ? antagande(round) : false;
      // what she shows now, from its real start: the page's next clip starts where this one ends (also before the voice
      // starts), so the chain is laid from there; the map only takes the frames from kartaStart on
      let forst = { fil: vila.fil, startAt: Math.max(vila.startAt, now - 60_000) }, fore = [];
      // a line still being said at this table (a welcome, small talk, the asker's own reply): the page follows its chain
      // until it ends, so this reply's chain continues that one (the same clips), not the clip the page showed when it asked
      // (Emil 3 Nov: a reply during the welcome got the wrong clips in its first second)
      const pa = [...talks.values()].filter((v) => v.key === key && (v.talk.bord || (gast && v.gast === gast)) && v.talk.endAt > now && v.kedja?.length)
        .sort((a, b) => b.talk.endAt - a.talk.endAt)[0];
      if (pa) {
        const i = pa.kedja.findIndex((k) => k.endAt > pa.talk.endAt);
        if (i >= 0 && !pa.kedja.slice(0, i + 1).some((k) => /^kast_/.test(k.fil))) { fore = pa.kedja.slice(0, i); forst = { fil: pa.kedja[i].fil, startAt: pa.kedja[i].startAt }; }
      }
      // only calm clips after the one on screen (Emil 3 Nov: the mouth came a second into the replies): the page plays only
      // calm clips while it waits for the reply, so it cuts over to this chain the moment it arrives, calm to calm
      const kedja = [...fore, ...laggKedja({ idle: idle.filter((f) => /_(vantar|lugn)_/.test(f)), forst, till: endAt + 1500,
        kast: round && antog ? kastFor(round, true) : null, seed: id })];
      const talk = { id, kind: "answer", event: "roulettesvar", text, lang, dur, startAt, endAt, kartaStart, ljud: `/api/roulette/lip/${id}/ljud`, omgjord };
      talks.set(id, { talk, kedja, key, gast, idle: vila.lugn ? "lugn" : "alla", round: round ? { key, nr: round.nr, antog, kastAt: round.kastAt, kast: round.kast } : null, at: now });
      for (const [k, v] of talks) if (now - v.at > 600_000) { talks.delete(k); lagre.delete(k); onskad.delete(k); }
      rorlig.speak(AVATAR, key, talk, karta(talk, kedja), { pcm }).catch(() => {});
        aac(pcm).then((b) => { const v = talks.get(talk.id); if (v && b) v.aac = b; });   // the voice small, for the pages
      return { ...talk, kedja };
    },

    /**
     * A line to the whole table (roulette-prat.mjs): her voice from startAt (not before now + LEAD, never over another talk),
     * the chain from a calm clip at startAt (every page cuts its calm clip there, or lets a gesture end and catches up).
     * Without a worker or a voice: a talk without lip sync (the pages show the text at startAt). → the talk, or null.
     */
    // styck: the slowest active player's time per piece (ms, measured by their pages): the lead is laid for them
    async tal({ key, text, lang = "en", startAt: vill = 0, kind = "smaprat", round = null, styck = 0 }) {
      if (!on()) return null;
      const now0 = Date.now();
      if (ledig(key) > now0 + 20_000) return null;
      let pcm = null;
      if (rorlig.ready(AVATAR)) {                                        // (her own line: not activity, see warm)
        try { pcm = await Promise.race([voice(text, lang), new Promise((_, no) => setTimeout(() => no(Error("voice timeout")), VOICE_MS))]); }
        catch (e) { log(`roulette läppsynk: rösten: ${e.message}`); pcm = null; }
      }
      const now = Date.now(), dur = pcm ? pcm.length / 48000 : Math.max(2, text.split(/\s+/).length / 2.6);
      const startAt = undvik(round ?? runda(key), Math.max(now + (pcm ? Math.min(MAX_LEAD, Math.max(LEAD + 700, BORD_LEAD, forsprang(dur, styck))) : 800), vill, ledig(key) + 400), dur), endAt = startAt + dur * 1000;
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
        talks.set(id, { talk, kedja, key, idle: "alla", round: round ? { key, nr: round.nr, antog, kastAt: round.kastAt, kast: round.kast } : null, at: now });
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
        // Emil 3 Nov (a reply lost its mouth): a talk said before the throw keeps its chain (the page follows its own clips
        // after the voice), and a late throw (just after the close) has its own time; a new map only when the throw falls
        // while she speaks (her lines keep clear of it, so hardly ever)
        if (U.kastAt != null) r.kastAt = U.kastAt;
        if (r.kastAt >= v.talk.endAt) { r.antog = U.spelas; continue; }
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
    /** A piece in quality level q (NIVAER; 0 = the worker's own): → Promise<{meta, bytes, q}> or null. From now on the talk's
     *  next pieces are made in that level as they arrive. */
    async pieceQ(id, del, ver, q) {
      q = Math.max(0, Math.min(NIVAER.length - 1, Math.floor(+q) || 0));
      if (!q) { const p = rorlig.piece(id, del, ver); return p ? { ...p, q: 0 } : null; }
      if (talks.has(id)) (onskad.get(id) ?? onskad.set(id, new Set()).get(id)).add(q);
      return (await lagreAv(id, del, ver, q)) ?? null;
    },
    wav: (id) => rorlig.wav(id),
    /** The voice for the pages: AAC when it is made (~8x smaller), else the WAV. → {data, type} or null. q 2 (a page on
     *  very slow internet, NIVAER): 32 kb/s instead of 48, made on the first request, so it does not take the bandwidth
     *  the mouth needs. */
    async rost(id, q = 0) {
      const v = talks.get(id);
      if (v && q >= 2) {
        if (!v.aac32) { const w = rorlig.wav(id); v.aac32 = w ? aac(w.subarray(44), 32) : Promise.resolve(null); }
        const b = await v.aac32;
        if (b) return { data: b, type: "audio/mp4" };
      }
      const a = v?.aac;
      if (a) return { data: a, type: "audio/mp4" };
      const w = rorlig.wav(id);
      return w ? { data: w, type: "audio/wav" } : null;
    },
    _rorlig: rorlig, _talks: talks, _rutaVid: rutaVid,
  };
}
