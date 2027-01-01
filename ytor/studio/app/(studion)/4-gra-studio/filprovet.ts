// Prövar en fil i en webbarbetare. En räkning där går att stoppa, och det går inte på sidans egen tråd. Därför räknas filen aldrig här.
import type { Egenprov } from '@scout/innehall-dockor/format';

/** Så länge får filen läsas och prövas, i ms. */
export const PROVETS_TID = 20_000;

/** `innehall` är filen så som scenen ska läsa den, och null när den inte går att öppna. `hojd` är i meter, bara för en docka som delar. */
export type Filsvar =
  | { readonly skal: 'for-lange' | 'ingen-kontroll' }
  | { readonly prov: Egenprov; readonly innehall: ArrayBuffer | null; readonly hojd: number | null };

/** Nekas aldrig. Efter ett avbrott betyder svaret inget. */
export type Filprov = (fil: Blob, avbrott: AbortSignal) => Promise<Filsvar>;

/** Kör `gor` efter så många ms. Svaret avbryter. */
export type Efter = (ms: number, gor: () => void) => () => void;

export const efterKlockan: Efter = (ms, gor) => {
  const klocka = setTimeout(gor, ms);
  return () => clearTimeout(klocka);
};

/** `starta` och `efter` är till för provet. */
export function skapaFilprov(
  { starta = () => new Worker(new URL('./arbetaren.ts', import.meta.url), { type: 'module' }), efter = efterKlockan }: { starta?: () => Worker; efter?: Efter } = {},
): Filprov {
  return (fil, avbrott) =>
    new Promise((klar) => {
      let arbetare: Worker | null = null;
      const svara = (svar: Filsvar): void => {
        stoppaKlockan();
        avbrott.removeEventListener('abort', avbruten);
        // Stänger också mitt i en räkning, och släpper dess minne.
        arbetare?.terminate();
        klar(svar);
      };
      const utan = (): void => svara({ skal: 'ingen-kontroll' });
      const avbruten = utan;
      const stoppaKlockan = efter(PROVETS_TID, () => svara({ skal: 'for-lange' }));
      if (avbrott.aborted) return utan();
      avbrott.addEventListener('abort', avbruten);
      try {
        arbetare = starta();
        arbetare.addEventListener('message', ({ data }: MessageEvent<Filsvar>) => svara(data));
        arbetare.addEventListener('messageerror', utan);
        arbetare.addEventListener('error', utan);
        arbetare.postMessage(fil);
      } catch {
        utan();
      }
    });
}
