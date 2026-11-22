// eCOGRA ON-042: server-enforced game timing per jurisdiction (scope GB, MT, GR, SE; review 18 Nov 2026).
//   GR  minCycleStartMs 2000: at least 2 s between the starts of two game cycles at a table
//   SE  minRoundMs      3000: a game round lasts at least 3 s, from its start to its result
//   GB, MT: no timing rule of their own (the games' fixed cadence applies)
// A table's jurisdiction is configuration, never the page's: JURISDICTION (the default for every table) and
// JURISDICTION_TABLES (JSON, table -> code, wins over the default). Several codes on one table ("GR,SE") apply the strictest
// value of each rule. What a game counts as a cycle start and a round:
//   roulette   cycle start = betting opens (oppnarAt); round = betting opens -> the number is drawn and settled (the close)
//   blackjack  cycle start = the deal starts (round.started); round = the deal starts -> the settlement
// The games apply the rules in their own server code (roulette-rounds.mjs ny()/framat(), shared-table.mjs start()/advance()),
// on the wall clock they store and, inside one process, also on a monotonic clock (performance.now), so a wall-clock jump
// forward never makes a round shorter than its rule.

export const RULES = Object.freeze({
  GB: Object.freeze({}),
  MT: Object.freeze({}),
  GR: Object.freeze({ minCycleStartMs: 2000 }),
  SE: Object.freeze({ minRoundMs: 3000 }),
});
const NONE = Object.freeze({ minCycleStartMs: 0, minRoundMs: 0, codes: Object.freeze([]) });

const codesOf = (v) => String(v ?? "").toUpperCase().split(/[\s,;]+/).filter(Boolean);

/** The rules for a list of jurisdiction codes (an unknown code throws: a typo must never mean "no rule"). */
export function rulesFor(codes) {
  const list = Array.isArray(codes) ? codes.flatMap(codesOf) : codesOf(codes);
  if (!list.length) return NONE;
  let minCycleStartMs = 0, minRoundMs = 0;
  for (const c of list) {
    const r = RULES[c];
    if (!r) throw Error(`Unknown jurisdiction ${c} (known: ${Object.keys(RULES).join(", ")})`);
    minCycleStartMs = Math.max(minCycleStartMs, r.minCycleStartMs ?? 0);
    minRoundMs = Math.max(minRoundMs, r.minRoundMs ?? 0);
  }
  return Object.freeze({ minCycleStartMs, minRoundMs, codes: Object.freeze([...new Set(list)]) });
}

/** timingFor(table) from the environment (JURISDICTION, JURISDICTION_TABLES); checked once, at start. */
export function jurisdictionTiming(env = process.env) {
  const fallback = rulesFor(env.JURISDICTION);
  let perTable = {};
  if (env.JURISDICTION_TABLES) {
    const raw = JSON.parse(env.JURISDICTION_TABLES);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw Error("JURISDICTION_TABLES must be a JSON object: table -> code");
    perTable = Object.fromEntries(Object.entries(raw).map(([table, code]) => [table, rulesFor(code)]));
  }
  return (table) => perTable[table] ?? fallback;
}

/** A monotonic clock (ms) for checks inside one process. */
export const monotonic = () => performance.now();
