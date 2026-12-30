'use client';

import * as Radix from '@radix-ui/react-tooltip';
import type { ReactElement } from 'react';

/** En kort text vid pekare och fokus. Den syns inte vid ett tryck på telefon, så inget viktigt får stå bara här. Barnet är ett enda element. */
export function Tipstext({ text, children }: { text: string; children: ReactElement }) {
  return (
    <Radix.Provider delayDuration={300}>
      <Radix.Root>
        <Radix.Trigger asChild>{children}</Radix.Trigger>
        <Radix.Portal>
          <Radix.Content
            sideOffset={6}
            collisionPadding={12}
            className="z-60 max-w-64 animate-tona-in rounded-md border border-faltkant bg-upphojd px-3 py-2 text-sm wrap-break-word text-skrift"
          >
            {text}
          </Radix.Content>
        </Radix.Portal>
      </Radix.Root>
    </Radix.Provider>
  );
}
