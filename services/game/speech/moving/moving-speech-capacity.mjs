import { MOVING_SPEECH_LIMITS } from './moving-speech-limits.mjs';
import { verifyMovingWorkerRelease, movingWorkerVersionMatches } from './moving-speech-transport.mjs';
import { MOVING_RUNPOD_CONFIG_MAX_AGE_MS } from './moving-speech-runpod.mjs';

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const OWN_IMAGE = /^ghcr\.io\/jakeminator123\/moving-gpu-worker@sha256:[a-f0-9]{64}$/;
const WORKERS = ['idle','running','initializing','ready','throttled','unhealthy'];
const JOBS = ['completed','failed','inProgress','inQueue','retried'];
const fail = () => { throw Object.assign(Error('generated_speech_moving_capacity_unverified'), { code:'generated_speech_moving_capacity_unverified', statusCode:409 }); };
const fresh = (stamp, now) => Number.isSafeInteger(stamp) && stamp <= now && now-stamp <= 15000;
const counter = value => Number.isSafeInteger(value) && value >= 0;

/** Release corroboration shared by admission and drift observation, or null.
 * REST v1: a fresh full template read bound to the endpoint's templateId; the
 * cached (unbilled) slots are the listed EXITED rows of this image/version.
 * Management v2: the endpoint's own configuration, bound to the configuration
 * version of a fresh endpoint-scoped workers list (the configuration itself may
 * be reused for at most MOVING_RUNPOD_CONFIG_MAX_AGE_MS while that version is
 * unchanged, and must be fresh when the version is unknown). v2 lists cached
 * slots as IDLE (`scaled-down`); like v1 they count only for this image and
 * version. `evidenceAtMs` is the oldest fresh read; it never renews evidence. */
export function movingReleaseCorroboration(release, now = Date.now()) {
  const limits = release?.capacity, workers = release?.workers?.workers;
  if (!limits || !Array.isArray(workers) || !Number.isSafeInteger(release.observedAtMs)) return null;
  const template = release.templateCorroboration, config = release.configCorroboration, listed = release.workersCorroboration;
  const cacheSlots = workers.filter(worker => worker?.state === 'scaled-down' && worker.image === release.expectedImage
    && worker.isStale === false && movingWorkerVersionMatches(worker.version, release.workers.endpointVersion, worker.isStale)).length;
  if (template !== undefined || limits.templateId !== undefined) {
    if (config !== undefined || !ID.test(limits.templateId ?? '') || template?.source !== 'full-template'
      || template.templateId !== limits.templateId || !fresh(template.observedAtMs, now)) return null;
    return {source:'v1', evidenceAtMs:Math.min(release.observedAtMs, template.observedAtMs), cacheSlots};
  }
  const version = release.workers.endpointVersion;
  if (config?.source !== 'endpoint-config' || config.endpointId !== release.endpoint?.id
    || config.endpointVersion !== version || version !== null && !Number.isSafeInteger(version)
    || !Number.isSafeInteger(config.observedAtMs) || config.observedAtMs > now
    || now - config.observedAtMs > (version === null ? 15000 : MOVING_RUNPOD_CONFIG_MAX_AGE_MS)
    || listed?.source !== 'endpoint-workers' || listed.endpointId !== release.endpoint.id || !fresh(listed.observedAtMs, now)
    || listed.count !== workers.length || workers.some(worker => worker?.state === 'terminated')) return null;
  return {source:'v2', evidenceAtMs:Math.min(release.observedAtMs, listed.observedAtMs), cacheSlots};
}

/** Trusted server observations only, never browser input. This proves an owned
 * endpoint can receive ONE journal-fenced job; it does not claim the GPU is
 * stopped or free of cost. Recovery and legacy session drain remain separate.
 * RunPod GET/POST is not atomic: an external API submitter cannot be excluded
 * by these observations. This endpoint must be exclusive to this journal.
 * `ready` is independent Flashboot/cache capacity, not a lower bound for
 * running workers. A warm-capacity receipt does not prove a hot model. */
export function verifyMovingCapacity(proof, {endpointId, now=Date.now()}={}) {
  const {release, health, observedAtMs} = proof ?? {};
  if (proof?.schemaVersion !== 1 || !fresh(observedAtMs,now) || !fresh(release?.observedAtMs,now)
    || !OWN_IMAGE.test(release?.expectedImage ?? '')) fail();
  let verified;
  try { verified=verifyMovingWorkerRelease(release,now); } catch { fail(); }
  const limits=release.capacity, workers=health?.workers, jobs=health?.jobs;
  const corroboration=movingReleaseCorroboration(release,now);
  // Observed cold endpoint: health may report one initializing slot while the
  // control plane corroborates an unbilled cache slot for this release. v1:
  // exactly one EXITED record of this image/version and nothing else. v2 lists
  // several cached slots (IDLE/INITIALIZING): every listed slot must be of this
  // image/version. This permits journal-fenced admission, not a warm-model or
  // billing assertion.
  const listedSlots=release.workers.workers.length;
  const coldCachedInitialization=workers?.initializing === 1 && workers.running === 0 && verified.activeWorkers === 0
    && (corroboration?.source === 'v2' ? corroboration.cacheSlots >= 1 && corroboration.cacheSlots === listedSlots
      : corroboration?.cacheSlots === 1 && listedSlots === 1);
  if (verified.endpointId !== endpointId || !limits || limits.workersMin !== 0 || limits.workersMax !== 1
    || !corroboration || !Number.isInteger(limits.idleTimeout)
    || limits.idleTimeout < 0 || limits.idleTimeout*1000 > MOVING_SPEECH_LIMITS.providerIdleMs
    || !workers || !jobs || WORKERS.some(key=>!counter(workers[key])) || JOBS.some(key=>!counter(jobs[key]))
    || jobs.inProgress !== 0 || jobs.inQueue !== 0 || workers.unhealthy !== 0
    || (workers.initializing !== 0 && !coldCachedInitialization) || workers.throttled !== 0 || workers.running > 1
    || verified.activeWorkers !== workers.running
    || release.workers.workers.some(worker=>worker.state === undefined || worker.state === 'unknown')
    || !Array.isArray(limits.activePods) || limits.activePods.length !== workers.running) fail();
  for (const pod of limits.activePods) {
    if (!ID.test(pod?.id ?? '') || pod.state !== 'active' || pod.image !== verified.image
      || pod.isStale !== false || !movingWorkerVersionMatches(pod.version, verified.endpointVersion, pod.isStale)) fail();
  }
  return Object.freeze({mode:workers.running === 1 ? 'warm':'cold', endpointId,
    image:verified.image, endpointVersion:verified.endpointVersion,
    workerId:limits.activePods[0]?.id ?? null, idleTailMs:limits.idleTimeout*1000, observedAtMs});
}
