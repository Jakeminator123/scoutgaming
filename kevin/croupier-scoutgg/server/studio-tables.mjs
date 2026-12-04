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

// Tables saved with a dealer that is no longer in the game play on with the closest one: Mårten was built on Paow's plate
// (Kevin 16 Oct), Dragan is Paow's partner on the same table; the classic Astrid and Adebayor go to Astrid (Emil 10 Nov).
export const RETIRED_DEALERS = Object.freeze({ marten: "paow", dragge: "paow", astrid: "astrid2", adebayor: "astrid2" });

const slugOf = name => name.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim()
  .replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 32).replace(/^-|-$/g, "") || "table";

// reserved(slug): true when a slug is already a table people play at (e.g. the public "astrid" room),
// so a studio table never takes over its wallets and bets.
// The deal tempos a studio table can have (Emil 10 Nov: only two). The clips stay the 1x
// originals; the page plays them faster (app.js) and the server lays the round out in frames/(24 x tempo).
// Kevin 3 Dec ("paulina är på snabb läge även på normal", 2077/Support order 4 Dec, before Emil's list): Normal is the clips'
// own speed (1x) again and the default, for both Astrid and Paow; Fast stays 2x. A table saved at 1.5x (Normal since 1 Dec)
// opens at Normal 1x, an old Turbo at Fast.
export const TEMPOS = Object.freeze([1, 2]);
export const TEMPO_DEFAULT = 1;
// A tempo from before 10 Nov (Slow 1x, Turbo 2.5x) or none at all: the nearest of the two.
export const tempoOf = v => { const n = Number(v); return TEMPOS.includes(n) ? n : n > 1.75 ? 2 : TEMPO_DEFAULT; };
// The table's language when its dealer does not speak the one it was saved with: English.
export const langOf = (dealer, lang) => (DEALER_LANGS[dealer] ?? ["en"]).includes(lang) ? lang : "en";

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
  function create(input = {}, owner = null) {
    const config = {};
    for (const [key, allowed] of Object.entries(STUDIO_CHOICES)) {
      if (!allowed.includes(input[key])) throw new Error(`Invalid ${key}`);
      config[key] = input[key];
    }
    if (!DEALER_LANGS[config.dealer].includes(config.lang)) throw new Error("Invalid lang");
    if (typeof input.name !== "string" || !input.name.trim() || input.name.length > 28) throw new Error("Invalid table name");
    config.name = input.name.trim();
    // Kevin 20 Oct: a table can open in the phone layout on a computer too (desk-mode.js ?layout=mobile).
    config.layout = input.layout === "mobile" ? "mobile" : "desk";
    // Emil 28 Oct / Kevin 3 Dec: the tempo the dealer deals at, Normal 1x or Fast 2x. An old client sends none: Normal.
    config.tempo = tempoOf(input.tempo);
    config.custom = /^#[0-9a-f]{6}$/i.test(input.custom ?? "") ? input.custom : null;
    if (input.logo != null && input.logo !== "" && (typeof input.logo !== "string" || input.logo.length > LOGO_MAX || !LOGO.test(input.logo)))
      throw new Error("Logo must be a PNG, JPEG or WebP image under 300 KB");
    config.logo = input.logo || null;
    config.logoName = config.logo && typeof input.logoName === "string" ? input.logoName.slice(0, 80) : null;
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
    const config = {};
    for (const [key, allowed] of Object.entries(STUDIO_CHOICES)) {
      if (!allowed.includes(input[key])) throw new Error(`Invalid ${key}`);
      config[key] = input[key];
    }
    if (!DEALER_LANGS[config.dealer].includes(config.lang)) throw new Error("Invalid lang");
    let slug;
    do slug = "play-" + randomBytes(4).toString("hex"); while (tables[slug] || temp.has(slug) || reserved(slug));
    const t = Object.freeze({ ...config, name: String(input.name ?? "Play").slice(0, 28), layout: input.layout === "mobile" ? "mobile" : "desk",
      tempo: tempoOf(input.tempo), custom: null, logo: null, logoName: null, slug, created: new Date().toISOString(), temp: true });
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
  const limitsFor = slug => { const t = get(slug); return t ? { ...LIMIT_PRESETS[t.limit], preset: t.limit, tableName: t.name } : DEFAULT_LIMITS; };

  // The game URL for a saved table: its own shared-table session, so every table plays apart.
  const gameUrl = t => `/?${new URLSearchParams({ dealer: t.dealer, room: t.room, lang: t.lang, session: t.slug, table: t.slug, ...(t.layout === "mobile" ? { layout: "mobile" } : {}) })}`;

  // A back office account's own tables, newest first.
  const ownedBy = owner => Object.values(tables).filter(t => owner && t.owner === owner).sort((a, b) => b.created.localeCompare(a.created));

  return { create, createTemp, forgetTemp, touchTemp, tempTables, get, gameUrl, limitsFor, ownedBy, tempoFor };
}
