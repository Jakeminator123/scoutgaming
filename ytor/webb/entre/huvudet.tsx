'use client';

// Startsidans huvud: ett ord för varje del av sidan, och Logga in. På en telefon räcker det att rulla, så där står bara Logga in.
import { knappklass, MENYORD, Varumarke } from '@scout/visning-utseende';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { entre } from '../texter/spelare/entre.ts';
import type { Sprak } from '../texter/sprak.ts';

const DELAR = ['blackjack', 'roulette', 'baccarat', 'trekort', 'studion'] as const;

export function Entrehuvud({ sprak }: { sprak: Sprak }) {
  const ord = entre[sprak];
  const [har, setHar] = useState<string | null>(null);
  useEffect(() => {
    // Delen som korsar skärmens mitt är den man ser.
    const titta = new IntersectionObserver(
      (delar) => {
        for (const { isIntersecting, target } of delar) if (isIntersecting) setHar(target.id);
      },
      { rootMargin: '-50% 0px -50% 0px' },
    );
    for (const del of document.querySelectorAll('.uppslag')) titta.observe(del);
    return () => titta.disconnect();
  }, []);

  return (
    <header className="sidhuvud fixed! inset-x-0">
      <div className="flex min-h-19 items-center gap-x-3 px-kant py-3">
        <a href="#start" className="mr-auto inline-flex min-h-11 items-center rounded-md">
          <Varumarke />
        </a>
        <nav aria-label={ord.meny} className="max-lg:hidden">
          <ul className="flex gap-1">
            {DELAR.map((del) => (
              <li key={del}>
                <a href={`#${del}`} aria-current={har === del ? 'page' : undefined} className={MENYORD}>
                  {ord.delar[del]}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <Link href="/logga-in" transitionTypes={['framat']} className={knappklass({ className: 'border-accent bg-bakgrund/40 px-4 font-medium' })}>
          {ord.loggaIn}
        </Link>
      </div>
    </header>
  );
}
