import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BORDSFIL, RUMSBILDER } from './filerna.ts';
import { studiomiljo } from './studion.ts';
import { webbmiljo } from './webben.ts';

/** Det som datorn kan ha satt och som varken webben eller studion får ärva. */
const ARVT = Object.fromEntries([
  'WEBB_DATABAS_URL', 'STUDIO_DATABAS_URL', 'STUDIO_ADRESS', 'SCOUT_MIGRATOR_ADRESS', 'PUBLIK_ADRESS', 'VERCEL',
  'VERCEL_PROJECT_PRODUCTION_URL', 'SPELSERVER_ADRESS', 'INGRESS_HEMLIGHET', 'INGRESS_LAGE', 'NODE_OPTIONS', 'NODE_ENV',
  'NODE_TLS_REJECT_UNAUTHORIZED', 'NODE_EXTRA_CA_CERTS', 'PORT', 'BORDSFIL', 'RUMSBILDER',
].map((namn) => [namn, '1']));
const DATORNS = { Path: 'program', SystemRoot: 'windows' };
const VAL = { adress: 'http://localhost:4440', databas: 'databasens adress', cafil: 'ca.crt' };
const EGET = { NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1' };
const TOMMA = { INGRESS_LAGE: '', SPELSERVER_ADRESS: '', INGRESS_HEMLIGHET: '', STUDIO_ADRESS: '', VERCEL: '' };

test('webben ärver bara det som behövs för att starta en process', () => {
  const vantad = { ...DATORNS, ...EGET, ...TOMMA, PUBLIK_ADRESS: VAL.adress, WEBB_DATABAS_URL: VAL.databas, NODE_EXTRA_CA_CERTS: VAL.cafil };
  assert.deepEqual(webbmiljo(VAL, { ...ARVT, ...DATORNS }), vantad);
  assert.deepEqual(webbmiljo({ ...VAL, studio: 'http://localhost:4450' }, { ...ARVT, ...DATORNS }), { ...vantad, STUDIO_ADRESS: 'http://localhost:4450' });
});

test('med spelservern får webben de fyra värdena som den och kanalen har', () => {
  const koppling = { publik: VAL.adress, spelserver: 'http://127.0.0.1:4455', hemlighet: 'x'.repeat(32) };
  const { INGRESS_LAGE, PUBLIK_ADRESS, SPELSERVER_ADRESS, INGRESS_HEMLIGHET } = webbmiljo({ ...VAL, koppling }, ARVT);
  assert.deepEqual([INGRESS_LAGE, PUBLIK_ADRESS, SPELSERVER_ADRESS, INGRESS_HEMLIGHET], ['lokalt', VAL.adress, koppling.spelserver, koppling.hemlighet]);
});

test('bygget och starten har de fem inställningarna som tom text, så att en lokal miljöfil inte fyller i dem', () => {
  assert.deepEqual(webbmiljo(undefined, ARVT), { ...EGET, ...TOMMA });
  for (const [namn, varde] of Object.entries(TOMMA)) assert.equal(webbmiljo(VAL, {})[namn], varde, namn);
});

test('studion får sin egen databasadress, den publika adressen och var filerna ligger, och inget annat', () => {
  assert.deepEqual(studiomiljo(VAL, { ...ARVT, ...DATORNS }), {
    ...DATORNS, ...EGET, PUBLIK_ADRESS: VAL.adress, STUDIO_DATABAS_URL: VAL.databas, NODE_EXTRA_CA_CERTS: VAL.cafil,
    BORDSFIL, RUMSBILDER,
  });
  assert.deepEqual([BORDSFIL, RUMSBILDER], ['/lokala-filer/bord.glb', '/lokala-filer/rum/']);
  assert.deepEqual(studiomiljo(undefined, ARVT), EGET);
});

test('webben når aldrig studions databasadress, och studion varken webbens eller ingressens hemlighet', () => {
  for (const val of [undefined, VAL]) {
    assert.ok(!('STUDIO_DATABAS_URL' in webbmiljo(val, ARVT)));
    for (const namn of ['WEBB_DATABAS_URL', 'INGRESS_LAGE', 'INGRESS_HEMLIGHET', 'SPELSERVER_ADRESS']) assert.ok(!(namn in studiomiljo(val, ARVT)), namn);
  }
});
