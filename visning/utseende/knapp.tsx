import type { ComponentPropsWithRef, ReactNode } from 'react';
import type { Sprak } from './belopp.ts';
import { klassnamn } from './klassnamn.ts';
import { medanLaddar, utanLank } from './knapplage.ts';
import { ord } from './ord.ts';
import { Marke, Snurra } from './rad.tsx';

export type Knappval = {
  /** Primär är fylld i lime. Högst en per vy. */
  slag?: 'primar' | 'sekundar' | 'tyst' | 'fara';
  storlek?: 'mellan' | 'stor';
  /** Ett piller. Med false blir hörnen 14 px, för knappar som ligger tätt i en konsol. */
  rund?: boolean;
  className?: string;
};

type Ikoner = { ikon?: ReactNode; ikonEfter?: ReactNode };

// Alla slag har en ram, också en osynlig: i tvingade färger är ramen det enda som visar att det är en knapp.
const BAS =
  'relative inline-flex max-w-full shrink-0 select-none items-center justify-center border border-transparent text-center font-medium ' +
  'transition-[background-color,border-color,color,translate] duration-200 ease-mjuk ' +
  'disabled:cursor-not-allowed disabled:opacity-60 aria-busy:cursor-progress aria-busy:opacity-60 [&_svg]:shrink-0';

// Knappen lyfter två punkter under pekaren och går ned igen när man trycker.
const LYFT = 'not-disabled:hover:-translate-y-0.5 not-disabled:active:translate-y-0';

const SLAG = {
  primar: `bg-accent font-semibold text-pa-accent not-disabled:active:bg-accent/80 ${LYFT}`,
  sekundar:
    `border-skrift/30 bg-pa-accent/55 font-semibold text-skrift backdrop-blur-md not-disabled:hover:bg-upphojd ${LYFT} ` +
    'aria-pressed:border-accent aria-pressed:bg-accent/10 aria-pressed:text-accent',
  tyst: 'text-svag not-disabled:hover:bg-skrift/10 not-disabled:hover:text-skrift aria-pressed:bg-skrift/15 aria-pressed:text-skrift',
  fara: `border-fel/50 bg-fel/10 text-fel not-disabled:hover:border-fel not-disabled:hover:bg-fel/15 ${LYFT}`,
} as const;

const STORLEK = {
  mellan: 'min-h-11 gap-2 px-5 py-2 text-md [&_svg]:size-4',
  stor: 'min-h-13 gap-2.5 px-7 py-2.5 text-md [&_svg]:size-5',
} as const;

// En sida som inte finns än. Ingen fyllning, men samma färg på kant och text, så att valet syns utan att se trasigt ut.
const KOMMER = {
  primar: 'border-accent bg-transparent text-accent',
  sekundar: 'bg-transparent',
  tyst: '',
  fara: 'bg-transparent',
} as const;

const FYRKANT = { mellan: 'size-11 [&_svg]:size-5', stor: 'size-13 [&_svg]:size-6' } as const;

/** Knappens klasser, för en länk som ska se ut som en knapp: <Link className={knappklass({ slag: 'primar' })}>. */
export function knappklass({ slag = 'sekundar', storlek = 'mellan', rund = true, className }: Knappval = {}): string {
  return klassnamn(BAS, SLAG[slag], STORLEK[storlek], rund ? 'rounded-full' : 'rounded-md', className);
}

/** Medan den laddar händer inget vid ett andra tryck, men knappen behåller fokus. laddar kräver en fil med 'use client'. */
export function Knapp({
  slag,
  storlek,
  rund,
  className,
  ikon,
  ikonEfter,
  laddar = false,
  sprak = 'sv',
  onClick,
  type = 'button',
  children,
  ...resten
}: ComponentPropsWithRef<'button'> & Knappval & Ikoner & { laddar?: boolean; sprak?: Sprak }) {
  return (
    <button
      {...resten}
      {...medanLaddar(laddar, onClick)}
      type={type}
      className={knappklass({ slag, storlek, rund, className })}
    >
      {laddar ? <Snurra namn={ord[sprak].arbetar} className="size-auto" /> : ikon}
      {children}
      {ikonEfter}
    </button>
  );
}

/** Med kommer finns sidan inte än: då ritas en avstängd knapp i stället för en länk, och märket Kommer tar ikonEfters plats. */
export function Lankknapp({
  slag = 'sekundar',
  storlek,
  rund,
  className,
  ikon,
  ikonEfter,
  kommer = false,
  sprak = 'sv',
  children,
  ...resten
}: ComponentPropsWithRef<'a'> & Knappval & Ikoner & { kommer?: boolean; sprak?: Sprak }) {
  if (kommer) {
    return (
      <button
        {...utanLank(resten, ord[sprak].kommer)}
        type="button"
        disabled
        className={knappklass({ slag, storlek, rund, className: klassnamn('flex-wrap disabled:opacity-100', KOMMER[slag], className) })}
      >
        {ikon}
        {children}
        <Marke className="border-current bg-transparent text-current">{ord[sprak].kommer}</Marke>
      </button>
    );
  }
  return (
    <a {...resten} className={knappklass({ slag, storlek, rund, className })}>
      {ikon}
      {children}
      {ikonEfter}
    </a>
  );
}

/** En knapp med bara en ikon. Skärmläsaren läser namn. */
export function Ikonknapp({
  namn,
  ikon,
  slag = 'tyst',
  storlek = 'mellan',
  rund = true,
  className,
  laddar = false,
  sprak = 'sv',
  onClick,
  type = 'button',
  ...resten
}: Omit<ComponentPropsWithRef<'button'>, 'children'> & Knappval & { namn: string; ikon: ReactNode; laddar?: boolean; sprak?: Sprak }) {
  return (
    <button
      {...resten}
      {...medanLaddar(laddar, onClick)}
      type={type}
      aria-label={namn}
      className={klassnamn(BAS, SLAG[slag], FYRKANT[storlek], rund ? 'rounded-full' : 'rounded-md', className)}
    >
      {laddar ? <Snurra namn={ord[sprak].arbetar} className="size-auto" /> : ikon}
    </button>
  );
}
