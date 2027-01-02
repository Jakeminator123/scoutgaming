import { PilVanster } from '@scout/visning-utseende/ikoner';
import Link from 'next/link';
import type { ReactNode } from 'react';

/** Vägen tillbaka, över rubriken. Samma länk som på spelarens sidor. */
export function Tillbakalank({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      prefetch={false}
      transitionTypes={['bakat']}
      className="group -ml-1 inline-flex min-h-11 items-center gap-2 self-start rounded-md px-1 text-md text-skrift/80 transition-colors duration-200 hover:text-skrift"
    >
      <PilVanster aria-hidden className="size-5 transition-[translate] duration-300 ease-mjuk group-hover:-translate-x-1" />
      {children}
    </Link>
  );
}
