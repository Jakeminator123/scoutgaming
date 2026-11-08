import { bindClip, clipSlots, clipsForSlot, currentClipId, filmedBankTakeShas } from '../../client/admin/lib/connected-studio.mjs';
import { intakeRowIssue, planIntakeFiles } from '../../client/admin/lib/dealers/clip-intake.mjs';
import { importClassification, importContentType, labUrl } from '../../client/admin/lib/dealers/dealer-import.mjs';
import { dealerBase, fitMeasurable, measureClipFit } from '../../client/admin/lib/clip-fit.mjs';
import { speechSlotVideoFits } from '../../../../packages/presentation/contracts/speech-slot-bindings.mjs';
import { studioRecordedSpeech, studioRecordedSpeechReviewRequest, studioRecordedSpeechStatus } from '../../../../packages/presentation/contracts/studio-speech.mjs';
import { registeredIdlePolicy } from '../../../../packages/presentation/runtime/registered-idle-policy.mjs';
import { readIdleVideoDuration } from '../../lib/idle-video-duration.mjs';
import { uploadNativeVideo } from '../../lib/upload-native-video.mjs';
import { takeNumber, withTakeNames } from './take-names.mjs';

// Ett fack i dealerns klipp, öppnat till höger på sidan Klipp: tagningarna med högsta nummer först, vilken som är
// standard, talets bedömning och uppladdningen. Inga egna serveranrop: projektets sparning (bindClip och
// PUT /admin-app/api/project), /admin-app/api/videos/speech-review, och importens uppladdning (GET
// /admin-app/api/dealers/import-proposal, uploadNativeVideo, GET /admin-app/api/videos), samma som gamla klippkartan använde.

/** Facket med id, eller null. */
export function findSlot(project, inventory, dealerId, slotId) {
  if (!slotId) return null;
  try { return clipSlots(project, inventory, dealerId, 'blackjack').find(slot => slot.id === slotId) ?? null; } catch { return null; }
}

/**
 * Upptagenhet som räknas: varje `hold()` håller sidan upptagen och svarar med en frigörare som räknar ned en gång, hur
 * många gånger den än anropas. En sparning som blir klar först släpper alltså inte en uppladdning som pågår (`set` är
 * en React-setter för ett tal).
 */
export function busyHold(set) {
  return () => { let held = true; set(count => count + 1); return () => { if (held) { held = false; set(count => count - 1); } }; };
}

/**
 * Vad som är låst i facket. `working` är facket egen åtgärd, `ruleSaving` körregelns sparning, `deleting` borttagningen
 * och `pageBusy` sidans räknade upptagenhet: en sparning som fortsätter efter att facket bytts låser också det nya
 * facket. Borttagningen låser inte sin egen dialog; tagningsbytet låses inte av en publicering, bara av sparningar.
 */
export function slotLocks({ locked, working, ruleSaving, deleting, pageBusy, slot }) {
  const own = Boolean(working) || Boolean(ruleSaving) || Boolean(deleting), elsewhere = Boolean(pageBusy) && !own;
  return { disabled: Boolean(locked) || own || elsewhere || !slot, deleteDisabled: Boolean(locked) || Boolean(working) || Boolean(ruleSaving) || elsewhere || !slot,
    switchDisabled: own || elsewhere };
}

/** Facket standard: det klipp spelet använder, eller tom sträng. */
export function slotStandard(project, inventory, dealerId, slot) {
  try { return currentClipId(project, dealerId, slot, undefined, inventory) || ''; } catch { return ''; }
}

const collator = new Intl.Collator('sv', { numeric: true });
// Talkedjans tagningar godkänns automatiskt (recorded-speech.mjs) och står som Klar; en människas godkännande likaså.
const REVIEW = Object.freeze({ approved: ['Klar', 'ok'], rejected: ['Underkänt', 'danger'], pending: ['Väntar på granskning', 'warn'] });

/**
 * Facket tagningar, högsta tagningsnummer först (svenska före engelska vid samma nummer). Tal har sin inspelning
 * och sin bedömning med.
 * @returns {{ id: string, label: string, take: number | null, language: string, url: string, image: boolean, audio: boolean, available: boolean,
 *   standard: boolean, speech: import('../../../../packages/presentation/contracts/studio-speech.mjs').StudioRecordedSpeech | null,
 *   review: { label: string, tone: string } | null }[]}
 */
export function slotTakes(project, inventory, dealerId, slot) {
  if (!slot) return [];
  const standard = slotStandard(project, inventory, dealerId, slot);
  let clips = [];
  try { clips = clipsForSlot(inventory, dealerId, slot); } catch { clips = []; }
  let speech = [];
  if (slot.sourceType === 'speak') {
    try { speech = studioRecordedSpeech(project, inventory, dealerId, 'blackjack').filter(row => row.situation === slot.situation); } catch { speech = []; }
  }
  const rows = new Map();
  for (const video of clips) {
    rows.set(video.id, { id: video.id, label: project.clipLabels?.[video.id] ?? video.label, take: takeNumber(video.classification?.label) ?? takeNumber(video.label), language: '',
      url: video.previewUrl ?? '', image: /^image\//.test(video.contentType ?? ''), audio: /^audio\//.test(video.contentType ?? ''), available: video.available !== false, speech: null });
  }
  for (const row of speech) {
    rows.set(row.id, { ...rows.get(row.id), id: row.id, label: row.label, take: row.take, language: row.language, url: row.url ?? '', image: false, audio: row.audio, available: row.available, speech: row });
  }
  const order = new Map(clips.map((video, index) => [video.id, index]));
  return withTakeNames(project, inventory, dealerId, slot, [...rows.values()].map(row => {
    const review = row.speech?.speech ? REVIEW[row.speech.speech.review.status] ?? null : null;
    return { ...row, standard: row.id === standard, review: review ? { label: review[0], tone: review[1] } : row.speech ? { label: studioRecordedSpeechStatus(row.speech), tone: '' } : null };
  }).sort((a, b) => (b.take ?? -1) - (a.take ?? -1)
    || (a.language.startsWith('sv') ? 0 : 1) - (b.language.startsWith('sv') ? 0 : 1)
    || (order.get(b.id) ?? -1) - (order.get(a.id) ?? -1)
    || collator.compare(b.label, a.label)));
}

/** Tagningens namn i listan (take-names.mjs), aldrig filens namn. */
export const takeName = take => take.name || (take.take === null || take.take === undefined ? 'Tagning' : `Tagning ${take.take}`);

/**
 * Dealerns filmade givbank för facket: `shas` är tagningarnas sha256 (filmedBankTakeShas, samma uppslag som bindClip gör),
 * tom utan filmprofil. Räknas en gång per projekt och register (useMemo i facket). En profil som inte går att läsa ger
 * `error`: facket visar felet i stället för en knapp som bindClip sedan nekar.
 * @returns {{ shas: Set<string>, error: string }}
 */
export function slotBank(project, inventory, dealerId) {
  try { return { shas: filmedBankTakeShas(project, inventory, dealerId), error: '' }; }
  catch (cause) { return { shas: new Set(), error: cause instanceof Error && cause.message ? cause.message : 'okänt fel' }; }
}
export const FILMED_BANK_TEXT = 'Spelet väljer själv bland tagningarna i facket efter var dealerns händer är (dealerns filmbank). Här finns ingen standard att byta.';

/** Vilans schema för facket: familjefackets (project.idlePolicy, som bindClip läser för det) eller dealerns eget. */
const idlePolicyFor = (project, dealerId, slot) => slot.family ? project.idlePolicy ?? null : registeredIdlePolicy(project, dealerId);

/**
 * Om tagningen kan bli standard i facket. `code` '' betyder att Sätt som standard går; 'standard' att den redan är det;
 * 'filmed-bank' att facket är dealerns filmade givbank, där spelet väljer tagning efter händernas läge (knappen visas inte,
 * också för standardtagningen, 8 nov 2026); övriga koder ('none', 'unavailable', 'outside', 'bank-unreadable',
 * 'behaviour-clip', 'base-pool', 'speech') är en spärr med `text` som säger varför.
 * `bank` är slotBank för dealern; projektet och banken krävs, så att spärren aldrig tyst faller bort.
 * @returns {{ code: string, text: string }}
 */
export function standardChoice({ project, inventory, dealerId, slot, take, bank }) {
  if (!project || !bank) throw TypeError('standardChoice kräver projektet och dealerns filmbank (slotBank).');
  if (!slot || !take) return { code: 'none', text: 'Välj en tagning.' };
  let clips = [];
  try { clips = clipsForSlot(inventory, dealerId, slot); } catch { clips = []; }
  const video = clips.find(row => row.id === take.id);
  if (video && slot.eventId !== 'idle.ready' && bank.shas.has(video.sha256)) return { code: 'filmed-bank', text: FILMED_BANK_TEXT };
  if (take.standard) return { code: 'standard', text: '' };
  if (!take.available) return { code: 'unavailable', text: 'Filen går inte att läsa.' };
  if (!video) return { code: 'outside', text: slot.sourceType === 'speak' ? 'Tagningen passar inte det här facket.' : 'Klippet hör inte till facket.' };
  // bindClip läser banken för varje koppling; en trasig profil stoppar den, så felet står här i stället.
  if (bank.error) return { code: 'bank-unreadable', text: `Dealerns filmbank kunde inte läsas: ${bank.error}` };
  if (slot.eventId === 'idle.ready') {
    const policy = idlePolicyFor(project, dealerId, slot);
    // Ett beteendeklipp i vilan kan inte samtidigt bli grundloop: bindClip behåller vilans beteendeklipp, och samma klipp två
    // gånger nekas av vilans kontroll med ett tekniskt fel ("Ogiltigt labbprojekt: … idlepolicy", 8 nov 2026).
    if (policy?.variants.some(row => row.videoId === video.id)) return { code: 'behaviour-clip', text: 'Klippet spelas redan i vilan som beteendeklipp (se Körregel) och kan inte samtidigt vara grundloop.' };
    if (policy?.base.length > 1) return { code: 'base-pool', text: 'Vilan har flera grundloopar. Välj bland dem i stället för att byta standard.' };
  }
  if (slot.sourceType === 'speak' && !speechSlotVideoFits(video, { dealerId, eventId: slot.eventId, situation: slot.situation, requireRecordedSpeech: slot.eventId === 'speak.other' })) {
    return { code: 'speech', text: slot.eventId === 'speak.other' && !video.classification?.recordedSpeech ? 'Tagningen saknar exakt text och kan inte bli standard här.' : 'Tagningen passar inte det här facket.' };
  }
  return { code: '', text: '' };
}

/**
 * Gör tagningen till facket standard och sparar projektet direkt (samma koppling som klippkartans "Koppla").
 * Vilan behöver grundloopens längd, som läses ur filen.
 */
export async function saveSlotStandard({ client, project, inventory, dealerId, slot, videoId, signal, readDuration = readIdleVideoDuration }) {
  const video = clipsForSlot(inventory, dealerId, slot).find(row => row.id === videoId);
  if (!video) throw Error('Klippet hör inte till facket.');
  const durationMs = slot.eventId === 'idle.ready' ? await readDuration(video.previewUrl, { signal }) : undefined;
  return client.save(bindClip(project, inventory, dealerId, slot, videoId, { durationMs }), signal);
}

/** Ett sparfel i ord som passar sidan (inga utkast här: varje ändring sparas direkt). */
export function saveErrorText(cause) {
  const status = cause?.statusCode ?? cause?.status ?? 0;
  if (status === 409) return 'Någon annan sparade samtidigt. Läs in igen och försök på nytt.';
  if (status === 401 || status === 403) return 'Logga in igen.';
  return cause instanceof Error && cause.message ? cause.message.replace(/ ?Ditt utkast finns kvar;?/, '') : 'Det gick inte att spara.';
}

const REVIEW_ERRORS = Object.freeze({
  studio_speech_source_unverified: 'Filens bild och ljud är inte kontrollerade än. Mät klippen först.',
  studio_speech_identity_changed: 'Tagningen har ändrats sedan den visades. Läs in igen och lyssna en gång till.',
  studio_speech_take_missing: 'Tagningen finns inte längre i facket. Läs in igen.',
  studio_conflict: 'Filen har ändrats. Läs in igen och lyssna en gång till.',
});

/** Godkänn tal, Underkänn eller Ta bort bedömning (verdict null). Svarar med det nya registret. */
export async function reviewSpeechTake({ speech, dealerId, verdict, fetchImpl = fetch }) {
  const response = await fetchImpl('/admin-app/api/videos/speech-review', { method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(studioRecordedSpeechReviewRequest(speech, dealerId, verdict)) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(result?.inventory?.videos)) {
    throw Error(REVIEW_ERRORS[result?.code] ?? ([401, 403].includes(response.status) ? 'Logga in igen.' : 'Bedömningen kunde inte sparas. Läs in igen och försök på nytt.'));
  }
  return result.inventory;
}

/** Om knapparna för bedömningen kan användas för tagningen. */
export function reviewChoices(take) {
  const receipt = take?.speech?.speech;
  if (!receipt) return null;
  const verified = receipt.schemaVersion === 2 ? receipt.source.status === 'verified-embedded-av' : receipt.recording.status === 'verified-recording';
  return { approve: Boolean(take.available && verified && receipt.review.status !== 'approved'), reject: receipt.review.status !== 'rejected', clear: receipt.review.status !== 'pending' };
}

async function readJson(path, { fetchImpl, signal }) {
  const response = await fetchImpl(labUrl(path), { credentials: 'same-origin', cache: 'no-store', redirect: 'error', headers: { accept: 'application/json' }, signal });
  const value = await response.json().catch(() => null);
  if (!response.ok || !value) throw Error([401, 403].includes(response.status) ? 'Logga in igen.' : value?.error || 'Studio svarade inte som väntat. Försök igen.');
  return value;
}

/**
 * Laddar upp en fil till facket på samma väg som intaget (importens fack, grön bakgrund som förval) och läser
 * registret igen. Passningen mot grundloopen mäts efteråt; ett fel där stoppar aldrig uppladdningen.
 * @returns {Promise<{ videoId: string, inventory: { videos: unknown[] }, fit: string }>}
 */
export async function uploadToSlot({ file, project, dealerId, slot, signal, fetchImpl = fetch, upload = uploadNativeVideo, measure = measureClipFit }) {
  const catalog = await readJson('/api/dealers/import-proposal', { fetchImpl, signal });
  if (!Array.isArray(catalog?.slots) || !Array.isArray(catalog?.dealers) || !catalog.limits) throw Error('Facken kunde inte läsas. Försök igen.');
  const target = catalog.slots.find(row => row.eventId === slot.eventId && row.situation === slot.situation && !row.pose);
  if (!target) throw Error('Facket tar inte emot filer här.');
  const [row] = planIntakeFiles([{ file }], [], catalog.limits, { slotId: target.id, background: 'green-screen' }).rows;
  if (!row) throw Error('Filen kunde inte läggas till.');
  const issue = intakeRowIssue(row, dealerId, catalog);
  if (issue) throw Error(issue);
  const classification = importClassification(row, dealerId, catalog);
  const capability = await readJson('/api/videos', { fetchImpl, signal });
  if (capability.uploadMode !== 'private-client-blob') throw Error('Uppladdningen är inte ansluten här.');
  const result = await upload(file, classification, importContentType(file.name), { signal });
  let next = await readJson('/api/videos', { fetchImpl, signal });
  if (!Array.isArray(next.videos)) throw Error('Filen är sparad, men registret kunde inte läsas. Läs in igen.');
  const video = next.videos.find(item => item.id === result.id);
  let fit = '';
  if (video && fitMeasurable(video)) {
    try {
      const measured = await measure(video, { fetchImpl, signal, baseId: dealerBase(project, next, dealerId).baseId,
        onTiming: saved => { next = { ...next, videos: next.videos.map(item => item.id === saved.id ? saved : item) }; } });
      if (measured.inventory && Array.isArray(measured.inventory.videos)) next = measured.inventory;
      if (measured.description.state !== 'ok') fit = measured.description.warning ?? measured.description.summary ?? '';
    } catch (cause) {
      if (signal?.aborted) throw cause;
      fit = 'Passningen kunde inte mätas.';
    }
  }
  return { videoId: result.id, inventory: next, fit };
}
