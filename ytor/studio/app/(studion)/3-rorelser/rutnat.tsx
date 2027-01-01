import { type KeyboardEvent, useRef, useState } from 'react';
import { kartan as ord } from '../../../texter/kartan.ts';
import { laget, type Rutnat as Nat, type Urval } from './karta.ts';
import { Ruta } from './ruta.tsx';
import { nastaCell } from './tangenter.ts';

type Val = { namn: string; nat: Nat; kolumn: (nr: number) => string; urval: Urval; vald: string | null; onVal: (id: string) => void };

/**
 * Plats gånger kort eller hand. Ett enda stopp för Tab: rutan man stod på senast, annars den valda, annars den första.
 * På en smal skärm rullar tabellen i sin egen ram, och platsens namn står kvar till vänster.
 */
export function Rutnat({ namn, nat, kolumn, urval, vald, onVal }: Val) {
  const tabellen = useRef<HTMLTableElement>(null);
  const [senast, setSenast] = useState<string | null>(null);
  const alla = nat.rader.flatMap(({ rutor }) => rutor.flatMap((ruta) => (ruta ? [ruta.id] : [])));
  const stopp = [senast, vald].find((id) => id !== null && alla.includes(id)) ?? alla[0];

  const flytta = (handelse: KeyboardEvent, rad: number, kol: number) => {
    // Alt och pil är webbläsarens Tillbaka.
    if (handelse.altKey || handelse.ctrlKey || handelse.metaKey || handelse.shiftKey) return;
    const till = nastaCell(nat, [rad, kol], handelse.key);
    if (!till) return;
    handelse.preventDefault();
    const id = nat.rader[till[0]]?.rutor[till[1]]?.id;
    if (id) tabellen.current?.querySelector<HTMLElement>(`[data-ruta="${CSS.escape(id)}"]`)?.focus();
  };

  return (
    <div className="-m-1 overflow-x-auto scroll-pl-20 p-1">
      <table ref={tabellen} aria-label={namn} className="w-full border-separate border-spacing-1">
        <thead>
          <tr>
            <td aria-hidden className="sticky left-0 z-10 bg-bakgrund" />
            {nat.kolumner.map((nr) => (
              <th key={nr} scope="col" className="pb-1 text-xs font-medium whitespace-nowrap text-svag">
                {kolumn(nr)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {nat.rader.map(({ plats, rutor }, rad) => (
            <tr key={plats ?? 'dealern'}>
              <th scope="row" className="sticky left-0 z-10 w-16 bg-bakgrund pr-2 text-left text-sm font-medium whitespace-nowrap">
                {plats === null ? ord.dealern : ord.plats(plats)}
              </th>
              {rutor.map((ruta, kol) => (
                <td key={nat.kolumner[kol]} className="p-0" onKeyDown={(handelse) => flytta(handelse, rad, kol)}>
                  {ruta ? (
                    <Ruta
                      ruta={ruta}
                      lage={laget(ruta, urval)}
                      vald={ruta.id === vald}
                      tabIndex={ruta.id === stopp ? 0 : -1}
                      onVal={onVal}
                      onFocus={() => setSenast(ruta.id)}
                    />
                  ) : (
                    // Lika stor som en ruta, så att raderna och kolumnerna inte flyttar sig när rutor döljs.
                    <span className="block h-11 min-w-11" />
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
