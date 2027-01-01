import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bordsmatt } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import type { Andring, Arm, Rorelse, Ruta, Spelkort } from '../format.ts';
import { greppen } from '../grepp.ts';
import { handgrans } from '../handgrans.ts';
import { baklanges, flyttaKort } from '../harled.ts';
import { franSkon as benTillSkon, mellanHanderna, utanforSkon } from '../hemvag.ts';
import { frihet, justera, strackt, toning } from '../justera.ts';
import { provaRorelse } from '../kontroll.ts';
import { franForm, mjuk, skugga } from '../omvag.ts';
import { helGiv, kallkort, markerUt, overlapp } from './provspar.ts';

type Punkt = readonly number[];
type Tre = readonly [number, number, number];
type Sida = 'R' | 'L';
const minus = (a: Punkt, b: Punkt): number[] => a.map((x, i) => x - b[i]!);
const plus = (a: Punkt, b: Punkt): number[] => a.map((x, i) => x + b[i]!);
const langd = (a: Punkt, b: Punkt): number => Math.hypot(...minus(a, b));
const nara = (a: number, b: number, vad: string, hur = 1e-9): void => assert.ok(Math.abs(a - b) < hur, `${vad}: ${a} är inte ${b}`);

function fryst<T>(v: T): T {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(fryst);
    Object.freeze(v);
  }
  return v;
}

const NY = { id: 'justerad', version: 7, namn: 'Justerad' };
const FPS = 30;
/** Rutan `n` flyttas `flytt`. En sida ger en arm, och ingen sida blicken. */
const vid = (n: number, flytt: Tre, mer: Partial<Andring> = {}): Andring => ({
  del: 'hand', sida: 'R', tid: n / FPS, varar: 0.2, flytt, huvud: false, ...mer,
});
const blick = (n: number, flytt: Tre, huvud: boolean): Andring => vid(n, flytt, { del: 'blick', sida: null, huvud });
const gor = (kalla: Rorelse, ...andringar: Andring[]): Rorelse => justera(kalla, andringar, NY, MATT);

const medRutor = (kalla: Rorelse, en: (ruta: Ruta, n: number) => Ruta): Rorelse => ({
  ...kalla,
  spar: { ...kalla.spar, frames: kalla.spar.frames.map(en) },
});
const armTill = (arm: Arm, d: Punkt): Arm => ({ ...arm, w: plus(arm.w, d), p: arm.p.map((p) => plus(p, d)), e: plus(arm.e, d.map((x) => x / 2)) });

/** Dealerns kort 2: vänster hand bär kortet hela vägen och går sedan hem, och höger hand ligger stilla. */
function kortTva(): Rorelse {
  const giv = helGiv(kallkort('DC2'));
  const { frames } = giv.spar;
  const landar = giv.landning!;
  const bytet = frames[giv.handbyte!]!;
  const vidKortet = (n: number): number[] => plus(frames[n]!.card!.c, minus(bytet.L.w, bytet.card!.c));
  const ny = medRutor(giv, (ruta, n) => {
    const vart = n <= giv.handbyte! ? ruta.L.w : n <= landar ? vidKortet(n) : vidKortet(landar).map((x, i) => x + (frames.at(-1)!.L.w[i]! - x) * mjuk(n, landar, frames.length - 1));
    return { ...ruta, R: frames[0]!.R, L: armTill(ruta.L, minus(vart, ruta.L.w)) };
  });
  return { ...ny, id: 'prov-kort-tva', namn: 'Dealerns kort 2', handbyte: null };
}

const GIV = fryst(helGiv(kallkort('P4H1C1')));
const OVER = fryst(overlapp(kallkort('P4H1C1')));
const TVA = fryst(kortTva());
const UT = fryst(markerUt(4));
const IN = fryst(baklanges(UT, { id: 'prov-marker-in', version: 1, namn: 'Marker in' }));
const ALLA = [GIV, OVER, TVA, UT, IN];

const rutor = (r: Rorelse): readonly Ruta[] => r.spar.frames;
/** Hur långt handen har flyttats i varje ruta. */
const vagen = (kalla: Rorelse, ny: Rorelse, sida: Sida): number[] => rutor(ny).map((r, n) => langd(r[sida].w, rutor(kalla)[n]![sida].w));

test('toningen är 1 vid tiden, 0 efter den begärda längden, och aldrig kortare än 0,2 sekunder', () => {
  const a = { ...vid(0, [0, 0, 0]), tid: 1, varar: 0.5 };
  assert.deepEqual([0.4, 0.5, 0.75, 1, 1.25, 1.5, 1.6].map((t) => toning(a, t)), [0, 0, 0.5, 1, 0.5, 0, 0]);
  const kort = { ...a, varar: 0.01 };
  nara(toning(kort, 1.1), 0.5, 'halva kortaste tiden');
  assert.ok(toning(kort, 1.19) > 0 && toning(kort, 1.21) === 0);
});

test('ändras ingen ruta är svaret källan själv, med samma JSON', () => {
  for (const kalla of ALLA) {
    const fore = JSON.stringify(kalla);
    const sist = rutor(kalla).length - 1;
    const upp: Tre = [0, 0.03, 0];
    const recept: Andring[][] = [
      [],
      [vid(12, [0, 0, 0]), blick(12, [0, 0, 0], true)],
      // Mindre än en tiondels millimeter är inget.
      [vid(35, [0, 0.00005, 0], { sida: 'L' })],
      // Två som tar ut varandra.
      [vid(8, upp, { sida: 'L' }), vid(8, [0, -0.03, 0], { sida: 'L' })],
      // Rutan ligger fast, så inte heller rutorna bredvid får röra sig.
      ...[0, sist].flatMap((n) => [[vid(n, upp)], [vid(n, upp, { del: 'armbage', sida: 'L' })], [blick(n, upp, true)]]),
    ];
    for (const r of recept) {
      const ny = gor(kalla, ...r);
      assert.equal(ny, kalla, `${kalla.namn}, ${JSON.stringify(r)}`);
      assert.equal(JSON.stringify(ny), fore);
    }
  }
  for (const n of [GIV.spar.leavesShoe!, GIV.handbyte!]) assert.equal(gor(GIV, vid(n, [0, 0.03, 0], { sida: 'L' })), GIV);
  for (const n of [GIV.handbyte!, GIV.landning!]) assert.equal(gor(GIV, vid(n, [0, 0.03, 0])), GIV);
  assert.equal(gor(GIV, blick(GIV.handbyte!, [0.1, 0, 0], false)), GIV);
});

test('varje slag av rörelse går att spara, källan är orörd, och rutor utanför toningen är källans tal för tal', () => {
  const fall: [Rorelse, number, Sida][] = [[GIV, 33, 'R'], [GIV, 14, 'L'], [GIV, 58, 'R'], [OVER, 12, 'R'], [OVER, 39, 'L'], [TVA, 30, 'L'], [TVA, 58, 'L'], [UT, 4, 'R'], [UT, 58, 'R'], [IN, 14, 'R']];
  for (const [kalla, n, sida] of fall) {
    const vad = `${kalla.namn}, ruta ${n}, ${sida}`;
    const recept = [vid(n, [0, 0.03, 0], { sida }), vid(n, [0, 0.01, 0], { sida, del: 'armbage' }), blick(n, [0.05, 0, 0], true)];
    const ny = gor(kalla, ...recept);
    assert.deepEqual(provaRorelse(ny), [], vad);
    assert.deepEqual({ ...ny, spar: null }, {
      ...kalla, ...NY, spar: null,
      gjordUr: { rorelse: kalla.id, version: kalla.version, satt: 'justerad', andringar: recept },
    });
    assert.deepEqual({ ...ny.spar, frames: null }, { ...kalla.spar, frames: null }, vad);
    const vag = vagen(kalla, ny, sida);
    assert.ok(vag[n]! > 0.01, `${vad}: ${vag[n]}`);
    for (const [i, ruta] of rutor(ny).entries()) {
      if (Math.abs(i - n) >= 6) assert.deepEqual(ruta, rutor(kalla)[i], `${vad}, ruta ${i}`);
      // Bara den arm som ändras rör sig, och markern står kvar.
      const annan = sida === 'R' ? 'L' : 'R';
      assert.deepEqual([ruta[annan].w, ruta[annan].p, ruta.bord], [rutor(kalla)[i]![annan].w, rutor(kalla)[i]![annan].p, rutor(kalla)[i]!.bord], vad);
    }
    // Det nya delar inget med källan, så att ingen av dem kan ändras genom den andra.
    assert.notEqual(rutor(ny)[0], rutor(kalla)[0]);
  }
});

test('friheten är noll i ändarna, handbytet och landningen, och en ändring rör precis de rutor där den inte är noll', () => {
  for (const kalla of ALLA) {
    const fri = frihet(kalla, MATT);
    for (const n of [0, rutor(kalla).length - 1, kalla.handbyte]) if (n !== null) assert.deepEqual([fri.R[n], fri.L[n], fri.blick[n]], [0, 0, 0], `${kalla.namn}, ruta ${n}`);
    assert.equal(fri[kalla === TVA ? 'L' : 'R'][kalla.landning!], 0, kalla.namn);
    // I markerns rörelser ligger vänster hand så nära höger att den inte går att flytta alls, fast den är fri.
    for (const vad of kalla.riktning ? (['R', 'blick'] as const) : (['R', 'L', 'blick'] as const)) {
      const mest = fri[vad].indexOf(Math.max(...fri[vad]));
      const andring = vad === 'blick' ? blick(mest, [0.05, 0, 0], true) : vid(mest, [0, 0.005, 0], { sida: vad });
      // Så lång toning att den räcker över hela rörelsen: då är det bara friheten som håller en ruta stilla.
      const ny = gor(kalla, { ...andring, varar: 100 });
      assert.deepEqual(rutor(ny).map((ruta, n) => JSON.stringify(ruta) !== JSON.stringify(rutor(kalla)[n])), fri[vad].map((del) => del > 0), `${kalla.namn}, ${vad}`);
    }
  }
});

test('armen är sträckt när den tog slut, men inte när filten tog emot eller när draget gick', () => {
  const svar = (n: number, flytt: Tre) => strackt(GIV, gor(GIV, vid(n, flytt)), 'R');
  assert.deepEqual([svar(33, [0, 0.9, 0]), svar(59, [0, 0.9, 0]), svar(59, [0, -0.3, 0]), svar(33, [0, 0.03, 0]), strackt(GIV, GIV, 'R')], [true, true, false, false, false]);
});

// Där armen ligger fast: ändarna, handbytet, skon, och så länge handen är vid ett kort eller en marker som den inte bär.
const FASTA: [Rorelse, Sida, number[]][] = [
  [GIV, 'R', [0, 22, 44, 45, 46, 47, 70]],
  [GIV, 'L', [0, 8, 22, 70]],
  [OVER, 'R', [0, 22, 23, 24, 46]],
  [OVER, 'L', [0, 31, 32, 46]],
  [TVA, 'L', [0, 8, 44, 45, 46, 70]],
  [UT, 'R', [0, 14, 20, 30, 40, 46, 47, 72]],
  [IN, 'R', [0, 25, 26, 40, 58, 72]],
];

test('varje fast ruta är källans vilken tid det än gäller, och rutorna emellan går att flytta', () => {
  for (const [kalla, sida, fasta] of FASTA) {
    const tider = rutor(kalla).flatMap((_, n) => (n % 3 === 0 ? [n] : []));
    const fria = tider.map((n) => {
      const ny = gor(kalla, vid(n, [0, 0.03, 0], { sida, varar: 1 }), vid(n, [0, 0.02, 0], { sida, del: 'armbage', varar: 1 }));
      for (const f of fasta) assert.deepEqual(rutor(ny)[f]![sida], rutor(kalla)[f]![sida], `${kalla.namn}, ${sida}, tid ${n}, ruta ${f}`);
      return vagen(kalla, ny, sida)[n]!;
    });
    assert.ok(Math.max(...fria) > 0.029, `${kalla.namn}, ${sida}: ${Math.max(...fria)}`);
  }
  for (const kalla of [GIV, OVER]) {
    for (const n of rutor(kalla).keys()) {
      const ny = gor(kalla, blick(n, [0.1, 0, 0], true));
      for (const f of [0, kalla.handbyte ?? 0, rutor(kalla).length - 1]) assert.deepEqual(rutor(ny)[f], rutor(kalla)[f]);
    }
    // Blicken ligger inte fast i landningen.
    const l = kalla.landning!;
    nara(rutor(gor(kalla, blick(l, [0.1, 0, 0], true)))[l]!.g[0]! - rutor(kalla)[l]!.g[0]!, 0.1, kalla.namn);
  }
});

test('kortet följer handen som bär det utan att glida, och bara den', () => {
  const bar: [Rorelse, Sida, number][] = [[GIV, 'R', 33], [GIV, 'L', 14], [OVER, 'R', 12], [OVER, 'L', 39], [TVA, 'L', 30]];
  for (const [kalla, sida, n] of bar) {
    const ny = gor(kalla, vid(n, [0.01, 0.03, 0], { sida }));
    const fran = (r: Ruta) => minus(r[sida].p[8]!, r.card!.c);
    for (const [i, ruta] of rutor(ny).entries()) nara(langd(fran(ruta), fran(rutor(kalla)[i]!)), 0, `${kalla.namn}, ${sida}, ruta ${i}`);
    assert.ok(langd(rutor(ny)[n]!.card!.c, rutor(kalla)[n]!.card!.c) > 0.02, kalla.namn);
  }
  const fri: [Rorelse, Sida, number][] = [[GIV, 'L', 33], [GIV, 'R', 14], [GIV, 'R', 58], [OVER, 'L', 12], [OVER, 'R', 35], [TVA, 'R', 30], [TVA, 'L', 58], [UT, 'L', 14]];
  for (const [kalla, sida, n] of fri) {
    const ny = gor(kalla, vid(n, [0, 0.03, 0], { sida }));
    assert.ok(vagen(kalla, ny, sida)[n]! > 0.02, `${kalla.namn}, ${sida}`);
    assert.deepEqual(rutor(ny).map((r) => r.card), rutor(kalla).map((r) => r.card), `${kalla.namn}, ${sida}`);
  }
});

/** Källan med höger hands pekfinger i en punkt i ruta 30, och resten av handen högt ovanför. */
const pekar = (kalla: Rorelse, punkt: Punkt): Rorelse =>
  medRutor(kalla, (ruta, n) => (n === 30 ? { ...ruta, R: { ...ruta.R, p: ruta.R.p.map((p, i) => (i === 8 ? [...punkt] : [p[0]!, 0.3, p[2]!])) } } : ruta));

test('en hand rör ett kort eller en marker inom 15 mm från ytan, räknat i sakens egna mått', () => {
  const fast = (kalla: Rorelse, sida: Sida = 'R') => greppen(kalla, MATT).fri[sida][30] === 0;
  const { kort, marker } = MATT;
  // Kortet ligger platt med långsidan längs x.
  const c = [0.1, 0.1, -1.2];
  const card = { c, l: [1, 0, 0], n: [0, 1, 0] };
  const medKort = medRutor({ ...UT, landning: null, riktning: null }, (r) => ({ ...r, card, bord: [] }));
  const sak = (mer: object) => medRutor(medKort, (r) => ({ ...r, card: null, bord: [{ slag: 'marker', antal: 10, c, ...mer }] }));
  const fall: [string, Rorelse, Tre][] = [
    ['långsidan', medKort, [kort.hojd / 2, 0, 0]],
    ['kortsidan', medKort, [0, 0, kort.bredd / 2]],
    ['ytan', medKort, [0, kort.tjocklek / 2, 0]],
    ['markerns kant', sak({}), [0, 0, marker.radie]],
    ['stapelns topp', sak({}), [0, 10 * marker.hojd, 0]],
    ['buntens långsida', sak({ slag: 'kortbunt', yaw: Math.PI / 2 }), [kort.hojd / 2, 0, 0]],
    ['buntens topp', sak({ slag: 'kortbunt', antal: 40 }), [0, 40 * kort.tjocklek, 0]],
  ];
  for (const [vad, kalla, ytan] of fall) {
    const ut = (luft: number) => plus(plus(c, ytan), ytan.map((x) => (x > 0 ? luft : 0)));
    assert.ok(fast(pekar(kalla, ut(0.014))), `${vad}, 14 mm`);
    assert.ok(!fast(pekar(kalla, ut(0.016))), `${vad}, 16 mm`);
  }
  assert.ok(fast(pekar(sak({}), plus(c, [0, -0.014, 0]))) && !fast(pekar(sak({}), plus(c, [0, -0.016, 0]))), 'under markern');
  // Ett kort som inte syns finns inte.
  const osynligt = { ...medKort, spar: { ...medKort.spar, synligt: rutor(medKort).map(() => false) } };
  assert.ok(!fast(pekar(osynligt, c)));
});

test('rör båda händerna kortet ligger båda fast, också den som bär det', () => {
  const vidKortet = medRutor(GIV, (ruta, n) => (n === 30 ? { ...ruta, L: armTill(ruta.L, minus(ruta.card!.c, ruta.L.p[8]!)) } : ruta));
  for (const sida of ['R', 'L'] as const) {
    assert.equal(greppen(vidKortet, MATT).fri[sida][30], 0, sida);
    assert.equal(greppen(GIV, MATT).fri[sida][30], 1, sida);
    assert.equal(gor(vidKortet, vid(30, [0, 0.03, 0], { sida })), vidKortet);
  }
});

test('en hand som dröjer vid det lagda kortet ligger fast, också när spåret har gått över till nästa kort', () => {
  const landar = OVER.landning!;
  const kvar = medRutor(OVER, (ruta, n) => (n > landar && n <= 30 ? { ...ruta, R: rutor(OVER)[landar]!.R } : ruta));
  assert.ok(langd(rutor(kvar)[28]!.card!.c, rutor(kvar)[landar]!.card!.c) > 0.05, 'spåret har nästa kort');
  const { R } = greppen(kvar, MATT).fri;
  for (let n = landar; n <= 30; n++) assert.equal(R[n], 0, `ruta ${n}`);
  assert.ok(R[34]! > 0);
  // Det ligger kvar också när bara nästa kort är dolt. Syntes det inte när det landade håller det ingen hand.
  const syns = (till: number): Rorelse => ({ ...kvar, spar: { ...kvar.spar, synligt: rutor(kvar).map((_, n) => n <= till) } });
  assert.equal(greppen(syns(landar), MATT).fri.R[28], 0);
  const dolt = greppen(syns(-1), MATT).fri;
  assert.deepEqual(dolt, greppen(medRutor(kvar, (r) => ({ ...r, card: null })), MATT).fri);
  assert.ok(dolt.R[28]! > 0);
});

test('handen rycker aldrig: steget mellan två rutor är högst källans plus toningens', () => {
  const flytt: Tre = [0, 0.05, 0];
  for (const [n] of rutor(GIV).entries()) {
    const ny = gor(GIV, vid(n, flytt, { varar: 0.01 }));
    for (let i = 1; i < rutor(ny).length; i++) {
      const [a, b] = [GIV, ny].map((r) => langd(rutor(r)[i]!.R.w, rutor(r)[i - 1]!.R.w));
      // En mjuk kurva är som brantast 1,5 gånger så brant som en rak: 0,2 sekunder för ändringen och 0,25 för en fast ruta.
      assert.ok(b! <= a! + 0.05 * (1.5 / 6 + 1.5 / 7.5) + 1e-9, `tid ${n}, ruta ${i}: ${b} mot ${a}`);
    }
  }
});

test('armbågen följer handen halva vägen, och en egen ändring läggs till', () => {
  // Handen dras mot axeln, så att axeln står kvar.
  const a = rutor(GIV)[33]!.R;
  const mot = minus(a.s, a.w).map((x) => x * 0.1) as unknown as Tre;
  const ny = rutor(gor(GIV, vid(33, mot), vid(33, [0, 0.02, 0], { del: 'armbage' })))[33]!.R;
  assert.deepEqual(ny.s, a.s);
  for (const i of [0, 1, 2]) {
    nara(ny.w[i]! - a.w[i]!, mot[i]!, 'handleden');
    nara(ny.p[20]![i]! - a.p[20]![i]!, mot[i]!, 'lillfingret');
    nara(ny.e[i]! - a.e[i]!, mot[i]! / 2 + (i === 1 ? 0.02 : 0), 'armbågen');
  }
});

// ---- gränserna ---------------------------------------------------------------------------------------------------

const utanfor = utanforSkon(MATT);
const lagst = (r: Ruta, sida: Sida): number => Math.min(...r[sida].p.map((p) => p[1]!));
const franSkon = (r: Ruta, sida: Sida): number => benTillSkon(r[sida].p, utanfor);
function bojd({ s, e, w }: Arm): number {
  const [a, b, c] = [langd(s, e), langd(e, w), langd(s, w)];
  return 180 - (Math.acos((a * a + b * b - c * c) / (2 * a * b)) * 180) / Math.PI;
}
const tillRing = (r: Ruta, ring: number): number => franForm(MATT.ringar.mitt[ring]![0], MATT.ringar.mitt[ring]![2], skugga(r.card!, 1, MATT).horn);
/** Kortets väg till sin plats, med kortet, händerna och allt annat `ned` meter lägre från ruta 26 till landningen. */
const lagre = (kalla: Rorelse, ned: number): Rorelse =>
  medRutor(kalla, (r, n) => {
    const d = [0, -Math.min(ned, r.card!.c[1]! - 0.004), 0];
    return n > 26 && n < 42 ? { ...r, R: armTill(r.R, d), card: { ...r.card!, c: plus(r.card!.c, d) } } : r;
  });
/** Höger hand och kortet stilla på ett ställe från ruta 24 till 42, vågrätt och lågt. */
const stilla = (kalla: Rorelse, c: Punkt): Rorelse =>
  medRutor(kalla, (r, n) => (n > 23 && n < 43 ? { ...r, R: armTill(r.R, minus(c, r.card!.c)), card: { c: [...c], l: [0, 0, 1], n: [0, 1, 0] } } : r));

test('en gräns i taget: handen stannar där, och hela ändringen krymper lika mycket i alla rutor', () => {
  const ring3 = MATT.ringar.mitt[2]!;
  const ring4 = MATT.ringar.mitt[3]!;
  const egen = fryst(stilla(GIV, [ring4[0], 0.05, ring4[2] - 0.13]));
  const bredvid = fryst(stilla(GIV, [ring3[0], 0.005, ring3[2] - 0.13]));
  const motSkon = fryst(medRutor(UT, (r) => ({ ...r, L: armTill(r.L, [0.1, 0, 0]) })));
  const vila = fryst(medRutor(UT, (r) => ({ ...r, R: rutor(UT)[0]!.R })));
  const fall: [string, Rorelse, Andring, (r: Ruta) => number, number][] = [
    ['filten', GIV, vid(58, [0, -0.3, 0]), (r) => lagst(r, 'R'), 0.006],
    ['filten, vänster', TVA, vid(58, [0, -0.3, 0], { sida: 'L' }), (r) => lagst(r, 'L'), 0.006],
    ['skon', motSkon, vid(58, [0.2, 0, 0.05], { sida: 'L' }), (r) => franSkon(r, 'L'), 0.02],
    ['den andra handen', vila, vid(58, [-0.2, 0, 0], { sida: 'L' }), (r) => mellanHanderna(r.R.p, r.L.p), 0.03],
    ['axeln', GIV, vid(33, [-0.02, 0.05, 0.3]), () => 0, 0],
    ['armbågen', UT, vid(58, [-0.9, 0, 0], { del: 'armbage' }), (r) => -bojd(r.R), -150],
    // Den egna ringen gäller också högt över filten.
    ['den egna ringen', egen, vid(33, [0, 0, 0.1]), (r) => tillRing(r, 3), 0.0385],
    ['en annan plats ring', bredvid, vid(33, [0, 0, 0.1]), (r) => tillRing(r, 2), 0.0385],
  ];
  for (const [vad, kalla, andring, mat, grans] of fall) {
    const sida = andring.sida!;
    const led = andring.del === 'hand' ? 'w' : 'e';
    const ny = gor(kalla, andring);
    const vag = rutor(ny).map((r, n) => minus(r[sida][led], rutor(kalla)[n]![sida][led]));
    const n = Math.round(andring.tid * FPS);
    const andel = Math.hypot(...vag[n]!) / Math.hypot(...andring.flytt);
    assert.ok(andel > 0.02 && andel < 0.98, `${vad}: andelen är ${andel}`);
    // Axeln mäts mot källan, resten på rutan. Vägen är fri i varje ruta, och minst en ruta ligger på gränsen.
    const matt = rutor(ny).map((r, i) => (vad === 'axeln' ? 0.08 - Math.max(langd(r.R.s, rutor(kalla)[i]!.R.s), langd(r.L.s, rutor(kalla)[i]!.L.s)) : mat(r)));
    const rorda = matt.filter((_, i) => Math.hypot(...vag[i]!) > 1e-9);
    assert.ok(Math.min(...rorda) >= grans - 2e-5, `${vad}: ${Math.min(...rorda)}`);
    assert.ok(Math.min(...rorda) <= grans + (vad === 'armbågen' ? 0.1 : 0.002), `${vad} stannar för tidigt: ${Math.min(...rorda)}`);
    // Samma andel i alla rutor, jämfört med en ändring som är så liten att inget tar emot.
    const liten = gor(kalla, { ...andring, flytt: andring.flytt.map((x) => x * 0.01) as unknown as Tre });
    for (const [i, d] of vag.entries()) {
      const utan = langd(rutor(liten)[i]![sida][led], rutor(kalla)[i]![sida][led]) * 100;
      nara(Math.hypot(...d), utan * andel, `${vad}, ruta ${i}`, vad === 'axeln' ? 1e-3 : 1e-6);
    }
    assert.deepEqual(provaRorelse(ny), [], vad);
  }
});

/** Armbågens väg rakt ut från linjen mellan axeln och handleden. Figurmodellen läser bara åt vilket håll den går. */
function utFranLinjen({ s, e, w }: Arm): number[] {
  const [linje, till] = [minus(w, s), minus(e, s)];
  const skalar = (a: Punkt, b: Punkt) => a.reduce((summa, x, i) => summa + x * b[i]!, 0);
  const andel = skalar(till, linje) / skalar(linje, linje);
  return minus(till, linje.map((x) => x * andel));
}

test('armbågen slår aldrig runt: den stannar på sin sida av linjen mellan axeln och handleden', () => {
  const n = 33;
  const ut = rutor(GIV).map((r) => utFranLinjen(r.R));
  // Rakt genom linjen till andra sidan, och två flyttar som passerar snett bredvid den.
  const genom = ut[n]!.map((x) => x * -2.2) as unknown as Tre;
  const fall: [Tre, number][] = [[genom, 0.2], [genom, 0.4], [[0.14, 0.07, 0], 0.4], [[0.18, 0.09, 0], 0.4]];
  for (const [flytt, varar] of fall) {
    const vad = `${flytt.map((x) => x.toFixed(2)).join()} på ${varar} s`;
    const ny = gor(GIV, vid(n, flytt, { del: 'armbage', varar }));
    const nya = rutor(ny).map((r) => utFranLinjen(r.R));
    // Hur långt riktningen vrids från en ruta till nästa, i grader. Utan gränsen är det över 90.
    const vrids = nya.slice(1).map((b, i) => {
      const a = nya[i]!;
      const lika = a.reduce((summa, x, k) => summa + x * b[k]!, 0) / (Math.hypot(...a) * Math.hypot(...b));
      return (Math.acos(Math.min(1, lika)) * 180) / Math.PI;
    });
    assert.ok(Math.max(...vrids) < 20, `${vad}: ${Math.max(...vrids)} grader på en ruta`);
    const del = nya.map((a, i) => Math.hypot(...a) / Math.hypot(...ut[i]!));
    assert.ok(Math.min(...del) >= 0.5 - 1e-5 && Math.min(...del) < 0.52, `${vad}: ${Math.min(...del)} av källans avstånd`);
    assert.deepEqual(provaRorelse(ny), [], vad);
  }
  // Ut från linjen, och snett bort från den, tar inget emot.
  for (const flytt of [ut[n]!.map((x) => x * 0.5) as unknown as Tre, [-0.14, 0.07, 0] as const]) {
    nara(langd(rutor(gor(GIV, vid(n, flytt, { del: 'armbage' })))[n]!.R.e, rutor(GIV)[n]!.R.e), Math.hypot(...flytt), 'hela flytten');
  }
});

test('högt över en annan plats ring är kortet fritt, och utanför filten får handen gå lägre', () => {
  const ring3 = MATT.ringar.mitt[2]!;
  const hogt = fryst(stilla(GIV, [ring3[0], 0.03, ring3[2] - 0.13]));
  const lagt = fryst(stilla(GIV, [ring3[0], 0.005, ring3[2] - 0.13]));
  const over = vid(33, [0, 0, 0.06]);
  nara(vagen(hogt, gor(hogt, over), 'R')[33]!, 0.06, 'högt över ringen');
  assert.ok(vagen(lagt, gor(lagt, over), 'R')[33]! < 0.05);
  // Bakom filtens raka kant finns inget bord under handen.
  const bak = medRutor(UT, (r) => ({ ...r, L: armTill(r.L, [0, 0, -0.2]) }));
  nara(vagen(bak, gor(bak, vid(58, [0, -0.06, 0], { sida: 'L' })), 'L')[58]!, 0.06, 'bakom kanten');
  // Men in över filten på den höjden går det inte.
  const under = medRutor(UT, (r) => ({ ...r, L: armTill(r.L, [0, -0.06, -0.2]) }));
  assert.ok(vagen(under, gor(under, vid(58, [0, 0, 0.2], { sida: 'L' })), 'L')[58]! < 0.15);
});

test('kortet går inte ned i filten, också när fingrarna är högre än gränsen', () => {
  // Handen håller kortet från ovan, med alla punkter 3 cm högre än i källan.
  const ovan = medRutor(lagre(GIV, 0.03), (r) => ({ ...r, R: { ...r.R, w: plus(r.R.w, [0, 0.03, 0]), p: r.R.p.map((p) => plus(p, [0, 0.03, 0])) } }));
  const ny = gor(ovan, vid(33, [0, -0.2, 0]));
  const golv = Math.min(...rutor(ny).slice(23, 44).map((r) => skugga(r.card!, 1, MATT).lagst));
  const kallans = Math.min(0, ...rutor(ovan).slice(23, 44).map((r) => skugga(r.card!, 1, MATT).lagst));
  assert.ok(golv >= kallans - 2e-6 && vagen(ovan, ny, 'R')[33]! > 0.005, `${golv}`);
  assert.ok(Math.min(...rutor(ny).slice(30, 37).map((r) => lagst(r, 'R'))) > 0.01);
});

/** Källan med kortet dolt i rutorna, och `card` kvar i dem. */
const medDolt = (kalla: Rorelse, fran: number, till: number, card: Spelkort | null): Rorelse => {
  const dolt = (n: number) => n >= fran && n <= till;
  const { spar } = medRutor(kalla, (r, n) => (dolt(n) ? { ...r, card } : r));
  return fryst({ ...kalla, spar: { ...spar, synligt: spar.frames.map((_, n) => !dolt(n)) } });
};

test('ett kort som inte syns stoppar inget: justeringen blir densamma som när kortet saknas', () => {
  const [x, , z] = MATT.ringar.mitt[3]!;
  const platt = { l: [0, 0, 1], n: [0, 1, 0] };
  const kvar: [string, Spelkort, Tre][] = [
    ['under filten', { c: [0, -0.1, -1.2], ...platt }, [0, -0.01, 0]],
    ['bredvid ringen', { c: [x, 0.005, z - 0.09], ...platt }, [0, 0, 0.02]],
  ];
  for (const [vad, card, flytt] of kvar) {
    for (const [kalla, sida] of [[GIV, 'R'], [TVA, 'L']] as const) {
      const [dolt, saknas] = [card, null].map((c) => medDolt(kalla, 27, 39, c)) as [Rorelse, Rorelse];
      const [ny, facit] = [dolt, saknas].map((k) => gor(k, vid(33, flytt, { sida }))) as [Rorelse, Rorelse];
      const utanKort = (r: Rorelse) => rutor(r).map(({ card: _card, ...resten }) => resten);
      nara(vagen(saknas, facit, sida)[33]!, Math.hypot(...flytt), `${vad}, ${sida}`);
      assert.deepEqual(utanKort(ny), utanKort(facit), `${vad}, ${sida}`);
      assert.deepEqual(rutor(ny).map((r) => r.card), rutor(dolt).map((r) => r.card), `${vad}, ${sida}: kortet står kvar`);
      assert.deepEqual(provaRorelse(ny), []);
      // Gränserna för sig, med ett kort som ändå har flyttats.
      const flyttat = { ...rutor(dolt)[33]!, card: { ...card, c: plus(card.c, flytt) } };
      const gar = ({ spar }: Rorelse) => handgrans(spar, () => 3, MATT)(33, flyttat);
      assert.ok(gar(dolt) && !gar({ ...dolt, spar: { ...dolt.spar, synligt: undefined } }), `${vad}, ${sida}: gränsen`);
    }
  }
});

test('det lagda kortet ligger kvar i spåret när handen flyttas med ett nästa kort som inte syns', () => {
  const landar = OVER.landning!;
  const kalla = medDolt(OVER, landar + 1, rutor(OVER).length - 1, rutor(OVER)[landar]!.card!);
  const ny = gor(kalla, vid(39, [0, 0.03, 0], { sida: 'L' }));
  assert.ok(vagen(kalla, ny, 'L')[39]! > 0.02);
  assert.deepEqual(provaRorelse(ny), []);
});

test('en källa som är närmare än gränsen får vara kvar, men inte gå närmare', () => {
  const vila = rutor(UT)[14]!;
  const hojd = lagst(vila, 'L');
  const allaL = (d: Punkt) => fryst(medRutor(UT, (r) => ({ ...r, L: armTill(r.L, d) })));
  const lag = allaL([0, 0.003 - hojd, 0]);
  const over: Tre = [0.02, 0, 0.02];
  nara(vagen(lag, gor(lag, vid(14, over, { sida: 'L' })), 'L')[14]!, Math.hypot(...over), 'längs filten');
  assert.equal(gor(lag, vid(14, [0, -0.02, 0], { sida: 'L' })), lag);

  // Vänster hands hela ställning 1 cm från skons bakre långsida.
  const [bak, lang] = [MATT.sko.fot.bak, minus(MATT.sko.fot.bak, MATT.sko.fot.motSpelarna)];
  const ut = [-lang[2]! / Math.hypot(...lang), 0, lang[0]! / Math.hypot(...lang)];
  const mitt = plus(bak, lang.map((x) => -x / 2));
  let vidSkon = allaL([mitt[0]! + ut[0]! * 0.2 - vila.L.w[0]!, 0, mitt[2]! + ut[2]! * 0.2 - vila.L.w[2]!]);
  const luft = franSkon(rutor(vidSkon)[14]!, 'L');
  vidSkon = fryst(medRutor(vidSkon, (r) => ({ ...r, L: armTill(r.L, ut.map((x) => x * (0.01 - luft))) })));
  nara(franSkon(rutor(vidSkon)[14]!, 'L'), 0.01, 'skon', 1e-6);
  assert.ok(vagen(vidSkon, gor(vidSkon, vid(14, ut.map((x) => x * 0.03) as unknown as Tre, { sida: 'L' })), 'L')[14]! > 0.029);
  assert.equal(gor(vidSkon, vid(14, ut.map((x) => x * -0.03) as unknown as Tre, { sida: 'L' })), vidSkon);
});

test('av två ändringar stoppas bara den som tar emot, och den före rörs inte', () => {
  const forsta = vid(33, [0, 0.02, 0]);
  const ensam = gor(GIV, forsta);
  const ny = gor(GIV, forsta, vid(33, [0, -0.4, 0]), vid(58, [0, 0.03, 0]));
  assert.ok(Math.min(...rutor(ny).slice(24, 43).map((r) => lagst(r, 'R'))) >= 0.006 - 2e-6);
  // Andra ändringen tar bort hela den första och går vidare ned till gränsen.
  assert.ok(rutor(ny)[33]!.R.w[1]! < rutor(GIV)[33]!.R.w[1]! - 0.02);
  nara(vagen(GIV, ny, 'R')[58]!, 0.03, 'den tredje är hel');
  // En andra som inte går alls lämnar den första som den var.
  const lag = medRutor(UT, (r) => ({ ...r, L: armTill(r.L, [0, 0.003 - lagst(r, 'L'), 0]) }));
  const at: Andring = vid(14, [0.03, 0, 0], { sida: 'L' });
  assert.deepEqual(gor(lag, at, vid(14, [0, -0.02, 0], { sida: 'L' })).spar, gor(lag, at).spar);
  assert.deepEqual(gor(GIV, forsta, vid(44, [0, 0.03, 0])).spar, ensam.spar);
});

// ---- blicken -----------------------------------------------------------------------------------------------------

test('blicken flyttas, och huvudet följer med i samma förhållande bara när det är valt', () => {
  const d: Tre = [0.12, 0.02, -0.03];
  const n = 33;
  const utanHv = medRutor(GIV, ({ hv: _hv, ...r }) => r);
  const medSen = medRutor(GIV, (r) => ({ ...r, hvSen: plus(r.g, [0, -0.4, 0.3]) }));
  const baraSen = medRutor(utanHv, (r) => ({ ...r, hvSen: plus(r.g, [0, -0.4, 0.3]) }));
  for (const kalla of [GIV, utanHv, medSen, baraSen]) {
    const fore = rutor(kalla)[n]!;
    for (const huvud of [true, false]) {
      const ny = gor(kalla, blick(n, d, huvud));
      assert.deepEqual(provaRorelse(ny), []);
      const efter = rutor(ny)[n]!;
      nara(langd(minus(efter.g, fore.g), d), 0, 'blicken');
      for (const falt of ['hv', 'hvSen'] as const) {
        const [a, b] = [fore[falt], efter[falt]];
        if (a) {
          const del = huvud ? langd(a, fore.h) / langd(fore.g, fore.h) : 0;
          nara(langd(minus(b!, a), d.map((x) => x * del)), 0, `${falt}, huvud ${huvud}`);
        } else if (falt === 'hv' && !huvud && !fore.hvSen) {
          // Huvudet skulle annars följa blicken. Det står kvar i källans riktning.
          assert.deepEqual(b, fore.g);
        } else assert.equal(b, undefined, falt);
      }
      // Allt utom blicken och huvudets riktning är källans, och hv skrivs bara i rutor som ändras.
      const resten = ({ g: _g, hv: _h, hvSen: _s, ...r }: Ruta) => r;
      assert.deepEqual(rutor(ny).map(resten), rutor(kalla).map(resten));
      assert.deepEqual(rutor(ny)[n + 7], rutor(kalla)[n + 7]);
    }
  }
  // Båda på en gång, utan hv: huvudet följer bara den ändring som säger det.
  const ny = rutor(gor(utanHv, blick(n, d, true), blick(n, [0, 0.05, 0], false)))[n]!;
  nara(langd(ny.hv!, plus(rutor(utanHv)[n]!.g, d)), 0, 'huvudet');
  nara(langd(ny.g, plus(ny.hv!, [0, 0.05, 0])), 0, 'ögonen');
});

// ---- räkna om och neka -------------------------------------------------------------------------------------------

test('samma recept ger samma JSON, och ett kort ur en justerad giv landar på sitt mål', () => {
  const recept = [vid(33, [0.02, 0.03, 0]), vid(14, [0, 0.02, 0], { sida: 'L' }), blick(30, [0.1, 0, 0], false), vid(33, [0, -0.4, 0])];
  const ny = gor(GIV, ...recept);
  assert.equal(JSON.stringify(gor(structuredClone(GIV), ...structuredClone(recept))), JSON.stringify(ny));
  assert.ok(ny.gjordUr?.satt === 'justerad');
  assert.equal(JSON.stringify(justera(GIV, ny.gjordUr.andringar, NY, MATT)), JSON.stringify(ny));
  // Receptet är en egen kopia: ändras listan som skickades in ändras inte det sparade.
  assert.notEqual(ny.gjordUr.andringar[0], recept[0]);

  const kort = flyttaKort(ny, { id: 'kort', version: 1, namn: 'Kortet', plats: 4, hand: 1, kort: 2, lage: kortplats('P4H1C2') }, MATT);
  assert.deepEqual(rutor(kort)[kort.landning!]!.card!.c, kortplats('P4H1C2').mitt);
  assert.deepEqual(provaRorelse(kort), []);
  // Ett flyttat kort är en sparad version och går att justera.
  const igen = gor(flyttaKort(GIV, { id: 'kort', version: 1, namn: 'Kortet', plats: 4, hand: 1, kort: 2, lage: kortplats('P4H1C2') }, MATT), vid(33, [0, 0.03, 0]));
  assert.equal(igen.gjordUr?.rorelse, 'kort');
});

test('en justerad källa, ett bord med en annan form och ett trasigt recept nekas med en mening', () => {
  const upp = vid(33, [0, 0.03, 0]);
  const justerad = gor(GIV, upp);
  const nekas = (kalla: Rorelse, recept: readonly Andring[], varfor: RegExp, ny = NY, matt: Bordsmatt = MATT) =>
    assert.throws(() => justera(kalla, recept, ny, matt), varfor);
  nekas(justerad, [upp], /redan justerad/);
  nekas(justerad, [], /redan justerad/);
  nekas(GIV, [upp], /annan form/, NY, { ...MATT, form: 'rakt' });
  nekas(GIV, [upp, { ...upp, tid: 2.5 }], /^Error: Ändring 2: tiden är efter rörelsens sista ruta\.$/);
  nekas(GIV, [{ ...upp, varar: 0 }], /Ändring 1: längden/);
  nekas(GIV, [{ ...upp, sida: null }], /Ändring 1: sidan/);
  nekas(GIV, [{ ...upp, flytt: [0, NaN, 0] }], /Ändring 1: flytten/);
  nekas(GIV, [upp], /versionen/, { ...NY, version: 0 });
});
