'use client';

// Rummet bakom sidorna, och platserna i det. Layouten har ett <Rummet/>. En sida ställer sina delar i <Vy>, och kameran flyger mellan
// dem när man rullar.
import type { Salong } from '@scout/visning-salong';
import type { Punkt } from '@scout/visning-salong/typer';
import { type ComponentPropsWithoutRef, type ReactNode, useEffect, useEffectEvent, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { tigOmBrutnaByten } from './brutet-byte.ts';
import { type Plats, type Rumslage, varden } from './varden.ts';
import './rummet.css';

/** Duken och slöjorna. Ligger i layouten, så att samma rum är kvar när sidan byts. */
export function Rummet() {
  const ruta = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => varden.fast(ruta.current!), []);
  useEffect(tigOmBrutnaByten, []);
  return (
    <div ref={ruta} aria-hidden className="rummet">
      <i className="sloja-topp" />
      <i className="sloja-vanster" />
      <i className="sloja-botten" />
      <i className="sloja-mitt" />
      <i className="sloja-hel" />
    </div>
  );
}

const ingenting = () => null;

/** Hur långt rummet har kommit. */
export const useRumslage = (): Rumslage => useSyncExternalStore(varden.prenumerera, varden.lage, () => 'av');

/** Rummet, när det syns. null på servern, medan det hämtas och i en webbläsare utan 3D. */
export const useSalongen = (): Salong | null => useSyncExternalStore(varden.prenumerera, varden.salong, ingenting);

type Vyval = Omit<Plats, 'element' | 'vy'> & { vy: Plats['vy'] };

/** En del av sidan som står på en egen plats i rummet. Utan ruta (`<Fonster/>`) fyller motivet hela skärmen. */
export function Vy({
  vy,
  tryck,
  bord,
  dealer,
  snart,
  holo,
  sloja = 'topp vanster',
  still,
  prydnad,
  framme,
  som: Del = 'section',
  children,
  ...resten
}: Vyval & { som?: 'section' | 'div' | 'main' } & Omit<ComponentPropsWithoutRef<'section'>, keyof Vyval>) {
  const del = useRef<HTMLElement>(null);
  const nar = useEffectEvent((salong: Salong) => framme?.(salong));
  const fast = typeof vy === 'string' ? vy : 'egen';
  const egen = useEffectEvent(() => (typeof vy === 'function' ? vy() : null)!);
  useLayoutEffect(
    () =>
      varden.anmal({
        element: del.current!,
        vy: fast === 'egen' ? () => egen() : fast,
        tryck,
        bord,
        dealer,
        snart,
        holo,
        sloja,
        still,
        prydnad,
        framme: (salong) => nar(salong),
      }),
    [fast, tryck, bord, dealer, snart, holo, sloja, still, prydnad],
  );
  return (
    <Del {...resten} ref={del as never}>
      {children}
    </Del>
  );
}

/** Rutan där platsens motiv ska synas. Med `sokare` visar den sökarens fyra hörn tills rummet har hämtats, och med `kvar` också efteråt. */
export function Fonster({ sokare = false, children, ...resten }: { sokare?: boolean | 'kvar' } & ComponentPropsWithoutRef<'div'>) {
  return (
    <div aria-hidden data-fonster {...resten}>
      {sokare ? <span className="sokare" data-kvar={sokare === 'kvar' || undefined} /> : null}
      {children}
    </div>
  );
}

/** Ett litet märke som sitter fast vid en punkt i rummet, till exempel en summa bredvid korten. */
export function Vidpunkt({ punkt, children, className }: { punkt: Punkt | null; children: ReactNode; className?: string }) {
  const marke = useRef<HTMLDivElement>(null);
  const lasPunkt = useEffectEvent(() => punkt);
  useLayoutEffect(() => varden.folj(marke.current!, () => lasPunkt()), []);
  return (
    <div ref={marke} className="vidpunkt">
      <div className={className}>{children}</div>
    </div>
  );
}
