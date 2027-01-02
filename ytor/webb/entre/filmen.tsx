'use client';

// Startsidans första del: filmen från ett foto till ett dukat bord, med en tidslinje som går att trycka på.
import { FILMDELAR } from '@scout/visning-salong/filmdelar';
import { SPELPLATSER } from '@scout/visning-salong/platser';
import { type Vy, VYER } from '@scout/visning-salong/vyer';
import type { Film, Salong } from '@scout/visning-salong';
import { Uppslag, varden, Vidpunkt } from '@scout/visning-uppslag';
import { Ikonknapp, knappklass } from '@scout/visning-utseende';
import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { sattDig } from '../ovning/platsen.ts';
import { entre } from '../texter/spelare/entre.ts';
import { ovning } from '../texter/spelare/ovning.ts';
import type { Sprak } from '../texter/sprak.ts';
import { type Filmklocka, skapaFilmklocka } from './filmklocka.ts';
import { type Forstagiven, skapaForstaGiven } from './forsta-given.ts';

const IKON = {
  gar: <path d="M9 6v12M15 6v12" />,
  star: <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />,
  slut: <path d="M19 12a7 7 0 1 1-2.2-5.1M19 4v4h-4" />,
} as const;

/** Filmen går av sig själv en gång. Den som kommer tillbaka till startsidan möter dealern vid bordet, och kan spela om den. */
let harGatt = false;

function nyKlocka(): Filmklocka {
  const klocka = skapaFilmklocka();
  if (harGatt) klocka.slut();
  return klocka;
}

export function Filmen({ sprak }: { sprak: Sprak }) {
  const ord = entre[sprak];
  const [klocka] = useState(nyKlocka);
  const { del, lage } = useSyncExternalStore(klocka.prenumerera, klocka.las, klocka.las);
  const linjer = useRef<HTMLOListElement>(null);
  /** Rummet, given och filmen, så länge kameran står här. Filmen finns bara medan den går. */
  const visas = useRef<{ readonly salong: Salong; readonly given: Forstagiven; film: Film | null } | null>(null);
  const [harBlackjack, setBlackjack] = useState(false);

  useEffect(
    () =>
      varden.varjeBild((dt) => {
        if (!visas.current) return;
        // Den som vill ha mindre rörelse, eller har en dator som inte orkar, ser filmens sista bild direkt.
        if (varden.stilla()) klocka.slut();
        // Tiden går inte medan filmen väntar på sin dealer.
        if (visas.current.film) klocka.steg(dt);
        const tid = klocka.tid();
        visas.current.given.vid(tid);
        setBlackjack(tid > FILMDELAR[5]!.start - 0.9);
        const rader = linjer.current?.children;
        for (const [nr, andel] of klocka.andelar().entries()) (rader?.[nr] as HTMLElement | undefined)?.style.setProperty('--andel', andel.toFixed(3));
      }),
    [klocka],
  );

  const hoppa = (nr: number): void => {
    visas.current?.given.borjaOm();
    klocka.hoppa(nr);
    document.getElementById('start')?.scrollIntoView({ block: 'start' });
  };

  const vy = (): Vy => {
    const nu = visas.current;
    if (klocka.las().lage === 'slut') {
      nu?.film?.klar();
      if (nu) nu.film = null;
      return VYER.hem;
    }
    if (nu) nu.film = nu.salong.film();
    return nu?.film?.vid(klocka.tid()) ?? VYER.portratt;
  };

  return (
    <Uppslag
      id="start"
      spelas
      className="pb-36 liggande:pb-6"
      rubrik={ord.rubrik}
      ingress={ord.ingress}
      vy={vy}
      tryck="blackjack"
      bord="grafit"
      dealer="elfenben"
      sloja="topp vanster botten"
      framme={(salong) => {
        const given = skapaForstaGiven(salong);
        const nu = { salong, given, film: null as Film | null };
        visas.current = nu;
        if (varden.stilla()) klocka.slut();
        return () => {
          visas.current = null;
          setBlackjack(false);
          nu.film?.klar();
          given.borjaOm();
          // Den som har gått vidare har sett klart.
          klocka.slut();
          harGatt = true;
        };
      }}
      iRummet={
        <Vidpunkt punkt={harBlackjack ? SPELPLATSER.blackjack.spelare.summa : null}>
          <p data-vinner className="summan animate-landa">{ovning[sprak].blackjack.slut.blackjack.replace('!', '')}</p>
        </Vidpunkt>
      }
      under={
        <div className="absolute inset-x-kant bottom-5 z-1 staende:relative staende:inset-auto staende:order-first staende:px-5 staende:pb-5 liggande:static liggande:mt-6">
          <p className="mb-3 text-md text-skrift/90 staende:pr-11 liggande:hidden">{ord.film[FILMDELAR[del]!.id].rad}</p>
          <div className="flex items-start gap-3">
            <ol ref={linjer} aria-label={ord.filmen} className="tidslinje">
              {FILMDELAR.map(({ id }, nr) => (
                <li key={id} className="streck">
                  <button type="button" aria-current={nr === del ? 'step' : undefined} onClick={() => hoppa(nr)}>
                    <span className="staende:hidden">{ord.film[id].namn}</span>
                    <span className="hidden staende:inline">{ord.film[id].kort}</span>
                  </button>
                </li>
              ))}
            </ol>
            <Ikonknapp
              namn={ord.filmknapp[lage]}
              onClick={() => (lage === 'slut' ? hoppa(0) : klocka.vaxla())}
              className="-mt-2 -mr-3 staende:absolute staende:-top-2.5 staende:right-2 staende:m-0"
              ikon={
                <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  {IKON[lage]}
                </svg>
              }
            />
          </div>
        </div>
      }
    >
      <div className="flex flex-wrap gap-3">
        <a href="#blackjack" onClick={sattDig} className={knappklass({ slag: 'primar', storlek: 'stor' })}>
          {ord.sattDig}
        </a>
        <Link href="/lobby" transitionTypes={['framat']} className={knappklass({ storlek: 'stor' })}>
          {ord.tillBorden}
        </Link>
      </div>
    </Uppslag>
  );
}
