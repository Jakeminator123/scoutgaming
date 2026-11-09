#!/usr/bin/env node
// Moving speech budget settlement (PR F, 9 November 2026). Before settlement every
// moving attempt kept its full 1.20 USD reservation forever, so a dealer's
// cumulative trial budget (`<dealer>-test-20261017`) showed reservations, not cost.
// This tool shows, and with --apply performs, what the engine's settlement
// (settleMovingSession in services/game/speech/postgres-speech-journal.mjs) does
// for every RELEASED historical attempt: the reservation follows the cost
// estimate from the stored journal facts (no RunPod call). Open sessions are
// listed, never touched.
//
//   node tools/moving-budget-settle.mjs                              torrkörning (förval), skriver inget
//   node tools/moving-budget-settle.mjs --apply --environment <id>   skriver i en Studio-miljö, som approllen, och ger ett kvitto
//   --environment <id>   bara en Studio-miljö (torrkörningens förval: alla i tabellen; --apply kräver den)
//   --json               maskinläsbar plan i stället för tabellen
//
// Priserna tas ur den LOKALA miljön där verktyget körs, inte ur motorns
// deploy: CROUPIER_MOVING_SPEECH_GPU_RATE_USD_PER_SECOND och
// CROUPIER_MOVING_SPEECH_MIN_CHARGE_USD i processens miljö, annars kodens
// förval. Ett felformat värde stoppar verktyget; planen skriver ut värdena.
//
// The database URL is SCOUTGAMING_MAIN_APP_URL from the process environment or
// the gitignored .env.local (this checkout, or the main checkout from a worktree).
// It is never printed. The dry run reads in a READ ONLY transaction.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { movingSessionCostEstimate, movingSettledMicroUsd, movingSpeechCostPolicy, MOVING_NOT_SUBMITTED_ERROR } from '../services/game/speech/moving/moving-speech-budget.mjs';
import { createSpeechJournal } from '../services/game/speech/postgres-speech-journal.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const usd = microUsd => (microUsd / 1e6).toFixed(2);

export function readAppDatabaseUrl({ env = process.env, cwd = root } = {}) {
  if (env.SCOUTGAMING_MAIN_APP_URL) return env.SCOUTGAMING_MAIN_APP_URL;
  const candidates = [join(cwd, '.env.local')];
  try { candidates.push(join(dirname(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd, encoding: 'utf8' }).trim()), '.env.local')); } catch { /* no git */ }
  const file = candidates.find(candidate => existsSync(candidate));
  if (!file) return null;
  const line = readFileSync(file, 'utf8').split(/\r?\n/).map(text => /^SCOUTGAMING_MAIN_APP_URL=(.*)$/.exec(text)).find(Boolean);
  return line ? line[1].trim().replace(/^"|"$/g, '') : null;
}

// One row per moving attempt. Amounts are bigint (pg returns text); day rows come
// as a JSON array so the plan mirrors the journal's per-day movingSettledMicroUsd.
export async function readMovingSettlementRows(client, { environmentId = null } = {}) {
  const { rows } = await client.query(`/* moving-budget-settle:rows */ SELECT b.environment_id, b.budget_id, b.session_id,
      b.reserved_micro_usd::text AS binding_micro_usd, b.budget_limit_micro_usd::text AS limit_micro_usd, b.created_at_ms::text AS bound_at_ms,
      s.state, s.job_id IS NOT NULL AS has_job, s.terminal_status, s.terminal_reason,
      (SELECT q.safe_error = $2 FROM croupier_studio.speech_requests q
        WHERE q.environment_id = b.environment_id AND q.request_key = b.request_key) AS not_submitted,
      s.created_at_ms::text AS created_at_ms, s.released_at_ms::text AS released_at_ms,
      (SELECT coalesce(json_agg(r.reserved_micro_usd ORDER BY r.day), '[]'::json) FROM croupier_studio.gpu_reservations r
        WHERE r.environment_id = b.environment_id AND r.session_id = b.session_id) AS day_micro_usd
    FROM croupier_studio.moving_speech_bindings b
    JOIN croupier_studio.gpu_sessions s ON s.environment_id = b.environment_id AND s.session_id = b.session_id
    WHERE ($1::text IS NULL OR b.environment_id = $1) ORDER BY b.environment_id, b.budget_id, b.created_at_ms, b.session_id`, [environmentId, MOVING_NOT_SUBMITTED_ERROR]);
  const { rows: [ready] } = await client.query("/* moving-budget-settle:amendments_ready */ SELECT to_regclass('croupier_studio.moving_speech_budget_amendments') IS NOT NULL AS present");
  const amendments = ready?.present ? (await client.query(`/* moving-budget-settle:amendments */ SELECT environment_id, budget_id, created_at_ms::text AS created_at_ms
    FROM croupier_studio.moving_speech_budget_amendments WHERE ($1::text IS NULL OR environment_id = $1)`, [environmentId])).rows : [];
  const number = value => value === null || value === undefined ? null : Number(value);
  return rows.map(row => ({
    environmentId: row.environment_id, budgetId: row.budget_id, sessionId: row.session_id,
    bindingMicroUsd: number(row.binding_micro_usd), limitMicroUsd: number(row.limit_micro_usd), boundAtMs: number(row.bound_at_ms),
    state: row.state, hasJob: row.has_job === true, notSubmitted: row.not_submitted === true, terminalStatus: row.terminal_status, terminalReason: row.terminal_reason,
    createdAtMs: number(row.created_at_ms), releasedAtMs: number(row.released_at_ms),
    dayMicroUsd: (typeof row.day_micro_usd === 'string' ? JSON.parse(row.day_micro_usd) : row.day_micro_usd ?? []).map(Number),
    // The journal keeps a binding that a durable amendment (created at or after it) counted.
    amendmentCovered: amendments.some(item => item.environment_id === row.environment_id && item.budget_id === row.budget_id
      && Number(item.created_at_ms) >= Number(row.bound_at_ms)),
  }));
}

/** The same rule as settleMovingSession, without executionMs (no provider call). */
export function planMovingSettlement(rows, policy) {
  const sessions = rows.map(row => {
    const dayBefore = row.dayMicroUsd.reduce((sum, value) => sum + value, 0);
    if (row.releasedAtMs === null) return { ...row, settle: false, why: 'open', estimateMicroUsd: null, basis: null, billableMs: null,
      afterMicroUsd: row.bindingMicroUsd, dayBeforeMicroUsd: dayBefore, dayAfterMicroUsd: dayBefore };
    const { estimateMicroUsd, basis, billableMs } = movingSessionCostEstimate(row, policy);
    const target = Math.min(movingSettledMicroUsd(row.bindingMicroUsd, estimateMicroUsd), row.limitMicroUsd);
    const afterMicroUsd = row.amendmentCovered ? Math.max(row.bindingMicroUsd, target) : target;
    const days = row.dayMicroUsd.map(value => movingSettledMicroUsd(value, estimateMicroUsd));
    const dayAfter = days.reduce((sum, value) => sum + value, 0);
    return { ...row, settle: afterMicroUsd !== row.bindingMicroUsd || days.some((value, index) => value !== row.dayMicroUsd[index]),
      why: row.amendmentCovered ? 'amendment' : null,
      estimateMicroUsd, basis, billableMs, afterMicroUsd, dayBeforeMicroUsd: dayBefore, dayAfterMicroUsd: dayAfter };
  });
  const budgets = new Map();
  for (const item of sessions) {
    const key = `${item.environmentId}\0${item.budgetId}`;
    const budget = budgets.get(key) ?? { environmentId: item.environmentId, budgetId: item.budgetId, sessions: 0, open: 0, settle: 0,
      limitMicroUsd: Infinity, beforeMicroUsd: 0, afterMicroUsd: 0, outcomes: {} };
    budget.sessions++; if (item.releasedAtMs === null) budget.open++; if (item.settle) budget.settle++;
    budget.limitMicroUsd = Math.min(budget.limitMicroUsd, item.limitMicroUsd);
    budget.beforeMicroUsd += item.bindingMicroUsd; budget.afterMicroUsd += item.afterMicroUsd;
    const outcome = item.terminalStatus ? `${item.terminalStatus}/${item.terminalReason}` : `open/${item.state}`;
    budget.outcomes[outcome] = (budget.outcomes[outcome] ?? 0) + 1;
    budgets.set(key, budget);
  }
  return { sessions, budgets: [...budgets.values()] };
}

const pad = (text, width) => String(text).padEnd(width);
const padLeft = (text, width) => String(text).padStart(width);
export function formatSettlementPlan(plan, { policy, database, privileges, apply = false } = {}) {
  const lines = [];
  lines.push(`Rörligt tal: avräkning av provbudgeten (${apply ? 'SKRIVER' : 'torrkörning, inget skrivs'})`);
  if (database) lines.push(`Databas: ${database}`);
  lines.push(`Regel: minimiavgift ${usd(policy.minChargeMicroUsd)} USD + körtid × ${(policy.gpuRateMicroUsdPerSecond / 1e6).toFixed(6)} USD/s;`
    + ' bara minimiavgiften om försöket bevisligen aldrig skickades; körtiden är journalens tid skapad → släppt, högst 600 s (ingen RunPod-läsning);'
    + ' en varm reservation höjs till uppskattningen, högst 1.20 USD. Priserna kommer ur den lokala miljön.');
  if (privileges) lines.push(`Approllens UPDATE: gpu_reservations ${privileges.gpuReservations ? 'ja' : 'NEJ'}, moving_speech_bindings ${privileges.bindings ? 'ja' : 'NEJ'}`);
  lines.push('');
  lines.push(`${pad('Budget', 26)}${padLeft('Försök', 7)}${padLeft('Öppna', 6)}${padLeft('Före USD', 10)}${padLeft('Efter USD', 10)}${padLeft('Tak USD', 9)}${padLeft('Kvar före', 10)}${padLeft('Kvar efter', 11)}  Utfall`);
  for (const budget of plan.budgets) {
    lines.push(`${pad(budget.budgetId, 26)}${padLeft(budget.sessions, 7)}${padLeft(budget.open, 6)}${padLeft(usd(budget.beforeMicroUsd), 10)}`
      + `${padLeft(usd(budget.afterMicroUsd), 10)}${padLeft(usd(budget.limitMicroUsd), 9)}${padLeft(usd(budget.limitMicroUsd - budget.beforeMicroUsd), 10)}`
      + `${padLeft(usd(budget.limitMicroUsd - budget.afterMicroUsd), 11)}  ${Object.entries(budget.outcomes).map(([key, count]) => `${count}× ${key}`).join(', ')}`);
  }
  lines.push('');
  lines.push(`${pad('Försök', 10)}${pad('Budget', 26)}${pad('Skapad (UTC)', 18)}${pad('Utfall', 34)}${pad('Grund', 15)}${padLeft('Tid s', 6)}${padLeft('Före', 7)}${padLeft('Efter', 7)}`);
  for (const item of plan.sessions) {
    lines.push(`${pad(item.sessionId.slice(0, 8), 10)}${pad(item.budgetId, 26)}${pad(new Date(item.createdAtMs).toISOString().slice(0, 16).replace('T', ' '), 18)}`
      + `${pad(item.terminalStatus ? `${item.terminalStatus}/${item.terminalReason}` : `öppen (${item.state})`, 34)}`
      + `${pad(item.why === 'open' ? 'avräknas ej' : item.why === 'amendment' ? 'tillägg, kvar' : item.basis, 15)}`
      + `${padLeft(item.billableMs === null ? '-' : Math.round(item.billableMs / 1000), 6)}${padLeft(usd(item.bindingMicroUsd), 7)}${padLeft(usd(item.afterMicroUsd), 7)}`);
  }
  const before = plan.budgets.reduce((sum, item) => sum + item.beforeMicroUsd, 0), after = plan.budgets.reduce((sum, item) => sum + item.afterMicroUsd, 0);
  lines.push('');
  lines.push(`Summa: ${usd(before)} → ${usd(after)} USD reserverat i ${plan.sessions.length} försök; ${plan.sessions.filter(item => item.settle).length} ändras.`);
  return lines.join('\n');
}

async function readPrivileges(client) {
  const { rows: [row] } = await client.query(`/* moving-budget-settle:privileges */ SELECT current_database() AS database,
    has_table_privilege(current_user, 'croupier_studio.gpu_reservations', 'UPDATE') AS gpu_reservations,
    has_table_privilege(current_user, 'croupier_studio.moving_speech_bindings', 'UPDATE') AS bindings`);
  return { database: row.database, privileges: { gpuReservations: row.gpu_reservations === true, bindings: row.bindings === true } };
}

/** `client` is a connected pg client (or any {query}); `pool` is what the journal
 * gets for --apply (pg.Pool, or by default a query-only view of `client`). The
 * journal calls connect() on anything that has it, and a connected pg.Client
 * refuses a second connect, so the client itself is never handed over. */
export async function runMovingBudgetSettle({ client, pool = { query: (text, values) => client.query(text, values) }, apply = false, environmentId = null, policy = movingSpeechCostPolicy(process.env, { strict: true }),
  journalFactory = createSpeechJournal, now = () => Date.now() } = {}) {
  await client.query('BEGIN READ ONLY');
  let rows, database, privileges;
  try {
    ({ database, privileges } = await readPrivileges(client));
    rows = await readMovingSettlementRows(client, { environmentId });
  } finally { await client.query('COMMIT').catch(() => {}); }
  const plan = planMovingSettlement(rows, policy);
  const report = { database, privileges, plan, policy };
  if (!apply) return report;
  if (typeof environmentId !== 'string' || !environmentId) throw Error('moving_budget_settle_environment_required');
  if (!privileges.gpuReservations || !privileges.bindings) throw Object.assign(Error('moving_budget_settle_privilege_missing'), { privileges });
  const journals = new Map(), settled = [], failures = [];
  for (const item of plan.sessions.filter(entry => entry.settle)) {
    if (!journals.has(item.environmentId)) journals.set(item.environmentId, await journalFactory({ pool, environmentId: item.environmentId }));
    try {
      const result = await journals.get(item.environmentId).settleMovingSession({ sessionId: item.sessionId, policy });
      settled.push({ budgetId: result.budgetId, beforeMicroUsd: result.beforeMicroUsd, afterMicroUsd: result.afterMicroUsd,
        dayBeforeMicroUsd: result.dayBeforeMicroUsd, dayAfterMicroUsd: result.dayAfterMicroUsd, basis: result.basis, changed: result.changed });
    } catch (error) { failures.push({ budgetId: item.budgetId, code: typeof error?.code === 'string' ? error.code : 'unknown' }); }
  }
  const receipt = { kind: 'moving_budget_settle_receipt', appliedAtUtc: new Date(now()).toISOString(), database,
    policy: { gpuRateUsdPerSecond: policy.gpuRateMicroUsdPerSecond / 1e6, minChargeUsd: policy.minChargeMicroUsd / 1e6 },
    budgets: plan.budgets.map(budget => {
      const own = settled.filter(item => item.budgetId === budget.budgetId);
      return { budgetId: budget.budgetId, sessions: budget.sessions, settled: own.filter(item => item.changed).length,
        beforeMicroUsd: budget.beforeMicroUsd,
        afterMicroUsd: budget.beforeMicroUsd - own.reduce((sum, item) => sum + item.beforeMicroUsd - item.afterMicroUsd, 0) };
    }),
    failures };
  return { ...report, receipt };
}

async function main(argv) {
  const apply = argv.includes('--apply'), json = argv.includes('--json');
  const at = argv.indexOf('--environment'), environmentId = at >= 0 ? argv[at + 1] ?? null : null;
  const unknown = argv.filter((arg, index) => !['--apply', '--dry-run', '--json', '--environment'].includes(arg) && argv[index - 1] !== '--environment');
  const usage = 'Användning: node tools/moving-budget-settle.mjs [--dry-run] [--environment <id>] [--json]\n'
    + '            node tools/moving-budget-settle.mjs --apply --environment <id> [--json]\n'
    + 'Priserna tas ur den lokala miljön (CROUPIER_MOVING_SPEECH_GPU_RATE_USD_PER_SECOND, CROUPIER_MOVING_SPEECH_MIN_CHARGE_USD), annars kodens förval.';
  if (unknown.length || (apply && argv.includes('--dry-run')) || (at >= 0 && (!environmentId || environmentId.startsWith('--')))) { console.error(usage); process.exitCode = 2; return; }
  // --apply writes one named Studio environment, never all of them at once.
  if (apply && !environmentId) { console.error(`--apply kräver --environment <id>.\n${usage}`); process.exitCode = 2; return; }
  let policy;
  try { policy = movingSpeechCostPolicy(process.env, { strict: true }); }
  catch { console.error(`Ogiltigt pris i den lokala miljön.\n${usage}`); process.exitCode = 2; return; }
  const url = readAppDatabaseUrl();
  if (!url) { console.error('SCOUTGAMING_MAIN_APP_URL saknas i miljön och i .env.local.'); process.exitCode = 2; return; }
  const { Client } = createRequire(join(root, 'services/game/package.json'))('pg');
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 10_000, query_timeout: 20_000 });
  client.on('error', () => {});
  try {
    await client.connect();
    const result = await runMovingBudgetSettle({ client, apply, environmentId, policy });
    if (json) console.log(JSON.stringify({ database: result.database, privileges: result.privileges, budgets: result.plan.budgets,
      sessions: result.plan.sessions.map(({ sessionId, ...item }) => ({ session: sessionId.slice(0, 8), ...item })), receipt: result.receipt ?? null }, null, 2));
    else {
      console.log(formatSettlementPlan(result.plan, { policy, database: result.database, privileges: result.privileges, apply }));
      if (result.receipt) console.log(`\nKvitto:\n${JSON.stringify(result.receipt, null, 2)}`);
      else if (!result.privileges.gpuReservations || !result.privileges.bindings)
        console.log('\n--apply kräver UPDATE för approllen på båda tabellerna (ops/neon-studio/roles/01-grants.sql, körd av migratorn).');
    }
    if (result.receipt?.failures.length) process.exitCode = 1;
  } catch (error) {
    console.error(`Avräkningen stoppade: ${String(error?.code ?? error?.message ?? 'okänt fel').slice(0, 120)}`);
    process.exitCode = 1;
  } finally { await client.end().catch(() => {}); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
