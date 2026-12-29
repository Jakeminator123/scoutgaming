import { type ComponentPropsWithRef, type ReactNode, useId } from 'react';
import { Varningsikon } from './ikoner.ts';
import { klassnamn } from './klassnamn.ts';

/** Ett fält med etikett, hjälp och fel. className hamnar ytterst, resten på själva fältet. */
export function Falt({
  etikett,
  hjalp,
  fel,
  id,
  className,
  'aria-describedby': beskrivs,
  ...resten
}: ComponentPropsWithRef<'input'> & { etikett: string; hjalp?: ReactNode; fel?: ReactNode }) {
  const eget = useId();
  const falt = id ?? eget;
  const beskrivning = [beskrivs, hjalp ? `${falt}-hjalp` : null, fel ? `${falt}-fel` : null].filter(Boolean).join(' ');
  return (
    <div className={klassnamn('flex min-w-0 flex-col gap-1.5', className)}>
      <label htmlFor={falt} className="text-base font-medium text-skrift">
        {etikett}
      </label>
      {/* Texten är 17 px på telefon: under 16 px zoomar iPhone in när man trycker i fältet. */}
      <input
        {...resten}
        id={falt}
        aria-invalid={fel ? true : resten['aria-invalid']}
        aria-describedby={beskrivning || undefined}
        className={
          'min-h-11 w-full min-w-0 rounded-md border border-faltkant bg-dampad px-3 text-lg text-skrift sm:text-md ' +
          'transition-[border-color] duration-150 hover:border-svag focus:border-accent ' +
          'disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-fel'
        }
      />
      {hjalp ? (
        <p id={`${falt}-hjalp`} className="text-sm text-svag">
          {hjalp}
        </p>
      ) : null}
      {fel ? (
        <p id={`${falt}-fel`} role="alert" className="flex items-start gap-1.5 text-sm text-fel">
          <Varningsikon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0">{fel}</span>
        </p>
      ) : null}
    </div>
  );
}
