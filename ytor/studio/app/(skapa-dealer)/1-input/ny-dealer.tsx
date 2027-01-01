import type { Personkort } from '@scout/innehall-personer/format';
import { Marke, Sektion } from '@scout/visning-utseende';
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

/** Listan över sätten. Raderna har ingen ram, för en rad med ram ser ut att gå att trycka på. */
export function NyDealer({ personer }: { personer: readonly Personkort[] }) {
  return (
    <Sektion rubrik={ord.rubrik} rad={ord.rad}>
      <ul aria-label={ord.rubrik} className="divide-y divide-linje">
        {SATTEN.map(({ id, Ruta }) => (
          <li key={id} className="py-4 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="shrink-0 text-svag [&_svg]:size-5">{IKON[id]}</span>
              <div className="min-w-0 flex-1 basis-40 wrap-break-word">
                <h3 className="text-md font-medium">{ord.satt[id].namn}</h3>
                <p className="mt-0.5 text-base text-svag">{ord.satt[id].rad}</p>
              </div>
              {Ruta ? null : <Marke>{ord.kommer}</Marke>}
            </div>
            {Ruta ? (
              <div className="mt-4">
                <Ruta personer={personer} />
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </Sektion>
  );
}
