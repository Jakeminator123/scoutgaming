// Får använda (company-allowed.mjs, company-allowed-flow.mjs): listornas läge och räkning, märkena, att en dealer som ett
// spelbord har står kvar, att en ibockad dealer får en scen, sparningen med konflikt och att bara bibliotekets material visas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { laneWithTableStandard, tableStandardFor } from '../../../../packages/presentation/contracts/table-standard.mjs';
import { addDealer, createSeedProject, defaultPresentationLane, validateProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { layerAssetPath } from '../../../../packages/presentation/contracts/presentation-layers.mjs';
import { NORDIC_J3_MANIFEST, STANDARD_J3_MANIFEST, tableAssetFor } from '../fixtures/table-standard-manifests.mjs';
import { allowedModel, dealerScene } from '../../components/admin/company-allowed.mjs';
import { allowedView, createCompanyAllowed, genitive, notOfferedLines, planLanes, sliceOf } from '../../components/admin/company-allowed-flow.mjs';

const OLIVE = '22222222-2222-4222-8222-222222222222', NORDIC = '44444444-4444-4444-8444-444444444444';
const HALL = '55555555-5555-4555-8555-555555555555', SMALL = '77777777-7777-4777-8777-777777777777', FILM = '88888888-8888-4888-8888-888888888888';
const FOREIGN = 'abababab-abab-4bab-8bab-abababababab';
const sha = id => id.replaceAll('-', '').padEnd(64, 'a').slice(0, 64);
const asset = (id, role, label, extra = {}) => {
  const row = { schemaVersion: 1, id, role, label, sha256: sha(id), size: 1000, contentType: 'image/webp', width: 1920, height: 1080, ...extra };
  return { ...row, pathname: layerAssetPath(row) };
};
const manifests = [STANDARD_J3_MANIFEST, NORDIC_J3_MANIFEST];

// Orbit har två scener med samma plats (Olivbordet och Nordiska bordet mätta där); Nova en egen scen där bordet står annorlunda;
// Kevin ingen scen alls. Biblioteket har också en film, en lobbybild, en detalj och ett ljud, som inte är bakgrunder eller bord.
function project() {
  let value = validateProject({ ...addDealer(addDealer(addDealer(createSeedProject(), 'orbit', 'Orbit'), 'nova', 'Nova'), 'kevin', 'Kevin'), lanes: [], layerAssets: [
    tableAssetFor(STANDARD_J3_MANIFEST, OLIVE, 'Olivbordet'), tableAssetFor(NORDIC_J3_MANIFEST, NORDIC, 'Nordiska bordet (V3, placering)'),
    asset(HALL, 'background', 'Hall'), asset(SMALL, 'background', 'Loungen', { width: 1280, height: 720 }),
    asset(FILM, 'background', 'Rörelse', { contentType: 'video/mp4' }), asset('11111111-1111-4111-8111-111111111111', 'portrait', 'Lobbybild'),
    asset('33333333-3333-4333-8333-333333333333', 'detail', 'Sko', { width: 400, height: 300 })] });
  const scene = (id, dealerId, tableId) => {
    const lane = defaultPresentationLane(dealerId); lane.id = id; lane.label = id;
    lane.layers.background = { ...lane.layers.background, enabled: true, mode: 'image', default: HALL, allowed: [HALL] };
    value = { ...value, lanes: [...value.lanes, lane] };
    const standard = { ...tableStandardFor({ dealerId, project: value, manifests }), tableId };
    const next = laneWithTableStandard({ project: value, compositionId: id, dealerId, standard, mode: 'reset', tableId });
    assert.equal(next.reason, null);
    value = { ...value, lanes: value.lanes.map(row => row.id === id ? next.lane : row) };
  };
  scene('salong', 'orbit', OLIVE); scene('terrass', 'orbit', NORDIC); scene('nova-scen', 'nova', OLIVE);
  value.lanes.find(lane => lane.id === 'nova-scen').composition.desktop.table.y += .01;
  return validateProject(value);
}
const allow = (extra = {}) => ({ dealer: true, tableAsset: false, background: false, language: false, limit: false, pause: true, ...extra });
const view = (extra = {}) => ({ allow: allow(), adjustable: { dealer: true, tableAsset: false, background: false }, limitPresets: [], languages: ['en', 'sv'],
  options: { limitPresets: ['casual', 'prive', 'high'], languages: ['en', 'sv'] },
  current: { dealers: ['orbit'], backgrounds: [HALL, FOREIGN], tables: [OLIVE] }, source: { dealers: 'derived', backgrounds: 'derived', tables: 'derived', limitPresets: 'derived' }, ...extra });
function catalog(saved, { operator = {}, rooms } = {}) {
  return { source: 'registered', administration: {
    operators: [{ id: 'north', slug: 'north', name: 'Norr', status: 'active', archivedAt: null, packageRevision: 3, packageLanes: ['salong'], assignment: view(), ...operator },
      { id: 'south', slug: 'south', name: 'Söder', status: 'active', archivedAt: null, packageRevision: 9, packageLanes: ['nova-scen'], assignment: view() }],
    dealers: saved.dealers.filter(row => row.id !== 'astrid').map(row => ({ id: row.id, name: row.label, archived: false })),
    compositions: saved.lanes.map(lane => ({ id: lane.id, name: lane.label, dealerIds: [...lane.layers.dealer.allowed], defaultDealerId: lane.layers.dealer.default })),
    rooms: rooms ?? [{ id: 'norr-a', name: 'Norr A', operatorId: 'north', compositionId: 'salong', dealerId: 'orbit', state: 'live', published: true },
      { id: 'gammal', name: 'Gammal', operatorId: 'north', compositionId: 'nova-scen', dealerId: 'nova', state: 'archived', published: true },
      { id: 'soder', name: 'Söder 1', operatorId: 'south', compositionId: 'nova-scen', dealerId: 'nova', state: 'live', published: true }] } };
}
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
function server({ posts = [], reads = [], gets = {} } = {}) {
  const sent = [];
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? 'GET', path = String(url);
    sent.push({ method, path, body: init.body ? JSON.parse(init.body) : null });
    if (method === 'POST') { const next = posts.shift(); assert.ok(next, `no reply for POST ${path}`); return next(JSON.parse(init.body)); }
    if (gets[path]) return gets[path]();
    const next = reads.shift(); assert.ok(next, `no reply for GET ${path}`); return next();
  };
  return { sent, fetchImpl, posts: () => sent.filter(row => row.method === 'POST') };
}
const setup = (options = {}) => {
  const saved = project(), administration = catalog(saved, options).administration, company = administration.operators[0];
  return { saved, administration, model: allowedModel({ administration, project: saved, company }), slice: sliceOf(administration, 'north') };
};
const receipt = (body, extra = {}) => json({ ok: true, operatorId: 'north', lanes: body.lanes, packageRevision: body.expectedPackageRevision + 1,
  assignment: { allow: body.assignment.allow, limitPresets: body.assignment.limitPresets, languages: body.assignment.languages,
    lists: { dealers: body.assignment.dealers, backgrounds: body.assignment.backgrounds, tables: body.assignment.tables } }, ...extra });

test('only the library\'s images are listed: no film, lobby media, detail or another company\'s material', () => {
  const { model } = setup();
  assert.deepEqual(model.dealers.map(row => [row.id, row.scene]), [['kevin', null], ['nova', 'nova-scen'], ['orbit', 'salong']]);
  assert.deepEqual(model.backgrounds.map(row => [row.name, row.small]), [['Hall', false], ['Loungen', true]]);
  assert.deepEqual(model.tables.map(row => row.name), ['Nordiska bordet', 'Olivbordet'], 'the name loses its technical mark');
  assert.ok(model.backgrounds.every(row => row.image === `/admin-app/api/layer-assets/${row.id}/preview`));
});

test('a table fits a dealer by the publication\'s own placement rule, and a dealer without a scene is not counted', () => {
  const { model } = setup(), fits = id => model.tables.find(row => row.id === id).fits;
  assert.deepEqual(fits(OLIVE), ['nova', 'orbit'], 'Olivbordet is measured for Orbit\'s placement and is Nova\'s own');
  assert.deepEqual(fits(NORDIC), ['orbit'], 'Nordiska bordet has no measured row where Nova\'s table stands');
});

test('the dealer\'s scene is the one behind the standard for new games, else its oldest', () => {
  const saved = project();
  assert.equal(dealerScene(saved, 'orbit'), 'salong');
  assert.equal(dealerScene({ ...saved, standardAppearance: { presentationLaneId: 'terrass' } }, 'orbit'), 'terrass');
  assert.equal(dealerScene(saved, 'kevin'), null);
});

test('the start is what is published: derived lists, only this company\'s tables, and its table\'s dealer locked', () => {
  const { model, slice } = setup(), flow = createCompanyAllowed({ operatorId: 'north', model, slice, fetchImpl: server().fetchImpl });
  const shown = allowedView(flow.getState(), model);
  assert.deepEqual(flow.getState().draft.backgrounds, [HALL], 'material outside the library (another company\'s own) is never shown or sent');
  assert.deepEqual(shown.counts, { dealers: '1 av 3 valda', backgrounds: '1 av 2 valda', tables: '1 av 2 valda' });
  const orbit = shown.dealers.find(row => row.id === 'orbit');
  assert.deepEqual([orbit.on, orbit.locked, orbit.line], [true, true, 'Vid spelbordet Norr A'], 'the archived table and the other company\'s are not counted');
  assert.equal(shown.dealers.find(row => row.id === 'nova').locked, false);
  assert.equal(shown.explicit, false);
  assert.equal(shown.canSave, true, 'the first save makes the derived lists explicit');
  assert.match(shown.footer, /följer i dag bolagets scener/);
  flow.toggle('dealers', 'orbit', false);
  assert.deepEqual(flow.getState().draft.dealers, ['orbit'], 'a dealer at a table cannot be unchecked');
});

test('a dealer at a table is checked even when the published list lacks it', () => {
  const { model, slice } = setup({ operator: { assignment: view({ current: { dealers: ['nova'], backgrounds: [], tables: [] }, source: { dealers: 'explicit', backgrounds: 'explicit', tables: 'explicit' } }) } });
  const flow = createCompanyAllowed({ operatorId: 'north', model, slice, fetchImpl: server().fetchImpl }), shown = allowedView(flow.getState(), model);
  assert.deepEqual(flow.getState().draft.dealers, ['nova', 'orbit']);
  assert.match(shown.footer, /lägger till dealern Orbit/);
});

test('the marks count against the checked dealers and never stop a check', () => {
  const { model, slice } = setup(), flow = createCompanyAllowed({ operatorId: 'north', model, slice, fetchImpl: server().fetchImpl });
  const table = id => allowedView(flow.getState(), model).tables.find(row => row.id === id);
  assert.deepEqual([table(OLIVE).line, table(NORDIC).line], ['Passar alla dealers', 'Passar alla dealers']);
  flow.toggle('dealers', 'nova', true);
  assert.deepEqual([table(OLIVE).line, table(NORDIC).line, table(NORDIC).warn], ['Passar alla dealers', 'Passar 1 av 2 dealers', true]);
  flow.toggle('dealers', 'kevin', true);
  assert.equal(table(OLIVE).line, 'Passar 2 av 3 dealers');
  flow.toggle('tables', NORDIC, true);
  flow.toggle('backgrounds', SMALL, true);
  const shown = allowedView(flow.getState(), model);
  assert.equal(shown.backgrounds.find(row => row.id === SMALL).line, 'Liten bild');
  assert.deepEqual([flow.getState().draft.tables, flow.getState().draft.backgrounds], [[NORDIC, OLIVE], [HALL, SMALL]], 'both marks leave the check in place');
  assert.deepEqual(shown.counts, { dealers: '3 av 3 valda', backgrounds: '2 av 2 valda', tables: '2 av 2 valda' });
});

test('the scenes sent: a table\'s scene stays, an unchecked dealer\'s goes, a checked dealer brings its own', () => {
  const { model, slice } = setup();
  const draft = dealers => ({ dealers, backgrounds: [], tables: [], limitPresets: [], languages: [], allow: allow() });
  assert.deepEqual(planLanes({ slice, model, draft: draft(['orbit', 'nova']) }), { lanes: ['salong', 'nova-scen'], create: [] });
  assert.deepEqual(planLanes({ slice: { ...slice, lanes: ['salong', 'terrass', 'nova-scen'] }, model, draft: draft(['orbit']) }), { lanes: ['salong', 'terrass'], create: [] });
  assert.deepEqual(planLanes({ slice: { ...slice, rooms: [] }, model, draft: draft(['nova']) }), { lanes: ['nova-scen'], create: [] }, 'without a table the scene leaves with its dealer');
  assert.deepEqual(planLanes({ slice, model, draft: draft(['kevin', 'orbit']) }), { lanes: ['salong'], create: ['kevin'] });
});

test('Spara och publicera writes the lists explicitly, publishes the scenes and says what is not offered', async () => {
  const { model, slice, saved } = setup();
  const fresh = catalog(saved, { operator: { packageRevision: 4, packageLanes: ['salong', 'nova-scen'],
    assignment: view({ limitPresets: ['casual'], current: { dealers: ['orbit', 'nova'], backgrounds: [HALL, SMALL], tables: [NORDIC, OLIVE] }, source: { dealers: 'explicit', backgrounds: 'explicit', tables: 'explicit', limitPresets: 'explicit' } }) } });
  const notOffered = [{ role: 'table', id: NORDIC, laneId: 'nova-scen', dealerId: 'nova', reason: 'placement' }, { role: 'table', id: NORDIC, laneId: 'nova-scen', dealerId: 'nova', reason: 'placement' }];
  const fake = server({ posts: [body => receipt(body, { notOffered })], reads: [() => json(fresh)] });
  const flow = createCompanyAllowed({ operatorId: 'north', model, slice, fetchImpl: fake.fetchImpl });
  flow.toggle('dealers', 'nova', true); flow.toggle('backgrounds', SMALL, true); flow.toggle('tables', NORDIC, true); flow.toggle('limitPresets', 'casual', true);
  assert.equal(fake.sent.length, 0, 'nothing leaves before Spara och publicera');
  await flow.save();
  assert.deepEqual(fake.posts().map(row => [row.path, row.body]), [['/admin-app/api/admin/operator-package', { action: 'publish-company-assignment', operatorId: 'north', expectedPackageRevision: 3,
    lanes: ['salong', 'nova-scen'], assignment: { allow: allow(), limitPresets: ['casual'], languages: ['sv', 'en'], dealers: ['nova', 'orbit'], backgrounds: [HALL, SMALL], tables: [NORDIC, OLIVE] } }]]);
  const shown = allowedView(flow.getState(), model);
  assert.deepEqual(shown.notOffered, ['Bordet Nordiska bordet passar inte dealern Nova och erbjuds inte vid Novas spelbord.'], 'one line per material, dealer and reason');
  assert.equal(flow.getState().notice, 'Sparat och publicerat. Publicering 4.');
  assert.deepEqual([shown.dirty, shown.explicit, shown.canSave], [false, true, false], 'the read after the save is the new start');
  assert.match(shown.footer, /Sparat och publicerat/);
});

test('a conflict keeps the checks, says what happened and needs a read; the read keeps the checks on the new revision', async () => {
  const { model, slice, saved } = setup();
  const fake = server({ posts: [() => json({ error: 'studio_conflict', code: 'studio_conflict' }, 409), body => receipt(body)], reads: [() => json(catalog(saved, { operator: { packageRevision: 5 } })), () => json(catalog(saved, { operator: { packageRevision: 6 } }))] });
  const flow = createCompanyAllowed({ operatorId: 'north', model, slice, fetchImpl: fake.fetchImpl });
  flow.toggle('dealers', 'nova', true);
  await flow.save();
  assert.match(flow.getState().error, /Någon annan har sparat bolaget/);
  assert.match(flow.getState().error, /dina bockar finns kvar/);
  assert.deepEqual(flow.getState().draft.dealers, ['nova', 'orbit']);
  assert.equal(allowedView(flow.getState(), model).canSave, false, 'no second try before the read');
  await flow.save();
  assert.equal(fake.posts().length, 1);
  await flow.reload();
  assert.deepEqual(flow.getState().draft.dealers, ['nova', 'orbit'], 'the checks survive the read');
  assert.equal(flow.getState().slice.revision, 5);
  assert.equal(flow.getState().error, '');
  await flow.save();
  assert.equal(fake.posts()[1].body.expectedPackageRevision, 5, 'the next try builds on the fresh revision');
});

test('the server\'s refusal of a dealer at a table names the table', async () => {
  const { model, slice } = setup();
  const fake = server({ posts: [() => json({ error: 'assignment_invalid', code: 'assignment_invalid', field: 'dealers', id: 'orbit', reason: 'in-use', roomId: 'norr-a' }, 422)] });
  const flow = createCompanyAllowed({ operatorId: 'north', model, slice, fetchImpl: fake.fetchImpl });
  await flow.save();
  assert.equal(flow.getState().error, 'Orbit kan inte bockas ur: spelbordet Norr A har dealern. Inget publicerades.');
});

test('a checked dealer without a scene gets one like Sätt vid bord, once, and it is published', async () => {
  const { model, slice, saved } = setup(), stored = [];
  const standard = tableStandardFor({ dealerId: 'kevin', project: saved, manifests });
  const studio = { load: async () => ({ project: stored.at(-1) ?? saved }), save: async next => { stored.push(next); return next; } };
  const fake = server({ posts: [() => json({ code: 'studio_conflict' }, 409), body => receipt(body)], reads: [() => json(catalog(saved)), () => json(catalog(saved, { operator: { packageRevision: 4 } }))],
    gets: { '/api/forge/kevin/studio/table-standard': () => json({ bankStandard: standard }) } });
  const flow = createCompanyAllowed({ operatorId: 'north', model, slice, fetchImpl: fake.fetchImpl, studio, newKey: () => 'k1' });
  flow.toggle('dealers', 'kevin', true);
  await flow.save();
  assert.equal(stored.length, 1, 'the scene is saved in the project');
  const lane = stored[0].lanes.at(-1);
  assert.deepEqual([lane.layers.dealer.default, lane.layers.background.default, lane.layers.table.default], ['kevin', HALL, standard.tableId], 'the standard table and the first checked background');
  assert.deepEqual(fake.posts()[0].body.lanes, ['salong', lane.id]);
  await flow.reload(); await flow.save();
  assert.equal(stored.length, 1, 'a new try uses the same scene');
  assert.deepEqual(fake.posts()[1].body.lanes, ['salong', lane.id]);
});

test('a dealer whose standard table is not measured gets no scene, and nothing is published', async () => {
  const { model, slice } = setup();
  const fake = server({ gets: { '/api/forge/kevin/studio/table-standard': () => json({ bankStandard: { status: 'placement-missing' } }) } });
  const flow = createCompanyAllowed({ operatorId: 'north', model, slice, fetchImpl: fake.fetchImpl, studio: { load: async () => assert.fail('no scene is built') } });
  flow.toggle('dealers', 'kevin', true);
  await flow.save();
  assert.equal(flow.getState().error, 'Kevin har ingen scen och kan inte få en: standardbordet är inte uppmätt för dealern.');
  assert.equal(fake.posts().length, 0);
});

test('nothing is sent while something stops it, and a company without a publication gets its scenes first', async () => {
  const { model, saved } = setup();
  const administration = catalog(saved, { operator: { packageRevision: null, packageLanes: [], assignment: null }, rooms: [] }).administration;
  const fake = server({ posts: [body => json({ ok: true, operatorId: 'north', lanes: body.lanes, packageRevision: 1 }), body => receipt(body)],
    reads: [() => json(catalog(saved, { operator: { packageRevision: 2, packageLanes: ['salong'] }, rooms: [] }))] });
  const flow = createCompanyAllowed({ operatorId: 'north', model, slice: sliceOf(administration, 'north'), fetchImpl: fake.fetchImpl });
  assert.equal(allowedView(flow.getState(), model).problem, 'Bocka i minst en dealer.');
  await flow.save();
  assert.equal(fake.sent.length, 0);
  flow.toggle('dealers', 'orbit', true); flow.toggleAllow('limit', true);
  assert.match(allowedView(flow.getState(), model).problem, /minst en nivå/);
  flow.toggleAllow('limit', false);
  await flow.save();
  assert.deepEqual(fake.posts().map(row => [row.body.action ?? 'lanes', row.body.expectedPackageRevision, row.body.lanes]), [['lanes', null, ['salong']], ['publish-company-assignment', 1, ['salong']]]);
  assert.deepEqual(fake.posts()[1].body.assignment.languages, ['sv', 'en'], 'a company without its own languages has both');
});

test('a notOffered line names material and dealer in plain words', () => {
  const { model } = setup();
  assert.deepEqual(notOfferedLines([{ role: 'background', id: SMALL, laneId: 'salong', dealerId: 'orbit', reason: 'fixed-background' },
    { role: 'table', id: OLIVE, laneId: 'x', dealerId: null, reason: 'no-table-layer' }], model),
  ['Orbit står framför en fast bakgrund, så bakgrunden Loungen erbjuds inte vid Orbits spelbord.', 'En av bolagets scener har inget bord att byta, så bordet Olivbordet erbjuds inte där.']);
  assert.deepEqual(['Orbit', 'Blankurius', 'Max'].map(genitive), ['Orbits', 'Blankurius', 'Max']);
});
