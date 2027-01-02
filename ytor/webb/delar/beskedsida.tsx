'use client';

import type { Salong } from '@scout/visning-salong';
import { ENSKARM, Uppslag, varden } from '@scout/visning-uppslag';
import type { ReactNode } from 'react';
import type { Sprak } from '../texter/sprak.ts';
import { Markesram } from './markesram.tsx';

type Val = {
  sprak: Sprak;
  rubrik: string;
  ingress: string;
  /** Sidan finns inte, eller är inte för det här kontot. Dealern ser på besökaren och skakar på huvudet. */
  nekar?: boolean;
  /** Läses upp direkt av en skärmläsare. */
  larm?: boolean;
  /** Märket i huvudet är en hel sidladdning. */
  hel?: boolean;
  /** Knapparna. */
  children: ReactNode;
};

/** En sida med bara ett besked: en rubrik, en mening och vägen vidare, framför dealern. Den läser ingenting, så att den fungerar när inget annat gör det. */
export function Beskedsida({ sprak, rubrik, ingress, nekar = false, larm = false, hel, children }: Val) {
  return (
    <Markesram sprak={sprak} hel={hel}>
      <Uppslag
        {...ENSKARM}
        vy={nekar ? 'portratt' : 'sida'}
        rubrik={rubrik}
        ingress={
          larm ? (
            <span role="alert">
              <span className="sr-only">{rubrik}. </span>
              {ingress}
            </span>
          ) : (
            ingress
          )
        }
        framme={nekar ? skaka : undefined}
      >
        <div className="mt-2 flex flex-wrap items-start gap-3">{children}</div>
      </Uppslag>
    </Markesram>
  );
}

/** En gång, när rummet har tonat in och kameran står still. */
function skaka(salong: Salong): () => void {
  const nar = setTimeout(() => {
    if (!varden.stilla()) void salong.dealer.gest('skaka');
  }, 1100);
  return () => clearTimeout(nar);
}
