// The shared table chat (Emil 5 Nov: "the chat is shared by everyone, it gives a warmer, more familiar feel"). Every player
// at a table sees every message and hears Astrid's replies, said to the whole table (roulette-lipsync.mjs tal, on the
// table's own clips, roulette-kropp.mjs).
//   - A message is checked before anyone else sees it (roulette-moderering.mjs: the word lists at once, then the model): a
//     stopped one is shown to nobody but its sender, who gets a private note, and she never answers it, so the table never
//     waits for it. The others see a message ~1 s after it was sent (the check); the sender sees it at once.
//   - She is free: her reply is asked at once (roulette-chat.mjs bordSvar, which checks the message too) and the quick check
//     runs beside it; the first to answer decides whether the others see it.
//   - She is talking (or about to): the message is checked on its own at once, shown, and waits; when she is nearly done,
//     everything that came meanwhile goes to her together (Emil 23 Nov: "like a person who is in the conversation"): she
//     gives one reply, or two, to what is worth answering. A real question she had no room for is kept (at most
//     SENARE_MAX of them, SENARE_MS each, each one once) and taken up when the chat has been quiet for SENARE_TYST_MS.
//   - Players talking among themselves: she may stay quiet.
// The pages read the chat with the round state (GET /api/roulette/round: chatt) and poll fast while a reply is on its way
// (snart). Her lines appear in the chat when her voice starts (the page shows the text of a talk then); the chat's own copy
// of her line is for those who come later.
import { randomUUID, createHash } from "node:crypto";
import { createModerering } from "./roulette-moderering.mjs";

export const MOD_MS = 4000;       // the checks may take this long; then the message is shown (the word lists passed it)
export const SENARE_MAX = 3, SENARE_MS = 60_000, SENARE_TYST_MS = 8000;   // the questions kept for later (Emil 23 Nov: no long backlog)
export const FORE_MS = 6000;      // a reply to what came meanwhile is asked this long before she is free (brain, voice, lead)
const RADER = 60;
const clean = (s) => String(s ?? "").normalize("NFKC").replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim().slice(0, 280);
const cleanNamn = (s) => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 18) || "Guest";
const hash = (g) => createHash("sha256").update(String(g)).digest("hex");

/**
 * chat: roulette-chat.mjs (bordSvar, moderera), or null (the messages are shared, no replies); lip: roulette-lipsync.mjs,
 * or null (her replies as text); info(key) -> {dealer, lang, namn}; spelare(key) -> names at the table now;
 * styckMax(key) -> the slowest active page's ms per mouth piece; rundor(key) -> the table's rounds; chattat(key): someone
 * wrote (her small talk waits); svarat(key, { namn, text, svar, more }): she has answered (the show, roulette-prat.mjs:
 * a message with something to build on becomes her subject).
 */
export function createBordchatt({ chat = null, lip = null, moderering = createModerering(), info = () => ({ dealer: "astrid2", lang: "en", namn: "Astrid" }),
  spelare = () => [], styckMax = () => 0, rundor = () => [], chattat = () => {}, svarat = () => {}, now = Date.now, log = console.log, timer = setTimeout }) {
  const bord = new Map();
  const tab = (key) => bord.get(key) ?? bord.set(key, { rader: [], ko: [], senare: [], sist: 0, igang: false, timer: null, svarar: new Map(), publ: Promise.resolve() }).get(key);
  const ledig = (key) => (lip?.ledig ? lip.ledig(key) : 0);

  // the messages reach the table in the order they were sent (Emil 5 Nov: the first one is checked together with her reply,
  // which takes longer than the quick check of those that come while she answers it): one waits for the one before it
  function koa(key, m) {
    const B = tab(key), fore = B.publ;
    m.klar = B.publ = new Promise((ok) => { m.beslutad = ok; });
    m.fore = Promise.race([fore, new Promise((ok) => timer(ok, MOD_MS + 1000))]);   // (never stuck behind one)
  }
  function visa(key, m) {
    const B = tab(key);
    m.visad = true;
    m.fore.then(() => {
      B.rader.push({ id: m.id, at: now(), namn: m.namn, text: m.text, guest: m.guest, farg: parseInt(hash(m.guest ?? m.namn).slice(0, 4), 16) % 8, vy: m.vy ?? null });
      if (B.rader.length > RADER) B.rader.splice(0, B.rader.length - RADER);
      m.beslutad();
    });
  }
  // the note in the table's language (Paow's Swedish tables, 10 Nov)
  const stopp = (key, guest, why, m = null) => { if (m) m.fore.then(() => m.beslutad()); return { status: "stoppad", orsak: why, notis: moderering.stoppad(guest, why, key, info(key).lang) }; };
  // the names at the table: those the round polls see, and those who wrote lately
  const namnVid = (key) => {
    const t = now(), B = tab(key);
    return [...new Set([...(spelare(key) ?? []), ...B.rader.filter((r) => !r.dealer && t - r.at < 600_000).map((r) => r.namn)])];
  };
  const maxSek = (key) => {
    try { const g = lip?.tid?.(key, { styck: styckMax(key), round: rundor(key)?.at(-1) ?? null }); return g?.maxMs ? g.maxMs / 1000 : null; } catch { return null; }
  };
  // her reply: said to the whole table (with lip sync when a worker is up), or text in the chat
  async function saga(key, text, ms, r = null) {
    const B = tab(key), I = info(key);
    await Promise.all(ms.map((m) => m.klar));                         // her reply after the messages it answers
    let talk = null;
    if (lip?.tal) talk = await lip.tal({ key, text, lang: I.lang, kind: "answer", round: rundor(key)?.at(-1) ?? null, styck: styckMax(key) }).catch((e) => { log(`roulette chatt: ${e.message}`); return null; });
    const at = talk ? talk.startAt : now();
    B.rader.push({ id: talk?.id ?? randomUUID(), at, namn: I.namn, text, dealer: true, tal: talk?.id ?? null });
    if (B.rader.length > RADER) B.rader.splice(0, B.rader.length - RADER);
    for (const m of ms) B.svarar.set(m.id, { namn: m.namn, till: at });
    // the show: what she answered, and whether it is something to stay on (one player's message only)
    const namnen = [...new Set(ms.map((m) => m.namn))];                // (several messages from one player are one)
    try { svarat(key, { namn: ms.length === 1 ? r?.vem ?? ms[0].namn : namnen.length === 1 ? namnen[0] : null, text: ms.map((m) => m.text).join(' '), svar: text, more: ms.length === 1 && r?.more === true }); } catch (e) { log(`roulette chatt: ${e.message}`); }
  }
  const klar = (B, ms) => { for (const m of ms) if (B.svarar.get(m.id)?.till == null) B.svarar.delete(m.id); };

  function planera(key) {
    const B = tab(key);
    if (B.igang || B.timer || (!B.ko.length && !B.senare.length)) return;
    B.timer = timer(() => { B.timer = null; samla(key); }, Math.max(0, tyst(B) - now(), ledig(key) - FORE_MS - now()));
  }
  // only questions kept from before: she takes them up once the chat has been quiet for SENARE_TYST_MS
  const tyst = (B) => (B.ko.length || !B.senare.length ? 0 : Math.max(B.sist, ...B.senare.map((m) => m.parkerad)) + SENARE_TYST_MS);
  // what came while she was busy: all of it to her at once
  async function samla(key) {
    const B = tab(key);
    B.senare = B.senare.filter((m) => now() - m.parkerad < SENARE_MS);   // too old: the talk has moved on
    if (B.igang || (!B.ko.length && !B.senare.length)) return;
    if (ledig(key) - FORE_MS > now() + 50 || tyst(B) > now() + 50) { planera(key); return; }   // she got busier meanwhile (a line of her own), or the chat is not quiet yet
    const ms = [...B.senare.splice(0), ...B.ko.splice(0)], I = info(key);
    B.igang = true;
    try {
      const r = await chat.bordSvar({ dealer: I.dealer, tableId: key, lang: I.lang, state: ms[ms.length - 1].state ?? {}, maxSek: maxSek(key),
        meddelanden: ms.map((m) => ({ guest: m.guest, namn: m.namn, text: m.text, senare: m.parkerad != null })), spelare: namnVid(key) }).catch(() => null);
      // one reply or two, each said after the messages it answers (a brain that gives one text: one reply to them all)
      const svar = Array.isArray(r?.svar) ? r.svar : r?.text ? [{ text: r.text, nr: [] }] : [];
      for (const s of svar.slice(0, 2)) await saga(key, s.text, s.nr?.length ? s.nr.map((n) => ms[n]).filter(Boolean) : ms, r);
      // real questions she had no room for: kept a short while, each one once, the oldest dropped beyond SENARE_MAX
      for (const n of r?.senare ?? []) { const m = ms[n]; if (m && m.parkerad == null) { m.parkerad = now(); B.senare.push(m); } }
      if (B.senare.length > SENARE_MAX) B.senare.splice(0, B.senare.length - SENARE_MAX);
    } finally { klar(B, ms); B.igang = false; planera(key); }
  }

  return {
    /**
     * A player's message (POST /api/roulette/chat). → once it is checked (at most MOD_MS, or at once when stopped):
     * { status: 'ok', id } shown to the table; { status: 'stoppad', orsak, notis } shown to nobody else; { status: 'tom' }
     */
    async skicka({ key, guest, namn, text, state = {}, vy = null }) {   // vy: "m" from the mobile client, "d" from the desktop one (shown beside the name)
      const said = clean(text);
      if (!said) return { status: "tom" };
      const p = moderering.paus(guest);
      if (p) return { status: "stoppad", orsak: "paus", notis: moderering.notis("paus", p, info(key).lang) };
      const lokal = moderering.lokal(said);
      if (lokal) return stopp(key, guest, lokal);
      chattat(key);
      const B = tab(key), I = info(key), m = { id: randomUUID(), guest, namn: cleanNamn(namn), text: said, state, vy: vy === "m" || vy === "d" ? vy : null, visad: false };
      B.sist = now();
      koa(key, m);
      if (!chat?.bordSvar) { visa(key, m); await m.fore; return { status: "ok", id: m.id }; }
      // she is talking (or will be until a reply could be said): checked on its own, shown, and answered with the others
      if (B.igang || B.ko.length || ledig(key) > now() + FORE_MS) {
        const f = await chat.moderera({ text: said, dealer: I.dealer }).catch(() => null);
        if (f && f !== "ok") return stopp(key, guest, f, m);
        visa(key, m); B.ko.push(m); B.svarar.set(m.id, { namn: m.namn, till: null }); planera(key);
        return { status: "ok", id: m.id };
      }
      // she is free: her reply is asked at once, and the quick check runs beside it (Emil 5 Nov: the reply's own check took up
      // to 3 s; the quick one ~0.7 s, so the others see the question well before her answer). Whichever says first decides:
      // a stop from either one, and her reply is never said
      B.igang = true; B.svarar.set(m.id, { namn: m.namn, till: null });
      let svara;
      const beslut = new Promise((ok) => { svara = ok; });
      const ok = () => { if (m.visad || m.stoppad) return; clearTimeout(t); visa(key, m); svara({ status: "ok", id: m.id }); };
      const nej = (why) => { if (m.visad || m.stoppad) return false; m.stoppad = true; clearTimeout(t); svara(stopp(key, guest, why, m)); return true; };
      const t = timer(ok, MOD_MS);
      chat.moderera({ text: said, dealer: I.dealer }).catch(() => null).then((f) => { if (f === "ok") ok(); else if (f) nej(f); });
      (async () => {
        try {
          const r = await chat.bordSvar({ dealer: I.dealer, tableId: key, lang: I.lang, state, maxSek: maxSek(key), meddelanden: [{ guest, namn: m.namn, text: said }],
            spelare: namnVid(key), moderera: true }).catch(() => null);
          if (m.stoppad) return;                                       // the quick check stopped it: no reply
          if (r && r.flagga !== "ok") {
            if (!nej(r.flagga)) log(`roulette chatt [${key}]: flaggad (${r.flagga}) efter att den visats: inget svar`);
            return;
          }
          ok();
          if (r?.text) await saga(key, r.text, [m], r);
        } catch (e) { log(`roulette chatt: ${e.message}`); if (!m.stoppad) ok(); }
        finally { klar(B, [m]); B.igang = false; planera(key); }
      })();
      return beslut;
    },
    /** The chat for a page (with the round state): the last lines (hers once her voice has started), who she is answering,
     *  and snart: a reply is on its way (the page polls faster). din: the guest's own lines. */
    lage(key, guest = null) {
      const B = bord.get(key);
      if (!B) return { rader: [], svarar: [], snart: false };
      const t = now();
      for (const [id, s] of B.svarar) if (s.till !== null && s.till <= t) B.svarar.delete(id);
      const rader = B.rader.filter((r) => r.at <= t).sort((a, b) => a.at - b.at).slice(-30).map((r) => ({ id: r.id, at: r.at, namn: r.namn, text: r.text,
        ...(r.dealer ? { dealer: true, tal: r.tal } : { farg: r.farg, ...(r.vy ? { vy: r.vy } : {}) }), ...(guest && r.guest === guest ? { din: true } : {}) }));
      return { rader, svarar: [...new Set([...B.svarar.values()].map((s) => s.namn))], snart: B.igang || B.ko.length > 0 || B.svarar.size > 0 };
    },
    _bord: bord,   // (prov)
  };
}
