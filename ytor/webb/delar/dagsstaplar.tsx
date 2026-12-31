import { PilNer } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { rapportord } from '../texter/rapport.ts';
import { type Rapport, staplar } from './rapport.ts';

/**
 * Insatsen per dag, i vanlig SVG utan skript. Den som pekar på en dag får dagens tal, och under bilden ligger samma tal som en
 * lista. En dag utan rundor är ett streck längs botten. Skärmläsaren läser den högsta dagen, och sedan listan.
 */
export function Dagsstaplar({ rapport }: { rapport: Pick<Rapport, 'perDag' | 'valuta'> }) {
  const { staplar: dagarna, hogst } = staplar(rapport);
  const bredd = 100 / dagarna.length;
  return (
    // Sju staplar över en hel datorskärm blir block. Trettio får ta hela bredden.
    <div className={klassnamn('min-w-0', dagarna.length <= 7 && 'max-w-2xl')}>
      <p className="text-sm text-svag tabular-nums">{hogst}</p>
      <svg role="img" aria-label={`${rapportord.perDag.rubrik}. ${hogst}`} className="mt-3 h-36 w-full border-b border-faltkant sm:h-44">
        {dagarna.map(({ dag, hojd, text }, nr) => (
          <g key={dag} className="group">
            <title>{`${dag}: ${text}`}</title>
            {/* Hela dagens bredd och höjd går att peka på, inte bara stapeln. */}
            <rect x={`${nr * bredd}%`} width={`${bredd}%`} height="100%" className="fill-transparent" />
            <rect
              x={`${(nr + 0.14) * bredd}%`}
              width={`${0.72 * bredd}%`}
              y={hojd > 0 ? `${100 - Math.max(hojd, 2)}%` : '99%'}
              height={hojd > 0 ? `${Math.max(hojd, 2)}%` : '1%'}
              rx={hojd > 0 ? 3 : 0}
              className={hojd > 0 ? 'fill-svag group-hover:fill-accent' : 'fill-faltkant'}
            />
          </g>
        ))}
      </svg>
      <div aria-hidden className="mt-1.5 flex flex-wrap justify-between gap-x-4 text-xs text-svag">
        <span>{dagarna[0]?.dag}</span>
        <span>{dagarna.at(-1)?.dag}</span>
      </div>
      <details className="group mt-2">
        <summary className="-mx-3 inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md border border-transparent px-3 text-md font-medium hover:bg-upphojd [&::-webkit-details-marker]:hidden">
          {rapportord.perDag.visa}
          <PilNer aria-hidden className="size-4 text-svag transition-transform duration-150 group-open:rotate-180" />
        </summary>
        <ul className="mt-2 grid text-sm tabular-nums">
          {dagarna.toReversed().map(({ dag, text }) => (
            <li key={dag} className="flex flex-wrap gap-x-4 gap-y-0.5 border-t border-linje py-2">
              <span className="min-w-28 font-medium">{dag}</span>
              <span className="min-w-0 text-svag wrap-anywhere">{text}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
