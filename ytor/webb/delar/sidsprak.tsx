'use client';

import { usePathname } from 'next/navigation';
import { useLayoutEffect } from 'react';
import { type Sprak, sprakFor } from '../texter/sprak.ts';

/** Layouten ritas inte om när en länk byter sida. Därför byter den här `<html lang>`, som också dialogen och rullistan läser. */
export function Sidsprak({ onskat }: { onskat: Sprak }) {
  const vag = usePathname();
  useLayoutEffect(() => {
    document.documentElement.lang = sprakFor(vag, onskat);
  }, [vag, onskat]);
  return null;
}
