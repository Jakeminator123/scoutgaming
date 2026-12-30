'use client';

import { Bekrafta, Bildkort, Knapp, Kort, Rullista, Sektion, useKvitto } from '@scout/visning-utseende';
import { antal } from '@scout/visning-utseende/belopp';
import { useRef, useState } from 'react';
import { Scenbild } from '../../../delar/scenbild.tsx';
import { chef } from '../../../texter/visning/chef.ts';
import { exempel, type Exempelspel } from '../../../texter/visning/exempel.ts';
import { spelHos } from './spelurval.ts';

const { spel: ord, vantar, paus, kvitto: besked } = chef;
const BOLAG = [{ varde: 'alla', namn: ord.allaBolag }, ...exempel.bolag.map(({ id, namn }) => ({ varde: id, namn }))];

/** Det som väntar, och spelen under. Att pausa frågar först, och varje byte ger ett kvitto. Läget byts på sidan och ingen annanstans. */
export function Spelen() {
  const [oppna, setOppna] = useState<ReadonlySet<string>>(() => new Set(exempel.spel.filter(({ oppet }) => oppet).map(({ id }) => id)));
  const [fragar, setFragar] = useState<Exempelspel | null>(null);
  const [bolaget, setBolaget] = useState('alla');
  const visaKvitto = useKvitto();
  // Ett enda kvitto om spelens läge åt gången: det senaste.
  const kvitto = (text: string) => visaKvitto({ text, sak: 'spelens läge' });
  const vantarRad = useRef<HTMLParagraphElement>(null);
  const pausade = exempel.spel.filter(({ id }) => !oppna.has(id));
  const oppnaEtt = ({ id, namn }: Exempelspel) => {
    setOppna((nu) => new Set([...nu, id]));
    kvitto(besked.oppet(namn));
  };
  const oppnaAlla = () => {
    const [forsta, ...fler] = pausade;
    setOppna(new Set(exempel.spel.map(({ id }) => id)));
    kvitto(forsta && !fler.length ? besked.oppet(forsta.namn) : besked.allaOppna);
    // Knappen försvinner, så fokus flyttas till raden.
    vantarRad.current?.focus();
  };
  const pausa = () => {
    if (!fragar) return;
    setOppna((nu) => new Set([...nu].filter((id) => id !== fragar.id)));
    setFragar(null);
    kvitto(besked.pausat(fragar.namn));
  };

  return (
    <>
      <Sektion rubrik={vantar.rubrik}>
        <Kort className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-1 basis-56">
            <p ref={vantarRad} tabIndex={-1} className="text-lg font-medium">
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
        <Rullista etikett={ord.visaHos} val={BOLAG} valt={bolaget} onByt={setBolaget} className="mb-5 sm:max-w-72" />
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {spelHos(exempel.spel, bolaget).map((ett) => {
            const { id, namn, scen, bolag, rundor } = ett;
            const oppet = oppna.has(id);
            const bild = exempel.scener.find((en) => en.id === scen);
            return (
              <li key={id}>
                <Bildkort
                  bild={bild ? <Scenbild bakgrund={bild.bakgrund} bord={bild.bord} dealer={bild.dealer} className="h-auto w-full" /> : null}
                  rubrik={namn}
                  rad={ord.rad(exempel.bolag.find((en) => en.id === bolag)?.namn ?? '', antal(rundor))}
                  lage={oppet ? { ord: ord.oppet, ton: 'godkant' } : { ord: ord.pausat, ton: 'varning' }}
                  atgard={
                    <Knapp onClick={() => (oppet ? setFragar(ett) : oppnaEtt(ett))} aria-label={`${oppet ? ord.pausa : ord.oppna} ${namn}`} className="w-full">
                      {oppet ? ord.pausa : ord.oppna}
                    </Knapp>
                  }
                />
              </li>
            );
          })}
        </ul>
      </Sektion>
      <Bekrafta
        oppen={fragar !== null}
        rubrik={paus.fraga(fragar?.namn ?? '')}
        foljder={paus.foljder}
        knapp={paus.knapp}
        onJa={pausa}
        onAvbryt={() => setFragar(null)}
      />
    </>
  );
}
