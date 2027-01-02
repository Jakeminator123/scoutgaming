import { ENSKARM, Uppslag, type Uppslagsval } from '@scout/visning-uppslag';
import { PilVanster } from '@scout/visning-utseende/ikoner';
import Link from 'next/link';
import type { ReactElement, ReactNode } from 'react';
import { hemmet, type Spelaruppgifter } from '../app/profil/spelaruppgifter.ts';
import { bordet } from '../texter/spelare/bordet.ts';
import type { Menyvag } from './spelarmeny.ts';
import { Spelarram } from './spelarram.tsx';

/** Spelarens egna sidor: samma huvud som i lobbyn, vägen tillbaka dit, rubriken och innehållet. Allt på profilens språk. */
export function Spelarsida({
  har,
  rubrik,
  ingress,
  vy,
  uppgifter: { spelare, bolag },
  children,
}: {
  /** Sidan man är på. Den märks i menyn. */
  har: Menyvag;
  rubrik: string;
  ingress?: string;
  /** Platsen i rummet. */
  vy: Uppslagsval['vy'];
  uppgifter: Spelaruppgifter;
  children: ReactNode;
}): ReactElement {
  const { sprak } = spelare;
  const hem = hemmet(bolag);
  return (
    <Spelarram
      sprak={sprak}
      spelare={{ lage: 'inne', ...spelare }}
      tillbaka={har}
      bolag={bolag ?? undefined}
      har={har}
      efter={hem.efterUtloggning}
      steg={har}
    >
      <Uppslag
        {...ENSKARM}
        vy={vy}
        bord="grafit"
        dealer="grafit"
        lag
        rubrik={rubrik}
        ingress={ingress}
        ovan={
          <Link
            href={hem.lobby}
            prefetch={false}
            transitionTypes={['bakat']}
            className="group -ml-1 inline-flex min-h-11 items-center gap-2 self-start rounded-md px-1 text-md text-skrift/80 transition-colors duration-200 hover:text-skrift"
          >
            <PilVanster aria-hidden className="size-5 transition-[translate] duration-300 ease-mjuk group-hover:-translate-x-1" />
            {bordet[sprak].lobby}
          </Link>
        }
      >
        {children}
      </Uppslag>
    </Spelarram>
  );
}
