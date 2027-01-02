'use client';

import { Fel, Knapp, Vantar } from '@scout/visning-utseende';
import { createContext, type PropsWithChildren, type ReactNode, type RefObject, useContext, useEffect, useRef, useState } from 'react';
import type { Klippfilm } from '../../../klippvalsrutter.ts';
import { kartan as ord } from '../../../texter/kartan.ts';
import { type Filmlage, type Filmscen, type Filmunderlag, skapaFilmscen } from './filmscen.ts';
import type { Vald } from './grannar.ts';

/** `iGraStudio`: dealern har klipp som spelas i Grå studio. Det som är kapat ur en tagning gör det inte än. */
type Filmkartan = { readonly underlag: Filmunderlag | null; readonly iGraStudio: boolean };
const Filmen = createContext<Filmkartan | null>(null);

/** Runt kartan när dealern är en filmdealer. Utan underlag går hennes filmer inte att visa här, och rutan säger det. */
export function Filmkarta({ underlag, iGraStudio, children }: PropsWithChildren<Filmkartan>): ReactNode {
  return <Filmen value={{ underlag, iGraStudio }}>{children}</Filmen>;
}
/** Null när kartan är dockans. */
export const useFilmkartan = (): Filmkartan | null => useContext(Filmen);

/** Det som skrivs ut på en gång. `varv` räknar filmerna som har spelats klart, och `framme` är om klippet man tryckte på syns. */
type Visat = { readonly lage: Filmlage; readonly framme: boolean; readonly varv: number };
/** `namn` är klippets, och null när kortet bara har ett: då är det klart vilket som spelas. */
type Begaran = { readonly vald: Vald; readonly film: Klippfilm; readonly namn: string | null };
type Tryck = Begaran & { readonly underlag: Filmunderlag; readonly yta: number };

const nasta = ({ framme, varv }: Visat, lage: Filmlage): Visat => ({
  lage,
  framme: lage.slag === 'spelar' || lage.slag === 'klar' || (lage.slag === 'hamtar' && framme),
  varv: varv + (lage.slag === 'klar' ? 1 : 0),
});

type Spelaren = {
  /** Null när dealerns filmer inte går att visa här. */
  readonly spela: ((begaran: Begaran) => void) | null;
  readonly tryck: Tryck | null;
  readonly visat: Visat;
  readonly figur: RefObject<HTMLElement | null>;
  readonly duk: RefObject<HTMLCanvasElement | null>;
};
const Spelare = createContext<Spelaren | null>(null);
function useSpelaren(): Spelaren {
  const spelaren = useContext(Spelare);
  if (!spelaren) throw new Error('Filmen ligger utanför Filmspelaren.');
  return spelaren;
}

/**
 * Runt klippkortet för en filmdealer: knapparna på klippens rader och rutan under dem delar en scen. Den byggs vid det första trycket
 * och är kvar tills kortet tas bort, också när man byter ruta på kartan.
 */
export function Filmspelaren({ underlag, children }: PropsWithChildren<Pick<Filmkartan, 'underlag'>>): ReactNode {
  const figur = useRef<HTMLElement>(null);
  const duk = useRef<HTMLCanvasElement>(null);
  const scen = useRef<Filmscen | null>(null);
  const [visat, setVisat] = useState<Visat>({ lage: { slag: 'tom' }, framme: false, varv: 0 });
  /** Varje tryck är ett nytt objekt, så att samma klipp går att spela igen. `yta` är ytans nummer. */
  const [tryck, setTryck] = useState<Tryck | null>(null);

  useEffect(() => {
    if (!tryck || !duk.current) return;
    scen.current ??= skapaFilmscen(duk.current, tryck.underlag, (nytt) => setVisat((fore) => nasta(fore, nytt)));
    void scen.current.spela(tryck.vald, tryck.film);
    const lugnt = matchMedia('(prefers-reduced-motion: reduce)').matches;
    figur.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: lugnt ? 'auto' : 'smooth' });
  }, [tryck]);
  useEffect(() => () => {
    scen.current?.stang();
    scen.current = null;
  }, []);

  const spela = underlag && ((begaran: Begaran): void => {
    // Ett annat klipp än det som syns döljs direkt. Annars hade man kunnat godkänna det ena och se det andra.
    const samma = begaran.film.film === tryck?.film.film;
    setVisat((fore) => nasta({ ...fore, framme: fore.framme && samma }, { slag: 'hamtar' }));
    const yta = tryck?.yta ?? 0;
    if (visat.lage.slag !== 'fel' || visat.lage.fel !== 'bordet') return setTryck({ ...begaran, underlag, yta });
    // En yta som har tappat grafiken går inte att rita på igen, så ett nytt försök får en ny.
    scen.current?.stang();
    scen.current = null;
    setTryck({ ...begaran, underlag, yta: yta + 1 });
  });
  return <Spelare value={{ spela, tryck, visat, figur, duk }}>{children}</Spelare>;
}

/** Spela på ett filmklipps rad. Går filmen inte att visa här finns ingen knapp, och Filmruta säger varför. */
export function Spelfilm({ fylld, ...begaran }: Begaran & { fylld: boolean }): ReactNode {
  const { spela } = useSpelaren();
  return spela && (
    <Knapp
      slag={fylld ? 'primar' : 'sekundar'} className="self-start" onClick={() => spela(begaran)}
      // Flera knappar heter Spela, så den som lyssnar får också klippets namn.
      {...(begaran.namn !== null && { 'aria-label': ord.spelaKlippet(begaran.namn) })}
    >
      {ord.spela}
    </Knapp>
  );
}

/** Filmen framför bordet. Bilden och raden syns bara så länge klippet man tryckte på hör till kortet som visas. `filmerna` är kortets. */
export function Filmruta({ filmerna }: { filmerna: readonly Klippfilm[] }): ReactNode {
  const { spela, tryck, visat: { lage, framme, varv }, figur, duk } = useSpelaren();
  if (!spela) return filmerna.length > 0 ? <p className="text-base text-pretty text-svag">{ord.filmenInteHar}</p> : null;

  const syns = tryck !== null && filmerna.some(({ film }) => film === tryck.film.film);
  const fel = lage.slag === 'fel' ? lage : null;
  const rutan = tryck === null ? null : tryck.namn ?? ord.filmen;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <figure
        ref={figur}
        aria-label={ord.filmscenen}
        hidden={!syns}
        // Hela filmens bredd, till skillnad från dockans ruta: i 4:3 hade en fjärdedel av den varit utanför bilden, och ett fel vid kanten
        // synts först vid bordet.
        className={`relative w-full scroll-mb-20 overflow-hidden rounded-lg border border-linje bg-yta ${fel ? '' : 'aspect-video'}`}
      >
        <canvas
          key={tryck?.yta ?? 0}
          ref={duk}
          data-scen={framme ? 'klar' : fel ? 'fel' : 'laddar'}
          data-spelning={lage.slag}
          data-filmfel={fel?.fel}
          data-varv={varv}
          className="absolute inset-0 block size-full"
        />
        {framme ? null : (
          // Ett fel får den höjd det behöver, så att knappen alltid syns.
          <div className={`grid place-items-center bg-yta ${fel ? 'relative' : 'absolute inset-0'}`}>
            {fel ? (
              <Fel rubrik={fel.mening} atgard={<Knapp onClick={() => tryck && spela(tryck)}>{ord.forsokIgen}</Knapp>}>
                {fel.fel === 'saknas' && tryck?.film.tagning ? ord.filmenGorsOm : null}
              </Fel>
            ) : (
              <Vantar namn={ord.hamtarFilmen} />
            )}
          </div>
        )}
      </figure>
      <output className="text-base text-pretty text-svag">
        {syns && rutan && lage.slag === 'spelar' ? ord.spelar([rutan]) : null}
        {syns && rutan && lage.slag === 'klar' ? ord.spelat([rutan]) : null}
      </output>
    </div>
  );
}
