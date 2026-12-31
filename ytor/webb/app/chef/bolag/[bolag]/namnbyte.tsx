'use client';

import { Falt, Knapp, Kort } from '@scout/visning-utseende';
import { type SyntheticEvent, useRef, useState } from 'react';
import { type Andringslage, skapaAndring } from '../../../../delar/andring.ts';
import { felmening } from '../../../../delar/felmening.ts';
import { lasJa } from '../../../../delar/utloggning.ts';
import { oklart } from '../../../../texter/chef/bolag.ts';
import { bolagsandringsfel, bolagsnamn as ord } from '../../../../texter/chef/kontroll.ts';
import { arBolagsnamn } from '../nytt/nytt-bolag.ts';
import { lasOm, useKnapplas } from './knapplas.tsx';

const REDO: Andringslage = { laddar: false, last: false, fel: null };
const mening = felmening(bolagsandringsfel);

/** Byter bolagets namn och läser sedan om sidan, så att den visar det som är sparat. slug är bolagets adress, och den är kvar. */
export function Namnbyte({ slug, namn, revision }: { slug: string; namn: string; revision: number }) {
  const { levande, last, lasAlla } = useKnapplas();
  const [skrivet, setSkrivet] = useState(namn);
  const [brist, setBrist] = useState(false);
  const [lage, setLage] = useState(REDO);
  const [klart, setKlart] = useState(false);
  const falt = useRef<HTMLInputElement>(null);
  const [andring] = useState(() => skapaAndring<true>({
    visa: (nu) => {
      setLage(nu);
      if (nu.last) lasAlla();
    },
    klar: () => {
      setKlart(true);
      lasOm();
    },
    las: lasJa,
  }));

  // Knappen laddar tills den nya sidan är framme.
  const arbetar = lage.laddar || klart;
  const fel = lage.last ? oklart.besked : lage.fel ? mening(lage.fel) : undefined;
  // Ett nej betyder att sidan är gammal, och ett oklart svar någonstans på sidan låser allt. Då är nästa steg detsamma.
  const gammal = last || fel !== undefined;

  function spara(handelse: SyntheticEvent) {
    handelse.preventDefault();
    if (gammal) return lasOm();
    const nytt = skrivet.trim();
    setSkrivet(nytt);
    setBrist(!arBolagsnamn(nytt));
    if (arBolagsnamn(nytt)) void andring.gor(`/api/chef/bolag/${slug}/namn`, { namn: nytt, revision });
    else falt.current?.focus();
  }

  return (
    <Kort className="max-w-xl">
      <form method="post" noValidate onSubmit={spara} className="grid gap-5">
        <Falt
          ref={falt}
          etikett={ord.etikett}
          fel={brist ? ord.brist : fel}
          value={skrivet}
          onChange={({ target }) => {
            setSkrivet(target.value);
            setBrist(false);
          }}
          readOnly={arbetar || gammal}
          autoComplete="off"
          required
        />
        <Knapp type="submit" disabled={!levande} laddar={arbetar} className="justify-self-start max-sm:w-full">
          {gammal ? oklart.knapp : ord.knapp}
        </Knapp>
      </form>
    </Kort>
  );
}
