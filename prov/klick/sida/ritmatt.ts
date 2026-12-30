// Ritytans mått från ruta till ruta. Ren kod, så att provet går utan webbläsare.

export type Ritmatt = { readonly bredd: number; readonly hojd: number; readonly tathet: number };

/**
 * Minns måtten från förra rutan. Svaret är sant i första rutan och när bredd, höjd eller pixeltäthet har ändrats
 * sedan dess. Bara då ställs ritytan och kameran om: att sätta ritytans storlek tömmer den, också med samma mått.
 */
export function mattvakt(): (nu: Ritmatt) => boolean {
  let forra: Ritmatt | undefined;
  return (nu) => {
    const andrade = !forra || forra.bredd !== nu.bredd || forra.hojd !== nu.hojd || forra.tathet !== nu.tathet;
    forra = nu;
    return andrade;
  };
}
