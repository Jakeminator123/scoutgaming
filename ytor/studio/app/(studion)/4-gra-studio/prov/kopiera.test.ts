import assert from 'node:assert/strict';
import { test } from 'node:test';
import { graStudio as ord } from '../../../../texter/gra-studio.ts';
import { kopieraLanken } from '../kopiera.ts';

const LANK = 'https://studio.example.test/studio/4-gra-studio?bord=vinrod';
const SJALV = { lank: LANK, besked: ord.gickInte, falt: LANK };

test('saknas urklippet i webbläsaren kommer länken i ett fält, med ett besked', async () => {
  assert.deepEqual(await kopieraLanken(LANK, {}), SJALV);
});

test('nekar urklippet kommer länken i ett fält, med ett besked', async () => {
  assert.deepEqual(await kopieraLanken(LANK, { clipboard: { writeText: () => Promise.reject(new Error('nej')) } }), SJALV);
});

test('lyckas kopieringen ligger länken i urklippet, och inget fält visas', async () => {
  const urklippet: string[] = [];
  const clipboard = { writeText: async (text: string) => void urklippet.push(text) };
  assert.deepEqual(await kopieraLanken(LANK, { clipboard }), { lank: LANK, besked: ord.kopierad, falt: null });
  assert.deepEqual(urklippet, [LANK]);
});
