// Händelsen bakom Skicka länk, utan React. Ett ja säger bara att begäran kom fram, aldrig om kontot finns.
import { ettITaget, skicka } from '../../../delar/skicka.ts';
import { lasJa } from '../../../delar/utloggning.ts';
import type { Nej } from '../skicka.ts';

export type Begaranslage = { laddar: boolean; skickat: boolean; fel: Nej | null };

/** Skapas en gång per sida. visa ritar läget. */
export function skapaLankbegaran({ visa, hamta }: { visa: (lage: Begaranslage) => void; hamta?: typeof fetch }): {
  begar(namn: string): Promise<void>;
  oppna(): () => void;
} {
  let framme = false;
  let skickat = false;

  const begar = ettITaget(async (namn: string) => {
    if (!framme || skickat) return;
    visa({ laddar: true, skickat: false, fel: null });
    const utfall = await skicka('/api/konto/nytt-losenord', { namn }, lasJa, { hamta });
    // Sidan är lämnad.
    if (!framme) return;
    skickat = utfall.ok;
    visa({ laddar: false, skickat, fel: utfall.ok ? null : utfall });
  });

  return {
    begar,
    /** Sidan är levande. Svaret anropas när den lämnas. */
    oppna(): () => void {
      framme = true;
      return () => {
        framme = false;
      };
    },
  };
}
