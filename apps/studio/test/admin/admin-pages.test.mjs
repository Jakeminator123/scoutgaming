import assert from 'node:assert/strict';
import test from 'node:test';
import { adminPageCsp, adminPageHeaders, isAdminPage, prepareAdminPageRequest, secureAdminPageResponse } from '../../lib/admin-page-security.mjs';
import { designPreviewHeaders } from '../../lib/design-preview.mjs';
import { designPreviewReturnTo } from '../../lib/design-preview-paths.mjs';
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

test('the menu is the agreed seven pages and a subpage belongs to its parent', () => {
  assert.deepEqual(adminMenu.map(item => item.label), ['Översikt', 'Dealers', 'Scener', 'Material', 'Bolag', 'Konton', 'System']);
  assert.equal(adminCurrent('/admin/ny'), 'overview');
  assert.equal(adminCurrent('/admin/ny/companies/operator-1?flik=team'), 'companies');
  assert.equal(adminCurrent('/admin/ny/okand'), 'overview');
  assert.equal(oldAdminHref('/dealers/vera'), '/admin/dealers/vera');
});
