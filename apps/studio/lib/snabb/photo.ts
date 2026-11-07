// Fotot till snabbjobbet, förberett i webbläsaren: rätt vänt (EXIF), förminskat till högst 2048 px på längsta
// sidan och sparat som JPEG. Omkodningen tar bort EXIF (plats, kamera) och håller filen under serverns gräns (4 MB).
export const PHOTO_MAX_SIDE = 2048;
export const PHOTO_LIMIT = 4 * 1024 * 1024;
/** Kortaste sidan under detta ger en varning (inget stopp): ett större foto ger en bättre dealer. */
export const PHOTO_SMALL_SIDE = 600;

export type PreparedPhoto = { blob: Blob; width: number; height: number; small: boolean };

export class PhotoError extends Error {}

async function encode(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(blob => (blob ? resolve(blob) : reject(new PhotoError('Bilden kunde inte sparas.'))), 'image/jpeg', quality));
}

export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  if (!file.type.startsWith('image/')) throw new PhotoError('Välj en bild (JPEG eller PNG).');
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new PhotoError('Bilden kunde inte läsas. Välj en JPEG- eller PNG-bild.'); }
  try {
    for (const [side, quality] of [[PHOTO_MAX_SIDE, 0.92], [1600, 0.85], [1280, 0.8]] as const) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new PhotoError('Webbläsaren kan inte förbereda bilden.');
      context.drawImage(bitmap, 0, 0, width, height);
      const blob = await encode(canvas, quality);
      if (blob.size <= PHOTO_LIMIT) return { blob, width, height, small: Math.min(width, height) < PHOTO_SMALL_SIDE };
    }
    throw new PhotoError('Bilden är för stor. Välj en mindre bild.');
  } finally { bitmap.close(); }
}
