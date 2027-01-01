// Från kamerans bild till filmens egna punkter, och avståndet till en form där. kortfoljd.ts, filmkort.ts och mjuk-skarv.ts delar
// räkningen. Ingen dörr.
import type { Filmklipp } from './format.ts';

/** Ett ställe i bilden, räknat från mitten av den första punkten. */
export type Bildpunkt = readonly [x: number, y: number];

/** Bildens kant ligger en halv punkt utanför den första punktens mitt. Samma räkning som i visning/scen3d/filmyta.ts. */
export const filmpunkt = ([x, y]: Bildpunkt, { bild, utsnitt }: Pick<Filmklipp, 'bild' | 'utsnitt'>): Bildpunkt => [
  ((x - (utsnitt.x - 0.5)) * bild.bredd) / utsnitt.bredd - 0.5,
  ((y - (utsnitt.y - 0.5)) * bild.hojd) / utsnitt.hojd - 0.5,
];

/** Avståndet från en punkt till formen med de hörnen, i ordning runt den, och 0 inne i den. */
export function avstandTill(horn: readonly Bildpunkt[], x: number, y: number): number {
  let [inne, kortast] = [false, Infinity];
  for (const [i, [ax, ay]] of horn.entries()) {
    const [bx, by] = horn[(i + 1) % horn.length]!;
    if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) inne = !inne;
    const langd2 = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = langd2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / langd2)) : 0;
    kortast = Math.min(kortast, (x - ax - t * (bx - ax)) ** 2 + (y - ay - t * (by - ay)) ** 2);
  }
  return inne ? 0 : Math.sqrt(kortast);
}
