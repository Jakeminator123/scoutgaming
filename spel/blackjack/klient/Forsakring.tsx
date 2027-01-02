import { Knapp } from '@scout/visning-utseende';
import { belopp } from '@scout/visning-utseende/belopp';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { type ReactElement, useId } from 'react';
import { knappnyckel } from './fokus.ts';
import type { Konsoldel } from './Mer.tsx';

/** Konsolens två rader: Ta kort och Stannas, och den under. På dator ligger den andra i markernas kolumn. Platserna står i matt.ts. */
export const RAD = '@container grid w-full grid-cols-6 gap-2 empty:hidden min-[861px]:col-start-2 min-[861px]:row-start-1';
export const RAD_UNDER = '@container grid w-full grid-cols-6 gap-2 empty:hidden min-[861px]:col-start-1 min-[861px]:row-start-1 min-[861px]:max-w-[328px] min-[861px]:justify-self-end';

/** En knapp i skivan som inte är den fyllda. */
export const LUGN = 'border-skrift/15 bg-upphojd not-disabled:hover:border-skrift/40';

/** Ja och Nej där Ta kort och Stanna annars ligger. I paus finns bara Nej, på sin egen plats. Beloppet är för alla mina händer. */
export function Forsakring({ bild: { konsol: { forsakra }, valuta, sprak }, kommando, ansluten, ord: { forsakring: texter }, vidTryck }: Konsoldel): ReactElement | null {
  const id = useId();
  if (!ansluten || !forsakra) return null;
  const knapp = (ja: boolean, plats: string): ReactElement => {
    const nyckel = knappnyckel({ slag: 'forsakra', ja });
    return (
      <Knapp
        storlek="stor" rund={false} sprak={sprak} data-knapp={nyckel} aria-describedby={id} laddar={kommando.lage === 'skickar' && knappnyckel(kommando.tryck) === nyckel}
        aria-disabled={kommando.lage !== 'ledig' || undefined} onClick={() => vidTryck({ slag: 'forsakra', ja })}
        className={klassnamn('min-w-0 px-1', LUGN, plats, kommando.lage === 'osakert' && 'opacity-60')}
      >
        {ja ? texter.ja : texter.nej}
      </Knapp>
    );
  };
  return (
    <>
      <div className={RAD}>
        {forsakra.ja ? knapp(true, 'col-start-1 col-span-3') : null}
        {knapp(false, 'col-start-4 col-span-3')}
      </div>
      <p id={id} className={klassnamn(RAD_UNDER, 'block text-sm text-pretty text-svag max-[376px]:text-xs')}>
        {forsakra.ja && forsakra.belopp !== null ? <span className="text-skrift">{texter.kostar(belopp(forsakra.belopp, valuta, sprak))}. </span> : null}{texter.text}
      </p>
    </>
  );
}
