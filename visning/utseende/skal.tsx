import type { ReactNode } from 'react';
import type { Sprak } from './belopp.ts';
import { klassnamn } from './klassnamn.ts';
import { ord } from './ord.ts';

/** Med kommer finns sidan inte än: då ritas namnet med ordet Kommer i stället för en länk. */
export type Menyval = { namn: string; href: string; aktuell?: boolean; kommer?: boolean };

// En bred sida går ut mot fönstrets kanter: entrén och senare lobbyn. Arbetssidorna är högst 1280 px.
const BREDD = { vanlig: 'mx-auto w-full max-w-7xl px-4 sm:px-6', bred: 'w-full px-kant' } as const;
const bredd = (bred: boolean) => BREDD[bred ? 'bred' : 'vanlig'];

/** Märket och ordmärket scout/gaming. Det bryter aldrig rad, så med stor text på en smal telefon växer det bara till skärmens bredd. */
export function Varumarke({ className }: { className?: string }) {
  return (
    <span className={klassnamn('inline-flex items-center gap-3 text-[length:min(1.25rem,8vw)] text-skrift', className)}>
      <span className="grid size-9 shrink-0 place-items-center rounded-md border border-linje bg-dampad">
        <svg aria-hidden viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="square" className="size-6">
          <path d="M8 22V8h14M78 8h14v14M92 78v14H78M22 92H8V78" />
          <path d="M68 36c0-8-8-12-18-12s-18 4-18 12c0 14 36 14 36 28 0 8-8 12-18 12s-18-4-18-12" strokeWidth="9.5" />
          <circle cx="50" cy="50" r="7" stroke="none" className="fill-accent" />
        </svg>
      </span>
      <span className="leading-none font-semibold tracking-[-0.045em] whitespace-nowrap">
        scout<span className="text-accent">/</span>gaming
      </span>
    </span>
  );
}

/** Sidhuvudet. På telefon ligger menyn på en egen rad och bryter, så den behöver inget skript. */
export function Sidhuvud({
  hem,
  meny = [],
  hoger,
  bred = false,
  sprak = 'sv',
}: {
  hem: string;
  meny?: readonly Menyval[];
  hoger?: ReactNode;
  bred?: boolean;
  sprak?: Sprak;
}) {
  return (
    <header className="border-b border-linje">
      <div className={klassnamn(bredd(bred), 'flex min-h-16 flex-wrap items-center gap-x-3 gap-y-1 py-2 md:gap-x-6')}>
        <a href={hem} className="inline-flex min-h-11 items-center rounded-md">
          <Varumarke />
          <span className="sr-only">, {ord[sprak].tillStartsidan}</span>
        </a>
        {meny.length ? (
          <nav aria-label={ord[sprak].meny} className="order-last w-full md:order-none md:w-auto">
            <ul className="-mx-3 flex flex-wrap gap-1 md:mx-0">
              {meny.map((val) => (
                <li key={val.namn}>
                  {val.kommer ? (
                    <span className="inline-flex min-h-11 items-center gap-1.5 px-3 text-md text-svag">
                      {val.namn} <span className="rounded-full border border-faltkant px-1.5 text-2xs">{ord[sprak].kommer}</span>
                    </span>
                  ) : (
                    <a
                      href={val.href}
                      aria-current={val.aktuell ? 'page' : undefined}
                      className={
                        'inline-flex min-h-11 items-center rounded-md px-3 text-md text-svag underline-offset-8 transition-colors duration-150 ' +
                        'hover:bg-upphojd hover:text-skrift aria-[current=page]:text-skrift aria-[current=page]:underline ' +
                        'aria-[current=page]:decoration-accent aria-[current=page]:decoration-2'
                      }
                    >
                      {val.namn}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        {hoger ? <div className="ml-auto flex flex-wrap items-center gap-2">{hoger}</div> : null}
      </div>
    </header>
  );
}

/** Sidans innehåll med rubrik. Delarna under varandra får 48 px luft. En sida utan rubrik skriver sin egen <h1>. */
export function Sida({
  rubrik,
  ingress,
  atgarder,
  bred = false,
  className,
  children,
}: {
  rubrik?: ReactNode;
  ingress?: ReactNode;
  atgarder?: ReactNode;
  bred?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <main className={klassnamn(bredd(bred), 'flex flex-1 flex-col gap-12 py-8 sm:py-12', className)}>
      {rubrik || ingress || atgarder ? (
        <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
          <div className="min-w-0">
            {rubrik ? <h1 className="text-sidrubrik wrap-break-word">{rubrik}</h1> : null}
            {ingress ? <p className="mt-4 max-w-2xl text-lg text-pretty text-svag">{ingress}</p> : null}
          </div>
          {atgarder ? <div className="flex flex-wrap items-center gap-2">{atgarder}</div> : null}
        </header>
      ) : null}
      {children}
    </main>
  );
}

export function Sidfot({ bred = false, children }: { bred?: boolean; children: ReactNode }) {
  return (
    <footer className="border-t border-linje text-sm text-svag">
      <div className={klassnamn(bredd(bred), 'py-5')}>{children}</div>
    </footer>
  );
}
