// Hälsan svarar också när inget är inställt, och säger aldrig utåt vad som saknas.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { databasadress, tomMiljo } from './miljohjalp.ts';

tomMiljo();
const { GET } = await import('../app/api/halsa/route.ts');
const fraga = (sok = '', vard = 'localhost:3000') => GET(new Request(`http://${vard}/api/halsa${sok}`), { params: Promise.resolve({}) });

test('utan inställningar svarar hälsan 200, och namnen står bara i loggen', async (t) => {
  const logg = t.mock.method(console, 'error', () => {});
  const svar = await fraga();
  assert.equal(svar.status, 200);
  assert.deepEqual(await svar.json(), { tjanst: 'webb', version: '0.0.0', commit: null, klar: false });
  await fraga();
  assert.deepEqual(logg.mock.calls.map(({ arguments: rader }) => rader), [['Webben är inte klar. Saknas eller är fel: PUBLIK_ADRESS, WEBB_DATABAS_URL']]);
  assert.equal((await fraga('?visa=allt')).status, 400);
});

test('på en annan adress än webbens egen blir svaret 403, utan att säga vad som saknas', async () => {
  const svar = await fraga('', '127.0.0.1:3000');
  assert.equal(svar.status, 403);
  assert.deepEqual(Object.keys(await svar.json()), ['kod', 'begaran']);
});

test('med allt på plats är den klar och säger vilken commit den är', async () => {
  Object.assign(process.env, { PUBLIK_ADRESS: 'https://prov.exempel.invalid', WEBB_DATABAS_URL: databasadress('webb'), VERCEL_GIT_COMMIT_SHA: 'abc123' });
  try {
    assert.deepEqual(await (await fraga()).json(), { tjanst: 'webb', version: '0.0.0', commit: 'abc123', klar: true });
  } finally {
    tomMiljo();
  }
});
