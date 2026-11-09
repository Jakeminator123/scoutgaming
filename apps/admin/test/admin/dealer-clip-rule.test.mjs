import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { clipSlots } from '../../components/admin/lib/admin-client.mjs';
import { addStudioIdleClip, applyStudioIdleEventRule, applyStudioIdlePolicy, studioChatClipConditions, studioIdleEventRule } from '../../components/admin/lib/clip-policy.mjs';
import { CLIP_RATES, clipRuleChange, clipRuleState, clipSchedule, runClipRuleSave, saveClipRule } from '../../components/admin/dealer-clip-rule.mjs';
import { dealerClipFlow } from '../../components/admin/dealer-clips.mjs';
import { addDealer, createSeedProject, validateProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { validateIdlePolicy } from '../../../../packages/presentation/runtime/idle-policy.mjs';
import { selectRegisteredIdleRule } from '../../../../services/game/presentation/presentation-selection.mjs';
import { jsxRequire } from '../fixtures/jsx-require.mjs';

// Körregeln i rutan till höger på dealerns sida Klipp (dealer-clip-rule.mjs och .tsx): valen, vad varje val sparar
// i vilans schema och i klippets bindning, och vad som nekas i ord. Inget nätverk; sparningen är en fejkad klient.
process.env.NEXT_PUBLIC_LAB_BASE_PATH = '/admin-app';
const DEALER = 'nora';
const ids = [1, 2, 3, 4, 5].map(n => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`);
const [BASE, CLIP, OUTSIDE, INTO, OUT] = ids;
const ADMIN_AUTOMATIC = { averageEveryMs: 25000, jitterMs: 5000, cooldownMs: 15000, maxPerMinute: 3 };
const video = (id, index) => ({ id, dealer: DEALER, label: `nora_vila_${index + 1}`, available: true, integrity: 'verified', previewUrl: `/admin-app/api/videos/${id}`, contentType: 'video/mp4',
  classification: { dealerId: DEALER, eventId: 'idle.ready', kind: 'idle', role: index ? 'alternative' : 'standard', playback: 'once', situation: '', label: `nora_vila_${index + 1}`, notes: '', compositing: { mode: 'opaque' } } });

/** En dealer med grundloop och ett beteendeklipp på Av; ett tredje klipp ligger i facket utan att vara med i vilan. */
function plain() {
  const inventory = { videos: ids.map(video) }, project = addDealer(createSeedProject(), DEALER, 'Nora');
  const slot = clipSlots(project, inventory, DEALER).find(row => row.eventId === 'idle.ready');
  let value = addStudioIdleClip(project, inventory, DEALER, slot, BASE, 4000, true);
  value = addStudioIdleClip(value, inventory, DEALER, slot, CLIP, 2000, false);
  return { project: value, inventory, slot };
}
/** Samma dealer med vilosekvens: grundloopen, en blick i vila och knäppta händer in och ut. */
function sequence() {
  const { project, inventory, slot } = plain(), row = (videoId, from, to, phase = 'any') => ({ videoId, phase, from, to, weight: 10, head: false, calm: true });
  const policy = { ...project.dealerIdlePolicies[0].policy, variants: [CLIP, INTO, OUT].map(videoId => ({ videoId, durationMs: 2000, use: 'rotation', automatic: null })),
    rotation: { clips: [row(BASE, 'rest', 'rest'), row(CLIP, 'rest', 'rest'), row(INTO, 'rest', 'clasped', 'bets'), row(OUT, 'clasped', 'rest', 'bets')] } };
  return { project: applyStudioIdlePolicy(project, inventory, DEALER, slot, policy), inventory, slot };
}
const variantOf = (project, videoId) => project.dealerIdlePolicies.find(row => row.dealerId === DEALER).policy.variants.find(row => row.videoId === videoId);
const checked = project => { validateProject(structuredClone(project)); validateIdlePolicy(structuredClone(project.dealerIdlePolicies[0].policy)); return project; };

test('ett beteendeklipp har fyra val med Av förvalt; I vilosekvensen visas bara för en sekvensdealer', () => {
  const { project, inventory, slot } = plain();
  const state = clipRuleState(project, inventory, DEALER, slot, CLIP);
  assert.equal(state.kind, 'variant'); assert.equal(state.use, 'manual');
  assert.deepEqual(state.choices.map(row => [row.label, row.blocked]), [['Av', ''], ['Ibland', ''], ['Vid spelhändelse', ''], ['OpenClaw', '']]);
  assert.equal(clipRuleState(project, inventory, DEALER, slot, BASE).kind, 'base', 'grundloopen har ingen körregel');
  assert.throws(() => clipRuleChange(project, inventory, DEALER, slot, BASE, { use: 'automatic' }), /Grundloopen spelas hela tiden/);
  assert.equal(clipRuleState(project, inventory, DEALER, { ...slot, eventId: 'deal.player.left' }, CLIP).kind, 'none', 'bara vilofacket');
  assert.deepEqual(clipRuleState(sequence().project, inventory, DEALER, slot, CLIP).choices.map(row => row.label), ['Av', 'Ibland', 'Vid spelhändelse', 'OpenClaw', 'I vilosekvensen']);
});

test('Ibland sparar importens schema, och Ofta och Sällan räknar variation och paus i samma proportion', () => {
  const { project, inventory, slot } = plain();
  assert.deepEqual(clipSchedule('sometimes'), ADMIN_AUTOMATIC);
  assert.deepEqual(clipSchedule('often'), { averageEveryMs: 15000, jitterMs: 3000, cooldownMs: 9000, maxPerMinute: 4 });
  assert.deepEqual(clipSchedule('rarely'), { averageEveryMs: 60000, jitterMs: 12000, cooldownMs: 36000, maxPerMinute: 1 });
  let next = checked(clipRuleChange(project, inventory, DEALER, slot, CLIP, { use: 'automatic' }));
  assert.deepEqual(variantOf(next, CLIP), { videoId: CLIP, durationMs: 2000, use: 'automatic', automatic: ADMIN_AUTOMATIC });
  assert.equal(clipRuleState(next, inventory, DEALER, slot, CLIP).rate, 'sometimes');
  for (const rate of CLIP_RATES) {
    next = checked(clipRuleChange(next, inventory, DEALER, slot, CLIP, { use: 'automatic', rate: rate.id }));
    assert.equal(variantOf(next, CLIP).automatic.averageEveryMs, rate.everyMs);
    assert.equal(clipRuleState(next, inventory, DEALER, slot, CLIP).rate, rate.id);
  }
  next = checked(clipRuleChange(next, inventory, DEALER, slot, CLIP, { use: 'manual' }));
  assert.deepEqual(variantOf(next, CLIP), { videoId: CLIP, durationMs: 2000, use: 'manual', automatic: null });
  assert.equal(project.dealerIdlePolicies[0].policy.variants[0].use, 'manual', 'originalet ändras inte');
});

test('Vid spelhändelse binder händelsen som villkor på klippets bindning, och spelet väljer klippet vid just den händelsen', () => {
  const { project, inventory, slot } = plain();
  let next = checked(clipRuleChange(project, inventory, DEALER, slot, CLIP, { use: 'rules' }));
  assert.equal(variantOf(next, CLIP).use, 'rules'); assert.equal(studioIdleEventRule(next, DEALER, CLIP), 'turn', 'utan sparat villkor blir det Spelarens tur');
  next = checked(clipRuleChange(next, inventory, DEALER, slot, CLIP, { use: 'rules', event: 'win' }));
  assert.equal(studioIdleEventRule(next, DEALER, CLIP), 'win');
  const line = next.lines.find(row => row.dealerId === DEALER && row.eventId === 'idle.ready').variants.find(row => row.videoGenerationId === CLIP);
  assert.deepEqual(line.selection, { rules: true, random: false, model: false });
  assert.ok(line.triggerIds.every(id => next.triggers.some(row => row.id === id)), 'villkoren finns i project.triggers');
  const saved = JSON.parse(JSON.stringify(next));
  const settle = outcome => ({ type: 'settle', dealerTotal: 18, dealerBlackjack: false, hands: [{ box: 0, outcome }] });
  assert.equal(selectRegisteredIdleRule({ project: saved, dealerId: DEALER, sourceEvent: settle('win'), mode: 'rules' }, { inventory })?.videoId, CLIP);
  assert.equal(selectRegisteredIdleRule({ project: saved, dealerId: DEALER, sourceEvent: settle('lose'), mode: 'rules' }, { inventory }), null);
  assert.throws(() => clipRuleChange(next, inventory, DEALER, slot, CLIP, { use: 'rules', event: 'win-big' }), /Välj en spelhändelse/);
  const row = dealerClipFlow(next, inventory, DEALER).find(step => step.id === 'wait').clips.find(clip => clip.clip?.id === CLIP);
  assert.equal(row.when, 'Vid spelhändelse · vinst');
});

test('OpenClaw kräver Vad klippet visar, och Spelaren säger blir ett frasvillkor som kan ändras och tas bort', () => {
  const { project, inventory, slot } = plain();
  for (const description of [undefined, '', '   '])
    assert.throws(() => clipRuleChange(project, inventory, DEALER, slot, CLIP, { use: 'openclaw', description }), /Skriv vad klippet visar/);
  let next = checked(clipRuleChange(project, inventory, DEALER, slot, CLIP, { use: 'openclaw', description: ' Ler och nickar vid en hälsning. ', phrase: 'Snyggt spelat' }));
  assert.deepEqual(variantOf(next, CLIP), { videoId: CLIP, durationMs: 2000, use: 'openclaw', automatic: null, description: 'Ler och nickar vid en hälsning.' });
  const phrases = value => studioChatClipConditions(value, inventory, DEALER, slot, CLIP);
  assert.deepEqual(phrases(next).map(row => [row.source, row.value]), [['player', 'Snyggt spelat']]);
  assert.equal(clipRuleState(next, inventory, DEALER, slot, CLIP).phrase, 'Snyggt spelat');
  next = checked(clipRuleChange(next, inventory, DEALER, slot, CLIP, { use: 'openclaw', description: 'x'.repeat(120), phrase: 'Bra hand' }));
  assert.equal(variantOf(next, CLIP).description, 'x'.repeat(80), 'högst 80 tecken');
  assert.deepEqual(phrases(next).map(row => row.value), ['Bra hand']);
  next = checked(clipRuleChange(next, inventory, DEALER, slot, CLIP, { use: 'openclaw', description: 'Ler', phrase: '' }));
  assert.deepEqual(phrases(next), []);
  assert.ok(!next.triggers.some(row => row.id.startsWith('studio.chat.')), 'det borttagna frasvillkoret lämnar inget kvar');
  const row = dealerClipFlow(next, inventory, DEALER).find(step => step.id === 'wait').clips.find(clip => clip.clip?.id === CLIP);
  assert.equal(row.when, 'OpenClaw · ”Ler”');
});

test('ett klipp i facket som inte är med i vilan läggs till med sin uppmätta längd och sparas en gång', async () => {
  const { project, inventory, slot } = plain();
  const state = clipRuleState(project, inventory, DEALER, slot, OUTSIDE);
  assert.equal(state.kind, 'outside'); assert.equal(state.use, '', 'inget val är förvalt'); assert.match(state.text, /inte med i vilan/);
  const read = [], saves = [], client = { save: async next => { saves.push(next); return { ...next, revision: 'r2' }; } };
  const saved = await saveClipRule({ client, project, inventory, dealerId: DEALER, slot, videoId: OUTSIDE, change: { use: 'automatic', rate: 'rarely' },
    readDuration: async url => { read.push(url); return 3200; } });
  assert.deepEqual(read, [`/admin-app/api/videos/${OUTSIDE}`]); assert.equal(saves.length, 1); assert.equal(saved.revision, 'r2');
  assert.deepEqual(variantOf(checked(saves[0]), OUTSIDE), { videoId: OUTSIDE, durationMs: 3200, use: 'automatic', automatic: clipSchedule('rarely') });
  assert.throws(() => clipRuleChange(project, inventory, DEALER, slot, OUTSIDE, { use: 'manual' }), /längd behöver läsas/);
  await assert.rejects(saveClipRule({ client, project, inventory, dealerId: DEALER, slot, videoId: CLIP, change: { use: 'openclaw' } }), /Skriv vad klippet visar/);
  assert.equal(saves.length, 1, 'ett nekat val sparas inte');
});

test('i vilosekvensen nekas Av och Ibland begripligt, och OpenClaw och spelhändelse bara för klipp som går från vila till vila', () => {
  const { project, inventory, slot } = sequence();
  const state = clipRuleState(project, inventory, DEALER, slot, CLIP);
  assert.equal(state.use, 'rotation');
  const blocked = Object.fromEntries(state.choices.map(row => [row.id, row.blocked]));
  assert.match(blocked.manual, /Går inte i vilosekvensen/); assert.match(blocked.automatic, /Går inte i vilosekvensen/);
  assert.deepEqual([blocked.rules, blocked.openclaw, blocked.rotation], ['', '', '']);
  assert.throws(() => clipRuleChange(project, inventory, DEALER, slot, CLIP, { use: 'automatic' }), /^Error: Ibland: Går inte i vilosekvensen/);
  const into = Object.fromEntries(clipRuleState(project, inventory, DEALER, slot, INTO).choices.map(row => [row.id, row.blocked]));
  assert.match(into.openclaw, /börjar och slutar i vila/); assert.match(into.rules, /börjar och slutar i vila/); assert.equal(into.rotation, '');
  let next = checked(clipRuleChange(project, inventory, DEALER, slot, CLIP, { use: 'openclaw', description: 'Blickar mot spelaren' }));
  assert.equal(variantOf(next, CLIP).use, 'openclaw'); assert.equal(next.dealerIdlePolicies[0].policy.rotation.clips.length, 4, 'klippet är kvar i sekvensen');
  next = checked(clipRuleChange(next, inventory, DEALER, slot, CLIP, { use: 'rules', event: 'blackjack' }));
  assert.equal(studioIdleEventRule(next, DEALER, CLIP), 'blackjack');
  next = checked(clipRuleChange(next, inventory, DEALER, slot, CLIP, { use: 'rotation' }));
  assert.equal(variantOf(next, CLIP).use, 'rotation');
  assert.equal(dealerClipFlow(next, inventory, DEALER).find(step => step.id === 'wait').clips.find(clip => clip.clip?.id === CLIP).when, 'I vilosekvensen');
  const outside = clipRuleState(project, inventory, DEALER, slot, OUTSIDE);
  assert.equal(outside.kind, 'outside'); assert.ok(outside.choices.every(row => row.blocked === 'Klippet är inte med i vilosekvensen.'));
});

test('rutan visar valen som radioknappar med det sparade valet förvalt, nekade val med skälet och OpenClaws två fält', () => {
  const require = createRequire(import.meta.url), React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
  const { DealerClipRule } = jsxRequire(import.meta.url)('../../components/admin/dealer-clip-rule-card.tsx');
  const render = (project, inventory, slot, videoId) => renderToStaticMarkup(React.createElement(DealerClipRule,
    { project, inventory, dealerId: DEALER, slot, videoId, disabled: false, hold: () => () => {}, onProject() {} }));
  const tag = (html, pattern) => html.match(new RegExp('<input[^>]*' + pattern + '[^>]*/>'))?.[0] ?? '';
  const radio = (html, value) => tag(html, 'type="radio"[^>]*value="' + value + '"');
  const { project, inventory, slot } = plain();
  let html = render(project, inventory, slot, CLIP);
  assert.equal(html.match(/type="radio"/g).length, 4);
  assert.match(radio(html, 'manual'), /checked=""/); assert.doesNotMatch(radio(html, 'automatic'), /checked|disabled/);
  assert.match(html, /Spelas bara när du provar klippet/);
  assert.doesNotMatch(html, /Vad klippet visar|I vilosekvensen/);
  html = render(clipRuleChange(project, inventory, DEALER, slot, CLIP, { use: 'automatic' }), inventory, slot, CLIP);
  assert.match(html, /Hur ofta/); assert.match(radio(html, 'sometimes'), /checked=""/);
  html = render(clipRuleChange(project, inventory, DEALER, slot, CLIP, { use: 'openclaw', description: 'Ler' }), inventory, slot, CLIP);
  const visar = tag(html, 'id="[^"]*-visar"');
  assert.match(html, />Vad klippet visar<\/label>/); assert.match(visar, /value="Ler"/); assert.match(visar, /maxLength="80"/);
  assert.match(html, /Spelaren säger/); assert.match(html, /Spara texten/);
  const seq = sequence();
  html = render(seq.project, seq.inventory, seq.slot, CLIP);
  assert.match(radio(html, 'rotation'), /checked=""/);
  assert.match(radio(html, 'automatic'), /disabled=""/); assert.match(html, /Går inte i vilosekvensen/);
  assert.equal(render(project, inventory, slot, BASE), '<p class="small muted clip-rule-note">Grundloopen spelas hela tiden medan dealern väntar.</p>');
});

// Granskningen av körregeln (#1199): byte bort från Vid spelhändelse, frasvillkor, och sparningen i rutan.
const bindingOf = (project, videoId) => project.lines.find(row => row.dealerId === DEALER && row.eventId === 'idle.ready').variants.find(row => row.videoGenerationId === videoId);
const settleEvent = outcome => ({ type: 'settle', dealerTotal: 18, dealerBlackjack: false, hands: [{ box: 0, outcome }] });
const ruleClip = (project, inventory, sourceEvent = settleEvent('win')) =>
  selectRegisteredIdleRule({ project: JSON.parse(JSON.stringify(project)), dealerId: DEALER, sourceEvent, mode: 'rules' }, { inventory })?.videoId ?? null;

test('ett byte bort från Vid spelhändelse tar bort händelsevillkoren och regelurvalet, och frasvillkoret står kvar', () => {
  const { project, inventory, slot } = plain();
  const won = checked(clipRuleChange(project, inventory, DEALER, slot, CLIP, { use: 'rules', event: 'win' }));
  assert.equal(ruleClip(won, inventory), CLIP);
  for (const change of [{ use: 'manual' }, { use: 'automatic' }, { use: 'openclaw', description: 'Ler' }]) {
    const next = checked(clipRuleChange(won, inventory, DEALER, slot, CLIP, change));
    const binding = bindingOf(next, CLIP);
    assert.deepEqual(binding.triggerIds, [], change.use);
    assert.equal(binding.selection.rules, false, change.use);
    assert.equal(studioIdleEventRule(next, DEALER, CLIP), '', change.use);
    assert.ok(!next.triggers.some(row => row.id.startsWith('idle.behavior.win.')), `${change.use}: villkor som ingen använder tas bort`);
    assert.equal(ruleClip(next, inventory), null, `${change.use}: spelet väljer inte klippet vid vinst`);
  }
  // En bindning med både händelse och fras (som applyStudioIdleEventRule lämnar den): OpenClaw behåller frasen men inte händelsen.
  const phrased = checked(applyStudioIdleEventRule(clipRuleChange(project, inventory, DEALER, slot, CLIP, { use: 'openclaw', description: 'Ler', phrase: 'Snyggt spelat' }),
    inventory, DEALER, slot, CLIP, 'win'));
  const back = checked(clipRuleChange(phrased, inventory, DEALER, slot, CLIP, { use: 'openclaw', description: 'Ler' }));
  assert.deepEqual(studioChatClipConditions(back, inventory, DEALER, slot, CLIP).map(row => row.value), ['Snyggt spelat']);
  assert.equal(bindingOf(back, CLIP).selection.rules, false); assert.equal(studioIdleEventRule(back, DEALER, CLIP), '');
  // Tillbaka till Vid spelhändelse: den gamla händelsen är borta, och det blir Spelarens tur.
  assert.equal(studioIdleEventRule(clipRuleChange(back, inventory, DEALER, slot, CLIP, { use: 'rules' }), DEALER, CLIP), 'turn');
  // Villkor som ett annat klipp fortfarande använder står kvar.
  let two = addStudioIdleClip(won, inventory, DEALER, slot, OUTSIDE, 2000, false);
  two = clipRuleChange(two, inventory, DEALER, slot, OUTSIDE, { use: 'rules', event: 'win' });
  const left = checked(clipRuleChange(two, inventory, DEALER, slot, CLIP, { use: 'manual' }));
  assert.deepEqual(left.triggers.filter(row => row.id.startsWith('idle.behavior.win.')).map(row => row.id), ['idle.behavior.win.0', 'idle.behavior.win.1']);
  assert.equal(ruleClip(left, inventory), OUTSIDE);
});

test('Vid spelhändelse ger alltid ett händelsevillkor, också när klippet redan har ett frasvillkor', () => {
  const { project, inventory, slot } = plain();
  const phrased = checked(clipRuleChange(project, inventory, DEALER, slot, CLIP, { use: 'openclaw', description: 'Ler', phrase: 'Snyggt spelat' }));
  assert.equal(bindingOf(phrased, CLIP).triggerIds.length, 1, 'bindningen har bara frasvillkoret');
  const next = checked(clipRuleChange(phrased, inventory, DEALER, slot, CLIP, { use: 'rules' }));
  assert.equal(studioIdleEventRule(next, DEALER, CLIP), 'turn', 'frasvillkoret räknas inte som spelhändelse');
  assert.equal(clipRuleState(next, inventory, DEALER, slot, CLIP).event, 'turn', 'inte Egna villkor');
  assert.deepEqual(studioChatClipConditions(next, inventory, DEALER, slot, CLIP), [], 'frasen gäller bara OpenClaw och skulle stänga händelsen ute');
  assert.ok(!next.triggers.some(row => row.id.startsWith('studio.chat.')));
  assert.equal(ruleClip(next, inventory, { type: 'turn', box: 3, handIndex: 0, legalActions: ['hit', 'stand'] }), CLIP);
  const row = dealerClipFlow(next, inventory, DEALER).find(step => step.id === 'wait').clips.find(clip => clip.clip?.id === CLIP);
  assert.equal(row.when, 'Vid spelhändelse · spelarens tur');
});

test('rutans sparning håller sidan till den är klar, lämnar projektet och behåller OpenClaws formulär vid fel', async () => {
  const { project, inventory, slot } = plain();
  let count = 0, releases = 0;
  const hold = () => { count++; let open = true; return () => { if (open) { open = false; count--; releases++; } }; };
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const delivered = [], client = { save: async (next, signal) => { assert.equal(signal, undefined, 'ingen avbrytare: stängs rutan sparas det ändå'); await pending; return { ...next, revision: 'r2' }; } };
  const run = runClipRuleSave({ client, project, inventory, dealerId: DEALER, slot, videoId: CLIP, change: { use: 'automatic' }, hold, onProject: next => delivered.push(next) });
  await Promise.resolve();
  assert.equal(count, 1, 'sidan är upptagen medan sparningen pågår'); assert.equal(delivered.length, 0);
  finish();
  assert.deepEqual(await run, { pick: '', error: null });
  assert.equal(count, 0); assert.equal(releases, 1); assert.equal(delivered[0].revision, 'r2');
  const failing = { save: async () => { throw Object.assign(Error('upptaget'), { status: 409 }); } };
  const openclaw = await runClipRuleSave({ client: failing, project, inventory, dealerId: DEALER, slot, videoId: CLIP,
    change: { use: 'openclaw', description: 'Ler', phrase: 'Hej' }, hold, onProject: next => delivered.push(next) });
  assert.equal(openclaw.pick, 'openclaw', 'formuläret med text och fras står kvar'); assert.equal(openclaw.error.status, 409);
  const other = await runClipRuleSave({ client: failing, project, inventory, dealerId: DEALER, slot, videoId: CLIP, change: { use: 'automatic' }, hold, onProject: next => delivered.push(next) });
  assert.equal(other.pick, '', 'ett direktval visar det sparade valet igen');
  assert.equal(count, 0, 'ett fel släpper också'); assert.equal(delivered.length, 1);
});
