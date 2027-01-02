import { type ComponentPropsWithRef, type ReactNode, useId } from 'react';
import { Varningsikon } from './ikoner.ts';
import { klassnamn } from './klassnamn.ts';

type Faltord = { etikett: string; hjalp?: ReactNode; fel?: ReactNode };

/** Rutan man skriver eller väljer i. Texten är 17 px på telefon: under 16 px zoomar iPhone in när man trycker i fältet. */
export const FALTKLASS =
  'min-h-12.5 w-full min-w-0 rounded-sm border border-faltkant bg-upphojd/90 px-3.5 text-lg text-skrift sm:text-md ' +
  'transition-[border-color,box-shadow] duration-200 hover:border-svag focus:border-accent focus:shadow-skriver ' +
  'disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-fel';

/** Det skärmläsaren läser efter etiketten: hjälpen och felet, när de finns. */
export function beskrivning(id: string, { hjalp, fel }: Pick<Faltord, 'hjalp' | 'fel'>, egen?: string): string | undefined {
  return [egen, hjalp ? `${id}-hjalp` : null, fel ? `${id}-fel` : null].filter(Boolean).join(' ') || undefined;
}

/** Etiketten över ett fält, och hjälpen och felet under. Delas av Falt och Rullista. */
export function Faltram({ id, etikett, hjalp, fel, className, children }: Faltord & { id: string; className?: string; children: ReactNode }) {
  return (
    <div className={klassnamn('flex min-w-0 flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-base font-medium text-skrift">
        {etikett}
      </label>
      {children}
      {hjalp ? (
        <p id={`${id}-hjalp`} className="text-sm text-svag">
          {hjalp}
        </p>
      ) : null}
      {fel ? (
        <p id={`${id}-fel`} role="alert" className="flex items-start gap-1.5 text-sm text-fel">
          <Varningsikon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0">{fel}</span>
        </p>
      ) : null}
    </div>
  );
}

/** Ett fält med etikett, hjälp och fel. className hamnar ytterst, resten på själva fältet. */
export function Falt({
  etikett,
  hjalp,
  fel,
  id,
  className,
  'aria-describedby': beskrivs,
  ...resten
}: ComponentPropsWithRef<'input'> & Faltord) {
  const eget = useId();
  const falt = id ?? eget;
  return (
    <Faltram id={falt} etikett={etikett} hjalp={hjalp} fel={fel} className={className}>
      <input
        {...resten}
        id={falt}
        aria-invalid={fel ? true : resten['aria-invalid']}
        aria-describedby={beskrivning(falt, { hjalp, fel }, beskrivs)}
        className={FALTKLASS}
      />
    </Faltram>
  );
}
