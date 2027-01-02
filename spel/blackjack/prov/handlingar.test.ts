// Dealerns handlingar mot rörelsepaketets lista och mot casinos rörelser. Inget prov räknar klippen: antalet är inte låst.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { HANDLINGAR } from '../kontrakt/handlingar.ts';
import type { Handling, Stadium } from '../kontrakt/handlingar.ts';

// En film som paketet inte ger någon handling har inget att pröva här. Kvittot bredvid listan räknar dem.
const lista = LISTA.rader.filter(({ handling }) => handling !== undefined);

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
  // Paketet säger inte vilken hand ett rättat kort hör till.
  if (mal.plats !== undefined && mal.kort !== undefined && mal.hand === undefined && handling !== 'ratta-kort') fel.push('kort utan hand');
  if (handling === 'dela' && mal.hand === 1) fel.push('delning till hand 1');
  return fel;
}

test('varje klipp i listan har en känd handling med giltigt mål', () => {
  assert.ok(lista.length > 0, 'listan är tom');
  for (const { avtryck, kategori, fran, till, handling, mal: { franHand, ...mal } = {} } of lista) {
    const vilken = `${avtryck.slice(0, 12)} (${kategori}, ${fran} till ${till})`;
    assert.deepEqual(brister({ ...mal, handling }), [], vilken);
    // Källhanden är listans uppgift, inte målets: bara en delning har den, och den är en tidigare hand.
    if (franHand !== undefined) assert.ok(handling === 'dela' && Number.isInteger(franHand) && franHand >= 1 && franHand < mal.hand!, `${vilken}: källhanden`);
  }
});

test('ett fel mål nekas', () => {
  for (const [rad, fel] of [
    [{ handling: 'okand' }, ['okänd handling']],
    [{ handling: 'constructor' }, ['okänd handling']],
    [{ handling: 'vila', namn: 'x' }, ['namn']],
    [{ handling: 'vila', plats: 1 }, ['plats']],
    [{ handling: 'ge-kort', plats: 1, hand: 1 }, ['kort']],
    [{ handling: 'ge-kort', plats: 0, hand: 1, kort: 1 }, ['plats']],
    [{ handling: 'ge-kort', plats: 1, kort: 1 }, ['kort utan hand']],
    [{ handling: 'ge-kort', hand: 2, kort: 1 }, ['hand utan plats']],
    [{ handling: 'marker', plats: 3 }, ['riktning']],
    [{ handling: 'dela', plats: 3, hand: 1 }, ['delning till hand 1']],
    [{ handling: 'dela', plats: 3 }, ['hand']],
  ] as const) assert.deepEqual(brister(rad), fel, JSON.stringify(rad));
});

/** Handlingarna som har en film att spela. En film utan nivå är parkerad och räknas inte. */
const spelbara = (rader: readonly { readonly handling?: string | undefined; readonly niva?: number | undefined }[]) =>
  new Set(rader.filter(({ niva }) => niva !== undefined).map(({ handling }) => handling));
/** Handlingarna som krävs men saknar en film att spela. */
const saknas = (finns: ReadonlySet<string | undefined>): string[] =>
  Object.entries(HANDLINGAR).filter(([namn, { kravs }]) => kravs && !finns.has(namn)).map(([namn]) => namn);

test('en parkerad film räcker inte för en handling som krävs', () => {
  for (const [namn] of Object.entries(HANDLINGAR).filter(([, { kravs }]) => kravs)) {
    const parkerad = lista.map(({ handling, niva }) => ({ handling, niva: handling === namn ? undefined : niva }));
    assert.deepEqual(saknas(spelbara(parkerad)), [namn]);
  }
});

test('listan har en film med nivå för varje handling som krävs och i varje stadium', () => {
  const finns = spelbara(lista);
  const alla = Object.entries(HANDLINGAR);
  assert.deepEqual(saknas(finns), []);
  assert.deepEqual(alla.filter(([, { kravs }]) => kravs).map(([namn]) => namn), ['vila', 'till-skon', 'dra-kort', 'ge-kort', 'vand-kort', 'samla-in']);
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
