import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HandNr, KortId, Plats } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { HANDER, kortplats } from '@scout/innehall-bord/platser';
import type { Rorelse, Ruta } from '../format.ts';
import { type Kortmal, baklanges, flyttaKort } from '../harled.ts';
import { provaRorelse } from '../kontroll.ts';
import { franForm, mjuk, skugga } from '../omvag.ts';
import { helGiv, kallkort, markerUt, overlapp } from './provspar.ts';

type Punkt = readonly number[];
const langd = (a: Punkt, b: Punkt): number => Math.hypot(...a.map((x, i) => x - b[i]!));
const nara = (a: number, b: number, hur = 1e-9): boolean => Math.abs(a - b) < hur;

function fryst<T>(v: T): T {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(fryst);
    Object.freeze(v);
  }
  return v;
}

function mal(id: KortId): Kortmal {
  const [, plats, hand, kort] = /^(?:P(\d)H(\d)|D)C(\d+)$/.exec(id)!;
  return {
    id: `kort-${id.toLowerCase()}`,
    version: 3,
    namn: `Kort till ${id}`,
    plats: plats ? (Number(plats) as Plats) : null,
    hand: hand ? (Number(hand) as HandNr) : null,
    kort: Number(kort),
    lage: kortplats(id),
  };
}

/** Rutan där källans kort byts mot nästa kort ur skon, eller rutan efter den sista. */
function bytet({ landning, spar: { frames } }: Rorelse): number {
  const n = frames.findIndex((r, i) => i > landning! && langd(r.card!.c, frames[landning!]!.card!.c) > 0.001);
  return n < 0 ? frames.length : n;
}

// Varje utskriven plats, hand och kort, ur platsens kort 1, med båda vägarna hem. Källan är fryst: ändras den kastar koden.
const FALL = Object.entries(HANDER).flatMap(([rad, { mitt }]) => {
  const forsta = kallkort(`${rad.slice(0, 2)}H1C1` as KortId);
  const kallor = [fryst(helGiv(forsta)), fryst(overlapp(forsta))];
  return mitt.flatMap((_, i) =>
    kallor.map((kalla) => {
      const m = mal(`${rad}C${i + 1}` as KortId);
      const ny = flyttaKort(kalla, m, MATT);
      return { vad: `${m.namn}, ${kalla.namn}`, kalla, m, ny, fore: kalla.spar.frames, efter: ny.spar.frames, landning: kalla.landning! };
    }),
  );
});

test('kortet ligger på målet från landningen till slutet, eller tills nästa kort tar över', () => {
  for (const { vad, kalla, m, efter, landning } of FALL) {
    const till = bytet(kalla);
    assert.equal(till === efter.length, kalla.id === 'prov-hel-giv', vad);
    for (let n = landning; n < till; n++) assert.deepEqual(efter[n]!.card!.c, m.lage.mitt, `${vad}, ruta ${n}`);
  }
});

test('första rutan, handbytet och sista rutan är exakt källans', () => {
  for (const { vad, kalla, m, fore, efter } of FALL) {
    const sista = fore.length - 1;
    for (const n of [0, kalla.handbyte ?? 0, sista]) {
      // I en hel giv ligger kortet kvar på sitt mål i sista rutan. Allt annat är källans.
      const facit = n === sista && kalla.handbyte ? { ...fore[n]!, card: { ...fore[n]!.card!, c: [...m.lage.mitt] } } : fore[n];
      assert.deepEqual(efter[n], facit, `${vad}, ruta ${n}`);
    }
    for (let n = 0; n < (kalla.handbyte ?? 0); n++) assert.deepEqual(efter[n], fore[n], `${vad}, ruta ${n}`);
  }
});

test('ankare, takt och handbyte ärvs, och rörelsen säger vad den är gjord ur', () => {
  const { kalla, m, ny } = FALL[0]!;
  const { lage: _, ...nytt } = m;
  assert.deepEqual(
    { ...ny, spar: null },
    { ...kalla, ...nytt, gjordUr: { rorelse: kalla.id, version: kalla.version, satt: 'flyttat kort' }, spar: null },
  );
  assert.deepEqual({ ...ny.spar, frames: null }, { ...kalla.spar, frames: null });
  for (const { vad, ny: en } of FALL) assert.deepEqual(provaRorelse(en), [], vad);
});

test('handen rör sig aldrig fortare än källan, flytten och omvägen kräver, och flytten försvinner på vägen hem', () => {
  let omvagar = 0;
  let fortare = 0;
  for (const { vad, kalla, m, fore, efter, landning } of FALL) {
    const start = kalla.handbyte ?? 0;
    const flytt = m.lage.mitt.map((x, i) => x - fore[landning]!.card!.c[i]!);
    const flyttat = efter.map((r, n) => r.R.w.map((x, i) => x - fore[n]!.R.w[i]!));
    // Det som blir över när den raka flytten är borträknad är omvägen.
    const omvag = flyttat.map((d, n) => (n > landning ? 0 : langd(d, flytt.map((x) => x * mjuk(n, start, landning)))));
    const storst = Math.max(...omvag);
    if (storst > 1e-9) omvagar++;
    const kvar = (n: number) => Math.hypot(...flyttat[n]!);
    // Flytten är borta två rutor före slutet, eller tidigare när handen annars går för nära skon eller vänster hand.
    const hemma = flyttat.findIndex((_, n) => n > landning && kvar(n) === 0);
    assert.ok(hemma <= fore.length - 3 && hemma >= landning + 9, `${vad}, hemma i ruta ${hemma}`);
    if (hemma < fore.length - 3) fortare++;
    for (let n = 1; n < fore.length; n++) {
      // En mjuk kurva är som brantast 1,5 gånger så brant som en rak. Omvägen har minst fyra rutor på sig.
      const span = n <= landning ? landning - start : hemma - landning - 1;
      const krav = (1.5 * Math.hypot(...flytt)) / span + (n <= landning ? 0.375 * storst : 0);
      const steg = langd(efter[n]!.R.w, efter[n - 1]!.R.w);
      assert.ok(steg <= langd(fore[n]!.R.w, fore[n - 1]!.R.w) + krav + 1e-9, `${vad}, ruta ${n}: ${steg}`);
      if (n <= landning) continue;
      if (n === landning + 1) assert.ok(nara(kvar(n), Math.hypot(...flytt)), `${vad}, handen släpper där kortet ligger`);
      else if (n < hemma) assert.ok(kvar(n) < kvar(n - 1), `${vad}, ruta ${n}: flytten minskar`);
      else assert.equal(kvar(n), 0, `${vad}, ruta ${n}`);
    }
  }
  assert.ok(omvagar > 0 && omvagar < FALL.length);
  assert.ok(fortare > 0 && fortare < FALL.length / 10, `${fortare}`);
});

test('kortet glider inte i handen, och armbågen följer halva vägen när armen når', () => {
  for (const { vad, fore, efter, landning } of FALL) {
    for (let n = 0; n <= landning; n++) {
      const [a, b] = [fore[n]!, efter[n]!];
      for (const finger of [4, 8, 12]) {
        const fran = (r: Ruta) => r.R.p[finger]!.map((x, i) => x - r.card!.c[i]!);
        assert.ok(langd(fran(a), fran(b)) < 1e-9, `${vad}, ruta ${n}, finger ${finger}`);
      }
      assert.deepEqual([b.card!.l, b.card!.n], [a.card!.l, a.card!.n]);
    }
    for (const [n, a] of fore.entries()) {
      const b = efter[n]!;
      if (langd(a.R.s, b.R.s) > 0) continue;
      for (const i of [0, 1, 2]) assert.ok(nara(b.R.e[i]! - a.R.e[i]!, (b.R.w[i]! - a.R.w[i]!) / 2), `${vad}, ruta ${n}`);
    }
  }
});

test('vänster hand, huvudet, blicken och nästa kort ur skon är källans', () => {
  for (const { vad, kalla, fore, efter } of FALL) {
    const till = bytet(kalla);
    for (const [n, a] of fore.entries()) {
      const b = efter[n]!;
      const utan = ({ R: _r, L: { s: _s, ...L }, card: _c, ...resten }: Ruta) => ({ L, ...resten });
      assert.deepEqual(utan(b), utan(a), `${vad}, ruta ${n}`);
      if (n >= till) assert.deepEqual(b.card, a.card, `${vad}, ruta ${n}`);
    }
  }
});

test('kortet går fritt från insatserna på hela vägen', () => {
  for (const { vad, m, efter } of FALL) {
    for (const [n, { card }] of efter.entries()) {
      const { horn, lagst } = skugga(card!, m.lage.skala, MATT);
      for (const [i, ring] of MATT.ringar.mitt.entries()) {
        if (i !== m.plats! - 1 && lagst >= 0.01) continue;
        assert.ok(franForm(ring[0], ring[2], horn) >= MATT.ringar.friRadie - 0.0005, `${vad}, ruta ${n}, ring ${i + 1}`);
      }
    }
  }
});

test('armen sträcks aldrig mer än i källan, och axlarna står lika långt från varandra', () => {
  let foljt = 0;
  for (const { vad, fore, efter } of FALL) {
    for (const [n, a] of fore.entries()) {
      const b = efter[n]!;
      assert.ok(langd(b.R.s, b.R.w) <= langd(a.R.s, a.R.w) + 1e-8, `${vad}, ruta ${n}`);
      assert.ok(nara(langd(b.R.s, b.L.s), langd(a.R.s, a.L.s)), `${vad}, ruta ${n}`);
      if (langd(a.R.s, b.R.s) > 0) foljt++;
    }
  }
  assert.ok(foljt > 0);
});

test('dealerns kort 4 ur kort 3, utan plats och hand', () => {
  for (const gor of [helGiv, overlapp]) {
    const ny = flyttaKort(fryst(gor(kallkort('DC3'))), mal('DC4'), MATT);
    assert.deepEqual([ny.plats, ny.hand, ny.kort], [null, null, 4]);
    assert.deepEqual(ny.spar.frames[ny.landning!]!.card!.c, kortplats('DC4').mitt);
  }
});

test('kortet behåller sin höjd över filten', () => {
  const k = kallkort('P4H1C1');
  const hogre = helGiv({ ...k, lage: { ...k.lage, mitt: [k.lage.mitt[0], 0.00015, k.lage.mitt[2]] } });
  const ny = flyttaKort(hogre, mal('P4H1C2'), MATT);
  const [x, , z] = kortplats('P4H1C2').mitt;
  assert.deepEqual(ny.spar.frames.at(-1)!.card!.c, [x, hogre.spar.frames.at(-1)!.card!.c[1], z]);
});

/** Källan med höger hand och kortet lyfta 2 cm mitt emellan handbytet och landningen, som när någon har justerat den. */
function justerad(kalla: Rorelse): Rorelse {
  const [start, landning] = [kalla.handbyte ?? 0, kalla.landning!];
  const mitt = (start + landning) / 2;
  const lyft = (p: Punkt, hur: number) => [p[0]!, p[1]! + hur, p[2]!];
  const frames = kalla.spar.frames.map((ruta, n): Ruta => {
    const hur = 0.02 * mjuk(n, start, mitt) * (1 - mjuk(n, mitt, landning));
    if (n <= start || n >= landning) return ruta;
    const { R, card } = ruta;
    return { ...ruta, R: { ...R, w: lyft(R.w, hur), p: R.p.map((p) => lyft(p, hur)) }, card: { ...card!, c: lyft(card!.c, hur) } };
  });
  const tid = mitt / kalla.bilderPerSekund;
  const varar = (landning - start) / 2 / kalla.bilderPerSekund;
  return {
    ...kalla,
    id: `${kalla.id}-justerad`,
    version: 5,
    namn: `${kalla.namn}, justerad`,
    gjordUr: { rorelse: kalla.id, version: 1, satt: 'justerad', andringar: [{ del: 'hand', sida: 'R', tid, varar, flytt: [0, 0.02, 0], huvud: false }] },
    spar: { ...kalla.spar, frames },
  };
}

test('ett kort ur en justerad källa får samma rutor som ur samma spår utan ursprung, och pekar på den justerade', () => {
  for (const gor of [helGiv, overlapp]) {
    const inspelad = gor(kallkort('P2H1C1'));
    const kalla = fryst(justerad(inspelad));
    assert.deepEqual(provaRorelse(kalla), []);
    const m = mal('P2H1C2');
    const ny = flyttaKort(kalla, m, MATT);
    assert.deepEqual(ny.spar, flyttaKort({ ...kalla, gjordUr: null }, m, MATT).spar, kalla.namn);
    // Justeringen följer med: mitt i rörelsen är handen 2 cm högre än när kortet flyttas ur den inspelade.
    const mitt = ((kalla.handbyte ?? 0) + kalla.landning!) / 2;
    const [med, utan] = [ny, flyttaKort(inspelad, m, MATT)].map((r) => r.spar.frames[mitt]!.R.w[1]!);
    assert.ok(nara(med! - utan!, 0.02), `${kalla.namn}: ${med! - utan!}`);
    for (let n = ny.landning!; n < bytet(kalla); n++) assert.deepEqual(ny.spar.frames[n]!.card!.c, m.lage.mitt, `${kalla.namn}, ruta ${n}`);
    // Receptet ligger kvar i den justerade och följer inte med.
    assert.deepEqual(ny.gjordUr, { rorelse: kalla.id, version: 5, satt: 'flyttat kort' });
    assert.deepEqual(provaRorelse(ny), []);
  }
});

/** Spåret med en dold ruta, där kortet är utbytt mot `card`. Allt annat är likadant. */
function medDold(kalla: Rorelse, dold: number, card: Ruta['card']): Rorelse {
  const frames = kalla.spar.frames.map((ruta, n) => (n === dold ? { ...ruta, card } : ruta));
  return fryst({ ...kalla, spar: { ...kalla.spar, frames, synligt: frames.map((_, n) => n !== dold) } });
}

test('ett dolt kort ändrar aldrig de synliga korten eller handen, och nekar aldrig flytten', () => {
  const m = mal('P2H1C2');
  for (const gor of [helGiv, overlapp]) {
    const kalla = gor(kallkort('P2H1C1'));
    const landning = kalla.landning!;
    const { frames } = kalla.spar;
    const lagt = frames[landning]!.card!;
    for (const dold of frames.keys()) {
      if (dold === landning) continue;
      const facit = flyttaKort(medDold(kalla, dold, frames[dold]!.card), m, MATT).spar.frames;
      // Nästa kort i skon, ett kort på platsens egen insats, ett kort lite vid sidan av det lagda, och inget alls.
      const korten = [frames[0]!.card!, { ...lagt, c: [...MATT.ringar.mitt[1]!] }, { ...lagt, c: lagt.c.map((x) => x + 0.01) }, null];
      for (const [i, card] of korten.entries()) {
        const vad = `${kalla.namn}, dold ruta ${dold}, kort ${i + 1}`;
        const andrad = medDold(kalla, dold, card);
        assert.deepEqual(provaRorelse(andrad), [], vad);
        const ny = flyttaKort(andrad, m, MATT);
        assert.deepEqual(provaRorelse(ny), [], vad);
        for (const [n, ruta] of ny.spar.frames.entries()) {
          assert.deepEqual(n === dold ? { ...ruta, card: null } : ruta, n === dold ? { ...facit[n]!, card: null } : facit[n], `${vad}, ruta ${n}`);
        }
      }
    }
    // Syns inte kortet när det landar finns inget kort att flytta.
    const olandat = medDold(kalla, landning, lagt);
    assert.throws(() => flyttaKort(olandat, m, MATT), /ger inget kort/);
  }
});

test('ett flyttat kort nekas med en mening', () => {
  const giv = helGiv(kallkort('P2H1C1'));
  const m = mal('P2H1C2');
  const nekas = (kalla: Rorelse, till: Kortmal, varfor: RegExp, matt = MATT) => assert.throws(() => flyttaKort(kalla, till, matt), varfor);
  const vridet = (grader: number): Kortmal => ({ ...m, lage: { ...m.lage, vridning: m.lage.vridning + grader } });
  nekas(flyttaKort(giv, m, MATT), mal('P2H1C3'), /själv framräknad/);
  nekas(flyttaKort(justerad(giv), m, MATT), mal('P2H1C3'), /själv framräknad/);
  nekas({ ...giv, gjordUr: { rorelse: giv.id, version: 1, satt: 'baklänges' } }, m, /själv framräknad/);
  nekas({ ...giv, landning: null }, m, /ligger på bordet/);
  nekas(markerUt(2), m, /ger inget kort/);
  nekas(giv, m, /annan form/, { ...MATT, form: 'rakt' });
  nekas(giv, mal('P3H1C2'), /vridet 16\.1 grader/);
  nekas(giv, vridet(0.6), /vridet 0\.6 grader/);
  nekas(giv, vridet(-0.6), /vridet 0\.6 grader/);
  for (const grader of [0.4, -0.4, 180]) assert.ok(flyttaKort(giv, vridet(grader), MATT));
  nekas({ ...giv, spar: { ...giv.spar, frames: giv.spar.frames.slice(0, giv.landning! + 3) } }, m, /för få rutor/);
  nekas({ ...giv, handbyte: giv.landning }, m, /för få rutor/);
  nekas(giv, { ...m, lage: { ...m.lage, mitt: MATT.ringar.mitt[1]! } }, /över en insats/);
});

test('en hel giv utan handbyte nekas, också dealerns kort 2 som vänster hand lägger', () => {
  const varfor = /säger inte i vilken ruta kortet går över till höger hand/;
  const utan = (kalla: Rorelse): Rorelse => ({ ...kalla, handbyte: null });
  assert.throws(() => flyttaKort(utan(helGiv(kallkort('P1H1C1'))), mal('P1H2C1'), MATT), varfor);
  const andra = utan(helGiv(kallkort('DC2')));
  assert.deepEqual(provaRorelse(andra), []);
  assert.throws(() => flyttaKort(andra, mal('DC4'), MATT), varfor);
  // Säger spåret inte när kortet lämnar skon går det inte att veta att det är ett överlapp.
  const { leavesShoe: _, ...spar } = overlapp(kallkort('P1H1C1')).spar;
  assert.throws(() => flyttaKort({ ...overlapp(kallkort('P1H1C1')), spar }, mal('P1H2C1'), MATT), varfor);
});

test('baklänges: rutorna, ankarna och riktningen är omvända, och markern ligger still till och med sin ruta', () => {
  const grund = markerUt(5);
  const ut = fryst({
    ...grund,
    till: { namn: 'A2', version: 'a2-prov' },
    spar: { ...grund.spar, synligt: grund.spar.frames.map((_, n) => n >= 10) },
  });
  const inat = baklanges(ut, { id: 'marker-in', version: 4, namn: 'Marker in' });
  assert.deepEqual([inat.id, inat.version, inat.namn, inat.riktning], ['marker-in', 4, 'Marker in', 'in']);
  assert.deepEqual([inat.fran, inat.till], [ut.till, ut.fran]);
  assert.deepEqual(inat.gjordUr, { rorelse: ut.id, version: ut.version, satt: 'baklänges' });
  assert.deepEqual(inat.spar.frames, ut.spar.frames.toReversed());
  assert.deepEqual(inat.spar.synligt, ut.spar.synligt!.toReversed());

  assert.deepEqual(provaRorelse(inat), []);

  const marker = (n: number) => inat.spar.frames[n]!.bord![0]!.c;
  for (let n = 0; n <= inat.landning!; n++) assert.deepEqual(marker(n), MATT.ringar.mitt[4], `ruta ${n}`);
  assert.notDeepEqual(marker(inat.landning! + 1), marker(inat.landning!));

  const igen = baklanges({ ...inat, gjordUr: null, riktning: 'ut' }, ut);
  assert.deepEqual([igen.spar, igen.landning, igen.fran, igen.till], [ut.spar, ut.landning, ut.fran, ut.till]);
});

test('baklänges nekas med en mening', () => {
  const ny = { id: 'marker-in', version: 1, namn: 'Marker in' };
  const ut = markerUt(1);
  assert.throws(() => baklanges(baklanges(ut, ny), ny), /själv framräknad/);
  const recept = [{ del: 'blick', sida: null, tid: 0.5, varar: 0.2, flytt: [0, 0.1, 0], huvud: true }] as const;
  const kalla: Rorelse = { ...ut, gjordUr: { rorelse: ut.id, version: 1, satt: 'justerad', andringar: recept } };
  assert.deepEqual(provaRorelse(kalla), []);
  assert.throws(() => baklanges(kalla, ny), /själv framräknad/);
  assert.throws(() => baklanges({ ...ut, gjordUr: { rorelse: ut.id, version: 1, satt: 'flyttat kort' } }, ny), /själv framräknad/);
  assert.throws(() => baklanges({ ...ut, landning: null }, ny), /ligger på bordet/);
  assert.throws(() => baklanges({ ...ut, riktning: 'in' }, ny), /går inte ut/);
  assert.throws(() => baklanges(helGiv(kallkort('P1H1C1')), ny), /går inte ut/);
});
