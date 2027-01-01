// Filerna som följer med ett köp, lästa ur det privata lagret innan köpet görs. Här prövas filen, och en bild skrivs om så att
// bara det som syns i den går iväg. Vems den är prövar skicka.ts.
import { type Fil, lasFil } from '@scout/grund-filer';
import sharp, { type Sharp } from 'sharp';
import { somUnderlag } from '../felkod.ts';
import { type Jobbkod, Jobbstopp } from '../typer.ts';
import type { Underlagsfil } from './typer.ts';

const FILM = 'video/mp4';
/** Bilderna, och hur de skrivs om. Förlusten ska inte synas. */
const BILDER: ReadonlyMap<string, (bild: Sharp) => Sharp> = new Map([
  ['image/png', (bild) => bild.png()],
  ['image/jpeg', (bild) => bild.jpeg({ quality: 95, chromaSubsampling: '4:4:4' })],
  ['image/webp', (bild) => bild.webp({ quality: 95 })],
]);
/** 50 MB för alla filer tillsammans. De ligger i minnet på en gång. */
const STORST = 50 * 1024 * 1024;
const FLEST_PUNKTER = 100_000_000;

/**
 * Bilden utan sina uppgifter: namnet, platsen och texten som en kamera eller ett bildprogram har lagt i filen. Den vrids rätt
 * först, för också vridningen står där. En bild som inte går att läsa till slutet blir underlag.
 */
async function utanUppgifter(innehall: Uint8Array, skriv: (bild: Sharp) => Sharp): Promise<Uint8Array> {
  try {
    return await skriv(sharp(innehall, { limitInputPixels: FLEST_PUNKTER }).autoOrient()).toBuffer();
  } catch {
    throw new Jobbstopp('underlag');
  }
}

/**
 * Alla filerna prövas innan den första läses. En fil som inte duger ger Jobbstopp underlag, och då är inget köp gjort. En film
 * lämnas som den är, med sina uppgifter: det är ett villkor för att öppna filmköpen, se LAS-MIG.md.
 */
export async function lasUnderlag(
  { db, privat, avbryt }: Pick<Parameters<Jobbkod>[0], 'db' | 'privat' | 'avbryt'>,
  filer: readonly string[],
): Promise<ReadonlyMap<string, Underlagsfil>> {
  try {
    const poster: Fil[] = [];
    for (const id of new Set(filer)) poster.push(await lasFil(db, id));
    if (poster.some(({ store, contentType }) => store !== 'blob' || (contentType !== FILM && !BILDER.has(contentType)))) throw new Jobbstopp('underlag');
    if (poster.reduce((summa, { bytes }) => summa + bytes, 0) > STORST) throw new Jobbstopp('underlag');

    const lasta = new Map<string, Underlagsfil>();
    let summa = 0;
    for (const post of poster) {
      const last = await privat.medProvadFil({ ...post, store: 'blob' }, (fil) => fil.readFile({ signal: avbryt }), avbryt);
      const skriv = BILDER.get(post.contentType);
      const innehall = skriv ? await utanUppgifter(last, skriv) : last;
      avbryt.throwIfAborted();
      // En bild kan bli större när den skrivs om.
      summa += innehall.byteLength;
      if (summa > STORST) throw new Jobbstopp('underlag');
      lasta.set(post.id, { id: post.id, typ: post.contentType, innehall });
    }
    return lasta;
  } catch (fel) {
    throw somUnderlag(fel);
  }
}
