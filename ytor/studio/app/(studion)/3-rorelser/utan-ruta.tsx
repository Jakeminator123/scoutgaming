import { kartan as ord } from '../../../texter/kartan.ts';
import { Utfallt } from '../4-gra-studio/utfallt.tsx';
import type { UtanRuta as Film } from './underlag.ts';

/** Filmerna som ingen har tolkat, hopfällda. De räknas inte i någon summa. */
export function UtanRuta({ filmer }: { filmer: readonly Film[] }) {
  if (filmer.length === 0) return null;
  return (
    <Utfallt namn={`${ord.utanRuta}: ${filmer.length}`}>
      <p className="text-base text-svag">{ord.utanRutaRad}</p>
      <ul className="grid gap-x-8 text-base sm:grid-cols-2 lg:grid-cols-3">
        {filmer.map(({ fran, till, ms }, nr) => (
          // Filmerna har inget namn som får visas, och listan ändrar aldrig ordning.
          <li key={nr} className="flex justify-between gap-4 border-t border-linje py-2">
            <span className="min-w-0 wrap-break-word">{ord.mellan(fran, till)}</span>
            <span className="shrink-0 font-tal text-sm text-svag">{ord.sekunder(ms)}</span>
          </li>
        ))}
      </ul>
    </Utfallt>
  );
}
