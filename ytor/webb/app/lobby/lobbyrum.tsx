'use client';

// Lobbyn i rummet. Bordet får filten för raden man pekar på eller har valt, och har raden en egen bild visas den i stället. Raderna är
// vanliga länkar, så allt går att välja utan rummet.
import { Uppslag, type Uppslagsval } from '@scout/visning-uppslag';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { type SyntheticEvent, useState } from 'react';
import type { Dukat } from '../../delar/dukning.ts';
import { Overbild } from '../../delar/overbild.tsx';

/** Det som rummet visar för en rad. Nyckeln är radens data-rad. */
export type Radmotiv = Dukat & { readonly bild: string | null };

export function Lobbyrum({ rader = {}, valt, ...uppslag }: Omit<Uppslagsval, 'bord' | 'dealer' | 'motiv'> & { rader?: Readonly<Record<string, Radmotiv>>; valt?: string | undefined }) {
  const [pekat, setPekat] = useState<string | null>(null);
  const visas = rader[pekat ?? valt ?? ''] ?? (valt ? rader[valt] : undefined);
  const peka = (h: SyntheticEvent): void => setPekat((h.target as Element).closest<HTMLElement>('[data-rad]')?.dataset['rad'] ?? null);
  const sluta = (): void => setPekat(null);
  const bilder = [...new Set(Object.values(rader).flatMap(({ bild }) => bild ?? []))];
  return (
    <Uppslag
      {...uppslag}
      tryck="blackjack"
      bord={visas?.bord ?? 'grafit'}
      dealer={visas?.dealer ?? 'grafit'}
      snart={[...new Set(Object.values(rader).map(({ dealer }) => dealer))].join(' ')}
      sloja={visas?.bild ? 'topp vanster hel' : 'topp vanster'}
      onPointerOver={peka}
      onPointerLeave={sluta}
      onFocus={peka}
      onBlur={sluta}
      motiv={bilder.map((bild) => (
        <span
          key={bild}
          className={klassnamn(
            'sokarhorn absolute inset-x-6 top-1/2 block aspect-video -translate-y-1/2 p-4 transition-opacity duration-500 staende:inset-x-5 staende:p-3',
            visas?.bild === bild ? 'opacity-100' : 'opacity-0',
          )}
        >
          <span className="relative block size-full overflow-hidden rounded-sm">
            <Overbild bild={bild} />
          </span>
        </span>
      ))}
    />
  );
}
