import { Bock, Kryss } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { kartan as ord, rutnamn } from '../../../texter/kartan.ts';
import type { Lage, Ruta as Kartruta } from './karta.ts';

/** Det som finns är fyllt med en bock. Ett hål är tomt med streckad kant, och ett bortvalt klipp har dessutom ett kryss. */
function utseende(lage: Lage, vald: boolean) {
  const fylld = lage === 'finns';
  if (vald) return klassnamn('border-accent ring-2 ring-accent ring-offset-2 ring-offset-bakgrund', fylld ? 'bg-accent text-pa-accent' : 'border-dashed bg-bakgrund text-accent');
  return fylld ? 'border-skrift bg-skrift/75 text-bakgrund' : 'border-dashed border-faltkant text-svag';
}

function Lagesikon({ lage }: { lage: Lage }) {
  if (lage === 'finns') return <Bock aria-hidden strokeWidth={3} className="size-4 shrink-0" />;
  return lage === 'bortvald' ? <Kryss aria-hidden className="size-4 shrink-0" /> : null;
}

type Val = {
  ruta: Kartruta;
  lage: Lage;
  vald: boolean;
  /** I rutnätet står namnet i rubrikerna. Annars står det i rutan. */
  medNamn?: boolean;
  tabIndex?: number;
  onVal: (id: string) => void;
  onFocus?: () => void;
};

export function Ruta({ ruta, lage, vald, medNamn = false, tabIndex, onVal, onFocus }: Val) {
  const namn = rutnamn(ruta);
  return (
    <button
      type="button"
      data-ruta={ruta.id}
      data-lage={lage}
      aria-label={ord.upplast(namn, lage)}
      aria-pressed={vald}
      tabIndex={tabIndex}
      onClick={() => onVal(ruta.id)}
      onFocus={onFocus}
      className={klassnamn(
        'flex min-h-11 w-full min-w-11 items-center gap-2 rounded-md border text-base font-medium transition-colors duration-150 hover:border-accent',
        medNamn ? 'justify-between px-3 py-2 text-left' : 'justify-center',
        utseende(lage, vald),
      )}
    >
      {medNamn ? <span className="min-w-0 wrap-break-word">{namn}</span> : null}
      <Lagesikon lage={lage} />
    </button>
  );
}

/** Vad fyllt, tomt och kryss betyder. */
export function Forklaring() {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-svag">
      {(['finns', 'saknas', 'bortvald'] as const).map((lage) => (
        <li key={lage} className="flex items-center gap-2">
          <span className={klassnamn('grid size-5 shrink-0 place-items-center rounded-sm border [&_svg]:size-3', utseende(lage, false))}>
            <Lagesikon lage={lage} />
          </span>
          <span className="first-letter:uppercase">{ord.lagen[lage]}</span>
        </li>
      ))}
    </ul>
  );
}
