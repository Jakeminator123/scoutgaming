'use client';

import type { Klippnamn } from '@scout/innehall-filmklipp/lagring';
import { Bekrafta, Dialog, Knapp } from '@scout/visning-utseende';
import { PilNer } from '@scout/visning-utseende/ikoner';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { tagning } from '../../../../texter/tagning.ts';
import { lamnaBesked } from './fokus.tsx';
import { tagningsadress } from './inlasning.ts';
import { raderaTagningen, type Streckfel } from './strecksvar.ts';

const ord = tagning.radera;

/**
 * Det som sällan behövs, hopfällt: raderingen. klipp är de som visar tagningen när sidan ritades. Finns något går den inte att
 * radera, och då står de i rutan i stället för ett ja. Servern prövar igen, och säger den nej är det dess klipp som visas.
 */
export function Mer({ dealer, id, klipp }: { dealer: string; id: string; klipp: readonly Klippnamn[] }) {
  const router = useRouter();
  const [ruta, setRuta] = useState<'fragar' | readonly Klippnamn[] | null>(null);
  const [fel, setFel] = useState<Streckfel | null>(null);
  const [arbetar, setArbetar] = useState(false);

  const knapp = useRef<HTMLButtonElement>(null);
  const varOppen = useRef(false);
  // Byts frågan mot nejet vet rutan inte längre vad som hade fokus innan den öppnades.
  useEffect(() => {
    if (ruta === null && varOppen.current) knapp.current?.focus();
    varOppen.current = ruta !== null;
  }, [ruta]);

  const oppna = () => {
    setFel(null);
    setRuta(klipp.length > 0 ? klipp : 'fragar');
  };
  const radera = async () => {
    setFel(null);
    setArbetar(true);
    const utfall = await raderaTagningen(id, dealer);
    if (utfall.lage === 'raderad') {
      // Rutan står kvar tills sidan utan tagningen har kommit. Adressen byts, så att Bakåt inte leder till det som är borta.
      lamnaBesked(ord.klar);
      return router.replace(tagningsadress({ dealer }));
    }
    setArbetar(false);
    if (utfall.lage === 'anvands') setRuta(utfall.klipp);
    else setFel(utfall.fel);
  };

  return (
    <details className="group min-w-0 border-t border-linje pt-2">
      <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-md pr-3 text-md font-medium text-svag hover:text-skrift [&::-webkit-details-marker]:hidden">
        {tagning.mer}
        <PilNer aria-hidden className="size-4 transition-transform duration-150 group-open:rotate-180" />
      </summary>
      <div className="pt-3 pb-1">
        <Knapp ref={knapp} slag="fara" onClick={oppna}>{ord.knapp}</Knapp>
      </div>
      <Bekrafta
        oppen={ruta === 'fragar'} rubrik={ord.rubrik} foljder={ord.foljder} knapp={ord.ja} slag="fara" arbetar={arbetar}
        fel={fel === null ? undefined : tagning.strecken.fel[fel]} onJa={() => void radera()} onAvbryt={() => setRuta(null)}
      />
      {ruta === null || ruta === 'fragar' ? null : (
        <Dialog oppen rubrik={ord.gickInte} rad={ord.anvands(ruta.length)} onStang={() => setRuta(null)} knappar={<Knapp onClick={() => setRuta(null)}>{ord.stang}</Knapp>}>
          <ul aria-label={ord.klippen} className="divide-y divide-linje rounded-md border border-linje px-3">
            {ruta.map((ett) => (
              <li key={ett.id} className="py-2 wrap-break-word">
                <p className="text-md font-medium">{tagning.ledet(ett)}</p>
                <p className="text-sm text-svag">{ord.klippet(ett.led)}</p>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
    </details>
  );
}
