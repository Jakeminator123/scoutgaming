// Recorded speech takes and the voice that made them: the rules shared by the local speech runner
// (services/studio-worker/tools/tal-upload.mjs and tal-jobb.mjs), the cloud job (services/studio-worker/kinds/repliker.mjs),
// Admin's intake (apps/admin/lib/dealers/repliker-intake.mjs) and the card Tal (apps/admin/components/admin/dealer-tal-view.mjs).
// Pure functions, no I/O.
//
//   takeNotes / notesVoice   the record's note carries the take's text and voice, and is read back as the voice
//   nextTakeId               a new take for a line and language that already has take-1 gets the next number
//   foldTakeStandards        which approved takes become the speech slot's standard (recordedTakeTakesSpeechSlot)
//   mixedVoiceStandards      a language's standards never mix voices: new bindings are held until all have the voice
//   standardsWithOtherVoice  the standards of a language that are recorded takes with another or an unknown voice
//   dealerRecordedVoice      the only voice a cloud job may use: the dealer's own saved speech profile
import { normalizeDealerSpeechProfile } from './dealer-speech-profile.mjs';
import { RECORDED_LINE_LANGUAGES } from './recorded-line-texts.mjs';
import { SPEECH_SLOT_IDS, bindSpeechSlotStandard, recordedTakeTakesSpeechSlot, speechSlotEventId, speechSlotStandard } from './speech-slot-bindings.mjs';

const CONTRACTS = Object.freeze({ SPEECH_SLOT_IDS, bindSpeechSlotStandard, recordedTakeTakesSpeechSlot, speechSlotEventId, speechSlotStandard });

/** Postens anteckning: talets text och, när den är känd, rösten (leverantör, röst-id och modell) som ursprungsuppgift. */
export function takeNotes(exactText, voice = null) {
  const rost = voice?.voiceId ? ` · röst ${voice.provider ?? 'elevenlabs'} ${voice.voiceId}${voice.modelId ? ` ${voice.modelId}` : ''}` : '';
  return `Bakat tal (ElevenLabs + MuseTalk, moving-gpu-worker)${rost}: "${exactText}"`.slice(0, 400);
}

/** Rösten i en anteckning som takeNotes skrev ({provider, voiceId, modelId?}); en äldre anteckning utan röst ger null. */
export function notesVoice(notes) {
  const m = /^Bakat tal \(ElevenLabs \+ MuseTalk, moving-gpu-worker\) · röst ([a-z0-9-]+) ([A-Za-z0-9_-]+)(?: ([A-Za-z0-9_.-]+))?: "/.exec(typeof notes === 'string' ? notes : '');
  return m ? { provider: m[1], voiceId: m[2], ...(m[3] ? { modelId: m[3] } : {}) } : null;
}

/** Nästa lediga takeId för repliken och språket när det deklarerade redan används: take-1 → take-<högsta + 1>. */
export function nextTakeId(takeId, used) {
  if (!used.includes(takeId)) return takeId;
  const n = Math.max(0, ...used.map(id => Number(/(\d+)$/.exec(id)?.[1] ?? 0))) + 1;
  return `${takeId.replace(/[-_]?\d+$/, '') || 'take'}-${n}`;
}

/**
 * Viker in tagningarna i ordning i projektet (regeln prövas på projektet med de tidigare kopplingarna). slotOf(videoId)
 * ger tagningens {eventId, situation}; held är tagningar som hålls tillbaka. Svarar {next, outcome: Map videoId →
 * 'satt' | 'redan' | 'behölls' | 'hålls'}.
 */
export function foldTakeStandards({ contracts: C = CONTRACTS, project, videos, dealerId, videoIds, slotOf, held = new Set() }) {
  let next = project;
  const outcome = new Map();
  for (const videoId of videoIds) {
    const { eventId, situation } = slotOf(videoId);
    if (C.speechSlotStandard(next, dealerId, eventId, situation)?.videoGenerationId === videoId) outcome.set(videoId, 'redan');
    else if (!C.recordedTakeTakesSpeechSlot(next, videos, { dealerId, videoId })) outcome.set(videoId, 'behölls');
    else if (held.has(videoId)) outcome.set(videoId, 'hålls');
    else { next = C.bindSpeechSlotStandard(next, { dealerId, eventId, situation, videoId }); outcome.set(videoId, 'satt'); }
  }
  return { next, outcome };
}

/** Samma röst och modell; okänt räknas inte som avvikande. */
export const sameVoice = (a, b) => !a || !b || (a.voiceId === b.voiceId && (!a.modelId || !b.modelId || a.modelId === b.modelId));
/** Bevisat samma röst: en okänd röst räknas som en annan (standarderna, och kortet Tal i Admin, dealer-tal-view.mjs). */
export const knownSameVoice = (a, b) => Boolean(a?.voiceId && b?.voiceId) && sameVoice(a, b);

/**
 * Standarderna på ett språk som är en inspelad tagning med en annan eller okänd röst än rost: [{replik, rost}]. En tagnings
 * röst står i postens anteckning (takeNotes) eller, för en äldre post, i bakjournalen (journalRoster: sha256 → röst). Tysta
 * gester, underkända och borttagna klipp räknas inte.
 */
export function standardsWithOtherVoice({ contracts: C = CONTRACTS, dealerId, project, videos, language, rost, journalRoster = new Map() }) {
  const byId = new Map(videos.map(video => [video.id, video])), andra = [];
  for (const situation of C.SPEECH_SLOT_IDS) {
    let standard = null;
    try { standard = C.speechSlotStandard(project, dealerId, C.speechSlotEventId(situation), situation); } catch { standard = null; }
    const video = standard ? byId.get(standard.videoGenerationId) : null, speech = video?.classification?.recordedSpeech;
    if (!speech || video.deletion || video.archived === true || video.classification.archived === true || video.classification.silentGesture === true
      || speech.language !== language || speech.review?.status === 'rejected') continue;
    const voice = notesVoice(video.classification.notes) ?? journalRoster.get(video.sha256) ?? null;
    if (!knownSameVoice(voice, rost)) andra.push({ replik: situation, rost: voice?.voiceId ?? null });
  }
  return andra;
}

/**
 * Talfackens standarder på ett språk blandar aldrig röster (granskningen av #1267): körningens nya kopplingar på ett språk
 * hålls om någon standard på språket efter kopplingarna fortfarande är en tagning med en annan eller okänd röst, till
 * exempel en replik som körningen inte hann göra om. När alla repliker har den nya rösten kopplas de tillsammans.
 * Svarar {held: [videoId], saknas: {språk: [{replik, rost}]}}.
 */
export function mixedVoiceStandards({ contracts = CONTRACTS, dealerId, next, videos, outcome, rost, journalRoster = new Map() }) {
  const byId = new Map(videos.map(video => [video.id, video]));
  const nya = new Map();
  for (const [videoId, result] of outcome) {
    const language = byId.get(videoId)?.classification?.recordedSpeech?.language;
    if (result === 'satt' && language) nya.set(language, [...(nya.get(language) ?? []), videoId]);
  }
  const held = [], saknas = {};
  for (const [language, ids] of nya) {
    const andra = standardsWithOtherVoice({ contracts, dealerId, project: next, videos, language, rost, journalRoster });
    if (andra.length) { held.push(...ids); saknas[language] = andra; }
  }
  return { held, saknas };
}

/** Varför en dealers röst inte kan göra inspelade repliker, som en mening Admin kan visa (inga tekniska ord). */
export const RECORDED_VOICE_PROBLEMS = Object.freeze({
  dealer: 'Dealern finns inte i Admin.',
  rost_saknas: 'Dealern har ingen röst. Välj en röst för dealern först.',
  rost_ogiltig: 'Dealerns röst går inte att läsa. Spara dealerns röst igen.',
  rost_leverantor: 'Dealerns röst kan inte användas för inspelade repliker. Välj en annan röst för dealern.',
  sprak: 'Replikerna finns bara på svenska och engelska. Byt språk på dealerns röst.',
});
// The forms the take's note can carry and read back (notesVoice); anything else could never be proven the same voice.
const VOICE_ID = /^[A-Za-z0-9]{8,64}$/, MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

/**
 * Rösten för molnets replikjobb: bara dealerns sparade talprofil (dealers[].speechProfile.voice), aldrig ett förval eller
 * en röst utifrån. Svarar {ok: true, voice: {provider, voiceId, modelId, language?, settings?}, language} där language är
 * profilens språk, annars sv; eller {ok: false, problem, text} (RECORDED_VOICE_PROBLEMS).
 */
export function dealerRecordedVoice(dealer) {
  const refuse = problem => Object.freeze({ ok: false, problem, text: RECORDED_VOICE_PROBLEMS[problem] });
  if (!dealer) return refuse('dealer');
  let voice = null;
  if (dealer.speechProfile) {
    try { voice = normalizeDealerSpeechProfile(dealer.speechProfile).voice; } catch { return refuse('rost_ogiltig'); }
  }
  if (!voice) return refuse('rost_saknas');
  if (voice.provider !== 'elevenlabs') return refuse('rost_leverantor');
  if (!VOICE_ID.test(voice.voiceId) || !MODEL_ID.test(voice.modelId)) return refuse('rost_ogiltig');
  const language = voice.language ?? 'sv';
  if (!RECORDED_LINE_LANGUAGES.includes(language)) return refuse('sprak');
  return Object.freeze({ ok: true, voice, language });
}
