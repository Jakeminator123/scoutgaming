import { PilHoger } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import type { ReactNode } from 'react';
import type { Studiovag } from '../sidor.ts';
import { Studiolank } from './studiolank.tsx';

/** Pilen sist på en rad som leder vidare. Den går ett litet steg när raden är under pekaren. */
export const RADPIL = 'size-6 shrink-0 text-svag transition-[translate,color] duration-300 ease-mjuk group-hover:translate-x-1 group-hover:text-skrift';
/** Texten på raden glider åt samma håll. Aldrig på länken eller runt den: då blir dess tryckyta bara det som glider, och inte hela raden. */
const RADTEXT = 'block transition-[translate] duration-300 ease-mjuk group-hover:translate-x-1.5';

/** En stor rad som leder till en sida, med en tunn linje under, som raderna i lobbyn. Hela raden går att trycka på. Är en <li>. */
export function Lankrad({ till, namn, rubrik: Rubrik = 'h2', className, children }: {
  till: Studiovag;
  namn: string;
  rubrik?: 'h2' | 'h3';
  className?: string;
  children?: ReactNode;
}) {
  return (
    <li className={klassnamn('group relative flex min-w-0 items-center gap-5 border-b border-linje py-5', className)}>
      <div className="min-w-0 flex-1">
        <Rubrik className="text-2xl">
          <Studiolank till={till} className="after:absolute after:inset-0 after:rounded-sm">
            <span className={RADTEXT}>{namn}</span>
          </Studiolank>
        </Rubrik>
        {children ? <div className={RADTEXT}>{children}</div> : null}
      </div>
      <PilHoger aria-hidden className={RADPIL} />
    </li>
  );
}
