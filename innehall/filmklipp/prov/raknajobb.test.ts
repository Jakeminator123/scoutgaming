// Uppgiften och målet för jobbet som räknar fram fler kort ur ett klipp.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import { iKortordning, type Spelarkort, spelarkort } from '../framrakning.ts';
import { lasRaknajobb, type Raknajobb, raknamal } from '../raknajobb.ts';

const [DEALER, KLIPP] = ['00000000-0000-4000-8000-00000000b711', '00000000-0000-4000-8000-00000000b721'];
const lista = ([[4, 1, 1], [4, 1, 2], [4, 1, 3], [5, 2, 1]] as const).map(([plats, hand, kort]) => ({ mal: { plats, hand, kort } }));
const LISTAN = [...lista, lista[1]!, { mal: { kort: 1 } }, { mal: { plats: 4, riktning: 'ut' as const } }];
const [ETT, TVA, TRE] = lista.map(({ mal }) => mal as Spelarkort) as [Spelarkort, Spelarkort, Spelarkort];
const JOBB: Raknajobb = { dealer: DEALER, klipp: KLIPP, mal: [TVA, TRE] };

test('precis de tre fälten läses, och allt annat blir null', () => {
  assert.deepEqual(lasRaknajobb(JOBB, LISTAN), JOBB);
  const fel: Record<string, unknown> = {
    inget: null, text: KLIPP, lista: [JOBB], 'dealern saknas': { klipp: KLIPP, mal: [TVA] }, 'klippet saknas': { dealer: DEALER, mal: [TVA] },
    'målen saknas': { dealer: DEALER, klipp: KLIPP }, 'ett fält för mycket': { ...JOBB, generation: 'prov-1' }, 'ett tomt fält för mycket': { ...JOBB, namn: undefined },
    'fel dealer': { ...JOBB, dealer: 'dealer-1' }, 'fel klipp': { ...JOBB, klipp: `${KLIPP}\n` }, versaler: { ...JOBB, klipp: 'ABCDEF00-0000-4000-8000-00000000b721' },
    'inga mål': { ...JOBB, mal: [] }, 'målen är inte en lista': { ...JOBB, mal: TVA }, 'samma mål två gånger': { ...JOBB, mal: [TVA, TRE, { ...TVA }] },
    'ett fält för mycket i målet': { ...JOBB, mal: [{ ...TVA, namn: 'x' }] }, 'ett mål utan hand': { ...JOBB, mal: [{ plats: 4, kort: 2 }] },
    'dealerns kort': { ...JOBB, mal: [{ kort: 1 }] }, 'ett tomt mål': { ...JOBB, mal: [{}] }, 'målet är null': { ...JOBB, mal: [null] },
    'målet är ett namn': { ...JOBB, mal: ['P4H1C2'] }, 'ett kort som listan inte har': { ...JOBB, mal: [TVA, { ...TVA, kort: 9 }] }, 'kortet som text': { ...JOBB, mal: [{ ...TVA, kort: '2' }] },
  };
  for (const [vad, payload] of Object.entries(fel)) assert.equal(lasRaknajobb(payload, LISTAN), null, vad);
  assert.equal(lasRaknajobb(JOBB, []), null, 'en tom lista');
});

test('samma val ger samma uppgift i vilken ordning korten än valdes, och hela listan ryms', () => {
  assert.deepEqual(lasRaknajobb({ ...JOBB, mal: [TRE, ETT, TVA] }, LISTAN)?.mal, [ETT, TVA, TRE]);
  const alla = [...new Map(STANDARD_1.map(spelarkort).filter((en) => en !== null).map((en) => [JSON.stringify(en), en])).values()];
  assert.ok(alla.length > 1);
  assert.deepEqual(lasRaknajobb({ ...JOBB, mal: alla.toReversed() }, STANDARD_1)?.mal, alla.toSorted(iKortordning));
  assert.equal(lasRaknajobb({ ...JOBB, mal: [...alla, alla[0]] }, STANDARD_1), null, 'ett mer än listan har');
});

test('målet bär dealern först och klippet, men inte korten', () => {
  assert.equal(raknamal(JOBB), `dealer/${DEALER}/klipp/${KLIPP}`);
  assert.equal(raknamal({ ...JOBB, mal: [ETT] } as Raknajobb), raknamal(JOBB), 'ett klipp har ett jobb i taget');
});
