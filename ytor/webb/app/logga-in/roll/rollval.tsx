'use client';

// Valet av del, framför rummet. Kameran går dit raden leder: till hela bordet för chefen, och till dealern som ritning för utvecklaren.
import { ENSKARM, Uppslag, type Uppslagsval } from '@scout/visning-uppslag';
import { type SyntheticEvent, useState } from 'react';
import { Valrad } from '../../../delar/valrad.tsx';

export type Rolldel = { del: 'chef' | 'utvecklare'; namn: string; rad: string; href: string; hel: boolean; kommer: string | undefined };

const PLATS: Readonly<Record<Rolldel['del'], Pick<Uppslagsval, 'vy' | 'holo'>>> = {
  chef: { vy: 'hem', holo: 0 },
  utvecklare: { vy: 'portratt', holo: 1 },
};

export function Rollval({ rubrik, ingress, delar }: { rubrik: string; ingress: string; delar: readonly Rolldel[] }) {
  const [pekad, setPekad] = useState<Rolldel['del'] | null>(null);
  // Mellan raderna står kameran kvar där den är.
  const peka = (h: SyntheticEvent): void => {
    const rad = (h.target as Element).closest<HTMLElement>('[data-rad]')?.dataset['rad'];
    if (rad) setPekad(rad as Rolldel['del']);
  };
  return (
    <Uppslag
      {...ENSKARM}
      {...(pekad ? PLATS[pekad] : { vy: 'sida' })}
      tryck="blackjack"
      bord="grafit"
      dealer="grafit"
      rubrik={rubrik}
      ingress={ingress}
      onPointerOver={peka}
      onFocus={peka}
      onPointerLeave={() => setPekad(null)}
    >
      <ul className="border-t border-linje">
        {delar.map(({ del, namn, rad, href, hel, kommer }) => (
          <li key={del}>
            <Valrad href={href} rad={del} namn={namn} fakta={rad} hel={hel} kommer={kommer} />
          </li>
        ))}
      </ul>
    </Uppslag>
  );
}
