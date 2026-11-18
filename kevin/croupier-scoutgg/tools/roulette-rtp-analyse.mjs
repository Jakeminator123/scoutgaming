// The analysis half of tools/roulette-rtp-server.mjs, on its own so it can run on a part's database afterwards:
//   node tools/roulette-rtp-analyse.mjs <demo.sqlite> <label> [outdir]
// One pass over each table (no per-round lookups: the audit table has no round_id index of its own, and a lookup per
// round would make the check quadratic): per bet type the units staked and returned, the 37 result counts, every
// wallet.settlement compared with the settlement recomputed from the stored bets and result, the wallet against its
// transactions, and the whole audit chain recomputed.
import { DatabaseSync } from "node:sqlite";
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { BET_BY_ID } from "../public/roulette/js/regler.mjs";
import { digest } from "../vendor/croupier/shoe-proof.mjs";

export function analyse(db, { room = "rtp" } = {}) {
  const typeOf = (id) => (id === "first-four" ? "first-four" : BET_BY_ID[id].type);
  const per = {}, counts = Array(37).fill(0), result = new Map();
  for (const r of db.prepare("SELECT round_id, result FROM roulette_rounds WHERE room=? AND result IS NOT NULL").iterate(room)) { result.set(r.round_id, r.result); counts[r.result]++; }
  // the settlement per (round, player) recomputed from the stored bets
  const want = new Map();
  for (const b of db.prepare("SELECT round_id, player, bet_id, amount_cents FROM roulette_bets").iterate()) {
    const n = result.get(b.round_id); if (n === undefined) continue;
    const won = BET_BY_ID[b.bet_id].numbers.includes(n) ? b.amount_cents * (BET_BY_ID[b.bet_id].payout + 1) : 0;
    const p = (per[typeOf(b.bet_id)] ??= { bets: 0, staked: 0, returned: 0, sumSq: 0 });
    p.bets++; p.staked += b.amount_cents; p.returned += won; p.sumSq += (won / b.amount_cents) ** 2;
    const k = `${b.round_id} ${b.player}`, w = want.get(k) ?? { staked: 0, returned: 0 }; w.staked += b.amount_cents; w.returned += won; want.set(k, w);
  }
  // one pass over the audit chain: every hash recomputed, every settlement compared, every round's result event checked
  let previous = "genesis", chainOk = true, events = 0, settlements = 0, mismatches = 0;
  const seen = new Set(), resultEvents = new Map();
  for (const e of db.prepare("SELECT * FROM audit_events ORDER BY seq").iterate()) {
    events++;
    if (e.previous_hash !== previous || e.hash !== digest({ room: e.room, roundId: e.round_id, at: e.at, parent: e.parent, type: e.type, payload: e.payload, previous })) chainOk = false;
    previous = e.hash;
    if (e.type === "roulette.result") resultEvents.set(e.round_id, (resultEvents.get(e.round_id) ?? 0) + 1);
    if (e.type === "wallet.settlement" && e.room.startsWith("roulette:")) {
      settlements++;
      const p = JSON.parse(e.payload), k = `${e.round_id} ${p.player}`, w = want.get(k);
      if (seen.has(k) || !w || Math.round(p.returned * 100) !== w.returned || Math.round(p.stake * 100) !== w.staked || p.result !== result.get(e.round_id)) mismatches++;
      seen.add(k);
    }
  }
  const unsettled = [...want.keys()].filter((k) => !seen.has(k)).length;
  const resultEventProblems = [...result.keys()].filter((id) => resultEvents.get(id) !== 1).length;
  const wallets = db.prepare("SELECT w.room, w.player, w.balance_cents b, (SELECT SUM(delta_cents) FROM roulette_tx t WHERE t.room=w.room AND t.player=w.player) s FROM roulette_wallets w").all();
  return {
    spins: result.size,
    perType: Object.fromEntries(Object.entries(per).map(([k, p]) => [k, { bets: p.bets, stakedUnits: p.staked / 100, returnedUnits: p.returned / 100, sumSqReturnPerUnit: p.sumSq }])),
    resultCounts: counts, settlements, settlementMismatches: mismatches + unsettled, unsettledPlayers: unsettled, resultEventProblems,
    wallet: { wallets: wallets.length, reconciles: wallets.every((w) => w.b === w.s) },
    audit: { events, chainOk },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [file, label = "part", outdir = "."] = process.argv.slice(2);
  if (!file) { console.error("usage: roulette-rtp-analyse.mjs <demo.sqlite> <label> [outdir]"); process.exit(2); }
  const t0 = performance.now(), db = new DatabaseSync(file, { readOnly: true });
  const out = { label, ...analyse(db), node: process.version, openssl: process.versions.openssl, secondsAnalyse: (performance.now() - t0) / 1000 };
  mkdirSync(outdir, { recursive: true });
  writeFileSync(path.join(outdir, `${label}.json`), JSON.stringify(out, null, 1));
  console.log(`${label}: ${out.spins} spins, ${out.settlements} settlements, ${out.settlementMismatches} mismatches, ${out.resultEventProblems} result-event problems, wallet ${out.wallet.reconciles ? "reconciles" : "DOES NOT reconcile"}, chain ${out.audit.chainOk ? "ok" : "BROKEN"}, ${out.secondsAnalyse.toFixed(1)} s`);
}
