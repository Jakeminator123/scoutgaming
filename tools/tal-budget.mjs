#!/usr/bin/env node
// Talbudget: varje dealers kumulativa budget för rörligt tal (`<dealer>-test-20261017`) och ett bevakat tillägg som
// höjer dess tak (docs/media/RORLIGT-TAL-FELSOKNING.md#talbudgeten-reservation-och-avräkning).
//
//   node tools/tal-budget.mjs [--environment <id>] [--json]
//       En rad per dealerbudget: använt, tak, kvar, sessioner, senast och tillägg hittills. Bara läsning.
//   node tools/tal-budget.mjs --raise <dealer> --to <usd> [--environment <id>] [--global <usd>] [--json]
//       Torrkörning (förval): tillägget som skulle skrivas, underlaget för varje fält och varje förhandsvillkor (OK/NEJ).
//   node tools/tal-budget.mjs --raise <dealer> --to <usd> --apply --environment <id> --beslut <beslut> [--actor <namn>]
//       Anropar journalens authorizeMovingBudgetAmendment en gång, som approllen, och läser tillbaka taket. Samma
//       körning igen ger alreadyApplied (taket är redan målet genom ett tillägg) eller en vägran, aldrig en dubbel höjning:
//       journalen kräver att tak, summa och antal är exakt de lästa.
//
// Varje fält i tillägget (validMovingBudgetAmendment i services/game/speech/moving/moving-speech-budget.mjs) kommer ur
// journalen eller leverantören:
//   expectedLimit, expectedReserved,   budgetens tak, summa och antal bindningar, räknat som journalens movingBudget
//   expectedReservationCount           (taket = det högsta tillägget, annars bindningarnas tak)
//   newLimit                           --to
//   windowReserve                      newLimit − expectedReserved: det nya fönstret
//   providerSpent                      RunPods rapporterade serverless-kostnad sedan provseriens start, alla endpoints på kontot
//   otherReserved                      journalens alla reservationer i miljön (alla dygn, dealers och varm tid) plus övriga
//                                      dealerbudgetars outnyttjade tak. Leverantören och journalen räknas båda, som i tidigare
//                                      tillägg: leverantörens redovisning kan släpa.
//   globalLimit                        --global, annars kodens providertak MOVING_PROVIDER_BUDGET_MAX_MICRO_USD
//   observedAtMs                       databasens klocka när journalen lästes; journalen godtar beviset i 5 minuter
//   evidenceSha256                     sha256 av underlagets kanoniska JSON, som skrivs ut
// Förhandsvillkoren är journalens egna: ingen öppen GPU-session i miljön, dealerns endpoint dränerad enligt RunPods hälsa
// (inga startade workers och inga jobb) och summan under providertaket. Dealerns endpoint (GPU-platsen) läses som i
// tools/tal-status.mjs och motorn: raden i projektet (dealers[].movingEndpoint) först, driftprofilen i croupier-v3:s
// CROUPIER_STUDIO_MOVING_DRIFT_PROFILES som reserv (movingSpeechEndpointId); en rad som inte går att använda ger ingen
// endpoint, och ett projekt som inte går att läsa ger OLÄST i stället för variabelns gissning.
//
// Nycklarna läses ur processmiljön och gitignorerad .env.local (denna checkout, sedan huvudcheckouten), med --env-file
// bara ur den filen: SCOUTGAMING_MAIN_APP_URL (Neon som approllen; journalen och projektet i en READ ONLY-transaktion),
// RUNPOD_API_KEY_JAKOB_PRIVAT (endpointens hälsa och faktureringen, bara GET) och RENDER_API_KEY (driftprofilerna på
// croupier-v3, bara GET). Inga värden skrivs ut. Avslutskod 0 = klart eller torrkörning utan hinder, 1 = ett villkor
// hindrar, 2 = fel.
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { movingSpeechEndpointId, movingSpeechProfiles } from '../packages/presentation/server/moving-speech-endpoints.mjs';
import { MOVING_BUDGET_MAX_MICRO_USD, MOVING_PROVIDER_BUDGET_MAX_MICRO_USD, MOVING_TRIAL_BUDGET_SERIES, movingSpeechCostPolicy, movingTrialBudget,
  validMovingBudgetAmendment } from '../services/game/speech/moving/moving-speech-budget.mjs';
import { summarizeMovingWorkerHealth } from '../services/game/speech/moving/moving-speech-runpod.mjs';
import { createSpeechJournal } from '../services/game/speech/postgres-speech-journal.mjs';
import { planMovingSettlement, readMovingSettlementRows } from './moving-budget-settle.mjs';
import { ReadError, checkoutRoots, defaultConnect, loadValues, parseProfiles, readRenderVariables } from './tal-status.mjs';

const toolRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const TIMEOUT_MS = 20_000;
export const CONFIRMATION = 'apply-explicit-moving-budget-amendment';
/** freshMovingBudgetAmendment: the journal accepts evidence at most this old. */
export const EVIDENCE_MAX_AGE_MS = 300_000;
/** Shown in a dry run without --beslut; --apply requires the real decision reference. */
export const DRY_RUN_DECISION = 'anges-med-beslut';
export const PROFILES_VARIABLE = 'CROUPIER_STUDIO_MOVING_DRIFT_PROFILES';
/** The trial series' first UTC day (test-20261017 -> 2026-10-17T00:00:00Z): provider spend counts from here. */
export const SERIES_START_UTC = (([, year, month, day]) => `${year}-${month}-${day}T00:00:00Z`)(/(\d{4})(\d{2})(\d{2})$/.exec(MOVING_TRIAL_BUDGET_SERIES));
const DEALER = /^[a-z][a-z0-9-]{0,39}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const ENVIRONMENT = /^[a-z][a-z0-9_-]{0,62}$/;
const ENDPOINT = /^[A-Za-z0-9_-]{1,100}$/;
export const USAGE = [
  'Användning: node tools/tal-budget.mjs [--environment <id>] [--json] [--env-file <fil>]',
  '            node tools/tal-budget.mjs --raise <dealer> --to <usd> [--environment <id>] [--global <usd>] [--json]',
  '            node tools/tal-budget.mjs --raise <dealer> --to <usd> --apply --environment <id> --beslut <beslut> [--actor <namn>]',
].join('\n');
// The journal's refusals of an amendment (authorizeMovingBudgetAmendment): a condition, not an error.
const REFUSALS = Object.freeze({
  generated_speech_session_busy: 'en GPU-session öppnades efter läsningen; kör igen när den är släppt',
  generated_speech_worker_not_drained: 'workern är inte dränerad',
  generated_speech_budget_evidence_stale: 'beviset är äldre än 5 minuter enligt databasens klocka',
  generated_speech_budget_amendment_conflict: 'budgeten ändrades efter läsningen (nytt försök, avräkning eller annat tillägg); kör igen',
  invalid_generated_speech_budget_amendment: 'tillägget klarar inte journalens validering',
  generated_speech_moving_budget_scope_mismatch: 'budgeten hör till en annan arbetsyta',
  generated_speech_moving_budget_schema_required: 'tilläggstabellen saknas (migrering 014)',
  generated_speech_journal_invalid: 'journalens tidigare tillägg stämmer inte med bindningarna',
});

// ---- Små hjälpare ------------------------------------------------------------------------------------------------
export const usd = micro => (Number.isFinite(micro) ? (micro / 1e6).toFixed(2) : '?');
const usdArgument = micro => String(micro / 1e6);
const utc = ms => (Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 19).replace('T', ' ') : '?');
const num = value => (value === null || value === undefined ? null : Number(value));
const total = values => values.reduce((sum, value) => sum + value, 0);
const pad = (text, width) => String(text).padEnd(width);
const padLeft = (text, width) => String(text).padStart(width);
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const canonicalJson = value => JSON.stringify(value, (key, inner) => (plain(inner) ? Object.fromEntries(Object.keys(inner).sort().map(name => [name, inner[name]])) : inner));
const reason = error => (error instanceof ReadError ? error.message : 'läsningen avbröts');
const drainedSummary = summary => summary?.workers === 0 && summary?.busy === 0 && summary?.available === 0;

/** "60" or "60.5" (USD, at most six decimals) as micro-USD; anything else null. */
export function parseUsd(text) {
  const match = /^(0|[1-9]\d{0,3})(?:\.(\d{1,6}))?$/.exec(String(text ?? ''));
  if (!match) return null;
  const micro = Number(match[1]) * 1e6 + Number((match[2] ?? '').padEnd(6, '0'));
  return micro >= 1 ? micro : null;
}

export function parseArgs(argv) {
  const options = { raise: null, to: null, apply: false, environment: null, global: null, authorization: null, actor: 'Jakob', json: false, envFile: null };
  const usage = (lead = '') => { throw Object.assign(new Error(`${lead}${USAGE}`), { usage: true }); };
  const value = (index, pattern) => {
    const next = argv[index + 1];
    if (typeof next !== 'string' || next.startsWith('--') || (pattern && !pattern.test(next))) usage(`${argv[index]} saknar ett giltigt värde.\n`);
    return next;
  };
  let dryRun = false;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === '--apply') options.apply = true;
    else if (arg === '--dry-run') dryRun = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--raise') options.raise = value(index++, DEALER);
    else if (arg === '--to') options.to = parseUsd(value(index++)) ?? usage('--to tar ett belopp i USD, till exempel 60.\n');
    else if (arg === '--global') options.global = parseUsd(value(index++)) ?? usage('--global tar ett belopp i USD.\n');
    else if (arg === '--environment') options.environment = value(index++, ENVIRONMENT);
    else if (arg === '--beslut') options.authorization = value(index++, ID);
    else if (arg === '--actor') options.actor = value(index++, ID);
    else if (arg === '--env-file') options.envFile = value(index++);
    else usage(`Okänt argument ${arg}.\n`);
  }
  if ((options.raise === null) !== (options.to === null)) usage('--raise och --to anges tillsammans.\n');
  if (options.raise === null && (options.apply || options.global !== null || options.authorization !== null)) usage('--apply, --global och --beslut hör till --raise.\n');
  if (options.apply && dryRun) usage('--apply och --dry-run utesluter varandra.\n');
  if (options.apply && (!options.environment || !options.authorization)) usage('--apply kräver --environment <id> och --beslut <beslut>.\n');
  return options;
}

// ---- Journalen (bara läsning) -------------------------------------------------------------------------------------
const rows = async (client, tag, sql, values = []) => (await client.query(`/* tal-budget:${tag} */ ${sql}`, values)).rows;

/** Each dealer budget as the journal counts it (movingBudget in services/game/speech/postgres-speech-journal.mjs):
 * the ceiling is the highest amendment, otherwise the bindings' lowest limit; `journalValid` is false when the journal
 * would refuse the budget (generated_speech_journal_invalid or a workspace mismatch). */
export function budgetSummaries(bindings, amendments) {
  return bindings.map(row => {
    const own = amendments.filter(item => item.environment_id === row.environment_id && item.budget_id === row.budget_id)
      .map(item => ({ amendmentId: item.amendment_id, workspaceId: item.workspace_id, previousMicroUsd: num(item.previous_limit), limitMicroUsd: num(item.budget_limit),
        reservedBeforeMicroUsd: num(item.reserved_before), createdAtMs: num(item.created_at_ms), amendment: item.amendment }))
      .sort((a, b) => b.limitMicroUsd - a.limitMicroUsd);
    const latest = own[0] ?? null, count = num(row.count), used = num(row.used);
    const journalValid = num(row.workspaces) === 1 && (!latest || (latest.workspaceId === row.workspace_id && validMovingBudgetAmendment(latest.amendment)
      && latest.limitMicroUsd === latest.amendment.newLimitMicroUsd && count >= latest.amendment.expectedReservationCount
      && used >= latest.amendment.expectedReservedMicroUsd));
    return { environmentId: row.environment_id, budgetId: row.budget_id, workspaceId: row.workspace_id, workspaces: num(row.workspaces), count, used,
      ceiling: latest ? latest.limitMicroUsd : num(row.binding_limit), ceilingSource: latest ? 'amendment' : 'bindings', open: num(row.open),
      lastAtMs: num(row.last_at_ms), journalValid,
      amendments: own.map(({ amendment, workspaceId, ...item }) => ({ ...item, actor: amendment?.actor ?? null, authorizationId: amendment?.authorizationId ?? null })) };
  });
}

export async function readClock(client) {
  const [clock] = await rows(client, 'clock', 'SELECT (extract(epoch FROM clock_timestamp()) * 1000)::bigint::text AS now_ms');
  const nowMs = num(clock?.now_ms);
  if (!Number.isSafeInteger(nowMs)) throw new ReadError('databasens klocka kunde inte läsas');
  return nowMs;
}

/** One READ ONLY transaction, always rolled back. With a budget: the environment's totals, the budget's latest endpoint
 * and its attempts as the settlement tool reads them. With projectScope: the project document as tal-status's readNeon
 * reads it (dealers[].movingEndpoint), last, so that a refused read spoils nothing else; projectError when it cannot. */
export async function readJournal(client, { environmentId = null, budgetId = null, projectScope = null } = {}) {
  await client.query('BEGIN READ ONLY');
  try {
    const nowMs = await readClock(client);
    const [ready] = await rows(client, 'amendments_ready', "SELECT to_regclass('croupier_studio.moving_speech_budget_amendments') IS NOT NULL AS present");
    const bindings = await rows(client, 'budgets', `SELECT b.environment_id, b.budget_id, count(*)::text AS count,
        count(DISTINCT b.workspace_id)::text AS workspaces, min(b.workspace_id) AS workspace_id, sum(b.reserved_micro_usd)::text AS used,
        min(b.budget_limit_micro_usd)::text AS binding_limit, max(b.created_at_ms)::text AS last_at_ms,
        count(*) FILTER (WHERE s.released_at_ms IS NULL)::text AS open
      FROM croupier_studio.moving_speech_bindings b
      LEFT JOIN croupier_studio.gpu_sessions s ON s.environment_id = b.environment_id AND s.session_id = b.session_id
      WHERE ($1::text IS NULL OR b.environment_id = $1) GROUP BY b.environment_id, b.budget_id ORDER BY b.environment_id, b.budget_id`, [environmentId]);
    const amendments = ready?.present === true ? await rows(client, 'amendments', `SELECT environment_id, workspace_id, budget_id,
        amendment_id::text AS amendment_id, previous_limit_micro_usd::text AS previous_limit, budget_limit_micro_usd::text AS budget_limit,
        reserved_before_micro_usd::text AS reserved_before, created_at_ms::text AS created_at_ms, amendment
      FROM croupier_studio.moving_speech_budget_amendments WHERE ($1::text IS NULL OR environment_id = $1)
      ORDER BY environment_id, budget_id, budget_limit_micro_usd DESC`, [environmentId]) : [];
    const facts = { nowMs, environmentId, amendmentsReady: ready?.present === true, budgets: budgetSummaries(bindings, amendments) };
    if (environmentId && budgetId) {
      const [totals] = await rows(client, 'totals', `SELECT
        (SELECT coalesce(sum(reserved_micro_usd), 0) FROM croupier_studio.gpu_reservations WHERE environment_id = $1)::text AS gpu,
        (SELECT coalesce(sum(reserved_micro_usd), 0) FROM croupier_studio.fullfile_reservations WHERE environment_id = $1)::text AS fullfile,
        (SELECT count(*) FROM croupier_studio.gpu_sessions WHERE environment_id = $1 AND released_at_ms IS NULL)::text AS open_sessions`, [environmentId]);
      facts.totals = { gpuMicroUsd: num(totals?.gpu), fullfileMicroUsd: num(totals?.fullfile), openSessions: num(totals?.open_sessions) };
      const [last] = await rows(client, 'endpoint', `SELECT s.endpoint_id FROM croupier_studio.moving_speech_bindings b
        JOIN croupier_studio.gpu_sessions s ON s.environment_id = b.environment_id AND s.session_id = b.session_id
        WHERE b.environment_id = $1 AND b.budget_id = $2 ORDER BY b.created_at_ms DESC LIMIT 1`, [environmentId, budgetId]);
      facts.journalEndpoint = last?.endpoint_id ?? null;
      facts.settlementRows = (await readMovingSettlementRows(client, { environmentId })).filter(row => row.budgetId === budgetId);
    }
    if (projectScope) {
      try {
        if (!projectScope.environmentId || !projectScope.workspaceId) throw new ReadError('projektets arbetsyta saknas i tools/environments.json');
        const [document] = await rows(client, 'project', "SELECT value FROM croupier_studio.documents WHERE environment_id = $1 AND workspace_id = $2 AND kind = 'project'",
          [projectScope.environmentId, projectScope.workspaceId]);
        if (document && !plain(document.value)) throw new ReadError('projektet är inte ett objekt');
        facts.project = document?.value ?? null;
      } catch (error) { facts.projectError = error instanceof ReadError ? error.message : 'projektet kunde inte läsas ur Neon'; }
    }
    return facts;
  } finally { await client.query('ROLLBACK').catch(() => {}); }
}

/** Released attempts whose binding settlement would still change (tools/moving-budget-settle.mjs): an amendment
 * counts them, and afterwards the journal never lowers them. */
export function settlementSummary(settlementRows, policy) {
  if (!Array.isArray(settlementRows) || !policy) return null;
  const pending = planMovingSettlement(settlementRows, policy).sessions.filter(item => item.releasedAtMs !== null && item.afterMicroUsd !== item.bindingMicroUsd);
  return { pending: pending.length, beforeMicroUsd: total(pending.map(item => item.bindingMicroUsd)), afterMicroUsd: total(pending.map(item => item.afterMicroUsd)) };
}

// ---- Leverantören (bara GET) --------------------------------------------------------------------------------------
async function getJson(fetchImpl, url, key) {
  let response;
  try {
    response = await fetchImpl(url, { method: 'GET', headers: { Accept: 'application/json', Authorization: `Bearer ${key}` }, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) { throw new ReadError(error?.name === 'TimeoutError' || error?.name === 'AbortError' ? `tidsgräns ${TIMEOUT_MS / 1000} s` : 'nätfel'); }
  let data = null;
  try { data = await response.json(); } catch { data = null; }
  return { status: response.status, ok: response.ok, data };
}

/** The endpoint's serverless health, summarized as the engine summarizes it (summarizeMovingWorkerHealth). */
export async function readEndpointHealth({ fetchImpl = fetch, key, endpointId }) {
  if (!key) throw new ReadError('RUNPOD_API_KEY_JAKOB_PRIVAT saknas');
  if (!ENDPOINT.test(endpointId ?? '')) throw new ReadError('ogiltigt endpoint-id');
  const res = await getJson(fetchImpl, `https://api.runpod.ai/v2/${endpointId}/health`, key);
  if (!res.ok) throw new ReadError(`HTTP ${res.status}`);
  try { return summarizeMovingWorkerHealth(res.data); } catch { throw new ReadError('hälsan saknar räknare'); }
}

/** RunPod's reported serverless cost on the account (every endpoint) from `sinceUtc` to the database clock, rounded up
 * to whole micro-USD; the larger of the reported total and the sum of its rows. */
export async function readProviderSpend({ fetchImpl = fetch, key, sinceUtc = SERIES_START_UTC, untilMs }) {
  if (!key) throw new ReadError('RUNPOD_API_KEY_JAKOB_PRIVAT saknas');
  const until = new Date(untilMs).toISOString();
  const res = await getJson(fetchImpl, `https://api.runpod.io/v2/billing/serverless?bucketSize=day&startTime=${encodeURIComponent(sinceUtc)}&endTime=${encodeURIComponent(until)}`, key);
  const reported = res.data?.metadata?.totals?.totalAmount, records = res.data?.records;
  if (!res.ok || !Number.isFinite(reported) || reported < 0 || !Array.isArray(records)) throw new ReadError(res.ok ? 'svaret saknar summa' : `HTTP ${res.status}`);
  const amountUsd = Math.max(reported, total(records.map(row => (Number.isFinite(row?.totalAmount) && row.totalAmount > 0 ? row.totalAmount : 0))));
  const endTime = res.data?.metadata?.query?.endTime;
  return { source: 'RunPod GET /v2/billing/serverless', sinceUtc, untilUtc: typeof endTime === 'string' && endTime.length <= 40 ? endTime : until,
    records: records.length, microUsd: Math.ceil(Math.round(amountUsd * 1e9) / 1e3) };
}

/** The dealer's endpoint as the engine, Admin and tal-status look it up (movingSpeechEndpointId): the row in the project
 * first, the drift profiles on Render croupier-v3 as the reserve. { endpointId (null: no endpoint), source ('document' |
 * 'env' | null), issue (why the dealer's row gives no endpoint, or null), variable (false: croupier-v3 lacks it) }. */
export async function readProfileEndpoint({ fetchImpl = fetch, key, serviceId, dealerId, project = null }) {
  if (!serviceId) throw new ReadError('motorns tjänst saknas i tools/render-services.json');
  const values = await readRenderVariables({ fetchImpl, key, serviceId, names: [PROFILES_VARIABLE] });
  const profiles = parseProfiles(values[PROFILES_VARIABLE]);
  if (profiles?.error) throw new ReadError(profiles.error);
  const configuration = Array.isArray(profiles) ? { profiles } : null;
  const endpointId = movingSpeechEndpointId({ configuration, project, dealerId });
  const { sources, issues } = movingSpeechProfiles({ configuration, project });
  return { endpointId, source: endpointId ? sources.get(dealerId) ?? null : null, issue: issues.find(item => item.dealerId === dealerId)?.reason ?? null,
    variable: configuration !== null };
}

const PLACE_SOURCES = { document: 'dealerns rad i projektet', env: 'driftprofilen' };

/** Everything the amendment needs from outside the journal. A source that cannot be read is recorded, never guessed:
 * a project that could not be read (projectError) leaves the endpoint unknown instead of falling back on the variable. */
export async function readProvider({ fetchImpl = fetch, keys = {}, dealerId, environmentId, mainEnvironmentId, engineServiceId, project = null, projectError = null,
  journalEndpoint, nowMs }) {
  const provider = { profileEndpoint: null, profileSource: null, profileError: null, profileNote: null, health: [], spend: null, spendError: null };
  if (environmentId === mainEnvironmentId) {
    try {
      if (projectError) throw new ReadError(projectError);
      const place = await readProfileEndpoint({ fetchImpl, key: keys.render, serviceId: engineServiceId, dealerId, project });
      provider.profileEndpoint = place.endpointId;
      provider.profileSource = place.source;
      if (place.issue) provider.profileNote = `dealerns GPU-plats i projektets rad används inte (${place.issue}), så dealern har ingen endpoint; variabeln på croupier-v3 gäller inte en dealer med rad`;
      else if (!place.variable) provider.profileNote = `croupier-v3 saknar ${PROFILES_VARIABLE}, så ingen dealer har en GPU-plats`;
      else if (!place.endpointId) provider.profileNote = 'dealern har ingen GPU-plats (ingen rad i projektet och ingen driftprofil på croupier-v3)';
    } catch (error) { provider.profileError = reason(error); }
  } else provider.profileNote = `driftprofilerna gäller ${mainEnvironmentId ?? 'produktionen'}, inte ${environmentId}`;
  const endpoints = new Map();
  if (provider.profileEndpoint) endpoints.set(provider.profileEndpoint, [PLACE_SOURCES[provider.profileSource] ?? 'driftprofilen']);
  if (journalEndpoint) endpoints.set(journalEndpoint, [...(endpoints.get(journalEndpoint) ?? []), 'journalens senaste försök']);
  for (const [endpointId, sources] of endpoints) {
    try { provider.health.push({ endpointId, sources, summary: await readEndpointHealth({ fetchImpl, key: keys.runpod, endpointId }) }); }
    catch (error) { provider.health.push({ endpointId, sources, error: reason(error) }); }
  }
  try { provider.spend = await readProviderSpend({ fetchImpl, key: keys.runpod, untilMs: nowMs }); }
  catch (error) { provider.spendError = reason(error); }
  return provider;
}

// ---- Planen (ren) ---------------------------------------------------------------------------------------------------
/**
 * The amendment, its evidence and every precondition, from already read facts. Status: `alreadyApplied` (the ceiling
 * is the target through an amendment), `ready`, `blocked` (a NEJ) or `error` (OLÄST: a source could not be read).
 */
export function planRaise({ facts, provider, dealerId, targetMicroUsd, globalLimitMicroUsd = null, actor = 'Jakob', authorizationId = null,
  amendmentId = randomUUID(), checkedAtMs = facts.nowMs }) {
  const { budgetId } = movingTrialBudget(dealerId);
  const environmentId = facts.environmentId;
  const budget = facts.budgets.find(item => item.environmentId === environmentId && item.budgetId === budgetId) ?? null;
  const base = { dealerId, budgetId, environmentId, workspaceId: budget?.workspaceId ?? null, targetMicroUsd, observedAtMs: facts.nowMs };
  const applied = budget?.amendments.find(item => item.limitMicroUsd === targetMicroUsd) ?? null;
  if (budget && applied && budget.ceiling === targetMicroUsd) {
    return { ...base, status: 'alreadyApplied', exitCode: 0, applied, ceilingMicroUsd: budget.ceiling, fields: [], checks: [], amendment: null, evidence: null, evidenceSha256: null, workerState: null };
  }
  const checks = [];
  const check = (id, status, text) => checks.push({ check: id, status, text });
  const global = globalLimitMicroUsd ?? MOVING_PROVIDER_BUDGET_MAX_MICRO_USD;
  const totals = facts.totals ?? { gpuMicroUsd: 0, fullfileMicroUsd: 0, openSessions: null };
  const used = budget?.used ?? 0, count = budget?.count ?? 0, ceiling = budget?.ceiling ?? null;
  const others = facts.budgets.filter(item => item.environmentId === environmentId && item.budgetId !== budgetId)
    .map(item => ({ budgetId: item.budgetId, ceilingMicroUsd: item.ceiling, usedMicroUsd: item.used, unusedMicroUsd: Math.max(0, (item.ceiling ?? 0) - item.used) }));
  const othersUnused = total(others.map(item => item.unusedMicroUsd));
  const retained = totals.gpuMicroUsd + totals.fullfileMicroUsd;
  const otherReserved = retained + othersUnused;
  const providerSpent = provider.spend?.microUsd ?? null;
  const window = targetMicroUsd - used;
  const workerState = { workers: 0, busy: 0, available: 0 };
  for (const item of provider.health) for (const key of Object.keys(workerState)) workerState[key] += item.summary?.[key] ?? 1;

  // Budgeten och journalen.
  if (!budget) check('budget', 'NEJ', `${budgetId} har inga försök i miljön ${environmentId}: journalen höjer bara en budget som har använts (expectedReservationCount ≥ 1).`);
  else if (budget.workspaces !== 1) check('budget', 'NEJ', `${budgetId} har försök i ${budget.workspaces} arbetsytor; journalen nekar (generated_speech_moving_budget_scope_mismatch).`);
  else check('budget', 'OK', `${budgetId} har ${count} försök i arbetsytan ${budget.workspaceId}; använt ${usd(used)} av ${usd(ceiling)} USD.`);
  if (budget && !budget.journalValid) check('journal', 'NEJ', 'Budgetens senaste tillägg stämmer inte med bindningarna; journalen nekar (generated_speech_journal_invalid).');
  if (!facts.amendmentsReady) check('schema', 'NEJ', 'Tilläggstabellen moving_speech_budget_amendments saknas (migrering 014).');
  // Målet.
  if (targetMicroUsd > MOVING_BUDGET_MAX_MICRO_USD) check('mål', 'NEJ', `Målet ${usd(targetMicroUsd)} USD är över journalens tekniska tak ${usd(MOVING_BUDGET_MAX_MICRO_USD)} USD (MOVING_BUDGET_MAX_MICRO_USD).`);
  else if (ceiling !== null && targetMicroUsd <= ceiling) check('mål', 'NEJ', `Taket är redan ${usd(ceiling)} USD; ett tillägg kan bara höja det.`);
  else if (ceiling !== null) check('mål', 'OK', `Målet ${usd(targetMicroUsd)} USD är över taket ${usd(ceiling)} USD och högst ${usd(MOVING_BUDGET_MAX_MICRO_USD)} USD.`);
  // Ingen öppen session (journalens getOpenSession gäller hela miljön).
  if (totals.openSessions === 0) check('session', 'OK', `Ingen öppen GPU-session i miljön ${environmentId}.`);
  else check('session', 'NEJ', `${totals.openSessions ?? '?'} öppna GPU-sessioner i miljön ${environmentId}; journalen nekar (generated_speech_session_busy) tills de är släppta.`);
  // Workern dränerad (journalens drained: workers 0, busy 0, available 0).
  if (provider.profileError) check('worker', 'OLÄST', `Dealerns GPU-plats (raden i projektet, annars driftprofilen på croupier-v3) kunde inte läsas (${provider.profileError}), så endpointen är inte säkert känd.`);
  if (provider.profileNote) check('endpoint', 'INFO', `${provider.profileNote[0].toUpperCase()}${provider.profileNote.slice(1)}; hälsan läses för journalens senaste endpoint.`);
  if (!provider.health.length) check('worker', 'NEJ', 'Ingen endpoint för dealern är känd (ingen GPU-plats och inget försök i journalen).');
  for (const item of provider.health) {
    const where = `Endpointen ${item.endpointId} (${item.sources.join(' och ')})`;
    if (item.error) { check('worker', 'OLÄST', `${where}: hälsan kunde inte läsas (${item.error}).`); continue; }
    const { workers, jobs } = item.summary.raw;
    const counters = `running ${workers.running}, unhealthy ${workers.unhealthy}, inProgress ${jobs.inProgress}, inQueue ${jobs.inQueue}`;
    if (drainedSummary(item.summary)) check('worker', 'OK', `${where} är dränerad: ${counters}.`);
    else check('worker', 'NEJ', `${where} är inte dränerad: ${counters}. Sätt dealern i Av (Admin, Taldrift) och kör igen när workern har stängts; journalen nekar annars (generated_speech_worker_not_drained).`);
  }
  // Leverantörens kostnad.
  if (providerSpent === null) check('leverantör', 'OLÄST', `RunPods fakturering kunde inte läsas (${provider.spendError ?? 'okänt'}); providerSpent kan inte tas fram.`);
  // Färskt bevis (freshMovingBudgetAmendment, på databasens klocka).
  const age = checkedAtMs - facts.nowMs;
  if (Number.isSafeInteger(age) && age >= 0 && age <= EVIDENCE_MAX_AGE_MS) check('färskt', 'OK', `Beviset är ${Math.round(age / 1000)} s gammalt (högst ${EVIDENCE_MAX_AGE_MS / 1000} s); --apply skriver i samma körning.`);
  else check('färskt', 'NEJ', `Beviset är ${Number.isSafeInteger(age) ? `${Math.round(age / 1000)} s` : 'okänt'} gammalt; journalen godtar högst ${EVIDENCE_MAX_AGE_MS / 1000} s.`);
  // Summan under providertaket.
  let maxTargetMicroUsd = null;
  if (providerSpent !== null) {
    const sum = providerSpent + otherReserved + window;
    maxTargetMicroUsd = Math.min(MOVING_BUDGET_MAX_MICRO_USD, global - providerSpent - otherReserved + used);
    const room = `Högsta tak som ryms nu: ${usd(maxTargetMicroUsd)} USD.`;
    if (global > MOVING_PROVIDER_BUDGET_MAX_MICRO_USD) check('summa', 'NEJ', `--global ${usd(global)} USD är över kodens providertak ${usd(MOVING_PROVIDER_BUDGET_MAX_MICRO_USD)} USD (MOVING_PROVIDER_BUDGET_MAX_MICRO_USD).`);
    else check('summa', sum <= global ? 'OK' : 'NEJ', `Leverantören ${usd(providerSpent)} + behållet ${usd(otherReserved)} + fönstret ${usd(window)} = ${usd(sum)} USD ${sum <= global ? '≤' : '>'} providertaket ${usd(global)} USD. ${room}`);
  }
  // Underlaget och tillägget.
  const evidence = {
    kind: 'tal-budget-evidence', schemaVersion: 1, environmentId, workspaceId: base.workspaceId, budgetId, observedAtMs: facts.nowMs,
    journal: { ceilingMicroUsd: ceiling, ceilingSource: budget?.ceilingSource ?? null, usedMicroUsd: used, reservationCount: count, amendments: budget?.amendments.length ?? 0,
      openSessions: totals.openSessions, gpuReservedMicroUsd: totals.gpuMicroUsd, fullfileReservedMicroUsd: totals.fullfileMicroUsd, otherBudgets: others },
    provider: { spend: provider.spend ?? { error: provider.spendError }, profileEndpoint: provider.profileEndpoint, profileSource: provider.profileSource ?? null,
      health: provider.health.map(item => ({ endpointId: item.endpointId, sources: item.sources, ...(item.error ? { error: item.error } : { raw: item.summary.raw }) })) },
    globalLimit: { microUsd: global, source: globalLimitMicroUsd === null ? 'MOVING_PROVIDER_BUDGET_MAX_MICRO_USD' : '--global' },
  };
  const evidenceSha256 = createHash('sha256').update(canonicalJson(evidence)).digest('hex');
  const amendment = budget && ceiling !== null && providerSpent !== null ? {
    amendmentId, budgetId, actor, authorizationId: authorizationId ?? DRY_RUN_DECISION, evidenceSha256, observedAtMs: facts.nowMs,
    expectedLimitMicroUsd: ceiling, expectedReservedMicroUsd: used, expectedReservationCount: count, newLimitMicroUsd: targetMicroUsd,
    globalLimitMicroUsd: global, providerSpentMicroUsd: providerSpent, otherReservedMicroUsd: otherReserved, windowReserveMicroUsd: window,
  } : null;
  if (amendment) check('giltigt', validMovingBudgetAmendment(amendment) ? 'OK' : 'NEJ', validMovingBudgetAmendment(amendment)
    ? 'Tillägget klarar journalens validering (validMovingBudgetAmendment).'
    : 'Tillägget klarar inte journalens validering (validMovingBudgetAmendment); se fälten ovan.');
  const settlement = facts.settlement;
  if (settlement) check('avräkning', 'INFO', settlement.pending
    ? `${settlement.pending} släppta försök är inte avräknade (${usd(settlement.beforeMicroUsd)} → cirka ${usd(settlement.afterMicroUsd)} USD). Tillägget räknar med dem och efteråt sänks de aldrig; kör node tools/moving-budget-settle.mjs först om de ska avräknas.`
    : 'Alla släppta försök i budgeten är avräknade.');
  if (!authorizationId) check('beslut', 'INFO', `Beslutsreferensen anges med --beslut vid --apply; torrkörningen visar platshållaren ${DRY_RUN_DECISION}.`);

  const fields = amendment ? [
    ['amendmentId', amendmentId, 'ny uuid för den här körningen'],
    ['budgetId', budgetId, `movingTrialBudget('${dealerId}')`],
    ['actor', actor, '--actor (förval Jakob)'],
    ['authorizationId', amendment.authorizationId, authorizationId ? '--beslut' : 'platshållare; --apply kräver --beslut'],
    ['evidenceSha256', evidenceSha256, 'sha256 av underlagets kanoniska JSON (nedan)'],
    ['observedAtMs', facts.nowMs, `databasens klocka när journalen lästes (${utc(facts.nowMs)} UTC)`],
    ['expectedLimitMicroUsd', ceiling, budget.ceilingSource === 'amendment' ? `journalens tak: tillägget ${budget.amendments[0].amendmentId}` : 'journalens tak: bindningarnas tak (inget tillägg ännu)', true],
    ['expectedReservedMicroUsd', used, `summan av budgetens ${count} bindningar (moving_speech_bindings)`, true],
    ['expectedReservationCount', count, 'antal bindningar'],
    ['newLimitMicroUsd', targetMicroUsd, '--to', true],
    ['windowReserveMicroUsd', window, 'newLimit − expectedReserved', true],
    ['providerSpentMicroUsd', providerSpent, `${provider.spend.source} ${provider.spend.sinceUtc} → ${provider.spend.untilUtc}, ${provider.spend.records} dygnsrader, alla endpoints på kontot`, true],
    ['otherReservedMicroUsd', otherReserved, `journalens reservationer i miljön ${usd(retained)} (GPU-dygn ${usd(totals.gpuMicroUsd)}, helfil ${usd(totals.fullfileMicroUsd)}) + övriga budgetars outnyttjade tak ${usd(othersUnused)}${others.length ? ` (${others.map(item => `${item.budgetId} ${usd(item.unusedMicroUsd)}`).join(', ')})` : ''}`, true],
    ['globalLimitMicroUsd', global, globalLimitMicroUsd === null ? 'kodens providertak MOVING_PROVIDER_BUDGET_MAX_MICRO_USD' : '--global', true],
  ].map(([field, value, source, money]) => ({ field, value, source, money: money === true })) : [];
  const status = checks.some(item => item.status === 'OLÄST') ? 'error' : checks.some(item => item.status === 'NEJ') ? 'blocked' : 'ready';
  return { ...base, status, exitCode: { ready: 0, blocked: 1, error: 2 }[status], ceilingMicroUsd: ceiling, maxTargetMicroUsd, fields, checks, amendment, evidence, evidenceSha256, workerState };
}

// ---- Utskrift -------------------------------------------------------------------------------------------------------
export function formatList(facts) {
  const lines = [`Talbudget per dealer (databasens tid ${utc(facts.nowMs)} UTC). Bara läsning.`,
    'Taket är det högsta tillägget, annars startbeloppet. Ett försök nekas (generated_speech_total_budget_exhausted) när använt plus reservationen går över taket.', ''];
  lines.push(`${pad('Miljö', 13)}${pad('Budget', 27)}${padLeft('Försök', 7)}${padLeft('Öppna', 6)}${padLeft('Använt', 9)}${padLeft('Tak', 9)}${padLeft('Kvar', 9)}  ${pad('Senast (UTC)', 18)}Tillägg`);
  for (const budget of facts.budgets) {
    const latest = budget.amendments[0];
    const amendments = latest ? `${budget.amendments.length}, senast ${usd(latest.previousMicroUsd)} → ${usd(latest.limitMicroUsd)} ${utc(latest.createdAtMs).slice(0, 16)}` : 'inga';
    lines.push(`${pad(budget.environmentId, 13)}${pad(budget.budgetId, 27)}${padLeft(budget.count, 7)}${padLeft(budget.open, 6)}${padLeft(usd(budget.used), 9)}${padLeft(usd(budget.ceiling), 9)}`
      + `${padLeft(usd(budget.ceiling - budget.used), 9)}  ${pad(utc(budget.lastAtMs).slice(0, 16), 18)}${amendments}${budget.journalValid ? '' : '  (journalen nekar budgeten)'}`);
  }
  if (!facts.budgets.length) lines.push('Inga dealerbudgetar i journalen.');
  if (!facts.amendmentsReady) lines.push('', 'Tilläggstabellen moving_speech_budget_amendments saknas (migrering 014).');
  lines.push('', 'Belopp i USD. Höj ett tak med --raise <dealer> --to <usd> (torrkörning).');
  return lines.join('\n');
}

export function applyCommand(plan, { actor = 'Jakob', authorizationId = null, globalLimitMicroUsd = null } = {}) {
  return ['node tools/tal-budget.mjs --raise', plan.dealerId, '--to', usdArgument(plan.targetMicroUsd), '--apply --environment', plan.environmentId,
    '--beslut', authorizationId ?? '<beslut>', ...(actor !== 'Jakob' ? ['--actor', actor] : []),
    ...(globalLimitMicroUsd !== null ? ['--global', usdArgument(globalLimitMicroUsd)] : [])].join(' ');
}

export function formatRaise(plan, { apply = false, command = null } = {}) {
  const lines = [`Talbudget: ${plan.budgetId} till ${usd(plan.targetMicroUsd)} USD (${apply ? 'skriver' : 'torrkörning, inget skrivs'})`,
    `Miljö ${plan.environmentId}${plan.workspaceId ? `, arbetsyta ${plan.workspaceId}` : ''}; databasens tid ${utc(plan.observedAtMs)} UTC`];
  if (plan.status === 'alreadyApplied') {
    lines.push('', `Redan verkställt (alreadyApplied): tillägget ${plan.applied.amendmentId} (${utc(plan.applied.createdAtMs)} UTC, ${plan.applied.actor ?? '?'}, ${plan.applied.authorizationId ?? '?'})`
      + ` höjde taket ${usd(plan.applied.previousMicroUsd)} → ${usd(plan.applied.limitMicroUsd)} USD, och taket är ${usd(plan.ceilingMicroUsd)} USD. Inget skrivs.`);
    return lines.join('\n');
  }
  if (plan.fields.length) {
    lines.push('', 'Tillägget fält för fält: värde och underlag');
    for (const item of plan.fields) lines.push(`  ${pad(item.field, 26)}${pad(item.money ? `${item.value} (${usd(item.value)} USD)` : item.value, 37)} ${item.source}`);
  }
  lines.push('', 'Förhandsvillkor');
  for (const item of plan.checks) lines.push(`  ${pad(item.status, 6)}${pad(item.check, 11)}${item.text}`);
  if (plan.amendment) lines.push('', 'Tillägget som skrivs (JSON):', JSON.stringify(plan.amendment, null, 2));
  lines.push('', `Underlaget (JSON, sha256 ${plan.evidenceSha256}):`, JSON.stringify(plan.evidence, null, 2), '');
  if (plan.status === 'ready') lines.push(apply ? 'Resultat: inga hinder. Skriver tillägget.' : `Resultat: inga hinder. Verkställ (skriver i ${plan.environmentId}):\n  ${command ?? applyCommand(plan)}`);
  else if (plan.status === 'blocked') lines.push(`Resultat: ${plan.checks.filter(item => item.status === 'NEJ').length} villkor hindrar (NEJ). Inget skrivs.`);
  else lines.push('Resultat: underlaget kunde inte läsas helt (OLÄST). Inget skrivs.');
  return lines.join('\n');
}

// ---- Verkställandet ---------------------------------------------------------------------------------------------------
/** One call to the journal, then a read-back of the ceiling. Exit 0 only when our amendment is in the table and the
 * ceiling is the target; 1 when the journal refused (a condition); 2 otherwise. */
export async function applyAmendment({ client, journalFactory = createSpeechJournal, plan }) {
  const journal = await journalFactory({ pool: { query: (text, values) => client.query(text, values) }, environmentId: plan.environmentId });
  let result = null, code = null;
  try {
    result = await journal.authorizeMovingBudgetAmendment({ scope: { environment: plan.environmentId, workspaceId: plan.workspaceId },
      amendment: plan.amendment, workerState: plan.workerState, confirmation: CONFIRMATION });
  } catch (error) { code = typeof error?.code === 'string' && /^[a-z0-9_]{1,100}$/.test(error.code) ? error.code : 'okänt_fel'; }
  // The journal may already have written: a read-back that fails is reported as unverified, never as "nothing written".
  let after = null, readBackError = null;
  try { after = (await readJournal(client, { environmentId: plan.environmentId })).budgets.find(item => item.budgetId === plan.budgetId) ?? null; }
  catch (error) { readBackError = reason(error); }
  const written = readBackError ? null : after?.amendments.some(item => item.amendmentId === plan.amendment.amendmentId) === true;
  const exitCode = written && after.ceiling === plan.targetMicroUsd ? 0 : code && Object.hasOwn(REFUSALS, code) ? 1 : 2;
  const readBack = after && { ceilingMicroUsd: after.ceiling, ceilingSource: after.ceilingSource, usedMicroUsd: after.used, count: after.count };
  const text = [code
    ? `Journalen svarade ${code}${REFUSALS[code] ? `: ${REFUSALS[code]}` : ''}.${written ? ' Tillägget finns ändå i tabellen.' : ''}`
    : `Skrivet: tillägget ${result.amendmentId}, taket ${usd(result.totalBudgetMicroUsd)} USD${result.alreadyApplied ? ' (alreadyApplied)' : ''}.`,
  readBackError ? `Tillbakaläsningen misslyckades (${readBackError}): tillägget kan vara skrivet. Kör node tools/tal-budget.mjs --environment ${plan.environmentId} och se taket innan något körs igen.`
    : readBack ? `Tillbakaläst: taket ${usd(readBack.ceilingMicroUsd)} USD (${readBack.ceilingSource === 'amendment' ? 'tillägg' : 'bindningarnas tak'}), använt ${usd(readBack.usedMicroUsd)} USD i ${readBack.count} försök.`
      : 'Tillbakaläst: budgeten hittades inte.'].join('\n');
  return { result, code, written, readBack, readBackError, exitCode, text };
}

// ---- Körning --------------------------------------------------------------------------------------------------------
const strictPolicy = () => { try { return movingSpeechCostPolicy(process.env, { strict: true }); } catch { return null; } };

export async function runTalBudget(argv, { values: given, fetchImpl = fetch, connect, journalFactory = createSpeechJournal,
  out = line => process.stdout.write(`${line}\n`), root = toolRoot, newId = randomUUID, registry, environments, policy = strictPolicy() } = {}) {
  const options = parseArgs(argv);
  const emit = (result, text) => { out(options.json ? JSON.stringify(result, null, 2) : text); return result; };
  const loaded = given ? { values: given, error: null } : loadValues({ envFile: options.envFile, roots: checkoutRoots(root) });
  if (loaded.error) return emit({ schemaVersion: 1, exitCode: 2, error: loaded.error }, `tal-budget: ${loaded.error}.`);
  const env = loaded.values;
  if (!connect && !env.SCOUTGAMING_MAIN_APP_URL) return emit({ schemaVersion: 1, exitCode: 2, error: 'SCOUTGAMING_MAIN_APP_URL saknas' }, 'tal-budget: SCOUTGAMING_MAIN_APP_URL saknas i miljön och i .env.local.');
  const places = environments ?? JSON.parse(readFileSync(resolve(root, 'tools/environments.json'), 'utf8'));
  const mainScope = places.environments.find(item => item.id === 'main')?.scope ?? null;
  const mainEnvironmentId = mainScope?.environmentId ?? null;
  let client = null;
  try {
    client = await (connect ?? defaultConnect(env.SCOUTGAMING_MAIN_APP_URL, checkoutRoots(root), { applicationName: 'tal-budget' }))();
    if (!options.raise) {
      const facts = await readJournal(client, { environmentId: options.environment });
      return emit({ schemaVersion: 1, mode: 'list', exitCode: 0, nowMs: facts.nowMs, amendmentsReady: facts.amendmentsReady, budgets: facts.budgets }, formatList(facts));
    }
    const environmentId = options.environment ?? mainEnvironmentId;
    if (!environmentId) return emit({ schemaVersion: 1, exitCode: 2, error: 'miljön saknas' }, 'tal-budget: ange --environment <id> (tools/environments.json saknar main).');
    const { budgetId } = movingTrialBudget(options.raise);
    // The GPU place (dealers[].movingEndpoint) is the production project's, like the drift profiles on croupier-v3.
    const facts = await readJournal(client, { environmentId, budgetId, projectScope: environmentId === mainEnvironmentId ? mainScope : null });
    const services = registry ?? JSON.parse(readFileSync(resolve(root, 'tools/render-services.json'), 'utf8'));
    const engineServiceId = Object.values(services.services ?? {}).find(item => item.role === 'engine' && item.production)?.id ?? null;
    const provider = await readProvider({ fetchImpl, keys: { render: env.RENDER_API_KEY, runpod: env.RUNPOD_API_KEY_JAKOB_PRIVAT }, dealerId: options.raise,
      environmentId, mainEnvironmentId, engineServiceId, project: facts.project ?? null, projectError: facts.projectError ?? null,
      journalEndpoint: facts.journalEndpoint, nowMs: facts.nowMs });
    facts.settlement = settlementSummary(facts.settlementRows, policy);
    const checkedAtMs = await readClock(client);
    const plan = planRaise({ facts, provider, dealerId: options.raise, targetMicroUsd: options.to, globalLimitMicroUsd: options.global,
      actor: options.actor, authorizationId: options.authorization, amendmentId: newId(), checkedAtMs });
    const command = applyCommand(plan, { actor: options.actor, authorizationId: options.authorization, globalLimitMicroUsd: options.global });
    const text = formatRaise(plan, { apply: options.apply, command });
    if (!options.apply || plan.status !== 'ready') return emit({ schemaVersion: 1, mode: 'raise', apply: options.apply, ...plan }, text);
    const outcome = await applyAmendment({ client, journalFactory, plan });
    return emit({ schemaVersion: 1, mode: 'raise', apply: true, ...plan, status: outcome.exitCode === 0 ? 'applied' : outcome.readBackError && !outcome.code ? 'unverified' : 'refused', exitCode: outcome.exitCode,
      journal: { result: outcome.result, code: outcome.code, written: outcome.written }, readBack: outcome.readBack }, `${text}\n${outcome.text}`);
  } catch (error) {
    if (error?.usage) throw error;
    const code = error instanceof ReadError ? error.message : typeof error?.code === 'string' && /^[A-Za-z0-9_]{1,80}$/.test(error.code) ? error.code : 'okänt fel';
    return emit({ schemaVersion: 1, exitCode: 2, error: code }, `tal-budget avbröts: ${code}. Inget skrevs utöver det som står ovan.`);
  } finally {
    try { await client?.end?.(); } catch { /* stängd */ }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runTalBudget(process.argv.slice(2)).then(result => { process.exitCode = result.exitCode; }, error => {
    // Felet bär aldrig nycklar eller adresser: de finns bara i anropens huvuden och anslutningen.
    process.stderr.write(`${error?.usage ? error.message : 'tal-budget avbröts.'}\n`);
    process.exitCode = 2;
  });
}
