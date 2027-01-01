// Filmerna byggs som byte i minnet: lådorna är riktiga, men bilderna är nollor.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Filmfel, lasFilmfil } from '../filmfil.ts';

const u32 = (...tal: readonly number[]): Uint8Array => {
  const b = new Uint8Array(tal.length * 4);
  for (const [i, x] of tal.entries()) new DataView(b.buffer).setUint32(i * 4, x);
  return b;
};
const text = (ord: string): Uint8Array => Uint8Array.from(ord, (tecken) => tecken.charCodeAt(0));
const ihop = (...delar: readonly Uint8Array[]): Uint8Array => Uint8Array.from(delar.flatMap((del) => [...del]));
const lada = (typ: string, ...inne: readonly Uint8Array[]): Uint8Array => {
  const allt = ihop(...inne);
  return ihop(u32(allt.length + 8), text(typ), allt);
};

type Val = { stts?: readonly number[]; perSekund?: number; bild?: string; mvex?: boolean };
function moov({ stts = [48, 512], perSekund = 12288, bild = 'avc1', mvex = false }: Val = {}): Uint8Array {
  const matt = new Uint8Array(78);
  new DataView(matt.buffer).setUint16(24, 1152);
  new DataView(matt.buffer).setUint16(26, 1920);
  const tkhd = new Uint8Array(84);
  new DataView(tkhd.buffer).setUint32(76, 640 << 16);
  new DataView(tkhd.buffer).setUint32(80, 360 << 16);
  const stbl = lada('stbl', lada('stsd', u32(0, 1), lada(bild, matt)), lada('stts', u32(0, stts.length / 2, ...stts)));
  const mdia = (slag: string): Uint8Array =>
    lada('mdia', lada('mdhd', u32(0, 0, 0, perSekund, 0, 0)), lada('hdlr', u32(0, 0), text(slag), new Uint8Array(12)), lada('minf', stbl));
  const ljud = lada('trak', mdia('soun'));
  return lada('moov', lada('mvhd', new Uint8Array(100)), ljud, lada('trak', lada('tkhd', tkhd), mdia('vide')), ...(mvex ? [lada('mvex')] : []));
}
const FTYP = lada('ftyp', text('isom'), u32(512), text('isomavc1'));
const MDAT = lada('mdat', new Uint8Array(5000));

/** Läser filen, och räknar vilka byte som lästes. */
async function las(fil: Uint8Array, storlek = fil.length) {
  const lasta: [number, number][] = [];
  const fakta = await lasFilmfil(storlek, async (fran, langd) => {
    lasta.push([fran, langd]);
    // Förskjuten i sin buffert, som en del av något större.
    return ihop(new Uint8Array(3), fil.subarray(fran, fran + langd)).subarray(3);
  });
  return { fakta, last: lasta.reduce((summa, [, langd]) => summa + langd, 0) };
}
const nekas = (fil: Uint8Array, ord: RegExp, storlek?: number) =>
  assert.rejects(las(fil, storlek), (fel) => fel instanceof Filmfel && ord.test(fel.message));

test('storlek, rutor och takt läses med tabellerna först och sist, utan att bilderna läses', async () => {
  const facit = { bredd: 1152, hojd: 1920, rutor: 48, bilderPerSekund: 24, jamnTakt: true };
  for (const fil of [ihop(FTYP, moov(), MDAT), ihop(FTYP, MDAT, moov())]) {
    const { fakta, last } = await las(fil);
    assert.deepEqual(fakta, facit);
    assert.ok(last < 2000, `${last} byte lästa`);
  }
  // Storleken 0 går till filens slut, och storleken 1 står i 64 bitar.
  const [sist, lang] = [MDAT.slice(), ihop(u32(1), text('mdat'), u32(0, 5016), new Uint8Array(5000))];
  sist.set(u32(0));
  assert.deepEqual((await las(ihop(FTYP, moov(), sist))).fakta, facit);
  assert.deepEqual((await las(ihop(FTYP, lang, moov()))).fakta, facit);
});

test('ett annat slags bild än avc1 har storleken ur spårets huvud', async () => {
  const { fakta } = await las(ihop(FTYP, moov({ bild: 'hvc1' }), MDAT));
  assert.deepEqual([fakta.bredd, fakta.hojd], [640, 360]);
});

test('takten: decimaler går bra, en avvikande sista ruta räknas som jämn, och en ojämn ger snittet', async () => {
  const takt = async (stts: readonly number[], perSekund: number) => (await las(ihop(FTYP, moov({ stts, perSekund })))).fakta;
  assert.ok(Math.abs((await takt([90, 1001], 30000)).bilderPerSekund - 29.97) < 0.001);
  assert.deepEqual(await takt([47, 512, 1, 100], 12288), { bredd: 1152, hojd: 1920, rutor: 48, bilderPerSekund: 24, jamnTakt: true });
  const ojamn = await takt([10, 20, 10, 30, 10, 10], 600);
  assert.deepEqual([ojamn.jamnTakt, ojamn.rutor, ojamn.bilderPerSekund], [false, 30, 30]);
});

test('en fast takt som inte går jämnt upp i filens tidsenhet är jämn, och en som verkligen växlar är det inte', async () => {
  /** Raderna för 60 rutor, där ruta i börjar vid plats(i), avrundat till en hel tidsenhet. */
  const rader = (plats: (i: number) => number): number[] =>
    Array.from({ length: 60 }, (_, i) => [1, Math.round(plats(i + 1)) - Math.round(plats(i))]).flat();
  const takt = async (stts: readonly number[], perSekund: number) => (await las(ihop(FTYP, moov({ stts, perSekund })))).fakta;
  for (const [perSekund, bilder] of [[1000, 24], [1000, 30000 / 1001], [1000, 30], [1000, 60], [600, 30000 / 1001]] as const) {
    const stts = rader((i) => (i * perSekund) / bilder);
    assert.ok(new Set(stts.filter((_, i) => i % 2 === 1)).size > 1, 'stegen växlar');
    const { jamnTakt, rutor, bilderPerSekund } = await takt(stts, perSekund);
    assert.deepEqual([jamnTakt, rutor, Math.round(bilderPerSekund)], [true, 60, Math.round(bilder)], `${bilder} i 1/${perSekund}`);
  }
  // Stegen skiljer sig bara med ett, men takten är en i början och en annan i slutet.
  assert.equal((await takt([30, 33, 30, 34], 1000)).jamnTakt, false);
  // Ett steg är en stor del av en ruta. Då är det ingen avrundning.
  assert.equal((await takt(rader((i) => i * 2 + (i % 2)), 60)).jamnTakt, false);
});

test('en avhuggen film, en utan tabeller och en trasig nekas', async () => {
  const hel = ihop(FTYP, MDAT, moov());
  await nekas(hel.subarray(0, hel.length - 10), /avhuggen/);
  await nekas(hel.subarray(0, 3000), /avhuggen/);
  await nekas(ihop(FTYP, MDAT), /avhuggen/);
  await nekas(ihop(FTYP, moov(), MDAT).subarray(0, -10), /avhuggen/);
  // Filen säger att den är hel, men läsningen ger för lite.
  await nekas(hel.subarray(0, hel.length - 10), /avhuggen/, hel.length);
  await nekas(ihop(FTYP, lada('moov', lada('mvhd'))), /ingen bild/);
  await nekas(ihop(FTYP, moov({ stts: [48, 0] })), /går inte att läsa/);
  await nekas(ihop(FTYP, moov({ perSekund: 0 })), /går inte att läsa/);
  await assert.rejects(lasFilmfil(100, () => Promise.reject(new Error('C:/hemligt/namn.mp4'))), (fel) => fel instanceof Filmfel && !/namn/.test(fel.message));
});

test('en WebM, en delad film och något helt annat nekas med var sin mening', async () => {
  await nekas(ihop(u32(0x1a45dfa3), new Uint8Array(100)), /WebM/);
  await nekas(ihop(FTYP, moov({ mvex: true, stts: [] })), /delar/);
  await nekas(ihop(FTYP, moov(), lada('moof', new Uint8Array(50)), MDAT), /delar/);
  await nekas(text('Det här är en helt vanlig text.'), /inte en film/);
  await nekas(new Uint8Array(0), /inte en film/);
  await nekas(new Uint8Array(3), /inte en film/);
});
