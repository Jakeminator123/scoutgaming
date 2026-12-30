// En stillbilds slag och mått, lästa ur innehållet. Filnamnet och den uppgivna typen räknas aldrig. SVG är text och nekas alltid.
// Prövar hur filen är uppbyggd men avkodar den inte. Ren kod som också webbläsaren får läsa, så den importerar inget.

export type Bildform = {
  readonly contentType: 'image/png' | 'image/jpeg' | 'image/webp';
  readonly bredd: number;
  readonly hojd: number;
};
type Matt = Omit<Bildform, 'contentType'>;

/** Den längsta sidan i punkter. */
export const STORSTA_SIDA = 4096;

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const text = (bytes: Uint8Array, fran: number, till: number): string => String.fromCharCode(...bytes.subarray(fran, till));

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (CRC[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Varje del har rätt kontrollsumma, den första är IHDR och den sista IEND. acTL gör bilden rörlig. */
function lasPng(bytes: Uint8Array, data: DataView): Matt | null {
  let matt: Matt | null = null;
  let bild = false;
  for (let vid = 8; vid + 12 <= bytes.length; ) {
    const langd = data.getUint32(vid);
    const slag = text(bytes, vid + 4, vid + 8);
    const summa = vid + 8 + langd;
    if (summa + 4 > bytes.length || crc32(bytes.subarray(vid + 4, summa)) !== data.getUint32(summa)) return null;
    if (!/^[A-Za-z]{4}$/.test(slag) || (slag === 'IHDR') !== (vid === 8) || slag === 'acTL') return null;
    if (slag === 'IHDR') {
      if (langd !== 13) return null;
      matt = { bredd: data.getUint32(vid + 8), hojd: data.getUint32(vid + 12) };
    }
    if (slag === 'IDAT') bild = true;
    vid = summa + 4;
    if (slag === 'IEND') return langd === 0 && bild && vid === bytes.length ? matt : null;
  }
  return null;
}

/** RIFF-längden är precis filens. En enkel fil är en enda bilddel, en utökad börjar med VP8X. Rörliga delar står inte i listan. */
const WEBPDELAR = new Set(['VP8X', 'ICCP', 'ALPH', 'VP8 ', 'VP8L', 'EXIF', 'XMP ']);
function lasWebp(bytes: Uint8Array, data: DataView): Matt | null {
  if (data.getUint32(4, true) + 8 !== bytes.length) return null;
  const utokad = text(bytes, 12, 16) === 'VP8X';
  let duk: Matt | null = null;
  let bild: Matt | null = null;
  for (let vid = 12; vid < bytes.length; ) {
    if (vid + 8 > bytes.length) return null;
    const slag = text(bytes, vid, vid + 4);
    const langd = data.getUint32(vid + 4, true);
    const start = vid + 8;
    const slut = start + langd + (langd & 1);
    if (slut > bytes.length || !WEBPDELAR.has(slag)) return null;
    if (slag === 'VP8X') {
      // Bit 2 säger att bilden är rörlig.
      if (vid !== 12 || langd < 10 || data.getUint8(start) & 0x02) return null;
      duk = { bredd: 1 + (data.getUint32(start + 3, true) >>> 8), hojd: 1 + (data.getUint32(start + 6, true) >>> 8) };
    } else if (slag === 'VP8 ' || slag === 'VP8L') {
      if (bild) return null;
      bild = slag === 'VP8L' ? lasForlustfri(data, start, langd) : lasForlust(data, start, langd);
      if (!bild) return null;
    } else if (!utokad) return null;
    vid = slut;
  }
  // I en stillbild är duken och bilden lika stora.
  if (!bild || (utokad && (duk?.bredd !== bild.bredd || duk.hojd !== bild.hojd))) return null;
  return bild;
}
function lasForlustfri(data: DataView, start: number, langd: number): Matt | null {
  if (langd < 5 || data.getUint8(start) !== 0x2f) return null;
  const bitar = data.getUint32(start + 1, true);
  return { bredd: 1 + (bitar & 0x3fff), hojd: 1 + ((bitar >>> 14) & 0x3fff) };
}
function lasForlust(data: DataView, start: number, langd: number): Matt | null {
  if (langd < 10 || data.getUint16(start + 3) !== 0x9d01 || data.getUint8(start + 5) !== 0x2a) return null;
  return { bredd: data.getUint16(start + 6, true) & 0x3fff, hojd: data.getUint16(start + 8, true) & 0x3fff };
}

/** Tabeller, inställningar, kommentarer och appdelar. Resten av JPEG:s delar nekas, bland dem den som ändrar höjden i efterhand. */
const arBidel = (marke: number): boolean => [0xc4, 0xdb, 0xdd, 0xfe].includes(marke) || (marke >= 0xe0 && marke <= 0xef);
/** En ram, vanlig (C0) eller progressiv (C2), minst en svepning och sedan slutet. */
function lasJpeg(bytes: Uint8Array, data: DataView): Matt | null {
  let matt: Matt | null = null;
  let bild = false;
  for (let vid = 2; vid + 2 <= bytes.length; ) {
    if (bytes[vid] !== 0xff) return null;
    const marke = data.getUint8(vid + 1);
    // Extra FF före ett märke är utfyllnad.
    if (marke === 0xff) {
      vid += 1;
      continue;
    }
    if (marke === 0xd9) return bild && vid + 2 === bytes.length ? matt : null;
    if (vid + 4 > bytes.length) return null;
    const langd = data.getUint16(vid + 2);
    const slut = vid + 2 + langd;
    if (langd < 2 || slut > bytes.length) return null;
    if (marke === 0xc0 || marke === 0xc2) {
      if (matt || langd < 8) return null;
      matt = { bredd: data.getUint16(vid + 7), hojd: data.getUint16(vid + 5) };
    } else if (marke !== 0xda && !arBidel(marke)) return null;
    vid = slut;
    if (marke === 0xda) {
      if (!matt) return null;
      bild = true;
      vid = svepningensSlut(bytes, vid);
    }
  }
  return null;
}
/** Nästa riktiga märke. FF 00 är en vanlig byte i bilden, och FF D0 till D7 är omstarter i den. */
function svepningensSlut(bytes: Uint8Array, fran: number): number {
  for (let vid = bytes.indexOf(0xff, fran); vid >= 0; vid = bytes.indexOf(0xff, vid + 2)) {
    const nasta = bytes[vid + 1] ?? 0xd9;
    if (nasta !== 0 && (nasta < 0xd0 || nasta > 0xd7)) return vid;
  }
  return bytes.length;
}

/** Signaturen i filens början. */
function slagAv(bytes: Uint8Array): Bildform['contentType'] | null {
  if (PNG.every((byte, plats) => bytes[plats] === byte)) return 'image/png';
  if (text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 12) === 'WEBP') return 'image/webp';
  return bytes[0] === 0xff && bytes[1] === 0xd8 ? 'image/jpeg' : null;
}

/** null: ingen hel stillbild av de tre slagen, något efter bildens slut, eller en sida över gränsen. */
export function lasBildform(bytes: Uint8Array): Bildform | null {
  if (!(bytes instanceof Uint8Array)) return null;
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const contentType = slagAv(bytes);
  if (!contentType) return null;
  const matt = { 'image/png': lasPng, 'image/webp': lasWebp, 'image/jpeg': lasJpeg }[contentType](bytes, data);
  if (!matt || Math.min(matt.bredd, matt.hojd) < 1 || Math.max(matt.bredd, matt.hojd) > STORSTA_SIDA) return null;
  return { contentType, ...matt };
}
