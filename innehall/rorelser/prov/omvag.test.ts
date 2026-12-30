import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bordsmatt, Punkt } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { type Vagkrav, type Vagruta, franForm, skugga, sokOmvag } from '../omvag.ts';

/** Ett bord med en ring mitt i vägen, och en bortanför målet. */
const RING: Punkt = [0, 0, 0];
const matt: Bordsmatt = { ...MATT, ringar: { friRadie: 0.039, mitt: [RING, [0.6, 0, 0]] } };
const LANDNING = 20;

/** Ett plant kort som glider rakt längs x, från 0,3 meter på ena sidan om ringen till 0,3 på andra. `z` är hur långt vid sidan. */
function rakt(z: number, hojd = 0): Vagruta[] {
  return Array.from({ length: LANDNING + 1 }, (_, n) => {
    const x = -0.3 + (0.6 * n) / LANDNING;
    return { kort: { c: [x, n === LANDNING ? 0 : hojd, z], l: [0, 0, 1], n: [0, 1, 0] }, handled: [x - 0.1, 0.05, z] };
  });
}
const krav = (mer: Partial<Vagkrav> = {}): Vagkrav => ({ start: 0, skala: 1, egen: 0, matt, ...mer });

/** Kortaste avståndet mellan kortet och ringens mitt på hela vägen. */
function narmast(bana: readonly Vagruta[], omvag: readonly (readonly [number, number])[], skala = 1): number {
  const avstand = bana.map(({ kort }, n) => {
    const [dx, dz] = omvag[n]!;
    const { c, l, n: normal } = kort!;
    return franForm(RING[0], RING[2], skugga({ c: [c[0]! + dx, c[1]!, c[2]! + dz], l, n: normal }, skala, matt).horn);
  });
  return Math.min(...avstand);
}
const storst = (omvag: readonly (readonly [number, number])[]) => Math.max(...omvag.map((d) => Math.hypot(...d)));

test('avståndet till ett kort: utanför kanten, utanför hörnet och noll inuti', () => {
  const { horn, lagst } = skugga({ c: [0, 0.02, 0], l: [0, 0, 1], n: [0, 1, 0] }, 1, MATT);
  assert.ok(Math.abs(franForm(0.0315 + 0.01, 0, horn) - 0.01) < 1e-9);
  assert.ok(Math.abs(franForm(0.0315 + 0.003, 0.044 + 0.004, horn) - 0.005) < 1e-9);
  assert.equal(franForm(0.02, 0.03, horn), 0);
  assert.ok(Math.abs(lagst - (0.02 - MATT.kort.tjocklek / 2)) < 1e-9);
  // Ett kort på högkant når en halv långsida ned och syns uppifrån som ett streck.
  const rest = skugga({ c: [0, 0.1, 0], l: [0, 1, 0], n: [0, 0, 1] }, 0.6, MATT);
  assert.ok(Math.abs(rest.lagst - (0.1 - (0.6 * MATT.kort.hojd) / 2 - MATT.kort.tjocklek / 2)) < 1e-9);
  assert.ok(Math.abs(franForm(0, 0.01, rest.horn) - 0.01) < 1e-9);
});

test('en väg utan hinder får ingen omväg', () => {
  const omvag = sokOmvag(rakt(0.2), krav())!;
  assert.equal(omvag.length, LANDNING + 1);
  assert.equal(storst(omvag), 0);
});

test('en ring i vägen ger en mjuk omväg som är noll vid handbytet och vid landningen', () => {
  const bana = rakt(0.03);
  assert.equal(narmast(bana, bana.map(() => [0, 0])), 0);
  const start = 3;
  const omvag = sokOmvag(bana, krav({ start }))!;
  assert.ok(narmast(bana, omvag) >= matt.ringar.friRadie - 0.0005);
  for (const n of [0, 1, 2, start, LANDNING]) assert.deepEqual(omvag[n]!.map(Math.abs), [0, 0], `ruta ${n}`);
  // Kortet behöver 53 mm åt sidan vid ringen. Fyra millimeter mindre räcker inte.
  assert.ok(storst(omvag) >= 0.052);
  const mindre = omvag.map(([x, z]) => [x, z].map((d) => d * (1 - 0.004 / storst(omvag))) as [number, number]);
  assert.ok(narmast(bana, mindre) < matt.ringar.friRadie - 0.0005);
});

test('omvägen bromsar in: det sista steget före landningen är en liten del av den', () => {
  // Ringen ligger nära målet, så omvägen vill vara som störst så sent som möjligt.
  let provade = 0;
  for (let x = 0.05; x <= 0.25; x += 0.01) {
    const nara: Bordsmatt = { ...matt, ringar: { ...matt.ringar, mitt: [[x, 0, 0], [0.9, 0, 0]] } };
    const omvag = sokOmvag(rakt(0.06), krav({ matt: nara }));
    if (!omvag || storst(omvag) === 0) continue;
    provade++;
    const steg = Math.hypot(...omvag[LANDNING - 1]!);
    assert.ok(steg <= 0.2 * storst(omvag), `ring vid ${x.toFixed(2)}: ${steg} av ${storst(omvag)}`);
  }
  assert.ok(provade > 5);
});

test('ett mindre kort får en mindre omväg', () => {
  const bana = rakt(0.03);
  const litet = sokOmvag(bana, krav({ skala: 0.6 }))!;
  assert.ok(narmast(bana, litet, 0.6) >= matt.ringar.friRadie - 0.0005);
  assert.ok(storst(litet) < storst(sokOmvag(bana, krav())!));
});

test('en annan plats ring får passeras över 10 mm, men aldrig den egna', () => {
  const hogt = rakt(0.03, 0.02);
  assert.equal(storst(sokOmvag(hogt, krav({ egen: null }))!), 0);
  assert.equal(storst(sokOmvag(hogt, krav({ egen: 1 }))!), 0);
  assert.ok(storst(sokOmvag(hogt, krav())!) > 0);
  assert.ok(storst(sokOmvag(rakt(0.03, 0.005), krav({ egen: null }))!) > 0);
});

test('ett mål på en ring, och en ring vid handbytet, går inte att gå runt', () => {
  const till = rakt(0).map((ruta, n): Vagruta => (n === LANDNING ? { ...ruta, kort: { ...ruta.kort!, c: [0.02, 0, 0] } } : ruta));
  assert.equal(sokOmvag(till, krav()), null);
  // Mitt över ringen i ruta 10.
  assert.equal(sokOmvag(rakt(0.03), krav({ start: 10 })), null);
});

test('en halv millimeter får brista, en hel får inte', () => {
  const vidSidan = (glipa: number) => rakt(MATT.kort.hojd / 2 + matt.ringar.friRadie - glipa);
  assert.equal(storst(sokOmvag(vidSidan(0.0004), krav())!), 0);
  assert.ok(storst(sokOmvag(vidSidan(0.001), krav())!) > 0);
});
