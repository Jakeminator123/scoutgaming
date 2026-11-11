// The card Tal (apps/admin/components/admin/dealer-tal-view.mjs): the three rows from the project and the dealer's clips,
// the dialog's choices and cost, the start answer and each job's state in words. A take's voice is read by the shared
// rule (packages/presentation/contracts/recorded-take-voice.mjs) that the cloud job and Admin's intake use.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addDealer, createSeedProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { SPEECH_SLOT_IDS, bindSpeechSlotStandard, speechSlotEventId } from '../../../../packages/presentation/contracts/speech-slot-bindings.mjs';
import { DEALER_VOICE_POOL } from '../../../../packages/presentation/contracts/dealer-voice-profile.mjs';
import { standardsWithOtherVoice, takeNotes } from '../../../../packages/presentation/contracts/recorded-take-voice.mjs';
import { REMOVE_FAILED, REMOVE_KEPT, REMOVE_LEFT, REMOVE_NOT_DELETED, RORLIGT_UNREAD, TAL_COST_KR, UPPSATT_COST, jobFailureText, jobHref, platsView, removeConfirm, removeError, removeNote, rorligtError, rorligtView, talButton, talChoices,
  talCostText, talHref, talJobsFromStore, talJobsToStore, talMainButton, talStartError, talStartedJobs, talStatus, talStegView, talbankHref, talbankNotes, talplatsBortHref,
  talplatsHref } from '../../components/admin/dealer-tal-view.mjs';

const pooled = DEALER_VOICE_POOL[0];
const dealerVoice = { provider: 'elevenlabs', voiceId: pooled.voiceId, modelId: 'eleven_multilingual_v2' };
const otherVoice = { provider: 'elevenlabs', voiceId: 'ZyXwVuTsRqPoNmLkJiHg', modelId: 'eleven_v3' };
const videoId = index => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const JOB_A = '11111111-1111-4111-8111-111111111111', JOB_B = '22222222-2222-4222-8222-222222222222';

// A dealer with a saved voice, ten slot standards and their takes; voices[i] is the voice in take i's note (null: older note).
function fixture({ voices = Array(10).fill(dealerVoice), saved = dealerVoice, moving = true, extra = [] } = {}) {
  let project = addDealer(createSeedProject(), 'jakob', 'Jakob');
  const lines = SPEECH_SLOT_IDS.slice(0, 10);
  lines.forEach((situation, index) => { project = bindSpeechSlotStandard(project, { dealerId: 'jakob', eventId: speechSlotEventId(situation), situation, videoId: videoId(index) }); });
  const dealer = project.dealers.find(row => row.id === 'jakob');
  if (saved) dealer.speechProfile = { schemaVersion: 2, state: 'preparation', voice: saved, reference: null };
  if (moving) dealer.movingSpeech = { builtAtMs: Date.UTC(2026, 10, 9, 12), enabled: true };
  const videos = lines.map((situation, index) => ({ id: videoId(index), available: true, classification: { dealerId: 'jakob', kind: 'speech',
    eventId: speechSlotEventId(situation), situation, notes: takeNotes('Välkommen till bordet.', voices[index]),
    recordedSpeech: { schemaVersion: 2, review: { status: 'approved' } } } }));
  return { project, inventory: { videos: [...videos, ...extra] }, dealerId: 'jakob' };
}

test('the card counts another voice exactly as the server holds the standards: an unknown voice and another model are another voice', () => {
  const sameIdOtherModel = { ...dealerVoice, modelId: 'eleven_v3' };
  const data = fixture({ voices: [sameIdOtherModel, null, otherVoice, ...Array(7).fill(dealerVoice)] });
  const status = talStatus(data);
  assert.deepEqual([status.takes.other, status.takes.text], [3, '3 repliker har en annan röst än dealerns']);
  // The job's brief and Admin's intake read the same takes the same way (standardsWithOtherVoice on the voice's language).
  for (const video of data.inventory.videos) video.classification.recordedSpeech.language = 'sv';
  const held = standardsWithOtherVoice({ dealerId: 'jakob', project: data.project, videos: data.inventory.videos, language: 'sv', rost: dealerVoice });
  assert.equal(held.length, status.takes.other);
});

test('the rows from the page: the saved voice, the bank and how many takes have the dealer\'s voice', () => {
  const all = talStatus(fixture());
  assert.equal(all.voice.text, pooled.label);
  assert.match(all.moving.text, /^Byggd 9 nov\.? 2026$/);
  assert.deepEqual([all.takes.text, all.takes.warn], ['10 av 10 har dealerns röst', false]);
  // Unknown counts as another voice.
  const seven = talStatus(fixture({ voices: [dealerVoice, dealerVoice, dealerVoice, otherVoice, otherVoice, otherVoice, otherVoice, otherVoice, null, null] }));
  assert.deepEqual([seven.takes.text, seven.takes.other, seven.takes.warn], ['7 repliker har en annan röst än dealerns', 7, true]);
  assert.equal(talStatus(fixture({ voices: [otherVoice, ...Array(9).fill(dealerVoice)] })).takes.text, '1 replik har en annan röst än dealerns');
  const none = talStatus(fixture({ saved: null, moving: false }));
  assert.deepEqual([none.voice.saved, none.voice.text, none.moving.text, none.takes.text], [false, 'Ingen röst sparad', 'Ingen talbank', '10 repliker']);
  const empty = fixture(); empty.inventory.videos = [];
  assert.equal(talStatus(empty).takes.text, 'Inga repliker');
  assert.equal(talStatus({ project: null, inventory: null, dealerId: 'jakob' }).takes.text, 'Inga repliker');
  const off = fixture(); off.project.dealers.find(row => row.id === 'jakob').movingSpeech.enabled = false;
  assert.match(talStatus(off).moving.text, /, avstängd$/);
});

test('only standard, playable recorded takes of the dealer count', () => {
  const data = fixture({ extra: [
    // Another take of the dealer that is not a slot standard: not counted.
    { id: videoId(50), available: true, classification: { dealerId: 'jakob', kind: 'speech', eventId: 'speak.other', situation: 'greeting', notes: '', recordedSpeech: { schemaVersion: 2, review: { status: 'approved' } } } },
  ] });
  const [archived, rejected, filmed, deleted] = data.inventory.videos;
  archived.classification.archived = true;
  rejected.classification.recordedSpeech.review.status = 'rejected';
  delete filmed.classification.recordedSpeech; // a silent gesture or a filmed clip
  deleted.deletion = { at: '2026-11-10T00:00:00.000Z' };
  assert.equal(talStatus(data).takes.text, '6 av 6 har dealerns röst');
});

test('the dialog: two choices, the lower one needs moving speech, and the rough cost of each', () => {
  assert.deepEqual(TAL_COST_KR, { allt: 10, repliker: 4 });
  assert.equal(talCostText('allt'), 'Kostar ungefär 10 kr.');
  assert.equal(talCostText('repliker'), 'Kostar ungefär 4 kr.');
  const built = talChoices(talStatus(fixture()));
  assert.deepEqual(built.map(row => [row.id, row.label, row.disabled]), [['allt', 'Rörligt tal och repliker', false], ['repliker', 'Bara repliker', false]]);
  assert.equal(built[0].help, 'Bygger läppsynken och gör om replikerna med dealerns röst. Tar omkring 35 minuter.');
  assert.equal(built[1].help, 'Gör om replikerna med dealerns röst. Tar omkring 10 minuter.');
  const missing = talChoices(talStatus(fixture({ moving: false })));
  assert.deepEqual([missing[0].disabled, missing[1].disabled, missing[1].reason], [false, true, 'Kräver rörligt tal. Välj det övre alternativet.']);
});

test('Bygg tal needs a saved voice, waits for a voice change and is off while building', () => {
  assert.deepEqual(talButton(talStatus(fixture())), { enabled: true, reason: '' });
  assert.deepEqual(talButton(talStatus(fixture({ saved: null }))), { enabled: false, reason: 'Spara dealerns röst först.' });
  assert.deepEqual(talButton(talStatus(fixture()), { voiceChanging: true }), { enabled: false, reason: 'Spara eller ångra ändringen av rösten först.' });
  assert.deepEqual(talButton(talStatus(fixture()), { building: true }), { enabled: false, reason: '' });
});

test('the start: one route with what to build, the server\'s refusal as it is, anything else one short line', () => {
  assert.equal(talHref('anna-v1'), '/admin-app/api/jobs/tal/anna-v1');
  assert.equal(talbankHref('anna-v1'), '/admin-app/api/jobs/talbank/anna-v1');
  assert.equal(jobHref(JOB_A), `/admin-app/api/jobs/${JOB_A}`);
  assert.deepEqual(talStartedJobs({ jobs: [{ id: JOB_A, kind: 'talbank' }, { id: JOB_B, kind: 'repliker' }] }), [{ id: JOB_A, kind: 'talbank' }, { id: JOB_B, kind: 'repliker' }]);
  for (const body of [null, {}, { jobs: [] }, { jobs: [{ id: 'x', kind: 'talbank' }] }, { jobs: [{ id: JOB_A }] }]) assert.equal(talStartedJobs(body), null);
  const text = 'Dealern har ingen talbank. Välj Rörligt tal och repliker.';
  assert.equal(talStartError({ error: 'studio_tal_talbank_saknas', text }, 422), text);
  assert.equal(talStartError({ error: 'studio_tal_busy', text: 'Tal byggs redan för dealern.' }, 409), 'Tal byggs redan för dealern.');
  for (const [body, status] of [[null, 500], [{ error: 'studio_request_rejected' }, 403], [{ text }, 503], [{ error: 'studio_tal_x' }, 422]]) {
    assert.equal(talStartError(body, status), 'Det gick inte att starta. Försök igen.');
  }
});

// 11 Nov 2026, Sätt upp tal: one line for the step under way, the failed step with a retry from it, and the end in words.
const JOB_C = '33333333-3333-4333-8333-333333333333';
const chain = (...statuses) => [['talplats', JOB_A], ['talbank', JOB_B], ['repliker', JOB_C]].slice(0, statuses.length)
  .map(([kind, id], index) => ({ id, kind, job: statuses[index] === null ? null : { status: statuses[index], ...(statuses[index] === 'failed' ? { lastError: 'kod_x: Platsen gick inte att skapa.' } : {}) } }));
test('the build in one line per step, the failed step with a retry from it, and "Klart – hon talar" at the end', () => {
  const line = (jobs, lage) => { const view = talStegView(jobs, lage); return [view.state, view.step, view.text, view.retry && [view.retry.omfang, view.retry.label], view.open]; };
  assert.deepEqual(line(chain(null, null, null)), ['running', 'Steg 1 av 3', 'Skapar GPU-plats …', null, true]);
  assert.deepEqual(line(chain('running', 'queued', 'queued')), ['running', 'Steg 1 av 3', 'Skapar GPU-plats …', null, true]);
  assert.deepEqual(line(chain('succeeded', 'running', 'queued')), ['running', 'Steg 2 av 3', 'Bygger talbanken …', null, true]);
  assert.deepEqual(line(chain('succeeded', 'succeeded', 'running')), ['running', 'Steg 3 av 3', 'Bygger repliker …', null, true]);
  // Every step done: the line follows moving speech.
  assert.deepEqual(line(chain('succeeded', 'succeeded', 'succeeded'), 'slas-pa'), ['running', '', 'Slås på …', null, false]);
  assert.deepEqual(line(chain('succeeded', 'succeeded', 'succeeded'), 'vantar-talbank'), ['running', '', 'Slås på …', null, false]);
  assert.deepEqual(line(chain('succeeded', 'succeeded', 'succeeded'), 'pa'), ['done', '', 'Klart – hon talar', null, false]);
  assert.deepEqual(line(chain('succeeded', 'succeeded', 'succeeded'), 'av'), ['done', '', 'Klart.', null, false]);
  // A failed step names itself and offers to try again from it; the later steps (stopped by the queue) are not shown.
  assert.deepEqual(line(chain('failed', 'cancelled', 'cancelled')), ['failed', 'Steg 1 av 3', 'GPU-platsen kunde inte skapas: Platsen gick inte att skapa.', ['allt', 'Försök igen'], false]);
  assert.deepEqual(line(chain('succeeded', 'failed', 'cancelled')), ['failed', 'Steg 2 av 3', 'Talbanken blev inte klar: Platsen gick inte att skapa.', ['allt', 'Försök igen från talbanken'], false]);
  assert.deepEqual(line(chain('succeeded', 'succeeded', 'failed')), ['failed', 'Steg 3 av 3', 'Replikerna blev inte klara: Platsen gick inte att skapa.', ['repliker', 'Försök igen med replikerna'], false]);
  assert.equal(talStegView([{ id: JOB_A, kind: 'repliker', job: { status: 'failed', lastError: 'studio_job_timeout' } }]).text, 'Replikerna blev inte klara.');
  assert.equal(talStegView([{ id: JOB_A, kind: 'repliker', job: { status: 'cancelled' } }]).text, 'Replikerna blev inte klara: avbrutet');
  // Bygg tal without a place step: the same line, two steps.
  assert.deepEqual(line([{ id: JOB_B, kind: 'talbank', job: { status: 'running' } }, { id: JOB_C, kind: 'repliker', job: { status: 'queued' } }]), ['running', 'Steg 1 av 2', 'Bygger talbanken …', null, true]);
  assert.equal(jobFailureText({ text: 'Jobbets egen mening.', lastError: 'x: y' }), 'Jobbets egen mening.');
  assert.equal(jobFailureText({ lastError: 'Något gick fel: helt enkelt' }), 'Något gick fel: helt enkelt');
  assert.deepEqual(talStegView([]), { open: false, done: false, state: null, text: '', step: '', retry: null });
});

test('Sätt upp tal for a dealer without a place: one click, off with the reason before the click; Bygg tal for a dealer with one', () => {
  assert.equal(talplatsHref('anna-v1'), '/admin-app/api/jobs/talplats/anna-v1');
  assert.equal(talplatsBortHref('anna-v1'), '/admin-app/api/jobs/talplats/anna-v1/bort');
  const none = platsView({ state: 'saknas', hinder: '', borttagning: null, plats: null, job: null });
  const ready = talStatus(fixture());
  assert.deepEqual(talMainButton(ready, none), { mode: 'uppsatt', label: 'Sätt upp tal', enabled: true, reason: '', cost: UPPSATT_COST });
  assert.equal(UPPSATT_COST, 'Kostar ungefär 10 kr och tar omkring 40 minuter.');
  // What is missing, said before the click: the saved voice, a change in progress, the server's own sentence.
  assert.deepEqual(talMainButton(talStatus(fixture({ saved: null })), none), { mode: 'uppsatt', label: 'Sätt upp tal', enabled: false, reason: 'Spara dealerns röst först.', cost: '' });
  assert.equal(talMainButton(ready, none, { voiceChanging: true }).reason, 'Spara eller ångra ändringen av rösten först.');
  for (const hinder of ['Fyra dealers har redan GPU-plats. Ta bort en annan dealers plats först.', 'Dealern saknar publicerade givklipp. Lägg till givklippen först.',
    'Dealerns röst kan inte användas för inspelade repliker. Välj en annan röst för dealern.']) {
    assert.deepEqual(talMainButton(ready, platsView({ state: 'saknas', hinder, plats: null })), { mode: 'uppsatt', label: 'Sätt upp tal', enabled: false, reason: hinder, cost: '' });
  }
  assert.deepEqual(talMainButton(ready, none, { building: true }), { mode: 'uppsatt', label: 'Sätt upp tal', enabled: false, reason: '', cost: '' });
  // A place in the row or in the environment's list (Maud, Vera), or a place not read yet: Bygg tal and its dialog, as before.
  for (const body of [{ state: 'klar', plats: { endpointId: 'x', source: 'rad' } }, { state: 'variabel', plats: { endpointId: 'x', source: 'variabel' } }, null]) {
    assert.deepEqual(talMainButton(ready, platsView(body)), { mode: 'bygg', label: 'Bygg tal', enabled: true, reason: '', cost: '' }, JSON.stringify(body));
  }
});

test('the place in words: a failed place job only for a dealer still without one, the notice, and what removing does', () => {
  const failedJob = { id: JOB_A, status: 'failed', lastError: 'talplats_namn_finns: Det finns redan en GPU-plats med dealerns namn som inte hör till raden; ledaren får avgöra.' };
  assert.equal(platsView({ state: 'misslyckades', plats: null, job: failedJob }).failed,
    'GPU-platsen kunde inte skapas: Det finns redan en GPU-plats med dealerns namn som inte hör till raden; ledaren får avgöra.');
  // Maud and Vera: a working place in the environment's list is never shown as failed, whatever an earlier job did.
  const maud = platsView({ state: 'misslyckades', plats: { endpointId: 'x', source: 'variabel' }, job: failedJob });
  assert.deepEqual([maud.failed, maud.has, maud.removable, talMainButton(talStatus(fixture()), maud).mode], ['', true, false, 'bygg']);
  assert.equal(platsView({ state: 'misslyckades', plats: null, job: { ...failedJob, bort: true } }).failed, '', 'a failed removal is not a failed place');
  // A removal that fell (or was cancelled) leaves the place off the dealer but still there, and the card says so: Sätt upp tal
  // stops at the dealer's name until it has been deleted by hand. Not while the removal is still running, never for a place job.
  for (const status of ['failed', 'cancelled']) {
    assert.equal(platsView({ state: 'saknas', plats: null, job: { id: JOB_A, status, bort: true, lastError: 'talplats_radering_upptagen: x' } }).removeFailed, REMOVE_NOT_DELETED, status);
  }
  for (const body of [{ state: 'tas-bort', plats: null, job: { id: JOB_A, status: 'running', bort: true } }, { state: 'saknas', plats: null, job: { id: JOB_A, status: 'succeeded', bort: true } },
    { state: 'misslyckades', plats: null, job: failedJob }]) assert.equal(platsView(body).removeFailed, '', JSON.stringify(body));
  // The server's notice about a renamed profile (Vera after Ta bort) is not shown: the card never takes a place over.
  assert.equal(Object.hasOwn(platsView({ state: 'variabel', plats: { source: 'variabel' }, notice: 'Driftprofilen heter vera i miljövariabeln.' }), 'notice'), false);
  // Removal: only for a place in the row, never while it is being removed; the confirmation says what happens.
  const own = platsView({ state: 'klar', plats: { source: 'rad' }, borttagning: { radera: true, reserv: false } });
  assert.deepEqual([own.removable, own.radera], [true, true]);
  assert.equal(platsView({ state: 'tas-bort', plats: null, borttagning: { radera: true } }).removable, false);
  assert.deepEqual(removeConfirm(own), { title: 'Ta bort GPU-plats?', description: 'Rörligt tal stängs av för dealern.',
    consequences: ['Platsen raderas. Den skapades för dealern och används inte av någon annan.', 'Talbanken och replikerna finns kvar.', 'Du kan sätta upp tal igen senare.'] });
  const moved = platsView({ state: 'klar', plats: { source: 'rad' }, borttagning: { radera: false, reserv: true } });
  assert.deepEqual(removeConfirm(moved), { title: 'Ta bort GPU-plats?', description: 'Dealern går tillbaka till sin tidigare GPU-plats och rörligt tal stängs av.',
    consequences: ['Platsen lämnas kvar och raderas inte.', 'Talbanken och replikerna finns kvar.', 'Rörligt tal slås på igen med Slå på.'] });
  // A place that is neither deleted nor backed by the environment's list (Blankurius): it stays, and Sätt upp tal does not work
  // again until it has been deleted by hand, which the confirmation says instead of promising a new setup.
  const left = platsView({ state: 'klar', plats: { source: 'rad' }, borttagning: { radera: false, reserv: false } });
  assert.deepEqual(removeConfirm(left), { title: 'Ta bort GPU-plats?', description: 'Rörligt tal stängs av för dealern.',
    consequences: ['Platsen lämnas kvar och raderas inte.', 'Talbanken och replikerna finns kvar.', 'Sätt upp tal går igen först när platsen har raderats för hand.'] });
  // After the click: a place left behind says so; a deleted one or a fallback on the list needs no line.
  assert.deepEqual([removeNote({ state: 'saknas', radera: false, job: null }), removeNote({ state: 'saknas', radera: false, kvar: true }),
    removeNote({ state: 'tas-bort', radera: true }), removeNote({ state: 'variabel', radera: false }), removeNote(null)], [REMOVE_LEFT, REMOVE_KEPT, '', '', '']);
  assert.match(REMOVE_KEPT, /raderats för hand/);
  assert.equal(removeError({ error: 'studio_talplats_busy', text: 'Dealerns tal eller GPU-plats byggs redan. Vänta tills det är klart.' }, 409), 'Dealerns tal eller GPU-plats byggs redan. Vänta tills det är klart.');
  for (const [body, status] of [[null, 500], [{ text: 'x' }, 403]]) assert.equal(removeError(body, status), REMOVE_FAILED);
  assert.deepEqual(platsView(null).known, false);
});

test('the moving speech\'s own state adds building, the last failure and what it is built from', () => {
  assert.deepEqual(talbankNotes(null), { building: false, jobId: null, failed: '', problem: '', includes: '' });
  const building = talbankNotes({ state: 'byggs', job: { id: JOB_A, status: 'running' }, plan: { ok: true, clips: 9, deals: 8 } });
  assert.deepEqual([building.building, building.jobId, building.includes], [true, JOB_A, 'Vilan, givklippen och rörelserna till och från skon: 9 klipp.']);
  assert.match(talbankNotes({ state: 'misslyckades', plan: { ok: true, clips: 9 } }).failed, /blev inte klart/);
  assert.equal(talbankNotes({ state: 'saknas', plan: { ok: false, text: 'Dealern saknar en publicerad vila. Lägg till vilan först.' } }).problem, 'Dealern saknar en publicerad vila. Lägg till vilan först.');
});

// 11 Nov 2026: the row Rörligt tal in plain words from the server's state (apps/admin/lib/dealers/rorligt-tal.mjs), with at
// most one button; while it is being turned on the card asks the server to take the last step.
test('Rörligt tal: one line per state, at most one button, and what stands in the way under it', () => {
  const view = (lage, extra = {}, options) => rorligtView({ rorligt: { lage, hinder: '', laddas: false, ...extra } }, options);
  const row = v => [v.text, v.button && [v.button.label, v.button.wanted, v.button.disabled], v.note, v.auto];
  assert.deepEqual(row(view('pa')), ['På', ['Stäng av', 'av', false], '', false]);
  assert.deepEqual(row(view('av')), ['Av', ['Slå på', 'pa', false], '', false]);
  assert.deepEqual(row(view('vantar-talbank')), ['Väntar på talbanken', null, '', false]);
  assert.deepEqual(row(view('ingen-plats')), ['Dealern har ingen GPU-plats än', null, '', false]);
  assert.deepEqual(row(view('slas-pa', { laddas: true })), ['Slås på …', ['Stäng av', 'av', false], 'Väntar på att talbanken laddas. Det tar någon minut.', true]);
  assert.deepEqual(row(view('slas-pa')), ['Slås på …', ['Stäng av', 'av', false], '', true]);
  assert.deepEqual(row(view('okant')), ['Läget gick inte att läsa', null, '', false]);
  // Something in the way: Slå på is off and the reason stands under the row.
  assert.deepEqual(row(view('av', { hinder: 'Spara dealerns röst först.' })), ['Av', ['Slå på', 'pa', true], 'Spara dealerns röst först.', false]);
  assert.equal(view('pa', {}, { busy: true }).button.disabled, true, 'one switch at a time');
  for (const body of [null, {}, { rorligt: { lage: 'saving' } }]) assert.deepEqual(row(rorligtView(body)), ['Läses …', null, '', false]);
  // A read that failed (the card sets RORLIGT_UNREAD) is a read error, never Av and never "Läses …".
  assert.deepEqual(row(rorligtView(RORLIGT_UNREAD)), ['Läget gick inte att läsa', null, '', false]);
  assert.equal(rorligtError({ error: 'studio_tal_laddas', text: 'Talbanken laddas fortfarande. Försök igen om en minut.' }, 409), 'Talbanken laddas fortfarande. Försök igen om en minut.');
  for (const [body, status] of [[null, 500], [{ text: 'x' }, 403], [{}, 422]]) assert.equal(rorligtError(body, status), 'Det gick inte att ändra. Försök igen.');
});

test('jobs started from the tab survive a reload for six hours', () => {
  const now = Date.UTC(2026, 10, 10, 12);
  const text = talJobsToStore([{ id: JOB_A, kind: 'talbank', job: null }, { id: JOB_B, kind: 'repliker', job: { status: 'queued' } }], now);
  assert.deepEqual(talJobsFromStore(text, now + 60_000), [{ id: JOB_A, kind: 'talbank' }, { id: JOB_B, kind: 'repliker' }]);
  assert.deepEqual(talJobsFromStore(text, now + 7 * 60 * 60 * 1000), []);
  for (const bad of [null, '', '{', '{"at":1}', '{"jobs":[]}']) assert.deepEqual(talJobsFromStore(bad, now), []);
});

test('no technical words reach the card, and it sits on the voice page with the page\'s own data', () => {
  const words = [readFileSync(new URL('../../components/admin/dealer-tal-view.mjs', import.meta.url), 'utf8'), readFileSync(new URL('../../components/admin/dealer-tal.tsx', import.meta.url), 'utf8')]
    .map(source => source.replace(/^\s*(?:\/\/|\/\*|\*).*$/gmu, '')).join('\n').match(/'[^'\n]*'|`[^`\n]*`|>[^<{}\n]+</g).join(' ')
    .replace(/\/admin-app\/api\/jobs\/[^'`\s]*/g, '').replace(/scoutgaming\.tal\.\$\{dealerId\}/, '');
  // GPU-plats is the card's own word for where a dealer's moving speech runs (11 Nov 2026); GPU alone, the drift's words
  // and the API's state names are not shown.
  const shown = words.replace(/GPU-plats/g, '').replace(/'(?:ingen-plats|vantar-talbank|slas-pa|okant|pa|av|auto)'/g, '')
    .replace(/\b(?:allt|repliker|talbank|succeeded|failed|cancelled|queued|running|waiting|done|rorligt)\b/g, '');
  for (const word of ['worker', 'hash', 'endpoint', 'manifest', 'RunPod', 'GPU', 'Blob', 'jobb', 'job-id', 'bank-id', 'omfang', 'lipsync', 'Sparläge', 'driftprofil', 'driftläge', 'saving']) {
    assert.equal(new RegExp(`(?<![\\p{L}\\d_-])${word}(?![\\p{L}\\d_-])`, 'iu').test(shown), false, word);
  }
  assert.match(readFileSync(new URL('../../components/admin/dealer-voice-tool.tsx', import.meta.url), 'utf8'),
    /<DealerTal key=\{`tal-\$\{dealer\.id\}`\} workspace=\{workspace\} dealerId=\{dealer\.id\} voiceChanging=\{voiceDirty \|\| voiceBusy\} onRefresh=\{load\} \/>/);
});
