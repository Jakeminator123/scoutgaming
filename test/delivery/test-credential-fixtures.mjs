import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { fixtureDatabaseUrl } from '../fixtures/database-url.mjs';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkTestCredentials, findNeonCredentialLiterals, isTestSource, trackedTestSources } from '../../tools/check-test-credentials.mjs';

test('database fixtures preserve validation fields but never reuse a password', () => {
  const base = 'postgres://ep-example.neon.tech/croupier?sslmode=require';
  const first = new URL(fixtureDatabaseUrl(base,'migrator'));
  const second = new URL(fixtureDatabaseUrl(base,'migrator'));
  assert.equal(first.protocol,'postgres:');
  assert.equal(first.hostname,'ep-example.neon.tech');
  assert.equal(first.pathname,'/croupier');
  assert.equal(first.username,'migrator');
  assert.equal(first.searchParams.get('sslmode'),'require');
  assert.ok(first.password.length >= 32);
  assert.notEqual(first.password,second.password);
  assert.throws(() => fixtureDatabaseUrl('https://example.invalid/db'), /credential_free_postgres_base/);
  assert.throws(() => fixtureDatabaseUrl(first.href), /credential_free_postgres_base/);
});

test('the guard reports only locations for credential-bearing Neon literals', () => {
  const fixture = fixtureDatabaseUrl();
  for (const scheme of ['postgres:', 'postgresql:', 'POSTGRESQL:']) {
    const source = 'first line\nconst url = ' + JSON.stringify(fixture.replace('postgresql:',scheme)) + ';';
    const findings = findNeonCredentialLiterals(source);
    assert.deepEqual(findings,[{line:2,code:'static_neon_test_credentials'}]);
    assert.equal(JSON.stringify(findings).includes(new URL(fixture).password),false);
  }
  assert.deepEqual(findNeonCredentialLiterals('postgresql://fixture.neon.tech/fixture'),[]);
});

test('every tracked test source is scanned, not only test/ and apps/studio/test', t => {
  for (const path of ['test/a.mjs', 'apps/studio/test/a.test.mjs', 'ops/cloud/test/runtime.test.mjs', 'services/openclaw/lab/test/a.mjs',
    'apps/web/test/landing.mjs', 'apps/studio/components/view.test.mjs', 'test/fixtures/database-url.mjs', 'services/x/tests/data.json']) {
    assert.equal(isTestSource(path), true, path);
  }
  for (const path of ['ops/cloud/config.mjs', 'docs/guide.md', 'test/README.md', 'tools/check-test-credentials.mjs']) assert.equal(isTestSource(path), false, path);
  const root = fileURLToPath(new URL('../../', import.meta.url)), tracked = trackedTestSources(root);
  for (const path of ['ops/cloud/test/runtime.test.mjs', 'test/delivery/test-credential-fixtures.mjs']) assert.ok(tracked.includes(path), path);
  // A credential-shaped fixture outside the two old roots is reported by location only.
  const temp = mkdtempSync(join(tmpdir(), 'credential-guard-')); t.after(() => rmSync(temp, { recursive: true, force: true }));
  mkdirSync(join(temp, 'ops/cloud/test'), { recursive: true });
  writeFileSync(join(temp, 'ops/cloud/test/entry.test.mjs'), ['const env = {', `  url: ${JSON.stringify(fixtureDatabaseUrl())} };`, ''].join('\n'));
  assert.deepEqual(checkTestCredentials(temp, ['ops/cloud/test/entry.test.mjs', 'ops/cloud/test/deleted.test.mjs']),
    [{ file: 'ops/cloud/test/entry.test.mjs', line: 2, code: 'static_neon_test_credentials' }]);
});

test('repository test sources contain no static Neon credential URLs', () => {
  const root = fileURLToPath(new URL('../../',import.meta.url));
  assert.deepEqual(checkTestCredentials(root), [], 'Use test/fixtures/database-url.mjs with an injected pool; do not suppress the security scanner.');
});
