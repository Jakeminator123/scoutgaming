// Dealerns handlingar mot games lista och mot casinos rörelser. Inget prov räknar klippen: antalet är inte låst.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { HANDLINGAR } from '../kontrakt/handlingar.ts';
import type { Handling, Stadium } from '../kontrakt/handlingar.ts';
import { klipprad } from './klipplista.ts';

const lista = JSON.parse(readFileSync(new URL('klipplista.json', import.meta.url), 'utf8')) as Record<string, unknown>[];

const heltal = (min: number, max: number) => (v: unknown): boolean => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const GILTIGT = {
  plats: heltal(1, 7), hand: heltal(1, 4), kort: heltal(1, 21), riktning: (v: unknown): boolean => v === 'ut' || v === 'in',
};
type Falt = keyof typeof GILTIGT;

/** Vad som är fel i en rad. Tomt betyder rätt. */
function brister({ handling, ...mal }: Record<string, unknown>): string[] {
  if (!Object.hasOwn(HANDLINGAR, String(handling))) return ['okänd handling'];
  const krav = HANDLINGAR[handling as Handling], fel = Object.keys(mal).filter((k) => !Object.hasOwn(GILTIGT, k));
  for (const falt of Object.keys(GILTIGT) as Falt[]) {
    const finns = mal[falt] !== undefined;
    if (finns ? krav[falt] === 'aldrig' || !GILTIGT[falt](mal[falt]) : krav[falt] === 'maste') fel.push(falt);
  }
  if (mal.hand !== undefined && mal.plats === undefined) fel.push('hand utan plats');
  if (handling === 'dela' && mal.hand === 1) fel.push('delning till hand 1');
  return fel;
}

test('varje klipp i listan har en känd handling med giltigt mål', () => {
  assert.ok(lista.length > 0, 'listan är tom');
  for (const [i, rad] of lista.entries()) assert.deepEqual(brister(rad), [], `rad ${i + 1}: ${JSON.stringify(rad)}`);
});

test('ett fel mål nekas', () => {
  for (const [rad, fel] of [
    [{ handling: 'okand' }, ['okänd handling']],
    [{ handling: 'constructor' }, ['okänd handling']],
    [{ handling: 'vila', namn: 'x' }, ['namn']],
    [{ handling: 'vila', plats: 1 }, ['plats']],
    [{ handling: 'ge-kort', plats: 1, hand: 1 }, ['kort']],
    [{ handling: 'ge-kort', plats: 0, kort: 1 }, ['plats']],
    [{ handling: 'ge-kort', hand: 2, kort: 1 }, ['hand utan plats']],
    [{ handling: 'marker', plats: 3 }, ['riktning']],
    [{ handling: 'dela', plats: 3, hand: 1 }, ['delning till hand 1']],
    [{ handling: 'dela', plats: 3 }, ['hand']],
  ] as const) assert.deepEqual(brister(rad), fel, JSON.stringify(rad));
});

test('listan har varje handling som krävs, och minst ett klipp i varje stadium', () => {
  const finns = new Set(lista.map((rad) => rad.handling));
  const alla = Object.entries(HANDLINGAR);
  assert.deepEqual(alla.filter(([namn, { kravs }]) => kravs && !finns.has(namn)).map(([namn]) => namn), []);
  assert.deepEqual(alla.filter(([, { kravs }]) => kravs).map(([namn]) => namn), ['vila', 'till-skon', 'fran-skon', 'ge-kort', 'vand-kort', 'samla-in']);
  const stadier = new Set(alla.map(([, { stadium }]) => stadium));
  const fyllda = new Set(alla.filter(([namn]) => finns.has(namn)).map(([, { stadium }]) => stadium));
  assert.deepEqual([...stadier].filter((s) => !fyllda.has(s)), []);
  assert.deepEqual([...stadier].sort(), [...new Set(Object.keys(CASINO))].sort());
});

/** Facit: casinos rörelser under det stadium casino själv ger dem, avskrivna för hand, och handlingen de motsvarar. */
const CASINO: Record<Stadium, Record<string, Handling>> = {
  vila: {
    'VILA-GRUND': 'vila', 'VILA-VARIANT': 'vila', 'SLAPPNA-AV': 'vila', 'VILA-AVSLAPPNAD': 'vila', 'RATA-UPP': 'vila', 'BYT-VILA': 'vila',
  },
  insatser: { SVEP: 'svep' },
  redo: {
    'TILL-SKON': 'till-skon', 'AVSLAPPNAD-TILL-SKON': 'till-skon', 'REDO-GRUND': 'vanta-vid-skon', 'TILL-VILAN': 'fran-skon',
  },
  giv: {
    'GIV-KORT-1': 'ge-kort', 'GIV-KORT-2': 'ge-kort', 'GIV-EGET': 'ge-kort', 'GIV-FRAN-BYTET': 'ge-kort', 'GIV-DELAD': 'ge-kort',
    'GIV-KAST': 'ge-kort', 'SKON-TILL-BYTET': 'dra-kort', TITTA: 'titta',
  },
  tillbaka: { 'HEM-TILL-SKON': 'hand-hem', 'HEM-TILL-BYTET': 'hand-hem', 'HEM-TILL-VILAN': 'hand-hem', RATTA: 'ratta-kort' },
  delning: { DELA: 'dela' },
  'spelarens-tur': { PEKA: 'peka' },
  'dealerns-tur': { 'VAND-EGET': 'vand-kort' },
  forsakring: { FORSAKRING: 'erbjud-forsakring', 'FORSAKRING-IN': 'forsakring', 'FORSAKRING-UT': 'forsakring' },
  avslut: { 'MARKER-UT': 'marker', 'MARKER-IN': 'marker', 'KORT-IN': 'samla-in' },
};

test('casinos rörelser ger samma stadium, och varje handling har en rörelse där', () => {
  const provade = new Set<string>();
  for (const [stadium, rorelser] of Object.entries(CASINO))
    for (const [rorelse, handling] of Object.entries(rorelser)) {
      assert.equal(HANDLINGAR[handling].stadium, stadium, rorelse);
      provade.add(handling);
    }
  assert.deepEqual(Object.keys(HANDLINGAR).filter((h) => !provade.has(h)), []);
});

test('klipplistan tar aldrig med källans id eller etikett, inte ens i ett fel', () => {
  const kalla = { id: 'nagon-stilla-1', namn: 'Någon väntar', slag: 'vag', standard: 'nagon' };
  assert.deepEqual(klipprad(kalla, 0), { handling: 'vanta-vid-skon' });
  assert.deepEqual(klipprad({ id: 'nagon', slag: 'giv', plats: 0, kortnr: 3 }, 0), { handling: 'ge-kort', kort: 3 });
  assert.deepEqual(klipprad({ id: 'nagon', slag: 'giv', plats: 2, kortnr: 3 }, 0), { handling: 'ge-kort', plats: 2, hand: 1, kort: 3 });
  assert.throws(() => klipprad({ id: 'nagon', slag: 'vag' }, 4), (fel: Error) => fel.message.startsWith('Rad 5 ') && !fel.message.includes('nagon'));
});
