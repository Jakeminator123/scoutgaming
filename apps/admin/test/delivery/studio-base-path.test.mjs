import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import config from '../../next.config.mjs';
import { surfaceBundleOptions } from '../../client/surface-bundle.mjs';
import { ADMIN_MOUNT } from '../../../../packages/navigation/server/platform-routing.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const vercel = () => JSON.parse(read('../../../../vercel.json'));
// vercel.json sets the request path to the mount before Next sees it for a public document (/admin, /lobby,
// /partner) and for Admin's old API address /studio/api/…. With another basePath those documents would 404 while
// the build stays green. The API's public address is the mount itself, /admin-app/api/….
const transformed = path => {
  const rule = vercel().services.admin.routes.find(row => new RegExp(row.src).test(path));
  return rule ? path.replace(new RegExp(rule.src), rule.transforms[0].args) : null;
};

test('Admin is mounted at the fixed /admin-app basePath that vercel.json leads to, with one public API address', () => {
  assert.equal(config.basePath, ADMIN_MOUNT);
  assert.equal(config.basePath, '/admin-app');
  assert.equal(config.env.NEXT_PUBLIC_LAB_BASE_PATH, config.basePath);
  for (const [path, mounted] of [['/admin', '/admin-app/admin'], ['/admin/dealers/paow', '/admin-app/admin/dealers/paow'], ['/lobby', '/admin-app/lobby'],
    ['/partner/login', '/admin-app/partner/login'], ['/studio/api/jobs/snabb', '/admin-app/api/jobs/snabb'],
    ['/studio/api/admin/presentation-room', '/admin-app/api/admin/presentation-room'], ['/studio/api', '/admin-app/api/health']]) {
    assert.equal(transformed(path), mounted, path);
  }
  // No /api/admin alias: once Next strips the basePath, Admin's own admin namespace reads /api/admin/<action>
  // (studio-admin-contract.mjs), so a public /api/admin/<rest> would be a second meaning of the same spelling.
  // /studio is Studio (apps/studio) since 2026-11-07; the Studio app redirects Admin's old documents under it.
  for (const path of ['/admin-app/admin', '/admin-app/api/jobs', '/api/admin', '/api/admin/jobs', '/api/admin/admin/presentation-room', '/api/adminx',
    '/studio', '/studio/assistant-widget.js', '/studio/api/media/x.webp', '/studios', '/studio-preview/x', '/game', '/control/rooms']) {
    assert.equal(transformed(path), null, path);
  }
  const rewrites = vercel().rewrites, index = source => rewrites.findIndex(row => row.source === source);
  assert.equal(index('/api/admin/:path*'), -1, 'no /api/admin alias');
  // The mount and the public documents are routed to the admin service before the web catch-all; /studio goes to
  // the studio service, except Admin's old API address.
  for (const source of ['/admin-app/:path*', '/admin/:path*', '/lobby/:path*', '/partner/:path*']) {
    assert.ok(index(source) >= 0 && index(source) < index('/(.*)'), source);
    assert.equal(rewrites[index(source)].destination.service, 'admin', source);
  }
  assert.equal(rewrites.filter(row => row.source === '/studio/:path*').length, 1);
  assert.equal(rewrites[index('/studio/:path*')].destination.service, 'studio');
  assert.equal(rewrites[index('/studio/api/:path*')].destination.service, 'admin');
  assert.ok(index('/studio/api/media/:path*') < index('/studio/api/:path*') && index('/studio/api/:path*') < index('/studio/:path*'));
});

test('the client bundles and the documents the build writes use the same /admin-app basePath', () => {
  for (const surface of ['lobby', 'public-lobby']) {
    assert.equal(surfaceBundleOptions(surface).define['process.env.NEXT_PUBLIC_LAB_BASE_PATH'], JSON.stringify(config.basePath), surface);
  }
  // The assistant widget is a public file, served under the basePath.
  assert.ok(existsSync(new URL('../../public/assistant-widget.js', import.meta.url)));
  const widget = `${config.basePath}/assistant-widget.js`;
  const build = read('../../client/build.mjs');
  // client/build.mjs writes the static documents and the chat-import bundle itself.
  assert.ok(build.includes(`<script src="${widget}" defer></script>`), 'client/build.mjs widget script');
  assert.deepEqual([...build.matchAll(/'process\.env\.NEXT_PUBLIC_LAB_BASE_PATH':('[^']*')/g)].map(match => match[1]), [`'${JSON.stringify(config.basePath)}'`]);
  assert.ok(read('../../app/layout.tsx').includes(`<Script src="${widget}"`), 'app/layout.tsx widget script');
});
