import { Varningsikon } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import type { ComponentProps, ReactNode } from 'react';
import type { Brist } from '../app/(studion)/bibliotek/scener/scenkort.ts';
import { scener as ord } from '../texter/scener.ts';
import { Utkastbild } from './utkastbild.tsx';

/** En sparad scen som stor bild. Den lyfts lite när `group` är under pekaren. */
export function Scenbilden({ className, ...bild }: ComponentProps<typeof Utkastbild> & { className?: string }) {
  return (
    <div className={klassnamn('overflow-hidden rounded-lg', className)}>
      <div className="transition-[scale] duration-700 ease-mjuk group-hover:scale-103">
        <Utkastbild {...bild} />
      </div>
    </div>
  );
}

/** Texten under scenens bild: namnet stort, läget som ord, och vad som saknas. Barnet är namnet, när det är en länk. */
export function Scentext({ namn, rader, brister, children }: { namn: string; rader: readonly string[]; brister: readonly Brist[]; children?: ReactNode }) {
  return (
    <div className="min-w-0 flex-1">
      <h3 className="text-2xl wrap-anywhere">{children ?? namn}</h3>
      <p className="mt-1.5 flex flex-wrap gap-x-4 text-md text-svag">
        {rader.map((rad) => (
          <span key={rad}>{rad}</span>
        ))}
      </p>
      {brister.length === 0 ? null : (
        <p className="mt-2 flex items-start gap-2 text-md text-pretty">
          <Varningsikon aria-hidden className="mt-1 size-4 shrink-0 text-varning" />
          <span className="min-w-0">{brister.map((brist) => ord.brister[brist]).join(' ')}</span>
        </p>
      )}
    </div>
  );
}
