import { Marke } from '@scout/visning-utseende';
import { kartan as ord } from '../../../texter/kartan.ts';
import { type Klipp, raden, type Ruta, type Vag } from './karta.ts';

/** Nivån för klipp som är undanlagda. */
const PARKERAD = 4;

/** Förval, Variant 1 eller Bortvald. Varianterna räknas inom sin väg. */
export function klippnamn({ klipp }: Vag, { id, val }: Klipp): string {
  if (val === 'forval') return ord.forval;
  if (val === 'bortvald') return ord.bortvald;
  return ord.variant(klipp.filter((ett) => ett.val === 'variant').findIndex((ett) => ett.id === id) + 1);
}

/** Vägens klipp, med längd och metod. Förvalet står först, sedan varianterna och sist de bortvalda. */
export function Klippen({ ruta, vag }: { ruta: Ruta; vag: Vag }) {
  return (
    <section className="min-w-0">
      <h3 className="text-lg">{ord.klippen}</h3>
      <ul className="mt-3 flex flex-col divide-y divide-linje">
        {vag.klipp.map((klipp) => (
          <li key={klipp.id} className="flex min-w-0 flex-col gap-2 py-3 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-md font-medium">{klippnamn(vag, klipp)}</p>
              {klipp.hurOfta ? <Marke>{ord.hurOfta[klipp.hurOfta]}</Marke> : null}
              <Marke>{klipp.niva === PARKERAD ? ord.parkerad : ord.nivan(klipp.niva)}</Marke>
            </div>
            {/* Det första klippets rad står redan under namnet. */}
            {klipp === vag.klipp[0] ? null : <p className="font-tal text-base wrap-break-word text-svag">{raden(ruta, vag, klipp.slutord)}</p>}
            <dl className="flex flex-col gap-1 text-base">
              <div className="flex flex-wrap gap-x-4">
                <dt className="basis-20 text-svag">{ord.langd}</dt>
                <dd className="font-tal whitespace-nowrap">{ord.sekunder(klipp.ms)}</dd>
              </div>
              <div className="flex flex-wrap gap-x-4">
                <dt className="basis-20 text-svag">{ord.metod}</dt>
                <dd>{ord.metoder[klipp.metod]}</dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </section>
  );
}
