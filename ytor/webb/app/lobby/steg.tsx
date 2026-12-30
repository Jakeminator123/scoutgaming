import { Bock } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import Link from 'next/link';
import { lobby } from '../../texter/spelare/lobby.ts';
import type { Sprak } from '../../texter/sprak.ts';
import { LastSteg, STEGRING, STEGRUTA } from './last-steg.tsx';

/** Stegen i Scouts lobby, alltid lika höga. valt är spelbolagets namn. byt är vägen tillbaka till spelbolagen, och saknas när det bara finns ett. */
export function Steg({ sprak, valt, byt }: { sprak: Sprak; valt?: string; byt?: string }) {
  const ord = lobby[sprak].steg;
  return (
    <nav aria-label={ord.namn}>
      <ol className="flex flex-wrap gap-2">
        {valt === undefined ? (
          <>
            <li className="flex min-w-0">
              <Aktuellt nr={1} namn={ord.bolag} lage={ord.aktuellt} />
            </li>
            <li className="flex min-w-0">
              <LastSteg namn={ord.bord} lage={ord.last} forst={ord.valjBolagForst} />
            </li>
          </>
        ) : (
          <>
            <li className="flex min-w-0">
              <Klart namn={ord.bolag} lage={ord.klart} valt={valt} byt={byt} bytord={ord.bytBolag} />
            </li>
            <li className="flex min-w-0">
              <Aktuellt nr={2} namn={ord.bord} lage={ord.aktuellt} />
            </li>
          </>
        )}
      </ol>
    </nav>
  );
}

function Aktuellt({ nr, namn, lage }: { nr: number; namn: string; lage: string }) {
  return (
    <span aria-current="step" className={klassnamn(STEGRUTA, 'border-accent')}>
      <span className={klassnamn(STEGRING, 'border-accent bg-accent font-medium text-pa-accent')}>{nr}</span>
      {namn} <span className="sr-only">{lage}</span>
    </span>
  );
}

function Klart({ namn, lage, valt, byt, bytord }: { namn: string; lage: string; valt: string; byt?: string; bytord: string }) {
  const innehall = (
    <>
      <span className={klassnamn(STEGRING, 'border-accent text-accent')}>
        <Bock aria-hidden strokeWidth={3} />
      </span>
      <span className="sr-only">
        {namn} {lage}
      </span>
      <span className={klassnamn('max-w-56 truncate', byt !== undefined && 'underline-offset-4 max-sm:underline')}>{valt}</span>
    </>
  );
  if (byt === undefined) return <span className={klassnamn(STEGRUTA, 'border-linje')}>{innehall}</span>;
  return (
    <Link href={byt} prefetch={false} className={klassnamn(STEGRUTA, 'border-faltkant transition-colors duration-150 hover:border-accent')}>
      {innehall}
      <span className="shrink-0 text-sm text-svag underline underline-offset-4 max-sm:sr-only">{bytord}</span>
    </Link>
  );
}
