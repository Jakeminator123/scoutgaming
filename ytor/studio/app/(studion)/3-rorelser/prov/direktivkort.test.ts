// Vilka kort som visas i rutan till höger.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Klippkort, Kortrad } from '@scout/innehall-rorelsescheman/format';
import type { Klipprad } from '../../../../klippvalsrutter.ts';
import { direktivkorten } from '../direktivkort.ts';
import { type Klipp, kortnyckel, type Ruta, type Vag } from '../karta.ts';

const MAL = { plats: 1, hand: 1, kort: 1 };
const kortet = (fran: string, till = fran, mal: Klippkort['mal'] = MAL): Klippkort => ({ handling: 'ge-kort', mal, fran, till });
const HALETS = kortet('A');
const skrivet = (kort: Klippkort, falt: Partial<Kortrad> = {}): Kortrad => ({ kort, beskrivning: 'Mjukt.', stamning: null, lugn: false, revision: 2, ...falt });
const tomt = (kort: Klippkort) => ({ kort, beskrivning: null, stamning: null, lugn: false, revision: null });

/** `hennes` är en väg där dealern har ett klipp. De andra är bara listans. */
function vagen(kort: Klippkort, hennes = true): Vag {
  const rad: Klipprad = {
    klipp: { slag: 'film', id: 'prov' }, kort, namn: 'Klipp 1', granskning: 'godkand', val: 'forval', listans: null, valt: true, revision: 1, fil: null,
  };
  const klipp: Klipp = { id: 'prov', val: 'forval', hurOfta: null, slutord: null, niva: 1, ms: 1, metod: 'film', tagning: [], ...(hennes && { rad }) };
  return { id: kortnyckel(kort), fran: kort.fran, till: kort.till, klipp: [klipp] };
}
const rutan = (...vagar: readonly Vag[]): Ruta =>
  ({ id: 'ge-kort.p1.h1.k1', stadium: 'giv', handling: 'ge-kort', mal: MAL, kravs: true, vagar, fast: { fran: 'A', till: 'A' } });

test('ett hål har sitt fasta kort, tomt eller med det som är sparat, och en ruta utan fast kort har inget', () => {
  const ruta = rutan();
  assert.deepEqual(direktivkorten({ ruta, vag: null, skrivna: [] }), { kortets: tomt(HALETS), rutans: [] });
  // Databasen har sin egen ordning på målets fält.
  const sparat = skrivet(kortet('A', 'A', { kort: 1, hand: 1, plats: 1 }));
  const annanRuta = skrivet(kortet('A', 'A', { ...MAL, kort: 2 }));
  assert.deepEqual(direktivkorten({ ruta, vag: null, skrivna: [annanRuta, sparat] }), { kortets: sparat, rutans: [] });
  const { fast: _fast, ...utan } = ruta;
  assert.deepEqual(direktivkorten({ ruta: utan, vag: null, skrivna: [] }), { kortets: null, rutans: [] });
});

test('med ett klipp är det vägens kort, och en låst väg får inget', () => {
  const [vag, annan] = [vagen(kortet('B')), vagen(kortet('C'))];
  const [vagens, andras] = [skrivet(kortet('B')), skrivet(kortet('C'))];
  // Det andra klippets text syns när det klippet väljs.
  assert.deepEqual(direktivkorten({ ruta: rutan(vag, annan), vag, skrivna: [vagens, andras] }), { kortets: vagens, rutans: [] });
  assert.deepEqual(direktivkorten({ ruta: rutan(vag, annan), vag, skrivna: [] }).kortets, tomt(kortet('B')));
  const last: Vag = { ...vag, last: true };
  assert.deepEqual(direktivkorten({ ruta: rutan(last), vag: last, skrivna: [skrivet(HALETS)] }), { kortets: null, rutans: [skrivet(HALETS)] });
});

test('texten på hålet syns fast klippet som fyllde det har andra ankare, också när listan har en egen väg där', () => {
  const vag = vagen(kortet('B'));
  const text = skrivet(HALETS);
  for (const ruta of [rutan(vag), rutan(vagen(HALETS, false), vag)]) {
    assert.deepEqual(direktivkorten({ ruta, vag, skrivna: [text] }), { kortets: tomt(kortet('B')), rutans: [text] });
  }
});

test('ett tömt kort syns inte, men en stämning eller ett lugn räcker för att synas', () => {
  const vag = vagen(kortet('B'));
  const visade = (falt: Partial<Kortrad>) => direktivkorten({ ruta: rutan(vag), vag, skrivna: [skrivet(HALETS, { beskrivning: null, ...falt })] }).rutans.length;
  assert.deepEqual([visade({}), visade({ stamning: 'glad' }), visade({ lugn: true })], [0, 1, 1]);
});
