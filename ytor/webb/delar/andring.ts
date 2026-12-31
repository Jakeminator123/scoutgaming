// Ett klick som ändrar något, utan React. Klicket skickas en gång, och ett oklart svar görs aldrig om.
import { ettITaget, skicka, type Utfall } from './skicka.ts';

/** last: det är oklart om ändringen sparades. Knapparna är låsta tills sidan har lästs om. */
export type Andringslage = { laddar: boolean; last: boolean; fel: Extract<Utfall<never>, { ok: false }> | null };

/** lagring är också oklart: anslutningen kan ha brutits efter att ändringen sparades. */
const OKLART: ReadonlySet<string> = new Set(['okant', 'lagring']);

/**
 * las prövar svaret, som i skicka. klar körs efter ett säkert ja, när laddar redan är falskt. Behåll svaret mellan
 * ritningarna: en ny skapaAndring är olåst.
 */
export function skapaAndring<T>({ visa, klar, las, hamta }: {
  visa(lage: Andringslage): void;
  klar(data: T): void;
  las(ra: unknown): T | null;
  hamta?: typeof fetch;
}): { gor(vag: `/api/${string}`, kropp: object): Promise<void> } {
  let last = false;
  const gor = ettITaget(async (vag: `/api/${string}`, kropp: object) => {
    if (last) return;
    visa({ laddar: true, last: false, fel: null });
    const utfall = await skicka(vag, kropp, las, { hamta });
    if (utfall.ok) {
      visa({ laddar: false, last: false, fel: null });
      klar(utfall.data);
      return;
    }
    last = OKLART.has(utfall.kod);
    visa({ laddar: false, last, fel: utfall });
  });
  return { gor };
}
