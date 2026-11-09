// Prova talet from Admin: the engine runs one answer through the moving-speech chain (POST /api/moving-speech-trial,
// services/game/speech/moving/moving-speech-trial.mjs) and answers NDJSON: progress, the text, then the ticketed
// stream that the repo's player (moving-speech-player.mjs) plays here over the dealer's idle clip. The engine counts
// the ten trials per session and holds the dealer; this module only asks, reads and words the answers.
export const SPEECH_TRIAL_URL = '/api/moving-speech-trial';
export const SPEECH_TRIAL_LIMIT = 10;
export const SPEECH_TRIAL_TEXT_MAX = 500;

const MESSAGES = Object.freeze({
  generated_speech_total_budget_exhausted: 'Provbudgeten för dealern är slut.',
  generated_speech_daily_budget_exhausted: 'Dagens provbudget är slut. Försök igen i morgon.',
  speech_trial_limit_reached: 'Du har gjort tio prov. Logga in igen för fler.',
  speech_trial_dealer_busy: 'Dealern provas redan. Vänta tills provet är klart.',
  generated_speech_session_busy: 'Dealern talar redan. Försök igen om en stund.',
  drift_busy: 'Dealern talar redan. Försök igen om en stund.',
  drift_not_admitting: 'Talet är avstängt för dealern just nu.',
  drift_observation_missing: 'Talet startar inte just nu. Försök igen om en stund.',
  drift_observation_stale: 'Talet startar inte just nu. Försök igen om en stund.',
  speech_trial_dealer_unsupported: 'Dealern har inget rörligt tal än.',
  moving_speech_dealer_unavailable: 'Dealern har inget rörligt tal än.',
  speech_trial_room_unavailable: 'Dealern finns inte på något öppet spelbord.',
  chat_presentation_changed: 'Spelbordet har just publicerats om. Försök igen.',
  speech_trial_no_answer: 'Dealern svarade inte. Prova en annan fråga.',
  speech_trial_text_invalid: 'Texten går inte att säga. Skriv högst 500 tecken.',
  openclaw_not_configured: 'Dealern kan inte svara just nu.',
  speech_trial_login_required: 'Logga in igen för att prova talet.',
  speech_trial_forbidden: 'Bara administratörer kan prova talet.',
  speech_trial_cancelled: 'Provet avbröts.',
  speech_trial_unavailable: 'Talet går inte att prova just nu.',
});
/** One short sentence for an answer code (the engine's or the player's); never the code itself. */
export function speechTrialErrorText(code) {
  if (typeof code === 'string' && Object.hasOwn(MESSAGES, code)) return MESSAGES[code];
  if (typeof code === 'string' && code.startsWith('moving_speech_')) return 'Talet kunde inte spelas upp här.';
  return 'Provet misslyckades. Försök igen.';
}
export class SpeechTrialError extends Error {
  constructor(code) { super(speechTrialErrorText(code)); this.name = 'SpeechTrialError'; this.code = code; }
}

/** Asks the engine for one trial. onFrame gets accepted/progress/preview as they come; resolves with the result. */
export async function startSpeechTrial({ dealerId, mode, text, room }, { signal, fetchImpl = fetch, onFrame = () => {} } = {}) {
  let response;
  try {
    response = await fetchImpl(SPEECH_TRIAL_URL, { method: 'POST', credentials: 'same-origin', cache: 'no-store', signal,
      headers: { 'content-type': 'application/json', accept: 'application/x-ndjson' },
      body: JSON.stringify({ action: 'start', dealerId, mode, text, operatorSlug: room.operatorSlug, roomId: room.roomId }) });
  } catch (error) { throw new SpeechTrialError(signal?.aborted ? 'speech_trial_cancelled' : 'speech_trial_unavailable'); }
  if (!response.ok || !(response.headers.get('content-type') ?? '').startsWith('application/x-ndjson')) {
    let code = null; try { code = (await response.json())?.error; } catch {}
    throw new SpeechTrialError(code ?? (response.status === 401 ? 'speech_trial_login_required' : 'speech_trial_unavailable'));
  }
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let buffer = '', result = null, failure = null;
  const read = line => {
    if (!line.trim()) return;
    let value; try { value = JSON.parse(line); } catch { failure ??= 'speech_trial_failed'; return; }
    if (value?.type === 'result') result = value;
    else if (value?.type === 'error') failure ??= value.error;
    else onFrame(value);
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n'); buffer = lines.pop();
      lines.forEach(read);
    }
    read(buffer + decoder.decode());
  } catch { failure ??= signal?.aborted ? 'speech_trial_cancelled' : 'speech_trial_failed'; }
  finally { reader.releaseLock(); }
  if (failure || !result?.speechStream) throw new SpeechTrialError(failure ?? 'speech_trial_failed');
  return result;
}

/** Frees the dealer (and stops a stream that still runs). Best effort; also sent when the page closes. */
export function endSpeechTrial(trialId, { fetchImpl = fetch } = {}) {
  if (typeof trialId !== 'string' || !trialId) return Promise.resolve(null);
  return fetchImpl(SPEECH_TRIAL_URL, { method: 'POST', credentials: 'same-origin', cache: 'no-store', keepalive: true,
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'end', trialId }) })
    .then(response => response.ok ? response.json() : null).catch(() => null);
}

/**
 * Counts the mouth frames as the player presents them (its speechFrame index): frames per second over the
 * presented span, and dropped frames = indexes the player passed without showing.
 */
export function createFrameMeter(now = () => performance.now()) {
  let first = null, last = null, shown = 0, dropped = 0, previous = -1, firstAt = 0, lastAt = 0;
  return {
    frame(index) {
      if (!Number.isSafeInteger(index) || index <= previous) return;
      const at = now();
      if (first === null) { first = index; firstAt = at; } else dropped += index - previous - 1;
      previous = last = index; lastAt = at; shown++;
    },
    summary() {
      const seconds = (lastAt - firstAt) / 1000;
      return { shown, dropped, fps: shown > 1 && seconds > 0 ? Math.round((shown - 1) / seconds) : null };
    },
  };
}

const seconds = ms => (Math.round(ms / 100) / 10).toLocaleString('sv-SE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' s';
/** "text 1,2 s · talstart 5,6 s · 47 rutor/s · 0 tappade"; a part that was not measured is left out. */
export function speechTrialMetricsLine({ modelMs = null, startMs = null, fps = null, dropped = null } = {}) {
  return [Number.isFinite(modelMs) ? 'text ' + seconds(modelMs) : null, Number.isFinite(startMs) ? 'talstart ' + seconds(startMs) : null,
    Number.isFinite(fps) ? fps + ' rutor/s' : null, Number.isSafeInteger(dropped) ? dropped + ' tappade' : null].filter(Boolean).join(' · ');
}
/** The trial's reservation against the dealer's test budget, as "1,20 USD". */
export function speechTrialCost(usd) {
  return Number.isFinite(usd) ? usd.toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' USD' : '';
}
