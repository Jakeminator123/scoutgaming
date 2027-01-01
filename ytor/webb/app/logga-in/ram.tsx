import { Sida, Sidhuvud } from '@scout/visning-utseende';
import type { ReactNode } from 'react';
import { Bordsbild } from '../../delar/bordsbild.tsx';
import { entre } from '../../texter/spelare/entre.ts';
import type { Sprak } from '../../texter/sprak.ts';

type Val = {
  sprak: Sprak;
  /** Den andra delen står i lime. */
  rubrik: readonly [string, string];
  ingress: string;
  /** Formuläret har många fält, och börjar högre upp. */
  langt?: boolean;
  /** Formuläret, och det som står under. */
  children: ReactNode;
};

/** Uppställningen runt varje formulär under /logga-in: rubriken till vänster och formuläret till höger. På telefon under varandra. */
export function Ram({ sprak, rubrik, ingress, langt = false, children }: Val) {
  return (
    <>
      <Sidhuvud hem="/" bred sprak={sprak} />
      {/* Uppifrån, inte mitt på: då flyttar sig inte fälten när ett fel visas under dem. */}
      <Sida bred className={`relative isolate overflow-clip ${langt ? 'lg:pt-[max(3rem,12svh)]' : 'lg:pt-[max(3rem,17svh)]'} liggande:py-5`}>
        <div aria-hidden className="prickar absolute inset-0 -z-10" />
        <div aria-hidden className="absolute bottom-0 left-0 -z-10 hidden w-[58%] translate-y-[38%] mask-t-from-30% opacity-45 lg:block liggande:hidden">
          <Bordsbild tryck={entre[sprak].tryck} className="h-auto w-full" />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_28rem] lg:gap-16 liggande:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="min-w-0">
            <h1 className="text-storrubrik liggande:text-sidrubrik">
              {rubrik[0]} <span className="text-accent lg:block">{rubrik[1]}</span>
            </h1>
            <p className="mt-4 max-w-md text-lg text-pretty wrap-break-word text-svag lg:mt-8">{ingress}</p>
          </div>
          <div className="w-full max-w-md lg:max-w-none">{children}</div>
        </div>
      </Sida>
    </>
  );
}
