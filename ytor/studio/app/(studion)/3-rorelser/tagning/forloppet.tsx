'use client';

import { Kort } from '@scout/visning-utseende';
import { useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useState } from 'react';
import { Felmening } from '../../../../delar/felmening.tsx';
import { arSlut, foljJobb } from '../../../../delar/jobblage.ts';
import { Jobbrad } from '../../../../delar/jobbrad.tsx';
import type { Filmjobb } from '../../../../tagningen.ts';
import type { Tagningsfraga } from '../../../../tagningsrutter.ts';
import { tagning as ord } from '../../../../texter/tagning.ts';
import { flyttaFokus, Rubrik } from './fokus.tsx';
import { avbrytJobbet, begarInlasning, type Inlasningsfel, lasningsadress } from './inlasning.ts';

/**
 * Filmen medan den läses, och varför det inte gick. Är läsningen slut läses sidan om, så att servern avgör vad som visas. Jobbrad
 * säger bara till när ett jobb blir klart, och därför frågar den här själv. En film som duger går att läsa igen: en ny uppladdning är
 * en annan fil, och den här hade stått kvar oläst.
 */
export function Forloppet({ jobb }: { jobb: Filmjobb }) {
  const router = useRouter();
  const [fel, setFel] = useState<Inlasningsfel | null>(null);
  const slut = arSlut(jobb.lage);
  const dugerInte = slut && jobb.fel === 'underlag';
  const fraga = dugerInte ? null : jobb.fraga;
  const lasIgen = async (samma: Tagningsfraga) => {
    setFel(null);
    const utfall = await begarInlasning(samma);
    if (utfall.lage === 'fel') return setFel(utfall.fel);
    flyttaFokus();
    router.push(lasningsadress(samma.dealer, utfall));
  };
  const lasOm = useEffectEvent(() => {
    flyttaFokus();
    router.refresh();
  });
  useEffect(() => (slut ? undefined : foljJobb(jobb.id, { visa: ({ jobb: nytt }) => {
    if (nytt && arSlut(nytt.lage)) lasOm();
  } })), [jobb.id, slut]);

  return (
    <Kort className="flex max-w-2xl flex-col gap-4">
      {/* Ett nytt läge eller ett nytt jobb är en ny rubrik, så att den kan ta fokus. */}
      <Rubrik key={`${jobb.id} ${jobb.lage}`}>{slut ? ord.lastesInte : ord.forloppet}</Rubrik>
      <Jobbrad
        jobb={jobb}
        rubrik={ord.filmen}
        rader={ord.steget}
        avbryt={() => avbrytJobbet(jobb.id)}
        {...(fraga && { igen: () => void lasIgen(fraga) })}
      />
      {fel === null ? null : <Felmening>{ord.fel[fel]}</Felmening>}
      <p className="text-base text-pretty text-svag">{dugerInte ? ord.dugerInte : slut ? ord.gickInte : ord.vantar}</p>
      {dugerInte ? <p className="text-base text-pretty">{ord.kraven}</p> : null}
    </Kort>
  );
}
