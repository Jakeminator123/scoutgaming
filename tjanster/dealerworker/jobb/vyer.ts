// Köpet kopa-vyer: helkroppsbilden framifrån ur personens bilder, och sedan vyerna runt om ur den.
import { type Bygge, gallandeFil } from '@scout/innehall-dockor/byggformat';
import sharp from 'sharp';
import type { Modellsteg } from '../leverantor/modell.ts';
import { type Jobbkod, Jobbstopp } from '../typer.ts';
import { type Kopval, skapaModellkop, type Stegregel } from './modellkop.ts';

/** Den köpta bilden framifrån. Alla steg efter den utgår från den. */
export const FRONT = 'front';
/** De tre vyerna runt om. Tjänsten lämnar dem i valfri ordning, så vad de visar avgör en människa. */
export const RUNTOM = ['vy-1', 'vy-2', 'vy-3'] as const;

/** Vinklarna som skickas, i ordning, och de som kommer tillbaka. */
const STEGEN: Readonly<Partial<Record<Modellsteg, { readonly skickas: readonly string[]; readonly kommer: readonly string[] }>>> = {
  front: { skickas: ['rakt-fram', 'hoger-25', 'hoger-45', 'vanster-25', 'vanster-45'], kommer: [FRONT] },
  vyer: { skickas: [FRONT, 'hoger-45', 'vanster-45'], kommer: RUNTOM },
};
function steget(steg: Modellsteg): NonNullable<(typeof STEGEN)[Modellsteg]> {
  const mitt = STEGEN[steg];
  if (!mitt) throw new Jobbstopp('underlag');
  return mitt;
}

/** Den valda filen för vinkeln. Ett bygge utan ett val för den går inte att köpa till. */
export function valdVy({ filer }: Bygge, vy: string): string {
  const vald = gallandeFil(filer, 'vy', vy);
  if (!vald) throw new Jobbstopp('underlag');
  return vald.filId;
}

const TYPER: Readonly<Record<string, string>> = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };
const MINSTA_SIDA = 32;
const FLEST_PUNKTER = 40_000_000;

export const VYER: Stegregel = {
  filer: ({ steg }, bygge) => steget(steg).skickas.map((vy) => valdVy(bygge, vy)),
  leverans: ({ steg }) => steget(steg).kommer.map((vy) => ({ slag: 'vy', vy })),
  storst: 20 * 1024 * 1024,
  async prova(innehall) {
    try {
      const bild = sharp(innehall, { limitInputPixels: FLEST_PUNKTER });
      const { format, width, height, pages = 1 } = await bild.metadata();
      if (!Object.hasOwn(TYPER, format) || pages > 1 || Math.min(width, height) < MINSTA_SIDA) return null;
      // Räknar på varje punkt. En avhuggen bild har kvar sitt huvud och faller först här.
      await bild.stats();
      return TYPER[format]!;
    } catch {
      return null;
    }
  },
};

export const skapaKopaVyer = (val?: Kopval): Jobbkod => skapaModellkop(VYER, val);
