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
// Katalogens frysta dealers per publicerad scen (design-preview-catalog.mjs packageLaneDealers); utan annat är de projektets.
const frozenOf = (saved, lanes) => Object.fromEntries(lanes.map(id => saved.lanes.find(lane => lane.id === id)).filter(Boolean)
  .map(lane => [lane.id, [...new Set([lane.layers.dealer.default, ...lane.layers.dealer.allowed])]]));
function catalog(saved, { operator = {}, rooms } = {}) {
  const north = { id: 'north', slug: 'north', name: 'Norr', status: 'active', archivedAt: null, packageRevision: 3, packageLanes: ['salong'], assignment: view(), ...operator };
  return { source: 'registered', administration: {
    operators: [{ ...north, packageLaneDealers: north.packageLaneDealers ?? frozenOf(saved, north.packageLanes) },
      { id: 'south', slug: 'south', name: 'Söder', status: 'active', archivedAt: null, packageRevision: 9, packageLanes: ['nova-scen'], packageLaneDealers: frozenOf(saved, ['nova-scen']), assignment: view() }],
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
  assert.equal(shown.footer, 'Gör listorna till bolagets egna. Inga scenändringar publiceras.', 'the page says what the button does the first time');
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

test('a checked dealer without a scene gets one like Sätt vid bord; a refused publication takes it away again', async () => {
  const { model, slice, saved } = setup(), stored = [];
  const standard = tableStandardFor({ dealerId: 'kevin', project: saved, manifests });
  const studio = { load: async () => ({ project: stored.at(-1) ?? saved }), save: async next => { stored.push(next); return next; } };
  const fake = server({ posts: [() => json({ code: 'studio_conflict' }, 409), body => receipt(body)], reads: [() => json(catalog(saved)), () => json(catalog(saved, { operator: { packageRevision: 4 } }))],
    gets: { '/api/forge/kevin/studio/table-standard': () => json({ bankStandard: standard }) } });
  const flow = createCompanyAllowed({ operatorId: 'north', model, slice, fetchImpl: fake.fetchImpl, studio, newKey: () => 'k1' });
  flow.toggle('dealers', 'kevin', true);
  await flow.save();
  const lane = stored[0].lanes.at(-1);
  assert.deepEqual([lane.layers.dealer.default, lane.layers.background.default, lane.layers.table.default], ['kevin', HALL, standard.tableId], 'the standard table and the first checked background');
  assert.deepEqual(fake.posts()[0].body.lanes, ['salong', lane.id]);
  assert.equal(stored.length, 2, 'the scene was saved, and after the refusal saved away again');
  assert.deepEqual(stored[1].lanes.map(row => row.id), saved.lanes.map(row => row.id), 'no scene is left behind in the project');
  assert.match(flow.getState().error, /Någon annan har sparat bolaget/);
  await flow.reload(); await flow.save();
  assert.equal(stored.length, 3, 'the next try makes the scene again, right before its publication');
  assert.deepEqual(fake.posts()[1].body.lanes, ['salong', lane.id]);
  assert.equal(flow.getState().notice, 'Sparat och publicerat. Publicering 4.');
});

test('an unconfirmed publication keeps the new scene, and the next try uses the same one', async () => {
  const { model, slice, saved } = setup(), stored = [];
  const standard = tableStandardFor({ dealerId: 'kevin', project: saved, manifests });
  const studio = { load: async () => ({ project: stored.at(-1) ?? saved }), save: async next => { stored.push(next); return next; } };
  const fake = server({ posts: [() => json({ error: 'Action unavailable' }, 503), body => receipt(body)], reads: [() => json(catalog(saved)), () => json(catalog(saved, { operator: { packageRevision: 4 } }))],
    gets: { '/api/forge/kevin/studio/table-standard': () => json({ bankStandard: standard }) } });
  const flow = createCompanyAllowed({ operatorId: 'north', model, slice, fetchImpl: fake.fetchImpl, studio, newKey: () => 'k1' });
  flow.toggle('dealers', 'kevin', true);
  await flow.save();
  assert.equal(stored.length, 1, 'the publication may have gone through, so the scene stays');
  assert.match(flow.getState().error, /kunde inte bekräftas/);
  await flow.reload(); await flow.save();
  assert.equal(stored.length, 1, 'a new try uses the same scene');
  assert.deepEqual(fake.posts()[1].body.lanes, fake.posts()[0].body.lanes);
});

test('only rights, levels or languages: the assignment alone is published, no scene is sent', async () => {
  const explicit = { current: { dealers: ['orbit'], backgrounds: [HALL], tables: [OLIVE] }, source: { dealers: 'explicit', backgrounds: 'explicit', tables: 'explicit', limitPresets: 'explicit' } };
  const { model, slice, saved } = setup({ operator: { assignment: view(explicit) } });
  const fake = server({ posts: [body => json({ ok: true, operatorId: 'north', packageRevision: 4, assignment: { allow: body.assignment.allow, limitPresets: body.assignment.limitPresets, languages: body.assignment.languages } })],
    reads: [() => json(catalog(saved, { operator: { packageRevision: 4, assignment: view(explicit) } }))] });
  const flow = createCompanyAllowed({ operatorId: 'north', model, slice, fetchImpl: fake.fetchImpl });
  assert.deepEqual([allowedView(flow.getState(), model).canSave, allowedView(flow.getState(), model).footer], [false, 'Allt är publicerat (publicering 3).'], 'nothing to publish: the button is off');
  flow.toggleAllow('language', true); flow.toggle('limitPresets', 'high', true);
  await flow.preview();
  assert.equal(fake.sent.length, 0, 'a change that touches no scene needs no preview');
  assert.equal(allowedView(flow.getState(), model).impact, '', 'no table changes, so nothing is said about them');
  await flow.save();
  assert.deepEqual(fake.posts().map(row => row.body), [{ action: 'publish-assignment', operatorId: 'north', expectedPackageRevision: 3,
    assignment: { allow: allow({ language: true }), limitPresets: ['high'], languages: ['sv', 'en'], dealers: ['orbit'], backgrounds: [HALL], tables: [OLIVE] } }]);
  assert.equal(flow.getState().notice, 'Sparat och publicerat. Publicering 4.');
});

// Terrassen är publicerad med Orbit; i projektet har den sedan sparats med Nova (inte publicerat). Katalogen ger den frysta dealern.
const unpublishedNova = () => {
  const explicit = { current: { dealers: ['orbit'], backgrounds: [HALL], tables: [OLIVE] }, source: { dealers: 'explicit', backgrounds: 'explicit', tables: 'explicit', limitPresets: 'explicit' } };
  const saved = project(), terrass = saved.lanes.find(lane => lane.id === 'terrass');
  Object.assign(terrass, { label: 'Terrassen sparad', dealers: ['nova'], layers: { ...terrass.layers, dealer: { ...terrass.layers.dealer, default: 'nova', allowed: ['nova'] } } });
  const operator = (extra = {}) => ({ operator: { assignment: view(explicit), packageLanes: ['salong', 'terrass'], packageLaneDealers: { salong: ['orbit'], terrass: ['orbit'] }, ...extra } });
  const administration = catalog(saved, operator()).administration;
  return { explicit, saved, operator, model: allowedModel({ administration, project: saved, company: administration.operators[0] }), slice: sliceOf(administration, 'north') };
};

test('rights alone touch no scene even when the project has saved but unpublished scene changes', async () => {
  // En ändring av bara rättigheter publicerar ingen scen och frågar inte scenplanen.
  const { saved, operator, model, slice } = unpublishedNova();
  const fake = server({ posts: [body => json({ ok: true, operatorId: 'north', packageRevision: 4, assignment: { allow: body.assignment.allow, limitPresets: body.assignment.limitPresets, languages: body.assignment.languages } })],
    reads: [() => json(catalog(saved, operator({ packageRevision: 4 })))] });
  const flow = createCompanyAllowed({ operatorId: 'north', model, slice, fetchImpl: fake.fetchImpl });
  flow.toggleAllow('language', true);
  await flow.preview();
  assert.equal(fake.sent.length, 0, 'no preview: no scene is touched');
  await flow.save();
  assert.deepEqual(fake.posts().map(row => [row.body.action, row.body.lanes]), [['publish-assignment', undefined]]);
  assert.equal(flow.getState().notice, 'Sparat och publicerat. Publicering 4.');
});

test('a changed background counts the published scenes on their frozen dealers, never the project\'s', async () => {
  // Granskningens fynd 2: med projektets Nova skulle Terrassen släppas och en scen åt Orbit hämtas ur projektet.
  const { saved, operator, model, slice } = unpublishedNova();
  assert.deepEqual(slice.laneDealers.terrass, ['orbit'], 'the catalog\'s frozen dealer, not the saved Nova');
  const fake = server({ posts: [body => json({ ok: true, operatorId: 'north', packageRevision: body.expectedPackageRevision, rooms: [], paused: [] }), body => receipt(body)],
    reads: [() => json(catalog(saved, operator({ packageRevision: 4 })))] });
  const flow = createCompanyAllowed({ operatorId: 'north', model, slice, fetchImpl: fake.fetchImpl, studio: { load: async () => assert.fail('no scene is made or read') } });
  flow.toggle('backgrounds', SMALL, true);
  assert.deepEqual(planLanes({ slice, model, draft: flow.getState().draft }), { lanes: ['salong', 'terrass'], create: [] }, 'Terrassen stays with Orbit; nothing is taken from the project');
  await flow.preview(); await flow.save();
  assert.deepEqual(fake.posts().map(row => [row.body.action, row.body.lanes]), [['preview-company-assignment', ['salong', 'terrass']], ['publish-company-assignment', ['salong', 'terrass']]],
    'the preview and the publication send the same frozen scenes');
  assert.equal(flow.getState().notice, 'Sparat och publicerat. Publicering 4.');
});

test('a frozen clip or material removed since the publication says what is missing and what to do; the next save reads first', async () => {
  const { model, slice, saved } = setup();
  const gone = () => json({ error: 'studio_presentation_resource_unavailable', code: 'studio_presentation_resource_unavailable' }, 409);
  const fake = server({ posts: [gone, body => receipt(body)], reads: [4, 5].map(packageRevision => () => json(catalog(saved, { operator: { packageRevision } }))) });
  const flow = createCompanyAllowed({ operatorId: 'north', model, slice, fetchImpl: fake.fetchImpl });
  flow.toggle('backgrounds', SMALL, true);
  await flow.save();
  assert.match(flow.getState().error, /^Något som bolagets publicering visar finns inte längre: ett klipp eller ett material har tagits bort/);
  assert.match(flow.getState().error, /Publicera spelbordet eller dealern igen/);
  assert.doesNotMatch(flow.getState().error, /Någon annan har sparat/);
  assert.deepEqual([flow.getState().needsRefresh, allowedView(flow.getState(), model).canSave], [false, true], 'reading again does not help: the button stays');
  await flow.save();
  assert.equal(fake.posts()[1].body.expectedPackageRevision, 4, 'the republication was a new revision: the save read the company first');
  assert.equal(flow.getState().notice, 'Sparat och publicerat. Publicering 5.');
});

test('scenes the server does not count the same are refused in plain words and need a read', async () => {
  const { model, slice } = setup();
  const fake = server({ posts: [() => json({ error: 'studio_company_lanes_mismatch', code: 'studio_company_lanes_mismatch' }, 422)] });
  const flow = createCompanyAllowed({ operatorId: 'north', model, slice, fetchImpl: fake.fetchImpl });
  flow.toggle('backgrounds', SMALL, true);
  await flow.save();
  assert.equal(flow.getState().error, 'Sidan räknade med andra scener än de bolaget har publicerat. Inget publicerades, och dina bockar finns kvar. Läs in igen och tryck Spara och publicera på nytt.');
  assert.equal(flow.getState().needsRefresh, true);
});

test('before the save the page says how many open tables get changed choices, and nothing when none does', async () => {
  const { model, slice, saved } = setup({ rooms: [{ id: 'norr-a', name: 'Norr A', operatorId: 'north', compositionId: 'salong', dealerId: 'orbit', state: 'live', published: true },
    { id: 'norr-b', name: 'Norr B', operatorId: 'north', compositionId: 'salong', dealerId: 'orbit', state: 'pending', published: true }] });
  const answers = [{ rooms: [{ id: 'norr-a', name: 'Norr A' }, { id: 'norr-c', name: 'Norr C' }], paused: [] }, { rooms: [], paused: [] },
    { rooms: [{ id: 'norr-a', name: 'Norr A' }], paused: [{ id: 'norr-b', name: 'Norr B' }] }];
  const fake = server({ posts: answers.map(answer => body => json({ ok: true, operatorId: 'north', packageRevision: body.expectedPackageRevision, ...answer })) });
  const flow = createCompanyAllowed({ operatorId: 'north', model, slice, fetchImpl: fake.fetchImpl });
  flow.toggle('backgrounds', SMALL, true);
  await flow.preview();
  assert.deepEqual(fake.posts()[0].body, { action: 'preview-company-assignment', operatorId: 'north', expectedPackageRevision: 3, lanes: ['salong'],
    assignment: { allow: allow(), limitPresets: [], languages: ['sv', 'en'], dealers: ['orbit'], backgrounds: [HALL, SMALL], tables: [OLIVE] } });
  assert.equal(allowedView(flow.getState(), model).impact, 'Ändrar valen vid 2 öppna spelbord. Det syns för spelarna efter pågående runda.');
  await flow.preview();
  assert.equal(fake.posts().length, 1, 'the same checks are not asked twice');
  flow.toggle('tables', NORDIC, true);
  assert.equal(allowedView(flow.getState(), model).impact, '', 'an answer for older checks is never shown');
  await flow.preview();
  assert.equal(allowedView(flow.getState(), model).impact, '', 'no table\'s frozen content changes: nothing is said');
  flow.toggle('tables', NORDIC, false); flow.toggle('backgrounds', SMALL, false); flow.toggle('backgrounds', SMALL, true);
  flow.toggle('tables', OLIVE, false);
  await flow.preview();
  assert.equal(allowedView(flow.getState(), model).impact, 'Ändrar valen vid ett öppet spelbord. Det syns för spelarna efter pågående runda. '
    + 'Spelbordet Norr B är pausat och får ändrade val. Öppna det eller ta bort det innan du sparar.');
});

test('a paused table stops the save with its own words; the next save reads the company again and goes through', async () => {
  const { model, slice, saved } = setup({ rooms: [{ id: 'norr-a', name: 'Norr A', operatorId: 'north', compositionId: 'salong', dealerId: 'orbit', state: 'pending', published: true }] });
  const fake = server({ posts: [() => json({ error: 'studio_company_room_paused', code: 'studio_company_room_paused', roomId: 'norr-a' }, 409), () => json({ error: 'studio_company_room_paused', code: 'studio_company_room_paused', roomId: 'norr-a' }, 409), body => receipt(body)],
    reads: [4, 5, 6].map(packageRevision => () => json(catalog(saved, { operator: { packageRevision } }))) });
  const flow = createCompanyAllowed({ operatorId: 'north', model, slice, fetchImpl: fake.fetchImpl });
  flow.toggle('backgrounds', SMALL, true);
  await flow.save();
  assert.equal(flow.getState().error, 'Spelbordet Norr A är pausat. Öppna det eller ta bort det, och spara sedan igen.');
  assert.deepEqual([flow.getState().needsRefresh, allowedView(flow.getState(), model).canSave], [false, true], 'not a conflict: the button stays');
  assert.deepEqual(flow.getState().draft.backgrounds, [HALL, SMALL], 'the checks stay');
  await flow.save();
  assert.equal(fake.posts()[1].body.expectedPackageRevision, 4, 'opening the table was a publication: the save read the company again first');
  assert.match(flow.getState().error, /Spelbordet Norr A är pausat/, 'still paused: the same words, never "someone else saved"');
  await flow.save();
  assert.equal(fake.posts()[2].body.expectedPackageRevision, 5);
  assert.equal(flow.getState().notice, 'Sparat och publicerat. Publicering 6.');
});

test('lists that do not fit are refused in plain words, and nothing is published', async () => {
  const { model, slice } = setup();
  const fake = server({ posts: [() => json({ error: 'assignment_invalid', code: 'assignment_invalid', field: null, id: null, reason: 'too-large' }, 422)] });
  const flow = createCompanyAllowed({ operatorId: 'north', model, slice, fetchImpl: fake.fetchImpl });
  flow.toggle('backgrounds', SMALL, true);
  await flow.save();
  assert.equal(flow.getState().error, 'Listorna ryms inte i bolagets publicering. Inget publicerades; bocka ur något och försök igen.');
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
