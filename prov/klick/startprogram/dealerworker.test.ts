import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { dealerworkermiljo, startaDealerworker } from './dealerworker.ts';

/** Det som datorn kan ha satt och som dealerworkern aldrig får ärva. */
const ARVT = Object.fromEntries([
  'DEALERWORKER_DATABAS_URL', 'DEALERWORKER_MAPP', 'DEALERWORKER_FILMAPP', 'DEALERWORKER_RORELSEPAKET', 'WEBB_DATABAS_URL', 'SCOUT_MIGRATOR_ADRESS',
  'BLOB_READ_WRITE_TOKEN', 'NODE_OPTIONS', 'NODE_ENV', 'NODE_TLS_REJECT_UNAUTHORIZED', 'NODE_EXTRA_CA_CERTS',
].map((namn) => [namn, '1']));

test('dealerworkern ärver bara det som behövs för att starta en process, och läser fillagret som den får', () => {
  const miljo = dealerworkermiljo({ databas: 'databasens adress', mapp: 'tillfallig', filmapp: 'fillagret', cafil: 'ca.crt' }, { ...ARVT, Path: 'program', SystemRoot: 'windows' });
  assert.deepEqual(miljo, {
    Path: 'program', SystemRoot: 'windows', NODE_EXTRA_CA_CERTS: 'ca.crt', DEALERWORKER_DATABAS_URL: 'databasens adress',
    DEALERWORKER_MAPP: join('tillfallig', 'arbete'), DEALERWORKER_FILMAPP: 'fillagret',
  });
});

test('dealerworkern får veta var rörelsepaketet ligger bara när startprogrammet säger det', () => {
  const val = { databas: 'databasens adress', mapp: 'tillfallig', filmapp: 'fillagret', cafil: 'ca.crt' };
  const utan = dealerworkermiljo({ ...val, paket: undefined }, ARVT);
  assert.ok(!('DEALERWORKER_RORELSEPAKET' in utan));
  assert.deepEqual(dealerworkermiljo({ ...val, paket: 'paketet' }, ARVT), { ...utan, DEALERWORKER_RORELSEPAKET: 'paketet' });
});

test('en databas som inte ligger på den egna datorn nekas innan något startas', async () => {
  // Hopsatt av delar, så att den aldrig ser ut som en riktig adress.
  const adress = `${['postgresql', '//'].join(':')}${[['dealerworker', 'prov'].join(':'), 'db.example.test'].join('@')}/prov?sslmode=verify-full`;
  await assert.rejects(startaDealerworker({ databas: adress, ca: 'ett certifikat', filmapp: undefined }), /egna datorn/);
});
