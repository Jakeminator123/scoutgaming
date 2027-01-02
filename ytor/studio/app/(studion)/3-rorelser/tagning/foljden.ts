// Det som dealern gör i filmen, i ordning: vad som går att välja, och hur listan ändras. Ren kod.
import type { Filmval } from '@scout/innehall-filmklipp/foljdval';

/** En rad i listan. Samma film kan stå flera gånger, så raden har ett eget nummer som aldrig ändras. */
export type Foljdrad = { readonly nr: number; readonly film: Filmval };

/** Det som väljs, i den här ordningen. Varje val begränsar nästa. */
export const DELARNA = ['rorelse', 'plats', 'kort', 'vag'] as const;
export type Del = (typeof DELARNA)[number];
export type Onskat = Partial<Readonly<Record<Del, string>>>;

const VARDET: Readonly<Record<Del, (film: Filmval) => string>> = {
  rorelse: ({ handling }) => handling,
  plats: ({ mal: { plats, hand, riktning, franHand } }) => [plats ?? 'dealern', hand ?? 1, riktning ?? '', ...(franHand === undefined ? [] : [franHand])].join('/'),
  kort: ({ mal: { kort } }) => String(kort ?? 'inget'),
  vag: ({ fran, till }) => `${fran}/${till}`,
};

/** En fråga att ställa. `filmer` har en film för varje svar, som svarets ord görs ur. */
export type Fraga = { readonly del: Del; readonly valt: string | null; readonly filmer: readonly { readonly varde: string; readonly film: Filmval }[] };

/** Det som kan komma efter den förra filmen: en film som börjar i ställningen där den slutar. Utan en förra går allt att välja. */
export const kanFolja = (filmer: readonly Filmval[], forra: Filmval | undefined): readonly Filmval[] =>
  forra ? filmer.filter(({ borjar }) => borjar === forra.slutar) : filmer;

/**
 * Frågorna, och filmen som svaren pekar ut. En fråga med ett enda svar ställs inte. Rörelsen har inget förval. De andra har först
 * den förra filmens plats och kort.
 */
export function fraga(filmer: readonly Filmval[], onskat: Onskat, forra?: Filmval): { readonly fragor: readonly Fraga[]; readonly film: Filmval | null } {
  const fragor: Fraga[] = [];
  let kvar = kanFolja(filmer, forra);
  for (const del of DELARNA) {
    const vardet = VARDET[del];
    const svaren = new Map<string, Filmval>();
    for (const film of kvar) if (!svaren.has(vardet(film))) svaren.set(vardet(film), film);
    const forvalt = (): string | null => {
      const [forsta = null] = svaren.keys();
      if (del === 'rorelse') return svaren.size === 1 ? forsta : null;
      const samma = forra && del !== 'vag' ? vardet(forra) : null;
      return samma !== null && svaren.has(samma) ? samma : forsta;
    };
    const onskad = onskat[del];
    const valt = onskad !== undefined && svaren.has(onskad) ? onskad : forvalt();
    if (svaren.size > 1) fragor.push({ del, valt, filmer: [...svaren].map(([varde, film]) => ({ varde, film })) });
    if (valt === null) return { fragor, film: null };
    kvar = kvar.filter((film) => vardet(film) === valt);
  }
  return { fragor, film: kvar[0] ?? null };
}

/** Byter plats med raden före (-1) eller efter (1). Längst ut ändras inget. */
export function flytta(rader: readonly Foljdrad[], nr: number, steg: -1 | 1): readonly Foljdrad[] {
  const fran = rader.findIndex((rad) => rad.nr === nr);
  const till = fran + steg;
  if (fran < 0 || till < 0 || till >= rader.length) return rader;
  const nya = [...rader];
  [nya[fran], nya[till]] = [nya[till]!, nya[fran]!];
  return nya;
}

/** Numren på raderna som inte börjar där raden före slutar. Då går filmen inte att dela efter listan. */
export const motsInte = (rader: readonly Foljdrad[]): readonly number[] =>
  rader.flatMap(({ nr, film }, plats) => (plats > 0 && rader[plats - 1]!.film.slutar !== film.borjar ? [nr] : []));
