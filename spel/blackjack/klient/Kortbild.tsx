import type { ReactElement } from 'react';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import type { Kortbild as Kortet } from './bordsvy.ts';
import type { Bordstexter } from './texter.ts';

/** Röd på kortets ljusa yta, och baksidans mörka. Utseendet har inga sådana färger, för de finns bara på spelkort. */
const ROD = '#b3202c', BAKSIDA = '#14171a', STREK = '#23292d';
/** Utan det sista tecknet ritar en del telefoner färgen som en emoji. */
const tecken = (farg: string): string => `${farg}\uFE0E`;

function Kortbild({ kort: { nyckel, kort }, ord }: { kort: Kortet; ord: Bordstexter }): ReactElement {
  return (
    <svg
      viewBox="0 0 64 90" role="img" aria-label={kort ? ord.kort.namn(kort) : ord.kort.vant} data-kort={nyckel}
      // Kortet glider på plats när det kommer. Det är aldrig genomskinligt: ett kort som ligger på bordet går alltid att läsa.
      className="block w-(--kort) forced-color-adjust-none font-rubrik drop-shadow-[0_3px_5px_#0007] transition-[translate] duration-300 ease-mjuk starting:-translate-y-2"
    >
      {kort ? (
        <g fill={kort.s === '♥' || kort.s === '♦' ? ROD : 'var(--color-pa-accent)'}>
          <rect x="0.5" y="0.5" width="63" height="89" rx="7" className="fill-skrift stroke-bakgrund/30" />
          <text x="5" y="24" fontSize="23" fontWeight="600" letterSpacing="-1.5">{kort.r}</text>
          <text x="5" y="42" fontSize="16">{tecken(kort.s)}</text>
          <text x="44" y="79" fontSize="35" textAnchor="middle">{tecken(kort.s)}</text>
        </g>
      ) : (
        <>
          <rect x="0.75" y="0.75" width="62.5" height="88.5" rx="7" strokeWidth="1.5" fill={BAKSIDA} className="stroke-accent/80" />
          <path d="M6 22 22 6M6 40 40 6M6 58 58 6M6 76 58 24M14 84 58 40M32 84 58 58M50 84 58 76" stroke={STREK} strokeWidth="3" />
          {/* Sökaren ur märket, mitt på baksidan. */}
          <g fill="none" strokeWidth="2.4" strokeLinecap="square" className="stroke-accent" transform="translate(18.5 31.5) scale(0.27)">
            <rect x="-8" y="-8" width="116" height="116" rx="12" stroke="none" fill={BAKSIDA} />
            <path d="M8 22V8h14M78 8h14v14M92 78v14H78M22 92H8V78M68 36c0-8-8-12-18-12s-18 4-18 12c0 14 36 14 36 28 0 8-8 12-18 12s-18-4-18-12" strokeWidth="8" />
          </g>
        </>
      )}
    </svg>
  );
}

/**
 * Korten i en hand. Klassen sätter kortets bredd med --kort. På filten ligger de omlott, så att hörnet på varje kort syns. Med
 * `isar` ligger de bredvid varandra så länge de ryms, och omlott först när de är många.
 */
export function Kortrad({ kort, ord, isar = false, className }: { kort: readonly Kortet[]; ord: Bordstexter; isar?: boolean; className?: string }): ReactElement {
  return (
    <ul className={klassnamn('flex min-h-[calc(var(--kort)*1.41)] max-w-full', isar && 'min-w-0', className)}>
      {kort.map((k) => (
        <li key={k.nyckel} className={klassnamn('min-w-0 last:shrink-0', isar ? 'pr-1.5 last:pr-0' : 'w-[calc(var(--kort)*0.46)] last:w-(--kort)')}><Kortbild kort={k} ord={ord} /></li>
      ))}
    </ul>
  );
}
