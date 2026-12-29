import type { ComponentPropsWithRef, ReactNode } from 'react';
import { klassnamn } from './klassnamn.ts';

/** En yta med tunn ram, för en sak som står för sig själv. Vald får en ram i lime. */
export function Kort({ vald = false, className, ...resten }: ComponentPropsWithRef<'div'> & { vald?: boolean }) {
  return (
    <div
      {...resten}
      className={klassnamn('min-w-0 rounded-lg border border-linje bg-yta p-4 sm:p-5', vald && 'border-accent ring-1 ring-accent', className)}
    />
  );
}

/** En del av en sida: rubrik, högst en rad under den, och innehållet direkt på sidans botten. */
export function Sektion({
  rubrik,
  rad,
  atgarder,
  className,
  children,
}: {
  rubrik: ReactNode;
  rad?: ReactNode;
  atgarder?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <section className={klassnamn('min-w-0', className)}>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 className="text-xl">{rubrik}</h2>
          {rad ? <p className="mt-1 text-base text-svag">{rad}</p> : null}
        </div>
        {atgarder ? <div className="flex flex-wrap items-center gap-2">{atgarder}</div> : null}
      </header>
      {children}
    </section>
  );
}
