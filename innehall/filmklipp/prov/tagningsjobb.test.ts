// Jobbets uppgift, gränserna för en uppladdad film, och vilka rutor som blir stillbilder.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { I_REMSAN, valjStillbilder } from '../stillbilder.ts';
import type { Snitt, Snittled } from '../tagning.ts';
import { lasTagningsjobb, provaTagningsfilm, type Tagningsjobb, tagningsmal } from '../tagningsjobb.ts';

const [DEALER, FIL] = ['00000000-0000-4000-8000-00000000a701', '00000000-0000-4000-8000-00000000a711'];
const AVTRYCK = 'ab'.repeat(32);
const JOBB: Tagningsjobb = { dealer: DEALER, fil: FIL, kort: true, genererad: false, foljd: [AVTRYCK, AVTRYCK] };
const FILM = { bredd: 1280, hojd: 720, rutor: 300, bilderPerSekund: 30, jamnTakt: true };

test('en hel uppgift läses som den är, och allt annat blir null', () => {
  assert.deepEqual(lasTagningsjobb(JOBB), JOBB);
  assert.deepEqual(lasTagningsjobb({ ...JOBB, foljd: [] })?.foljd, []);
  assert.equal(lasTagningsjobb({ ...JOBB, foljd: Array(40).fill(AVTRYCK) })?.foljd.length, 40);
  const { kort: _, ...utanKort } = JOBB;
  const fel: Record<string, unknown> = {
    inget: null, lista: [JOBB], 'ett fält saknas': utanKort, 'ett fält för mycket': { ...JOBB, namn: 'Provperson A' },
    'fel dealer': { ...JOBB, dealer: 'dealer-1' }, versaler: { ...JOBB, fil: FIL.toUpperCase() }, 'ja som text': { ...JOBB, kort: 'true' },
    'gjord som tal': { ...JOBB, genererad: 1 }, 'följden saknas': { ...JOBB, foljd: null }, 'fel avtryck': { ...JOBB, foljd: ['ab'] },
    'ett hål': { ...JOBB, foljd: Array(1) }, 'för lång följd': { ...JOBB, foljd: Array(41).fill(AVTRYCK) },
  };
  for (const [vad, payload] of Object.entries(fel)) assert.equal(lasTagningsjobb(payload), null, vad);
});

test('målet bär dealern och filen, så att raderingen av en person hittar jobbet', () => {
  assert.equal(tagningsmal(JOBB), `dealer/${DEALER}/fil/${FIL}`);
});

test('filmen prövas mot gränserna, och varje nej är en egen mening', () => {
  const duger = [
    {}, { bilderPerSekund: 30_000 / 1001 }, { rutor: 2 }, { rutor: 18_000 }, { rutor: 36_000, bilderPerSekund: 60_000 / 1001 }, { bredd: 720, hojd: 2880 },
    { bilderPerSekund: 1, rutor: 600 },
  ];
  for (const andrat of duger) assert.equal(provaTagningsfilm({ ...FILM, ...andrat }), null, JSON.stringify(andrat));
  const nekas: [Partial<typeof FILM>, RegExp][] = [
    [{ bredd: 0 }, /ingen bild/], [{ hojd: NaN }, /ingen bild/], [{ hojd: 5121 }, /för smal/], [{ rutor: 1 }, /bara en bild/],
    [{ jamnTakt: false }, /ojämn takt\. Exportera/], [{ bilderPerSekund: 0.4 }, /för få bilder/], [{ bilderPerSekund: NaN }, /för få bilder/],
    [{ bilderPerSekund: 61 }, /för många bilder.*60/], [{ rutor: 18_001 }, /för lång.*10 minuter/],
  ];
  for (const [andrat, mening] of nekas) assert.match(provaTagningsfilm({ ...FILM, ...andrat }) ?? '', mening, JSON.stringify(andrat));
});

const led = (forsta: number, sista: number): Snittled => ({
  handling: null, plats: null, hand: null, kort: null, riktning: null, forsta, sista, fran: { namn: 'A1', version: 'v1' }, till: { namn: 'A1', version: 'v1' },
  rorelse: null, knutar: [],
});
const snitt = (...lederna: readonly Snittled[]): Snitt => ({ form: 1, led: lederna });

test('remsan går jämnt från den första rutan till den sista, och en kort film ger alla sina rutor', () => {
  const remsan = valjStillbilder(231, null);
  assert.deepEqual(remsan, Array.from({ length: I_REMSAN }, (_, i) => i * 10));
  assert.deepEqual(valjStillbilder(3, null), [0, 1, 2]);
  assert.deepEqual(valjStillbilder(1, null), [0]);
});

test('varje snitt ger rutan före, på och efter, i ordning, utan dubbletter och bara rutor som finns', () => {
  const valda = valjStillbilder(231, snitt(led(0, 54), led(54, 100), led(103, 230)));
  for (const ruta of [0, 1, 53, 54, 55, 99, 100, 101, 102, 103, 104, 229, 230]) assert.ok(valda.includes(ruta), `ruta ${ruta}`);
  assert.deepEqual(valda, [...new Set(valda)].toSorted((a, b) => a - b));
  assert.equal(valda.length, I_REMSAN + 10);
  assert.ok(valda.every((ruta) => ruta >= 0 && ruta < 231));
});

test('det blir aldrig fler än 500, och remsan är alltid hel', () => {
  const manga = snitt(...Array.from({ length: 150 }, (_, i) => led(i * 100 + 7, i * 100 + 57)));
  const valda = valjStillbilder(15_200, manga);
  assert.equal(valda.length, 500);
  for (const ruta of valjStillbilder(15_200, null)) assert.ok(valda.includes(ruta), `ruta ${ruta} i remsan`);
});
