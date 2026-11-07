import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { jsxRequire } from '../fixtures/jsx-require.mjs';
import * as list from '../../components/admin/material-list.mjs';

const require = createRequire(import.meta.url);
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const asset = (id, role, label, extra = {}) => ({ id, role, label, contentType: 'image/png', width: 1920, height: 1080, pathname: `croupier/media/${id}.png`, sha256: 'a'.repeat(64), size: 48, ...extra });
const project = { dealers: [], lanes: [], layerAssets: [asset('hall', 'background', 'Hall (V3)'), asset('film', 'background', 'Film', { contentType: 'video/mp4' }), asset('filt', 'table', 'Filt'),
  asset('la', 'background', 'La panorama', { width: 1774, height: 887 })] };

// Sidan som servern ritar den. Verktygen är utbytta: uppladdningen och Ta bort provas i sina egna prov.
async function page(filter) {
  const seen = { uploads: [], removes: [] };
  const overrides = { '@/components/portal/ui': jsxRequire(import.meta.url)('../../components/portal/ui.tsx'), '@/components/admin/material-list.mjs': list,
    '@/components/admin/admin-cards': jsxRequire(import.meta.url)('../../components/admin/admin-cards.tsx'),
    '@/components/admin/material-replace-tool': { MaterialReplace: () => null }, // Ersätt provas i admin-material-ai.test.mjs
    '@/components/admin/material-tools': { MaterialUpload: ({ role }) => { seen.uploads.push(role); return React.createElement('i', { 'data-upload': role }); },
      MaterialRemove: ({ name, target }) => { seen.removes.push({ name, target }); return React.createElement('i', { 'data-remove': target.id }); } },
    '@/lib/admin-pages': { readAdminSaved: async () => ({ project, projectRevision: 'rev-9' }), readAdminDealerStudios: async () => ({ states: [], failed: [] }) } };
  const Page = jsxRequire(import.meta.url, overrides)('../../app/admin/material/page.tsx').default;
  return { html: renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ filter }) })), seen };
}

test('Bakgrund har uppladdningen på sidan och Ta bort på varje kort, med filens identitet och projektets revision', async () => {
  const { html, seen } = await page('bakgrund');
  assert.deepEqual(seen.uploads, ['background']);
  assert.deepEqual(seen.removes.map(row => row.name), ['Hall', 'La panorama', 'Film'], 'filmen utan scen kan också tas bort');
  assert.deepEqual(seen.removes[0].target, { id: 'hall', pathname: 'croupier/media/hall.png', sha256: 'a'.repeat(64), size: 48, expectedRevision: 'rev-9' });
  assert.doesNotMatch(html, /gamla Admin/, 'inget på sidan leder till gamla Admin');
  assert.match(html, /Filmer utan scen \(1\)/);
  assert.doesNotMatch(html, /Ej uppmätt/, 'ett kort utan mätning bär inget märke');
  // En bakgrund mindre än spelbilden visas med sitt märke i stället för att gömmas; den passande följer standarden.
  assert.equal(html.match(/Avviker: för liten \(minst 1920 × 1080\)/g)?.length, 1, 'märket står på ett kort: La panorama');
  assert.match(html, /La panorama<\/span>[\s\S]*?Avviker: för liten/);
  assert.match(html, /Hall<\/span>(?:(?!<\/li>)[\s\S])*?Följer standarden/, 'Hall följer standarden');
  assert.doesNotMatch(html, /Hall<\/span>(?:(?!<\/li>)[\s\S])*?Avviker/, 'Hall avviker inte');
});

test('Bord laddas upp som bord, och Stol har ingen uppladdning och ingen väg till gamla Admin', async () => {
  assert.deepEqual((await page('bord')).seen.uploads, ['table']);
  const chair = await page('stol');
  assert.deepEqual(chair.seen.uploads, []);
  assert.doesNotMatch(chair.html, /gamla Admin/);
  assert.match(chair.html, /Stolar laddas inte upp\. En scen har dealer, bakgrund, bord och detaljer, ingen stol\./);
});

test('verktygen själva ritas: uppladdningsrutan och knappen Ta bort', () => {
  const tools = jsxRequire(import.meta.url, { 'next/navigation': { useRouter: () => ({ refresh() {} }) } })('../../components/admin/material-tools.tsx');
  assert.match(renderToStaticMarkup(React.createElement(tools.MaterialUpload, { role: 'background' })), /Dra hit en bild eller video/);
  const target = { id: 'hall', pathname: 'p', sha256: 'a'.repeat(64), size: 48, expectedRevision: 'rev-9' };
  const html = renderToStaticMarkup(React.createElement(tools.MaterialRemove, { name: 'Hall', target }));
  assert.match(html, /class="admin-tool[^"]*"/); assert.match(html, />Ta bort</);
});
