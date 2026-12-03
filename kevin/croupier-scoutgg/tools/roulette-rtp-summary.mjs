// Combines the parts of tools/roulette-rtp-server.mjs into summary.json: RTP per bet type with its standard error against
// the theoretical 36/37, the chi-square of the drawn numbers (37 cells, df 36), and the reconciliation of every part.
//   node tools/roulette-rtp-summary.mjs <dir with part*.json>
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const dir = process.argv[2] ?? ".";
const parts = readdirSync(dir).filter((f) => /^part\d+\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(path.join(dir, f), "utf8")));
if (!parts.length) throw Error(`no part*.json in ${dir}`);
const THEORY = 36 / 37;
const spins = parts.reduce((a, p) => a + p.spins, 0), counts = Array(37).fill(0);
for (const p of parts) p.resultCounts.forEach((n, i) => (counts[i] += n));
const perType = {};
for (const k of Object.keys(parts[0].perType)) {
  const n = parts.reduce((a, p) => a + p.perType[k].bets, 0), staked = parts.reduce((a, p) => a + p.perType[k].stakedUnits, 0);
  const returned = parts.reduce((a, p) => a + p.perType[k].returnedUnits, 0), sumSq = parts.reduce((a, p) => a + p.perType[k].sumSqReturnPerUnit, 0);
  const mean = returned / staked, sd = Math.sqrt(Math.max(0, sumSq / n - mean * mean)), se = sd / Math.sqrt(n);
  perType[k] = { bets: n, rtpPercent: +(100 * mean).toFixed(4), sePercent: +(100 * se).toFixed(4), theoryPercent: +(100 * THEORY).toFixed(4),
    deviationInSE: +((mean - THEORY) / se).toFixed(2), within2SE: Math.abs(mean - THEORY) <= 2 * se };
}
const all = Object.values(perType);
const totalStaked = parts.reduce((a, p) => a + Object.values(p.perType).reduce((b, x) => b + x.stakedUnits, 0), 0);
const totalReturned = parts.reduce((a, p) => a + Object.values(p.perType).reduce((b, x) => b + x.returnedUnits, 0), 0);
const e = spins / 37, chi = counts.reduce((a, n) => a + (n - e) ** 2 / e, 0);
const summary = {
  spins, parts: parts.map((p) => ({ label: p.label, spins: p.spins, seconds: +(p.secondsTotal ?? p.secondsAnalyse).toFixed(1), settlementMismatches: p.settlementMismatches,
    walletReconciles: p.wallet.reconciles, auditChainOk: p.audit.chainOk, auditEvents: p.audit.events })),
  node: parts[0].node, openssl: parts[0].openssl,
  overall: { stakedUnits: totalStaked, returnedUnits: totalReturned, rtpPercent: +(100 * totalReturned / totalStaked).toFixed(4), theoryPercent: +(100 * THEORY).toFixed(4) },
  perType,
  allTypesWithin2SE: all.every((x) => x.within2SE),
  // ten bet types tested at 2 s.e. (about 5 % each): one outside 2 s.e. is expected in roughly 4 runs of 10; the payouts
  // themselves are checked exactly by test/roulette-server.test.mjs (every bet type, 36/n - 1). Bonferroni bound for 10
  // types at 5 % overall: 2.81 s.e.
  typesOutside2SE: all.filter((x) => !x.within2SE).length, allTypesWithinBonferroni: all.every((x) => Math.abs(x.deviationInSE) <= 2.81),
  results: { counts, chiSquare: +chi.toFixed(3), df: 36, critical05: 50.998, critical01: 58.619, passes05: chi < 50.998 },
  reconciliation: { settlementMismatches: parts.reduce((a, p) => a + p.settlementMismatches, 0), everyWalletReconciles: parts.every((p) => p.wallet.reconciles),
    everyAuditChainOk: parts.every((p) => p.audit.chainOk) },
  method: "Complete rounds through server/roulette-rounds.mjs with its SQLite store, settlement and audit chain; the game draws with node:crypto randomInt; per spin one unit on one random position of each bet type (the tool's Math.random); the settlement is recomputed independently from the stored bets and result and compared with every wallet.settlement event.",
};
writeFileSync(path.join(dir, "summary.json"), JSON.stringify(summary, null, 1));
console.log(JSON.stringify({ spins, overall: summary.overall, chi: summary.results, allTypesWithin2SE: summary.allTypesWithin2SE, reconciliation: summary.reconciliation }, null, 1));
