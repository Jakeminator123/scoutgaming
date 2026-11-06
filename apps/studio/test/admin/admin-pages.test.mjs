import assert from 'node:assert/strict';
import test from 'node:test';
import { adminPageCsp, adminPageHeaders, isAdminPage, prepareAdminPageRequest, secureAdminPageResponse } from '../../lib/admin-page-security.mjs';
import { designPreviewHeaders } from '../../lib/design-preview.mjs';
import { designPreviewReturnTo } from '../../lib/design-preview-paths.mjs';
import { partnerSessionDestination } from '../../lib/partner-session-actions.mjs';
import { studioLoginReturnTo } from '../../lib/studio-login-client.mjs';
import { adminCurrent, adminMenu, oldAdminHref } from '../../components/admin/admin-menu.mjs';
import { adminDocumentHref } from '../../../../packages/navigation/admin-workspace-routes.mjs';

test('only the new Admin pages get a nonce, and a client cannot supply its own', () => {
  const page = new Headers({ 'x-nonce': 'client', 'x-admin-page': '/partner' });
  assert.equal(prepareAdminPageRequest(page, new URL('https://x.test/studio/admin/ny/dealers?a=1'), () => 'fixed'), 'fixed');
  assert.equal(page.get('x-nonce'), 'fixed');
  assert.equal(page.get('x-admin-page'), '/admin/ny/dealers?a=1');
  assert.match(page.get('content-security-policy'), /'nonce-fixed'/);
  for (const path of ['/admin', '/admin/nyckel', '/studio/admin/dealers', '/partner/ny']) {
    const other = new Headers({ 'x-nonce': 'client', 'x-admin-page': '/admin/ny' });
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
  for (const path of ['/admin/ny', '/admin/ny/dealers', '/admin/ny/companies/operator-1']) {
    assert.equal(designPreviewReturnTo(path), path);
    assert.equal(designPreviewReturnTo('/studio' + path), path);
    assert.equal(adminDocumentHref(path), path);
  }
  assert.equal(designPreviewReturnTo('/admin/ny/../../partner'), null);
});

test('login returns to the same new page with its own choices and drops everything else', () => {
  assert.equal(studioLoginReturnTo('/admin/ny/material?filter=stol'), '/admin/ny/material?filter=stol');
  assert.equal(studioLoginReturnTo('/studio/admin/ny/accounts?q=anna'), '/admin/ny/accounts?q=anna');
  assert.equal(studioLoginReturnTo('/admin/ny/accounts?q=anna%20%C3%B6'), '/admin/ny/accounts?q=anna+%C3%B6');
  assert.equal(studioLoginReturnTo('/admin/ny/system?spelbord=room-1&x=1'), '/admin/ny/system?spelbord=room-1');
  assert.equal(studioLoginReturnTo('/admin/ny/companies/operator-1?y=1'), '/admin/ny/companies/operator-1');
  assert.equal(studioLoginReturnTo('/admin/ny/accounts?q=' + 'a'.repeat(121)), '/admin/ny/accounts');
  assert.equal(studioLoginReturnTo('/admin/ny?q=%0d%0aSet-Cookie:x'), '/admin/ny');
  assert.equal(studioLoginReturnTo('//evil.test/admin/ny'), '/admin');
  assert.equal(studioLoginReturnTo('/admin/dealers?q=anna'), '/admin');
});

test('Byt konto keeps the new Admin page, and nothing else changes', () => {
  const base = { apiBase: '/studio/api/partner/snapshot', accessClass: 'internal-admin' };
  assert.equal(partnerSessionDestination({ ...base, action: 'switch', returnTo: '/admin/ny/dealers' }), '/admin/login?returnTo=%2Fadmin%2Fny%2Fdealers');
  assert.equal(partnerSessionDestination({ ...base, action: 'switch', returnTo: '/admin/ny/material?filter=stol' }), '/admin/login?returnTo=%2Fadmin%2Fny%2Fmaterial%3Ffilter%3Dstol');
  assert.equal(partnerSessionDestination({ ...base, action: 'logout', returnTo: '/admin/ny/dealers' }), '/admin/login');
  assert.equal(partnerSessionDestination({ ...base, accessClass: 'partner', action: 'switch', returnTo: '/admin/ny/dealers' }), '/partner/login');
});

test('a page in the menu is marked current and a subpage belongs to its parent', () => {
  for (const item of adminMenu) assert.equal(adminCurrent(item.href), item.id, item.href);
  assert.equal(adminCurrent('/admin/ny'), 'overview');
  assert.equal(adminCurrent('/admin/ny/companies/operator-1?flik=team'), 'companies');
  assert.equal(adminCurrent('/admin/ny/okand'), 'overview');
  assert.equal(oldAdminHref('/dealers/vera'), '/admin/dealers/vera');
});

test('menyn har Översikt överst och sedan grupperna Studio och Admin, och ingen sida leder till gamla Admin för att skapa', async () => {
  assert.deepEqual(adminMenu.map(item => [item.label, item.group ?? null]),
    [['Översikt', null], ['Dealers', 'Studio'], ['Scener', 'Studio'], ['Material', 'Studio'], ['Bolag', 'Admin'], ['Konton', 'Admin'], ['System', 'Admin']]);
  const { readFile } = await import('node:fs/promises');
  for (const page of ['dealers', 'scenes']) assert.doesNotMatch(await readFile(new URL(`../../app/admin/ny/${page}/page.tsx`, import.meta.url), 'utf8'), /oldAdminHref|gamla Admin/, page);
  assert.match(await readFile(new URL('../../app/admin/ny/dealers/page.tsx', import.meta.url), 'utf8'), /<Btn href="\/snabb" tone="primary">Ny dealer<\/Btn>/);
});
