'use client';

import type { Uppspelare } from '@scout/visning-scen3d';
import { useEffect, useRef, useState } from 'react';
import { arObjekt, posta } from '../../../delar/posta.ts';
import type { Provrundssvar } from '../../../provrundsrutter.ts';
import type { Spellage } from '../3-rorelser/dockscen.ts';
import type { Vald } from '../3-rorelser/grannar.ts';
import { type Dockan, lasRorelse, skapaDockan } from './dockan.ts';
import { type Handscen, skapaHanden, TOM_HAND } from './handen.ts';
import type { Handhallare, Handlage, Handrad, Handval } from './handtyper.ts';
import { type Ljud, skapaLjud } from './ljud.ts';

/**
 * `varv` räknar följderna som har spelats klart. `spela` är null när det inte går att spela: utan scen, utan dockans filer eller under
 * Film. En hel hand går också utan dockans filer, och då läggs korten utan henne.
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

/** Korten och handen på samma scen. `dockan` är null utan dockans filer. */
type Spelare = { readonly dockan: Dockan | null; readonly hand: Handscen };
type Visat = { readonly lage: Spellage; readonly varv: number; readonly hand: Handlage };

/** Servern har redan prövat varje fält. Här prövas bara att det är ett steg. */
const somSteg = (ra: unknown): Provrundssvar | null => (arObjekt(ra) && arObjekt(ra.lage) && arObjekt(ra.presentation) ? (ra as Provrundssvar) : null);

/** En docka för hela steg 4. Hon skapas vid det första trycket, och tas bort med scenen, när Film väljs och när sidan lämnas. */
export function useDockan(uppspelare: Uppspelare | null, dockfiler: string | null, vald: boolean, rader: readonly Handrad[], val: Handval): Dockhallare {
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
      spelare.current?.dockan?.stang();
      spelare.current = null;
      setVisat((fore) => ({ ...fore, lage: TOM }));
    },
    [uppspelare, dockfiler, vald],
  );

  const styrning = {
    lage: hand,
    nasta: () => spelare.current?.hand.nasta(),
    stoppa: () => spelare.current?.hand.stoppa(),
  };
  if (!uppspelare || !vald) return { lage, varv, spela: null, hand: { ...styrning, spela: null } };

  const skapa = (): Spelare => {
    const dockan =
      dockfiler === null ? null : skapaDockan(uppspelare, dockfiler, (nytt) => setVisat((fore) => ({ ...fore, lage: nytt, varv: fore.varv + (nytt.slag === 'klar' ? 1 : 0) })));
    return {
      dockan,
      hand: skapaHanden({
        docka: async () => (await dockan?.tillHanden()) ?? null,
        lagg: (bild) => uppspelare.lagg(bild),
        async steg(begaran, avbrott) {
          const svar = await posta('/api/provrunda', begaran, somSteg, { tid: STEGETS_TID, avbrott });
          return svar.ok ? svar.data : null;
        },
        rorelse: async (fil, avbrott) => (dockfiler === null ? null : lasRorelse(dockfiler + fil, avbrott)),
        rader,
        efter(ms, gor) {
          const klocka = setTimeout(gor, ms);
          return () => clearTimeout(klocka);
        },
        ljud: { kort: () => ljudet.current?.kort(), vand: () => ljudet.current?.vand(), stang() {} },
        vidLage: (nytt) => setVisat((fore) => ({ ...fore, hand: nytt })),
      }),
    };
  };

  return {
    lage,
    varv,
    spela:
      dockfiler === null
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
