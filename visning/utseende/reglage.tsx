import { type ComponentPropsWithRef, type CSSProperties, useId } from 'react';
import { klassnamn } from './klassnamn.ts';
import { reglagelage, type Skala } from './reglagelage.ts';

/**
 * Ett tal som man drar i. Webbläsarens eget reglage, så piltangenterna, Home, End och drag på telefon fungerar utan skript.
 * text är värdet i ord, och det som skärmläsaren läser. className hamnar ytterst, resten på själva fältet. Kräver en fil med 'use client'.
 */
export function Reglage({
  etikett,
  text,
  varde,
  min,
  max,
  steg,
  onByt,
  id,
  className,
  style,
  ...resten
}: Skala & { etikett: string; text: string; varde: number; onByt: (varde: number) => void } & Omit<
    ComponentPropsWithRef<'input'>,
    'type' | 'value' | 'defaultValue' | 'min' | 'max' | 'step' | 'onChange' | 'aria-valuetext'
  >) {
  const eget = useId();
  const falt = id ?? eget;
  const skala = { min, max, steg };
  const lage = reglagelage(varde, skala);
  return (
    <div className={klassnamn('min-w-0 has-disabled:opacity-60', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-base">
        <label htmlFor={falt} className="min-w-0 font-medium wrap-break-word">
          {etikett}
        </label>
        {/* Skärmläsaren får samma ord ur aria-valuetext. */}
        <span aria-hidden className="min-w-0 text-svag tabular-nums wrap-break-word">
          {text}
        </span>
      </div>
      <input
        {...resten}
        id={falt}
        type="range"
        min={min}
        max={max}
        step={steg}
        value={lage.varde}
        aria-valuetext={text}
        onChange={(handelse) => onByt(reglagelage(Number(handelse.target.value), skala).varde)}
        className="reglage mt-1"
        style={{ ...style, '--andel': lage.andel } as CSSProperties}
      />
    </div>
  );
}
