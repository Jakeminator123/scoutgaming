'use client';

import { Bildkort, Knapp, Kort, Sektion } from '@scout/visning-utseende';
import { antal } from '@scout/visning-utseende/belopp';
import { useRef, useState } from 'react';
import { Scenbild } from '../../../delar/scenbild.tsx';
import { chef } from '../../../texter/visning/chef.ts';
import { exempel } from '../../../texter/visning/exempel.ts';

const { spel: ord, vantar } = chef;

/** Det som väntar, och spelen under. Ett tryck byter läget på sidan och ingen annanstans. */
export function Spelen() {
  const [oppna, setOppna] = useState<ReadonlySet<string>>(() => new Set(exempel.spel.filter(({ oppet }) => oppet).map(({ id }) => id)));
  const besked = useRef<HTMLParagraphElement>(null);
  const pausade = exempel.spel.filter(({ id }) => !oppna.has(id));
  const byt = (id: string) => setOppna((nu) => (nu.has(id) ? new Set([...nu].filter((ett) => ett !== id)) : new Set([...nu, id])));
  const oppnaAlla = () => {
    setOppna(new Set(exempel.spel.map(({ id }) => id)));
    // Knappen försvinner, så fokus flyttas till beskedet.
    besked.current?.focus();
  };

  return (
    <>
      <Sektion rubrik={vantar.rubrik}>
        <Kort className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-1 basis-56">
            <p ref={besked} tabIndex={-1} aria-live="polite" className="text-lg font-medium">
              {pausade.length ? vantar.pausat(pausade.length) : vantar.inget}
            </p>
            {pausade.length ? <p className="mt-0.5 text-base text-svag">{pausade.map(({ namn }) => namn).join(', ')}</p> : null}
          </div>
          {pausade.length ? (
            <Knapp slag="primar" onClick={oppnaAlla} className="max-sm:w-full">
              {vantar.oppna(pausade.length)}
            </Knapp>
          ) : null}
        </Kort>
      </Sektion>
      <Sektion rubrik={ord.rubrik}>
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {exempel.spel.map(({ id, namn, scen, bolag, rundor }) => {
            const oppet = oppna.has(id);
            const bild = exempel.scener.find((en) => en.id === scen);
            return (
              <li key={id}>
                <Bildkort
                  bild={bild ? <Scenbild bakgrund={bild.bakgrund} bord={bild.bord} dealer={bild.dealer} className="h-auto w-full" /> : null}
                  rubrik={namn}
                  rad={ord.rad(exempel.bolag.find((ett) => ett.id === bolag)?.namn ?? '', antal(rundor))}
                  lage={oppet ? { ord: ord.oppet, ton: 'godkant' } : { ord: ord.pausat, ton: 'varning' }}
                  atgard={
                    <Knapp onClick={() => byt(id)} aria-label={`${oppet ? ord.pausa : ord.oppna} ${namn}`} className="w-full">
                      {oppet ? ord.pausa : ord.oppna}
                    </Knapp>
                  }
                />
              </li>
            );
          })}
        </ul>
      </Sektion>
    </>
  );
}
