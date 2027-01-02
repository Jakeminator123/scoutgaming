'use client';

import { Knapp, type Knappval } from '@scout/visning-utseende';
import type { ReactNode } from 'react';

/** En knapp som inte alltid går att använda, men som behåller fokus. Med disabled tappar den det, mitt i en rad av tryck. */
export function Stegknapp({ avstangd, onTryck, ...resten }: {
  avstangd: boolean; onTryck(): void; slag?: Knappval['slag']; laddar?: boolean; 'aria-describedby'?: string | undefined; children: ReactNode;
}) {
  return (
    <Knapp
      {...resten} aria-disabled={avstangd || undefined} className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
      onClick={() => {
        if (!avstangd) onTryck();
      }}
    />
  );
}
