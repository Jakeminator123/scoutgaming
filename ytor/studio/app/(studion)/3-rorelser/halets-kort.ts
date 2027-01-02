// Det fasta kortet för en ruta: där direktivet sparas när rutan är ett hål, och där tagningsplanen letar efter det. Ren kod som får
// listorna av underlag.ts, för ingen annan fil i studion får läsa standard-1.
import type { Klippkort, Klippmal, Schemarad, Uppgift } from '@scout/innehall-rorelsescheman/format';
import { arUppgift } from '@scout/innehall-rorelsescheman/kontroll';

/** `forsta` är raderna som tagningsplanen räknar med, och `listan` hela standardlistan. */
export type Listor = { readonly forsta: readonly Schemarad[]; readonly listan: readonly Schemarad[] };

const sammaMal = (a: Klippmal, b: Klippmal): boolean =>
  a.plats === b.plats && a.hand === b.hand && a.kort === b.kort && a.riktning === b.riktning && a.franHand === b.franHand;

/**
 * Samma ruta ger alltid samma kort, vilken dealer det än gäller. Ankarna är alltid listans. Null när rutan inte är något dealern kan
 * göra, eller när inget i listan säger var handen börjar och slutar.
 */
export function haletsKort({ handling, mal }: Uppgift, { forsta, listan }: Listor): Klippkort | null {
  if (!arUppgift({ handling, mal })) return null;
  const paRutan = (rad: Schemarad): boolean => rad.handling === handling && sammaMal(rad.mal, mal);
  const handlingens = (vilken: string): Schemarad | undefined =>
    listan.find((rad) => rad.handling === vilken && rad.val === 'forval') ?? listan.find((rad) => rad.handling === vilken);

  const rad = forsta.find(paRutan) ?? listan.find((en) => en.val === 'forval' && paRutan(en)) ?? handlingens(handling);
  if (rad) return { handling, mal, fran: rad.fran.namn, till: rad.till.namn };
  // Listan har ingen väntan vid skon. Handen står still där vägen till skon slutar.
  const skon = handling === 'vanta-vid-skon' ? handlingens('till-skon')?.till.namn : undefined;
  return skon === undefined ? null : { handling, mal, fran: skon, till: skon };
}
