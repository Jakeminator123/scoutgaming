import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Plats, Punkt } from '@scout/innehall-bord/format';
import { skomynning } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import type { Rorelse, Ruta } from '../format.ts';
import { flyttaKort } from '../harled.ts';
import { kvarHem, mellanBen, sokHemvag, utanforSkon } from '../hemvag.ts';
import { provaRorelse } from '../kontroll.ts';
import { helGiv, kallkort } from './provspar.ts';

const nara = (a: number, b: number): void => assert.ok(Math.abs(a - b) < 1e-9, `${a} är inte ${b}`);
const utanfor = utanforSkon(MATT);

/** Närmast mellan händernas punkter, och mellan höger hands punkter och skon. Punkterna räcker här och prövar inte benen. */
const luft = ({ R, L }: Ruta) => ({
  hand: Math.min(...R.p.flatMap((a) => L.p.map((b) => Math.hypot(...a.map((x, i) => x - b[i]!))))),
  sko: Math.min(...R.p.map(utanfor)),
});

/** Givens rutor efter landningen, med höger hand förd `ut` meter mot skon mitt på hemvägen. */
function motSkon(kalla: Rorelse, ut: number): Rorelse {
  const { frames } = kalla.spar;
  const [fran, sista] = [kalla.landning!, frames.length - 1];
  const nya = frames.map((ruta, n) => {
    if (n <= fran || n === sista) return ruta;
    const d = ut * Math.sin((Math.PI * (n - fran)) / (sista - fran));
    const flytta = ([x, y, z]: number[]): number[] => [x! + d, y!, z!];
    return { ...ruta, R: { ...ruta.R, w: flytta(ruta.R.w), p: ruta.R.p.map(flytta) } };
  });
  return { ...kalla, spar: { ...kalla.spar, frames: nya } };
}

test('avståndet mellan två ben: korsade, bredvid, ände mot ände och ett ben utan längd', () => {
  nara(mellanBen([-1, 0, 0], [1, 0, 0], [0, 0.2, -1], [0, 0.2, 1]), 0.2);
  nara(mellanBen([0, 0, 0], [1, 0, 0], [0.4, 0, 0.3], [2, 0, 0.3]), 0.3);
  nara(mellanBen([0, 0, 0], [1, 0, 0], [1.3, 0.4, 0], [2, 0.4, 0]), 0.5);
  nara(mellanBen([0, 0, 0], [1, 0, 0], [1.3, 0.4, 0], [1.3, 5, 0]), 0.5);
  nara(mellanBen([0, 0, 0], [0, 0, 0], [3, 4, 0], [3, 4, 1]), 5);
  nara(mellanBen([0, 0, 0], [1, 0, 0], [0.5, 0, 0], [0.5, 1, 0]), 0);
});

test('skon har rätt mått: noll på ytan, mindre än noll inuti och större utanför', () => {
  const { motDealern, motSpelarna, bak } = MATT.sko.fot;
  const mitt: Punkt = [(motDealern[0] + bak[0]) / 2, 0.04, (motDealern[2] + bak[2]) / 2 + 0.02];
  assert.ok(utanfor(mitt) < -0.01);
  // Måtten är avrundade till en tiondels millimeter, så hörnen ligger inte exakt på ytan.
  for (const horn of [motDealern, motSpelarna, bak, ...MATT.sko.framsida]) assert.ok(Math.abs(utanfor(horn)) < 0.0015, `${horn}`);
  const { mitt: mynning, ut } = skomynning(MATT);
  const framfor = (m: number): Punkt => [mynning[0] + ut[0] * m, mynning[1] + ut[1] * m, mynning[2] + ut[2] * m];
  // Kortet i mynningen ligger 1 mm innanför framsidan.
  nara(utanfor(framfor(0.031)), 0.03);
  nara(utanfor(mynning), -0.001);
  // Taket når hojdBak vid bakkanten.
  const tak = (over: number): number => utanfor([bak[0], MATT.sko.hojdBak + over, bak[2]]);
  assert.ok(Math.abs(tak(0)) < 0.001 && tak(0.02) > 0.018 && tak(0.02) <= 0.02);
  // Bakom skon, på var sida om den och ovanför den.
  for (const [x, y, z] of [[0.9, 0.05, -1.5], [0.6, 0.05, -1.7], [0.6, 0.05, -1.2], [0.6, 0.3, -1.45]] as const) {
    assert.ok(utanfor([x, y, z]) > 0.1, `${x} ${y} ${z}`);
  }
});

test('en fri väg hem får hela tiden på sig', () => {
  const { spar, landning } = helGiv(kallkort('P4H1C1'));
  const senast = spar.frames.length - 3;
  assert.equal(sokHemvag(spar.frames, [0.02, 0, 0], landning!, senast, MATT), senast);
  assert.deepEqual([landning! + 1, senast].map((n) => kvarHem(n, landning!, senast)), [1, 0]);
});

test('går handen hem nära skon tonas flytten bort fortare', () => {
  const kalla = motSkon(helGiv(kallkort('P1H1C1')), 0.3);
  const { frames } = kalla.spar;
  const [landning, senast] = [kalla.landning!, frames.length - 3];
  const flytt = [0.2, 0, -0.06];
  const med = (hemma: number) =>
    frames.flatMap((ruta, n) => {
      if (n <= landning) return [];
      const kvar = kvarHem(n, landning, hemma);
      return [luft({ ...ruta, R: { ...ruta.R, p: ruta.R.p.map((p) => p.map((x, i) => x + flytt[i]! * kvar)) } })];
    });
  const minst = (hemma: number, vad: 'hand' | 'sko') => Math.min(...med(hemma).map((l) => l[vad]));
  // Källan är själv fri, och den långsamma vägen hem är det inte. Annars prövar provet ingenting.
  assert.ok(Math.min(...frames.slice(landning + 1).map((r) => luft(r).sko)) > 0.02);
  assert.ok(minst(senast, 'sko') < 0.02);

  const hemma = sokHemvag(frames, flytt, landning, senast, MATT)!;
  assert.ok(hemma < senast && hemma >= landning + 9, `${hemma}`);
  assert.ok(minst(hemma, 'sko') >= 0.02 && minst(hemma, 'hand') >= 0.03);
});

test('ett flyttat kort går fritt från skon och vänster hand på vägen hem, eller nekas', () => {
  const mal = (hand: 2 | 4, plats: Plats = 1) => {
    const { lage } = kallkort(`P${plats}H${hand}C7`, 0);
    return { id: 'kort', version: 1, namn: 'Kortet', plats, hand, kort: 7, lage };
  };
  for (const ut of [0, 0.15, 0.3]) {
    const kalla = motSkon(helGiv(kallkort('P1H1C1')), ut);
    for (const hand of [2, 4] as const) {
      const ny = flyttaKort(kalla, mal(hand), MATT);
      assert.deepEqual(provaRorelse(ny), []);
      for (const ruta of ny.spar.frames.slice(ny.landning! + 1)) {
        const { hand: h, sko } = luft(ruta);
        assert.ok(h >= 0.03 && sko >= 0.02, `${ut}, hand ${hand}: ${h} och ${sko}`);
      }
    }
  }
  // Vänster hand ligger där kortet läggs. Då hjälper ingen tid.
  const giv = helGiv(kallkort('P1H1C1'));
  const vid = flyttaKort(giv, mal(4), MATT).spar.frames[giv.landning!]!.R;
  const frames = giv.spar.frames.map((r, n) => (n > giv.landning! && n < giv.landning! + 6 ? { ...r, L: { ...r.L, w: vid.w, p: vid.p } } : r));
  assert.throws(() => flyttaKort({ ...giv, spar: { ...giv.spar, frames } }, mal(4), MATT), /för nära skon eller vänster hand/);
});

test('går källan själv nära vänster hand räcker det att flytten inte för handen närmare', () => {
  const giv = helGiv(kallkort('P4H1C1'));
  const [landning, senast] = [giv.landning!, giv.spar.frames.length - 3];
  // Vänster hand är 1 cm från höger i varje ruta, åt skons håll.
  const bredvid = giv.spar.frames.map((r) => ({ ...r, L: { ...r.L, p: r.R.p.map(([x, y, z]) => [x!, y! + 0.01, z!]) } }));
  assert.equal(sokHemvag(bredvid, [0, -0.02, 0], landning, senast, MATT), senast);
  assert.equal(sokHemvag(bredvid, [0, 0.01, 0], landning, senast, MATT), null);
});
