import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import type { Bord } from '@scout/innehall-bord/format';
import { Bock } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import Image from 'next/image';
import type { ReactNode } from 'react';
import { OVER } from './utkastbild.tsx';

/**
 * En liten bild att välja, med namnet under. En radioknapp: bilderna med samma grupp hör ihop, ligger i ett <fieldset> med <legend> och går
 * att välja med piltangenterna. Den valda har en ram i lime och en bock, så att valet inte bara är en färg.
 */
export function Miniatyr({ bild, namn, rad, grupp, vald, onVal }: {
  bild: ReactNode;
  namn: string;
  rad?: ReactNode;
  grupp: string;
  vald: boolean;
  onVal: () => void;
}) {
  return (
    <label className="group relative block min-w-0 cursor-pointer">
      <span
        className={klassnamn(
          'relative block aspect-video overflow-hidden rounded-sm bg-upphojd outline-2 outline-offset-3 transition-[outline-color] duration-200',
          vald ? 'outline-accent' : 'outline-transparent group-hover:outline-skrift/30',
        )}
      >
        {bild}
        {vald ? (
          <span aria-hidden className="absolute right-1.5 bottom-1.5 grid size-5 place-items-center rounded-full bg-accent text-pa-accent">
            <Bock strokeWidth={3.5} className="size-3" />
          </span>
        ) : null}
      </span>
      <span className={klassnamn('mt-2 block min-h-5 text-sm leading-snug wrap-break-word transition-colors duration-200', vald ? 'text-skrift' : 'text-svag group-hover:text-skrift')}>
        {namn}
        {rad ? <span className="block text-svag">{rad}</span> : null}
      </span>
      {/* Ligger osynlig över bilden och namnet, och bär fokus och tryckytan. */}
      <input
        type="radio"
        name={grupp}
        checked={vald}
        onChange={onVal}
        className="absolute -top-1 -left-1 h-[calc(100%+0.5rem)] w-[calc(100%+0.5rem)] cursor-pointer appearance-none rounded-md"
      />
    </label>
  );
}

/** Bilderna i rutnät, så många i bredd som ryms. `namn` är frågan, som bara skärmläsaren läser: raden ovanför säger den med ögat. */
export const Miniatyrer = ({ namn, children }: { namn: string; children: ReactNode }) => (
  <fieldset className="min-w-0">
    <legend className="sr-only">{namn}</legend>
    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,6.5rem),1fr))] gap-x-3 gap-y-4">{children}</div>
  </fieldset>
);

/** Bakgrunden som miniatyr: rummets bild, färgen, eller den grå studions ljus. */
export function Bakgrundsbild({ visning }: { visning: Bakgrundsvisning }) {
  if (visning.slag === 'farg') return <span className="absolute inset-0" style={{ backgroundColor: visning.farg }} />;
  if (visning.slag === 'studio') return <span className="absolute inset-0 bg-radial-[at_50%_20%] from-faltkant to-upphojd to-75%" />;
  // unoptimized: Next hade annars hämtat bilden från studions egen adress, där den inte finns.
  return <Image src={visning.bild} alt="" width={240} height={135} unoptimized className={OVER} />;
}

/** Bordet som miniatyr, i sina egna färger: filten sedd från spelarens sida, med trycket och kanten. */
export const Bordsfilt = ({ bord: { filt, tryck, tra } }: { bord: Pick<Bord, 'filt' | 'tryck' | 'tra'> }) => (
  <svg viewBox="0 0 160 90" aria-hidden className="absolute inset-0 size-full">
    <path d="M14 18H146C168 30 176 52 178 96H-18C-16 52-8 30 14 18Z" fill={filt} stroke={tra} strokeWidth={5} />
    <path d="M30 38Q80 58 130 38" fill="none" stroke={tryck} strokeWidth={2} />
    <g fill="none" stroke={tryck} strokeWidth={1.2} opacity={0.7}>
      <ellipse cx={34} cy={66} rx={11} ry={5} />
      <ellipse cx={80} cy={75} rx={11} ry={5} />
      <ellipse cx={126} cy={66} rx={11} ry={5} />
    </g>
  </svg>
);
