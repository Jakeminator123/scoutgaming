import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultCompositionSettings } from '../../../../packages/presentation/contracts/composition-settings.mjs';
import { isRoomMaterialChange } from '../../../../packages/operators/contracts/branding.mjs';
import { layerRights } from '../../lib/partner-package-view.mjs';
import { reviewOnlyRoom, roomMaterialDraft, tableCardChangeText, tableCardChanges, tableCardModel, tableCardPlan, tableCardScope, tableCardWords } from '../../lib/rooms/table-card.mjs';
import { createCompanySource, createTableCardFlow, materialWords, settingsNotReadyText } from '../../components/table-card-flow.mjs';

// Spelbordskortet: en plats avgör valen och varför ett val inte går (lib/rooms/table-card.mjs), och publiceringen går
// genom de smala vägar som redan finns (components/table-card-flow.mjs). Allt nätverk är en fixtur här.
const image = (id, role, label, width = 2048, height = role === 'table' ? 928 : 1080) => ({ id, role, label, contentType: 'image/png', width, height });
function lane(id, { dealer = 'goran', backgrounds = ['bg-hall', 'bg-roof'], tables = ['tbl-a'], baked = false, adjustable = ['background', 'table'] } = {}) {
  return { id, label: id, renderer: 'layered', dealers: [dealer], composition: defaultCompositionSettings(), operatorAdjustable: adjustable,
    layers: { background: { enabled: true, mode: baked ? 'baked' : 'image', default: baked ? null : backgrounds[0], allowed: baked ? [] : backgrounds },
      table: { enabled: true, default: tables[0], allowed: tables }, dealer: { enabled: true, default: dealer, allowed: [dealer] } } };
}
const ASSETS = [image('bg-hall', 'background', 'Kasinohallen'), image('bg-roof', 'background', 'Takvåningen'), image('bg-small', 'background', 'Loungen', 1280, 720),
  image('tbl-a', 'table', 'Bord A (V3)'), image('tbl-night', 'table', 'Natt')];
function fixture({ branding = {}, draft = null, allow = {}, explicit = true, lanes = [lane('scene-goran')], rooms = null, settings = { language: 'sv', limitPreset: 'casual' }, roomState = 'live' } = {}) {
  const roomRows = rooms ?? [{ id: 'goran-bord', label: 'Göran', presentationLaneId: lanes[0].id, game: 'blackjack' }];
  const state = { operatorId: 'north', packageRevision: 7, lanes: lanes.map(row => row.id), adjustable: [], canConfigure: true, branding: { lane: lanes[0].id, ...branding },
    draft, draftRevision: draft?.revision ?? 3, history: [], rooms: roomState === 'live' ? roomRows : [],
    presentation: { schemaVersion: 3, assets: ASSETS, lanes, registeredDealers: [{ id: 'goran', label: 'Göran' }, { id: 'orbit', label: 'Orbit' }], playback: {} } };
  const detail = { operator: { id: 'north', slug: 'north', name: 'North' }, packageRevision: 7, revisions: { package: 7, brandingDraft: state.draftRevision },
    canConfigure: { presentations: true, tables: true },
    assignment: { dealers: [{ id: 'goran', label: 'Göran' }], backgrounds: [{ id: 'bg-hall', label: 'Kasinohallen' }, { id: 'bg-roof', label: 'Takvåningen' }, { id: 'bg-small', label: 'Loungen', small: true }],
      tables: [{ id: 'tbl-a', label: 'Bord A (V3)' }, { id: 'tbl-night', label: 'Natt' }], limitPresets: ['casual', 'prive'], languages: ['sv', 'en'],
      allow: { dealer: false, background: true, tableAsset: true, limit: true, language: true, pause: true, ...allow },
      source: { dealers: explicit ? 'explicit' : 'derived', backgrounds: explicit ? 'explicit' : 'derived', tables: explicit ? 'explicit' : 'derived', limitPresets: 'explicit' } },
    rooms: roomRows.map(row => ({ id: row.id, name: row.label, game: row.game ?? 'blackjack', state: roomState, dealer: { id: 'goran', label: 'Göran' },
      settings: { published: settings, draft: null } })) };
  return { state, detail, room: { id: 'goran-bord', name: 'Göran', state: roomState, laneId: lanes[0].id } };
}
const model = (input = fixture(), admin = false) => tableCardModel({ ...input, admin });
const ids = field => field.options.map(option => [option.id, option.available, option.reason]);

test('the card offers the company lists, and a table not measured for the dealer says why instead of disappearing', () => {
  const card = model(fixture(), true);
  assert.equal(card.stop, '');
  assert.deepEqual(ids(card.fields.table), [['tbl-a', true, ''], ['tbl-night', false, 'Inte uppmätt för Göran.']]);
  assert.deepEqual(ids(card.fields.background), [['bg-hall', true, ''], ['bg-roof', true, ''], ['bg-small', false, 'Liten bild, under 1920 × 1080.']]);
  assert.deepEqual(card.fields.table.options.map(option => option.label), ['Bord A', 'Natt'], 'inga märkningar eller id:n i namnen');
  assert.equal(card.fields.table.valueLabel, 'Bord A');
  assert.equal(card.fields.dealer, undefined, 'Admins kort har ingen dealer');
  // Admin ser alla nivåer, och de bolaget inte har med orsak; bolaget ser bara sina.
  assert.deepEqual(ids(card.fields.limitPreset), [['casual', true, ''], ['prive', true, ''], ['high', false, 'Bolaget har inte nivån. Bocka i den under Får använda.']]);
  assert.deepEqual(model().fields.limitPreset.options.map(option => option.id), ['casual', 'prive']);
  assert.deepEqual(model().fields.language.options.map(option => option.label), ['Svenska', 'Engelska']);
});

test('a saved choice the scene no longer offers is shown with the reason and what players see instead', () => {
  const card = model(fixture({ branding: { roomOverrides: { 'goran-bord': { table: 'tbl-night' } } } }));
  assert.equal(card.fields.table.value, 'tbl-a');
  assert.deepEqual(card.fields.table.lost, { id: 'tbl-night', label: 'Natt', reason: 'Inte uppmätt för Göran.' });
});

test('the company changes only what Scoutgaming has given it, with the same rule the server applies', () => {
  const input = fixture({ allow: { background: false, limit: false } });
  const card = model(input);
  assert.equal(card.fields.background.editable, false);
  assert.equal(card.fields.background.reason, 'Scoutgaming väljer bakgrunden.');
  assert.equal(card.fields.limitPreset.reason, 'Scoutgaming väljer nivån.');
  assert.equal(card.fields.table.editable, true);
  assert.equal(card.fields.language.editable, true);
  // Samma regel som partner-branding-api.mjs prövar på servern.
  assert.deepEqual([...layerRights(input.state.presentation.lanes[0], { assignment: input.detail.assignment })].sort(), ['table']);
  assert.deepEqual([...layerRights(input.state.presentation.lanes[0], { admin: true })].sort(), ['background', 'dealer', 'table']);
  // Utan uttryckliga listor smalnar allow av det scenen ger: en scen utan bakgrundsrätt ger ingen.
  const derived = fixture({ explicit: false, lanes: [lane('scene-goran', { adjustable: ['table'] })] });
  assert.equal(model(derived).fields.background.reason, 'Scoutgaming väljer bakgrunden.');
  assert.equal(model(derived, true).fields.background.reason, '', 'Admin väljer det scenen tillåter');
  assert.match(tableCardScope(card).own, /^Öppet eller pausat, bord från början och språk, och panel och marker/);
});

test('a baked background, a paused table and a dealer the company may change', () => {
  const baked = model(fixture({ lanes: [lane('scene-goran', { baked: true })] }), true);
  assert.equal(baked.fields.background.reason, 'Bakgrunden ingår i dealerns film.');
  assert.deepEqual(baked.fields.background.options, []);
  const paused = model(fixture({ roomState: 'pending' }));
  assert.equal(paused.open, false);
  for (const key of ['background', 'table', 'limitPreset', 'language']) assert.equal(paused.fields[key].reason, 'Spelbordet är pausat. Öppna det för att ändra.', key);
  assert.equal(paused.pause.can, true, 'bolaget med rätten kan öppna det igen');
  assert.equal(model(fixture({ allow: { pause: false } })).pause.can, false);
  const dealer = fixture({ allow: { dealer: true }, lanes: [lane('scene-goran', { adjustable: ['background', 'table', 'dealer'] })] });
  dealer.state.roomDealerChoices = { 'goran-bord': ['goran', 'orbit'] };
  assert.deepEqual(model(dealer).fields.dealer.options.map(option => option.label), ['Göran', 'Orbit']);
  assert.equal(model(dealer, true).fields.dealer, undefined);
});

test('the plan, the changed line and the problems that stop before anything is sent', () => {
  const card = model();
  const picks = { table: 'tbl-a', background: 'bg-roof', language: 'en' };
  const plan = tableCardPlan(card, picks);
  assert.equal(plan.problem, '');
  assert.deepEqual(plan.material, { background: 'bg-roof' });
  assert.deepEqual(plan.settings, { language: 'en', limitPreset: 'casual' });
  assert.equal(tableCardChangeText(tableCardChanges(card, picks)), 'Ändrat: bakgrunden från början (Kasinohallen → Takvåningen) och språket (Svenska → Engelska).');
  assert.equal(tableCardPlan(card, { table: 'tbl-night' }).problem, 'Inte uppmätt för Göran.');
  assert.equal(tableCardPlan(model(fixture({ allow: { background: false } })), { background: 'bg-roof' }).problem, 'Scoutgaming väljer bakgrunden.');
  const missing = model(fixture({ settings: null }), true);
  assert.equal(tableCardPlan(missing, { background: 'bg-roof' }).problem, 'Spelbordet har ingen nivå och inget språk än. Välj dem också.');
  assert.equal(tableCardPlan(missing, { language: 'sv' }).problem, 'Välj både nivå och språk.');
  assert.equal(tableCardPlan(missing, { language: 'sv', limitPreset: 'prive', background: 'bg-roof' }).problem, '');
  // Bolaget som får välja nivå och språk väljer dem i samma steg. Ett bolag som inte får det (Scoutgaming väljer dem)
  // stoppas inte: dess publicering kräver dem inte, och kortet ber inte om ett val som inte går att göra.
  assert.equal(tableCardPlan(model(fixture({ settings: null })), { background: 'bg-roof' }).problem, 'Spelbordet har ingen nivå och inget språk än. Välj dem också.');
  const company = model(fixture({ settings: null, allow: { limit: false, language: false } }));
  assert.equal(company.fields.language.reason, 'Scoutgaming väljer språket.');
  assert.deepEqual(tableCardPlan(company, { background: 'bg-roof' }), { changes: tableCardChanges(company, { background: 'bg-roof' }), material: { background: 'bg-roof' }, settings: null, problem: '' });
});

test('the material draft changes only this table and never overwrites another open draft', () => {
  const input = fixture({ branding: { console: 'ink', roomOverrides: { other: { table: 'tbl-a' } } } });
  const { branding } = roomMaterialDraft(input.state, 'goran-bord', { background: 'bg-roof' });
  assert.deepEqual(branding, { lane: 'scene-goran', console: 'ink', roomOverrides: { other: { table: 'tbl-a' }, 'goran-bord': { background: 'bg-roof' } } });
  assert.equal(isRoomMaterialChange(input.state.branding, branding, 'goran-bord'), true);
  const foreign = fixture({ draft: { revision: 4, basePackageRevision: 7, branding: { lane: 'scene-goran', console: 'gold' } } });
  assert.match(roomMaterialDraft(foreign.state, 'goran-bord', { background: 'bg-roof' }, { admin: true }).problem, /opublicerade val i Partnerportalen/);
  assert.match(roomMaterialDraft(foreign.state, 'goran-bord', { background: 'bg-roof' }).problem, /Bolagets standard/);
  // Ett tidigare försök för samma spelbord ersätts av det som visas nu.
  const earlier = fixture({ draft: { revision: 4, basePackageRevision: 7, branding: { lane: 'scene-goran', roomOverrides: { 'goran-bord': { table: 'tbl-a' } } } } });
  assert.deepEqual(roomMaterialDraft(earlier.state, 'goran-bord', { background: 'bg-roof' }).branding.roomOverrides, { 'goran-bord': { background: 'bg-roof' } });
  assert.equal(reviewOnlyRoom({ changes: [{ roomId: 'goran-bord' }], affectedRooms: ['goran-bord'] }, 'goran-bord'), true);
  assert.equal(reviewOnlyRoom({ changes: [{ roomId: null }], affectedRooms: ['goran-bord'] }, 'goran-bord'), false);
  assert.equal(reviewOnlyRoom({ changes: [{ roomId: 'goran-bord' }], affectedRooms: ['goran-bord', 'other'] }, 'goran-bord'), false);
});

// En isolerad server för flödet: bolagets två läsningar, materialvalens tre steg, spelinställningarna och paus.
// lostReply: 'settings' eller 'material' publicerar på servern men svaret når aldrig fram (502).
function server(input = fixture(), { admin = false, ready = true, failMaterial = null, reviewRooms = null, lostReply = null } = {}) {
  let { state, detail } = structuredClone(input);
  let settingsDraft = null, adminRevision = 'admin-1';
  const calls = [];
  const json = (value, status = 200) => Response.json(value, { status });
  const receipt = () => ({ ok: true, operatorId: 'north', roomId: 'goran-bord', ...(admin ? { administrationRevision: adminRevision } : {}), packageRevision: state.packageRevision,
    draft: settingsDraft, published: { configVersion: `config-${state.packageRevision}`, packageRevision: state.packageRevision, gameConfig: detail.rooms[0].settings.published, betMs: 20000, actionMs: 15000 },
    publication: { ready } });
  const fetchImpl = async (url, init = {}) => {
    const path = new URL(url, 'https://fixture.invalid').pathname.replace(/^\/admin-app/, ''), body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method: init.method ?? 'GET', path, body });
    if (path === '/api/partner/branding' && !body) return json(state);
    if (path === '/api/partner/assignment') return json(detail);
    if (path === '/api/partner/branding') {
      if (body.expectedPackageRevision !== state.packageRevision || body.expectedDraftRevision !== state.draftRevision) return json({ error: 'conflict' }, 409);
      if (body.action === 'save-draft') { state = { ...state, draftRevision: state.draftRevision + 1, draft: { revision: state.draftRevision + 1, basePackageRevision: state.packageRevision, branding: body.branding } }; return json(state); }
      if (body.action === 'review') return json({ reviewToken: 'review-1', draftRevision: state.draftRevision, packageRevision: state.packageRevision, branding: state.draft.branding,
        changes: [{ roomId: 'goran-bord', key: 'roomOverrides.background', before: null, after: 'bg-roof' }], affectedRooms: reviewRooms ?? ['goran-bord'] });
      if (failMaterial) return json({ error: 'no', reason: failMaterial }, 422);
      state = { ...state, packageRevision: state.packageRevision + 1, branding: state.draft.branding, draft: null, draftRevision: state.draftRevision + 1 };
      detail = { ...detail, revisions: { ...detail.revisions, package: state.packageRevision } };
      return lostReply === 'material' ? json({ error: 'gateway' }, 502) : json(state);
    }
    if (path === '/api/admin/room-game-config' && !body) return json(receipt());
    if (path === '/api/admin/room-game-config' || path === '/api/partner/room-settings') {
      if (body.expectedPackageRevision !== state.packageRevision) return json({ error: 'conflict' }, 409);
      if (body.action === 'save-draft') { settingsDraft = { revision: 'room-config-11111111-1111-1111-1111-111111111111', gameConfig: body.gameConfig }; adminRevision = 'admin-2'; return json(receipt()); }
      const config = settingsDraft.gameConfig; settingsDraft = null; adminRevision = 'admin-3';
      state = { ...state, packageRevision: state.packageRevision + 1, draftRevision: state.draft ? state.draftRevision + 1 : state.draftRevision };
      detail = { ...detail, revisions: { ...detail.revisions, package: state.packageRevision }, rooms: detail.rooms.map(row => ({ ...row, settings: { published: config, draft: null } })) };
      return lostReply === 'settings' ? json({ error: 'gateway' }, 502) : json(receipt());
    }
    if (path === '/api/partner/room-state') {
      if (body.expectedState === 'live' && body.state === 'live') return json({ error: 'bad' }, 400);
      if (body.state === 'live' && input.adminPaused) return json({ error: 'conflict', reason: 'admin-pause' }, 409);
      detail = { ...detail, rooms: detail.rooms.map(row => ({ ...row, state: body.state })) };
      return json({ ok: true, room: { id: 'goran-bord', state: body.state }, packageRevision: state.packageRevision + 1 });
    }
    return json({ error: 'not found' }, 404);
  };
  return { fetchImpl, calls, writes: () => calls.filter(call => call.method === 'POST').map(call => `${call.path.split('/').at(-1)}:${call.body.action ?? call.body.state}`) };
}
async function flowFor(input, options = {}) {
  const s = server(input, options), published = [];
  const source = createCompanySource({ operatorSlug: 'north', operatorId: 'north', fetchImpl: s.fetchImpl });
  const flow = createTableCardFlow({ admin: options.admin, operatorId: 'north', operatorSlug: 'north', room: input.room, fetchImpl: s.fetchImpl, source, onPublished: value => published.push(value) });
  await flow.load();
  return { flow, s, published };
}

test('Admin publishes level and language first, then only this table material, with fresh revisions each step', async () => {
  const input = fixture();
  const { flow, s, published } = await flowFor(input, { admin: true });
  flow.pick('background', 'bg-roof'); flow.pick('language', 'en');
  flow.pick('table', 'tbl-night');
  assert.deepEqual(flow.getState().picks, { background: 'bg-roof', language: 'en' }, 'ett bord som inte är uppmätt går inte att välja');
  assert.equal(flow.view().canSave, true);
  await flow.save();
  assert.equal(flow.getState().error, '');
  assert.equal(flow.getState().notice, 'Publicerat. Syns för spelarna efter pågående runda.');
  assert.deepEqual(s.writes(), ['room-game-config:save-draft', 'room-game-config:publish', 'branding:save-draft', 'branding:review', 'branding:publish-room-material']);
  const posts = s.calls.filter(call => call.method === 'POST');
  assert.deepEqual(posts[0].body, { action: 'save-draft', operatorId: 'north', roomId: 'goran-bord', expectedAdministrationRevision: 'admin-1', expectedPackageRevision: 7, gameConfig: { language: 'en', limitPreset: 'casual' } });
  assert.deepEqual(posts[2].body.branding, { lane: 'scene-goran', roomOverrides: { 'goran-bord': { background: 'bg-roof' } } });
  assert.equal(posts[2].body.expectedPackageRevision, 8, 'materialvalet bygger på publiceringen efter nivå och språk');
  assert.deepEqual(posts[4].body, { action: 'publish-room-material', roomId: 'goran-bord', reviewToken: 'review-1', expectedDraftRevision: 4, expectedPackageRevision: 8 });
  assert.deepEqual(flow.getState().picks, {});
  assert.equal(flow.getState().model.fields.background.value, 'bg-roof');
  assert.equal(published.at(-1).packageRevision, 9);
});

test('the company publishes through its own routes and never sends a room id to the whole-draft publication', async () => {
  const { flow, s } = await flowFor(fixture());
  flow.pick('background', 'bg-roof'); flow.pick('limitPreset', 'prive');
  await flow.save();
  assert.deepEqual(s.writes(), ['room-settings:save-draft', 'room-settings:publish', 'branding:save-draft', 'branding:review', 'branding:publish']);
  const posts = s.calls.filter(call => call.method === 'POST');
  assert.deepEqual(posts[0].body, { action: 'save-draft', roomId: 'goran-bord', expectedPackageRevision: 7, expectedDraftRevision: null, gameConfig: { language: 'sv', limitPreset: 'prive' } });
  assert.equal(Object.hasOwn(posts.at(-1).body, 'roomId'), false);
});

test('a refused level or language publishes nothing, and another open draft stops before anything is sent', async () => {
  const notReady = await flowFor(fixture(), { admin: true, ready: false });
  notReady.flow.pick('language', 'en'); notReady.flow.pick('background', 'bg-roof');
  await notReady.flow.save();
  // Det nekade valet ligger inte kvar sparat: det publicerade sparas tillbaka (Admins spelbordspublicering använder utkastet).
  assert.deepEqual(notReady.s.writes(), ['room-game-config:save-draft', 'room-game-config:save-draft']);
  assert.deepEqual(notReady.s.calls.filter(call => call.method === 'POST')[1].body.gameConfig, { language: 'sv', limitPreset: 'casual' });
  assert.equal(notReady.flow.getState().error, 'Inget publicerades: Göran har inte allt material som valet behöver.');
  assert.deepEqual(notReady.flow.getState().picks, { language: 'en', background: 'bg-roof' }, 'valen finns kvar');
  // Bolagets väg: samma sak, med det nekade utkastets revision.
  const company = await flowFor(fixture(), { ready: false });
  company.flow.pick('limitPreset', 'prive');
  await company.flow.save();
  const back = company.s.calls.filter(call => call.method === 'POST');
  assert.deepEqual(company.s.writes(), ['room-settings:save-draft', 'room-settings:save-draft']);
  assert.deepEqual([back[1].body.expectedDraftRevision, back[1].body.gameConfig], ['room-config-11111111-1111-1111-1111-111111111111', { language: 'sv', limitPreset: 'casual' }]);
  assert.equal(settingsNotReadyText({ materialReason: 'native_material_speech_unbound' }, { dealer: 'Göran', language: 'sv' }), 'Göran saknar godkänt tal på svenska.');
  const foreign = await flowFor(fixture({ draft: { revision: 4, basePackageRevision: 7, branding: { lane: 'scene-goran', console: 'gold' } } }), { admin: true });
  foreign.flow.pick('background', 'bg-roof'); foreign.flow.pick('language', 'en');
  await foreign.flow.save();
  assert.deepEqual(foreign.s.writes(), []);
  assert.match(foreign.flow.getState().error, /opublicerade val i Partnerportalen/);
});

test('a review that reaches another table publishes nothing, and a later refusal says what did go out', async () => {
  const wide = await flowFor(fixture(), { admin: true, reviewRooms: ['goran-bord', 'other'] });
  wide.flow.pick('background', 'bg-roof');
  await wide.flow.save();
  assert.deepEqual(wide.s.writes(), ['branding:save-draft', 'branding:review']);
  assert.match(wide.flow.getState().error, /^Inget publicerades: Publiceringen skulle ändra mer än det här spelbordet/);
  const partial = await flowFor(fixture(), { failMaterial: 'not-offered' });
  partial.flow.pick('background', 'bg-roof'); partial.flow.pick('language', 'en');
  await partial.flow.save();
  assert.equal(partial.flow.getState().error, 'Nivå och språk är publicerade, men bakgrunden publicerades inte: Ett val som scenen inte längre erbjuder ligger kvar, här eller vid ett annat spelbord. Läs in igen; kortet visar var det ligger.');
  assert.deepEqual(partial.flow.getState().picks, { background: 'bg-roof' }, 'det som gick ut faller bort ur ändringarna');
  assert.deepEqual(partial.published, [null]);
});

test('an answer lost after the server published: the card reads again and says what went out, never Inget publicerades', async () => {
  const settings = await flowFor(fixture(), { admin: true, lostReply: 'settings' });
  settings.flow.pick('language', 'en'); settings.flow.pick('background', 'bg-roof');
  await settings.flow.save();
  assert.deepEqual(settings.s.writes(), ['room-game-config:save-draft', 'room-game-config:publish', 'branding:save-draft', 'branding:review', 'branding:publish-room-material'],
    'läsningen efteråt visar nivå och språk publicerade, så bakgrunden går ut som planerat');
  assert.equal(settings.flow.getState().error, '');
  assert.equal(settings.flow.getState().notice, 'Publicerat. Syns för spelarna efter pågående runda.');
  const material = await flowFor(fixture(), { lostReply: 'material' });
  material.flow.pick('background', 'bg-roof');
  await material.flow.save();
  assert.equal(material.flow.getState().error, '');
  assert.equal(material.flow.getState().notice, 'Publicerat. Syns för spelarna efter pågående runda.');
  assert.equal(material.flow.getState().model.fields.background.value, 'bg-roof');
  // Utan publicering på servern står felet kvar som förut.
  const refused = await flowFor(fixture(), { admin: true, ready: false });
  refused.flow.pick('language', 'en');
  await refused.flow.save();
  assert.match(refused.flow.getState().error, /^Inget publicerades: /);
});

test('the company pauses and opens its own table; a pause Scoutgaming set is explained', async () => {
  const { flow, s } = await flowFor(fixture());
  await flow.setOpen(false);
  assert.deepEqual(s.calls.filter(call => call.method === 'POST').map(call => call.body), [{ roomId: 'goran-bord', state: 'pending', expectedState: 'live', expectedPackageRevision: 7 }]);
  assert.equal(flow.getState().model.open, false);
  const held = await flowFor({ ...fixture({ roomState: 'pending' }), adminPaused: true });
  await held.flow.setOpen(true);
  assert.equal(held.flow.getState().error, 'Scoutgaming har pausat spelbordet. Be oss öppna det under Hjälp och kontakt.');
  const admin = await flowFor(fixture(), { admin: true });
  await admin.flow.setOpen(false);
  assert.deepEqual(admin.s.writes(), [], 'Admin pausar med sin egen knapp');
});

test('one read per company is shared by its cards and a foreign or unreadable answer is refused', async () => {
  const s = server();
  const source = createCompanySource({ operatorSlug: 'north', operatorId: 'north', fetchImpl: s.fetchImpl });
  await Promise.all([source.load(), source.load()]);
  assert.equal(s.calls.length, 2);
  const foreign = createCompanySource({ operatorSlug: 'north', operatorId: 'south', fetchImpl: s.fetchImpl });
  await assert.rejects(foreign.load(), /kunde inte läsas/);
  const denied = createCompanySource({ operatorSlug: 'north', operatorId: 'north', fetchImpl: async () => Response.json({}, { status: 403 }) });
  await assert.rejects(denied.load(), /saknar åtkomst/);
});

test('an old choice the scene no longer offers: the card says what to do, lets it go and publishes that', async () => {
  const input = fixture({ branding: { roomOverrides: { 'goran-bord': { table: 'tbl-night' } } } });
  const card = model(input, true);
  // Servern nekar varje publicering av materialvalen med valet kvar, så en annan ändring ensam går inte.
  assert.equal(tableCardPlan(card, { background: 'bg-roof' }).problem, 'Bordet Natt erbjuds inte längre här. Välj ett bord också, så tas det gamla valet bort.');
  // Att välja det som visas (förvalet) ersätter det gamla valet; att ta bort det gör att spelbordet följer Bolagets standard.
  assert.equal(tableCardChangeText(tableCardChanges(card, { table: 'tbl-a' })), 'Ändrat: bordet från början (Natt → Bord A).');
  const plan = tableCardPlan(card, { table: null, background: 'bg-roof' });
  assert.equal(plan.problem, '');
  assert.deepEqual(plan.material, { background: 'bg-roof', table: null });
  assert.equal(tableCardChangeText(plan.changes), 'Ändrat: bakgrunden från början (Kasinohallen → Takvåningen) och bordet från början (Natt → Bolagets standard).');
  assert.deepEqual(roomMaterialDraft(input.state, 'goran-bord', { table: null }).branding.roomOverrides, {});
  const { flow, s } = await flowFor(input, { admin: true });
  flow.pick('background', 'bg-roof');
  assert.equal(flow.view().canSave, false);
  assert.match(flow.view().text, /^Bordet Natt erbjuds inte längre här/);
  flow.release('table');
  assert.equal(flow.view().canSave, true);
  await flow.save();
  assert.equal(flow.getState().error, '');
  assert.deepEqual(s.writes(), ['branding:save-draft', 'branding:review', 'branding:publish-room-material']);
  assert.deepEqual(s.calls.find(call => call.body?.action === 'save-draft').body.branding.roomOverrides, { 'goran-bord': { background: 'bg-roof' } });
  assert.equal(flow.getState().model.fields.table.lost, undefined);
  assert.deepEqual(flow.getState().picks, {});
});

test('an old choice under Bolagets standard or at another open table is named before anything is sent', () => {
  const company = model(fixture({ branding: { table: 'tbl-night' } }));
  assert.equal(company.fields.table.lost.inherited, true, 'valet är bolagets förval, inte spelbordets');
  assert.equal(tableCardPlan(company, { background: 'bg-roof' }).problem, 'Bolagets standard har ett val som scenen inte längre erbjuder. Byt det under Bolagets standard först.');
  assert.match(tableCardPlan(company, { background: 'bg-roof' }, { admin: true }).problem, /under Bolagets standard i Partnerportalen först\.$/);
  const rooms = [{ id: 'goran-bord', label: 'Göran', presentationLaneId: 'scene-goran', game: 'blackjack' }, { id: 'vip', label: 'VIP · vip-20261104', presentationLaneId: 'scene-goran', game: 'blackjack' }];
  const other = model(fixture({ rooms, branding: { roomOverrides: { vip: { table: 'tbl-night' } } } }));
  assert.equal(other.fields.table.lost, undefined);
  assert.equal(tableCardPlan(other, { background: 'bg-roof' }).problem, 'Spelbordet VIP har ett val som scenen inte längre erbjuder. Byt det där först.');
  assert.equal(tableCardPlan(other, { language: 'en' }).problem, '', 'nivå och språk går ut ändå');
});

test('a roulette table gets background and table without level and language, on the way that worked before', async () => {
  const input = fixture({ rooms: [{ id: 'goran-bord', label: 'Göran', presentationLaneId: 'scene-goran', game: 'roulette' }], settings: null });
  const card = model(input, true);
  assert.deepEqual(Object.keys(card.fields), ['background', 'table']);
  assert.equal(card.settingsMissing, false);
  assert.equal(tableCardWords(card), 'bakgrund och bord');
  assert.equal(tableCardWords(model(fixture())), 'bakgrund, bord, nivå och språk');
  assert.deepEqual(tableCardPlan(card, { background: 'bg-roof' }), { changes: tableCardChanges(card, { background: 'bg-roof' }), material: { background: 'bg-roof' }, settings: null, problem: '' });
  // Admin publicerar hela utkastet (som bara har det här spelbordets val), som förut i Partnerportalen: den smala vägen är bara blackjack.
  const { flow, s } = await flowFor(input, { admin: true });
  flow.pick('background', 'bg-roof');
  await flow.save();
  assert.equal(flow.getState().error, '');
  assert.deepEqual(s.writes(), ['branding:save-draft', 'branding:review', 'branding:publish']);
  assert.equal(Object.hasOwn(s.calls.filter(call => call.method === 'POST').at(-1).body, 'roomId'), false);
  // Ett spelbord utan publicerade spelinställningar kan bolaget inte öppna igen, så kortet pausar det inte heller.
  assert.equal(model(input).pause.can, false);
  assert.match(tableCardScope(model(input)).own, /^Bakgrund och bord från början, och panel och marker/);
});

test('a table with its own panel and chips keeps them, shows them and can let them go', async () => {
  const input = fixture({ branding: { console: 'noir', roomOverrides: { 'goran-bord': { console: 'smaragd', chips: 'lyx', background: 'bg-roof' } } } });
  const card = model(input, true);
  assert.deepEqual(card.look, { keys: ['console', 'chips'], label: 'panel Smaragd och marker Lyx', editable: true, reason: '' });
  assert.match(tableCardScope(card).own, /Panel och marker: spelbordet har egna, som visas nedan\.$/);
  assert.match(tableCardScope(model()).own, /och panel och marker under Bolagets standard\.$/);
  const { flow, s } = await flowFor(input, { admin: true });
  flow.removeLook();
  assert.equal(flow.view().text, 'Ändrat: panel och marker (egna → Bolagets standard).');
  await flow.save();
  assert.equal(flow.getState().error, '');
  // Inget materialval: Admin publicerar som förut, inte på den smala vägen som bara tar bakgrund, bord och dealer.
  assert.deepEqual(s.writes(), ['branding:save-draft', 'branding:review', 'branding:publish']);
  assert.deepEqual(s.calls.find(call => call.body?.action === 'save-draft').body.branding, { lane: 'scene-goran', console: 'noir', roomOverrides: { 'goran-bord': { background: 'bg-roof' } } });
  assert.equal(flow.getState().model.look, null);
});

test('a refusal after level and language says which material did not go out, also for the dealer', async () => {
  const input = fixture({ allow: { dealer: true }, lanes: [lane('scene-goran', { adjustable: ['background', 'table', 'dealer'] })] });
  input.state.roomDealerChoices = { 'goran-bord': ['goran', 'orbit'] };
  const { flow } = await flowFor(input, { failMaterial: 'not-allowed' });
  flow.pick('dealer', 'orbit'); flow.pick('language', 'en');
  await flow.save();
  assert.equal(flow.getState().error, 'Nivå och språk är publicerade, men dealern publicerades inte: Scoutgaming väljer det här.');
  assert.equal(materialWords({ background: 'bg-roof', table: 'tbl-a' }), 'bakgrunden och bordet');
  assert.equal(materialWords({ console: null, chips: null }), 'panel och marker');
});

// Granskningen av rättningsrundan: Ta bort tar bort det opublicerade valet kortet visar, inte ett som någon annan sparat
// sedan, och säger aldrig "borttaget" när inget togs bort (ett spelbord som pausats under tiden).
test('Ta bort drops only the unpublished choice the card showed, and says so only when it did', async () => {
  const input = fixture();
  input.detail.rooms[0].settings.draft = { revision: 'room-config-22222222-2222-2222-2222-222222222222', gameConfig: { language: 'en', limitPreset: 'casual' } };
  const s = server(input);
  let later = null;
  // Det som någon annan gör efter att kortet lästes: bara tilldelningens läsning ändras.
  const fetchImpl = async (url, init = {}) => {
    const response = await s.fetchImpl(url, init);
    if (!later || init.method || !String(url).includes('/assignment')) return response;
    const detail = await response.json();
    return Response.json({ ...detail, rooms: detail.rooms.map(row => ({ ...row, ...later(row) })) });
  };
  const source = createCompanySource({ operatorSlug: 'north', operatorId: 'north', fetchImpl });
  const flow = createTableCardFlow({ operatorId: 'north', operatorSlug: 'north', room: input.room, fetchImpl, source });
  await flow.load();
  assert.deepEqual(flow.getState().model.settingsPending, { label: 'språket Engelska', editable: true, reason: '' });
  // Någon annan sparar ett annat val: inget tas bort, och kortet visar det nya.
  const other = { revision: 'room-config-33333333-3333-3333-3333-333333333333', gameConfig: { language: 'sv', limitPreset: 'prive' } };
  later = row => ({ settings: { ...row.settings, draft: other } });
  await flow.dropSettingsDraft();
  assert.deepEqual(s.writes(), []);
  assert.equal(flow.getState().error, 'Ett annat val av nivå och språk har sparats sedan sidan lästes. Kortet visar det nu; inget togs bort.');
  assert.equal(flow.getState().notice, '');
  assert.equal(flow.getState().model.settingsPending.label, 'nivån Privé');
  // Spelbordet pausas innan Ta bort når fram: inget tas bort, och kortet säger varför.
  later = row => ({ state: 'pending', settings: { ...row.settings, draft: other } });
  assert.equal(flow.getState().model.settingsPending.editable, true);
  await flow.dropSettingsDraft();
  assert.deepEqual(s.writes(), []);
  assert.equal(flow.getState().error, 'Spelbordet är pausat. Öppna det för att ändra.');
  assert.equal(flow.getState().notice, '');
  // Det som visas tas bort, med det visade utkastets revision och det publicerade valet.
  later = row => ({ settings: { ...row.settings, draft: other } });
  await flow.reload();
  await flow.dropSettingsDraft();
  assert.deepEqual(s.writes(), ['room-settings:save-draft']);
  assert.deepEqual(s.calls.find(call => call.method === 'POST').body,
    { action: 'save-draft', roomId: 'goran-bord', expectedPackageRevision: 7, expectedDraftRevision: other.revision, gameConfig: { language: 'sv', limitPreset: 'casual' } });
  assert.equal(flow.getState().notice, 'Det opublicerade valet är borttaget.');
});
