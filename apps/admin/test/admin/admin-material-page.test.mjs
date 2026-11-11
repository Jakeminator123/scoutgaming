import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { jsxRequire } from '../fixtures/jsx-require.mjs';
import { operators, project, rooms, states } from '../fixtures/material-gallery.mjs';

const require = createRequire(import.meta.url);
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

/**
 * Sidan Material som servern ritar den, med galleriet som komponent utan webbläsare. Verktygen är utbytta: Ta bort,
 * Ersätt och uppladdningen provas i sina egna prov (admin-material-ai.test.mjs, admin-material-gallery.test.mjs).
 * `data` ersätter det sidan läser.
 */
async function materialPage(filter, data = {}) {
  const seen = { uploads: [], removes: [], replaces: [], bulk: [], uses: [] };
  const load = jsxRequire(import.meta.url);
  const tools = { MaterialUpload: ({ role }) => { seen.uploads.push(role); return React.createElement('i', { 'data-upload': role }); },
    MaterialRemove: ({ name, target }) => { seen.removes.push({ name, target }); return React.createElement('i', { 'data-remove': target.id }); } };
  const replace = { MaterialReplace: props => { seen.replaces.push(props); return React.createElement('i', { 'data-replace': props.id }); } };
  const bulk = { MaterialBulkRemove: props => { seen.bulk.push(props); return null; } };
  const overrides = { 'next/navigation': { useRouter: () => ({ refresh() {} }), redirect: href => { throw Object.assign(Error('redirect'), { href }); } },
    '@/components/portal/ui': load('../../components/portal/ui.tsx'), './material-tools': tools, '@/components/admin/material-tools': tools,
    './material-replace-tool': replace, './material-bulk-remove': bulk,
    '@/components/admin/pending-deletions': { PendingDeletionList: ({ entries }) => { seen.pending = entries; return null; } },
    './material-scene-dialog': { MaterialSceneUse: props => { seen.uses.push(props); return React.createElement('i', { 'data-use': props.id }); } },
    '@/components/admin/material-scene-use.mjs': await import('../../components/admin/material-scene-use.mjs'), '@/components/admin/scene-list.mjs': await import('../../components/admin/scene-list.mjs'),
    '@/components/admin/material-gallery.mjs': await import('../../components/admin/material-gallery.mjs'), '@/components/admin/old-links.mjs': await import('../../components/admin/old-links.mjs'),
    '@/lib/admin-pages': { readAdminSaved: async () => ({ project: data.project ?? project, projectRevision: 'rev-9' }), readAdminDealerStudios: async () => ({ states: data.states ?? states, failed: data.failed ?? [] }),
      readAdminCatalog: async () => ({ administration: { rooms: data.rooms ?? rooms, operators: data.operators ?? operators } }) } };
  const page = jsxRequire(import.meta.url, overrides);
  overrides['@/components/admin/material-gallery-view'] = page('../../components/admin/material-gallery-view.tsx');
  overrides['@/components/admin/material-standards'] = page('../../components/admin/material-standards.tsx');
  const Page = page('../../app/admin/material/page.tsx').default;
  return { html: renderToStaticMarkup(await Page({ searchParams: Promise.resolve(filter === undefined ? {} : { filter }) })), seen };
}
const card = (html, key) => html.match(new RegExp(`<li class="material-card-item" data-material="${key}">[\\s\\S]*?</li>`))?.[0] ?? '';

test('Allt: standarden överst, ett galleri per sort och inga V-märken eller "Följer standarden"', async () => {
  const { html, seen } = await materialPage();
  assert.match(html, /<dt>Standardbordet<\/dt><dd>Bord A<\/dd>/);
  assert.match(html, /<dt>Scenramen<\/dt><dd>1920 × 1440<\/dd>/);
  assert.match(html, /<dt>Filmbank för nya dealers<\/dt><dd>Standard 2<\/dd>/);
  assert.match(html, /Vad betyder det\?/);
  assert.match(html, /href="https:\/\/github\.com\/Jakeminator123\/scoutgaming\/blob\/main\/docs\/TERMINOLOGI\.md#5-material"/);
  assert.match(html, /Avviker från standarden \(5\)/);
  assert.deepEqual([...html.matchAll(/<h2 id="material-[a-z]+">([^<]+)<\/h2>/g)].map(match => match[1]), ['Bakgrunder', 'Bord', 'Detaljer', 'Lobbymedia']);
  assert.doesNotMatch(html, /admin-version|>V[23]</, 'inga V2/V3-märken');
  assert.doesNotMatch(html, /Följer standarden/);
  assert.deepEqual(seen.uploads, [], 'Allt har ingen uppladdning');
  assert.match(html, /aria-current="page">Allt 12</);
});

test('korten: miniatyr, namn och en tyst rad med vad det är, var det används och bordets två tillstånd', async () => {
  const { html } = await materialPage('bord');
  const svart = card(html, 'svart');
  assert.match(svart, /<img src="\/admin-app\/api\/layer-assets\/svart\/preview"/);
  assert.match(svart, /Bord · 2048 × 928 · Målad på bord A/);
  assert.match(svart, /Används i 1 scen/);
  assert.match(svart, />Eget bord</);
  assert.match(svart, /Rätt mått 2048 × 928/);
  assert.match(card(html, 'bordA'), />Standardbord</);
  assert.match(card(html, 'bordA'), />Dubblett</);
  assert.match(card(html, 'robot'), /Fel mått: ska vara 2048 × 928/);
  const measured = card(html, 'robot:m-bordA');
  assert.match(measured, /Sparad hos Orbit · Mätt för Standard 2/);
  assert.match(measured, /<button[^>]*>Ta bort<\/button>/, 'dealerns sparade material tas bort på kortet');
  assert.doesNotMatch(measured, /type="checkbox"/, 'dealerns sparade material kan inte väljas för Ta bort');
});

test('versionerna står samlade med Ta bort de oanvända, och Ta bort på korten skickar filens identitet och revisionen', async () => {
  const { html, seen } = await materialPage('bord');
  assert.match(html, /<li class="material-group" aria-label="Bord A, 3 versioner">[\s\S]*?<h3>Bord A<\/h3>[\s\S]*?3 versioner · 1 används i scener · flera är samma fil/);
  assert.match(html, /data-action="remove-unused"[^>]*>Ta bort de oanvända \(1\)</);
  assert.doesNotMatch(html.match(/<li class="material-group" aria-label="Svarta bordet[\s\S]*?<\/ul><\/li>/)[0], /remove-unused/, 'inget oanvänt bland Svarta bordets versioner');
  assert.deepEqual(seen.removes.map(row => row.target.id).sort(), ['bordA2', 'robot', 'svart']);
  assert.deepEqual(seen.removes.find(row => row.target.id === 'svart').target, { id: 'svart', pathname: 'croupier/media/table/svart.png', sha256: '5'.repeat(64), size: 4096, expectedRevision: 'rev-9' });
  assert.match(card(html, 'bordA'), /Visas på spelbordet Bord 1\. Ersätt den först\./);
  assert.match(card(html, 'bordA'), /data-replace="bordA"/, 'det publicerade bordet har Ersätt men inte Ta bort');
  assert.doesNotMatch(card(html, 'bordA'), /data-remove/);
  assert.equal(seen.bulk.at(-1).open, false, 'dialogen för flera är stängd tills något väljs');
});

test('filtren: Bakgrunder och Detaljer laddar upp, Stolar förklarar varför inte, Standarder visar filmbankerna', async () => {
  assert.deepEqual((await materialPage('bakgrund')).seen.uploads, ['background']);
  assert.deepEqual((await materialPage('detaljer')).seen.uploads, ['detail']);
  const chairs = await materialPage('stol');
  assert.deepEqual(chairs.seen.uploads, []);
  assert.match(chairs.html, /Stolar laddas inte upp\./);
  assert.match(chairs.html, /Inga stolar/);
  const lobby = await materialPage('lobby');
  assert.doesNotMatch(card(lobby.html, 'still'), /type="checkbox"/, 'lobbymedia som dealern visar kan inte väljas');
  assert.match(card(lobby.html, 'still'), /Kan inte tas bort medan dealern visar den i lobbyn\./);
  assert.match(card(lobby.html, 'old'), /type="checkbox"/);
  const standards = await materialPage('standarder');
  assert.match(standards.html, /Bordsstandarden/);
  assert.match(standards.html, /Standard 2<\/span><span class="small muted">Filmbanken nya dealers görs av · filmad: Astrid 2\.0/);
  assert.match(standards.html, /Ingen dealer bygger på den än/);
  assert.match(standards.html, /Dealers: Astrid, Vera/);
  assert.doesNotMatch(standards.html, /material-card-item/, 'inga materialkort under Standarder');
});

test('ett gammalt bokmärke med bordsgrafik leder till Bord, och en dealer som inte kunde läsas sägs', async () => {
  await assert.rejects(materialPage('bordsgrafik'), error => error.href === '/admin/material?filter=bord');
  const { html } = await materialPage('alla', { failed: [{ id: 'vera', label: 'Vera' }] });
  assert.match(html, /Dealernas sparade material saknas för Vera\./);
});

test('verktygen själva ritas: uppladdningsrutan och knappen Ta bort', () => {
  const tools = jsxRequire(import.meta.url, { 'next/navigation': { useRouter: () => ({ refresh() {} }) } })('../../components/admin/material-tools.tsx');
  assert.match(renderToStaticMarkup(React.createElement(tools.MaterialUpload, { role: 'background' })), /Dra hit en bild eller video/);
  const target = { id: 'hall', pathname: 'p', sha256: 'a'.repeat(64), size: 48, expectedRevision: 'rev-9' };
  const html = renderToStaticMarkup(React.createElement(tools.MaterialRemove, { name: 'Hall', target }));
  assert.doesNotMatch(html, /admin-tool/, 'Ta bort behöver inte gamla Admins verktygsyta'); assert.match(html, /class="btn ghost small"[^>]*>.*Ta bort</);
});

test('Använd i scen står på bakgrunder och bord i biblioteket, med scenerna sidan räknat', async () => {
  const { seen } = await materialPage(undefined, { rooms: rooms.map(room => ({ ...room, operatorId: 'o' })) });
  const ids = [...new Set(seen.uses.map(props => props.id))].sort();
  assert.deepEqual(ids, ['bordA', 'bordA2', 'film', 'hall', 'pano', 'robot', 'svart'], 'detaljer och lobbymedia har ingen scen att sättas i');
  const { choices } = seen.uses.find(props => props.id === 'hall');
  assert.deepEqual(choices.scenes.map(scene => scene.name), ['Astrid · Svart', 'Vera · Hall']);
  assert.deepEqual(choices.backgrounds, ['hall'], 'bara bakgrunder i minst 1920 × 1080 kan sättas');
  assert.deepEqual(choices.scenes.find(scene => scene.id === 'vera-hall').companies, [{ name: 'Bolaget', href: '/admin/companies/o' }]);
});
