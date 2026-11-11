import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { jsxRequire } from '../fixtures/jsx-require.mjs';
import * as gallery from '../../components/admin/material-gallery.mjs';
import * as oldLinks from '../../components/admin/old-links.mjs';

// Material i nya Admin: Skapa med AI på Bakgrund, Ersätt på korten och spelvalet för bord. Verktygen är gamla Admins
// egna; här provas att de finns på rätt filter och kort och får rätt värden. Inga anrop görs.
const require = createRequire(import.meta.url);
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const asset = (id, role, label, extra = {}) => ({ id, role, label, contentType: 'image/png', width: 1920, height: 1080, pathname: `croupier/media/${id}.png`, sha256: 'a'.repeat(64), size: 48, ...extra });
const project = { dealers: [], lanes: [], layerAssets: [asset('hall', 'background', 'Hall (V3)'), asset('film', 'background', 'Film', { contentType: 'video/mp4' }),
  asset('filt', 'table', 'Filt'), asset('lampa', 'detail', 'Lampa')] };
const tree = node => !node || typeof node !== 'object' ? [] : Array.isArray(node) ? node.flatMap(tree) : [node, ...tree(node.props?.children)];

async function page(filter) {
  const seen = { replaces: [], removes: [] };
  const tools = { MaterialUpload: () => null, MaterialRemove: ({ target }) => { seen.removes.push(target.id); return null; } };
  const replace = { MaterialReplace: props => { seen.replaces.push(props); return React.createElement('i', { 'data-replace': props.id }); } };
  const overrides = { 'next/navigation': { useRouter: () => ({ refresh() {} }), redirect() {} }, '@/components/portal/ui': jsxRequire(import.meta.url)('../../components/portal/ui.tsx'),
    '@/components/admin/material-gallery.mjs': gallery, '@/components/admin/old-links.mjs': oldLinks, './material-tools': tools, '@/components/admin/material-tools': tools,
    './material-replace-tool': replace, './material-bulk-remove': { MaterialBulkRemove: () => null }, './material-scene-dialog': { MaterialSceneUse: () => null },
    '@/components/admin/material-scene-use.mjs': await import('../../components/admin/material-scene-use.mjs'), '@/components/admin/scene-list.mjs': await import('../../components/admin/scene-list.mjs'),
    '@/lib/admin-pages': { readAdminSaved: async () => ({ project, projectRevision: 'rev-9' }), readAdminDealerStudios: async () => ({ states: [], failed: [] }),
      readAdminCatalog: async () => ({ administration: { rooms: [], operators: [] } }) } };
  const load = jsxRequire(import.meta.url, overrides);
  overrides['@/components/admin/material-gallery-view'] = load('../../components/admin/material-gallery-view.tsx');
  overrides['@/components/admin/material-standards'] = load('../../components/admin/material-standards.tsx');
  overrides['@/components/admin/pending-deletions'] = { PendingDeletionList: () => null };
  const Page = load('../../app/admin/material/page.tsx').default;
  return { html: renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ filter }) })), seen };
}

test('Ersätt står bredvid Ta bort på bakgrunder och bord som gamla Admin kan ersätta, aldrig på detaljer', async () => {
  const background = await page('bakgrund');
  assert.deepEqual(background.seen.replaces, [{ id: 'film', name: 'Film', role: 'background' }, { id: 'hall', name: 'Hall', role: 'background' }], 'filmen utan scen kan också ersättas; korten står i namnordning');
  assert.deepEqual(background.seen.removes, ['film', 'hall']);
  assert.match(background.html, /data-replace="hall"/);
  assert.deepEqual((await page('bord')).seen.replaces, [{ id: 'filt', name: 'Filt', role: 'table' }]);
  const detail = await page('detaljer');
  assert.deepEqual(detail.seen.replaces, [], 'gamla Admin ersätter inte detaljer');
  assert.deepEqual(detail.seen.removes, ['lampa']);
  for (const filter of ['bakgrund', 'bord', 'detaljer']) {
    const { html } = await page(filter);
    assert.doesNotMatch(html, /gamla Admin/, `${filter}: inget leder till gamla Admin`);
    assert.doesNotMatch(html, /gamla Admin/);
  }
});

// Uppladdningsrutan med utbytt LayerLibrary: rollen, spelet och det som står bredvid rutan.
function upload(role) {
  const seen = [];
  const overrides = { 'next/navigation': { useRouter: () => ({ refresh() {} }) }, '../layer-library': { LayerLibrary: props => { seen.push(props); return null; } } };
  const load = jsxRequire(import.meta.url, overrides);
  const parts = load('../../components/admin/material-upload-parts.tsx'), tools = load('../../components/admin/material-tools.tsx');
  const html = renderToStaticMarkup(React.createElement(tools.MaterialUpload, { role }));
  return { html, library: seen[0], parts };
}

test('Bakgrund har gamla Admins Skapa med AI bredvid uppladdningen; bord har det inte', () => {
  const background = upload('background');
  assert.equal(background.library.role, 'background');
  assert.equal(background.library.aside.type, background.parts.MaterialAiLoader, 'Skapa med AI står i rutans sida, som i biblioteket');
  assert.doesNotMatch(background.html, /Spel för bordet/, 'en bakgrund väljer inget spel');
  const table = upload('table');
  assert.equal(table.library.aside, undefined);
  assert.equal(table.library.game, 'blackjack', 'ett bord laddas upp för Blackjack tills Roulette väljs');
  assert.match(table.html, /class="admin-tool[^"]*"/);
  assert.match(table.html, /aria-label="Spel för bordet"/);
  assert.match(table.html, /aria-pressed="true"[^>]*>Blackjack</);
  assert.match(table.html, /aria-pressed="false"[^>]*>Roulette</);
});

test('spelvalet för bord: Roulette väljer roulette och valet låses under uppladdningen', () => {
  const { parts } = upload('table');
  const chosen = [];
  const buttons = tree(parts.TableGameChoice({ game: 'blackjack', disabled: false, onChange: value => chosen.push(value) })).filter(node => node.type === 'button');
  assert.deepEqual(buttons.map(node => node.props.children), ['Blackjack', 'Roulette']);
  buttons[1].props.onClick();
  assert.deepEqual(chosen, ['roulette']);
  assert.ok(tree(parts.TableGameChoice({ game: 'roulette', disabled: true, onChange() {} })).filter(node => node.type === 'button').every(node => node.props.disabled));
});

test('Skapa med AI monterar gamla dialogen oförändrad för bakgrund, utan spelbord, låst tills projektet lästs', () => {
  const seen = [];
  const overrides = { 'next/navigation': { useRouter: () => ({ refresh() {} }) },
    './tools/ai-background-dialog': { AiBackgroundDialog: props => { seen.push(props); return React.createElement('button', null, 'Skapa med AI'); } },
    './lib/admin-client.mjs': { createStudioClient: () => ({ load: () => assert.fail('läses först i webbläsaren'), save: () => assert.fail('sparar aldrig av sig själv') }) } };
  const { MaterialAiTool } = jsxRequire(import.meta.url, overrides)('../../components/admin/material-ai-tool.tsx');
  const html = renderToStaticMarkup(React.createElement(MaterialAiTool));
  assert.match(html, />Skapa med AI</); assert.match(html, /Förslag efter din beskrivning/);
  assert.equal(seen.length, 1);
  const props = seen[0];
  assert.equal(props.role, 'background'); assert.equal(props.room, null, 'inget spelbord publiceras härifrån');
  assert.equal(props.disabled, true); assert.equal(props.project, null);
  assert.equal(typeof props.saveProject, 'function'); assert.equal(typeof props.onRegistered, 'function');
});

test('Ersätt ritas som gamla Admins knapp i verktygsytan och erbjuder samma ersättare som biblioteket', () => {
  const types = { requestJson: () => assert.fail('läser först när Ersätt väljs') };
  const load = jsxRequire(import.meta.url, { 'next/navigation': { useRouter: () => ({ refresh() {} }) }, '../studio-types': types, './studio-types': types });
  const tool = load('../../components/admin/material-replace-tool.tsx');
  const html = renderToStaticMarkup(React.createElement(tool.MaterialReplace, { id: 'hall', name: 'Hall', role: 'background' }));
  assert.match(html, /class="admin-tool[^"]*"/); assert.match(html, /aria-haspopup="dialog"[^>]*>.*Ersätt<\/button>/);
  assert.match(tool.REPLACE_TEXT, /Scener som använder filen får den nya/);
  assert.doesNotMatch(tool.REPLACE_TEXT, /miljö|lane|rum|operatör|tilldelning|paket|version|utkast/i);
  const sha = (n) => String(n).repeat(64);
  const all = { layerAssets: [asset('bj', 'table', 'BJ', { sha256: sha(1) }), asset('legacy', 'table', 'Äldre', { sha256: sha(2) }), asset('rl', 'table', 'RL', { game: 'roulette', sha256: sha(3) }),
    asset('rl2', 'table', 'RL2', { game: 'roulette', sha256: sha(4) }), asset('bg', 'background', 'Bg', { sha256: sha(5) }), asset('bg2', 'background', 'Bg2', { sha256: sha(6) })] };
  const ids = id => tool.replacementsFor(all, all.layerAssets.find(row => row.id === id)).map(row => row.id);
  assert.deepEqual(ids('bj'), ['legacy'], 'ett blackjackbord ersätts bara med blackjackbord');
  assert.deepEqual(ids('rl'), ['rl2'], 'ett roulettebord bara med roulettebord');
  assert.deepEqual(ids('bg'), ['bg2']);
});
