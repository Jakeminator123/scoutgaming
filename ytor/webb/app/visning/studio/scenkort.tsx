import { Scenbild } from '../../../delar/scenbild.tsx';
import { studio } from '../../../texter/visning/studio.ts';
import { DIN_DEALER, type Scenval, scennamn } from '../scen.ts';

/** Scenen med bild och namn, likadan i steg 4 och 5. */
export function Scenkort({ scen }: { scen: Scenval }) {
  const namn = scennamn(scen);
  return (
    <figure className="w-full min-w-0 overflow-hidden rounded-xl border border-linje bg-yta">
      <Scenbild {...scen} dealer={DIN_DEALER} namn={studio.scenbild(namn)} className="block aspect-video h-auto w-full" />
      <figcaption className="p-4 sm:p-5" aria-live="polite">
        <span className="block text-sm text-svag">{studio.scen.ord}</span>
        <span className="block font-rubrik text-2xl font-medium wrap-break-word">{namn}</span>
      </figcaption>
    </figure>
  );
}
