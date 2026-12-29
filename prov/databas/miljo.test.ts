import assert from 'node:assert/strict';
import test from 'node:test';
import { rensadMiljo } from './miljo.ts';

test('adresser, nycklar och undantag från TLS följer aldrig med till en process', () => {
  const kvar = rensadMiljo({
    PATH: 'program', Path: 'program', SystemRoot: 'system', TMPDIR: 'tmp',
    DATABASE_URL: 'x', PGHOST: 'x', PGPASSWORD: 'x', PGSSLMODE: 'disable', SCOUT_MIGRATOR_ADRESS: 'x', SCOUT_PROVKLUSTER: 'x',
    NODE_TLS_REJECT_UNAUTHORIZED: '0', NODE_EXTRA_CA_CERTS: 'x', NODE_OPTIONS: '--import x', NODE_TEST_CONTEXT: 'child-v8',
    BLOB_READ_WRITE_TOKEN: 'x', NAGOT_NYTT_API_KEY: 'x', LD_PRELOAD: 'x', LD_LIBRARY_PATH: 'x', TOM: undefined,
  });
  assert.deepEqual(kvar, { PATH: 'program', Path: 'program', SystemRoot: 'system', TMPDIR: 'tmp' });
});
