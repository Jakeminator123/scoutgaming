'use client';

import * as Radix from '@radix-ui/react-dialog';
import { type ReactNode, type RefObject, useRef } from 'react';
import type { Sprak } from './belopp.ts';
import { stangning } from './dialoglage.ts';
import { Kryss, Varningsikon } from './ikoner.ts';
import { klassnamn } from './klassnamn.ts';
import { Ikonknapp, Knapp } from './knapp.tsx';
import { ord } from './ord.ts';

/**
 * Rutan bakom Dialog och Bekrafta: nederst på telefon, mitt på sidan på dator. Sidan bakom blir mörk och suddig.
 * Hela rutan rullar och knapparna ligger fast i nederkanten. Då rullar piltangenterna en lång text också när fokus står på en knapp.
 */
function Ruta({
  oppen,
  onStang,
  arbetar = false,
  rubrik,
  roll,
  borjar,
  fot,
  kryss,
  children,
}: {
  oppen: boolean;
  onStang: () => void;
  arbetar?: boolean;
  rubrik: string;
  roll?: 'alertdialog';
  /** Det som får fokus först. Annars det första i rutan som går att använda. */
  borjar?: RefObject<HTMLElement | null>;
  fot?: ReactNode;
  kryss?: ReactNode;
  children?: ReactNode;
}) {
  const innan = useRef<Element | null>(null);
  const { onOpenChange, ...stoppar } = stangning(arbetar, onStang);
  return (
    <Radix.Root open={oppen} onOpenChange={onOpenChange}>
      <Radix.Portal>
        <Radix.Overlay className="fixed inset-0 z-40 animate-tona-in bg-bakgrund/70 backdrop-blur-xs" />
        <Radix.Content
          {...stoppar}
          role={roll ?? 'dialog'}
          aria-busy={arbetar || undefined}
          onOpenAutoFocus={(handelse) => {
            innan.current = document.activeElement;
            if (!borjar?.current) return;
            handelse.preventDefault();
            // Utan preventScroll öppnas en lång fråga nedrullad, och rubriken syns inte.
            borjar.current.focus({ preventScroll: true });
          }}
          // Radix ger bara fokus till sin egen utlösare, som vi inte har. Har sidan redan flyttat fokus får det stå kvar.
          onCloseAutoFocus={(handelse) => {
            handelse.preventDefault();
            const nu = document.activeElement;
            if (nu && nu !== document.body) return;
            if (innan.current instanceof HTMLElement && innan.current.isConnected) innan.current.focus();
          }}
          className={
            'fixed inset-x-0 bottom-0 z-50 flex max-h-[calc(100dvh-2rem)] animate-upp-in flex-col overflow-y-auto overscroll-contain scroll-pb-24 ' +
            'rounded-t-xl border border-faltkant bg-yta text-skrift shadow-djup ' +
            'sm:inset-4 sm:m-auto sm:h-fit sm:max-w-md sm:animate-poppa-in sm:rounded-xl'
          }
        >
          <div className="flex flex-col gap-3 px-5 pt-5 pb-4">
            <Radix.Title className={klassnamn('text-xl wrap-break-word', kryss && 'pr-10')}>{rubrik}</Radix.Title>
            {children}
          </div>
          {/* Toningen ovanför knapparna visar att texten fortsätter. */}
          <div
            className={
              'sticky bottom-0 mt-auto flex flex-col gap-3 bg-yta px-5 pt-1 pb-[max(1.25rem,env(safe-area-inset-bottom))] ' +
              'before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-4 before:bg-linear-to-t before:from-yta'
            }
          >
            {fot}
          </div>
          {/* Sist, så att rutan börjar på sitt första fält och inte på krysset. */}
          {kryss}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

function Knapprad({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap justify-end gap-2 *:grow *:basis-32 sm:*:grow-0 sm:*:basis-auto">{children}</div>;
}

/** En ruta över sidan med rubrik, en rad, innehåll och knappar. För en fråga med ja eller nej finns Bekrafta. */
export function Dialog({
  oppen,
  onStang,
  rubrik,
  rad,
  children,
  knappar,
  arbetar,
  sprak = 'sv',
}: {
  oppen: boolean;
  onStang: () => void;
  rubrik: string;
  rad?: ReactNode;
  children?: ReactNode;
  knappar?: ReactNode;
  arbetar?: boolean;
  sprak?: Sprak;
}) {
  return (
    <Ruta
      oppen={oppen}
      onStang={onStang}
      arbetar={arbetar}
      rubrik={rubrik}
      fot={knappar ? <Knapprad>{knappar}</Knapprad> : null}
      kryss={
        <Radix.Close asChild>
          <Ikonknapp
            namn={ord[sprak].stang}
            ikon={<Kryss aria-hidden />}
            aria-disabled={arbetar || undefined}
            className="absolute top-2 right-2 aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
          />
        </Radix.Close>
      }
    >
      {rad ? <Radix.Description className="text-md text-pretty text-svag">{rad}</Radix.Description> : null}
      {children}
    </Ruta>
  );
}

/** En fråga innan något händer. Följderna står en per rad. Börjar på Avbryt, och går inte att stänga medan arbetar är sant. */
export function Bekrafta({
  oppen,
  rubrik,
  foljder = [],
  children,
  knapp,
  sprak = 'sv',
  avbryt = ord[sprak].avbryt,
  slag = 'primar',
  arbetar = false,
  stoppad = false,
  fel,
  onJa,
  onAvbryt,
}: {
  oppen: boolean;
  rubrik: string;
  foljder?: readonly string[];
  children?: ReactNode;
  knapp: string;
  /** Annars Avbryt. */
  avbryt?: string;
  /** fara är bara för det som inte går att ångra. */
  slag?: 'primar' | 'fara';
  arbetar?: boolean;
  /** Knappen är avstängd, till exempel vid ett hinder. */
  stoppad?: boolean;
  fel?: string;
  onJa: () => void;
  onAvbryt: () => void;
  sprak?: Sprak;
}) {
  const nej = useRef<HTMLButtonElement>(null);
  return (
    <Ruta
      oppen={oppen}
      onStang={onAvbryt}
      arbetar={arbetar}
      rubrik={rubrik}
      roll="alertdialog"
      borjar={nej}
      fot={
        <>
          {fel ? (
            <p role="alert" className="flex items-start gap-1.5 text-base text-fel">
              <Varningsikon aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span className="min-w-0 wrap-break-word">{fel}</span>
            </p>
          ) : null}
          <Knapprad>
            <Radix.Close asChild>
              {/* Inte disabled: då tappar knappen fokus, som kan stå här när arbetet börjar. */}
              <Knapp ref={nej} aria-disabled={arbetar || undefined} className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60">
                {avbryt}
              </Knapp>
            </Radix.Close>
            <Knapp slag={slag} laddar={arbetar} disabled={stoppad} sprak={sprak} onClick={onJa}>
              {knapp}
            </Knapp>
          </Knapprad>
        </>
      }
    >
      {foljder.length ? (
        <Radix.Description asChild>
          <ul className="flex flex-col gap-2 text-md text-pretty text-svag">
            {foljder.map((foljd) => (
              <li key={foljd}>{foljd}</li>
            ))}
          </ul>
        </Radix.Description>
      ) : null}
      {children}
    </Ruta>
  );
}
