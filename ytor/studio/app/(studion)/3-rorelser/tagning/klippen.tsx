'use client';

import { lasTal } from '@scout/innehall-filmklipp/kapskal';
import type { Granskning } from '@scout/innehall-rorelsescheman/format';
import { Knapp, Lankknapp, Marke, type Ton } from '@scout/visning-utseende';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { Felmening } from '../../../../delar/felmening.tsx';
import { arSlut, type Matare } from '../../../../delar/jobblage.ts';
import { Jobbrad } from '../../../../delar/jobbrad.tsx';
import { studioadress } from '../../../../steg.ts';
import type { Oppnad } from '../../../../tagningen.ts';
import { tagning } from '../../../../texter/tagning.ts';
import { avbrytJobbet } from './inlasning.ts';
import { type Forut, forutFor, gorKlippen, ingetNytt, type Klippfel } from './klippsvar.ts';
import { Stegknapp } from './stegknapp.tsx';

const ord = tagning.klippen;
const TON: Readonly<Record<Granskning, Ton>> = { ny: 'accent', godkand: 'godkant', underkand: 'fel' };

/** Hur många av delarna som är gjorda. Null tills filmen har börjat läsas. */
function matare(tal: unknown): Matare | null {
  const lage = lasTal(tal);
  return lage && { klara: lage.klara, alla: lage.alla, rad: ord.antal(lage.klara, lage.alla) };
}

/**
 * Gör klippen ur de sparade strecken, hur långt det har kommit, och en rad för varje del. Allt utom svaret på ett tryck kommer från
 * servern, så att det står kvar efter en omladdning. Den säger aldrig att klippen är klara när arbetet gick fel.
 */
export function Klippen({ dealer, tagning: { id, version, snitt, kapning }, osparat, upptagen }: {
  dealer: string; tagning: Oppnad; osparat: boolean; upptagen: boolean;
}) {
  const { hinder, jobb, klart, rader } = kapning;
  const router = useRouter();
  const allt = useRef<HTMLElement>(null);
  const rubrik = useRef<HTMLHeadingElement>(null);
  const forst = useId();
  const [fel, setFel] = useState<Klippfel | null>(null);
  const [skickar, setSkickar] = useState(false);
  const [lasesOm, starta] = useTransition();
  const [forut, setForut] = useState<Forut>(null);
  const pagar = jobb !== null && !arSlut(jobb.lage);

  // Knappen som hade fokus försvinner när sidan byter innehåll. Då tar rubriken det, men aldrig från något annat på sidan.
  const hade = useRef(false);
  useEffect(() => {
    if (hade.current && document.activeElement === document.body) rubrik.current?.focus();
    hade.current = false;
  }, [jobb?.id, jobb?.lage, klart]);
  const lasOm = () => {
    hade.current = allt.current?.contains(document.activeElement) ?? false;
    starta(() => router.refresh());
  };
  const gor = async () => {
    setFel(null);
    setSkickar(true);
    setForut(forutFor(kapning));
    const utfall = await gorKlippen(id, { dealer, sedd: version });
    setSkickar(false);
    if (utfall.lage === 'fel') return setFel(utfall.fel);
    lasOm();
  };
  const lyckades = jobb?.lage === 'succeeded';
  const harKlipp = rader.some(({ granskning }) => granskning !== null);

  return (
    <section ref={allt} className="min-w-0">
      <h3 ref={rubrik} tabIndex={-1} className="text-lg">{ord.rubrik}</h3>
      <p className="mt-1 max-w-3xl text-base text-pretty text-svag">{hinder === null ? ord.rad : ord.hinder[hinder]}</p>
      <div className="mt-4 flex max-w-2xl min-w-0 flex-col gap-4 empty:hidden">
        {jobb === null || jobb.lage === 'succeeded' ? null : (
          <div className="flex min-w-0 flex-col gap-2">
            <Jobbrad
              jobb={jobb} rubrik={pagar ? ord.gors : ord.gorsInte} rader={() => []} mataren={({ tal }) => matare(tal)} felord={ord.orsaker}
              avbryt={() => avbrytJobbet(jobb.id)} onSlut={lasOm}
            />
            {pagar ? <p className="text-base text-pretty text-svag">{ord.vantar}</p> : null}
          </div>
        )}
        {hinder !== null || pagar ? null : (
          <div className="flex min-w-0 flex-col items-start gap-2">
            {/* Finns från början, så att skärmläsaren läser det som kommer. */}
            <output className="block text-base text-pretty empty:hidden">{ingetNytt(forut, kapning) ? ord.ingetNytt : klart ? ord.allt : null}</output>
            {rader.some(({ skal }) => skal === 'utan-spar') ? <p className="text-base text-pretty text-svag">{ord.utanSpar}</p> : null}
            {klart ? null : (
              <Stegknapp
                avstangd={osparat || upptagen} laddar={skickar || lasesOm} aria-describedby={osparat ? forst : undefined} onTryck={() => void gor()}
              >
                {jobb === null ? ord.knapp : ord.igen}
              </Stegknapp>
            )}
            {osparat ? <p id={forst} className="text-base text-pretty text-varning">{ord.osparat}</p>
              : klart || (lyckades && harKlipp) ? <p className="text-base text-pretty text-svag">{ord.nya}</p> : null}
          </div>
        )}
        {fel === null ? null : (
          <div className="flex min-w-0 flex-col items-start gap-3">
            <Felmening>{ord.fel[fel]}</Felmening>
            {fel === 'inaktuell' ? <Knapp onClick={() => { setFel(null); lasOm(); }}>{tagning.strecken.lasOm}</Knapp> : null}
          </div>
        )}
        {rader.length === 0 ? null : (
          <div className="min-w-0">
            <ul className="divide-y divide-linje border-y border-linje">
              {rader.map(({ led, granskning, skal }) => {
                const delen = snitt?.[led - 1];
                return delen === undefined ? null : (
                  <li key={led} className="flex min-w-0 flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
                    <div className="flex min-w-0 flex-col items-start gap-1 wrap-break-word">
                      <p className="text-md font-medium">{tagning.ledet(delen)}</p>
                      {skal === null ? null : <p className="text-base text-pretty text-svag">{ord.skal[skal]}</p>}
                      {granskning === null ? null : <Marke ton={TON[granskning]}>{ord.granskad[granskning]}</Marke>}
                    </div>
                    {granskning === null ? null : (
                      <Lankknapp href={`${studioadress('/3-rorelser')}?${new URLSearchParams({ dealer })}`}>{ord.pakartan}</Lankknapp>
                    )}
                  </li>
                );
              })}
            </ul>
            {harKlipp ? <p className="mt-2 text-base text-pretty text-svag">{ord.omKartan}</p> : null}
          </div>
        )}
      </div>
    </section>
  );
}
