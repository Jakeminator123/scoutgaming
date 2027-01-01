// Tvättar en bild av en person och lägger den i personens underlag: rätt vänd, högst 4 096 punkter, utan plats, kamera och tid.
// Originalet ligger kvar med personens märke. Bara raderingen av personen får ta bort en fil.
import { lasBildform } from '@scout/grund-filer/bildform';
import { kravPerson, sparaUnderlag } from '@scout/innehall-personer/lagring';
import sharp, { type Sharp } from 'sharp';
import { type Jobbkod, Jobbstopp, type Resultat } from '../typer.ts';
import { idUr, lasInnehall, lasPost, medStopp, skriv, sparaFil } from './filer.ts';

/** Längsta sidan som registret tar emot. */
const SIDA = 4096;
/**
 * Bilden behåller sitt slag. `borjan` är filens första byte, två tecken var. En SVG är ett dokument som kan hämta annat och bära
 * text, så den tas aldrig emot.
 */
const SLAG: Readonly<Record<string, { borjan: RegExp; skriv: (bild: Sharp) => Sharp }>> = {
  'image/jpeg': { borjan: /^ffd8ff/, skriv: (bild) => bild.jpeg({ quality: 95 }) },
  'image/png': { borjan: /^89504e470d0a1a0a/, skriv: (bild) => bild.png() },
  'image/webp': { borjan: /^52494646.{8}57454250/, skriv: (bild) => bild.webp({ quality: 95 }) },
};

/** Den tvättade bilden, eller null när filen inte är en hel bild av sitt slag. sharp skriver aldrig med källans uppgifter. */
async function tvatta(innehall: Buffer, contentType: string): Promise<Buffer | null> {
  const slag = Object.hasOwn(SLAG, contentType) ? SLAG[contentType] : undefined;
  if (!slag?.borjan.test(innehall.toString('hex', 0, 12))) return null;
  try {
    const bild = sharp(innehall).autoOrient().resize(SIDA, SIDA, { fit: 'inside', withoutEnlargement: true });
    const ny = await slag.skriv(bild).toBuffer();
    return lasBildform(ny)?.contentType === contentType ? ny : null;
  } catch {
    return null;
  }
}

export const tvattaBild: Jobbkod = (val) => medStopp(async (): Promise<Resultat> => {
  const { hamtat, db, avbryt, framsteg } = val;
  const { personId } = hamtat;
  if (personId === null) throw new Jobbstopp('underlag');
  const filId = idUr(hamtat, 'fil');
  await skriv(db, (tx) => kravPerson(tx, { personId, andamal: 'bygga', nu: new Date() }));

  const post = await lasPost(val, filId, 'personer');
  const bild = await tvatta(await lasInnehall(val, post), post.contentType);
  avbryt.throwIfAborted();
  if (bild === null) {
    framsteg({ steg: 'olaslig', tal: {} });
    return { lage: 'klart' };
  }
  const ny = await sparaFil(val, { innehall: bild, slag: 'personer', contentType: post.contentType, av: personId });
  framsteg({ steg: 'klar', tal: {} });
  return {
    lage: 'klart',
    las: (tx) => medStopp(async () => void (await kravPerson(tx, { personId, andamal: 'bygga', nu: new Date() }))),
    spara: (tx) => medStopp(() => sparaUnderlag(tx, { personId, filId: ny, slag: 'image' })),
  };
});
