// Händelsen bakom Logga in, utan React. Lösenordet finns bara i anropet: aldrig i sidans läge, i lagring eller i en logg.
import { vyerFor, type Vy, type Yta } from '@scout/grund-konton/regler';
import { ettITaget, skicka, type Utfall } from '../../delar/skicka.ts';
import { type Inloggad, landning } from './tillbaka.ts';

export type Nej = Extract<Utfall<never>, { ok: false }>;
export type Formularlage = { laddar: boolean; fel: Nej | null };
export type Uppgifter = { namn: string; losenord: { value: string }; till: string | null };

const SCOUTS: readonly Vy[] = vyerFor('admin');
const YTOR: readonly Yta[] = ['scout', 'operator', 'player'];

/** Exakt en känd yta med dess vyer: minst en för Scout, ingen för de andra. Allt annat är inget lyckat svar. */
export function lasInloggad(ra: unknown): Inloggad | null {
  if (typeof ra !== 'object' || ra === null || Object.keys(ra).sort().join() !== 'vyer,yta') return null;
  const { yta: vald, vyer: valda } = ra as Record<string, unknown>;
  const yta = YTOR.find((en) => en === vald);
  if (!yta || !Array.isArray(valda)) return null;
  const vyer = SCOUTS.filter((vy) => valda.includes(vy));
  return vyer.length === valda.length && vyer.length > 0 === (yta === 'scout') ? { yta, vyer } : null;
}

type Val = { visa: (lage: Formularlage) => void; ga: (adress: string) => void; studion: boolean; hamta?: typeof fetch };

/** Skapas en gång per sida. visa ritar läget, och ga byter till nästa sida med en hel sidladdning. studion säger om den är öppen. */
export function skapaInloggning({ visa, ga, studion, hamta }: Val) {
  let framme = false;
  let inne = false;

  const loggaIn = ettITaget(async ({ namn, losenord, till }: Uppgifter) => {
    if (!framme || inne) return;
    const kropp = { namn, losenord: losenord.value };
    losenord.value = '';
    visa({ laddar: true, fel: null });
    const utfall = await skicka('/api/konto/logga-in', kropp, lasInloggad, { hamta });
    // Sidan är lämnad. Ett sent svar byter inte sida under fötterna på besökaren.
    if (!framme) return;
    if (utfall.ok) {
      // Knappen fortsätter ladda tills webbläsaren har bytt sida.
      inne = true;
      ga(landning(utfall.data, till, { studion }));
    } else visa({ laddar: false, fel: utfall });
  });

  return {
    loggaIn,
    /** Sidan är levande. Svaret anropas när den lämnas. */
    oppna(): () => void {
      framme = true;
      return () => {
        framme = false;
      };
    },
  };
}
