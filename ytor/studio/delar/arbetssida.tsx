import type { ReactNode } from 'react';
import { Stegen } from './stegen.tsx';

type Val = {
  /** Stegets nummer. Då står stegen i avdelningen överst. Biblioteket har inget. */
  steg?: number;
  rubrik: string;
  ingress: string;
  /** Sidans egen knapp, bredvid rubriken. */
  atgarder?: ReactNode;
  children: ReactNode;
};

/**
 * En arbetssida i studion: stegen, sidans namn stort, och innehållet ut mot fönstrets kanter. Huvudet ligger fast ovanpå, så sidan
 * börjar under det. Grå studio har en egen uppställning, för där är det scenens namn som är det stora.
 */
export function Arbetssida({ steg, rubrik, ingress, atgarder, children }: Val) {
  return (
    <main className={`flex flex-1 flex-col px-kant pb-20 ${steg === undefined ? 'pt-28 liggande:pt-20' : 'pt-19 lg:pt-20 liggande:pt-16'}`}>
      {steg === undefined ? null : <Stegen nr={steg} />}
      <header className={`flex flex-wrap items-end justify-between gap-x-10 gap-y-5 ${steg === undefined ? '' : 'mt-6 sm:mt-9'}`}>
        <div className="min-w-0">
          <h1 className="text-sidrubrik wrap-break-word">{rubrik}</h1>
          <p className="mt-4 max-w-[52ch] text-lg text-pretty text-skrift/85">{ingress}</p>
        </div>
        {atgarder ? <div className="flex min-w-0 flex-wrap items-center gap-2.5">{atgarder}</div> : null}
      </header>
      <div className="mt-9 flex min-w-0 flex-col gap-14 sm:mt-12">{children}</div>
    </main>
  );
}

/**
 * Det som sidan handlar om stort till vänster, och valen bredvid. På en smal skärm ligger valen under. Valen följer med när man
 * rullar, så länge de är lägre än det stora.
 */
export function Storyta({ yta, children }: { yta: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-x-14 gap-y-9 lg:grid-cols-[minmax(0,1fr)_23rem] xl:grid-cols-[minmax(0,1fr)_26rem]">
      <div className="min-w-0">{yta}</div>
      <div className="flex min-w-0 flex-col gap-9 lg:sticky lg:top-24 lg:self-start">{children}</div>
    </div>
  );
}

/** En bild som visar hur det ska se ut, med orden att den är ritad. */
export const Exempel = ({ bildtext, children }: { bildtext: string; children: ReactNode }) => (
  <figure className="min-w-0">
    <div className="overflow-hidden rounded-lg [&>svg]:block [&>svg]:h-auto [&>svg]:w-full">{children}</div>
    <figcaption className="mt-3 text-sm text-svag">{bildtext}</figcaption>
  </figure>
);
