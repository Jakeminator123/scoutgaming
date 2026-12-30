import assert from 'node:assert/strict';
import { test } from 'node:test';
import { webbmiljo } from './webben.ts';

/** Det som datorn kan ha satt och som webben aldrig får ärva. */
const ARVT = Object.fromEntries([
  'WEBB_DATABAS_URL', 'SCOUT_MIGRATOR_ADRESS', 'PUBLIK_ADRESS', 'VERCEL', 'VERCEL_PROJECT_PRODUCTION_URL', 'SPELSERVER_ADRESS',
  'INGRESS_HEMLIGHET', 'NODE_OPTIONS', 'NODE_ENV', 'NODE_TLS_REJECT_UNAUTHORIZED', 'NODE_EXTRA_CA_CERTS', 'PORT',
].map((namn) => [namn, '1']));
const VAL = { adress: 'http://localhost:4440', databas: 'databasens adress', cafil: 'ca.crt' };
const EGET = { NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1' };
const TOMMA = { SPELSERVER_ADRESS: '', INGRESS_HEMLIGHET: '', VERCEL: '' };

test('webben ärver bara det som behövs för att starta en process', () => {
  const miljo = webbmiljo(VAL, { ...ARVT, Path: 'program', SystemRoot: 'windows' });
  assert.deepEqual(miljo, {
    Path: 'program', SystemRoot: 'windows', ...EGET, ...TOMMA,
    PUBLIK_ADRESS: VAL.adress, WEBB_DATABAS_URL: VAL.databas, NODE_EXTRA_CA_CERTS: VAL.cafil,
  });
});

test('bygget och starten har de tre inställningarna som tom text, så att en lokal miljöfil inte fyller i dem', () => {
  assert.deepEqual(webbmiljo(undefined, ARVT), { ...EGET, ...TOMMA });
  for (const [namn, varde] of Object.entries(TOMMA)) assert.equal(webbmiljo(VAL, {})[namn], varde, namn);
});
