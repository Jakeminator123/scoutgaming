// Uppgiften och målet för jobbet som gör en tagnings led till klipp.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Kapjobb, kapmal, lasKapjobb } from '../kapjobb.ts';

const [DEALER, TAGNING] = ['00000000-0000-4000-8000-00000000b711', '00000000-0000-4000-8000-00000000b701'];
const JOBB: Kapjobb = { dealer: DEALER, tagning: TAGNING, version: 3 };

test('precis de tre fälten läses, och allt annat blir null', () => {
  assert.deepEqual(lasKapjobb(JOBB), JOBB);
  for (const version of [1, 2_147_483_647]) assert.equal(lasKapjobb({ ...JOBB, version })?.version, version);
  const fel: Record<string, unknown> = {
    inget: null, text: TAGNING, lista: [JOBB], 'dealern saknas': { tagning: TAGNING, version: 3 }, 'tagningen saknas': { dealer: DEALER, version: 3 },
    'versionen saknas': { dealer: DEALER, tagning: TAGNING }, 'ett fält för mycket': { ...JOBB, generation: 'prov-1' },
    'ett tomt fält för mycket': { ...JOBB, namn: undefined }, 'fel dealer': { ...JOBB, dealer: 'dealer-1' }, 'fel tagning': { ...JOBB, tagning: `${TAGNING}\n` },
    versaler: { ...JOBB, tagning: 'ABCDEF00-0000-4000-8000-00000000b701' }, noll: { ...JOBB, version: 0 }, minus: { ...JOBB, version: -1 },
    decimal: { ...JOBB, version: 1.5 }, 'versionen som text': { ...JOBB, version: '3' }, 'inget tal': { ...JOBB, version: Number.NaN },
    'för stort': { ...JOBB, version: 2_147_483_648 },
  };
  for (const [vad, payload] of Object.entries(fel)) assert.equal(lasKapjobb(payload), null, vad);
});

test('målet bär dealern först och tagningen, men inte snittversionen', () => {
  assert.equal(kapmal(JOBB), `dealer/${DEALER}/tagning/${TAGNING}`);
  assert.equal(kapmal({ ...JOBB, version: 4 } as Kapjobb), kapmal(JOBB), 'en tagning har ett jobb i taget');
});
