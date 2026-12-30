import { Lankknapp, Sida, Sidhuvud } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Beskedsida } from '../../delar/beskedsida.tsx';
import { Bordsbild } from '../../delar/bordsbild.tsx';
import { saknade } from '../../miljo.ts';
import { inloggade, oppenSida } from '../../sida.ts';
import { studionsAdress } from '../../studion.ts';
import { entre } from '../../texter/spelare/entre.ts';
import { loggaIn } from '../../texter/spelare/logga-in.ts';
import { valjSprak } from '../../texter/sprak.ts';
import { Formular } from './formular.tsx';
import { registreringsvag } from './registrera/vag.ts';
import { avgorLage } from './tillbaka.ts';

export async function generateMetadata(): Promise<Metadata> {
  return { title: loggaIn[valjSprak(await headers())].loggaIn };
}

/** Ett formulär för spelare, bolag och Scout. Den som redan är inloggad går vidare, och utan inställningar visas bara ett besked. */
export default oppenSida('/logga-in', async ({ sprak, sok }) => {
  const ord = loggaIn[sprak];
  const till = sok.get('till');
  const klar = saknade().length === 0;
  const studion = studionsAdress() !== null;
  const lage = avgorLage({ klar, till, inne: klar ? await inloggade(await headers()) : [], studion });
  if (lage.slag === 'vidare') redirect(lage.till);
  if (lage.slag === 'stangt') {
    return (
      <Beskedsida sprak={sprak} rubrik={ord.stangt.rubrik} ingress={ord.stangt.ingress} langtOrd>
        <Lankknapp href="/" slag="primar" storlek="stor" rund>
          {ord.stangt.hem}
        </Lankknapp>
      </Beskedsida>
    );
  }
  const registreringen = registreringsvag(till);
  return (
    <>
      <Sidhuvud hem="/" bred sprak={sprak} />
      {/* Uppifrån, inte mitt på: då flyttar sig inte fälten när ett fel visas under dem. */}
      <Sida bred className="relative isolate overflow-clip lg:pt-[max(3rem,17svh)] liggande:py-5">
        <div aria-hidden className="prickar absolute inset-0 -z-10" />
        <div aria-hidden className="absolute bottom-0 left-0 -z-10 hidden w-[58%] translate-y-[38%] mask-t-from-30% opacity-45 lg:block liggande:hidden">
          <Bordsbild tryck={entre[sprak].tryck} className="h-auto w-full" />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_28rem] lg:gap-16 liggande:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="min-w-0">
            <h1 className="text-storrubrik liggande:text-sidrubrik">
              {ord.rubrik[0]} <span className="text-accent lg:block">{ord.rubrik[1]}</span>
            </h1>
            <p className="mt-4 max-w-md text-lg text-pretty text-svag lg:mt-8">{ord.ingress}</p>
          </div>
          <div className="w-full max-w-md lg:max-w-none">
            <Formular sprak={sprak} till={till} studion={studion} />
            {registreringen ? (
              <p className="mt-4 flex flex-wrap items-center gap-x-2 text-base text-svag">
                {ord.nySpelare.fraga}
                <a
                  href={registreringen}
                  className="inline-flex min-h-11 items-center font-medium text-skrift underline underline-offset-4 hover:text-accent"
                >
                  {ord.nySpelare.skapa}
                </a>
              </p>
            ) : null}
          </div>
        </div>
      </Sida>
    </>
  );
});
