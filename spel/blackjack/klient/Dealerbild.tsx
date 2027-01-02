'use client';

import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import type { Bord, KortId } from '@scout/innehall-bord/format';
import type { Scenklipp } from '@scout/innehall-filmklipp/format';
import type { Spelscen } from '@scout/innehall-scener/format';
import type { Platspunkt, Uppspelare } from '@scout/visning-scen3d';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { type ReactElement, useEffect, useRef, useState } from 'react';
import type { Scenkalla } from './bordslage.ts';
import { TELEFON } from './matt.ts';
import type { Scenpaket } from './scenpaket.ts';
import { type Scenlage, skapaScenspelare } from './scenspelaren.ts';
import { bytUtseende, rumsbilden, type Visat } from './utseendeval.ts';

/** Läget och korten i scenen, från samma stund. */
export type Scenbild = { readonly lage: Scenlage; readonly kort: readonly KortId[] };

/** Utan bordets fil är bordet platt, och utan en docka eller ett enda filmklipp också. Då hämtas ingenting. */
export const garAttRita = ({ scen, klipp }: Pick<Scenpaket, 'scen' | 'klipp'>): boolean =>
  scen !== null && scen.filer.bord !== null && (scen.dealer.slag === 'docka' || (scen.dealer.slag === 'film' && klipp.length > 0));

/**
 * Ritytan med dealern. Bara här läses 3D-koden, och först när bordet är öppnat: utan scen laddas den aldrig. `bakgrund` och `bord`
 * går att byta medan scenen syns.
 */
export function Dealerbild({ kalla, scen, klipp, bakgrund, bord, lage, vidBild, vidRingar }: {
  kalla: Scenkalla; scen: Spelscen; klipp: readonly Scenklipp[]; bakgrund: Bakgrundsvisning; bord: Bord; lage: Scenlage;
  vidBild: (bild: Scenbild) => void; vidRingar: (ringar: readonly Platspunkt[]) => void;
}): ReactElement | null {
  const duk = useRef<HTMLCanvasElement>(null);
  /** Det som scenen visar nu. */
  const visas = useRef<Visat>(scen);
  const [oppen, setOppen] = useState<{ uppspelare: Uppspelare; telefon: boolean } | null>(null);

  useEffect(() => {
    const telefon = window.matchMedia(`(max-width: ${TELEFON}px)`).matches;
    const spelare = skapaScenspelare({
      kalla, scen, klipp, telefon, lugn: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      tid: { satt: (gor, ms) => window.setTimeout(gor, ms), rensa: (id) => window.clearTimeout(id as number) },
      synlig: () => document.visibilityState === 'visible',
      vidLage: (nu) => vidBild({ lage: nu, kort: spelare.ligger() }),
      async hamta(adress, signal) {
        const svar = await fetch(adress, { signal });
        if (!svar.ok) throw new Error(`Filen gick inte att hämta (${svar.status}).`);
        return new Uint8Array(await svar.arrayBuffer());
      },
      async oppna(fel) {
        const { skapaFilmdealer, skapaUppspelare, videohuvud } = await import('@scout/visning-scen3d');
        const yta = duk.current, bordsfil = scen.filer.bord;
        if (!yta || bordsfil === null) throw new Error('Scenen har ingen yta eller inget bord.');
        // Scenen öppnas alltid med sina egna delar, och valet byts in sedan. Så kan ett val aldrig stoppa den.
        visas.current = scen;
        const rummet = rumsbilden(scen.bakgrund, telefon);
        const uppspelare = skapaUppspelare({
          yta, scen, filer: { bord: bordsfil, ...(rummet === undefined ? {} : { bakgrund: rummet }) },
          niva: telefon ? 'telefon' : 'dator', fel,
        });
        setOppen({ uppspelare, telefon });
        return {
          ...uppspelare,
          // Samma `hamta` till båda huvudena: då delar de filmens adress i minnet.
          filmdealer: ({ hamta, ...delar }) => skapaFilmdealer({ scen: uppspelare, huvud: () => videohuvud(hamta), ...delar }),
        };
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
  }, [kalla, scen, klipp, vidBild]);

  useEffect(() => oppen?.uppspelare.vidPlatser(vidRingar), [oppen, vidRingar]);
  useEffect(() => {
    if (!oppen) return;
    const fore = visas.current;
    visas.current = { bakgrund, bord };
    bytUtseende(oppen.uppspelare, fore, visas.current, oppen.telefon);
  }, [oppen, bakgrund, bord]);

  if (lage === 'platt') return null;
  // Nederkanten tonar ut i fältet på telefon och i sidan på dator.
  return <canvas ref={duk} aria-hidden className={klassnamn('pointer-events-none absolute inset-0 block size-full mask-b-from-80%', lage === 'hamtar' && 'opacity-0')} />;
}
