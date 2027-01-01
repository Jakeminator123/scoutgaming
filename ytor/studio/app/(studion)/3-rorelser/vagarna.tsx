import { useId } from 'react';
import { kartan as ord } from '../../../texter/kartan.ts';
import type { Vag } from './karta.ts';

/** Rutans vägar, när den har flera. Valet byter bara vad klippkortet visar. */
export function Vagarna({ vagar, vald, onByt }: { vagar: readonly Vag[]; vald: string; onByt: (id: string) => void }) {
  const grupp = useId();
  return (
    <fieldset aria-describedby={`${grupp}-rad`} className="min-w-0">
      <legend className="text-lg">{ord.vagar(vagar.length)}</legend>
      <p id={`${grupp}-rad`} className="mt-1 text-base text-svag">
        {ord.vagarRad}
      </p>
      <div className="mt-3 flex flex-col gap-1 rounded-lg border border-faltkant bg-dampad p-1">
        {vagar.map(({ id, fran, till }) => (
          <label key={id} className="relative flex min-h-11 min-w-0 cursor-pointer items-center px-3 py-1.5">
            {/* Samma sätt som i Segment: radioknappen ligger osynlig över raden och bär fokus, ramen och tryckytan. */}
            <input
              type="radio"
              name={grupp}
              value={id}
              checked={id === vald}
              onChange={() => onByt(id)}
              className={
                'peer absolute inset-0 size-full cursor-pointer appearance-none rounded-md border border-transparent transition-colors duration-150 ' +
                'not-checked:hover:bg-upphojd checked:border-accent checked:bg-accent/10'
              }
            />
            <span className="pointer-events-none relative min-w-0 text-md wrap-break-word text-svag peer-checked:text-accent">{ord.mellan(fran, till)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
