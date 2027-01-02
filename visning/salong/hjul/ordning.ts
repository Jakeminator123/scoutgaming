// De 37 numren i den ordning de sitter runt ett europeiskt hjul, medurs uppifrån. Källa: casino 83a6bc8, studion/entre/hjul.mjs.

export const ORDNING = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
] as const;

/** Ett fack i radianer. */
export const FACK = (Math.PI * 2) / ORDNING.length;

const RODA: ReadonlySet<number> = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export type Farg = 'rod' | 'svart' | 'noll';
export const farg = (nummer: number): Farg => (nummer === 0 ? 'noll' : RODA.has(nummer) ? 'rod' : 'svart');

/** Vilket fack numret har, 0 till 36. Kastar för ett nummer som inte finns på hjulet. */
export function fackFor(nummer: number): number {
  const fack = (ORDNING as readonly number[]).indexOf(nummer);
  if (fack < 0) throw new RangeError(`Numret ${nummer} finns inte på hjulet.`);
  return fack;
}
