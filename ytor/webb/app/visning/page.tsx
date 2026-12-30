import { Lankknapp, Listrad, Sida, Sidhuvud } from '@scout/visning-utseende';
import { PilHoger } from '@scout/visning-utseende/ikoner';
import { Scenbild } from '../../delar/scenbild.tsx';
import { oppenSida } from '../../sida.ts';
import { exempel } from '../../texter/visning/exempel.ts';
import { start } from '../../texter/visning/start.ts';

export default oppenSida('/visning', () => {
  const [forsta, andra] = start.rubrik;
  const [scen] = exempel.scener;
  return (
    <>
      <Sidhuvud hem="/" />
      <Sida className="gap-8 pt-6 sm:gap-12">
        <div id="visningens-start" className="grid grid-cols-[minmax(0,1fr)] items-center gap-6 lg:grid-cols-2 lg:gap-12">
          <Scenbild bakgrund={scen.bakgrund} bord={scen.bord} dealer={scen.dealer} className="h-auto w-full rounded-xl border border-linje lg:order-last" />
          <div>
            <h1 className="text-storrubrik lg:text-[length:min(6rem,8vw)]">
              {forsta} <span className="text-accent">{andra}</span>
            </h1>
            <p className="mt-4 max-w-lg text-lg text-pretty text-svag">{start.ingress}</p>
            <Lankknapp href="/visning/roll" slag="primar" storlek="stor" rund ikonEfter={<PilHoger aria-hidden />} className="mt-6 max-sm:w-full">
              {start.borja}
            </Lankknapp>
          </div>
        </div>
        <section>
          <h2 className="mb-4 text-xl">{start.delar}</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {start.rader.map(({ namn, rad, href }) => (
              <Listrad key={href} rubrik={namn} rad={rad} href={href} atgarder={<PilHoger aria-hidden className="size-5 text-accent" />} />
            ))}
          </ul>
        </section>
      </Sida>
    </>
  );
});
