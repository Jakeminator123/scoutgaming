import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePresentationPackage } from '../../../../packages/presentation/contracts/presentation-layers.mjs';
import { defaultCompositionSettings } from '../../../../packages/presentation/contracts/composition-settings.mjs';
import { canonicalStudioJson } from '../../../../packages/studio-registry/server/document-contract.mjs';
import { mergeOperatorMaterials, withoutOperatorMaterials, MAX_LANE_LAYER_CHOICES } from '../../../../packages/presentation/server/operator-material-merge.mjs';
import { operatorTableBinding, operatorTableFits, mergeOperatorMaterialsForPublication, presentationFits,
  operatorMaterialFingerprint } from '../../lib/operator-material-publication.mjs';
import { filmedProfileFor } from '../../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import { STANDARD_FILM_BANK_ID, registeredFilmedProfile, registeredFilmedProfileById } from '../../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import { studioCopyProfile } from '../../../../test/fixtures/native-room-game-material.mjs';

// Bolagets eget material at publication, as pure data: which lanes receive a
// company's approved backgrounds and table graphics, and what is refused.
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const asset = (n, role = 'background') => ({ schemaVersion: 1, id: uuid(n), role, label: `Material ${n}`, sha256: String(n % 10).repeat(64),
  size: 4096, contentType: 'image/png', width: 1920, height: 1080,
  pathname: `croupier/media/${role === 'background' ? 'backgrounds' : 'tables'}/${uuid(n)}/${String(n % 10).repeat(64)}.png` });
const material = (n, { role = 'background', state = 'approved', laneId = 'open', at = n } = {}) => ({ materialId: uuid(n), revision: state === 'pending' ? 1 : 2,
  state, source: 'upload', role, asset: asset(n, role), occurredAtMs: at,
  tableBinding: role === 'table' ? { dealerId: 'astrid', profileId: 'profile', laneId, templateSha256: 'f'.repeat(64) } : null });
const lane = (id, patch = {}) => ({ id, label: `Miljö ${id}`, renderer: 'layered', dealers: ['astrid'],
  layers: { background: { enabled: true, mode: 'image', default: null, allowed: [] }, table: { enabled: true, default: null, allowed: [] },
    dealer: { enabled: true, default: 'astrid', allowed: ['astrid'] } },
  openclaw: { idle: 'active', deal: 'active', reveal: 'active', speak: 'active', probe: 'off' },
  operatorAdjustable: ['background', 'table', 'branding'], composition: defaultCompositionSettings(), ...patch });
function presentation() {
  const open = lane('open'), locked = lane('locked', { operatorAdjustable: ['branding'] }), baked = lane('baked'), flat = lane('flat');
  baked.layers.background.mode = 'baked'; delete flat.composition;
  open.layers.background = { ...open.layers.background, default: uuid(900), allowed: [uuid(900)] };
  return validatePresentationPackage({ schemaVersion: 1, projectRevision: 'project-1', lanes: [open, locked, baked, flat], assets: [asset(900)] });
}
const rooms = [{ id: 'room-a', name: 'Rum A', state: 'live', presentationLaneId: 'open', game: 'blackjack' },
  { id: 'room-b', name: 'Rum B', state: 'paused', presentationLaneId: 'locked', game: 'blackjack' }];
const fits = () => ({ ok: true });
const allowed = (value, laneId, role = 'background') => value.lanes.find(row => row.id === laneId).layers[role].allowed;

test('an approved background joins only lanes that unlock an image background, after Admin\'s own material', () => {
  const rows = [material(1), material(2, { state: 'pending' }), material(3, { state: 'rejected' }), material(4, { state: 'revoked' })];
  const { presentation: merged, warnings, changed } = mergeOperatorMaterials({ presentation: presentation(), materials: rows, rooms, tableFits: fits });
  assert.equal(changed, true); assert.deepEqual(warnings, []);
  assert.deepEqual(merged.assets.map(row => row.id), [uuid(900), uuid(1)], 'only approved material, after Admin\'s assets');
  assert.deepEqual(allowed(merged, 'open'), [uuid(900), uuid(1)]);
  for (const id of ['locked', 'baked', 'flat']) assert.deepEqual(allowed(merged, id), [], `${id} keeps Admin's lock`);
  assert.equal(merged.lanes.find(row => row.id === 'open').layers.background.default, uuid(900), 'the default stays Admin\'s');
  const onlyLocked = presentation(); onlyLocked.lanes = onlyLocked.lanes.filter(row => row.id !== 'open'); onlyLocked.assets = [];
  const none = mergeOperatorMaterials({ presentation: onlyLocked, materials: [material(1)], rooms, tableFits: fits });
  assert.equal(none.changed, false);
  assert.deepEqual(none.warnings.map(row => [row.materialId, row.code]), [[uuid(1), 'operator_material_locked']]);
});

test('merging is idempotent; revoked material leaves and Admin\'s own references are never stripped', () => {
  const rows = [material(1), material(2, { at: 5 })];
  const once = mergeOperatorMaterials({ presentation: presentation(), materials: rows, rooms, tableFits: fits }).presentation;
  const twice = mergeOperatorMaterials({ presentation: once, materials: rows, rooms, tableFits: fits });
  assert.equal(twice.changed, false); assert.equal(canonicalStudioJson(twice.presentation), canonicalStudioJson(once));
  const revoked = mergeOperatorMaterials({ presentation: once, materials: [material(1, { state: 'revoked' }), rows[1]], rooms, tableFits: fits });
  assert.deepEqual(revoked.presentation.assets.map(row => row.id), [uuid(900), uuid(2)]);
  assert.deepEqual(allowed(revoked.presentation, 'open'), [uuid(900), uuid(2)]);
  assert.equal(canonicalStudioJson(withoutOperatorMaterials(once, rows)), canonicalStudioJson(presentation()));
  // The same id as Admin's own default is Admin's asset: kept, never duplicated.
  const collision = { ...material(900), asset: asset(900) };
  const kept = mergeOperatorMaterials({ presentation: presentation(), materials: [collision], rooms, tableFits: fits });
  assert.equal(kept.changed, false); assert.deepEqual(kept.warnings.map(row => row.code), ['operator_material_conflict']);
  assert.equal(canonicalStudioJson(withoutOperatorMaterials(presentation(), [collision])), canonicalStudioJson(presentation()));
});

test('a table graphic joins only its bound lane when the landing check passes; misfits warn with the affected rooms', () => {
  const table = material(7, { role: 'table' });
  const good = mergeOperatorMaterials({ presentation: presentation(), materials: [table], rooms, tableFits: fits }).presentation;
  assert.deepEqual(allowed(good, 'open', 'table'), [uuid(7)]);
  for (const id of ['locked', 'baked', 'flat']) assert.deepEqual(allowed(good, id, 'table'), []);
  const misfit = mergeOperatorMaterials({ presentation: presentation(), materials: [table], rooms, tableFits: () => ({ ok: false, reason: 'placement' }) });
  assert.equal(misfit.changed, false);
  assert.deepEqual(misfit.warnings, [{ materialId: uuid(7), role: 'table', code: 'operator_material_table_mismatch', laneIds: ['open'],
    rooms: [{ id: 'room-a', name: 'Rum A', state: 'live' }], reason: 'placement' }]);
  const stale = mergeOperatorMaterials({ presentation: good, materials: [table], rooms, tableFits: () => ({ ok: false, reason: 'dealer' }) });
  assert.deepEqual(allowed(stale.presentation, 'open', 'table'), [], 'a binding that no longer fits leaves the next package');
  const roulette = mergeOperatorMaterials({ presentation: presentation(), materials: [table], rooms: [{ ...rooms[0], game: 'roulette' }], tableFits: fits });
  assert.deepEqual(roulette.warnings.map(row => row.code), ['operator_material_game_mismatch']);
  const missing = mergeOperatorMaterials({ presentation: presentation(), materials: [material(8, { role: 'table', laneId: 'gone' })], rooms, tableFits: fits });
  assert.deepEqual(missing.warnings.map(row => [row.code, row.reason]), [['operator_material_table_mismatch', 'lane']]);
  const locked = mergeOperatorMaterials({ presentation: presentation(), materials: [material(9, { role: 'table', laneId: 'locked' })], rooms, tableFits: fits });
  assert.deepEqual(locked.warnings.map(row => [row.code, row.rooms.map(room => room.id)]), [['operator_material_locked', ['room-b']]]);
});

test('the package limits hold: 32 choices per lane, 128 files and the branding size predicate', () => {
  const full = presentation(), open = full.lanes.find(row => row.id === 'open');
  for (let n = 100; open.layers.background.allowed.length < MAX_LANE_LAYER_CHOICES; n++) { full.assets.push(asset(n)); open.layers.background.allowed.push(uuid(n)); }
  const crowded = mergeOperatorMaterials({ presentation: full, materials: [material(1)], rooms, tableFits: fits });
  assert.equal(crowded.changed, false); assert.deepEqual(crowded.warnings.map(row => row.code), ['operator_material_package_full']);
  // 1 + 96 table + 31 background files: the 128-file package is full.
  const many = presentation(), others = many.lanes.filter(row => row.id !== 'open');
  for (let n = 200; n < 296; n++) { many.assets.push(asset(n, 'table')); others[Math.floor((n - 200) / 32)].layers.table.allowed.push(uuid(n)); }
  for (let n = 300; n < 331; n++) { many.assets.push(asset(n)); others[0].layers.background.allowed.push(uuid(n)); }
  assert.equal(many.assets.length, 128);
  const capped = mergeOperatorMaterials({ presentation: validatePresentationPackage(many), materials: [material(1)], rooms, tableFits: fits });
  assert.equal(capped.changed, false); assert.deepEqual(capped.warnings.map(row => row.code), ['operator_material_package_full']);
  const rows = [material(1), material(2), material(3)];
  let budget = 2;
  const sized = mergeOperatorMaterials({ presentation: presentation(), materials: rows, rooms, tableFits: fits,
    fits: candidate => candidate.assets.length <= 1 + budget });
  assert.deepEqual(sized.presentation.assets.map(row => row.id), [uuid(900), uuid(1), uuid(2)], 'the newest addition leaves first');
  assert.deepEqual(sized.warnings.map(row => [row.materialId, row.code]), [[uuid(3), 'operator_material_package_full']]);
  budget = 0;
  assert.equal(mergeOperatorMaterials({ presentation: presentation(), materials: rows, rooms, tableFits: fits, fits: candidate => candidate.assets.length <= 1 + budget }).changed, false);
});
test('the server binds a table graphic to the filmed landing template of its lane, dealer and placement', () => {
  // A dealer with the standard bank's landings (a studio copy or an inheriting dealer), beside Dragan's own.
  const standard = registeredFilmedProfileById(STANDARD_FILM_BANK_ID), profileFor = id => id === 'jakob-2' ? standard : registeredFilmedProfile(id);
  const lane = { id: 'standard-lane', dealers: ['jakob-2'], composition: defaultCompositionSettings() };
  const binding = operatorTableBinding('jakob-2', lane, { profileFor });
  assert.deepEqual(Object.keys(binding).sort(), ['dealerId', 'laneId', 'profileId', 'templateSha256']);
  assert.equal(binding.profileId, STANDARD_FILM_BANK_ID); assert.match(binding.templateSha256, /^[a-f0-9]{64}$/);
  assert.equal(operatorTableBinding('astrid', lane, { profileFor }), null, 'no filmed profile, no table graphic');
  const row = { tableBinding: binding };
  assert.deepEqual(operatorTableFits(row, lane, { profileFor }), { ok: true });
  const gameUi = structuredClone(lane); gameUi.composition.tableFront = true;
  assert.deepEqual(operatorTableFits(row, gameUi, { profileFor }), { ok: true }, 'only dealer and table placement matter');
  const moved = structuredClone(lane); moved.composition.desktop.table.x = .05; moved.composition.mobile.table.x = .05;
  assert.deepEqual(operatorTableFits(row, moved, { profileFor }), { ok: false, reason: 'placement' }, 'phone and desktop no longer share one template');
  assert.deepEqual(operatorTableFits({ tableBinding: { ...binding, templateSha256: '0'.repeat(64) } }, lane, { profileFor }), { ok: false, reason: 'placement' });
  assert.deepEqual(operatorTableFits(row, { ...lane, id: 'other-lane' }, { profileFor }), { ok: false, reason: 'lane' });
  assert.deepEqual(operatorTableFits(row, { ...lane, dealers: ['dragan'] }, { profileFor }), { ok: false, reason: 'dealer' });
  // The standard bank and Dragan land on the same boxes; a dealer without landings does not.
  assert.deepEqual(operatorTableFits(row, { ...lane, dealers: ['jakob-2', 'dragan'] }, { profileFor }), { ok: true });
  assert.deepEqual(operatorTableFits(row, { ...lane, dealers: ['jakob-2', 'astrid'] }, { profileFor }), { ok: false, reason: 'dealer' }, 'every dealer must land on the same boxes');
  assert.deepEqual(operatorTableFits({ tableBinding: { ...binding, profileId: 'kevin-paow-older' } }, lane, { profileFor }), { ok: false, reason: 'dealer' });
});

test('a new dealer\'s table graphic is checked against the frozen studio landings, not the code register', () => {
  const filmedProfile = studioCopyProfile('jakob-2','standard'), base = presentation(), open = base.lanes[0];
  open.dealers = ['jakob-2']; open.layers.dealer = { enabled: true, default: 'jakob-2', allowed: ['jakob-2'] };
  const frozen = { ...base, schemaVersion: 2, registeredDealers: [{ id: 'jakob-2', label: 'Jakob 2', idle: null, filmedProfile }] };
  const binding = operatorTableBinding('jakob-2', open, { profileFor: id => filmedProfileFor(id, { registeredDealers: frozen.registeredDealers }) });
  assert.equal(binding.profileId, filmedProfile.id);
  assert.equal(operatorTableBinding('jakob-2', open), null, 'the code register alone has no landings for a new dealer');
  const row = { ...material(7, { role: 'table' }), tableBinding: binding };
  const merged = mergeOperatorMaterialsForPublication({ presentation: frozen, rows: [row], rooms, fits: () => true });
  assert.deepEqual(merged.warnings, []); assert.deepEqual(allowed(merged.presentation, 'open', 'table'), [uuid(7)]);
  const unfrozen = mergeOperatorMaterialsForPublication({ presentation: { ...frozen, registeredDealers: [{ id: 'jakob-2', label: 'Jakob 2', idle: null }] }, rows: [row], rooms, fits: () => true });
  assert.deepEqual(unfrozen.warnings.map(row => [row.code, row.reason]), [['operator_material_table_mismatch', 'dealer']]);
});

test('without rows the publisher keeps its own presentation object; the fingerprint names every decision', () => {
  const base = presentation();
  assert.equal(mergeOperatorMaterialsForPublication({ presentation: base, rows: [], rooms, fits: () => true }).presentation, base);
  const unchanged = mergeOperatorMaterialsForPublication({ presentation: base, rows: [material(2, { state: 'pending' })], rooms, fits: () => true });
  assert.equal(unchanged.presentation, base, 'a waiting row changes nothing');
  assert.equal(presentationFits({ branding: { name: 'North' }, base })(base), true);
  assert.equal(presentationFits({ branding: { name: 'x'.repeat(9000) }, base })(base), false, 'sized against the branding being published');
  assert.notEqual(operatorMaterialFingerprint([material(1)]), operatorMaterialFingerprint([material(1, { state: 'revoked' })]));
  assert.equal(operatorMaterialFingerprint([]), operatorMaterialFingerprint(undefined));
});

test('a row that never was in a package never strips anything, even with the id and file of Admin material', () => {
  const admin = { ...material(900), asset: asset(900) };
  // Admin's asset only in allowed (no default) is strippable by an approved owner only.
  const value = presentation(), open = value.lanes.find(row => row.id === 'open');
  open.layers.background.default = null;
  const checked = validatePresentationPackage(value);
  for (const state of ['pending', 'rejected']) {
    assert.equal(canonicalStudioJson(withoutOperatorMaterials(checked, [{ ...admin, state }])), canonicalStudioJson(checked), state);
    const merged = mergeOperatorMaterials({ presentation: checked, materials: [{ ...admin, state }], rooms, tableFits: fits });
    assert.equal(merged.changed, false, state); assert.deepEqual(merged.warnings, []);
  }
});

test('an unreadable row is skipped with a warning; the package and the other material stay', () => {
  const once = mergeOperatorMaterials({ presentation: presentation(), materials: [material(1)], rooms, tableFits: fits }).presentation;
  const corrupt = { materialId: uuid(1), revision: 3, state: 'corrupt', asset: null, tableBinding: null };
  const result = mergeOperatorMaterials({ presentation: once, materials: [corrupt, material(2)], rooms, tableFits: fits });
  assert.deepEqual(result.presentation.assets.map(row => row.id), [uuid(900), uuid(1), uuid(2)], 'never trusted, never stripped');
  assert.deepEqual(result.warnings, [{ materialId: uuid(1), role: null, code: 'operator_material_corrupt', laneIds: ['open'], rooms: [{ id: 'room-a', name: 'Rum A', state: 'live' }] }]);
});

test('material goes only to lanes where the company has a room in this package', () => {
  const noRooms = mergeOperatorMaterials({ presentation: presentation(), materials: [material(1), material(7, { role: 'table' })], rooms: [], tableFits: fits });
  assert.equal(noRooms.changed, false);
  assert.deepEqual(noRooms.warnings.map(row => [row.materialId, row.code, row.laneIds]), [[uuid(1), 'operator_material_no_room', ['open']], [uuid(7), 'operator_material_no_room', ['open']]]);
});
