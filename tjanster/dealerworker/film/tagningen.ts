// Läser en film till det som sparas om en tagning: takten, storleken, det gröna, stillbilderna och det första snittet. Mapp in och
// bilder ut, utan kö och databas. Rutorna läses en enda gång, nedskalade: mätningen och bilderna delar varvet.
import { skapaGronmatning } from '@scout/innehall-filmklipp/frilagg';
import { valjStillbilder } from '@scout/innehall-filmklipp/stillbilder';
import { foreslaSnitt, type Snitt, type Tagningsuppgift } from '@scout/innehall-filmklipp/tagning';
import { helTakt, provaTagningsfilm } from '@scout/innehall-filmklipp/tagningsjobb';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import sharp from 'sharp';
import { Stegfel, type Stegskal } from '../steg.ts';
import { Jobbstopp } from '../typer.ts';
import { type Korning, lasFilm, medRutor } from './ffmpeg.ts';

export type Tagningsfilm = {
  readonly fakta: Pick<Tagningsuppgift, 'rutor' | 'bilderPerSekund' | 'bild' | 'gront'>;
  /** Null när ingen följd är vald, eller när den inte går ihop. */
  readonly snitt: Snitt | null;
  /** I filmens ordning. */
  readonly bilder: readonly { readonly ruta: number; readonly webp: Uint8Array }[];
};

/** Punkter. Räcker för remsan och för rutan före och efter ett snitt. */
const BREDD = 640;
const KVALITET = 80;

/** Programmen sa nej till filen. Saknas programmet, tar tiden slut eller avbryts jobbet säger det inget om filmen. */
const FILMENS: ReadonlySet<Stegskal> = new Set<Stegskal>(['slutkod', 'for_mycket_ut', 'for_manga_rader']);
/** Läsningens egna fel, som en film utan bild eller en som tar slut för tidigt, är vanliga Error. */
export const somStopp = (fel: unknown): unknown => (fel instanceof Jobbstopp || (fel instanceof Stegfel && !FILMENS.has(fel.skal)) ? fel : new Jobbstopp('underlag'));

/** Kastar Jobbstopp('underlag') för en film som inte duger. Felet bär aldrig ett filnamn eller en sökväg. */
export async function lasTagningsfilm(fil: string, { foljd }: { readonly foljd: readonly string[] }, korning: Korning): Promise<Tagningsfilm> {
  try {
    const { bredd, hojd, rutor, takt, jamnTakt } = await lasFilm(fil, korning);
    const bilderPerSekund = takt.taljare / takt.namnare;
    if (provaTagningsfilm({ bredd, hojd, rutor, bilderPerSekund, jamnTakt }) !== null) throw new Jobbstopp('underlag');

    // Förslaget är redan prövat med provaSnitt. En tom följd ger inget.
    const { snitt } = foreslaSnitt(LISTA, foljd, { forsta: 0, sista: rutor - 1 });
    const valda = new Set(valjStillbilder(rutor, snitt));
    const liten = { bredd: Math.min(BREDD, bredd), hojd: Math.max(1, Math.round((hojd * Math.min(BREDD, bredd)) / bredd)) };
    const matning = skapaGronmatning(liten);
    const bilder = await medRutor(fil, { ...liten, fran: 0, till: rutor - 1, form: 'rgb24' }, korning, async (strom) => {
      const klara: { ruta: number; webp: Uint8Array }[] = [];
      let nr = 0;
      for await (const ruta of strom) {
        matning.lagg(ruta);
        if (valda.has(nr)) {
          const webp = await sharp(ruta, { raw: { width: liten.bredd, height: liten.hojd, channels: 3 } }).webp({ quality: KVALITET }).toBuffer();
          klara.push({ ruta: nr, webp });
        }
        nr += 1;
      }
      return klara;
    });
    return { fakta: { rutor, bilderPerSekund: helTakt(bilderPerSekund), bild: { bredd, hojd }, gront: matning.klar() }, snitt, bilder };
  } catch (fel) {
    throw somStopp(fel);
  }
}
