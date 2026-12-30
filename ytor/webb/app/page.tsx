import { Lankknapp, Sida, Sidfot, Sidhuvud } from '@scout/visning-utseende';
import Link from 'next/link';
import { Bordsbild } from '../delar/bordsbild.tsx';
import { oppenSida } from '../sida.ts';
import { entre } from '../texter/spelare/entre.ts';

// På telefon ligger bordet mellan rubriken och texten, så att det syns direkt. Annars står det till höger och når skärmens kant.
export default oppenSida('/', ({ sprak }) => {
  const ord = entre[sprak];
  const [forsta, andra] = ord.rubrik;
  return (
    <>
      <Sidhuvud hem="/" bred sprak={sprak} />
      <Sida bred className="relative isolate justify-center overflow-x-clip max-sm:py-5 liggande:py-4">
        <div aria-hidden className="prickar absolute inset-0 -z-10" />
        <div
          className={
            'grid grid-cols-[minmax(0,1fr)] items-center text-center ' +
            'lg:grid-cols-[minmax(0,42fr)_minmax(0,58fr)] lg:gap-x-6 lg:text-left ' +
            'liggande:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] liggande:gap-x-6 liggande:text-left'
          }
        >
          <div className="min-w-0 self-end">
            <p className="font-tal text-xs tracking-[0.2em] text-accent uppercase liggande:hidden">{ord.overrad}</p>
            <h1 className="mt-3 text-storrubrik sm:mt-5 liggande:mt-0 liggande:text-2xl">
              {forsta} <span className="block text-accent liggande:inline">{andra}</span>
            </h1>
          </div>
          <Bordsbild
            tryck={ord.tryck}
            namn={ord.bild}
            className={
              'mx-auto mt-5 h-auto w-full max-w-xl drop-shadow-[0_26px_26px_#000b] ' +
              'lg:row-span-2 lg:mt-0 lg:-mr-kant lg:w-[calc(100%+var(--spacing-kant))] lg:max-w-none ' +
              'liggande:row-span-2 liggande:mt-0'
            }
          />
          <div className="min-w-0 self-start">
            <p className="mx-auto mt-5 max-w-lg text-lg text-pretty text-svag sm:mt-6 lg:mx-0 2xl:text-xl liggande:mt-3 liggande:text-base">
              {ord.ingress}
            </p>
            {/* Knapparna öppnas när /lobby och /logga-in finns. */}
            <div className="mt-6 flex flex-wrap justify-center gap-3 sm:mt-8 lg:justify-start liggande:mt-3 liggande:justify-start liggande:gap-2">
              <Lankknapp href="/lobby" slag="primar" storlek="stor" rund kommer sprak={sprak} className="max-sm:w-full max-sm:max-w-56 liggande:min-h-11 liggande:px-4">
                {ord.spela}
              </Lankknapp>
              <Lankknapp href="/logga-in" storlek="stor" rund kommer sprak={sprak} className="max-sm:w-full max-sm:max-w-56 liggande:min-h-11 liggande:px-4">
                {ord.loggaIn}
              </Lankknapp>
            </div>
            <p className="mt-5 text-md text-skrift liggande:mt-3 liggande:text-sm">{ord.besked}</p>
            <Link
              href="/visning"
              className="mt-2 inline-flex min-h-11 items-center text-md text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent liggande:mt-0"
            >
              {ord.visningen}
            </Link>
          </div>
        </div>
      </Sida>
      <Sidfot bred>{ord.sidfot}</Sidfot>
    </>
  );
});
