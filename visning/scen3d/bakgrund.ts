// Byter det som syns bakom bordet. Bara fonden, golvet och rummet ändras: bordet och ljuset är desamma.
import { Color } from 'three';
import { hamtaRumsbild, laggRum, type Rumsvisning, slappRumsbild } from './rum.ts';
import type { Scendel, SkapaBakgrund } from './typer.ts';

export const skapaBakgrund: SkapaBakgrund = (scen, studio, hamta = hamtaRumsbild) => {
  let rummet: Scendel | null = null;
  /** Rummet som laddas. Varje nytt val avbryter det, så att det sista valet alltid vinner. */
  let vantar: AbortController | null = null;

  const avbryt = (): void => {
    vantar?.abort();
    vantar = null;
  };
  const taBortRummet = (): void => {
    rummet?.slapp();
    rummet = null;
  };

  const bytTillRum = async (visning: Rumsvisning, adress: string): Promise<boolean> => {
    avbryt();
    const detta = new AbortController();
    vantar = detta;
    let bild: Awaited<ReturnType<typeof hamta>>;
    try {
      bild = await hamta(adress, visning.oskarpa, detta.signal);
    } catch (fel) {
      // Ett rum som har valts bort får gå sönder utan att någon får veta det.
      if (detta.signal.aborted) return false;
      vantar = null;
      throw fel;
    }
    if (detta.signal.aborted) {
      slappRumsbild(bild);
      return false;
    }
    vantar = null;
    taBortRummet();
    studio.visa(false);
    scen.background = null;
    rummet = laggRum(scen, bild, visning);
    return true;
  };

  return {
    byt(visning, bild) {
      switch (visning.slag) {
        case 'farg':
          avbryt();
          taBortRummet();
          studio.visa(false);
          // En färg som fond går förbi tonkurvan och syns exakt som den är skriven. Lägg den aldrig på en yta i scenen.
          scen.background = new Color(visning.farg);
          return Promise.resolve(false);
        case 'studio':
          avbryt();
          taBortRummet();
          studio.visa(true);
          return Promise.resolve(false);
        case 'rum':
          if (!bild) return Promise.reject(new Error('Rummets bild saknas. Välj ett annat rum.'));
          return bytTillRum(visning, bild);
        case 'platt':
          throw new Error('Bakgrunder med bild går inte att visa än. Välj en färg eller studion.');
        default:
          throw new Error('Bakgrunden är av ett slag som inte går att visa.', { cause: visning satisfies never });
      }
    },
    slapp() {
      avbryt();
      taBortRummet();
    },
  };
};
