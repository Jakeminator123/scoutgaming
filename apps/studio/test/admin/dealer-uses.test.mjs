import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { dealerTabs } from '../../components/admin/dealer-page.mjs';
import { dealerReadiness, dealerScenes, dealerTables } from '../../components/admin/dealer-uses.mjs';
import { jsxRequire } from '../fixtures/jsx-require.mjs';

const lane = (id, label, allowed) => ({ id, label, layers: { dealer: { default: allowed[0], allowed } } });
const administration = { dealers: [{ id: 'vera', name: 'Vera', archived: false }, { id: 'gammal', name: 'Gammal', archived: true }],
  operators: [{ id: 'north', name: 'North' }],
  rooms: [{ id: 'r2', name: 'Vera 2', operatorId: 'north', state: 'pending', dealers: [{ id: 'vera' }] }, { id: 'r1', name: 'Vera 1', operatorId: 'north', state: 'live', dealers: [{ id: 'vera' }] },
    { id: 'r3', name: 'Arkiv', operatorId: 'north', state: 'archived', dealers: [{ id: 'vera' }] }, { id: 'r4', name: 'Orbit', operatorId: 'north', state: 'live', dealers: [{ id: 'robot' }] }] };
const project = { lanes: [lane('vera-lounge', 'Vera · Lounge V3', ['vera']), lane('delad', 'Delad', ['robot', 'vera']), lane('orbit', 'Orbit', ['robot'])] };
const coverage = { complete: false, anyClip: true, deal: { bound: 10, total: 10 }, idle: { bound: 0, total: 1 }, speech: { bound: 0, total: 0 } };

test('spelborden där dealern står pekar till sitt bolag, och arkiverade räknas inte', () => {
  assert.deepEqual(dealerTables(administration, 'vera'), [{ id: 'r1', name: 'Vera 1', open: true, company: 'North', href: '/admin/ny/companies/north' },
    { id: 'r2', name: 'Vera 2', open: false, company: 'North', href: '/admin/ny/companies/north' }]);
});

test('scenerna som har dealern leder till scenens sida', () => {
  assert.deepEqual(dealerScenes(project, 'vera'), [{ id: 'delad', name: 'Delad', href: '/admin/ny/scenes/delad' }, { id: 'vera-lounge', name: 'Vera · Lounge', href: '/admin/ny/scenes/vera-lounge' }]);
});

test('det som krävs för spel: en tom del är inte klar, och utan läst täckning visas ingenting', () => {
  assert.deepEqual(dealerReadiness(coverage), [{ label: 'Giv (10 av 10)', done: true }, { label: 'Vila (0 av 1)', done: false }, { label: 'Tal (0 av 0)', done: false }]);
  assert.deepEqual(dealerReadiness(null), []);
});

test('dealerns flikar ligger alla i nya Admin', () => {
  const tabs = dealerTabs('d e', 'anvands');
  assert.deepEqual(tabs.map(tab => [tab.id, tab.href]), [['klipp', '/admin/ny/dealers/d%20e'], ['rost', '/admin/ny/dealers/d%20e/rost'], ['scener', '/admin/ny/scenes'], ['anvands', '/admin/ny/dealers/d%20e/anvands']]);
  assert.deepEqual(tabs.filter(tab => tab.current).map(tab => tab.id), ['anvands']);
});

test('sidan ritas med spelbord, scener, kraven och Ta bort med projektets revision', async () => {
  const require = createRequire(import.meta.url), React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
  const seen = {};
  const overrides = { '@/components/portal/ui': jsxRequire(import.meta.url)('../../components/portal/ui.tsx'), '@/components/admin/admin-tabs': jsxRequire(import.meta.url)('../../components/admin/admin-tabs.tsx'),
    '@/components/admin/dealer-list.mjs': await import('../../components/admin/dealer-list.mjs'), '@/components/admin/dealer-page.mjs': await import('../../components/admin/dealer-page.mjs'),
    '@/components/admin/dealer-uses.mjs': await import('../../components/admin/dealer-uses.mjs'), '@/components/admin/admin-overview.css': {},
    '@/components/admin/dealer-remove': { DealerRemove: props => { seen.remove = props; return React.createElement('i'); } },
    '@/components/admin/dealer-table-button': { DealerTableButton: props => { seen.table = props; return React.createElement('i'); } },
    '@/client/admin/lib/dealers/dealer-coverage.mjs': { dealerCoverage: () => coverage },
    '@/lib/admin-pages': { readAdminCatalog: async () => ({ administration }), readAdminSaved: async () => ({ project, projectRevision: 'rev-4' }), readAdminVideos: async () => ({ videos: [] }) },
    'next/navigation': { notFound() { throw new Error('not-found'); } } };
  const Page = jsxRequire(import.meta.url, overrides)('../../app/admin/ny/dealers/[id]/anvands/page.tsx').default;
  const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ id: 'vera' }) }));
  for (const text of ['Vera 1', 'Pausat', 'Vera · Lounge', 'Vila (0 av 1)', 'Saknas', 'Klipp saknas']) assert.ok(html.includes(text), text);
  assert.deepEqual(seen.remove, { dealerId: 'vera', name: 'Vera', revision: 'rev-4' });
  assert.deepEqual(seen.table, { dealerId: 'vera', name: 'Vera' });
  assert.match(html, /href="\/admin\/ny\/dealers\/vera\?flik=installningar"[^>]*>Öppna klipp och kategorier/, 'det som låg under Inställningar nås härifrån');
  assert.doesNotMatch(html, /href="\/admin\/(?!ny)/, 'inget på sidan leder till gamla Admin');
  await assert.rejects(Page({ params: Promise.resolve({ id: 'gammal' }) }), /not-found/, 'en arkiverad dealer har ingen sida');
});
