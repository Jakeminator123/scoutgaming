import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gunzipSync, gzipSync } from 'node:zlib';
import { type Bakhuvud, bakningUr, lasBakning, packaBakning, type Stallning, stallningVid } from '../bakfil.ts';

type Huvud = Parameters<typeof bakningUr>[0];
const ankare = { namn: 'A1', version: '1111111111111111' };
const huvud = (tider: readonly number[]): Huvud => ({
  nyckel: 'aaaaaaaaaaaa', handling: 'ge-kort', plats: 4, hand: 1, kort: 1, riktning: null, fran: ankare, till: ankare,
  bilderPerSekund: 30, landning: null, handbyte: null, docka: 'b'.repeat(64), lage: 'docka', kodversion: '1', tider,
});
const RAK = [0, 0, 0, 1];
const vriden = (vinkel: number): number[] => [Math.sin(vinkel / 2), 0, 0, Math.cos(vinkel / 2)];
/** Vinkeln mellan två vridningar, i radianer. q och -q är samma vridning. */
const vinkeln = (a: readonly number[], b: readonly number[]): number =>
  2 * Math.asin(Math.min(1, Math.min(Math.hypot(...a.map((x, i) => x - b[i]!)), Math.hypot(...a.map((x, i) => x + b[i]!))) / 2));
const lagd = (x: number): NonNullable<Stallning['kort']> => ({ c: [x, 0, 0], l: [0, 0, 1], n: [0, 1, 0] });
const stalld = (vridning: number[], kort: Stallning['kort'] = null): Stallning => ({ leder: { arm: { vridning } }, kort, former: {} });

/** Tolv rutor där roten rör sig, armen vrider sig, handen står still och kortet syns i några. */
const TIDER = [0, 1, 2, 3, 4, 5, 5.5, 6, 7, 8, 9, 10];
const KLIPP: Stallning[] = TIDER.map((t) => ({
  leder: {
    '': { lage: [0.4 * Math.sin(t), 1 + t / 1e4, -1.5] },
    arm: { vridning: vriden(t / 3), skala: [1, 1, 1] },
    hand: { vridning: vriden(1), lage: [0, 0.25, 0] },
  },
  kort: t < 2 ? null : { ...lagd(t / 100), ...(t > 4 ? { b: [t / 10, 0.02] } : {}) },
  former: { blink: t / 10, mun: 0 },
}));

test('en packad och läst bakning är lika, och är packad', async () => {
  const bakning = bakningUr(huvud(TIDER), KLIPP);
  const fil = await packaBakning(bakning);
  assert.deepEqual(await lasBakning(fil), bakning);
  assert.deepEqual([...fil.subarray(0, 2)], [0x1f, 0x8b]);
  // Filen kan ligga mitt i en större buffert.
  const storre = new Uint8Array(fil.length + 3);
  storre.set(fil, 3);
  assert.deepEqual(await lasBakning(storre.subarray(3)), bakning);
});

test('varje kanal har sitt eget spann, och felet är högst ett steg av det', () => {
  const bakning = bakningUr(huvud(TIDER), KLIPP);
  const { kanaler, stilla, former } = bakning.huvud;
  assert.deepEqual(kanaler.map(({ led, slag }) => `${led} ${slag}`), [' lage', 'arm vridning']);
  assert.deepEqual(stilla.map(({ led, slag }) => `${led} ${slag}`), ['arm skala', 'hand vridning', 'hand lage']);
  assert.deepEqual(former, ['blink', 'mun']);
  const steg = kanaler[0]!.spann.map((spann) => spann / 65535 + 1e-9);
  assert.ok(steg[1]! < 1e-7, 'ett litet spann ger ett litet steg');
  TIDER.forEach((tid, i) => {
    const [fick, skulle] = [stallningVid(bakning, tid), KLIPP[i]!];
    fick.leder['']!.lage!.forEach((x, k) => assert.ok(Math.abs(x - skulle.leder['']!.lage![k]!) <= steg[k]!, `ruta ${i}, tal ${k}`));
    assert.ok(vinkeln(fick.leder.arm!.vridning!, skulle.leder.arm!.vridning!) < 5e-5, `ruta ${i}`);
    assert.ok(vinkeln(fick.leder.hand!.vridning!, vriden(1)) < 1e-6);
    assert.deepEqual(fick.leder.hand!.lage, [0, 0.25, 0]);
    assert.ok(Math.abs(fick.former.blink! - skulle.former.blink!) <= 0.5 / 255 + 1e-9);
    assert.equal(fick.kort?.b?.length, skulle.kort?.b?.length);
  });
});

test('vridningen går kortaste vägen, också när källan skriver samma vridning med omvända tecken', () => {
  const [a, b, c] = [vriden(0.2), vriden(0.4), vriden(0.6)];
  const bakning = bakningUr(huvud([0, 1, 2]), [stalld(a), stalld(b.map((x) => -x)), stalld(c)]);
  for (const [tid, vinkel] of [[0.5, 0.3], [1, 0.4], [1.5, 0.5]] as const) {
    assert.ok(vinkeln(stallningVid(bakning, tid).leder.arm!.vridning!, vriden(vinkel)) < 1e-4, `tid ${tid}`);
  }
  // Talen byter inte tecken mitt i klippet, så spannet är inte bredare än rörelsen.
  assert.ok(Math.max(...bakning.huvud.kanaler[0]!.spann) < 0.3);
  // Övergången vänder själv en ruta som har omvända tecken.
  const huvudet: Bakhuvud = { ...bakning.huvud, tider: [0, 1], kanaler: [{ led: 'arm', slag: 'vridning', minst: [-1, -1, -1, -1], spann: [2, 2, 2, 2] }] };
  const varden = Int16Array.from([0, 1, 2, 3].flatMap((k) => [a[k]!, -b[k]!].map((x) => Math.round(x * 32767))));
  const vand = { huvud: huvudet, varden, kort: new Float32Array(22), synligt: new Uint8Array(2), former: new Uint8Array(0) };
  assert.ok(vinkeln(stallningVid(vand, 0.5).leder.arm!.vridning!, vriden(0.3)) < 1e-3);
});

test('tiderna behöver inte ha lika avstånd, och utanför klippet står dockan i ändrutan', () => {
  const bakning = bakningUr(huvud([0, 1, 1.5, 2]), [0, 0.1, 0.5, 0.6].map((v) => stalld(vriden(v))));
  for (const [tid, vinkel] of [[-1, 0], [0, 0], [0.5, 0.05], [1.25, 0.3], [1.5, 0.5], [1.75, 0.55], [2, 0.6], [9, 0.6]] as const) {
    assert.ok(vinkeln(stallningVid(bakning, tid).leder.arm!.vridning!, vriden(vinkel)) < 1e-4, `tid ${tid}`);
  }
  for (const tider of [[0, 1], [0, 1, 1, 2], [0, 2, 1, 3]]) {
    assert.throws(() => bakningUr(huvud(tider), [0, 1, 2, 3].map(() => stalld(RAK))), /tiderna ska stiga/);
  }
  assert.throws(() => bakningUr(huvud([0, 1]), [stalld(RAK), { leder: {}, kort: null, former: {} }]), /Ruta 1: leden arm saknar vridning/);
});

test('kortet glider mellan rutorna, men byts och försvinner i en ruta', () => {
  const bakning = bakningUr(huvud([0, 1, 2, 3, 4]), [lagd(0), lagd(0.08), lagd(0.9), null, lagd(0.9)].map((kort) => stalld(RAK, kort)));
  const x = (tid: number): number | null => {
    const kort = stallningVid(bakning, tid).kort;
    return kort && Math.round(kort.c[0]! * 1000) / 1000;
  };
  assert.deepEqual([0, 0.5, 1, 1.5, 1.99, 2, 2.5, 3, 3.5, 4].map(x), [0, 0.04, 0.08, 0.08, 0.08, 0.9, 0.9, null, null, 0.9]);
});

test('en okänd form, en avklippt fil och en fil med fel antal tal nekas', async () => {
  const fil = await packaBakning(bakningUr(huvud(TIDER), KLIPP));
  const hel = gunzipSync(fil);
  const byt = (fran: string, till: string): Buffer => Buffer.from(hel.toString('latin1').replace(fran, till), 'latin1');
  await assert.rejects(lasBakning(gzipSync(byt('"form":1', '"form":2'))), /annan form.*Baka om/);
  const trasig = /avklippt eller trasig/;
  for (const del of [fil.subarray(0, fil.length - 9), fil.subarray(0, 40), new Uint8Array(0), new Uint8Array(50)]) await assert.rejects(lasBakning(del), trasig);
  for (const del of [hel.subarray(0, -1), hel.subarray(0, 100), hel.subarray(0, 2), Buffer.concat([hel, Buffer.alloc(1)])]) {
    await assert.rejects(lasBakning(gzipSync(del)), trasig);
  }
});
