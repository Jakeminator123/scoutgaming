import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gunzipSync, gzipSync } from 'node:zlib';
import { type Bakhuvud, type Bakning, bakningUr, type Kanal, lasBakning, packaBakning, type Stallning, stallningVid } from '../bakfil.ts';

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

test('böjningen är rutans egen på en exakt ruta, och tonas mot ett plant kort när bara den ena rutan har den', async () => {
  const B = [0.125, 0.25];
  const bojningar = async (tider: readonly number[], b: readonly (number[] | undefined)[], vid: readonly number[], x = b.map((_, i) => i / 100)) => {
    const rutor = b.map((bojning, i) => stalld(RAK, { ...lagd(x[i]!), ...(bojning ? { b: bojning } : {}) }));
    const bakning = await lasBakning(await packaBakning(bakningUr(huvud(tider), rutor)));
    return vid.map((tid) => stallningVid(bakning, tid).kort!.b);
  };
  const halv = [0.0625, 0.125];
  // Mitt i klippet, åt båda hållen. Rutorna utan böjning har fortfarande ingen.
  assert.deepEqual(await bojningar([0, 1, 2], [undefined, B, undefined], [0, 0.5, 1, 1.5, 2]), [undefined, halv, B, halv, undefined]);
  // Första och sista rutan, och utanför klippet.
  assert.deepEqual(await bojningar([0, 1, 2], [B, undefined, B], [-1, 0, 0.5, 1, 1.5, 2, 9]), [B, B, halv, undefined, halv, B, B]);
  // Tätt intill rutan är böjningen nästan rutans egen. Den försvinner alltså inte i ett ryck.
  const [intill] = await bojningar([0, 1], [B, undefined], [0.001]);
  assert.ok(intill!.every((tal, i) => Math.abs(tal - B[i]!) < 1e-3));
  // En extra ruta ligger inte på ett heltal.
  assert.deepEqual(await bojningar([0, 0.5, 1], [undefined, B, undefined], [0.25, 0.5, 0.75]), [halv, B, halv]);
  // Har ingen av rutorna en böjning finns det ingen på vägen heller, och har båda glider den mellan dem.
  assert.deepEqual(await bojningar([0, 1], [undefined, undefined], [0, 0.5, 1]), [undefined, undefined, undefined]);
  assert.deepEqual(await bojningar([0, 1], [B, [0.375, 0.75]], [0, 0.5, 1]), [B, [0.25, 0.5], [0.375, 0.75]]);
  // Nästa ruta är ett annat kort: det förra behåller sin böjning tills det byts.
  assert.deepEqual(await bojningar([0, 1], [B, undefined], [0, 0.5, 1], [0, 0.9]), [B, B, undefined]);
  assert.deepEqual(await bojningar([0, 1], [undefined, B], [0, 0.5, 1], [0, 0.9]), [undefined, undefined, B]);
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

/** En fil med ett huvud som ingen har prövat. Talen är `tal`, eller lika många nollor som bakningen har tal. */
function filMed(huvudet: string, bakning: Bakning, tal?: Uint8Array): Uint8Array {
  const [json, langd] = [Buffer.from(huvudet), Buffer.alloc(4)];
  langd.writeUInt32LE(json.length);
  const talen = tal ?? new Uint8Array(bakning.varden.byteLength + bakning.kort.byteLength + bakning.synligt.length + bakning.former.length);
  return gzipSync(Buffer.concat([langd, json, talen]));
}

test('ett huvud med fel form ger samma besked som en trasig fil', async () => {
  const bakning = bakningUr(huvud(TIDER), KLIPP);
  const { huvud: ratt } = bakning;
  assert.ok(await lasBakning(filMed(JSON.stringify(ratt), bakning)), 'filen är hel när huvudet är rätt');
  const [kanal, ...fler] = ratt.kanaler as [Kanal, ...Kanal[]];
  const [still, ...stilla] = ratt.stilla;
  const utan = (falt: keyof Bakhuvud) => JSON.stringify({ ...ratt, [falt]: undefined });
  const med = (andrat: object) => JSON.stringify({ ...ratt, ...andrat });
  const kanaler = (andrat: object) => med({ kanaler: [{ ...kanal, ...andrat }, ...fler] });
  const fel = {
    'inget objekt': 'null', 'ett tal': '1', 'en lista': '[]', 'trasig JSON': JSON.stringify(ratt).slice(0, -1), 'tomt huvud': '',
    ...Object.fromEntries((Object.keys(ratt) as (keyof Bakhuvud)[]).map((falt) => [`utan ${falt}`, utan(falt)])),
    'för långt minst': kanaler({ minst: [...kanal.minst, 0] }),
    'för kort spann': kanaler({ spann: kanal.spann.slice(1) }),
    'text i minst': kanaler({ minst: ['0', '0', '0'] }),
    'okänt slag': med({ stilla: [{ ...still, slag: 'annat' }, ...stilla] }),
    'tom kanal': med({ kanaler: [null, ...fler] }),
    'för kort värde': med({ stilla: [{ ...still, varde: [] }, ...stilla] }),
    'oändlig tid': JSON.stringify(ratt).replace(',9,10]', ',9,1e999]'),
    'tider som inte stiger': med({ tider: TIDER.toReversed() }),
    'form utan namn': med({ former: ['blink', 1] }),
  };
  for (const [vad, huvudet] of Object.entries(fel)) {
    await assert.rejects(lasBakning(filMed(huvudet, bakning)), { message: 'Den bakade filen är avklippt eller trasig.' }, vad);
  }
});

test('en led med ett namn som varje objekt har kan inte ändra andra objekt', async () => {
  const fore = Object.getOwnPropertyNames(Object.prototype);
  const bakning = bakningUr(huvud([0, 1]), [stalld(RAK), stalld(RAK)]);
  for (const namn of ['__proto__', 'constructor', 'prototype']) {
    const med = { leder: { [namn]: { vridning: RAK } }, kort: null, former: {} };
    assert.throws(() => bakningUr(huvud([0, 1]), [med, med]), /får inte heta/, namn);
    assert.throws(() => bakningUr(huvud([0]), [{ ...stalld(RAK), former: { [namn]: 0 } }]), /får inte heta/, namn);
    for (const falt of ['stilla', 'kanaler', 'former'] as const) {
      const led = { led: namn, slag: 'lage', varde: [1, 1, 1], minst: [1, 1, 1], spann: [1, 1, 1] };
      const huvudet = { ...bakning.huvud, [falt]: falt === 'former' ? [namn] : [led] };
      const fil = filMed(JSON.stringify(huvudet), bakning, new Uint8Array(2 * (45 + (falt === 'kanaler' ? 6 : falt === 'former' ? 1 : 0))));
      await assert.rejects(async () => stallningVid(await lasBakning(fil), 0), /avklippt eller trasig/, `${namn} i ${falt}`);
    }
  }
  // Andra ärvda namn är bara namn: leden får sin ställning, och funktionen med samma namn rörs inte.
  const arvd = { leder: { toString: { vridning: RAK } }, kort: null, former: {} };
  const { leder } = stallningVid(await lasBakning(await packaBakning(bakningUr(huvud([0]), [arvd]))), 0);
  assert.deepEqual(leder.toString, { vridning: RAK });
  assert.equal('vridning' in Object.prototype.toString, false);
  assert.deepEqual(Object.getOwnPropertyNames(Object.prototype), fore);
});

test('en fil som blir för stor nekas, och uppackningen slutar vid taket', async (t) => {
  const bakning = bakningUr(huvud(TIDER), KLIPP);
  const [tider, former] = [Array.from({ length: 5000 }, (_, i) => i), Array.from({ length: 1000 }, (_, i) => `form${i}`)];
  // Fem MB nollor blir nästan ingenting i filen. Allt i den är annars rätt.
  const fil = filMed(JSON.stringify({ ...bakning.huvud, tider, kanaler: [], former }), bakning, new Uint8Array(tider.length * (45 + former.length)));
  assert.ok(fil.length < 50_000);
  let byte = 0;
  const Riktig = globalThis.DecompressionStream;
  t.after(() => (globalThis.DecompressionStream = Riktig));
  globalThis.DecompressionStream = class {
    readonly readable: ReadableStream;
    readonly writable: WritableStream;
    constructor(format: ConstructorParameters<typeof DecompressionStream>[0]) {
      const riktig = new Riktig(format);
      this.writable = riktig.writable;
      this.readable = riktig.readable.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform: (del, ut) => ((byte += del.length), ut.enqueue(del)) }));
    }
  };
  await assert.rejects(lasBakning(fil), /avklippt eller trasig/);
  assert.ok(byte > 2_000_000 && byte < 3_000_000, `${byte} byte uppackade`);
  await assert.rejects(packaBakning({ ...bakning, former: new Uint8Array(2_000_000) }), /för lång/);
});
