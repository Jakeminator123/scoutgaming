import { Varningsikon } from '@scout/visning-utseende/ikoner';
import type { ReactNode } from 'react';

/** Vad som gick fel och vad man kan göra, uppläst när den kommer. */
export const Felmening = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="flex min-w-0 items-start gap-2 text-base text-pretty text-fel">
    <Varningsikon aria-hidden className="mt-0.5 size-4 shrink-0" />
    <span className="min-w-0">{children}</span>
  </p>
);
