import { isActiveDealerId } from '../../../packages/presentation/contracts/dealer-identity.mjs';
import { recordedSpeechForVideo } from '../../../packages/presentation/contracts/recorded-speech.mjs';
import { chatTakeover, chatTakeoverWaiting, createLiveIdleController, idleLanding, IDLE_LAND_GRACE_MS } from '../../../packages/presentation/runtime/live-idle.mjs';
import { sceneTransitionPlane } from '../../../packages/presentation/contracts/scene-transitions.mjs';

// Player-facing speech and action-film texts. The browser's, server's or
// provider's reason (and HTTP status/code) stays in the receipt.
const SPEECH_FAILED = 'Talet kunde inte spelas.';
const FILM_FAILED = 'Filmen kunde inte spelas.';
// A failed step's text stays readable while the following steps start.
const FAILURE_NOTICE_MS = 6000;
// The exact file is missing (404/410) or declared unavailable by the server:
// this step ends at once, without a fallback film or another attempt.
const unavailableMedia = error => error?.code === 'local_film_unavailable' && error.retryable === false;
// K04 F5: how many server answers for a shared plan's filmed steps are asked for at a time.
const SELECT_AHEAD = 2;
// K04 F5b: how many of those answered clip files are downloaded and verified ahead at a time, on a fast link.
// K04 F7: one at a time when the link is slow or unknown (no Network Information, or below FAST_LINK_MBPS).
const WARM_AHEAD = 2, FAST_LINK_MBPS = 5;
// Spoken lines warmed after the dealer's first frame: at most this many bytes (a quarter of the verified buffer's
// 96 MB budget), the lines of every hand first.
const SPEECH_WARM_BYTES = 24 * 1024 * 1024;
// A taken place warms its boxes' deal takes before the first plan (Kevin's app.js:621, video-buffer.js:29-35): at most
// this many bytes (half of the verified buffer's 96 MB budget), the spoken lines after them within SPEECH_WARM_BYTES.
const SEAT_WARM_BYTES = 48 * 1024 * 1024;
const SPEECH_WARM_ORDER = ['placebets', 'goodluck', 'lose', 'win', 'push', 'insurance', 'double', 'dealerbust', 'blackjack', 'dealerblackjack'];
// A shared room's window moved while a read or download ran (K04 F4/F4b). The verified
// buffer reports a download's server code in serverCode. Not a failure of the dealer.
const STALE_ROOM = 'shared_room_presentation_stale';
const staleRoom = error => error?.code === STALE_ROOM || error?.serverCode === STALE_ROOM;
// Production 6 Nov 2026 (Arga Clownen, room 40d63078): 94 s into the room the room-video of the next idle clip (a
// scheduled scratch) answered 409 stale. No snapshot followed, as the room had not moved, and the idle, which waited
// for one, left the dealer still for 118 s until a hand was played. A stale answer is no proof that the room moved;
// when it has, its WS snapshot rebinds the table and state() restarts the idle anyway. So the idle carries on by
// itself: a stale clip of the policy gives way to the base loop at once, without being marked failed (its schedule
// asks for it again later), and a stale base loop is asked for again after these waits. At most this many stale
// answers in a row; a shown frame restores the budget, and a spent one waits for the room's next snapshot, as before.
const STALE_IDLE_RETRY_MS = [2000, 5000, 15000, 30000];
// Waits for work that this step does not own; leaving the step does not cancel it.
const untilAborted = (work, signal) => !signal ? work : new Promise((resolve, reject) => {
  if (signal.aborted) { reject(signal.reason); return; }
  const abort = () => reject(signal.reason); signal.addEventListener('abort', abort, { once: true });
  work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
});

export async function createLocalPresentation({ player, host, dealerId, version, receipt, onIdle, onBusy, onError = () => {}, onRecovered = () => {}, onGestureWait = () => {}, muted, composition = null, entry = null, transport = null, idlePhase = () => 'bets', idleConfigRead = true,
  connection = globalThis.navigator?.connection ?? null, idleServerRetryMs = [250, 1000], arriving = false,
  // A film step that failed ({kind, code, status, mediaId, shown}); a shared table reports it to the engine's log (11 Nov 2026).
  onFilmFailed = null }) {
  if (!Array.isArray(idleServerRetryMs) || idleServerRetryMs.length > 4 || !idleServerRetryMs.every(ms => Number.isSafeInteger(ms) && ms >= 0 && ms <= 5000))
    throw new TypeError('Invalid idle retry policy');
  if (!isActiveDealerId(dealerId)) throw new Error('Invalid presentation dealer');
  if (typeof idleConfigRead !== 'boolean') throw new TypeError('Invalid idle configuration policy');
  const request=transport?.request??((...args)=>globalThis.fetch(...args));
  const mediaUrl=video=>video.src||`/api/presentation/videos/${video.id}`;
  const context = entry?.operator ? { operatorSlug: entry.operator, roomId: entry.roomId, packageRevision: entry.packageRevision, dealerId } : null;
  const configUrl = '/api/presentation/config' + (context ? '?' + new URLSearchParams(Object.entries(context).map(([key,value])=>[key,String(value)])) : '?dealerId=' + encodeURIComponent(dealerId));
  const packageError = () => Object.assign(new Error('Presentationspaketet har ändrats. Ladda om spelet.'), { code:'studio_presentation_idle_package_changed' });
  const configurationConflict = async response => {
    const failure = await response.json().catch(() => null);
    // A shared window can advance while this read is in flight. Its next WS
    // snapshot must reauthorize the binding; the published package is not revoked.
    return failure?.error === 'shared_room_presentation_stale'
      ? Object.assign(new Error('shared_room_presentation_stale'), {code:'shared_room_presentation_stale'}) : packageError();
  };
  const response = await request(configUrl, { cache: 'no-store' });
  if (response.status === 409) throw await configurationConflict(response);
  if (!response.ok) throw new Error('Local presentation configuration unavailable');
  const config = await response.json();
  let upcoming = [], queueVersion, ahead = null;
  // K04 F5b (staging 28 Oct 2026): a room's shared configuration is bound to one dealer (config.dealer) and lists
  // only that dealer's verified media, without per-video dealer fields. Such a row belongs to the bound dealer; a
  // row that names an owner still needs this dealer, and an unbound configuration lends no unowned rows.
  const boundDealer = config.dealer?.id === dealerId;
  const owned = row => {
    const owners = [row.dealer, row.dealerId, row.classification?.dealerId].filter(owner => owner !== undefined && owner !== null);
    return owners.length ? owners.includes(dealerId) : boundDealer;
  };
  const sameStep = (item, event) => item?.type === event.type && (event.type === 'speak' ? item.line === event.line : item.shoeDraw === event.shoeDraw);
  // The lookahead moves past this step, and past earlier steps that were left before their answer arrived.
  const advance = (event, requestVersion) => {
    const index = queueVersion === requestVersion ? upcoming.findIndex(item => sameStep(item, event)) : -1;
    upcoming = index < 0 ? [] : upcoming.slice(index + 1);
  };
  const stepKey = event => ['deal', 'reveal'].includes(event?.type) && Number.isSafeInteger(event.shoeDraw)
    ? [event.type, event.shoeDraw, event.to ?? '', event.box ?? ''].join(':') : null;
  // A planned filmed step names its exact take (shared-room-presentation.mjs timeline) in this dealer's verified media.
  const plannedVideo = event => event?.filmedTake?.sha256 ? config.inventory.videos.find(row => row.sha256 === event.filmedTake.sha256 && row.available && owned(row)) ?? null : null;
  // Preview 28 Oct 2026 (48 lines in 17 hands): a shared room lists no families (config.inventory.families is []), so no
  // spoken line was ever prepared or warmed. Each one waited for select (0.9-4.3 s), then its GET (TTFB 0.5-4.4 s),
  // then its hash: 1.0-7.4 s from select to sound. A line's exact clip is the plan's speechTake (the engine attaches
  // the room's standard, shared-room-filmed-steps.mjs), else this dealer's one approved recorded take of the line in
  // the room's language (recordedSpeech.lineId). More than one candidate is no answer: select still chooses.
  let speechLanguage = ['en', 'sv'].includes(config.filmedMaterial?.language) ? config.filmedMaterial.language : null;
  const speechOf = row => row?.recordedSpeech ?? row?.classification?.recordedSpeech;
  const speechChecks = new Map();
  const speechFits = (row, line, language) => {
    const speech = speechOf(row), wanted = language ?? speech?.language;
    if (!speech || row.available !== true || !owned(row) || typeof row.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(row.sha256)) return false;
    const key = JSON.stringify([row.id, row.sha256, line, wanted]);
    if (!speechChecks.has(key)) speechChecks.set(key, recordedSpeechForVideo(row, { dealerId, lineId: line, language: wanted, takeId: speech.takeId }) !== null);
    return speechChecks.get(key);
  };
  // A silent gesture (capability v45) fills a speech slot without recorded speech. The server bound it to the
  // slot (speechTake or select); the browser plays it without sound, so nothing waits for audio or a click.
  const silentOf = row => (row?.silentGesture ?? row?.classification?.silentGesture) === true && speechOf(row) === undefined;
  const gestureFits = row => silentOf(row) && row.available === true && owned(row) && typeof row.sha256 === 'string' && /^[a-f0-9]{64}$/.test(row.sha256);
  const lineVideos = line => config.inventory.videos.filter(row => speechOf(row)?.lineId === line && speechFits(row, line, speechLanguage));
  const plannedSpeech = event => {
    if (event?.type !== 'speak' || typeof event.line !== 'string') return null;
    const ref = event.speechTake;
    if (typeof ref?.sha256 === 'string' && typeof ref.id === 'string')
      return config.inventory.videos.find(row => row.id === ref.id && row.sha256 === ref.sha256 && (speechFits(row, event.line, null) || gestureFits(row))) ?? null;
    const rows = lineVideos(event.line);
    return rows.length === 1 ? rows[0] : null;
  };
  // K04 F7 (rerun 4 on 6a158180, 400 kbit/s): lookahead files (two 1.1-1.6 MB takes at a time, more at every plan)
  // shared the link with the dealer's first idle film (912 kB), which never finished: the dealer was not shown in three
  // of four runs. Until the dealer has shown a frame, its idle file is downloaded first and kept pinned (an action that
  // stops the idle playback keeps its bytes), and no lookahead file or prepared step starts before it is verified or
  // has failed. A slow or unknown link then warms one file at a time.
  let dealerSeen = false, idleFirst = null, deferredPrepare = null;
  const lookaheadOpen = () => dealerSeen || !idleFirst;
  const warmLimit = () => connection && !connection.saveData && Number.isFinite(connection.downlink) && connection.downlink >= FAST_LINK_MBPS
    && !['slow-2g', '2g', '3g'].includes(connection.effectiveType) ? WARM_AHEAD : 1;
  const resumeLookahead = () => {
    if (closed || !lookaheadOpen()) return;
    const event = deferredPrepare; deferredPrepare = null; prepare(event); ahead?.load?.();
  };
  const seenDealer = () => { if (!dealerSeen) { dealerSeen = true; resumeLookahead(); warmSpeech(); } };
  // After the dealer's first frame, every spoken line of the room (about 7.7 MB for PAOW's ten Swedish slots) is
  // downloaded and verified into the player's buffer, one file at a time, so a line rarely waits for its bytes. The
  // buffer's own budget and LRU apply (verified-video-buffer.mjs); no lease is kept. It runs only between
  // presentations, never beside a plan's lookahead or a pending card, stops while the tab is hidden, and not at all
  // on a data saver or a 2G link. A file that fails is not asked for again by this warm.
  let speechWarm = null;
  const speechTried = new Set();
  const speechWarmRows = () => {
    const rows = [], seen = new Set();
    const lines = [...new Set(config.inventory.videos.map(row => speechOf(row)?.lineId).filter(line => typeof line === 'string'))]
      .sort((a, b) => (SPEECH_WARM_ORDER.indexOf(a) + 1 || 99) - (SPEECH_WARM_ORDER.indexOf(b) + 1 || 99));
    let bytes = 0;
    const add = row => {
      if (seen.has(row.sha256)) return true;
      bytes += Number.isSafeInteger(row.bytes) && row.bytes > 0 ? row.bytes : 0;
      if (bytes > SPEECH_WARM_BYTES) return false;
      seen.add(row.sha256); rows.push(row); return true;
    };
    for (const line of lines) {
      const takes = lineVideos(line);
      // Without the room's language only an unambiguous line is warmed.
      if (!speechLanguage && takes.length !== 1) continue;
      for (const row of takes) if (!add(row)) return rows;
    }
    // Silent gestures have no line in the browser's row and no language: after the lines,
    // each distinct gesture file (often one file in every slot) is warmed once.
    for (const row of config.inventory.videos.filter(gestureFits)) if (!add(row)) return rows;
    return rows;
  };
  function warmSpeech() {
    if (speechWarm || seatWarm || closed || packageChanged || !dealerSeen || document.hidden || action || speech || ahead || idleFirst
      || typeof player.warmLocalClip !== 'function' || connection?.saveData || ['slow-2g', '2g'].includes(connection?.effectiveType)) return;
    const row = speechWarmRows().find(item => !speechTried.has(item.sha256));
    if (!row) return;
    const own = { controller: new AbortController() }; speechWarm = own;
    Promise.resolve().then(() => player.warmLocalClip({ media: { src: mediaUrl(row), sha256: row.sha256 } }, own.controller.signal))
      .then(() => { speechTried.add(row.sha256); }, () => { if (!own.controller.signal.aborted) speechTried.add(row.sha256); })
      .finally(() => { if (speechWarm === own) { speechWarm = null; warmSpeech(); } });
  }
  // A presentation, a hidden tab or a closed table takes the link back at once. The verified buffer keeps an
  // abandoned download for its grace, so the plan that needs the same line joins it.
  const pauseSpeechWarm = () => { const own = speechWarm; speechWarm = null; own?.controller.abort(); pauseSeatWarm(); };
  // Preload at the place (Kevin's app.js:621): when the player takes boxes, this dealer's filmed deal takes for those
  // boxes (filmedProfile.takes by target) are downloaded and verified into the buffer one file at a time, then the
  // spoken lines, before the first plan asks for them. The buffer's budget and LRU apply; nothing is decoded or shown.
  // A plan, a hidden tab or a closed table stops it (pauseSpeechWarm); the plan's own lookahead then takes over.
  let seatWarm = null;
  const seatTried = new Set();
  // A full profile lists its takes ({key, target, sha256}); a studio copy's frozen row (kind 'copy', production 7 Nov
  // 2026: Vera) keys them by take key ("4:base": {sha256}), whose target is the part before the colon (filmed-profile.mjs).
  // Read as an array only, the copy threw in the snapshot that seated the player and failed the whole table.
  const profileTakes = () => {
    const takes = config.filmedProfile?.takes;
    if (Array.isArray(takes)) return takes;
    if (!takes || typeof takes !== 'object') return [];
    return Object.entries(takes).map(([key, take]) => ({ ...(take && typeof take === 'object' ? take : {}), target: take?.target ?? key.split(':')[0] }));
  };
  const seatWarmRows = boxes => {
    const targets = new Set(boxes.filter(box => Number.isInteger(box) && box >= 0 && box < 7).map(box => String(box + 1)));
    const takes = profileTakes().filter(take => targets.has(String(take?.target)));
    const rows = [], seen = new Set();let bytes = 0;
    for (const take of takes) {
      const row = config.inventory?.videos?.find(item => item.sha256 === take.sha256 && item.available !== false && owned(item));
      if (!row || seen.has(row.sha256)) continue;
      bytes += Number.isSafeInteger(row.bytes) && row.bytes > 0 ? row.bytes : 0;
      if (bytes > SEAT_WARM_BYTES) break;
      seen.add(row.sha256); rows.push(row);
    }
    return [...rows, ...speechWarmRows().filter(row => !seen.has(row.sha256))];
  };
  function pauseSeatWarm() { const own = seatWarm; seatWarm = null; own?.controller.abort(); own?.done(false); }
  function warmSeats(boxes) {
    pauseSeatWarm();
    if (closed || packageChanged || document.hidden || action || ahead || typeof player.warmLocalClip !== 'function'
      || connection?.saveData || ['slow-2g', '2g'].includes(connection?.effectiveType)) return Promise.resolve(false);
    const rows = seatWarmRows(boxes).filter(row => !seatTried.has(row.sha256) && !speechTried.has(row.sha256));
    if (!rows.length) return Promise.resolve(true);
    let done;const finished = new Promise(resolve => { done = resolve; });
    const own = { controller: new AbortController(), done: value => done(value) }; seatWarm = own;
    const next = () => {
      if (seatWarm !== own) return;
      const row = rows.shift();
      if (!row) { seatWarm = null; done(true); warmSpeech(); return; }
      Promise.resolve().then(() => player.warmLocalClip({ media: { src: mediaUrl(row), sha256: row.sha256 } }, own.controller.signal))
        .then(() => { seatTried.add(row.sha256); }, () => { if (!own.controller.signal.aborted) seatTried.add(row.sha256); })
        .finally(next);
    };
    next();
    return finished;
  }
  const idleFirstFor = video => {
    if (dealerSeen || idleFirst || closed || typeof player.warmLocalClip !== 'function' || !/^[a-f0-9]{64}$/.test(video?.sha256 ?? '')) return;
    const first = { controller: new AbortController() }; idleFirst = first;
    Promise.resolve().then(() => player.warmLocalClip({ media: { src: mediaUrl(video), sha256: video.sha256 } }, first.controller.signal))
      .catch(() => {}).finally(() => { if (idleFirst === first) { idleFirst = null; resumeLookahead(); warmSpeech(); } });
  };
  const prepare = event => {
    if (!event || queueVersion !== version() || closed) return;
    if (!lookaheadOpen()) { deferredPrepare = event; return; }
    // A planned filmed step names its exact take (shared-room-presentation.mjs timeline): that file is prepared in
    // the hidden element before its time (K public/shared-table.js:310, app.js:118-125), not the family's standard.
    const exact = plannedVideo(event) ?? plannedSpeech(event);
    const family = exact ? null : config.inventory.families?.find(row => row.dealerId === dealerId && (
      event.type === 'speak' ? row.eventId.startsWith('speak.') && row.situation === event.line :
      event.type === 'reveal' ? row.eventId === 'reveal.dealer' :
      event.to === 'dealer' ? row.eventId === 'deal.dealer' && row.situation === (event.faceDown ? 'dealer-hole' : 'dealer-up') :
      row.eventId.startsWith('deal.player.') && row.situation === `box${event.box}`));
    const video = exact ?? config.inventory.videos.find(row => family?.standardIds.includes(row.id) && row.available);
    if (video) player.prepareLocalClip?.({ media: { src: mediaUrl(video), sha256: video.sha256 } });
  };
  // A published room follows the composition's saved per-phase clip modes from
  // Admin (idle, deal, reveal, speak). Only Studio rehearsal keeps a local
  // mode control; the player never widens or narrows the saved selection.
  const SELECTION_MODES = ['off', 'rules', 'random', 'shadow', 'active'];
  // Without saved modes a published room plays standard clips only ('off').
  const roomModes = context ? (config.openclaw && typeof config.openclaw === 'object' && !Array.isArray(config.openclaw) ? config.openclaw : {}) : null;
  const phaseOf = type => type === 'speak' ? 'speak' : type === 'reveal' ? 'reveal' : type === 'deal' ? 'deal' : 'idle';
  const roomMode = type => { const value = roomModes?.[phaseOf(type)]; return SELECTION_MODES.includes(value) ? value : 'off'; };
  let action = false, speech = false, ready = false, closed = false, active = null, serial = 0, mode = roomModes ? roomMode('idle') : config.defaultMode === 'active' ? 'active' : 'off', presentationKind = null, packageChanged = false;
  const selectionMode = type => roomModes ? roomMode(type) : mode;
  const configurationSource = config.configurationSource || 'lab/project.json';
  receipt({ event: 'configuration', state: 'selected', mode, projectRevision: config.projectRevision || config.revision, configurationSource, ...(roomModes ? { modeSource: 'composition' } : {}) });
  const status = document.createElement('div'); status.className = 'local-presentation-status'; status.setAttribute('role', 'status'); host.append(status);
  let failureUntil = 0;
  const showFailure = text => { status.textContent = text; failureUntil = Date.now() + FAILURE_NOTICE_MS; };
  const control = document.createElement('select'); control.setAttribute('aria-label', 'Klippval');
  for (const [value, text] of [['off','Standard'],['rules','Regler'],['random','Slump'],['active','OpenClaw'],['shadow','OpenClaw · skugga']]) {
    const option = document.createElement('option'); option.value = value; option.textContent = text; control.append(option);
  }
  control.value = mode;
  control.className = 'local-presentation-mode'; if (!roomModes) host.append(control);
  const hasOwnIdlePolicy = config.idlePolicy?.familyId === `${dealerId}/idle.ready/ready`;
  const readIdlePhase = () => { try { return idlePhase() === 'decide' ? 'decide' : 'bets'; } catch { return 'bets'; } };
  const idle = !hasOwnIdlePolicy ? null : createLiveIdleController({ policy: config.idlePolicy, inventory: config.idleInventory ?? config.inventory, dealerId, seed: crypto.getRandomValues(new Uint32Array(1))[0],
    initialScene: { active: true, visible: !document.hidden, identity: dealerId, revision: String(version()) } });
  const still = document.createElement('canvas'); still.className = 'local-presentation-film local-presentation-still'; host.append(still);
  const hold = video => { if (composition) { composition.hold(video); return; } if (!video.videoWidth) return; still.width = video.videoWidth; still.height = video.videoHeight; still.getContext('2d').drawImage(video, 0, 0); };
  let idleRun = 0, idleError = null, idleDuringAction = false, pendingRule = null, idleRetryTimer = null, idleRetries = 0, idleFailed = false;
  // Dealer går ut (capability v46): after an exit clip the empty scene stays held; no idle until the dealer
  // enters again or a game step needs the dealer at the table.
  // Dealerbyte (Jakob 7 Nov 2026): a dealer who takes over the table starts away and comes in with its entry clip
  // (playSceneTransition('enter')); an entry that plays nothing brings it to idle as before.
  let departed = arriving === true, scene = null;
  // Smet slut: the recorded line outside a plan that holds the stage (playRecordedLine); a state() that sets action takes it.
  let lineClaim = null;
  // The idle's seam (klippgranskning UPPSPELNING.md 2026-11-06, punkt 1 and 3; K app.js:152-163, 237-239). Measured on a
  // 39-frame idle: a new element after 'ended' left 83 ms median (117 ms max) between frames, 100 ms at six times
  // slower CPU; an element made ready beforehand 33 ms. When an idle film shows its first frame, the next idle film
  // (idle.upcoming(), the same loop without a policy) is prepared in the player's idle slot, and its package read, where
  // the film reads one, starts at once. The playing film hands over on its last frame when that element can play on;
  // otherwise it ends at 'ended' and the next film still takes the prepared element. A step's prepared file goes first
  // and frees the slot (performance-player.mjs), and a plan's lookahead files go before it (K04 F7).
  let idleNext = null;
  // An accepted chat clip that may take over the base loop (startChatTakeover): { videoId, since, timer, onLimit }.
  // Dropped while the base lands for it, the landing goes on as any other (startLanding): a deal waits for it, and its
  // hard limit cuts it as before.
  let takeover = null;
  const dropTakeover = () => {
    clearTimeout(takeover?.timer);
    if (takeover && landing?.onLimit === takeover.onLimit) landing.onLimit = null;
    takeover = null;
  };
  const idleSeamOpen = () => typeof player.prepareIdleClip === 'function' && !closed && !packageChanged && !document.hidden && !departed
    && !(action && !idleDuringAction) && !speech && lookaheadOpen() && !ahead;
  const idleVideo = videoId => config.inventory.videos.find(item => item.id === videoId && item.dealer === dealerId) ?? null;
  const upcomingIdle = () => {
    if (!idle) return config.dealerIdle?.[dealerId] ?? null;
    const next = idle.upcoming?.();
    return next ? idleVideo(next.videoId) : null;
  };
  const dropIdleNext = () => { dropTakeover(); idleNext?.controller.abort(); idleNext = null; player.cancelIdlePreparation?.(); };
  function prepareNextIdle() {
    if (!idleSeamOpen()) return;
    const video = upcomingIdle();
    if (!/^[a-f0-9]{64}$/.test(video?.sha256 ?? '')) return;
    const phase = idle?.mode === 'rotation' ? readIdlePhase() : null;
    if (!player.prepareIdleClip({ media: { src: mediaUrl(video), sha256: video.sha256 } })) return;
    if (idleNext?.sha256 === video.sha256 && idleNext.version === version()) { idleNext.phase = phase; return; }
    idleNext?.controller.abort();
    const controller = new AbortController(), read = context && idleConfigRead ? request(configUrl, { signal: controller.signal, cache: 'no-store' }) : null;
    read?.catch(() => {});
    idleNext = { sha256: video.sha256, version: version(), phase, read, controller };
  }
  // The film that starts now takes its read ahead when it is the prepared one; any later film reads again.
  const takeIdleRead = video => {
    const next = idleNext; idleNext = null;
    return next?.sha256 === video.sha256 && next.version === version() ? next.read : null;
  };
  // Hand over only to the clip the controller will start, prepared for this table version and phase.
  const idleHandover = () => {
    const next = idleNext;
    if (!next || next.version !== version() || (next.phase !== null && readIdlePhase() !== next.phase)) return false;
    return upcomingIdle()?.sha256 === next.sha256 && player.idleClipReady?.(next.sha256) === true;
  };
  // An accepted OpenClaw or rule proposal plays at the next boundary: its file is fetched and verified now, and prepared
  // as the next idle film when it is that boundary's clip, so it does not load in the seam. A clip the player asked for
  // in chat (chat) may also take over the base loop before that boundary (startChatTakeover).
  function acceptedIdleOffer(videoId, { chat = false } = {}) {
    prepareNextIdle();
    const video = idleVideo(videoId);
    if (video && idleNext?.sha256 !== video.sha256 && typeof player.warmLocalClip === 'function' && !closed && lookaheadOpen() && !ahead
      && /^[a-f0-9]{64}$/.test(video.sha256 ?? '')) Promise.resolve().then(() => player.warmLocalClip({ media: { src: mediaUrl(video), sha256: video.sha256 } })).catch(() => {});
    if (chat) startChatTakeover(videoId);
  }
  // A clip the player asked for in chat takes over the base loop that plays (Jakob 8 Nov 2026; chatTakeover in
  // live-idle.mjs) instead of waiting up to a whole loop: once its prepared element can play on, the base lands on its
  // last frame within 400 ms (startLanding, as for a deal) or is cut on the frame it shows, and the chat clip starts
  // from that element. A file not ready within CHAT_TAKEOVER_READY_MS, a gesture that plays, a deal, a line, a hidden
  // tab or a changed scene or phase leave it to the next boundary as before. The controller does the bookkeeping
  // (takeOver): base completed, chat clip current. Readiness is asked every CHAT_TAKEOVER_POLL_MS: the player's idle
  // slot has no readiness event (idleClipReady reads the element's readyState), and the handover also depends on this
  // table's version and phase (idleHandover), so at most 30 cheap checks within the limit stand in for one.
  const CHAT_TAKEOVER_POLL_MS = 50;
  // The reason a taken-over base loop is stopped with: its receipt ends 'interrupted' with reason 'taken_over' (film()).
  const takenOver = () => Object.assign(new DOMException('Presentation taken over', 'AbortError'), { takenOver: true });
  function startChatTakeover(videoId) {
    dropTakeover();
    if (typeof idle?.takeoverOffer !== 'function' || typeof player.idleClipReady !== 'function') return;
    const own = { videoId, since: performance.now(), timer: null };
    own.onLimit = entry => stepChatTakeover(own, { landed: entry });
    takeover = own; stepChatTakeover(own);
  }
  // The base film that plays now when the controller lets this chat clip take it over ({ playId, element }), else null.
  // The scene's phase is brought up to date first, as at the boundary (resumeIdle): a proposal that no longer fits the
  // phase (a gesture while the player decides) is dropped by the controller and the base plays on.
  function takeoverTarget(own) {
    const current = landableIdle(), playId = idleRun;
    if (!current || departed || action || speech || landing || presentationKind !== 'idle' || idle.snapshot().clip?.playId !== playId) return null;
    if (idle.mode === 'rotation') idle.updateScene({ phase: readIdlePhase() });
    return idle.takeoverOffer(playId)?.videoId === own.videoId ? { playId, element: current.video } : null;
  }
  // landed: the landing (startLanding) of a base that was sped up for the chat clip and had not handed over by its
  // hard limit; it is cut now when the chat clip can start, else it plays on at its own rate to its boundary.
  function stepChatTakeover(own, { landed = null } = {}) {
    if (takeover !== own) return;
    own.timer = null;
    const target = takeoverTarget(own), waitedMs = performance.now() - own.since;
    const poll = () => { own.timer = setTimeout(() => stepChatTakeover(own), CHAT_TAKEOVER_POLL_MS); };
    const leave = () => { takeover = null; if (landed && Math.abs(landed.element.playbackRate - landed.rate) > 1e-3) landed.element.playbackRate = landed.rate; };
    // Not yet: the base has not started, or a gesture plays. Asked again until the file's limit, then left to the boundary.
    if (!target) { if (!landed && chatTakeoverWaiting(waitedMs)) poll(); else leave(); return; }
    const sha256 = idleVideo(own.videoId)?.sha256;
    if (idleNext?.sha256 !== sha256) prepareNextIdle();
    const { element } = target, ready = idleNext?.sha256 === sha256 && idleHandover();
    const decision = landed ? { action: ready ? 'cut' : 'wait' } : chatTakeover({ base: true, ready, waitedMs, duration: element.duration,
      currentTime: element.currentTime, playbackRate: element.playbackRate, paused: element.paused, ended: element.ended, seeking: element.seeking });
    if (decision.action === 'prepare') { poll(); return; }
    // The seam hands over on the last frame (idleHandover names the chat clip); a late end comes back here (onLimit).
    if (decision.action === 'land') { if (!startLanding({ onLimit: own.onLimit })) leave(); return; }
    if (decision.action !== 'cut') { leave(); return; }
    const next = idle.takeOver(target.playId).clip;
    if (!next || next.playId === target.playId) { leave(); return; }
    // The base film's frame is held (playLocalFilm's hold) while the chat clip starts from its prepared element.
    takeover = null; ++serial; stop({ reason: takenOver() }); idleRun = 0; resumeIdle();
  }
  // Chrome rejects play() for video-only media in a hidden tab with "paused to
  // save power". That interrupts a healthy clip; it is not a broken file. On
  // 19 October 2026 it blacklisted the only base loop, so the dealer had no
  // idle and the speech gate stayed shut ("väntar på ledigt bord") until a
  // reload. Retry the same clip shortly, and again when the tab is visible.
  const transientPlayback = error => /paused to save power|play\(\) request was interrupted/i.test(error?.message ?? '');
  // Production 5 Nov 2026 (Vera): one 503 on the base loop left the dealer unshown until a reload. A server or
  // gateway answer (502/503/504, not a missing or withdrawn file) is read again after the binding's waits
  // (shared-room-app.mjs bindingRetryDelaysMs); its warning clears with the first frame.
  const serverUnavailable = error => error?.code === 'local_film_unavailable' && error.retryable !== false && [502, 503, 504].includes(error.status);
  // Recovery belongs to this failure and these exact bytes. A different idle,
  // a later action or a newly published asset cannot clear its warning.
  let idleRecovery = null;
  const failedIdle = (error, video) => {
    idleRecovery = transientPlayback(error) || serverUnavailable(error) || ['local_film_no_presented_frame', 'local_film_stalled'].includes(error.code)
      ? { error, id: video.id, sha256: video.sha256 } : null;
    onError(error);
  };
  const recoveredIdle = video => {
    if (!idleRecovery || !video.sha256 || idleRecovery.id !== video.id || idleRecovery.sha256 !== video.sha256) return;
    const { error } = idleRecovery; idleRecovery = null; onRecovered(error);
  };
  let idleTransientRetries = 0, idleServerRetries = 0;
  const retryIdleSoon = () => { clearTimeout(idleRetryTimer); idleRetryTimer = setTimeout(() => { idleRetryTimer = null; if (closed || document.hidden) return; idleRun = 0; resumeIdle(); }, 700); };
  // A stale answer on an idle film (see STALE_IDLE_RETRY_MS). skip(): the controller moved past the clip, which
  // then plays the next one now; otherwise the same film is asked for again after the wait. Silent either way.
  let idleStaleRetries = 0;
  const staleIdle = (epoch, resume, skip = () => false) => {
    idleRun = 0;
    if (idleStaleRetries >= STALE_IDLE_RETRY_MS.length) return;
    const wait = STALE_IDLE_RETRY_MS[idleStaleRetries++];
    if (skip()) { resume(); return; }
    clearTimeout(idleRetryTimer);
    idleRetryTimer = setTimeout(() => { idleRetryTimer = null; if (epoch !== serial || closed || document.hidden) return; idleRun = 0; resume(); }, wait);
  };
  // The retry budget belongs to this configuration's exact idle, not a UI epoch.
  // Visibility/action changes must not turn a broken loop into endless retries.
  let gestureOwner = null;
  const releaseGestureWait = owner => {
    if (!owner || gestureOwner !== owner) return;
    gestureOwner = null; onGestureWait(false);
  };
  // keepLanding: a step or a line that asked for the dealer lets an idle film that is landing (startLanding) finish.
  // reason: why the film on screen ends (takenOver() for a chat takeover), else an ordinary cancellation.
  const stop = ({ keepLanding = false, reason } = {}) => {
    clearTimeout(idleRetryTimer); idleRetryTimer = null;
    if (keepLanding && landing && active === landing.own) return;
    if (landing) { clearTimeout(landing.timer); landing = null; }
    releaseGestureWait(active); active?.abort(reason); active = null;
  };
  // The idle film that lands on VILA before the next film (idleLanding in live-idle.mjs): { own, timer, done }. Every film
  // waits for it (film()); a hard stop (stop()) cuts it as before: a hidden tab, a disconnect, a scene transition, a
  // package change, closing, or the table released again before it landed.
  let landing = null;
  // The idle film on screen, still this presentation's, that may land or be taken over (startLanding, takeoverTarget).
  const landableIdle = () => {
    const current = playing;
    return current?.kind === 'idle' && active === current.own && !current.own.signal.aborted && current.video
      && !closed && !packageChanged && !document.hidden ? current : null;
  };
  // onLimit(entry): called instead of the hard cut when the film has not landed by its limit (a chat takeover); entry
  // keeps the element and its rate from before the landing.
  function startLanding({ onLimit = null } = {}) {
    if (landing) return true;
    const current = landableIdle(), element = current?.video;
    if (!current) return false;
    const plan = idleLanding({ duration: element.duration, currentTime: element.currentTime, playbackRate: element.playbackRate,
      paused: element.paused, ended: element.ended, seeking: element.seeking, endsAtRest: current.landsAtRest });
    if (!plan) return false;
    const own = current.own, entry = { own, onLimit, element, rate: element.playbackRate };
    if (Math.abs(element.playbackRate - plan.rate) > 1e-3) element.playbackRate = plan.rate;
    entry.timer = setTimeout(() => {
      if (landing !== entry) return; landing = null;
      if (entry.onLimit) { entry.onLimit(entry); return; }
      releaseGestureWait(own); own.abort();
    }, plan.waitMs + IDLE_LAND_GRACE_MS);
    entry.done = current.settled.then(completed => { clearTimeout(entry.timer); if (landing === entry) landing = null; if (completed) current.onLanded?.(); });
    landing = entry; host.dataset.presentationLanding = String(Math.round(plan.waitMs));
    return true;
  }
  // A film waits for the landing idle, never longer than its hard limit; the caller's cancellation still applies.
  const landed = signal => !landing ? null : new Promise((resolve, reject) => {
    const abort = () => reject(new DOMException('Presentation cancelled', 'AbortError'));
    if (signal?.aborted) { abort(); return; }
    signal?.addEventListener('abort', abort, { once: true });
    landing.done.then(() => { signal?.removeEventListener('abort', abort); resolve(); });
  });
  // Browsers refuse unmuted speech before the player's first interaction. Show
  // one sound control instead of the browser's text. A real click resumes the
  // waiting line inside the gesture while it is still current; otherwise it
  // only unlocks. The session remembers that the player allowed sound.
  let soundButton = null, soundRetry = null, soundUnlocked = false;
  // The film that plays now ({ own, kind, video }): a sound toggle changes only its video.muted (sound() below).
  let playing = null;
  const removeSoundButton = () => { soundButton?.remove(); soundButton = null; };
  const offerSound = (own, retry) => {
    if (closed || packageChanged) return;
    soundRetry = { own, retry };
    if (soundButton) return;
    const button = soundButton = document.createElement('button');
    button.type = 'button'; button.className = 'local-presentation-recovery local-presentation-sound'; button.textContent = 'Slå på ljud';
    button.onclick = event => {
      if (event?.isTrusted === false || soundButton !== button) return;
      soundUnlocked = true; removeSoundButton();
      const pending = soundRetry; soundRetry = null; pending?.retry();
    };
    host.append(button);
  };
  const channel = crypto.randomUUID();
  let adviceController = null, chatSequence = 0;
  let behaviourRequest = 0, lastBehaviour = '', settlementContinuation = null;
  const behaviourVersion = (value,type) => type==='settle' && settlementContinuation?.from===value ? settlementContinuation.to : value;
  // The idle clips a turn or settlement may start, by each clip's own choice: Regler runs saved event rules;
  // OpenClaw (active) runs them too, first, and only then OpenClaw's reaction; shadow only records OpenClaw's.
  // OpenClaw's reaction to a game event is answered only for a shared table (idleConfigRead=false);
  // a single-player table in active/shadow sends no OpenClaw request.
  const behaviourUses = value => [...(['rules','active'].includes(value) ? ['rules'] : []),
    ...(!idleConfigRead && ['active','shadow'].includes(value) ? ['openclaw'] : [])];
  async function observeEvents(events, {command,previousVersion,signal} = {}) {
    if(signal?.aborted)return;
    // Successful collection completes the same settled round. Carry only its
    // verified result across that one version change, including a late response.
    if(command==='collect') {
      settlementContinuation={from:previousVersion,to:version()};
      if(pendingRule?.sourceType==='settle'&&pendingRule.version===previousVersion)Object.assign(pendingRule,{version:version(),collected:true});
    }
    // A turn or settlement asks for an idle reaction: a saved rule in the mode Regler, OpenClaw
    // in active/shadow (shadow is only recorded). Other modes make no request.
    const startedMode = mode, uses = behaviourUses(startedMode);
    if (!idle || !uses.length || packageChanged || closed || document.hidden || !Array.isArray(events)
      || !config.idlePolicy?.variants.some(item=>uses.includes(item.use))) return;
    const event = events?.findLast(item => ['turn','settle'].includes(item.type));
    if (!event) return;
    const requestVersion=version(), key=JSON.stringify([requestVersion,event.type,event.box,event.handIndex]);
    if (key===lastBehaviour) return;
    lastBehaviour=key;
    const own=++behaviourRequest;
    try {
      const response=await request('/api/presentation/select',{method:'POST',cache:'no-store',signal,headers:{'Content-Type':'application/json'},
        body:JSON.stringify({dealerId,version:requestVersion,mode:startedMode,event:{type:event.type,
          ...(event.type==='turn'?{box:event.box,handIndex:event.handIndex}:{})},...(context?{presentationContext:context}:{})})});
      if (signal?.aborted || !response.ok || own!==behaviourRequest || closed || document.hidden || mode!==startedMode || behaviourVersion(requestVersion,event.type)!==version()) return;
      const result=await response.json();
      if (signal?.aborted || own!==behaviourRequest || closed || document.hidden || packageChanged || mode!==startedMode || behaviourVersion(requestVersion,event.type)!==version()) return;
      retainRule(result,requestVersion,event.type);offerPendingRule();
    } catch { /* Optional behaviour never blocks cards, speech or the player's turn. */ }
  }
  async function observeChat(text) {
    adviceController?.abort();
    // No clip marked OpenClaw: no candidates, so no request and nothing to wait for.
    if (!idle || !['active', 'shadow'].includes(mode) || !config.idlePolicy?.variants.some(item => item.use === 'openclaw')) return;
    const controller = new AbortController(); adviceController = controller;
    const at = new Date().toISOString(), requestId = crypto.randomUUID(), revision = version();
    const startedMode = mode;
    try {
      const response = await request('/api/presentation/idle-advice', { method: 'POST', signal: controller.signal, cache: 'no-store',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId, dealerId, mode,
          sourceRef: { kind: 'renderer-idle', channel, revision, messageId: `native:${channel}:${++chatSequence}`, at },
          observedChat: { source: 'native-observation', before: at, messages: [{ role: 'user', text: text.slice(0, 600), at }] },
          ...(context ? {presentationContext:context} : {}) }) });
      if (controller.signal.aborted || closed || mode !== startedMode || version() !== revision) return;
      if (response.status === 409 && context) {
        const failure = await response.json().catch(() => null);
        if (failure?.code === 'studio_presentation_idle_package_changed') { requireReload(packageError()); return; }
      }
      if (!response.ok) return;
      const result = await response.json();
      if (controller.signal.aborted || closed || mode !== startedMode || version() !== revision) return;
      receipt({ event: 'idle-advice', state: 'selected', result, projectRevision: result.projectRevision, configurationSource });
      if (mode === 'active' && result.videoId && idle.offerVariant({ videoId: result.videoId, requestId, expiresAt: performance.now() + Math.max(0, Math.min(30000, Date.parse(at) + 30000 - Date.now())) }, { chat: true }))
        acceptedIdleOffer(result.videoId, { chat: true });
    } catch { /* Advice is optional; automatic idle and gameplay continue. */ }
    finally { if (adviceController === controller) adviceController = null; }
  }
  // The committed instruction as the server published it, without a plan's choice fields.
  const committedEvent = ({ filmedTake, filmedTransitions, speechTake, ...event }) => event;
  // K04 F5c (#506): a native room's delivered plan carries each filmed step's server choice: filmedTake
  // { profileId, takeKey, id, sha256 } and filmedTransitions { before, after } ({ id, sha256 } | null), computed
  // as POST /api/presentation/select computes it (median 3.3 s in staging, longer than the first step of a plan
  // after the player's decision). The step plays that choice at once from this dealer's verified media of the
  // bound configuration, matched by sha256, in select's own answer shape; its card still waits for the step's
  // time. A choice missing or unknown here keeps select as the reserve.
  // A spoken line's plan carries the room's standard take as speechTake { id, sha256 }: the clip POST select chooses
  // in the 'off' mode (shared-room-filmed-steps.mjs). It plays at once, in select's answer shape, from this dealer's
  // verified media of the bound configuration, only while this room selects speech by its standard ('off') and its
  // idle follows no rules (a rule rides on select's answer). Another mode, an old engine without the field or a clip
  // unknown here keeps select.
  const speechAnswer = event => {
    if (selectionMode('speak') !== 'off' || mode === 'rules' || typeof event.speechTake?.sha256 !== 'string') return null;
    const video = plannedSpeech(event);
    if (!video) return null;
    const decision = { requestId: null, sourceEvent: committedEvent(event), mode: 'off', media: { videoId: video.id, sha256: video.sha256, reason: 'shared_exact_material' } };
    return { eventMode: 'off', result: { owner: 'web', projectRevision: config.projectRevision || config.revision, configurationSource,
      video, standard: video, provider: 'planned-speech', decision } };
  };
  const planAnswer = event => {
    if (event?.type === 'speak') return speechAnswer(event);
    const take = event?.filmedTake, moves = event?.filmedTransitions;
    if (!['deal', 'reveal'].includes(event?.type) || typeof take?.id !== 'string' || !moves || typeof moves !== 'object') return null;
    const row = ref => ref === null ? null : config.inventory.videos.find(item => typeof ref?.sha256 === 'string' && item.sha256 === ref.sha256 && item.available && owned(item));
    const video = row(take), before = row(moves.before), after = row(moves.after);
    if (!video || before === undefined || after === undefined) return null;
    const chosen = { ...video, filmedTake: { profileId: take.profileId, takeKey: take.takeKey } };
    return { eventMode: selectionMode(event.type), result: { owner: 'web', projectRevision: config.projectRevision || config.revision, configurationSource,
      video: chosen, standard: chosen, transitions: { before, after }, provider: 'filmed-deal-sequence',
      decision: { requestId: null, sourceEvent: committedEvent(event), media: { reason: 'filmed_deal_sequence', profileId: take.profileId, takeKey: take.takeKey } } } };
  };
  // The server's selection for one committed instruction. It reads no card and starts no film.
  async function selection(event, requestVersion, signal) {
    const eventMode = selectionMode(event.type);
    const selected = await request('/api/presentation/select', { method: 'POST', cache: 'no-store', signal,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dealerId, mode: eventMode, version: requestVersion, event: committedEvent(event), shoeTransitions: true, ...(context ? {presentationContext:context} : {}) }) });
    if (selected.status === 409 && context) {
      const failure = await selected.json().catch(() => null);
      if (failure?.code === 'studio_presentation_idle_package_changed') throw packageError();
    }
    if (!selected.ok) throw new Error('Inget verifierat klipp för instruktionen');
    return { eventMode, result: await selected.json() };
  }
  // K04 F5 (staging 28 Oct 2026): a filmed step that asked for its answer only when its time began was left
  // as late, because the answer outlasted the step. A shared plan is committed and published as a whole: the
  // planned filmed steps (each named by its exact take) are asked for in order, SELECT_AHEAD at a time, when
  // the plan begins. An answer is kept as data only. No receipt, card, frame or film follows from it until
  // present() plays that same step at its own time; the native table keeps asking at the step.
  function selectAhead(events, requestVersion) {
    const controller = new AbortController(), steps = new Map();
    for (const event of events) {
      const key = stepKey(event);
      // A step whose plan already carries the server's choice needs no answer (K04 F5c, #506).
      if (!key || !event.filmedTake || steps.has(key) || planAnswer(event)) continue;
      const committed = committedEvent(event);
      const step = { signal: controller.signal, promise: null,
        start: () => { if (!step.promise) { step.promise = selection(committed, requestVersion, controller.signal); step.promise.catch(() => {}); } return step.promise; } };
      steps.set(key, step);
    }
    // The plan's own files: a chosen step's entry clip, take and exit clip, a planned take, a spoken line's clip.
    const filesOf = event => { const answer = planAnswer(event)?.result;
      return answer ? [answer.transitions?.before, answer.video, answer.transitions?.after] : [plannedVideo(event) ?? plannedSpeech(event)]; };
    // A spoken line never goes ahead of the plan's first card: on a slow link (one file at a time) the opening
    // goodluck would hold the first deal's take behind it. That card's files go first, then the plan in order.
    const firstCard = events.findIndex(event => ['deal', 'reveal'].includes(event?.type));
    const planned = (firstCard < 0 ? events : [events[firstCard], ...events.filter((_, index) => index !== firstCard)]).flatMap(filesOf);
    if (!steps.size && !planned.some(Boolean)) return;
    ahead = { version: requestVersion, controller, steps };
    // K04 F5b: as each answer arrives, its exact files are downloaded and verified into the player's buffer,
    // WARM_AHEAD at a time and in the plan's order. Nothing is decoded or shown; the step that plays a file
    // later reads the same bytes. Dropping the answers cancels the files still loading.
    const queued = new Set(), files = [];
    let loading = 0;
    const load = () => {
      while (lookaheadOpen() && loading < warmLimit() && files.length && !controller.signal.aborted) {
        const video = files.shift(); loading++;
        Promise.resolve().then(() => player.warmLocalClip({ media: { src: mediaUrl(video), sha256: video.sha256 } }, controller.signal))
          .catch(() => {}).finally(() => { loading--; load(); });
      }
    };
    const queue = list => {
      if (typeof player.warmLocalClip !== 'function' || controller.signal.aborted) return;
      for (const file of list)
        if (typeof file?.sha256 === 'string' && /^[a-f0-9]{64}$/.test(file.sha256) && !queued.has(file.sha256)) { queued.add(file.sha256); files.push(file); }
      load();
    };
    const warm = answer => { const { video, transitions } = answer?.result ?? {}; queue([transitions?.before, video, transitions?.after]); };
    ahead.load = load;
    // K04 F5c (rerun 4): a plan after the player's decision starts with its filmed step, and its files were only
    // warmed once the server's answer came (median 3.3 s in staging). The planned takes are this plan's own exact
    // files: they download from the plan's start, in order. The answer still decides what plays, and when.
    // A step that carries the server's choice warms its entry clip, take and exit clip the same way, and a spoken
    // line its recorded clip.
    queue(planned);
    for (const step of steps.values()) {
      const start = step.start;
      step.start = () => { const first = !step.promise, promise = start(); if (first) promise.then(warm, () => {}); return promise; };
    }
    const order = [...steps.values()];
    const next = async () => { for (const step of order) { if (controller.signal.aborted) return; if (!step.promise) await step.start().catch(() => {}); } };
    for (let i = 0; i < SELECT_AHEAD; i++) void next();
  }
  function dropAhead() { ahead?.controller.abort(); ahead = null; }
  // A step plays the answer asked for it when its plan began, or asks now. Leaving the step ends the wait.
  // K04 R1: an early answer that failed for any reason but a package change (network, 5xx, 409, the request's
  // 10 s limit, or a dropped lookahead) is asked for once more within this step's own time, as before F5. Only
  // that answer can fail the step; if the step's time runs out first it is left as late, without text.
  async function answerFor(event, requestVersion, signal) {
    const chosen = planAnswer(event);
    if (chosen) return chosen;
    const planned = ahead?.version === requestVersion ? ahead.steps.get(stepKey(event)) : undefined;
    if (planned) {
      try { return await untilAborted(planned.start(), signal); }
      catch (error) { if (signal?.aborted || error?.code === 'studio_presentation_idle_package_changed') throw error; }
    }
    return selection(event, requestVersion, signal);
  }
  // timing: Kevin's per-step playback options for the exact take (startOffset, handoverAt, playbackRate, clockTime),
  // passed through to playLocalFilm; the shared ports derive them from the published plan and the profile.
  // selected: this clip came from /api/presentation/select for the current version in the same step. That call
  // already checked the frozen package (published rooms resolve the context after selecting; a shared room checks
  // its committed receipt and context), so the film does not read the configuration a second time. Idle films and
  // Studio rehearsal keep their own per-play read, except on a shared table (idleConfigRead=false).
  // readAhead: this idle film's package read, started while the previous idle played (prepareNextIdle).
  // handoverReady: the idle's seam, passed to playLocalFilm.
  // compositionKind: how the compositor draws the clip when it differs from the receipt's kind (a dealer-plane
  // scene transition is a 'scene' receipt drawn as a keyed dealer-layer clip).
  // landsAtRest: this idle film's last frame is VILA, so it may land before the next film (startLanding); onLanded:
  // called when it did.
  async function film(video, { signal, kind, compositionKind = kind, details = {}, onPrepared, onFrame, onMediaFrame, onEvent, onProgress, timing = {}, selected = false, readAhead = null, handoverReady = null, landsAtRest = false, onLanded = null } = {}) {
    // The serial and version are this film's before it waits: a stop(), a new present() or a package change while the
    // landing idle runs ends the wait without starting the film under the newer serial.
    const ownSerial = serial, ownVersion = version();
    const waiting = landed(signal);
    if (waiting) {
      await waiting;
      if (closed || signal?.aborted || serial !== ownSerial || version() !== ownVersion) throw new DOMException('Presentation cancelled', 'AbortError');
    }
    const own = new AbortController(); active = own;
    let settle, completed = false; const settled = new Promise(resolve => { settle = resolve; });
    if (kind === 'idle') idleFirstFor(video);
    const stillCurrent = () => active === own && !closed && !own.signal.aborted && serial === ownSerial && version() === ownVersion;
    const abort = () => own.abort(); signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) own.abort();
    host.dataset.presentationMedia = video.id; host.dataset.presentationFile = video.fileName; host.dataset.presentationKind = kind;
    host.dataset.presentationSha256 = video.sha256;
    host.dataset.presentationRevision = String(config.projectRevision || config.revision || '');
    host.dataset.presentationPackageRevision = String(context?.packageRevision ?? '');
    try {
      onProgress?.({phase:'prepare'});
      // idleConfigRead=false: a shared table, whose server-confirmed binding stands for its package (see its option).
      if (context && !selected && idleConfigRead) {
        const current = await (readAhead ? untilAborted(readAhead, own.signal) : request(configUrl, { signal: own.signal, cache: 'no-store' }));
        if (current.status === 409) throw await configurationConflict(current);
        if (!current.ok) throw new Error('Dealerns film är inte längre tillgänglig');
      }
      if(composition)await composition.prepareClip(video.compositing ?? video.classification?.compositing,video.framing ?? video.classification?.framing,
        {kind:compositionKind,sourceFit:video.sourceFit ?? video.classification?.sourceFit});
      if(own.signal.aborted)throw new DOMException('Presentation cancelled','AbortError');
      onPrepared?.();
      onProgress?.({phase:'play'});
      const audible = kind === 'speech' && !muted() && !silentOf(video);
      await player.playLocalClip({ media: { src: mediaUrl(video), sha256: video.sha256 } }, {
        signal: own.signal, muted: !audible, hold, ...timing, ...(handoverReady ? { handoverReady } : {}),
        onVideo: element => { if (stillCurrent()) playing = { own, kind, video: element, silent: silentOf(video), landsAtRest, onLanded, settled }; },
        // Arriving bytes are progress: a slow download is never cut by a whole-file limit.
        ...(onProgress ? { onDownloadProgress: value => onProgress({ phase: 'download', received: value?.received }) } : {}),
        ...(audible ? { onSoundBlocked: resume => offerSound(own, () => stillCurrent() && resume()) } : {}),
        onGestureWait: waiting => {
          if (!stillCurrent()) return;
          if (waiting && gestureOwner !== own) { gestureOwner = own; onGestureWait(true); }
          else if (!waiting) releaseGestureWait(own);
        },
        onFrame: onMediaFrame || onProgress ? time => { onProgress?.({phase:'frame',time}); onMediaFrame?.(time); } : undefined,
        renderFrame: composition ? (source, metadata) => composition.renderFrame(source, undefined, metadata?.mediaTime) : undefined,
        onReceipt: event => { host.dataset.presentationState = event.state;
          if (audible && event.state === 'start') { soundUnlocked = true; removeSoundButton(); }
          // A base loop a chat clip took over ends 'interrupted' for its own reason, not as a failed or cancelled film.
          const cause = event.state === 'interrupted' && own.signal.reason?.takenOver === true ? { reason: 'taken_over' } : {};
          receipt({ event: kind, ...details, ...event, ...cause, mediaId: video.id, mediaSha256: video.sha256, fileName: video.fileName, packageRevision: context?.packageRevision, renderer: 'performance-local' });
          if (event.state === 'presented') onFrame?.(); onEvent?.(event); },
      });
      onProgress?.({phase:'complete'}); completed = true;
    } catch (error) {
      // The failed step names the clip that failed (a transition or the standard take is not the step's own video).
      if (error && typeof error === 'object' && error.mediaId === undefined) try { error.mediaId = video.id; } catch {}
      throw error;
    } finally { settle(completed); signal?.removeEventListener('abort', abort); releaseGestureWait(own); if (active === own) active = null; if (playing?.own === own) playing = null; if (soundRetry?.own === own) soundRetry = null; }
  }
  // A rule (idleRule) or OpenClaw's reaction to the game event (idleAdvice), bound to this
  // request's mode, version and package. Shadow advice is recorded and never played.
  function retainRule(result, requestVersion, sourceType) {
    // A matching saved rule goes first; OpenClaw's reaction only when no rule matched.
    const uses = behaviourUses(mode), use = uses.includes('rules') && result.idleRule ? 'rules' : uses.includes('openclaw') && result.idleAdvice ? 'openclaw' : null;
    const rule = use === 'rules' ? result.idleRule : use === 'openclaw' ? result.idleAdvice : null;
    if (!idle || !use || rule?.mode !== mode || rule.version !== requestVersion || rule.requestId !== result.decision?.requestId
      || JSON.stringify(rule.presentationContext) !== JSON.stringify(context)) return;
    if (use === 'openclaw') receipt({ event: 'idle-advice', state: 'selected', source: 'game-event', result: rule, projectRevision: result.projectRevision, configurationSource });
    if (typeof rule.videoId !== 'string' || mode === 'shadow') return;
    const remaining = Math.max(0, Math.min(30000, Date.parse(rule.expiresAt) - Date.now()));
    if (!Number.isFinite(remaining) || !remaining) return;
    pendingRule = {videoId:rule.videoId,requestId:rule.requestId,expiresAt:performance.now()+remaining,version:behaviourVersion(requestVersion,sourceType),sourceType,
      mode,use,collected:sourceType==='settle'&&settlementContinuation?.from===requestVersion};
  }
  function offerPendingRule() {
    if (!pendingRule || action || speech || ready || document.hidden || pendingRule.sourceType==='settle'&&!pendingRule.collected) return;
    const rule = pendingRule; pendingRule = null;
    if (mode === rule.mode && rule.version === version() && rule.expiresAt > performance.now()
      && idle?.offerVariant({videoId:rule.videoId,requestId:rule.requestId,expiresAt:rule.expiresAt},{use:rule.use})) acceptedIdleOffer(rule.videoId);
  }
  function requireReload(error) {
    if (error.code !== 'studio_presentation_idle_package_changed') return false;
    pendingRule = null; packageChanged = true; ++serial; stop(); dropIdleNext(); idle?.close(); control.disabled = true; soundRetry = null; removeSoundButton(); status.textContent = error.message + ' ';
    const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Ladda om';
    button.onclick = () => globalThis.location?.reload(); status.append(button);
    return true;
  }
  function resumeOwnIdle() {
    if (packageChanged || closed || departed || (action && !idleDuringAction) || speech || document.hidden || idleRun || idleFailed) return;
    const video = config.dealerIdle?.[dealerId];
    if (!video) { const error = new Error('Dealern saknar en publicerad grundloop'); status.textContent = error.message; onError(error); return; }
    presentationKind = 'idle'; onBusy();
    const epoch = ++serial; idleRun = epoch;
    void film(video, { kind: 'idle', details: { idleKind: 'standard', standardBase: true,
      reason: 'saved_exact_baseline', projectRevision: config.projectRevision || config.revision, configurationSource },
      readAhead: takeIdleRead(video), ...(typeof player.prepareIdleClip === 'function' ? { handoverReady: idleHandover } : {}), landsAtRest: true,
      onFrame: () => { if (epoch !== serial || closed) return;
        idleTransientRetries = 0; idleServerRetries = 0; idleStaleRetries = 0;
        if (idleError !== null && status.textContent === idleError) { status.textContent = ''; idleError = null; }
        recoveredIdle(video); seenDealer(); onIdle(); if (epoch === serial) prepareNextIdle(); },
    }).then(() => { if (epoch !== serial || closed) return; idleRetries = 0; idleRun = 0; resumeOwnIdle(); })
      .catch(error => { if (epoch !== serial || closed) return;
        if (staleRoom(error)) { staleIdle(epoch, resumeOwnIdle); return; }
        if (requireReload(error)) return;
        onBusy();
        idleError = `Idle: ${error.message}`; status.textContent = idleError; failedIdle(error, video);
        if (transientPlayback(error) && idleTransientRetries++ < 20) { idleRun = 0; retryIdleSoon(); return; }
        if (serverUnavailable(error) && idleServerRetries < idleServerRetryMs.length) {
          clearTimeout(idleRetryTimer);
          idleRetryTimer = setTimeout(() => { idleRetryTimer = null; if (epoch !== serial || closed) return; idleRun = 0; resumeOwnIdle(); },
            idleServerRetryMs[idleServerRetries++]);
          return;
        }
        if (!['local_film_no_presented_frame', 'local_film_stalled'].includes(error.code)) return;
        if (idleRetries >= 1) { idleFailed = true; return; }
        // Retry the same frozen idle once. Neither a timer nor 'playing' opens
        // the speech gate or clears the warning; only this owner's frame does.
        idleRetries++;
        idleRetryTimer = setTimeout(() => {
          idleRetryTimer = null;
          if (epoch !== serial || closed) return;
          idleRun = 0; resumeOwnIdle();
        }, 500);
      });
  }
  function resumeIdle() {
    if (!idle) { resumeOwnIdle(); return; }
    if (!idle || packageChanged || closed || departed || (action && !idleDuringAction) || speech || document.hidden) return;
    const clip = idle.snapshot().clip;
    if (!clip || clip.playId === idleRun) return;
    presentationKind = 'idle'; onBusy();
    idleRun = clip.playId; const epoch = ++serial;
    const video = config.inventory.videos.find(item => item.id === clip.videoId && item.dealer === dealerId);
    if (!video) { status.textContent = 'Ingen lokal idlefilm.'; return; }
    void film(video, { kind: 'idle', details: { idleKind: clip.kind, standardBase: clip.standardBase, reason: clip.reason, projectRevision: config.projectRevision || config.revision, configurationSource },
      timing: idle.mode === 'rotation' ? { startOffset: clip.startOffset } : {},
      readAhead: takeIdleRead(video), ...(typeof player.prepareIdleClip === 'function' ? { handoverReady: idleHandover } : {}),
      // The base loop and its variants start and end on VILA; a rotation clip lands only when it ends at rest.
      landsAtRest: idle.mode === 'rotation' ? clip.to === 'rest' : idle.mode !== 'server-chain',
      onLanded: () => idle.landed?.(clip.playId),
      onMediaFrame: idle.mode === 'rotation' ? seconds => { if (epoch === serial && !closed) idle.progress(clip.playId, seconds); } : undefined,
      onFrame: () => { if (epoch !== serial || closed) return;
        idleTransientRetries = 0; idleStaleRetries = 0;
        if (idleError !== null && status.textContent === idleError) { status.textContent = ''; idleError = null; }
        recoveredIdle(video); idle.presented(clip.playId); seenDealer(); if (clip.standardBase) onIdle(); if (epoch === serial) prepareNextIdle(); },
      onEvent: event => { if (epoch === serial && event.state === 'start') idle.started(clip.playId); },
    }).then(() => { if (epoch !== serial) return; if (idle.mode === 'rotation') idle.updateScene({phase:readIdlePhase()}); idle.completed(clip.playId); if (clip.repeat) idleRun = 0; resumeIdle(); })
      .catch(error => { if (epoch !== serial || closed) return;
        if (staleRoom(error)) {
          staleIdle(epoch, resumeIdle, () => clip.kind === 'variant' && idle.skipped?.(clip.playId)?.clip?.playId !== clip.playId); return; }
        if (requireReload(error)) return; idleError = `Idle: ${error.message}`; status.textContent = idleError; failedIdle(error, video);
        if (transientPlayback(error) && idleTransientRetries++ < 20) { retryIdleSoon(); return; }
        idle.failed(clip.playId); resumeIdle(); });
  }
  function state(patch) {
    if (!document.hidden) idleTransientRetries = 0;
    if (document.hidden || patch.action === true || patch.speech === true) pauseSpeechWarm();
    // A finished presentation, a disconnect or a hidden tab keeps no early answers.
    if (Object.hasOwn(patch, 'action') && (!patch.action || patch.command)) dropAhead();
    if (Object.hasOwn(patch, 'action')) {
      if(patch.action && patch.command && patch.command!=='collect') {
        pendingRule=null;settlementContinuation=null;++behaviourRequest;
      } else if(patch.action && !action && patch.command!=='collect' && pendingRule?.sourceType!=='settle') pendingRule=null;
      action=patch.action;idleDuringAction=false;scene=null;lineClaim=null;
    }
    if (Object.hasOwn(patch, 'speech')) speech = patch.speech;
    if (Object.hasOwn(patch, 'ready')) ready = patch.ready;
    control.disabled = packageChanged || action || speech;
    // Chat can finish generating, or finish cancelling, during a deal. Neither
    // may revoke the current card's owner. Apply those flags on action release.
    if (action && ['deal', 'reveal', 'scene'].includes(presentationKind) && !Object.hasOwn(patch, 'action') && !document.hidden) return;
    if (action || speech || document.hidden) { adviceController?.abort(); dropIdleNext(); }
    if (idle?.mode === 'rotation' && Object.hasOwn(patch, 'ready') && !Object.hasOwn(patch, 'action')
      && !Object.hasOwn(patch, 'speech') && !document.hidden) {
      idle.updateScene({speechReady:ready,phase:readIdlePhase(),revision:`${version()}:${mode}`});
      prepareNextIdle(); // The changed scene may name another next clip.
      return; // Finish the current pose and its exit before presenting the speech-ready base.
    }
    if (document.hidden) { pendingRule = null; ++behaviourRequest; upcoming = []; dropAhead(); player.cancelLocalPreparation?.(); }
    // A deal or a line asks for the dealer: an idle film near its VILA end lands first (startLanding). A hidden tab, a
    // disconnect or a table released again cuts it as before.
    const asks = patch.action === true || patch.speech === true;
    const lands = (action || speech) && !document.hidden && patch.command !== 'shared-disconnect' && (landing || (asks && startLanding()));
    ++serial; stop({ keepLanding: Boolean(lands) }); idleRun = 0;
    idle?.updateScene({ actionBusy: action, speechPlaying: speech, speechReady: ready, visible: !document.hidden, revision: `${version()}:${mode}`, phase:readIdlePhase() });
    offerPendingRule();
    if (action || speech) onBusy(); else { resumeIdle(); warmSpeech(); }
  }
  // onUnavailable(): this step's exact media is missing or declared unavailable
  // (not a retryable playback failure); the shared table ends its film at once.
  // shown(): the caller's card for this step is already on the table (the shared table's card cursor).
  async function present(event, { signal, onPresented, onSelected, onFrame, onProgress, onUnavailable, onSoundUnavailable, shown, startOffset, handoverAt, playbackRate, clockTime, contactTime } = {}) {
    if (packageChanged) return false;
    const kind = event.type === 'speak' ? 'speech' : event.type;
    presentationKind = kind; departed = false; scene = null; // a game step needs the dealer at the table
    const requestVersion = version();
    pauseSpeechWarm(); dropIdleNext();
    // The step's films wait for an idle that lands on VILA (film()); it was asked to land by state() or is now.
    if (!document.hidden) startLanding();
    ++serial; stop({ keepLanding: true }); onBusy();
    if (Date.now() >= failureUntil) status.textContent = '';
    const token = serial;
    let progressClip = 0;
    // role: which film of the step this is ('before' and 'after' shoe clips, the exact 'take', or the untimed 'standard').
    const progress = role => {
      if (typeof onProgress !== 'function') return undefined;
      const clip = ++progressClip;
      return value => {
        if (clip === progressClip && token === serial && requestVersion === version() && !signal?.aborted)
          onProgress({clip,role,...value});
      };
    };
    let result, passed = false;
    const pass = () => { if (!passed) { passed = true; advance(event, requestVersion); } };
    // The shared table left this step because its time on the table clock (or
    // the server's turn) was over before its film showed a frame: a late step,
    // skipped without a fallback or error text, never a failed film. The next
    // step's file is prepared all the same, also when no answer arrived (K04 F5).
    const leftLate = () => {
      if (signal?.aborted && signal.reason?.late === true) {
        receipt({ event: kind, state: 'skipped', late: true, sourceEvent: event, reason: 'step_time_over', renderer: 'none',
          requestId: result?.decision?.requestId, familyId: result?.decision?.media?.familyId, projectRevision: result?.projectRevision, configurationSource });
        if (!closed && token === serial) { pass(); prepare(upcoming[0]); }
      }
      return false;
    };
    try {
      const answer = await answerFor(event, requestVersion, signal);
      const eventMode = answer.eventMode;
      result = answer.result;
      if (signal?.aborted) return leftLate();
      if (token !== serial || requestVersion !== version()) return false;
      receipt({ event: kind, state: 'selected', ...result.decision, sourceEvent: result.decision.sourceEvent, renderer: 'performance-local', provider: result.provider, mode: eventMode, projectRevision: result.projectRevision, configurationSource });
      pass();
      if (!result.video && kind === 'speech') {
        const reason = result.decision.media?.reason;
        if ([undefined, null, 'no_exact_video_2d', 'frozen_clip_missing'].includes(reason)) {
          receipt({ event: kind, state: 'skipped', sourceEvent: result.decision.sourceEvent, reason: reason ?? 'speech_clip_missing', renderer: 'none',
            requestId: result.decision.requestId, projectRevision: result.projectRevision, configurationSource });
          retainRule(result, requestVersion);
          return false;
        }
        if (reason === 'recorded_speech_unavailable') throw new Error('Talfilmens granskning eller identitet stämmer inte');
      }
      if (!result.video && ((kind === 'deal' && result.decision.media?.reason === 'position_clip_missing') || result.decision.media?.reason === 'frozen_clip_missing')) {
        receipt({ event: kind, state: 'skipped', sourceEvent: result.decision.sourceEvent, reason: result.decision.media.reason, renderer: 'none',
          requestId: result.decision.requestId, familyId: result.decision.media.familyId, situation: result.decision.media.situation,
          projectRevision: result.projectRevision, configurationSource });
        retainRule(result, requestVersion);
        if (kind === 'deal' && config.dealerIdle?.[dealerId]) {
          idleDuringAction = true; idleRun = 0;
          idle?.updateScene({actionBusy:false});
          resumeIdle();
        }
        return false;
      }
      if (!result.video) throw new Error('Exakt film saknas');
      let attempt = 0;
      const owns = current => current === attempt && token === serial && requestVersion === version() && !signal?.aborted;
      const play = async (video, timing = {}, role = 'take') => {
        const speech = video.recordedSpeech ?? video.classification?.recordedSpeech;
        if (speech !== undefined && (kind !== 'speech' || !recordedSpeechForVideo(video, {
          dealerId, lineId: event.line, language: speech?.language, takeId: speech?.takeId,
        }))) throw new Error('Talfilmens granskning eller identitet stämmer inte');
        const current = ++attempt;
        try {
          await film(video, { kind, signal, selected: true, onProgress:progress(role), timing, onPrepared:()=>{if(owns(current))onSelected?.(video,result.decision.sourceEvent);}, details: { line: event.line, to: event.to, box: event.box, shoeDraw: event.shoeDraw, familyId: result.decision.media?.familyId, requestId: result.decision.requestId, projectRevision: result.projectRevision, configurationSource },
            onFrame: () => { if (owns(current)) { idle?.interruptPose?.(); onPresented?.(); } },
            onMediaFrame: onFrame ? time => { if (owns(current)) onFrame(time); } : undefined,
            // A late take never starts; the next step's file is prepared all the same.
            onEvent: event => { if (owns(current) && (event.state === 'start' || event.late === true)) prepare(upcoming[0]); } });
        } finally { if (current === attempt) ++attempt; }
      };
      const transition = async (video, direction) => {
        if (!video) return;
        if (token !== serial || requestVersion !== version() || signal?.aborted) throw new DOMException('Presentation cancelled', 'AbortError');
        await film(video, { kind: 'transition', signal, selected: true, onProgress:progress(direction === 'to-shoe' ? 'before' : 'after'), onFrame:()=>idle?.interruptPose?.(), details: { direction, shoeDraw: event.shoeDraw,
          requestId: result.decision.requestId, projectRevision: result.projectRevision, configurationSource } });
        if (token !== serial || requestVersion !== version() || signal?.aborted) throw new DOMException('Presentation cancelled', 'AbortError');
      };
      // Kevin's clock applies to the exact take only (K app.js:214-246): a separate shoe clip before it plays whole,
      // so the seek and the clock stay off then; the fallback standard has its own length and is not timed.
      const timing = Object.fromEntries(Object.entries({ handoverAt, playbackRate, ...(result.transitions?.before ? {} : { startOffset, clockTime, contactTime }) })
        .filter(([, value]) => value !== undefined && value !== null));
      await transition(result.transitions?.before, 'to-shoe');
      try { await play(result.video, timing); }
      catch (error) { if (['local_film_stalled', 'local_film_sound_blocked', 'local_film_download_stalled'].includes(error.code) || unavailableMedia(error) || signal?.aborted || token !== serial || !result.standard || result.standard.id === result.video.id || result.video.recordedSpeech || result.video.classification?.recordedSpeech) throw error;
        receipt({ event: kind, state: 'fallback', sourceEvent: event, reason: error.message, renderer: 'performance-local', requestId: result.decision.requestId, mediaId: result.standard.id, projectRevision: result.projectRevision, configurationSource });
        await play(result.standard, {}, 'standard'); }
      await transition(result.transitions?.after, 'from-shoe');
      const current = token === serial && requestVersion === version() && !signal?.aborted;
      if (current) { idle?.resetPose?.(); retainRule(result, requestVersion); }
      return current;
    } catch (error) {
      if (signal?.aborted) return leftLate();
      if (token !== serial) return false;
      if (requireReload(error)) return false;
      // A line refused by the sound policy already shows the sound control.
      const soundBlocked = kind === 'speech' && error.code === 'local_film_sound_blocked';
      if (soundBlocked) onSoundUnavailable?.();
      // K04 F9: a take that stalls after its card is already on the table ends its step without text;
      // the receipt still names the stall. Before the card shows, the failure line stays.
      let cardShown = false;
      if (error.code === 'local_film_stalled' && kind !== 'speech') { try { cardShown = shown?.() === true; } catch {} }
      if (!soundBlocked && !cardShown) showFailure(kind === 'speech' ? SPEECH_FAILED : FILM_FAILED);
      if (!soundBlocked) try { onFilmFailed?.({ kind, code: error.code, status: error.status, mediaId: error.mediaId ?? result?.video?.id, shown: !cardShown }); } catch {}
      const missing = unavailableMedia(error);
      receipt({ event: kind, state: kind === 'speech' ? 'failed' : 'fallback', sourceEvent: event, reason: error.message,
        ...(error.code ? { code: error.code } : {}), ...(Number.isInteger(error.status) ? { status: error.status } : {}), ...(error.serverCode ? { serverCode: error.serverCode } : {}),
        ...(missing ? { unavailable: true } : {}), ...(soundBlocked ? { soundUnlocked } : {}), ...(cardShown ? { cardShown: true } : {}), renderer: 'none', requestId: result?.decision?.requestId, familyId: result?.decision?.media?.familyId,
        projectRevision: result?.projectRevision, configurationSource });
      if (missing) { try { onUnavailable?.(); } catch {} }
      // The step's result is on the table: the shared table reports no media error for it.
      return cardShown;
    }
  }
  control.onchange = () => { pendingRule = null; ++behaviourRequest; settlementContinuation=null; idle?.clearOffers(); adviceController?.abort(); mode = control.value; control.value=mode; state({}); receipt({ event: 'configuration', state: 'selected', mode, projectRevision: config.projectRevision || config.revision, configurationSource }); };
  const visibility = () => state({}); document.addEventListener('visibilitychange', visibility);
  return { present, state, observeChat, observeEvents, start: resumeIdle,
    // The boxes the player just took (shared-room-presentation.mjs): their deal takes and the lines load now.
    // Resolves true when every file is in the buffer, false when a plan, the tab or the link stopped it.
    prepareSeats: boxes => Array.isArray(boxes) ? warmSeats(boxes) : Promise.resolve(false),
    // The shared-room server has already selected this exact frozen record. Keep
    // the existing idle/rotation queue and its pose, busy, expiry and rate gates.
    offerChatReaction(value) {
      if (closed || packageChanged || document.hidden || mode !== 'active' || action || speech) return false;
      const row = config.idlePolicy?.variants.find(item => item.videoId === value.videoId && item.use === 'openclaw' && item.description?.trim());
      const video = row && config.inventory?.videos.find(item => item.id === row.videoId && item.dealer === dealerId && item.sha256 === value.sha256);
      const accepted = Boolean(video && idle?.offerVariant({ videoId: row.videoId, requestId: value.requestId,
        expiresAt: performance.now() + Math.max(0, Math.min(30000, value.expiresAt - Date.now())) }, { chat: true }));
      if (accepted) acceptedIdleOffer(row.videoId, { chat: true });
      return accepted;
    },
    get filmedMaterial() { return config.filmedMaterial?structuredClone(config.filmedMaterial):null; },
    // The package row's frozen landings (frozen-dealer-presentation.mjs configuration), when the dealer has its own.
    get filmedProfile() { return config.filmedProfile?structuredClone(config.filmedProfile):null; },
    // language: the plan's language (the room's), so a spoken line without the plan's speechTake finds its take.
    prepareSequence(events, { selectAhead: early = false, language } = {}) {
      if (['en', 'sv'].includes(language)) speechLanguage = language;
      pauseSpeechWarm(); dropAhead(); queueVersion = version(); upcoming = events; prepare(upcoming[0]);
      if (early && !closed && !packageChanged) selectAhead(events, queueVersion);
    },
    get idleBackground() { return !closed && !action && !speech && presentationKind === 'idle'; },
    // Dealer kommer in / går ut (capability v46): the room's frozen whole-scene clip for one direction
    // (config.sceneTransitions, by id and hash), played edge to edge over the environment (composition
    // kind 'scene'). A dealer-plane clip on green screen (capability v54, its compositing a green key) plays
    // through the dealer layer instead, keyed like the idle over background and table (composition kind
    // 'transition', like the shoe transitions), so its empty green end leaves the empty table and scene.
    // The clip owns the stage like an action: state() calls while it plays (ready, chat,
    // visibility) do not restart idle. After an entry the idle resumes; after an exit the empty scene
    // stays held until the dealer enters again or a game step needs the dealer. The shared table starts
    // it from its snapshots (shared-room-scene-transitions.mjs). Resolves true when the clip played, false
    // when the slot is empty, the clip is not in this dealer's verified media, the tab is hidden, or another
    // presentation took over. An entry that plays nothing still brings a departed dealer back to idle.
    async playSceneTransition(direction, { signal } = {}) {
      if (closed || packageChanged || !['enter', 'exit'].includes(direction)) return false;
      // A deal, reveal or shoe film in flight is never cut short: the owner asks again when the step is done.
      if (action) return false;
      const ref = config.sceneTransitions?.[direction];
      const video = ref && (config.inventory?.videos ?? []).find(row => row.id === ref.id && row.sha256 === ref.sha256 && row.available === true && owned(row));
      if (!video || document.hidden) { if (direction === 'enter' && departed) { departed = false; state({}); } return false; }
      presentationKind = 'scene'; action = true; departed = false; pauseSpeechWarm(); dropIdleNext();
      const token = ++serial, owner = {}; scene = owner; stop(); onBusy();
      let played = false;
      try {
        const plane = sceneTransitionPlane(video.compositing ?? video.classification?.compositing);
        await film(video, { kind: 'scene', compositionKind: plane === 'dealer' ? 'transition' : 'scene', signal,
          details: { direction, plane, projectRevision: config.projectRevision || config.revision, configurationSource },
          onFrame: () => { if (token === serial && !closed) { idle?.interruptPose?.(); seenDealer(); } } });
        played = token === serial && !closed && !signal?.aborted;
        return played;
      } catch (error) {
        if (signal?.aborted || token !== serial || closed) return false;
        if (requireReload(error)) return false;
        receipt({ event: 'scene', state: 'failed', direction, reason: error.message, ...(error.code ? { code: error.code } : {}), renderer: 'none',
          projectRevision: config.projectRevision || config.revision, configurationSource });
        return false;
      } finally {
        if (token === serial && !closed) { scene = null; action = false; departed = played && direction === 'exit'; idle?.resetPose?.(); idleRun = 0; state({}); }
        // A hidden tab cut the clip (state()) and no step claimed the stage since: the stage is released, so the
        // idle returns with the tab instead of waiting behind a scene that no longer plays.
        else if (scene === owner && !closed) { scene = null; action = false; departed = false; }
      }
    },
    // Smet slut (Jakob 11 Nov 2026): one recorded line outside every plan (shared-room-presentation.mjs recordedLine). The
    // server named the room's own approved take of the line (ref {id, sha256}); it plays only from this dealer's verified
    // media of the bound configuration in the room's language, never chosen here. Like a plan's line it waits for the idle
    // to land on VILA and plays with sound. A step, an answer, a hidden tab or a disconnect takes the dealer from it at once
    // (present() and state() stop the film); the stage it held is released either way. Resolves true when it played whole.
    async playRecordedLine(line, ref) {
      if (closed || packageChanged || departed || action || speech || document.hidden || muted() || typeof line !== 'string'
        || typeof ref?.id !== 'string' || typeof ref.sha256 !== 'string') return false;
      const video = config.inventory.videos.find(row => row.id === ref.id && row.sha256 === ref.sha256 && speechFits(row, line, speechLanguage));
      if (!video) return false;
      const claim = {}; lineClaim = claim;
      presentationKind = 'speech'; action = true; pauseSpeechWarm(); dropIdleNext();
      if (!document.hidden) startLanding();
      const token = ++serial; stop({ keepLanding: true }); onBusy();
      try {
        await film(video, { kind: 'speech', details: { line, reason: 'recorded_line', projectRevision: config.projectRevision || config.revision, configurationSource } });
        return token === serial && !closed;
      } catch { return false; } finally {
        // Not taken by a state() that set action: the stage is released, and the idle returns unless something else plays.
        if (lineClaim === claim) { lineClaim = null; if (!closed) { action = false; if (token === serial) { idle?.resetPose?.(); state({}); } } }
      }
    },
    // The owner's muted() changed (the table's sound button). The line that plays follows it at once: only its
    // video.muted changes, inside the player's click, so the line is never stopped, restarted or selected again.
    // Every other film, a silent gesture included, stays muted, and the next line reads muted() when it starts.
    sound() { if (!closed && playing?.kind === 'speech' && !playing.silent && playing.video && !playing.own.signal.aborted) playing.video.muted = muted(); },
    close() { pendingRule = null; closed = true; pauseSpeechWarm(); upcoming = []; dropAhead(); idleFirst?.controller.abort(); deferredPrepare = null; player.cancelLocalPreparation?.(); dropIdleNext(); adviceController?.abort(); ++serial; stop(); idle?.close(); document.removeEventListener('visibilitychange', visibility); status.remove(); control.remove(); still.remove(); soundRetry = null; removeSoundButton(); } };
}
