import { randomBytes } from 'node:crypto';
import { createRoomDealReservations, committedOpeningTakeKey, openingSpeechCue, predictOpeningEvents } from '../speech/moving/moving-speech-deal-plan.mjs';
import { unsafeChatText } from './shared-room-channel.mjs';

// PR E (tal under given, 9 Nov 2026). Jakob 8 Nov about Maud: "Hon ska röra på munnen när hon pratar, medan hon delar
// ut." The shared table's opening line is generated for the players at the table and said over the opening deal,
// instead of the baked goodluck line before it.
//
// One line per room and round (the betting window). At the round's first bet the server first asks, for free, whether
// the dealer's published material can carry a line over the opening the table will deal (speech.plannable, 10 Nov
// 2026); only then it asks for the text (short, personal: the players' names, at most about eight words, the dealer's
// persona) and prewarms the GPU at the same time.
// When the text exists it is rendered against the opening the table will deal (predictOpeningEvents from the boxed
// seats, the room's frozen context and the bank's source set; the speech port runs prepareMovingDealPlan), with
// Emil's cue (openingSpeechCue). At the committed start resolve() decides once: the line is ready and was rendered for
// exactly these takes, so the start's goodluck step becomes speak-moving; otherwise goodluck plays as before and the
// line is dropped. The deal never waits for the line.
//
// Ports (all optional work stays behind them; nothing here calls a provider directly):
// - requestLine({roomId, roundKey, requestId, dealerId, names, language, status, signal}) -> text | null
// - speech.plannable({roomId, roundKey, requestId, dealerId, context, operatorId, receipt, cueFor, signal})
//     -> {takeKey, cue}, optional: plans the line over the predicted opening exactly as prepare will (the same receipt
//     and cueFor), reading only the room's publication and the dealer's bank: nothing is admitted, journalled, reserved
//     or sent to a provider. It rejects with the plan's code when the material cannot carry the line; a STRUCTURAL
//     code drops the line and pauses the room before anything paid has started. Any other failure (a read error, a
//     timeout after planCheckMs, an unsupported dealer) decides nothing: the round goes on as without the port.
// - speech.prewarm({roomId, roundKey, requestId, dealerId, context, operatorId, signal}) -> Promise<boolean>; signal aborts
//     a submitted job once the line is dropped.
// - speech.prepare({roomId, roundKey, requestId, dealerId, context, operatorId, text, receipt, cueFor, reservation, signal})
//     -> {descriptor: {id}, takeKey, cue}: renders the line over the planned opening (receipt: {version, payload} of
//     the predicted events), the mouth map from cue.frame and cue.silenceMs of silence before the voice, so speech
//     frame k is plan frame k. reservation.assertCurrent() throws once the plan no longer holds (drop late packets).
// - speech.issue(descriptor, recipient) -> per-socket descriptor | null; speech.discard({roomId, requestId, descriptor})
// - speech.buffer(descriptor, recipient) -> per-socket descriptor | null, optional (förbuffring, 11 Nov 2026): a ticket
//     for a line that is rendered but not yet committed to a start. The browser redeems it at once and buffers the line,
//     so the start plays it from its first frame however soon the first card comes. Such a ticket never counts as
//     someone hearing the line: the line, its GPU job and its lifetime are exactly as without it (the start decides).
// - onOpening({roomId, ver, speechId, issue, discard}): the start carries the line; hand each socket its ticket, and
//     discard() stops the buffered line when no socket got one.
// operatorId is the room's operator from describe (the room's publication is read with it); null when not described.
// In the engine the speech port is the moving runtime's forRoomOpening (moving-speech-runtime.mjs), wired in server.mjs.
const WORDS = 10, CHARS = 80, TEXT_MS = 20000, LINE_MS = 120000, MAX_RENDERS = 2, FINISHED = 256;
// The free check before the prewarm reads the room's publication and the bank's rows (about 1 s in production). It
// runs before the text is asked for, so it is bounded: a slow read never costs the line its betting window.
const PLAN_CHECK_MS = 4000;
const HEX64 = /^[a-f0-9]{64}$/, HEX32 = /^[a-f0-9]{32}$/;
// A line that failed because the dealer's published material cannot carry it (the opening's exact takes are not
// published or not in the bank, the plan cannot be chained). The next round would fail the same way, and every
// failed line prewarms a GPU job and then cancels it at the provider, which restarts the worker: production
// 10 Nov 2026 showed moving_deal_exact_video_missing on every round of Maud's table and the chat answer after each
// round as a cold start (66 s). Such a room asks for no line for PAUSE_MS; a new publication is picked up after it.
// Transient codes (a changed plan, a busy lane, a late line) never pause.
// Later the same day: the first round of each pause still paid (a prewarmed job cancelled at the provider, the lane
// taken, so a question asked 0.4 s after the round's first bet got text only). start() now asks speech.plannable
// first, so such a line is dropped with the same code and the same pause before any job exists.
export const OPENING_LINE_PAUSE_MS = 3600000;
// geometry_changed: the shoe transition and the takes differ in key, framing or source fit (prepareMovingDealPlan); the
// same clips are chosen next round.
const STRUCTURAL = /^moving_deal_(?:exact_video_missing|source_mismatch|geometry_changed|pose_variant_missing|pose_chain_invalid|inventory_missing|instructions_invalid|instructions|context|opening_required|empty|too_long|cue)$/;

/** The line as it may be said: trimmed, one short sentence, never control or bidi characters. */
export function openingLineText(value, { maxWords = WORDS, maxChars = CHARS } = {}) {
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(/\s+/g, ' ');
  if (!text || text.length > maxChars || unsafeChatText.test(text) || text.split(' ').length > maxWords) return null;
  return text;
}

/** The question the dealer answers with the opening line. names: the players' chosen display names at the table. */
export function openingLinePrompt({ names = [], language = 'sv' } = {}) {
  const list = [...new Set(names.filter(name => typeof name === 'string' && name.trim()).map(name => name.trim()))].slice(0, 7);
  const who = list.length ? list.join(', ') : null;
  return language === 'en'
    ? `The cards are about to be dealt. Say one short, personal good-luck line to ${who ?? 'the players'}`
      + `${who ? ', using their names' : ''}, at most eight words, in your own voice. Example: "Good luck, ${list[0] ?? 'everyone'}!"`
    : `Du ska precis dela ut korten. Säg en kort, personlig lyckönskning till ${who ?? 'spelarna'}`
      + `${who ? ' med deras namn' : ''}, högst åtta ord, med din egen röst. Exempel: "Lycka till, ${list[0] ?? 'allihop'}!"`;
}

/** The first sentence of a longer answer, when that alone is a sayable line; else null. */
export function openingLineFirstSentence(value) {
  if (typeof value !== 'string') return null;
  const first = /^[^.!?…]*[.!?…]+/.exec(value.trim())?.[0] ?? null;
  return first && first.trim() !== value.trim() ? openingLineText(first) : null;
}

/** The line the dealer says when the model gave none she can say: the prompt's own example. One player is named. */
export function openingLineFallback({ names = [], language = 'sv' } = {}) {
  const list = [...new Set(names.filter(name => typeof name === 'string' && name.trim()).map(name => name.trim()))];
  const en = language === 'en', generic = en ? 'Good luck, everyone!' : 'Lycka till, allihop!';
  if (list.length !== 1) return generic;
  return openingLineText(en ? `Good luck, ${list[0]}!` : `Lycka till, ${list[0]}!`, { maxWords: 4, maxChars: 40 }) ?? generic;
}

/** requestLine on the existing OpenClaw path (openclaw-chat.mjs openClawChat): one generatedText. 10 Nov 2026: a model
 * answer that cannot be said (too long, another kind, an error) no longer drops the line. Production showed every round's
 * line dropped with opening_line_text_unavailable, and the drop cancelled the prewarmed GPU job at the provider, which
 * restarted the worker: the next chat answer was a cold start (about 50 s). The line is then the answer's first sentence
 * when that is short enough, else the prompt's own example (openingLineFallback). Answers {text, fallback} with fallback
 * null | 'sentence' | 'kind' | 'long' | 'error' for the trace; an aborted request still throws. */
export function openClawOpeningLine({ decide, settingsProvider = null, fetchImpl = fetch } = {}) {
  if (typeof decide !== 'function') throw new TypeError('OpenClaw decide required');
  return async ({ requestId, names, language, status, signal }) => {
    let choice = null, failed = false;
    try {
      choice = await decide({ requestId, message: openingLinePrompt({ names, language }), history: [] }, status,
        { settingsProvider, fetchImpl: (target, options = {}) => fetchImpl(target, { ...options, signal: options.signal ? AbortSignal.any([signal, options.signal]) : signal }) });
    } catch (error) { if (signal?.aborted) throw error; failed = true; }
    if (choice?.kind === 'generatedText') {
      const text = openingLineText(choice.exactText);
      if (text) return { text, fallback: null };
      const sentence = openingLineFirstSentence(choice.exactText);
      if (sentence) return { text: sentence, fallback: 'sentence' };
    }
    return { text: openingLineFallback({ names, language }), fallback: failed ? 'error' : choice?.kind === 'generatedText' ? 'long' : 'kind' };
  };
}

// displayName(request, context), optional: the bettor's chosen display name for the line (never a login name).
export function createSharedRoomOpeningLine({ speech = null, requestLine = null, onOpening = () => {}, displayName = null, now = Date.now,
  reservations = createRoomDealReservations({ now }), textTimeoutMs = TEXT_MS, lineMs = LINE_MS, pauseMs = OPENING_LINE_PAUSE_MS,
  planCheckMs = PLAN_CHECK_MS, onTrace = () => {} } = {}) {
  if (speech !== null && (['prewarm', 'prepare', 'issue', 'discard'].some(name => typeof speech[name] !== 'function')
    || speech.plannable !== undefined && typeof speech.plannable !== 'function' || speech.buffer !== undefined && typeof speech.buffer !== 'function')
    || requestLine !== null && typeof requestLine !== 'function' || typeof onOpening !== 'function') throw new TypeError('Invalid opening line ports');
  const enabled = Boolean(speech && requestLine);
  // roomId -> the round's one entry. decided: `${roomId}\0${ver}` -> the start's answer (null or the step's line).
  // finished: `${roomId}\0${roundKey}` of every round whose line was used, dropped or expired (at most FINISHED, oldest
  // out): at most one paid line per round, however long its window stays open.
  const rooms = new Map(), decided = new Map(), finished = new Set();
  // roomId -> epoch ms until which the room asks for no line (STRUCTURAL above); at most 256 rooms, oldest out.
  const paused = new Map();
  const roundOf = (roomId, roundKey) => `${roomId}\0${roundKey}`;
  const finish = entry => {
    const key = roundOf(entry.roomId, entry.roundKey);
    finished.delete(key); finished.add(key);
    if (finished.size > FINISHED) finished.delete(finished.values().next().value);
  };
  // listening() (observeBets): a socket in the room asked for opening frames. Nobody to hear it: no model, no GPU.
  const heard = listening => { try { return listening === null || listening() === true; } catch { return false; } };
  const discard = (entry, descriptor) => Promise.resolve()
    .then(() => speech.discard({ roomId: entry.roomId, requestId: entry.requestId, descriptor: descriptor ?? null })).catch(() => {});
  // dealerId and sinceMs (ms since the line was requested at the round's first bet) make the race against the betting
  // window readable in the engine log (ops/cloud/child-diagnostics.mjs openingLine).
  const trace = (event, entry, extra = {}) => { try { onTrace({ event, roomId: entry.roomId, roundKey: entry.roundKey, dealerId: entry.dealerId ?? null,
    sinceMs: Math.max(0, now() - entry.requestedAt), ...extra }); } catch {} };
  // detail (11 Nov 2026): why the lane did not admit, when the speech port's error says so (error.driftReason, one of
  // the drift controller's fixed sub-reasons such as worker_starting); for the trace only.
  const DETAIL = /^[a-z][a-z0-9_]{2,40}$/;
  const refusalDetail = error => { try { const value = error?.driftReason; return typeof value === 'string' && DETAIL.test(value) ? value : null; } catch { return null; } };
  function drop(entry, reason, { final = true, detail = null } = {}) {
    if (entry.state === 'dropped' || entry.state === 'used') return;
    entry.state = 'dropped'; entry.reason = reason;
    if (STRUCTURAL.test(reason) && pauseMs > 0) {
      paused.delete(entry.roomId); paused.set(entry.roomId, now() + pauseMs);
      if (paused.size > 256) paused.delete(paused.keys().next().value);
    }
    if (final) finish(entry);
    clearTimeout(entry.timer); entry.controller.abort(); entry.reservation?.release();
    void discard(entry, entry.descriptor);
    trace('opening_line_dropped', entry, { reason, ...(detail ? { detail } : {}) });
  }
  // Förbuffring: the rendered line's tickets for the sockets that asked for them (observeBets buffer, the channel's
  // emitOpeningBuffer). A ticket is issued only while this render is the round's ready line; the start's own tickets
  // (resolve) follow as before, for every socket.
  function announce(entry) {
    if (typeof entry.buffer !== 'function' || typeof speech.buffer !== 'function') return;
    const descriptor = entry.descriptor;
    let sockets = 0;
    try { sockets = entry.buffer({ speechId: descriptor.id, issue: recipient => entry.state === 'ready' && entry.descriptor === descriptor ? speech.buffer(descriptor, recipient) : null }); } catch { sockets = 0; }
    if (Number.isSafeInteger(sockets) && sockets > 0) trace('opening_line_buffered', entry, { sockets });
  }
  async function render(entry) {
    const events = predictOpeningEvents(entry.boxes);
    if (entry.state !== 'texted') return;
    // detail (11 Nov 2026): which part of the plan changed, as a fixed code. no_seats: no boxed seat is left; renders: the
    // seats changed more often than a round renders.
    if (!events || entry.renders >= MAX_RENDERS) { drop(entry, 'opening_line_plan_changed', { detail: events ? 'renders' : 'no_seats' }); return; }
    entry.renders++; entry.state = 'rendering';
    const boxes = entry.boxes.join(','), attempt = entry.renders;
    try {
      entry.reservation?.release();
      // The reservation's take key is the planned opening's; prepare binds it once the plan is known.
      let reservation = null;
      const bind = takeKey => { reservation = reservations.claim(entry.roomId, entry.roundKey, takeKey); entry.reservation = reservation; return reservation; };
      const result = await speech.prepare({ roomId: entry.roomId, roundKey: entry.roundKey, requestId: entry.requestId,
        dealerId: entry.dealerId, context: entry.context, operatorId: entry.operatorId, text: entry.text, signal: entry.controller.signal,
        receipt: { version: entry.version, payload: JSON.stringify(events) }, cueFor: plan => openingSpeechCue(plan),
        reservation: { bind, assertCurrent: () => { if (!reservation) throw Object.assign(Error('moving_deal_changed'), { code: 'moving_deal_changed' }); reservation.assertCurrent(); } } });
      if (entry.state !== 'rendering' || entry.renders !== attempt) return;
      if (!HEX32.test(result?.descriptor?.id ?? '') || !HEX64.test(result.takeKey ?? '') || !reservation
        || !Number.isSafeInteger(result.cue?.frame) || result.cue.audioLeadMs !== 220) throw Error('moving_deal_unavailable');
      if (entry.boxes.join(',') !== boxes) {
        // The seats changed while it rendered: render once more for the new opening, else goodluck.
        void discard(entry, result.descriptor);
        entry.state = 'texted'; reservation.release(); await render(entry); return;
      }
      entry.descriptor = result.descriptor; entry.takeKey = result.takeKey; entry.cue = result.cue; entry.state = 'ready';
      trace('opening_line_ready', entry, { renders: entry.renders });
      announce(entry);
    } catch (error) {
      if (entry.state === 'rendering' && entry.renders === attempt) drop(entry, typeof error?.code === 'string' ? error.code : 'moving_deal_unavailable', { detail: refusalDetail(error) });
    }
  }
  async function start(entry) {
    const signal = AbortSignal.any([entry.controller.signal, AbortSignal.timeout(textTimeoutMs)]);
    if (entry.describe) {
      // The room's dealer, published context, language and the authoritative status for the text, read once per round.
      let described = null;
      try { described = await entry.describe({ signal }); } catch { described = null; }
      if (entry.state !== 'asking') return;
      if (typeof described?.dealerId !== 'string' || !described.dealerId) { drop(entry, 'opening_line_dealer_unavailable'); return; }
      Object.assign(entry, { dealerId: described.dealerId, context: described.context ?? null, operatorId: described.operatorId ?? null, language: described.language ?? entry.language,
        status: described.status ?? null, names: Array.isArray(described.names) && described.names.length ? described.names : entry.names });
    }
    if (!heard(entry.listening)) {
      // Nobody at the table asked for opening frames: nothing paid has started, so a later bet may try again.
      drop(entry, 'opening_line_no_listeners', { final: false });
      if (rooms.get(entry.roomId) === entry) { rooms.delete(entry.roomId); clearTimeout(entry.timer); }
      return;
    }
    // The free check (speech.plannable): a line the dealer's material cannot carry is dropped here, with the code and
    // the pause it had after the render failed, but before the prewarm and the model: no job, no cancelled job, no
    // taken lane. Only a STRUCTURAL code decides; a read that fails or takes too long leaves the round as it was.
    const events = typeof speech.plannable === 'function' ? predictOpeningEvents(entry.boxes) : null;
    if (events) {
      let refusal = null;
      const bound = AbortSignal.any([entry.controller.signal, AbortSignal.timeout(planCheckMs)]);
      try {
        // Bounded here as well: a read that ignores the signal cannot hold the round, and its late answer is unused.
        await new Promise((resolve, reject) => {
          const abort = () => reject(bound.reason);
          bound.addEventListener('abort', abort, { once: true });
          if (bound.aborted) abort();
          Promise.resolve().then(() => speech.plannable({ roomId: entry.roomId, roundKey: entry.roundKey, requestId: entry.requestId,
            dealerId: entry.dealerId, context: entry.context, operatorId: entry.operatorId,
            receipt: { version: entry.version, payload: JSON.stringify(events) }, cueFor: plan => openingSpeechCue(plan), signal: bound }))
            .then(resolve, reject).finally(() => bound.removeEventListener('abort', abort));
        });
      } catch (error) { refusal = typeof error?.code === 'string' ? error.code : null; }
      if (entry.state !== 'asking') return;
      if (refusal !== null && STRUCTURAL.test(refusal)) { drop(entry, refusal); return; }
    }
    // Prewarm and text in parallel: the cold start overlaps the model. The line's signal stops a submitted job.
    const warm = Promise.resolve().then(() => speech.prewarm({ roomId: entry.roomId, roundKey: entry.roundKey, requestId: entry.requestId,
      dealerId: entry.dealerId, context: entry.context, operatorId: entry.operatorId, signal: entry.controller.signal })).catch(() => false);
    // requestLine answers a text, or {text, fallback} when the line is the answer's first sentence or the example (traced).
    let text = null, fallback = null;
    try {
      const answer = await requestLine({ roomId: entry.roomId, roundKey: entry.roundKey, requestId: entry.requestId,
        dealerId: entry.dealerId, names: entry.names, language: entry.language, status: entry.status, signal });
      const structured = answer !== null && typeof answer === 'object';
      text = openingLineText(structured ? answer.text : answer);
      if (text && structured && typeof answer.fallback === 'string' && /^[a-z]{1,16}$/.test(answer.fallback)) fallback = answer.fallback;
    } catch { text = null; }
    await warm;
    if (entry.state !== 'asking') return;
    if (!text) { drop(entry, 'opening_line_text_unavailable'); return; }
    entry.text = text; entry.state = 'texted';
    trace('opening_line_text', entry, fallback ? { reason: 'opening_line_text_fallback_' + fallback } : {});
    await render(entry);
  }
  function cancelRoom(roomId) {
    const entry = rooms.get(roomId);
    if (entry) { drop(entry, 'opening_line_cancelled'); rooms.delete(roomId); }
    reservations.clear(roomId);
  }
  return Object.freeze({
    get enabled() { return enabled; },
    displayName,
    /** After a committed bet while the window is open. boxes: the boxed seats; names: display names at the table. */
    // describe({signal}) -> {dealerId, context, operatorId, language, status, names}: read lazily, only for a round's first bet
    // (the service's chat context); a caller that already knows them passes dealerId (and the rest) instead.
    // listening() -> boolean: a socket in the room can hear the line (the channel's opening-speech sockets); without
    // one no line is asked for, and nothing is warmed. Omitted: always.
    // buffer({speechId, issue}) -> number, optional: called once per rendered line (see announce); hands each socket that
    // asked for it its ticket through issue(recipient) and answers how many got one.
    observeBets({ roomId, roundKey, version = 1, dealerId = null, context = null, operatorId = null, boxes = [], names = [], language = 'sv', status = null, describe = null, listening = null, buffer = null } = {}) {
      if (!enabled || typeof roomId !== 'string' || !roomId || typeof roundKey !== 'string' || !roundKey
        || (typeof dealerId !== 'string' || !dealerId) && typeof describe !== 'function') return null;
      const seats = [...new Set(boxes)].filter(box => Number.isSafeInteger(box) && box >= 0 && box <= 6).sort((a, b) => b - a);
      let entry = rooms.get(roomId);
      if (entry && entry.roundKey !== roundKey) { drop(entry, 'opening_line_round_changed'); entry = null; }
      if (entry) {
        if (dealerId !== null && entry.dealerId !== null && entry.dealerId !== dealerId) { drop(entry, 'opening_line_dealer_changed'); return entry.state; }
        const changed = seats.join(',') !== entry.boxes.join(',');
        entry.boxes = seats; entry.names = names; entry.status = status ?? entry.status;
        if (changed && entry.state === 'ready') {
          // The planned takes no longer match: a new render for these seats, while the budget allows.
          void discard(entry, entry.descriptor);
          entry.descriptor = null; entry.reservation?.release(); entry.state = 'texted';
          void render(entry);
        }
        return entry.state;
      }
      // One line per round: a round whose line was used, dropped or expired never asks again.
      const listen = typeof listening === 'function' ? listening : null;
      if (!seats.length || finished.has(roundOf(roomId, roundKey)) || !heard(listen)) return null;
      // Paused: no model call, no prewarm and so no cancelled job for a line this room cannot say.
      const until = paused.get(roomId);
      if (until !== undefined) { if (until > now()) return null; paused.delete(roomId); }
      reservations.committed(roomId, roundKey);
      entry = { roomId, roundKey, listening: listen, buffer: typeof buffer === 'function' ? buffer : null, version: Number.isSafeInteger(version) && version > 0 ? version : 1, dealerId, context, operatorId, boxes: seats, names, language,
        status, describe: typeof dealerId === 'string' && dealerId ? null : describe, requestId: 'opening-' + randomBytes(12).toString('hex'), state: 'asking', renders: 0, controller: new AbortController(), requestedAt: now(),
        text: null, descriptor: null, takeKey: null, cue: null, reservation: null };
      // Never longer than a round: an unused line is dropped and its GPU stopped.
      entry.timer = setTimeout(() => { if (rooms.get(roomId) === entry) { drop(entry, 'opening_line_expired'); rooms.delete(roomId); } }, lineMs);
      entry.timer.unref?.();
      rooms.set(roomId, entry);
      trace('opening_line_requested', entry);
      void start(entry);
      return entry.state;
    },
    /** Once per committed start (the filmed-step reader's enrich, after withFilmedSteps): the step's line or null. */
    resolve(roomId, presentation, { onOpening: notify = onOpening } = {}) {
      const key = `${roomId}\0${presentation?.ver}`;
      if (decided.has(key)) return decided.get(key);
      const remember = value => { decided.set(key, value); if (decided.size > 256) decided.delete(decided.keys().next().value); return value; };
      const entry = rooms.get(roomId);
      if (!enabled || !entry || presentation?.kind !== 'plan' || !Number.isSafeInteger(presentation.ver)) return remember(null);
      rooms.delete(roomId); clearTimeout(entry.timer);
      const events = Array.isArray(presentation.events) ? presentation.events : [];
      const takeKey = committedOpeningTakeKey(events);
      const planned = reservations.planned(roomId, entry.roundKey, takeKey);
      // Deadline: the start. Not ready, another round, other takes, or a start that reveals or settles at once.
      // detail (11 Nov 2026) says which, as a fixed code and never a card, a seat or a round. Production 11 Nov 04:59Z,
      // 06:24Z and 08:35Z: a ready line dropped as plan_changed at a table with one player and no change. Each was a
      // start that settled at once (the player's blackjack, paid 3:2 without a turn), which carries no line by design
      // (the plan may not reveal). start_reveals: that. round: the start is another window's. takes_unfilmed: the
      // start's cards name no filmed takes. takes: other takes than the line was rendered for. reservation: the takes
      // are the same but the round's reservation is no longer this render's.
      const reveals = events.some(event => event?.type === 'reveal' || event?.type === 'settle');
      if (entry.state !== 'ready' || presentation.windowId !== entry.roundKey || !planned || takeKey !== entry.takeKey || reveals) {
        if (entry.state !== 'ready') drop(entry, 'opening_line_late');
        else drop(entry, 'opening_line_plan_changed', { detail: reveals ? 'start_reveals' : presentation.windowId !== entry.roundKey ? 'round'
          : takeKey === null ? 'takes_unfilmed' : takeKey !== entry.takeKey ? 'takes' : 'reservation' });
        return remember(null);
      }
      entry.state = 'used'; entry.reservation.finish(); finish(entry);
      const line = Object.freeze({ speechId: entry.descriptor.id, planKey: entry.takeKey, text: entry.text, cue: entry.cue });
      trace('opening_line_used', entry, { ver: presentation.ver });
      try { notify({ roomId, ver: presentation.ver, speechId: entry.descriptor.id, issue: recipient => speech.issue(entry.descriptor, recipient),
        discard: () => { trace('opening_line_unheard', entry); return discard(entry, entry.descriptor); } }); } catch {}
      return remember(line);
    },
    cancelRoom,
    close() { for (const roomId of [...rooms.keys()]) cancelRoom(roomId); decided.clear(); finished.clear(); paused.clear(); },
  });
}
