import { PilNer } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import type { CSSProperties } from 'react';
import { rapportord } from '../texter/rapport.ts';
import { type Rapport, staplar } from './rapport.ts';

// Raden över staplarna är den högsta dagens, tills någon pekar på en annan dag.
const RADEN = 'absolute inset-x-0 top-0 text-base text-pretty text-skrift/90 tabular-nums transition-opacity duration-200';

/**
 * Insatsen per dag, utan skript. Den som pekar på en dag får dagens tal i raden över staplarna, och under ligger samma tal som en lista.
 * En dag utan rundor är ett streck längs botten. Skärmläsaren läser den högsta dagen, och sedan listan.
 */
export function Dagsstaplar({ rapport }: { rapport: Pick<Rapport, 'perDag' | 'valuta'> }) {
  const { staplar: dagarna, hogst } = staplar(rapport);
  return (
    <div className="min-w-0">
      <p className="sr-only">{`${rapportord.perDag.rubrik}. ${hogst}`}</p>
      <div aria-hidden className="group/staplar relative pt-14 sm:pt-10">
        <p className={klassnamn(RADEN, 'group-has-[[data-dag]:hover]/staplar:opacity-0')}>{hogst}</p>
        <div className="flex h-36 border-b border-b-linje liggande:h-28">
          {dagarna.map(({ dag, hojd, text }) => (
            // Hela dagens bredd och höjd går att peka på, inte bara stapeln.
            <div key={dag} data-dag className="group/dag flex h-full min-w-0 flex-1 items-end justify-center px-px">
              <p className={klassnamn(RADEN, 'pointer-events-none opacity-0 group-hover/dag:opacity-100')}>{`${dag}: ${text}`}</p>
              <span
                style={{ height: `${Math.max(hojd, 2)}%` } as CSSProperties}
                className={klassnamn(
                  'w-full max-w-6 transition-colors duration-200',
                  hojd === 0 ? 'max-h-0.5 bg-faltkant' : 'rounded-t-[4px] bg-skrift/45 group-hover/dag:bg-skrift',
                  hojd === 100 && 'bg-skrift/90',
                )}
              />
            </div>
          ))}
        </div>
      </div>
      <div aria-hidden className="mt-2 flex flex-wrap justify-between gap-x-4 text-sm text-svag">
        <span>{dagarna[0]?.dag}</span>
        <span>{dagarna.at(-1)?.dag}</span>
      </div>
      <details className="group/lista mt-1">
        <summary className="-mx-3 inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-full border border-transparent px-3 text-md font-medium text-svag transition-colors duration-200 hover:bg-skrift/10 hover:text-skrift [&::-webkit-details-marker]:hidden">
          {rapportord.perDag.visa}
          <PilNer aria-hidden className="size-4 transition-transform duration-200 group-open/lista:rotate-180" />
        </summary>
        <ul className="mt-2 grid text-base tabular-nums">
          {dagarna.toReversed().map(({ dag, text }) => (
            <li key={dag} className="flex flex-wrap gap-x-4 gap-y-0.5 border-t border-linje py-2.5">
              <span className="min-w-28 font-medium">{dag}</span>
              <span className="min-w-0 text-svag wrap-anywhere">{text}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
