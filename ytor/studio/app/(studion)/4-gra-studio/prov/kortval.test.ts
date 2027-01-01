// Rutorna i steg 4 mot kartans eget underlag. Inget prov nämner ett antal ur listan.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rorelseSaknas, vagtext } from '../../../../texter/gra-studio.ts';
import type { Ruta } from '../../3-rorelser/karta.ts';
import { kartunderlag } from '../../3-rorelser/underlag.ts';
import { forvaldVag, kortrutor, vagnamn } from '../kortval.ts';

const { rutor } = kartunderlag();
const valda = kortrutor(rutor);
const hitta = (id: string): Ruta => {
  const ruta = valda.find((en) => en.id === id);
  assert.ok(ruta, id);
  return ruta;
};

test('varje ruta har lika många vägar som listan, och alla heter olika', () => {
  for (const ruta of valda) {
    assert.equal(ruta.vagar.length, rutor.find(({ id }) => id === ruta.id)!.vagar.length, ruta.id);
    const namnen = ruta.vagar.map((vag) => vagtext(vagnamn(ruta, vag)));
    assert.equal(new Set(namnen).size, namnen.length, `${ruta.id}: ${namnen.join(', ')}`);
  }
  const kortet = hitta('ge-kort.p4.h1.k1');
  const namnen = kortet.vagar.map((vag) => vagtext(vagnamn(kortet, vag)));
  assert.ok(namnen.includes('Hel giv') && namnen.includes('Överlapp'), namnen.join(', '));
  // Bara ett kort delas ut i en hel giv. Andra rörelser säger var handen börjar och slutar.
  const titta = hitta('titta');
  assert.ok(titta.vagar.every((vag) => vagnamn(titta, vag).slag === 'mellan'));
});

test('en rörelse som inte kom sägs med sin väg, och att kortet ligger där ändå', () => {
  for (const ruta of valda) {
    const raderna = ruta.vagar.map((vag) => rorelseSaknas({ ruta, vag }));
    assert.equal(new Set(raderna).size, ruta.vagar.length, `${ruta.id}: ${raderna.join(' | ')}`);
  }
  const kortet = hitta('ge-kort.p4.h1.k3');
  const overlapp = kortet.vagar.find((vag) => vagnamn(kortet, vag).slag === 'overlapp')!;
  assert.equal(rorelseSaknas({ ruta: kortet, vag: overlapp }), 'Rörelsen gick inte att hämta: Kort 3 till plats 4 (Överlapp). Kortet läggs ändå.');
  // Har rutan en enda väg sägs den inte, och den som tittar på sitt kort lägger inget.
  assert.equal(rorelseSaknas({ ruta: { ...kortet, vagar: [overlapp] }, vag: overlapp }), 'Rörelsen gick inte att hämta: Kort 3 till plats 4. Kortet läggs ändå.');
  const titta = hitta('titta');
  assert.match(rorelseSaknas({ ruta: titta, vag: titta.vagar[0]! }), /Bordet visas ändå\.$/);
});

test('ett tryck ger den hela given när den finns, annars den första vägen, och inget utan rörelse', () => {
  const given = valda.filter(({ handling, vagar }) => handling === 'ge-kort' && vagar.length > 0);
  assert.ok(given.length > 0);
  for (const ruta of given) {
    const harHel = ruta.vagar.some((vag) => vagnamn(ruta, vag).slag === 'hel-giv');
    assert.equal(vagnamn(ruta, forvaldVag(ruta)!).slag === 'hel-giv', harHel, ruta.id);
  }
  const kortet = hitta('ge-kort.p4.h1.k1');
  const utanHel = kortet.vagar.filter((vag) => vagnamn(kortet, vag).slag !== 'hel-giv');
  const hel = kortet.vagar.find((vag) => !utanHel.includes(vag))!;
  // Den hela given vinner också när den står sist. En som är bortvald gör det inte.
  assert.equal(forvaldVag({ ...kortet, vagar: [...utanHel, hel] }), hel);
  const bortvald = { ...hel, klipp: hel.klipp.map((klipp) => ({ ...klipp, val: 'bortvald' as const })) };
  assert.equal(forvaldVag({ ...kortet, vagar: [bortvald, ...utanHel] }), utanHel[0]);
  assert.equal(forvaldVag({ ...kortet, vagar: [] }), null);
});

test('hand 1 och 2 och dealerns kort är med, aldrig hand 3 eller 4, och ingen tagning skickas', () => {
  const kort = (bland: readonly Ruta[]) => bland.filter(({ handling }) => handling === 'ge-kort').map(({ id }) => id);
  assert.deepEqual(kort(valda), kort(rutor).filter((id) => !/\.h[34]\./.test(id)));
  assert.deepEqual(valda.filter(({ mal }) => (mal.hand ?? 1) > 2).map(({ id }) => id), []);
  for (const id of ['titta', 'vand-kort', 'samla-in', 'samla-in.p1', 'dela.p1.h2', 'ge-kort.k2']) hitta(id);
  const klippen = valda.flatMap(({ vagar }) => vagar.flatMap(({ klipp }) => klipp));
  assert.ok(klippen.length > 0 && klippen.every(({ tagning }) => tagning.length === 0));
  assert.doesNotMatch(JSON.stringify(valda), /avtryck|segment|[0-9a-f]{12}/);
});
