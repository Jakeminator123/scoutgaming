// Bildens form läses ur innehållet. Varje gräns har ett eget fall, som faller när gränsen tas bort.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lasBildform, STORSTA_SIDA } from '../bildform.ts';
import {
  duk, forlust, forlustfri, jpeg, jpegAv, jpegDel, png, pngAv, pngDelar, progressiv, ram, type Sidor, SLUT, svepning, TABELLER, webp, webpAv,
} from './hjalp-bild.ts';

const NOLL = Buffer.from([0]);
const andra = (fil: Buffer, gor: (kopia: Buffer) => void): Buffer => {
  const kopia = Buffer.from(fil);
  gor(kopia);
  return kopia;
};
const nekas = (fall: Readonly<Record<string, Uint8Array>>): void => {
  for (const [vad, fil] of Object.entries(fall)) assert.equal(lasBildform(fil), null, vad);
};

// Flyttat: signaturen och hela filen, tolv kontroller. Typen skickas inte längre in, den läses. JPEG prövas nu till slutet.
test('signaturen i början och hela filens uppbyggnad', () => {
  assert.equal(lasBildform(png(6, 4))?.contentType, 'image/png');
  assert.equal(lasBildform(webp(5, 3))?.contentType, 'image/webp');
  assert.equal(lasBildform(jpeg(8, 6))?.contentType, 'image/jpeg');
  assert.notEqual(lasBildform(webp(5, 3))?.contentType, 'image/png');
  assert.equal(lasBildform(Buffer.concat([Buffer.from('GIF89a'), png(6, 4).subarray(6)])), null);
  assert.equal(lasBildform('inga byte, men en lång text' as unknown as Uint8Array), null);
  assert.deepEqual(lasBildform(png(6, 4)), { contentType: 'image/png', bredd: 6, hojd: 4 });
  assert.deepEqual(lasBildform(webp(5, 3)), { contentType: 'image/webp', bredd: 5, hojd: 3 });
  assert.deepEqual(lasBildform(webpAv(forlust(7, 2))), { contentType: 'image/webp', bredd: 7, hojd: 2 });
  assert.equal(lasBildform(Buffer.concat([png(6, 4), NOLL])), null);
  assert.equal(lasBildform(png(STORSTA_SIDA + 1, 4)), null);
  assert.equal(lasBildform(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), null);
});

test('JPEG i båda formerna och en utökad WebP ger rätt mått', () => {
  assert.deepEqual(lasBildform(jpeg(8, 6)), { contentType: 'image/jpeg', bredd: 8, hojd: 6 });
  assert.deepEqual(lasBildform(progressiv(9, 5)), { contentType: 'image/jpeg', bredd: 9, hojd: 5 });
  const utfyllnad = Buffer.from([0xff]);
  const fylld = jpegAv(utfyllnad, TABELLER, ram(0xc0, [8, 6]), svepning, utfyllnad, SLUT);
  assert.deepEqual(lasBildform(fylld), { contentType: 'image/jpeg', bredd: 8, hojd: 6 }, 'utfyllnad före ett märke');
  assert.deepEqual(lasBildform(webpAv(duk(300, 2), ['ICCP', Buffer.alloc(3)], forlust(300, 2), ['EXIF', Buffer.alloc(4)])), { contentType: 'image/webp', bredd: 300, hojd: 2 });
});

test('bilden får ligga mitt i en större buffert', () => {
  for (const fil of [png(6, 4), webp(6, 4), jpeg(6, 4)]) {
    const stor = new Uint8Array(fil.length + 20).fill(0xff);
    stor.set(fil, 7);
    assert.deepEqual(lasBildform(stor.subarray(7, 7 + fil.length)), lasBildform(fil));
    assert.equal(lasBildform(fil)?.bredd, 6);
  }
});

test('SVG, HTML och annan text nekas, också med en bilds början', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="6" height="4"><script>1</script></svg>';
  nekas({
    svg: Buffer.from(svg),
    'svg med xml-huvud': Buffer.from(`<?xml version="1.0"?>${svg}`),
    html: Buffer.from('<!doctype html><html><body>hej</body></html>'),
    tom: new Uint8Array(0),
    'svg efter PNG-signaturen': Buffer.concat([png(6, 4).subarray(0, 8), Buffer.from(svg)]),
    'svg efter JPEG-signaturen': Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.from(svg)]),
    'svg efter WebP-signaturen': Buffer.concat([webp(6, 4).subarray(0, 12), Buffer.from(svg)]),
    'html efter bilden i PNG': Buffer.concat([png(6, 4), Buffer.from('<html></html>')]),
    'html efter bilden i WebP': Buffer.concat([webp(6, 4), Buffer.from('<html></html>')]),
    'html efter bilden i JPEG': Buffer.concat([jpeg(6, 4), Buffer.from('<html></html>')]),
    'en bild till efter JPEG': Buffer.concat([jpeg(6, 4), jpeg(6, 4)]),
  });
});

test('största sidan går, och en punkt till nekas i varje slag och riktning', () => {
  const stor = STORSTA_SIDA;
  assert.equal(stor, 4096);
  const ytterst: readonly Sidor[] = [[stor, 1], [1, stor]];
  const slag: Readonly<Record<string, (...sidor: Sidor) => Buffer>> = {
    png,
    jpeg,
    progressiv,
    webp,
    'webp med förlust': (...sidor) => webpAv(forlust(...sidor)),
    'utökad webp': (...sidor) => webpAv(duk(...sidor), forlustfri(...sidor)),
  };
  for (const [vad, bild] of Object.entries(slag)) {
    for (const sidor of ytterst) {
      const form = lasBildform(bild(...sidor));
      assert.deepEqual([form?.bredd, form?.hojd], sidor, vad);
    }
    nekas({ [`${vad}: för bred`]: bild(stor + 1, 1), [`${vad}: för hög`]: bild(1, stor + 1) });
  }
  nekas({
    'png utan bredd': png(0, 1),
    'jpeg utan höjd': jpeg(1, 0),
    'webp utan höjd': webpAv(forlust(1, 0)),
  });
});

test('en avkortad fil nekas var den än är av', () => {
  for (const fil of [png(6, 4), jpeg(6, 4), progressiv(6, 4), webp(6, 4), webpAv(duk(6, 4), ['ICCP', Buffer.alloc(3)], forlust(6, 4))]) {
    for (let langd = 0; langd < fil.length; langd++) {
      assert.equal(lasBildform(fil.subarray(0, langd)), null, `${langd} av ${fil.length}`);
      if (langd < 12 || fil.toString('latin1', 0, 4) !== 'RIFF') continue;
      // Samma sak när filen själv säger att den är så kort.
      const kort = andra(fil.subarray(0, langd), (kopia) => kopia.writeUInt32LE(langd - 8, 4));
      assert.equal(lasBildform(kort), null, `${langd} av ${fil.length}, med egen längd`);
    }
  }
});

test('PNG: kontrollsumma, ordning och delar', () => {
  const [ihdr, idat, iend] = pngDelar([6, 4]) as [[string, Buffer], [string, Buffer], [string, Buffer]];
  nekas({
    'fel kontrollsumma': andra(png(6, 4), (fil) => { fil[fil.length - 20]! ^= 0xff; }),
    'fel innehåll': andra(png(6, 4), (fil) => { fil[19] = 5; }),
    'ingen bild': pngAv(...pngDelar([6, 4], { IDAT: null })),
    'inget slut': pngAv(...pngDelar([6, 4], { IEND: null })),
    'inget huvud': pngAv(...pngDelar([6, 4], { IHDR: null })),
    'huvudet efter något annat': pngAv(['tEXt', NOLL], ihdr, idat, iend),
    'två huvuden': pngAv(ihdr, ihdr, idat, iend),
    'för långt huvud': pngAv(['IHDR', Buffer.concat([ihdr[1], NOLL])], idat, iend),
    'innehåll i slutet': pngAv(ihdr, idat, ['IEND', NOLL]),
    'en del utan namn': pngAv(ihdr, ['1234', NOLL], idat, iend),
    rörlig: pngAv(ihdr, ['acTL', Buffer.alloc(8)], idat, iend),
  });
  assert.equal(lasBildform(pngAv(ihdr, ['tEXt', NOLL], idat, idat, iend))?.bredd, 6, 'flera bilddelar och en text går');
});

test('WebP: längd, rörliga bilder och delar', () => {
  const bild = forlustfri(6, 4);
  nekas({
    'längden går förbi slutet': andra(webp(6, 4), (fil) => fil.writeUInt32LE(fil.readUInt32LE(4) + 2, 4)),
    'rörlig enligt flaggan': webpAv(duk(6, 4, 0x02), bild),
    'rörliga delar utan flaggan': webpAv(duk(6, 4), ['ANIM', Buffer.alloc(6)], ['ANMF', Buffer.alloc(16)], bild),
    'två bilder': webpAv(duk(6, 4), bild, bild),
    'två bilder utan duk': webpAv(bild, bild),
    'bara en duk': webpAv(duk(6, 4)),
    'för kort duk': webpAv(['VP8X', Buffer.alloc(8)]),
    'duken efter bilden': webpAv(bild, duk(6, 4)),
    'två dukar': webpAv(duk(6, 4), duk(6, 4), bild),
    'en annan del först': webpAv(['ICCP', Buffer.alloc(4)], bild),
    'bilden är bredare än duken': webpAv(duk(6, 4), forlustfri(8, 4)),
    'bilden är högre än duken': webpAv(duk(6, 4), forlustfri(6, 8)),
    'en trasig bild före den hela': webpAv(duk(6, 4), ['VP8L', Buffer.alloc(9)], bild),
    'fel början på en förlustfri bild': webpAv(['VP8L', Buffer.alloc(9)]),
    'fel början på en bild med förlust': webpAv(['VP8 ', andra(Buffer.from(forlust(6, 4)[1]), (del) => { del[4] = 0; })]),
    'fel slut på början': webpAv(['VP8 ', andra(Buffer.from(forlust(6, 4)[1]), (del) => { del[5] = 0; })]),
    'för kort förlustfri bild': webpAv(['VP8L', bild[1].subarray(0, 4)]),
    'för kort bild med förlust': webpAv(['VP8 ', forlust(6, 4)[1].subarray(0, 8)]),
  });
});

test('JPEG: ram, svepning och delar', () => {
  const vanlig = ram(0xc0, [6, 4]);
  nekas({
    'ingen ram': jpegAv(TABELLER, svepning, SLUT),
    'ingen svepning': jpegAv(TABELLER, vanlig, SLUT),
    'ingen ram före svepningen': jpegAv(TABELLER, svepning, vanlig, SLUT),
    'inget slut': jpegAv(TABELLER, vanlig, svepning),
    'två ramar': jpegAv(TABELLER, vanlig, vanlig, svepning, SLUT),
    'förlustfri ram': jpegAv(TABELLER, ram(0xc3, [6, 4]), svepning, SLUT),
    'aritmetisk ram': jpegAv(TABELLER, ram(0xc9, [6, 4]), svepning, SLUT),
    'höjden ändras efteråt': jpegAv(TABELLER, vanlig, svepning, jpegDel(0xdc, Buffer.from([0xff, 0xff])), SLUT),
    'en början till': jpegAv(TABELLER, vanlig, Buffer.from([0xff, 0xd8, 0, 2]), svepning, SLUT),
    'byte mellan delarna': jpegAv(TABELLER, NOLL, vanlig, svepning, SLUT),
    'för kort ram': jpegAv(TABELLER, jpegDel(0xc0, Buffer.from([8, 0, 4, 0])), svepning, SLUT),
    'för kort längd': jpegAv(TABELLER, vanlig, Buffer.from([0xff, 0xda, 0, 0, 0x12]), SLUT),
    'längden går förbi slutet': jpegAv(TABELLER, vanlig, svepning, Buffer.from([0xff, 0xfe, 0xff, 0xff]), SLUT),
  });
});
