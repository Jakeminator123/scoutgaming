import { Sida, Sidhuvud, Valkort } from '@scout/visning-utseende';
import { Chefsikon, Utvecklarikon } from '@scout/visning-utseende/ikoner';
import type { Metadata } from 'next';
import { Scenbild } from '../../../delar/scenbild.tsx';
import { oppenSida } from '../../../sida.ts';
import { exempel } from '../../../texter/visning/exempel.ts';
import { roll } from '../../../texter/visning/roll.ts';

export const metadata: Metadata = { title: roll.titel };

// Bilden ligger överst och tonar ut ovanför rubriken, så att de två valen är det man ser. En telefon på tvären visar bara valen.
export default oppenSida('/visning/roll', () => {
  const [scen] = exempel.scener;
  return (
    <>
      <Sidhuvud hem="/visning" />
      <Sida className="relative isolate justify-center overflow-x-clip pt-40 sm:justify-start sm:pt-80 liggande:pt-8">
        <div aria-hidden className="absolute inset-x-0 top-0 -z-10 mx-auto max-w-2xl opacity-60 mask-b-from-30% sm:mask-x-from-75% liggande:hidden">
          <Scenbild bakgrund={scen.bakgrund} bord={scen.bord} dealer={scen.dealer} className="h-auto w-full" />
        </div>
        <div className="mx-auto w-full max-w-4xl text-center">
          <h1 className="text-sidrubrik">{roll.rubrik}</h1>
          <p className="mt-4 text-lg text-skrift">{roll.ingress}</p>
          <div className="mt-8 grid gap-4 sm:mt-12 md:grid-cols-2">
            <Valkort className="min-h-36" href="/visning/chef" rubrik={roll.chef.namn} rad={roll.chef.rad} ikon={<Chefsikon aria-hidden />} />
            <Valkort className="min-h-36" href="/visning/studio" rubrik={roll.utvecklare.namn} rad={roll.utvecklare.rad} ikon={<Utvecklarikon aria-hidden />} />
          </div>
        </div>
      </Sida>
    </>
  );
});
