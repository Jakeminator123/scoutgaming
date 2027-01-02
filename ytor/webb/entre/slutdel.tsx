'use client';

// Sidans sista del: bordet är dukat, och härifrån går man till de riktiga spelborden.
import { Uppslag } from '@scout/visning-uppslag';
import { knappklass } from '@scout/visning-utseende';
import Link from 'next/link';
import { entre } from '../texter/spelare/entre.ts';
import type { Sprak } from '../texter/sprak.ts';

export function Slutdel({ sprak }: { sprak: Sprak }) {
  const ord = entre[sprak];
  return (
    <Uppslag niva={2} id="borden" rubrik={ord.slutet.rubrik} ingress={ord.slutet.ingress} vy="sida" tryck="blackjack" bord="grafit" dealer="grafit">
      <div>
        <Link href="/lobby" transitionTypes={['framat']} className={knappklass({ slag: 'primar', storlek: 'stor' })}>
          {ord.tillBorden}
        </Link>
      </div>
    </Uppslag>
  );
}
