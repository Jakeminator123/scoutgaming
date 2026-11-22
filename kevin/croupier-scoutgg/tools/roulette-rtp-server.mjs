// Roulette RTP through the game server (eCOGRA RO-030/RO-031, Kevin o1794935250962): complete rounds through the real
// server/roulette-rounds.mjs with its SQLite store, settlement and audit chain, not direct RNG draws.
//   node tools/roulette-rtp-server.mjs <spins> <label> [outdir]
// Every spin a test player stakes 1 unit on one bet of every bet type (straight, split, street, trio, corner, first four,
// line, dozen, column, even-money), the position picked at random by the tool (Math.random, independent of the game's
// RNG). The game draws with node:crypto randomInt as in production; only the clock is the tool's (no 24 s waits).
// Output <outdir>/<label>.json: per bet type the units staked and returned; the 37 result counts; the reconciliation of
// the wallet against its transactions and of every settlement against the stored bets and result; the audit chain check.
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRouletteRounds } from "../server/roulette-rounds.mjs";
import { BETS } from "../public/roulette/js/regler.mjs";
import { analyse } from "./roulette-rtp-analyse.mjs";

const spins = Number(process.argv[2] ?? 1000), label = process.argv[3] ?? "part", outdir = process.argv[4] ?? ".";
if (!Number.isInteger(spins) || spins < 1) throw Error("usage: roulette-rtp-server.mjs <spins> <label> [outdir]");
const TYPES = { straight: [], split: [], street: [], trio: [], corner: [], "first-four": [], line: [], dozen: [], column: [], outside: [] };
for (const b of BETS) (b.id === "first-four" ? TYPES["first-four"] : TYPES[b.type]).push(b.id);

const dir = mkdtempSync(path.join(tmpdir(), "roulette-rtp-")), file = path.join(dir, "demo.sqlite");
const c = { t: 1_800_000_000_000 }, now = () => c.t;
const rounds = createRouletteRounds({ now, db: file });
const ROOM = "rtp", TOKEN = "f".repeat(64);
const opt = { kast: 1, balance: 1e9, limit: { min: 1, maxPerBet: 2000, maxTotal: 10000 } };
const t0 = performance.now();
try {
  for (let i = 0; i < spins; i++) {
    const open = rounds.lage(ROOM, null, opt).rundor.at(-1);
    c.t = Math.max(c.t, open.oppnarAt);
    rounds.satsa(ROOM, TOKEN, { namn: "RTP", insatser: Object.values(TYPES).map((ids) => ({ id: ids[Math.floor(Math.random() * ids.length)], amount: 1 })) }, opt);
    c.t = open.stangerAt;
    rounds.tick();
  }
  const secondsPlay = (performance.now() - t0) / 1000;
  // the checks in one pass per table (tools/roulette-rtp-analyse.mjs; a lookup per round would be quadratic)
  const out = { label, ...analyse(rounds.db, { room: ROOM }), node: process.version, openssl: process.versions.openssl,
    secondsPlay, secondsTotal: (performance.now() - t0) / 1000 };
  mkdirSync(outdir, { recursive: true });
  writeFileSync(path.join(outdir, `${label}.json`), JSON.stringify(out, null, 1));
  console.log(`${label}: ${out.spins} spins, ${out.settlements} settlements, ${out.settlementMismatches} mismatches, wallet ${out.wallet.reconciles ? "reconciles" : "DOES NOT reconcile"}, chain ${out.audit.chainOk ? "ok" : "BROKEN"}, ${out.secondsTotal.toFixed(1)} s`);
} finally { rounds.close(); rmSync(dir, { recursive: true, force: true }); }
