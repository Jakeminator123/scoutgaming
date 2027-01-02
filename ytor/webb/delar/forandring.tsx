import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { forandringen, type Riktning } from './rapport.ts';

const PIL: Record<Riktning, string> = { upp: 'M8 13V3M4 7l4-4 4 4', ner: 'M8 3v10M4 9l4 4 4-4', lika: 'M3 6h10M3 10h10' };

/** Mot perioden före: pil, ord och det förra talet. Ordet bär betydelsen. Utan rundor före ritas inget. valuta null är ett antal. */
export function Forandring({ nu, fore, valuta, className }: { nu: number; fore: number | null; valuta: string | null; className?: string }) {
  const andring = forandringen(nu, fore, valuta);
  if (andring === null) return null;
  return (
    <p className={klassnamn('flex items-start gap-1.5 text-sm text-svag tabular-nums', className)}>
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="mt-[0.28em] size-[1em] shrink-0"
      >
        <path d={PIL[andring.riktning]} />
      </svg>
      <span className="min-w-0 wrap-anywhere">{andring.text}</span>
    </p>
  );
}
