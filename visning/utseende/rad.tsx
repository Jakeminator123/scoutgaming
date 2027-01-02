import type { ReactNode } from 'react';
import { klassnamn } from './klassnamn.ts';
import { ord } from './ord.ts';

export type Ton = 'neutral' | 'accent' | 'godkant' | 'varning' | 'fel';

const TON: Record<Ton, string> = {
  neutral: 'border-linje bg-upphojd text-svag',
  accent: 'border-accent/40 bg-accent/10 text-accent',
  godkant: 'border-godkant/40 bg-godkant/10 text-godkant',
  varning: 'border-varning/40 bg-varning/10 text-varning',
  fel: 'border-fel/40 bg-fel/10 text-fel',
};

/** Ett litet ord eller tal i en rundad ruta. Ordet bär betydelsen, färgen förstärker den. */
export function Marke({ ton = 'neutral', className, children }: { ton?: Ton; className?: string; children: ReactNode }) {
  return (
    <span
      className={klassnamn(
        'inline-flex min-h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 text-2xs font-medium tabular-nums [&_svg]:size-3 [&_svg]:shrink-0',
        TON[ton],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** En snurrande ring i textens färg. Skärmläsaren läser namn. */
export function Snurra({ namn = ord.sv.laser, className }: { namn?: string; className?: string }) {
  return (
    <output className={klassnamn('inline-flex size-5 shrink-0', className)}>
      <svg aria-hidden viewBox="0 0 24 24" fill="none" className="size-full animate-spin">
        <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
        <path d="M21.5 12a9.5 9.5 0 0 0-9.5-9.5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      <span className="sr-only">{namn}</span>
    </output>
  );
}

/** En rad i en lista, med en tunn linje mot raden ovanför. Är en <li>, så den ligger i en <ul>. Med href går hela raden att trycka på. */
export function Listrad({
  rubrik,
  rad,
  bild,
  atgarder,
  href,
}: {
  rubrik: ReactNode;
  rad?: ReactNode;
  bild?: ReactNode;
  atgarder?: ReactNode;
  href?: string;
}) {
  return (
    <li
      className={klassnamn(
        'group relative isolate flex min-h-18 flex-wrap items-center gap-x-5 gap-y-3 border-t border-linje py-4 first:border-t-0',
        // Ljuset bakom raden når lite utanför den, så att texten står kvar i linje med rubriken.
        href && 'before:absolute before:-inset-x-4 before:inset-y-0 before:-z-10 before:rounded-lg before:bg-skrift/5 before:opacity-0 before:transition-opacity before:duration-200 hover:before:opacity-100',
      )}
    >
      {bild ? <div className="grid shrink-0 place-items-center text-svag [&_svg]:size-5">{bild}</div> : null}
      <div className="min-w-0 flex-1 basis-40 wrap-break-word">
        <div className="font-rubrik text-lg font-medium tracking-[-0.02em]">
          {href ? (
            <a href={href} className="after:absolute after:-inset-x-4 after:inset-y-0 after:rounded-lg">
              {rubrik}
            </a>
          ) : (
            rubrik
          )}
        </div>
        {rad ? <div className="mt-0.5 text-base text-svag">{rad}</div> : null}
      </div>
      {/* Över radens länk, så att knapparna går att trycka på. */}
      {atgarder ? <div className="relative z-10 flex flex-wrap items-center gap-2">{atgarder}</div> : null}
    </li>
  );
}
