import { MOVING_SPEECH_LIMITS } from './moving-speech-limits.mjs';
import { verifyMovingWorkerRelease, movingWorkerVersionMatches } from './moving-speech-transport.mjs';
import { MOVING_DRIFT_OBSERVATION_MAX_AGE_MS } from '../../../../packages/presentation/contracts/moving-drift/moving-drift.mjs';
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const fail = code => {throw Object.assign(Error(code),{code});};
const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Management (control-plane) API. `v2` is https://api.runpod.io/v2; `v1`
 * (https://rest.runpod.io/v1, retired by RunPod on 15 November 2026) is kept
 * only as a fallback behind CROUPIER_MOVING_SPEECH_RUNPOD_API=v1. Serverless
 * /run, /status, /cancel and /health on api.runpod.ai/v2 are the same for both. */
export const MOVING_RUNPOD_CONTROL_APIS = Object.freeze(['v2','v1']);
/** RunPod counts management requests per user (API key), shared by every
 * process using that key. Read on 7 November 2026: v1 "minute";q=90,
 * "hour";q=1800 (30 a minute sustained); v2 "minute";q=180, "hour";q=7200
 * (120 a minute sustained). This hard ceiling covers every endpoint of one
 * process together; a read beyond it fails without a request. v2 uses half
 * its minute quota and three quarters of its sustained hour quota (48 of the 90
 * reserved for the schedule leave 42 a minute, about 14 spoken replies, for
 * admission, submit and send); v1 stays at 20. */
export const MOVING_RUNPOD_CONTROL_BUDGET_PER_MINUTE = Object.freeze({v2:90,v1:20});
/** The ceiling is split in two shares that never borrow from each other.
 * Scheduled drift observations (with their one re-read and quick retries) may
 * use this many a minute (8 v2 profiles every 10 s = 48; one v1 profile = 12);
 * when it is used up they are refused and the observation fails. Every other
 * read (admission, submit, send, on-demand observation) is a demand read and
 * may use only the rest of the ceiling (v2 42, v1 8). */
export const MOVING_RUNPOD_OBSERVATION_BUDGET_PER_MINUTE = Object.freeze({v2:48,v1:12});
/** A shared release receipt is reused at most this long. It stays 5 s inside
 * the 15 s drift/capacity freshness contract so a reused receipt is still
 * fresh when the journal re-verifies the admission proof. */
export const MOVING_RUNPOD_RECEIPT_MAX_AGE_MS = Math.min(10000, MOVING_DRIFT_OBSERVATION_MAX_AGE_MS - 5000);
/** The drift observer pairs the receipt with a live health read, so it reuses
 * only a receipt this young (a recent admission's or send's read); otherwise
 * provider worker lists and health counters would drift further apart. */
export const MOVING_RUNPOD_OBSERVER_RECEIPT_MAX_AGE_MS = 5000;
/** v2 endpoint configuration is reused while GET .../workers reports the same
 * endpoint configuration version (every configuration change is a new
 * version/release), and never longer than this. */
export const MOVING_RUNPOD_CONFIG_MAX_AGE_MS = 300000;
/** Management GETs per drift observation in steady state: v2 reads workers
 * (configuration is version-bound and cached); v1 reads endpoint + template. */
export const MOVING_RUNPOD_READS_PER_OBSERVATION = Object.freeze({v2:1,v1:2});
// Back off before a 429 once any window has this many requests left or fewer.
const RATE_LIMIT_RESERVE = 2;
const MAX_WAIT_MS = 86400000;
/** Warm worker (9 Nov 2026): workersMin is 0 (on demand) or 1 (one kept-warm
 * worker, set only by the drift executor through setWorkersMin). Anything else
 * is a configuration we do not own. workersMax stays exactly 1. */
export const MOVING_WORKERS_MIN = Object.freeze([0, 1]);

/** v1 provider worker records are pods. `desiredStatus` RUNNING is the only state
 * that occupies a billed GPU (cold start, processing or idle-timeout wait).
 * EXITED is a scaled-down slot the provider keeps listed while it caches or
 * pulls the image; it costs nothing and is replaced when outdated. TERMINATED
 * is history. Anything else, including a missing field, is uncertain and is
 * counted as active so it can only refuse admission, never widen it. */
export const MOVING_WORKER_STATES = Object.freeze({RUNNING:'active',EXITED:'scaled-down',TERMINATED:'terminated'});
export function classifyMovingWorkerRecord(record) {
  const status = record?.desiredStatus;
  if (status === undefined) return 'unknown';
  return typeof status === 'string' && Object.hasOwn(MOVING_WORKER_STATES, status.toUpperCase()) ? MOVING_WORKER_STATES[status.toUpperCase()] : 'unknown';
}
/** v2 GET /v2/serverless/{id}/workers lists more slots than health counts.
 * Read live on 7 November 2026 (endpoint with workersMax 1): at rest three
 * slots (IDLE, INITIALIZING, IDLE) while health said idle=1, running=0,
 * initializing=0 and no jobs; during a job one RUNNING slot beside an extra
 * INITIALIZING and IDLE slots while health said running=1. Health therefore
 * decides how many slots are started: every RUNNING slot, plus as many
 * INITIALIZING slots as health counts beyond the listed RUNNING ones
 * (initializing + running - RUNNING, never below 0), current-release slots
 * first. Those are `active` (counted INITIALIZING ones marked `starting`),
 * count against workersMax and must run exactly our release. Every other IDLE,
 * INITIALIZING or THROTTLED slot is a cached slot (like v1's EXITED), without
 * a ceiling. THROTTLED (read live 8 November 2026 00:25Z: a listed THROTTLED
 * slot while health said idle=1, throttled=0) is a slot waiting for a GPU, not
 * a started one; as 'unknown' it occupied and the drift controller refused
 * every admission (drift_worker_unknown). While work waits (a job queued or
 * in progress) or a kept-warm worker is configured (workersMin 1), as many
 * THROTTLED slots as health counts throttled are promoted like INITIALIZING
 * ones (`active`, `starting`): a scale-up waiting for a GPU is not free
 * capacity, or a second session could be reserved and two billed workers
 * overlap once the GPU frees (#1193 review). Without such work a counted
 * THROTTLED slot is a dormant cached slot whose host GPU is taken by someone
 * else, not a scale-up (read live 10 November 2026 01:35Z: Vera
 * `1pt07624s5iqfg`, workersMin 0, health throttled=1 without jobs for days,
 * the slot THROTTLED in v2 and an EXITED pod in v1; promoted, it refused every
 * admission with drift_worker_unknown or drift_observation_unverified). It
 * stays scaled-down; the first job turns it back into a starting worker. See
 * movingThrottledIsCached. UNHEALTHY and anything unrecognised stay uncertain
 * and occupy. */
export const MOVING_V2_WORKER_STATES = Object.freeze({RUNNING:'active',INITIALIZING:'scaled-down',IDLE:'scaled-down',THROTTLED:'scaled-down'});
export function classifyMovingV2Worker(record) {
  const status = record?.status;
  return typeof status === 'string' && Object.hasOwn(MOVING_V2_WORKER_STATES, status) ? MOVING_V2_WORKER_STATES[status] : 'unknown';
}
/** Health `throttled` counts cached slots, not a starting worker, only when no
 * job is queued or in progress and no kept-warm worker is configured
 * (10 November 2026). Unknown counters are never read as "no work". Shared by
 * the v2 receipt, the drift observer and admission capacity. */
export function movingThrottledIsCached({workersMin, inQueue, inProgress} = {}) {
  return workersMin === 0 && inQueue === 0 && inProgress === 0;
}
const occupiesGpu = state => state === 'active' || state === 'unknown';
// v1: the provider pre-provisions at most this many cached slots beyond the
// configured maximum; more scaled-down records mean we no longer understand
// the endpoint and must not treat the read as capacity evidence. v2 lists its
// cached slots freely (three IDLE with max 1 was observed), bounded only by the
// 100-row list limit.
export const MOVING_SCALED_DOWN_SLOT_ALLOWANCE = 2;

const v1Row = record => ({state:classifyMovingWorkerRecord(record), image:record?.image ?? record?.imageName, version:record?.slsVersion});
/** Pure: records already bound to the owned endpoint/template by the caller.
 * Returns receipt rows plus counts; throws on uncertain or exceeded capacity.
 * Stale image/version on a RUNNING record fails (a paid worker we do not own
 * the release of); on a scaled-down record it is reported, not fatal, because
 * the provider replaces outdated cached slots itself and bills nothing. */
export function summarizeMovingWorkerRecords(records, {expectedImage, endpointVersion, workersMax, read = v1Row,
  scaledDownAllowance = MOVING_SCALED_DOWN_SLOT_ALLOWANCE}) {
  if (!Array.isArray(records) || !Number.isSafeInteger(workersMax) || workersMax < 0
    || !(scaledDownAllowance === Infinity || Number.isSafeInteger(scaledDownAllowance) && scaledDownAllowance >= 0)) fail('moving_runpod_workers_unknown');
  const workers = records.map(record => {
    const {state,image,version,starting} = read(record);
    // A known version must match; v2 may report either version as null
    // ("unknown"), and then only the provider's own isStale=false proves it.
    const isStale = image !== expectedImage || record?.isStale === true
      || !movingWorkerVersionMatches(version, endpointVersion, record?.isStale);
    return {image,version,isStale,state,...(starting === true ? {starting:true} : {})};
  });
  const active = workers.filter(worker => occupiesGpu(worker.state)).length;
  const scaledDown = workers.filter(worker => worker.state === 'scaled-down').length;
  const terminated = workers.filter(worker => worker.state === 'terminated').length;
  if (active > workersMax) fail('moving_runpod_active_workers_exceeded');
  if (scaledDown > workersMax + scaledDownAllowance) fail('moving_runpod_workers_unknown');
  return {workers,counts:{active,scaledDown,terminated,total:workers.length}};
}

const HEALTH_WORKER_KEYS = Object.freeze(['idle','running','initializing','ready','throttled','unhealthy']);
const HEALTH_JOB_KEYS = Object.freeze(['completed','failed','inProgress','inQueue','retried']);
const counter = value => Number.isSafeInteger(value) && value >= 0;

/** Health counters are the provider's own capacity telemetry. A worker is
 * either started (`running`: cold start, job or idle-timeout wait, billed) or
 * scaled down and unbilled. `ready` is the provider's "can accept a job"
 * figure and includes cached slots that are not started, so a slot left behind
 * by an earlier session must not block the next reservation or recovery.
 * `unhealthy` is uncertain and still blocks admission. `busy` also includes
 * queued work and in-progress jobs even when worker telemetry lags; it is a
 * conservative workload count, not a billed GPU count. Raw counters are
 * returned unchanged for the journal proof. */
export function summarizeMovingWorkerHealth(health) {
  const workers = health?.workers, jobs = health?.jobs;
  if (!workers || !jobs || HEALTH_WORKER_KEYS.some(key => !counter(workers[key]))
    || HEALTH_JOB_KEYS.some(key => !counter(jobs[key]))) fail('moving_runpod_worker_state_unknown');
  return {workers:workers.running+workers.unhealthy, busy:Math.max(workers.running,jobs.inProgress)+jobs.inQueue,
    available:Math.max(0, workers.running-jobs.inProgress), unhealthy:workers.unhealthy,
    cached:{idle:workers.idle,ready:workers.ready}, scaledDown:{idle:workers.idle,initializing:workers.initializing,throttled:workers.throttled},
    raw:{workers:{...Object.fromEntries(HEALTH_WORKER_KEYS.map(key => [key, workers[key]]))},
      jobs:{...Object.fromEntries(HEALTH_JOB_KEYS.map(key => [key, jobs[key]]))}}};
}


/** RateLimit / RateLimit-Policy are IETF structured lists such as
 * `"minute";q=60;w=60, "hour";q=3000;w=3600`. Only window names and integers
 * are kept, so a logged event never carries a URL, key or provider text. */
function rateLimitList(value) {
  if (typeof value !== 'string' || value.length > 512) return [];
  const entries = [];
  for (const item of value.split(',').slice(0, 8)) {
    const [name, ...params] = item.trim().split(';');
    const window = name?.trim().replace(/^"(.*)"$/, '$1');
    if (!/^[a-z]{1,16}$/.test(window ?? '')) continue;
    const entry = {window};
    for (const param of params) {
      const [key, number] = param.trim().split('=');
      if (/^[a-z]$/.test(key ?? '') && /^\d{1,9}$/.test(number ?? '')) entry[key] = Number(number);
    }
    entries.push(entry);
  }
  return entries;
}
const header = (response, name) => {try {return response?.headers?.get?.(name) ?? null;} catch {return null;}};
export function parseRunPodRateLimitPolicy(value) {
  return rateLimitList(value).map(({window,q,w}) => ({window,quota:q ?? null,windowSeconds:w ?? null}));
}
export function parseRunPodRateLimit(value) {
  return rateLimitList(value).filter(entry => Number.isSafeInteger(entry.r) && Number.isSafeInteger(entry.t))
    .map(({window,r,t}) => ({window,remaining:r,resetSeconds:t}));
}
export function parseRunPodRetryAfterMs(value, nowMs = Date.now()) {
  if (typeof value !== 'string' || value.length > 64) return null;
  const text = value.trim();
  if (/^\d{1,6}$/.test(text)) return Math.min(MAX_WAIT_MS, Number(text) * 1000);
  const date = /[A-Za-z]/.test(text) ? Date.parse(text) : NaN;
  return Number.isFinite(date) ? Math.min(MAX_WAIT_MS, Math.max(0, date - nowMs)) : null;
}
async function boundedText(response, limit) {
  const raw = await response.text();
  if (raw.length > limit) fail('moving_runpod_response_invalid');
  return raw;
}

/** One rate-limit-aware management client per API key and process, shared by
 * every moving endpoint (RunPod's quota is per user, not per endpoint). It owns
 * the request ceiling, the 429/Retry-After block and, per endpoint, the shared
 * release receipt. It never creates, deletes or retries a paid job; its one
 * write is setWorkersMin (workersMin 0|1 only, never max, template or image).
 * A 429 or a nearly empty window never loops: every read fails without a
 * request until the provider's Retry-After (or RateLimit reset) plus jitter. */
export function createMovingRunPodControlPlane({apiKey, api = 'v2', fetchImpl = fetch, now = Date.now, random = Math.random,
  budgetPerMinute, observationBudgetPerMinute, log = event => console.warn(JSON.stringify(event))} = {}) {
  budgetPerMinute ??= MOVING_RUNPOD_CONTROL_BUDGET_PER_MINUTE[api];
  observationBudgetPerMinute ??= Math.min(budgetPerMinute, MOVING_RUNPOD_OBSERVATION_BUDGET_PER_MINUTE[api] ?? 0);
  if (typeof apiKey !== 'string' || !apiKey || /\s/.test(apiKey) || !MOVING_RUNPOD_CONTROL_APIS.includes(api)
    || typeof fetchImpl !== 'function' || typeof now !== 'function' || typeof random !== 'function' || typeof log !== 'function'
    || !Number.isSafeInteger(budgetPerMinute) || budgetPerMinute < 1 || budgetPerMinute > 180
    || !Number.isSafeInteger(observationBudgetPerMinute) || observationBudgetPerMinute < 0
    || observationBudgetPerMinute > budgetPerMinute) fail('moving_runpod_configuration');
  // The answer to the newest request defines the block: a later answer may
  // shorten it after recovery; an older, slower answer may only extend it.
  let blockedUntilMs = 0, blockSourceAtMs = -Infinity, overBudget = false;
  const sent = [], endpoints = new Map();
  const report = event => {try {log(Object.freeze(event));} catch { /* Diagnostics never change a read. */ }};
  const block = (startedAt, waitMs, event) => {
    const until = waitMs > 0 ? now() + waitMs + Math.floor(Math.max(0, Math.min(0.999, random())) * 1000) : 0;
    const extends_ = until > blockedUntilMs;
    if (startedAt >= blockSourceAtMs) {blockedUntilMs = until; blockSourceAtMs = startedAt;}
    else if (extends_) blockedUntilMs = until;
    if (extends_ && event) report({...event, retryAfterMs:waitMs});
  };
  const budgetRefusal = (resource, limit, oldest, startedAt, demand) => {
    // Our own ceiling: refuse this read only (the window frees as reads age);
    // report once per exhausted stretch, without blocking provider signals.
    if (!overBudget) report({event:'moving_runpod_rate_budget',resource,demand,budgetPerMinute:limit,
      retryAfterMs:Math.max(0, oldest + 60000 - startedAt)});
    overBudget = true;
    throw Object.assign(Error('moving_runpod_unavailable'), {code:'moving_runpod_unavailable', rateBudget:true});
  };
  // priority 'write' (setWorkersMin and its configuration read, a few an hour)
  // skips our own ceiling so a shutdown is never refused by it; it still counts
  // in the window and still honours a provider 429/RateLimit block.
  async function get(url, {signal, resource, priority = 'demand', method = 'GET', body}) {
    const startedAt = now();
    // Blocked by a 429/RateLimit answer: no request, and no evidence was read.
    if (startedAt < blockedUntilMs) throw Object.assign(Error('moving_runpod_unavailable'), {code:'moving_runpod_unavailable', rateLimited:true});
    while (sent.length && startedAt - sent[0].at >= 60000) sent.shift();
    const demand = priority !== 'scheduled', demandSent = sent.filter(entry => entry.demand);
    if (priority !== 'write') {
      if (sent.length >= budgetPerMinute) budgetRefusal(resource, budgetPerMinute, sent[0].at, startedAt, demand);
      if (demand && demandSent.length >= budgetPerMinute - observationBudgetPerMinute) {
        budgetRefusal(resource, budgetPerMinute - observationBudgetPerMinute, demandSent[0]?.at ?? startedAt, startedAt, demand);
      }
      const scheduledSent = sent.filter(entry => !entry.demand);
      if (!demand && scheduledSent.length >= observationBudgetPerMinute) {
        budgetRefusal(resource, observationBudgetPerMinute, scheduledSent[0]?.at ?? startedAt, startedAt, demand);
      }
      overBudget = false;
    }
    sent.push({at:startedAt, demand});
    const timeout = AbortSignal.timeout(15000);
    const response = await fetchImpl(url, {method,redirect:'error',
      headers:{authorization:`Bearer ${apiKey}`,...(body ? {'content-type':'application/json'} : {})},
      ...(body ? {body:JSON.stringify(body)} : {}),
      signal:signal ? AbortSignal.any([signal, timeout]) : timeout});
    const policy = parseRunPodRateLimitPolicy(header(response, 'ratelimit-policy'));
    const remaining = parseRunPodRateLimit(header(response, 'ratelimit'));
    if (response.status === 429) {
      let window = null;
      try {window = /exceeded for the ([a-z]{1,16}) window/.exec(await boundedText(response, 4096))?.[1] ?? null;} catch { /* no detail */ }
      const reset = remaining.filter(entry => entry.remaining === 0).map(entry => entry.resetSeconds * 1000);
      const waitMs = parseRunPodRetryAfterMs(header(response, 'retry-after'), now())
        ?? (reset.length ? Math.min(MAX_WAIT_MS, Math.max(...reset)) : 60000);
      block(startedAt, Math.max(1, waitMs), {event:'moving_runpod_rate_limited',status:429,resource,window,policy,remaining});
      throw Object.assign(Error('moving_runpod_unavailable'), {code:'moving_runpod_unavailable', rateLimited:true});
    }
    // Slow down before the provider refuses: the minute window when nearly
    // empty, an hour/day window only when exhausted, each until its reset. An
    // answer without such a window lifts an earlier block (recovery).
    const low = remaining.filter(entry => entry.window === 'minute' ? entry.remaining <= RATE_LIMIT_RESERVE : entry.remaining === 0);
    const longest = low.reduce((a, b) => !a || b.resetSeconds > a.resetSeconds ? b : a, null);
    block(startedAt, longest ? Math.min(MAX_WAIT_MS, longest.resetSeconds * 1000) : 0,
      longest && {event:'moving_runpod_rate_backoff',status:response.status,resource,window:longest.window,policy,remaining});
    if (!response.ok) {await response.body?.cancel(); fail('moving_runpod_unavailable');}
    // A write's answer is never evidence: the next read is.
    if (method !== 'GET') {await response.body?.cancel(); return null;}
    const raw = await boundedText(response, 1024 * 1024);
    try {return JSON.parse(raw);} catch {fail('moving_runpod_response_invalid');}
  }

  /** Serverless health (api.runpod.ai, its own per-endpoint quota): the started
   * counters that decide which listed v2 slots are started workers. The read
   * runs beside the workers list (10 Nov 2026, latency); only its reading of
   * throttled slots needs the endpoint's workersMin, applied by startedCounters. */
  async function readStartedHealth(endpointId, signal) {
    const timeout = AbortSignal.timeout(15000);
    const response = await fetchImpl(`https://api.runpod.ai/v2/${endpointId}/health`, {method:'GET',redirect:'error',
      headers:{authorization:`Bearer ${apiKey}`},signal:signal ? AbortSignal.any([signal, timeout]) : timeout});
    if (!response.ok) {await response.body?.cancel(); fail('moving_runpod_unavailable');}
    let value;
    try {value = JSON.parse(await boundedText(response, 65536));} catch {fail('moving_runpod_worker_state_unknown');}
    const running = value?.workers?.running, initializing = value?.workers?.initializing, throttled = value?.workers?.throttled;
    if (![running, initializing, throttled].every(count => Number.isSafeInteger(count) && count >= 0)) fail('moving_runpod_worker_state_unknown');
    return {running, initializing, throttled, inQueue:value?.jobs?.inQueue, inProgress:value?.jobs?.inProgress};
  }
  function startedCounters({running, initializing, throttled, inQueue, inProgress}, workersMin) {
    // Missing job counters keep throttled slots started (see movingThrottledIsCached).
    const cached = movingThrottledIsCached({workersMin, inQueue, inProgress});
    return {running, initializing, throttled, startedThrottled:cached ? 0 : throttled};
  }

  async function readV1({endpointId, expectedImage, signal, priority}) {
    const value = await get(`https://rest.runpod.io/v1/endpoints/${endpointId}?includeTemplate=true&includeWorkers=true`,{signal,priority,resource:'endpoint'});
    if (!isRecord(value) || value.id !== endpointId || !MOVING_WORKERS_MIN.includes(value.workersMin) || value.workersMax !== 1
      || !Number.isInteger(value.idleTimeout) || value.idleTimeout < 0 || value.idleTimeout*1000 > MOVING_SPEECH_LIMITS.providerIdleMs
      || !Number.isInteger(value.executionTimeoutMs) || value.executionTimeoutMs < 1000 || value.executionTimeoutMs > 180000
      || value.gpuCount !== 1 || Object.hasOwn(value,'workers') && !Array.isArray(value.workers)) fail('moving_runpod_limits_changed');
    if (!Number.isSafeInteger(value.version) || value.version < 0) fail('moving_runpod_workers_unknown');
    let records=value.workers,workersCorroboration;
    if (!Object.hasOwn(value,'workers')) {
      // A filter alone does not prove ownership. Bind each returned live pod
      // to this endpoint/template, then retain the full release verification.
      const pods=await get(`https://rest.runpod.io/v1/pods?endpointId=${endpointId}&includeWorkers=true`,{signal,priority,resource:'pods'});
      if (!Array.isArray(pods)) fail('moving_runpod_workers_unknown');
      for (const pod of pods) {
        if (!isRecord(pod) || typeof pod.id !== 'string' || !ID.test(pod.id)
          || pod.endpointId !== endpointId || pod.templateId !== value.templateId) fail('moving_runpod_workers_unknown');
        const imageFields=['image','imageName'].filter(key=>Object.hasOwn(pod,key));
        if (!imageFields.length || !Number.isSafeInteger(pod.slsVersion) || pod.slsVersion < 0) fail('moving_worker_release_mismatch');
        // A paid (or uncertain) worker must run exactly our release.
        if (occupiesGpu(classifyMovingWorkerRecord(pod))
          && (imageFields.some(key=>pod[key] !== expectedImage) || pod.slsVersion !== value.version)) fail('moving_worker_release_mismatch');
      }
      records=pods;
      workersCorroboration={source:'owned-endpoint-pods',endpointId,observedAtMs:now(),count:pods.length};
    }
    const summary=summarizeMovingWorkerRecords(records,{expectedImage,endpointVersion:value.version,workersMax:value.workersMax});
    if (!ID.test(value.templateId ?? '')) fail('moving_runpod_template_unverified');
    const template=await get(`https://rest.runpod.io/v1/templates/${value.templateId}`,{signal,priority,resource:'template'});
    if (template?.id !== value.templateId || template.imageName !== expectedImage) fail('moving_runpod_template_unverified');
    // Embedded templates are partial. Full GET binds the image to the exact
    // templateId; any presented embedded identity/image must still agree.
    if (Object.hasOwn(value,'template')) {
      const embedded=value.template;
      if (!isRecord(embedded) || ['id','imageName'].some(key=>Object.hasOwn(embedded,key) && embedded[key] !== template[key])) fail('moving_runpod_template_unverified');
    }
    return {expectedImage,observedAtMs:now(),endpoint:{id:value.id,image:template.imageName},
      capacity:{workersMin:value.workersMin,workersMax:value.workersMax,idleTimeout:value.idleTimeout,templateId:template.id,
        activePods:records.map((record,index)=>({...summary.workers[index],id:record.id})).filter(record=>occupiesGpu(record.state))},
      templateCorroboration:{source:'full-template',templateId:template.id,observedAtMs:now()},
      workers:{endpointVersion:value.version,workersMax:value.workersMax,counts:summary.counts,workers:summary.workers},
      ...(workersCorroboration ? {workersCorroboration} : {})};
  }

  /** v2 differs from v1: GET /v2/serverless/{id} returns the endpoint's own
   * container configuration (templates are resolved at creation, so there is
   * no templateId or template to corroborate) with `workers{min,max,idleTimeout}`,
   * `timeout` (ms), `gpu.count` and `image`, but no configuration version. GET
   * /v2/serverless/{id}/workers returns `{workers,summary,endpointVersion}` with
   * per-worker `status`, `image`, `version` and `isStale` (versions may be
   * null: "unknown"), including cached IDLE slots. The path binds every listed
   * worker to this endpoint. Without a known version the configuration is read
   * anew every time, because nothing else binds it to the workers list. */
  async function readV2(entry, {endpointId, expectedImage, signal, priority}) {
    const base = `https://api.runpod.io/v2/serverless/${endpointId}`;
    // The serverless health read starts with the workers list; its failure counts only after the list and the
    // configuration passed, as when it was read after them.
    const healthRead = readStartedHealth(endpointId, signal);
    healthRead.catch(() => {});
    const list = await get(`${base}/workers`, {signal, priority, resource:'workers'});
    const listedAtMs = now();
    if (!isRecord(list) || !Array.isArray(list.workers) || list.workers.length > 100 || list.endpointVersion !== null
      && (!Number.isSafeInteger(list.endpointVersion) || list.endpointVersion < 0)) fail('moving_runpod_workers_unknown');
    const endpointVersion = list.endpointVersion;
    let config = entry.config;
    if (!config || endpointVersion === null || config.endpointVersion !== endpointVersion || config.observedAtMs > listedAtMs
      || listedAtMs - config.observedAtMs > MOVING_RUNPOD_CONFIG_MAX_AGE_MS) {
      entry.config = null;
      const value = await get(base, {signal, priority, resource:'endpoint'});
      const workers = value?.workers;
      if (!isRecord(value) || value.id !== endpointId || !isRecord(workers) || !MOVING_WORKERS_MIN.includes(workers.min) || workers.max !== 1
        || !Number.isInteger(workers.idleTimeout) || workers.idleTimeout < 0 || workers.idleTimeout*1000 > MOVING_SPEECH_LIMITS.providerIdleMs
        || !Number.isInteger(value.timeout) || value.timeout < 1000 || value.timeout > 180000
        || !isRecord(value.gpu) || value.gpu.count !== 1 || value.type !== undefined && value.type !== 'QUEUE') fail('moving_runpod_limits_changed');
      if (value.image !== expectedImage) fail('moving_worker_release_mismatch');
      config = Object.freeze({image:value.image,workersMin:workers.min,workersMax:workers.max,idleTimeout:workers.idleTimeout,
        executionTimeoutMs:value.timeout,gpuCount:value.gpu.count,endpointVersion,observedAtMs:now()});
      entry.config = config;
    }
    const ids = new Set();
    for (const worker of list.workers) {
      if (!isRecord(worker) || typeof worker.id !== 'string' || !ID.test(worker.id) || ids.has(worker.id)) fail('moving_runpod_workers_unknown');
      ids.add(worker.id);
    }
    // Health decides how many INITIALIZING and THROTTLED slots are started; current-release ones first.
    // Without waiting work or a kept-warm worker no THROTTLED slot is started.
    const health = startedCounters(await healthRead, config.workersMin);
    const listedRunning = list.workers.filter(worker => worker.status === 'RUNNING').length;
    const current = worker => worker.image === expectedImage && worker.isStale === false
      && movingWorkerVersionMatches(worker.version ?? null, endpointVersion, worker.isStale);
    const promote = (status, count) => list.workers.filter(worker => worker.status === status)
      .sort((a, b) => Number(current(b)) - Number(current(a))).slice(0, Math.max(0, count)).map(worker => worker.id);
    const startingIds = new Set([...promote('INITIALIZING', health.initializing + health.running - listedRunning),
      ...promote('THROTTLED', health.startedThrottled)]);
    const summary = summarizeMovingWorkerRecords(list.workers, {expectedImage, endpointVersion, workersMax:config.workersMax,
      scaledDownAllowance:Infinity,
      read:record => ({state:startingIds.has(record.id) ? 'active' : classifyMovingV2Worker(record), starting:startingIds.has(record.id),
        image:record.image, version:record.version ?? null})});
    // A paid (or uncertain) worker must run exactly our release.
    if (summary.workers.some(worker => occupiesGpu(worker.state) && worker.isStale)) fail('moving_worker_release_mismatch');
    return {expectedImage,observedAtMs:listedAtMs,endpoint:{id:endpointId,image:config.image},
      capacity:{workersMin:config.workersMin,workersMax:config.workersMax,idleTimeout:config.idleTimeout,
        executionTimeoutMs:config.executionTimeoutMs,gpuCount:config.gpuCount,
        activePods:list.workers.map((record,index)=>({...summary.workers[index],id:record.id})).filter(record=>occupiesGpu(record.state))},
      configCorroboration:{source:'endpoint-config',endpointId,endpointVersion:config.endpointVersion,observedAtMs:config.observedAtMs},
      workers:{endpointVersion,workersMax:config.workersMax,counts:summary.counts,workers:summary.workers},
      workersCorroboration:{source:'endpoint-workers',endpointId,observedAtMs:listedAtMs,count:list.workers.length,
        startedCounters:health}};
  }

  const usable = (receipt, maxAgeMs, requireWorkers) => {
    const age = now() - receipt.observedAtMs;
    return maxAgeMs > 0 && age >= 0 && age <= maxAgeMs && (!requireWorkers || receipt.capacity.activePods.some(pod => pod.starting !== true));
  };
  /** priority 'scheduled' is the drift observer's own interval; everything
   * else is a demand read and is limited to the ceiling minus that share. */
  async function release({endpointId, expectedImage, signal, maxAgeMs = MOVING_RUNPOD_RECEIPT_MAX_AGE_MS, requireWorkers = false,
    priority = 'demand'} = {}) {
    if (!Number.isSafeInteger(maxAgeMs) || maxAgeMs < 0 || typeof requireWorkers !== 'boolean'
      || !['demand','scheduled'].includes(priority)) fail('moving_runpod_configuration');
    maxAgeMs = Math.min(maxAgeMs, MOVING_RUNPOD_RECEIPT_MAX_AGE_MS);
    signal?.throwIfAborted();
    const key = `${endpointId}\n${expectedImage}`;
    let entry = endpoints.get(key);
    if (!entry) endpoints.set(key, entry = {receipt:null, pending:null, config:null});
    if (entry.receipt && usable(entry.receipt, maxAgeMs, requireWorkers)) return structuredClone(entry.receipt);
    if (entry.pending) {
      try {
        const receipt = await entry.pending;
        if (usable(receipt, maxAgeMs, requireWorkers)) return structuredClone(receipt);
      } catch (error) {
        // Another caller's cancellation is not this caller's failure.
        if (error?.name !== 'AbortError' || signal?.aborted) throw error;
      }
      signal?.throwIfAborted();
      if (entry.pending) return release({endpointId, expectedImage, signal, maxAgeMs, requireWorkers, priority});
    }
    const pending = (async () => {
      const receipt = api === 'v2' ? await readV2(entry, {endpointId, expectedImage, signal, priority})
        : await readV1({endpointId, expectedImage, signal, priority});
      verifyMovingWorkerRelease(receipt, now());
      entry.receipt = receipt;
      return receipt;
    })();
    entry.pending = pending;
    try {return structuredClone(await pending);}
    finally {if (entry.pending === pending) entry.pending = null;}
  }
  /** Warm worker (9 Nov 2026): the only management write. Sets one owned
   * endpoint's workersMin to 0 or 1 and nothing else. v2 first reads the
   * endpoint (our workersMax 1 and idle timeout) and sends the whole workers
   * object as read with only min changed (max pinned to 1), so a replacing
   * PATCH neither widens it nor drops a field;
   * v1 PATCHes workersMin alone. No retry. The cached configuration and
   * receipt of that endpoint are dropped either way: the next observation
   * reads the result, the answer to the PATCH proves nothing. */
  async function setWorkersMin({endpointId, workersMin, signal} = {}) {
    if (!/^[a-z0-9]{6,64}$/.test(endpointId ?? '') || !MOVING_WORKERS_MIN.includes(workersMin)) fail('moving_runpod_configuration');
    try {
      if (api === 'v2') {
        const base = `https://api.runpod.io/v2/serverless/${endpointId}`;
        const value = await get(base, {signal, priority:'write', resource:'endpoint'});
        const workers = value?.workers;
        if (!isRecord(value) || value.id !== endpointId || !isRecord(workers) || workers.max !== 1
          || !Number.isInteger(workers.idleTimeout) || workers.idleTimeout < 0
          || workers.idleTimeout*1000 > MOVING_SPEECH_LIMITS.providerIdleMs) fail('moving_runpod_limits_changed');
        await get(base, {signal, priority:'write', resource:'endpoint-write', method:'PATCH',
          body:{workers:{...workers, min:workersMin, max:1}}});
      } else {
        await get(`https://rest.runpod.io/v1/endpoints/${endpointId}`, {signal, priority:'write', resource:'endpoint-write',
          method:'PATCH', body:{workersMin}});
      }
    } finally {
      for (const [key, entry] of endpoints) if (key.startsWith(`${endpointId}\n`)) {entry.config = null; entry.receipt = null;}
    }
    return {endpointId, workersMin};
  }
  return Object.freeze({api, release, setWorkersMin});
}

/** One owned endpoint, one bounded request, no automatic submission retry.
 * Resources/credentials are provisioned separately; this cannot edit Astrid.
 * Pass one shared `controlPlane` for every endpoint that uses the same key. */
export function createMovingSpeechRunPod({endpointId, apiKey, expectedImage, fetchImpl = fetch, now = Date.now, api = 'v2',
  controlPlane, receiptMaxAgeMs = MOVING_RUNPOD_RECEIPT_MAX_AGE_MS} = {}) {
  if (!/^[a-z0-9]{6,64}$/.test(endpointId ?? '') || typeof apiKey !== 'string' || !apiKey || /\s/.test(apiKey)
    || !/^ghcr\.io\/jakeminator123\/moving-gpu-worker@sha256:[a-f0-9]{64}$/.test(expectedImage ?? '')
    || !Number.isSafeInteger(receiptMaxAgeMs) || receiptMaxAgeMs < 0 || receiptMaxAgeMs > MOVING_RUNPOD_RECEIPT_MAX_AGE_MS
    || controlPlane !== undefined && typeof controlPlane?.release !== 'function') fail('moving_runpod_configuration');
  const control = controlPlane ?? createMovingRunPodControlPlane({apiKey, api, fetchImpl, now});
  async function call(url,{body,signal}={}) {
    const timeout = AbortSignal.timeout(15000);
    const response = await fetchImpl(url,{method:body ? 'POST':'GET',redirect:'error',
      headers:{authorization:`Bearer ${apiKey}`,...(body ? {'content-type':'application/json'} : {})},
      ...(body ? {body:JSON.stringify(body)} : {}),signal:signal ? AbortSignal.any([signal,timeout]):timeout});
    // httpStatus (11 Nov 2026): the answer's status code and nothing else of it, so the session can log which class of
    // answer left a submission without a job (moving-speech-session.mjs submit). Never the body or a header.
    if (!response.ok) {
      const status = response.status;
      await response.body?.cancel();
      throw Object.assign(Error('moving_runpod_unavailable'), {code:'moving_runpod_unavailable',
        ...(Number.isInteger(status) && status >= 100 && status <= 599 ? {httpStatus:status} : {})});
    }
    const raw = await response.text();
    if (raw.length > 1024 * 1024) fail('moving_runpod_response_invalid');
    try {return JSON.parse(raw);} catch {fail('moving_runpod_response_invalid');}
  }
  const base = `https://api.runpod.ai/v2/${endpointId}`;
  return Object.freeze({
    /** Shared receipt, see createMovingRunPodControlPlane().release. */
    release({signal, maxAgeMs = receiptMaxAgeMs, requireWorkers = false, priority = 'demand'}={}) {
      return control.release({endpointId, expectedImage, signal, maxAgeMs:Math.min(maxAgeMs, receiptMaxAgeMs), requireWorkers, priority});
    },
    /** Warm worker: this endpoint's workersMin, 0 or 1 (see the control plane). */
    ...(typeof control.setWorkersMin === 'function'
      ? {setWorkersMin:({workersMin, signal} = {}) => control.setWorkersMin({endpointId, workersMin, signal})} : {}),
    async submit({input,signal}) {
      const value = await call(base+'/run',{signal,body:{input,policy:{executionTimeout:MOVING_SPEECH_LIMITS.executionMs,ttl:MOVING_SPEECH_LIMITS.jobTtlMs}}});
      if (!ID.test(value?.id ?? '')) fail('moving_runpod_submission_uncertain');
      return {id:value.id,jobId:value.id,status:value.status};
    },
    async cancel({jobId,signal}) {
      if (!ID.test(jobId ?? '')) fail('moving_runpod_job_invalid');
      const value = await call(base+'/cancel/'+encodeURIComponent(jobId),{signal,body:{}});
      if (value.id !== jobId) fail('moving_runpod_job_mismatch');
      return {id:value.id,status:value.status};
    },
    async status({jobId,signal}) {
      if (!ID.test(jobId ?? '')) fail('moving_runpod_job_invalid');
      const value = await call(base+'/status/'+encodeURIComponent(jobId),{signal});
      if (value.id !== jobId) fail('moving_runpod_job_mismatch');
      return {id:value.id,status:value.status};
    },
    async workerState({signal}={}) {
      return summarizeMovingWorkerHealth(await call(base+'/health',{signal}));
    },
  });
}
