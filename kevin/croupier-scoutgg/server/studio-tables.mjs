// Table Studio (John's demo flow): an operator's table config, saved per slug. The share
// link /t/<slug> opens the real game on its own table with that dealer, room and language.
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { randomBytes } from "node:crypto";

// Betting limits per table preset. The server enforces them (shared-table.mjs and the engine);
// the studio and the game only show them. A refill adds the preset's starting balance again.
const preset = (name, min, max, sideMax, balance, chips) => Object.freeze({ name, min, max, sideMax, balance, chips: Object.freeze(chips) });
export const LIMIT_PRESETS = Object.freeze({
  casual: preset("Casual", 1, 500, 50, 500, [1, 5, 10, 25, 50, 100]),
  prive: preset("Privé", 5, 2000, 200, 1000, [5, 10, 25, 50, 100, 500]),
  high: preset("High Roller", 100, 25000, 1000, 50000, [100, 500, 1000, 5000, 10000, 25000]),
});
// Kevin 20 Nov: an operator picks the table's own chips in the studio. 3–7 different whole-dollar values, each inside the
// preset's min and max; the server takes bets only in them (shared-table.mjs). None given: the preset's own chips.
export const CHIPS_MIN = 3, CHIPS_MAX = 7;
export function chipsOf(limit, input) {
  const L = LIMIT_PRESETS[limit];
  if (input == null || input === "") return null;
  if (!L || !Array.isArray(input)) throw new Error("Invalid chips");
  const v = [...new Set(input.map(Number))].sort((a, b) => a - b);
  if (v.length < CHIPS_MIN || v.length > CHIPS_MAX || v.some(n => !Number.isInteger(n) || n < L.min || n > L.max))
    throw new Error(`Chips: ${CHIPS_MIN}–${CHIPS_MAX} different whole amounts from $${L.min} to $${L.max}`);
  return v.join() === L.chips.join() ? null : Object.freeze(v);
}
// Tables that were not built in the studio keep the demo's original limits.
export const DEFAULT_LIMITS = preset("Privé", 5, 2000, 2000, 1000, [5, 10, 25, 50, 100, 500]);
// An operator logo: a PNG/JPEG/WebP data URL (the studio rasterises SVG first), never a remote URL.
const LOGO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
export const LOGO_MAX = 400000;
// At most this many /play tables at once (memory only); the next visitor gets a 503 until idle ones are forgotten.
export const TEMP_MAX = 500;

// Emil 10 Nov: the game is cut down to two dealers and the languages they speak: Astrid in English, Paow in Swedish and
// English. Everything else (Dragan, Mårten, Adebayor, the classic Astrid; Portuguese, Korean, Spanish, French, Chinese) is
// kept in the git tag arkiv/blackjack-alla-dealers-2026-11-10 (docs/FORENKLING-2026-11-10.md says how to bring one back).
export const DEALER_LANGS = Object.freeze({ astrid2: Object.freeze(["en"]), paow: Object.freeze(["sv", "en"]) });

export const STUDIO_CHOICES = Object.freeze({
  dealer: Object.keys(DEALER_LANGS),
  room: ["darkhall", "mahogany", "golden", "azure"],
  felt: ["prive", "emerald", "midnight", "burgundy", "custom"],
  lang: ["en", "sv"],
  limit: Object.keys(LIMIT_PRESETS),
  logoPos: ["both", "felt", "header"],
});

// Kevin 22 Nov ("jag vill kunna fixa loading skärmen också, de är fult"): a table's own loading screen (public/gpu-grind.js),
// set in Klippstudio's Bord panel. Behind it the table's room or its dealer, or a dark or the old green ground; on it the
// scout/gaming mark, the table's own logo or none; any accent colour; two short lines of text (empty: the screen's own).
export const LOADING_CHOICES = Object.freeze({ bg: ["room", "dealer", "dark", "green"], logo: ["scout", "table", "none"] });
const loadingText = (s, n) => (typeof s === "string" ? s.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, n) : "");
export function loadingOf(v) {
  if (!v || typeof v !== "object") return null;
  return {
    bg: LOADING_CHOICES.bg.includes(v.bg) ? v.bg : "room",
    logo: LOADING_CHOICES.logo.includes(v.logo) ? v.logo : "scout",
    accent: /^#[0-9a-f]{6}$/i.test(v.accent ?? "") ? v.accent.toLowerCase() : "#e6c88a",
    title: loadingText(v.title, 40),
    sub: loadingText(v.sub, 60),
  };
}

// Tables saved with a dealer that is no longer in the game play on with the closest one: Mårten was built on Paow's plate
// (Kevin 16 Oct), Dragan is Paow's partner on the same table; the classic Astrid and Adebayor go to Astrid (Emil 10 Nov).
export const RETIRED_DEALERS = Object.freeze({ marten: "paow", dragge: "paow", astrid: "astrid2", adebayor: "astrid2" });

const slugOf = name => name.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim()
  .replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 32).replace(/^-|-$/g, "") || "table";

// reserved(slug): true when a slug is already a table people play at (e.g. the public "astrid" room),
// so a studio table never takes over its wallets and bets.
// The deal tempos a studio table can have. Kevin 22 Nov ("ändra till normal hastighet"): Normal is the clips' own speed
// (1x) again and the default; Emil's two of 10 Nov stay as Fast 1.5x and Turbo 2x. The clips stay the 1x originals; the
// page plays them faster (app.js) and the server lays the round out in frames/(24 x tempo).
export const TEMPOS = Object.freeze([1, 1.5, 2]);
export const TEMPO_DEFAULT = 1;
// Any other tempo (an old Turbo 2.5x) or none at all: the nearest of the three.
export const tempoOf = v => { const n = Number(v); return TEMPOS.includes(n) ? n : n > 1.75 ? 2 : n > 1.25 ? 1.5 : TEMPO_DEFAULT; };
// The table's language when its dealer does not speak the one it was saved with: English.
// a live dealer with calls of his own keeps a table in one of his languages (Kevin 24 Nov: the Betsson girl's Spanish table)
// /play (Support 25 Nov, 057e's checklist 4): the dealers a visitor may ask for with ?dealer= are the game's own
// (DEALER_LANGS) plus this machine's local dealers (LOCAL_DEALERS, e.g. skorpionlive and betssondam on kevin-staging), so
// the landing page can link /play?dealer=<id> instead of a shared ks- table. Read at call time: the env file loads later.
export const localDealerIds = () => (process.env.LOCAL_DEALERS ?? "").split(",").map(s => s.trim()).filter(Boolean);
export const playDealers = () => [...new Set([...Object.keys(DEALER_LANGS), ...localDealerIds()])];
// the languages such a table can be opened in: a local dealer's own table calls (LOCAL_LIVE lines), else the game's list
export const playLangs = dealer => (localDealerIds().includes(dealer) ? globalThis.LOCAL_LIVE?.[dealer]?.lines : null) ?? DEALER_LANGS[dealer] ?? ["en"];
export const langOf = (dealer, lang) => (globalThis.LOCAL_LIVE?.[dealer]?.lines ?? DEALER_LANGS[dealer] ?? ["en"]).includes(lang) ? lang : "en";

// /play tables are forgotten after 15 min without a seated player (active: the rooms with one). A seated table is marked
// seen on every sweep; seats go after 90 s idle (IDLE_SEAT_MS). Its room row in sqlite stays, like any played room.
export const PLAY_TTL_MS = 15 * 60000;
export function sweepPlayTables(tables, active, now = Date.now()) {
  const seated = new Set(active);
  for (const t of tables.tempTables()) {
    if (seated.has(t.slug)) tables.touchTemp(t.slug, now);
    else if (now - t.seen > PLAY_TTL_MS) tables.forgetTemp(t.slug);
  }
}

export function createStudioTables(file, { reserved = () => false } = {}) {
  let tables = {};
  try { tables = JSON.parse(readFileSync(file, "utf8")); } catch {}
  for (const t of Object.values(tables)) {
    if (Object.hasOwn(RETIRED_DEALERS, t.dealer)) t.dealer = RETIRED_DEALERS[t.dealer];
    t.lang = langOf(t.dealer, t.lang);
    t.tempo = tempoOf(t.tempo);
  }
  const persist = () => { writeFileSync(file + ".tmp", JSON.stringify(tables)); renameSync(file + ".tmp", file); };

  // owner: the back office account that built it (Kevin 12 Oct: an aggregator only sees its own account).
  // The checks every table passes (create, and Klippstudio's put): the choices, the name, the logo.
  function check(input = {}) {
    const config = {};
    // Kevin 28 Oct: a dealer that exists only on this machine (LOCAL_DEALERS in the local .env, read here because the env
    // file is loaded after this module) may have a table too, never on prod or staging
    const localDealers = (process.env.LOCAL_DEALERS ?? "").split(",").map(s => s.trim()).filter(Boolean);
    // Kevin 23 Nov: a local dealer at a table of his own has rooms of his own (server/local-dealers.mjs table.rooms): his
    // table names one of those, or one of the game's four as before (the page then shows his first)
    const ownRooms = localDealers.includes(input.dealer) ? (globalThis.LOCAL_LIVE?.[input.dealer]?.table?.rooms ?? []).map(r => r.id) : [];
    // Kevin 24 Nov ("no swedish on these dealers english and spanish"): a local dealer with table calls of his own speaks exactly
    // those languages (server/local-dealers.mjs lines: Skorpion Live and the Betsson girl English and Spanish, never Swedish)
    const ownLangs = localDealers.includes(input.dealer) ? (globalThis.LOCAL_LIVE?.[input.dealer]?.lines ?? null) : null;
    for (const [key, allowed] of Object.entries(STUDIO_CHOICES)) {
      if (!(key === "dealer" ? [...allowed, ...localDealers] : key === "room" ? [...allowed, ...ownRooms] : key === "lang" && ownLangs ? ownLangs : allowed).includes(input[key])) throw new Error(`Invalid ${key}`);
      config[key] = input[key];
    }
    if (!(ownLangs ?? DEALER_LANGS[config.dealer] ?? ["sv", "en"]).includes(config.lang)) throw new Error("Invalid lang");   // a local dealer: Swedish or English
    if (typeof input.name !== "string" || !input.name.trim() || input.name.length > 28) throw new Error("Invalid table name");
    config.name = input.name.trim();
    // Kevin 20 Oct: a table can open in the phone layout on a computer too (desk-mode.js ?layout=mobile).
    config.layout = input.layout === "mobile" ? "mobile" : "desk";
    // Emil 28 Oct / 10 Nov: the tempo the dealer deals at, Normal 1.5x or Fast 2x. An old client sends none: Normal.
    config.tempo = tempoOf(input.tempo);
    config.custom = /^#[0-9a-f]{6}$/i.test(input.custom ?? "") ? input.custom : null;
    config.chips = chipsOf(config.limit, input.chips);
    if (input.logo != null && input.logo !== "" && (typeof input.logo !== "string" || input.logo.length > LOGO_MAX || !LOGO.test(input.logo)))
      throw new Error("Logo must be a PNG, JPEG or WebP image under 300 KB");
    config.logo = input.logo || null;
    config.logoName = config.logo && typeof input.logoName === "string" ? input.logoName.slice(0, 80) : null;
    const loading = loadingOf(input.loading);   // only a table that has one says so (older tables stay as they were)
    if (loading) config.loading = loading;
    return config;
  }

  function create(input = {}, owner = null) {
    const config = check(input);
    const base = slugOf(config.name);
    let slug = base;
    for (let n = 2; tables[slug] || temp.has(slug) || reserved(slug); n++) slug = `${base}-${n}`;
    tables[slug] = { ...config, slug, created: new Date().toISOString(), ...(owner ? { owner } : {}) };
    persist();
    return tables[slug];
  }

  // John's AI Casino link (Kevin/Support 24 Nov): GET /play gives every visitor a table of their own. These tables live in
  // memory only (never in the json file), are not listed for any account, and are forgotten once idle (forgetTemp).
  const temp = new Map(), seen = new Map();   // seen: slug -> ms a player was last seated (or the table was made)
  function createTemp(input = {}) {
    if (temp.size >= TEMP_MAX) return null;
    // the same checks as a saved table (check): a local dealer, his rooms and his languages are allowed here too
    const config = check({ ...input, name: String(input.name ?? "Play").slice(0, 28) });
    let slug;
    do slug = "play-" + randomBytes(4).toString("hex"); while (tables[slug] || temp.has(slug) || reserved(slug));
    const t = Object.freeze({ ...config, custom: null, logo: null, logoName: null, slug, created: new Date().toISOString(), temp: true });
    temp.set(slug, t); seen.set(slug, Date.parse(t.created));
    return t;
  }
  const forgetTemp = slug => { seen.delete(slug); return temp.delete(slug); };
  const touchTemp = (slug, now = Date.now()) => { if (temp.has(slug)) seen.set(slug, now); };
  const tempTables = () => [...temp.values()].map(t => ({ slug: t.slug, created: t.created, seen: seen.get(t.slug) }));

  const get = slug => Object.hasOwn(tables, slug) ? tables[slug] : temp.get(slug) ?? null;
  // A table's deal tempo: Normal or Fast; a room that is not a studio table deals at Normal too (Emil 10 Nov: no 1x).
  const tempoFor = slug => tempoOf(get(slug)?.tempo);
  // The limits a room plays with: its studio preset, or the demo's original limits.
  const limitsFor = slug => { const t = get(slug); return t ? { ...LIMIT_PRESETS[t.limit], ...(t.chips ? { chips: t.chips } : {}), preset: t.limit, tableName: t.name } : DEFAULT_LIMITS; };

  // The game URL for a saved table: its own shared-table session, so every table plays apart.
  const gameUrl = t => `/?${new URLSearchParams({ dealer: t.dealer, room: t.room, lang: t.lang, session: t.slug, table: t.slug, ...(t.layout === "mobile" ? { layout: "mobile" } : {}) })}`;

  // A back office account's own tables, newest first.
  const ownedBy = owner => Object.values(tables).filter(t => owner && t.owner === owner).sort((a, b) => b.created.localeCompare(a.created));

  // Kevin 22 Nov: Klippstudio's own table per dealer (ks-<dealer>), changed in place from its side panel (room, felt,
  // language, limits, tempo, logo): the same checks as a new table, the same slug kept, so its link never changes.
  function put(slug, input = {}, owner = null) {
    if (!/^ks-[a-z0-9-]{1,30}$/.test(slug)) throw new Error("Invalid table");
    const config = check(input);
    tables[slug] = { ...config, slug, created: tables[slug]?.created ?? new Date().toISOString(), ...(owner ? { owner } : {}) };
    persist();
    return tables[slug];
  }

  return { create, put, createTemp, forgetTemp, touchTemp, tempTables, get, gameUrl, limitsFor, ownedBy, tempoFor };
}
