import { klassnamn } from './klassnamn.ts';

/**
 * Ett stort tal med ett ord under, 36 till 48 px. Talet bryts aldrig. Flera ligger i ett rutnät som blir en spalt när de inte ryms:
 * grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))]
 */
export function Nyckeltal({ tal, ord, className }: { tal: string; ord: string; className?: string }) {
  return (
    <div className={klassnamn('min-w-0 border-t-3 border-skrift/25 pt-4', className)}>
      <p className="font-rubrik text-nyckeltal font-medium tracking-[-0.02em] whitespace-nowrap">{tal}</p>
      <p className="mt-1.5 text-base text-svag">{ord}</p>
    </div>
  );
}
