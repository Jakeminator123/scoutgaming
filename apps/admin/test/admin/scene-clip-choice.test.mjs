import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { clipChoiceLabel, clipChoiceOf, CLIP_CHOICES, phaseModeOf, phaseOptions, phaseSummary, withClipChoice, withPhaseMode } from '../../components/admin/scene-clip-choice.mjs';
import { LANE_PROBE_MODES, OPENCLAW_MODES, validateProject, createSeedProject, defaultPresentationLane } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { jsxRequire } from '../fixtures/jsx-require.mjs';

// Klippval på scenens sida (Jakob 8 nov 2026): ett läge sätter vila, giv, visa kort och tal på en gång i scenens
// lane.openclaw; olika faser visas som Blandat; Mer ändrar en fas i taget och behåller de andra.
const lane = openclaw => ({ ...defaultPresentationLane('astrid'), openclaw: { idle: 'rules', deal: 'rules', reveal: 'rules', speak: 'rules', probe: 'off', ...openclaw } });

test('each of the four choices sets the four clip phases and leaves Bildgranskning alone', () => {
  assert.deepEqual(CLIP_CHOICES.map(row => [row.id, row.label]), [['rules', 'Automatiskt'], ['random', 'Slump'], ['shadow', 'OpenClaw skugga'], ['active', 'OpenClaw styr']]);
  const start = lane({ probe: 'shadow' });
  for (const { id } of CLIP_CHOICES) {
    const next = withClipChoice(start, id);
    assert.deepEqual(next.openclaw, { idle: id, deal: id, reveal: id, speak: id, probe: 'shadow' }, id);
    assert.equal(clipChoiceOf(next), id);
    // The saved scene is still a valid project: no new field, the same lane.openclaw.
    const project = createSeedProject();
    assert.doesNotThrow(() => validateProject({ ...project, lanes: [next] }));
  }
  assert.equal(withClipChoice(start, 'off'), start, 'Av is not one of the four; it stays under Mer');
  assert.equal(withClipChoice(start, 'okänt'), start);
  assert.notEqual(withClipChoice(start, 'random').openclaw, start.openclaw, 'the draft is a copy');
  assert.equal(start.openclaw.idle, 'rules');
});

test('phases that differ show Blandat; all off shows Av', () => {
  const mixed = lane({ deal: 'active' });
  assert.equal(clipChoiceOf(mixed), 'mixed');
  assert.equal(clipChoiceLabel(clipChoiceOf(mixed)), 'Blandat');
  assert.equal(phaseSummary(mixed), 'Vila: Automatiskt · Giv: OpenClaw styr · Visa kort: Automatiskt · Tal: Automatiskt');
  assert.equal(clipChoiceOf(lane({ probe: 'active' })), 'rules', 'Bildgranskning does not make the choice mixed');
  assert.equal(clipChoiceLabel(clipChoiceOf(lane({ idle: 'off', deal: 'off', reveal: 'off', speak: 'off' }))), 'Av');
  assert.equal(clipChoiceOf(defaultPresentationLane('astrid')), 'active', 'a new scene has OpenClaw styr');
});

test('Mer changes one phase and keeps the others; Bildgranskning offers off, shadow and active', () => {
  const start = lane({ idle: 'random', deal: 'shadow', reveal: 'active', speak: 'rules', probe: 'off' });
  const next = withPhaseMode(start, 'deal', 'off');
  assert.deepEqual(next.openclaw, { idle: 'random', deal: 'off', reveal: 'active', speak: 'rules', probe: 'off' });
  assert.deepEqual(withPhaseMode(start, 'probe', 'active').openclaw, { ...start.openclaw, probe: 'active' });
  assert.equal(withPhaseMode(start, 'deal', 'okänt'), start);
  assert.equal(withPhaseMode(start, 'okänd', 'off'), start);
  assert.deepEqual(phaseOptions('idle').map(([id]) => id), [...OPENCLAW_MODES], 'the same modes as the project model');
  assert.deepEqual(phaseOptions('probe').map(([id]) => id), [...LANE_PROBE_MODES]);
  assert.deepEqual(phaseOptions('probe').map(([id, label]) => [id, label]), [['off', 'Av'], ['shadow', 'OpenClaw skugga'], ['active', 'OpenClaw styr']]);
  assert.deepEqual(phaseOptions('probe', 'rules').map(([id]) => id), ['off', 'shadow', 'active', 'rules'], 'a saved other mode stays visible');
});

test('a scene without an openclaw object gets every phase when a choice or one phase is written, and still validates', () => {
  const bare = { ...defaultPresentationLane('astrid') }; delete bare.openclaw;
  const project = createSeedProject();
  const chosen = withClipChoice(bare, 'random');
  assert.deepEqual(chosen.openclaw, { idle: 'random', deal: 'random', reveal: 'random', speak: 'random', probe: 'off' }, 'Bildgranskning is off, as a missing phase is');
  assert.doesNotThrow(() => validateProject({ ...project, lanes: [chosen] }));
  const one = withPhaseMode(bare, 'deal', 'active');
  assert.deepEqual(one.openclaw, { idle: 'off', deal: 'active', reveal: 'off', speak: 'off', probe: 'off' });
  assert.doesNotThrow(() => validateProject({ ...project, lanes: [one] }));
  const probe = withPhaseMode(bare, 'probe', 'shadow');
  assert.equal(probe.openclaw.probe, 'shadow'); assert.doesNotThrow(() => validateProject({ ...project, lanes: [probe] }));
  assert.equal(bare.openclaw, undefined, 'the scene itself is not changed');
});

// The component through its own hooks: the choice buttons, Blandat and the Mer toggle.
const nodes = (node, predicate) => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(child => nodes(child, predicate))
  : [...(predicate(node) ? [node] : []), ...nodes(node.props?.children, predicate)];
const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : Array.isArray(node) ? node.map(text).join('') : node?.props ? text(node.props.children) : '';
function harness(start, tables = 2) {
  const React = createRequire(import.meta.url)('react'), slots = [];
  let cursor = 0;
  const hooks = { ...React, useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = initial; return [slots[index], next => { slots[index] = typeof next === 'function' ? next(slots[index]) : next; }]; } };
  const Card = () => null, Badge = () => null, Btn = () => null, Pick = () => null;
  const { SceneClipChoice } = jsxRequire(import.meta.url, { react: hooks, '../portal/ui': { Card, Badge, Btn }, './new-table-button': { Pick } })('../../components/admin/scene-clip-choice-card.tsx');
  const changes = [], props = { lane: start, tables, disabled: false, onChange: next => { changes.push(next); props.lane = next; } };
  return { changes, props, Badge, Btn, Pick, render: () => { cursor = 0; return SceneClipChoice(props); } };
}

test('the scene page shows the choice, says who it applies to, and Mer opens the phases without changing them', () => {
  const h = harness(lane({ deal: 'active' }));
  let tree = h.render();
  assert.equal(text(tree.props.aside), 'Blandat');
  assert.match(text(tree), /Blandat: faserna har olika lägen/);
  assert.match(text(tree), /Gäller alla 2 spelbord som använder scenen\. Spara överst; spelborden får ändringen när de publiceras\./);
  const choices = nodes(tree, node => node.type === 'button');
  assert.deepEqual(choices.map(node => [text(node), node.props['aria-pressed']]), [['Automatiskt', false], ['Slump', false], ['OpenClaw skugga', false], ['OpenClaw styr', false]]);
  assert.equal(nodes(tree, node => node.type === h.Pick).length, 0, 'the phases wait behind Mer');

  const more = nodes(tree, node => node.type === h.Btn)[0];
  assert.equal(text(more), 'Mer');
  more.props.onClick(); tree = h.render();
  assert.equal(h.changes.length, 0, 'opening Mer changes nothing');
  const picks = nodes(tree, node => node.type === h.Pick);
  assert.deepEqual(picks.map(node => [node.props.label, node.props.value]), [['Vila', 'rules'], ['Giv', 'active'], ['Visa kort', 'rules'], ['Tal', 'rules'], ['Bildgranskning', 'off']]);
  picks[3].props.onChange('off'); tree = h.render();
  assert.deepEqual(h.changes.at(-1).openclaw, { idle: 'rules', deal: 'active', reveal: 'rules', speak: 'off', probe: 'off' }, 'one phase changes, the others stay');
  assert.ok(nodes(tree, node => node.type === h.Pick).length === 5, 'Mer stays open');

  nodes(tree, node => node.type === 'button').find(node => text(node) === 'OpenClaw styr').props.onClick(); tree = h.render();
  assert.deepEqual(h.changes.at(-1).openclaw, { idle: 'active', deal: 'active', reveal: 'active', speak: 'active', probe: 'off' });
  assert.equal(text(tree.props.aside), 'OpenClaw styr');
  assert.equal(nodes(tree, node => node.type === 'button').find(node => text(node) === 'OpenClaw styr').props['aria-pressed'], true);
  assert.deepEqual(nodes(tree, node => node.type === h.Pick).map(node => node.props.value), ['active', 'active', 'active', 'active', 'off'], 'Mer shows the new values');
});

test('without tables the text says so, and a locked page disables the choice', () => {
  const h = harness(lane({}), 0);
  h.props.disabled = true;
  const tree = h.render();
  assert.match(text(tree), /Inget spelbord använder den nu\./);
  assert.ok(nodes(tree, node => node.type === 'button').every(node => node.props.disabled === true));
});

test('Bildgranskning writes lane.probe.mode when the scene has its own probe object, since that is what the engine uses', () => {
  const own = { ...lane({ probe: 'off' }), probe: { mode: 'off' } };
  assert.equal(phaseModeOf(own, 'probe'), 'off');
  const next = withPhaseMode(own, 'probe', 'active');
  assert.deepEqual(next.probe, { mode: 'active' });
  assert.equal(next.openclaw.probe, 'off', 'openclaw.probe does not apply while lane.probe exists');
  assert.equal(phaseModeOf(next, 'probe'), 'active');
  assert.equal(withPhaseMode(own, 'probe', 'rules'), own, 'lane.probe takes off, shadow or active');
  assert.deepEqual(phaseOptions('probe', 'off', own).map(([id]) => id), [...LANE_PROBE_MODES]);
  assert.equal(withPhaseMode(lane({}), 'probe', 'shadow').openclaw.probe, 'shadow', 'without the object openclaw.probe applies');
  assert.doesNotThrow(() => validateProject({ ...createSeedProject(), lanes: [next] }));
});
