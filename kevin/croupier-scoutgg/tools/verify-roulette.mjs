// Independent check of the roulette's stored state (Kevin o1794935250962, eCOGRA ON-060): reads a copy of the game's
// TABLE_DB (for example a croupier-state backup) read-only and verifies
//   1. the whole audit chain: every event's previous_hash and hash recomputed from its row
//   2. every drawn round has exactly one roulette.result event with the stored number, and one wallet.settlement per
//      player with bets, whose returned amount is recomputed here from the stored bets, the result and regler.mjs
//   3. every roulette wallet equals the sum of its append-only transactions
//   node tools/verify-roulette.mjs <demo.sqlite>
// Exit code 0 when everything holds; the report is printed as JSON.
import { DatabaseSync } from "node:sqlite";
import { BET_BY_ID } from "../public/roulette/js/regler.mjs";
import { digest } from "../vendor/croupier/shoe-proof.mjs";

const file = process.argv[2];
if (!file) { console.error("usage: verify-roulette.mjs <demo.sqlite>"); process.exit(2); }
const db = new DatabaseSync(file, { readOnly: true });
const problems = [], note = (p) => { if (problems.length < 50) problems.push(p); };

let previous = "genesis", events = 0;
for (const e of db.prepare("SELECT * FROM audit_events ORDER BY seq").iterate()) {
  events++;
  if (e.previous_hash !== previous) note({ seq: e.seq, problem: "chain link" });
  if (e.hash !== digest({ room: e.room, roundId: e.round_id, at: e.at, parent: e.parent, type: e.type, payload: e.payload, previous: e.previous_hash })) note({ seq: e.seq, problem: "hash" });
  previous = e.hash;
}
const results = db.prepare("SELECT payload FROM audit_events WHERE round_id=? AND type='roulette.result'");
const settlements = db.prepare("SELECT payload FROM audit_events WHERE round_id=? AND type='wallet.settlement'");
const bets = db.prepare("SELECT player, bet_id, amount_cents FROM roulette_bets WHERE round_id=?");
let rounds = 0, settled = 0;
for (const r of db.prepare("SELECT * FROM roulette_rounds WHERE result IS NOT NULL ORDER BY room, nr").iterate()) {
  rounds++;
  const res = results.all(r.round_id).map((x) => JSON.parse(x.payload));
  if (res.length !== 1 || res[0].result !== r.result) note({ round: r.round_id, problem: "result event", events: res.length });
  const per = new Map();
  for (const b of bets.all(r.round_id)) {
    const won = BET_BY_ID[b.bet_id].numbers.includes(r.result) ? b.amount_cents * (BET_BY_ID[b.bet_id].payout + 1) : 0;
    const p = per.get(b.player) ?? { staked: 0, returned: 0 }; p.staked += b.amount_cents; p.returned += won; per.set(b.player, p);
  }
  const seen = new Set();
  for (const s of settlements.all(r.round_id).map((x) => JSON.parse(x.payload))) {
    settled++;
    const want = per.get(s.player);
    if (seen.has(s.player)) note({ round: r.round_id, problem: "settled twice" });
    seen.add(s.player);
    if (!want || Math.round(s.stake * 100) !== want.staked || Math.round(s.returned * 100) !== want.returned || s.result !== r.result)
      note({ round: r.round_id, problem: "settlement differs from stored bets", player: s.player.slice(0, 12) });
  }
  for (const player of per.keys()) if (!seen.has(player)) note({ round: r.round_id, problem: "player not settled", player: player.slice(0, 12) });
}
let wallets = 0;
for (const w of db.prepare("SELECT * FROM roulette_wallets").iterate()) {
  wallets++;
  const sum = db.prepare("SELECT COALESCE(SUM(delta_cents),0) s FROM roulette_tx WHERE room=? AND player=?").get(w.room, w.player).s;
  if (sum !== w.balance_cents) note({ room: w.room, problem: "wallet differs from its transactions", player: w.player.slice(0, 12) });
}
const report = { file, auditEvents: events, drawnRounds: rounds, settlements: settled, wallets, ok: problems.length === 0, problems };
console.log(JSON.stringify(report, null, 1));
process.exit(report.ok ? 0 : 1);
