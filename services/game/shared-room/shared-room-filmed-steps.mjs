import { nativeRoomFilmedPlanning } from '../../../packages/presentation/contracts/native-room-filmed-planning.mjs';
import { planFilmedDealSequence, orderFilmedPresentationEvents } from '../../../packages/presentation/runtime/filmed-deal-sequence.mjs';
import { nativeRoomSpeechClips, nativeRoomSpeechDurations } from '../../../packages/presentation/server/native-room-speech-clips.mjs';
import { applyFilmedChoices } from '../../../packages/presentation/contracts/native-room-filmed-choices.mjs';

// K04 F5c: a committed plan's filmed step choices travel with the plan itself.
// POST /api/presentation/select took a median 3.3 s in staging (G lock and a frozen
// context per call), longer than the plan's first step after a decision. For a
// native v2 room the choice is a pure function of the room's frozen config material
// and the committed events: each deal/reveal event gets
//   filmedTake        { profileId, takeKey, id, sha256 }  (same names as the client)
//   filmedTransitions { before, after }                  ({ id, sha256 } | null)
// computed exactly as filmedDealSelection does. The events are first projected as
// the channel sends them (a face-down card is null), so no field can depend on the
// hole card: takes follow the track (flip/v, box, pose), never a card value.
// Anything else (old material, an incomplete plan) returns the plan unchanged, and
// the client keeps POST select. The video's address, file and framing come from the
// room's own frozen configuration, as before.
const visible = event => event?.type === 'deal' && event.faceDown ? { ...event, card: null } : event;
// The channel's own identity and hash rules (shared-room-channel.mjs). A value it would refuse
// is never attached: one bad record must not close every plan frame with 1011.
const channelId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
const channelRef = ref => ref === null || channelId(ref?.id) && typeof ref.sha256 === 'string' && /^[a-f0-9]{64}$/.test(ref.sha256);

export function withFilmedSteps(presentation, material) {
  if (!presentation || presentation.status !== 'ready' || presentation.kind !== 'plan' || !Array.isArray(presentation.events) || !material) return presentation;
  const choices=Object.hasOwn(presentation,'filmedChoices')?presentation.filmedChoices:[];
  if(Object.hasOwn(presentation,'filmedChoices')) {
    const {filmedChoices:_private,...publicPlan}=presentation;presentation=publicPlan;
  }
  let planning;
  try { planning = nativeRoomFilmedPlanning(material); } catch { return presentation; }
  if (!planning) return presentation;
  const events = presentation.events.map(visible);
  let plan;
  try {
    plan = planFilmedDealSequence({ profile: planning.profile, events: orderFilmedPresentationEvents(events),
      inventory: planning.inventory, dealerId: planning.dealerId, transitions: planning.transitions });
    plan = applyFilmedChoices({...planning,plan,events,choices});
  } catch { return presentation; }
  if (!plan?.complete) return presentation;
  const clip = id => {
    if (!id) return null;
    const row = material.media.find(item => item.id === id);
    return row ? { id: row.id, sha256: row.sha256 } : undefined;
  };
  const steps = new Map(plan.steps.map(step => [`${step.type}:${step.shoeDraw}`, step]));
  let complete = true;
  const enriched = presentation.events.map(event => {
    const step = ['deal', 'reveal'].includes(event?.type) ? steps.get(`${event.type}:${event.shoeDraw}`) : null;
    if (!step) return event;
    const before = clip(step.beforeVideoId), after = clip(step.afterVideoId), take = clip(step.videoId);
    const profileId=step.profileId??plan.profileId;
    if (before === undefined || after === undefined || !take || take.sha256 !== step.sha256
      || !channelId(profileId) || !channelId(step.takeKey) || ![take, before, after].every(channelRef)) { complete = false; return event; }
    return { ...event, filmedTake: { profileId, takeKey: step.takeKey, id: take.id, sha256: take.sha256 },
      filmedTransitions: { before, after } };
  });
  return complete ? { ...presentation, events: enriched } : presentation;
}

// Speech lag (preview 28 Oct 2026): a spoken line of a plan or a betting window carries
//   speechTake { id, sha256 }
// the room's standard clip for the line (native-room-speech-clips.mjs), the same clip POST select
// chooses in the 'off' mode. The client plays it without select only in that mode, and warms it in
// every mode. A line without such a clip, or a clip the channel would refuse, is left as it was.
export function withSpeechTakes(presentation, clips) {
  if (!presentation || presentation.status !== 'ready' || !['plan', 'window'].includes(presentation.kind) || !Array.isArray(presentation.events)
    || !clips || typeof clips !== 'object') return presentation;
  let changed = false;
  const events = [], moved = new Map();
  presentation.events.forEach((event, index) => {
    const clip = event?.type === 'speak' && typeof event.line === 'string' && Object.hasOwn(clips, event.line) ? clips[event.line] : null;
    const take = clip && channelRef(clip) ? clip : null;
    if (take) changed = true;
    // A silent gesture never holds the table: its plan has no time for it (nativeRoomSpeechDurations), so the
    // plan goes straight to its cards. A window's line stays, it plays beside open controls.
    if (take?.silentGesture === true && presentation.kind === 'plan') return;
    moved.set(index, events.length);
    events.push(take ? { ...event, speechTake: { id: take.id, sha256: take.sha256 } } : event);
  });
  if (!changed) return presentation;
  // The channel holds every line to its event's index.
  const lines = presentation.lines?.flatMap(line => moved.has(line.index) ? [{ ...line, index: moved.get(line.index) }] : []);
  return { ...presentation, events, ...(lines ? { lines } : {}) };
}

// The frozen config of a version never changes, and neither does a delivered plan version:
// the config is cached per config version, its speech clips per config version, and the
// enriched presentation per (room, ver, talk), so the planning runs once per presentation
// rather than per socket and update.
// readConfig(roomId, configVersion) returns the stored config. readPackage(operatorId, revision),
// optional, returns the immutable package that config is bound to (for its speech clips).
// The same package read gives the lines' measured lengths (nativeRoomSpeechDurations). The
// reader's speechDurations(roomId, configVersion) answers them from memory only, for the table
// coordinator's plan budget inside its transaction: no SQL and no read starts there. Every betting
// window speaks placebets, so its delivery has read the package before a round can start.
export function createFilmedStepReader({ readConfig, readPackage = null, maxEntries = 64 } = {}) {
  if (typeof readConfig !== 'function' || readPackage !== null && typeof readPackage !== 'function'
    || !Number.isSafeInteger(maxEntries) || maxEntries < 1) throw new TypeError('Explicit config reader required');
  const cache = new Map(), speech = new Map(), reading = new Map(), plans = new Map();
  const remember = (map, key, value) => { map.set(key, value); if (map.size > maxEntries) map.delete(map.keys().next().value); return value; };
  async function frozenConfig(roomId, configVersion) {
    const key = `${roomId}\0${configVersion}`;
    if (cache.has(key)) return cache.get(key);
    const config = await readConfig(roomId, configVersion);
    const value = config?.configVersion === configVersion && config.roomId === roomId && config.material ? config : null;
    if (value) remember(cache, key, value);
    return value;
  }
  async function speechClips(roomId, config) {
    if (!readPackage) return null;
    const key = `${roomId}\0${config.configVersion}`;
    if (speech.has(key)) return speech.get(key).clips;
    // Every socket reads the room's presentation: the sockets that meet a new config at once share one
    // package read. A failed read (undefined) is not cached, nor is the presentation it leaves without
    // clips: the next read asks again, and select remains meanwhile.
    if (!reading.has(key)) reading.set(key, (async () => {
      try {
        const pack = await readPackage(config.operatorId, config.packageRevision);
        return remember(speech, key, { clips: nativeRoomSpeechClips({ package: pack, config }),
          durations: nativeRoomSpeechDurations({ package: pack, config }) }).clips;
      } catch { return undefined; } finally { reading.delete(key); }
    })());
    return reading.get(key);
  }
  const speechDurations = (roomId, configVersion) => speech.get(`${roomId}\0${configVersion}`)?.durations ?? null;
  return Object.assign(async function enrich(roomId, presentation) {
    if (!presentation || !['plan', 'window'].includes(presentation.kind) || presentation.status !== 'ready' || typeof presentation.configVersion !== 'string') return presentation;
    const key = JSON.stringify([roomId, presentation.ver, presentation.talkId, presentation.configVersion]);
    const cached = plans.get(key);
    if (cached?.source === presentation) return cached.value;
    let config;
    // Missing choices are never fatal: the plan still goes out and select remains (not cached).
    try { config = await frozenConfig(roomId, presentation.configVersion); } catch { return presentation; }
    if (!config) return presentation;
    // The receiver row is immutable per ver; a different object with the same key is the same plan,
    // so reuse its result only when the events are byte-equal.
    if (cached && JSON.stringify(cached.source.events) === JSON.stringify(presentation.events)) return cached.value;
    const clips = presentation.events.some(event => event?.type === 'speak') ? await speechClips(roomId, config) : null;
    const value = withSpeechTakes(withFilmedSteps(presentation, config.material), clips);
    return clips === undefined ? value : remember(plans, key, { source: presentation, value }).value;
  }, { speechDurations });
}
