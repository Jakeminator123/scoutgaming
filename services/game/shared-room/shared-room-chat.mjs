import { dealerPersonaReceipt, normalizeDealerPersonaContext } from '../../../packages/director/engine.mjs';
import { createHash, randomBytes } from 'node:crypto';
import { createChatResponseStream } from '../chat/chat-response-stream.mjs';
import { openClawChat } from '../chat/openclaw-chat.mjs';
import { completeChatWithSpeech } from '../speech/generated/generated-speech-chat.mjs';
import { chatFailureCode } from '../../../packages/presentation/contracts/chat-response.mjs';
import { unsafeChatText } from './shared-room-channel.mjs';
import { CHAT_REACTION_ACCEPT, currentChatReaction } from '../../../packages/presentation/contracts/shared-room-chat-reaction.mjs';
import { BUDGET_LINE_ID, BUDGET_LINE_PAUSE_MS, BUDGET_LINE_REASONS } from '../../../packages/presentation/contracts/budget-line.mjs';

// Shared-room chat: POST /api/shared-room/<roomId>/chat -> OpenClaw text (PR 1) and, for the asker
// only, a speech ticket in result.decision.speechStream (PR 2); speech failure keeps the text.
// Same origin/host/JSON gate as shared-room-command.mjs. The question and the dealer's answer
// go to every socket in the room (shared-room-channel.mjs emitChat); the asker also gets NDJSON.
const requestIdPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/;
const statuses = Object.freeze({ shared_room_invalid_request: 400, shared_room_method_not_allowed: 405,
  shared_room_invalid_origin: 403, shared_room_json_required: 415, shared_room_body_too_large: 413,
  shared_room_chat_not_member: 403, stale_round_revision: 409, shared_room_chat_member_changed: 409, shared_room_chat_busy: 429, shared_room_chat_too_soon: 429,
  shared_room_chat_dealer_unavailable: 503, openclaw_not_configured: 503, product_speech_relay_not_configured: 503,
  shared_room_chat_cancelled: 503, shared_room_chat_memory_changed: 409 });
const fail = code => { throw Object.assign(new Error(code), { code, statusCode: statuses[code] ?? 503 }); };
const digest = value => createHash('sha256').update(value).digest('hex').slice(0, 24);
const routeStages = new Set(['start', 'complete', 'escalate', 'error', 'relay', 'relay-legacy']);
const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store',
  'CDN-Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

/** The round a question belongs to: stable for a whole round, unlike snapshot.version. */
export const sharedRoomChatRound = snapshot => snapshot?.roundId ?? 'window:' + snapshot?.windowId;

/** Mirrors openClawChat's transport choice; null when the environment can answer. */
export function openClawChatReadiness(settings) {
  if (settings?.speechUrl || settings?.speechToken) return settings.speechUrl && settings.speechToken ? null : 'product_speech_relay_not_configured';
  return settings?.baseUrl && settings?.gatewayKey ? null : 'openclaw_not_configured';
}

/** Explicit public status for OpenClaw, built from the client snapshot (already without the hole
 * card). Never spreads the snapshot; room/session ids reach the gateway only as digests.
 * displayName is the player's chosen display name or null (then 'spelaren'), never a login name. */
export function sharedRoomChatStatus({ dealerId, binding, snapshot, persona, displayName = null }) {
  const round = snapshot.round ?? null, hole = round?.phase !== 'settled' ? round?.holeDraw : null;
  const card = value => ({ r: value?.r ?? null, s: value?.s ?? null });
  return {
    ...(persona ? {persona:normalizeDealerPersonaContext(persona)} : {}),
    dealerId, sessionRevision: 's' + digest(binding.sessionId),
    roundRevision: 'r' + digest(binding.roomId + '\n' + sharedRoomChatRound(snapshot)),
    displayName: displayName ?? 'spelaren', roundPhase: snapshot.phase,
    round: round && { phase: round.phase ?? snapshot.phase,
      hands: (round.hands ?? []).map((hand, handIndex) => ({ box: hand.box, handIndex, cards: (hand.cards ?? []).map(card) })),
      dealer: (round.dealer ?? []).filter(value => hole == null || value?.shoeDraw !== hole).map(card) },
    occupiedBoxes: (snapshot.owners ?? []).flatMap((owner, box) => owner ? [box] : []),
    publishedEvents: [], policy: { recordedLines: [], generatedText: true, silence: true, mediaFamilies: [] },
  };
}

function parse(buffer) {
  let value;
  try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer)); } catch { fail('shared_room_invalid_request'); }
  const keys = ['requestId', 'message', 'roundRevision', 'acceptsSpeechStream'];
  // roundRevision (the client's round when it asked) stays accepted for clients already out, but is never compared
  // (10 Nov 2026): a question is no longer refused or dropped because the round or betting window moved. Missing or
  // old, the question is answered the same way.
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))
    || typeof value.requestId !== 'string' || !requestIdPattern.test(value.requestId) || typeof value.message !== 'string'
    || (value.roundRevision !== undefined && (typeof value.roundRevision !== 'string' || !value.roundRevision || value.roundRevision.length > 200))
    || (value.acceptsSpeechStream !== undefined && typeof value.acceptsSpeechStream !== 'boolean')) fail('shared_room_invalid_request');
  const message = value.message.trim().replace(/\r\n?/g, '\n');
  // Control, bidi override/isolate and zero-width characters never reach the room (review fix).
  if (!message || message.length > 1000 || unsafeChatText.test(message)) fail('shared_room_invalid_request');
  return { requestId: value.requestId, message, acceptsSpeechStream: value.acceptsSpeechStream === true };
}

// A code of our own shape (lower-case identifier) or null: the only kind of value the timing line carries about a failure.
const OWN_CODE = /^[a-z][a-z0-9_]{2,80}$/;
const ownCode = value => typeof value === 'string' && OWN_CODE.test(value) ? value : null;
// Public reason for a text-only answer: only application-owned codes, never provider detail.
function speechReason(error) {
  const code = typeof error?.code === 'string' ? error.code : error?.message;
  if (code === 'moving_speech_dealer_unavailable') return code;
  return chatFailureCode(code) === 'chat_failed' ? 'moving_speech_unavailable' : code;
}

/** PR 2: the speech path for this room's dealer, mirroring the solo /chat choice. Moving lipsync
 * on the bank's rest frame when the dealer has a lane (room context, never a deal presentationVersion),
 * else the still-image stream. Null service plus a reason means the answer stays text-only. */
async function selectSpeech(ports, context, sessionRevision, {request, service} = {}) {
  const { movingSpeech, speechStream, dealerSpeech, stillSpeechDisabled, roomEvidence } = ports ?? {};
  try {
    if (await dealerSpeech?.requested?.(context.dealerId) !== true) return { reason: 'generated_speech_profile_not_enabled' };
    if (movingSpeech?.supports?.(context.dealerId) && context.presentationContext?.dealerId === context.dealerId) {
      const playback = context.persona && typeof service?.acknowledgeDealerPlayback === 'function' ? {
        // The published persona revision; an automatic persona's table language is bound by configVersion.
        playbackScope: {operatorId:context.binding.operatorId,configVersion:context.snapshot.configVersion,personaRevision:context.playbackPersonaRevision??context.persona.revision},
        // The room broadcast outlives the asker's completed HTTP response. Keep
        // only its cookie for fresh authentication, never its spent abort signal.
        onPlayed: evidence => service.acknowledgeDealerPlayback({request:Object.freeze({headers:new Headers(request.headers)}),
          playerId:context.binding.actorId,roomId:context.binding.roomId,presentationContext:context.presentationContext,
          expected:{configVersion:context.snapshot.configVersion},evidence}),
      } : {};
      // The answer's own publication reader: the room's window config, captured once at admission.
      const evidence = typeof roomEvidence === 'function'
        ? roomEvidence({ presentationContext: context.presentationContext, operatorId: context.binding.operatorId }) : undefined;
      return { service: movingSpeech.forContext(context.presentationContext, undefined, sessionRevision, { room: true, ...playback, ...(evidence ? { evidence } : {}) }) };
    }
    // A moving dealer whose bank is verifying or rejected stays text-only, never still-image speech.
    if (movingSpeech?.withholds?.(context.dealerId) === true) return { reason: 'moving_speech_dealer_unavailable' };
    if (typeof speechStream?.prepare === 'function') return { service: speechStream };
    return { reason: stillSpeechDisabled ? 'generated_speech_still_not_configured' : 'moving_speech_dealer_unavailable' };
  } catch (error) { return { reason: speechReason(error) }; }
}

function readBody(req, res, maxBytes) {
  const length = req.headers['content-length'];
  if (length !== undefined && (!/^\d+$/.test(length) || Number(length) > maxBytes)) {
    res.shouldKeepAlive = false; req.resume();
    return Promise.reject(Object.assign(new Error('x'), { code: /^\d+$/.test(length) ? 'shared_room_body_too_large' : 'shared_room_invalid_request' }));
  }
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    const done = (settle, value) => { req.off('data', data); req.off('end', end); req.off('error', error); req.off('close', error); settle(value); };
    const data = chunk => {
      size += chunk.length; chunks.push(chunk);
      if (size > maxBytes) { res.shouldKeepAlive = false; req.resume(); done(reject, Object.assign(new Error('x'), { code: 'shared_room_body_too_large' })); }
    };
    const end = () => done(resolve, Buffer.concat(chunks));
    const error = () => done(reject, Object.assign(new Error('x'), { code: 'shared_room_invalid_request' }));
    // A client that disconnects mid-body ends with close, not end: never leave this read pending.
    req.on('data', data); req.once('end', end); req.once('error', error); req.once('close', error);
  });
}

function rejection(error, aborted) {
  if (aborted || error?.name === 'AbortError') return [503, 'shared_room_chat_cancelled'];
  if (Object.hasOwn(statuses, error?.code)) return [statuses[error.code], error.code];
  if (error?.statusCode === 401) return [401, 'shared_room_authentication_required'];
  if (error?.statusCode === 403) return [403, 'shared_room_forbidden'];
  // OpenClaw/Director codes (stale_openclaw_speech_choice, product_speech_timeout, ...) are already public.
  if (typeof error?.code === 'string' && /^(?:openclaw|product_speech|stale_openclaw|invalid_openclaw|disallowed_openclaw)_[a-z0-9_]{1,48}$/.test(error.code)
    && Number.isInteger(error.statusCode) && error.statusCode >= 400 && error.statusCode < 600) return [error.statusCode, error.code];
  return [503, 'shared_room_chat_unavailable'];
}

export function createSharedRoomChat({ service, origin, engineOrigin = origin, settingsProvider = null, decide = openClawChat,
  fetchImpl = fetch, now = Date.now, cooldownMs = 10000, maxBodyBytes = 8192, speech: speechPorts = null, react = null, reactionWaitMs = 4000,
  onTiming = null, memory = null, playerName = null, onMemoryProblem = null, timingWaitMs = 330000, poolPressure = null, budgetLinePauseMs = BUDGET_LINE_PAUSE_MS } = {}) {
  const exact = value => { try { return new URL(value).origin === value; } catch { return false; } };
  if (!exact(origin) || !exact(engineOrigin) || typeof service?.chatMember !== 'function' || typeof service?.chatContext !== 'function' || typeof service?.emitChat !== 'function'
    || !Number.isSafeInteger(reactionWaitMs) || reactionWaitMs < 0 || reactionWaitMs > 30000
    || !Number.isSafeInteger(timingWaitMs) || timingWaitMs < 0 || timingWaitMs > 600000
    || typeof decide !== 'function' || (settingsProvider !== null && typeof settingsProvider !== 'function')
    || (speechPorts !== null && typeof speechPorts !== 'function') || (react !== null && typeof react !== 'function') || (onTiming !== null && typeof onTiming !== 'function')
    || (memory !== null && ['begin', 'conversation', 'current', 'remember'].some(key => typeof memory[key] !== 'function'))
    || (playerName !== null && typeof playerName !== 'function') || (onMemoryProblem !== null && typeof onMemoryProblem !== 'function')
    || (poolPressure !== null && typeof poolPressure?.open !== 'function') || !Number.isSafeInteger(budgetLinePauseMs) || budgetLinePauseMs < 0) {
    throw new TypeError('Explicit shared room chat service and origins required');
  }
  const origins = new Set([origin, engineOrigin]), limits = new Map(), open = new Set();
  // owner -> the speech of that member's newest question. A newer question stops an older one's speech preparation
  // without failing its text, and an older question's late cleanup never cancels the newer question's speech.
  const speaking = new Map();
  // Chat memory (6 Nov 2026): history lives in the engine's Postgres (player_chat_memory, 30 replies,
  // 8000 characters, 30 days from last use), keyed by company, player and dealer, never by
  // configVersion or persona: it survives hands, reconnects, publications and deploys. A memory
  // failure never fails the question: the dealer answers without history and one closed code is logged.
  const memoryProblem = error => {
    const code = typeof error?.code === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(error.code) ? error.code : 'memory_unavailable';
    if (onMemoryProblem) try { onMemoryProblem(code); } catch {}
    return null;
  };
  let settings = settingsProvider;
  const remember = (map, key, value) => { map.delete(key); map.set(key, value); if (map.size > 4096) map.delete(map.keys().next().value); };
  // Smet slut (Jakob 11 Nov 2026): an answer whose speech the budget refused (BUDGET_LINE_REASONS, the server's own codes)
  // has the room play the dealer's recorded line for it, at most once per table and budgetLinePauseMs however many
  // questions are asked. The room's frozen package names the clip; without one nothing is sent (shared-room-service.mjs).
  const budgetLines = new Map();
  const budgetLine = (roomId, configVersion) => {
    const at = now(), last = budgetLines.get(roomId);
    if (typeof service.emitRecordedLine !== 'function' || (last !== undefined && at - last < budgetLinePauseMs)) return;
    remember(budgetLines, roomId, at);
    void Promise.resolve().then(() => service.emitRecordedLine(roomId, { line: BUDGET_LINE_ID, configVersion })).catch(() => {});
  };
  // speech() is read per request: server.mjs creates the speech services after the room service.
  const cancelSpeech = (ports, owner) => {
    for (const port of [ports?.speechStream, ports?.movingSpeech]) {
      try { void Promise.resolve(port?.cancelOwner?.(owner)).catch(() => {}); } catch {}
    }
  };
  async function handle(req, res, { roomId, url } = {}) {
    const controller = new AbortController(), signal = controller.signal;
    const disconnected = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', disconnected); open.add(controller);
    const stream = createChatResponseStream(res, { signal });
    // shared: the answer's speech reached another session at the table (emitSpeech returned and issued at least one
    // other ticket). From then on it is the table's, not the asker's.
    let limit, owner, ports, delivered = false, shared = false, reactionPromise, releaseReaction, memoryTurn = null, memorySettled = false, settleMemory = () => {};
    const speech = { controller: new AbortController() }, newest = () => owner !== undefined && speaking.get(owner) === speech;
    // Chat latency (6 Nov 2026): one closed log line per delivered answer (9 Nov 2026: and per admitted question that
    // failed) splits its time by step; durations and closed labels only, never text, ids or provider detail. Steps
    // that did not run are absent.
    // Parallel speech (7 Nov 2026): prewarmMs is the GPU job's admission and submit while the model answers;
    // workerReadyMs, ttsFirstByteMs and firstFrameMs count from the question's arrival; warmHit: the answer used the prewarm;
    // ttsStartedBeforeReady: voice was paid for before the worker had attested (a warm worker only). reserveWarm (10 Nov
    // 2026): the admission saw a running worker and reserved the warm amount. roundChanged (10 Nov 2026): the round or
    // betting window at the check before the text was not the question's, and the answer went out anyway. The line
    // reaches the platform log (ops/cloud/child-diagnostics.mjs, its own cap of 300 per process).
    const started = performance.now(), timing = {};
    // poolWaitingMax (10 Nov 2026): the most queries waiting for a connection of the engine's pool from the question to
    // the line (storage/pool-pressure.mjs); absent without a pool sampler. The window closes once, at the latest when
    // the handler ends without a line still to come.
    let closePool = onTiming && poolPressure ? poolPressure.open() : null, poolWaitingMax = null, lineDeferred = false;
    const poolField = () => {
      if (closePool) { try { poolWaitingMax = closePool(); } catch {} closePool = null; }
      return Number.isSafeInteger(poolWaitingMax) && poolWaitingMax >= 0 ? { poolWaitingMax } : {};
    };
    let speechSettled; const speechDone = new Promise(resolve => { speechSettled = resolve; });
    const since = () => Math.round(performance.now() - started);
    const speechTiming = (stage, ms) => {
      if (stage === 'prewarm_ms' && Number.isSafeInteger(ms) && ms >= 0) timing.prewarmMs = ms;
      else if (stage === 'warm_hit') timing.warmHit = ms === 1;
      else if (stage === 'reserve_warm') timing.reserveWarm = ms === 1;
      else if (stage === 'tts_started_before_ready') timing.ttsStartedBeforeReady = ms === 1;
      else if (stage === 'worker_ready_ms') timing.workerReadyMs ??= since();
      else if (stage === 'tts_first_byte_ms') timing.ttsFirstByteMs ??= since();
      else if (stage === 'first_frame_ms') { timing.firstFrameMs ??= since(); speechSettled(); }
      else if (stage === 'speech_end_ms') speechSettled();
    };
    const timed = async (step, work) => { const at = performance.now(); try { return await work(); } finally { timing[step] = Math.round(performance.now() - at); } };
    // Model route (9 Nov 2026): routeStage is the last closed stage (complete, escalate, error; relay through the
    // Director, relay-legacy when an older Director refused the one-pass flag and may have escalated); escalated
    // is known for complete and relay; requestedModel is the model id asked for ('gateway-default' via the relay).
    const routed = entry => {
      if (!routeStages.has(entry?.stage)) return;
      timing.routeStage = entry.stage;
      if (entry.stage === 'escalate') timing.escalated = true;
      else if (entry.stage === 'complete' || entry.stage === 'relay') timing.escalated ??= false;
      if (typeof entry.requestedModel === 'string' && /^[a-z0-9][a-z0-9.-]{0,47}$/.test(entry.requestedModel)) timing.requestedModel = entry.requestedModel;
    };
    // The answer waits for its reaction only while a matched player phrase can still choose the clip.
    const reactionHold = new Promise(resolve => { releaseReaction = resolve; });
    try {
      if (req.method !== 'POST') fail('shared_room_method_not_allowed');
      const h = req.headers;
      if (!url || !origins.has(url.origin) || h.host !== url.host || h.origin !== origin
        || ['authorization', 'upgrade', 'sec-websocket-protocol', 'x-worker-id'].some(name => Object.hasOwn(h, name))) fail('shared_room_invalid_origin');
      if (!/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/i.test(h['content-type'] ?? '')
        || ![undefined, 'identity'].includes(h['content-encoding'])) fail('shared_room_json_required');
      const input = parse(await readBody(req, res, maxBodyBytes));
      input.acceptsReactions = req.headers.accept === CHAT_REACTION_ACCEPT;
      // The access port reads only the session cookie, as for the room socket.
      const request = Object.freeze({ headers: new Headers(typeof h.cookie === 'string' ? { cookie: h.cookie } : {}), signal });
      // Review fix: authorization, membership, keys and the rate limit come first and take no
      // SQL lock; only an admitted question reaches the locked read (room, player row, audit lock).
      const member = await timed('memberMs', () => service.chatMember(request, { roomId, signal }));
      const actorId = member.binding.actorId;
      if (member.snapshot.me?.active !== true) fail('shared_room_chat_not_member');
      settings ??= (await import('../chat/director-settings.mjs')).readSettings;
      const missing = openClawChatReadiness(settings());
      if (missing) fail(missing);
      // One open question per actor, and cooldownMs between questions.
      const at = now(), prior = limits.get(actorId);
      if (prior?.open) fail('shared_room_chat_busy');
      if (prior && at - prior.last < cooldownMs) fail('shared_room_chat_too_soon');
      limit = { open: true, last: at }; remember(limits, actorId, limit);
      const context = await timed('contextMs', () => service.chatContext(request, { roomId, signal }));
      const { snapshot } = context;
      if (context.binding.actorId !== actorId || snapshot.me?.active !== true) fail('shared_room_chat_not_member');
      if (typeof context.dealerId !== 'string' || !context.dealerId) fail('shared_room_chat_dealer_unavailable');
      // Line ids are the server's, never the client's requestId (not unique in a room): q-/a- of one
      // random thread id. The WS frame and the asker's NDJSON carry the same ids for deduplication.
      const thread = randomBytes(12).toString('hex'), questionLineId = 'q-' + thread, lineId = 'a-' + thread;
      // A new question supersedes this member's earlier, possibly still playing, answer.
      owner = context.binding.sessionId; ports = speechPorts?.() ?? null;
      speaking.get(owner)?.controller.abort(); cancelSpeech(ports, owner); speaking.set(owner, speech);
      const status = sharedRoomChatStatus(context);
      const seat = Number.isSafeInteger(snapshot.me.seats?.[0]) ? snapshot.me.seats[0] + 1 : null;
      service.emitChat(roomId, { lineId: questionLineId, requestId: input.requestId, actorId, seat, text: input.message, at });
      stream.frame({ type: 'progress', stage: 'text', elapsedMs: 0 });
      const profileReceipt=context.persona?dealerPersonaReceipt(context.persona):null;
      // The asker's own memory: company (the room's operator), player and dealer. Another player or
      // another company's table never shares it. The ledger id is the server's thread, not the client's.
      const memoryScope = { playerId: actorId, dealerId: context.dealerId, operatorId: context.binding.operatorId };
      const memoryRequestId = 'room-' + thread;
      let history = [], conversation = null;
      // Faster text (9 Nov 2026): after the locked read, speech selection and the memory steps run side by side, and
      // the display name, the turn reservation and the fact read run side by side within memory. The GPU prewarm
      // starts as soon as the speech path is known (completeChatWithSpeech below), while memory may still be
      // reading; only the model call waits for memory. None of these steps takes the room lock.
      const memoryReady = timed('memoryMs', async () => {
        const named = playerName ? Promise.resolve().then(() => playerName(context.binding)).catch(() => null) : null;
        const begun = memory ? Promise.resolve().then(() => memory.begin(memoryScope, { requestId: memoryRequestId, message: input.message })).catch(memoryProblem) : null;
        // Fact memory for a dealer with a persona in the status (registered, saved in Admin or automatic). Read beside
        // the reservation, used only with it: no turn, no facts and no second problem code.
        const facts = memory && status.persona ? Promise.resolve().then(() => memory.conversation(memoryScope)).then(value => ({ value }), error => ({ error })) : null;
        const [name, turn, read] = await Promise.all([named, begun, facts]);
        if (playerName) status.displayName = name ?? 'spelaren';
        memoryTurn = turn ?? null;
        if (memoryTurn) history = memoryTurn.history;
        if (memoryTurn && read) conversation = read.error ? memoryProblem(read.error) : read.value;
        if (conversation) status.conversationMemory = conversation.context;
      });
      // Never an unhandled rejection when the question fails before the model awaits memory.
      memoryReady.catch(() => {});
      // Once per question: commit after publication (or silence), otherwise fail/cancel the reservation.
      // Never awaited by the answer. A reservation still being made when the question fails is settled once it exists.
      // Fact extraction follows a committed turn for a dealer with a persona.
      settleMemory = result => {
        if (memorySettled) return;
        memorySettled = true;
        // Read now: the finally below aborts the controller of every undelivered question.
        const cancelled = signal.aborted;
        void memoryReady.catch(() => {}).then(() => {
          const turn = memoryTurn;
          if (!turn) return;
          return Promise.resolve().then(() => result ? turn.commit(result) : cancelled ? turn.cancel() : turn.fail())
            .then(() => { if (result && status.persona) return memory.remember(memoryScope, memoryRequestId, input.message); });
        }).catch(memoryProblem);
      };
      const selected = input.acceptsSpeechStream ? await timed('speechSelectMs', () => selectSpeech(ports, context, status.sessionRevision, {request,service})) : {};
      // The question and its text answer are for this member and this table only (review fix: the room lock is
      // global, pg_advisory_xact_lock in studio-registry). 'start' reuses the locked read above; only the publication
      // check after the answer locks again. Until the text reaches the room (onDecision), every read (the prewarm's
      // speech checks included) needs the asker active at the table with the same binding, and the check before the
      // text also the question's dealer, config, presentation context and persona; anything else fails the question
      // with stale_round_revision (the code clients already out know: "Skicka frågan igen").
      // 10 Nov 2026 (late): the round is no longer one of them. A question asked a few seconds before a deal lost its
      // answer (the model takes 2-5 s, a betting window 20 s); a round or betting window that moved before the text now
      // keeps the answer, which the model gave from the state the question was asked in (timing line: roundChanged).
      // 10 Nov 2026: from onDecision on, the speech is the table's. A new round or betting window, or the asker no
      // longer active (seat released), no longer stops its preparation or stream: an answer takes 10-60 s and a round
      // or a seatless seat (about 90 s) is often shorter. Speech checks ('speech', chatMember without SQL locks) then
      // still compare actor, session, operator and room (shared_room_chat_member_changed): a revoked or replaced
      // session ends it. A dealer, publication or persona change is the runtime's (evidence and assertFresh); a newer
      // question of this member, nobody listening and the speech's own bounds end it there too. readOwner reports
      // the binding of the latest read (same player-<sha256>).
      let latest = context, published = null;
      const readStatus = async stage => {
        if (stage === 'start') return latest;
        const after = stage === 'answer' ? await timed('answerCheckMs', () => service.chatContext(request, { roomId, signal })) : await service.chatMember(request, { roomId, signal });
        latest = after;
        const member = after.binding.actorId === actorId && after.binding.sessionId === owner
          && after.binding.operatorId === context.binding.operatorId && after.binding.roomId === context.binding.roomId;
        if (stage === 'speech' && published !== null) {
          if (!member) fail('shared_room_chat_member_changed');
          return after;
        }
        if (!member || after.snapshot.me?.active !== true
          || (stage === 'answer' && (after.dealerId !== context.dealerId || after.snapshot.configVersion !== snapshot.configVersion
            || JSON.stringify(after.presentationContext) !== JSON.stringify(context.presentationContext)
            || (after.persona?dealerPersonaReceipt(after.persona):null)!==profileReceipt))) fail('stale_round_revision');
        // Forget or a corrected fact during the question wins: the answer is not published.
        if (stage === 'answer' && conversation && !(await memory.current(memoryScope, conversation).catch(() => false))) fail('shared_room_chat_memory_changed');
        if (stage === 'answer' && sharedRoomChatRound(after.snapshot) !== sharedRoomChatRound(snapshot)) timing.roundChanged = true;
        return after;
      };
      let speechStarted = null;
      let decision;
      try {
        // history is filled by memory, which the model call (decide below) awaits; the prewarm needs only the request id.
        decision = await completeChatWithSpeech({ request: { requestId: input.requestId, message: input.message, history: [] },
          status, owner, playerId: actorId, signal: AbortSignal.any([signal, speech.controller.signal]), readOwner: async () => latest.binding.sessionId, readStatus,
          streamService: selected.service ?? null, onTiming: speechTiming,
          onProgress: stage => {
            if (stage === 'video-queue') { speechStarted = performance.now(); stream.frame({ type: 'progress', stage, elapsedMs: Math.max(0, now() - at) }); }
            else if (stage === 'ready' && speechStarted !== null) timing.speechMs = Math.round(performance.now() - speechStarted);
          },
          // One model pass per table line (9 Nov 2026): escalate false keeps the Director's speech-pass model and
          // never escalates to its deep model. The model id is the Director's choice (OPENCLAW_SPEECH_ROUTING, Admin ›
          // Modeller), as before; routing entries become closed fields of the timing line.
          decide: async (value, state) => {
            await memoryReady;
            if (signal.aborted) fail('shared_room_chat_cancelled');
            return timed('modelMs', () => decide({ ...value, history: history.map(turn => ({ ...turn })) }, state, { settingsProvider: settings,
              escalate: false, onRouting: routed,
              fetchImpl: (target, options = {}) => fetchImpl(target, { ...options, signal: options.signal ? AbortSignal.any([signal, options.signal]) : signal }) }));
          },
          onDecision: text => {
            published = text;
            // The question is answered: this member may ask again (cooldown permitting) while the answer is spoken.
            // A new question cancels this answer's speech as before.
            limit.open = false;
            stream.frame({ type: 'preview', exactText: text });
            service.emitChat(roomId, { lineId, requestId: input.requestId, actorId: null, seat: null, text, at: now() });
            // The answer reached the room: only the asker's own row is written, off the answer's path.
            settleMemory({ kind: 'generatedText', exactText: text });
            // One server-owned observation, never one model call per listener.
            if (input.acceptsReactions && react && !reactionPromise) reactionPromise = Promise.resolve().then(() => react({
              request, context, questionLineId, message: input.message, reply: text, signal, onNoPhrase: () => releaseReaction(),
            })).catch(() => null);
          } });
      } catch (error) {
        // Text already reached the room: speech failure (busy, no bank, endpoint) never fails the answer.
        if (published === null || signal.aborted) throw error;
        if (newest()) cancelSpeech(ports, owner);
        selected.reason = speechReason(error);
        // For the timing line only (11 Nov 2026): the failure's own code and, when the lane did not admit, why.
        selected.cause = ownCode(typeof error?.code === 'string' ? error.code : error?.message);
        selected.detail = ownCode(error?.driftReason);
        if (BUDGET_LINE_REASONS.includes(selected.reason)) budgetLine(roomId, snapshot.configVersion);
        decision = { kind: 'generatedText', exactText: published };
      }
      if (signal.aborted) fail('shared_room_chat_cancelled');
      const text = decision?.kind === 'generatedText' && typeof decision.exactText === 'string' ? decision.exactText : null;
      // Silence stores the question without a fabricated answer, as on the solo table.
      if (!text) settleMemory({ kind: 'silence' });
      const speechStream = text && decision.speechStream ? decision.speechStream : null;
      // PR 4: everyone at the table hears and sees the answer, as soon as its descriptor exists (7 Nov 2026: before the
      // reaction wait and the asker's result; the client plays one descriptor per answer line). Each room socket gets its
      // own ticket for the one GPU session (moving-speech-room-relay.mjs). A listener's freshness is its own unlocked
      // chatMember read at redemption: no locked read per listener or chunk, so a spoken answer keeps its two locked reads.
      // The listener is a member at this table now (active, same session, operator and room); the round is not compared
      // (10 Nov 2026: the speech is the table's, a round that began meanwhile does not keep it from the others).
      if (speechStream?.kind === 'moving-speech-stream' && typeof selected.service?.issue === 'function' && typeof service.emitSpeech === 'function') {
        const fresh = recipient => async req => {
          const cookie = req?.headers?.cookie;
          const after = await service.chatMember(Object.freeze({ headers: new Headers(typeof cookie === 'string' ? { cookie } : {}), signal: AbortSignal.timeout(5000) }), { roomId });
          if (after.binding.actorId !== recipient.playerId || after.binding.sessionId !== recipient.owner
            || after.binding.operatorId !== context.binding.operatorId || after.binding.roomId !== context.binding.roomId) fail('shared_room_chat_member_changed');
          // The asker's own socket ticket follows the asker's rule after the text (review of #1264): a seat released while the
          // GPU prepared does not silence the asker, who would otherwise get text only while the speech is paid for.
          const asker = recipient.owner === owner && recipient.playerId === actorId;
          if (!asker && after.snapshot.me?.active !== true) fail('shared_room_chat_not_member');
        };
        // Review fix (8 Nov 2026): the speech is the table's only once emitSpeech returned and at least one socket of
        // another session got its own ticket. A throwing emit or a lone asker keeps the asker's cleanup, so closing
        // the tab still stops paid GPU speech nobody else hears.
        let others = 0;
        try {
          service.emitSpeech(roomId, { lineId, requestId: input.requestId, text, at: now() }, recipient => {
            const issued = selected.service.issue(speechStream, { ...recipient, check: fresh(recipient) });
            if (issued && recipient?.owner !== owner) others++;
            return issued;
          });
          shared = others > 0;
        } catch {}
      }
      const confirmReaction = async value => {
        if (!value) return null;
        try {
          const fresh = await readStatus('reaction');
          return fresh.binding.packageRevision === context.binding.packageRevision
            && currentChatReaction(value, fresh.snapshot, context.presentationContext, now()) ? value : null;
        } catch { return null; }
      };
      // The answer and its speech wait at most reactionWaitMs for the optional reaction, and only while a matched
      // player phrase can still choose its clip. Once the reaction goes to the model's advice (no phrase matched,
      // 6 Nov 2026: 1.5–3.2 s that every answer waited for), the answer goes. A slower reaction is confirmed
      // against a fresh read and sent to the room's sockets (the asker's included) after the answer.
      let reaction = null, lateReaction = null;
      if (reactionPromise) await timed('reactionWaitMs', async () => {
        let timer;
        const settled = await Promise.race([reactionPromise.then(value => ({ value })), reactionHold.then(() => null),
          new Promise(resolve => { timer = setTimeout(resolve, reactionWaitMs, null); })]);
        clearTimeout(timer);
        if (settled) reaction = await confirmReaction(settled.value); else lateReaction = reactionPromise;
      });
      if (signal.aborted) fail('shared_room_chat_cancelled');
      stream.frame({ type: 'result', decision: { kind: text ? 'generatedText' : 'silence', requestId: input.requestId,
        dealerId: context.dealerId, questionLineId, ...(text ? { exactText: text, lineId } : {}),
        ...(reaction ? { reaction } : {}),
        ...(speechStream ? { visualMode: decision.visualMode, speechStream } : {}) },
        ...(text && input.acceptsSpeechStream && !speechStream ? { speech: 'text-only', reason: selected.reason ?? 'moving_speech_unavailable' } : {}) });
      delivered = true;
      res.end();
      if (onTiming) {
        // speechReason, speechDetail (11 Nov 2026): why a spoken answer became text only (the failure's own code, else
        // the public reason) and, when the lane did not admit, the drift controller's sub-reason. Codes of our own only.
        const textOnly = !speechStream && text && input.acceptsSpeechStream;
        const why = textOnly ? ownCode(selected.cause ?? selected.reason) : null, detail = textOnly ? ownCode(selected.detail) : null;
        const summary = { totalMs: Math.round(performance.now() - started),
          ...(why ? { speechReason: why } : {}), ...(detail ? { speechDetail: detail } : {}),
          speech: speechStream ? 'stream' : text && input.acceptsSpeechStream ? 'text-only' : 'none',
          reaction: reaction ? 'with-answer' : lateReaction ? 'after-answer' : reactionPromise ? 'none' : 'not-requested' };
        const log = () => { try { onTiming({ ...timing, ...summary, ...poolField() }); } catch {} };
        // A moving answer's line waits for its first frame (or the end of its speech), bounded by a cold start.
        if (speechStream?.kind === 'moving-speech-stream') {
          lineDeferred = true;
          let timer; void Promise.race([speechDone, new Promise(resolve => { timer = setTimeout(resolve, timingWaitMs); timer.unref?.(); })])
            .then(() => { clearTimeout(timer); log(); });
        } else log();
      }
      if (reaction) { try { service.emitReaction?.(roomId, reaction); } catch {} }
      else if (lateReaction) void lateReaction.then(confirmReaction).then(value => { if (value) service.emitReaction?.(roomId, value); }).catch(() => {});
    } catch (error) {
      settleMemory(null);
      // Review fix (8 Nov 2026): the asker closing the tab during the reaction wait no longer cuts the table's
      // started speech. Only a new question from this member (or the speech's own bounds) ends shared speech.
      if (owner && !delivered && !shared && newest()) cancelSpeech(ports, owner);
      const [status, code] = rejection(error, signal.aborted);
      // An admitted question that fails (product_speech_timeout, a stale round, a cancelled tab) still writes its
      // timing line with the steps it reached, modelMs included, and the public code: slow answers stay visible.
      if (onTiming && limit && !delivered) { try { onTiming({ ...timing, totalMs: Math.round(performance.now() - started), error: code, ...poolField() }); } catch {} }
      if (res.destroyed) return;
      if (res.headersSent) { stream.frame({ type: 'error', error: code }); res.end(); return; }
      res.writeHead(status, headers); res.end(JSON.stringify({ error: code }));
    } finally {
      if (!lineDeferred) poolField(); // No line still to come: the pool window never outlives the handler.
      if (!delivered) controller.abort(); // Cancels optional work if text/speech failed first.
      if (limit) limit.open = false;
      if (newest()) speaking.delete(owner);
      open.delete(controller);
      stream.close(); res.removeListener('close', disconnected);
    }
  }
  // Shutdown: abort open questions; their speech preparation follows the request signal.
  handle.close = () => { for (const controller of open) controller.abort(); };
  return handle;
}
