// Adressen till en fil i det publika lagret, för bolagets val. Lagrets värd är inte känd i webben än: då har adressen rätt form,
// så att scenen står i valen, men ingen bild visas. När värden finns ändras bara den här filen.
import type { Filadress } from '@scout/innehall-scener/lagring';

/** null för en fil utanför det publika lagret. Spelaren når den inte, så scenen går inte att välja. */
export const lageradress: Filadress = ({ store, path }) => (store === 'public' ? `/${path}` : null);

/** Adressen som en bild på sidan får ha, annars null. Då ritas filten eller färgen i stället. */
export function bildadress(adress: string | null): string | null {
  return adress?.startsWith('https://') ? adress : null;
}
