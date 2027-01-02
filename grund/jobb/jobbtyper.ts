// Reglerna per jobbtyp. En ny typ är ett ord i typer.ts och en rad här. Se LAS-MIG.md.
import type { Andamal } from './personbevis.ts';
import { JOBBTYPER, type Jobbtyp } from './typer.ts';

type Gemensamt = {
  /** Hur länge arbetaren låter ett försök gå. Skattat, omkring tre gånger det väntade i molnet. */
  readonly tidsgransS: number;
  /** Så länge utan livstecken innan jobbet räknas som tappat. */
  readonly leaseS: number;
  readonly garAttAvbryta: boolean;
  /** Vad personens bevis ska gälla när jobbet köas. */
  readonly andamal: Andamal;
};
/** Ett betalt jobb startas en gång och kräver personens ja till leverantören. Typen gör att det inte går att skriva en rad som säger något annat. */
export type Jobbregel = Gemensamt & (
  | { readonly betald: false; readonly forsok: number }
  | { readonly betald: true; readonly forsok: 1; readonly andamal: 'leverantor' }
);

const MINUT = 60;
const BYGGE = { forsok: 3, leaseS: 300, betald: false, garAttAvbryta: true, andamal: 'bygga' } as const;
const KOP = { forsok: 1, leaseS: 300, betald: true, garAttAvbryta: true, andamal: 'leverantor' } as const;

export const REGLER: Readonly<Record<Jobbtyp, Jobbregel>> = {
  // Raderingen går aldrig att avbryta: då hade personen fastnat halvvägs.
  'radera-person': { ...BYGGE, forsok: 20, tidsgransS: 15 * MINUT, garAttAvbryta: false, andamal: 'radera' },
  'ta-emot-docka': { ...BYGGE, tidsgransS: 30 * MINUT },
  'tvatta-bild': { ...BYGGE, tidsgransS: 5 * MINUT },
  'latta-varianter': { ...BYGGE, tidsgransS: 30 * MINUT },
  'baka-rorelser': { ...BYGGE, tidsgransS: 60 * MINUT },
  'filma-docka': { ...BYGGE, tidsgransS: 60 * MINUT },
  // Hämtar svaret på ett köp som redan är gjort, eller skriver att det aldrig skickades. Köper inget. Avbryts det är köpet oklart än.
  'red-ut-kop': { ...BYGGE, tidsgransS: 15 * MINUT, garAttAvbryta: false },
  'las-tagning': { ...BYGGE, tidsgransS: 30 * MINUT },
  // Väntar själva på tjänsten, för ett betalt jobb går inte att lämna tillbaka. Köpen är avstängda, se Öppna spärren i LAS-MIG.md.
  'kopa-vyer': { ...KOP, tidsgransS: 30 * MINUT },
  'kopa-yta': { ...KOP, tidsgransS: 60 * MINUT },
  'kapa-tagning': { ...BYGGE, tidsgransS: 30 * MINUT },
  'rakna-kort': { ...BYGGE, tidsgransS: 30 * MINUT },
  'bygg-docka': { ...BYGGE, tidsgransS: 30 * MINUT },
};

/** null för en typ som koden inte känner. En sådan räknas som betald. */
export const regelFor = (typ: string): Jobbregel | null => (Object.hasOwn(REGLER, typ) ? REGLER[typ as Jobbtyp] : null);

/** Typerna som får köas om. Allt annat är betalt: kind <> ALL($1) i en fråga. En köprad gör också jobbet betalt. */
export const KOSTNADSFRIA: readonly Jobbtyp[] = JOBBTYPER.filter((typ) => !REGLER[typ].betald);
