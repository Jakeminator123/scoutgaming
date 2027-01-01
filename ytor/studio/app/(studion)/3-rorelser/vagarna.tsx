import { useId } from 'react';
import { vagtext } from '../../../texter/gra-studio.ts';
import { vagnamn } from '../4-gra-studio/kortval.ts';
import type { Ruta, Vag } from './karta.ts';

type Val = {
  ruta: Ruta; vagar: readonly Vag[]; rubrik: string; rad: string;
  /** Vägen som visas. Den kan stå i den andra gruppen, och då är ingen vald här. */
  vald: string;
  onByt: (id: string) => void;
};

/** Vägar att välja bland, med samma namn som i steg 4. Valet byter bara vad klippkortet visar. */
export function Vagarna({ ruta, vagar, rubrik, rad, vald, onByt }: Val) {
  const grupp = useId();
  return (
    <fieldset aria-describedby={`${grupp}-rad`} className="min-w-0">
      <legend className="text-lg">{rubrik}</legend>
      <p id={`${grupp}-rad`} className="mt-1 text-base text-svag">
        {rad}
      </p>
      <div className="mt-3 flex flex-col gap-1 rounded-lg border border-faltkant bg-dampad p-1">
        {vagar.map((vag) => (
          <label key={vag.id} className="relative flex min-h-11 min-w-0 cursor-pointer items-center px-3 py-1.5">
            {/* Samma sätt som i Segment: radioknappen ligger osynlig över raden och bär fokus, ramen och tryckytan. */}
            <input
              type="radio"
              name={grupp}
              value={vag.id}
              checked={vag.id === vald}
              onChange={() => onByt(vag.id)}
              className={
                'peer absolute inset-0 size-full cursor-pointer appearance-none rounded-md border border-transparent transition-colors duration-150 ' +
                'not-checked:hover:bg-upphojd checked:border-accent checked:bg-accent/10'
              }
            />
            <span className="pointer-events-none relative min-w-0 text-md wrap-break-word text-svag peer-checked:text-accent">{vagtext(vagnamn(ruta, vag))}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
