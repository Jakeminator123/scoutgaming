'use client';

import { Knapp } from '@scout/visning-utseende';
import { Klarikon } from '@scout/visning-utseende/ikoner';
import { useRouter } from 'next/navigation';
import { type FocusEvent, type RefObject, useEffect, useId, useRef, useState, useTransition } from 'react';
import { Felmening } from '../../../delar/felmening.tsx';
import { arSlut } from '../../../delar/jobblage.ts';
import { Jobbrad } from '../../../delar/jobbrad.tsx';
import { rorelserna as ord } from '../../../texter/rorelserna.ts';
import { avbrytJobbet } from '../../(studion)/3-rorelser/tagning/inlasning.ts';
import { ettITaget } from '../1-input/personforsok.ts';
import { gorKlara, kortet, mataren, type Rorelsefel, type Rorelselaget } from './rorelselaget.ts';

/**
 * Kortet på dealern: hur många av hennes rörelser som är klara, förloppet medan de görs, och varför det inte gick. Sidan räknar
 * aldrig själv. När jobbet slutar och när servern har svarat på ett tryck läses sidan om, och servern säger vad som står.
 */
export function Rorelserna({ laget }: { laget: Rorelselaget }) {
  const { rad, klart, jobb, knapp, omRad, underlag } = kortet(laget);
  const router = useRouter();
  const id = useId();
  const ruta = useRef<HTMLFieldSetElement>(null);
  const hallFokus = useHallFokus(ruta);
  const [skicka] = useState(() => ettITaget((dealer: string) => gorKlara(dealer)));
  const [skickar, setSkickar] = useState(false);
  const [laserOm, lasOm] = useTransition();
  /** Felet hör till jobbet som stod här vid trycket. Har servern ett nytt jobb kom det ändå igång. */
  const [fel, setFel] = useState<{ vad: Rorelsefel; vid: string | undefined } | null>(null);
  const senaste = laget.jobb?.id;
  const gar = jobb !== null && !arSlut(jobb.lage);

  const gor = async () => {
    // Svaret har kommit, men sidan visar inte det nya jobbet än.
    if (laserOm) return;
    setFel(null);
    setSkickar(true);
    const utfall = await skicka(laget.dealer);
    if (utfall.lage === 'pagar') return;
    setSkickar(false);
    if (utfall.lage === 'fel') setFel({ vad: utfall.fel, vid: senaste });
    // Utan nät och utan inloggning hade en omläsning lämnat sidan innan någon hann läsa varför.
    if (utfall.lage === 'fel' && (utfall.fel === 'oklart' || utfall.fel === 'utloggad')) return;
    lasOm(() => router.refresh());
  };

  return (
    <section className="min-w-0 border-t border-linje pt-6">
      <h2 className="mb-4 text-xl">{ord.rubrik}</h2>
      <fieldset
        ref={ruta}
        aria-label={ord.rubrik}
        tabIndex={-1}
        {...hallFokus}
        className="flex min-w-0 flex-col gap-4 rounded-sm"
      >
        {/* Finns hela tiden, också tom, för skärmläsaren läser bara det som ändras i en ruta den redan känner. Därför sr-only och aldrig
            hidden medan jobbet går. Då gäller talet bredvid mätaren. */}
        <div aria-live="polite" className={gar ? 'sr-only' : 'text-md text-pretty'}>
          {gar ? null : (
            <p className="flex min-w-0 items-start gap-2">
              {klart ? <Klarikon aria-hidden className="mt-0.5 size-5 shrink-0 text-godkant" /> : null}
              <span className="min-w-0">{rad}</span>
            </p>
          )}
        </div>
        {jobb === null ? null : (
          <Jobbrad
            jobb={jobb}
            rubrik={ord.gors}
            rader={() => []}
            mataren={mataren}
            felord={{ underlag }}
            avbryt={() => avbrytJobbet(jobb.id)}
            igen={laget.kanGoras ? () => void gor() : undefined}
            onSlut={() => lasOm(() => router.refresh())}
          />
        )}
        {laget.alla === 0 || laget.kanGoras ? null : <p className="text-base text-pretty text-svag">{ord.garInte}</p>}
        {knapp === null ? null : (
          <div className="flex min-w-0 flex-col items-start gap-2">
            <Knapp laddar={skickar || laserOm} aria-describedby={knapp === 'om' ? `${id}-om` : undefined} onClick={() => void gor()}>
              {ord[knapp]}
            </Knapp>
            {knapp === 'om' ? <p id={`${id}-om`} className="text-sm text-pretty text-svag">{omRad}</p> : null}
          </div>
        )}
        {fel === null || fel.vid !== senaste ? null : <Felmening>{ord.fel[fel.vad]}</Felmening>}
      </fieldset>
    </section>
  );
}

/**
 * Knappen som har fokus försvinner när läget byts: Avbryt när jobbet slutar, Gör om när det börjar. Då tar rutan fokus, så att den
 * som använder tangentbord är kvar här. Jobbrad byter sina knappar själv, så det är elementen som vaktas och inte läget.
 */
function useHallFokus(ruta: RefObject<HTMLFieldSetElement | null>) {
  const inne = useRef(false);
  useEffect(() => {
    const vakt = new MutationObserver(() => {
      if (inne.current && document.activeElement === document.body) ruta.current?.focus({ preventScroll: true });
    });
    if (ruta.current) vakt.observe(ruta.current, { childList: true, subtree: true });
    return () => vakt.disconnect();
  }, [ruta]);
  return {
    onFocus: () => {
      inne.current = true;
    },
    // Byter någon fönster har knappen kvar sitt fokus i sidan. React säger inget när knappen tas bort, och då är inne kvar.
    onBlur: ({ currentTarget }: FocusEvent<HTMLFieldSetElement>) => {
      inne.current = currentTarget.contains(document.activeElement);
    },
  };
}
