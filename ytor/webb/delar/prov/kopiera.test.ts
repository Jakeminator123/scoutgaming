import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lobbyrad } from '../../texter/spelbolag/start.ts';
import { kopieraTexten } from '../kopiera.ts';

const ADRESS = 'https://webb.example.test/provbolaget';
const SJALV = { besked: lobbyrad.gickInte, falt: ADRESS };

test('saknas urklippet i webbläsaren kommer adressen i ett fält, med ett besked', async () => {
  assert.deepEqual(await kopieraTexten(ADRESS, {}), SJALV);
});

test('nekar urklippet kommer adressen i ett fält, med ett besked', async () => {
  assert.deepEqual(await kopieraTexten(ADRESS, { clipboard: { writeText: () => Promise.reject(new Error('nej')) } }), SJALV);
});

test('lyckas kopieringen ligger adressen i urklippet, och inget fält visas', async () => {
  const urklippet: string[] = [];
  const clipboard = { writeText: async (text: string) => void urklippet.push(text) };
  assert.deepEqual(await kopieraTexten(ADRESS, { clipboard }), { besked: lobbyrad.kopierad, falt: null });
  assert.deepEqual(urklippet, [ADRESS]);
});
