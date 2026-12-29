import type { ReactNode } from 'react';
import { PilHoger } from './ikoner.ts';
import type { Sprak } from './belopp.ts';
import { klassnamn } from './klassnamn.ts';
import { ord } from './ord.ts';
import { Marke } from './rad.tsx';

// Raden bryts när texten inte ryms bredvid ikonen, till exempel med dubbel textstorlek på en telefon.
const BAS =
  'group flex min-h-24 flex-wrap w-full min-w-0 items-center gap-4 rounded-xl border border-faltkant bg-dampad p-5 text-left text-skrift ' +
  'transition-[background-color,border-color] duration-200 not-disabled:hover:border-accent not-disabled:hover:bg-upphojd ' +
  'disabled:cursor-not-allowed disabled:border-linje disabled:text-svag sm:gap-5 sm:p-7';

/**
 * Ett stort kort att välja. Med href är det en länk, och med kommer en avstängd knapp i stället.
 * Med vald är det en knapp som är intryckt eller inte.
 */
export function Valkort({
  rubrik,
  rad,
  ikon,
  className,
  sprak = 'sv',
  ...val
}: { rubrik: string; rad?: string; ikon?: ReactNode; className?: string; sprak?: Sprak } & (
  | { href: string; kommer?: boolean }
  | { vald: boolean; onClick: () => void }
)) {
  const innehall = (
    <>
      {ikon ? (
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-accent/10 text-accent group-disabled:bg-upphojd group-disabled:text-svag [&_svg]:size-6">
          {ikon}
        </span>
      ) : null}
      <span className="min-w-0 flex-1 basis-28 wrap-break-word">
        <span className="block font-rubrik text-xl font-medium sm:text-2xl">{rubrik}</span>
        {rad ? <span className="mt-1 block text-base text-svag">{rad}</span> : null}
      </span>
    </>
  );
  if ('href' in val) {
    if (val.kommer) {
      return (
        <button type="button" disabled className={klassnamn(BAS, className)}>
          {innehall}
          <Marke>{ord[sprak].kommer}</Marke>
        </button>
      );
    }
    return (
      <a href={val.href} className={klassnamn(BAS, className)}>
        {innehall}
        <PilHoger aria-hidden className="size-6 shrink-0 text-accent transition-transform duration-200 group-hover:translate-x-1" />
      </a>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={val.vald}
      onClick={val.onClick}
      className={klassnamn(BAS, val.vald && 'border-accent bg-accent/10 not-disabled:hover:bg-accent/15', className)}
    >
      {innehall}
      {/* Ringen fylls när kortet är valt, så att valet inte bara syns som en färg. */}
      <span aria-hidden className={klassnamn('size-5 shrink-0 rounded-full border border-faltkant', val.vald && 'border-6 border-accent')} />
    </button>
  );
}
