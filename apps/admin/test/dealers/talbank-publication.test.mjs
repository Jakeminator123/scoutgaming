// Talbanken (dealers[].movingSpeech) publiceras aldrig: varken de frysta dealerraderna i operatörspaketen, paketet självt,
// bolagets materialsammanslagning (operator-material-merge) eller projektets bindningskontroll (studio-project-bindings) bär
// fältet vidare, och ett paket som ändå bär det nekas. Ledarens villkor 1 i DESIGN-PR2-PR3 (8 nov 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDealer, createSeedProject, defaultPresentationLane, validateProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { buildPresentationPackage, validatePresentationPackage } from '../../../../packages/presentation/contracts/presentation-layers.mjs';
import { encodePresentationPackage } from '../../../../packages/presentation/server/presentation-package.mjs';
import { captureFrozenRegisteredDealers, validateFrozenRegisteredDealers } from '../../../../packages/presentation/server/frozen-dealer-idle.mjs';
import { mergeOperatorMaterials } from '../../../../packages/presentation/server/operator-material-merge.mjs';
import { createStudioProjectBindings } from '../../../../packages/presentation/server/studio-project-bindings.mjs';
import { carryServerOwnedMovingSpeech, movingEndpointRegistration, validateDealerMovingEndpoint, validateDealerMovingSpeech, withDealerMovingEndpoint, withDealerMovingSpeech } from '../../../../packages/studio-registry/server/moving-speech-registration.mjs';

const IDLE = '00000000-0000-4000-8000-000000000001';
const movingSpeech = dealerId => ({ schemaVersion: 1, record: { provider: 'vercel-blob', contentType: 'application/json', size: 900, sha256: 'a'.repeat(64),
  pathname: `croupier/media/dealers/${dealerId}/runtime/moving-bank/11111111-1111-4111-8111-111111111111/${'a'.repeat(64)}.json` },
bankHash: 'b'.repeat(64), sourceSetSha256: 'c'.repeat(64), enabled: true, jobId: null, builtAtMs: 1 });

function fixture() {
  let project = addDealer(createSeedProject(), 'linnea', 'Linnea');
  const record = { id: IDLE, sha256: 'd'.repeat(64), size: 4096, contentType: 'video/mp4', pathname: `croupier/media/dealers/linnea/review/uploads/${IDLE}/${'d'.repeat(64)}.mp4`,
    classification: { dealerId: 'linnea', eventId: 'idle.ready', kind: 'idle', role: 'standard', situation: '', label: 'Linneas grundloop', notes: '', playback: 'once',
      compositing: { mode: 'green-screen', threshold: .23, softness: .15, despill: 0 } } };
  const line = project.lines.find(row => row.dealerId === 'linnea' && row.eventId === 'idle.ready');
  line.variants.find(row => row.id === line.baselineVariantId).videoGenerationId = IDLE;
  const lane = defaultPresentationLane('linnea'); lane.id = 'linnea-rum'; lane.label = 'Linneas rum';
  lane.dealers = ['linnea']; lane.layers.dealer = { enabled: true, default: 'linnea', allowed: ['linnea'] };
  project.lanes = [lane];
  project = withDealerMovingSpeech(validateProject(project), 'linnea', movingSpeech('linnea'));
  const video = { id: IDLE, dealer: 'linnea', sha256: record.sha256, bytes: record.size, classification: structuredClone(record.classification), available: true, integrity: 'verified' };
  return { project, selectedLaneIds: [lane.id], inventory: { videos: [video], families: [] },
    mediaRows: [{ ...record, revision: 'media-1', updatedAt: '2026-11-09T00:00:00.000Z' }], requiredIdleDealerIds: ['linnea'] };
}

test('the saved project accepts the talbank on an active dealer and only in its own folder', () => {
  const { project } = fixture();
  assert.deepEqual(validateProject(project).dealers.find(row => row.id === 'linnea').movingSpeech, movingSpeech('linnea'));
  for (const change of [value => { value.record.pathname = value.record.pathname.replace('/linnea/', '/astrid/'); }, value => { value.enabled = 'ja'; },
    value => { value.extra = 1; }, value => { value.record.contentType = 'application/octet-stream'; }, value => { value.schemaVersion = 2; }, value => { value.jobId = 'x'; }]) {
    const value = movingSpeech('linnea'); change(value);
    assert.throws(() => validateDealerMovingSpeech(value, { dealerId: 'linnea' }));
    const draft = structuredClone(project); draft.dealers.find(row => row.id === 'linnea').movingSpeech = value;
    assert.throws(() => validateProject(draft), /talbank/);
  }
});

test('frozen dealer rows, the package and the operator material merge never carry the talbank', () => {
  const input = fixture();
  const { registeredDealers } = captureFrozenRegisteredDealers(input);
  assert.equal(registeredDealers.length, 1);
  assert.equal(Object.hasOwn(registeredDealers[0], 'movingSpeech'), false);
  const pack = buildPresentationPackage(input.project, input.selectedLaneIds, [], { registeredDealers });
  const encoded = JSON.stringify(encodePresentationPackage(pack));
  for (const word of ['movingSpeech', 'moving-bank', 'b'.repeat(64)]) assert.equal(encoded.includes(word), false, word);
  const merged = mergeOperatorMaterials({ presentation: pack, materials: [], rooms: [], tableFits: () => ({ ok: true }) });
  assert.equal(JSON.stringify(merged.presentation).includes('movingSpeech'), false);
  // A row or package that carries it anyway is refused (exact dealer rows).
  const forged = [{ ...registeredDealers[0], movingSpeech: movingSpeech('linnea') }];
  assert.throws(() => validateFrozenRegisteredDealers(forged, { dealerIds: ['linnea'] }));
  assert.throws(() => validatePresentationPackage({ ...structuredClone(pack), registeredDealers: forged }));
  assert.throws(() => mergeOperatorMaterials({ presentation: { ...structuredClone(pack), registeredDealers: forged }, materials: [], rooms: [], tableFits: () => ({ ok: true }) }));
});

test('the server binding check accepts a project with a talbank and returns nothing to publish', async () => {
  const input = fixture();
  const verify = createStudioProjectBindings({ videoRegistry: async () => input.inventory });
  assert.equal(await verify(input.project), undefined);
});

test('a client draft cannot add, change or drop the talbank; an archived dealer keeps its own', () => {
  const { project } = fixture();
  const stripped = structuredClone(project); delete stripped.dealers.find(row => row.id === 'linnea').movingSpeech;
  assert.deepEqual(carryServerOwnedMovingSpeech(stripped, project).dealers.find(row => row.id === 'linnea').movingSpeech, movingSpeech('linnea'));
  for (const change of [draft => { draft.dealers.find(row => row.id === 'linnea').movingSpeech.enabled = false; },
    draft => { draft.dealers.find(row => row.id === 'astrid').movingSpeech = movingSpeech('astrid'); }]) {
    const draft = structuredClone(project); change(draft);
    assert.throws(() => carryServerOwnedMovingSpeech(draft, project), error => error.code === 'studio_moving_speech_server_owned' && error.statusCode === 409);
  }
  const archived = structuredClone(stripped);
  archived.dealers = archived.dealers.filter(row => row.id !== 'linnea');
  archived.dealerTrash = [{ dealer: { id: 'linnea', label: 'Linnea' } }];
  assert.deepEqual(carryServerOwnedMovingSpeech(archived, project).dealerTrash[0].dealer.movingSpeech, movingSpeech('linnea'));
});

// Dealerns GPU-plats (dealers[].movingEndpoint, 11 nov 2026) följer talbankens regler: serverägd och aldrig publicerad.
const movingEndpoint = (overrides = {}) => ({ schemaVersion: 1, endpointId: 'endpointlinnea1', templateId: 'templatelinnea1', jobId: '11111111-1111-4111-8111-111111111111', createdAtMs: 5, ...overrides });

test('the saved project accepts the GPU endpoint on an active dealer, in its exact form only', () => {
  const project = withDealerMovingEndpoint(fixture().project, 'linnea', movingEndpoint());
  assert.deepEqual(validateProject(project).dealers.find(row => row.id === 'linnea').movingEndpoint, movingEndpoint());
  assert.deepEqual(movingEndpointRegistration({ endpointId: 'endpointlinnea1', createdAtMs: 5 }), movingEndpoint({ templateId: null, jobId: null }));
  for (const change of [value => { value.endpointId = 'Endpoint'; }, value => { value.endpointId = 'short'; }, value => { value.templateId = undefined; }, value => { value.templateId = 'x'; },
    value => { value.jobId = 'x'; }, value => { value.createdAtMs = 1.5; }, value => { value.schemaVersion = 2; }, value => { value.releaseDigest = 'a'.repeat(64); }, value => { delete value.jobId; }]) {
    const value = movingEndpoint(); change(value);
    assert.throws(() => validateDealerMovingEndpoint(value), error => error.code === 'studio_moving_endpoint_invalid' && error.statusCode === 422);
    const draft = structuredClone(project); draft.dealers.find(row => row.id === 'linnea').movingEndpoint = value;
    assert.throws(() => validateProject(draft), /GPU-plats/);
  }
  assert.throws(() => withDealerMovingEndpoint(project, 'nobody', movingEndpoint()), error => error.code === 'studio_dealer_not_found' && error.statusCode === 404);
});

test('frozen dealer rows, the package and the operator material merge never carry the GPU endpoint', () => {
  const input = fixture();
  input.project = withDealerMovingEndpoint(input.project, 'linnea', movingEndpoint());
  const { registeredDealers } = captureFrozenRegisteredDealers(input);
  assert.equal(Object.hasOwn(registeredDealers[0], 'movingEndpoint'), false);
  const pack = buildPresentationPackage(input.project, input.selectedLaneIds, [], { registeredDealers });
  const encoded = JSON.stringify(encodePresentationPackage(pack));
  for (const word of ['movingEndpoint', 'endpointlinnea1', 'templatelinnea1']) assert.equal(encoded.includes(word), false, word);
  const merged = mergeOperatorMaterials({ presentation: pack, materials: [], rooms: [], tableFits: () => ({ ok: true }) });
  assert.equal(JSON.stringify(merged.presentation).includes('movingEndpoint'), false);
  const forged = [{ ...registeredDealers[0], movingEndpoint: movingEndpoint() }];
  assert.throws(() => validateFrozenRegisteredDealers(forged, { dealerIds: ['linnea'] }));
  assert.throws(() => validatePresentationPackage({ ...structuredClone(pack), registeredDealers: forged }));
});

test('a client draft cannot add, change or drop the GPU endpoint, with or without the talbank beside it', () => {
  const project = withDealerMovingEndpoint(fixture().project, 'linnea', movingEndpoint());
  const stripped = structuredClone(project);
  const row = stripped.dealers.find(dealer => dealer.id === 'linnea'); delete row.movingEndpoint; delete row.movingSpeech;
  const carried = carryServerOwnedMovingSpeech(stripped, project).dealers.find(dealer => dealer.id === 'linnea');
  assert.deepEqual([carried.movingEndpoint, carried.movingSpeech], [movingEndpoint(), movingSpeech('linnea')]);
  // An unchanged copy passes; any other value, or the field on a dealer who has none saved, is refused.
  assert.deepEqual(carryServerOwnedMovingSpeech(structuredClone(project), project), project);
  for (const change of [draft => { draft.dealers.find(dealer => dealer.id === 'linnea').movingEndpoint.endpointId = 'endpointother01'; },
    draft => { draft.dealers.find(dealer => dealer.id === 'linnea').movingEndpoint = null; },
    draft => { draft.dealers.find(dealer => dealer.id === 'astrid').movingEndpoint = movingEndpoint(); }]) {
    const draft = structuredClone(project); change(draft);
    assert.throws(() => carryServerOwnedMovingSpeech(draft, project), error => error.code === 'studio_moving_speech_server_owned' && error.statusCode === 409);
  }
  const archived = structuredClone(stripped);
  archived.dealers = archived.dealers.filter(dealer => dealer.id !== 'linnea');
  archived.dealerTrash = [{ dealer: { id: 'linnea', label: 'Linnea' } }];
  assert.deepEqual(carryServerOwnedMovingSpeech(archived, project).dealerTrash[0].dealer.movingEndpoint, movingEndpoint());
});
