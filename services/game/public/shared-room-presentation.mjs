import { createLayerComposition } from '../../../packages/presentation/runtime/presentation-composition.mjs';
import { combineAbortSignals, combineTimedAbortSignals } from './abort-signals.mjs';
import { layoutGameOverlay, isStandingPhone, isLyingPhone } from '../../../packages/presentation/runtime/game-overlay-layout.mjs';
import { SEAT_BOXES, SEAT_HALF_PX, fallbackSeatLayout, rowMargin, seatSpotWidth } from './shared-room-layout.mjs';
import { frozenFilmedProfile, frozenFilmedVariants } from './dealer-filmed-profiles.mjs';
import { planFilmedTimeline, filmedStepPhase } from '../../../packages/presentation/runtime/filmed-deal-timeline.mjs';
import { nativeRoomFilmedPlanning } from '../../../packages/presentation/contracts/native-room-filmed-planning.mjs';
import { resolvePlayerSelection, applyTableColor, appearanceOptions, forgetTableChoice, mountAppearanceChoices, readChoices, sharedAppearanceStored, writeChoices } from '../../../packages/presentation/runtime/player-choices.mjs';
import { createSharedRoomReactionPlayer } from './shared-room-chat-reaction.mjs';
import { createSceneTransitionDirector } from './shared-room-scene-transitions.mjs';
import { applyTableLook } from './table-look-client.mjs';
import { mountConsoleSettings, sharedTableMusic } from './table-music-choices.mjs';
import { createOpeningSpeechStore, openingCardsLanded, openingSpeechStep, openingSequenceMatches } from './shared-room-opening-speech.mjs';
import { createFilmFailureReport } from './shared-room-film-report.mjs';

const colorOwner=Symbol('shared-room-color');
function roomColor(document,color){
  if(!color)return()=>{};
  const root=document.documentElement,owner={},previous=root.dataset.tableColor;
  const styles=[[root,'--table-felt'],[document.querySelector('#felt-brand'),'color'],[document.querySelector('#wallet'),'border-left-color'],
    [document.querySelector('#chip-row'),'box-shadow']].filter(([node])=>node).map(([node,property])=>({node,property,value:node.style.getPropertyValue?.(property)??'',priority:node.style.getPropertyPriority?.(property)??''}));
  if(!applyTableColor(document,color))return()=>{};
  root[colorOwner]=owner;
  return()=>{
    if(root[colorOwner]!==owner)return;delete root[colorOwner];
    for(const {node,property,value,priority}of styles){if(value)node.style.setProperty(property,value,priority);else node.style.removeProperty?.(property);}
    if(previous===undefined)delete root.dataset.tableColor;else root.dataset.tableColor=previous;
  };
}

// K04's public instructions are rendered through the existing exact media/card ports.
// A reconnect restores authoritative cards and consumes its historical presentation.
// With a filmed profile the deal/reveal steps run on Kevin's table clock (K public/shared-table.js:304-328,
// app.js:214-246): each step has its own time from the take lengths of the published plan, a step reached
// early waits, a late one joins in phase, one whose time is over shows its committed card without film.
// Speech has no published length, so a chain that follows speech anchors where it begins; the plan's
// leading chain keeps the clock. Nothing here selects media or cards: every step is still the server's.
//
// A step's media may not hold the table past its time (K04 at 400 kbit/s, 28 Oct 2026: a 1.58 MB deal
// clip downloaded from 59 to 91 s while turnAt was 56.5 s, so the player saw no cards and no buttons and
// the server stood for them). A step is due at the end of its window on the table clock and, in a plan
// that opens a decision, at the server's turnAt at the latest. A film part that has not shown a frame by
// then is left: its committed card shows at once, its download stays in the verified buffer's grace for
// whoever needs the same bytes next, and after turnAt the rest of the plan shows its cards without film.
// A part that already shows frames plays on; its own take clock ends it.
const MAX_STEP_WAIT_MS = 5000, MAX_TIMER_MS = 2147483647;
// PR E: how long the start waits for its opening line to begin before goodluck takes its place.
// 11 Nov 2026 (production, Maud's table, five rounds of five): the line's ticket comes with the start, so nothing is
// buffered before it. The stream opened 0.8 s after the start and its voice arrived at 1.2 s, where the fixed 1.2 s bound
// had just cancelled the line (the engine logged opening_line_used, the player "Speech cancelled received=0") and goodluck
// played instead. The plan already holds goodluck's time before the first covered card and the line replaces goodluck,
// so the line may begin as late as that card's planned start (openingStartWait): the deal then ends no later than
// planned. OPENING_START_MS is the least the line always gets, OPENING_START_MAX_MS the most and the bound without a
// timeline; a decision's turnAt always ends the wait.
// Later the same day (a dealer whose goodluck is a silent gesture): her plan has no goodluck time, so the wait was the
// least bound and the stream could not make it. A line whose ticket came before the start is buffered by then
// (openingSession) and begins within the first frames of the start; these bounds remain for a line that is not.
const OPENING_START_MS = 1200, OPENING_START_MAX_MS = 4500;
// A chat answer that is ready waits at most this long for its turn (a presentation, an earlier answer, a betting
// window too short for it); then it ends as text. The margin keeps the line clear of the deal that follows the window.
// The poll follows the table clock while it waits (the window's deadline comes closer).
const ANSWER_WAIT_MS = 30000, ANSWER_DEADLINE_MARGIN_MS = 1500, ANSWER_POLL_MS = 250;
// Smet slut: the room's recorded line for a spent speech budget is about four seconds; a betting window that closes sooner
// than this (plus the answers' margin) leaves it out.
const RECORDED_LINE_MS = 6000;
const stepLate = () => Object.assign(new DOMException('Step time is over', 'AbortError'), { late: true });
const DEALER_LOADING = 'Dealern laddas…', DEALER_UNAVAILABLE = 'Dealern kunde inte visas.';
// The room's configuration is read once per mount, and without it the dealer cannot be shown. Production 5 Nov
// 2026 10:17Z: one 503 on Mannen i blått's config while the engine measured clips failed the whole mount until a
// reload. Like the binding read (shared-room-app.mjs), a refused or dropped request, an attempt's 10 s limit or
// a 502/503/504 is read again after these waits; 409 and every other answer stay one answer.
const CONFIG_RETRY_MS = [250, 1000];
const pauseUnlessAborted = (ms, signals) => new Promise((resolve, reject) => {
  const stop = combineAbortSignals(signals);
  if (stop.aborted) { reject(stop.reason); return; }
  const abort = () => { clearTimeout(timer); reject(stop.reason); };
  const timer = setTimeout(() => { stop.removeEventListener('abort', abort); resolve(); }, ms);
  stop.addEventListener('abort', abort, { once: true });
});
// The dealer rests in its decide phase while a player decides (as app.mjs on the native table), else between hands.
export const sharedIdlePhase = snapshot => snapshot?.phase === 'round' && ['decisions', 'insurance'].includes(snapshot.round?.phase) ? 'decide' : 'bets';
// The player's sound choice for this tab. A republished package mounts the table anew, which started muted every
// time. Storage can be absent or throw (a private window, blocked site data): the table then starts muted.
const SOUND_KEY = 'scoutgaming.shared-room.sound';
function readSound(window) { try { return window?.sessionStorage?.getItem(SOUND_KEY) === 'on'; } catch { return false; } }
function writeSound(window, on) { try { window?.sessionStorage?.setItem(SOUND_KEY, on ? 'on' : 'off'); } catch { /* The choice holds for this mount. */ } }
// The player's Utseende (background and table) is kept per company in this browser, like the solo table's choices.
function appearanceStorage(window) { try { return window?.localStorage ?? null; } catch { return null; } }
const readyOf = snapshot => snapshot.players?.some(p => p.id === snapshot.me.id && p.ready) === true;
// Both kinds are valid answers, but only moving-speech-stream plays here: its path takes assertCurrent, so a mute,
// a disconnect or a newer answer stops it mid-line. generated-speech-stream plays its own unmuted <video> without that
// check, so it is shown as text (speech_kind_unsupported) until its stream path takes assertCurrent too.
const SPEECH_KINDS = new Set(['moving-speech-stream', 'generated-speech-stream']), PLAYABLE_SPEECH_KINDS = new Set(['moving-speech-stream']);
export const SHARED_ROOM_SOUND_ACTION = 'Slå på ljud';
// playSpeech: generated-speech-player.mjs playGeneratedSpeech (the descriptor's own validation, ticket and stream).
// muted(): the tab's sound choice. caption: {show(text)} for the dealer's spoken or text-only line.
export function createSharedRoomPresentationPorts({ media, cards, composition = null, clock = Date.now, onError = () => {}, onPresentation = () => {}, mediaStallTimeoutMs = 30000, filmedProfile = null, dealerId = null,
  playSpeech = null, muted = () => false, caption = null, host = null }) {
  if (!Number.isSafeInteger(mediaStallTimeoutMs) || mediaStallTimeoutMs < 1 || mediaStallTimeoutMs > 30000) throw new TypeError('shared_room_invalid_media_timeout');
  let state, previousSignal, restoredThrough = 0, offset = 0, closed = false, abortMedia, cancelCurrentClip;
  // The window presentation a new mount found in progress (its placebets). A reconnect of this mount never replays it.
  let mountWindow = null;
  // playing: a presentation runs on `state`. held: a newer state of it arrived meanwhile. resting: the dealer's last idle input.
  let playing = false, held = false, resting;
  // Jakob 10 Nov 2026: a spoken chat answer is never cut. answers: every answer not yet ended, in arrival order (FIFO).
  // speaking: the one that is live and owns the dealer's speech. A presentation does not take the dealer from it (its
  // cards land on the table clock without film meanwhile); only a reconnect that gave up or names another room or
  // configuration, close or the caller stops an answer.
  // 11 Nov 2026 (production: the public proxy ends every room socket after its lifetime, packages/server-transport/
  // socket-core.mjs, and the browser opens the next within a second; the closed socket cut the line that was said):
  // the table's socket is not the speech. An answer that speaks or waits with its ticket, and an opening line with its
  // ticket, keep their own stream while the socket is exchanged. The speech ends when the reconnect gave up
  // (connectionLost), when the next socket's state names another room or configuration, when the dealer leaves
  // (stopSpeech) or with the table (close).
  // presentedThrough: the newest presentation handed to present(). quietWake: wakes a presentation's step that waits
  // without film, so it can prepare the film as soon as the answer ends.
  // layerOwner: whose mouth layer the composition holds (an answer, an opening line or none), so an answer that ends
  // late clears only its own.
  // openingLive: the opening line that belongs to the presentation that plays (openingRun), until it ends or leaves it.
  // openingBuffered: the opening line whose ticket came before its start (förbuffring), buffering until a start takes it.
  let speaking = null, presentedThrough = 0, quietWake = null, layerOwner = null, openingLive = null, openingBuffered = null;const answers = [], gateWaiters = new Set();
  // A buffered line that no start has taken ends with whatever ends the table's speech, and with a start that leaves it.
  const dropBuffered = reason => { const kept = openingBuffered; openingBuffered = null; kept?.drop(reason); };
  const stopSpeech = reason => { dropBuffered(reason); for (const answer of [...answers]) answer.stop(reason); };
  const wakeGate = () => { for (const wake of [...gateWaiters]) wake(); };
  // PR E: tickets for the starts' opening lines (shared-room-opening-speech.mjs), taken by the start that plays.
  const openingTickets = createOpeningSpeechStore();
  // PR E (tal under given), openingRun: the start's opening line, said over the opening deal by the speech player. The player
  // renders the deal's own takes (its sequence) with the mouth over them and places each covered card as its take ends;
  // the media path does not play those takes meanwhile. Null (goodluck as before) without a ticket, a speech player,
  // sound or this dealer's line. waitStart: whether it started in time; waitCard: until a covered card is placed or the
  // line failed. A line that fails leaves the rest of the deal to the media path, as always.
  // The table's socket closing under the line ends its presentation, never the line (detach): from then on the line
  // holds the dealer as an answer that speaks (speaking, first in answers). A later plan lands its cards without film
  // meanwhile and answers wait for it. It places no more cards (the next socket's state restores them) and neither
  // waitStart, waitCard nor done holds the presentation any longer. A line that had not begun still gets what was
  // left of its start bound, then it is left out as before.
  // Förbuffring (11 Nov 2026). Production, the first dealer whose goodluck is a silent gesture: her plan has no time
  // before the first card, so the start waited the least bound (OPENING_START_MS, 1.2 s) for a stream that was opened only
  // at the start and needed 1.5-2.5 s to its first mouth frames; all three lines were cancelled ("Speech cancelled
  // received=0"). The line no longer depends on how soon the first card comes: a socket that asked for it gets the
  // line's ticket as soon as the line is rendered, typically 10-15 s before the start, and openingSession redeems it
  // at once.
  // openingSession is the line's stream and player from its ticket until it has ended. Unbound (a ticket before the
  // start) it only buffers: the player takes the sound and the mouth frames, nothing it prepares or draws reaches the
  // composition, and its last check before the sound (the one that carries the line's length) waits for the start.
  // bind() hands it the start's handlers (openingRun); the kept preparation and mouth layer then reach the composition,
  // in that order, before its first frame. A session bound from the beginning (the start's own ticket) draws at once,
  // as it always did. A buffered line that no start takes is dropped (dropBuffered) and its stream is closed; the
  // server ends a line that gets no start by itself, and the player's own transport bound (45 s) ends one that waits longer.
  function openingSession(descriptor) {
    const controller = new AbortController(), roomId = state.roomId;
    let bound = null, shown = false, prepare = null, layer = null, sequence = null, settled = false, take;
    const taken = new Promise(resolve => { take = resolve; });
    const aborted = new Promise((_resolve, reject) => controller.signal.addEventListener('abort', () => reject(controller.signal.reason), { once: true }));
    aborted.catch(() => {});
    const current = () => {
      controller.signal.throwIfAborted();
      if (closed || state.roomId !== roomId) throw new Error('shared_room_speech_stale');
      if (muted()) throw new Error('shared_room_speech_muted');
    };
    const prepareClip = (compositing, framing, sourceFit) => sourceFit ? composition?.prepareClip(compositing ?? undefined, framing, { sourceFit }) : composition?.prepareClip(compositing ?? undefined, framing);
    // The sequence the line was rendered over must be the start's: its version and exactly its covered cards.
    const verify = () => { if (sequence && bound && bound.matches(sequence) !== true) throw new Error('shared_room_opening_sequence'); };
    const done = Promise.resolve().then(() => playSpeech(descriptor, { exactText: descriptor.exactText, dealerId, requestId: descriptor.requestId,
      mount: host, signal: controller.signal, assertCurrent: current,
      beforeStart: async options => {
        current();
        if (!options || !Object.hasOwn(options, 'durationMs')) return;
        // The line's turn is its start. A session that is already bound passes at once.
        await Promise.race([taken, aborted]); current(); verify();
        if (shown) return;
        const args = prepare; prepare = null;
        if (args) await prepareClip(...args);
        current();
        const kept = layer; layer = null; shown = true;
        if (kept) { layerOwner = controller; composition?.setMovingSpeechLayer(kept); }
      },
      prepareRendering: (...args) => { if (!shown) { prepare = args; return undefined; } return prepareClip(...args); },
      renderFrame: (video, presented, mediaTime) => !shown || ((mediaTime === undefined ? composition?.renderFrame(video, presented) : composition?.renderFrame(video, presented, mediaTime)) ?? false),
      setMovingSpeechLayer: value => { if (!shown) { layer = value; return; } layerOwner = value ? controller : null; composition?.setMovingSpeechLayer(value); },
      onSequenceReady: value => { current(); sequence = value; verify(); },
      // A frame after a take means that take has landed its card (a shoe transition step lands none).
      onSequenceFrame: (value, k) => bound?.frame(value, k),
      onSequenceEnd: () => bound?.end(),
      onStart: text => bound?.start(text) }));
    done.then(() => { settled = true; }, () => { settled = true; });
    return Object.freeze({ descriptor, controller, done,
      // Its stream is still open and nothing has ended it.
      get alive() { return !settled && !controller.signal.aborted; },
      // immediate: bound before the player began (the start's own ticket), so it draws as soon as it has something.
      bind(handlers, { immediate = false } = {}) { if (bound) return; bound = handlers; if (immediate) shown = true; take(); },
      drop(reason) { if (!controller.signal.aborted) controller.abort(new DOMException('Opening line ' + reason, 'AbortError')); } });
  }
  // A rendered line's ticket before its start (shared-room-opening-speech.mjs readOpeningBuffer). One line at a time: a
  // line rendered again for other seats replaces the earlier one. Sound off, no speech player or another dealer's line:
  // nothing is buffered and the start decides as before.
  function bufferOpening(value) {
    const speech = value.speech;
    if (!playSpeech || !state || muted() || !PLAYABLE_SPEECH_KINDS.has(speech.kind) || !dealerId || speech.dealerId !== dealerId) return;
    if (openingBuffered?.descriptor.id === speech.id && openingBuffered.alive || openingLive?.speechId === speech.id) return;
    dropBuffered('replaced');
    const session = openingSession(speech);
    openingBuffered = session;
    session.done.then(() => {}, () => {}).finally(() => { if (openingBuffered === session) openingBuffered = null; });
  }
  // The start is here (or a later plan): a buffered line rendered for it that it did not take is ended, and its stream
  // closed. A plan before the line's own start (another round still finishing in this browser) leaves it.
  const unusedOpening = presentation => {
    if (openingBuffered && presentation.kind === 'plan' && presentation.ver >= (openingBuffered.descriptor.presentationVersion ?? 0)) dropBuffered('unused');
  };
  function openingRun(presentation, { signal, commit, isCommitted }) {
    const step = openingSpeechStep(presentation);
    // A chat answer that speaks keeps the dealer: goodluck and the deal's cards go on without the line.
    if (!step || !playSpeech || muted() || closed || !state || speechLive()) return null;
    const ticket = openingTickets.take(presentation.ver, step.moving.speechId);
    // The line this start names may already be buffered. It is taken while its stream is alive; else the start's own
    // ticket opens a stream now, as before.
    const kept = openingBuffered?.descriptor.id === step.moving.speechId && openingBuffered.alive ? openingBuffered : null;
    const descriptor = kept?.descriptor ?? ticket;
    if (!descriptor || !PLAYABLE_SPEECH_KINDS.has(descriptor.kind) || !dealerId || descriptor.dealerId !== dealerId
      || descriptor.exactText !== step.moving.text) return null;
    if (kept) openingBuffered = null;
    const line = kept ?? openingSession(descriptor), controller = line.controller, waiters = new Set();
    let started = false, failed = false, ended = false, placed = 0, owner = null, startBy = null, lateTimer, leave;
    const left = new Promise(resolve => { leave = resolve; });
    const late = () => controller.abort(new DOMException('Opening line late', 'AbortError'));
    const wake = () => { for (const waiter of [...waiters]) waiter(); };
    const until = (ready, ms) => new Promise(resolve => {
      if (ready() || failed || owner || controller.signal.aborted) { resolve(); return; }
      const done = () => { clearTimeout(timer); waiters.delete(check); resolve(); };
      const check = () => { if (ready() || failed || owner || controller.signal.aborted) done(); };
      const timer = setTimeout(done, Math.max(0, Math.min(ms, MAX_TIMER_MS)));
      waiters.add(check);
    });
    const place = through => { for (; placed < Math.min(through, step.covered.length); placed++) if (!owner) commit(step.covered[placed]); wake(); };
    const detach = () => {
      if (owner || ended || failed || closed || controller.signal.aborted) return false;
      owner = { controller, live: true, reason: null, leaveGate: null, gating: false, endTail: null, tailEnded: false, prepare: null, layer: null,
        stop: reason => { if (controller.signal.aborted) return; owner.reason = reason; controller.abort(new DOMException('Opening line ' + reason, 'AbortError')); } };
      answers.unshift(owner); speaking = owner;
      if (openingLive === run) openingLive = null;
      if (!started) lateTimer = setTimeout(() => { if (!started) late(); }, Math.max(0, Math.min(OPENING_START_MAX_MS, (startBy ?? Infinity) - clock())));
      leave(); wake();
      return true;
    };
    // The presentation's signal is the table's socket: the line outlives it unless the table itself is closed.
    const relay = () => { if (!detach() && !owner) controller.abort(signal.reason); };
    signal?.addEventListener('abort', relay, { once: true });
    // The line gives the dealer back as an answer does (speak's finally): only one that ended by itself restarts the
    // idle film, and only when no presentation or other speech owns the dealer.
    const release = () => {
      const at = answers.indexOf(owner); if (at >= 0) answers.splice(at, 1);
      if (speaking === owner) speaking = null;
      wakeGate();
      if (!closed && !owner.reason && !playing && !speechLive()) media.state({ speech: false, ready: readyOf(state) });
      quietWake?.();
    };
    line.bind({
      matches: sequence => sequence.version === presentation.ver && openingSequenceMatches(sequence, presentation.events, step.covered),
      frame: (sequence, k) => { const landed = openingCardsLanded(sequence, k); if (landed > placed) place(landed); },
      end: () => place(step.covered.length),
      // A line that left its presentation already holds the dealer's speech (abortMedia, restoreSnapshot).
      start: text => { started = true; clearTimeout(lateTimer); if (!owner) media.state({ action: true, speech: true }); caption?.show(text); wake(); } },
      { immediate: !kept });
    const done = line.done.catch(() => { failed = true; })
      .finally(() => {
        ended = true; clearTimeout(lateTimer); signal?.removeEventListener('abort', relay);
        if (placed < step.covered.length) failed = true;
        if (openingLive === run) openingLive = null;
        wake();
        if (owner) release();
      });
    const run = Object.freeze({ index: step.index, speechId: descriptor.id, covers: index => step.covered.includes(index),
      // Until the line has ended or left this presentation.
      done: Promise.race([done, left]), detach,
      waitStart: async ms => { startBy = clock() + ms; await until(() => started, ms); if (owner) return false; if (!started) { late(); return false; } return !failed; },
      waitCard: (index, ms) => until(() => isCommitted(index), ms),
      // The presentation's own reasons (a gesture, its end) no longer reach a line that left it.
      stop: reason => { if (!owner && !controller.signal.aborted) controller.abort(new DOMException('Opening line ' + reason, 'AbortError')); },
      // The table closes: the line ends wherever it is.
      close: () => { if (!controller.signal.aborted) controller.abort(new DOMException('Opening line closed', 'AbortError')); } });
    openingLive = run;
    return run;
  }
  // An answer whose silent tail was ended (yieldTail) no longer holds the dealer.
  const speechLive = () => Boolean(speaking?.live && !speaking.tailEnded && !speaking.controller.signal.aborted);
  // A presentation plays, or a committed one has not yet been handed to present().
  const presentationPending = () => playing || (state && state.presentationVer > Math.max(presentedThrough, restoredThrough));
  // The betting window closes too soon for the answer's spoken part (its silent tail gives way): it waits for the deal that follows.
  const deadlineTooClose = lengthMs => state?.phase === 'bets' && Number.isFinite(state.deadline)
    && state.deadline - (clock() + offset) < lengthMs + ANSWER_DEADLINE_MARGIN_MS;
  // An idle body plays on to whole cycles of its clip after the voice (Maud 5 s, Vera 7 s), silent. Once the voice has
  // ended (onVoiceEnd), that tail gives way at once to a presentation that plays or waits, or to an answer at its gate.
  const yieldTail = () => {
    const owner = speaking;
    if (!owner?.live || owner.tailEnded || !owner.endTail || owner.controller.signal.aborted) return false;
    if (!presentationPending() && !answers.some(answer => answer !== owner && answer.gating)) return false;
    if (owner.endTail() !== true) return false;
    owner.tailEnded = true;
    // A plan step that waits without film prepares the film now.
    quietWake?.();
    return true;
  };
  const timelineFor=presentation=>{
    if(!filmedProfile||presentation.kind!=='plan'||!Number.isFinite(presentation.startAt))return null;
    let planning={profile:filmedProfile,dealerId:dealerId??'filmed'};
    if(media.filmedMaterial) {
      try { planning=nativeRoomFilmedPlanning(media.filmedMaterial); }
      catch { onError('shared_room_media_unavailable');return null; }
    }
    const timeline=planFilmedTimeline({...planning,events:presentation.events,startAt:presentation.startAt,endAt:presentation.endAt});
    return timeline.complete?timeline:null;
  };
  // hold.wake ends the wait early, without an error (K04 R2b).
  const pause=(ms,signal,hold={})=>new Promise((resolve,reject)=>{
    const abort=()=>{clearTimeout(timer);hold.wake=null;reject(signal.reason);};
    const done=()=>{clearTimeout(timer);hold.wake=null;signal?.removeEventListener('abort',abort);resolve();};
    const timer=setTimeout(done,Math.min(ms,MAX_STEP_WAIT_MS));
    hold.wake=done;signal?.addEventListener('abort',abort,{once:true});
  });
  return Object.freeze({
    restoreSnapshot(snapshot,{signal,receivedAt=clock()} = {}) {
      signal?.throwIfAborted(); if(closed)return;
      const reconnect = !state || previousSignal?.aborted, mounted = !state;
      // K04 B1: a newer state of the presentation that plays (same connection, presentation, window, configuration
      // and round: the same committed cards) waits for its end here. The film, the card cursor, the table clock
      // and the dealer's state stay as they are; the controls already show the newer state.
      if(playing&&!reconnect&&signal===previousSignal&&['presentationVer','roundId','windowId','configVersion'].every(key=>snapshot[key]===state[key])){
        state=snapshot;held=true;yieldTail();wakeGate();return;
      }
      previousSignal?.removeEventListener('abort',abortMedia);
      // The socket closed: the film of its presentation ends and the dealer waits for the next socket. Speech keeps its
      // own stream (the server holds its listener for the session, shared-room-channel.mjs): an answer plays on or keeps
      // its place, the opening line leaves its presentation (openingRun detach), and the idle film stays paused under it.
      abortMedia=()=>{openingLive?.detach();onPresentation(null);media.state({action:true,speech:speechLive(),command:'shared-disconnect'});};
      signal?.addEventListener('abort',abortMedia,{once:true});
      // The next socket's state names another room or configuration than the speech was made for: it ends here.
      if(reconnect&&state&&(snapshot.roomId!==state.roomId||snapshot.configVersion!==state.configVersion))stopSpeech('disconnect');
      // Only an authoritative transition on this connection confirms collection.
      if(!reconnect&&state.phase==='settled'&&snapshot.phase==='bets'&&snapshot.windowId!==state.windowId)
        void Promise.resolve(media.observeEvents?.([],{command:'collect',previousVersion:state.presentationVer,signal})).catch(()=>onError('shared_room_media_unavailable'));
      if(reconnect){cards.restore(snapshot.round);restoredThrough=snapshot.presentationVer;}
      else if(snapshot.roundId!==state.roundId){cards.clear();cards.sync(snapshot.round);}
      else cards.sync(snapshot.round);
      // Preview 28 Oct 2026: a republished package mounts the table anew, and the open window's placebets was
      // consumed as history, so the dealer never invited the bets. A new mount still plays it while that window is open.
      mountWindow=mounted&&snapshot.phase==='bets'?{ver:snapshot.presentationVer,windowId:snapshot.windowId}:reconnect?null:mountWindow;
      state=snapshot;previousSignal=signal;offset=snapshot.serverNow-receivedAt;
      // A committed presentation ends an answer's silent tail.
      yieldTail();
      // Only ready, the idle phase or a new connection changes the dealer's state. Every call stops and restarts the
      // idle film (local-presentation.mjs state()), so another player's bet or ready leaves it playing.
      const ready=readyOf(snapshot),rest=`${ready}:${sharedIdlePhase(snapshot)}`;
      // A chat answer that speaks keeps its speech flag: the idle film stays paused until the answer ends.
      if(reconnect||rest!==resting){resting=rest;media.state({ready,action:false,speech:speechLive()});}
      // A waiting answer reads the new phase, deadline and presentation.
      wakeGate();
    },
    async present(presentation,{signal,superseded} = {}) {
      signal?.throwIfAborted();if(closed||!state)return;
      if(presentation.ver!==state.presentationVer||presentation.roomId!==state.roomId)throw new Error('shared_room_presentation_mismatch');
      // Before the film decision below: an answer's silent tail gives way to this presentation (still pending here).
      yieldTail();
      onPresentation(presentation);presentedThrough=Math.max(presentedThrough,presentation.ver);
      const windowOpen=presentation.kind==='window'&&mountWindow?.ver===presentation.ver&&mountWindow.windowId===presentation.windowId
        &&state.phase==='bets'&&state.windowId===presentation.windowId&&(!Number.isFinite(state.deadline)||state.deadline>clock()+offset);
      mountWindow=null;
      if(presentation.ver<=restoredThrough&&!windowOpen){unusedOpening(presentation);wakeGate();return;}
      // The replayed line competes with the dealer's first idle file, and the controls wait for the presentation: it
      // may not hold the table longer than any step waits for its media. Not shown by then, it is left without text.
      const replayDueAt=presentation.ver<=restoredThrough?clock()+offset+MAX_STEP_WAIT_MS:Infinity;
      if(presentation.kind==='plan'&&presentation.endAt<=clock()+offset){unusedOpening(presentation);cards.restore(state.round);restoredThrough=presentation.ver;wakeGate();return;}
      const timeline=timelineFor(presentation),fitted=Boolean(timeline?.fit);
      const tableNow=()=>clock()+offset,elapsed=()=>tableNow()-presentation.startAt;
      // The server opens the player's decision at turnAt and refuses it before (NOT_YOUR_TURN).
      // From then on no step of this plan waits for media: the buttons open on the server's clock.
      const turnAt=presentation.kind==='plan'&&state.phase==='round'&&['decisions','insurance'].includes(state.round?.phase)
        &&Number.isFinite(state.plan?.turnAt)?state.plan.turnAt:null;
      const turnPassed=()=>turnAt!==null&&tableNow()>=turnAt;
      // A chat answer that speaks keeps the dealer (Jakob 10 Nov 2026): while it is live the plan's cards land on the
      // table clock without film and its recorded lines are left out. The film is prepared once the answer has ended.
      // The lookahead names each planned step's exact take, so the next file is prepared before its time.
      // K04 F5 (staging 28 Oct 2026): asked for only when its time began, a step's server answer (1-1.7 s)
      // outlasted the step, so every filmed deal and reveal was left as late. This plan is already committed
      // and published as a whole, so the server's answers for its filmed steps are asked for now. An answer
      // only names the clip of a step of this plan: its card, receipt and film still wait for the step's own
      // time on the table clock, and a step whose answer is still missing at the end of its time is left.
      let filmDeferred=false;
      const prepareFilm=()=>{
        filmDeferred=false;
        media.prepareSequence?.(presentation.events.map((event,index)=>{const step=timeline?.eventIndex.get(index);
          // A plan that already carries the server's choice for the step (K04 F5c, #506) keeps it.
          return step&&!event.filmedTake?{...event,filmedTake:{profileId:timeline.profileId,takeKey:step.takeKey,sha256:step.sha256}}:event;}).filter(event=>event.silent!==true),{selectAhead:!turnPassed(),...(['en','sv'].includes(presentation.language)?{language:presentation.language}:{})});
        media.state({action:true,speech:false});
      };
      if(speechLive())filmDeferred=true;else prepareFilm();
      void Promise.resolve(media.observeEvents?.([...presentation.events],{signal})).catch(()=>onError('shared_room_media_unavailable'));
      // unavailable: a step's exact media was missing (404/410) or declared
      // unavailable. That step has already ended; the rest of this presentation
      // shows its committed cards at once instead of loading more film, so the
      // table reaches the player's turn on the server's clock, not the media's.
      let completedSequence=false,shiftMs=0,inRun=false,unavailable=false;
      const showCommitted=event=>{if(event.type==='deal')cards.show(event.shoeDraw);else if(event.type==='reveal')cards.reveal(state.round);};
      // K04 R2a (review of #481): the decision opens at turnAt, so the whole plan shows by then. A film part that
      // already shows frames plays on, but its card is placed at turnAt and every later card of the plan shows with
      // it. Each committed card is shown once; nothing is moved or shown again after turnAt.
      const committed=new Set();let cursor=0,placeCurrent=null,turnTimer;
      const commit=index=>{if(committed.has(index))return;committed.add(index);showCommitted(presentation.events[index]);};
      const atTurn=()=>{if(closed||signal?.aborted)return;placeCurrent?.();for(let index=cursor;index<presentation.events.length;index++)commit(index);};
      if(turnAt!==null&&!turnPassed())turnTimer=setTimeout(atTurn,Math.min(MAX_TIMER_MS,Math.max(0,turnAt-tableNow())));
      // K04 R2b (review of #481): a newer committed plan waits behind this one, a player's hit for instance. Once this
      // plan's time is over on the table clock all of its cards are due (R2a: turnAt = endAt bounds every step), so a
      // take that still plays is left and the rest of the plan shows its committed cards now. The newer plan's cards
      // still wait for its own steps. A newer server presentation retires a window or collect immediately:
      // its speech has no remaining cards and must not hold the next decision behind an old invitation.
      let skipRest=false,leaveCurrent=null,supersedeTimer;const hold={};
      const fastForward=()=>{if(closed||signal?.aborted||skipRest)return;skipRest=true;atTurn();leaveCurrent?.();hold.wake?.();};
      const onSuperseded=()=>{
        if(skipRest)return;
        if(['window','collect'].includes(presentation.kind)){fastForward();return;}
        if(presentation.kind!=='plan')return;
        const wait=presentation.endAt-tableNow();clearTimeout(supersedeTimer);
        if(wait<=0)fastForward();else supersedeTimer=setTimeout(fastForward,Math.min(MAX_TIMER_MS,wait));
      };
      if(superseded?.aborted)onSuperseded();else superseded?.addEventListener('abort',onSuperseded,{once:true});
      // A step without film waits for its time; an answer that ends meanwhile wakes it to prepare the film for the next step.
      const waitQuiet=async due=>{
        quietWake=()=>hold.wake?.();
        try{
          while(!skipRest&&!turnPassed()&&!closed&&tableNow()<due){
            await pause(Math.max(0,due-tableNow()),signal,hold);
            if(filmDeferred&&!speechLive())prepareFilm();
          }
        }finally{quietWake=null;}
      };
      const layerEvents=event=>{for(const layerEvent of ['backgroundEvent','tableEvent'])composition?.[layerEvent]?.(event.type==='speak'?'speak.'+event.line:event.type,`${presentation.talkId}:${presentation.ver}:${event.shoeDraw??event.line}`);};
      playing=true;
      // PR E: the opening line over the deal, or null (goodluck plays as before).
      const opening=presentation.kind==='plan'?openingRun(presentation,{signal,commit,isCommitted:index=>committed.has(index)}):null;
      // A line buffered for this start that it did not take (sound off, an answer that speaks, another line) ends here.
      unusedOpening(presentation);
      // How long the start waits for the line (see OPENING_START_MS): until the first covered card's planned start on
      // the table clock, within the two bounds, and never past a decision's turnAt. The timeline times only the film (its
      // first take at the opening lead); goodluck's time is the window's room beyond the film (deviationMs below 0, none
      // when fitted), so that card's planned start after goodluck is its film start plus that room.
      const openingStartWait=run=>{
        const first=presentation.events.findIndex((_event,index)=>run.covers(index)),step=first<0?null:timeline?.eventIndex.get(first)??null;
        const placed=step?(fitted&&step.fit?step.fit:step):null,room=Math.max(0,-(timeline?.deviationMs??0));
        const untilCard=placed?presentation.startAt+(placed.playbackStartMs??placed.startMs)+room-tableNow():OPENING_START_MAX_MS;
        const bound=Math.max(OPENING_START_MS,Math.min(OPENING_START_MAX_MS,Number.isFinite(untilCard)?untilCard:OPENING_START_MAX_MS));
        return Math.max(0,Math.min(bound,turnAt===null?Infinity:turnAt-tableNow()));
      };
      try {
        for(const [index,event] of presentation.events.entries()){
          signal?.throwIfAborted();if(closed)return;cursor=index;
          if(opening){
            // The line replaces goodluck only once it really started; else goodluck plays in its own place, no gap.
            if(index===opening.index){
              const began=await opening.waitStart(openingStartWait(opening));
              // The socket closed while the line was awaited: the presentation ends here, the line plays on (openingRun).
              signal?.throwIfAborted();if(closed)return;
              if(began){layerEvents(event);continue;}
            }
            if(opening.covers(index)&&!committed.has(index)){
              await opening.waitCard(index,turnAt===null?MAX_STEP_WAIT_MS:Math.max(0,turnAt-tableNow()));
              signal?.throwIfAborted();if(closed)return;
              if(committed.has(index))continue;
            } else if(index>opening.index&&!opening.covers(index)&&!['turn','idle','settle'].includes(event.type))opening.stop('gesture');
            if(committed.has(index))continue;
          }
          if(event.type==='idle'||event.type==='turn'||event.type==='settle')continue;
          // A silent gesture has no time in this plan (nativeRoomSilentLines): the cards go on, its layer events still fire.
          if(event.silent===true){layerEvents(event);continue;}
          if(unavailable||skipRest||turnPassed()){commit(index);continue;}
          const step=timeline?.eventIndex.get(index)??null;let timing={},dueAt=Math.min(turnAt??Infinity,replayDueAt);
          // placed: the step's times on the (fitted) clock, the same choice filmedStepPhase makes. stepRate: its take rate.
          const placed=step?(fitted&&step.fit?step.fit:step):null;let stepRate=1;
          // The step's deadline on the table clock; a later anchor of the chain (anchorEntry) moves it with the chain.
          const stepDue=()=>Math.min(turnAt??Infinity,replayDueAt,presentation.startAt+shiftMs+(placed.playbackEndMs??placed.endMs));
          if(filmDeferred){
            if(speechLive()){
              // The answer still speaks: no film. A card lands at its step's end on the table clock (at turnAt at the
              // latest, R2a), a step without a timeline at once; a recorded line is left out without error text.
              layerEvents(event);
              if(event.type==='deal'||event.type==='reveal'){
                if(step){
                  if(!inRun&&index>0)shiftMs=Math.max(shiftMs,elapsed()-(placed.playbackStartMs??placed.startMs));
                  inRun=true;await waitQuiet(stepDue());signal?.throwIfAborted();if(closed)return;
                }
                commit(index);
              } else if(!step)inRun=false;
              continue;
            }
            // The answer ended: from this step on the plan plays with film again.
            prepareFilm();
          }
          if(step){
            if(!inRun&&index>0)shiftMs=Math.max(shiftMs,elapsed()-(placed.playbackStartMs??placed.startMs));
            inRun=true;
            let phase=filmedStepPhase(step,elapsed()-shiftMs,{fitted});
            if(phase.waitMs>0){await pause(Math.min(phase.waitMs,Math.max(0,dueAt-tableNow())),signal,hold);signal?.throwIfAborted();if(closed)return;phase=filmedStepPhase(step,elapsed()-shiftMs,{fitted});}
            if(phase.expired||skipRest||turnPassed()){
              // Its time is over on the table clock: the committed card is shown, the take is never replayed from its start.
              commit(index);
              continue;
            }
            // A separate entry clip must play whole. Anchor its exact take after
            // that clip, preserving the local chain without moving the deadline.
            if(step.beforeMs)shiftMs=Math.max(shiftMs,elapsed()-placed.playbackStartMs);
            const startMs=phase.startMs+shiftMs;stepRate=phase.rate;
            timing={startOffset:step.beforeMs?0:phase.seekS,handoverAt:step.handoverMs/1000,...(fitted?{playbackRate:phase.rate}:{}),clockTime:()=>Math.max(0,(elapsed()-startMs)*phase.rate/1000),
              // A late take glides into phase by its contact frame (filmedCatchUp), so its card lands with the hand.
              contactTime:step.contactMs/1000};
            dueAt=stepDue();
          } else inRun=false;
          layerEvents(event);
          let token,completed=false,timer,lastFrame=-1,selectedId,accepting=true,progressClip=0,progressPhase,lastProgressFrame=-1,lastReceived=0,soundUnavailable=false;
          // shown: the current film part has presented a frame. due: the step's time is over.
          let shown=false,due=false,left=false,dueTimer,resolveLeft;
          const clip=new AbortController();
          const relay=()=>clip.abort(signal.reason);
          signal?.addEventListener('abort',relay,{once:true});
          let rejectStall;
          const stalled=new Promise((_,reject)=>{rejectStall=reject;});
          const leftStep=new Promise(resolve=>{resolveLeft=resolve;});
          const arm=()=>{clearTimeout(timer);timer=setTimeout(()=>{
            const error=Object.assign(new Error('shared_room_media_stalled'),{rendererTimeout:true});
            rejectStall(error);clip.abort(error);
          },mediaStallTimeoutMs);};
          const cancel=()=>{clearTimeout(timer);clearTimeout(dueTimer);const reason=new DOMException('Presentation closed','AbortError');rejectStall(reason);clip.abort(reason);};
          // Leave a step whose time is over before its current film part showed a frame. Not an error.
          const leave=()=>{if(left||clip.signal.aborted||closed||!accepting)return;left=true;clearTimeout(timer);clearTimeout(dueTimer);resolveLeft();clip.abort(stepLate());};
          leaveCurrent=leave;
          const armDue=()=>{clearTimeout(dueTimer);if(Number.isFinite(dueAt))dueTimer=setTimeout(()=>{due=true;if(!shown)leave();},Math.min(MAX_TIMER_MS,Math.max(0,dueAt-tableNow())));};
          armDue();
          // A separate entry clip and its take play whole, without the take clock, so the chain is anchored where they
          // really begin: the entry's load and the step's answer (Vera 7 Nov 2026: 300 ms) otherwise reached the next
          // joined take as lateness, and it seeked past its first frames, a jump of the hand at the shoe. Only the
          // film that really plays decides: the shoe entry ('before') and the exact take after an entry that played. A
          // step without its entry, the untimed standard and the exit ('after') never move the chain. The step's own
          // deadline moves with it, so the exit is not left as late.
          let entryPlayed=false;
          const anchorEntry=value=>{
            if(!step?.beforeMs||value.phase!=='frame'||value.clip!==progressClip||lastProgressFrame>=0)return;
            if(value.role==='before')entryPlayed=true;
            else if(value.role!=='take'||!entryPlayed)return;
            const at=elapsed()-(value.role==='before'?placed.playbackStartMs:placed.startMs)-value.time*1000/(value.role==='take'?stepRate:1);
            if(at<=shiftMs)return;
            shiftMs=at;
            dueAt=stepDue();if(dueAt>tableNow())due=false;armDue();
          };
          const progress=value=>{
            if(clip.signal.aborted||closed||!accepting||!Number.isInteger(value?.clip)||value.clip<1||value.clip>4)return;
            if(progressPhase==='play'&&Number.isFinite(value.time)&&value.time>=0)anchorEntry(value);
            if(value.phase==='prepare'&&value.clip===progressClip+1){progressClip=value.clip;progressPhase='prepare';lastProgressFrame=-1;lastReceived=0;shown=false;if(due){leave();return;}arm();}
            else if(value.clip===progressClip){
              if(value.phase==='play'&&progressPhase==='prepare'){progressPhase='play';arm();}
              // New verified-buffer bytes renew the lease: a slow download is
              // bounded by silence and the frozen total, never by its length.
              else if(value.phase==='download'&&progressPhase==='play'&&Number.isSafeInteger(value.received)&&value.received>lastReceived){lastReceived=value.received;arm();}
              else if(value.phase==='frame'&&progressPhase==='play'&&Number.isFinite(value.time)&&value.time>=0&&value.time>lastProgressFrame){lastProgressFrame=value.time;shown=true;arm();}
              else if(value.phase==='complete'&&progressPhase==='play'){progressPhase='complete';arm();}
            }
          };
          cancelCurrentClip=cancel;arm();
          placeCurrent=()=>{if(token!==undefined&&!committed.has(index))cards.finish(token,event.shoeDraw,false);};
          try {
            const outcome=await Promise.race([stalled,leftStep,Promise.resolve().then(()=>{clip.signal.throwIfAborted();return media.present(event,{signal:clip.signal,onProgress:progress,...timing,
              onUnavailable:()=>{if(!clip.signal.aborted&&!closed&&accepting)unavailable=true;},
              onSoundUnavailable:()=>{if(event.type==='speak'&&!clip.signal.aborted&&!closed&&accepting)soundUnavailable=true;},
              // K04 F9: a stalled take whose card this cursor already shows ends its step without error text.
              shown:()=>token!==undefined&&!committed.has(index)&&cards.shown?.(token)===true,
              onSelected:(video,source)=>{clip.signal.throwIfAborted();if(closed||!accepting)return;
                if(video?.id!==selectedId){selectedId=video?.id;lastFrame=-1;}
                if((event.type==='deal'||event.type==='reveal')&&!committed.has(index))token=cards.begin(video,source);},
              onFrame:time=>{if(clip.signal.aborted||closed||!accepting)return;
                // Repeated frozen frames do not prove a live clip. A new verified
                // fallback may start at zero, but selection alone renews no lease.
                if(Number.isFinite(time)&&time>=0&&time>lastFrame){lastFrame=time;shown=true;arm();}
                if(token!==undefined&&!committed.has(index))cards.frame(token,time);}});})]);
            if(!left){
              clip.signal.throwIfAborted();completed=outcome;
              if(completed===false&&!soundUnavailable)onError('shared_room_media_unavailable');
            }
          } finally {
            accepting=false;clearTimeout(timer);clearTimeout(dueTimer);signal?.removeEventListener('abort',relay);
            if(cancelCurrentClip===cancel)cancelCurrentClip=null;
            placeCurrent=null;if(leaveCurrent===leave)leaveCurrent=null;
            if(!closed&&(left?!signal?.aborted:!clip.signal.aborted)&&!committed.has(index)){
              committed.add(index);
              if(token!==undefined)cards.finish(token,event.shoeDraw,completed===true);
              else if(event.type==='deal')cards.show(event.shoeDraw);
              if(event.type==='reveal')cards.reveal(state.round);
            }
          }
        }
        // The line may run on past the last card (the dealer at rest); the table waits for it like for a take.
        if(opening){await opening.done;signal?.throwIfAborted();}
        restoredThrough=presentation.ver;completedSequence=true;
      } finally {
        opening?.stop('presentation-ended');
        clearTimeout(turnTimer);clearTimeout(supersedeTimer);superseded?.removeEventListener('abort',onSuperseded);playing=false;
        if(completedSequence&&!closed&&!signal?.aborted){
          // A state held during the plan reaches the cards and the dealer now.
          if(held)cards.sync(state.round);
          // A chat answer that still speaks keeps the dealer; it gives the dealer back to the idle film when it ends.
          const ready=readyOf(state);resting=`${ready}:${sharedIdlePhase(state)}`;media.state({action:false,speech:speechLive(),ready});
        }
        held=false;
        // An answer that waited for this presentation may begin, after the client has handed over the next committed
        // state it queued meanwhile (shared-room-client.mjs pump: microtasks only), so it does not slip in between.
        setTimeout(wakeGate,0);
      }
    },
    // One chat answer's speech (PR 3, plan-chatt-tal-lipsync §3). Never cut (Jakob 10 Nov 2026): answers play one at a
    // time in arrival order, and a presentation does not stop one that speaks. The player takes its ticket and buffers at
    // once; its last check before the sound (beforeStart with the answer's length) waits until no presentation plays or
    // waits, no earlier answer is left, and a betting window does not close within the spoken part plus a margin. An
    // idle body's silent tail after the voice gives way to whatever waits (yieldTail). After
    // ANSWER_WAIT_MS it ends as text. Resolves {speech:'played'|'text-only'|'cancelled',reason?} ('cancelled' with
    // 'disconnect' for a reconnect that gave up or named another room or configuration, 'dealer' for a dealer that
    // leaves, 'closed' for the closed table; a socket that is only exchanged cancels nothing); rejects for a descriptor
    // of another dealer, a missing authority or the caller's own abort.
    // The text always stands in the chat panel; #caption shows it only when the answer is NOT spoken (text-only, incl. a failure mid-speech).
    async speak(descriptor,{signal}={}){
      signal?.throwIfAborted();
      if(closed||!state)throw new Error('shared_room_media_authority_unavailable');
      const text=descriptor?.exactText;
      if(!SPEECH_KINDS.has(descriptor?.kind)||typeof text!=='string'||!text.trim()||text.length>500)throw new Error('shared_room_speech_invalid');
      if(!dealerId||descriptor.dealerId!==dealerId)throw new Error('shared_room_speech_dealer_mismatch');
      const roomId=state.roomId,configVersion=state.configVersion;
      // gating: it waits at its gate. endTail: the player's handle once the voice has ended (onVoiceEnd); tailEnded: it
      // was used. prepare, layer: what the player handed over before the answer's turn.
      const owner={controller:new AbortController(),live:false,reason:null,leaveGate:null,gating:false,endTail:null,tailEnded:false,prepare:null,layer:null};
      owner.stop=reason=>{if(owner.controller.signal.aborted)return;owner.reason=reason;owner.controller.abort(new DOMException('Shared room speech '+reason,'AbortError'));};
      answers.push(owner);
      const relay=()=>owner.stop('caller');signal?.addEventListener('abort',relay,{once:true});
      // Same room, binding and dealer as when the answer arrived, and the player still listens.
      const current=()=>{
        owner.controller.signal.throwIfAborted();
        if(closed||state.roomId!==roomId||state.configVersion!==configVersion||descriptor.dealerId!==dealerId)throw new Error('shared_room_speech_stale');
        if(muted())throw new Error('shared_room_speech_muted');
      };
      const textOnly=reason=>{caption?.show(text);return{speech:'text-only',reason,...(reason==='muted'?{action:SHARED_ROOM_SOUND_ACTION}:{})};};
      let waitTimedOut=false;
      // The answer's turn: nothing plays or waits to be presented, no earlier answer is left (one whose silent tail was
      // ended is done), the window leaves room for its spoken part.
      const turn=lengthMs=>!presentationPending()&&!speechLive()&&answers.find(answer=>!answer.tailEnded)===owner&&!deadlineTooClose(lengthMs);
      // An answer at its gate first ends the silent tail of the one that holds the dealer.
      const turnNow=lengthMs=>{yieldTail();return turn(lengthMs);};
      const take=()=>{owner.live=true;speaking=owner;media.state({speech:true,ready:false});};
      const waitTurn=lengthMs=>new Promise((resolve,reject)=>{
        current();owner.gating=true;
        if(turnNow(lengthMs)){owner.gating=false;take();resolve();return;}
        let poll,limit;
        const finish=error=>{owner.gating=false;clearInterval(poll);clearTimeout(limit);gateWaiters.delete(check);owner.leaveGate=null;
          owner.controller.signal.removeEventListener('abort',abort);if(error)reject(error);else resolve();};
        // Runs synchronously when the previous answer ends, so the next one takes the dealer before it would rest.
        const check=()=>{try{current();}catch(error){finish(error);return;}if(turnNow(lengthMs)){take();finish();}};
        const abort=()=>finish(owner.controller.signal.reason);
        poll=setInterval(check,ANSWER_POLL_MS);
        limit=setTimeout(()=>{waitTimedOut=true;finish(new Error('shared_room_speech_wait_timeout'));},ANSWER_WAIT_MS);
        gateWaiters.add(check);owner.controller.signal.addEventListener('abort',abort,{once:true});
        owner.leaveGate=()=>finish(new Error('shared_room_speech_ended'));
      });
      const prepareClip=(compositing,framing,sourceFit)=>sourceFit?composition?.prepareClip(compositing??undefined,framing,{sourceFit}):composition?.prepareClip(compositing??undefined,framing);
      // The silent tail gives way, so the window needs room for the spoken part only (voicedMs), else the whole length.
      const gate=async({durationMs,voicedMs}={})=>{
        await waitTurn([voicedMs,durationMs].find(ms=>Number.isFinite(ms)&&ms>0)??0);
        // The answer holds the dealer: the preparation and mouth layer kept while it buffered reach the composition
        // now, in this order, before its first frame.
        const prepare=owner.prepare;owner.prepare=null;
        if(prepare)await prepareClip(...prepare);
        current();
        const layer=owner.layer;owner.layer=null;
        if(layer){layerOwner=owner;composition?.setMovingSpeechLayer(layer);}
      };
      // Whether the answer holds the dealer now: its turn came, no other answer took over and its tail was not ended.
      const owns=()=>speaking===owner&&!owner.tailEnded;
      try{
        if(muted())return textOnly('muted');
        if(!PLAYABLE_SPEECH_KINDS.has(descriptor.kind))return textOnly('speech_kind_unsupported');
        if(!playSpeech)return textOnly('speech_player_unavailable');
        // The ticket holds 15 s: the player redeems it now and buffers while the answer waits for its turn.
        await playSpeech(descriptor,{exactText:text,dealerId,requestId:descriptor.requestId,mount:host,signal:owner.controller.signal,
          // The player's last check before the sound carries the answer's length and spoken part; that one waits for the turn.
          beforeStart:async options=>{if(options&&Object.hasOwn(options,'durationMs'))await gate(options);else current();},
          assertCurrent:current,
          // The player buffers while a deal plays or another answer speaks. Until the answer's turn its preparation and
          // mouth layer are kept for the gate and nothing is drawn; once it no longer holds the dealer (another answer
          // took over, its tail was ended) nothing it draws reaches the room either.
          // A body sequence passes its step videos' klippassning and each frame's own media time through.
          prepareRendering:(...args)=>{if(!owner.live){owner.prepare=args;return;}if(owns())return prepareClip(...args);},
          renderFrame:(video,presented,mediaTime)=>!owns()||((mediaTime===undefined?composition?.renderFrame(video,presented):composition?.renderFrame(video,presented,mediaTime))??false),
          setMovingSpeechLayer:layer=>{
            if(!owner.live){owner.layer=layer;return;}
            // Its null clears only its own layer, never one another answer or an opening line has set since.
            if(layer===null?layerOwner!==owner:!owns())return;
            layerOwner=layer===null?null:owner;composition?.setMovingSpeechLayer(layer);
          },
          // The voice has ended; an idle body's silent tail follows. It gives way at once if something waits.
          onVoiceEnd:endTail=>{owner.endTail=endTail;if(speaking===owner&&yieldTail())wakeGate();},
          // A spoken answer shows no text in the middle of the picture: the chat panel already holds it.
          onStart:()=>{}});
        return{speech:'played'};
      }catch(error){
        if(owner.reason==='caller')throw signal?.reason??error;
        // Its voice was heard whole; the session may still end with an error after its tail gave way.
        if(owner.tailEnded)return{speech:'played'};
        if(owner.reason)return{speech:'cancelled',reason:owner.reason};
        if(waitTimedOut&&!owner.live)return textOnly('speech_wait_timeout');
        return textOnly(muted()?'muted':'speech_playback_failed');
      }finally{
        signal?.removeEventListener('abort',relay);owner.leaveGate?.();
        const at=answers.indexOf(owner);if(at>=0)answers.splice(at,1);
        if(speaking===owner)speaking=null;
        // The next answer that waits at its turn takes the dealer now (synchronously), else a presentation may begin.
        wakeGate();
        // Only an answer that ended itself (or its caller) gives the dealer back to the idle film, and only when no
        // other answer took it and no presentation owns it (the presentation plays its next step with film instead).
        if(owner.live&&!closed&&[null,'caller'].includes(owner.reason)&&!playing&&!speechLive())media.state({speech:false,ready:readyOf(state)});
        if(owner.live)quietWake?.();
      }
    },
    // PR E: this socket's ticket for a start's opening line (shared-room-client.mjs onOpeningSpeech). Förbuffring: a
    // ticket marked buffer came before the start; its line is buffered now (bufferOpening).
    openingSpeech(value){
      if(closed||!value?.speech)return;
      if(value.buffer===true)bufferOpening(value);
      else if(Number.isSafeInteger(value.ver))openingTickets.offer(value);
    },
    // Smet slut (Jakob 11 Nov 2026): the server's recorded line outside every plan (shared-room-client.mjs onRecordedLine),
    // played as the dealer's own clip (local-presentation.mjs playRecordedLine) only in a pause: sound on, the same config,
    // no answer that speaks or waits, no presentation that plays or waits and no betting window that closes within it.
    // Otherwise it is left out without text. An answer or a presentation that comes meanwhile takes the dealer at once
    // (their media.state stops it), as for the idle film. Resolves true when it played.
    async recordedLine(value){
      if(closed||!state||muted()||value?.configVersion!==state.configVersion||speechLive()||answers.length||presentationPending()
        ||deadlineTooClose(RECORDED_LINE_MS)||typeof media.playRecordedLine!=='function')return false;
      try{return await media.playRecordedLine(value.line,value.speechTake)===true;}catch{return false;}
    },
    // The reconnect gave up (the table is offline until Återanslut): nothing that speaks or waits outlives it.
    connectionLost(){if(!closed)stopSpeech('disconnect');},
    // The dealer leaves the table (Dealerbyte): its speech ends before its exit.
    stopSpeech(reason='dealer'){if(!closed){openingLive?.close();stopSpeech(reason);}},
    close(){if(closed)return;closed=true;openingTickets.clear();openingLive?.close();stopSpeech('closed');previousSignal?.removeEventListener('abort',abortMedia);cancelCurrentClip?.();media.close();cards.close();composition?.close();},
  });
}

export async function mountSharedRoomPresentation({ document, window, selection, onReady, onError, onRecovered = () => {}, signal, transport = null,
  createComposition=createLayerComposition, loadAdapters=()=>Promise.all([import('./performance-player.mjs'),import('./local-presentation.mjs'),import('./local-card-overlay.mjs')]),
  loadSpeechPlayer=()=>import('../../../packages/presentation/runtime/generated-speech-player.mjs'), configRetryDelaysMs = CONFIG_RETRY_MS, arriving = false }) {
  if(!Array.isArray(configRetryDelaysMs)||configRetryDelaysMs.length>4||!configRetryDelaysMs.every(ms=>Number.isSafeInteger(ms)&&ms>=0&&ms<=5000))
    throw new TypeError('shared_room_invalid_options');
  if(selection.presentation!=='local')throw new Error('shared_room_presentation_adapter_unavailable');
  const host=document.getElementById('scene');
  const dealer=selection.registeredDealers?.find(row=>row.id===selection.dealer);
  if(!host||!dealer||selection.localDealer!==dealer.id||!/^[a-z0-9_-]{1,128}$/.test(selection.roomId??''))throw new Error('shared_room_presentation_binding_missing');
  let filmedProfile=null,appearance={background:null,table:null};
  signal?.throwIfAborted();
  const [{PerformancePlayer},{createLocalPresentation},{createLocalCardOverlay}]=await loadAdapters();
  signal?.throwIfAborted();
  const composition=createComposition(document,selection.composition);
  // The table never waits for the dealer's film (K04 at 400 kbit/s). Until the
  // first verified dealer frame, the dealer's place says so instead of staying blank.
  const placeholder=document.createElement('p');placeholder.className='shared-room-dealer-placeholder';
  placeholder.setAttribute('role','status');placeholder.setAttribute('aria-live','polite');placeholder.textContent=DEALER_LOADING;host.append(placeholder);
  let dealerShown=false;
  const dealerFrame=()=>{if(!dealerShown){dealerShown=true;placeholder.remove();}onReady(dealer.id);};
  let player;
  let media,cards,version=0,muted=!readSound(window),lastLayout,currentPresentation,currentConnection,latest,restoreColor=()=>{},restoreLook=()=>{};
  const sound=document.getElementById('sound-btn');
  // Preview 28 Oct 2026: the toggle restarted the presentation (state({}) stops the film that plays), so it cut the
  // line it was meant to make heard. Now only the playing line's video.muted changes.
  const onSound=()=>{muted=!muted;writeSound(window,!muted);paintSound();media?.sound?.();composition?.setBackgroundAudioMuted?.(muted);};
  const paintSound=()=>{if(sound){sound.textContent=muted?'🔇':'🔊';sound.setAttribute('aria-label',muted?'Slå på dealerljud':'Stäng av dealerljud');sound.setAttribute('aria-pressed',String(!muted));}};
  try {
    player=new PerformancePlayer({host});
    const send=(url,options)=>{
      const requestPort=transport?.request??window.fetch.bind(window);
      return requestPort(url,{...options,credentials:'same-origin',mode:'same-origin',redirect:'error',
        signal:combineTimedAbortSignals([signal,currentConnection,options.signal],10000)});
    };
    // The configuration is read again like the binding (shared-room-app.mjs read): see CONFIG_RETRY_MS.
    // The owner's or the WS generation's abort, or another failure, stops it.
    const readConfig=async(url,options)=>{
      for(let attempt=0;;attempt++){
        let response;
        try{response=await send(url,options);}
        catch(error){
          if(attempt>=configRetryDelaysMs.length||signal?.aborted||options.signal?.aborted||!['TypeError','TimeoutError'].includes(error?.name))throw error;
        }
        if(response){
          if(![502,503,504].includes(response.status)||attempt>=configRetryDelaysMs.length)return response;
          try{await response.body?.cancel();}catch{}
        }
        await pauseUnlessAborted(configRetryDelaysMs[attempt],[signal,currentConnection,options.signal]);
      }
    };
    const request=(url,options={})=>{
      const config=url==='/api/presentation/config'||url.startsWith('/api/presentation/config?');
      if(config)
        url=url.replace('/api/presentation/config',`/api/presentation/shared-room/${selection.roomId}/config`);
      else if(url==='/api/presentation/idle-advice')url=`/api/presentation/shared-room/${selection.roomId}/idle-advice`;
      if(url==='/api/presentation/select'){
        if(!currentPresentation||currentPresentation.ver!==version)throw new Error('shared_room_media_authority_unavailable');
        const body=JSON.parse(options.body);
        if(body.version!==currentPresentation.ver)throw new Error('shared_room_media_authority_unavailable');
        options={...options,body:JSON.stringify({...body,sharedRoom:{roomId:currentPresentation.roomId,ver:currentPresentation.ver,talkId:currentPresentation.talkId}})};
      }
      return config&&[undefined,'GET'].includes(options.method)?readConfig(url,options):send(url,options);
    };
    // K04 (comparison with Kevin's table, B4): the idle rotation learns when a player decides, as on the native table.
    // Its idle films skip the per-play package read (two passes through the engine's global lock per player and
    // clip): the server confirmed this binding for its window, and the WS binding and 409 stale catch a change.
    media=await createLocalPresentation({player,host,dealerId:dealer.id,entry:selection,arriving:arriving===true,version:()=>version,idlePhase:()=>sharedIdlePhase(latest),idleConfigRead:false,
      muted:()=>muted,composition,transport:{request},receipt:()=>{},onIdle:dealerFrame,onBusy:()=>{},
      // A film step this player could not play reaches the engine's log (shared-room-film-report.mjs, 11 Nov 2026).
      onFilmFailed:createFilmFailureReport({roomId:selection.roomId,env:window,fetch:(url,options)=>(transport?.request??window.fetch.bind(window))(url,options)}),
      // A dealer that cannot be shown releases a background film deferred for its first frame.
      onError:error=>{if(!dealerShown){placeholder.textContent=DEALER_UNAVAILABLE;composition?.dealerUnavailable?.();}onError(error);},onRecovered});
    signal?.throwIfAborted();
    // The dealer's landings come with the room's locked configuration (its frozen material or package row), so a
    // new dealer with its own (copied) landings lays out cards and the boxes like PAOW, not the row.
    filmedProfile=frozenFilmedProfile(dealer.id,{filmedMaterial:media.filmedMaterial,filmedProfile:media.filmedProfile});
    cards=createLocalCardOverlay(host,{dealerLabel:dealer.label,filmedProfile,onProp:(rect,plane,time)=>composition?.setPropCard?.(rect,plane,time),
      filmedVariants:frozenFilmedVariants(dealer.id,{filmedMaterial:media.filmedMaterial})});
    // Apply only this server binding's N2 values. Shared tables never read a personal dealer/colour override or
    // query-string choice here; the player's own background and table (Utseende) are the one personal choice.
    const chosen=resolvePlayerSelection({choices:selection.choices,branding:selection.branding,currentDealer:dealer.id,composition:selection.composition,
      stored:sharedAppearanceStored(readChoices(appearanceStorage(window),selection.operator))});
    appearance={background:chosen.applyBackground?chosen.backgroundValue:null,table:chosen.tableValue??null};
    if(chosen.applyBackground)composition?.setBackground(chosen.backgroundValue);
    if(chosen.tableValue)composition?.setTable(chosen.tableValue);
    restoreColor=roomColor(document,chosen.tableColor);
    // Spelkonsolen: the panel theme and chip look this binding's branding names (table-console.css).
    restoreLook=applyTableLook(document,selection.branding);
    // The room's table colour tones the felt itself (compositor.js feltTone), not only the controls' accents.
    if(chosen.feltColor)composition?.setTableTone?.(chosen.feltColor);
  } catch(error){media?.close();cards?.close();player?.dispose();composition?.close();restoreColor();restoreLook();placeholder.remove();throw error;}
  // The speech player loads with the first chat answer, never with the table.
  const captionNode=document.getElementById('caption');let captionTimer;
  const caption={show(text){if(!captionNode)return;clearTimeout(captionTimer);captionNode.textContent=text;captionNode.classList?.add('show');
    captionTimer=setTimeout(()=>captionNode.classList?.remove('show'),Math.min(27000,3000+text.length*70));}};
  const ports=createSharedRoomPresentationPorts({media,cards,composition,onError,onPresentation:value=>{currentPresentation=value;},filmedProfile,dealerId:dealer.id,
    host,muted:()=>muted,caption,playSpeech:async(...args)=>(await loadSpeechPlayer()).playGeneratedSpeech(...args)});
  let floorSize,floorTop;
  function layout(value=lastLayout){
    if(!value)return;lastLayout=value;
    const scene=host.getBoundingClientRect(),table=document.getElementById('table2d').getBoundingClientRect();
    const plane=composition?.referencePlane();
    const boxes=[...SEAT_BOXES];
    const width=scene.width,height=scene.height;
    // Spread the seven touch targets over the width only on a standing phone. A lying phone is the compositor's desktop
    // scene (width ≥ height): its boxes keep the desktop row and only move apart to TOUCH_ROW_PITCH_PX (touchRow),
    // so a finger has 44 px and the row stays on the table; the HUD's 860 px query here stretched the seats off it.
    const compact=isStandingPhone(width,height),touchRow=!compact&&isLyingPhone(width,height);
    // Reserve the bottom dock's height, independent of its optional placement beside
    // the desktop hand. Only the fixed-size seat circles remain on the felt.
    // The bottom controls change height with the phase (a phone's dock and chips belong to the betting window). The
    // plane keeps the tallest seen at this screen size, so cards never move between phases; a resize measures anew.
    const size=`${Math.round(width)}x${Math.round(height)}`;
    if(compact){const hud=document.getElementById('hud-bottom')?.getBoundingClientRect?.();
      if(size!==floorSize){floorSize=size;floorTop=undefined;}
      // The docked field (styles.css --shared-dock-h) stands below the scene and reserves nothing inside it; a field
      // that overlaps the scene reserves the part it covers.
      if(hud?.height>0)floorTop=Math.min(floorTop??Infinity,height,Number.isFinite(hud.top)?hud.top-scene.top:height-hud.height);}
    // On a wide screen the bottom controls give way to the boxes (shared-room-view.mjs fitScreen: below the lowest box,
    // else beside the row), so the boxes are bounded by the scene's edge, not by the controls' height; bounded by the
    // controls, a lower placement (J3, 6 Nov 2026) drew "Kort eller insatsplatser ryms inte" although nothing covered
    // it. A phone keeps its controls in place and reserves their height. So does a wide screen whose row the controls
    // could not give way to (value.reserve, review of #1046): the layout then says the row does not fit.
    const floor=compact?floorTop??height-150:value.reserve?.size===size?height-value.reserve.height:height+4,below=28;
    let projected;
    // The seats stand on the same boxes as the cards (layoutGameOverlay): centred under each box, the circle just
    // below the hand total at a fixed pixel size, in every window shape. A phone moves its seven touch targets apart
    // only as far as they need, evenly around the boxes.
    const edge=compact?rowMargin(width,boxes.length):12;
    if(plane)projected=layoutGameOverlay(plane,boxes,{left:edge,right:width-edge,top:80,bottom:Math.max(200,floor-below+16)},{compact,touchRow,filmedProfile,seatHalf:SEAT_HALF_PX});
    // Without a composition plane the seats stand on the dealer's filmed landings (shared-room-layout.mjs); the
    // calibrated row only stands in for a dealer without a filmed profile. No board or dealer is selected here.
    else projected=fallbackSeatLayout({width,height,boxes,filmedProfile,compact:Boolean(compact)});
    for(const [i,node] of value.seats.entries())node.hidden=!boxes.includes(i);
    const spotWidth=`${seatSpotWidth(projected)}px`;
    for(const item of projected.seats){const node=value.seats[item.box];Object.assign(node.style,{left:(scene.left+item.x-table.left)+'px',top:(scene.top+item.y-table.top)+'px'});node.style.setProperty('--game-seat-scale',String(projected.controlScale));node.style.setProperty('--seat-spot-w',spotWidth);}
    cards.setProjection(projected,width,height);
  }
  const unGeometry=composition?.onGeometryChange(layout);
  const resize=()=>layout();window.addEventListener('resize',resize);window.addEventListener('orientationchange',resize);
  window.visualViewport?.addEventListener('resize',resize);sound?.addEventListener('click',onSound);paintSound();
  composition?.setBackgroundAudioMuted?.(muted);
  // Utseende: the player's own background and table among the published ones, kept per company in this browser
  // (player-choices.mjs), and the background's effects and sound.
  const remember=patch=>{const storage=appearanceStorage(window);if(!storage)return;
    writeChoices(storage,selection.operator,{...readChoices(storage,selection.operator),...patch});};
  const clearBackgroundControls=composition?mountAppearanceChoices(document,{options:appearanceOptions(selection.composition),...appearance,panelClass:'tc-popover',
    experience:selection.composition?.backgroundExperience??null,
    onBackground:id=>{composition.setBackground(id);remember({background:id});},
    onTable:id=>{composition.setTable(id);remember({tableAsset:id});},
    onEffects:enabled=>composition.setBackgroundExperienceEnabled?.(enabled),
    onAudio:enabled=>{if(enabled&&muted)onSound();composition.setBackgroundAudioEnabled?.(enabled);}}):()=>{};
  // A chosen table whose picture cannot be loaded (presentation-composition.mjs onTableUnavailable): the choice is
  // forgotten and the scene's own table comes back when no round is being played.
  let tableFallback=null;
  const applyTableFallback=()=>{if(!tableFallback||latest?.phase==='round')return;const id=tableFallback;tableFallback=null;composition?.setTable(id);};
  const unTable=composition?.onTableUnavailable?.((_broken,fallback)=>{forgetTableChoice(document,appearanceStorage(window),selection.operator,fallback);
    tableFallback=fallback;applyTableFallback();});
  // Musik beside Utseende: the player's own faint casino loops, kept in this browser (table-music-choices.mjs).
  const clearConsoleSettings=mountConsoleSettings(document,{storage:appearanceStorage(window),music:sharedTableMusic()});
  const visibility=()=>composition?.setBackgroundVisible?.(!document.hidden);
  document.addEventListener?.('visibilitychange',visibility);visibility();
  let closed=false;
  const reactions=createSharedRoomReactionPlayer({
    context:{operatorSlug:selection.operator,roomId:selection.roomId,packageRevision:selection.packageRevision,dealerId:dealer.id},
    snapshot:()=>latest,connected:()=>!closed&&!signal?.aborted&&Boolean(currentConnection)&&!currentConnection.aborted&&!document.hidden,
    offer:value=>media.offerChatReaction?.(value)===true,
  });
  // Dealer kommer in / går ut: the dealer leaves a table that stood empty and comes back for its first player
  // (shared-room-scene-transitions.mjs). Without the room's frozen clips nothing plays and the dealer stays.
  const scenes=createSceneTransitionDirector({play:direction=>media.playSceneTransition?.(direction)??false});
  // Preload at the place (Kevin's shared-table.js:31,161): a box the player has just taken loads its deal takes and the
  // dealer's lines in the betting window (local-presentation.mjs prepareSeats), before the first plan asks for them.
  let takenSeats=[];
  function preloadSeats(snapshot){
    const seats=Array.isArray(snapshot?.me?.seats)?snapshot.me.seats:[],added=seats.some(box=>!takenSeats.includes(box));takenSeats=[...seats];
    // Only a download hint: a preload that throws may never fail the snapshot that seated the player (production 7 Nov 2026).
    if(added&&snapshot.phase==='bets')Promise.resolve().then(()=>media.prepareSeats?.(seats)).catch(()=>{});
  }
  const close=()=>{if(closed)return;closed=true;reactions.clear();scenes.close();clearTimeout(captionTimer);window.removeEventListener('resize',resize);window.removeEventListener('orientationchange',resize);window.visualViewport?.removeEventListener('resize',resize);sound?.removeEventListener('click',onSound);document.removeEventListener?.('visibilitychange',visibility);clearBackgroundControls();clearConsoleSettings();unGeometry?.();unTable?.();ports.close();player.dispose();restoreColor();restoreLook();placeholder.remove();};
  try{signal?.throwIfAborted();media.start();}catch(error){close();throw error;}
  // Dealerbyte: the table's new dealer comes in with its own entry clip (Dealer In) instead of standing there at once.
  if(arriving===true)Promise.resolve().then(()=>media.playSceneTransition?.('enter')).catch(()=>{});
  return Object.freeze({
    // Dealerbyte: the leaving dealer's exit clip (Dealer Out); true when it played to its end. The table's own clock
    // (shared-room-scene-transitions.mjs) stops first, so it cannot start another clip over the change.
    // A dealer that leaves says nothing more: its speech ends before the exit (it would otherwise play on over the exit
    // clip, also across a reconnect, until these ports close).
    async leave(){if(closed)return false;scenes.close();ports.stopSpeech('dealer');try{return await media.playSceneTransition?.('exit')===true;}catch{return false;}},
    restoreSnapshot(snapshot,options){if(currentConnection?.aborted)reactions.clear();latest=snapshot;applyTableFallback();preloadSeats(snapshot);scenes.observe(snapshot);currentConnection=options?.signal;version=snapshot.presentationVer;if(currentPresentation?.ver!==version)currentPresentation=null;const result=ports.restoreSnapshot(snapshot,options);reactions.flush();return result;},
    async present(...args){try{return await ports.present(...args);}finally{reactions.flush();}},layout,
    async speak(...args){try{return await ports.speak(...args);}finally{reactions.flush();}},
    react:reactions.receive,
    openingSpeech:value=>ports.openingSpeech(value),
    recordedLine:value=>ports.recordedLine(value),
    // The table's socket gave up reconnecting (shared-room-app.mjs): the speech it kept over the exchange ends.
    connectionLost:()=>ports.connectionLost(),
    // The chat's "Slå på ljud" for a text-only answer: the same toggle as the sound button.
    enableSound(){if(!closed&&muted)onSound();},
    close,
  });
}

