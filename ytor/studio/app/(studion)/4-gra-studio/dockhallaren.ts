'use client';

import type { Docka, Uppspelare } from '@scout/visning-scen3d';
import { useEffect, useRef, useState } from 'react';
import { arObjekt, posta } from '../../../delar/posta.ts';
import type { Provrundssvar } from '../../../provrundsrutter.ts';
import type { Spellage } from '../3-rorelser/dockscen.ts';
import type { Vald } from '../3-rorelser/grannar.ts';
import { type Dockan, lasRorelse, skapaDockan } from './dockan.ts';
import { type Filmunderlag, skapaFilmhanden } from './filmhanden.ts';
import { type Handdelar, type Handscen, skapaHanden, TOM_HAND } from './handen.ts';
import type { Handhallare, Handlage, Handrad, Handval } from './handtyper.ts';
import { type Ljud, skapaLjud } from './ljud.ts';

/**
 * `varv` räknar följderna som har spelats klart. `spela` är null när det inte går att spela: utan scen, utan dockans filer eller under
 * Film. En hel hand går också utan dockans filer, och då läggs korten utan henne. Under Film går den med en filmdealer som har klipp.
 */
export type Dockhallare = {
  readonly lage: Spellage;
  readonly varv: number;
  readonly spela: ((folj: readonly Vald[]) => void) | null;
  readonly hand: Handhallare;
};

const TOM: Spellage = { slag: 'tom' };
/** Så länge får servern lämna ett steg, i ms. */
const STEGETS_TID = 10_000;

/** Korten och handen på samma scen. `dockan` är null utan dockans filer och under Film. `stang` tar bort den som delar korten. */
type Spelare = { readonly dockan: Dockan | null; readonly hand: Handscen; stang(): void };
type Visat = { readonly lage: Spellage; readonly varv: number; readonly hand: Handlage };

/** Servern har redan prövat varje fält. Här prövas bara att det är ett steg. */
const somSteg = (ra: unknown): Provrundssvar | null => (arObjekt(ra) && arObjekt(ra.lage) && arObjekt(ra.presentation) ? (ra as Provrundssvar) : null);

function efter(ms: number, gor: () => void): () => void {
  const klocka = setTimeout(gor, ms);
  return () => clearTimeout(klocka);
}

/**
 * En docka för hela steg 4. Hon skapas vid det första trycket, och tas bort med scenen, när Film väljs och när sidan lämnas.
 * `film` är den valda filmdealern, samma objekt så länge valet är detsamma, och null utan klipp. Hon följer samma regler.
 *
 * `egen` är en egen docka som kan dela, och då hämtas inte den vanliga. Den ägs av egen-docka.ts och stängs aldrig här. Sätt `vald`
 * till falskt medan en egen docka som inte kan dela står framme: scenen har då tagit bort den vanliga, och hon hämtas igen efteråt.
 */
export function useDockan(
  { uppspelare, dockfiler, vald, film, egen, rader, val }: {
    uppspelare: Uppspelare | null; dockfiler: string | null; vald: boolean; film: Filmunderlag | null; egen: Docka | null; rader: readonly Handrad[];
    val: Handval;
  },
): Dockhallare {
  const spelare = useRef<Spelare | null>(null);
  // Allt läge skrivs ihop, så att den som läser sidan aldrig ser det ena utan det andra.
  const [{ lage, varv, hand }, setVisat] = useState<Visat>({ lage: TOM, varv: 0, hand: TOM_HAND });

  /** Valen som de är nu, för handen som redan spelas. */
  const valet = useRef(val);
  useEffect(() => {
    valet.current = val;
  }, [val]);

  /** Finns bara medan ljudet är på. React kör det här medan trycket pågår, och bara då får ett ljud börja. */
  const ljudet = useRef<Ljud | null>(null);
  useEffect(() => {
    if (!val.ljud) return;
    const nytt = skapaLjud();
    ljudet.current = nytt;
    return () => {
      ljudet.current = null;
      nytt.stang();
    };
  }, [val.ljud]);

  useEffect(
    () => () => {
      spelare.current?.hand.stoppa();
      spelare.current?.stang();
      spelare.current = null;
      setVisat((fore) => ({ ...fore, lage: TOM }));
    },
    [uppspelare, dockfiler, vald, film, egen],
  );

  const styrning = {
    lage: hand,
    nasta: () => spelare.current?.hand.nasta(),
    stoppa: () => spelare.current?.hand.stoppa(),
  };
  if (!uppspelare || !(vald || film)) return { lage, varv, spela: null, hand: { ...styrning, spela: null } };

  const skapa = (): Spelare => {
    const delar: Pick<Handdelar, 'lagg' | 'steg' | 'efter' | 'ljud' | 'vidLage'> = {
      lagg: (bild) => uppspelare.lagg(bild),
      async steg(begaran, avbrott) {
        const svar = await posta('/api/provrunda', begaran, somSteg, { tid: STEGETS_TID, avbrott });
        return svar.ok ? svar.data : null;
      },
      efter,
      ljud: { kort: () => ljudet.current?.kort(), vand: () => ljudet.current?.vand(), stang() {} },
      vidLage: (nytt) => setVisat((fore) => ({ ...fore, hand: nytt })),
    };
    if (film) {
      const { dealer, rorelse, rader: filmens, stang } = skapaFilmhanden(uppspelare, film, { efter });
      return { dockan: null, hand: skapaHanden({ ...delar, docka: dealer, rorelse, rader: filmens }), stang };
    }
    const dockan =
      dockfiler === null ? null : skapaDockan(uppspelare, dockfiler, (nytt) => setVisat((fore) => ({ ...fore, lage: nytt, varv: fore.varv + (nytt.slag === 'klar' ? 1 : 0) })), { egen });
    return {
      dockan,
      hand: skapaHanden({
        ...delar,
        docka: async () => (await dockan?.tillHanden()) ?? null,
        rorelse: async (fil, avbrott) => (dockfiler === null ? null : lasRorelse(dockfiler + fil, avbrott)),
        rader,
      }),
      stang: () => dockan?.stang(),
    };
  };

  return {
    lage,
    varv,
    spela:
      film || dockfiler === null
        ? null
        : (folj) => {
            const { dockan, hand: handen } = (spelare.current ??= skapa());
            handen.stoppa();
            void dockan?.spela(folj);
          },
    hand: {
      ...styrning,
      spela(hel) {
        (spelare.current ??= skapa()).hand.spela(hel, {
          get stega() {
            return valet.current.stega;
          },
          get halvFart() {
            return valet.current.halvFart;
          },
          get ljud() {
            return valet.current.ljud;
          },
          get bort() {
            return valet.current.bort;
          },
        });
      },
    },
  };
}
