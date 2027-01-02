import { studio } from '../texter/studio.ts';
import type { Studiomeny } from './meny.ts';
import { menyFor } from './meny.ts';
import { Studiolank } from './studiolank.tsx';

/**
 * Stegen i avdelningen där man är, som filmens tidslinje: ett streck med ett ord under, i samma linje som stegen i lobbyn. Strecket är
 * fyllt fram till steget man står på. Alla går att trycka på, också det man står på: då öppnas det från början.
 */
export function Stegen({ nr }: { nr: number }) {
  const { steg }: Studiomeny = menyFor(nr);
  if (!steg) return null;
  return (
    <nav aria-label={studio.meny}>
      <ol className="flex max-w-md gap-1.5">
        {steg.steg.map((ett) => (
          <li key={ett.nr} className="streck flex flex-1" style={{ '--andel': ett.nr <= nr ? 1 : 0 } as never}>
            <Studiolank
              till={ett.vag}
              aria-current={ett.nr === nr ? 'step' : undefined}
              className={
                'flex min-h-11 w-full min-w-0 items-start rounded-sm pt-3 text-md leading-snug text-svag transition-colors duration-200 ' +
                'hover:text-skrift aria-[current=step]:text-skrift'
              }
            >
              <span className="min-w-0 wrap-break-word">{ett.namn}</span>
            </Studiolank>
          </li>
        ))}
      </ol>
    </nav>
  );
}
