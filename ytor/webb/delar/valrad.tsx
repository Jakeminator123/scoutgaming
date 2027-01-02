import { Bock, PilHoger } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Overbild } from './overbild.tsx';

const RAD =
  'relative flex min-h-19 min-w-0 items-center gap-4 border-b border-linje py-3.5 scroll-mb-48 ' +
  // Linjen under raden blir lime från vänster när raden är vald, som strecken i filmens tidslinje.
  'after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:origin-left after:scale-x-0 after:rounded-full after:bg-accent ' +
  'after:transition-transform after:duration-500 after:ease-mjuk aria-[current]:after:scale-x-100';

/**
 * En rad att välja i lobbyn: namnet stort, och det som skiljer den från de andra under. `rad` är namnet som rummet känner igen den på.
 * `bild` är scenens egen bild, ur bildadress på servern.
 */
export function Valrad({ href, rad, namn, fakta, bild = null, valt, ersatt = false, hel = false, kommer }: {
  href: string;
  rad: string;
  namn: string;
  fakta?: ReactNode;
  bild?: string | null;
  /** Ordet på den valda raden, så att valet inte bara är en färg. */
  valt?: string | undefined;
  /** Sidan står kvar där den är, för ett val som bara ändrar en del av den. */
  ersatt?: boolean;
  /** Sidan ligger i en annan app, som studion, och laddas hel. */
  hel?: boolean;
  /** Ordet på en rad vars sida inte finns än. Då är raden ingen länk. */
  kommer?: string | undefined;
}) {
  const innehall = (
    <>
      {bild ? (
        <span aria-hidden className="relative aspect-video w-24 shrink-0 overflow-hidden rounded-sm bg-upphojd sm:w-28">
          <Overbild bild={bild} />
        </span>
      ) : null}
      <span className="min-w-0 flex-1 transition-[translate] duration-300 ease-mjuk group-hover:translate-x-1.5">
        <span className="block font-rubrik text-2xl leading-tight font-medium wrap-anywhere">{namn}</span>
        {fakta ? <span className="mt-1 block text-md text-skrift/75">{fakta}</span> : null}
      </span>
      {valt ? (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-md font-medium text-accent">
          <Bock aria-hidden className="size-4" strokeWidth={3} />
          {valt}
        </span>
      ) : kommer ? (
        <span className="shrink-0 text-md text-svag">{kommer}</span>
      ) : (
        <PilHoger
          aria-hidden
          className={klassnamn('size-6 shrink-0 text-svag transition-[translate,color] duration-300 ease-mjuk', 'group-hover:translate-x-1 group-hover:text-skrift')}
        />
      )}
    </>
  );
  if (kommer) return <div className={`${RAD} text-svag`}>{innehall}</div>;
  const val = { href, 'data-rad': rad, 'aria-current': valt ? true : undefined, className: `group ${RAD}` } as const;
  if (hel) return <a {...val}>{innehall}</a>;
  return (
    <Link {...val} prefetch={false} scroll={!ersatt} transitionTypes={ersatt ? [] : ['framat']}>
      {innehall}
    </Link>
  );
}
