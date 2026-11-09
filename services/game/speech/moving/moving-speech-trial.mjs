// Prova talet (Admin, dealer page › Röst och persona): one trial of the production moving-speech chain for a dealer.
// POST /api/moving-speech-trial with the Studio administrator session (same as Klippassning, studio-clip-fit.mjs).
// The answer is a player's answer: OpenClaw writes the text with the dealer's published persona (or the
// administrator gives the exact line), then the moving runtime's own prewarm/prepare runs drift admission, budget,
// journal, publication evidence and bank checks against the dealer's published idle clip, exactly as at the table.
// Nothing is bypassed and nothing is stored here: no table, no budget change. The browser gets the same ticketed
// stream descriptor a player gets; the stream's owner is the administrator's session (resolveOwner below).
// Limits are in memory per engine process: 10 trials per administrator session, one trial at a time per dealer.
import {createHash, randomUUID} from 'node:crypto';
import {completeChatWithSpeech} from '../generated/generated-speech-chat.mjs';
import {openClawChat} from '../../chat/openclaw-chat.mjs';
import {movingTrialBudget} from './moving-speech-budget.mjs';
import {normalizeGeneratedSpeechText} from '../../../../packages/director/generated-speech-text.mjs';
import {createDealerPersonaContext, tableDealerPersona} from '../../../../packages/director/engine.mjs';
import {readPackagePresentation} from '../../../../packages/presentation/server/presentation-package.mjs';
import {validateStudioScope} from '../../../../packages/studio-access/studio-scope.mjs';
import {isOperatorSlug} from '../../../../packages/navigation/operator-slug.mjs';
import {isGameLaneId} from '../../../../packages/presentation/contracts/game-lane-id.mjs';
import {isActiveDealerId} from '../../../../packages/presentation/contracts/dealer-identity.mjs';

export const MOVING_SPEECH_TRIAL_PATH = '/api/moving-speech-trial';
export const MOVING_SPEECH_TRIAL_LIMITS = Object.freeze({perSession: 10, question: 1000, exactText: 500, body: 4096,
  // The dealer stays reserved for this trial until the page says it ended, at most holdMs (ticket 15 s, transport
  // 45 s and the idle playback bound of the runtime fit inside it).
  holdMs: 150_000, sessionMs: 12 * 3600_000, ownerCheckMs: 5000});
const PLAYER_PREFIX = 'admin-trial-';
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const headers = {'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer'};
const digest = value => createHash('sha256').update(value).digest('hex');
const fail = (code, statusCode = 400) => { throw Object.assign(Error(code), {code, statusCode}); };
const json = (status, body) => Response.json(body, {status, headers});
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// Only these codes reach Admin; everything else is speech_trial_failed. Admin words each one (speech-trial.mjs).
const PUBLIC_CODES = new Map([
  ['speech_trial_invalid_request', 400], ['speech_trial_text_invalid', 400], ['speech_trial_method_not_allowed', 405],
  ['speech_trial_login_required', 401], ['speech_trial_forbidden', 403], ['speech_trial_room_unavailable', 404],
  ['speech_trial_dealer_unsupported', 422], ['speech_trial_no_answer', 422], ['speech_trial_dealer_busy', 409],
  ['speech_trial_limit_reached', 429], ['speech_trial_cancelled', 408], ['speech_trial_unavailable', 503],
  ['generated_speech_total_budget_exhausted', 429], ['generated_speech_daily_budget_exhausted', 429],
  ['generated_speech_session_busy', 409], ['drift_busy', 409], ['drift_not_admitting', 503],
  ['drift_observation_missing', 503], ['drift_observation_stale', 503], ['moving_speech_dealer_unavailable', 422],
  ['chat_presentation_changed', 409], ['openclaw_not_configured', 503],
]);
const RENAMED = new Map([['chat_cancelled', 'speech_trial_cancelled'], ['stale_chat_session', 'speech_trial_login_required'],
  ['studio_login_required', 'speech_trial_login_required'], ['chat_dealer_unavailable', 'speech_trial_room_unavailable']]);

/** A fixed public code and status for any failure; never provider text. */
export function movingSpeechTrialError(error) {
  let code = 'speech_trial_failed';
  try {
    const own = typeof error?.code === 'string' ? error.code : typeof error?.message === 'string' ? error.message : '';
    if (error?.name === 'AbortError') code = 'speech_trial_cancelled';
    else if (PUBLIC_CODES.has(own)) code = own;
    else if (RENAMED.has(own)) code = RENAMED.get(own);
  } catch {}
  return {code, status: PUBLIC_CODES.get(code) ?? 502};
}

function cookieToken(cookieHeader) {
  const values = name => String(cookieHeader ?? '').split(';').map(part => part.trim()).filter(part => part.startsWith(name + '='))
    .map(part => part.slice(name.length + 1));
  const bo = values('bo_jwt'), lab = values('lab_session');
  if (bo.length === 1 && /^[A-Za-z0-9_.-]{1,8192}$/.test(bo[0])) return 'bo:' + bo[0];
  if (!bo.length && lab.length === 1 && /^[a-f0-9]{64}$/.test(lab[0])) return 'lab:' + lab[0];
  return null;
}

async function readBody(request) {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') fail('speech_trial_invalid_request', 415);
  let size = 0, raw = ''; const decoder = new TextDecoder('utf-8', {fatal: true});
  try {
    for await (const chunk of request.body ?? []) {
      size += chunk.byteLength; if (size > MOVING_SPEECH_TRIAL_LIMITS.body) fail('speech_trial_invalid_request', 413);
      raw += decoder.decode(chunk, {stream: true});
    }
    raw += decoder.decode();
  } catch (error) { if (error.code) throw error; fail('speech_trial_invalid_request'); }
  let body; try { body = JSON.parse(raw); } catch { fail('speech_trial_invalid_request'); }
  if (!plain(body)) fail('speech_trial_invalid_request');
  const keys = Object.keys(body).sort().join(',');
  if (body.action === 'end') {
    if (keys !== 'action,trialId' || !UUID.test(body.trialId ?? '')) fail('speech_trial_invalid_request');
    return body;
  }
  if (body.action !== 'start' || keys !== 'action,dealerId,mode,operatorSlug,roomId,text'
    || !isActiveDealerId(body.dealerId) || !['ask', 'say'].includes(body.mode)
    || !isOperatorSlug(body.operatorSlug) || !isGameLaneId(body.roomId) || typeof body.text !== 'string') fail('speech_trial_invalid_request');
  if (body.mode === 'say') {
    // The exact line passes the same rules the runtime applies to a model's text (at most 500 characters).
    const text = normalizeGeneratedSpeechText(body.text);
    if (!text || text.length > MOVING_SPEECH_TRIAL_LIMITS.exactText || CONTROL.test(text)) fail('speech_trial_text_invalid');
    return {...body, text};
  }
  const text = body.text.trim();
  if (!text || text.length > MOVING_SPEECH_TRIAL_LIMITS.question || /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/.test(text)) fail('speech_trial_text_invalid');
  return {...body, text};
}

/**
 * The dealer's published room as the chat sees it: the current package revision, the chat's own publication
 * check (authorizeDealer = createRegisteredChatContext, with its recheck) and the persona the shared table gives
 * OpenClaw (createDealerPersonaContext over the package's registered dealer).
 */
export function createSpeechTrialRooms({readCurrentContext, authorizeDealer, readPresentation = readPackagePresentation, scope} = {}) {
  scope = validateStudioScope(scope);
  if (typeof readCurrentContext !== 'function' || typeof authorizeDealer !== 'function' || typeof readPresentation !== 'function')
    throw TypeError('Explicit speech trial room readers required');
  return async ({operatorSlug, roomId, dealerId}) => {
    const saved = await readCurrentContext(operatorSlug);
    const pack = saved?.package;
    if (!saved?.operator || !pack || !Number.isSafeInteger(pack.revision) || pack.revision < 1) fail('speech_trial_room_unavailable', 404);
    let access;
    try { access = await authorizeDealer({dealerId, presentationContext: {operatorSlug, roomId, packageRevision: pack.revision, dealerId}}); }
    catch (error) { if (error?.statusCode === 409) fail('chat_presentation_changed', 409); fail('speech_trial_room_unavailable', 404); }
    const dealer = readPresentation(pack)?.registeredDealers?.find(row => row.id === dealerId) ?? null;
    const persona = dealer ? createDealerPersonaContext(tableDealerPersona(dealer),
      [scope.environment, scope.workspaceId, 'speech-trial', operatorSlug, roomId, pack.revision, dealerId]) : null;
    return {context: access.presentationContext, persona, recheck: access.recheck};
  };
}

/**
 * movingSpeech(): the engine's moving runtime (null until it started). resolveRoom: createSpeechTrialRooms.
 * decide(request, status, {signal}): OpenClaw as at the table. reservedMicroUsd(dealerId): what one GPU attempt
 * reserves (moving-speech-budget.mjs), shown as the trial's cost. handle() answers NDJSON once the trial started:
 * {type:'progress',stage}, {type:'preview',exactText}, then {type:'result',...} or {type:'error',error}.
 */
export function createMovingSpeechTrial({authorize, scope, origin, movingSpeech, resolveRoom,
  decide = (request, status, {signal}) => openClawChat(request, status, {fetchImpl: (target, options = {}) =>
    fetch(target, {...options, signal: options.signal ? AbortSignal.any([signal, options.signal]) : signal})}),
  reservedMicroUsd = dealerId => movingTrialBudget(dealerId).reserveMicroUsd,
  limits = MOVING_SPEECH_TRIAL_LIMITS, now = Date.now, newId = randomUUID} = {}) {
  scope = validateStudioScope(scope);
  if (typeof authorize !== 'function' || typeof movingSpeech !== 'function' || typeof resolveRoom !== 'function'
    || typeof decide !== 'function' || typeof reservedMicroUsd !== 'function') throw TypeError('Invalid speech trial configuration');
  const checked = new URL(origin);
  if (checked.origin !== origin || checked.username || checked.password
    || !(checked.protocol === 'https:' || checked.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(checked.hostname)))
    throw TypeError('Invalid speech trial origin');
  const sameScope = value => value?.environment === scope.environment && value?.workspaceId === scope.workspaceId;
  // sessions: administrator session key -> {count, expires}. locks: dealerId -> the dealer's one trial.
  const sessions = new Map(), locks = new Map();

  async function administrator(request) {
    let actor;
    try { actor = await authorize(request); }
    catch (error) { fail(error?.statusCode === 401 ? 'speech_trial_login_required' : 'speech_trial_unavailable', error?.statusCode === 401 ? 401 : 503); }
    if (!['admin', 'superadmin'].includes(actor?.role) || !actor.user || !sameScope(actor.scope)) fail('speech_trial_forbidden', 403);
    const token = cookieToken(request.headers.get('cookie'));
    if (!token) fail('speech_trial_login_required', 401);
    const key = digest('speech-trial\n' + token);
    return {key, owner: 'admin-' + key, playerId: PLAYER_PREFIX + key.slice(0, 32), cookie: request.headers.get('cookie')};
  }
  const cookieRequest = cookie => new Request(origin + MOVING_SPEECH_TRIAL_PATH, {headers: {cookie: cookie ?? ''}});
  function sweep() { for (const [key, row] of sessions) if (row.expires <= now()) sessions.delete(key); }
  const remaining = key => Math.max(0, limits.perSession - (sessions.get(key)?.count ?? 0));
  function release(dealerId, trialId, reason) {
    const lock = locks.get(dealerId);
    if (!lock || lock.trialId !== trialId) return false;
    locks.delete(dealerId); clearTimeout(lock.timer);
    if (reason) lock.controller.abort(reason);
    return true;
  }

  async function run(admin, body, signal, frame) {
    const {dealerId, mode, text} = body;
    const service = movingSpeech();
    if (!service) fail('speech_trial_unavailable', 503);
    if (service.supports(dealerId) !== true) fail('speech_trial_dealer_unsupported', 422);
    const room = await resolveRoom({operatorSlug: body.operatorSlug, roomId: body.roomId, dealerId, signal});
    signal.throwIfAborted();
    const requestId = 'trial-' + body.trialId, sessionRevision = 't' + admin.key.slice(0, 32);
    const status = {...(room.persona ? {persona: room.persona} : {}), dealerId, sessionRevision, roundRevision: 'trial',
      round: null, occupiedBoxes: [], publishedEvents: [], policy: {recordedLines: [], generatedText: true, silence: true, mediaFamilies: []}};
    // The administrator's session is checked again at most every ownerCheckMs while the chain and the stream run.
    let ownerCheckedAt = now();
    const readOwner = async () => {
      if (signal.aborted) return null;
      if (now() - ownerCheckedAt >= limits.ownerCheckMs) {
        try { const again = await administrator(cookieRequest(admin.cookie)); if (again.key !== admin.key) return null; }
        catch { return null; }
        ownerCheckedAt = now();
      }
      return admin.owner;
    };
    const timings = {}, started = performance.now();
    const decision = await completeChatWithSpeech({request: {requestId, message: text, history: []}, status,
      owner: admin.owner, playerId: admin.playerId, readOwner, readStatus: () => room.recheck(), signal,
      decide: mode === 'say' ? async () => ({kind: 'generatedText', exactText: text}) : (value, state) => decide(value, state, {signal}),
      streamService: service.forContext(room.context, undefined, sessionRevision),
      onTiming: (stage, ms) => { if (Number.isFinite(ms)) timings[stage] = ms; },
      onProgress: stage => frame({type: 'progress', stage}),
      onDecision: exactText => frame({type: 'preview', exactText})});
    if (decision?.kind !== 'generatedText' || !decision.speechStream) fail('speech_trial_no_answer', 422);
    return {trialId: body.trialId, requestId, dealerId, exactText: decision.exactText, speechStream: decision.speechStream,
      metrics: {modelMs: mode === 'ask' ? timings.text_wait_ms ?? null : null, prepareMs: Math.round(performance.now() - started),
        warmHit: timings.warm_hit === 1, workerReadyMs: timings.worker_ready_ms ?? null, ttsFirstByteMs: timings.tts_first_byte_ms ?? null},
      reservedUsd: reservedMicroUsd(dealerId) / 1e6, remaining: remaining(admin.key)};
  }

  function start(admin, body, requestSignal) {
    sweep();
    if (remaining(admin.key) < 1) fail('speech_trial_limit_reached', 429);
    if (locks.has(body.dealerId)) fail('speech_trial_dealer_busy', 409);
    const trialId = newId(), controller = new AbortController();
    const signal = requestSignal ? AbortSignal.any([controller.signal, requestSignal]) : controller.signal;
    const lock = {trialId, key: admin.key, controller, timer: setTimeout(() => release(body.dealerId, trialId, 'speech_trial_expired'), limits.holdMs)};
    lock.timer.unref?.();
    locks.set(body.dealerId, lock);
    // Counted when it starts, whatever happens next: the limit protects the dealer's paid budget.
    const used = sessions.get(admin.key);
    sessions.set(admin.key, {count: (used?.count ?? 0) + 1, expires: used?.expires ?? now() + limits.sessionMs});
    const encoder = new TextEncoder(), stream = new TransformStream(), writer = stream.writable.getWriter();
    let open = true;
    const frame = value => { if (open) writer.write(encoder.encode(JSON.stringify(value) + '\n')).catch(() => {}); };
    frame({type: 'accepted', trialId, remaining: remaining(admin.key)});
    void (async () => {
      try { frame({type: 'result', ...await run(admin, {...body, trialId}, signal, frame)}); }
      catch (error) {
        const code = signal.aborted ? 'speech_trial_cancelled' : movingSpeechTrialError(error).code;
        release(body.dealerId, trialId, 'speech_trial_failed');
        frame({type: 'error', error: code});
      } finally { open = false; writer.close().catch(() => {}); }
    })();
    return new Response(stream.readable, {status: 200, headers: {...headers, 'Content-Type': 'application/x-ndjson; charset=utf-8'}});
  }

  // The page's end (finished, cancelled or left): stops the attempt if it still runs and frees the dealer.
  function end(admin, trialId) {
    for (const [dealerId, lock] of locks) if (lock.trialId === trialId && lock.key === admin.key) release(dealerId, trialId, 'speech_trial_ended');
    return {ended: true, remaining: remaining(admin.key)};
  }

  return Object.freeze({
    path: MOVING_SPEECH_TRIAL_PATH,
    async handle(request) {
      const url = new URL(request.url);
      if (url.pathname !== MOVING_SPEECH_TRIAL_PATH) return null;
      try {
        if (url.origin !== origin || request.headers.get('sec-fetch-site') === 'cross-site') fail('speech_trial_forbidden', 403);
        if (request.method !== 'POST') fail('speech_trial_method_not_allowed', 405);
        if (url.search || request.headers.get('origin') !== origin) fail('speech_trial_forbidden', 403);
        const admin = await administrator(request);
        const body = await readBody(request);
        if (body.action === 'end') return json(200, end(admin, body.trialId));
        return start(admin, body, request.signal);
      } catch (error) {
        const {code, status} = movingSpeechTrialError(error);
        return json(status, {error: code});
      }
    },
    /** True for the player ids this module gives its streams; the runtime then asks resolveOwner below. */
    owns: playerId => typeof playerId === 'string' && playerId.startsWith(PLAYER_PREFIX),
    /** The stream and rest routes' owner check: the same administrator session that started the trial, or a 401. */
    async resolveOwner(req, playerId) {
      const admin = await administrator(cookieRequest(req?.headers?.cookie)).catch(() => null);
      if (!admin || admin.playerId !== playerId) throw Object.assign(Error('stale_chat_session'), {statusCode: 401});
      return admin.owner;
    },
  });
}
