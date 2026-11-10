// The card Tal (apps/admin/components/admin/dealer-tal-view.mjs): the three rows from the project and the dealer's clips,
// the dialog's choices and cost, the start answer, each job's state in words, and the take voice reader
// (apps/admin/components/admin/lib/take-voice.mjs) against the note format the speech chain writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addDealer, createSeedProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { SPEECH_SLOT_IDS, bindSpeechSlotStandard, speechSlotEventId } from '../../../../packages/presentation/contracts/speech-slot-bindings.mjs';
import { DEALER_VOICE_POOL } from '../../../../packages/presentation/contracts/dealer-voice-profile.mjs';
import { takeNotes } from '../../../../services/studio-worker/tools/tal-upload.mjs';
import { sameVoice, takeNotesVoice } from '../../components/admin/lib/take-voice.mjs';
import { TAL_COST_KR, jobFailureText, jobHref, talButton, talChoices, talCostText, talHref, talJobsFromStore, talJobsToStore, talJobsView,
  talStartError, talStartedJobs, talStatus, talbankHref, talbankNotes } from '../../components/admin/dealer-tal-view.mjs';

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

test('the take voice reader reads the note the speech chain writes, in exactly that format', () => {
  const note = 'Bakat tal (ElevenLabs + MuseTalk, moving-gpu-worker) · röst elevenlabs AbCdEfGhIjKlMnOpQrSt eleven_multilingual_v2: "Välkommen till bordet."';
  assert.deepEqual(takeNotesVoice(note), { provider: 'elevenlabs', voiceId: 'AbCdEfGhIjKlMnOpQrSt', modelId: 'eleven_multilingual_v2' });
  assert.deepEqual(takeNotesVoice('Bakat tal (ElevenLabs + MuseTalk, moving-gpu-worker) · röst cartesia abc-123: "Hej."'), { provider: 'cartesia', voiceId: 'abc-123' });
  // The same note as the chain's own takeNotes, so the two patterns cannot drift apart.
  assert.equal(takeNotes('Välkommen till bordet.', dealerVoice), `Bakat tal (ElevenLabs + MuseTalk, moving-gpu-worker) · röst elevenlabs ${pooled.voiceId} eleven_multilingual_v2: "Välkommen till bordet."`);
  for (const voice of [dealerVoice, otherVoice]) assert.equal(sameVoice(takeNotesVoice(takeNotes('Hej.', voice)), voice), true);
  assert.equal(takeNotesVoice(takeNotes('Hej.', null)), null, 'an older note without a voice');
  for (const notes of ['', null, 'Uppladdat för hand', ' Bakat tal (ElevenLabs + MuseTalk, moving-gpu-worker) · röst elevenlabs x: "a"']) assert.equal(takeNotesVoice(notes), null);
  assert.equal(sameVoice({ provider: 'elevenlabs', voiceId: 'a', modelId: 'x' }, { provider: 'elevenlabs', voiceId: 'a', modelId: 'y' }), true, 'the model is not the voice');
  assert.equal(sameVoice(null, dealerVoice), false);
});

test('the three rows: the saved voice, the moving speech and how many takes have the dealer\'s voice', () => {
  const all = talStatus(fixture());
  assert.equal(all.voice.text, pooled.label);
  assert.match(all.moving.text, /^Talbank byggd 9 nov\.? 2026$/);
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
  assert.deepEqual(TAL_COST_KR, { allt: 8, repliker: 2 });
  assert.equal(talCostText('allt'), 'Kostar ungefär 8 kr.');
  assert.equal(talCostText('repliker'), 'Kostar ungefär 2 kr.');
  const built = talChoices(talStatus(fixture()));
  assert.deepEqual(built.map(row => [row.id, row.label, row.disabled]), [['allt', 'Rörligt tal och repliker', false], ['repliker', 'Bara repliker', false]]);
  assert.equal(built[0].help, 'Bygger läppsynken och gör om de tio replikerna med dealerns röst. Tar omkring 25 minuter.');
  assert.equal(built[1].help, 'Gör om de tio replikerna med dealerns röst. Tar omkring 5 minuter.');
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

test('each job in order, in plain words, until every job has ended', () => {
  const started = talJobsView([{ id: JOB_A, kind: 'talbank', job: null }, { id: JOB_B, kind: 'repliker', job: null }]);
  assert.deepEqual(started.rows.map(row => [row.label, row.text]), [['Rörligt tal', 'Bygger rörligt tal …'], ['Repliker', 'Gör repliker …']]);
  assert.deepEqual([started.open, started.done], [true, false]);
  const waiting = talJobsView([{ id: JOB_A, kind: 'talbank', job: { status: 'running' } }, { id: JOB_B, kind: 'repliker', job: { status: 'queued' } }]);
  assert.deepEqual(waiting.rows.map(row => row.text), ['Bygger rörligt tal …', 'Väntar …']);
  const second = talJobsView([{ id: JOB_A, kind: 'talbank', job: { status: 'succeeded' } }, { id: JOB_B, kind: 'repliker', job: { status: 'queued' } }]);
  assert.deepEqual(second.rows.map(row => row.text), ['Klart', 'Gör repliker …']);
  const ended = talJobsView([{ id: JOB_A, kind: 'talbank', job: { status: 'succeeded' } },
    { id: JOB_B, kind: 'repliker', job: { status: 'failed', lastError: 'studio_tal_rost: Rösten svarade inte. Försök igen.' } }]);
  assert.deepEqual(ended.rows.map(row => [row.state, row.text]), [['done', 'Klart'], ['failed', 'Misslyckades: Rösten svarade inte. Försök igen.']]);
  assert.deepEqual([ended.open, ended.done], [false, true]);
  assert.equal(talJobsView([{ id: JOB_A, kind: 'repliker', job: { status: 'failed', lastError: 'studio_job_timeout' } }]).rows[0].text, 'Misslyckades.');
  assert.equal(talJobsView([{ id: JOB_A, kind: 'repliker', job: { status: 'cancelled' } }]).rows[0].text, 'Avbrutet.');
  assert.equal(jobFailureText({ text: 'Jobbets egen mening.', lastError: 'x: y' }), 'Jobbets egen mening.');
  assert.equal(jobFailureText({ lastError: 'Något gick fel: helt enkelt' }), 'Något gick fel: helt enkelt');
  assert.deepEqual(talJobsView([]), { rows: [], open: false, done: false });
});

test('the moving speech\'s own state adds building, the last failure and what it is built from', () => {
  assert.deepEqual(talbankNotes(null), { building: false, jobId: null, failed: '', problem: '', includes: '' });
  const building = talbankNotes({ state: 'byggs', job: { id: JOB_A, status: 'running' }, plan: { ok: true, clips: 9, deals: 8 } });
  assert.deepEqual([building.building, building.jobId, building.includes], [true, JOB_A, 'Vilan och givklippen: 9 klipp.']);
  assert.match(talbankNotes({ state: 'misslyckades', plan: { ok: true, clips: 9 } }).failed, /blev inte klart/);
  assert.equal(talbankNotes({ state: 'saknas', plan: { ok: false, text: 'Dealern saknar en publicerad vila. Lägg till vilan först.' } }).problem, 'Dealern saknar en publicerad vila. Lägg till vilan först.');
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
  for (const word of ['worker', 'hash', 'endpoint', 'manifest', 'RunPod', 'GPU', 'Blob', 'jobb', 'job-id', 'bank-id', 'omfang', 'lipsync']) {
    assert.equal(new RegExp(`\\b${word}\\b`, 'i').test(words.replace(/\b(?:allt|repliker|talbank|succeeded|failed|cancelled|queued|running|waiting|done)\b/g, '')), false, word);
  }
  assert.match(readFileSync(new URL('../../components/admin/dealer-voice-tool.tsx', import.meta.url), 'utf8'),
    /<DealerTal key=\{`tal-\$\{dealer\.id\}`\} workspace=\{workspace\} dealerId=\{dealer\.id\} voiceChanging=\{voiceDirty \|\| voiceBusy\} onRefresh=\{load\} \/>/);
});
