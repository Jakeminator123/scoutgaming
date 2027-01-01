import { Varningsikon } from '@scout/visning-utseende/ikoner';
import type { ReactNode } from 'react';

/** Felet från servern, mellan fälten och knappen. id pekar på meningen, så att fältet som får fokus kan läsa upp den. children är en länk under den. */
export function Felruta({ id, children, text }: { id: string; text: string; children?: ReactNode }) {
  return (
    <div role="alert" className="flex items-start gap-2.5 rounded-md border border-fel/40 bg-fel/10 p-3 text-base text-fel">
      <Varningsikon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">
        <p id={id}>{text}</p>
        {children}
      </div>
    </div>
  );
}
