import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { addDealer, createEmptyProject, defaultPresentationLane } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { scenePlaceHref, sceneHref } from '../../components/admin/scene-edit.mjs';
import { jsxRequire } from '../fixtures/jsx-require.mjs';

// Bordets plats: gamla Admins placeringsverktyg på en egen sida under scenen.
const require = createRequire(import.meta.url), React = require('react'), { renderToStaticMarkup } = require('react-dom/server');

function seed() {
  const lane = { ...defaultPresentationLane('clown'), id: 'clown-hall', label: 'Clown · Hall' };
  const project = { ...addDealer(createEmptyProject(), 'clown', 'Clown'), revision: 'p1' };
  return { lane, project: { ...project, lanes: [...(project.lanes ?? []), lane] } };
}

test('adressen ligger under scenen', () => {
  assert.equal(scenePlaceHref('a b'), '/admin/scenes/a%20b/plats');
  assert.equal(scenePlaceHref('x'), `${sceneHref('x')}/plats`);
});

async function serverPage({ rows } = {}) {
  const { project } = seed(), seen = [];
  const overrides = { '@/components/admin/scene-edit.mjs': await import('../../components/admin/scene-edit.mjs'),
    '@/components/admin/scene-list.mjs': rows ? { sceneRows: () => rows } : await import('../../components/admin/scene-list.mjs'),
    '@/components/admin/scene-place-loader': { ScenePlaceLoader: props => { seen.push(props); return React.createElement('i'); } },
    '@/lib/admin-pages': { readAdminCatalog: async () => ({ administration: { rooms: [] } }), readAdminSaved: async () => ({ project }), readAdminDealerStudios: async () => ({ states: [] }) },
    'next/navigation': { notFound() { throw new Error('not-found'); } } };
  const Page = jsxRequire(import.meta.url, overrides)('../../app/admin/scenes/[id]/plats/page.tsx').default;
  return { Page, seen };
}

test('sidan får scenens namn och om den följer standarden, räknat som på Scener', async () => {
  const { lane } = seed();
  const mixed = await serverPage();
  renderToStaticMarkup(await mixed.Page({ params: Promise.resolve({ id: lane.id }) }));
  assert.deepEqual(mixed.seen[0], { sceneId: lane.id, name: 'Clown · Hall', standard: false, sameMeasures: false });
  await assert.rejects(mixed.Page({ params: Promise.resolve({ id: 'saknas' }) }), /not-found/);
  const standard = await serverPage({ rows: { used: [], unused: [{ key: lane.id, name: 'Clown · Hall', badge: { label: 'Följer standarden', tone: 'ok' }, follows: true }] } });
  renderToStaticMarkup(await standard.Page({ params: Promise.resolve({ id: lane.id }) }));
  assert.equal(standard.seen[0].standard, true);
});

function tool(state = {}) {
  const { project, lane } = seed(), panels = [], registered = [];
  const workspace = { data: { project, catalog: { administration: { rooms: [] } }, inventory: { videos: [] } }, base: project, status: 'ready', busy: false, dirty: false, error: '', notice: '', conflicts: [], stale: false,
    load: async () => {}, edit() {}, save: async () => {}, compare: async () => {}, savedRemote() {}, setChildBusy() {}, keepDraft() {}, discard() {},
    registered: (...args) => registered.push(args), ...state };
  const overrides = {
    '../../client/admin/components/studio/environment-workspace': { useEnvironmentWorkspace: () => workspace },
    '../../client/admin/components/studio/studio-composition-panel': { StudioCompositionPanel: props => { panels.push(props); return React.createElement('i', { 'data-panel': props.compositionId }); } },
    '../../client/admin/lib/connected-studio.mjs': { compositionUses: () => [] },
  };
  const { ScenePlaceTool } = jsxRequire(import.meta.url, overrides)('../../components/admin/scene-place-tool.tsx');
  return { lane, workspace, panels, registered, render: props => renderToStaticMarkup(React.createElement(ScenePlaceTool, { sceneId: lane.id, name: 'Clown · Hall', standard: false, ...props })) };
}

test('verktyget monteras oförändrat för scenen, med gamla Admins läsning och sparning', () => {
  const t = tool();
  const html = t.render();
  assert.match(html, /Bordets plats/);
  assert.match(html, new RegExp(`href="${sceneHref(t.lane.id)}"[^>]*>Clown · Hall<`), 'brödsmulan leder tillbaka till scenen');
  assert.match(html, /admin-tool/, 'verktyget står i verktygsytan');
  const [panel] = t.panels;
  assert.equal(panel.compositionId, t.lane.id);
  assert.equal(panel.inEnvironment, true);
  assert.equal(panel.onSelect, undefined, 'namn och nya scener görs på scenens sida, inte här');
  assert.equal(panel.operatorId, undefined, 'ingen publicering härifrån');
  assert.equal(panel.onEdit, t.workspace.edit);
  assert.equal(panel.onSaved, t.workspace.savedRemote);
  panel.onRegistered({ revision: 'p2' }, 'asset', 'table', { select: true });
  assert.deepEqual(t.registered[0], [{ revision: 'p2' }, 'asset', 'table', t.lane.id, { select: true }]);
  assert.match(html, /<button[^>]*disabled=""[^>]*>Spara</, 'Spara väntar tills något har flyttats');
  assert.doesNotMatch(html, /Scenen följer standarden/);
});

test('en scen som följer standarden säger att bordet redan står rätt, och sparningen sägs med de nya orden', () => {
  const html = tool({ dirty: true, notice: 'Utkastet är sparat. Spelborden använder det när de publiceras i spelbordet.' }).render({ standard: true });
  assert.match(html, /Scenen följer standarden: bordet står redan på sin uppmätta plats/);
  assert.match(tool({}).render({ standard: true, sameMeasures: true }), /Scenen följer standardens mått: bordet står redan på sin uppmätta plats/, 'Natt och Bläck');
  assert.match(html, /Sparat\. Spelborden får ändringen när de publiceras\./);
  assert.doesNotMatch(html, /Utkastet/);
  assert.match(html, /Ångra ändringar/);
  assert.doesNotMatch(html, /<button[^>]*disabled=""[^>]*>Spara</);
});

test('en scen som inte finns längre sägs, och verktyget ritas inte', () => {
  const t = tool();
  t.workspace.data = { ...t.workspace.data, project: { ...t.workspace.data.project, lanes: [] } };
  assert.match(t.render(), /Scenen finns inte längre/);
  assert.equal(t.panels.length, 0);
});

const FORBIDDEN = /\b(?:miljö\w*|lane\w*|rum(?:met)?|operatör\w*|tilldelning\w*|paket\w*|version\w*|utkast\w*)\b/iu;
test('sidans egna texter håller sig till de fasta orden, och scenens sida leder hit', () => {
  for (const page of ['app/admin/scenes/[id]/plats/page.tsx', 'components/admin/scene-place-tool.tsx', 'components/admin/scene-place-loader.tsx']) {
    const source = readFileSync(new URL(`../../${page}`, import.meta.url), 'utf8').replace(/^\s*(?:\/\/|\/\*|\*).*$/gmu, '').replace(/^import .*$/gmu, '');
    const strings = [...source.matchAll(/'([^'\n]*)'|`([^`\n]*)`|>([^<>{}\n]+)</gu)].map(match => match[1] ?? match[2] ?? match[3]);
    for (const text of strings) if (text !== '^Utkastet är sparat') assert.doesNotMatch(text, FORBIDDEN, `${page}: ${text}`);
  }
  const editor = readFileSync(new URL('../../components/admin/scene-editor.tsx', import.meta.url), 'utf8');
  assert.match(editor, /href=\{scenePlaceHref\(sceneId\)\}>Finjustera bordets plats</);
  assert.doesNotMatch(editor, /gamla Admin/);
});
