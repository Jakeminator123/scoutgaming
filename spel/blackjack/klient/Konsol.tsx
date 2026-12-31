import { Knapp } from '@scout/visning-utseende';
import { antal, belopp } from '@scout/visning-utseende/belopp';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { type FocusEvent, type KeyboardEvent, type MouseEvent, type ReactElement, type RefObject, useLayoutEffect, useRef } from 'react';
import type { Bordsbild } from './bordsvy.ts';
import { byttaPlats, fokusEfter, knappnyckel, type Knappyta, oppnaKnappar, tarEmot } from './fokus.ts';
import { dragForTangent } from './genvagar.ts';
import type { Kommandolage } from './spela.ts';
import type { Bordstexter } from './texter.ts';
import type { Konsolbild, Tryck } from './tryck.ts';

type Val = 'angra' | 'upprepa' | 'redo' | 'hit' | 'stand' | 'nasta' | 'lamna';
/**
 * Knapparnas platser i raden, i sjättedelar. Ångra, Upprepa och Redo har var sin, och inget annat kommer dit när en av dem går:
 * den som trycker en gång till på samma ställe träffar aldrig en annan knapp i insatsfönstret.
 */
const PLATS: Readonly<Record<Exclude<Val, 'lamna'>, string>> = {
  hit: 'col-span-3', stand: 'col-span-3', nasta: 'col-span-6', angra: 'col-start-1 col-span-2', upprepa: 'col-start-3 col-span-2', redo: 'col-start-5 col-span-2',
};

const nyckeln = (knapp: Element): string => knapp.getAttribute('data-knapp') ?? '';
function ytan(knapp: Element): Knappyta {
  const { left, top, width, height } = knapp.getBoundingClientRect();
  return { nyckel: nyckeln(knapp), x: left + scrollX, y: top + scrollY, b: width, h: height };
}

/** Knapparna under bordet, bara medan bordet är anslutet. Alla väntar medan ett tryck är på väg eller osäkert. */
export function Konsol({ konsol, kommando, ansluten, bild: { valuta, sprak, lamnar }, ord, rutfokus, vidTryck }: {
  konsol: Konsolbild; kommando: Kommandolage; ansluten: boolean; bild: Bordsbild; ord: Bordstexter; vidTryck(t: Tryck): void;
  /** Sant när en ruta har fokus, eller hade det när den slutade vara en knapp. */
  rutfokus: RefObject<boolean>;
}): ReactElement {
  const grupp = useRef<HTMLFieldSetElement>(null);
  const ytor = useRef<readonly Knappyta[]>([]);
  /** När en knapp senast hamnade där en annan stod. */
  const bytt = useRef(new Map<string, number>());
  /** Knappen som har fokus, eller hade det när den försvann. Tom när det kom från en ruta. null när fokus ligger utanför konsolen. */
  const fokus = useRef<string | null>(null);

  // Efter varje ritning, innan något syns: ingen annan händelse berättar att en knapp flyttades eller försvann.
  useLayoutEffect(() => {
    const gruppen = grupp.current;
    if (!gruppen) return;
    const knappar = [...gruppen.querySelectorAll<HTMLElement>('[data-knapp]')], fore = ytor.current, nya = knappar.map(ytan);
    for (const nyckel of byttaPlats(fore, nya)) bytt.current.set(nyckel, performance.now());
    ytor.current = nya;
    const hade = fokus.current, aktiv = document.activeElement;
    if (knappar.some((knapp) => knapp === aktiv)) return;
    const fanns = (dar: readonly Knappyta[]): boolean => dar.some(({ nyckel }) => nyckel === hade);
    // Knappen med fokus försvann nu, eller så väntar fokus redan på gruppen. Dit kommer det också från knappen ovanför bordet,
    // och från en ruta: den slutar vara en knapp när platsen är tagen mitt i en runda, när insatserna stänger och utan kontakt.
    const tappat = (rutfokus.current || (fanns(fore) && !fanns(nya))) && (aktiv === null || aktiv === document.body);
    if (!tappat && !(aktiv === gruppen && (hade !== null || gruppen.matches(':focus-visible')))) {
      fokus.current = null;
      return;
    }
    fokus.current = hade ?? '';
    const nasta = fokusEfter(fokus.current, ansluten ? oppnaKnappar(konsol) : []);
    (knappar.find((knapp) => nyckeln(knapp) === nasta) ?? gruppen).focus({ preventScroll: true });
  });

  const vantar = kommando.lage !== 'ledig';
  const iVag = kommando.lage === 'skickar' ? knappnyckel(kommando.tryck) : null;
  // Högst en fylld knapp per vy: är läget osäkert eller nekat är det vägen vidare ovanför bordet.
  const fylld = kommando.lage === 'osakert' || (kommando.lage === 'ledig' && kommando.nej?.vag) ? 'sekundar' : 'primar';

  const tryckt = (tryck: Tryck, valbar = true) => (handelse: MouseEvent): void => {
    // Ett tryck med tangentbordet har inget antal klick.
    const tar = tarEmot({ pekare: handelse.detail > 0, bytt: bytt.current.get(knappnyckel(tryck)) ?? -Infinity, nu: performance.now() });
    if (valbar && !vantar && tar) vidTryck(tryck);
  };
  function tangent(handelse: KeyboardEvent): void {
    // En tangent som hålls nere är ett tryck, inte ett till på knappen som fick fokus efter det första.
    if (handelse.repeat && (handelse.key === 'Enter' || handelse.key === ' ')) return handelse.preventDefault();
    const drag = vantar ? null : dragForTangent(handelse.nativeEvent, { iPanelen: true, tillatna: konsol.drag });
    if (!drag) return;
    handelse.preventDefault();
    vidTryck({ slag: 'drag', drag });
  }
  /** Sitter på varje knapp, så en bokstav som skrivs någon annanstans blir aldrig ett drag. */
  const lyssnar = {
    onKeyDown: tangent,
    onFocus: ({ currentTarget }: FocusEvent): void => { fokus.current = nyckeln(currentTarget); },
    // Byter webbläsaren fönster är knappen kvar som den aktiva, och då är fokus inte borta.
    onBlur: ({ currentTarget }: FocusEvent): void => { if (document.activeElement !== currentTarget) fokus.current = null; },
  };

  const knapp = (val: Val, slag: 'primar' | 'sekundar' | 'tyst'): ReactElement => {
    const tryck: Tryck = val === 'hit' || val === 'stand' ? { slag: 'drag', drag: val } : { slag: val };
    return (
      <Knapp
        key={val} slag={slag} storlek={val === 'lamna' ? 'mellan' : 'stor'} sprak={sprak} data-knapp={val} laddar={iVag === val} aria-disabled={vantar || undefined}
        {...lyssnar} onClick={tryckt(tryck)}
        className={klassnamn(
          val === 'lamna' ? 'mt-auto min-[861px]:col-start-3 min-[861px]:mt-0 min-[861px]:justify-self-start' : `min-w-0 gap-1 px-1 max-[376px]:text-md ${PLATS[val]}`,
          kommando.lage === 'osakert' && 'opacity-60',
        )}
      >
        {ord.konsol[val]}
      </Knapp>
    );
  };

  return (
    // Lika hög i alla lägen, så att sidan inte hoppar när markerna byts mot dragen. På dator en enda rad, så att bordet får höjden.
    // Markerna, knapparna och Lämna har var sin fasta plats: på dator en kolumn, och på telefon ligger Lämna alltid längst ner.
    <fieldset ref={grupp} data-konsol tabIndex={-1} className="mx-auto w-full max-w-md min-w-0 rounded-md min-[861px]:max-w-none">
      {/* Höjden sitter på raden och inte på gruppen: webbläsaren ger inte gruppens lägsta höjd vidare till det som ligger i den. */}
      <div
        className={klassnamn(
          'flex min-h-[172px] flex-col items-center gap-3',
          'min-[861px]:grid min-[861px]:min-h-[52px] min-[861px]:grid-cols-[minmax(328px,1fr)_328px_minmax(0,1fr)]',
        )}
      >
        {ansluten ? (
          <>
            {konsol.marker.length > 0 ? (
              <fieldset aria-label={ord.konsol.marker} className="flex min-w-0 flex-wrap justify-center gap-[8px] min-[861px]:justify-self-end max-[376px]:gap-[4px]">
                {konsol.marker.map(({ mark, valbar }) => {
                  const nyckel = knappnyckel({ slag: 'mark', mark }), hela = mark % 100 === 0;
                  const text = hela ? antal(mark / 100, sprak) : belopp(mark, valuta, sprak);
                  return (
                    <button
                      key={nyckel} type="button" data-knapp={nyckel} data-mark={mark} aria-label={`${ord.konsol.lagg} ${belopp(mark, valuta, sprak)}`}
                      aria-disabled={vantar || !valbar || undefined} aria-busy={iVag === nyckel || undefined} {...lyssnar} onClick={tryckt({ slag: 'mark', mark }, valbar)}
                      className={klassnamn(
                        'grid size-[48px] place-items-center rounded-full border-3 border-dashed border-accent bg-upphojd font-tal text-sm font-semibold text-skrift max-[376px]:size-[44px]',
                        text.length > 4 && 'text-2xs tracking-tighter', valbar ? 'cursor-pointer hover:bg-dampad' : 'cursor-not-allowed border-faltkant text-svag opacity-60',
                        (iVag === nyckel || kommando.lage === 'osakert') && 'opacity-60',
                      )}
                    >
                      {text}
                    </button>
                  );
                })}
              </fieldset>
            ) : null}
            <div className="grid w-full grid-cols-6 gap-2 empty:hidden min-[861px]:col-start-2">
              {konsol.drag.map((drag) => knapp(drag, drag === 'hit' ? fylld : 'sekundar'))}
              {konsol.angra ? knapp('angra', 'sekundar') : null}
              {konsol.upprepa ? knapp('upprepa', 'sekundar') : null}
              {konsol.redo ? knapp('redo', fylld) : null}
              {konsol.nasta ? knapp('nasta', fylld) : null}
            </div>
            {konsol.lamna ? knapp('lamna', 'tyst') : null}
            {lamnar ? <p className="text-center text-sm text-svag min-[861px]:col-span-full">{ord.konsol.lamnar}</p> : null}
          </>
        ) : null}
      </div>
    </fieldset>
  );
}
