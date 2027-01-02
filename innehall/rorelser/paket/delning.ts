// Vilken hand en delning tar kortet från. Det här är den enda regeln för källhanden, och den går att köra i webbläsaren.
//
// Den vanliga delningen tar kortet från handen närmast före den nya, och då saknas `franHand`. Så skrevs varje delning innan
// fältet fanns, och därför är deras rader och id:n desamma som förut. De andra är egna vägar till samma hand.
import type { Mal } from './format.ts';

const DELA = 'dela';

/** Det av en film eller ett steg som regeln behöver. */
export type Delad = { readonly handling?: string; readonly mal?: Mal };

const narmast = ({ hand }: Mal): number => (hand ?? 0) - 1;

/** Handen som kortet tas från, eller undefined när det inte är en delning. */
export const kallhand = ({ handling, mal }: Delad): number | undefined => (handling === DELA && mal ? (mal.franHand ?? narmast(mal)) : undefined);

/** En delning som tar kortet från en annan hand än den närmast före. Den får aldrig tyst stå i den vanligas ställe. */
export const arAlternativ = (film: Delad): boolean => {
  const ur = kallhand(film);
  return ur !== undefined && ur !== narmast(film.mal!);
};

/** Det som gör en delning oanvändbar, en brist per film. En tom lista betyder godkänt. Bristen säger aldrig vilken film det är. */
export function delningsbrister<T extends Delad>(filmer: readonly T[]): { readonly film: T; readonly brist: string }[] {
  const tagna = new Set<string>();
  return filmer.flatMap((film) => {
    const ur = kallhand(film);
    if (ur === undefined) return film.mal?.franHand === undefined ? [] : [{ film, brist: 'bara en delning tar kortet från en annan hand.' }];
    const { plats, hand = 0 } = film.mal!;
    if (!Number.isInteger(ur) || ur < 1 || ur >= hand) return [{ film, brist: 'handen som kortet tas från ska vara lägre än handen som får det.' }];
    const vag = [plats, ur, hand].join();
    if (tagna.has(vag)) return [{ film, brist: 'en annan delning har samma plats, samma hand att ta från och samma hand att lägga till.' }];
    tagna.add(vag);
    return [];
  });
}
