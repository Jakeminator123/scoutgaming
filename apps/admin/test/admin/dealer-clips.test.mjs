import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { bindClip, clipSlots } from '../../client/admin/lib/connected-studio.mjs';
import { dealerClipFlow, dealerReel, nextInReel, reelToPlay, stepStatus } from '../../components/admin/dealer-clips.mjs';
import { addDealer, createSeedProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { kindForEvent } from '../../../../packages/presentation/contracts/video-intake.mjs';
import { jsxRequire } from '../fixtures/jsx-require.mjs';

const DEALER = 'nora';
/** Ett projekt där dealern har klipp i de fack som räknas upp, kopplade med klippkartans egen bindClip. */
function workspace(bound = slot => /^(?:deal|reveal|transition\.shoe)/.test(slot.eventId)) {
  let project = addDealer(createSeedProject(), DEALER, 'Nora');
  const inventory = { videos: [] };
  for (const slot of clipSlots(project, inventory, DEALER, 'blackjack')) {
    if (slot.planned || slot.intakeOnly || !bound(slot)) continue;
    const id = `${slot.eventId}-${slot.situation}`.replace(/[^a-z0-9]+/gi, '-');
    inventory.videos.push({ id, label: `Nora · ${id}`, available: true, integrity: 'verified', previewUrl: `/admin-app/api/videos/${id}`, contentType: 'video/mp4',
      classification: { label: id, dealerId: DEALER, eventId: slot.eventId, kind: kindForEvent(project.events.find(row => row.id === slot.eventId)), role: 'standard', situation: slot.situation, playback: 'once', notes: '', compositing: { mode: 'opaque' } } });
    project = bindClip(project, inventory, DEALER, clipSlots(project, inventory, DEALER, 'blackjack').find(row => row.id === slot.id), id, { durationMs: 3000 });
  }
  return { project, inventory };
}
const idleVideo = (id, label) => ({ id, label, available: true, integrity: 'verified', previewUrl: `/admin-app/api/videos/${id}`, contentType: 'video/mp4',
  classification: { label, dealerId: DEALER, eventId: 'idle.ready', kind: 'idle', role: 'standard', situation: '', playback: 'loop', notes: '', compositing: { mode: 'opaque' } } });
/** Vilans schema så som det sparas: en grundloop och beteendeklipp med var sitt sätt att väljas. */
function withIdle({ project, inventory }, variants) {
  const videos = [idleVideo('vila-bas', 'Nora · vila'), ...variants.map((_row, index) => idleVideo(`vila-${index}`, `Nora · vila_${index} · abc`))];
  return { inventory: { videos: [...inventory.videos, ...videos] }, project: { ...project, dealerIdlePolicies: [{ dealerId: DEALER, policy: { schemaVersion: 1, familyId: `${DEALER}/idle.ready/ready`,
    base: [{ videoId: 'vila-bas', durationMs: 4000, weight: 100 }], variants: variants.map((row, index) => ({ videoId: `vila-${index}`, durationMs: 3000, automatic: null, ...row })) } }] } };
}
const step = (flow, id) => flow.find(row => row.id === id);

test('stegen står i rundans ordning med ord i klartext, och varje klipp säger när det används', () => {
  const { project, inventory } = workspace();
  const flow = dealerClipFlow(project, inventory, DEALER);
  assert.deepEqual(flow.map(row => [row.id, row.title, row.side, row.loop]), [['wait', 'Vila', false, false], ['ready', 'Redo', false, false], ['players', 'Dela till spelare', false, false],
    ['dealer', 'Dealerns kort', false, true], ['speech', 'Tal', true, false], ['stage', 'In och ut', true, false]]);
  assert.deepEqual(step(flow, 'players').clips.map(row => row.label), ['Plats 1', 'Plats 2', 'Plats 3', 'Plats 4', 'Plats 5', 'Plats 6', 'Plats 7']);
  assert.equal(step(flow, 'players').clips[2].when, 'När ett kort delas till spelarplats 3.');
  assert.deepEqual(step(flow, 'dealer').clips.map(row => row.label), ['Dra öppet kort', 'Lägg dolt kort', 'Vänd dolt kort']);
  assert.deepEqual(step(flow, 'ready').clips.map(row => [row.label, row.required]), [['Till skon', false], ['Från skon', false]]);
  const seat = step(flow, 'players').clips[0];
  assert.deepEqual(seat.clip, { id: 'deal-player-left-box0', name: 'Nora · deal-player-left-box0', url: '/admin-app/api/videos/deal-player-left-box0', image: false });
  assert.equal(step(flow, 'stage').clips[0].when, 'Dealern kommer in från vänster och ställer sig vid bordet, med hela figuren bredvid det.', 'bara första meningen, inte tekniken om helscen');
  for (const row of flow.flatMap(part => part.clips)) assert.doesNotMatch(`${row.label} ${row.when}`, /fack|utkast|variant|\bidle\b|autoScale/i);
});

test('ett steg säger vad som saknas: det som krävs varnar, det frivilliga gör det inte', () => {
  const { project, inventory } = workspace(slot => /^(?:deal|reveal)/.test(slot.eventId) && slot.situation !== 'box5');
  const flow = dealerClipFlow(project, inventory, DEALER);
  assert.deepEqual(stepStatus(step(flow, 'players')), { tone: 'warn', label: '1 saknas' });
  assert.deepEqual(stepStatus(step(flow, 'dealer')), { tone: 'ok', label: 'Klart' });
  assert.deepEqual(stepStatus(step(flow, 'ready')), { tone: '', label: 'Frivilligt' }, 'skoövergångarna krävs inte');
  assert.deepEqual(stepStatus(step(flow, 'stage')), { tone: '', label: 'Frivilligt' });
  assert.deepEqual(stepStatus(step(flow, 'wait')), { tone: 'warn', label: '1 saknas' }, 'vilan krävs');
  assert.equal(step(flow, 'speech').missing, 10, 'de tio replikerna som spelet kräver');
  assert.ok(step(flow, 'speech').clips.length > 10, 'och fler som är frivilliga');
});

test('vilans beteendeklipp heter som sin beskrivning och säger hur de väljs', () => {
  const { project, inventory } = withIdle(workspace(), [
    { use: 'automatic', automatic: { averageEveryMs: 25000, jitterMs: 5000, cooldownMs: 10000, maxPerMinute: 2 }, description: 'Rättar till flugan' },
    { use: 'automatic', automatic: { averageEveryMs: 240000, jitterMs: 60000, cooldownMs: 180000, maxPerMinute: 1 }, description: 'Tittar ned mot korten' },
    { use: 'openclaw', description: 'Höjer ögonbrynen: när någon förolämpar dealern' },
    { use: 'openclaw', description: 'Ler och nickar' },
    { use: 'manual' },
  ]);
  const rows = step(dealerClipFlow(project, inventory, DEALER), 'wait').clips;
  assert.deepEqual(rows.map(row => [row.label, row.when, row.required]), [
    ['Grundloop', 'Spelas hela tiden medan dealern väntar.', true],
    ['Rättar till flugan', 'Väljs automatiskt, ungefär var 25:e sekund.', false],
    ['Tittar ned mot korten', 'Väljs automatiskt, ungefär var 4:e minut.', false],
    ['Höjer ögonbrynen', 'OpenClaw väljer klippet: när någon förolämpar dealern.', false],
    ['Ler och nickar', 'OpenClaw väljer klippet när det passar i chatten eller spelet.', false],
    ['Nora · vila_4 · abc', 'Spelas bara vid prov, aldrig av sig självt.', false],
  ]);
  assert.equal(rows[0].clip.id, 'vila-bas');
  assert.deepEqual(stepStatus(step(dealerClipFlow(project, inventory, DEALER), 'wait')), { tone: 'ok', label: 'Klart' });
});

test('svepet går in, vila, redo, giv, dealerns kort, tal och ut, och Spela alla hoppar bara över frivilliga luckor', () => {
  const { project, inventory } = workspace(slot => /^(?:deal|reveal)/.test(slot.eventId) && slot.situation !== 'box5');
  const reel = dealerReel(dealerClipFlow(project, inventory, DEALER));
  assert.match(reel[0].key, /enter/); assert.match(reel.at(-1).key, /exit/);
  assert.deepEqual([...new Set(reel.map(row => row.step))], ['In och ut', 'Vila', 'Redo', 'Dela till spelare', 'Dealerns kort', 'Tal']);
  const play = reelToPlay(reel);
  assert.ok(play.every(row => row.clip || row.required));
  assert.ok(play.some(row => row.label === 'Plats 6' && !row.clip), 'en lucka som krävs för spel visas');
  assert.ok(!play.some(row => /enter|exit/.test(row.key)), 'en frivillig lucka visas inte');
  assert.equal(nextInReel(play, 0), 1); assert.equal(nextInReel(play, play.length - 1), -1);
  assert.ok(reel.every(row => row.slotId && ['slot', 'base', 'variant'].includes(row.part)), 'varje rad bär sitt fack');
});

test('vyn ritar stegen med klippen som knappar, märker luckorna och visar inget klipp förrän ett är valt', () => {
  const require = createRequire(import.meta.url), React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
  const { ClipFlowView } = jsxRequire(import.meta.url)('../../components/admin/dealer-clip-flow.tsx');
  const { project, inventory } = workspace(slot => /^(?:deal|reveal)/.test(slot.eventId) && slot.situation !== 'box5');
  const html = renderToStaticMarkup(React.createElement(ClipFlowView, { flow: dealerClipFlow(project, inventory, DEALER) }));
  assert.equal(html.match(/<ol class="clip-round"/g).length, 1);
  assert.equal(html.match(/class="clip-step"/g).length, 6);
  assert.match(html, /<button type="button" class="clip-chip" data-state="ok" aria-pressed="false" title="Plats 1"/);
  assert.match(html, /data-state="missing" aria-pressed="false" title="Plats 6: klipp saknas"/);
  assert.match(html, /data-state="optional" aria-pressed="false" title="Till skon: inget klipp, frivilligt"/);
  assert.match(html, /Rundan är slut: tillbaka till vilan/);
  assert.match(html, /Spela alla klipp/);
  assert.doesNotMatch(html, /clip-panel|<video/, 'inget klipp laddas förrän någon trycker');
});
