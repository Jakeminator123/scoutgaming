'use client';

import { Kort } from '@scout/visning-utseende';
import { useRouter } from 'next/navigation';
import { useEffect, useEffectEvent } from 'react';
import { arSlut, foljJobb, type Jobbuppgift } from '../../../../delar/jobblage.ts';
import { Jobbrad } from '../../../../delar/jobbrad.tsx';
import { tagning as ord } from '../../../../texter/tagning.ts';
import { flyttaFokus, Rubrik } from './fokus.tsx';
import { avbrytJobbet } from './inlasning.ts';

/**
 * Filmen medan den läses, och varför det inte gick. Är läsningen slut läses sidan om, så att servern avgör vad som visas. Jobbrad
 * säger bara till när ett jobb blir klart, och därför frågar den här själv.
 */
export function Forloppet({ jobb }: { jobb: Jobbuppgift }) {
  const router = useRouter();
  const slut = arSlut(jobb.lage);
  const dugerInte = slut && jobb.fel === 'underlag';
  const lasOm = useEffectEvent(() => {
    flyttaFokus();
    router.refresh();
  });
  useEffect(() => (slut ? undefined : foljJobb(jobb.id, { visa: ({ jobb: nytt }) => {
    if (nytt && arSlut(nytt.lage)) lasOm();
  } })), [jobb.id, slut]);

  return (
    <Kort className="flex max-w-2xl flex-col gap-4">
      {/* Ett nytt läge är en ny rubrik, så att den kan ta fokus. */}
      <Rubrik key={jobb.lage}>{slut ? ord.lastesInte : ord.forloppet}</Rubrik>
      <Jobbrad jobb={jobb} rubrik={ord.filmen} rader={ord.steget} avbryt={() => avbrytJobbet(jobb.id)} />
      <p className="text-base text-pretty text-svag">{dugerInte ? ord.dugerInte : slut ? ord.gickInte : ord.vantar}</p>
      {dugerInte ? <p className="text-base text-pretty">{ord.kraven}</p> : null}
    </Kort>
  );
}
