import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { jsxRequire } from '../fixtures/jsx-require.mjs';
import * as companies from '../../components/admin/admin-companies.mjs';

const { companyFor, companyHref, companyLinks, companyList, companyStatus, NEW_COMPANY_HREF, portalTableHref, tableCards, tablePublishHint, tablePublishable } = companies;
const require = createRequire(import.meta.url);
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const operator = (id, name, extra = {}) => ({ id, slug: id, name, status: 'active', packageRevision: 1, archivedAt: null, ...extra });
const room = (id, operatorId, extra = {}) => ({ id, name: id, operatorId, game: 'blackjack', state: 'live', compositionId: 'c', published: true, playable: true,
  dealers: [{ id: 'vera', name: 'Vera' }], playUrl: null, ...extra });
const catalog = { operators: [operator('zeta', 'Zeta'), operator('alfa', 'Alfa'), operator('gamla', 'Gamla', { status: 'suspended', archivedAt: 5 })],
  rooms: [room('b', 'alfa'), room('a', 'alfa', { state: 'pending' }), room('r', 'zeta', { game: 'roulette' }), room('x', 'gamla')],
  dealers: [{ id: 'vera', name: 'Vera', archived: false }], compositions: [], revisions: { project: 'p', administration: 'a' } };

test('the company list leaves out archived companies and says name, tables and status', () => {
  assert.deepEqual(companyList(catalog).map(row => [row.name, row.tables, row.status.label]), [['Alfa', '2 spelbord', 'Aktivt'], ['Zeta', '1 spelbord', 'Aktivt']]);
  assert.deepEqual(companyStatus(), { label: 'Aktivt', tone: 'ok' });
  assert.equal(companyList(catalog)[0].href, '/admin/ny/companies/alfa');
  assert.deepEqual(companyList({ operators: [], rooms: [] }), []);
});

test('a company page finds its company by the address, coded or not, and never an archived one', () => {
  assert.equal(companyFor(catalog, 'alfa')?.name, 'Alfa');
  assert.equal(companyFor({ operators: [operator('a:b', 'Kolon')] }, 'a%3Ab')?.name, 'Kolon');
  assert.equal(companyFor(catalog, 'gamla'), null);
  assert.equal(companyFor(catalog, 'okand'), null);
  assert.equal(companyFor(catalog, '%E0%A4%A'), null);
});

test('table cards say dealer, game and state, and the address into the partner portal', () => {
  const cards = tableCards({ rooms: [room('b', 'alfa', { dealers: [] }), room('a', 'alfa', { game: 'roulette', state: 'pending', settingsMissing: true, materialWarning: 'x', name: 'A b' }), room('z', 'zeta')] }, catalog.operators[1]);
  assert.deepEqual(cards.map(card => [card.name, card.dealer, card.game, card.open]), [['A b', 'Vera', 'Roulette', false], ['b', 'Ingen dealer', 'Blackjack', true]]);
  assert.equal(cards[0].portalHref, '/partner/alfa/rooms?room=a');
  assert.deepEqual(cards[0].warnings, ['Saknar spelinställningar. Spelare kan inte sätta sig.', 'Materialet stämmer inte med spelinställningarna.']);
  assert.deepEqual(cards[1].warnings, []);
});

test('only an open, published blackjack table asks the server, and the others say why in words', () => {
  assert.equal(tablePublishable(room('a', 'alfa')), true);
  for (const extra of [{ published: undefined }, { published: false }, { state: 'preview' }, { game: 'roulette' }, { game: 'roulette', state: 'pending', published: false }]) assert.strictEqual(tablePublishable(room('a', 'alfa', extra)), false);
  assert.equal(tablePublishHint(room('a', 'alfa')), '');
  for (const [extra, hint] of [[{ game: 'roulette' }, /blackjack/], [{ state: 'pending' }, /pausat/], [{ published: false }, /dealers och scener/]]) {
    assert.equal(tablePublishable(room('a', 'alfa', extra)), false);
    assert.match(tablePublishHint(room('a', 'alfa', extra)), hint);
  }
});

test('the links stay in new Admin', () => {
  assert.equal(NEW_COMPANY_HREF, '/admin/ny/companies/new');
  assert.deepEqual(companyLinks('a b').map(link => [link.label, link.href]), [['Dealers och scener', '/admin/ny/companies/a%20b/urval'], ['Team', '/admin/ny/companies/a%20b/team'], ['Inställningar', '/admin/ny/companies/a%20b/settings']]);
  assert.equal(portalTableHref('a b', 'c/d'), '/partner/a%20b/rooms?room=c%2Fd');
  assert.equal(companyHref('a:b'), '/admin/ny/companies/a%3Ab');
});

// Sidorna som servern ritar dem, med katalogen utbytt. Publicera provas i table-publish.test.mjs.
const FORBIDDEN = /milj[öo]|\blane\b|\brum\b|operatör|tilldelning|paket|version|release|utkast/i;
function pageHtml(file, administration) {
  const ui = jsxRequire(import.meta.url)('../../components/portal/ui.tsx');
  return jsxRequire(import.meta.url, { '@/components/portal/ui': ui, '@/components/admin/admin-companies.mjs': companies,
    '@/components/admin/new-table-button': jsxRequire(import.meta.url)('../../components/admin/new-table-button.tsx'),
    '@/components/admin/table-publish-card': { TablePublish: ({ roomId }) => React.createElement('i', { 'data-publish': roomId }) },
    '@/lib/admin-pages': { readAdminCatalog: async () => ({ administration }) },
    'next/navigation': { notFound() { throw new Error('not-found'); } } })(file).default;
}
const render = async (file, administration, props) => renderToStaticMarkup(await pageHtml(file, administration)(props));
const visible = html => html.replace(/<[^>]+>/g, ' ');
const primaries = html => html.match(/class="btn primary[^"]*"/g)?.length ?? 0;

test('the company list renders one primary button and an honest empty state', async () => {
  const html = await render('../../app/admin/ny/companies/page.tsx', catalog, {});
  assert.equal(primaries(html), 1);
  assert.match(html, /href="\/admin\/ny\/companies\/new"[^>]*>Nytt bolag/);
  assert.match(html, /Alfa/); assert.doesNotMatch(html, /Gamla/); assert.doesNotMatch(visible(html), FORBIDDEN);
  assert.match(await render('../../app/admin/ny/companies/page.tsx', { operators: [], rooms: [] }, {}), /Inga bolag än/);
});

test('the company page renders a card per table and asks the server only for those it can compare', async () => {
  const params = Promise.resolve({ id: 'alfa' });
  const html = await render('../../app/admin/ny/companies/[id]/page.tsx', catalog, { params });
  assert.equal(primaries(html), 1);
  assert.match(html, /Nytt spelbord/);
  assert.equal(html.match(/room-card"/g).length, 2);
  assert.match(html, /data-publish="b"/); assert.doesNotMatch(html, /data-publish="a"/);
  assert.match(html, /Öppet/); assert.match(html, /Pausat/); assert.match(html, /Ett pausat spelbord kan inte publiceras\./);
  assert.match(html, /href="\/partner\/alfa\/rooms\?room=b"/);
  for (const label of ['Dealers och scener', 'Team', 'Inställningar']) assert.ok(html.includes(label), label);
  assert.doesNotMatch(html, /href="\/admin\/companies/, 'nothing on the company page leads back to old Admin');
  assert.doesNotMatch(visible(html), FORBIDDEN);
});

test('an unknown company is a real not-found and a company without tables says so', async () => {
  await assert.rejects(render('../../app/admin/ny/companies/[id]/page.tsx', catalog, { params: Promise.resolve({ id: 'gamla' }) }), /not-found/);
  const html = await render('../../app/admin/ny/companies/[id]/page.tsx', { ...catalog, rooms: [] }, { params: Promise.resolve({ id: 'alfa' }) });
  assert.match(html, /Inga spelbord än/);
});
