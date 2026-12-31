import { errors, reasonOf, whereOf } from './errors.mjs';   // Kevin o1795173774199: nothing fails silently
// Roulette beside the blackjack (Emil 30 Oct): its pages, its Table Studio tables and its share links, in one place so
// server.mjs only wires it in and the blackjack's routes, tables (studio-tables.json) and page policy stay untouched.
//   /studio/roulette/                 the roulette Table Studio (public/studio/roulette/, the same back office sign-in)
//   GET  /api/studio/roulette-table?slug=   a table's choices without its owner (the game reads them with ?table=)
//   POST /api/studio/roulette-table         builds a table (signed in, same origin, rate limited, like /api/studio/table)
//   /t/<slug>                         302 to the game when the slug is a roulette table (blackjack tables are matched first)
//   /roulette/                        the game page, behind the same demo gate as the blackjack page
//   POST /api/roulette/chat           a message to the shared table chat (roulette-bordchatt.mjs), 8 messages/min per guest
//   GET  /api/roulette/round?table=   the table's shared round (roulette-rounds.mjs): clock, previous and current round, history,
//                                     the guest's balance (saldo) and demo break (paus); all state is the server's (SQLite)
//   POST /api/roulette/bets           a guest's bets for the open round {table, namn, insatser: [{id, amount}], stanger}
//                                     -> {nr, antal, saldo}: the stakes are taken from the guest's balance on the server
//   POST /api/roulette/refill         {table}: the table's start balance again, only when the balance is below the minimum
// The game page gets its own Content-Security-Policy: the global one plus the hash of its inline import map (three.js)
// and blob: for the wheel module (js/hjul.mjs runs the wheel file's module as a blob). Every other page keeps the global one.
import { readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { createRouletteTables } from "./roulette-tables.mjs";
import { createRouletteRounds } from "./roulette-rounds.mjs";
import { createRouletteLipsync } from "./roulette-lipsync.mjs";
import { createRoulettePrat } from "./roulette-prat.mjs";
import { kroppFranKatalog } from "./roulette-kropp.mjs";
import { createBordchatt } from "./roulette-bordchatt.mjs";

// the roulette's own lip-sync endpoint (Emil 2 Nov: the same worker image as the blackjack's, plus Astrid's roulette
// avatar; not the PROD reserve). ROULETTE_RORLIG_ENDPOINT_ID overrides it. "STAGING rorlig rouletten (astrid2r)" on the
// customer's RunPod: template vbb9pdqbw4 = croupier-lipsync-worker 1994531 with AVATARS=astrid2r, RTX 4090/5090, 0–2 workers
const ROULETTE_ENDPOINT = "h3f2ss0wdbu7wp";

// A roulette that cannot start (catalogue or page missing) turns itself off and never takes the blackjack server down.
// SV2-885 part 8: a refusal's key and values beside the English (roulette-rounds.mjs fel(); text.mjs srv on the page)
const keyed = (e) => ({ error: e.message, ...(e.key ? { key: e.key } : {}), ...(e.values ? { values: e.values } : {}) });

export function createRouletteRoutes(opts) {
  try { return rouletteRoutes(opts); }
  catch (e) { errors.error("roulette", "off", { reason: reasonOf(e), where: whereOf(e) }); return { api: async () => false, http: async () => false, tables: { get: () => null } }; }
}

function rouletteRoutes({ publicDir, tablesFile, reserved = () => false, isOtherTable = () => false, sendFile, json, body, bo,
  sameOrigin = () => true, apiLimit = () => true, clientAddress = () => "", onCreated = () => {}, gate = null, strict = false, denied = null,
  chat = null, guest = () => null, onChat = () => {}, rounds = createRouletteRounds(), lipsync = null, errlog = null }) {
  // the dealer's chat replies with lip sync (roulette-lipsync.mjs): lipsync = { on(), apiKey, publicBase(), voice(text, lang)
  // -> PCM s16le 24 kHz, endpointId? }; off (text only) without a key, a voice or an endpoint
  const katalog = JSON.parse(readFileSync(path.join(publicDir, "roulette", "katalog.json"), "utf8"));
  // one Astrid for everyone at a table (Emil 5 Nov, roulette-kropp.mjs): the table's chain of clips, the same on every page
  let kropp = null;
  try { kropp = kroppFranKatalog(katalog, publicDir); } catch (e) { errors.error("roulette", "chain.off", { reason: reasonOf(e) }); }
  let lip = null;
  try {
    if (lipsync) lip = createRouletteLipsync({ apiKey: typeof lipsync.apiKey === "function" ? lipsync.apiKey() : lipsync.apiKey,
      endpointId: process.env.ROULETTE_RORLIG_ENDPOINT_ID ?? lipsync.endpointId ?? ROULETTE_ENDPOINT, publicBase: lipsync.publicBase,
      publicDir, katalog, voice: lipsync.voice, kropp: kropp ?? undefined, bokfil: path.join(path.dirname(tablesFile), "gpu-bokningar.json"),
      on: lipsync.on ?? (() => true), log: lipsync.log ?? console.log, alert: lipsync.alert ?? null });
  } catch (e) { errors.error("roulette", "lipsync.off", { reason: reasonOf(e) }); lip = null; }
  // "No more bets" (Emil 3 Nov): her replies and lines keep clear of every round's close (roulette-lipsync.mjs undvik)
  // Emil 3 Nov evening: and of the landing, for the round that spins as well as the one open for bets
  if (lip) lip.setRundor((key) => { const [k, o] = roomOf(key); return rounds.lage(k, null, o).rundor; });
  // the dealer talks on her own (roulette-prat.mjs): congratulates, comments on the action, small talk and questions
  const prat = chat && lip ? createRoulettePrat({ chat, lip, log: lipsync?.log ?? console.log }) : null;
  const tables = createRouletteTables(tablesFile, katalog, { reserved });
  // the shared table chat (Emil 5 Nov, roulette-bordchatt.mjs): everyone at a table sees every message (rough ones never)
  // and hears her replies, said to the whole table
  const bord = createBordchatt({ chat, lip, log: lipsync?.log ?? console.log,
    info: (key) => { const t = tables.get(key), d = t?.dealer ?? katalog.standard.dealer; return { dealer: d, lang: t?.lang ?? "en", namn: katalog.dealers[d]?.namn ?? "Astrid" }; },
    spelare: (key) => prat?.namn(key) ?? [], styckMax: (key) => prat?.styckMax(key) ?? 0, chattat: (key) => prat?.chattat(key), svarat: (key, o) => prat?.svarat(key, o),
    rundor: (key) => { const [k, o] = roomOf(key); return rounds.lage(k, null, o).rundor; } });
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
    return [t ? t.slug : "demo", { kast: [].concat(d.kast).length, balance: L.balance ?? 2500,
      limit: { min: L.min ?? 1, maxPerBet: L.maxPerBet ?? 2000, maxTotal: L.maxTotal ?? 10000 } }];
  };
  // who is at the table (the mobile client, Emil 12 Nov): every page says with its poll which client it is (vy=m the
  // phone layout, vy=d the desktop one); a guest seen in the last 8 s is at the table. -> { alla, mobil, desktop }
  const narvaro = new Map();
  const vidBordet = (key, g, vy) => {
    const t = Date.now(), B = narvaro.get(key) ?? narvaro.set(key, new Map()).get(key);
    if (g) B.set(g, { at: t, vy: vy === "m" ? "m" : "d" });
    let mobil = 0, desktop = 0;
    for (const [k, v] of B) { if (t - v.at > 8000) { B.delete(k); continue; } if (v.vy === "m") mobil++; else desktop++; }
    if (narvaro.size > 500) for (const [k, v] of narvaro) if (!v.size) narvaro.delete(k);
    return { alla: mobil + desktop, mobil, desktop };
  };
  const betTimes = new Map();
  // G4 (eCOGRA, restart): a failure of the round store itself (SQLite busy or a constraint, e.g. two processes on one database
  // during a deploy, or a round drawn by the other one) is not the player's mistake: 503 with omstart, so the page says the
  // table is restarting and the bets are safe, and asks again. The player's own errors keep their 400/409.
  const OMSTART = "The table is restarting. Your bets are safe. Try again in a moment.";
  const storeFault = (e) => /^ERR_SQLITE/.test(e?.code ?? "") || e?.message === "Round already drawn";
  const omstart = (res, e) => { errors.error("roulette", "round_store.failed", { reason: reasonOf(e) }); json(res, 503, { error: OMSTART, omstart: true }); };
  async function roundApi(req, res, route) {
    if (route === "roulette/round") {
      if (req.method !== "GET") { json(res, 405, { error: "Use GET" }); return true; }
      const [key, opt] = roomOf(new URL(req.url, "http://x").searchParams.get("table"));
      const g = guestOf(req, res);
      let s;
      // SV2-904 (Ian): 503 + omstart only for a fault of the round store; any other error is a plain 500 (never "your bets are safe")
      try { s = rounds.lage(key, g, opt); }
      catch (e) { if (storeFault(e)) omstart(res, e); else { errors.error("roulette", "round.read_failed", { reason: reasonOf(e), where: whereOf(e) }); json(res, 500, { error: "The table could not be read.", key: "table_unreadable" }); } return true; }
      if (lip) for (const r of s.rundor) lip.beslut(key, r);              // the landing planned from the first poll (spans kept free)
      lip?.narvaro();                                                      // someone has the game open (not activity: see warm)
      // styck: ms the page needs per mouth piece (slow internet, measured by the page): her lines to the table get the
      // lead the slowest active player needs (roulette-lipsync.mjs forsprang)
      const styck = Math.max(0, Math.min(3000, Number(new URL(req.url, "http://x").searchParams.get("styck")) || 0));
      if (prat) { prat.sedd(key, g, styck); prat.tick(key, s, { lang: tables.get(key)?.lang ?? "en" }); }
      // the table's chain of clips (every page shows the same Astrid, Emil 5 Nov); a chain laid again
      // changes from there, and her talk over it gets a new map
      const kr = kropp ? kropp.kedja(key, s.rundor) : null;
      if (lip && kr?.andrad != null) lip.omkarta(key, kr.andrad);
      // her lines to the whole table (said with voice and lip sync from startAt; the page shows the text then), and the
      // shared chat (the lines, whom she is answering, a reply on its way: the page polls faster)
      // gpu: whether the lip sync's worker is connected and approved (the page's loading screen waits for it, Emil 6 Nov);
      // ?vantar=1 from a page waiting behind it (the worker's test is then looked at every 3 s)
      const vantar = new URL(req.url, "http://x").searchParams.get("vantar") === "1";
      const vid = vidBordet(key, g, new URL(req.url, "http://x").searchParams.get("vy"));
      json(res, 200, { ...s, vid, ...(kr ? { kropp: kr.kedja } : {}), ...(lip ? { tal: lip.bordTal(key), gpu: lip.gpu(vantar) } : {}), chatt: bord.lage(key, g) }); return true;
    }
    if (req.method !== "POST") { json(res, 405, { error: "Use POST" }); return true; }
    if (!sameOrigin(req)) { json(res, 403, { error: "Invalid origin" }); return true; }
    const g = guestOf(req, res), now = Date.now();
    const times = (betTimes.get(g) ?? []).filter((t) => now - t < 10000);
    if (times.length >= 40) { json(res, 429, { error: "Slow down a little", key: "slow_down" }); return true; }
    betTimes.set(g, [...times, now]);
    if (betTimes.size > 5000) for (const [k, v] of betTimes) if (now - v.at(-1) > 60000) betTimes.delete(k);
    let input;
    try { input = await body(req); } catch { json(res, 400, { error: "Invalid body", key: "invalid_body" }); return true; }
    const [key, opt] = roomOf(input?.table);
    // a refill (server side, Kevin o1794935250962): only on an empty balance with nothing staked
    if (route === "roulette/refill") {
      try { json(res, 200, rounds.fyll(key, g, opt)); } catch (e) { if (storeFault(e)) omstart(res, e); else json(res, 409, keyed(e)); }
      return true;
    }
    // a bet is a player's activity: her talk and a warm worker for 5 min (Emil 2 Nov: never an open page by itself)
    if (Array.isArray(input?.insatser) && input.insatser.length) { prat?.aktiv(key, g, String(input?.namn ?? "").slice(0, 18) || null); lip?.warm(); }
    try { json(res, 200, rounds.satsa(key, g, { namn: input?.namn, insatser: input?.insatser, stanger: input?.stanger }, opt)); }
    catch (e) { if (storeFault(e)) omstart(res, e); else json(res, e.stangd ? 409 : 400, keyed(e)); }
    return true;
  }

  // the shared table chat (Emil 5 Nov, roulette-bordchatt.mjs): POST /api/roulette/chat {table, text, name, state} ->
  // {status: 'ok', id} once checked (everyone at the table sees it, her reply comes with the round state), or {status:
  // 'stoppad', orsak, notis} (shown to nobody else); /forget clears what the dealer remembers
  const chatTimes = new Map();
  async function chatApi(req, res, route) {
    if (req.method !== "POST") { json(res, 405, { error: "Use POST" }); return true; }
    if (!sameOrigin(req)) { json(res, 403, { error: "Invalid origin" }); return true; }
    const had = guest(req), g = guestOf(req, res);
    // the dealer remembers a guest by the blackjack's guest cookie
    const who = had ?? clientAddress(req), now = Date.now();   // without a cookie yet: limited by address
    if (route === "roulette/chat/forget") { chat?.forget(g); json(res, 200, { ok: true }); return true; }
    const times = (chatTimes.get(who) ?? []).filter((t) => now - t < 60000);
    if (times.length >= 8) { json(res, 429, { error: "Slow down a little" }); return true; }
    chatTimes.set(who, [...times, now]);
    if (chatTimes.size > 5000) for (const [k, v] of chatTimes) if (now - v.at(-1) > 60000) chatTimes.delete(k);
    let input;
    try { input = await body(req); } catch { json(res, 400, { error: "Invalid body" }); return true; }
    const [key] = roomOf(input?.table), namn = String(input?.name ?? "").slice(0, 18) || null;
    prat?.aktiv(key, g, namn);
    lip?.warm();                                                           // a chat message is activity (a cold worker is ordered now)
    const r = await bord.skicka({ key, guest: g, namn, text: input?.text, state: input?.state ?? {}, vy: input?.vy });
    if (r.status === "tom") { json(res, 400, { error: "Empty message" }); return true; }
    onChat(req, r);
    json(res, 200, r);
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
    // a warm worker for a test (Emil 3 Nov): signed in to the back office only (it costs while it runs); {pa, minuter}, or
    // {mer: minuter} for more time on the one running (Emil 5 Nov); {pa, minuter, antal}: 1-3 of them, {boka: {fran, tills,
    // antal}} and {avboka: id}: bookings the server starts and stops on its own (Emil 23 Nov)
    if (route === "roulette/lip/varm") {
      if (req.method !== "POST") { json(res, 405, { error: "Use POST" }); return true; }
      if (!sameOrigin(req)) { json(res, 403, { error: "Invalid origin" }); return true; }
      if (!(await user(req))) { json(res, 401, { error: "Sign in required" }); return true; }
      let b = {};
      try { b = (await body(req)) ?? {}; } catch {}
      try { json(res, 200, b.boka ? lip.varmBoka(b.boka) : b.avboka ? lip.varmAvboka(b.avboka) : b.mer != null ? lip.varmMer(b.mer) : b.pa ? await lip.varmStart(b.minuter, b.antal) : await lip.varmStopp()); }
      catch (e) { json(res, e.status ?? 502, { error: e.message }); }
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
        prat.valkommen(key, g, String(input.namn ?? "").slice(0, 18) || null, { lang: tables.get(key)?.lang ?? "en" }).catch(errlog?.catcher({ fn: "prat:roulette-valkommen", table: key, player: g }) ?? (() => {}));   // errlog: logged, still swallowed
      }
      json(res, 200, { ready: lip.ready(), gpu: lip.gpu() }); return true;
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
  // DEMO_GATE_STRICT=1 (solvifyab 18 Nov): the roulette's JSON API follows its page: without the signed-in session the
  // answer is 401 for every roulette route (round, bets, refill, chat, lip sync, the studio table read), as the blackjack's
  // game API. Only /api/roulette/lip/status stays open, as the blackjack's /api/lipsync-status: the pod scripts read it.
  const ROULETTE_API = (route) => route.startsWith("roulette/") || route === "studio/roulette-table";
  async function api(req, res, route) {
    if (strict && gateOn() && ROULETTE_API(route) && route !== "roulette/lip/status" && !(await user(req))) {
      json(res, 401, { error: "Sign in required" }); return true;
    }
    if (route === "roulette/chat" || route === "roulette/chat/forget") return chatApi(req, res, route);
    if (route === "roulette/round" || route === "roulette/bets" || route === "roulette/refill") return roundApi(req, res, route);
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
    // Emil 27 Nov: one page for both games' GPUs (they share the endpoint), /studio/varm; the old address leads there
    if (p === "/studio/varm") { sendFile(req, res, path.join(publicDir, "studio", "varm.html")); return true; }
    if (p === "/studio/roulette/varm") { redirect(res, "/studio/varm"); return true; }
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
