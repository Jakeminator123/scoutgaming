'use client';

import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import type { Bord, KortId } from '@scout/innehall-bord/format';
import type { Spelscen } from '@scout/innehall-scener/format';
import type { Platspunkt, Uppspelare } from '@scout/visning-scen3d';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { type ReactElement, useEffect, useRef, useState } from 'react';
import type { Scenkalla } from './bordslage.ts';
import { TELEFON } from './matt.ts';
import { type Scenlage, skapaScenspelare } from './scenspelaren.ts';

/** Läget och korten i scenen, från samma stund. */
export type Scenbild = { readonly lage: Scenlage; readonly kort: readonly KortId[] };

/** Utan docka eller utan bordets fil är bordet platt, och ingenting hämtas. */
export const garAttRita = (scen: Spelscen | null): boolean => scen?.dealer.slag === 'docka' && scen.filer.bord !== null;

const rumsbilden = (visning: Bakgrundsvisning, telefon: boolean): string | undefined =>
  visning.slag === 'rum' ? ((telefon ? visning.telefonbild : null) ?? visning.bild) : undefined;

/**
 * Ritytan med dealern. Bara här läses 3D-koden, och först när bordet är öppnat: utan scen laddas den aldrig. `bakgrund` och `bord`
 * går att byta medan scenen syns.
 */
export function Dealerbild({ kalla, scen, bakgrund, bord, lage, vidBild, vidRingar }: {
  kalla: Scenkalla; scen: Spelscen; bakgrund: Bakgrundsvisning; bord: Bord; lage: Scenlage;
  vidBild: (bild: Scenbild) => void; vidRingar: (ringar: readonly Platspunkt[]) => void;
}): ReactElement | null {
  const duk = useRef<HTMLCanvasElement>(null);
  /** Det som scenen visar nu. */
  const visas = useRef({ bakgrund, bord });
  const [oppen, setOppen] = useState<{ uppspelare: Uppspelare; telefon: boolean } | null>(null);

  useEffect(() => {
    const telefon = window.matchMedia(`(max-width: ${TELEFON}px)`).matches;
    const spelare = skapaScenspelare({
      kalla, scen, telefon, lugn: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      tid: { satt: (gor, ms) => window.setTimeout(gor, ms), rensa: (id) => window.clearTimeout(id as number) },
      synlig: () => document.visibilityState === 'visible',
      vidLage: (nu) => vidBild({ lage: nu, kort: spelare.ligger() }),
      async hamta(adress, signal) {
        const svar = await fetch(adress, { signal });
        if (!svar.ok) throw new Error(`Filen gick inte att hämta (${svar.status}).`);
        return new Uint8Array(await svar.arrayBuffer());
      },
      async oppna(fel) {
        const { skapaUppspelare } = await import('@scout/visning-scen3d');
        const yta = duk.current, bordsfil = scen.filer.bord;
        if (!yta || bordsfil === null) throw new Error('Scenen har ingen yta eller inget bord.');
        const rummet = rumsbilden(visas.current.bakgrund, telefon);
        const uppspelare = skapaUppspelare({
          yta, scen: { ...scen, ...visas.current }, filer: { bord: bordsfil, ...(rummet === undefined ? {} : { bakgrund: rummet }) },
          niva: telefon ? 'telefon' : 'dator', fel,
        });
        setOppen({ uppspelare, telefon });
        return uppspelare;
      },
    });
    const visad = (): void => { if (document.visibilityState === 'visible') spelare.synsIgen(); };
    document.addEventListener('visibilitychange', visad);
    return () => {
      document.removeEventListener('visibilitychange', visad);
      spelare.stang();
      setOppen(null);
      vidBild({ lage: 'hamtar', kort: [] });
    };
  }, [kalla, scen, vidBild]);

  useEffect(() => oppen?.uppspelare.vidPlatser(vidRingar), [oppen, vidRingar]);
  useEffect(() => {
    if (!oppen) return;
    const { uppspelare, telefon } = oppen, fore = visas.current;
    visas.current = { bakgrund, bord };
    try {
      if (fore.bord !== bord) uppspelare.bytBord(bord);
      if (fore.bakgrund !== bakgrund) uppspelare.bytBakgrund(bakgrund, rumsbilden(bakgrund, telefon)).catch(() => {});
    } catch {
      // Det går inte att visa. Då ligger det förra kvar.
    }
  }, [oppen, bakgrund, bord]);

  if (lage === 'platt') return null;
  return <canvas ref={duk} aria-hidden className={klassnamn('pointer-events-none absolute inset-0 block size-full rounded-xl', lage === 'hamtar' && 'opacity-0')} />;
}
