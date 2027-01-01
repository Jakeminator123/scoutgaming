// Händelsen bakom Välj lösenord, utan React. Länkens kod och lösenorden finns bara i anropet: aldrig i sidans läge, i lagring eller i en logg.
import { losenordDuger } from '@scout/grund-konton/regler';
import { ettITaget, skicka } from '../../../delar/skicka.ts';
import { lasJa } from '../../../delar/utloggning.ts';
import type { Nej } from '../skicka.ts';

/** Fältet som inte duger. */
export type Brist = 'losenord' | 'upprepat';
export type Valjlage = { laddar: boolean; brist: Brist | null; fel: Nej | null; klart: boolean };
export type Uppgifter = { losenord: { value: string }; upprepat: { value: string } };

/** Skapas en gång per sida. nyckel är koden ur länken, och visa ritar läget. */
export function skapaLosenordsval({ nyckel, visa, hamta }: { nyckel: string; visa: (lage: Valjlage) => void; hamta?: typeof fetch }): {
  valj(u: Uppgifter): Promise<void>;
  oppna(): () => void;
} {
  let framme = false;
  /** Lösenordet är valt, eller länken är slut. Då finns inget mer att skicka. */
  let slut = false;
  /** Ett försök vars svar inte gick att läsa. Lösenordet kan vara valt ändå. */
  let oklart = false;

  const valj = ettITaget(async ({ losenord, upprepat }: Uppgifter) => {
    if (!framme || slut) return;
    const brist = bristen(losenord.value, upprepat.value);
    // Inget är skickat, så det som är skrivet får stå kvar och rättas.
    if (brist) return visa({ laddar: false, brist, fel: null, klart: false });

    const kropp = { nyckel, losenord: losenord.value };
    losenord.value = '';
    upprepat.value = '';
    visa({ laddar: true, brist: null, fel: null, klart: false });
    const utfall = await skicka('/api/konto/valj-losenord', kropp, lasJa, { hamta });
    // Sidan är lämnad. Ett sent svar ändrar inget på den.
    if (!framme) return;
    const fel = utfall.ok ? null : medOklart(utfall);
    slut = fel === null || fel.kod === 'saknas';
    visa({ laddar: false, brist: null, fel, klart: utfall.ok });
  });

  /**
   * lagring är lika oklart som ett tappat svar: bryts databasens anslutning vid sparandet kan lösenordet vara valt.
   * Är länken sedan slut är det troligen det egna försöket som använde den. Då ska man prova att logga in, inte be om en ny.
   */
  function medOklart(nej: Nej): Nej {
    if (nej.kod === 'okant' || nej.kod === 'lagring') oklart = true;
    else if (nej.kod !== 'saknas' || !oklart) return nej;
    return { ok: false, kod: 'okant' };
  }

  return {
    valj,
    /** Sidan är levande. Svaret anropas när den lämnas. */
    oppna(): () => void {
      framme = true;
      return () => {
        framme = false;
      };
    },
  };
}

/** Serverns egen regel, och sist att lösenorden är lika. Ett spelarkonto får aldrig någon länk. */
function bristen(losenord: string, upprepat: string): Brist | null {
  if (!losenordDuger(losenord, 'personal')) return 'losenord';
  return losenord === upprepat ? null : 'upprepat';
}
