// Från kamerans bild till filmens egna punkter. kortfoljd.ts och filmkort.ts delar den. Ingen dörr.
import type { Filmklipp } from './format.ts';

/** Ett ställe i bilden, räknat från mitten av den första punkten. */
export type Bildpunkt = readonly [x: number, y: number];

/** Bildens kant ligger en halv punkt utanför den första punktens mitt. Samma räkning som i visning/scen3d/filmyta.ts. */
export const filmpunkt = ([x, y]: Bildpunkt, { bild, utsnitt }: Pick<Filmklipp, 'bild' | 'utsnitt'>): Bildpunkt => [
  ((x - (utsnitt.x - 0.5)) * bild.bredd) / utsnitt.bredd - 0.5,
  ((y - (utsnitt.y - 0.5)) * bild.hojd) / utsnitt.hojd - 0.5,
];
