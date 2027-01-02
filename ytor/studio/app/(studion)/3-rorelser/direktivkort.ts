// Vilka kort som får fält i rutan till höger: det valda kortets, och det som är skrivet på rutan utan att ha ett klipp. Ren kod för
// webbläsaren. Ankarna är alltid serverns.
import type { Klippkort, Kortrad } from '@scout/innehall-rorelsescheman/format';
import { uppgiftnyckel } from '@scout/innehall-rorelsescheman/kontroll';
import type { Kortdirektiv } from '../../../klippvalsrutter.ts';
import { dealernsVagar, kortnyckel, type Ruta, type Vag } from './karta.ts';

const harInnehall = ({ beskrivning, stamning, lugn }: Kortrad): boolean => beskrivning !== null || stamning !== null || lugn;

/**
 * `kortets` är den visade vägens kort, eller rutans fasta när rutan är ett hål utan väg. Null när servern inte tar emot något där.
 * `rutans` är det som är skrivet på rutans andra kort men inte syns under någon av dealerns vägar, till exempel när klippet som
 * fyllde hålet har andra ankare. Ett tömt kort är inte med.
 */
export function direktivkorten({ ruta, vag, skrivna }: { ruta: Ruta; vag: Vag | null; skrivna: readonly Kortrad[] }):
  { readonly kortets: Kortdirektiv | null; readonly rutans: readonly Kortdirektiv[] } {
  const { handling, mal } = ruta;
  const ankarna = vag ? (vag.last ? null : vag) : ruta.fast ?? null;
  const kort: Klippkort | null = ankarna && { handling, mal, fran: ankarna.fran, till: ankarna.till };
  const kortets = kort && (skrivna.find((rad) => kortnyckel(rad.kort) === kortnyckel(kort))
    ?? { kort, beskrivning: null, stamning: null, lugn: false, revision: null });

  const visas = new Set([...dealernsVagar(ruta.vagar).map(({ id }) => id), ...(kort ? [kortnyckel(kort)] : [])]);
  const rutans = skrivna.filter((rad) => uppgiftnyckel(rad.kort) === uppgiftnyckel(ruta) && harInnehall(rad) && !visas.has(kortnyckel(rad.kort)));
  return { kortets, rutans };
}
