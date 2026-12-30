import type { ReactNode } from 'react';

/** En rad att bocka i. Hela raden går att trycka på. */
export function Bockruta({ vald, onByt, namn, rad }: { vald: boolean; onByt: (vald: boolean) => void; namn: string; rad?: ReactNode }) {
  return (
    <label className="flex min-h-14 cursor-pointer items-center gap-4 rounded-lg border border-faltkant bg-dampad px-4 py-3 transition-colors duration-150 hover:bg-upphojd has-checked:border-accent">
      <input type="checkbox" checked={vald} onChange={(handelse) => onByt(handelse.target.checked)} className="size-6 shrink-0 accent-accent" />
      <span className="min-w-0 wrap-break-word">
        <span className="block text-md font-medium">{namn}</span>
        {rad ? <span className="block text-sm text-svag">{rad}</span> : null}
      </span>
    </label>
  );
}
