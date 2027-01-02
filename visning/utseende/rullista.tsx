'use client';

import * as Radix from '@radix-ui/react-select';
import { type ReactNode, useId } from 'react';
import { beskrivning, FALTKLASS, Faltram } from './falt.tsx';
import { Bock, PilNer } from './ikoner.ts';
import { klassnamn } from './klassnamn.ts';

/** varde får inte vara tomt. */
export type Rullval<T extends string> = { varde: T; namn: string; rad?: string; avstangd?: boolean };

/** Ett val av fem eller fler, eller ett filter. En scen, dealer, bakgrund eller ett bord väljs på bild i stället, med Bildval. */
export function Rullista<T extends string>({
  etikett,
  val,
  valt,
  onByt,
  tomt,
  hjalp,
  fel,
  className,
}: {
  etikett: string;
  val: readonly Rullval<T>[];
  valt: T | null;
  onByt: (varde: T) => void;
  /** Det som står i fältet när inget är valt. */
  tomt?: string;
  hjalp?: ReactNode;
  fel?: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <Faltram id={id} etikett={etikett} hjalp={hjalp} fel={fel} className={className}>
      <Radix.Root
        value={valt ?? ''}
        onValueChange={(varde) => {
          const nytt = val.find((ett) => ett.varde === varde);
          if (nytt) onByt(nytt.varde);
        }}
      >
        <Radix.Trigger
          id={id}
          aria-invalid={fel ? true : undefined}
          aria-describedby={beskrivning(id, { hjalp, fel })}
          className={klassnamn(
            FALTKLASS,
            'group flex cursor-pointer items-center justify-between gap-2 py-2 text-left data-placeholder:text-svag data-[state=open]:border-accent',
          )}
        >
          <span className="min-w-0 wrap-break-word">
            <Radix.Value placeholder={tomt} />
          </span>
          <Radix.Icon asChild>
            <PilNer aria-hidden className="size-5 shrink-0 text-svag transition-transform duration-150 group-data-[state=open]:rotate-180" />
          </Radix.Icon>
        </Radix.Trigger>
        <Radix.Portal>
          <Radix.Content
            position="popper"
            sideOffset={6}
            collisionPadding={12}
            className={
              'z-60 max-h-[min(var(--radix-select-content-available-height),24rem)] w-(--radix-select-trigger-width) min-w-48 ' +
              'origin-(--radix-select-content-transform-origin) animate-poppa-in overflow-hidden rounded-lg border border-skrift/15 text-skrift ' +
              'shadow-djup glas'
            }
          >
            <Radix.Viewport className="p-1">
              {val.map(({ varde, namn, rad, avstangd }) => (
                <Radix.Item
                  key={varde}
                  value={varde}
                  disabled={avstangd}
                  // Listan klipper det som sticker ut, så ramen vid fokus ligger innanför raden.
                  className={
                    'relative flex min-h-11 cursor-pointer select-none flex-col justify-center rounded-md py-2 pr-3 pl-9 text-md outline-offset-[-2px]! ' +
                    'data-disabled:cursor-not-allowed data-disabled:opacity-60 data-highlighted:bg-upphojd'
                  }
                >
                  <Radix.ItemIndicator className="absolute inset-y-0 left-2.5 flex items-center text-accent">
                    <Bock aria-hidden className="size-4" />
                  </Radix.ItemIndicator>
                  <span className="min-w-0 wrap-break-word">
                    <Radix.ItemText>{namn}</Radix.ItemText>
                  </span>
                  {rad ? <span className="min-w-0 text-sm wrap-break-word text-svag">{rad}</span> : null}
                </Radix.Item>
              ))}
            </Radix.Viewport>
          </Radix.Content>
        </Radix.Portal>
      </Radix.Root>
    </Faltram>
  );
}
