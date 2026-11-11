// The card Tal on the dealer's page Röst och persona: the rows (voice, bank, moving speech on or off, takes), the dialog's
// choices and cost, the start request's answer and each job's state in words. Pure module (apps/admin/test/admin/dealer-tal.test.mjs);
// the card itself is dealer-tal.tsx. The server picks the clips and binds every build to the dealer's saved voice; the
// page sends only what to build (POST talHref with {omfang}) or whether moving speech is on (POST talHref with {rorligt}).
import { SPEECH_SLOT_IDS, speechSlotEventId, speechSlotStandard } from '../../../../packages/presentation/contracts/speech-slot-bindings.mjs';
import { dealerVoiceProfileView } from '../../../../packages/presentation/contracts/dealer-voice-profile.mjs';
// The take's voice and "same voice" by the server's own rule: one place for the card, the cloud job and Admin's intake.
import { knownSameVoice, notesVoice } from '../../../../packages/presentation/contracts/recorded-take-voice.mjs';

export const talHref = dealerId => `/admin-app/api/jobs/tal/${encodeURIComponent(dealerId)}`;
/** The moving speech's own state (building, last build failed, what it is built from); read only. */
export const talbankHref = dealerId => `/admin-app/api/jobs/talbank/${encodeURIComponent(dealerId)}`;
export const jobHref = id => `/admin-app/api/jobs/${encodeURIComponent(id)}`;

/** Rough cost of each choice in kronor, shown under the choices. */
export const TAL_COST_KR = Object.freeze({ allt: 10, repliker: 4 });
export const TAL_CHOICES = Object.freeze([
  Object.freeze({ id: 'allt', label: 'Rörligt tal och repliker', help: 'Bygger läppsynken och gör om replikerna med dealerns röst. Tar omkring 35 minuter.' }),
  Object.freeze({ id: 'repliker', label: 'Bara repliker', help: 'Gör om replikerna med dealerns röst. Tar omkring 10 minuter.' }),
]);
export const TAL_NEEDS_MOVING = 'Kräver rörligt tal. Välj det övre alternativet.';
export const TAL_NEEDS_VOICE = 'Spara dealerns röst först.';
export const TAL_VOICE_CHANGING = 'Spara eller ångra ändringen av rösten först.';
export const TAL_START_FAILED = 'Det gick inte att starta. Försök igen.';
export const TALBANK_INCLUDES = 'Vilan, givklippen och rörelserna till och från skon';
export const talCostText = choice => `Kostar ungefär ${TAL_COST_KR[choice] ?? TAL_COST_KR.allt} kr.`;

const date = ms => new Date(ms).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: 'numeric' });
const count = (value, one, many) => `${value} ${value === 1 ? one : many}`;

// A recorded take of the dealer that still plays: not archived, not deleted and not rejected.
function playableTake(video, dealerId) {
  const metadata = video?.classification, speech = metadata?.recordedSpeech;
  return Boolean(speech && typeof speech === 'object' && metadata.dealerId === dealerId && speech.review?.status !== 'rejected'
    && video.archived !== true && metadata.archived !== true && !video.deletion);
}

/** The dealer's recorded takes that are the standard of a speech slot, that is, referenced by a row in the project. */
export function standardTakes({ project, inventory, dealerId }) {
  const videos = new Map((inventory?.videos ?? []).map(video => [video?.id, video])), found = new Map();
  for (const situation of SPEECH_SLOT_IDS) {
    let videoId = null;
    try { videoId = speechSlotStandard(project, dealerId, speechSlotEventId(situation), situation)?.videoGenerationId ?? null; } catch { videoId = null; }
    const video = videoId ? videos.get(videoId) : null;
    if (video && playableTake(video, dealerId)) found.set(video.id, video);
  }
  return [...found.values()];
}

/** The card's three rows from the data the page already has: the project and the dealer's clips. */
export function talStatus({ project, inventory, dealerId } = {}) {
  const dealer = project?.dealers?.find(row => row.id === dealerId) ?? null;
  const profile = dealerVoiceProfileView(dealer);
  const voice = profile.source === 'saved' && profile.voiceId ? { provider: profile.provider, voiceId: profile.voiceId, modelId: profile.modelId } : null;
  const moving = Number.isSafeInteger(dealer?.movingSpeech?.builtAtMs) ? dealer.movingSpeech : null;
  const takes = standardTakes({ project, inventory, dealerId });
  // A take whose note names no voice, or another voice or model, counts as another voice (the server holds it the same way).
  const other = voice ? takes.filter(take => !knownSameVoice(notesVoice(take.classification?.notes), voice)).length : 0;
  const total = takes.length;
  const takesText = !total ? 'Inga repliker'
    : !voice ? count(total, 'replik', 'repliker')
      : other ? `${count(other, 'replik har', 'repliker har')} en annan röst än dealerns`
        : `${total} av ${total} har dealerns röst`;
  return {
    voice: { saved: Boolean(voice), text: voice ? profile.name ?? 'Egen röst' : 'Ingen röst sparad' },
    moving: { built: Boolean(moving), text: moving ? `Byggd ${date(moving.builtAtMs)}${moving.enabled === false ? ', avstängd' : ''}` : 'Ingen talbank' },
    takes: { total, other, warn: other > 0, text: takesText },
  };
}

/** The dialog's two choices; Bara repliker needs moving speech. */
export function talChoices(status) {
  return TAL_CHOICES.map(choice => {
    const reason = choice.id === 'repliker' && !status?.moving?.built ? TAL_NEEDS_MOVING : '';
    return { ...choice, disabled: Boolean(reason), reason };
  });
}

/** Bygg tal: whether it can be pressed and, when not, the line beside it (empty while something is building). */
export function talButton(status, { building = false, voiceChanging = false } = {}) {
  const reason = !status?.voice?.saved ? TAL_NEEDS_VOICE : voiceChanging ? TAL_VOICE_CHANGING : '';
  return { enabled: !reason && !building, reason };
}

/** The jobs in a 202 answer ({jobs: [{id, kind}]}), or null when the answer has none. */
export function talStartedJobs(body) {
  const jobs = Array.isArray(body?.jobs) ? body.jobs : [];
  const rows = jobs.filter(row => typeof row?.id === 'string' && JOB_ID.test(row.id) && typeof row.kind === 'string' && row.kind)
    .map(row => ({ id: row.id, kind: row.kind }));
  return rows.length && rows.length === jobs.length ? rows : null;
}

/** A refusal (409 or 422) carries a sentence to show as it is; every other failure gets one short line. */
export function talStartError(body, status) {
  const text = [body?.text, body?.message].find(value => typeof value === 'string' && value.trim());
  return [409, 422].includes(status) && text ? text.trim() : TAL_START_FAILED;
}

const JOB_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const TERMINAL = new Set(['succeeded', 'failed', 'cancelled']);

/** The job's own sentence: text or message when the job has one, else the text after the code in lastError ("code: text"). */
export function jobFailureText(job) {
  const own = [job?.text, job?.message].find(value => typeof value === 'string' && value.trim());
  if (own) return own.trim();
  const raw = typeof job?.lastError === 'string' ? job.lastError.trim() : '';
  const at = raw.indexOf(': ');
  if (at > 0 && /^[a-z][a-z0-9_]*$/.test(raw.slice(0, at))) return raw.slice(at + 2).trim();
  return /^[a-z][a-z0-9_]*$/.test(raw) ? '' : raw;
}

// The steps of a build in their order: the GPU place (only in Sätt upp tal), the talbank, the recorded lines. One line on the
// card says the step under way, and after a failure which step fell and where to try again from (the same POST talHref: allt
// sets up whatever is missing from the place on, repliker makes only the lines).
export const STEG_TEXT = Object.freeze({ talplats: 'Skapar GPU-plats …', talbank: 'Bygger talbanken …', repliker: 'Bygger repliker …' });
export const STEG_FAILED = Object.freeze({ talplats: 'GPU-platsen kunde inte skapas', talbank: 'Talbanken blev inte klar', repliker: 'Replikerna blev inte klara' });
const STEG_RETRY = Object.freeze({ talplats: { omfang: 'allt', label: 'Försök igen' }, talbank: { omfang: 'allt', label: 'Försök igen från talbanken' },
  repliker: { omfang: 'repliker', label: 'Försök igen med replikerna' } });
export const STEG_TALAR = 'Klart – hon talar';
export const STEG_SLAS_PA = 'Slås på …';

/**
 * The build in one line: {open, done, state: running|failed|done|null, text, step: 'Steg 2 av 3' | '', retry: {omfang, label} | null}.
 * open while any step is queued, running or not read yet; the first failed or cancelled step stops the line there (the
 * later ones were never run). When every step is done the line follows moving speech (lage from GET talHref): På is
 * "Klart – hon talar", being turned on "Slås på …"; otherwise "Klart." (the row Rörligt tal says why).
 */
export function talStegView(jobs = [], lage = null) {
  const none = { open: false, done: false, state: null, text: '', step: '', retry: null };
  if (!jobs.length) return none;
  const step = index => (jobs.length > 1 ? `Steg ${index + 1} av ${jobs.length}` : '');
  for (const [index, { kind, job }] of jobs.entries()) {
    const status = job?.status ?? null;
    if (status === 'succeeded') continue;
    if (status === 'failed' || status === 'cancelled') {
      const detail = status === 'cancelled' ? 'avbrutet' : jobFailureText(job);
      const retry = STEG_RETRY[kind] ?? STEG_RETRY.talbank;
      return { open: false, done: true, state: 'failed', text: `${STEG_FAILED[kind] ?? 'Talet blev inte klart'}${detail ? `: ${detail}` : '.'}`, step: step(index), retry: { ...retry } };
    }
    return { open: true, done: false, state: 'running', text: STEG_TEXT[kind] ?? 'Bygger …', step: step(index), retry: null };
  }
  const text = lage === 'pa' ? STEG_TALAR : ['slas-pa', 'vantar-talbank'].includes(lage) && jobs.some(row => row.kind === 'talbank') ? STEG_SLAS_PA : 'Klart.';
  return { open: false, done: true, state: text === STEG_SLAS_PA ? 'running' : 'done', text, step: '', retry: null };
}

// Sätt upp tal: for a dealer without a GPU place (neither in her row nor in the environment's list), one click sets up the
// place, the talbank and the lines (POST talHref with {omfang: allt}); the server checks what is missing (talplats-route.mjs
// uppsattPlan) and the card shows its sentence before the click. A dealer with a place keeps Bygg tal and its dialog.
export const talplatsHref = dealerId => `/admin-app/api/jobs/talplats/${encodeURIComponent(dealerId)}`;
export const talplatsBortHref = dealerId => `${talplatsHref(dealerId)}/bort`;
export const UPPSATT_COST = 'Kostar ungefär 10 kr och tar omkring 40 minuter.';

// A place left behind (not deleted, or its deletion fell): the place job stops at the dealer's name until it is deleted by
// hand, so Sätt upp tal does not work again before that (services/studio-worker/kinds/talplats.mjs, talplats_namn_finns).
export const REMOVE_NOT_DELETED = 'GPU-platsen är borttagen från dealern men kunde inte raderas. Sätt upp tal går igen först när den har raderats för hand.';

/**
 * The GPU place from GET talplatsHref: {known, has, source: rad|variabel|null, state, hinder, removable, radera, reserv, failed,
 * removeFailed}. failed is the last place job's sentence when it fell and the dealer still has no place; a dealer with a
 * working place in the environment's list (Maud, Vera) is never shown as failed, whatever an earlier job did. removeFailed
 * says that the last removal fell, so the place is off the dealer but still exists. The server's notice (a profile renamed by
 * a takeover) is not shown: the card never takes a place over.
 */
export function platsView(body) {
  if (!body || typeof body !== 'object' || typeof body.state !== 'string') {
    return { known: false, has: false, source: null, state: null, hinder: '', removable: false, radera: false, reserv: false, failed: '', removeFailed: '' };
  }
  const source = body.plats?.source === 'rad' || body.plats?.source === 'variabel' ? body.plats.source : null;
  const text = value => (typeof value === 'string' ? value.trim() : '');
  const failedJob = body.state === 'misslyckades' && !source && body.job && body.job.bort !== true;
  const detail = failedJob ? jobFailureText(body.job) : '';
  const removeFailed = body.state !== 'tas-bort' && body.job?.bort === true && ['failed', 'cancelled'].includes(body.job.status);
  return {
    known: true, has: source !== null, source, state: body.state, hinder: text(body.hinder),
    removable: body.borttagning !== null && typeof body.borttagning === 'object' && body.state !== 'tas-bort',
    radera: body.borttagning?.radera === true, reserv: body.borttagning?.reserv === true,
    failed: failedJob ? `${STEG_FAILED.talplats}${detail ? `: ${detail}` : '.'}` : '',
    removeFailed: removeFailed ? REMOVE_NOT_DELETED : '',
  };
}

/**
 * The card's one main button: Sätt upp tal (one click, no dialog) for a dealer without a place, else Bygg tal (the dialog).
 * {mode: uppsatt|bygg, label, enabled, reason, cost}. Sätt upp tal is off with a line that says what is missing: the
 * saved voice, a voice change in progress, or the server's sentence (the voice for recorded lines, the clips, the four places).
 */
export function talMainButton(status, plats, { building = false, voiceChanging = false } = {}) {
  if (!plats?.known || plats.has) return { mode: 'bygg', label: 'Bygg tal', ...talButton(status, { building, voiceChanging }), cost: '' };
  const reason = !status?.voice?.saved ? TAL_NEEDS_VOICE : voiceChanging ? TAL_VOICE_CHANGING : plats.hinder;
  const enabled = !reason && !building;
  return { mode: 'uppsatt', label: 'Sätt upp tal', enabled, reason: building ? '' : reason, cost: enabled ? UPPSATT_COST : '' };
}

/**
 * The confirmation for Ta bort GPU-plats: what happens to her speech and to the place, before the click. Three cases: a place
 * the dealer's own job created is deleted (Sätt upp tal works again); a dealer with a place in the environment's list (Maud,
 * Vera) goes back to it and is turned on again with Slå på; any other place is left as it is, and then Sätt upp tal stops at
 * the dealer's name until it has been deleted by hand (Blankurius, whose place was made before the job booked what it created).
 */
export function removeConfirm(plats) {
  const consequences = plats?.radera ? ['Platsen raderas. Den skapades för dealern och används inte av någon annan.', 'Talbanken och replikerna finns kvar.', 'Du kan sätta upp tal igen senare.']
    : plats?.reserv ? ['Platsen lämnas kvar och raderas inte.', 'Talbanken och replikerna finns kvar.', 'Rörligt tal slås på igen med Slå på.']
      : ['Platsen lämnas kvar och raderas inte.', 'Talbanken och replikerna finns kvar.', 'Sätt upp tal går igen först när platsen har raderats för hand.'];
  return {
    title: 'Ta bort GPU-plats?',
    description: plats?.reserv ? 'Dealern går tillbaka till sin tidigare GPU-plats och rörligt tal stängs av.' : 'Rörligt tal stängs av för dealern.',
    consequences,
  };
}
export const REMOVE_FAILED = 'Det gick inte att ta bort. Försök igen.';
export const REMOVE_KEPT = REMOVE_NOT_DELETED;
export const REMOVE_LEFT = 'GPU-platsen är borttagen från dealern och lämnas kvar. Sätt upp tal går igen först när den har raderats för hand.';
/** The line after a removal (POST talplatsBortHref answered 200): the place was left behind, or nothing more to say. */
export function removeNote(body) {
  if (body?.kvar === true) return REMOVE_KEPT;
  return body?.radera === false && body?.state === 'saknas' ? REMOVE_LEFT : '';
}
/** A refusal (409, 422 or 503) carries a sentence to show as it is; every other failure gets one short line. */
export function removeError(body, status) {
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  return [409, 422, 503].includes(status) && text ? text : REMOVE_FAILED;
}

/** What the moving speech's own state adds to the card: building elsewhere, the last build failed, what it is built from. */
export function talbankNotes(status) {
  if (!status || typeof status !== 'object') return { building: false, jobId: null, failed: '', problem: '', includes: '' };
  const building = status.state === 'byggs';
  return {
    building, jobId: building && typeof status.job?.id === 'string' && JOB_ID.test(status.job.id) ? status.job.id : null,
    failed: status.state === 'misslyckades' ? 'Förra bygget av rörligt tal blev inte klart. Dealern är oförändrad; försök igen.' : '',
    problem: status.plan?.ok === false ? String(status.plan.text ?? '') : '',
    includes: status.plan?.ok && Number.isInteger(status.plan.clips) ? `${TALBANK_INCLUDES}: ${status.plan.clips} klipp.` : '',
  };
}

// Moving speech on or off, one line in plain words with at most one button. The state comes from the server
// (GET talHref → {rorligt: {lage, hinder, laddas}}, apps/admin/lib/dealers/rorligt-tal.mjs); a switch is
// POST talHref with {rorligt: pa | av | auto}. While it is being turned on (slas-pa), the card sends auto again every
// poll, so the last step is taken as soon as the game has loaded the bank.
export const RORLIGT_TEXT = Object.freeze({
  'ingen-plats': 'Dealern har ingen GPU-plats än', 'vantar-talbank': 'Väntar på talbanken', okant: 'Läget gick inte att läsa',
  'slas-pa': 'Slås på …', pa: 'På', av: 'Av',
});
export const RORLIGT_READING = 'Läses …';
/** The row when the server's state could not be read at all: a read error, never Av and never "Läses …" for ever. */
export const RORLIGT_UNREAD = Object.freeze({ rorligt: Object.freeze({ lage: 'okant', hinder: '', laddas: false }) });
export const RORLIGT_LOADING = 'Väntar på att talbanken laddas. Det tar någon minut.';
export const RORLIGT_FAILED = 'Det gick inte att ändra. Försök igen.';
const RORLIGT_BUTTON = Object.freeze({ pa: Object.freeze({ wanted: 'av', label: 'Stäng av' }), 'slas-pa': Object.freeze({ wanted: 'av', label: 'Stäng av' }),
  av: Object.freeze({ wanted: 'pa', label: 'Slå på' }) });

/** The row Rörligt tal: {state, text, button: {wanted, label, disabled} | null, note, auto} from the server's answer. */
export function rorligtView(body, { busy = false } = {}) {
  const value = body?.rorligt, state = Object.hasOwn(RORLIGT_TEXT, value?.lage ?? '') ? value.lage : null;
  if (!state) return { state: null, text: RORLIGT_READING, button: null, note: '', auto: false };
  const hinder = typeof value.hinder === 'string' ? value.hinder.trim() : '';
  const button = RORLIGT_BUTTON[state] ?? null;
  return {
    state, text: RORLIGT_TEXT[state],
    // Slå på is off while something stands in the way; the reason stands under the row.
    button: button ? { ...button, disabled: busy || (button.wanted === 'pa' && Boolean(hinder)) } : null,
    note: state === 'slas-pa' && value.laddas === true ? RORLIGT_LOADING : state === 'av' ? hinder : '',
    auto: state === 'slas-pa',
  };
}

/** A refusal (409, 422 or 503) carries a sentence to show as it is; every other failure gets one short line. */
export function rorligtError(body, status) {
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  return [409, 422, 503].includes(status) && text ? text : RORLIGT_FAILED;
}

// The jobs started from this tab, kept in sessionStorage so that a reload keeps following them (a convenience only: the
// server knows the jobs regardless). Entries older than six hours are ignored.
const KEPT_MS = 6 * 60 * 60 * 1000;
export const talJobsKey = dealerId => `scoutgaming.tal.${dealerId}`;
export function talJobsToStore(jobs, now = Date.now()) { return JSON.stringify({ at: now, jobs: jobs.map(({ id, kind }) => ({ id, kind })) }); }
export function talJobsFromStore(text, now = Date.now()) {
  try {
    const value = JSON.parse(text ?? 'null');
    if (!Number.isFinite(value?.at) || now - value.at > KEPT_MS || now < value.at) return [];
    return talStartedJobs(value) ?? [];
  } catch { return []; }
}
