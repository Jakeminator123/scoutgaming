import { kartan as ord } from '../../../texter/kartan.ts';
import type { Vag } from './karta.ts';
import { klippnamn } from './klippen.tsx';

/** Ur vilka bilder i filmen varje klipp är. Ett klipp kan vara flera bitar efter varandra. */
export function Tagningen({ vag }: { vag: Vag }) {
  return (
    <section className="min-w-0">
      <h3 className="text-lg">{ord.tagningen}</h3>
      {vag.klipp.map((klipp) => (
        <div key={klipp.id} className="mt-3 min-w-0">
          {vag.klipp.length > 1 ? <p className="mb-1 text-md font-medium">{klippnamn(vag, klipp)}</p> : null}
          <ol className="flex flex-col gap-2 text-base">
            {klipp.tagning.map((bit, nr) => (
              // Bitarna byter aldrig ordning, och samma bit kan komma två gånger.
              <li key={nr} className="min-w-0 wrap-break-word">
                <span className="font-tal">
                  {ord.tagningsfilm(bit.film)}, {ord.bilder(bit.forsta, bit.sista).toLowerCase()}
                </span>
                <span className="block text-svag">{ord.mellan(bit.fran, bit.till)}</span>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </section>
  );
}
