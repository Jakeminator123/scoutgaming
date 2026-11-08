import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { agentWords } from '../../components/admin/admin-system.mjs';
import { jsxRequire } from '../fixtures/jsx-require.mjs';

const require = createRequire(import.meta.url);
const React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
const load = jsxRequire(import.meta.url);
const { AgentsView } = load('../../components/admin/system-agents-tool.tsx'), { openClawChoice } = load('../../components/openclaw-workspace.tsx');

const director = { id: 'croupier-director', model: { primary: 'a/ett', fallbacks: ['a/reserv'] } };
const data = { version: 1, baseHash: 'h', gateway: { connected: true, version: '1', applied: null }, agents: [director, { id: 'croupier-chat', model: { primary: 'a/tva', fallbacks: [] } }],
  models: ['a/ett', 'a/tva', 'a/reserv'].map(id => ({ id, provider: 'a' })), openaiKeyConfigured: true };
const noop = () => {};
const state = extra => ({ data, drafts: {}, busy: null, error: '', notice: '', needsRefresh: false, runtime: 'unknown', dirty: false, dashboard: true, load: noop, save: noop, openDashboard: noop, setDraft: noop, dropDraft: noop,
  saveRole: async () => ({ ok: true }), setRoleDirty: noop, ...extra });
const html = extra => renderToStaticMarkup(React.createElement(AgentsView, state(extra)));
const saveButton = (markup, name) => markup.match(new RegExp(`<button[^>]*aria-label="Spara modell för ${name}"[^>]*>`))[0];

test('varje roll står med namn och uppgift i klartext, och id:t bara under Tekniska detaljer', () => {
  assert.deepEqual(agentWords('croupier-director'), { name: 'Klippval', text: 'Väljer klipp åt dealern vid spelhändelser, när rådgivning är påslagen.', writer: 'Spelet, vid spelhändelser och i bordets chatt.' });
  assert.deepEqual(['croupier-operator', 'croupier-chat', 'croupier-speech'].map(id => agentWords(id).name), ['Hjälpen i dashboarden', 'Samtal om klippträdet', 'Dealerns tal']);
  assert.equal(agentWords('ny-agent').name, 'ny-agent', 'en okänd agent visas med sitt id i stället för att döljas');
  const markup = html();
  for (const word of ['Klippval', 'Samtal om klippträdet', 'AI-tjänsten är ansluten', 'OpenAI-nyckeln finns', 'Öppna OpenClaws egen dashboard', 'Roller och personlighet kräver att Director deployas om']) assert.ok(markup.includes(word), word);
  assert.equal(markup.match(/<select/g).length, 2);
  const visible = markup.replace(/<details[\s\S]*?<\/details>/g, '').replace(/<[^>]+>/g, ' ');
  assert.doesNotMatch(visible, /croupier-/, 'agentens id står inte i den synliga texten');
  assert.match(html({ data: { ...data, openaiKeyConfigured: false } }), /OpenAI-nyckeln saknas/);
});

test('Spara går bara att trycka för ett ändrat val som finns, och aldrig medan något sparas eller läget är oläst', () => {
  assert.match(saveButton(html(), 'Klippval'), /disabled/, 'inget ändrat');
  assert.doesNotMatch(saveButton(html({ drafts: { 'croupier-director': 'a/tva' }, dirty: true }), 'Klippval'), /disabled/);
  assert.match(saveButton(html({ drafts: { 'croupier-director': 'a/tva' }, dirty: true }), 'Samtal om klippträdet'), /disabled/, 'den andra agenten är orörd');
  const draft = { drafts: { 'croupier-director': 'a/tva' } };
  assert.equal(openClawChoice(state(draft), director).canSave, true);
  assert.equal(openClawChoice(state({ ...draft, busy: 'croupier-chat' }), director).canSave, false);
  assert.equal(openClawChoice(state({ ...draft, needsRefresh: true }), director).canSave, false);
  assert.equal(openClawChoice(state({ drafts: { 'croupier-director': 'a/reserv' } }), director).canSave, false, 'en reservmodell kan inte bli huvudmodell');
  assert.equal(openClawChoice(state({ drafts: { 'croupier-director': 'a/borta' } }), director).canSave, false, 'en modell utanför listan sparas inte');
});

test('fel, besked och ett val vars agent försvunnit visas, och dashboarden öppnas inte med osparade val', () => {
  const markup = html({ error: 'Kunde inte nås.', notice: 'Sparat.', drafts: { borta: 'a/ett' }, dirty: true });
  assert.match(markup, /role="alert"[^>]*>Kunde inte nås\./); assert.match(markup, /role="status"[^>]*>Sparat\./);
  assert.match(markup, /finns inte längre hos AI-tjänsten/); assert.match(markup, /Osparade ändringar/);
  assert.match(markup.match(/<button[^>]*>Öppna OpenClaws egen dashboard/)[0], /disabled/);
  assert.match(html({ data: null, busy: 'load' }), /Läser AI-agenternas inställningar/);
});

test('sidan ritas av OpenClawWorkspace med egen vy: logiken och anropen är komponentens, och gamla Admins vy är orörd', () => {
  const tool = readFileSync(new URL('../../components/admin/system-agents-tool.tsx', import.meta.url), 'utf8');
  assert.match(tool, /return <OpenClawWorkspace view=\{AgentsView\} \/>;/);
  assert.doesNotMatch(tool, /fetch\(|ToolSurface/);
  const workspace = readFileSync(new URL('../../components/openclaw-workspace.tsx', import.meta.url), 'utf8');
  assert.match(workspace, /if \(view\) return view\(/);
  assert.match(workspace, /<h2 id="agent-models">Registrerade agentroller<\/h2>/, 'gamla vyn finns kvar');
});

test('flikarna: Roller är förval mot en Director med version 2, Modeller mot version 1; båda finns och en syns', () => {
  const files = ['SOUL.md', 'IDENTITY.md', 'USER.md', 'MEMORY.md', 'AGENTS.md'].map(name => ({ name, missing: true, hash: null, size: 0, tooLarge: false, content: '' }));
  const roles = { ...data, version: 2, agents: data.agents.map(agent => ({ ...agent, files, tools: { choice: 'none', profile: 'minimal', allow: [], deny: ['*'] }, skills: [] })) };
  const v2 = html({ data: roles });
  assert.match(v2, /data-state="active"[^>]*>Roller/); assert.match(v2, /Personlighet/);
  assert.doesNotMatch(v2, /kräver att Director deployas om/);
  assert.match(v2, /<div hidden=""><div class="grid c2 mt">/, 'modellerna finns men är dolda');
  const v1 = html();
  assert.match(v1, /data-state="active"[^>]*>Modeller/);
});
