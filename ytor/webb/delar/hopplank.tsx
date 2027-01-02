'use client';

import { knappklass } from '@scout/visning-utseende';
import { PilNer } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import type { ReactNode } from 'react';

/** Sidans nästa steg när det ligger längre ned på samma sida. Den rullar mjukt dit, så att kameran hinner flyga med. */
export function Hopplank({ till, className, children }: { till: string; className?: string; children: ReactNode }) {
  return (
    <a
      href={`#${till}`}
      onClick={(handelse) => {
        const malet = document.getElementById(till);
        if (!malet) return;
        handelse.preventDefault();
        history.replaceState(history.state, '', `#${till}`);
        malet.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        // Den som använder tangentbord fortsätter därifrån.
        malet.querySelector<HTMLElement>('input, a[href], button')?.focus({ preventScroll: true });
      }}
      className={knappklass({ slag: 'primar', storlek: 'stor', className: klassnamn(className) })}
    >
      {children}
      <PilNer aria-hidden />
    </a>
  );
}
