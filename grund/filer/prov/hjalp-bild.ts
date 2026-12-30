// Små bilder byggda i kod, del för del, så att ett prov kan byta en enda del. PNG är en riktig bild. WebP och JPEG har
// riktiga huvuden men påhittade bildpunkter, eftersom lasBildform aldrig avkodar.
import { crc32, deflateSync } from 'node:zlib';

type Del = readonly [slag: string, innehall: Uint8Array];
export type Sidor = readonly [bredd: number, hojd: number];
const latin = (text: string): Buffer => Buffer.from(text, 'latin1');
const byt = (andrat: Readonly<Record<string, Uint8Array | null>>, delar: readonly Del[]): Del[] =>
  delar.flatMap(([slag, innehall]) => {
    const nytt = slag in andrat ? andrat[slag] : innehall;
    return nytt ? [[slag, nytt] as const] : [];
  });

// PNG ------------------------------------------------------------------------------------------------------------

export function pngDel(slag: string, innehall: Uint8Array): Buffer {
  const del = Buffer.concat([Buffer.alloc(4), latin(slag), innehall, Buffer.alloc(4)]);
  del.writeUInt32BE(innehall.length);
  del.writeUInt32BE(crc32(del.subarray(4, -4)), del.length - 4);
  return del;
}
export const pngAv = (...delar: readonly Del[]): Buffer =>
  Buffer.concat([latin('\x89PNG\r\n\x1a\n'), ...delar.map(([slag, innehall]) => pngDel(slag, innehall))]);
export function pngDelar([bredd, hojd]: Sidor, andrat: Readonly<Record<string, Uint8Array | null>> = {}): Del[] {
  const huvud = Buffer.alloc(13);
  huvud.writeUInt32BE(bredd);
  huvud.writeUInt32BE(hojd, 4);
  huvud[8] = 8;
  return byt(andrat, [
    ['IHDR', huvud],
    ['IDAT', deflateSync(Buffer.alloc((bredd + 1) * hojd))],
    ['IEND', Buffer.alloc(0)],
  ]);
}
export const png = (...sidor: Sidor): Buffer => pngAv(...pngDelar(sidor));

// WebP -----------------------------------------------------------------------------------------------------------

export function webpAv(...delar: readonly Del[]): Buffer {
  const kropp = delar.map(([slag, innehall]) => {
    const del = Buffer.alloc(8 + innehall.length + (innehall.length % 2));
    del.write(slag, 'latin1');
    del.writeUInt32LE(innehall.length, 4);
    del.set(innehall, 8);
    return del;
  });
  const fil = Buffer.concat([latin('RIFF\0\0\0\0WEBP'), ...kropp]);
  fil.writeUInt32LE(fil.length - 8, 4);
  return fil;
}
export function forlustfri(bredd: number, hojd: number): Del {
  const del = Buffer.alloc(9);
  del[0] = 0x2f;
  del.writeUInt32LE((bredd - 1) | ((hojd - 1) << 14), 1);
  return ['VP8L', del];
}
export function forlust(bredd: number, hojd: number): Del {
  const del = Buffer.from([0, 0, 0, 0x9d, 0x01, 0x2a, 0, 0, 0, 0, 0, 0]);
  del.writeUInt16LE(bredd, 6);
  del.writeUInt16LE(hojd, 8);
  return ['VP8 ', del];
}
export function duk(bredd: number, hojd: number, flaggor = 0): Del {
  const del = Buffer.alloc(10);
  del[0] = flaggor;
  del.writeUIntLE(bredd - 1, 4, 3);
  del.writeUIntLE(hojd - 1, 7, 3);
  return ['VP8X', del];
}
export const webp = (...sidor: Sidor): Buffer => webpAv(forlustfri(...sidor));

// JPEG -----------------------------------------------------------------------------------------------------------

/** En del med märke och längd. */
export function jpegDel(marke: number, innehall: Uint8Array): Buffer {
  const del = Buffer.concat([Buffer.from([0xff, marke, 0, 0]), innehall]);
  del.writeUInt16BE(innehall.length + 2, 2);
  return del;
}
export function ram(marke: number, [bredd, hojd]: Sidor): Buffer {
  const del = Buffer.from([8, 0, 0, 0, 0, 1, 1, 0x11, 0]);
  del.writeUInt16BE(hojd, 1);
  del.writeUInt16BE(bredd, 3);
  return jpegDel(marke, del);
}
/** Bildpunkterna bär FF 00 och en omstart, som inte är bildens slut. */
export const svepning = Buffer.concat([jpegDel(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56])]);
export const TABELLER = Buffer.concat([jpegDel(0xe0, latin('JFIF\0')), jpegDel(0xdb, Buffer.alloc(65)), jpegDel(0xc4, Buffer.alloc(17))]);
export const SLUT = Buffer.from([0xff, 0xd9]);
export const jpegAv = (...delar: readonly Uint8Array[]): Buffer => Buffer.concat([Buffer.from([0xff, 0xd8]), ...delar]);
export const jpeg = (...sidor: Sidor): Buffer => jpegAv(TABELLER, ram(0xc0, sidor), svepning, SLUT);
/** Flera svepningar med en tabell emellan. */
export const progressiv = (...sidor: Sidor): Buffer =>
  jpegAv(TABELLER, ram(0xc2, sidor), svepning, jpegDel(0xc4, Buffer.alloc(17)), svepning, SLUT);
