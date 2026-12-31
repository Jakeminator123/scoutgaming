// Valen i adressen: samma länk ger samma scen, och ett värde som inte går att använda ger det vanliga och en rad om det.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SIDOR } from '../sidor.ts';
import { byggUtbud } from '../utbud.ts';
import { egenFarg, fargkod, harVal, lasValen, type Scenval, skrivValen, visningen } from '../valen.ts';

const utbud = byggUtbud('/rum/');
const FORVALT: Scenval = { dealer: 'docka', bakgrund: 'gron', bord: 'grafit', sko: 'klar', slask: 'klar' };
const las = (fraga: string, ur = utbud) => lasValen(new URLSearchParams(fraga), ur);

test('en tom adress ger förvalen, och det räknas inte som okänt', () => {
  assert.deepEqual(las(''), { val: FORVALT, okant: false });
  assert.deepEqual(las('bord=vinrod'), { val: { ...FORVALT, bord: 'vinrod' }, okant: false });
});

test('en adress utan något av valen säger inget om scenen, vad som än står i den', () => {
  for (const [fraga, har] of [['', false], ['utm_source=chatt', false], ['sko=', true], ['utm_source=chatt&bakgrund=venedig', true]] as const) {
    assert.equal(harVal(new URLSearchParams(fraga)), har, fraga);
  }
});

test('varje val går fram och tillbaka genom adressen', () => {
  const alla: Scenval[] = [
    ...utbud.dealers.map(({ id }) => ({ ...FORVALT, dealer: id })),
    ...[...utbud.bakgrunder.map(({ id }) => id), 'farg-1a7f4b', 'farg-000000'].map((bakgrund) => ({ ...FORVALT, bakgrund })),
    ...utbud.bord.map(({ id }) => ({ ...FORVALT, bord: id })),
    ...utbud.skor.map(({ id }) => ({ ...FORVALT, sko: id })),
    ...utbud.slaskar.map(({ id }) => ({ ...FORVALT, slask: id })),
  ];
  assert.ok(alla.length > 30);
  assert.ok(alla.some(({ dealer }) => dealer === 'film'));
  for (const val of alla) assert.deepEqual(las(skrivValen(val)), { val, okant: false });
  assert.equal(skrivValen({ ...FORVALT, bakgrund: 'venedig', bord: 'vinrod' }), '?dealer=docka&bakgrund=venedig&bord=vinrod&sko=klar&slask=klar');
});

test('adressen har bara korta koder, aldrig ett namn, och bara frågorna som sidan får ha', () => {
  const { bakgrunder, bord, skor, slaskar, dealers } = utbud;
  for (const { id } of [...bakgrunder, ...bord, ...skor, ...slaskar, ...dealers]) assert.match(id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  const fragor = [...new URLSearchParams(skrivValen(FORVALT)).keys()];
  assert.deepEqual(fragor, SIDOR.find(({ vag }) => vag === '/4-gra-studio')?.sok);
});

test('ett värde som inte finns, inte går att visa eller står två gånger ger samma svar: förvalet och okänt', () => {
  const utanRum = byggUtbud(null);
  for (const fraga of ['bord=finns-inte', 'bord=', 'bord=Vinröd', 'bord=vinrod&bord=nattbla', 'sko=__proto__', 'slask=rum', 'dealer=finns-inte', 'bakgrund=Venedig']) {
    assert.deepEqual(las(fraga), { val: FORVALT, okant: true }, fraga);
  }
  // Ett rum som finns men saknar bild här, och ett som inte finns.
  for (const id of ['venedig', 'finns-inte']) assert.deepEqual(las(`bakgrund=${id}`, utanRum), { val: FORVALT, okant: true }, id);
  // Det andra i länken gäller ändå.
  assert.deepEqual(las('bakgrund=finns-inte&bord=nattbla').val, { ...FORVALT, bord: 'nattbla' });
});

test('en egen färg är sex tecken, och inget annat blir en färg', () => {
  assert.equal(fargkod('#1A7F4B'), 'farg-1a7f4b');
  assert.equal(egenFarg('farg-1a7f4b'), '#1a7f4b');
  assert.deepEqual(visningen('farg-1a7f4b', utbud), { slag: 'farg', farg: '#1a7f4b' });
  for (const kod of ['farg-', 'farg-1a7f4', 'farg-1a7f4b0', 'farg-1A7F4B', 'farg-gggggg', 'farg-1a7f4b\n', '#1a7f4b', 'url(x)']) {
    assert.equal(egenFarg(kod), null, kod);
    assert.equal(las(new URLSearchParams({ bakgrund: kod }).toString()).okant, true, kod);
  }
});

test('en filmdealer står i adressen med sitt id och aldrig sitt namn, och en som inte finns ger förvalet och raden', () => {
  const [forsta, andra] = ['00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000a2'];
  const medFilm = byggUtbud('/rum/', [{ id: forsta!, namn: 'Provdealer A' }, { id: andra!, namn: 'Provdealer B' }]);
  for (const dealer of ['docka', 'film', forsta!, andra!]) {
    const adressen = skrivValen({ ...FORVALT, dealer });
    assert.deepEqual(las(adressen, medFilm), { val: { ...FORVALT, dealer }, okant: false });
    assert.doesNotMatch(adressen, /Provdealer/);
  }
  // Ett id som listan inte har, ett namn, och samma id när dealern är borta.
  for (const [dealer, ur] of [['00000000-0000-4000-8000-0000000000a3', medFilm], ['Provdealer A', medFilm], [forsta!, utbud]] as const) {
    assert.deepEqual(las(new URLSearchParams({ dealer }).toString(), ur), { val: FORVALT, okant: true }, dealer);
  }
  assert.deepEqual(las('', medFilm), { val: FORVALT, okant: false });
});
