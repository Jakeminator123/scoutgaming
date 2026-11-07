import assert from 'node:assert/strict';
import test from 'node:test';
import { clipSlots } from '../../client/admin/lib/connected-studio.mjs';
import { findSlot, reviewChoices, reviewSpeechTake, saveErrorText, saveSlotStandard, slotTakes, standardBlocker, takeName, uploadToSlot } from '../../components/admin/dealer-slot.mjs';
import { saveVoice, voiceErrorText, voiceFormProblem, voiceFormStart, voiceFromForm } from '../../components/admin/dealer-voice.mjs';
import { movedDealerPage } from '../../components/admin/old-links.mjs';
import { addDealer, createSeedProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { dealerVoiceDraft } from '../../../../packages/presentation/contracts/dealer-voice-catalog.mjs';

// Facket till höger på dealerns sida Klipp (dealer-slot.mjs) och rösten på Röst och persona (dealer-voice.mjs):
// tagningarnas ordning, standarden, talets bedömning, uppladdningen och röstformulärets ord. Allt mot fejkade
// anrop; inget nätverk.
process.env.NEXT_PUBLIC_LAB_BASE_PATH = '/admin-app';
const DEALER = 'nora', VILA = '70000000-0000-4000-8000-000000000001';
const project = () => addDealer(createSeedProject(), DEALER, 'Nora');
const slotOf = (value, inventory, eventId, situation) => clipSlots(value, inventory, DEALER, 'blackjack').find(slot => slot.eventId === eventId && (situation === undefined || slot.situation === situation));
const speechTake = (id, take, language, extra = {}) => ({ id, label: `goodluck_${take}`, dealer: DEALER, available: true, integrity: 'verified', previewUrl: `/admin-app/api/videos/${id}`, contentType: 'video/mp4', sha256: id.padEnd(64, '0').slice(0, 64),
  classification: { dealerId: DEALER, kind: 'speech', eventId: 'speak.goodluck', situation: 'goodluck', role: 'alternative', label: `goodluck_${take}`, playback: 'once',
    notes: `Språk i källan: ${language}. Tagning ${take} enligt källan.`, ...extra } });
const dealTake = (id, label) => ({ id, label, available: true, integrity: 'verified', previewUrl: `/admin-app/api/videos/${id}`, contentType: 'video/mp4',
  classification: { label, dealerId: DEALER, eventId: 'deal.player.left', kind: 'action', role: 'standard', situation: 'box0', playback: 'once', notes: '', compositing: { mode: 'opaque' } } });
const receipt = status => {
  const identity = { dealerId: DEALER, lineId: 'goodluck', takeId: 'goodluck_4', language: 'sv', exactText: 'Lycka till.', videoSha256: 'a'.repeat(64), audioSha256: 'b'.repeat(64), indexSha256: 'c'.repeat(64),
    fps: 25, frameCount: 50, audioDelayMs: 0, entryPose: 'VILA', exitPose: 'VILA', calibrationRevision: 'test-1' };
  const proof = state => ({ status: state, by: 'Granskare', at: '2026-11-07T04:00:00.000Z', identity: { ...identity } });
  return { schemaVersion: 1, ...identity, recording: proof('verified-recording'), review: status === 'pending' ? { status } : proof(status) };
};

test('a slot lists its takes with the highest number first, Swedish before English, and marks the standard', () => {
  const value = project(), inventory = { videos: [speechTake('t1', 1, 'sv'), speechTake('t2en', 2, 'en'), speechTake('t2sv', 2, 'sv'), speechTake('t3', 3, 'en')] };
  const slot = slotOf(value, inventory, 'speak.goodluck');
  assert.ok(slot, 'the speech slot exists');
  assert.equal(findSlot(value, inventory, DEALER, slot.id)?.id, slot.id);
  assert.equal(findSlot(value, inventory, DEALER, 'okänt'), null);
  const takes = slotTakes(value, inventory, DEALER, slot);
  assert.deepEqual(takes.map(row => [row.id, row.take, row.language]), [['t3', 3, 'en'], ['t2sv', 2, 'sv'], ['t2en', 2, 'en'], ['t1', 1, 'sv']]);
  assert.equal(takeName(takes[0]), 'Tagning 3');
  assert.equal(takeName({ take: null, label: 'fil.mp4' }), 'fil.mp4');
  assert.ok(takes.every(row => row.speech && !row.standard), 'speech has its recording and no standard yet');
  assert.equal(reviewChoices(takes[0]), null, 'a take without a receipt cannot be judged');
  assert.deepEqual(slotTakes(value, inventory, DEALER, null), []);
});

test('Sätt som standard saves the project at once through the clip binding; idle reads the base loop length first', async () => {
  let value = project();
  const inventory = { videos: [dealTake('deal-a', 'nora_box1_1'), dealTake('deal-b', 'nora_box1_2')] };
  const slot = slotOf(value, inventory, 'deal.player.left', 'box0');
  const saves = [], client = { save: async next => { saves.push(next); return { ...next, revision: 'r2' }; } };
  let takes = slotTakes(value, inventory, DEALER, slot);
  assert.deepEqual(takes.map(row => row.id), ['deal-b', 'deal-a'], 'take 2 before take 1');
  assert.equal(standardBlocker(inventory, DEALER, slot, takes[0]), '');
  assert.match(standardBlocker(inventory, DEALER, slot, { ...takes[0], id: 'other' }), /hör inte till facket/);
  value = await saveSlotStandard({ client, project: value, inventory, dealerId: DEALER, slot, videoId: 'deal-b' });
  assert.equal(saves.length, 1, 'one save');
  takes = slotTakes(value, inventory, DEALER, slot);
  assert.deepEqual(takes.map(row => [row.id, row.standard]), [['deal-b', true], ['deal-a', false]]);
  await assert.rejects(saveSlotStandard({ client, project: value, inventory, dealerId: DEALER, slot, videoId: 'saknas' }), /hör inte till facket/);

  const idleSlot = slotOf(project(), { videos: [] }, 'idle.ready'), read = [];
  const idle = { videos: [{ ...dealTake(VILA, 'nora_vila'), classification: { ...dealTake(VILA, 'nora_vila').classification, eventId: 'idle.ready', kind: 'idle', situation: idleSlot.situation } }] };
  await saveSlotStandard({ client, project: project(), inventory: idle, dealerId: DEALER, slot: idleSlot, videoId: VILA, readDuration: async url => { read.push(url); return 4000; } });
  assert.deepEqual(read, [`/admin-app/api/videos/${VILA}`]);
  assert.equal(saveErrorText(Object.assign(Error('x'), { statusCode: 409 })), 'Någon annan sparade samtidigt. Läs in igen och försök på nytt.');
  assert.doesNotMatch(saveErrorText(Error('Servern svarade inte. Ditt utkast finns kvar; försök igen.')), /utkast/);
});

test('Godkänn tal, Underkänn and Ta bort bedömning post the exact identity of the played take and answer with the register', async () => {
  const value = project(), pending = speechTake('t4', 4, 'sv', { recordedSpeech: receipt('pending') });
  pending.sha256 = 'a'.repeat(64);
  const inventory = { videos: [pending] }, slot = slotOf(value, inventory, 'speak.goodluck');
  const [take] = slotTakes(value, inventory, DEALER, slot);
  assert.deepEqual(reviewChoices(take), { approve: true, reject: true, clear: false });
  assert.equal(take.review.label, 'Väntar på granskning');
  const calls = [], answers = [{ status: 200, body: { inventory: { videos: [] } } }, { status: 409, body: { code: 'studio_conflict' } }, { status: 403, body: {} }];
  const fetchImpl = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); const answer = answers.shift(); return new Response(JSON.stringify(answer.body), { status: answer.status }); };
  assert.deepEqual(await reviewSpeechTake({ speech: take.speech, dealerId: DEALER, verdict: 'approved', fetchImpl }), { videos: [] });
  assert.equal(calls[0].url, '/admin-app/api/videos/speech-review');
  assert.deepEqual([calls[0].body.id, calls[0].body.dealerId, calls[0].body.lineId, calls[0].body.language, calls[0].body.verdict], ['t4', DEALER, 'goodluck', 'sv', 'approved']);
  await assert.rejects(reviewSpeechTake({ speech: take.speech, dealerId: DEALER, verdict: 'rejected', fetchImpl }), /Filen har ändrats/);
  await assert.rejects(reviewSpeechTake({ speech: take.speech, dealerId: DEALER, verdict: null, fetchImpl }), /Logga in igen/);
  const approved = speechTake('t5', 5, 'sv', { recordedSpeech: receipt('approved') });
  approved.sha256 = 'a'.repeat(64);
  const [done] = slotTakes(value, { videos: [approved] }, DEALER, slot);
  assert.deepEqual(reviewChoices(done), { approve: false, reject: true, clear: true });
});

test('Ladda upp klipp uses the intake path for the slot, with green background preset, and reads the register again', async () => {
  const value = project(), slot = slotOf(value, { videos: [] }, 'deal.player.left', 'box0');
  const catalog = { dealers: [{ id: DEALER, label: 'Nora' }], limits: { maxFiles: 30, maxFileBytes: 134217728 }, provider: { configured: false }, warnings: [],
    slots: [{ id: 'deal.player.left/box0', label: 'Plats 1', eventId: 'deal.player.left', situation: 'box0', kind: 'action', category: 'deal', start: 'VILA', end: 'VILA' }] };
  const reads = [], uploads = [];
  let videoReads = 0;
  const fetchImpl = async url => {
    reads.push(url);
    if (url.endsWith('/api/dealers/import-proposal')) return Response.json(catalog);
    if (url.endsWith('/api/videos')) return Response.json(videoReads++ ? { videos: [dealTake('ny', 'nora_box1_3')] } : { uploadMode: 'private-client-blob' });
    return Response.json({ error: 'unexpected' }, { status: 500 });
  };
  const file = new File([new Uint8Array(64)], 'nora_box1_3.mp4', { type: 'video/mp4' });
  const result = await uploadToSlot({ file, project: value, dealerId: DEALER, slot, fetchImpl,
    upload: async (blob, classification, contentType) => { uploads.push({ name: blob.name, classification, contentType }); return { id: 'ny' }; },
    measure: async () => ({ inventory: null, description: { state: 'ok', summary: 'passar' } }) });
  assert.equal(result.videoId, 'ny');
  assert.deepEqual(result.inventory.videos.map(row => row.id), ['ny']);
  assert.equal(result.fit, '');
  assert.deepEqual(reads, ['/admin-app/api/dealers/import-proposal', '/admin-app/api/videos', '/admin-app/api/videos']);
  assert.equal(uploads.length, 1);
  assert.equal(uploads[0].contentType, 'video/mp4');
  assert.deepEqual([uploads[0].classification.dealerId, uploads[0].classification.eventId, uploads[0].classification.situation], [DEALER, 'deal.player.left', 'box0']);
  assert.equal(uploads[0].classification.compositing.mode, 'green-screen');
  await assert.rejects(uploadToSlot({ file, project: value, dealerId: DEALER, slot: { ...slot, situation: 'box9' }, fetchImpl, upload: () => assert.fail('no upload') }), /tar inte emot filer/);
  await assert.rejects(uploadToSlot({ file: new File([new Uint8Array(64)], 'bild.png'), project: value, dealerId: DEALER, slot, fetchImpl, upload: () => assert.fail('no upload') }));
});

test('old clip map addresses lead to the dealer page that took over the choice', () => {
  assert.equal(movedDealerPage('vera', { flik: 'klipp', panel: 'intake' }), '/admin/dealers/vera');
  assert.equal(movedDealerPage('vera', { flik: 'tal' }), '/admin/dealers/vera/rost');
  assert.equal(movedDealerPage('vera', { flik: 'installningar' }), '/admin/dealers/vera/anvands');
  assert.equal(movedDealerPage('vera v1', { tool: 'import' }), '/admin/dealers/vera%20v1');
  assert.equal(movedDealerPage('vera', { operator: 'north' }), '', 'a query without the clip map choices stays');
  assert.equal(movedDealerPage('vera', {}), '');
});

test('the voice form says which field is missing or wrong, also when the server refuses the voice', () => {
  const start = voiceFormStart({ id: 'nova', label: 'Nova' });
  assert.equal(start.provider, 'elevenlabs', 'ElevenLabs is the preset');
  assert.equal(start.language, 'sv');
  assert.match(start.modelId, /^eleven_/);
  const draft = patch => ({ ...dealerVoiceDraft(null), provider: 'elevenlabs', voiceId: 'AbCdEfGhIjKlMnOpQrSt', modelId: 'eleven_multilingual_v2', language: 'sv', ...patch });
  assert.equal(voiceFormProblem(draft({})), '');
  assert.equal(voiceFormProblem(draft({ provider: '' })), 'Välj röstleverantör.');
  assert.equal(voiceFormProblem(draft({ voiceId: '' })), 'Röst-id saknas.');
  assert.equal(voiceFormProblem(draft({ voiceId: 'kort' })), 'Röst-id för ElevenLabs är 20 bokstäver och siffror.');
  assert.equal(voiceFormProblem(draft({ modelId: '' })), 'Modell saknas.');
  assert.match(voiceFormProblem(draft({ modelId: 'gpt-4' })), /eleven_multilingual_v2/);
  assert.equal(voiceFormProblem(draft({ language: 'svenska' })), 'Språket ska vara två bokstäver, till exempel sv.');
  assert.equal(voiceFormProblem(draft({ customSettings: true, stability: '2' })), 'Stabilitet ska vara ett tal mellan 0 och 1.');
  assert.equal(voiceFormProblem(draft({ provider: 'cartesia', voiceId: 'abc-123', modelId: 'sonic-2' })), '');
  assert.equal(voiceErrorText('studio_dealer_voice_invalid', draft({ voiceId: 'kort' })), 'Röstprofilen godtogs inte: Röst-id för ElevenLabs är 20 bokstäver och siffror.');
  assert.match(voiceErrorText('studio_dealer_voice_invalid', draft({})), /kontrollera röst-id och modell/);
  assert.deepEqual(voiceFromForm(draft({ modelId: ' ' })), { provider: 'elevenlabs', voiceId: 'AbCdEfGhIjKlMnOpQrSt', modelId: 'eleven_multilingual_v2', language: 'sv' }, 'an empty model gets the preset');
});

test('ElevenLabs voices go to the voices route with the revision; a conflict reads the project again and saves once more', async () => {
  const value = { ...project(), revision: 'r1' }, voice = { provider: 'elevenlabs', voiceId: 'AbCdEfGhIjKlMnOpQrSt', modelId: 'eleven_multilingual_v2' };
  const calls = [], answers = [{ status: 409, body: { code: 'studio_conflict' } }, { status: 200, body: { project: { revision: 'r3' } } }];
  const fetchImpl = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); const answer = answers.shift(); return new Response(JSON.stringify(answer.body), { status: answer.status }); };
  const saved = await saveVoice({ project: value, inventory: { videos: [] }, dealerId: DEALER, voice, refresh: async () => ({ revision: 'r2' }), client: { save: () => assert.fail('no project save') }, fetchImpl });
  assert.equal(saved.revision, 'r3');
  assert.deepEqual(calls.map(call => [call.url, call.body.expectedRevision]), [['/admin-app/api/dealers/voice', 'r1'], ['/admin-app/api/dealers/voice', 'r2']]);
  assert.deepEqual(calls[0].body, { dealerId: DEALER, expectedRevision: 'r1', voice });
  const refused = async () => new Response(JSON.stringify({ code: 'studio_dealer_voice_invalid' }), { status: 422 });
  await assert.rejects(saveVoice({ project: value, inventory: { videos: [] }, dealerId: DEALER, voice, client: {}, fetchImpl: refused }), error => error.code === 'studio_dealer_voice_invalid');
  const projectSaves = [];
  await saveVoice({ project: value, inventory: { videos: [] }, dealerId: DEALER, voice: { provider: 'cartesia', voiceId: 'abc-123', modelId: 'sonic-2' },
    client: { save: async next => { projectSaves.push(next); return next; } }, fetchImpl: () => assert.fail('Cartesia is saved in the project') });
  assert.deepEqual(projectSaves[0].dealers.find(row => row.id === DEALER).speechProfile.voice, { provider: 'cartesia', voiceId: 'abc-123', modelId: 'sonic-2' });
});
