import { Scenbild } from '../../../delar/scenbild.tsx';
import { studio } from '../../../texter/visning/studio.ts';
import { type Scenval, scennamn } from '../scen.ts';
import { utseendet } from './dockbild.tsx';
import { useSkapa } from './minne.tsx';
import { valdDealer } from './skapa.ts';

/** Scenen med bild och namn, likadan i steg 4 och 5. */
export function Scenkort({ scen }: { scen: Scenval }) {
  const [skapa] = useSkapa();
  const namn = scennamn(scen);
  return (
    <figure className="w-full min-w-0 overflow-hidden rounded-xl border border-linje bg-yta">
      <Scenbild {...scen} dealer={utseendet(valdDealer(skapa).id)} namn={studio.scenbild(namn)} className="block aspect-video h-auto w-full" />
      <figcaption className="p-4 sm:p-5" aria-live="polite">
        <span className="block text-sm text-svag">{studio.scen.ord}</span>
        <span className="block font-rubrik text-2xl font-medium wrap-break-word">{namn}</span>
      </figcaption>
    </figure>
  );
}
