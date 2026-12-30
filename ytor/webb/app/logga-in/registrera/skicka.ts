// Händelsen bakom Skapa konto, utan React. Lösenorden finns bara i anropet: aldrig i sidans läge, i lagring eller i en logg.
import { kontobrist, normaliseraNamn } from '@scout/grund-konton/regler';
import { ettITaget, skicka } from '../../../delar/skicka.ts';
import { lasInloggad, type Nej } from '../skicka.ts';
import { type Inloggad, landning } from '../tillbaka.ts';

/** Fältet som inte duger. */
export type Brist = 'namn' | 'losenord' | 'upprepat';
export type Registreringslage = { laddar: boolean; brist: Brist | null; fel: Nej | null };
export type Uppgifter = { namn: string; losenord: { value: string }; upprepat: { value: string } };

type Val = {
  visa: (lage: Registreringslage) => void;
  ga: (adress: string) => void;
  /** Bolagets adress. null är Scout. */
  bolag: string | null;
  till: string | null;
  hamta?: typeof fetch;
};

/** Skapas en gång per sida. visa ritar läget, och ga byter till nästa sida med en hel sidladdning. */
export function skapaRegistrering({ visa, ga, bolag, till, hamta }: Val): { registrera(u: Uppgifter): Promise<void>; oppna(): () => void } {
  let framme = false;
  let inne = false;
  /** Namnen vars konto kan finnas fast inget ja kom fram. */
  const oklara = new Set<string>();
  const rutt = `/api/konto/registrera${bolag === null ? '' : `?${new URLSearchParams({ bolag })}`}` as const;

  const registrera = ettITaget(async ({ namn, losenord, upprepat }: Uppgifter) => {
    if (!framme || inne) return;
    const brist = bristen(namn, losenord.value, upprepat.value);
    // Inget är skickat, så det som är skrivet får stå kvar och rättas.
    if (brist) return visa({ laddar: false, brist, fel: null });

    const kropp = { namn, losenord: losenord.value };
    losenord.value = '';
    upprepat.value = '';
    visa({ laddar: true, brist: null, fel: null });
    const utfall = await skicka(rutt, kropp, lasSpelare, { hamta });
    // Sidan är lämnad. Ett sent svar byter inte sida under fötterna på besökaren.
    if (!framme) return;
    if (utfall.ok) {
      // Knappen fortsätter ladda tills webbläsaren har bytt sida.
      inne = true;
      ga(landning(utfall.data, till, { studion: false }));
    } else visa({ laddar: false, brist: null, fel: medOklart(utfall, normaliseraNamn(namn), oklara) });
  });

  return {
    registrera,
    /** Sidan är levande. Svaret anropas när den lämnas. */
    oppna(): () => void {
      framme = true;
      return () => {
        framme = false;
      };
    },
  };
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Serverns egna regler, och sist att lösenorden är lika. */
function bristen(namn: string, losenord: string, upprepat: string): Brist | null {
  return kontobrist(normaliseraNamn(namn), losenord) ?? (losenord === upprepat ? null : 'upprepat');
}

/**
 * lagring är lika oklart som ett tappat svar: bryts databasens anslutning vid sparandet kan kontot finnas.
 * Är namnet sedan upptaget är kontot troligen spelarens eget. Säger sidan då välj ett annat namn blir det två konton.
 */
function medOklart(nej: Nej, namn: string, oklara: Set<string>): Nej {
  if (nej.kod === 'okant' || nej.kod === 'lagring') oklara.add(namn);
  else if (nej.kod !== 'upptaget' || !oklara.has(namn)) return nej;
  return { ok: false, kod: 'okant' };
}

/** Ett nytt konto är alltid en spelares. Allt annat är inget lyckat svar. */
function lasSpelare(ra: unknown): Inloggad | null {
  const inloggad = lasInloggad(ra);
  return inloggad?.yta === 'player' ? inloggad : null;
}
