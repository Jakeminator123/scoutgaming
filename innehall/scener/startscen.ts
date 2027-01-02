// Den första scenen: ett bord med en färg bakom och ingen dealer. Startinnehållet låser den, och demospelet visar den.
// Id:t är fast, så att den som lägger ut spelet hittar scenen utan att leta efter namnet.

/**
 * Version 2 har den nya gröna. Version 1, med den gamla, finns bara i databaser som fick den då, och är orörd där.
 *
 * En låst version ändras aldrig. Byts bordet, färgen, måtten eller kortens platser höjs `version`. Annars nekar
 * frysStillbild nästa körning med felet inaktuell.
 */
export const STARTSCEN: { readonly sceneId: string; readonly version: 2; readonly namn: string } = {
  sceneId: 'eafbd3dd-fed6-4f0e-b71b-e9e2a520716c',
  version: 2,
  namn: 'Startbordet',
};
