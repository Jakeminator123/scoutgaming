'use client';

import { Knapp, Rullista } from '@scout/visning-utseende';
import { Bock } from '@scout/visning-utseende/ikoner';
import { useRef } from 'react';
import { filmenSaknas, graStudio as ord } from '../../../texter/gra-studio.ts';
import type { Handhallare, Handlage, Handval, Provhandval } from './handtyper.ts';

const IGANG: ReadonlySet<Handlage['slag']> = new Set(['hamtar', 'spelar', 'vantar']);

type Handens = {
  hallare: Handhallare;
  hander: readonly Provhandval[];
  /** Den valda handen. En annan kan vara den som spelas. */
  hand: Provhandval;
  /** Den valda dealern delar korten på film. */
  medFilm: boolean;
};
type Hinder = {
  /** Meningen om varför den valda dealern inte kan spela, annars null. */
  utanDealer: string | null;
  harBord: boolean;
};

/** Raden under knappen: varför den är avstängd, annars var handen är. Steget som hämtas eller spelas är nästa efter det som ligger färdigt. */
function raden({ hallare: { lage, spela }, hander, hand, utanDealer, harBord }: Handens & Hinder): string {
  if (utanDealer !== null) return utanDealer;
  if (!harBord) return ord.handenUtanBord;
  if (!spela) return ord.handenBordetHamtas;
  const { slag, steg } = lage;
  const { namn, antalSteg } = hander.find(({ id }) => id === lage.hand) ?? hand;
  const nasta = Math.min(steg + 1, antalSteg);
  switch (slag) {
    case 'tom': return ord.handenVald(hand.namn);
    case 'hamtar': return `${namn}. ${ord.handenHamtar(nasta, antalSteg)}`;
    case 'spelar': return `${namn}. ${ord.handenSpelar(nasta, antalSteg)}`;
    case 'vantar': return `${namn}. ${ord.handenVantar(steg, antalSteg)}`;
    case 'klar': return `${namn}. ${ord.handenKlar}`;
    case 'stannade': return `${namn}. ${ord.handenStannade}`;
  }
}

/** Varningen under raden: korten läggs utan att någon syns dela dem. */
function utanBild({ hallare: { lage, spela }, medFilm }: Handens): string | null {
  if (!spela || lage.slag === 'tom') return null;
  if (medFilm) return filmenSaknas(lage.led);
  return lage.utanDocka ? ord.handenUtanDocka : null;
}

/** Den stora knappen under scenen, och bredvid den var handen är. Under spel börjar den om från början, med handen som är vald då. */
export function Spela(handens: Handens & Hinder) {
  const stora = useRef<HTMLButtonElement>(null);
  const { hallare: { lage, spela, stoppa }, hand } = handens;
  const igang = spela !== null && IGANG.has(lage.slag);
  const varning = utanBild(handens);
  return (
    // Läget, stegen och korten skrivs i samma rendering, så att den som läser sidan aldrig ser det ena utan det andra.
    <div data-hand={lage.slag} data-steg={lage.steg} data-kort={lage.kort} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-5 gap-y-3">
      <div className="flex flex-wrap gap-3">
        <Knapp ref={stora} storlek="stor" disabled={!spela} onClick={() => spela?.(hand)}>
          {igang ? ord.borjaOm : ord.spela}
        </Knapp>
        {igang ? (
          <Knapp
            storlek="stor"
            onClick={() => {
              stoppa();
              // Knappen försvinner, och fokus hade annars gått till sidans början.
              stora.current?.focus();
            }}
          >
            {ord.stoppa}
          </Knapp>
        ) : null}
      </div>
      <output className="flex min-h-6 min-w-0 flex-1 basis-52 flex-col gap-1 text-base text-pretty text-svag">
        <span>{raden(handens)}</span>
        {varning ? <span className="text-varning">{varning}</span> : null}
      </output>
    </div>
  );
}

const Omkopplare = ({ namn, pa, onByt }: { namn: string; pa: boolean; onByt: (pa: boolean) => void }) => (
  <Knapp aria-pressed={pa} ikon={pa ? <Bock aria-hidden /> : undefined} onClick={() => onByt(!pa)}>
    {namn}
  </Knapp>
);

/** Under Visa mer: vilken hand, och hur den spelas. Nästa steg börjar handen när ingen spelas, men aldrig om på en som är slut. */
export function Handvalen({ hallare: { lage, spela, nasta }, hander, hand, medFilm, onHand, val, onVal }: Handens & {
  onHand: (hand: Provhandval) => void;
  val: Omit<Handval, 'bort'>;
  onVal: (nytt: Partial<Omit<Handval, 'bort'>>) => void;
}) {
  const igang = IGANG.has(lage.slag);
  // Den som trycker en gång för mycket på slutet ska inte få se handen från början igen.
  const slut = !igang && lage.hand === hand.id;
  return (
    <section className="flex min-w-0 flex-col gap-4">
      <div>
        <h3 className="text-lg">{ord.handen.rubrik}</h3>
        <p className="mt-1 text-base text-svag">{ord.handen.rad}</p>
      </div>
      <Rullista
        etikett={ord.valjProvhand}
        val={hander.map(({ id, namn }) => ({ varde: id, namn }))}
        valt={hand.id}
        onByt={(id) => onHand(hander.find((en) => en.id === id) ?? hand)}
      />
      <div className="flex flex-wrap gap-2">
        <Omkopplare
          namn={ord.stega}
          pa={val.stega}
          onByt={(stega) => {
            onVal({ stega });
            // Nästa steg försvinner med Stega. En hand som väntar går då vidare av sig själv.
            if (!stega && lage.slag === 'vantar') nasta();
          }}
        />
        <Omkopplare namn={ord.halvFart} pa={val.halvFart} onByt={(halvFart) => onVal({ halvFart })} />
        <Omkopplare namn={ord.ljud} pa={val.ljud} onByt={(ljud) => onVal({ ljud })} />
      </div>
      {val.stega ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {/* Inte disabled när handen är slut: då tappar knappen fokus, som står här efter det sista trycket. */}
          <Knapp
            disabled={!spela}
            aria-disabled={slut || undefined}
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
            onClick={() => {
              if (igang) nasta();
              else if (!slut) spela?.(hand);
            }}
          >
            {ord.nastaSteg}
          </Knapp>
          <p className="min-w-0 text-base text-svag">{ord.stegaRad}</p>
        </div>
      ) : null}
      {val.halvFart ? <p className="text-base text-svag">{medFilm ? ord.halvFartFilm : ord.halvFartRad}</p> : null}
    </section>
  );
}
