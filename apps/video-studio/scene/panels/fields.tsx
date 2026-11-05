'use client';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

/** Tal med decimalkomma, som i designen. */
export const decimal = (n: number, digits = 3) => n.toFixed(digits).replace('.', ',');

/** Talfält med decimalkomma. Halvskrivna tal ("0,", "-") skickas inte; pil upp/ned stegar. */
export function NumberField({ label, value, onChange, step = .001, min, max, digits = 4, compact = false }: { label: string; value: number; onChange: (value: number) => void; step?: number; min?: number; max?: number; digits?: number; compact?: boolean }) {
  const id = useId();
  const format = (n: number) => String(Math.round(n * 10 ** digits) / 10 ** digits).replace('.', ',');
  const [text, setText] = useState(format(value));
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setText(format(value)); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
  const commit = (n: number) => { const v = clamp(Math.round(n * 10 ** digits) / 10 ** digits); onChange(v); setText(format(v)); };
  const key = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    commit(value + (event.key === 'ArrowUp' ? 1 : -1) * step * (event.shiftKey ? 10 : 1));
  };
  return <label className="vs-field" htmlFor={id}>
    <span className={compact ? 'vs-sr' : undefined}>{label}</span>
    <input id={id} type="text" inputMode="decimal" autoComplete="off" spellCheck={false} value={text} onKeyDown={key}
      onFocus={() => { focused.current = true; }} onBlur={() => { focused.current = false; setText(format(value)); }}
      onChange={event => {
        setText(event.target.value);
        const n = Number(event.target.value.trim().replace(',', '.'));
        if (event.target.value.trim() !== '' && Number.isFinite(n)) onChange(clamp(n));
      }} />
  </label>;
}

export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return <div className="vs-segmented" role="group" aria-label={label}>
    {options.map(option => <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}>{option.label}</button>)}
  </div>;
}
