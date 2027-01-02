import type { Personkort } from '@scout/innehall-personer/format';
import { Sektion } from '@scout/visning-utseende';
import { Bilder, Film } from '@scout/visning-utseende/ikoner';
import type { ComponentType, ReactNode } from 'react';
import { nyDealer as ord } from '../../../texter/personer.ts';
import { Filmdealer } from './filmdealer.tsx';
import { TaEmot } from './ta-emot.tsx';

/**
 * Ett sätt att få en ny dealer. Leveransen som bygger sättet skriver sin egen fil bredvid, med 'use client', och byter null på
 * sin rad mot komponenten. Inget annat på sidan ändras.
 */
export type Satt = {
  id: 'fardig-docka' | 'filmdealer' | 'fardig-figur' | 'bilder';
  /** null: sättet är inte byggt, och raden säger Kommer. personer är alla, också de som inte är klara att använda. */
  Ruta: ComponentType<{ personer: readonly Personkort[] }> | null;
};

// Kommentaren före en rad säger vilken leverans som byter just den raden. Så krockar de aldrig.
export const SATTEN: readonly Satt[] = [
  // 6.7-4
  { id: 'bilder', Ruta: null },
  // 6.7-1
  { id: 'fardig-figur', Ruta: null },
  // 6.3-3
  { id: 'fardig-docka', Ruta: TaEmot },
  // 6.3-5
  { id: 'filmdealer', Ruta: Filmdealer },
];

/** En figur i linjer, som i förhandsvisningen. En färdig docka har leder, en färdig figur har inga. */
const Figur = ({ leder = false }: { leder?: boolean }) => (
  <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <circle cx={12} cy={5} r={3} />
    <path d="M12 8v7M5 12l7-2 7 2M8 22l4-7 4 7" />
    {leder ? [[5, 12], [19, 12], [12, 15], [8, 22], [16, 22]].map(([x, y]) => <circle key={`${x} ${y}`} cx={x} cy={y} r={1.4} fill="currentColor" />) : null}
  </svg>
);
const IKON: Readonly<Record<Satt['id'], ReactNode>> = {
  bilder: <Bilder aria-hidden />, 'fardig-figur': <Figur />, 'fardig-docka': <Figur leder />, filmdealer: <Film aria-hidden />,
};

/** Det som går att använda står först. Ordningen i `SATTEN` följer leveranserna. */
const I_ORDNING = SATTEN.toSorted((ett, annat) => Number(ett.Ruta === null) - Number(annat.Ruta === null));

/** Listan över sätten, med knappen i radens andra ände. Det som inte finns än är tystare. */
export function NyDealer({ personer }: { personer: readonly Personkort[] }) {
  return (
    <Sektion rubrik={ord.rubrik} rad={ord.rad}>
      <ul aria-label={ord.rubrik} className="border-t border-linje">
        {I_ORDNING.map(({ id, Ruta }) => (
          <li key={id} className="@container flex min-w-0 flex-wrap items-center gap-x-5 gap-y-4 border-b border-linje py-6">
            <span className="shrink-0 self-start pt-1 text-svag [&_svg]:size-6">{IKON[id]}</span>
            <div className="min-w-0 flex-1 basis-48 wrap-break-word">
              <h3 className={`text-2xl ${Ruta ? '' : 'text-skrift/60'}`}>{ord.satt[id].namn}</h3>
              <p className="mt-1.5 text-md text-pretty text-svag">{ord.satt[id].rad}</p>
            </div>
            {Ruta ? <div className="max-sm:basis-full max-sm:@min-[16rem]:pl-11"><Ruta personer={personer} /></div> : <span className="text-md text-svag">{ord.kommer}</span>}
          </li>
        ))}
      </ul>
    </Sektion>
  );
}
