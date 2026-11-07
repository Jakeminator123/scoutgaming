import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import config from '../../next.config.mjs';
import { surfaceBundleOptions } from '../../client/surface-bundle.mjs';
import { ADMIN_API_PATH, ADMIN_MOUNT, adminMountPath } from '../../../../packages/navigation/server/platform-routing.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const vercel = () => JSON.parse(read('../../../../vercel.json'));
// vercel.json sets the request path to the mount before Next sees it: a public document (/admin, /lobby,
// /partner) or the API address (/api/admin/…). With another basePath those documents would 404 while the
// build stays green.
const transformed = path => {
  const rule = vercel().services.admin.routes.find(row => new RegExp(row.src).test(path));
  return rule ? path.replace(new RegExp(rule.src), rule.transforms[0].args) : null;
};

test('Admin is mounted at the fixed /admin-app basePath that vercel.json and the routing alias lead to', () => {
  assert.equal(config.basePath, ADMIN_MOUNT);
  assert.equal(config.basePath, '/admin-app');
  assert.equal(config.env.NEXT_PUBLIC_LAB_BASE_PATH, config.basePath);
  for (const [path, mounted] of [['/admin', '/admin-app/admin'], ['/admin/dealers/paow', '/admin-app/admin/dealers/paow'], ['/lobby', '/admin-app/lobby'],
    ['/partner/login', '/admin-app/partner/login'], ['/api/admin', '/admin-app/api'], ['/api/admin/jobs', '/admin-app/api/jobs'],
    ['/api/admin/admin/presentation-room', '/admin-app/api/admin/presentation-room']]) {
    assert.equal(transformed(path), mounted, path);
    if (path.startsWith(ADMIN_API_PATH)) assert.equal(adminMountPath(path), mounted, `platformRoute alias ${path}`);
    else assert.equal(adminMountPath(path), path, `no alias for ${path}`);
  }
  // /studio is Studio (apps/studio) since 2026-11-07: platformRoute does not treat Admin's former mount as Admin,
  // and the Studio app redirects Admin's old documents under /studio to /admin-app itself. Only Admin's former API
  // address /studio/api/<rest> (except Studio's media path) is still rewritten to the mount by vercel.json, so a
  // worker or script that posts there without following redirects keeps working.
  for (const path of ['/admin-app/admin', '/api/adminx', '/api/admins/jobs', '/studio', '/studio/assistant-widget.js', '/studio/api/media/x.webp',
    '/studios', '/studio-preview/x', '/game', '/control/rooms']) {
    assert.equal(transformed(path), null, path);
    assert.equal(adminMountPath(path), path, path);
  }
  assert.equal(transformed('/studio/api/jobs/snabb'), '/admin-app/api/jobs/snabb');
  assert.equal(adminMountPath('/studio/api/jobs/snabb'), '/studio/api/jobs/snabb');
  // The mount, the API address and the public documents are routed to the admin service before the web catch-all;
  // /studio goes to the studio service.
  const rewrites = vercel().rewrites, index = source => rewrites.findIndex(row => row.source === source);
  for (const source of ['/admin-app/:path*', '/api/admin/:path*', '/admin/:path*', '/lobby/:path*', '/partner/:path*']) {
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
