import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { clipSlots } from '../../client/admin/lib/connected-studio.mjs';
import { FILMED_BANK_TEXT, busyHold, findSlot, reviewChoices, reviewSpeechTake, saveErrorText, saveSlotStandard, slotBank, slotLocks, slotTakes, standardChoice, takeName, uploadToSlot } from '../../components/admin/dealer-slot.mjs';
import { saveVoice, voiceErrorText, voiceFormProblem, voiceFormStart, voiceFromForm } from '../../components/admin/dealer-voice.mjs';
import { movedDealerPage } from '../../components/admin/old-links.mjs';
import { dealerClipFlow } from '../../components/admin/dealer-clips.mjs';
import { technicalName } from '../../components/admin/take-names.mjs';
import { addDealer, createSeedProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { dealerVoiceDraft } from '../../../../packages/presentation/contracts/dealer-voice-catalog.mjs';
import { jsxRequire } from '../fixtures/jsx-require.mjs';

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
  assert.equal(takeName({ take: null, label: 'fil.mp4' }), 'Tagning', 'aldrig filens namn');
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
  const choose = take => standardChoice({ project: value, inventory, dealerId: DEALER, slot, take, bank: slotBank(value, inventory, DEALER) });
  assert.deepEqual(choose(takes[0]), { code: '', text: '' });
  assert.equal(choose({ ...takes[0], id: 'other' }).code, 'outside');
  assert.match(choose({ ...takes[0], id: 'other' }).text, /hör inte till facket/);
  assert.throws(() => standardChoice({ inventory, dealerId: DEALER, slot, take: takes[0] }), TypeError, 'the project and the bank are required');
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

// Tagningslistan heter som facken i klippkartan (Jakob 8 nov 2026): inga filnamn, inga hashar och inga dealernamn.
// Filens namn och hashen står bara under Tekniska detaljer.
const idleTake = (id, label, situation) => ({ id, label, available: true, integrity: 'verified', previewUrl: `/admin-app/api/videos/${id}`, contentType: 'video/mp4',
  classification: { label: label.split(' · ')[1], dealerId: DEALER, eventId: 'idle.ready', kind: 'idle', role: 'standard', situation, playback: 'once', notes: '', compositing: { mode: 'opaque' } } });
function idleWorkspace() {
  const value = project(), situation = slotOf(value, { videos: [] }, 'idle.ready').situation;
  const inventory = { videos: [idleTake('vila-bas', 'Nora · vila_grundloop_01 · 0a1b2c3d', situation), idleTake('vila-blink', 'Nora · vila_blinkar_01 · 14c1d336', situation),
    idleTake('vila-klia', 'Nora · vila_kliar-huvud_01 · 9f8e7d6c', situation), idleTake('vila-blink-2', 'Nora · vila_blinkar_02 · 55aa66bb', situation),
    idleTake('vila-okand', 'Nora · vila_kliar-huvud_02 · 1234abcd', situation), idleTake('vila-tom', 'Nora · vila_03 · deadbeef', situation)] };
  const variant = (videoId, description) => ({ videoId, durationMs: 3000, automatic: null, use: 'manual', ...(description ? { description } : {}) });
  return { inventory, project: { ...value, dealerIdlePolicies: [{ dealerId: DEALER, policy: { schemaVersion: 1, familyId: `${DEALER}/idle.ready/ready`,
    base: [{ videoId: 'vila-bas', durationMs: 4000, weight: 100 }],
    variants: [variant('vila-blink', 'Blinkar lugnt'), variant('vila-klia', 'Kliar sig i huvudet: när spelaren undrar'), variant('vila-blink-2', 'Blinkar lugnt'), variant('vila-okand')] } }] } };
}

test('the take list uses the names the slot matches on, never the file name or hash', () => {
  const { project: value, inventory } = idleWorkspace(), slot = slotOf(value, inventory, 'idle.ready');
  const takes = slotTakes(value, inventory, DEALER, slot), name = id => takeName(takes.find(row => row.id === id));
  assert.equal(name('vila-bas'), 'Grundloop');
  assert.equal(name('vila-klia'), 'Kliar sig i huvudet', 'the description before the colon');
  assert.deepEqual([name('vila-blink'), name('vila-blink-2')].sort(), ['Blinkar lugnt · 1', 'Blinkar lugnt · 2'], 'two equal names get a running number');
  assert.equal(name('vila-okand'), 'Kliar sig', 'without a description: the behaviour the name suggests');
  assert.equal(name('vila-tom'), 'Viloklipp', 'outside the schedule and without a behaviour word: the slot');
  for (const take of takes) assert.doesNotMatch(takeName(take), /Nora|vila_|[0-9a-f]{8}|\.mp4/, takeName(take));
  assert.equal(takes.find(row => row.id === 'vila-blink').label, 'Nora · vila_blinkar_01 · 14c1d336', 'the file name stays for Tekniska detaljer');

  const deal = { videos: [dealTake('deal-a', 'Nora · nora_box1 · 14c1d336'), dealTake('deal-b', 'nora_box1_2')] }, seat = slotOf(project(), deal, 'deal.player.left', 'box0');
  assert.deepEqual(slotTakes(project(), deal, DEALER, seat).map(takeName), ['Tagning 2', 'Plats 1'], 'a take without a number is named after the slot');
  const named = { ...project(), clipLabels: { 'deal-a': 'Lugn giv', 'deal-b': 'nora_box1_2.mp4' } };
  assert.deepEqual(slotTakes(named, deal, DEALER, seat).map(takeName), ['Tagning 2', 'Lugn giv'], 'a written name is used, a file name is not');
});

test('the slot panel lists the names and keeps the file name and hash under Tekniska detaljer', () => {
  const require = createRequire(import.meta.url), React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
  const { DealerSlotPanel } = jsxRequire(import.meta.url, {
    '../../client/admin/components/studio/clip-delete-action': { ClipDeleteAction: () => null },
    './tool-surface': { ToolSurface: ({ children }) => children },
  })('../../components/admin/dealer-slot-panel.tsx');
  const { project: value, inventory } = idleWorkspace(), slot = slotOf(value, inventory, 'idle.ready');
  const row = { key: `${slot.id}#variation-0`, slotId: slot.id, part: 'variant', label: 'Blinkar lugnt', when: 'Spelas bara vid prov.', clip: null, required: false, stepId: 'wait', step: 'Vila', color: '#fff' };
  const html = renderToStaticMarkup(React.createElement(DealerSlotPanel, { row, nav: null, dealerId: DEALER, workspace: { project: value, inventory, catalog: null }, locked: false,
    holdBusy: () => () => {}, pageBusy: false, onProject() {}, onInventory() {}, onReload() {} }));
  const list = html.slice(html.indexOf('aria-label="Tagningar i facket"'), html.indexOf('</section>', html.indexOf('aria-label="Tagningar i facket"')));
  assert.match(list, /Grundloop/); assert.match(list, /Kliar sig i huvudet/);
  assert.doesNotMatch(list, /0a1b2c3d|14c1d336|vila_|Nora/, 'no file name, hash or dealer name in the list');
  const details = html.slice(html.indexOf('<details class="tech"'));
  assert.match(details, /Tekniska detaljer/); assert.match(details, /Nora · vila_grundloop_01 · 0a1b2c3d/, 'the shown take: file name and hash under Tekniska detaljer');
});

// Granskningen av #1192: en namnfunktion för kartan och listan, smalare filnamnsregel och tagningsnummer i stället för plats.
const mapNames = (value, inventory) => Object.fromEntries(dealerClipFlow(value, inventory, DEALER).find(step => step.id === 'wait').clips.filter(row => row.clip).map(row => [row.clip.id, row.label]));
const listNames = (value, inventory) => Object.fromEntries(slotTakes(value, inventory, DEALER, slotOf(value, inventory, 'idle.ready')).map(row => [row.id, takeName(row)]));

test('the clip map and the take list give every rest clip the same name', () => {
  const { project: value, inventory } = idleWorkspace();
  const named = { ...value, clipLabels: { 'vila-klia': 'Kliar sig försiktigt' } };
  const map = mapNames(named, inventory), list = listNames(named, inventory);
  assert.deepEqual([map['vila-blink'], map['vila-blink-2']], ['Blinkar lugnt · 1', 'Blinkar lugnt · 2'], 'two equal names are numbered in the map too');
  assert.equal(map['vila-klia'], 'Kliar sig försiktigt', 'a written name shows in the map as in the list');
  for (const [id, label] of Object.entries(map)) assert.equal(list[id], label, id);
  // Utan läsbart schema: det kopplade klippet heter Grundloop på båda ställena.
  const loose = structuredClone(value); delete loose.dealerIdlePolicies;
  const line = loose.lines.find(row => row.dealerId === DEALER && row.eventId === 'idle.ready');
  line.variants.find(row => row.id === line.baselineVariantId).videoGenerationId = 'vila-blink';
  const bound = Object.entries(mapNames(loose, inventory));
  assert.ok(bound.length >= 1);
  for (const [id, label] of bound) { assert.equal(label, 'Grundloop'); assert.equal(listNames(loose, inventory)[id], 'Grundloop'); }
});

test('a written name is kept unless it is a file name, a hash or the dealer', () => {
  for (const ok of ['Giv/Visa', 'Lugn giv v1.25', 'Tempo 1.5x', 'Acceded', 'Blinkar 2']) assert.equal(technicalName(ok, 'Nora'), false, ok);
  for (const bad of ['nora_box1_2.mp4', 'vila_blinkar_01', 'Blink 14c1d336', 'klipp.webm', 'Nora ler']) assert.equal(technicalName(bad, 'Nora'), true, bad);
  const deal = { videos: [dealTake('deal-a', 'nora_box1_1'), dealTake('deal-b', 'nora_box1_2')] }, seat = slotOf(project(), deal, 'deal.player.left', 'box0');
  assert.deepEqual(slotTakes({ ...project(), clipLabels: { 'deal-a': 'Giv/Visa', 'deal-b': 'Lugn giv v1.25' } }, deal, DEALER, seat).map(takeName), ['Lugn giv v1.25', 'Giv/Visa']);
});

test('rest takes outside the schedule are numbered by their take, so an upload does not rename them', () => {
  const { project: value, inventory } = idleWorkspace(), situation = slotOf(value, inventory, 'idle.ready').situation;
  const extra = [idleTake('vila-x3', 'Nora · vila_03 · 0b0b0b0b', situation), idleTake('vila-x5', 'Nora · vila_05 · 0c0c0c0c', situation)];
  const before = listNames(value, { videos: [...inventory.videos.filter(row => row.id !== 'vila-tom'), ...extra] });
  assert.deepEqual([before['vila-x3'], before['vila-x5']], ['Viloklipp · 3', 'Viloklipp · 5']);
  const after = listNames(value, { videos: [...inventory.videos.filter(row => row.id !== 'vila-tom'), ...extra, idleTake('vila-x4', 'Nora · vila_04 · 0d0d0d0d', situation)] });
  assert.deepEqual([after['vila-x3'], after['vila-x4'], after['vila-x5']], ['Viloklipp · 3', 'Viloklipp · 4', 'Viloklipp · 5']);
});

// Granskningen av körregeln (#1199): upptagenheten räknas, och facket låses medan körregeln sparas.
test('busy holds are counted, so the first save to finish does not release an upload that is still running', () => {
  let count = 0;
  const hold = busyHold(update => { count = update(count); });
  const save = hold(), upload = hold();
  assert.equal(count, 2);
  save(); save();
  assert.equal(count, 1, 'a release counts down once, however often it is called');
  upload();
  assert.equal(count, 0);
});

test('the slot locks its actions and take switching while the rule saves, and a save left running from another slot locks the new one', () => {
  const slot = { id: 'idle' }, base = { locked: false, working: '', ruleSaving: false, deleting: false, pageBusy: false, slot };
  assert.deepEqual(slotLocks(base), { disabled: false, deleteDisabled: false, switchDisabled: false });
  assert.deepEqual(slotLocks({ ...base, ruleSaving: true, pageBusy: true }), { disabled: true, deleteDisabled: true, switchDisabled: true }, 'the rule save locks everything');
  assert.deepEqual(slotLocks({ ...base, working: 'Laddar upp…', pageBusy: true }), { disabled: true, deleteDisabled: true, switchDisabled: true });
  assert.deepEqual(slotLocks({ ...base, deleting: true, pageBusy: true }), { disabled: true, deleteDisabled: false, switchDisabled: true }, 'the deletion keeps its own dialog');
  assert.deepEqual(slotLocks({ ...base, pageBusy: true }), { disabled: true, deleteDisabled: true, switchDisabled: true }, 'a save still running from a closed slot');
  assert.deepEqual(slotLocks({ ...base, locked: true }), { disabled: true, deleteDisabled: true, switchDisabled: false }, 'publishing does not stop looking at takes');
  assert.equal(slotLocks({ ...base, slot: null }).disabled, true);
});

test('the slot panel hands the rule card its hold and locks the take buttons while the page is busy', () => {
  const require = createRequire(import.meta.url), React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
  const cards = [];
  const { DealerSlotPanel } = jsxRequire(import.meta.url, {
    '../../client/admin/components/studio/clip-delete-action': { ClipDeleteAction: () => null },
    './tool-surface': { ToolSurface: ({ children }) => children },
    './dealer-clip-rule-card': { DealerClipRule: props => { cards.push(props); return null; } },
  })('../../components/admin/dealer-slot-panel.tsx');
  const { project: value, inventory } = idleWorkspace(), slot = slotOf(value, inventory, 'idle.ready');
  const row = { key: `${slot.id}#variation-0`, slotId: slot.id, part: 'variant', label: 'Blinkar lugnt', when: '', clip: null, required: false, stepId: 'wait', step: 'Vila', color: '#fff' };
  let held = 0;
  const holdBusy = () => { held++; return () => { held--; }; };
  const render = pageBusy => renderToStaticMarkup(React.createElement(DealerSlotPanel, { row, nav: null, dealerId: DEALER, workspace: { project: value, inventory, catalog: null },
    locked: false, holdBusy, pageBusy, onProject() {}, onInventory() {}, onReload() {} }));
  assert.doesNotMatch(render(false), /class="clip-take"[^>]*disabled/);
  assert.match(render(true), /class="clip-take"[^>]*disabled=""/, 'a save from another slot locks switching takes');
  const card = cards.at(-1);
  assert.equal(card.disabled, true);
  const release = card.hold();
  assert.equal(held, 1, 'the rule save holds the page');
  release(); release();
  assert.equal(held, 0, 'and releases it once');
});

// En filmad givbank (Standard 2: Maud, Vera …): spelservern väljer tagning efter händernas läge. Sätt som standard kopplade
// förut om hela banken och sa "Tagningen är standard i facket" fast standarden stod kvar (8 nov 2026); nu säger facket varför,
// per tagning: ett uppladdat klipp i samma fack kan fortfarande bli standard.
test('a filmed deal bank has no standard to change, take by take; an uploaded clip in the same slot can still become standard', async () => {
  const { nativeRoomMaterialFixture } = await import('../../../../test/fixtures/native-room-game-material.mjs');
  const { project: value, records } = nativeRoomMaterialFixture({ dealerId: 'dragan', capture: false });
  const own = { ...dealTake('deal-own', 'dragan_box1_9'), sha256: 'e'.repeat(64), classification: { ...dealTake('deal-own', 'dragan_box1_9').classification, dealerId: 'dragan' } };
  const inventory = { videos: [...records.map(row => ({ ...row, dealer: 'dragan', available: true, integrity: 'verified', bytes: row.size, previewUrl: `/admin-app/api/videos/${row.id}` })), own], families: [] };
  const slot = clipSlots(value, inventory, 'dragan', 'blackjack').find(row => row.eventId === 'deal.player.left' && row.situation === 'box0');
  assert.ok(slot, 'the deal slot exists');
  const bank = slotBank(value, inventory, 'dragan'), takes = slotTakes(value, inventory, 'dragan', slot);
  assert.equal(bank.error, '');
  assert.ok(takes.length > 2, 'the bank has several takes for the seat, and the uploaded clip is one more');
  const choose = take => standardChoice({ project: value, inventory, dealerId: 'dragan', slot, take, bank });
  for (const take of takes.filter(row => row.id !== 'deal-own')) assert.deepEqual(choose(take), { code: 'filmed-bank', text: FILMED_BANK_TEXT }, 'also the standard take');
  assert.equal(choose(takes.find(row => row.id === 'deal-own')).code, '', 'the uploaded clip keeps Sätt som standard');
  const idle = clipSlots(value, inventory, 'dragan', 'blackjack').find(row => row.eventId === 'idle.ready');
  const idleTakes = slotTakes(value, inventory, 'dragan', idle);
  assert.ok(idleTakes.every(take => standardChoice({ project: value, inventory, dealerId: 'dragan', slot: idle, take, bank }).code !== 'filmed-bank'), 'the idle slot keeps its own standard');
  assert.deepEqual(slotBank(project(), { videos: [] }, DEALER), { shas: new Set(), error: '' }, 'a dealer without a filmed profile has no bank');
});

test('a filmed profile that cannot be read shows its error instead of a button that would fail', () => {
  const value = project(), inventory = { videos: [dealTake('deal-a', 'nora_box1_1'), dealTake('deal-b', 'nora_box1_2')] };
  const slot = slotOf(value, inventory, 'deal.player.left', 'box0'), take = slotTakes(value, inventory, DEALER, slot)[0];
  const choice = standardChoice({ project: value, inventory, dealerId: DEALER, slot, take, bank: { shas: new Set(), error: 'Profilen saknar tagningar.' } });
  assert.deepEqual(choice, { code: 'bank-unreadable', text: 'Dealerns filmbank kunde inte läsas: Profilen saknar tagningar.' });
});

// Ett beteendeklipp i vilan kunde väljas som grundloop och gav då vilans tekniska fel (8 nov 2026); nu säger facket varför.
// Familjefacket läser project.idlePolicy, som bindClip gör för det.
test('a behaviour clip in the idle cannot become the base loop, in the dealer’s own idle and in a family slot', () => {
  const { project: value, inventory } = idleWorkspace(), slot = slotOf(value, inventory, 'idle.ready');
  const takes = slotTakes(value, inventory, DEALER, slot), take = id => takes.find(row => row.id === id);
  const choose = (id, current = value, currentSlot = slot, list = takes) => standardChoice({ project: current, inventory: currentInventory ?? inventory, dealerId: DEALER, slot: currentSlot, take: list.find(row => row.id === id), bank: { shas: new Set(), error: '' } });
  let currentInventory = null;
  assert.equal(choose('vila-blink').code, 'behaviour-clip');
  assert.match(choose('vila-blink').text, /beteendeklipp/);
  assert.equal(choose('vila-tom').code, '');
  const pool = structuredClone(value); pool.dealerIdlePolicies[0].policy.base.push({ videoId: 'vila-okand-bas', durationMs: 4000, weight: 50 });
  assert.equal(choose('vila-tom', pool).code, 'base-pool', 'several base loops are chosen among, not replaced');
  // Familjefacket: samma klipp, men vilan står i project.idlePolicy.
  currentInventory = { ...inventory, videos: inventory.videos.map(row => ({ ...row, familyId: 'fam-vila' })),
    families: [{ id: 'fam-vila', dealerId: DEALER, eventId: 'idle.ready', situation: slot.situation, standardIds: ['vila-bas', 'vila-tom'], variantIds: ['vila-blink'] }] };
  const familyProject = { ...value, dealerIdlePolicies: [], idlePolicy: structuredClone(value.dealerIdlePolicies[0].policy) };
  const familySlot = slotOf(familyProject, currentInventory, 'idle.ready');
  assert.ok(familySlot.family, 'the slot is a family slot');
  const familyTakes = slotTakes(familyProject, currentInventory, DEALER, familySlot);
  assert.equal(choose('vila-blink', familyProject, familySlot, familyTakes).code, 'behaviour-clip');
  assert.equal(choose('vila-tom', familyProject, familySlot, familyTakes).code, '');
});
