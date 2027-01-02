'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ComponentPropsWithRef } from 'react';
import { arSida, hallet, mjukt, type Studiovag } from '../sidor.ts';
import { studioadress } from '../steg.ts';

type Val = Omit<ComponentPropsWithRef<'a'>, 'href'> & {
  till: Studiovag;
  /** Frågorna i adressen, med frågetecknet. */
  sok?: string;
};

/** En länk till en av studions sidor. Den byter bara innehållet när det går, och då glider texten medan rummet står kvar. Se `mjukt` i sidor.ts. */
export function Studiolank({ till, sok = '', children, ...resten }: Val) {
  const har = usePathname();
  if (!arSida(har) || !mjukt(har, till)) return <a {...resten} href={studioadress(till) + sok}>{children}</a>;
  return <Link {...resten} href={till + sok} prefetch={false} transitionTypes={[hallet(har, till)]}>{children}</Link>;
}
