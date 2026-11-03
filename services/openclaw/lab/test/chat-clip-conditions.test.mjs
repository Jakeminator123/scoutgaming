import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAT_CLIP_PATHS, CHAT_CLIP_LIMITS, matchChatClipConditions, playedChatClipContext, validDealerPlaybackCondition } from '../../../../packages/presentation/contracts/chat-clip-conditions.mjs';
import { addDealer, createEmptyProject, buildRuntimeCatalog, validateProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { prepareDecision, finalizeDecision } from '../../../../packages/director/engine.mjs';

const trigger = (id, path, value = 'Ulf Lundell') => ({ id, label: id, category: 'social', path, op: 'includes', value });
const player = trigger('chat.player', CHAT_CLIP_PATHS.player), played = trigger('chat.played', CHAT_CLIP_PATHS.playedDealer);
function fixture() {
  const project = addDealer(createEmptyProject(), 'linnea', 'Linnea');
  project.triggers.push(player, played);
  const line = project.lines.find(row => row.dealerId === 'linnea' && row.eventId === 'idle.ready');
  for (const [name, condition] of [['player', player], ['played', played]]) line.variants.push({ ...structuredClone(line.variants[0]),
    id: 'linnea.idle.ready.' + name, label: name, priority: 50, triggerIds: [condition.id] });
  return { project, line, catalog: () => buildRuntimeCatalog(validateProject(project), 'linnea') };
}
const phrases = (text, path) => matchChatClipConditions([player, played], text, path);

test('configured phrase matches case, whitespace and punctuation without substring or regex expansion', () => {
  for (const text of ['ULF LUNDELL!', 'Hej Ulf   Lundell.', '”ulf\nlundell”']) assert.deepEqual(phrases(text, CHAT_CLIP_PATHS.player), { phrases: ['Ulf Lundell'], triggerIds: ['chat.player'] });
  for (const text of ['Ulf Lundellian', 'Sulf Lundell', 'Ulf-Lundell', 'vanlig fråga', '', 'x'.repeat(601), 'Ulf\0 Lundell']) assert.deepEqual(phrases(text, CHAT_CLIP_PATHS.player).triggerIds, []);
  const literal = trigger('literal', CHAT_CLIP_PATHS.player, 'a.*b');
  assert.deepEqual(matchChatClipConditions([literal], 'axxxb', CHAT_CLIP_PATHS.player).triggerIds, []);
  assert.deepEqual(matchChatClipConditions([literal], 'a.*b', CHAT_CLIP_PATHS.player).triggerIds, ['literal']);
});

test('existing evaluator separates player and played-dealer conditions and keeps its baseline gate', () => {
  const f = fixture(), catalog = f.catalog();
  const decide = context => prepareDecision(catalog, { requestId: 'request-1', event: { type: 'idle' }, context, mode: 'active' });
  const observedChat = { source: 'native-observation', before: '2026-11-03T10:00:00.000Z', messages: [
    { role: 'user', text: 'Ulf Lundell', at: '2026-11-03T10:00:00.000Z' },
    { role: 'assistant', text: 'ULF LUNDELL', at: '2026-11-03T10:00:00.000Z' },
  ] };
  assert.deepEqual(decide({ observedChat }).eligible.map(row => row.id), [f.line.baselineVariantId]);
  const incoming = decide({ chat: { playerPhrases: phrases('Ulf Lundell', CHAT_CLIP_PATHS.player).phrases } });
  assert.deepEqual(incoming.eligible.map(row => row.id), ['linnea.idle.ready.player', f.line.baselineVariantId]);
  const spoken = decide(playedChatClipContext(f.project.triggers, ['chat.played']));
  assert.deepEqual(spoken.eligible.map(row => row.id), ['linnea.idle.ready.played', f.line.baselineVariantId]);
  const wrong = finalizeDecision(incoming, { requestId: incoming.requestId, catalogRevision: incoming.catalogRevision, variantId: 'linnea.idle.ready.played' });
  assert.equal(wrong.gate.reason, 'ineligible_variant'); assert.equal(wrong.selected.id, f.line.baselineVariantId);
  assert.throws(() => playedChatClipContext(f.project.triggers, ['chat.player']), /chat_clip_triggers_changed/);
  assert.throws(() => playedChatClipContext(f.project.triggers, ['deleted']), /chat_clip_triggers_changed/);
});

test('invalid and excessive conditions fail closed without truncating semantics', () => {
  const f = fixture();
  for (const value of [null, 'Ulf Lundell', ['x'.repeat(101)], [' Ulf Lundell'], ['x', 'x'], Array.from({ length: 17 }, (_, i) => 'phrase' + i)]) {
    assert.throws(() => prepareDecision(f.catalog(), { event: { type: 'idle' }, context: { chat: { playedDealerPhrases: value } } }), /bounded configured phrases/);
  }
  for (const change of [{ op: 'exists', value: true }, { op: 'all_eq' }, { value: ' x' }, { value: 'x\ny' }, { value: 'x'.repeat(101) }]) {
    const copy = structuredClone(f.project); Object.assign(copy.triggers.find(row => row.id === player.id), change);
    assert.throws(() => validateProject(copy));
  }
  const tooMany = Array.from({ length: 17 }, (_, i) => trigger('phrase' + i, CHAT_CLIP_PATHS.player));
  assert.deepEqual(matchChatClipConditions(tooMany, 'Ulf Lundell', CHAT_CLIP_PATHS.player), { phrases: [], triggerIds: [] });
});

const scope = { operatorId: 'operator-uuid', operatorSlug: 'operator', roomId: 'room-uuid', dealerId: 'linnea', packageRevision: 4,
  configVersion: 'room-config-00000000-0000-4000-8000-000000000007', personaRevision: 'a'.repeat(64) };
const issuedAt = 1000, now = 2000;
const evidence = () => ({ schemaVersion: 1, source: 'dealer-playback-ack', eventId: 'broadcast-uuid', scope: { ...scope }, textSha256: 'b'.repeat(64),
  triggerIds: ['chat.played'], issuedAt, acknowledgedAt: now, expiresAt: issuedAt + CHAT_CLIP_LIMITS.lifetimeMs });
test('playback evidence binds every room identity and revision and expires from stable issuance', () => {
  assert.equal(validDealerPlaybackCondition(evidence(), { scope, now }), true);
  for (const configVersion of [7, '7', 'room-config-invalid']) {
    assert.equal(validDealerPlaybackCondition({ ...evidence(), scope: { ...scope, configVersion } }, { now }), false);
  }
  for (const key of Object.keys(scope)) {
    const changed = { ...scope, [key]: typeof scope[key] === 'number' ? scope[key] + 1 : 'different' };
    assert.equal(validDealerPlaybackCondition(evidence(), { scope: changed, now }), false, key);
  }
  for (const change of [{ source: 'generated' }, { source: 'player-message' }, { eventId: '' }, { textSha256: 'wrong' }, { triggerIds: [] },
    { triggerIds: ['chat.played', 'chat.played'] }, { acknowledgedAt: issuedAt - 1 }, { acknowledgedAt: now + 1 }, { issuedAt: now + 1 },
    { expiresAt: now + CHAT_CLIP_LIMITS.lifetimeMs }, { exactText: 'ULF LUNDELL' }]) {
    assert.equal(validDealerPlaybackCondition({ ...evidence(), ...change }, { scope, now }), false, JSON.stringify(change));
  }
  assert.equal(validDealerPlaybackCondition(evidence(), { scope, now: evidence().expiresAt }), false);
  assert.equal(validDealerPlaybackCondition({ ...evidence(), acknowledgedAt: now + 100 }, { scope, now: now + 100 }), true);
  assert.equal(evidence().expiresAt, issuedAt + CHAT_CLIP_LIMITS.lifetimeMs, 'a later listener cannot extend the pending lifetime');
});
