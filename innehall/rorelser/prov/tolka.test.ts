import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tolka, tolkaFilm } from '../paket/tolka.ts';

test('varje rad i tabellen ger sin handling och sitt mål', () => {
  const tabell: Record<string, ReturnType<typeof tolka>> = {
    P2H1C3: { handling: 'ge-kort', mal: { plats: 2, hand: 1, kort: 3 } },
    P7H4C12: { handling: 'ge-kort', mal: { plats: 7, hand: 4, kort: 12 } },
    DC2: { handling: 'ge-kort', mal: { kort: 2 } },
    'split-P4H2': { handling: 'dela', mal: { plats: 4, hand: 2 } },
    'samla-P5': { handling: 'samla-in', mal: { plats: 5 } },
    'samla-start': { handling: 'samla-in' },
    'samla-slut': { handling: 'samla-in' },
    'peka-provord-p3': { handling: 'peka', mal: { plats: 3 } },
    'ratta-p6c9': { handling: 'ratta-kort', mal: { plats: 6, kort: 9 } },
    'marker-kant-ut-p1': { handling: 'marker', mal: { plats: 1, riktning: 'ut' } },
    'marker-kant-in-p7': { handling: 'marker', mal: { plats: 7, riktning: 'in' } },
    'forsakring-ut-p2': { handling: 'forsakring', mal: { plats: 2, riktning: 'ut' } },
    'forsakring-in-p2': { handling: 'forsakring', mal: { plats: 2, riktning: 'in' } },
    'till-skon': { handling: 'till-skon' },
    'avslappnad-till-skon': { handling: 'till-skon' },
    hem: { handling: 'fran-skon' },
    drag: { handling: 'dra-kort' },
    'svep-till-skon': { handling: 'svep' },
    'vand-eget': { handling: 'vand-kort' },
    titta: { handling: 'titta' },
    forsakring: { handling: 'erbjud-forsakring' },
    'vila-andas': { handling: 'vila' },
    'avslappnad-vilar': { handling: 'vila' },
    'avslappnad-ser-sig-om': { handling: 'vila' },
    'avslappnad-sjunker-ner': { handling: 'vila' },
  };
  for (const [id, svar] of Object.entries(tabell)) assert.deepEqual(tolka(id), svar, id);
});

test('ett id utanför tabellen, eller med ett mål som formatet inte har, är okänt', () => {
  for (const id of [
    '', 'okant', 'constructor', 'vila', 'vila-okant-1', 'hem-P1H2', 'P1H1C1-prov', 'xP1H1C1', 'p1h1c1', 'P1C1',
    'P8H1C1', 'P0H1C1', 'P1H5C1', 'P1H1C0', 'P1H1C100', 'DC0', 'split-P1', 'samla-P8', 'peka-p1', 'ratta-p1', 'marker-kant-p1', 'marker-ut-p1',
  ]) assert.equal(tolka(id), null, id);
});

const poser = new Map([
  ['A1', {}], ['A2M', {}],
  ['A3P2C3', { mal: { plats: 2, hand: 1, kort: 3 } as const }],
]);

test('ett kort som filmen lägger är ge-kort, och samma id från det lagda kortet är hand-hem', () => {
  const mal = { plats: 2, hand: 1, kort: 3 };
  assert.deepEqual(tolkaFilm({ id: 'P2H1C3', fran: 'A2M', till: 'A2M' }, poser), { handling: 'ge-kort', mal });
  assert.deepEqual(tolkaFilm({ id: 'P2H1C3', fran: 'A2M', till: 'A3P2C3' }, poser), { handling: 'ge-kort', mal });
  assert.deepEqual(tolkaFilm({ id: 'P2H1C3', fran: 'A3P2C3', till: 'A1' }, poser), { handling: 'hand-hem', mal });
});

test('säger id:t ett annat kort än ställningen är filmen otolkad', () => {
  for (const id of ['P1H1C3', 'P2H2C3', 'P2H1C4', 'DC3']) {
    assert.equal(tolkaFilm({ id, fran: 'A3P2C3', till: 'A1' }, poser), null, id);
    assert.equal(tolkaFilm({ id, fran: 'A2M', till: 'A3P2C3' }, poser), null, id);
  }
});

test('ett okänt id och en film utan id får ingen handling av ställningarna den går mellan', () => {
  for (const id of ['okant-1', undefined]) {
    assert.equal(tolkaFilm({ ...(id && { id }), fran: 'A1', till: 'A1' }, poser), null);
    assert.equal(tolkaFilm({ ...(id && { id }), fran: 'A3P2C3', till: 'A1' }, poser), null);
  }
});
