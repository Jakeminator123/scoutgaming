import type { ReactNode } from 'react';
import { klassnamn } from './klassnamn.ts';

export type Jamforbild = { namn: string; bild: ReactNode };

/** Två ytor bredvid varandra, till exempel förra och nya, med namnet under. Staplas när den egna bredden inte räcker till båda. */
export function Jamfor({ forst, sedan, className }: { forst: Jamforbild; sedan: Jamforbild; className?: string }) {
  return (
    <div className={klassnamn('grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-4', className)}>
      <Ruta {...forst} />
      <Ruta {...sedan} />
    </div>
  );
}

// Bilden syns hel, vad den än har för mått.
function Ruta({ namn, bild }: Jamforbild) {
  return (
    <figure className="min-w-0">
      <div className="aspect-4/3 overflow-hidden rounded-lg border border-linje bg-dampad *:size-full *:object-contain">{bild}</div>
      <figcaption className="mt-2 text-base wrap-break-word text-svag">{namn}</figcaption>
    </figure>
  );
}
