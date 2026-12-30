import { klassnamn } from '@scout/visning-utseende/klassnamn';

/** Stegets ruta och ring, samma för alla lägena. */
export const STEGRUTA =
  'inline-flex min-h-11 max-w-full min-w-0 items-center gap-2.5 rounded-full border bg-bakgrund/70 py-1.5 pr-4 pl-1.5 text-md backdrop-blur';
export const STEGRING = 'grid size-8 shrink-0 place-items-center rounded-full border font-tal text-sm [&_svg]:size-4';

/** Ett steg som inte går att göra än. Det är ingen länk: det säger vad som ska göras först, och det är redan framme. */
export function LastSteg({ namn, lage, forst }: { namn: string; lage: string; forst: string }) {
  return (
    <span className={klassnamn(STEGRUTA, 'border-dashed border-faltkant text-svag')}>
      <span className={klassnamn(STEGRING, 'border-faltkant')}>
        <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <rect x={4} y={11} width={16} height={10} rx={2} />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
      </span>
      <span className="min-w-0">
        {namn} <span className="sr-only">{lage}</span>
        <span className="block text-xs">{forst}</span>
      </span>
    </span>
  );
}
