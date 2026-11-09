// Warm worker for rörligt tal (9 November 2026): one kept-warm GPU per dealer
// endpoint (workersMin 1) while a table is in use. No environment read at
// module import; the game engine, its supervisor and Admin parse the same names.

/** Kept-warm time is reserved in aligned UTC chunks of this length (a whole
 * number of chunks per day, so a chunk never straddles two budget days). */
export const MOVING_WARM_CHUNK_MS = 900000;
/** After workersMin returns to 0 the provider keeps the worker for its idle
 * timeout (at most 60 s for our endpoints). Every estimate includes it. */
export const MOVING_WARM_SHUTDOWN_TAIL_MS = 60000;
/** A quoted warm grant is valid this long (controller warmCost maxQuoteAgeMs). */
export const MOVING_WARM_QUOTE_MAX_AGE_MS = 60000;
/** Room presence alone keeps a dealer warm at most this long after the last
 * spoken line or solo round (a forgotten tab must not hold it all day). */
export const MOVING_WARM_IDLE_MAX_DEFAULT_MS = 3600000;
const DEFAULTS = Object.freeze({rateUsdPerHour:1.10, dailyBudgetUsd:10, holdMs:900000, idleMaxMs:MOVING_WARM_IDLE_MAX_DEFAULT_MS});

function decimal(raw, fallback, minimum, maximum) {
  if (raw === undefined || raw === '') return fallback;
  if (typeof raw !== 'string' || !/^\d{1,9}(?:\.\d{1,6})?$/.test(raw)) return NaN; // Ranges below bound the value.
  const value = Number(raw);
  return value >= minimum && value <= maximum ? value : NaN;
}

/** Hourly price, daily cap for warm time, hold after the last player or
 * speech and the presence-only cap. A daily cap of 0 turns automatic and
 * manual warm off; any malformed value also turns warm off ({enabled:false,
 * reason:'configuration_invalid'}); the engine then cools a warm endpoint. */
export function movingSpeechWarmSettings(env = {}) {
  const rate = decimal(env.CROUPIER_MOVING_SPEECH_WARM_RATE_USD_PER_HOUR, DEFAULTS.rateUsdPerHour, 0.01, 10);
  const daily = decimal(env.CROUPIER_MOVING_SPEECH_WARM_DAILY_BUDGET_USD, DEFAULTS.dailyBudgetUsd, 0, 80);
  const hold = decimal(env.CROUPIER_MOVING_SPEECH_WARM_HOLD_MS, DEFAULTS.holdMs, 60000, 3600000);
  const idleMax = decimal(env.CROUPIER_MOVING_SPEECH_WARM_IDLE_MAX_MS, DEFAULTS.idleMaxMs, 60000, 86400000);
  if ([rate, daily, hold, idleMax].some(Number.isNaN) || !Number.isSafeInteger(hold) || !Number.isSafeInteger(idleMax)) {
    return Object.freeze({enabled:false, reason:'configuration_invalid'});
  }
  const rateMicroUsdPerHour = Math.round(rate * 1e6), dailyBudgetMicroUsd = Math.round(daily * 1e6);
  return Object.freeze({enabled:dailyBudgetMicroUsd > 0, reason:dailyBudgetMicroUsd > 0 ? null : 'disabled',
    rateMicroUsdPerHour, dailyBudgetMicroUsd, holdMs:hold, idleMaxMs:idleMax, shutdownTailMs:MOVING_WARM_SHUTDOWN_TAIL_MS, chunkMs:MOVING_WARM_CHUNK_MS});
}

/** Estimated cost of `ms` of warm time (rounded up to whole micro-USD). */
export function movingSpeechWarmCost(settings, ms) {
  return Math.ceil(Math.max(0, ms) * settings.rateMicroUsdPerHour / 3600000);
}

/** The controller's warmBudget capability: a pure, synchronous quote bound to
 * one command and the database clock. The limit is the daily warm cap, so a
 * warm period whose time plus shutdown tail costs more is refused up front.
 * It reserves nothing: the executor journals each chunk before it keeps the
 * worker warm, and reports coverage the controller checks. */
export function movingSpeechWarmQuote(settings) {
  if (!settings?.enabled) return undefined;
  return (command, now) => ({commandId:command.commandId, expectedRevision:command.expectedRevision, profileId:command.profileId,
    reservationId:'warm-quote', limitMicroUsd:settings.dailyBudgetMicroUsd,
    coveredUntilMs:now + Math.floor(settings.dailyBudgetMicroUsd / settings.rateMicroUsdPerHour * 3600000),
    rateMicroUsdPerHour:settings.rateMicroUsdPerHour, source:'configured-warm-rate', quotedAtMs:now,
    maxQuoteAgeMs:MOVING_WARM_QUOTE_MAX_AGE_MS, shutdownTailMs:settings.shutdownTailMs});
}
