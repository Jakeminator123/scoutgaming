import { Sida, Sidhuvud } from '@scout/visning-utseende';
import type { ReactNode } from 'react';

type Val = {
  /** Den andra delen står i lime. */
  rubrik: readonly [string, string];
  ingress: string;
  /** Läses upp direkt av en skärmläsare. */
  larm?: boolean;
  /** Knapparna. */
  children: ReactNode;
};

/** En sida med bara ett besked, som webbens. Den läser ingenting, så att den fungerar när inget annat gör det. */
export function Beskedsida({ rubrik, ingress, larm, children }: Val) {
  return (
    <>
      <Sidhuvud hem="/" bred />
      <Sida bred className="relative isolate justify-center gap-0">
        <div aria-hidden className="ljuskagla absolute inset-0 -z-10" />
        <div role={larm ? 'alert' : undefined}>
          <h1 className="text-storrubrik liggande:text-sidrubrik">
            {rubrik[0]} <span className="block text-accent">{rubrik[1]}</span>
          </h1>
          <p className="mt-5 max-w-lg text-lg text-pretty text-svag sm:mt-8">{ingress}</p>
        </div>
        <div className="mt-6 flex flex-wrap gap-3 sm:mt-8">{children}</div>
      </Sida>
    </>
  );
}
