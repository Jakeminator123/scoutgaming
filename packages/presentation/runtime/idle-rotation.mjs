// Explicit, registered media only. Pose names describe joins, never filenames.
const fields = ['videoId', 'phase', 'from', 'to', 'weight', 'head', 'calm'];
const poses = new Set(['rest', 'clasped']);
// Every clip stays in the sequence. One that starts and ends at rest may also be
// proposed once by OpenClaw or a game rule (capability v32, idleRotationOffers).
const ROTATION_USES = new Set(['rotation', 'openclaw', 'rules']);
export function validateIdleRotation(rotation, policy) {
  const fail = () => { throw new Error('Ogiltig vilosekvens: kontrollera klipp, poser och återgång till vila.'); };
  if (!rotation || Object.keys(rotation).join(',') !== 'clips' || !Array.isArray(rotation.clips)
    || policy.base.length !== 1 || policy.variants.some(row => !ROTATION_USES.has(row.use))
    || rotation.clips.length !== policy.base.length + policy.variants.length) fail();
  const members = new Set([...policy.base, ...policy.variants].map(row => row.videoId)), seen = new Set();
  for (const row of rotation.clips) {
    if (!row || fields.some(key => !Object.hasOwn(row, key)) || Object.keys(row).some(key => !fields.includes(key))
      || !members.has(row.videoId) || seen.has(row.videoId) || !['any', 'bets', 'decide'].includes(row.phase)
      || !poses.has(row.from) || !poses.has(row.to) || !Number.isFinite(row.weight) || row.weight <= 0 || row.weight > 100
      || typeof row.head !== 'boolean' || typeof row.calm !== 'boolean') fail();
    if ((row.from === 'clasped' || row.to === 'clasped') && (row.phase !== 'bets' || !row.calm || row.head)) fail();
    if (row.head && (row.phase !== 'any' || row.calm)) fail();
    seen.add(row.videoId);
  }
  for (const row of policy.variants) if (row.use !== 'rotation') {
    const clip = rotation.clips.find(item => item.videoId === row.videoId);
    if (clip?.from !== 'rest' || clip.to !== 'rest') fail();
  }
  const primary = rotation.clips.find(row => row.videoId === policy.base[0].videoId);
  if (primary?.from !== 'rest' || primary.to !== 'rest' || primary.phase !== 'any' || !primary.calm || primary.head) fail();
  for (const pose of poses) if (pose !== 'rest' && rotation.clips.some(row => row.from === pose || row.to === pose)) {
    if (!rotation.clips.some(row => row.from === 'rest' && row.to === pose)
      || !rotation.clips.some(row => row.from === pose && row.to === 'rest')) fail();
  }
  return rotation;
}

// Kevin's head rule (idle-chain.js:40-55, dealers.js headMovesRarely): a head movement only after HEAD_GAP other clips.
export const HEAD_GAP = 4;
// Variation memory per table (Kevin app.js:115-122, Emil 2026-11-06): the clip just played weighs 0 (never twice in a
// row), the one before it a quarter and the one before that a half of its weight, so every clip goes round instead of the
// two heaviest taking turns. recent is newest first; a pool where memory leaves nothing falls back to "not the last one".
export const RECENT_WEIGHT = Object.freeze([0, 0.25, 0.5]);
/** The memory after a clip: its videoId first, at most RECENT_WEIGHT.length entries. */
export const rememberIdleClip = (recent, videoId) => [videoId, ...recent.filter(id => id !== videoId)].slice(0, RECENT_WEIGHT.length);

// Kevin's phase weighting and head spacing, with an explicit exit when the phase changes or speech needs the standard
// pose. Missing exits forbid entry. The weights are the policy's data (rotation.clips[].weight), never a dealer's name.
// last is the older form of recent ([last]).
export function chooseRotationClip(clips, { pose = 'rest', phase = 'bets', speechReady = false,
  last = null, recent = last === null ? [] : [last], sinceHead = Infinity, primaryId, random = Math.random } = {}) {
  if (speechReady && pose === 'rest') return clips.find(row => row.videoId === primaryId) ?? null;
  const exits = clips.filter(row => row.from === pose && row.to === 'rest');
  if (pose !== 'rest' && (speechReady || phase !== 'bets')) return weighted(exits, recent, random);
  let pool = clips.filter(row => row.from === pose && (row.phase === 'any' || row.phase === phase)
    && (phase !== 'decide' || row.calm) && (row.to === 'rest' || clips.some(exit => exit.from === row.to && exit.to === 'rest')));
  const quiet = pool.filter(row => !row.head || sinceHead >= HEAD_GAP);
  if (quiet.length) pool = quiet;
  if (pose === 'rest') {
    const share = phase === 'decide' ? 0.7 : 0.32;
    const plain = pool.filter(row => row.phase === 'any').reduce((sum, row) => sum + row.weight, 0);
    const special = pool.filter(row => row.phase === phase).reduce((sum, row) => sum + row.weight, 0);
    if (plain && special) pool = pool.map(row => row.phase === phase ? { ...row, weight: row.weight * plain * share / ((1 - share) * special) } : row);
  }
  return weighted(pool, recent, random);
}
function weighted(pool, recent, random) {
  const memory = row => { const at = recent.indexOf(row.videoId); return at < 0 ? 1 : RECENT_WEIGHT[at] ?? 1; };
  let choices = pool.map(row => ({ row, weight: row.weight * memory(row) })).filter(item => item.weight > 0);
  if (!choices.length) {
    const fresh = pool.filter(row => row.videoId !== recent[0]);
    choices = (fresh.length ? fresh : pool).map(row => ({ row, weight: row.weight }));
  }
  let value = random() * choices.reduce((sum, item) => sum + item.weight, 0);
  return (choices.find(item => (value -= item.weight) < 0) ?? choices.at(-1))?.row ?? null;
}

// A proposal from OpenClaw or a game rule: a fresh request id, valid for at most
// 30 s. A proposal after a turn or a result starts at most once per minute. One the
// player asked for in chat (chat: true) has its own, shorter spacing between chat
// clips and is not held back by the per-minute limit (Jakob 2026-11-06); a chat clip
// still counts towards that minute for the next turn or result proposal.
// Shape and limits only; the controller decides whether the clip may play from its
// current pose. A request id is remembered for the 30 s any offer carrying it can
// live; after that a replay has expired anyway, so the id is forgotten.
export const IDLE_OFFER_TTL_MS = 30000;
export const PROPOSED_CLIP_INTERVAL_MS = 60000;
export const CHAT_CLIP_INTERVAL_MS = 15000;
export const SAME_CLIP_INTERVAL_MS = 30000;
export function createIdleOffers() {
  let pending = null, starts = [], chatStarts = [];
  const seen = new Map(), clipStarts = new Map();
  const recent = at => (starts = starts.filter(start => at - start < PROPOSED_CLIP_INTERVAL_MS)).length;
  const recentChat = at => (chatStarts = chatStarts.filter(start => at - start < CHAT_CLIP_INTERVAL_MS)).length;
  const open = (offer, at) => (offer.chat ? recentChat(at) : recent(at)) < 1
    && !(at - (clipStarts.get(offer.videoId) ?? -Infinity) < SAME_CLIP_INTERVAL_MS);
  const forget = at => { for (const [id, readAt] of seen) if (at - readAt > IDLE_OFFER_TTL_MS) seen.delete(id); };
  return {
    read(value, use, at, chat = false) {
      forget(at);
      if (!['openclaw', 'rules'].includes(use) || (chat && use !== 'openclaw') || !value || typeof value !== 'object' || Object.keys(value).length !== 3
        || !['videoId', 'requestId', 'expiresAt'].every(key => Object.hasOwn(value, key)) || typeof value.videoId !== 'string'
        || typeof value.requestId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value.requestId)
        || !Number.isFinite(value.expiresAt) || value.expiresAt <= at || value.expiresAt > at + IDLE_OFFER_TTL_MS
        || seen.has(value.requestId) || seen.size >= 512) return null;
      seen.set(value.requestId, at);
      return { videoId: value.videoId, requestId: value.requestId, expiresAt: value.expiresAt, use, ...(chat === true ? { chat: true } : {}) };
    },
    hold(offer, at) { if (pending || !open(offer, at)) return false; pending = offer; return true; },
    // The waiting proposal that take(at) would return, left in place.
    peek(at) { return pending && pending.expiresAt > at && open(pending, at) ? pending : null; },
    take(at) { const offer = pending; pending = null; return offer && offer.expiresAt > at && open(offer, at) ? offer : null; },
    started(at, offer) { recent(at); recentChat(at); starts.push(at); if (offer.chat) chatStarts.push(at); clipStarts.set(offer.videoId, at); },
    clear() { pending = null; },
    reset() { pending = null; starts = []; chatStarts = []; clipStarts.clear(); },
  };
}
const proposed = clip => clip?.reason === 'openclaw' || clip?.reason === 'rules';

export function createRotationIdle({ policy, inventory, dealerId, random, scene, sceneValue, blocked, now, validate }) {
  let currentPolicy, allowed = [], clip = null, suspended = null, serial = 0, closed = false;
  let pose = 'rest', recent = [], sinceHead = Infinity, lastTime = -Infinity, faulted = false;
  // upcoming(): the next sequence clip, chosen once while the current one plays so the renderer can
  // prepare its file before the seam (K app.js:152-163). Any change of scene or pose drops it.
  let planned = null;
  const failed = new Set(), offers = createIdleOffers();
  const time = () => { const at = now(); if (!Number.isFinite(at) || at < 0 || at < lastTime) throw Error('Live idle clock must be monotonic'); lastTime = at; return at; };
  function configure(nextPolicy, nextInventory) {
    currentPolicy = structuredClone(validate(nextPolicy));
    const family = nextInventory?.families?.find(row => row.id === currentPolicy.familyId && row.dealerId === dealerId && row.playbackType === 'idle-pool');
    allowed = !family ? [] : currentPolicy.rotation.clips.filter(row => (nextInventory?.videos ?? []).some(video => video.id === row.videoId
      && video.available === true && video.familyId === family?.id
      && (row.videoId === currentPolicy.base[0].videoId ? video.role === 'standard' && family.standardIds.includes(video.id)
        : video.role === 'variant' && family.variantIds.includes(video.id))));
    clip = suspended = null; pose = 'rest'; recent = []; sinceHead = Infinity; failed.clear(); faulted = false; offers.clear(); planned = null;
  }
  // The sequence's pick from a pose; one random draw, as choose() makes it. memory: the table's recent clips, newest first.
  function pick(from, { primary = false, memory = recent, heads = sinceHead } = {}) {
    const pool = allowed.filter(row => !failed.has(row.videoId));
    return chooseRotationClip(pool, { pose: from, phase: scene.phase, speechReady: primary || scene.speechReady,
      recent: memory, sinceHead: heads, primaryId: currentPolicy.base[0].videoId, random });
  }
  function adopt(next) {
    clip = next ? { ...next, playId: ++serial, started: false, presented: false, offset: 0, standardBase: next.videoId === currentPolicy.base[0].videoId } : null;
  }
  function choose(primary = false) {
    if (closed || blocked(scene) || faulted) { clip = null; return; }
    adopt(pick(pose, { primary }));
  }
  // The playing clip has ended (completed) or been taken over (takeOver): its end pose, the variation memory and the
  // head spacing go on from it.
  function finishClip() {
    pose = clip.to; recent = rememberIdleClip(recent, clip.videoId); sinceHead = clip.head ? 0 : sinceHead + 1; clip = null;
  }
  // A proposed clip starts and ends at rest, carries the proposer's use and fits
  // the game phase the way the sequence itself would (calm while the player decides).
  // It keeps the sequence's own spacing too: never the clip just played, and a
  // head movement only after HEAD_GAP clips since the previous one.
  function offerable(videoId, use, previous = recent[0] ?? null, heads = sinceHead) {
    const row = allowed.find(item => item.videoId === videoId);
    return currentPolicy.variants.some(item => item.videoId === videoId && item.use === use) && row && !failed.has(videoId)
      && row.from === 'rest' && row.to === 'rest' && (row.phase === 'any' || row.phase === scene.phase)
      && (scene.phase !== 'decide' || row.calm) && (!row.head || heads >= HEAD_GAP) && row.videoId !== previous ? row : null;
  }
  // Played once at the next boundary at rest; the sequence then continues from it.
  function playOffer(at) {
    if (pose !== 'rest' || closed || faulted || blocked(scene) || scene.speechReady) return false;
    const offer = offers.take(at), row = offer && offerable(offer.videoId, offer.use);
    if (!row) return false;
    clip = { ...row, playId: ++serial, started: false, presented: false, offset: 0, standardBase: false,
      reason: offer.use, chat: offer.chat, requestId: offer.requestId, expiresAt: offer.expiresAt, counted: false };
    return true;
  }
  // The first real start of a proposed clip counts against the proposal limits.
  // A proposal that expired before it started gives way to the sequence.
  function begin(at) {
    if (!proposed(clip) || clip.counted) return true;
    if (clip.expiresAt <= at) { clip = null; choose(); return false; }
    clip.counted = true; offers.started(at, clip); return true;
  }
  function snapshot() {
    return { clip: clip ? { playId: clip.playId, kind: clip.standardBase ? 'base' : 'variant', videoId: clip.videoId,
      reason: clip.reason ?? 'pose-rotation', repeat: false, standardBase: clip.standardBase, startOffset: clip.offset, to: clip.to,
      ...(clip.requestId ? { requestId: clip.requestId } : {}) } : null,
      idleReady: Boolean(clip?.standardBase && clip.presented && !blocked(scene) && !closed),
      state: closed ? 'closed' : blocked(scene) ? 'blocked' : clip ? 'idle' : 'unavailable' };
  }
  const own = id => clip?.playId === id && !blocked(scene) && !closed;
  // A chat proposal may take over the playing primary clip before its end (chatTakeover in live-idle.mjs): it has started
  // at rest, nothing blocks the scene, no line is ready, and the waiting proposal is the player's chat clip that would
  // follow it at this boundary (the same spacing as upcoming()). Any other clip, or a turn or result proposal, waits.
  function takeable(id, at) {
    if (!own(id) || !clip.started || !clip.standardBase || clip.to !== 'rest' || pose !== 'rest' || faulted || scene.speechReady) return null;
    const offer = offers.peek(at);
    return offer?.chat === true && offerable(offer.videoId, offer.use, clip.videoId, clip.head ? 0 : sinceHead + 1) ? offer : null;
  }
  configure(policy, inventory); time(); choose(true);
  return Object.freeze({ mode: 'rotation', snapshot,
    updateScene(patch) {
      time(); if (closed) return snapshot();
      const previous = scene; scene = sceneValue({ ...scene, ...patch });
      // Any change of the scene makes a waiting proposal, and the next clip chosen ahead, stale.
      if (Object.keys(scene).some(key => scene[key] !== previous[key])) { offers.clear(); planned = null; }
      if (scene.identity !== previous.identity) { clip = suspended = null; pose = 'rest'; recent = []; sinceHead = Infinity; failed.clear(); faulted = false; offers.reset(); }
      else if (scene.revision !== previous.revision) {
        if (proposed(clip) && !clip.started) clip = null;
        if (proposed(suspended) && !suspended.presented) suspended = null;
      }
      if (blocked(scene)) { if (clip) suspended = clip; clip = null; }
      else if (!clip && suspended && !faulted) { clip = { ...suspended, playId: ++serial, started: false, presented: false }; suspended = null; }
      else if (!clip) choose(true);
      return snapshot();
    },
    // A different, verified film took the screen. Its existing pose contract owns
    // the return; an interrupted idle must not resume over that film's final pose.
    interruptPose() { time(); clip = suspended = null; faulted = true; offers.clear(); planned = null; return snapshot(); },
    resetPose() { time(); clip = suspended = null; pose = 'rest'; recent = []; sinceHead = Infinity; faulted = false; offers.clear(); planned = null; choose(true); return snapshot(); },
    updatePolicy(next, nextInventory) { time(); if (!closed) { configure(next, nextInventory); choose(true); } return snapshot(); },
    // A mode change drops a waiting proposal and one not yet started; a playing one finishes.
    clearOffers() {
      time(); offers.clear();
      if (proposed(clip) && !clip.started) { clip = null; choose(true); }
      if (proposed(suspended) && !suspended.presented) suspended = null;
      return snapshot();
    },
    offerVariant(value, { use = 'openclaw', chat = false } = {}) {
      const at = time(), offer = closed ? null : offers.read(value, use, at, chat);
      if (!offer || blocked(scene) || scene.speechReady || faulted || !offerable(offer.videoId, use)
        || [clip, suspended].some(row => proposed(row) && !row.counted)) return false;
      return offers.hold(offer, at);
    },
    started(id) { const at = time(); if (own(id) && begin(at)) clip.started = true; return snapshot(); },
    presented(id) { const at = time(); if (own(id) && begin(at)) { clip.started = true; clip.presented = true; } return snapshot(); },
    progress(id, seconds) { if (own(id) && Number.isFinite(seconds) && seconds >= 0) clip.offset = seconds; },
    // The renderer let the clip a deal or a line blocked play on to its last frame (idleLanding in live-idle.mjs): the sequence
    // goes on from its end pose instead of resuming it from where the block found it.
    landed(id) {
      time(); if (closed || suspended?.playId !== id) return snapshot();
      pose = suspended.to; recent = rememberIdleClip(recent, suspended.videoId); sinceHead = suspended.head ? 0 : sinceHead + 1;
      suspended = null; planned = null; return snapshot();
    },
    // The clip completed(id) will start after the playing one ({ videoId } or null): a waiting proposal that
    // would still start there, else the sequence's next clip, chosen once and kept for completed().
    upcoming() {
      const at = time();
      if (!clip || !clip.started || closed || faulted || blocked(scene)) return null;
      const heads = clip.head ? 0 : sinceHead + 1;
      if (clip.to === 'rest' && !scene.speechReady) {
        const offer = offers.peek(at), row = offer && offerable(offer.videoId, offer.use, clip.videoId, heads);
        if (row) return { videoId: row.videoId };
      }
      if (planned?.after !== clip.playId) planned = { after: clip.playId, row: pick(clip.to, { memory: rememberIdleClip(recent, clip.videoId), heads }) };
      return planned.row ? { videoId: planned.row.videoId } : null;
    },
    completed(id) {
      const at = time(); if (!own(id) || !clip.started) return snapshot();
      const plan = planned?.after === id ? planned.row : undefined; planned = null;
      finishClip();
      if (!playOffer(at)) { if (plan !== undefined && !faulted && (plan === null || !failed.has(plan.videoId))) adopt(plan); else choose(); }
      return snapshot();
    },
    // The chat clip that may take over the playing primary clip now ({ videoId }), else null.
    takeoverOffer(id) { const at = time(), offer = takeable(id, at); return offer ? { videoId: offer.videoId } : null; },
    // The renderer ends the primary clip early for the waiting chat clip: it counts as completed (pose, variation memory,
    // head spacing) and the chat clip plays as at a boundary; its first real start counts against the spacing (begin()).
    // Only that proposal takes the primary clip's place early: when it no longer plays (expired, closed, another phase),
    // nothing changes and the primary clip plays on to its boundary.
    takeOver(id) {
      const at = time(); if (!takeable(id, at)) return snapshot();
      const playing = clip, before = { pose, recent, sinceHead };
      finishClip();
      if (playOffer(at)) { planned = null; return snapshot(); }
      clip = playing; ({ pose, recent, sinceHead } = before);
      return snapshot();
    },
    failed(id) {
      time(); if (!own(id)) return snapshot();
      planned = null; failed.add(clip.videoId);
      // A partly presented transition has no certified resting pose. Hold it and
      // expose failure rather than jumping to another take with incompatible hands.
      faulted = clip.presented || pose !== 'rest'; clip = null; suspended = null; choose(true); return snapshot();
    },
    // A clip the server could not hand over just now (a shared room's stale answer): not marked failed. At rest the
    // sequence goes on from the primary clip; away from rest (or once shown) the clip stays, as the only way back.
    skipped(id) {
      time(); if (!own(id) || clip.presented || pose !== 'rest') return snapshot();
      planned = null; clip = null; suspended = null; choose(true); return snapshot();
    },
    close() { closed = true; clip = suspended = null; offers.clear(); planned = null; return snapshot(); },
  });
}
