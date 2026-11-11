import { createDealerPersonaContext, dealerPersonaRevision, tableDealerPersona } from '../../../packages/director/engine.mjs';
import { readPackagePresentation } from '../../../packages/presentation/server/presentation-package.mjs';
import { createSharedRoomAccess } from './shared-room-access.mjs';
import { createSharedRoomPresentationAccess } from './shared-room-presentation-access.mjs';
import { roomSpeechPresentation } from './shared-room-presentation-context.mjs';
import { createSharedRoomChannel, projectSharedRoomSnapshot } from './shared-room-channel.mjs';
import { parseSharedRoomCommand, projectSharedRoomCommandResult } from './shared-room-command-contract.mjs';
import { createSharedRoomUpgrade } from './shared-room-upgrade.mjs';
import { createPostgresTableRuntime } from '../games/blackjack/table/postgres-runtime.mjs';
import { createPostgresPresentationReceiver } from '../games/blackjack/presentation/postgres-receiver.mjs';
import { assertSharedPostgresOwner } from '../../../packages/storage/server/postgres-transaction-context.mjs';
import { createFilmedStepReader } from './shared-room-filmed-steps.mjs';
import { frozenPlaybackProject } from '../../../packages/presentation/contracts/frozen-dealer-playback.mjs';
import { pendingDealerPlaybackCondition } from './room-playback-condition.mjs';
import { selectPendingFilmedVariant } from '../presentation/filmed-deal-variant.mjs';
import { sharedRoomChatStatus } from './shared-room-chat.mjs';
import { noteMovingSpeechPresence } from '../speech/moving/moving-speech-warm-policy.mjs';

const unavailable = () => Object.assign(new Error('shared_room_service_unavailable'), { statusCode: 503 });
const stopped = () => new DOMException('Shared room service stopped', 'AbortError');
const timestamp = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const roomUnavailable = () => Object.assign(new Error('shared_room_unavailable'), { statusCode: 503, code: 'shared_room_unavailable' });
const presentationContextKeys = ['operatorSlug', 'roomId', 'packageRevision', 'dealerId'];
const samePresentationContext = (a, b) => a && b && Object.keys(a).length === presentationContextKeys.length
  && presentationContextKeys.every(key => Object.hasOwn(a, key) && a[key] === b[key]);
// Isolated room and delivery faults (B3): identity, counts and times only, never error details.
const projectFaults = (rooms, blocked) => Object.freeze((Array.isArray(rooms) ? rooms : [])
  .filter(room => typeof room?.roomId === 'string' && /^[a-z0-9_-]{1,128}$/.test(room.roomId))
  .map(room => Object.freeze({ roomId: room.roomId, failures: Number.isSafeInteger(room.failures) ? room.failures : 0,
    ...(blocked ? { blocked: room.blocked === true } : {}),
    since: timestamp(room.since), lastErrorAt: timestamp(room.lastErrorAt), retryAt: timestamp(room.retryAt) })));
// Turn budget (Jakob 6 Nov 2026: "wait 15-20 s after I got a hand"): the commands whose step can commit a
// presentation plan, and how long one waits for its config's line lengths before the plan's allowance applies.
const PLAN_OPS = new Set(['ready', 'act', 'insurance']);
const PREPARE_SPEECH_MS = 1500;
// PR E (tal under given): the commands that place or change bets in an open window; the round's first one asks for the
// opening line (shared-room-opening-line.mjs).
const OPENING_BET_OPS = new Set(['bet', 'undo', 'clear', 'doubleBets', 'allSeats', 'repeat']);
const projectContention = value => Object.freeze({ count: Number.isSafeInteger(value?.count) && value.count >= 0 ? value.count : 0,
  lastAt: timestamp(value?.lastAt) });

/** Application-owned, single-use composition. It installs no HTTP listener and
 * never creates/closes a pool. Await start before readiness, and close BEFORE
 * closing the application's pool. A stopped/failed instance cannot be restarted.
 * K04's receiver converts the frozen outbox row and commits its version before
 * the channel receives an invalidation hint. Commits by another engine instance
 * reach the channel through the runtime pass's room versions (observeRoom, F11);
 * close() (SIGTERM) ends every socket with 1012 at once. Only the coordinator acknowledges
 * outbox rows. Commands share the scoped database transaction; no publication
 * writer or material fallback lives here.
 */
export function createSharedRoomService({
  pool, walletMode, origin, engineOrigin, scope, auth, commandAuth, repository, privateMedia,
  clock = { now: Date.now }, random, intervalMs, onError, onCommandTiming = null, onPlanBudgetFallback = null,
  lockTimeoutMs, statementTimeoutMs, readTimeoutMs, WebSocketServer, openingLine = null,
  // 11 Nov 2026: the channel's close and slow-read lines (shared-room-channel.mjs header) and the pool's waiting count.
  onSocketTrace = null, poolPressure = null,
} = {}, {
  createAccess = createSharedRoomAccess, createChannel = createSharedRoomChannel,
  createUpgrade = createSharedRoomUpgrade, createRuntime = createPostgresTableRuntime,
  createReceiver = createPostgresPresentationReceiver, createPresentationAccess = createSharedRoomPresentationAccess,
} = {}) {
  if (walletMode !== 'demo' || typeof pool?.connect !== 'function' || typeof pool?.query !== 'function'
    || typeof clock?.now !== 'function') throw unavailable();
  const access = createAccess({ auth, commandAuth, repository, scope, now: () => clock.now() });
  const receiver = createReceiver({ pool, lockTimeoutMs, statementTimeoutMs });
  const lifetime = new AbortController(), reads = new Set(), admissions = new WeakMap(), playbackAdmissions = new WeakMap();
  let state = 'idle', failed = false, starting, closing, cleanup, channel;
  // The internal actor-free reader is supplied only by a runtime that can
  // validate current scoped availability for a server-owned room/config.
  const planReader = typeof access.readPlanPresentationContextLocked === 'function'
    && typeof repository?.sharedTransaction === 'function';
  const runtime = createRuntime({ pool, walletMode, clock, random, intervalMs, onError,
    // The plan budget's line lengths: the filmed-step reader's memory of the config's package, never SQL.
    speechDurations: ({ roomId, configVersion }) => filmedSteps.speechDurations?.(roomId, configVersion) ?? null,
    // Read ahead of a tick's own transaction (the pass knows the room's config version), bounded.
    prepareTick: ({ roomId, configVersion }) => state === 'running' ? prepareSpeech(roomId, configVersion) : undefined,
    ...(typeof onPlanBudgetFallback === 'function' ? { onBudgetFallback: onPlanBudgetFallback } : {}),
    ...(planReader ? {
      withTickTransaction: work => repository.sharedTransaction(work, { serialize: true }),
      prepareDealerPlaybackChoice: async (_tx, value) => {
        lifetime.signal.throwIfAborted(); requireReady();
        const current = await access.readPlanPresentationContextLocked({ roomId: value.roomId,
          operatorId: value.config.operatorId, configVersion: value.configVersion, signal: lifetime.signal });
        lifetime.signal.throwIfAborted(); requireReady();
        if (!current?.availability?.dealerAvailable || !Array.isArray(current.availability.media)
          || current.config?.configVersion !== value.configVersion || current.config.operatorId !== value.config.operatorId
          || current.saved?.operator?.id !== value.config.operatorId || current.context?.roomId !== value.roomId
          || current.context.packageRevision !== value.config.packageRevision
          || current.config.material?.revision !== value.config.material?.revision) return null;
        const presentation = readPackagePresentation(current.saved.package);
        const dealer = presentation?.registeredDealers?.find(row => row.id === current.context.dealerId);
        if (!dealer?.personaProfile || dealer.personaRevision !== dealerPersonaRevision(dealer.label, dealer.personaProfile)
          || presentation.schemaVersion !== 3) return null;
        const project = frozenPlaybackProject(presentation.playback, { registeredDealers: presentation.registeredDealers,
          projectRevision: presentation.projectRevision });
        const triggerIds = new Set(project.lines.filter(line => line.dealerId === dealer.id)
          .flatMap(line => line.variants.flatMap(variant => variant.triggerIds)));
        const scope = { operatorId: value.config.operatorId, ...current.context,
          configVersion: value.configVersion, personaRevision: dealer.personaRevision };
        const pending = pendingDealerPlaybackCondition(value, { scope,
          triggers: project.triggers.filter(trigger => triggerIds.has(trigger.id)), now: clock.now() });
        if (!pending) return null;
        const lane = presentation.lanes.find(row => row.id === current.config.presentationLaneId);
        const inventory = { videos: current.availability.media.map(row => ({ ...row, available: row.available !== false })) };
        const choices = selectPendingFilmedVariant({ material: value.config.material, events: value.events, project, inventory,
          context: pending.context, evidence: pending.evidence, mode: lane?.openclaw?.deal ?? 'off' });
        return choices ? { choices, evidence: pending.evidence } : null;
      },
    } : {}),
    lockTimeoutMs, statementTimeoutMs, authorizeCommand: async (tx, context) => {
      const admission = context.authority && admissions.get(context.authority);
      if (!admission
        || context.actorId !== admission.binding.actorId || context.roomId !== admission.binding.roomId
        || typeof access.revalidateLocked !== 'function') throw unavailable();
      admission.signal.throwIfAborted(); requireReady();
      await access.revalidateLocked(admission.binding, { signal: admission.signal });
      const before = await tx.rooms.read(context.roomId);
      admission.presentationVer = before?.presentationVer ?? 0;
      if (!Array.isArray(context.lockedPlayers) || !context.lockedPlayers.includes(context.actorId)
        || context.lockedPlayers.some(actor => typeof actor !== 'string' || !actor)) throw unavailable();
      admission.actors = context.lockedPlayers;
      admission.signal.throwIfAborted(); requireReady();
      return true;
    }, authorizeDealerPlayback: async (_tx, context) => {
      const admission = context.authority && playbackAdmissions.get(context.authority);
      if (!admission || context.actorId !== admission.binding.actorId || context.roomId !== admission.binding.roomId
        || !context.lockedPlayers?.includes(context.actorId) || typeof access.readPresentationContextLocked !== 'function') throw unavailable();
      admission.signal.throwIfAborted(); requireReady();
      // This existing reader revalidates session, company, current room and
      // publication on the same scoped transaction, after the room/player locks.
      const current = await access.readPresentationContextLocked(admission.binding,
        { configVersion: context.configVersion, signal: admission.signal });
      admission.signal.throwIfAborted(); requireReady();
      if (context.configVersion !== admission.expected.configVersion || current?.config?.configVersion !== context.configVersion
        || current?.saved?.operator?.id !== admission.binding.operatorId
        || !samePresentationContext(admission.presentationContext, current?.context)) return null;
      const presentation = current.saved.package && readPackagePresentation(current.saved.package);
      const dealer = presentation?.registeredDealers?.find(row => row.id === current.context.dealerId);
      if (!dealer?.personaProfile || dealer.personaRevision !== dealerPersonaRevision(dealer.label, dealer.personaProfile)) return null;
      const triggerIds = new Set((presentation.playback?.lines ?? []).filter(line => line.dealerId === dealer.id)
        .flatMap(line => line.variants.flatMap(variant => variant.triggerIds)));
      return { scope: { operatorId: current.saved.operator.id, ...current.context,
        configVersion: context.configVersion, personaRevision: dealer.personaRevision },
        triggers: (presentation.playback?.triggers ?? []).filter(trigger => triggerIds.has(trigger.id)) };
    }, onTickCommitted: ({ roomId, actors }) => {
      if (state !== 'running') return;
      channel.emitCommitted(roomId);
      channel.emitActorsCommitted(actors, { exceptRoom: roomId });
    }, onRoomObserved: ({ roomId, version, presentationVer, configVersion }) => {
      // F11: the runtime pass's own room read. Covers commits by another engine instance,
      // whose hints never reach this channel (Render overlap during deploy/restart).
      if (state !== 'running') return;
      channel.observeRoom(roomId, { version, presentationVer });
      // The same read starts the room's line lengths in the background, once per config version.
      if (typeof configVersion === 'string') {
        roomConfigs.delete(roomId); roomConfigs.set(roomId, configVersion);
        if (roomConfigs.size > 1024) roomConfigs.delete(roomConfigs.keys().next().value);
        try { Promise.resolve(filmedSteps.prepare?.(roomId, configVersion)).catch(() => {}); } catch { /* A hint only. */ }
      }
    }, sink: async row => {
      // receiver.sink owns presentationForRow + the atomic receiver transaction.
      // Replayed 'applied' is only a reread hint, never a second application.
      const result = await receiver.sink(row);
      if (result !== 'applied' && result !== 'stale') throw new TypeError('Invalid presentation receiver result');
      if (result === 'applied' && state === 'running') channel.emitCommitted(row.roomId);
      return result;
    } });
  function health() {
    let current;
    try { current = runtime.health(); } catch { current = { failed: true }; }
    return Object.freeze({ state, ready: state === 'running' && current?.running === true && current.failed === false,
      failed: failed || current?.failed !== false, inFlight: reads.size > 0 || current?.inFlight === true,
      lastSuccessAt: timestamp(current?.lastSuccessAt), lastErrorAt: timestamp(current?.lastErrorAt),
      rooms: projectFaults(current?.rooms, true), outbox: projectFaults(current?.outbox, false), contention: projectContention(current?.contention) });
  }
  function requireReady() { if (!health().ready) throw unavailable(); }
  // Turn budget: the config's line lengths are read here, outside every game transaction, so the coordinator's
  // plan can answer them from memory (speechDurations). Waits at most PREPARE_SPEECH_MS; never fails the caller.
  const roomConfigs = new Map();
  function prepareSpeech(roomId, configVersion) {
    if (typeof filmedSteps?.prepare !== 'function' || typeof configVersion !== 'string') return Promise.resolve();
    let timer;
    const bound = new Promise(resolve => { timer = setTimeout(resolve, PREPARE_SPEECH_MS); timer.unref?.(); });
    const work = Promise.resolve().then(() => filmedSteps.prepare(roomId, configVersion)).catch(() => {});
    return Promise.race([work, bound]).finally(() => clearTimeout(timer));
  }
  // A round's config is its betting window's: ready reads the committed room (no lock); a decision in the
  // round uses the version the runtime pass last saw, or reads the room once.
  async function prepareCommandSpeech(roomId, op) {
    if (!PLAN_OPS.has(op) || typeof filmedSteps?.prepare !== 'function') return;
    let version = op === 'ready' ? undefined : roomConfigs.get(roomId);
    if (version === undefined && typeof runtime.store?.read?.room === 'function') {
      try { version = (await runtime.store.read.room(roomId))?.configVersion; } catch { version = null; }
    }
    await prepareSpeech(roomId, version);
  }
  // A room fault never closes the service; only a room that keeps failing refuses commands.
  function requireRoomReady(roomId) {
    let fault = null;
    try { fault = typeof runtime.roomHealth === 'function' ? runtime.roomHealth(roomId) : null; } catch { throw unavailable(); }
    if (fault?.blocked === true) throw roomUnavailable();
  }
  function read(work, signal) {
    const combined = signal ? AbortSignal.any([lifetime.signal, signal]) : lifetime.signal;
    // Track the actual port operation, not the channel's timeout race. Closing
    // aborts admission immediately and drains these bounded SQL/auth operations.
    const operation = Promise.resolve().then(() => {
      requireReady(); combined.throwIfAborted(); return work(combined);
    }).then(async value => {
      try { combined.throwIfAborted(); requireReady(); return value; }
      catch(error) { if(value instanceof Response)try{await value.body?.cancel();}catch{}throw error; }
    })
      .finally(() => { reads.delete(operation); });
    reads.add(operation); return operation;
  }
  async function command(request, { roomId, input, signal } = {}) {
    if (typeof repository?.sharedTransaction !== 'function' || typeof runtime.coordinator.command !== 'function') throw unavailable();
    // Re-parse even for another internal caller; only the separately supplied
    // canonical room can be authoritative. The HTTP adapter already parses.
    if (!input || input.roomId !== roomId) throw Object.assign(new Error('shared_room_invalid_command'), { code: 'shared_room_invalid_command' });
    const { roomId: _room, ...body } = input;
    const parsed = parseSharedRoomCommand(roomId, body);
    const combined = request?.signal && signal ? AbortSignal.any([request.signal, signal]) : request?.signal ?? signal;
    return read(async active => {
      // This service owns the outer commit. A nested repository callback could
      // return before its caller commits, so it must never publish hints here.
      assertSharedPostgresOwner();
      const started = performance.now();
      const binding = await access.authorize(request, { roomId, signal: active });
      const authorized = performance.now();
      active.throwIfAborted(); requireReady(); requireRoomReady(roomId);
      await prepareCommandSpeech(roomId, parsed.op);
      active.throwIfAborted(); requireReady();
      const admission = { binding, signal: active, presentationVer: 0 }, token = Object.freeze({});
      admissions.set(token, admission);
      try {
        const notifyRooms = new Set();
        const response = await repository.sharedTransaction(async () => {
          active.throwIfAborted(); requireReady();
          const result = await runtime.coordinator.command({ actorId: binding.actorId, authority: token, clientSnapshot: true }, parsed);
          active.throwIfAborted(); requireReady();
          if (typeof result?.replay !== 'boolean') throw unavailable();
          // Both projections run before the outer COMMIT; projection failure
          // rolls back effects rather than returning private or malformed state.
          if (result.snapshot === null && parsed.op !== 'pause') throw unavailable();
          if (!result.replay && parsed.op === 'pause') {
            // This global operation may update other rooms without an outbox.
            // Keep its server-selected rooms private, but invalidate each one.
            const affected = result.result?.rooms;
            if (!Array.isArray(affected) || affected.some(room => typeof room !== 'string' || !/^[a-z0-9_-]{1,128}$/.test(room))) throw unavailable();
            for (const room of affected) notifyRooms.add(room);
          }
          return Object.freeze({ result: projectSharedRoomCommandResult(result.result),
            replay: result.replay, snapshot: result.snapshot === null ? null : projectSharedRoomSnapshot(result.snapshot, binding) });
        }, { serialize: true });
        // A new presentation is announced only by the receiver sink after its
        // durable version commits. Ordinary state-only changes can notify now.
        // K6: a waiting registration changes no snapshot, so no socket rereads for it.
        const seen = !response.replay && parsed.op !== 'wait';
        if (seen && response.snapshot && response.snapshot.presentationVer === admission.presentationVer) notifyRooms.add(roomId);
        // A new presentation reaches the sockets through the pump's delivery, which would wait for its next pass.
        else if (seen && response.snapshot) { try { void Promise.resolve(runtime.pump?.()).catch(() => {}); } catch { /* The scheduled pass delivers it. */ } }
        try { onCommandTiming?.({ op: parsed.op, authorizeMs: Math.round(authorized - started), transactionMs: Math.round(performance.now() - authorized), replay: response.replay }); }
        catch { /* Measuring never changes a committed command. */ }
        for (const room of notifyRooms) channel.emitCommitted(room);
        if (seen) channel.emitActorsCommitted(admission.actors, { exceptRoom: roomId });
        if (seen) observeOpeningBets(request, roomId, parsed.op, response.snapshot);
        return response;
      } finally { admissions.delete(token); }
    }, combined);
  }
  // Speech lag (28 Oct 2026): a spoken line also carries its room's standard clip, from the package its config is bound to.
  const filmedSteps = typeof runtime.store?.read?.config === 'function'
    ? createFilmedStepReader({ readConfig: (roomId, version) => runtime.store.read.config(roomId, version),
      ...(typeof access.readPackage === 'function' ? { readPackage: (operatorId, revision) => access.readPackage(operatorId, revision) } : {}),
      ...(openingLine?.enabled ? { opening: openingStep } : {}) })
    : async (_roomId, presentation) => presentation;
  let presentationAccess;
  function presentationRead(method,args,selectFrozen) {
    if (typeof runtime.withSnapshotRead !== 'function' || typeof receiver.currentSnapshot !== 'function') throw unavailable();
    presentationAccess ??= createPresentationAccess({ access, repository,
      ...(privateMedia?{privateMedia}:{}),
      // The receiver's accepted public presentation (no lock, as the channel reads it) for a granted select.
      ...(typeof receiver.current==='function'?{readCommittedPresentation:roomId=>receiver.current(roomId)}:{}),
      // The room's committed row (no lock, as the runtime pass reads it) confirms a granted binding's window.
      ...(typeof runtime.store?.read?.room==='function'?{readCommittedRoom:roomId=>runtime.store.read.room(roomId)}:{}),
      withSnapshotRead: (...values) => runtime.withSnapshotRead(...values),
      readPresentationSnapshot: (...values) => receiver.currentSnapshot(...values) });
    const signal = args.request?.signal && args.signal ? AbortSignal.any([args.request.signal,args.signal]) : args.request?.signal ?? args.signal;
    return read(active => presentationAccess[method]({...args,signal:active},selectFrozen),signal);
  }
  const withSharedCommittedReceipt=(args={},selectFrozen)=>presentationRead('withSharedCommittedReceipt',args,selectFrozen);
  const withActiveRoomPresentation=(args={},selectFrozen)=>presentationRead('withActiveRoomPresentation',args,selectFrozen);
  // A clip or layer of the active config; a session's current grant reads its bytes without the room locks.
  const withRoomMedia=(args={})=>presentationRead('withRoomMedia',args,null);
  channel = createChannel({ origin, now: () => clock.now(), readTimeoutMs,
    ...(typeof onSocketTrace === 'function' ? { onTrace: onSocketTrace } : {}),
    ...(typeof poolPressure?.open === 'function' ? { poolPressure } : {}),
    authorize: (request, { roomId, signal }) => read(active => access.authorize(request, { roomId, signal: active }), signal),
    revalidate: (binding, { signal }) => read(active => access.revalidate(binding, { signal: active }), signal),
    readSnapshot: (roomId, actorId, { signal }) => read(() => runtime.coordinator.snapshot(roomId, actorId, {client:true}), signal),
    // K04 F5c: a native filmed plan carries its step choices (shared-room-filmed-steps.mjs).
    readPresentation: (roomId, { signal }) => read(async () => filmedSteps(roomId, await receiver.current(roomId)), signal),
    // Presence of an open, revalidated socket: the bound actor in the bound room only.
    touch: (binding, { signal }) => read(() => {
      if (typeof runtime.coordinator.seen !== 'function') throw unavailable();
      // Rörligt tal (9 Nov 2026): a seated socket keeps the room dealer's GPU warm (moving-speech-warm-policy.mjs).
      noteMovingSpeechPresence(binding.roomId, () => read(async active => { assertSharedPostgresOwner(); return (await windowPresentation(binding.roomId,
        [binding.actorId], active, configVersion => access.readPresentationContextLocked(binding, { configVersion, signal: active, snapshot: true })))?.context?.dealerId; }));
      return runtime.coordinator.seen(binding.roomId, binding.actorId);
    }, signal),
  });
  const upgrade = createUpgrade({ origin, engineOrigin, WebSocketServer, channel: {
    async prepare(request) {
      requireReady();
      const admission = await channel.prepare(request);
      requireReady(); return admission;
    },
    close: () => channel.close(),
  } });
  // One rule for chat and room speech: the room's engine window names its config; before the table's first round
  // (no window) the current head. Read in one shared read snapshot (no G/S/R/P/A, no row lock).
  function windowPresentation(roomId, players, active, readContext) {
    return repository.sharedTransaction(() => runtime.withSnapshotRead({ rooms: [roomId], players }, async reader => {
      const room = await reader.room(roomId); active.throwIfAborted();
      return readContext(room?.configVersion ?? null);
    }), { snapshot: true });
  }
  // Rörligt tal (8 Nov 2026): a room answer's publication, captured once at its admission (moving-speech-evidence.mjs):
  // the window's config, its frozen context (room-video clips) and the project revision, all from the same snapshot.
  // operatorId is the asker's authorized chat binding; no player lock, the answer outlives the asker for the table.
  async function speechPublication(presentationContext, { operatorId, signal } = {}) {
    if (typeof repository?.sharedTransaction !== 'function' || typeof runtime.withSnapshotRead !== 'function'
      || typeof access.readWindowPresentationContext !== 'function') throw unavailable();
    const roomId = presentationContext?.roomId;
    return read(async active => {
      assertSharedPostgresOwner(); requireRoomReady(roomId);
      const captured = await windowPresentation(roomId, [], active,
        configVersion => access.readWindowPresentationContext({ roomId, operatorId, configVersion, signal: active }));
      active.throwIfAborted();
      const { frozenContext, publicVideo } = await roomSpeechPresentation(captured, presentationContext);
      return { configVersion: captured.config.configVersion, projectRevision: captured.authority?.projectRevision ?? null, frozenContext, publicVideo };
    }, signal);
  }
  // Per audio chunk: does the room's window still name the captured config? One committed-row read, no snapshot;
  // before the first round, the head's version (one more single-row query). A blocked room stops talking.
  async function speechPublicationCurrent(roomId, configVersion, { signal } = {}) {
    if (typeof runtime.store?.read?.room !== 'function' || typeof runtime.store.read.configHead !== 'function') throw unavailable();
    return read(async active => {
      assertSharedPostgresOwner(); requireRoomReady(roomId);
      const room = await runtime.store.read.room(roomId); active.throwIfAborted();
      if (room?.configVersion) return room.configVersion === configVersion;
      const head = await runtime.store.read.configHead(roomId); active.throwIfAborted();
      return head === configVersion;
    }, signal);
  }
  // Chat (PR 1): the socket's authorization and client snapshot plus the room's published dealer, read in one
  // shared read snapshot like withActiveRoomPresentation (no G/S/R/P/A). No command, wallet or outbox write.
  async function chatContext(request, { roomId, signal } = {}) {
    if (typeof repository?.sharedTransaction !== 'function' || typeof runtime.withSnapshotRead !== 'function'
      || typeof access.readPresentationContextLocked !== 'function') throw unavailable();
    const combined = request?.signal && signal ? AbortSignal.any([request.signal, signal]) : request?.signal ?? signal;
    return read(async active => {
      assertSharedPostgresOwner();
      const binding = await access.authorize(request, { roomId, signal: active });
      active.throwIfAborted(); requireRoomReady(roomId);
      const context = await windowPresentation(roomId, [binding.actorId], active,
        configVersion => access.readPresentationContextLocked(binding, { configVersion, signal: active, snapshot: true }));
      active.throwIfAborted();
      const snapshot = projectSharedRoomSnapshot(await runtime.coordinator.snapshot(roomId, binding.actorId, { client: true }), binding);
      // presentationContext {operatorSlug,roomId,packageRevision,dealerId} is the published room
      // context (PR 2: speech reads evidence with it); the binding itself carries none.
      const presentationContext = context?.context ? Object.freeze({ ...context.context }) : null;
      const dealerId=presentationContext?.dealerId;
      const presentation=context?.saved?.package ? readPackagePresentation(context.saved.package) : null;
      const dealer=presentation?.registeredDealers?.find(row=>row.id===dealerId);
      if (dealer?.personaProfile && (dealer.personaRevision!==dealerPersonaRevision(dealer.label,dealer.personaProfile)
        || context.config?.configVersion!==snapshot.configVersion)) throw unavailable();
      // An unchanged automatic persona speaks the table's language (spelbordets språk). A played
      // reply's condition stays bound to the published persona revision, as the room transaction checks it.
      const persona=createDealerPersonaContext(tableDealerPersona(dealer,context?.config?.language),[scope?.environment,scope?.workspaceId,binding.operatorId,roomId,
        presentationContext?.packageRevision,context?.config?.configVersion,dealerId]);
      return Object.freeze({ binding, dealerId, presentationContext, snapshot, ...(persona?{persona,playbackPersonaRevision:dealer.personaRevision}:{}) });
    }, combined);
  }
  // The speech adapter captures this callback from authenticated room chat.
  // There is no new client route, and no caller-provided scope grants authority.
  async function acknowledgeDealerPlayback({ request, playerId, roomId, presentationContext, expected, evidence } = {}) {
    if (typeof repository?.sharedTransaction !== 'function' || typeof runtime.coordinator.acknowledgeDealerPlayback !== 'function'
      || !expected || typeof expected.configVersion !== 'string' || !presentationContext) throw unavailable();
    const captured = { presentationContext: structuredClone(presentationContext), expected: { configVersion: expected.configVersion },
      evidence: structuredClone(evidence) };
    return read(async active => {
      assertSharedPostgresOwner();
      const binding = await access.authorize(request, { roomId, signal: active });
      if (binding.actorId !== playerId || binding.roomId !== roomId) throw unavailable();
      active.throwIfAborted(); requireReady(); requireRoomReady(roomId);
      const token = Object.freeze({});
      playbackAdmissions.set(token, { binding, signal: active, ...captured });
      try {
        return await repository.sharedTransaction(async () => {
          active.throwIfAborted(); requireReady(); requireRoomReady(roomId);
          const result = await runtime.coordinator.acknowledgeDealerPlayback({ actorId: binding.actorId, roomId, authority: token }, captured.evidence);
          active.throwIfAborted(); requireReady();
          return result;
        }, { serialize: true });
      } finally { playbackAdmissions.delete(token); }
    }, request?.signal);
  }
  // Chat admission (review fix): socket authorization and the in-memory client snapshot, without
  // any SQL lock. The chat route checks membership, round, keys and its rate limit on this first,
  // so only an admitted question reaches chatContext's locked read.
  function chatMember(request, { roomId, signal } = {}) {
    const combined = request?.signal && signal ? AbortSignal.any([request.signal, signal]) : request?.signal ?? signal;
    return read(async active => {
      const binding = await access.authorize(request, { roomId, signal: active });
      active.throwIfAborted(); requireRoomReady(roomId);
      const snapshot = projectSharedRoomSnapshot(await runtime.coordinator.snapshot(roomId, binding.actorId, { client: true }), binding);
      return Object.freeze({ binding, snapshot });
    }, combined);
  }
  // PR E: a committed bet in an open window. Never blocks or fails the command; the line is only ever an addition.
  function observeOpeningBets(request, roomId, op, snapshot) {
    if (!openingLine?.enabled || !OPENING_BET_OPS.has(op) || snapshot?.phase !== 'bets' || state !== 'running') return;
    try {
      const boxes = (snapshot.bets ?? []).flatMap((bet, box) => bet?.main > 0 && snapshot.owners?.[box] ? [box] : []);
      // The bettor's cookie only: the request's own signal ends with its response.
      const captured = Object.freeze({ headers: new Headers(request?.headers ?? {}) });
      openingLine.observeBets({ roomId, roundKey: snapshot.windowId, version: snapshot.presentationVer + 1, boxes,
        // Only while a socket at the table can hear it: no model question and no GPU for nobody.
        listening: () => channel.hearsOpening?.(roomId) === true,
        // Förbuffring: once the line is rendered, each socket that asked for it gets its ticket and buffers the line
        // until the start (shared-room-channel.mjs emitOpeningBuffer). The start's own tickets follow as before.
        buffer: ({ speechId, issue }) => state === 'running' && typeof channel.emitOpeningBuffer === 'function' ? channel.emitOpeningBuffer(roomId, { speechId }, issue) : 0,
        describe: async ({ signal }) => {
          const context = await chatContext(captured, { roomId, signal });
          if (context.snapshot.windowId !== snapshot.windowId || !context.presentationContext) return null;
          const displayName = typeof openingLine.displayName === 'function' ? await openingLine.displayName(captured, context) : null;
          return { dealerId: context.dealerId, context: context.presentationContext, operatorId: context.binding.operatorId,
            language: context.snapshot.settings?.language ?? 'sv',
            names: displayName ? [displayName] : [],
            status: sharedRoomChatStatus({ dealerId: context.dealerId, binding: context.binding, snapshot: context.snapshot,
              persona: context.persona ?? null, displayName }) };
        } });
    } catch { /* The start plays goodluck. */ }
  }
  // PR E: the committed start's opening line (decided once per start), and each socket's own ticket for it. No socket
  // got a ticket: the buffered line is stopped at once instead of waiting for its timer.
  function openingStep(roomId, presentation) {
    return openingLine.resolve(roomId, presentation, { onOpening: ({ ver, speechId, issue, discard }) => {
      let sent = 0;
      try { if (state === 'running') sent = channel.emitOpeningSpeech(roomId, { ver, speechId }, issue); } catch { sent = 0; }
      if (!(sent > 0)) void Promise.resolve().then(() => discard?.()).catch(() => {});
    } });
  }
  function emitChat(roomId, entry) { requireReady(); channel.emitChat(roomId, entry); }
  function emitSpeech(roomId, entry, issue) { requireReady(); channel.emitSpeech(roomId, entry, issue); }
  function emitReaction(roomId, reaction) { requireReady(); channel.emitReaction(roomId, reaction); }
  // Smet slut (11 Nov 2026): the room's own standard take of a recorded line (the config version's frozen package) to the
  // sockets that asked for such frames. A config without that clip sends nothing. Resolves how many sockets got it.
  async function emitRecordedLine(roomId, { line, configVersion } = {}) {
    requireReady();
    const speechTake = typeof filmedSteps.lineClip === 'function' ? await filmedSteps.lineClip(roomId, configVersion, line) : null;
    if (!speechTake || state !== 'running') return 0;
    return channel.emitRecordedLine(roomId, { line, configVersion, speechTake });
  }
  function release() {
    if (cleanup) return cleanup;
    lifetime.abort(stopped());
    const outcomes = [];
    // Invoke immediately, not in later microtasks: no late admission after stop.
    for (const close of [() => channel.close(), () => upgrade.close(), () => runtime.stop(), () => openingLine?.close?.()]) {
      try { outcomes.push(Promise.resolve(close())); } catch (error) { outcomes.push(Promise.reject(error)); }
    }
    cleanup = Promise.allSettled(outcomes).then(async results => {
      // No new work can pass requireReady after close/failure. Port rejections
      // belong to their callers and do not turn successful cleanup into failure.
      while (reads.size) await Promise.allSettled([...reads]);
      const errors = results.filter(item => item.status === 'rejected').map(item => item.reason);
      if (errors.length) throw new AggregateError(errors, 'Shared room service cleanup failed');
    });
    return cleanup;
  }
  function start() {
    if (state === 'running') return Promise.resolve();
    if (state === 'starting') return starting;
    if (state !== 'idle') return Promise.reject(unavailable());
    state = 'starting';
    starting = Promise.resolve().then(async () => {
      if (state !== 'starting') throw stopped();
      await receiver.assertInstalled();
      if (state !== 'starting') throw stopped();
      await runtime.start();
      if (state !== 'starting') throw stopped();
      state = 'running';
    }).catch(async error => {
      if (state !== 'stopping') { failed = true; state = 'failed'; }
      try { await release(); } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], 'Shared room service startup failed');
      }
      throw error;
    });
    return starting;
  }
  function close() {
    if (closing) return closing;
    state = 'stopping';
    const drain = release();
    closing = Promise.allSettled([starting, drain]).then(results => {
      state = 'stopped';
      // A startup failure remains observable on start() and health(). A cleanup
      // failure must also reach the application's shutdown owner.
      if (results[1].status === 'rejected') { failed = true; throw results[1].reason; }
    });
    return closing;
  }
  return Object.freeze({ start, close, stop: close, health, command, chatMember, chatContext, speechPublication, speechPublicationCurrent, acknowledgeDealerPlayback, emitChat, emitSpeech, emitReaction, emitRecordedLine, withSharedCommittedReceipt, withActiveRoomPresentation, withRoomMedia, withRoomMedia,
    handleUpgrade: (request, socket, head) => upgrade.handleUpgrade(request, socket, head) });
}

