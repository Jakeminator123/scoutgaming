import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import type { Bord } from '@scout/innehall-bord/format';
import { Bock } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { type KeyboardEvent, type ReactElement, type ReactNode, type SyntheticEvent, useId } from 'react';
import type { Bordstexter } from './texter.ts';
import type { Sparat, Utseendelista, valtUtseende } from './utseendeval.ts';

/** Det som går att välja, det som gäller, och bytet. */
export type Utseendet = Readonly<{
  lista: Utseendelista; valt: ReturnType<typeof valtUtseende>; valj(lista: Utseendelista, del: keyof Sparat, id: string): void;
}>;
type Val = Readonly<{ id: string; namn: string; bild: ReactNode }>;

const YTA = 'block h-12 w-full rounded-t-lg';
/** En bild som saknas ger en tom ruta med sitt namn. */
const dolj = ({ currentTarget }: SyntheticEvent<HTMLElement>): void => { currentTarget.style.visibility = 'hidden'; };
function Bakgrundsbild({ visning }: { visning: Bakgrundsvisning }): ReactElement {
  if (visning.slag === 'farg') return <span className={YTA} style={{ backgroundColor: visning.farg }} />;
  if (visning.slag === 'studio') return <span className={klassnamn(YTA, 'bg-linear-to-b from-svag to-upphojd')} />;
  // crossOrigin står före src. Annars kan webbläsaren spara ett svar som 3D-koden sedan inte får läsa.
  // oxlint-disable-next-line nextjs/no-img-element -- Nexts egen bild går genom sidans adress, och då är det inte den fil som scenen läser
  return <img alt="" crossOrigin="anonymous" loading="lazy" decoding="async" src={visning.telefonbild ?? visning.bild} onError={dolj} className={klassnamn(YTA, 'object-cover')} />;
}
/** Filten, en ring i tryckets färg, och träet som en kant. */
const Bordsbild = ({ bord: { filt, tryck, tra } }: { bord: Bord }): ReactElement => (
  <span className={klassnamn(YTA, 'grid place-items-center border-b-6')} style={{ backgroundColor: filt, borderColor: tra }}>
    <span className="size-5 rounded-full border-2" style={{ borderColor: tryck }} />
  </span>
);

const STEG: Readonly<Partial<Record<string, number>>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
/** Piltangenterna flyttar bara fokus: ett val stänger dialogen. Det görs med mellanslag eller Enter, som bordets andra val. */
function tangent(handelse: KeyboardEvent<HTMLElement>): void {
  const steg = STEG[handelse.key], { activeElement } = document;
  // En tangent som hålls nere är redan stoppad av konsolen.
  if (handelse.defaultPrevented || !(activeElement instanceof HTMLInputElement) || (steg === undefined && handelse.key !== 'Enter')) return;
  handelse.preventDefault();
  if (steg === undefined) return activeElement.click();
  const rutor = [...handelse.currentTarget.querySelectorAll('input')];
  rutor[(rutor.indexOf(activeElement) + steg + rutor.length) % rutor.length]?.focus();
}

/** En rad med rutor. Ett enda val visas inte. */
function Rad({ del, rubrik, valen, valt, vidVal }: { del: keyof Sparat; rubrik: string; valen: readonly Val[]; valt: string; vidVal(id: string): void }): ReactElement | null {
  const grupp = useId();
  if (valen.length < 2) return null;
  return (
    <div className="flex flex-col gap-2">
      <p id={grupp} className="text-base font-medium">{rubrik}</p>
      <div role="radiogroup" tabIndex={-1} aria-labelledby={grupp} onKeyDown={tangent} className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,6rem),1fr))] gap-2">
        {valen.map(({ id, namn, bild }) => (
          <label key={id} className={klassnamn('relative flex min-h-11 min-w-0 cursor-pointer flex-col rounded-lg bg-dampad text-sm', id === valt && 'font-semibold text-accent')}>
            {bild}
            <span className="px-2 py-1.5 wrap-anywhere">{namn}</span>
            {/* Bocken, så att det valda inte bara är en färg. På bilden, så att namnet får hela bredden. */}
            {id === valt ? <span className="absolute top-1.5 right-1.5 rounded-full bg-dampad p-0.5"><Bock aria-hidden className="size-4" strokeWidth={3} /></span> : null}
            {/* Över hela rutan: bär ramen, fokus och tryckytan. onClick och inte onChange: det som redan gäller stänger också dialogen. */}
            <input
              type="radio" name={grupp} checked={id === valt} readOnly data-knapp={`${del}-${id}`} onClick={() => vidVal(id)}
              className="absolute inset-0 size-full cursor-pointer appearance-none rounded-lg border-2 border-faltkant not-checked:hover:border-skrift checked:border-accent"
            />
          </label>
        ))}
      </div>
    </div>
  );
}

/**
 * Bakgrund och Bord, sist i Mer. Ett tryck väljer och stänger dialogen: den täcker bordet, och annars syns inte bytet. Valet är
 * bara bild, så det skickar inget kommando och väntar inte på något.
 */
export function Utseende({ lista, valt, valj, ord, vidValt }: Utseendet & { ord: Bordstexter['utseende']; vidValt(): void }): ReactElement {
  const vidVal = (del: keyof Sparat) => (id: string): void => {
    valj(lista, del, id);
    vidValt();
  };
  return (
    <>
      <Rad
        del="bakgrund" rubrik={ord.bakgrund} valt={valt.bakgrund.id} vidVal={vidVal('bakgrund')}
        valen={lista.bakgrunder.map(({ id, namn, visning }) => ({ id, namn: namn ?? ord.eget, bild: <Bakgrundsbild visning={visning} /> }))}
      />
      <Rad
        del="bord" rubrik={ord.bord} valt={valt.bord.id} vidVal={vidVal('bord')}
        valen={lista.bord.map((bord) => ({ id: bord.id, namn: bord.namn, bild: <Bordsbild bord={bord} /> }))}
      />
    </>
  );
}
