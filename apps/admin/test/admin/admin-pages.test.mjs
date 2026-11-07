import assert from 'node:assert/strict';
import test from 'node:test';
import { adminPageCsp, adminPageHeaders, isAdminPage, prepareAdminPageRequest, secureAdminPageResponse } from '../../lib/admin-page-security.mjs';
import { designPreviewHeaders } from '../../lib/design-preview.mjs';
import { designPreviewReturnTo } from '../../lib/design-preview-paths.mjs';
import { partnerSessionDestination } from '../../lib/partner-session-actions.mjs';
import { studioLoginReturnTo } from '../../lib/studio-login-client.mjs';
import { adminCurrent, adminMenu } from '../../components/admin/admin-menu.mjs';
import { newAdminAddress } from '../../lib/admin-old-addresses.mjs';
import { adminDocumentHref } from '../../../../packages/navigation/admin-workspace-routes.mjs';

test('only the new Admin pages get a nonce, and a client cannot supply its own', () => {
  const page = new Headers({ 'x-nonce': 'client', 'x-admin-page': '/partner' });
  assert.equal(prepareAdminPageRequest(page, new URL('https://x.test/admin-app/admin/dealers?a=1'), () => 'fixed'), 'fixed');
  assert.equal(page.get('x-nonce'), 'fixed');
  assert.equal(page.get('x-admin-page'), '/admin/dealers?a=1');
  assert.match(page.get('content-security-policy'), /'nonce-fixed'/);
  for (const path of ['/admin', '/admin-app/admin', '/admin/system/agenter', '/admin/dealers/vera/karta', '/admin/okand']) assert.equal(isAdminPage(path), true, path);
  // Inloggningen, lösenordsbytet, den interna lobbyn och ruttens filer är inte Admins sidor: de får ingen nonce och inget skal.
  for (const path of ['/adminckel', '/partner/ny', '/admin/login', '/admin-app/admin/login', '/admin/set-password', '/admin/lobby', '/admin/lobby/x', '/admin/_data/catalog', '/admin/_assets/admin/app.js']) {
    const other = new Headers({ 'x-nonce': 'client', 'x-admin-page': '/admin' });
    assert.equal(isAdminPage(path), false, path);
    assert.equal(prepareAdminPageRequest(other, new URL('https://x.test' + path)), null);
    assert.equal(other.get('x-nonce'), null);
    assert.equal(other.get('x-admin-page'), null);
  }
});

test('the new pages keep the old Admin document policy, with a nonce as the only script exception', () => {
  const directives = value => new Map(value.split(';').map(part => part.trim().split(/\s+/)).map(([name, ...rest]) => [name, rest.join(' ')]));
  const page = directives(adminPageCsp('n')), old = directives(designPreviewHeaders['Content-Security-Policy']);
  assert.equal(page.get('script-src'), `${old.get('script-src')} 'nonce-n'`);
  assert.ok(!page.get('script-src').includes('unsafe'));
  for (const name of ['default-src', 'style-src', 'img-src', 'media-src', 'font-src', 'frame-ancestors', 'form-action', 'base-uri']) assert.equal(page.get(name), old.get(name), name);
  const response = new Headers();
  secureAdminPageResponse(response, 'n');
  assert.equal(response.get('content-security-policy'), adminPageCsp('n'));
  for (const name of Object.keys(adminPageHeaders)) assert.equal(response.get(name), designPreviewHeaders[name], name);
});

test('login returns to the new pages and routing leaves their addresses alone', () => {
  for (const path of ['/admin', '/admin/dealers', '/admin/companies/operator-1']) {
    assert.equal(designPreviewReturnTo(path), path);
    assert.equal(designPreviewReturnTo('/admin-app' + path), path);
    assert.equal(adminDocumentHref(path), path);
  }
  assert.equal(designPreviewReturnTo('/admin/../../partner'), null);
});

test('login returns to the same new page with its own choices and drops everything else', () => {
  assert.equal(studioLoginReturnTo('/admin/material?filter=stol'), '/admin/material?filter=stol');
  assert.equal(studioLoginReturnTo('/admin-app/admin/accounts?q=anna'), '/admin/accounts?q=anna');
  assert.equal(studioLoginReturnTo('/admin/accounts?q=anna%20%C3%B6'), '/admin/accounts?q=anna+%C3%B6');
  assert.equal(studioLoginReturnTo('/admin/system?spelbord=room-1&x=1'), '/admin/system?spelbord=room-1');
  assert.equal(studioLoginReturnTo('/admin/companies/operator-1?y=1'), '/admin/companies/operator-1');
  assert.equal(studioLoginReturnTo('/admin/accounts?q=' + 'a'.repeat(121)), '/admin/accounts');
  assert.equal(studioLoginReturnTo('/admin?q=%0d%0aSet-Cookie:x'), '/admin');
  assert.equal(studioLoginReturnTo('//evil.test/admin'), '/admin');
  assert.equal(studioLoginReturnTo('/admin/dealers?q=anna'), '/admin', 'dealerlistan går genom den stränga kartan, som bär klippkartans sammanhang');
  assert.equal(studioLoginReturnTo('/admin/dealers/vera/karta?flik=klipp&panel=intake&x=1'), '/admin/dealers/vera/karta?flik=klipp&panel=intake');
  assert.equal(studioLoginReturnTo('/admin/system?spelbord=room-1&sko=sko-1'), '/admin/system?spelbord=room-1&sko=sko-1');
});

test('Byt konto keeps the new Admin page, and nothing else changes', () => {
  const base = { apiBase: '/admin-app/api/partner/snapshot', accessClass: 'internal-admin' };
  assert.equal(partnerSessionDestination({ ...base, action: 'switch', returnTo: '/admin/dealers' }), '/admin/login?returnTo=%2Fadmin%2Fdealers');
  assert.equal(partnerSessionDestination({ ...base, action: 'switch', returnTo: '/admin/material?filter=stol' }), '/admin/login?returnTo=%2Fadmin%2Fmaterial%3Ffilter%3Dstol');
  assert.equal(partnerSessionDestination({ ...base, action: 'logout', returnTo: '/admin/dealers' }), '/admin/login');
  assert.equal(partnerSessionDestination({ ...base, accessClass: 'partner', action: 'switch', returnTo: '/admin/dealers' }), '/partner/login');
});

test('a page in the menu is marked current and a subpage belongs to its parent', () => {
  for (const item of adminMenu) assert.equal(adminCurrent(item.href), item.id, item.href);
  assert.equal(adminCurrent('/admin'), 'overview');
  assert.equal(adminCurrent('/admin/companies/operator-1?flik=team'), 'companies');
  assert.equal(adminCurrent('/admin/okand'), 'overview');
});

test('menyn har Översikt överst och sedan grupperna Studio och Admin, och ingen sida leder till gamla Admin för att skapa', async () => {
  assert.deepEqual(adminMenu.map(item => [item.label, item.group ?? null]),
    [['Översikt', null], ['Dealers', 'Studio'], ['Scener', 'Studio'], ['Material', 'Studio'], ['Bolag', 'Admin'], ['Konton', 'Admin'], ['System', 'Admin']]);
  const { readFile } = await import('node:fs/promises');
  for (const page of ['dealers', 'scenes']) assert.doesNotMatch(await readFile(new URL(`../../app/admin/${page}/page.tsx`, import.meta.url), 'utf8'), /oldAdminHref|gamla Admin/, page);
  assert.match(await readFile(new URL('../../app/admin/dealers/page.tsx', import.meta.url), 'utf8'), /<Btn href="\/snabb" tone="primary">Ny dealer<\/Btn>/);
});

test('varje sida under app/admin är en giltig returadress efter inloggningen', async () => {
  const { readdir } = await import('node:fs/promises');
  const root = new URL('../../app/admin/', import.meta.url), pages = [];
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (entry.name !== 'page.tsx') continue;
    const folder = entry.parentPath.replace(/\\/g, '/').split('/app/admin')[1] ?? '';
    if (/^\/(?:login|set-password)(?:\/|$)/.test(folder)) continue;
    pages.push('/admin' + folder.replace(/\[[a-z]+\]/g, 'ett-id'));
  }
  assert.ok(pages.length > 15, 'sidorna hittades');
  for (const page of pages) assert.equal(designPreviewReturnTo(page), page, page);
});

test('gamla adresser och adressen under bygget leder till Admins sidor, aldrig ut ur /admin', () => {
  const NY = '/admin/' + 'ny';
  for (const [old, now] of [[NY, '/admin'], [NY + '/dealers', '/admin/dealers'], [NY + '/dealers/vera/karta?flik=tal', '/admin/dealers/vera/karta?flik=tal'],
    [NY + '/system?spelbord=r', '/admin/system?spelbord=r'], [NY + '/okant/x', '/admin'], [NY + '/dealers/a/b/c/d/e', '/admin'],
    ['/admin/rooms/room-1?flik=spel', '/admin/companies'], ['/admin/demo', '/admin/companies'], ['/admin/guide', '/admin'], ['/admin/dealers/vera/okant', '/admin/dealers'],
    ['/admin/system/drift', '/admin/system'], ['/admin/..%2f..%2fpartner', '/admin'], ['/admin/drift', '/admin/system'], ['/admin/players', '/admin/accounts']]) assert.equal(newAdminAddress(old), now, old);
  for (const target of [NY + '/https:evil', '/admin//evil.test', NY + '//evil.test/x']) assert.match(newAdminAddress(target), /^\/admin(?:\/[a-z]+)*$/, target);
});

test('gamla Admins val i adressen leder till sidornas egna adresser', async () => {
  const { movedPage } = await import('../../components/admin/old-links.mjs');
  assert.equal(movedPage('system', { flik: 'agenter' }), '/admin/system/agenter');
  assert.equal(movedPage('system', { flik: 'integration' }), '/admin/system/integration');
  assert.equal(movedPage('system', { flik: 'personal' }), '/admin/accounts/personal');
  assert.equal(movedPage('system', { flik: 'drift' }), '', 'drift är Systemsidan själv');
  assert.equal(movedPage('system', { spelbord: 'room-1' }), '');
  assert.equal(movedPage('accounts', { flik: ['personal', 'spelare'] }), '/admin/accounts/personal');
  assert.equal(movedPage('accounts', { flik: 'spelare' }), '');
  assert.equal(movedPage('companies', { view: 'create' }), '/admin/companies/new');
  assert.equal(movedPage('companies', undefined), '');
  assert.equal(movedPage('material', { filter: 'bordsgrafik' }), '/admin/material?filter=bord');
  assert.equal(movedPage('material', { filter: 'stol' }), '');
});

test('inloggningen och lösenordsbytet ligger under /admin men får varken skalet eller en sessionsprövning i layouten', async () => {
  const { createRequire } = await import('node:module');
  const { jsxRequire } = await import('../fixtures/jsx-require.mjs');
  const React = createRequire(import.meta.url)('react'), { renderToStaticMarkup } = createRequire(import.meta.url)('react-dom/server');
  const layoutFor = (page, seen) => jsxRequire(import.meta.url, {
    'next/headers': { headers: async () => new Headers(page ? { 'x-admin-page': page } : {}) },
    '@/lib/admin-pages': { adminPagePath: async () => page, adminSession: async () => { seen.push('session'); return { session: { user: 'anna' } }; } },
    '@/components/admin/admin-shell': { AdminShell: ({ user, path, children }) => React.createElement('div', { 'data-shell': user, 'data-path': path }, children) },
  })('../../app/admin/layout.tsx').default;
  const child = React.createElement('p', null, 'Sidan');
  const outside = [], login = renderToStaticMarkup(await layoutFor('', outside)({ children: child }));
  assert.equal(login, '<p>Sidan</p>', 'utan x-admin-page ritas barnet som det är');
  assert.deepEqual(outside, [], 'och ingen session prövas: inloggningen måste gå att nå utloggad');
  const inside = [], page = renderToStaticMarkup(await layoutFor('/admin/dealers', inside)({ children: child }));
  assert.equal(page, '<div data-shell="anna" data-path="/admin/dealers"><p>Sidan</p></div>');
  assert.deepEqual(inside, ['session']);
  // proxy.ts sätter x-admin-page med prepareAdminPageRequest, och bara på Admins sidor.
  for (const path of ['/admin/login', '/admin/set-password']) assert.equal(isAdminPage(path), false, path);
});
