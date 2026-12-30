import type { ReactNode } from 'react';

/** Ett ord med sitt värde under. Ligger i en <dl>. */
export function Fakta({ namn, children }: { namn: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-svag">{namn}</dt>
      <dd className="mt-1 text-lg text-skrift tabular-nums">{children}</dd>
    </div>
  );
}
