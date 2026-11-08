// Stillbilder som tas emot från en anropare: signaturen i filens huvud (PNG, WebP, JPEG) och,
// för det som lagras och serveras från vår origin (bolagets logga), en strukturkontroll av hela
// filen: varje PNG-chunk med rätt CRC fram till IEND och inget efter, en WebP vars RIFF-längd är
// exakt filens och vars chunkar slutar där. Strukturen ger bildens mått; en avkodare (sharp i
// Admin, sharpImageDecoder) bekräftar sedan att filen går att avkoda. Rent JS, inga beroenden.
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const text = (bytes, from, to) => String.fromCharCode(...bytes.subarray(from, to));
const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** The file header matches the named type: image/png, image/webp or image/jpeg. */
export function imageSignatureMatches(type, bytes) {
  if (!(bytes instanceof Uint8Array)) return false;
  if (type === 'image/png') return bytes.length >= 8 && PNG_SIGNATURE.every((value, index) => bytes[index] === value);
  if (type === 'image/webp') return bytes.length >= 12 && text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 12) === 'WEBP';
  if (type === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  return false;
}

let crcTable = null;
function crc32(bytes) {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngStructure(bytes) {
  const data = view(bytes);
  let at = 8, width = 0, height = 0, image = false;
  while (at + 12 <= bytes.length) {
    const length = data.getUint32(at), type = text(bytes, at + 4, at + 8), end = at + 12 + length;
    if (length > 0x7fffffff || end > bytes.length || !/^[A-Za-z]{4}$/.test(type)
      || crc32(bytes.subarray(at + 4, at + 8 + length)) !== data.getUint32(at + 8 + length)) return null;
    if (at === 8) {
      if (type !== 'IHDR' || length !== 13) return null;
      width = data.getUint32(at + 8); height = data.getUint32(at + 12);
    } else if (type === 'IHDR') return null;
    if (type === 'IDAT') image = true;
    at = end;
    if (type === 'IEND') return length === 0 && image && at === bytes.length ? { width, height } : null;
  }
  return null;
}

// Simple (one VP8 or VP8L chunk) and extended (VP8X first) still WebP; animation is refused.
const webpChunks = new Set(['VP8X', 'ICCP', 'ALPH', 'VP8 ', 'VP8L', 'EXIF', 'XMP ']);
function webpStructure(bytes) {
  const data = view(bytes);
  if (bytes.length < 20 || data.getUint32(4, true) + 8 !== bytes.length) return null;
  let at = 12, width = 0, height = 0, canvas = null, images = 0;
  while (at < bytes.length) {
    if (at + 8 > bytes.length) return null;
    const type = text(bytes, at, at + 4), size = data.getUint32(at + 4, true), start = at + 8, end = start + size + (size & 1);
    if (end > bytes.length || !webpChunks.has(type) || type === 'VP8X' && at !== 12) return null;
    if (type === 'VP8X') {
      if (size < 10 || bytes[start] & 0x02) return null; // the animation flag
      canvas = { width: 1 + (data.getUint32(start + 4, true) & 0xffffff), height: 1 + (data.getUint32(start + 7, true) & 0xffffff) };
    } else if (type === 'VP8L') {
      if (size < 5 || bytes[start] !== 0x2f) return null;
      const bits = data.getUint32(start + 1, true);
      width = (bits & 0x3fff) + 1; height = ((bits >>> 14) & 0x3fff) + 1; images++;
    } else if (type === 'VP8 ') {
      if (size < 10 || bytes[start + 3] !== 0x9d || bytes[start + 4] !== 0x01 || bytes[start + 5] !== 0x2a) return null;
      width = data.getUint16(start + 6, true) & 0x3fff; height = data.getUint16(start + 8, true) & 0x3fff; images++;
    }
    at = end;
  }
  if (at !== bytes.length || images !== 1 || canvas === null && text(bytes, 12, 16) !== 'VP8 ' && text(bytes, 12, 16) !== 'VP8L') return null;
  return canvas ?? { width, height };
}

/**
 * {width, height} for a whole, well-formed still PNG or WebP with nothing after the image's end and
 * sides of 1..maxSide; null otherwise. A structural check, not a decode: pair it with a decoder.
 */
export function stillImageStructure(type, bytes, { maxSide = 4096 } = {}) {
  if (!imageSignatureMatches(type, bytes) || type === 'image/jpeg') return null;
  const size = type === 'image/png' ? pngStructure(bytes) : webpStructure(bytes);
  return size && size.width >= 1 && size.height >= 1 && size.width <= maxSide && size.height <= maxSide ? Object.freeze(size) : null;
}

/**
 * A decoder over sharp (Admin has it): (bytes, type) => {format, width, height} after a full
 * decode, or a refusal. failOn 'warning' refuses truncated or damaged data.
 */
export function sharpImageDecoder(sharp, { maxSide = 4096 } = {}) {
  if (typeof sharp !== 'function') throw new TypeError('sharp_required');
  return async bytes => {
    const input = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const options = { failOn: 'warning', limitInputPixels: maxSide * maxSide, animated: false };
    const { format, pages = 1 } = await sharp(input, options).metadata();
    const { info } = await sharp(input, options).raw().toBuffer({ resolveWithObject: true });
    return Object.freeze({ format, pages, width: info.width, height: info.height });
  };
}
