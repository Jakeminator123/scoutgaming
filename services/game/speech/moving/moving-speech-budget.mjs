import { MOVING_SPEECH_LIMITS } from './moving-speech-limits.mjs';

// Technical capacity, not a new authorization. For an existing budget ID the
// journal uses the lower durable limit until an explicit, funded amendment.
// Migrations 015/017 change only schema capacity; they grant no budget or refund.
// Raised 45 → 150 USD on 21 October 2026 at Jakob's instruction (budget must
// not be what stops a demo evening); migration 019 widens the schema checks.
export const MOVING_BUDGET_MAX_MICRO_USD = 150000000;
// Provider-wide coverage includes retained windows; durable grants remain capped above.
// This technical capacity never authorizes an amendment or releases reservations.
// Raised 50 → 75 USD on 19 October 2026 at Jakob's instruction so that the
// retained earlier windows (47 USD) leave room for further diagnosed trials.
// Raised again 75 → 250 USD on 21 October 2026 so the 150 USD grant plus the
// retained earlier windows fit under provider-wide coverage.
export const MOVING_PROVIDER_BUDGET_MAX_MICRO_USD = 250000000;
// The trial mandate that began on 17 October 2026. Each dealer has its own
// cumulative budget `<dealerId>-test-20261017` in this series, so the first
// dealer's durable ID and amendments (`dragan-test-20261017`) are unchanged.
// A new dealer's ID starts at the initial grant; the UTC daily ceiling is the
// environment's GPU day and stays shared by every dealer.
export const MOVING_TRIAL_BUDGET_SERIES = 'test-20261017';
// One cold attempt: cold start (~60-180 s GPU), bank transfer, inference, voice
// and drain. Also the ceiling of every other per-attempt amount below.
export const MOVING_COLD_RESERVE_MICRO_USD = 1200000;
// Cost estimate and warm reservation (PR F, 9 November 2026). Defaults: RunPod
// serverless 4090 at most 0.00076 USD/s; the minimum charge (~66 s at that rate)
// covers the billed idle tail (providerIdleMs) and an attempt that never ran.
export const MOVING_SPEECH_COST_DEFAULTS = Object.freeze({ gpuRateUsdPerSecond: 0.00076, minChargeUsd: 0.05, warmReserveUsd: 0.25 });
const decimal = /^(?:0|[1-9]\d{0,2})(?:\.\d{1,9})?$/;
// The three server settings: [env name, default USD, lowest, highest].
const COST_SETTINGS = Object.freeze({
  rate: ['CROUPIER_MOVING_SPEECH_GPU_RATE_USD_PER_SECOND', MOVING_SPEECH_COST_DEFAULTS.gpuRateUsdPerSecond, 0.000001, 0.01],
  minimum: ['CROUPIER_MOVING_SPEECH_MIN_CHARGE_USD', MOVING_SPEECH_COST_DEFAULTS.minChargeUsd, 0.000001, MOVING_COLD_RESERVE_MICRO_USD / 1e6],
  warm: ['CROUPIER_MOVING_SPEECH_WARM_RESERVE_USD', MOVING_SPEECH_COST_DEFAULTS.warmReserveUsd, 0.000001, MOVING_COLD_RESERVE_MICRO_USD / 1e6],
});
// undefined = unset (default applies), NaN = malformed or out of range.
function usdSetting(raw, minimum, maximum) {
  if (raw === undefined || raw === '') return undefined;
  const value = typeof raw === 'string' && decimal.test(raw.trim()) ? Number(raw.trim()) : NaN;
  return value >= minimum && value <= maximum ? value : NaN;
}
export const MOVING_SPEECH_COST_ENV = Object.freeze(Object.values(COST_SETTINGS).map(([name]) => name));
/** The names of the set but malformed cost settings (deploy validation,
 * ops/cloud/config.mjs). Never the values. */
export function movingSpeechCostSettingErrors(env = process.env) {
  return Object.values(COST_SETTINGS).filter(([name, , minimum, maximum]) => Number.isNaN(usdSetting(env[name], minimum, maximum))).map(([name]) => name);
}
/** Server configuration only, never a request value. The deploy check
 * (ops/cloud/config.mjs) refuses a malformed value; should one still reach the
 * engine, that setting falls back to its default so the engine starts (the
 * settlement cap and the cold reservation stay unchanged). `strict` throws
 * instead (the settlement tool, which must not apply a guessed price). */
export function movingSpeechCostPolicy(env = process.env, { strict = false } = {}) {
  const pick = ([name, fallback, minimum, maximum]) => {
    const value = usdSetting(env[name], minimum, maximum);
    if (Number.isNaN(value) && strict) throw Error('invalid_moving_speech_cost_policy');
    return value === undefined || Number.isNaN(value) ? fallback : value;
  };
  const rate = pick(COST_SETTINGS.rate), minimum = pick(COST_SETTINGS.minimum), warm = pick(COST_SETTINGS.warm);
  return verifyMovingCostPolicy({ gpuRateMicroUsdPerSecond: Math.round(rate * 1e9) / 1e3,
    minChargeMicroUsd: Math.round(minimum * 1e6), warmReserveMicroUsd: Math.max(Math.round(warm * 1e6), Math.round(minimum * 1e6)) });
}
export function verifyMovingCostPolicy(policy) {
  const { gpuRateMicroUsdPerSecond: rate, minChargeMicroUsd: minimum, warmReserveMicroUsd: warm } = policy ?? {};
  if (!Number.isFinite(rate) || rate <= 0 || rate > 10000 || !Number.isSafeInteger(minimum) || minimum < 1 || minimum > MOVING_COLD_RESERVE_MICRO_USD
    || (warm !== undefined && (!Number.isSafeInteger(warm) || warm < minimum || warm > MOVING_COLD_RESERVE_MICRO_USD))) throw Error('invalid_moving_speech_cost_policy');
  return Object.freeze({ gpuRateMicroUsdPerSecond: rate, minChargeMicroUsd: minimum, ...(warm === undefined ? {} : { warmReserveMicroUsd: warm }) });
}
// The longest a job can bill: RunPod drops it jobTtlMs after acceptance, and the
// flex worker idles at most providerIdleMs after it (both inside the window).
export const MOVING_BILLABLE_MAX_MS = MOVING_SPEECH_LIMITS.jobTtlMs + MOVING_SPEECH_LIMITS.providerIdleMs;
// The request error the two never-sent releases write (releaseUnsubmittedMovingSession:
// still 'reserved'; releaseUnsentMovingSession: marked, but its own live process never
// started the POST): the one durable proof that an attempt without a job ID sent nothing.
export const MOVING_NOT_SUBMITTED_ERROR = 'generated_speech_moving_not_submitted';
/** Cost estimate of one released moving attempt from durable journal facts.
 * no_job: provably never submitted (hasJob false and notSubmitted true: released
 * before the only POST, see MOVING_NOT_SUBMITTED_ERROR) -> minimum charge. An attempt
 * left submission_started/submission_uncertain without a job ID (lost POST
 * reply, later expired_missing_status) may still have run at RunPod, so it counts
 * as a job.
 * execution_time: the provider's executionTime (ms) plus its delayTime (queue and
 * cold start, ms) when the caller has them.
 * journal_bound: otherwise the journal's own created -> released span (the whole
 * MOVING_BILLABLE_MAX_MS when the span is missing), capped at
 * MOVING_BILLABLE_MAX_MS; an upper bound, so the estimate is never too low. */
export function movingSessionCostEstimate({ hasJob, notSubmitted, executionMs, delayMs, createdAtMs, releasedAtMs } = {}, policy) {
  const { gpuRateMicroUsdPerSecond: rate, minChargeMicroUsd: minimum } = verifyMovingCostPolicy(policy);
  const ms = value => Number.isSafeInteger(value) && value >= 0;
  let basis, billableMs;
  if (hasJob !== true && notSubmitted === true) { basis = 'no_job'; billableMs = 0; }
  else if (ms(executionMs)) { basis = 'execution_time'; billableMs = Math.min(executionMs + (ms(delayMs) ? delayMs : 0), MOVING_BILLABLE_MAX_MS); }
  else {
    basis = 'journal_bound';
    const span = ms(createdAtMs) && ms(releasedAtMs) && releasedAtMs >= createdAtMs ? releasedAtMs - createdAtMs : MOVING_BILLABLE_MAX_MS;
    billableMs = Math.min(span, MOVING_BILLABLE_MAX_MS);
  }
  return Object.freeze({ estimateMicroUsd: minimum + Math.ceil(billableMs * rate / 1000), basis, billableMs });
}
/** The settled amount of one reservation row: the estimate, but never above the
 * larger of the row and the cold reservation. A cold row is lowered to the
 * estimate; a warm row whose attempt cost more (the worker left and the job
 * cold-started) is raised to the estimate, at most to the cold 1.20 USD. */
export function movingSettledMicroUsd(reservedMicroUsd, estimateMicroUsd) {
  return Math.min(estimateMicroUsd, Math.max(reservedMicroUsd, MOVING_COLD_RESERVE_MICRO_USD));
}
export function movingTrialBudget(dealerId, env = process.env) {
  if (typeof dealerId !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(dealerId)) throw Error('invalid_moving_budget_dealer');
  const { warmReserveMicroUsd, ...costPolicy } = movingSpeechCostPolicy(env);
  return Object.freeze({
    budgetId: `${dealerId}-${MOVING_TRIAL_BUDGET_SERIES}`, totalBudgetMicroUsd: MOVING_BUDGET_MAX_MICRO_USD,
    initialBudgetMicroUsd: 13200000,
    // Daily ceiling 20 → 40 USD on 19 October 2026 (Jakob: run the trial evening
    // at test cost). Sixteen 1.20 USD reservations had filled the UTC day.
    // Daily ceiling 40 → 60 USD on 21 October 2026 (migration 019).
    // Daily ceiling 60 → 80 USD on 7 November 2026 (Jakob; migration 027).
    reserveMicroUsd: MOVING_COLD_RESERVE_MICRO_USD, currentDailyBudgetMicroUsd: 80000000,
    // An admission whose capacity proof shows the owned worker running reserves
    // this instead; every released attempt is settled to its costPolicy estimate.
    warmReserveMicroUsd, costPolicy,
  });
}
const id = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hash = /^[a-f0-9]{64}$/;
const money = (value, minimum = 0, maximum = MOVING_BUDGET_MAX_MICRO_USD) => Number.isSafeInteger(value) && value >= minimum && value <= maximum;
export function validMovingBudgetAmendment(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const fields = ['amendmentId','budgetId','actor','authorizationId','evidenceSha256','observedAtMs',
    'expectedLimitMicroUsd','expectedReservedMicroUsd','expectedReservationCount','newLimitMicroUsd',
    'globalLimitMicroUsd','providerSpentMicroUsd','otherReservedMicroUsd','windowReserveMicroUsd'];
  if (Object.keys(value).length !== fields.length || fields.some(key => !Object.hasOwn(value,key))) return false;
  if (!uuid.test(value.amendmentId) || !id.test(value.budgetId) || !id.test(value.actor)
    || !id.test(value.authorizationId) || !hash.test(value.evidenceSha256)
    || !Number.isSafeInteger(value.observedAtMs) || value.observedAtMs < 0
    || !Number.isSafeInteger(value.expectedReservationCount) || value.expectedReservationCount < 1) return false;
  if (!['expectedLimitMicroUsd','newLimitMicroUsd','windowReserveMicroUsd'].every(key => money(value[key],1))
    || !money(value.expectedReservedMicroUsd)
    || !money(value.globalLimitMicroUsd,1,MOVING_PROVIDER_BUDGET_MAX_MICRO_USD)
    || !['providerSpentMicroUsd','otherReservedMicroUsd'].every(key => money(value[key],0,MOVING_PROVIDER_BUDGET_MAX_MICRO_USD))) return false;
  return value.expectedReservedMicroUsd <= value.expectedLimitMicroUsd
    && value.newLimitMicroUsd > value.expectedLimitMicroUsd && value.newLimitMicroUsd <= value.globalLimitMicroUsd
    && value.newLimitMicroUsd-value.expectedReservedMicroUsd <= value.windowReserveMicroUsd
    && value.providerSpentMicroUsd+value.otherReservedMicroUsd+value.windowReserveMicroUsd <= value.globalLimitMicroUsd;
}
export function freshMovingBudgetAmendment(value, now) {
  return validMovingBudgetAmendment(value) && Number.isSafeInteger(now)
    && value.observedAtMs <= now && now-value.observedAtMs <= 300000;
}
