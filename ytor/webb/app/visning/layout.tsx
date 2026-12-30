import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Kvittoplats, Marke } from '@scout/visning-utseende';
import { start } from '../../texter/visning/start.ts';

export const metadata: Metadata = { title: start.titel };

/** Bandet står överst på varje sida i visningen, och kvittona nederst. Vägen tillbaka göms på själva starten, som har id visningens-start. */
export default function Visningslayout({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="border-b border-linje bg-dampad">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-x-3 px-4 py-1 text-xs text-svag sm:px-6 sm:text-sm">
          <Marke ton="varning">{start.exempel}</Marke>
          <p className="min-w-0 flex-1 basis-36 py-1 text-pretty">{start.besked}</p>
          <Link
            href="/visning"
            className="inline-flex min-h-11 shrink-0 items-center text-skrift underline decoration-faltkant underline-offset-4 hover:decoration-accent [body:has(#visningens-start)_&]:hidden"
          >
            {start.tillbaka}
          </Link>
        </div>
      </div>
      <Kvittoplats>{children}</Kvittoplats>
    </>
  );
}
