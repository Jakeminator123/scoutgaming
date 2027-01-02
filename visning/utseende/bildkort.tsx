import type { ReactNode } from 'react';
import { Bock } from './ikoner.ts';
import { klassnamn } from './klassnamn.ts';
import { Marke, type Ton } from './rad.tsx';

// Bilden fyller sin ruta, vad den än har för mått.
const BILD =
  'relative aspect-video overflow-hidden bg-dampad [&>*:first-child]:size-full [&>*:first-child]:object-cover ' +
  '[&>*:first-child]:transition-[scale] [&>*:first-child]:duration-700 [&>*:first-child]:ease-mjuk group-hover:[&>*:first-child]:scale-103';

/** En sak med bild: läget i bildens hörn, namnet under och högst en knapp. */
export function Bildkort({
  bild,
  rubrik,
  rad,
  lage,
  atgard,
}: {
  bild: ReactNode;
  rubrik: string;
  rad?: string;
  lage?: { ord: string; ton: Ton };
  atgard?: ReactNode;
}) {
  return (
    <article className="group flex h-full min-w-0 flex-col">
      <div className={klassnamn(BILD, 'rounded-xl')}>
        {bild}
        {/* Tät botten, så att ordet går att läsa på vilken bild som helst. */}
        {lage ? (
          <Marke ton={lage.ton} className="absolute top-3 right-3 bg-bakgrund px-2.5 text-xs">
            {lage.ord}
          </Marke>
        ) : null}
      </div>
      <div className="flex flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-3 pt-4">
        <div className="min-w-0 flex-1 basis-32 wrap-break-word">
          <h3 className="text-xl">{rubrik}</h3>
          {rad ? <p className="mt-1 text-base text-svag">{rad}</p> : null}
        </div>
        {atgard}
      </div>
    </article>
  );
}

/** Samma kort att välja. En radioknapp: korten med samma grupp hör ihop, och ligger i ett <fieldset> med <legend>. Kräver 'use client'. */
export function Bildval({
  bild,
  rubrik,
  rad,
  grupp,
  vald,
  onVal,
}: {
  bild: ReactNode;
  rubrik: string;
  rad?: string;
  grupp: string;
  vald: boolean;
  onVal: () => void;
}) {
  return (
    <label className="group relative flex h-full min-w-0 cursor-pointer flex-col rounded-xl bg-yta">
      <div className={klassnamn(BILD, 'rounded-t-xl')}>
        {bild}
        {/* Bocken syns bara på det valda, så att valet inte bara är en färg. */}
        <span
          aria-hidden
          className={klassnamn(
            'absolute top-2 right-2 grid size-7 place-items-center rounded-full border-2 border-skrift bg-bakgrund/70 [&_svg]:size-4',
            vald && 'border-accent bg-accent text-pa-accent',
          )}
        >
          {vald ? <Bock strokeWidth={3} /> : null}
        </span>
      </div>
      <span className="block px-3 py-2.5 wrap-break-word">
        <span className="block font-rubrik text-md leading-tight font-medium sm:text-lg">{rubrik}</span>
        {rad ? <span className="mt-0.5 block text-sm text-svag">{rad}</span> : null}
      </span>
      {/* Över hela kortet: bär ramen, fokus och tryckytan. */}
      <input
        type="radio"
        name={grupp}
        checked={vald}
        onChange={onVal}
        className={
          'absolute inset-0 size-full cursor-pointer appearance-none rounded-xl border border-skrift/20 transition-colors duration-200 ' +
          'not-checked:hover:border-skrift checked:border-2 checked:border-accent'
        }
      />
    </label>
  );
}
