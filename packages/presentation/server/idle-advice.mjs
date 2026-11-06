import { createDealerPersonaContext, dealerPersonaReceipt } from '../../director/engine.mjs';
import { createHash } from 'node:crypto';
import { StudioError } from '../../shared/studio-error.mjs';
import { CHAT_CLIP_PATHS, dealerChatClipTriggers, isChatClipPath, matchChatClipConditions } from '../contracts/chat-clip-conditions.mjs';

export const IDLE_ADVICE_LIMITS = Object.freeze({ ttlMs: 30000, capacity: 256, ledgerMs: 60000,
  channelIntervalMs: 10000, channelPerMinute: 6, concurrency: 2 });
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const exact = (value, fields) => record(value) && Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value, key));
const id = (value, max = 100) => typeof value === 'string' && value.length <= max && /^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value);
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const timestamp = value => typeof value === 'string' && value.length <= 35
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
const canonical = value => JSON.stringify(value, (_key, item) => record(item)
  ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
const hash = value => createHash('sha256').update(canonical(value)).digest('hex');
const fail = (code, status = 400) => { throw new StudioError(code, status); };

// A committed public turn or settlement, named for the idle reaction it invites.
// Stakes and returns only size the win here; they never reach the Director.
export const IDLE_GAME_EVENTS = Object.freeze(['turn', 'blackjack', 'dealer-bust', 'win-big', 'win-small', 'push', 'lose']);
export function idleGameEvent(event) {
  if (event?.type === 'turn') return 'turn';
  if (event?.type !== 'settle' || !Array.isArray(event.hands) || !event.hands.length) return null;
  const outcomes = event.hands.map(hand => hand?.outcome);
  if (outcomes.includes('blackjack')) return 'blackjack';
  if (Number.isInteger(event.dealerTotal) && event.dealerTotal > 21 && outcomes.includes('win')) return 'dealer-bust';
  const money = event.hands.every(hand => Number.isFinite(hand?.stake) && Number.isFinite(hand?.returned));
  const staked = money ? event.hands.reduce((sum, hand) => sum + hand.stake, 0) : 0;
  const net = money ? event.hands.reduce((sum, hand) => sum + hand.returned - hand.stake, 0) : 0;
  // returned includes the stake. Big: the round paid at least 3:2 on the whole stake
  // (a blackjack's odds); an even-money win (10 staked, 20 back) is small.
  if (outcomes.includes('win')) return money && staked > 0 && net * 2 >= staked * 3 ? 'win-big' : 'win-small';
  return outcomes.every(outcome => outcome === 'push') ? 'push' : 'lose';
}

// Apps bind their own settings and registry; each request may override its snapshot.
export function createIdleAdviceService({ director, projectModel, settings, settingsProvider, videoRegistry, registryLoader, fetchImpl = fetch, now = Date.now }) {
  const { normalizeInput, prepareDecision, finalizeDecision, SOURCE_TYPES, askDirector, remoteRequest } = director;
  const { buildRuntimeCatalog, validateProject, registeredIdlePolicy, isDealerId } = projectModel;
  // A game event is the trigger instead of chat: the committed public instruction
  // goes to the Director as the event; there is no observed chat to bind.
  function validateGameEvent(body, now) {
    if (!exact(body, ['requestId', 'project', 'dealerId', 'mode', 'sourceRef', 'gameEvent'])
      || !id(body.requestId) || !isDealerId(body.dealerId)
      || !['active', 'shadow'].includes(body.mode)) fail('idle_advice_invalid_request');
    const source = body.sourceRef;
    if (!exact(source, ['kind', 'channel', 'revision', 'messageId', 'at', 'event'])
      || !id(source.channel, 200) || !id(source.messageId, 200) || !IDLE_GAME_EVENTS.includes(source.event)
      || !Number.isSafeInteger(source.revision) || source.revision < 0 || !timestamp(source.at)) fail('idle_advice_invalid_source');
    const at = Date.parse(source.at);
    if (at > now || at + IDLE_ADVICE_LIMITS.ttlMs <= now) fail('idle_advice_expired_source', 409);
    let project, input;
    try { input = normalizeInput({ requestId: body.requestId, event: body.gameEvent, mode: body.mode }); }
    catch { fail('idle_advice_invalid_event'); }
    if (!['turn', 'settle'].includes(input.event.type) || idleGameEvent(body.gameEvent) !== source.event) fail('idle_advice_invalid_event');
    try { project = validateProject(body.project); } catch { fail('idle_advice_invalid_project'); }
    if (!project.dealers.some(dealer => dealer.id === body.dealerId)) fail('idle_advice_invalid_request');
    return { body: structuredClone({ ...body, project }), input, expiresAt: at + IDLE_ADVICE_LIMITS.ttlMs, reaction: source.event };
  }
  // Only the engine's own receipt-backed caller may name a game event; an HTTP
  // body can never claim one (committedEvent is not part of any request).
  function validateBody(body, now, committedEvent, committedChat) {
    if (committedEvent === true) {
      if (!record(body?.sourceRef) || body.sourceRef.kind !== 'game-event') fail('idle_advice_invalid_source');
      return validateGameEvent(body, now);
    }
    if (!exact(body, ['requestId', 'project', 'dealerId', 'mode', 'sourceRef', 'observedChat'])
      || !id(body.requestId) || !isDealerId(body.dealerId)
      || !['active', 'shadow'].includes(body.mode)) fail('idle_advice_invalid_request');
    const source = body.sourceRef;
    if (!exact(source, ['kind', 'channel', 'revision', 'messageId', 'at']) || source.kind !== (committedChat ? 'room-chat' : 'renderer-idle')
      || !id(source.channel, 200) || !id(source.messageId, 200)
      || !Number.isSafeInteger(source.revision) || source.revision < 0 || !timestamp(source.at)) fail('idle_advice_invalid_source');
    const at = Date.parse(source.at);
    if (at > now || at + IDLE_ADVICE_LIMITS.ttlMs <= now) fail('idle_advice_expired_source', 409);
    const chat = body.observedChat;
    if (!exact(chat, ['source', 'before', 'messages']) || chat.source !== 'native-observation' || chat.before !== source.at
      || !Array.isArray(chat.messages) || !chat.messages.length || chat.messages.length > 8) fail('idle_advice_invalid_observation');
    let previousAt = -Infinity, latestUser = null;
    for (const message of chat.messages) {
      if (!exact(message, ['role', 'text', 'at']) || !['user', 'assistant'].includes(message.role)
        || typeof message.text !== 'string' || !message.text.trim() || message.text.length > 600
        || /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/.test(message.text) || !timestamp(message.at)
        || Date.parse(message.at) < previousAt || Date.parse(message.at) > at) fail('idle_advice_invalid_observation');
      previousAt = Date.parse(message.at);
      if (message.role === 'user') latestUser = message;
    }
    if (!latestUser || Date.parse(latestUser.at) + IDLE_ADVICE_LIMITS.ttlMs <= now) fail('idle_advice_no_recent_user', 409);
    // Browser observation is not authoritative player memory. The native-message
    // identity must be bound by the existing source/channel guard in the caller;
    // only its bounded, redacted text projection goes to the existing Director.
    let project, input;
    try { project = validateProject(body.project); } catch { fail('idle_advice_invalid_project'); }
    if (!project.dealers.some(dealer => dealer.id === body.dealerId)) fail('idle_advice_invalid_request');
    try {
      const playerPhrases = committedChat ? matchChatClipConditions(dealerChatClipTriggers(project, body.dealerId), latestUser.text, CHAT_CLIP_PATHS.player).phrases : null;
      input = normalizeInput({ requestId: body.requestId, event: { type: 'idle' }, mode: body.mode,
        context: { observedChat: chat, ...(playerPhrases ? {chat:{playerPhrases}} : {}) } });
    }
    catch { fail('idle_advice_invalid_observation'); }
    return { body: structuredClone({ ...body, project }), input, expiresAt: at + IDLE_ADVICE_LIMITS.ttlMs, reaction: null };
  }

  // reaction: a game event's name; its candidates sit on that event's own source
  // type, so the Director sees the committed public instruction, not 'idle'.
  function idleCatalog(project, dealerId, registry, reaction = null, sourceType = 'idle', roomChat = false) {
    const policy = registeredIdlePolicy(project, dealerId);
    const family = registry?.families?.find(item => item.id === policy?.familyId && item.dealerId === dealerId
      && item.eventId === 'idle.ready' && item.situation === 'ready' && item.playbackType === 'idle-pool');
    if (!family || !Array.isArray(registry.videos) || !Array.isArray(family.standardIds) || !Array.isArray(family.variantIds)) {
      return { reason: 'idle_family_unavailable_baseline' };
    }
    const known = new Map(registry.videos.map(video => [video.id, video]));
    const member = (videoId, role) => {
      const video = known.get(videoId);
      return uuid(videoId) && video?.available === true && video.familyId === family.id && video.role === role
        && (role === 'standard' ? family.standardIds : family.variantIds).includes(videoId)
        && typeof video.fileName === 'string' && /^[^/\\\u0000-\u001f\u007f]{1,116}\.(?:mp4|webm)$/i.test(video.fileName) ? video : null;
    };
    const primary = member(policy.base[0].videoId, 'standard');
    if (!primary) return { reason: 'idle_primary_unavailable_baseline' };
    const videos = policy.variants.filter(item => item.use === 'openclaw')
      .flatMap(item => {
        const video = member(item.videoId, 'variant');
        if (!video) return [];
        // Reuse the deployed catalog's bounded label field. Descriptions remain
        // untrusted candidate data; no Gateway prompt/config restart is needed.
        const description = item.description?.trim();
        // New room-chat advice needs explicit meaning/use guidance from this frozen
        // policy. A filename, dealer version or priority cannot supply that meaning.
        if (roomChat && (!description || [video.id, video.label, video.fileName, video.fileName.replace(/\.(mp4|webm)$/i, '')]
          .some(name => typeof name === 'string' && name.trim().toLowerCase() === description.toLowerCase()))) return [];
        const sourceLabel = typeof video.label === 'string' && /^[^\u0000-\u001f\u007f]{1,116}$/.test(video.label) ? video.label : video.fileName;
        const label = roomChat ? description : description ? `${sourceLabel.slice(0, 117 - description.length)} · ${description}` : sourceLabel;
        return [{ ...video, adviceLabel: label, adviceMeaning: description ? description.toLowerCase() : null }];
      });
    if (!videos.length) return { reason: 'only_standard_no_model' };

    // The old catalog schema requires all six source types. These five inert
    // compatibility nodes have no file candidates, project labels or triggers.
    // Only renderer-idle is matched; no other media family leaves this adapter.
    const template = buildRuntimeCatalog(project, dealerId).events.find(node => node.id === 'idle.ready');
    const definitions = project.lines.find(line => line.dealerId === dealerId && line.eventId === 'idle.ready').variants;
    const assetId = 'renderer-idle.noop';
    const baselineId = `${dealerId}.idle.ready.standard`;
    const reacting = reaction !== null;
    const baseline = { id: baselineId, label: roomChat ? 'Ingen reaktion; fortsätt ordinarie vila' : primary.fileName, priority: 0, when: { all: [] }, assetId };
    // Every clip marked OpenClaw (with its description, for room chat) is a free
    // candidate, also when it carries a phrase condition (Jakob 2026-11-06; Admin:
    // "Ett sparat frasvillkor ändrar inte klippets urvalsläge"). Its authored game-event
    // rules and phrases are separate selection methods, never a gate on advice.
    // The model sees each film once: copies of the same media, bytes or meaning
    // (made only to carry another phrase) are folded into the first one.
    const free = [], seen = new Set(), phrased = [], videoIds = new Map();
    for (const video of videos) {
      const candidateId = `${dealerId}.idle.ready.file-${video.id}`;
      videoIds.set(candidateId, video.id);
      // A matched phrase on any binding of this film plays it directly (advise below).
      definitions.forEach((definition, index) => {
        if (definition.videoGenerationId !== video.id) return;
        const authored = template.variants.find(variant => variant.id === definition.id);
        if (!authored?.when.all.some(predicate => isChatClipPath(predicate.path))) return;
        const id = `${candidateId}.phrase-${index}`;
        videoIds.set(id, video.id);
        phrased.push({ id, label: video.adviceLabel, priority: definition.priority, when: authored.when, assetId });
      });
      const keys = [`media:${video.id}`, ...(typeof video.sha256 === 'string' ? [`sha:${video.sha256}`] : []),
        ...(video.adviceMeaning ? [`meaning:${video.adviceMeaning}`] : [])];
      if (keys.some(key => seen.has(key))) continue;
      keys.forEach(key => seen.add(key));
      // The existing Director prefers an applicable contextual candidate with
      // higher priority. This is advice, not a rule match: baseline/abstention
      // remain valid and finalizeDecision never forces an alternative.
      free.push({ id: candidateId, label: video.adviceLabel, priority: 10, when: { all: [] }, assetId });
    }
    const catalog = catalogFor([baseline, ...free]);
    // Only the phrase check reads this catalog; it never reaches the model.
    const phraseCatalog = phrased.length ? catalogFor([baseline, ...phrased]) : null;
    return { catalog, phraseCatalog, baselineId, videos: videoIds };

    function catalogFor(variants) {
      const idle = reacting
        ? { id: `idle-reaction.${reaction}.${dealerId}`, label: 'Idle reaction to a game event',
          description: `One optional silent idle reaction after a committed public ${sourceType} (${reaction}). Baseline means no action.`,
          sourceType, sourceRef: 'committed-public-game-event', sourceStatus: 'proposed',
          match: { type: sourceType }, baselineVariantId: baselineId, variants }
        : { id: `${roomChat ? 'room-chat' : 'renderer-idle'}.${dealerId}`, label: roomChat ? 'Silent reaction to an admitted room chat' : 'Local renderer idle',
          description: roomChat ? 'Optional silent reaction to the latest admitted player message and validated dealer reply. Labels describe meaning and suitable situations. Baseline means no action.' : 'Local renderer-idle opportunity, not a published native game instruction. Baseline means no action.',
          sourceType: 'idle', sourceRef: 'local-renderer-idle-not-native-game-event', sourceStatus: 'proposed',
          match: template.match, exampleEvent: { type: 'idle' }, baselineVariantId: baselineId, variants };
      const built = { schemaVersion: 1, revision: 'renderer-idle.pending',
        sourceNote: reacting ? 'Idle reaction only. Not a card, payout, playback receipt, player memory or permission to speak.'
          : roomChat ? 'Room chat reaction only, from the exact frozen dealer policy. No filenames or version names imply meaning, approval or permission to speak.' : 'Renderer-idle only. Not a native game event, playback receipt, player memory or permission to speak.',
        triggerSources: [],
        events: [...SOURCE_TYPES.filter(type => type !== sourceType).map(type => {
          const variantId = `renderer-idle-compat.${type}.standard`;
          return { id: `renderer-idle-compat.${type}`, label: 'Unused schema placeholder',
            description: 'No media candidates; this source type is not selectable by this endpoint.',
            sourceType: type, sourceRef: 'unused-schema-placeholder', sourceStatus: 'proposed', match: { type },
            baselineVariantId: variantId, variants: [{ id: variantId, label: 'No media / no-op', priority: 0, when: { all: [] }, assetId }] };
        }), idle],
        assets: [{ id: assetId, label: 'No playback', kind: 'animation', animation: 'idle', color: '#000000', durationMs: 1000 }] };
      built.revision = `renderer-idle.${hash(built)}`;
      return built;
    }
  }

  const publicProvider = status => typeof status === 'string'
    && (/^openclaw_http_[1-5]\d\d$/.test(status) || ['responded', 'openclaw_not_configured', 'invalid_gateway_url',
      'empty_response', 'response_too_large', 'invalid_json', 'invalid_completion', 'invalid_advice_json',
      'invalid_advice_shape', 'openclaw_timeout', 'openclaw_unreachable', 'openclaw_error'].includes(status))
    ? status : 'provider_error_baseline';

  // Process-local and bounded: one provider attempt per request/message while the
  // observation is fresh. Failures are retained, never retried. Restarts are not a
  // distributed exactly-once guarantee; the client also consumes each native ID.
  const jobs = new Map();
  let active = 0;
  // onModelAdvice: called once, right before the provider is asked (no matched phrase chose the clip). A room chat
  // answer stops waiting for its reaction there; the model's advice follows on its own (shared-room-chat.mjs).
  // adviceTimeoutMs: this call's own advice time instead of the configured one. Room chat (6 Nov 2026): the answer
  // has already gone, so its reaction may wait longer than turn and result advice (shared-room-chat-reactions.mjs).
  return async function advise(body, { signal, fetchImpl: requestFetch = fetchImpl, cacheScope, ledgerScope = cacheScope, videoRegistry: requestRegistry, committedEvent = false, committedChat = false, onModelAdvice = null, adviceTimeoutMs: callTimeout } = {}) {
    if (callTimeout !== undefined && (!Number.isSafeInteger(callTimeout) || callTimeout < 1 || callTimeout > 30000)) fail('idle_advice_invalid_timeout');
    if (cacheScope !== undefined && (typeof cacheScope !== 'string' || !/^[a-f0-9]{64}$/.test(cacheScope))) fail('idle_advice_invalid_owner_scope');
    if (ledgerScope !== undefined && (typeof ledgerScope !== 'string' || !/^[a-f0-9]{64}$/.test(ledgerScope))) fail('idle_advice_invalid_owner_scope');
    const checked = validateBody(body, now(), committedEvent, committedChat);
    const { body: inputBody, input, expiresAt } = checked;
    const persona=createDealerPersonaContext(inputBody.project.dealers.find(row=>row.id===inputBody.dealerId),
      [cacheScope??null,inputBody.project.revision,inputBody.dealerId,inputBody.sourceRef.channel,inputBody.sourceRef.revision]);
    if(persona)input.context.persona=persona;
    const profileReceipt=persona?dealerPersonaReceipt(persona):null;
    // Cost reservations and consumed IDs belong to the stable owner/channel.
    // Profiles, publication and event revisions only bind the request fingerprint
    // and provider receipt; changing them must not create another spending budget.
    const scoped = value => ledgerScope === undefined ? value : canonical([ledgerScope,value]);
    const jobKey = scoped(inputBody.requestId),channel = scoped(inputBody.sourceRef.channel);
    const fingerprint = hash([cacheScope??null,inputBody]), messageKey = canonical([channel, inputBody.sourceRef.messageId]);
    for (const [key, entry] of jobs) if (entry.settled && entry.until <= now()) jobs.delete(key);
    const prior = jobs.get(jobKey);
    if (prior) {
      if (prior.fingerprint !== fingerprint) fail('idle_advice_request_conflict', 409);
      const reused = structuredClone(await prior.promise);
      return signal?.aborted ? { ...reused, videoId: null, wouldChooseId: null, provider: 'idle_advice_cancelled_baseline' } : reused;
    }
    if ([...jobs.values()].some(entry => entry.messageKey === messageKey)) fail('idle_advice_message_already_considered', 409);
    if (jobs.size >= IDLE_ADVICE_LIMITS.capacity) fail('idle_advice_capacity', 429);
    const job = { fingerprint, messageKey, channel, started: now(), attempted: false,
      until: now() + IDLE_ADVICE_LIMITS.ledgerMs, settled: false, promise: null };
    jobs.set(jobKey, job);
    const result = (provider, contextReceipt = { contractVersion: null, observedChatMessages: null }, videoId = null, wouldChooseId = null) => ({
      requestId: inputBody.requestId, sourceRef: inputBody.sourceRef, videoId, wouldChooseId, provider, contextReceipt,
      expiresAt: new Date(expiresAt).toISOString(),
    });
    job.promise = Promise.resolve().then(async () => {
      if (signal?.aborted) return result('idle_advice_cancelled_baseline');
      let selection;
      try { selection = idleCatalog(inputBody.project, inputBody.dealerId, requestRegistry ?? videoRegistry ?? await registryLoader(),
        checked.reaction, input.event.type, committedChat); }
      catch { return result('idle_catalog_unavailable_baseline'); }
      if (signal?.aborted) return result('idle_advice_cancelled_baseline');
      if (selection.reason) return result(selection.reason);
      if (now() >= expiresAt) return result('idle_advice_expired_baseline');
      const channelJobs = [...jobs.values()].filter(entry => entry !== job && entry.attempted && entry.channel === job.channel
        && entry.started > now() - 60000);
      if (active >= IDLE_ADVICE_LIMITS.concurrency || channelJobs.length >= IDLE_ADVICE_LIMITS.channelPerMinute
        || channelJobs.some(entry => entry.started > now() - IDLE_ADVICE_LIMITS.channelIntervalMs)) return result('idle_advice_rate_limited_baseline');
      let configured, prepared;
      try {
        configured = settings ?? settingsProvider();
        prepared = prepareDecision(selection.catalog, input);
      } catch { return result('idle_configuration_unavailable_baseline'); }
      if (prepared.eligible.length === 1 && prepared.eligible[0].id === prepared.baseline.id) return result('only_standard_no_model');
      // A matched phrase condition is the player's own request (Jakob 2026-11-06: "nämner man håret ska hon ta sig
      // för håret"): the clip is chosen here instead of asking the model, which may decline. The highest binding
      // priority wins. Without a matched phrase the model chooses freely among every described clip, phrase or
      // not. The player's idle still owns timing and limits (after the current loop; a chat clip at most once per
      // CHAT_CLIP_INTERVAL_MS, the same clip at most once per 30 s), as for any accepted advice.
      if (committedChat && selection.phraseCatalog) {
        let phrased;
        try { phrased = prepareDecision(selection.phraseCatalog, input).eligible.filter(item => item.id !== selection.baselineId); }
        catch { return result('idle_configuration_unavailable_baseline'); }
        if (phrased.length) {
          const pick = phrased.reduce((best, item) => item.priority > best.priority ? item : best);
          const chosen = selection.videos.get(pick.id) ?? null;
          return result('phrase_match', undefined, input.mode === 'active' ? chosen : null, chosen);
        }
      }
      const deadline = Math.max(1, Math.min(30000, expiresAt - now()));
      const timeout = callTimeout ?? (Number.isFinite(configured.adviceTimeoutMs) ? configured.adviceTimeoutMs : 2500);
      const deadlineSignal = AbortSignal.timeout(deadline);
      const boundedFetch = (url, options = {}) => requestFetch(url, { ...options,
        signal: AbortSignal.any([deadlineSignal, ...(options.signal ? [options.signal] : []), ...(signal ? [signal] : [])]) });
      let reply;
      if (typeof onModelAdvice === 'function') try { onModelAdvice(); } catch {}
      active++; job.attempted = true;
      try {
        if (configured.remoteUrl) {
          reply = await remoteRequest('/api/studio/advice', { catalog: selection.catalog, input }, configured, boundedFetch,
            Math.min(deadline, Math.max(500, timeout + 1500)));
        } else reply = await askDirector(prepared, { ...configured, adviceTimeoutMs: Math.min(deadline, Math.max(1, timeout)) }, boundedFetch);
      } catch { return result(signal?.aborted ? 'idle_advice_cancelled_baseline'
        : configured.remoteUrl ? 'remote_unavailable_baseline' : 'provider_error_baseline'); }
      finally { active--; }
      if (signal?.aborted) return result('idle_advice_cancelled_baseline');
      if (now() >= expiresAt) return result('idle_advice_expired_baseline');
      const status = publicProvider(reply?.provider?.status);
      if (status !== 'responded') return result(status);
      if (persona && reply.provider.personaReceipt!==profileReceipt) return result('persona_context_not_supported_baseline');
      const count = prepared.context.observedChat?.messages.length ?? 0;
      if (reply.provider.contextContractVersion !== 2 || reply.provider.observedChatMessages !== count) {
        return result(configured.remoteUrl ? 'remote_context_not_supported_baseline' : 'context_not_supported_baseline');
      }
      const receipt = { contractVersion: 2, observedChatMessages: count, ...(persona?{personaReceipt:profileReceipt}:{}) };
      const finalized = finalizeDecision(prepared, reply.advice ?? null, input.mode);
      const chosen = selection.videos.get(finalized.advice?.variantId) ?? null;
      if (!['accepted', 'shadow_only', 'abstained'].includes(finalized.gate.reason)) return result('invalid_advice_baseline', receipt);
      return result(status, receipt, input.mode === 'active' ? chosen : null, chosen);
    }).catch(() => result('idle_advice_unavailable_baseline')).finally(() => { job.settled = true; });
    const completed = structuredClone(await job.promise);
    return signal?.aborted ? { ...completed, videoId: null, wouldChooseId: null, provider: 'idle_advice_cancelled_baseline' } : completed;
  };
}
