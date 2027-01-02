import { ENSKARM, type Uppslagsval } from '@scout/visning-uppslag';
import { PilVanster } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Lobbyrum, type Radmotiv } from '../app/lobby/lobbyrum.tsx';

export type Tillbakaval = { href: string; namn: string };

/** Vägen tillbaka, över rubriken. Kameran och texten går åt andra hållet. */
export function Tillbaka({ href, namn }: Tillbakaval) {
  return (
    <Link
      href={href}
      prefetch={false}
      transitionTypes={['bakat']}
      className="group -ml-1 inline-flex min-h-11 max-w-full items-center gap-2 self-start rounded-md border border-transparent pr-1 text-md text-skrift/80 transition-colors duration-200 hover:text-skrift"
    >
      <PilVanster aria-hidden className="size-5 shrink-0 transition-[translate] duration-300 ease-mjuk group-hover:-translate-x-1" />
      <span className="min-w-0 truncate">{namn}</span>
    </Link>
  );
}

/** Sidans sista uppslag lämnar plats åt raden längst ned. */
export const SIST = ENSKARM.className;

/** Textens bredd. Listor som i lobbyn är smala, och rader med flera knappar är breda. Rummet får resten. */
const BREDD = { smal: '', mellan: '[--text:min(52vw,44rem)]', bred: '[--text:min(60vw,58rem)]' } as const;

type Val = Omit<Uppslagsval, 'bred' | 'tryck' | 'bord' | 'dealer' | 'motiv'> & {
  bredd?: keyof typeof BREDD;
  /** Det som rummet visar när någon pekar på en rad. Nyckeln är radens `rum`. */
  rader?: Readonly<Record<string, Radmotiv>>;
  /** Raden som rummet visar när ingen pekar på någon. */
  valt?: string;
};

/** Ett uppslag på en arbetssida. Flera under varandra är en skärm var, och kameran flyger mellan dem när man rullar. En dator utan grafikkort får ett ritat bord. */
export const Arbetsuppslag = ({ bredd = 'smal', className, ...uppslag }: Val) => (
  <Lobbyrum lag {...uppslag} className={klassnamn(BREDD[bredd], className)} />
);

/**
 * En sida som är ett enda uppslag: vägen tillbaka, rubriken och innehållet till vänster, och rummet till höger. Är innehållet högre än
 * skärmen rullar det medan rummet står kvar.
 */
export const Arbetssida = ({ tillbaka, className, ...uppslag }: Omit<Val, 'niva' | 'som' | 'ovan'> & { tillbaka?: Tillbakaval }) => (
  <Arbetsuppslag {...uppslag} som="main" className={klassnamn(SIST, className)} ovan={tillbaka ? <Tillbaka {...tillbaka} /> : null} />
);

/** En del längre ned på samma sida, i samma spalt som rubriken. */
export function Del({ id, rubrik, rad, children }: { id?: string; rubrik: string; rad?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="glid-in flex min-w-0 scroll-mt-24 flex-col gap-4 pt-14">
      <h2 className="text-2xl wrap-break-word sm:text-nyckeltal">{rubrik}</h2>
      {rad ? <p className="max-w-[52ch] text-md text-pretty text-skrift/80">{rad}</p> : null}
      {children}
    </section>
  );
}
