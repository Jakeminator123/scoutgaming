import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BORDSFIL, DOCKFILER, PUBLIKT, RUMSBILDER } from './filerna.ts';
import { LAGERVAG } from './fillagret.ts';
import { studiomiljo } from './studion.ts';
import { webbmiljo } from './webben.ts';

/** Det som datorn kan ha satt och som varken webben eller studion får ärva. */
const ARVT = Object.fromEntries([
  'WEBB_DATABAS_URL', 'STUDIO_DATABAS_URL', 'STUDIO_ADRESS', 'SCOUT_MIGRATOR_ADRESS', 'PUBLIK_ADRESS', 'VERCEL',
  'VERCEL_PROJECT_PRODUCTION_URL', 'SPELSERVER_ADRESS', 'INGRESS_HEMLIGHET', 'INGRESS_LAGE', 'NODE_OPTIONS', 'NODE_ENV',
  'NODE_TLS_REJECT_UNAUTHORIZED', 'NODE_EXTRA_CA_CERTS', 'PORT', 'BORDSFIL', 'RUMSBILDER', 'DOCKFILER', 'FILLAGER', 'FILLAGER_NYCKEL', 'PERSONFILER_OPPNA', 'FILMFILER',
  'DOCKSPAR',
  'FILVARD', 'FILVAG', 'MEJL_NYCKEL', 'RESEND_API_KEY', 'MEJL_AVSANDARE',
].map((namn) => [namn, '1']));
const DATORNS = { Path: 'program', SystemRoot: 'windows', TEMP: 'datorns' };
const VAL = { adress: 'http://localhost:4440', databas: 'databasens adress', cafil: 'ca.crt' };
const STUDIONS = { ...VAL, cafil: 'egen mapp/ca.crt', nyckel: 'n'.repeat(43), spar: ['ett.A1-A1', 'ge-kort.p1.h1.k1.A2.3-A2.3'] };
const EGET = { NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1' };
const TOMMA = {
  INGRESS_LAGE: '', SPELSERVER_ADRESS: '', INGRESS_HEMLIGHET: '', STUDIO_ADRESS: '', FILVARD: '', FILVAG: '', VERCEL: '',
  MEJL_NYCKEL: '', RESEND_API_KEY: '', MEJL_AVSANDARE: '',
};

test('webben ärver bara det som behövs för att starta en process', () => {
  const vantad = {
    ...DATORNS, ...EGET, ...TOMMA, PUBLIK_ADRESS: VAL.adress, WEBB_DATABAS_URL: VAL.databas, NODE_EXTRA_CA_CERTS: VAL.cafil, FILVAG: PUBLIKT,
  };
  assert.deepEqual(webbmiljo(VAL, { ...ARVT, ...DATORNS }), vantad);
  assert.deepEqual(webbmiljo({ ...VAL, studio: 'http://localhost:4450' }, { ...ARVT, ...DATORNS }), { ...vantad, STUDIO_ADRESS: 'http://localhost:4450' });
});

test('med spelservern får webben de fyra värdena som den och kanalen har', () => {
  const koppling = { publik: VAL.adress, spelserver: 'http://127.0.0.1:4455', hemlighet: 'x'.repeat(32) };
  const { INGRESS_LAGE, PUBLIK_ADRESS, SPELSERVER_ADRESS, INGRESS_HEMLIGHET } = webbmiljo({ ...VAL, koppling }, ARVT);
  assert.deepEqual([INGRESS_LAGE, PUBLIK_ADRESS, SPELSERVER_ADRESS, INGRESS_HEMLIGHET], ['lokalt', VAL.adress, koppling.spelserver, koppling.hemlighet]);
});

test('bygget och starten har de tio inställningarna som tom text, så att en lokal miljöfil varken fyller i dem eller skickar mejl', () => {
  assert.deepEqual(webbmiljo(undefined, ARVT), { ...EGET, ...TOMMA });
  // Starten vet själv var filerna ligger.
  for (const [namn, varde] of Object.entries({ ...TOMMA, FILVAG: PUBLIKT })) assert.equal(webbmiljo(VAL, {})[namn], varde, namn);
  assert.equal(PUBLIKT, '/lokala-filer/publikt');
});

test('studion får sin egen databasadress, den publika adressen, var filerna ligger och nyckeln till fillagret, och inget annat', () => {
  // Kopiorna av filerna som studion visar ska försvinna med processens egen mapp.
  const egen = { TEMP: 'egen mapp', TMP: 'egen mapp', TMPDIR: 'egen mapp' };
  assert.deepEqual(studiomiljo(STUDIONS, { ...ARVT, ...DATORNS }), {
    ...DATORNS, ...EGET, ...egen, PUBLIK_ADRESS: VAL.adress, STUDIO_DATABAS_URL: VAL.databas, NODE_EXTRA_CA_CERTS: STUDIONS.cafil,
    BORDSFIL, RUMSBILDER, DOCKFILER, FILLAGER: `${VAL.adress}${LAGERVAG}`, FILLAGER_NYCKEL: STUDIONS.nyckel, PERSONFILER_OPPNA: '', FILMFILER: PUBLIKT,
    DOCKSPAR: 'ett.A1-A1 ge-kort.p1.h1.k1.A2.3-A2.3',
  });
  assert.deepEqual([BORDSFIL, RUMSBILDER, DOCKFILER, LAGERVAG], ['/lokala-filer/bord.glb', '/lokala-filer/rum/', '/lokala-filer/docka/', '/lokala-filer/lager']);
  assert.deepEqual(studiomiljo(undefined, { ...ARVT, PERSONFILER_OPPNA: 'ja' }), EGET);
});

test('grinden för filer med en person öppnas bara av exakt ja, satt av den som startar', () => {
  assert.equal(studiomiljo(STUDIONS, { PERSONFILER_OPPNA: 'ja' }).PERSONFILER_OPPNA, 'ja');
  // Tom text, inte borta: annars hade ja i en lokal miljöfil öppnat den.
  for (const varde of [undefined, '', '1', 'true', 'Ja', 'JA', ' ja', 'ja ', 'nej']) assert.equal(studiomiljo(STUDIONS, { PERSONFILER_OPPNA: varde }).PERSONFILER_OPPNA, '', String(varde));
});

test('webben når aldrig studions databasadress eller fillager, och studion varken webbens eller ingressens hemlighet', () => {
  for (const val of [undefined, STUDIONS]) {
    for (const namn of ['STUDIO_DATABAS_URL', 'FILLAGER', 'FILLAGER_NYCKEL', 'PERSONFILER_OPPNA']) assert.ok(!(namn in webbmiljo(val, ARVT)), namn);
    for (const namn of ['WEBB_DATABAS_URL', 'INGRESS_LAGE', 'INGRESS_HEMLIGHET', 'SPELSERVER_ADRESS']) assert.ok(!(namn in studiomiljo(val, ARVT)), namn);
  }
});
