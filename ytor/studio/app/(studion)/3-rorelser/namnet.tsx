import { rutnamn } from '../../../texter/kartan.ts';
import { raden, type Ruta, type Vag } from './karta.ts';

/** Vad dealern gör, och under det den läsbara raden för vägens första klipp. Utan klipp finns ingen rad. */
export function Namnet({ ruta, vag }: { ruta: Ruta; vag: Vag | null }) {
  return (
    <header className="min-w-0 wrap-break-word">
      <h2 className="text-xl">{rutnamn(ruta)}</h2>
      {vag ? <p className="mt-1 font-tal text-base text-svag">{raden(ruta, vag, vag.klipp[0]?.slutord ?? null)}</p> : null}
    </header>
  );
}
