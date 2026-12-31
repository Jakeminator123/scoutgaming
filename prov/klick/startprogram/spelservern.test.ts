import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { ledigPort } from './klar.ts';
import { medEgenPlats, taPortenUnderStarten } from './portkrock.ts';
import { spelservermiljo, startaSpelservern } from './spelservern.ts';

const HEMLIG = ['bara', 'ett', 'prov'].join('-');
/** Hopsatt av delar, så att den aldrig ser ut som en riktig adress. */
const adress = (roll: string, vard = '127.0.0.1'): string =>
  `${['postgresql', '//'].join(':')}${[[roll, HEMLIG].join(':'), vard].join('@')}:5432/prov?sslmode=verify-full`;
const KOPPLING = { publik: 'http://localhost:4440', spelserver: 'http://127.0.0.1:4455', hemlighet: 'x'.repeat(32) };

/** Det som datorn kan ha satt och som spelservern aldrig får ärva. */
const ARVT = Object.fromEntries([
  'NODE_ENV', 'NODE_OPTIONS', 'NODE_TLS_REJECT_UNAUTHORIZED', 'NODE_EXTRA_CA_CERTS', 'PORT', 'INGRESS_LAGE', 'PUBLIK_ADRESS',
  'SPELSERVER_ADRESS', 'INGRESS_HEMLIGHET', 'SPELSERVER_DATABAS_URL', 'SPELSERVER_DATABAS_VARD', 'SPELSERVER_COMMIT',
  'WEBB_DATABAS_URL', 'SCOUT_MIGRATOR_ADRESS', 'VERCEL', 'RENDER', 'RENDER_GIT_COMMIT',
].map((namn) => [namn, 'datorns']));

test('spelservern får exakt sina variabler, aldrig NODE_ENV eller något ärvt, och porten är den i adressen', () => {
  const miljo = spelservermiljo({ koppling: KOPPLING, databas: 'databasens adress', cafil: 'ca.crt' }, { ...ARVT, Path: 'program', SystemRoot: 'windows' });
  assert.deepEqual(miljo, {
    Path: 'program', SystemRoot: 'windows', PORT: '4455', SPELSERVER_DATABAS_URL: 'databasens adress', NODE_EXTRA_CA_CERTS: 'ca.crt',
    INGRESS_LAGE: 'lokalt', PUBLIK_ADRESS: KOPPLING.publik, SPELSERVER_ADRESS: KOPPLING.spelserver, INGRESS_HEMLIGHET: KOPPLING.hemlighet,
  });
});

test('en databas som inte ligger på den egna datorn nekas innan något startas', async () => {
  await assert.rejects(startaSpelservern({
    publik: KOPPLING.publik, hemlighet: KOPPLING.hemlighet, databas: adress('spelserver', 'db.example.test'), ca: 'ett certifikat',
  }), /egna datorn/);
});

/** Spelservern nekar webbens roll innan den ansluter, så ingen databas behövs. */
const NEKAS = { publik: KOPPLING.publik, hemlighet: KOPPLING.hemlighet, databas: adress('webb'), ca: 'ett certifikat' };
const INTE_KLAR = { message: 'Spelservern avslutades innan den var klar.' };

test('startar spelservern inte kommer felet direkt, utan adress och hemlighet, och mappen är borta', () => medEgenPlats(async (plats) => {
  const borjan = performance.now();
  await assert.rejects(startaSpelservern({ ...NEKAS, portar: [await ledigPort([4475, 4476, 4477, 4478, 4479])] }), INTE_KLAR);
  // Under väntan på hälsan, som är 60 s.
  assert.ok(performance.now() - borjan < 45_000, 'felet väntade ut tiden');
  assert.deepEqual(await readdir(plats), []);
}));

test('en annan spelserver på samma port räknas aldrig som den egna, fast dess hälsa är klar', () => medEgenPlats(async (plats) => {
  const port = await ledigPort([4475, 4476, 4477, 4478, 4479]);
  const utfall = startaSpelservern({ ...NEKAS, portar: [port] }).then(async ({ stang }) => {
    await stang();
    return 'klar';
  }, (fel: Error) => fel.message);
  const annan = await taPortenUnderStarten(plats, port);
  try {
    // Den egna är död. Porten var listans enda, så felet säger att den är upptagen.
    assert.match(await utfall, new RegExp(`^Porten ${port} är upptagen`));
  } finally {
    await annan.stang();
  }
}));
