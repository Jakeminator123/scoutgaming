import type { ReactElement } from 'react';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import type { Kortbild as Kortet } from './bordsvy.ts';
import type { Bordstexter } from './texter.ts';

/** Röd på kortets ljusa yta. Utseendet har ingen sådan färg, för den finns bara på spelkort. */
const ROD = '#b3261e';
/** Utan det sista tecknet ritar en del telefoner färgen som en emoji. */
const tecken = (farg: string): string => `${farg}\uFE0E`;

function Kortbild({ kort: { nyckel, kort }, ord }: { kort: Kortet; ord: Bordstexter }): ReactElement {
  return (
    <svg
      viewBox="0 0 64 90" role="img" aria-label={kort ? ord.kort.namn(kort) : ord.kort.vant} data-kort={nyckel}
      className="block w-(--kort) forced-color-adjust-none font-rubrik drop-shadow-md"
    >
      {kort ? (
        <g fill={kort.s === '♥' || kort.s === '♦' ? ROD : 'var(--color-pa-accent)'}>
          <rect x="0.5" y="0.5" width="63" height="89" rx="7" className="fill-skrift stroke-bakgrund/30" />
          <text x="5" y="23" fontSize="21" fontWeight="700" letterSpacing="-1">{kort.r}</text>
          <text x="5" y="42" fontSize="17">{tecken(kort.s)}</text>
          <text x="45" y="76" fontSize="36" textAnchor="middle">{tecken(kort.s)}</text>
        </g>
      ) : (
        <>
          <rect x="1" y="1" width="62" height="88" rx="7" strokeWidth="1.5" className="fill-bakgrund stroke-accent" />
          <rect x="7" y="7" width="50" height="76" rx="4" className="fill-none stroke-accent/40" />
          <text x="32" y="54" fontSize="26" textAnchor="middle" className="fill-accent">{tecken('♠')}</text>
        </>
      )}
    </svg>
  );
}

/** Korten i en hand, omlott så att hörnet på varje kort syns. Klassen sätter kortets bredd med --kort. */
export function Kortrad({ kort, ord, className }: { kort: readonly Kortet[]; ord: Bordstexter; className?: string }): ReactElement {
  return (
    <ul className={klassnamn('flex min-h-[calc(var(--kort)*1.41)] max-w-full', className)}>
      {kort.map((k) => (
        <li key={k.nyckel} className="w-[calc(var(--kort)*0.46)] min-w-0 last:w-(--kort) last:shrink-0"><Kortbild kort={k} ord={ord} /></li>
      ))}
    </ul>
  );
}
