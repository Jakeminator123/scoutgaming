'use client';

// Det som övningsborden delar: rutan med markerna, markerna själva, korten som HTML och summorna i rummet.
import { VALORER } from '@scout/visning-ovningsspel/motor';
import type { Kort } from '@scout/visning-ovningsspel/motor';
import { Ikonknapp, Knapp } from '@scout/visning-utseende';
import type { ReactNode } from 'react';
import { ovning } from '../texter/spelare/ovning.ts';
import type { Sprak } from '../texter/sprak.ts';
import { antal, type Ordhand } from './orden.ts';
import './ovning.css';

/** Rutan under texten: markerna man har, insatsen, det man kan göra, och en rad om hur det går. `angra` tar tillbaka insatsen, så länge
 *  det går. */
export function Spelruta({ sprak, marker, insats, rad, angra, children }: {
  sprak: Sprak;
  marker: number;
  insats: number;
  rad: string;
  angra?: (() => void) | undefined;
  children: ReactNode;
}) {
  const ord = ovning[sprak];
  return (
    <div className="glas flex flex-col gap-4 p-5 staende:p-4">
      <div className="flex items-center gap-1 text-base text-svag">
        <p className="mr-auto">
          {ord.marker} <span className="ml-1.5 font-rubrik text-xl font-medium text-skrift tabular-nums">{antal(marker, sprak)}</span>
        </p>
        {/* Knappen har alltid sin plats, så att talet bredvid inte flyttar sig. */}
        <Ikonknapp
          namn={ord.angra}
          aria-disabled={!angra}
          onClick={angra}
          className="-my-2.5 aria-disabled:pointer-events-none aria-disabled:opacity-0"
          ikon={
            <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
            </svg>
          }
        />
        <p>
          {ord.insats} <span className="ml-1.5 font-rubrik text-xl font-medium text-skrift tabular-nums">{antal(insats, sprak)}</span>
        </p>
      </div>
      {children}
      {/* Två rader hela tiden, så att rutan står still när texten byts. */}
      <output className="block min-h-[2lh] text-base text-pretty text-skrift/85">{rad}</output>
    </div>
  );
}

/** Markerna på rad. Med `vald` är de ett val av marker, annars läggs en för varje tryck. */
export function Markerna({ sprak, kvar, las = false, vald, onTryck }: {
  sprak: Sprak;
  kvar: number;
  las?: boolean;
  vald?: number;
  onTryck: (varde: number) => void;
}) {
  const ord = ovning[sprak];
  return (
    <fieldset aria-label={ord.insats} className="flex min-w-0 flex-wrap gap-2.5 staende:gap-2">
      {VALORER.map((varde) => (
        <button
          key={varde}
          type="button"
          data-varde={varde}
          disabled={las || varde > kvar}
          aria-pressed={vald === undefined ? undefined : vald === varde}
          aria-label={(vald === undefined ? ord.lagg : ord.valj)(antal(varde, sprak))}
          onClick={() => onTryck(varde)}
          className="spelmark"
        >
          {varde}
        </button>
      ))}
    </fieldset>
  );
}

/** Raden längst ned i rutan: valen till vänster och den limefärgade knappen till höger. Knappen är samma hela tiden och byter bara ord. */
export function Dragrad({ las, primar, onPrimar, children }: { las: boolean; primar: string; onPrimar: () => void; children: ReactNode }) {
  return (
    <div className="flex min-h-13 flex-wrap items-center justify-between gap-2.5">
      <div className="flex min-w-0 flex-wrap items-center gap-2.5 staende:gap-2">{children}</div>
      <Knapp slag="primar" storlek="stor" aria-disabled={las} onClick={las ? undefined : onPrimar} className="min-w-32 aria-disabled:opacity-50 staende:min-w-0 staende:grow staende:px-4">
        {primar}
      </Knapp>
    </div>
  );
}

const rott = ({ s }: Kort): boolean => s === '♥' || s === '♦';

/** En hand som HTML, med vad den är värd i raden ovanför. */
export function Minihand({ sprak, hand }: { sprak: Sprak; hand: Ordhand }) {
  return (
    <div className="min-w-0">
      <p className="mb-2 text-sm text-svag">
        {hand.namn} {hand.varde ? <b className="ml-1 font-rubrik text-md font-medium text-skrift">{hand.varde}</b> : null}
      </p>
      <ul className="flex min-h-14 flex-wrap gap-1.5">
        {hand.kort.map((kort, nr) => (
          <li key={nr} data-rott={rott(kort) || undefined} className="minikort animate-landa">
            {kort.r}
            {kort.s}
          </li>
        ))}
        {Array.from({ length: hand.dolda }, (_, nr) => (
          <li key={`dolt-${nr}`} data-dolt className="minikort">
            <span className="sr-only">{ovning[sprak].doltKort}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Ordet på bordet när rundan är slut. Samma sak står i raden i rutan, som skärmläsaren läser. */
export function Utfallet({ vinst, children }: { vinst: boolean; children: ReactNode }) {
  return (
    <p data-vinst={vinst || undefined} className="utfallet">
      {children}
    </p>
  );
}
