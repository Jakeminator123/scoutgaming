import { Knapp } from '@scout/visning-utseende';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { type FocusEvent, type KeyboardEvent, type MouseEvent, type ReactElement, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { byttaPlats, dialogEfter, type Dialoglage, fokusEfter, knappnyckel, type Knappyta, nyDialog, oppnaKnappar, tarEmot } from './fokus.ts';
import { Forsakring, LUGN, RAD, RAD_UNDER } from './Forsakring.tsx';
import { dragForTangent } from './genvagar.ts';
import { Flerval, type Konsoldel, Markrad, Mer } from './Mer.tsx';
import type { Drag, Tryck } from './tryck.ts';

type Val = Drag | 'angra' | 'upprepa' | 'redo' | 'nasta';
/**
 * Knapparnas platser i raden, i sjättedelar, som i matt.ts. Ångra, Upprepa och Redo har var sin, och inget annat kommer dit när
 * en av dem går: den som trycker en gång till på samma ställe träffar aldrig en annan knapp i insatsfönstret. Med dubbel
 * textstorlek ryms bara två i bredd, och då får Upprepa en egen rad.
 */
const PLATS: Readonly<Record<Val, string>> = {
  hit: 'col-start-1 col-span-3', stand: 'col-start-4 col-span-3', double: 'col-start-1 col-span-3', split: 'col-start-4 col-span-3', nasta: 'col-start-1 col-span-6',
  angra: 'col-start-1 col-span-2 @max-[15rem]:col-span-3', upprepa: 'col-start-3 col-span-2 @max-[15rem]:col-start-1 @max-[15rem]:row-start-2 @max-[15rem]:col-span-6',
  redo: 'col-start-5 col-span-2 @max-[15rem]:col-start-4 @max-[15rem]:col-span-3',
};

const nyckeln = (knapp: Element): string => knapp.getAttribute('data-knapp') ?? '';
function ytan(knapp: Element): Knappyta {
  const { left, top, width, height } = knapp.getBoundingClientRect();
  return { nyckel: nyckeln(knapp), x: left + scrollX, y: top + scrollY, b: width, h: height };
}

/** Knapparna under bordet, bara medan bordet är anslutet. Alla väntar medan ett tryck är på väg eller osäkert. */
export function Konsol({ rutfokus, vidDialogbyte, ...del }: Konsoldel & {
  /** Sant när en ruta har fokus, eller hade det när den slutade vara en knapp. */
  rutfokus: RefObject<boolean>;
  /** En dialog öppnades, byttes eller stängdes. Spelbord.tsx håller tillbaka pektrycken efter det. */
  vidDialogbyte(): void;
}): ReactElement {
  const { bild, kommando, ansluten, ord } = del, { konsol, sprak, lamnar } = bild;
  const grupp = useRef<HTMLFieldSetElement>(null);
  const ytor = useRef<readonly Knappyta[]>([]);
  /** När en knapp senast hamnade där en annan stod. */
  const bytt = useRef(new Map<string, number>());
  /** Knappen som har fokus, eller hade det när den försvann. Tom när det kom från en ruta. null när fokus ligger utanför konsolen. */
  const fokus = useRef<string | null>(null);
  const [sparad, setDialog] = useState<Dialoglage | null>(null);
  const dialog = dialogEfter(sparad, del);
  if (dialog !== sparad) setDialog(dialog);
  const oppen = dialog?.val ?? null, forraDialog = useRef(oppen);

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

  useLayoutEffect(() => {
    if (forraDialog.current !== oppen) vidDialogbyte();
  }, [oppen, vidDialogbyte]);
  // En stängd dialog ger fokus till knappen som öppnade den, eller till konsolen när knappen är borta.
  useEffect(() => {
    const forra = forraDialog.current;
    forraDialog.current = oppen;
    if (forra === null || oppen !== null) return;
    // Dialogen släpper fokus först när den är borta ur sidan.
    const vantan = setTimeout(() => {
      const gruppen = grupp.current, aktiv = document.activeElement, nyckel = forra === 'fler' ? 'fler' : 'mer';
      if (!gruppen || (aktiv !== null && aktiv !== document.body)) return;
      fokus.current = nyckel;
      (gruppen.querySelector<HTMLElement>(`[data-knapp="${nyckel}"]`) ?? gruppen).focus({ preventScroll: true });
    });
    return () => clearTimeout(vantan);
  }, [oppen]);

  const vantar = kommando.lage !== 'ledig';
  const iVag = kommando.lage === 'skickar' ? knappnyckel(kommando.tryck) : null;
  // Högst en fylld knapp per vy: är läget osäkert eller nekat är det vägen vidare ovanför bordet.
  const fylld = kommando.lage === 'osakert' || (kommando.lage === 'ledig' && kommando.nej?.vag) ? 'sekundar' : 'primar';

  function vidTryck(tryck: Tryck): void {
    if (vantar) return;
    del.vidTryck(tryck);
    // Öppen dialog: bordet bakom går inte att trycka på, så trycket kom ur den.
    if (dialog) setDialog({ ...dialog, svar: 'vantar' });
  }
  /** Knappen i konsolen som händelsen gäller. Det som händer i en dialog kommer också hit, och är ingen av dem. */
  const knappen = (mal: EventTarget): Element | null => {
    const knapp = (mal as Element).closest('[data-knapp]');
    return grupp.current?.contains(knapp) ? knapp : null;
  };
  function klick(handelse: MouseEvent): void {
    // Ett tryck med tangentbordet har inget antal klick.
    const knapp = knappen(handelse.target), nar = knapp ? bytt.current.get(nyckeln(knapp)) : undefined;
    if (nar !== undefined && !tarEmot({ pekare: handelse.detail > 0, bytt: nar, nu: performance.now() })) handelse.stopPropagation();
  }
  function hallsNere(handelse: KeyboardEvent): void {
    // En tangent som hålls nere är ett tryck, inte ett till på knappen som fick fokus efter det första. Gäller också i dialogerna.
    if (handelse.repeat && (handelse.key === 'Enter' || handelse.key === ' ')) handelse.preventDefault();
  }
  /** Bara från en knapp i konsolen, så en bokstav som skrivs någon annanstans blir aldrig ett drag. */
  function tangent(handelse: KeyboardEvent): void {
    const drag = vantar || !knappen(handelse.target) ? null : dragForTangent(handelse.nativeEvent, { iPanelen: true, tillatna: konsol.drag });
    if (!drag) return;
    handelse.preventDefault();
    vidTryck({ slag: 'drag', drag });
  }
  const lyssnar = {
    onClickCapture: klick, onKeyDownCapture: hallsNere, onKeyDown: tangent,
    onFocus: ({ target }: FocusEvent): void => { const knapp = knappen(target); if (knapp) fokus.current = nyckeln(knapp); },
    // Byter webbläsaren fönster är knappen kvar som den aktiva, och då är fokus inte borta.
    onBlur: ({ target }: FocusEvent): void => { if (knappen(target) && document.activeElement !== target) fokus.current = null; },
  };

  const knapp = (val: Val, slag: 'primar' | 'sekundar' = 'sekundar'): ReactElement => (
    <Knapp
      key={val} slag={slag} storlek="stor" rund={false} sprak={sprak} data-knapp={val} laddar={iVag === val} aria-disabled={vantar || undefined}
      onClick={() => vidTryck(val === 'hit' || val === 'stand' || val === 'double' || val === 'split' ? { slag: 'drag', drag: val } : { slag: val })}
      className={klassnamn('min-w-0 gap-1 px-1 wrap-anywhere max-[376px]:text-md', slag === 'sekundar' && LUGN, PLATS[val], kommando.lage === 'osakert' && 'opacity-60')}
    >
      {ord.konsol[val]}
    </Knapp>
  );
  const dragen = (val: Drag): boolean => konsol.drag.includes(val);
  /**
   * En knapp som inte går att trycka på just nu syns svagt på sin plats, så att raden ser likadan ut hela tiden. Den är ingen
   * knapp, och skärmläsaren hör bara dem som går att använda.
   */
  const svag = (val: Val): ReactElement => (
    <span key={`${val} svag`} aria-hidden className={klassnamn('grid min-h-13 min-w-0 place-items-center rounded-md border border-skrift/8 px-1 text-center font-semibold wrap-anywhere text-skrift/30 select-none max-[376px]:text-md', PLATS[val])}>
      {ord.konsol[val]}
    </span>
  );
  const sitter = bild.rutor.some(({ agare }) => agare === 'jag') && !lamnar;
  const spelas = sitter && !konsol.forsakra && (bild.fas === 'given' || bild.fas === 'min_tur' || bild.fas === 'annans_tur'), satsas = sitter && bild.fas === 'insats' && konsol.marker.length > 0;
  const delen = { ...del, vidTryck }, dialogen = { ...delen, dialog, vidDialog: (val: Dialoglage['val'] | null) => setDialog(val && nyDialog(val, bild.fas)) };

  return (
    // Lika hög i alla lägen, så att sidan inte hoppar när markerna byts mot dragen. På dator en enda rad, så att bordet får höjden.
    // Varje knapp har en fast plats: markerna, knapparna och Fler val och Mer är var sin kolumn på dator, och på telefon ligger
    // Fler val och Mer alltid längst ner. Dubbla och Dela ligger under Ta kort och Stanna, eller i markernas kolumn.
    <fieldset ref={grupp} data-konsol tabIndex={-1} {...lyssnar} className="mx-auto w-full max-w-md min-w-0 rounded-md min-[861px]:max-w-none">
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
              <Markrad {...delen} marker={konsol.marker} namn={ord.konsol.marker} tryck={(mark) => ({ slag: 'mark', mark })} className="min-[861px]:col-start-1 min-[861px]:row-start-1 min-[861px]:justify-self-end" />
            ) : null}
            <Forsakring {...delen} />
            <div className={RAD}>
              {dragen('hit') ? knapp('hit', fylld) : spelas ? svag('hit') : null}
              {dragen('stand') ? knapp('stand') : spelas ? svag('stand') : null}
              {konsol.angra ? knapp('angra') : satsas ? svag('angra') : null}
              {konsol.upprepa ? knapp('upprepa') : satsas ? svag('upprepa') : null}
              {konsol.redo ? knapp('redo', fylld) : satsas ? svag('redo') : null}
              {konsol.nasta ? knapp('nasta', fylld) : null}
              {lamnar ? <p className="col-span-full self-center text-center text-sm text-svag">{ord.konsol.lamnar}</p> : null}
            </div>
            <div className={RAD_UNDER}>
              {dragen('double') ? knapp('double') : spelas ? svag('double') : null}
              {dragen('split') ? knapp('split') : spelas ? svag('split') : null}
            </div>
            <div className="mt-auto flex w-full flex-wrap gap-2 empty:hidden min-[861px]:gap-1 min-[861px]:col-start-3 min-[861px]:row-start-1 min-[861px]:mt-0 min-[861px]:justify-end">
              <Flerval {...dialogen} />
              <Mer {...dialogen} />
            </div>
          </>
        ) : null}
      </div>
    </fieldset>
  );
}
