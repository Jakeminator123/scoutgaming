// Roulette beside the blackjack (Emil 30 Oct): its pages, its Table Studio tables and its share links, in one place so
// server.mjs only wires it in and the blackjack's routes, tables (studio-tables.json) and page policy stay untouched.
//   /studio/roulette/                 the roulette Table Studio (public/studio/roulette/, the same back office sign-in)
//   GET  /api/studio/roulette-table?slug=   a table's choices without its owner (the game reads them with ?table=)
//   POST /api/studio/roulette-table         builds a table (signed in, same origin, rate limited, like /api/studio/table)
//   /t/<slug>                         302 to the game when the slug is a roulette table (blackjack tables are matched first)
//   /roulette/                        the game page, behind the same demo gate as the blackjack page
//   POST /api/roulette/chat           the dealer's chat reply (roulette-chat.mjs, when a chat is given), 8 messages/min per guest
//   GET  /api/roulette/round?table=   the table's shared round (roulette-rounds.mjs): clock, previous and current round, history
//   POST /api/roulette/bets           a guest's bets for the open round {table, namn, insatser: [{id, amount}], stanger}
// The game page gets its own Content-Security-Policy: the global one plus the hash of its inline import map (three.js)
// and blob: for the wheel module (js/hjul.mjs runs the wheel file's module as a blob). Every other page keeps the global one.
import { readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { createRouletteTables } from "./roulette-tables.mjs";
import { createRouletteRounds } from "./roulette-rounds.mjs";
import { createRouletteLipsync } from "./roulette-lipsync.mjs";
import { createRoulettePrat } from "./roulette-prat.mjs";

// the roulette's own lip-sync endpoint (Emil 2 Nov: the same worker image as the blackjack's, plus Astrid's roulette
// avatar; not the PROD reserve). ROULETTE_RORLIG_ENDPOINT_ID overrides it. "STAGING rorlig rouletten (astrid2r)" on the
// customer's RunPod: template vbb9pdqbw4 = croupier-lipsync-worker 1994531 with AVATARS=astrid2r, RTX 4090/5090, 0–2 workers
const ROULETTE_ENDPOINT = "h3f2ss0wdbu7wp";

// A roulette that cannot start (catalogue or page missing) turns itself off and never takes the blackjack server down.
export function createRouletteRoutes(opts) {
  try { return rouletteRoutes(opts); }
  catch (e) { console.error("roulette off:", e.message); return { api: async () => false, http: async () => false, tables: { get: () => null } }; }
}

function rouletteRoutes({ publicDir, tablesFile, reserved = () => false, isOtherTable = () => false, sendFile, json, body, bo,
  sameOrigin = () => true, apiLimit = () => true, clientAddress = () => "", onCreated = () => {}, gate = null, strict = false, denied = null,
  chat = null, guest = () => null, onChat = () => {}, rounds = createRouletteRounds(), lipsync = null }) {
  // the dealer's chat replies with lip sync (roulette-lipsync.mjs): lipsync = { on(), apiKey, publicBase(), voice(text, lang)
  // -> PCM s16le 24 kHz, endpointId? }; off (text only) without a key, a voice or an endpoint
  let lip = null;
  try {
    if (lipsync) lip = createRouletteLipsync({ apiKey: typeof lipsync.apiKey === "function" ? lipsync.apiKey() : lipsync.apiKey,
      endpointId: process.env.ROULETTE_RORLIG_ENDPOINT_ID ?? lipsync.endpointId ?? ROULETTE_ENDPOINT, publicBase: lipsync.publicBase,
      publicDir, katalog: JSON.parse(readFileSync(path.join(publicDir, "roulette", "katalog.json"), "utf8")), voice: lipsync.voice,
      on: lipsync.on ?? (() => true), log: lipsync.log ?? console.log, alert: lipsync.alert ?? null });
  } catch (e) { console.error("roulette lip sync off:", e.message); lip = null; }
  // "No more bets" (Emil 3 Nov): her replies and lines keep clear of every round's close (roulette-lipsync.mjs undvik)
  // Emil 3 Nov evening: and of the landing, for the round that spins as well as the one open for bets
  if (lip) lip.setRundor((key) => { const [k, o] = roomOf(key); return rounds.lage(k, null, o).rundor; });
  // the dealer talks on her own (roulette-prat.mjs): congratulates, comments on the action, small talk and questions
  const prat = chat && lip ? createRoulettePrat({ chat, lip, log: lipsync?.log ?? console.log }) : null;
  const katalog = JSON.parse(readFileSync(path.join(publicDir, "roulette", "katalog.json"), "utf8"));
  const tables = createRouletteTables(tablesFile, katalog, { reserved });
  const index = path.join(publicDir, "roulette", "index.html");
  const hashes = [...readFileSync(index, "utf8").matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
    .map(m => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`).join(" ");
  const pagePolicy = res => {
    const c = res.getHeader("Content-Security-Policy");
    if (typeof c === "string") res.setHeader("Content-Security-Policy", c.replace("script-src 'self'", `script-src 'self' blob: ${hashes}`));
  };
  const redirect = (res, to) => { res.writeHead(302, { Location: to, "Cache-Control": "no-store" }); res.end(); };
  const user = async req => { try { return await bo.user(req.headers); } catch { return null; } };
  const gateOn = () => Boolean(gate?.on);

  // the blackjack's guest cookie; a roulette-only visitor gets it here, in the same format
  const guestOf = (req, res) => {
    let g = guest(req);
    if (!g) { g = randomBytes(32).toString("hex"); res.setHeader("Set-Cookie", `astrid_guest=${g}; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000${req.headers?.["x-forwarded-proto"] === "https" ? "; Secure" : ""}`); }
    return g;
  };

  // the shared round: the room is the table (or "demo" without one); its dealer's throw clips and its limits
  const roomOf = (slug) => {
    const t = tables.get(String(slug ?? "")), d = katalog.dealers[t?.dealer ?? katalog.standard.dealer] ?? katalog.dealers[katalog.standard.dealer];
    const L = katalog.limits[t?.limit ?? katalog.standard.limit] ?? {};
    return [t ? t.slug : "demo", { kast: [].concat(d.kast).length, limit: { min: L.min ?? 1, maxPerBet: L.maxPerBet ?? 2000, maxTotal: L.maxTotal ?? 10000 } }];
  };
  const betTimes = new Map();
  async function roundApi(req, res, route) {
    if (route === "roulette/round") {
      if (req.method !== "GET") { json(res, 405, { error: "Use GET" }); return true; }
      const [key, opt] = roomOf(new URL(req.url, "http://x").searchParams.get("table"));
      const g = guestOf(req, res), s = rounds.lage(key, g, opt);
      if (lip) for (const r of s.rundor) lip.beslut(key, r);              // a reply's chain assumed the other decision: remapped
      lip?.narvaro();                                                      // someone has the game open (not activity: see warm)
      // styck: ms the page needs per mouth piece (slow internet, measured by the page): her lines to the table get the
      // lead the slowest active player needs (roulette-lipsync.mjs forsprang)
      const styck = Math.max(0, Math.min(3000, Number(new URL(req.url, "http://x").searchParams.get("styck")) || 0));
      if (prat) { prat.sedd(key, g, styck); prat.tick(key, s, { lang: tables.get(key)?.lang ?? "en" }); }
      // her lines to the whole table (said with voice and lip sync from startAt; the page shows the text then)
      json(res, 200, lip ? { ...s, tal: lip.bordTal(key) } : s); return true;
    }
    if (req.method !== "POST") { json(res, 405, { error: "Use POST" }); return true; }
    if (!sameOrigin(req)) { json(res, 403, { error: "Invalid origin" }); return true; }
    const g = guestOf(req, res), now = Date.now();
    const times = (betTimes.get(g) ?? []).filter((t) => now - t < 10000);
    if (times.length >= 40) { json(res, 429, { error: "Slow down a little" }); return true; }
    betTimes.set(g, [...times, now]);
    if (betTimes.size > 5000) for (const [k, v] of betTimes) if (now - v.at(-1) > 60000) betTimes.delete(k);
    let input;
    try { input = await body(req); } catch { json(res, 400, { error: "Invalid body" }); return true; }
    const [key, opt] = roomOf(input?.table);
    // a bet is a player's activity: her talk and a warm worker for 5 min (Emil 2 Nov: never an open page by itself)
    if (Array.isArray(input?.insatser) && input.insatser.length) { prat?.aktiv(key, g, String(input?.namn ?? "").slice(0, 18) || null); lip?.warm(); }
    try { json(res, 200, rounds.satsa(key, g, { namn: input?.namn, insatser: input?.insatser, stanger: input?.stanger }, opt)); }
    catch (e) { json(res, e.stangd ? 409 : 400, { error: e.message }); }
    return true;
  }

  // the dealer chat (text): POST /api/roulette/chat {table, text, name, lang, state} -> {text}; /forget clears what the dealer remembers
  const chatTimes = new Map();
  async function chatApi(req, res, route) {
    if (req.method !== "POST") { json(res, 405, { error: "Use POST" }); return true; }
    if (!sameOrigin(req)) { json(res, 403, { error: "Invalid origin" }); return true; }
    if (!chat) { json(res, 503, { error: "Chat is not available" }); return true; }
    const had = guest(req), g = guestOf(req, res);
    // the dealer remembers a guest by the blackjack's guest cookie
    const who = had ?? clientAddress(req), now = Date.now();   // without a cookie yet: limited by address
    if (route === "roulette/chat/forget") { chat.forget(g); json(res, 200, { ok: true }); return true; }
    const times = (chatTimes.get(who) ?? []).filter((t) => now - t < 60000);
    if (times.length >= 8) { json(res, 429, { error: "Slow down a little" }); return true; }
    chatTimes.set(who, [...times, now]);
    let input;
    try { input = await body(req); } catch { json(res, 400, { error: "Invalid body" }); return true; }
    const t = tables.get(String(input?.table ?? "")), dealer = t?.dealer ?? katalog.standard.dealer;
    if (prat) { const k = t ? t.slug : "demo"; prat.chattat(k); prat.aktiv(k, g, String(input?.name ?? "").slice(0, 18) || null); }
    lip?.warm();                                                           // a chat message is activity (a cold worker is ordered now)
    // A (Emil 3 Nov evening, "slow replies must never come from our design"): the brain is told how long she can talk
    // before the next span kept free (the throw's "No more bets", the landing), so the reply is said at once
    let tid = null;
    if (lip && input?.vila && lip.ready()) {
      try { const [rkey] = roomOf(input?.table); tid = lip.tid(rkey, { styck: Math.max(0, Math.min(3000, Number(input.vila.styck) || 0)) }); } catch { tid = null; }
    }
    const r = await chat.reply({ dealer, guest: g, name: input?.name, text: input?.text, tableId: t ? t.slug : "demo", lang: t?.lang ?? "en", state: input?.state ?? {},
      maxSek: tid?.maxMs ? tid.maxMs / 1000 : null });
    if (!r) { json(res, 400, { error: "Empty message" }); return true; }
    onChat(req, r);
    // with lip sync: the voice and the mouth on the guest's screen from talk.startAt (the page shows the text then);
    // without (no worker, no voice, too slow): the text at once
    let talk = null;
    if (lip && input?.vila) {
      try {
        const [rkey, ropt] = roomOf(input?.table), cur = rounds.lage(rkey, g, ropt).rundor.at(-1);
        const v = input.vila, sn = Number(v.startAt);
        talk = await lip.svar({ text: r.text, lang: t?.lang ?? "en", key: rkey, round: cur,
          vila: { fil: String(v.fil ?? "").replace(/^.*\//, ""), startAt: Number.isFinite(sn) ? sn : Date.now(), lugn: Boolean(v.lugn) },
          styck: Math.max(0, Math.min(3000, Number(v.styck) || 0)), gast: g });
      } catch (e) { console.error("roulette läppsynk:", e.message); talk = null; }
    }
    // E: a reply that got no voice and mouth at all (no worker up, or no time) is counted too (the page never reports it)
    if (lip && input?.vila && !talk) rapport(g, t ? t.slug : "demo", { kind: "answer", rost: false, orsak: lip.ready() ? "ingen-tid" : "ingen-gpu" });
    json(res, 200, talk ? { text: r.text, talk } : { text: r.text });
    return true;
  }

  // E (Emil 3 Nov): what each line became on each player's screen, sent by the page when the line is over (voice or text
  // only and why, how much of the mouth was there when the voice started, frames with and without a mouth while it was
  // heard). No names and no guest token: a short hash groups one player's lines. The last 300 in memory.
  const rapporter = [], rapTider = new Map();
  const tal = (x, max = 1e6) => (Number.isFinite(+x) ? Math.max(-max, Math.min(max, Math.round(+x * 100) / 100)) : null);
  const ord = (x, n = 24) => (typeof x === "string" ? x.replace(/[^\w.:-]/g, "").slice(0, n) : null);
  function rapport(g, key, b) {
    const r = { at: new Date().toISOString(), bord: key, spelare: createHash("sha256").update(String(g)).digest("hex").slice(0, 6), kind: ord(b.kind),
      rost: Boolean(b.rost), orsak: ord(b.orsak), dur: tal(b.dur, 60), styck: tal(b.styck, 1e4), redo: tal(b.redo, 1e4), behov: tal(b.behov, 1e4), fore: tal(b.fore, 60),
      takt: tal(b.takt, 1e4), sen: tal(b.sen, 6e4), rostVid: tal(b.rostVid, 6e4), rostFel: ord(b.rostFel), rutor: tal(b.rutor), mun: tal(b.mun), lant: tal(b.lant), kroppSen: tal(b.kroppSen), svarstid: tal(b.svarstid, 6e4),
      tyst: tal(b.tyst), ingaBitar: tal(b.ingaBitar), falKlipp: tal(b.falKlipp), mobil: Boolean(b.mobil), natet: ord(b.natet, 8), downlink: tal(b.downlink, 1e4),
      niva: tal(b.niva, 9), bw: tal(b.bw, 1e7), nivaer: Array.isArray(b.nivaer) ? b.nivaer.slice(0, 3).map((x) => tal(x, 1e4) ?? 0) : null, startKbps: tal(b.startKbps, 1e7) };
    rapporter.push(r); if (rapporter.length > 300) rapporter.shift();
    const andel = r.rutor ? Math.round((100 * r.mun) / r.rutor) : null;
    console.log(`roulette läppsynk rapport [${key}] ${r.kind} ${r.rost ? `röst, mun ${andel ?? "-"} % (${r.mun}/${r.rutor}, utan bitar ${r.ingaBitar}, fel klipp ${r.falKlipp})` : `bara text (${r.orsak})`} styck ${r.styck} ms, nivå ${r.niva} (bitar per nivå ${JSON.stringify(r.nivaer)}), ${r.redo}/${r.behov} rutor, takt ${r.takt}`);
  }
  function sammanfattning() {
    const m = rapporter.filter((r) => r.rost), sum = (k, l = m) => l.reduce((a, r) => a + (r[k] ?? 0), 0), orsaker = {};
    for (const r of rapporter) if (!r.rost) orsaker[r.orsak ?? "?"] = (orsaker[r.orsak ?? "?"] ?? 0) + 1;
    const rutor = sum("rutor");
    return { repliker: rapporter.length, medRost: m.length, baraText: rapporter.length - m.length, orsaker,
      munAndel: rutor ? +(sum("mun") / rutor).toFixed(3) : null, lanade: rutor ? +(sum("lant") / rutor).toFixed(3) : null,
      utanBitar: rutor ? +(sum("ingaBitar") / rutor).toFixed(3) : null, felKlipp: rutor ? +(sum("falKlipp") / rutor).toFixed(3) : null };
  }

  // the lip sync's pieces for the page (it polls, like the blackjack's catch-up): GET roulette/lip/<id> the index (and the
  // chain), roulette/lip/<id>/<del>?v= one piece (H.264), roulette/lip/<id>/ljud the voice (WAV); POST roulette/lip/warm
  // keeps a worker warm while someone is at the table; GET roulette/lip/status the worker; POST roulette/lip/rapport and
  // GET roulette/lip/rapporter the measurements (E)
  async function lipApi(req, res, route) {
    if (!lip) { json(res, 404, { error: "Lip sync is off" }); return true; }
    if (route === "roulette/lip/rapport") {
      if (req.method !== "POST") { json(res, 405, { error: "Use POST" }); return true; }
      if (!sameOrigin(req)) { json(res, 403, { error: "Invalid origin" }); return true; }
      const g = guestOf(req, res), now = Date.now(), tider = (rapTider.get(g) ?? []).filter((t) => now - t < 60_000);
      if (tider.length >= 20) { json(res, 429, { error: "Slow down a little" }); return true; }
      rapTider.set(g, [...tider, now]);
      if (rapTider.size > 5000) for (const [k, v] of rapTider) if (now - v.at(-1) > 60_000) rapTider.delete(k);
      let b;
      try { b = await body(req); } catch { json(res, 400, { error: "Invalid body" }); return true; }
      if (!b || typeof b !== "object") { json(res, 400, { error: "Invalid body" }); return true; }
      rapport(g, roomOf(b.table)[0], b);
      json(res, 200, { ok: true }); return true;
    }
    // a reply whose mouth was not there in time on a fast connection: the same voice laid again, a little later (Emil 3 Nov)
    const om = /^roulette\/lip\/([0-9a-f-]{36})\/igen$/.exec(route);
    if (om) {
      if (req.method !== "POST") { json(res, 405, { error: "Use POST" }); return true; }
      if (!sameOrigin(req)) { json(res, 403, { error: "Invalid origin" }); return true; }
      const g = guestOf(req, res), now = Date.now(), tider = (rapTider.get("igen:" + g) ?? []).filter((t) => now - t < 60_000);
      if (tider.length >= 6) { json(res, 429, { error: "Slow down a little" }); return true; }
      rapTider.set("igen:" + g, [...tider, now]);
      let b;
      try { b = await body(req); } catch { json(res, 400, { error: "Invalid body" }); return true; }
      const [rkey, ropt] = roomOf(b?.table), v = b?.vila ?? {}, sn = Number(v.startAt);
      let talk = null;
      try {
        talk = await lip.igen(om[1], { key: rkey, gast: g, round: rounds.lage(rkey, g, ropt).rundor.at(-1),
          vila: { fil: String(v.fil ?? "").replace(/^.*\//, ""), startAt: Number.isFinite(sn) ? sn : Date.now(), lugn: Boolean(v.lugn) },
          styck: Math.max(0, Math.min(3000, Number(v.styck) || 0)) });
      } catch (e) { console.error("roulette läppsynk igen:", e.message); }
      json(res, talk ? 200 : 404, talk ? { talk } : { error: "Not again" }); return true;
    }
    // a warm worker for a test (Emil 3 Nov): signed in to the back office only (it costs while it runs); {pa, minuter}
    if (route === "roulette/lip/varm") {
      if (req.method !== "POST") { json(res, 405, { error: "Use POST" }); return true; }
      if (!sameOrigin(req)) { json(res, 403, { error: "Invalid origin" }); return true; }
      if (!(await user(req))) { json(res, 401, { error: "Sign in required" }); return true; }
      let b = {};
      try { b = (await body(req)) ?? {}; } catch {}
      try { json(res, 200, b.pa ? await lip.varmStart(b.minuter) : await lip.varmStopp()); }
      catch (e) { json(res, 502, { error: e.message }); }
      return true;
    }
    if (route === "roulette/lip/rapporter") { json(res, 200, { ...sammanfattning(), senaste: rapporter.slice(-40).reverse() }); return true; }
    if (route === "roulette/lip/warm") {
      if (req.method !== "POST") { json(res, 405, { error: "Use POST" }); return true; }
      if (!sameOrigin(req)) { json(res, 403, { error: "Invalid origin" }); return true; }
      // {table, namn, valkommen: true} when the game has just been opened (Emil 3 Nov): a worker now, and her welcome
      let input = {};
      try { input = await body(req); } catch {}
      const g = guestOf(req, res);
      lip.warm();
      if (input?.valkommen && prat) {
        const [key] = roomOf(input.table);
        prat.valkommen(key, g, String(input.namn ?? "").slice(0, 18) || null, { lang: tables.get(key)?.lang ?? "en" }).catch(() => {});
      }
      json(res, 200, { ready: lip.ready() }); return true;
    }
    if (route === "roulette/lip/status") { json(res, 200, { on: lip.ready(), status: lip.status() }); return true; }
    const m = /^roulette\/lip\/([0-9a-f-]{36})(?:\/(ljud|\d+))?$/.exec(route);
    if (!m || req.method !== "GET") { json(res, 404, { error: "Not found" }); return true; }
    const [, id, del] = m;
    if (!del) {
      // ?efter=n: answered when there are more than n pieces (or the talk is done), at most 1.5 s later
      const efter = new URL(req.url, "http://x").searchParams.get("efter");
      const i = efter !== null && /^\d{1,4}$/.test(efter) ? await lip.indexEfter(id, +efter) : lip.index(id);
      if (!i) json(res, 404, { error: "No such talk" }); else json(res, 200, i); return true;
    }
    if (del === "ljud") {
      const r = await lip.rost(id, +(new URL(req.url, "http://x").searchParams.get("q") ?? 0) || 0);   // AAC when made, else WAV
      if (!r) { json(res, 404, { error: "No voice" }); return true; }
      res.writeHead(200, { "Content-Type": r.type, "Content-Length": r.data.length, "Cache-Control": "private, max-age=600" }); res.end(r.data); return true;
    }
    // ?q=1|2: the piece in a lower quality for a page with slow internet (roulette-lipsync.mjs NIVAER, Emil 3 Nov)
    const sp = new URL(req.url, "http://x").searchParams;
    const p = await lip.pieceQ(id, +del, +(sp.get("v") ?? 0) || 0, +(sp.get("q") ?? 0) || 0);
    if (!p) { json(res, 404, { error: "No such piece" }); return true; }
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": p.bytes.length, "Cache-Control": "private, max-age=600", "X-Lapp": encodeURIComponent(JSON.stringify(p.meta)), "X-Lapp-Q": String(p.q ?? 0) });
    res.end(p.bytes); return true;
  }

  // true when the route was roulette's
  async function api(req, res, route) {
    if (route === "roulette/chat" || route === "roulette/chat/forget") return chatApi(req, res, route);
    if (route === "roulette/round" || route === "roulette/bets") return roundApi(req, res, route);
    if (route.startsWith("roulette/lip")) return lipApi(req, res, route);
    if (route !== "studio/roulette-table") return false;
    if (req.method === "GET") {
      const t = tables.get(new URL(req.url, "http://x").searchParams.get("slug") ?? "");
      if (!t) { json(res, 404, { error: "No such table" }); return true; }
      const { owner, ...pub } = t;
      json(res, 200, { ...pub, url: tables.gameUrl(pub) }); return true;
    }
    if (req.method !== "POST") { json(res, 405, { error: "Use GET or POST" }); return true; }
    if (!sameOrigin(req)) { json(res, 403, { error: "Invalid origin" }); return true; }
    let who;
    try { who = await bo.user(req.headers); } catch { json(res, 503, { error: "Sign-in is unavailable. Try again shortly." }); return true; }
    if (!who) { json(res, 401, { error: "Sign in required" }); return true; }
    if (!apiLimit(clientAddress(req))) { json(res, 429, { error: "Please try again later" }); return true; }
    try {
      const input = await body(req);
      if ((who.hiddenDealers ?? []).includes(input?.dealer)) { json(res, 403, { error: "That dealer is not available for this account" }); return true; }
      const { owner, ...t } = tables.create(input, who.user);
      onCreated(req, who, t);
      json(res, 201, { ...t, url: tables.gameUrl(t) });
    } catch (e) { json(res, 400, { error: e.message }); }
    return true;
  }

  // true when the request was roulette's
  async function http(req, res) {
    const url = new URL(req.url, "http://x"), p = url.pathname;
    if (p === "/roulette") { redirect(res, "/roulette/" + url.search); return true; }
    if (p === "/studio/roulette") { redirect(res, "/studio/roulette/"); return true; }
    if (p === "/studio/roulette/") { sendFile(req, res, path.join(publicDir, "studio", "roulette", "index.html")); return true; }
    // the warm lip sync worker for tests (Emil 3 Nov): start, stop, and what the vakt sees; its actions need the sign-in
    if (p === "/studio/roulette/varm") { sendFile(req, res, path.join(publicDir, "studio", "roulette", "varm.html")); return true; }
    const share = /^\/t\/([a-z0-9_-]{1,40})\/?$/.exec(p);
    if (share && !isOtherTable(share[1]) && tables.get(share[1])) {
      if (strict && gateOn() && !(await user(req))) { denied(res); return true; }
      redirect(res, tables.gameUrl(tables.get(share[1]))); return true;
    }
    let file = null;
    try { file = path.normalize(path.join(publicDir, decodeURIComponent(p))); } catch { return false; }
    if (p !== "/roulette/" && file !== index) return false;
    // the gate as on the blackjack page: a table built in the studio, or a signed-in back office account
    if (gateOn()) {
      const table = tables.get(url.searchParams.get("table") ?? "");
      const who = strict || !table ? await user(req) : null;
      if (strict && !who) { denied(res); return true; }
      if (!table && !who) { redirect(res, gate.passwordPage); return true; }
    }
    pagePolicy(res);
    sendFile(req, res, index);
    return true;
  }

  return { api, http, tables, lipsync: lip };
}
