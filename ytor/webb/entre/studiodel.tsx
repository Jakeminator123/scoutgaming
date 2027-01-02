'use client';

// Studion på startsidan: dealerns väg från underlag till spelbolag, ett steg i taget. Varje steg visas i rummet, och raden går vidare
// av sig själv tills någon trycker.
import type { Salong } from '@scout/visning-salong';
import { SPELPLATSER } from '@scout/visning-salong/platser';
import { vyFor, type Vynamn } from '@scout/visning-salong/vyer';
import { Uppslag, varden } from '@scout/visning-uppslag';
import { useEffect, useRef, useState } from 'react';
import { entre } from '../texter/spelare/entre.ts';
import type { Sprak } from '../texter/sprak.ts';

type Steget = { readonly vy: Vynamn; readonly holo: number; visa(salong: Salong): void };

const fargen = (salong: Salong, id: string): void => {
  void import('@scout/visning-salong').then(({ BORDEN }) => salong.bord.farga(BORDEN.find((bord) => bord.id === id) ?? BORDEN[0], 1.3));
};

const STEGEN: readonly Steget[] = [
  { vy: 'ansikte', holo: 0, visa: ({ dealer }) => dealer.se(null) },
  { vy: 'portratt', holo: 1, visa: ({ dealer }) => dealer.se(null) },
  {
    vy: 'plats',
    holo: 0,
    visa({ giv }) {
      // Avbryts given ligger bordet redan tomt, och då finns inget att göra.
      const plats = SPELPLATSER.blackjack.spelare;
      giv.dela(plats.kort(0), { r: 'K', s: '♠' }).then(() => giv.dela(plats.kort(1), { r: 'A', s: '♦' })).then(() => giv.bjudIn([0, 0, -0.91])).catch(() => {});
    },
  },
  { vy: 'sida', holo: 0, visa: (salong) => fargen(salong, 'casinogron') },
  { vy: 'hem', holo: 0, visa: ({ dealer }) => void dealer.gest('bocka') },
];
/** Så länge visas varje steg, i sekunder. */
const TID = 4.6;

export function Studiodel({ sprak }: { sprak: Sprak }) {
  const ord = entre[sprak];
  const [steg, setSteg] = useState(0);
  const [valt, setValt] = useState(false);
  const rum = useRef<Salong | null>(null);
  const linjer = useRef<HTMLOListElement>(null);
  const gatt = useRef(0);
  const nu = STEGEN[steg]!;

  const visa = (nr: number): void => {
    gatt.current = 0;
    setSteg(nr);
    const salong = rum.current;
    if (!salong) return;
    salong.giv.avbryt(true);
    if (STEGEN[nr]!.vy !== 'hem') fargen(salong, 'grafit');
    salong.holo = STEGEN[nr]!.holo;
    STEGEN[nr]!.visa(salong);
  };
  const vidare = useRef(visa);
  useEffect(() => {
    vidare.current = visa;
  });

  useEffect(
    () =>
      varden.varjeBild((dt) => {
        if (!rum.current) return;
        gatt.current += dt;
        const klart = valt || varden.stilla();
        const rad = linjer.current?.children[steg] as HTMLElement | undefined;
        rad?.style.setProperty('--andel', klart ? '1' : Math.min(1, gatt.current / TID).toFixed(3));
        if (!klart && gatt.current > TID) vidare.current((steg + 1) % STEGEN.length);
      }),
    [steg, valt],
  );

  return (
    <Uppslag
      niva={2}
      id="studion"
      rubrik={ord.studion.rubrik}
      ingress={ord.studion.ingress}
      tryck="blackjack"
      bord="grafit"
      dealer="grafit"
      vy={() => vyFor(nu.vy, innerWidth < innerHeight)}
      framme={(salong) => {
        rum.current = salong;
        visa(steg);
        return () => {
          rum.current = null;
          salong.giv.avbryt(true);
          salong.holo = 0;
        };
      }}
      motiv={steg === 0 ? <span className="skannern" /> : null}
    >
      <ol ref={linjer} className="tidslinje lika">
        {ord.stegen.map((namn, nr) => (
          <li key={namn} className="streck" style={nr === steg ? undefined : ({ '--andel': nr < steg ? 1 : 0 } as never)}>
            <button
              type="button"
              aria-current={nr === steg ? 'step' : undefined}
              onClick={() => {
                setValt(true);
                visa(nr);
              }}
            >
              {namn}
            </button>
          </li>
        ))}
      </ol>
    </Uppslag>
  );
}
