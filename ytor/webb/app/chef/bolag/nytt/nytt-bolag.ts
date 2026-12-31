// Händelsen bakom Skapa bolag, utan React. Formuläret ger samma nej som servern, och servern avgör.
import { ettITaget, skicka, type Utfall } from '../../../../delar/skicka.ts';
import { adressUr, arNyAdress } from './adress.ts';

/** egen: chefen har skrivit adressen själv, och då följer den inte längre namnet. */
export type Uppgifter = { namn: string; adress: string; egen: boolean };
/** Det som inte duger. upptagen: adressen har rätt form, men en sida har den. */
export type Brist = 'namn' | 'adress' | 'upptagen';
export type Bolagsformular = { laddar: boolean; brist: Brist | null; fel: Extract<Utfall<never>, { ok: false }> | null };

export const TOMT: Uppgifter = { namn: '', adress: '', egen: false };
export const REDO: Bolagsformular = { laddar: false, brist: null, fel: null };

export const medNamn = ({ adress, egen }: Uppgifter, namn: string): Uppgifter => ({ namn, adress: egen ? adress : adressUr(namn), egen });
/** En tömd adress är ingen egen: då följer den namnet igen. */
export const medAdress = ({ namn }: Uppgifter, adress: string): Uppgifter => ({ namn, adress, egen: adress !== '' });
/** Utan mellanslag i kanterna. Sidan visar det innan det skickas, så att det som skickas är exakt det som står där. */
export const stadat = ({ namn, adress, egen }: Uppgifter): Uppgifter => ({ namn: namn.trim(), adress: adress.trim(), egen });

/** Skapas en gång per sida. visa ritar läget, och ga öppnar bolagets sida. */
export function skapaBolagsforsok({ visa, ga, hamta }: {
  visa(lage: Bolagsformular): void;
  ga(vag: string): void;
  hamta?: typeof fetch;
}): { skapa(u: Pick<Uppgifter, 'namn' | 'adress'>): Promise<void> } {
  let inne = false;
  /** Adresserna vars bolag kan finnas fast inget ja kom fram. */
  const oklara = new Set<string>();

  const skapa = ettITaget(async ({ namn, adress }: Pick<Uppgifter, 'namn' | 'adress'>) => {
    if (inne) return;
    const brist = bristen(namn, adress);
    if (brist) return visa({ ...REDO, brist });

    visa({ ...REDO, laddar: true });
    const utfall = await skicka('/api/chef/bolag', { namn, adress }, lasAdress(adress), { hamta });
    if (utfall.ok) {
      // Knappen fortsätter ladda tills webbläsaren har bytt sida.
      inne = true;
      ga(`/chef/bolag/${utfall.data}`);
      return;
    }
    const { kod } = utfall;
    // lagring är också oklart: anslutningen kan ha brutits efter att bolaget sparades.
    if (kod === 'okant' || kod === 'lagring') oklara.add(adress);
    // Är adressen sedan upptagen är bolaget troligen det egna. Säger sidan då välj en annan blir det två bolag.
    const oklart = oklara.has(adress) && (kod === 'okant' || kod === 'lagring' || kod === 'adress_upptagen');
    visa({ ...REDO, fel: oklart ? { ok: false, kod: 'okant' } : utfall });
  });
  return { skapa };
}

/** Prövar bara. Mellanslag i kanterna räknas inte. */
export function arBolagsnamn(namn: string): boolean {
  const langd = [...namn.trim()].length;
  return langd >= 1 && langd <= LANGST && !FORBJUDET.test(namn.trim());
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Samma tecken som grund/bolag nekar: styrtecken, radbrytare, osynliga tecken och halva teckenpar. */
const FORBJUDET = /[\p{Cc}\p{Zl}\p{Zp}\p{Cf}\p{Cs}]/u;
const LANGST = 120;

function bristen(namn: string, adress: string): Brist | null {
  if (!arBolagsnamn(namn)) return 'namn';
  if (arNyAdress(adress)) return null;
  // En adress med rätt form är sitt eget förslag.
  return adress !== '' && adressUr(adress) === adress ? 'upptagen' : 'adress';
}

/** Ett ja gäller bara adressen som skickades. Allt annat är ett oklart svar. */
const lasAdress = (skickad: string) => (ra: unknown): string | null =>
  typeof ra === 'object' && ra !== null && 'adress' in ra && ra.adress === skickad && Object.keys(ra).length === 1 ? skickad : null;
