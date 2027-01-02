import type { ComponentPropsWithRef, ReactNode } from 'react';
import { klassnamn } from './klassnamn.ts';

/**
 * En mörk skiva för en sak som står för sig själv. Vald får en ram i lime. Det mesta klarar sig utan skiva, direkt på sidan.
 * Skivan är inte suddig som `glas`: då hade det som ligger fast på skärmen, som klippet man drar i studion, räknats från kortet.
 */
export function Kort({ vald = false, className, ...resten }: ComponentPropsWithRef<'div'> & { vald?: boolean }) {
  return (
    <div
      {...resten}
      className={klassnamn('min-w-0 rounded-xl border border-linje bg-pa-accent/85 p-5 sm:p-6', vald && 'border-accent ring-1 ring-accent', className)}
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
      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 className="text-2xl wrap-break-word">{rubrik}</h2>
          {rad ? <p className="mt-2 text-md text-pretty text-svag">{rad}</p> : null}
        </div>
        {atgarder ? <div className="flex flex-wrap items-center gap-2">{atgarder}</div> : null}
      </header>
      {children}
    </section>
  );
}
