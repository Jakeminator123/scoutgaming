import { validateRoomGameMaterial } from './room-game-config.mjs';
import { nativeRoomFilmedPlanning, isNativeRoomMaterial } from './native-room-filmed-planning.mjs';
import { planFilmedDealSequence, orderFilmedPresentationEvents } from '../runtime/filmed-deal-sequence.mjs';
import { planFilmedTimeline } from '../runtime/filmed-deal-timeline.mjs';
export { isNativeRoomMaterial } from './native-room-filmed-planning.mjs';

export const NATIVE_ROOM_MATERIAL_PREFIX = 'native-film-v1-';
export const NATIVE_ROOM_PRESENTATION_CONTRACT = 'blackjack-presentation/1';
export const NATIVE_ROOM_SPEECH_SLOTS = Object.freeze(['blackjack','dealerblackjack','dealerbust','double','goodluck','insurance','lose','placebets','push','win']);
const outcomes = new Set(['blackjack','dealerblackjack','dealerbust','lose','push','win']);
const fail = () => { throw Object.assign(Error('native_room_sequence_unsupported'), {code:'native_room_sequence_unsupported',statusCode:422}); };

// Network allowance per clip a speech plan plays (each spoken line, filmed take and
// shoe transition): a line plays whole from its first frame, so its select, file
// and start latency are not absorbed by the table clock as a late take's are.
export const NATIVE_ROOM_CLIP_MARGIN_MS = 400;
// 0 is a line that holds no plan: its standard is a silent gesture (nativeRoomSpeechDurations).
const measuredLine = value => Number.isSafeInteger(value) && value >= 0 && value <= 60000;
function spokenLengths(steps, speechMs) {
  if (!speechMs || typeof speechMs !== 'object') return null;
  const lengths = steps.filter(event => event.type === 'speak')
    .map(event => typeof event.line === 'string' && Object.hasOwn(speechMs, event.line) ? speechMs[event.line] : null);
  return lengths.every(measuredLine) ? lengths : null;
}

// After the sequence guard, a speech-free v2 plan can use the same exact chain
// as the browser. Keep every frame, selected shoe transition, opening lead and
// gap at natural speed.
// A v2 plan with speech is timed by what it plays when every spoken line has a
// measured length (speechMs: {line: ms}, nativeRoomSpeechDurations read from the
// config's own frozen package): that exact chain, each line once and
// clipMarginMs per clip. Production 5 Nov 2026 (Vera, Orbit): the frozen reserve
// leadMs + draws*cardMs counts two longest lines and placebets per plan and both
// shoe clips per card, so a deal plan held 34.6 s for about 13 s of film. The
// reserve stays the fallback for speech without measured lengths and older material.
export function nativeRoomSequenceDurationMs(material, steps, filmedChoices, { speechMs = null, clipMarginMs = NATIVE_ROOM_CLIP_MARGIN_MS } = {}) {
  if (!isNativeRoomMaterial(material)) return null;
  if (!Number.isSafeInteger(clipMarginMs) || clipMarginMs < 0 || clipMarginMs > 5000) throw new TypeError('Invalid clip margin');
  const speech=steps.some(event=>event.type==='speak'),spoken=speech?spokenLengths(steps,speechMs):null;
  if(speech&&!spoken&&!filmedChoices?.length)return null;
  const planning = nativeRoomFilmedPlanning(material);
  if (!planning) return null;
  const timeline = planFilmedTimeline({ ...planning, events: steps, filmedChoices });
  if (!timeline.complete) fail();
  const heard=spoken?.filter(ms=>ms>0)??[];
  if(heard.length) {
    const clips=heard.length+timeline.steps.reduce((sum,step)=>sum+1+(step.beforeMs>0?1:0)+(step.afterMs>0?1:0),0);
    // A plan without film (a line only) has no opening lead to keep.
    return Math.ceil((timeline.steps.length?timeline.realEndMs:0)+heard.reduce((sum,ms)=>sum+ms,0)+clips*clipMarginMs);
  }
  if(speech&&!spoken) {
    const baseline=planFilmedTimeline({...planning,events:steps,filmedChoices:[]});
    if(!baseline.complete)fail();
    // Preserve the frozen worst-case speech allowance; a longer selected take
    // adds its exact delta. A shorter style never shrinks that speech budget.
    return material.leadMs+steps.filter(event=>event.type==='deal').length*material.cardMs
      +Math.ceil(Math.max(0,timeline.realEndMs-baseline.realEndMs));
  }
  // Only silent gestures (Jakob 6 Nov 2026: two 5 s gestures were half a hand's wait): the plan is not held by
  // them (nativeRoomSilentLines), so it is the speech-free chain on the table clock. A turn-only Stand has no media
  // to await: the committed snapshot already names the next active hand and the full action window starts at once.
  return timeline.steps.length ? Math.ceil(timeline.realEndMs) : 0;
}

/** The lines this plan skips: each answers 0, and every spoken line has a length. Otherwise the plan keeps its
 * gestures, and the reserve that has time for them. The coordinator stores this with the plan's budget. */
export function nativeRoomSilentLines(steps, speechMs) {
  const spoken = spokenLengths(steps, speechMs);
  return spoken ? steps.filter(event => event.type === 'speak').filter((_, index) => spoken[index] === 0).map(event => event.line) : [];
}

// Invoke on the actual complete public instruction list before committing a
// native plan. Existing non-native configurations retain their own contract.
// This guard never chooses cards, changes deadlines or performs any I/O.
export function assertNativeRoomSequenceBudget({material,steps,draws,presentationContract,kind='plan'} = {}) {
  if (!isNativeRoomMaterial(material)) return false;
  try { validateRoomGameMaterial(material,{dealerId:material.dealerId,language:material.language}); } catch { fail(); }
  if (!/^native-film-v[12]-[a-f0-9]{64}$/.test(material.revision) || presentationContract !== NATIVE_ROOM_PRESENTATION_CONTRACT || !Array.isArray(steps) || steps.length > 128
    || !Number.isSafeInteger(draws) || draws < 0) fail();
  if (kind === 'window') {
    if (draws !== 0 || steps.length !== 2 || steps.some(event => !event || typeof event !== 'object' || Array.isArray(event)) || steps[0]?.type !== 'speak'
      || steps[0]?.line !== 'placebets' || steps[1]?.type !== 'idle') fail();
    return true;
  }
  if (kind !== 'plan') fail();
  const dealt = new Set(), spoken = [], counts = {deal:0,reveal:0,settle:0,turn:0};
  for (const event of steps) {
    if (!event || typeof event !== 'object' || Array.isArray(event)) fail();
    if (event.type === 'speak') {
      if (!NATIVE_ROOM_SPEECH_SLOTS.includes(event.line) || event.line === 'placebets' || spoken.includes(event.line)) fail();
      spoken.push(event.line);
      if (spoken.length > 2) fail();
    } else if (event.type === 'deal') {
      if (!Number.isSafeInteger(event.shoeDraw) || event.shoeDraw < 1 || dealt.has(event.shoeDraw)
        || !['box','dealer'].includes(event.to) || typeof event.faceDown !== 'boolean'
        || event.to === 'box' && (!Number.isInteger(event.box) || event.box < 0 || event.box > 6 || event.faceDown)) fail();
      dealt.add(event.shoeDraw); counts.deal++;
    } else if (event.type === 'reveal') {
      if (event.to !== 'dealer' || !Number.isSafeInteger(event.shoeDraw) || event.shoeDraw < 1 || ++counts.reveal > 1) fail();
    } else if (event.type === 'settle' || event.type === 'turn') {
      if (++counts[event.type] > 1) fail();
    } else fail();
  }
  if (counts.deal !== draws || counts.settle && counts.turn) fail();
  if (spoken.length === 2 && !(spoken[0] === 'goodluck' && (spoken[1] === 'insurance' || outcomes.has(spoken[1]))
    || spoken[0] === 'double' && outcomes.has(spoken[1]))) fail();
  try {
    const planning=nativeRoomFilmedPlanning(material);
    if(planning&&!planFilmedDealSequence({...planning,events:orderFilmedPresentationEvents(steps)}).complete)fail();
  } catch { fail(); }
  return true;
}
