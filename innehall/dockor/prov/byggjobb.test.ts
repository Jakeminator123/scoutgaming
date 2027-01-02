// Uppgiften och målet för jobbet som bygger dockan, och var ett försök börjar.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BYGGSTEG, type Byggfil, type Byggfilslag, type Byggsteg } from '../byggformat.ts';
import { type Byggjobb, byggmal, BYGGSVAR, lasByggjobb, valjByggstart } from '../byggjobb.ts';

const nyttId = (nr: number): string => `00000000-0000-4000-8000-${String(nr).padStart(12, '0')}`;
const [DEALER, BYGGE] = [nyttId(701), nyttId(801)];
const UPPGIFT: Byggjobb = { bygge: BYGGE, steg: 'mun' };
const [JOBB, FORRA, ANNAT] = [nyttId(901), nyttId(902), nyttId(903)];

test('en hel uppgift läses som den är, allt annat blir null, och målet är dealerns bygge', () => {
  for (const steg of BYGGSTEG) assert.deepEqual(lasByggjobb({ bygge: BYGGE, steg }), { bygge: BYGGE, steg });
  const fel: Record<string, unknown> = {
    inget: null, lista: [UPPGIFT], 'bygget saknas': { steg: 'mun' }, 'steget saknas': { bygge: BYGGE }, 'ett fält för mycket': { ...UPPGIFT, namn: 'Provperson A' },
    'dealern i uppgiften': { ...UPPGIFT, dealer: DEALER }, 'fel bygge': { ...UPPGIFT, bygge: 'bygge-1' }, 'bygget i versaler': { ...UPPGIFT, bygge: BYGGE.replace('0000-4', 'AAAA-4') },
    'bygget med radbrytning': { ...UPPGIFT, bygge: `${BYGGE}\n` }, 'ytan är inget steg': { ...UPPGIFT, steg: 'yta' }, 'okänt steg': { ...UPPGIFT, steg: 'toString' },
    'steget som tal': { ...UPPGIFT, steg: 1 }, 'steget som lista': { ...UPPGIFT, steg: ['mun'] },
  };
  for (const [vad, payload] of Object.entries(fel)) assert.equal(lasByggjobb(payload), null, vad);
  assert.equal(byggmal({ dealer: DEALER, bygge: BYGGE }), `dealer/${DEALER}/bygge/${BYGGE}`);
});

test('varje svar är en kod, och inget av dem går att ta för ett steg som är klart', () => {
  for (const svar of BYGGSVAR) assert.match(svar, /^[a-z]+(?:-[a-z]+)*$/);
  assert.deepEqual(BYGGSVAR.filter((svar) => (BYGGSTEG as readonly string[]).includes(svar)), []);
});

let nummer = 0;
/** Filer som `lasBygge` ger dem, den nyaste först. `kropp:forra` är en kropp som det förra jobbet sparade. */
function filer(...rader: readonly string[]): readonly Byggfil[] {
  const vems: Record<string, string | null> = { jag: JOBB, forra: FORRA, annat: ANNAT };
  return rader.map((rad): Byggfil => {
    const [slag, vem] = rad.split(':') as [Byggfilslag, string | undefined];
    nummer += 1;
    return { id: nyttId(nummer), slag, vy: null, filId: nyttId(1_000 + nummer), jobbId: vem ? vems[vem]! : null, skapad: new Date(Date.UTC(2027, 0, 1, 0, nummer)), vald: slag === 'yta' };
  }).toReversed();
}
/** Steget som är klart när jobbet börjar, eller `ytan`. */
const efter = (steg: Byggsteg, ...rader: readonly string[]): string => valjByggstart(filer(...rader), { id: JOBB, steg })?.slag ?? 'ytan';

test('ett nytt jobb börjar på uppgiftens steg, och kropp är alltid från ytan', () => {
  const allt = ['yta', 'kropp:forra', 'mun:forra', 'tal:forra', 'slut:forra'];
  assert.deepEqual(BYGGSTEG.map((steg) => efter(steg, ...allt)), ['ytan', 'kropp', 'mun', 'tal']);
  // Samma fil, inte bara samma slag.
  const bygget = filer(...allt);
  assert.equal(valjByggstart(bygget, { id: JOBB, steg: 'tal' }), bygget.find(({ slag }) => slag === 'mun'));
  assert.deepEqual(BYGGSTEG.map((steg) => efter(steg, 'yta')), ['ytan', 'ytan', 'ytan', 'ytan'], 'inget är gjort än');
  assert.equal(efter('slut', 'yta', 'kropp:forra'), 'kropp', 'det som saknas görs');
});

test('är ett steg tvetydigt går jobbet tillbaka till det sista som inte är det', () => {
  assert.equal(efter('slut', 'yta', 'kropp:forra', 'mun:forra', 'tal:forra', 'tal:annat'), 'mun');
  assert.equal(efter('slut', 'yta', 'kropp:forra', 'mun:forra', 'mun:annat', 'tal:forra', 'tal:annat'), 'kropp');
  // Den ensamma munnen kan vara gjord av den förra kroppen.
  assert.equal(efter('tal', 'yta', 'kropp:forra', 'kropp:annat', 'mun:forra'), 'ytan');
  assert.equal(efter('tal', 'yta', 'mun:forra'), 'ytan', 'kroppen saknas');
  assert.equal(efter('mun', 'yta', 'yta', 'kropp:forra'), 'ytan', 'kroppen kan vara gjord av den andra ytan');
  assert.equal(efter('mun', 'kropp:forra'), 'ytan', 'ytan är borta');
});

test('ett omförsök fortsätter efter det som jobbet själv har sparat, vad uppgiften och de andra jobben än säger', () => {
  assert.equal(efter('kropp', 'yta', 'kropp:jag', 'mun:jag'), 'mun');
  assert.equal(efter('kropp', 'yta', 'yta', 'kropp:forra', 'mun:forra', 'tal:forra', 'slut:forra', 'kropp:jag'), 'kropp');
  assert.equal(efter('kropp', 'yta', 'kropp:jag', 'mun:jag', 'tal:jag', 'slut:jag'), 'slut', 'bara slutet är kvar');
  const bygget = filer('yta', 'kropp:forra', 'mun:forra', 'kropp:jag', 'mun:jag', 'mun:annat');
  assert.equal(valjByggstart(bygget, { id: JOBB, steg: 'kropp' })?.jobbId, JOBB);
});
