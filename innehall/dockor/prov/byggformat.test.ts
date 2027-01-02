import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BYGGFILER, BYGGSTEG, type Byggfil, type Byggfilslag, gallandeFil, provaByggfil } from '../byggformat.ts';

const SLAGEN = Object.keys(BYGGFILER) as Byggfilslag[];

test('det som visar en person är slaget personer, rörelseprovet är rörelser, och allt annat är en docka som ingen väljer utom ytan', () => {
  assert.deepEqual(SLAGEN.filter((slag) => BYGGFILER[slag].filslag === 'personer'), ['vy', 'matning']);
  assert.deepEqual(SLAGEN.filter((slag) => BYGGFILER[slag].valbar), ['yta', 'vy']);
  assert.deepEqual(SLAGEN.filter((slag) => BYGGFILER[slag].vy), ['vy']);
  for (const slag of ['yta', ...BYGGSTEG, 'docka'] as const) {
    assert.deepEqual([BYGGFILER[slag].filslag, BYGGFILER[slag].filtyper], ['dockor', ['model/gltf-binary']], slag);
  }
  assert.deepEqual(BYGGFILER.vy.filtyper, ['image/png', 'image/jpeg', 'image/webp']);
  assert.deepEqual(BYGGFILER.matning.filtyper, ['application/json']);
  assert.deepEqual([BYGGFILER.prov.filslag, BYGGFILER.prov.filtyper], ['rorelser', ['application/gzip']]);
});

test('bara en vy har en vinkel, och den måste ha en', () => {
  for (const slag of SLAGEN) assert.deepEqual(provaByggfil({ slag, vy: slag === 'vy' ? 'fram' : null }), [], slag);
  for (const vy of ['a', '45-grader', 'a'.repeat(40)]) assert.deepEqual(provaByggfil({ slag: 'vy', vy }), [], vy);

  const form = 'Filen: vinkeln ska vara 1 till 40 små bokstäver a till z, siffror och bindestreck.';
  const fall: [slag: unknown, vy: unknown, brist: string][] = [
    ['yta', 'fram', 'Filen: bara en vy har en vinkel.'],
    ['kropp', '', 'Filen: bara en vy har en vinkel.'],
    ['vy', null, 'Filen: vinkeln saknas.'],
    ['vy', undefined, 'Filen: vinkeln saknas.'],
    ['vy', '', form], ['vy', 'Fram', form], ['vy', '-fram', form], ['vy', 'fram\n', form], ['vy', 'a'.repeat(41), form], ['vy', 7, form],
    ['hel', null, 'Filen: slaget finns inte.'],
    ['toString', null, 'Filen: slaget finns inte.'],
    [null, null, 'Filen: slaget finns inte.'],
  ];
  for (const [slag, vy, brist] of fall) assert.deepEqual(provaByggfil({ slag, vy }), [brist], JSON.stringify([slag, vy]));
});

test('den valda gäller för yta och vy, och den senaste för resten', () => {
  const fil = (id: string, slag: Byggfilslag, minut: number, andrat: Partial<Byggfil> = {}): Byggfil =>
    ({ id, slag, vy: null, filId: `fil-${id}`, jobbId: null, skapad: new Date(Date.UTC(2027, 0, 1, 12, minut)), vald: false, ...andrat });
  const filer = [
    fil('yta-1', 'yta', 1, { vald: true }), fil('yta-2', 'yta', 9),
    fil('fram-1', 'vy', 1, { vy: 'fram', vald: true }), fil('fram-2', 'vy', 2, { vy: 'fram' }), fil('bak-1', 'vy', 3, { vy: 'bak' }),
    fil('kropp-1', 'kropp', 1), fil('kropp-3', 'kropp', 7), fil('kropp-2', 'kropp', 5),
  ];
  for (const ordning of [filer, filer.toReversed()]) {
    assert.equal(gallandeFil(ordning, 'yta')?.id, 'yta-1');
    assert.equal(gallandeFil(ordning, 'vy', 'fram')?.id, 'fram-1');
    assert.equal(gallandeFil(ordning, 'vy', 'bak'), null, 'ingen är vald');
    assert.equal(gallandeFil(ordning, 'vy'), null, 'utan vinkel');
    assert.equal(gallandeFil(ordning, 'kropp')?.id, 'kropp-3');
    assert.equal(gallandeFil(ordning, 'mun'), null);
  }
});
