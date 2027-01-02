// Rutorna i steg 4 mot kartans eget underlag. Inget prov nämner ett antal ur listan.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Klippval } from '@scout/innehall-rorelsescheman/format';
import type { Klipprad } from '../../../../klippvalsrutter.ts';
import { rorelseSaknas, spelasInte, vagtext } from '../../../../texter/gra-studio.ts';
import { type Klipp, laget, type Ruta, type Vag } from '../../3-rorelser/karta.ts';
import { kartunderlag } from '../../3-rorelser/underlag.ts';
import { forvaldVag, HANDERNA, kortrutor, ovrigaRutor, trycket, URVALET, vagknappar, vagnamn } from '../kortval.ts';
import { detSomSaknas } from '../saknas.ts';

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

/** Dealerns klipp på vägen. `listans` har vägens fil, och ett eget har ingen. */
function klippet(vag: Vag, val: Klippval, slag: 'listans' | 'eget'): Klipp {
  const rad: Klipprad = {
    klipp: { slag: 'rorelse', id: `${vag.id} ${slag}`, version: 1 }, kort: { handling: 'ge-kort', mal: {}, fran: vag.fran, till: vag.till }, namn: slag,
    granskning: 'godkand', val, listans: slag === 'listans' ? 'forval' : null, valt: true, revision: 1, fil: slag === 'listans' ? 'vagens-fil' : null,
  };
  return { ...vag.klipp[0]!, val, rad };
}

test('ett tryck följer dealerns sparade val: samma läge som på kartan, inget bortvalt spelas, och raden säger varför', () => {
  const kortet = hitta('ge-kort.p4.h1.k1');
  const [hel, hennes] = [kortet.vagar.find((vag) => vagnamn(kortet, vag).slag === 'hel-giv')!, kortet.vagar.find((vag) => vagnamn(kortet, vag).slag === 'overlapp')!];
  const med = (...klippen: readonly Klipp[]): Ruta => ({ ...kortet, vagar: kortet.vagar.map((vag) => (vag === hennes ? { ...vag, klipp: klippen } : vag)) });
  const [listans, eget] = [(val: Klippval) => klippet(hennes, val, 'listans'), (val: Klippval) => klippet(hennes, val, 'eget')];
  // Utan egna klipp är det listans hela giv. Med dem är det hennes väg, fast listan har fler.
  assert.deepEqual([trycket(kortet).vag, trycket(med(listans('forval'))).vag?.id], [hel, hennes.id]);
  // Ett eget förval utan rörelse: listans spelas så länge, men aldrig när den är bortvald.
  assert.equal(trycket(med(eget('forval'), listans('variant'))).vag?.id, hennes.id);
  const meningar = ([
    ['bortvald', [listans('bortvald'), eget('bortvald')]], ['utan-forval', [listans('variant')]], ['ofardig', [eget('forval'), listans('bortvald')]],
  ] as const).map(([skal, klippen]) => {
    const ruta = med(...klippen);
    assert.deepEqual(trycket(ruta), { vag: null, skal });
    // Det som inte är ett förval är ett hål också i rutnätet och i listan över det som saknas.
    const hal = laget(ruta, URVALET) !== 'finns';
    assert.deepEqual([hal, detSomSaknas([ruta]).length], [skal !== 'ofardig', skal === 'ofardig' ? 0 : 1], skal);
    return spelasInte(ruta, skal);
  });
  const utan = { ...kortet, vagar: [] };
  assert.deepEqual(trycket(utan), { vag: null, skal: 'kravs' });
  assert.equal(new Set([...meningar, spelasInte(utan, 'kravs')]).size, 4);
  assert.equal(spelasInte(utan, 'kravs'), spelasInte(utan, 'reserv'));
  assert.equal(meningar[0], 'Inget spelas, för alla klipp är bortvalda: Kort 1 till plats 4');
});

test('vägknapparna: listans vägar står i sin egen grupp, och en bortvald egen väg syns men spelas inte', () => {
  const kortet = hitta('ge-kort.p4.h1.k1');
  const [hel, hennes] = [kortet.vagar.find((vag) => vagnamn(kortet, vag).slag === 'hel-giv')!, kortet.vagar.find((vag) => vagnamn(kortet, vag).slag === 'overlapp')!];
  const med = (...klippen: readonly Klipp[]): Ruta => ({ ...kortet, vagar: kortet.vagar.map((vag) => (vag === hennes ? { ...vag, klipp: klippen } : vag)) });
  const svar = (ruta: Ruta) => vagknappar(ruta).map(({ vag, grupp, lage }) => [vag.id, grupp, lage]);
  // Utan egna klipp är alla vägar hennes, i rutans ordning, och alla spelas.
  assert.ok(kortet.vagar.length > 2);
  assert.deepEqual(svar(kortet), kortet.vagar.map(({ id }) => [id, 'hennes', 'spelas']));
  // Med ett eget klipp står hennes väg först och ensam, och listans andra i sin grupp. De spelas, för där gäller listans rörelse.
  const listans = kortet.vagar.filter((vag) => vag !== hennes).map(({ id }) => [id, 'listans', 'spelas']);
  assert.ok(listans.some(([id]) => id === hel.id));
  assert.deepEqual(svar(med(klippet(hennes, 'forval', 'listans'))), [[hennes.id, 'hennes', 'spelas'], ...listans]);
  // Är allt på hennes väg bortvalt syns den, men den går inte att spela. Listans vägar är som förut.
  assert.deepEqual(svar(med(klippet(hennes, 'bortvald', 'listans'), klippet(hennes, 'bortvald', 'eget'))), [[hennes.id, 'hennes', 'bortvald'], ...listans]);
  // Ett eget förval utan rörelse är inte bortvalt: det är inte färdigt än.
  assert.deepEqual(svar(med(klippet(hennes, 'forval', 'eget')))[0], [hennes.id, 'hennes', 'ofardig']);
  // En variant med rörelse går att spela, fast kortet saknar förval.
  assert.deepEqual(svar(med(klippet(hennes, 'variant', 'listans')))[0], [hennes.id, 'hennes', 'spelas']);
});

test('alla fyra händerna och dealerns kort är med, var och en med sina rutor, och ingen tagning skickas', () => {
  const kort = (bland: readonly Ruta[]) => bland.filter(({ handling }) => handling === 'ge-kort').map(({ id }) => id);
  assert.deepEqual(kort(valda), kort(rutor));
  // Varje val i raden ger kort på alla platser, och kortet som skapar handen.
  for (const hand of HANDERNA) {
    const platser = (handling: string) => [...new Set(valda.flatMap((ruta) => (ruta.handling === handling && ruta.mal.hand === hand ? [ruta.mal.plats] : [])))].sort();
    assert.deepEqual([platser('ge-kort'), platser('dela')], [[1, 2, 3, 4, 5, 6, 7], hand === 1 ? [] : [1, 2, 3, 4, 5, 6, 7]], `hand ${hand}`);
  }
  // Utanför rutnätet syns bara delningen till den valda handen, och det som inte hör till en hand.
  for (const hand of HANDERNA) {
    const ovriga = ovrigaRutor(valda, hand).map(({ id }) => id);
    assert.deepEqual(ovriga, valda.filter(({ handling, mal }) => handling !== 'ge-kort' && (handling !== 'dela' || mal.hand === hand)).map(({ id }) => id), `hand ${hand}`);
    assert.ok(ovriga.includes('titta') && ovriga.includes('samla-in.p1'), `hand ${hand}`);
  }
  assert.ok(valda.every(({ mal }) => mal.hand === undefined || HANDERNA.some((hand) => hand === mal.hand)));
  for (const id of ['titta', 'vand-kort', 'samla-in', 'samla-in.p1', 'dela.p1.h2', 'dela.p7.h4', 'ge-kort.p7.h4.k2', 'ge-kort.k2']) hitta(id);
  const klippen = valda.flatMap(({ vagar }) => vagar.flatMap(({ klipp }) => klipp));
  assert.ok(klippen.length > 0 && klippen.every(({ tagning }) => tagning.length === 0));
  assert.doesNotMatch(JSON.stringify(valda), /avtryck|segment|[0-9a-f]{12}/);
});
