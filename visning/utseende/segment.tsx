import { useId } from 'react';

export type Segmentval<T extends string> = { varde: T; namn: string; rad?: string };

/**
 * Ett val av två till fyra. Vanliga radioknappar, så piltangenterna fungerar utan skript.
 * Radioknappen ligger osynlig över hela rutan och bär själv fokus, ramen och tryckytan. Kräver en fil med 'use client'.
 */
export function Segment<T extends string>({
  etikett,
  val,
  valt,
  onByt,
}: {
  etikett: string;
  val: readonly Segmentval<T>[];
  valt: T;
  onByt: (varde: T) => void;
}) {
  const grupp = useId();
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-base font-medium">{etikett}</legend>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,5rem),1fr))] gap-1 rounded-xl border border-linje bg-upphojd/80 p-1">
        {val.map(({ varde, namn, rad }) => (
          <label key={varde} className="relative flex min-h-11 min-w-0 cursor-pointer flex-col items-center justify-center px-2 py-1.5 text-center">
            <input
              type="radio"
              name={grupp}
              value={varde}
              checked={varde === valt}
              onChange={() => onByt(varde)}
              className={
                'peer absolute inset-0 size-full cursor-pointer appearance-none rounded-lg border border-transparent transition-colors duration-200 ' +
                'not-checked:hover:bg-skrift/8 checked:bg-skrift'
              }
            />
            <span className="pointer-events-none relative max-w-full text-md font-semibold wrap-break-word text-svag peer-checked:text-pa-accent">{namn}</span>
            {rad ? <span className="pointer-events-none relative max-w-full text-xs wrap-break-word text-svag peer-checked:text-pa-accent">{rad}</span> : null}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
