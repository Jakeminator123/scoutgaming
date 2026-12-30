// Lobbyns form: exakta fält, taken, och ren kod som webbläsaren kan läsa.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { type LobbySpel, provaBolagslista, provaBolagslobby } from '../lobbyform.ts';

const FEL = { name: 'Error', message: 'Lobbyn har fel form' };
const id = (nr: number): string => `00000000-0000-4000-8000-${String(nr).padStart(12, '0')}`;
const spel = (nr = 1, andrat: object = {}): LobbySpel => ({
  id: id(nr), namn: 'Kvällsbordet', spel: 'blackjack', adress: 'kvallsbordet', sprak: 'sv', valuta: 'SEK', minMinor: 100,
  maxMinor: 50_000, stillbild: 'scener/bild-1.webp', ...andrat,
});
const lobby = (...rader: unknown[]) => ({ bolag: { slug: 'bolag-a', namn: 'Bolag A' }, spel: rader });

test('en riktig lobby går igenom, också utan spel', () => {
  const varde = lobby(spel(1), spel(2, { sprak: 'en', valuta: 'EUR', minMinor: 100, maxMinor: 100, stillbild: null }));
  assert.deepEqual(provaBolagslobby(varde), varde);
  assert.deepEqual(provaBolagslobby(lobby()), lobby());
  // Samma form efter en resa som JSON.
  assert.deepEqual(provaBolagslobby(JSON.parse(JSON.stringify(varde))), varde);
});

test('ett okänt fält på ett spel stoppar inget men följer aldrig med ut', () => {
  const nyare = spel(1, { utkast: true, 'privat adress': 'https://hemligt.example', operatorId: id(9) });
  assert.deepEqual(provaBolagslobby(lobby(nyare)), lobby(spel(1)));
  // Också ett fält som JSON kan bära men som en vanlig tilldelning inte hade gett.
  const [ett] = provaBolagslobby(lobby(JSON.parse(`{"__proto__":{"hemligt":1},${JSON.stringify(spel(1)).slice(1)}`))).spel;
  assert.deepEqual(Reflect.ownKeys(ett!), Object.keys(spel(1)));
  assert.equal((ett as unknown as { hemligt?: number }).hemligt, undefined);
});

test('ett okänt eller saknat fält utanför spelen nekas', () => {
  const { bolag, spel: rader } = lobby(spel(1));
  const nekade: Readonly<Record<string, unknown>> = {
    'okänt fält överst': { bolag, spel: rader, revision: 3 },
    'okänt fält i bolaget': { bolag: { ...bolag, id: id(9) }, spel: rader },
    'okänd symbol överst': { bolag, spel: rader, [Symbol('dold')]: 1 },
    'utan spel': { bolag }, 'utan bolag': { spel: rader }, 'bolaget utan namn': { bolag: { slug: 'bolag-a' }, spel: rader },
    'spelen är ingen lista': { bolag, spel: { 0: rader[0], length: 1 } }, 'hål i listan': { bolag, spel: Array(2) },
    'ett spel som är null': lobby(null), 'ett spel som är en lista': lobby([spel(1)]),
    'null': null, 'text': '{}', 'lista': [bolag, rader], 'inget': undefined,
  };
  for (const [vad, varde] of Object.entries(nekade)) assert.throws(() => provaBolagslobby(varde), FEL, vad);
});

test('varje känt fält på ett spel krävs och prövas', () => {
  for (const falt of Object.keys(spel())) {
    const { [falt as keyof LobbySpel]: _borta, ...resten } = spel();
    assert.throws(() => provaBolagslobby(lobby(resten)), FEL, `utan ${falt}`);
  }
  const nekade: Readonly<Record<keyof LobbySpel, readonly unknown[]>> = {
    id: ['', 'x', id(1).toUpperCase().replace('4000', 'ABCD'), `${id(1)}\n`, 7],
    namn: ['', '   ', 'x'.repeat(101), 'Bord\u0007', 'Bord\n1', 7, null],
    spel: ['roulette', 'Blackjack', '', null],
    adress: ['', 'x', 'Kvall', '/bolag-a/blackjack/kvall', '../kvall', 'original', null],
    sprak: ['de', 'SV', null],
    valuta: ['sek', 'SEKK', '', null],
    minMinor: [0, -100, 0.5, '100', 2 ** 53, null, 50_001],
    maxMinor: [0, 99, 100.5, '50000', 2 ** 53, Number.NaN, null],
    stillbild: [
      '', '/scener/bild.webp', '//vard.example/bild.webp', 'https://vard.example/bild.webp', '../bild.webp', 'scener/../bild.webp',
      'scener/..', 'scener//bild.webp', 'scener/%2e%2e/bild.webp', 'scener\\bild.webp', 'scener/bild.webp?x=1', 'scener/bild.webp\n',
      undefined, 7,
    ],
  };
  for (const [falt, varden] of Object.entries(nekade)) {
    for (const varde of varden) {
      assert.throws(() => provaBolagslobby(lobby(spel(1, { [falt]: varde }))), FEL, `${falt}: ${JSON.stringify(varde)}`);
    }
  }
  // Tecken räknas, inte halva teckenpar, som i databasen.
  assert.equal(provaBolagslobby(lobby(spel(1, { namn: '🂡'.repeat(100) }))).spel.length, 1);
});

test('samma id två gånger och fler än 128 spel nekas, aldrig en kortare lista', () => {
  assert.throws(() => provaBolagslobby(lobby(spel(1), spel(1, { adress: 'annat' }))), FEL);
  const manga = (antal: number) => lobby(...Array.from({ length: antal }, (_, nr) => spel(nr)));
  assert.equal(provaBolagslobby(manga(128)).spel.length, 128);
  assert.throws(() => provaBolagslobby(manga(129)), FEL);
});

test('listan över bolag: exakt adress och namn, inget bolag två gånger, högst 1000', () => {
  const rad = (nr: number) => ({ slug: `bolag-${nr}`, namn: `Bolag ${nr}` });
  const manga = (antal: number) => Array.from({ length: antal }, (_, nr) => rad(nr));
  assert.deepEqual(provaBolagslista([]), []);
  assert.deepEqual(provaBolagslista(manga(1_000)), manga(1_000));
  const nekade: Readonly<Record<string, unknown>> = {
    'för många': manga(1_001), 'samma adress': [rad(1), rad(1)], 'okänt fält': [{ ...rad(1), id: id(1) }], 'hål': Array(1),
    'fel adress': [{ ...rad(1), slug: 'Bolag' }], 'en sidas adress': [{ ...rad(1), slug: 'chef' }], 'utan namn': [{ slug: 'bolag-1' }],
    'tomt namn': [{ ...rad(1), namn: ' ' }], 'långt namn': [{ ...rad(1), namn: 'x'.repeat(121) }], 'styrtecken': [{ ...rad(1), namn: 'A\u0000' }],
    'ingen lista': { 0: rad(1), length: 1 }, 'null': null,
  };
  for (const [vad, varde] of Object.entries(nekade)) assert.throws(() => provaBolagslista(varde), FEL, vad);
  assert.equal(provaBolagslista([{ ...rad(1), namn: '🂡'.repeat(120) }]).length, 1);
});

/** Alla filer som en fil drar in, och importerna som inte är repots. */
function kedjan(start: string): { filer: string[]; andra: string[] } {
  const [filer, andra] = [new Set<string>(), new Set<string>()];
  const las = (fil: string): void => {
    if (filer.has(fil)) return;
    filer.add(fil);
    for (const [, mal = ''] of readFileSync(new URL(fil), 'utf8').matchAll(/\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      if (mal.startsWith('.')) las(new URL(mal, fil).href);
      else if (mal.startsWith('@scout/')) las(import.meta.resolve(mal));
      else andra.add(mal);
    }
  };
  las(new URL(`../${start}`, import.meta.url).href);
  return { filer: [...filer].map((fil) => fil.slice(fil.lastIndexOf('/grund/') + '/grund/'.length)).sort(), andra: [...andra].sort() };
}

test('de rena filerna drar varken in Node, drivrutinen eller databasen, så webbläsaren kan läsa dem', () => {
  assert.deepEqual(kedjan('lobbyform.ts'), {
    filer: ['bolag/slug.ts', 'publicering/adress.ts', 'publicering/lobbyform.ts', 'publicering/tak.ts'], andra: [],
  });
  assert.deepEqual(kedjan('adress.ts'), { filer: ['bolag/slug.ts', 'publicering/adress.ts', 'publicering/tak.ts'], andra: [] });
  assert.deepEqual(kedjan('tak.ts'), { filer: ['publicering/tak.ts'], andra: [] });
  // Provet ser en sådan import när den finns: felklassen ligger därför inte i en ren fil.
  const { filer, andra } = kedjan('fel.ts');
  assert.ok(filer.includes('databas/index.ts') && andra.includes('pg') && andra.some((mal) => mal.startsWith('node:')));
});
