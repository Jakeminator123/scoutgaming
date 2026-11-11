import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { jsxRequire } from '../fixtures/jsx-require.mjs';
import { BLOCKER_CODES } from '../../components/admin/lib/blocker-view.mjs';
import { stopView } from '../../components/admin/lib/room-quick-create.mjs';
import { assignmentPublishError } from '../../lib/operator-assignment-client.mjs';
import { PACKAGE_RECEIPT_MISMATCH, PACKAGE_UNCONFIRMED, packagePublishError } from '../../lib/operator-package-client.mjs';
import { PARTNER_MEMBER_STATUS_WORDS } from '../../lib/partner-words.mjs';
import * as companies from '../../components/admin/admin-companies.mjs';
import * as pages from '../../components/admin/company-pages.mjs';
import { companyFormProblem, createCompany } from '../../components/admin/company-create-flow.mjs';
import { allowChoices, createCompanySelection, selectionStatus, selectionWords } from '../../components/admin/company-selection.mjs';
import { createCompanyJournal, createCompanyRemoval, createStandardChoice, journalRows, removalView } from '../../components/admin/company-settings-flow.mjs';
import { createCompanyTeam, defaultInviteRole, memberActions, memberStatus } from '../../components/admin/company-team-flow.mjs';
import { createNewTable, tableStop, tableView, tableWords, TABLE_STEPS } from '../../components/admin/new-table-flow.mjs';

const require = createRequire(import.meta.url);
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const FORBIDDEN = /milj[öo]|\blane\b|\brum\b|rummet|operatör|tilldeln|paket|version|release|utkast/i;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const hash = letter => letter.repeat(64);
const visible = html => html.replace(/<[^>]+>/g, ' ');
const primaries = html => html.match(/class="btn primary[^"]*"/g)?.length ?? 0;

/** Fejkad server: svaren står i tur och ordning per metod och varje anrop sparas. */
function fakeServer({ reads = [], writes = [] }) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    calls.push({ url: String(url), method, body: init.body ? JSON.parse(init.body) : null });
    const next = (method === 'POST' ? writes : reads).shift();
    if (next instanceof Error) throw next;
    assert.ok(next, `no reply left for ${method} ${url}`);
    return next();
  };
  return { calls, fetchImpl, posts: () => calls.filter(call => call.method === 'POST') };
}

const view = (extra = {}) => ({ allow: { dealer: false, tableAsset: false, background: false, language: false, limit: false, pause: false }, adjustable: { dealer: true, tableAsset: false, background: false },
  limitPresets: [], languages: ['sv', 'en'], options: { limitPresets: ['casual', 'prive', 'high'], languages: ['sv', 'en'] }, ...extra });
const start = (extra = {}) => ({ lanes: ['a'], revision: 3, assignment: view(), ...extra });
const catalog = operator => ({ source: 'registered', administration: { operators: [{ id: 'north', packageLanes: ['a'], packageRevision: 3, assignment: view(), ...operator }] } });
const selection = (server, extra) => createCompanySelection({ operatorId: 'north', start: start(extra), fetchImpl: server.fetchImpl });
const SCENES = ['a', 'b'];
const assignmentOf = draft => ({ allow: draft.allow, limitPresets: draft.limitPresets, languages: draft.languages });

test('a new company needs a usable address, and new is taken by the page itself', () => {
  assert.match(companyFormProblem({ name: '', slug: 'alfa' }), /Fyll i/);
  for (const slug of ['new', 'Alfa', '7-spel', 'a--b', 'partner']) assert.match(companyFormProblem({ name: 'Alfa', slug }), /Adressnamnet/, slug);
  assert.equal(companyFormProblem({ name: ' Alfa ', slug: ' alfa-spel ' }), '');
});

test('creating a company sends the trimmed form, and only a matching receipt counts', async () => {
  const operator = { id: 'alfa', slug: 'alfa', name: 'Alfa', status: 'active' };
  const server = fakeServer({ writes: [() => json({ ok: true, operator })] });
  assert.deepEqual(await createCompany({ name: ' Alfa ', slug: 'alfa', fetchImpl: server.fetchImpl }), { ok: true, operator });
  assert.deepEqual(server.calls, [{ url: '/admin-app/api/admin/operator-create', method: 'POST', body: { name: 'Alfa', slug: 'alfa' } }]);
  for (const [reply, error] of [[() => json({ ok: true, operator: { ...operator, slug: 'beta' } }), /kunde inte bekräftas/], [() => json({}, 409), /redan ett bolag/], [() => json({}, 422), /Ogiltigt/], [() => json({}, 503), /Ingenting sparades/], [new Error('net'), /kunde inte bekräftas/]]) {
    const result = await createCompany({ name: 'Alfa', slug: 'alfa', fetchImpl: fakeServer({ writes: [reply] }).fetchImpl });
    assert.equal(result.ok, false); assert.match(result.error, error); assert.doesNotMatch(result.error, FORBIDDEN);
  }
});

test('changing only what the company may change does not send the scenes again', async () => {
  const server = fakeServer({ writes: [() => json({ ok: true, operatorId: 'north', packageRevision: 4, assignment: view({ allow: { ...view().allow, pause: true } }) })], reads: [() => json(catalog({ packageRevision: 4, assignment: view({ allow: { ...view().allow, pause: true } }) }))] });
  const flow = selection(server);
  flow.toggleAllow('pause', true);
  assert.equal(selectionStatus(flow.getState(), SCENES).canSave, true);
  assert.equal(server.calls.length, 0, 'nothing leaves before Spara');
  await flow.save(SCENES);
  const [post] = server.posts();
  assert.equal(post.url, '/admin-app/api/admin/operator-package');
  assert.equal(post.body.action, 'publish-assignment');
  assert.equal(post.body.expectedPackageRevision, 3);
  assert.equal(Object.hasOwn(post.body, 'lanes'), false);
  assert.equal(flow.getState().notice, 'Sparat.');
  assert.equal(selectionStatus(flow.getState(), SCENES).dirty, false);
  assert.equal(allowChoices(flow.getState()).find(row => row.key === 'pause').on, true);
});

test('scenes and choices changed together are saved in one call', async () => {
  const sent = view({ allow: { ...view().allow, dealer: true } });
  const server = fakeServer({ writes: [() => json({ ok: true, operatorId: 'north', lanes: ['a', 'b'], packageRevision: 4, assignment: assignmentOf(sent) })], reads: [() => json(catalog({ packageLanes: ['a', 'b'], packageRevision: 4, assignment: sent }))] });
  const flow = selection(server);
  flow.toggleScene('b', true); flow.toggleAllow('dealer', true);
  await flow.save(SCENES);
  assert.equal(server.posts().length, 1);
  assert.deepEqual(server.posts()[0].body, { action: 'publish-company-assignment', operatorId: 'north', expectedPackageRevision: 3, lanes: ['a', 'b'], assignment: assignmentOf(sent) });
  assert.deepEqual(flow.getState().editor.baseline, ['a', 'b']);
  assert.equal(flow.getState().editor.revision, 4);
});

test('a company with nothing yet gets its first scenes, and its own choices open up after the read', async () => {
  const server = fakeServer({ writes: [() => json({ ok: true, operatorId: 'north', lanes: ['b'], packageRevision: 1 })], reads: [() => json(catalog({ packageLanes: ['b'], packageRevision: 1 }))] });
  const flow = selection(server, { lanes: [], revision: null, assignment: null });
  assert.match(selectionStatus(flow.getState(), SCENES).problem, /minst en scen/);
  await flow.save(SCENES);
  assert.equal(server.calls.length, 0, 'an empty choice is never sent');
  flow.toggleScene('b', true);
  await flow.save(SCENES);
  assert.deepEqual(server.posts()[0].body, { operatorId: 'north', lanes: ['b'], expectedPackageRevision: null });
  assert.ok(flow.getState().view, 'the choices come from the read after Spara');
});

test('a scene that no longer exists stops Spara until it is unchecked', async () => {
  const server = fakeServer({});
  const flow = selection(server, { lanes: ['a', 'gone'] });
  flow.toggleAllow('pause', true);
  const status = selectionStatus(flow.getState(), SCENES);
  assert.deepEqual(status.retired, ['gone']); assert.equal(status.canSave, false); assert.match(status.problem, /borttagen scen/);
  await flow.save(SCENES);
  assert.equal(server.calls.length, 0);
});

test('a conflict keeps the choices, stops Spara and reads before the next try', async () => {
  const server = fakeServer({ writes: [() => json({}, 409)], reads: [() => json(catalog({ packageLanes: ['a', 'c'], packageRevision: 5 }))] });
  const flow = selection(server);
  flow.toggleScene('b', true);
  await flow.save(SCENES);
  assert.doesNotMatch(flow.getState().error, FORBIDDEN); assert.match(flow.getState().error, /Inget sparades|Det gick inte att spara/);
  assert.equal(selectionStatus(flow.getState(), [...SCENES, 'c']).canSave, false);
  await flow.save([...SCENES, 'c']);
  assert.equal(server.posts().length, 1, 'no second try before the read');
  await flow.reload();
  assert.deepEqual([...flow.getState().editor.chosen].sort(), ['a', 'b', 'c'], 'the addition follows onto the fresh read');
  assert.equal(flow.getState().editor.revision, 5);
  assert.equal(selectionStatus(flow.getState(), [...SCENES, 'c']).canSave, true);
});

test('a failed read after Spara says so and asks for a new read', async () => {
  const server = fakeServer({ writes: [() => json({ ok: true, operatorId: 'north', lanes: ['a', 'b'], packageRevision: 4 })], reads: [() => json({}, 500)] });
  const flow = selection(server);
  flow.toggleScene('b', true);
  await flow.save(SCENES);
  assert.equal(flow.getState().notice, 'Sparat.');
  assert.match(flow.getState().error, /kunde inte läsas/);
  assert.equal(flow.getState().editor.needsRefresh, true);
});

test('a read older than what was just saved does not look like unsaved work', async () => {
  const server = fakeServer({ writes: [() => json({ ok: true, operatorId: 'north', lanes: ['a', 'b'], packageRevision: 4 })], reads: [() => json(catalog({ packageRevision: 3 }))] });
  const flow = selection(server);
  flow.toggleScene('b', true);
  await flow.save(SCENES);
  assert.deepEqual(flow.getState().editor.baseline, ['a', 'b'], 'the older read rolls nothing back');
  assert.equal(flow.getState().editor.needsRefresh, true);
  assert.match(flow.getState().error, /Läs in igen/);
});

test('every failure of Spara is said with the words of the page', () => {
  const texts = [PACKAGE_RECEIPT_MISMATCH, PACKAGE_UNCONFIRMED, 'Publiceringen kunde inte bekräftas. Läs in bolaget igen.',
    ...[403, 404, 409, 422, 500].map(assignmentPublishError),
    ...[[409, {}], [413, {}], [413, { details: { size: 2000, limit: 1000, measure: 'compressed' } }], [422, {}], [500, {}], [500, { code: 'studio_operator_package_failed' }], [503, { code: 'studio_presentation_runtime_update_required' }], [422, { code: 'ai_table_misfit', compositionId: 'lobby', reason: 'x' }]].map(([status, payload]) => packagePublishError(status, payload))];
  for (const text of texts) {
    const said = selectionWords(text);
    assert.doesNotMatch(said, FORBIDDEN, text);
    assert.doesNotMatch(said, /Publicer|publicer/, text);
  }
});

const roles = [{ id: 'partner-admin', label: 'Partner administrator', permissions: ['team.roles.assign'] }, { id: 'partner-viewer', label: 'Partner viewer', permissions: ['overview.read'] }];
const member = (id, extra = {}) => ({ userId: id, username: id, roleId: 'partner-viewer', status: 'active', revision: 2, ...extra });
const team = (extra = {}) => ({ id: 'north', slug: 'north', name: 'North', status: 'active', roles, missingRoles: [], members: [member('anna')], ...extra });

test('inviting by mail and by account name sends what the server takes, and the reply redraws the team', async () => {
  const server = fakeServer({ writes: [() => json({ operator: team({ members: [member('anna'), member('7', { username: 'b@c.se', status: 'invited' })] }) }), () => json({ operator: team({ members: [member('anna'), member('7', { username: 'b@c.se', status: 'invited' }), member('erik')] }) })] });
  const flow = createCompanyTeam({ operator: team(), fetchImpl: server.fetchImpl });
  await flow.invite(' b@c.se ', 'partner-viewer');
  await flow.invite('erik', 'partner-viewer');
  assert.deepEqual(server.posts().map(call => [call.url, call.body]), [['/admin-app/api/admin/operator-membership', { operatorId: 'north', email: 'b@c.se', status: 'invited', roleId: 'partner-viewer' }],
    ['/admin-app/api/admin/operator-membership', { operatorId: 'north', username: 'erik', status: 'active', roleId: 'partner-viewer' }]]);
  assert.equal(flow.getState().operator.members.length, 3);
});

test('a person already in the team is not invited again', async () => {
  const server = fakeServer({});
  const flow = createCompanyTeam({ operator: team(), fetchImpl: server.fetchImpl });
  await flow.invite('ANNA', 'partner-viewer');
  assert.equal(server.calls.length, 0); assert.match(flow.getState().error, /redan i teamet/);
});

test('role changes and suspensions carry the revision the page read', async () => {
  const server = fakeServer({ writes: [() => json({ operator: team({ members: [member('anna', { status: 'suspended', revision: 3 })] }) })] });
  const flow = createCompanyTeam({ operator: team(), fetchImpl: server.fetchImpl });
  const anna = flow.getState().operator.members[0], suspend = memberActions(team(), anna).find(action => action.id === 'suspend');
  assert.match(suspend.consequences.join(' '), /står kvar som avstängd/);
  await flow.change(anna, suspend.next, suspend.notice);
  assert.deepEqual(server.posts()[0].body, { operatorId: 'north', userId: 'anna', roleId: 'partner-viewer', status: 'suspended', expectedRevision: 2 });
  assert.equal(flow.getState().notice, 'anna är avstängd.');
  assert.deepEqual(memberActions(team(), member('b', { status: 'suspended' })).map(action => action.id), ['role:partner-admin', 'reactivate']);
});

test('a member still invited cannot be changed, and nothing can be changed in a suspended company', () => {
  assert.deepEqual(memberActions(team(), member('b', { status: 'invited' })), []);
  assert.deepEqual(memberActions(team({ status: 'suspended' }), member('anna')), []);
});

test('a refused change or a receipt for another company stops writing until the team is read again', async () => {
  for (const reply of [() => json({}, 409), () => json({ operator: team({ id: 'south' }) }), new Error('net')]) {
    const server = fakeServer({ writes: [reply] });
    const flow = createCompanyTeam({ operator: team(), fetchImpl: server.fetchImpl });
    await flow.change(member('anna'), { roleId: 'partner-admin', status: 'active' }, 'x');
    assert.equal(flow.getState().stale, true); assert.ok(flow.getState().error); assert.doesNotMatch(flow.getState().error, FORBIDDEN);
    assert.equal(flow.getState().operator.id, 'north');
    await flow.change(member('anna'), { roleId: 'partner-admin', status: 'active' }, 'x');
    assert.equal(server.posts().length, 1);
  }
});

test('missing standard roles are restored one at a time and stop at the first refusal', async () => {
  const standardRoles = [{ id: 'partner-editor', label: 'Partner editor', permissions: ['tables.read'] }, ...roles];
  const server = fakeServer({ writes: [() => json({}, 500)] });
  const flow = createCompanyTeam({ operator: team({ missingRoles: ['partner-editor', 'partner-admin'] }), standardRoles, fetchImpl: server.fetchImpl });
  await flow.restoreRoles();
  assert.deepEqual(server.posts().map(call => [call.url, call.body]), [['/admin-app/api/admin/operator-role', { operatorId: 'north', roleId: 'partner-editor', permissions: ['tables.read'] }]]);
});

test('the status words and the first suggested role come from one place', () => {
  assert.deepEqual(Object.keys(PARTNER_MEMBER_STATUS_WORDS.sv).map(status => memberStatus(status).label), ['Aktiv', 'Avstängd', 'Inbjuden']);
  assert.equal(memberStatus('active').tone, 'ok');
  assert.equal(defaultInviteRole(team({ members: [] })), 'partner-admin');
  assert.equal(defaultInviteRole(team()), 'partner-viewer');
});

const preview = (extra = {}) => ({ reference: { operatorId: 'north', roomId: 'vip' }, expectedRevision: 'r1', previewToken: hash('a'), summary: { company: 'North', game: 'VIP', dealer: 'Vera' }, current: null, writeReady: true, ...extra });

test('the standard for new games is read first, and only Spara writes it with the token of what is shown', async () => {
  const server = fakeServer({ reads: [() => json(preview())], writes: [() => json({ ok: true })] });
  const flow = createStandardChoice({ operatorId: 'north', fetchImpl: server.fetchImpl });
  await flow.check('vip');
  assert.equal(server.calls[0].url, '/admin-app/api/admin/standard-appearance?operatorId=north&roomId=vip');
  assert.equal(server.posts().length, 0);
  await flow.save();
  assert.deepEqual(server.posts()[0].body, { reference: preview().reference, expectedRevision: 'r1', previewToken: hash('a') });
  assert.match(flow.getState().notice, /Sparat/);
  assert.equal(flow.getState().preview, null);
});

test('the standard is not written while the game engine waits, and a conflict says what to do', async () => {
  const waiting = fakeServer({ reads: [() => json(preview({ writeReady: false }))] });
  const flow = createStandardChoice({ operatorId: 'north', fetchImpl: waiting.fetchImpl });
  await flow.check('vip'); await flow.save();
  assert.equal(waiting.posts().length, 0);
  const refused = fakeServer({ reads: [() => json(preview())], writes: [() => json({ code: 'studio_conflict' }, 409)] });
  const again = createStandardChoice({ operatorId: 'north', fetchImpl: refused.fetchImpl });
  await again.check('vip'); await again.save();
  assert.match(again.getState().error, /Underlaget ändrades/);
  assert.equal(again.getState().preview, null, 'a spent token cannot be sent twice');
});

const entry = (id, action, extra = {}) => ({ id, atMs: 1762430400000, actor: 'jakob', accessClass: 'internal-admin', action, resourceType: 'package', resourceId: 'north', beforeRevision: 1, afterRevision: 2, requestId: 'r', ...extra });
const journal = (entries, nextCursor = null) => json({ operatorId: 'north', entries, nextCursor });

test('the journal says who did what without the old words, and an unknown event stays honest', () => {
  const rows = journalRows(['draft.save', 'draft.publish', 'draft.restore', 'package.publish', 'role.save', 'membership.update', 'team.invite', 'room.state', 'request.material', 'something.new'].map((action, index) => entry(String(index), action)));
  for (const row of rows) { assert.doesNotMatch(row.change, FORBIDDEN); assert.equal(row.who, 'Scoutgaming'); }
  assert.equal(rows.at(-1).change, 'Annan ändring');
});

test('older journal rows are added, and a failed page keeps what is already shown', async () => {
  const server = fakeServer({ reads: [() => journal([entry('a', 'role.save')], 'next'), () => journal([entry('a', 'role.save'), entry('b', 'team.invite')], 'more'), () => json({}, 503)] });
  const flow = createCompanyJournal({ operatorId: 'north', operatorSlug: 'north', fetcher: server.fetchImpl });
  await flow.load();
  assert.equal(server.calls[0].url, '/admin-app/api/partner/journal?operator=north&limit=25');
  await flow.more();
  assert.deepEqual(flow.getState().entries.map(row => row.id), ['a', 'b']);
  await flow.more();
  assert.equal(flow.getState().status, 'page-error');
  assert.equal(flow.getState().entries.length, 2);
});

const check = (extra = {}) => ({ id: 'north', kind: 'operator', name: 'North', allowed: true, requires: [], keeps: ['journal', 'ledger', 'publicationHistory'], token: hash('c'), cleanupPending: false,
  affects: { operators: [{ id: 'north', name: 'North' }], rooms: [{ id: 'vip', name: 'VIP', operatorId: 'north', state: 'live', published: true }], versions: [{ operatorId: 'north', packageRevision: 7 }], compositions: [],
    publishedVersions: 7, players: 2, apiKeys: [{ id: 'k', name: 'Nyckel' }], materials: 1, coverage: 'complete' }, ...extra });

test('Ta bort shows the consequence first and sends the token only after the confirmation', async () => {
  const server = fakeServer({ writes: [() => json(check()), () => json({ ok: true, deleted: { kind: 'operator', id: 'north' } })] });
  const flow = createCompanyRemoval({ company: { id: 'north', name: 'North' }, fetchImpl: server.fetchImpl });
  await flow.open();
  assert.deepEqual(server.posts().map(call => [call.url, call.body]), [['/admin-app/api/admin/resource-delete-check', { kind: 'operator', id: 'north' }]]);
  const shown = removalView(flow.getState().check, 'north');
  assert.equal(shown.ready, true);
  assert.match(shown.consequences.join(' '), /VIP/); assert.match(shown.consequences.join(' '), /2 spelare/); assert.match(shown.consequences.join(' '), /7 publiceringar/);
  for (const text of [shown.summary, shown.keeps, ...shown.consequences]) assert.doesNotMatch(text, FORBIDDEN, text);
  await flow.confirm();
  assert.deepEqual(server.posts()[1], { url: '/admin-app/api/admin/resource-delete', method: 'POST', body: { kind: 'operator', id: 'north', token: hash('c') } });
  assert.match(flow.getState().removed, /North har tagits bort/);
  assert.equal(flow.getState().open, false);
});

test('Ta bort stops on what the server says stops it, and a failed delete is never repeated by itself', async () => {
  const blocked = fakeServer({ writes: [() => json(check({ allowed: false, requires: [{ code: 'operator_standard_appearance', items: [] }] }))] });
  const flow = createCompanyRemoval({ company: { id: 'north', name: 'North' }, fetchImpl: blocked.fetchImpl });
  await flow.open();
  const shown = removalView(flow.getState().check, 'north');
  assert.equal(shown.ready, false); assert.match(shown.requires[0].text, /standarden för nya spel/);
  await flow.confirm();
  assert.equal(blocked.posts().length, 1, 'the delete never left');
  const conflict = fakeServer({ writes: [() => json(check()), () => json({ code: 'studio_conflict' }, 409)] });
  const again = createCompanyRemoval({ company: { id: 'north', name: 'North' }, fetchImpl: conflict.fetchImpl });
  await again.open(); await again.confirm(); await again.confirm();
  assert.equal(conflict.posts().length, 2);
  assert.equal(again.getState().check, null); assert.match(again.getState().error, /Kontrollera igen/);
});

const company = { id: 'north', slug: 'north', name: 'North' };
const standard = { operatorId: 'other', roomId: 'r', packageRevision: 2, configVersion: 'c', presentationLaneId: 'lobby' };
const project = (extra = {}) => ({ revision: 'p1', standardAppearance: standard, dealers: [{ id: 'vera', label: 'Vera' }], lanes: [{ id: 'lobby', label: 'Lobbyn', layers: { dealer: { default: 'vera', allowed: ['vera'] } } }], ...extra });
const workspace = (extra = {}) => ({ catalog: { administration: { rooms: [], operators: [], compositions: [] } }, project: project(extra), inventory: { videos: [] } });
const studioStub = value => ({ load: async () => value, save: async next => next });
const prepared = { ready: true, standardAppearance: standard, projectRevision: 'p1', administrationRevision: 'a1', packageRevision: 4 };

test('a new table starts with the standard and is created on its older scene with the company bound', async () => {
  const created = [];
  const rooms = { read: async () => prepared, create: async (_, payload) => { created.push(payload); return { room: { id: 'vera-1', name: payload.name }, playUrl: '/play/x', packageRevision: 5, published: { gameConfig: { language: 'en', limitPreset: 'casual' } } }; } };
  const flow = createNewTable({ company, studio: studioStub(workspace()), rooms, newKey: () => 'key', fetchImpl: async () => json({}) });
  await flow.open();
  let shown = tableView(flow.getState(), company);
  assert.equal(shown.canStart, true);
  assert.equal(flow.getState().choice.name, 'Vera Blackjack 1');
  assert.doesNotMatch(shown.summary, FORBIDDEN);
  await flow.start();
  assert.equal(created[0].operatorId, 'north'); assert.equal(created[0].presentationLaneId, 'lobby'); assert.equal(created[0].expectedPackageRevision, 4);
  shown = tableView(flow.getState(), company);
  assert.equal(shown.finished, true);
  assert.equal(shown.tableHref, '/partner/north/rooms?room=vera-1');
  assert.equal(flow.getState().changed, true);
  for (const row of Object.values(flow.getState().steps)) assert.doesNotMatch(row.text, FORBIDDEN, row.text);
});

test('an uncertain answer locks the choices and tries again with the same key', async () => {
  const keys = [];
  const rooms = { read: async () => prepared, create: async (_, payload) => { keys.push(payload.idempotencyKey); if (keys.length === 1) throw Object.assign(new Error('Svaret är osäkert.'), { uncertain: true }); return { room: { id: 'x', name: payload.name }, playUrl: '/p', packageRevision: 5 }; } };
  let next = 0;
  const flow = createNewTable({ company, studio: studioStub(workspace()), rooms, newKey: () => `key-${next++}`, fetchImpl: async () => json({}) });
  await flow.open(); await flow.start();
  assert.equal(flow.getState().uncertain, true);
  assert.equal(tableView(flow.getState(), company).stop.action, 'retry');
  flow.change({ language: 'sv' });
  assert.equal(flow.getState().choice.language, 'en', 'the same request goes out again');
  await flow.start();
  assert.deepEqual(keys, ['key-0', 'key-0']);
  assert.equal(flow.getState().result.ok, true);
});

test('no standard means no start, and the dialog points at the settings', async () => {
  const flow = createNewTable({ company, studio: studioStub(workspace({ standardAppearance: undefined })), fetchImpl: async () => json({}) });
  await flow.open();
  assert.equal(tableView(flow.getState(), company).canStart, false);
  await flow.start();
  assert.equal(flow.getState().result.ok, false);
  assert.equal(tableView(flow.getState(), company).stop.link.href, '/admin/companies/north/settings');
});

test('a load that fails says so and can be read again', async () => {
  let calls = 0;
  const flow = createNewTable({ company, studio: { load: async () => { calls += 1; if (calls === 1) throw Object.assign(new Error('Ditt utkast finns kvar'), { statusCode: 500 }); return workspace(); } }, fetchImpl: async () => json({}) });
  await flow.open();
  assert.equal(flow.getState().loadError, 'Uppgifterna kunde inte läsas. Läs in igen.');
  await flow.reload();
  assert.equal(flow.getState().loadError, ''); assert.ok(flow.getState().choice);
});

test('every stop in the chain is said with the words of the page and leads to the right place', () => {
  const refs = { operatorId: 'north', dealerId: 'vera', laneId: 'lobby' };
  const codes = [...BLOCKER_CODES.filter(code => !code.startsWith('native_material_')), 'native_material_bank_incomplete', 'standard_appearance_existing_games', 'standard_required', 'standard_appearance_unavailable', 'measure_failed', 'uncertain', 'aborted', 'something_else'];
  for (const code of codes) {
    const stop = tableStop(stopView(code, { ...refs, detail: 'Vera' }), company);
    assert.doesNotMatch(stop.text, FORBIDDEN, code);
    assert.doesNotMatch(stop.link?.label ?? '', FORBIDDEN, code);
    assert.doesNotMatch(stop.actionLabel, FORBIDDEN, code);
  }
  assert.equal(tableStop(stopView('studio_operator_package_missing', refs), company).link.href, '/admin/companies/north/urval');
  assert.equal(tableStop(stopView('standard_required', refs), company).link.href, '/admin/companies/north/settings');
  const measure = tableStop(stopView('measure_failed', { ...refs, detail: 'Vera' }), company).link;
  assert.doesNotMatch(measure.label, /gamla Admin/); assert.ok(measure.href.startsWith('/admin/'), 'vägen vidare ligger i Admin');
  assert.equal(tableStop({ text: 'Servern godtar inte en koppling i utkastet.' }, company).text, 'Åtgärden kunde inte bekräftas. Läs in igen.');
  assert.deepEqual(TABLE_STEPS.map(([, label]) => label), ['Materialval', 'Godkända klipp', 'Spelbord och spelinställningar']);
  assert.equal(tableWords('Vera är öppet och publicerat (version 5).'), 'Vera är öppet och publicerat.');
});

const operator = (id, name, extra = {}) => ({ id, slug: id, name, status: 'active', packageRevision: 3, archivedAt: null, packageLanes: ['a'], assignment: view(), ...extra });
const administration = { operators: [operator('north', 'North'), operator('gone', 'Gone', { archivedAt: 9 })],
  compositions: [{ id: 'a', name: 'Lobbyn V3', dealerIds: ['vera'] }, { id: 'b', name: 'Salong', dealerIds: [] }], dealers: [{ id: 'vera', name: 'Vera', archived: false }],
  rooms: [{ id: 'vip', name: 'VIP', operatorId: 'north', compositionId: 'a', game: 'blackjack', state: 'live', published: true }, { id: 'old', name: 'Gammal', operatorId: 'north', compositionId: 'b', game: 'blackjack', state: 'archived', published: true }, { id: 'x', name: 'X', operatorId: 'other', compositionId: 'a', game: 'blackjack', state: 'live', published: true }], revisions: { project: 'p', administration: 'a' } };

test('the server gives the form scenes with their dealers and only this company\'s tables', () => {
  const north = administration.operators[0];
  assert.deepEqual(pages.sceneChoices(administration, north), [{ id: 'a', name: 'Lobbyn', dealers: ['Vera'], tables: ['VIP'] }, { id: 'b', name: 'Salong', dealers: [], tables: [] }]);
  assert.deepEqual(pages.standardTables(administration, north), [{ id: 'vip', name: 'VIP' }]);
  assert.equal(pages.sceneChoices({ ...administration, compositions: [{ id: 'x', name: 'Mobile Phone Lane' }] }, north)[0].name, 'Standardscen');
  assert.deepEqual(pages.selectionStart(north), { lanes: ['a'], revision: 3, assignment: view() });
  assert.deepEqual(pages.selectionStart({ packageRevision: null }), { lanes: [], revision: null, assignment: null });
});

function page(file, { teamRead } = {}) {
  const local = jsxRequire(import.meta.url);
  return jsxRequire(import.meta.url, { '@/components/portal/ui': local('../../components/portal/ui.tsx'), '@/components/admin/admin-companies.mjs': companies, '@/components/admin/company-pages.mjs': pages,
    '@/components/admin/company-new-form': local('../../components/admin/company-new-form.tsx'), '@/components/admin/company-selection-form': local('../../components/admin/company-selection-form.tsx'),
    '@/components/admin/company-team-panel': local('../../components/admin/company-team-panel.tsx'), '@/components/admin/company-settings-cards': local('../../components/admin/company-settings-cards.tsx'),
    '@/lib/admin-pages': { adminSession: async () => ({}), readAdminCatalog: async () => ({ administration }), readAdminCompanyTeam: async () => teamRead },
    '@/lib/admin-reads': { tryAdminRead: async (_, read) => read() }, 'next/navigation': { notFound() { throw new Error('not-found'); } } })(file).default;
}
const render = async (file, props, options) => renderToStaticMarkup(await page(file, options)(props));
const params = id => ({ params: Promise.resolve({ id }) });
const teamRead = { operator: team(), standardRoles: roles };

test('the pages render one primary button, the right words and honest states', async () => {
  const pagesToRender = [['../../app/admin/companies/new/page.tsx', {}, 'Skapa bolag'], ['../../app/admin/companies/[id]/urval/page.tsx', params('north'), 'Spara'],
    ['../../app/admin/companies/[id]/team/page.tsx', params('north'), 'Bjud in'], ['../../app/admin/companies/[id]/settings/page.tsx', params('north'), 'Spara']];
  for (const [file, props, button] of pagesToRender) {
    const html = await render(file, props, { teamRead });
    assert.equal(primaries(html), 1, file);
    assert.match(html, new RegExp(`class="btn primary[^"]*"[^>]*>${button}`), file);
    assert.doesNotMatch(visible(html), FORBIDDEN, file);
  }
  const selectionHtml = await render('../../app/admin/companies/[id]/urval/page.tsx', params('north'));
  assert.match(selectionHtml, /Dealers och scener/); assert.match(selectionHtml, /Används av VIP/); assert.doesNotMatch(selectionHtml, /Publicera/);
  assert.match(await render('../../app/admin/companies/[id]/team/page.tsx', params('north'), { teamRead: null }), /Teamet kunde inte läsas/);
});

test('an unknown or archived company is a real not-found on every page', async () => {
  for (const file of ['urval', 'team', 'settings']) for (const id of ['gone', 'okand'])
    await assert.rejects(render(`../../app/admin/companies/[id]/${file}/page.tsx`, params(id), { teamRead }), /not-found/);
});

test('arkiverade spelbord: bolagets sida listar dem efter namn, märkta med dagen, så att de kan tas bort', () => {
  assert.deepEqual(companies.archivedTables({ archivedRooms: [{ id: 'b2', name: 'Övre', archivedAt: '2026-11-02T10:00:00.000Z' }, { id: 'b1', name: 'Bord 1', archivedAt: null }] }),
    [{ id: 'b1', name: 'Bord 1', archived: '' }, { id: 'b2', name: 'Övre', archived: '2 nov. 2026' }]);
  assert.deepEqual(companies.archivedTables({}), []);
});
