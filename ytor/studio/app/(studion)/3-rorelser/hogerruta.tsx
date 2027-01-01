'use client';

import { Knapp, Kort } from '@scout/visning-utseende';
import { type ReactNode, type Ref, useState } from 'react';
import { kartan as ord } from '../../../texter/kartan.ts';
import type { Spelunderlag } from './dockscen.ts';
import { forstaVagen } from './grannar.ts';
import { Halet } from './halet.tsx';
import { Justera, Justerknapp } from './justera.tsx';
import { farJusteras } from './justering.ts';
import { halskal, type Ruta, type Urval } from './karta.ts';
import { Klippen } from './klippen.tsx';
import { filnamn } from './leden.ts';
import { Namnet } from './namnet.tsx';
import { Spelruta } from './spelruta.tsx';
import { Tagningen } from './tagningen.tsx';
import { Vagarna } from './vagarna.tsx';

type Val = {
  ruta: Ruta | null; rutor: readonly Ruta[]; urval: Urval; spelas: Spelunderlag | null; onTillKartan: () => void; ref?: Ref<HTMLDivElement>;
  /** Filnamnen på klippen som har ett spår, och därför går att justera. */
  medSpar: readonly string[];
};

/**
 * Klippkortet för rutan som är vald. Filen äger bara ordningen och den valda vägen, och varje del har en egen fil. ref är hela
 * kortet: på en smal skärm ligger det under kartan, och då flyttar kartan fokus hit.
 */
export function Hogerruta({ ruta, onTillKartan, ref, ...resten }: Val): ReactNode {
  return (
    <section ref={ref} aria-label={ord.klippkortet} tabIndex={-1} data-vald={ruta?.id ?? ''} className="min-w-0 self-start rounded-lg">
      <Kort>
        {ruta ? <Delarna ruta={ruta} {...resten} /> : <p className="text-md text-pretty text-svag">{ord.valjRuta}</p>}
        {ruta ? (
          <Knapp className="mt-5 lg:hidden" onClick={onTillKartan}>
            {ord.tillKartan}
          </Knapp>
        ) : null}
      </Kort>
    </section>
  );
}

function Delarna({ ruta, rutor, urval, spelas, medSpar }: Omit<Val, 'ruta' | 'onTillKartan' | 'ref'> & { ruta: Ruta }) {
  const [val, setVal] = useState<{ ruta: string; vag: string | null; justera?: 'oppen' | 'stangd' }>({ ruta: ruta.id, vag: null });
  // En ny ruta börjar alltid på sin första väg, också när man kommer tillbaka till den.
  if (val.ruta !== ruta.id) setVal({ ruta: ruta.id, vag: null });
  const vag = ruta.vagar.find(({ id }) => id === val.vag) ?? forstaVagen(ruta, urval);
  const skal = halskal(ruta, urval);
  // Ett hål har ingen knapp, men ett filter stänger inte ett läge som redan är öppet.
  const far = farJusteras(!vag || (skal && val.justera !== 'oppen') ? null : vag.klipp[0]!);
  const tillJustera = (justera: 'oppen' | 'stangd') => () => setVal({ ruta: ruta.id, vag: vag?.id ?? null, justera });
  // Ett läge i stället för resten av kortet, så att bara en scen finns.
  if (vag && spelas && far === 'ja' && val.justera === 'oppen') {
    return (
      <div className="flex min-w-0 flex-col gap-5">
        <Namnet ruta={ruta} vag={vag} />
        <Justera vald={{ ruta, vag }} rutor={rutor} urval={urval} spelas={spelas} onKlar={tillJustera('stangd')} />
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Namnet ruta={ruta} vag={vag} />
      {skal ? <Halet skal={skal} /> : null}
      {vag && ruta.vagar.length > 1 ? <Vagarna key={ruta.id} vagar={ruta.vagar} vald={vag.id} onByt={(id) => setVal({ ruta: ruta.id, vag: id })} /> : null}
      {/* Utan nyckel, så att scenen är kvar när man byter ruta. */}
      <Spelruta vald={vag && { ruta, vag }} rutor={rutor} urval={urval} spelas={spelas} />
      <Justerknapp
        key={vag?.id}
        far={far}
        harSpar={spelas !== null && vag !== null && medSpar.includes(filnamn({ ruta, vag }))}
        fokus={val.justera === 'stangd'}
        onOppna={tillJustera('oppen')}
      />
      {vag ? <Klippen ruta={ruta} vag={vag} /> : null}
      {vag ? <Tagningen vag={vag} /> : null}
    </div>
  );
}
