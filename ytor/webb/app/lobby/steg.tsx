import Link from 'next/link';
import type { ReactNode } from 'react';
import { lobby } from '../../texter/spelare/lobby.ts';
import type { Sprak } from '../../texter/sprak.ts';
import { LastSteg, STEGRUTA } from './last-steg.tsx';

/** Stegen i Scouts lobby, alltid lika höga. valt är spelbolagets namn. byt är vägen tillbaka till spelbolagen, och saknas när det bara finns ett. */
export function Steg({ sprak, valt, byt }: { sprak: Sprak; valt?: string; byt?: string | undefined }) {
  const ord = lobby[sprak].steg;
  return (
    <nav aria-label={ord.namn}>
      <ol className="grid max-w-md grid-cols-2 gap-1.5">
        {valt === undefined ? (
          <>
            <Steget klart>
              <Aktuellt namn={ord.bolag} lage={ord.aktuellt} />
            </Steget>
            <Steget>
              <LastSteg namn={ord.bord} lage={ord.last} forst={ord.valjBolagForst} />
            </Steget>
          </>
        ) : (
          <>
            <Steget klart>
              <Klart namn={ord.bolag} lage={ord.klart} valt={valt} byt={byt} bytord={ord.bytBolag} />
            </Steget>
            <Steget klart>
              <Aktuellt namn={ord.bord} lage={ord.aktuellt} />
            </Steget>
          </>
        )}
      </ol>
    </nav>
  );
}

/** Strecket är lime fram till steget man är på. */
const Steget = ({ klart = false, children }: { klart?: boolean; children: ReactNode }) => (
  <li className="streck flex" style={{ '--andel': klart ? 1 : 0 } as never}>
    {children}
  </li>
);

function Aktuellt({ namn, lage }: { namn: string; lage: string }) {
  return (
    <span aria-current="step" className={STEGRUTA}>
      <span>
        {namn} <span className="sr-only">{lage}</span>
      </span>
    </span>
  );
}

function Klart({ namn, lage, valt, byt, bytord }: { namn: string; lage: string; valt: string; byt: string | undefined; bytord: string }) {
  const innehall = (
    <>
      <span className="sr-only">
        {namn} {lage}
      </span>
      <span className="max-w-full truncate">{valt}</span>
    </>
  );
  if (byt === undefined) return <span className={STEGRUTA}>{innehall}</span>;
  return (
    <Link href={byt} prefetch={false} transitionTypes={['bakat']} className={`${STEGRUTA} group rounded-sm`}>
      {innehall}
      <span className="text-sm text-svag underline underline-offset-4 transition-colors duration-200 group-hover:text-skrift">{bytord}</span>
    </Link>
  );
}
