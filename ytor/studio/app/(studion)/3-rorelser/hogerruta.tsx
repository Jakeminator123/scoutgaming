'use client';

import { Knapp, Kort } from '@scout/visning-utseende';
import { type ReactNode, type Ref, useState } from 'react';
import { kartan as ord } from '../../../texter/kartan.ts';
import { Halet } from './halet.tsx';
import { halskal, type Ruta, type Urval, type Vag } from './karta.ts';
import { Klippen } from './klippen.tsx';
import { Namnet } from './namnet.tsx';
import { Tagningen } from './tagningen.tsx';
import { Vagarna } from './vagarna.tsx';

type Val = { ruta: Ruta | null; urval: Urval; onTillKartan: () => void; ref?: Ref<HTMLDivElement> };

/**
 * Klippkortet för rutan som är vald. Filen äger bara ordningen, och varje del har en egen fil. ref är hela kortet: på en smal
 * skärm ligger det under kartan, och då flyttar kartan fokus hit.
 */
export function Hogerruta({ ruta, urval, onTillKartan, ref }: Val): ReactNode {
  return (
    <section ref={ref} aria-label={ord.klippkortet} tabIndex={-1} data-vald={ruta?.id ?? ''} className="min-w-0 self-start rounded-lg">
      <Kort>
        {ruta ? <Delarna key={ruta.id} ruta={ruta} urval={urval} /> : <p className="text-md text-pretty text-svag">{ord.valjRuta}</p>}
        {ruta ? (
          <Knapp className="mt-5 lg:hidden" onClick={onTillKartan}>
            {ord.tillKartan}
          </Knapp>
        ) : null}
      </Kort>
    </section>
  );
}

/** Har en egen nyckel per ruta, så en ny ruta börjar alltid på sin första väg. */
function Delarna({ ruta, urval }: { ruta: Ruta; urval: Urval }) {
  const [valdVag, setValdVag] = useState<string | null>(null);
  const vag = ruta.vagar.find(({ id }) => id === valdVag) ?? forstaVagen(ruta, urval);
  const skal = halskal(ruta, urval);
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Namnet ruta={ruta} vag={vag} />
      {skal ? <Halet skal={skal} /> : null}
      {vag && ruta.vagar.length > 1 ? <Vagarna vagar={ruta.vagar} vald={vag.id} onByt={setValdVag} /> : null}
      {vag ? <Klippen ruta={ruta} vag={vag} /> : null}
      {vag ? <Tagningen vag={vag} /> : null}
    </div>
  );
}

/** Den första vägen som gör att rutan finns. Är rutan ett hål visas den första som har klipp, och utan klipp ingen. */
const forstaVagen = (ruta: Ruta, urval: Urval): Vag | null =>
  ruta.vagar.find((vag) => halskal({ ...ruta, vagar: [vag] }, urval) === null) ?? ruta.vagar[0] ?? null;
