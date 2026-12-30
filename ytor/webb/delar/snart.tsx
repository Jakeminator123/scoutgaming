import { Kort } from '@scout/visning-utseende';
import { type Bakgrund, type Bordsfarg, type Dealernamn, Scenbild } from './scenbild.tsx';

type Val = { scen: { bakgrund: Bakgrund; bord: Bordsfarg; dealer: Dealernamn }; rubrik: string; rad: string };

/** Kortet på en första sida vars innehåll inte finns än: ett bord i bild och vad som kommer. */
export function Snart({ scen, rubrik, rad }: Val) {
  return (
    <Kort className="grid items-center overflow-hidden rounded-xl bg-dampad p-0 sm:p-0 md:grid-cols-2">
      <Scenbild {...scen} className="h-auto w-full" />
      <div className="p-5 sm:p-8 lg:p-12">
        <h2 className="text-2xl">{rubrik}</h2>
        <p className="mt-3 max-w-md text-lg text-pretty text-svag">{rad}</p>
      </div>
    </Kort>
  );
}
