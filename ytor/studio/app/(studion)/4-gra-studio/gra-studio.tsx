'use client';

import type { Niva, Uppspelare } from '@scout/visning-scen3d';
import { useSearchParams } from 'next/navigation';
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';
import { graStudio as ord, saknadtext } from '../../../texter/gra-studio.ts';
import type { Utbud } from '../../../utbud.ts';
import { harVal, lasValen, type Scenval, skrivValen } from '../../../valen.ts';
import type { Ruta } from '../3-rorelser/karta.ts';
import { useDockan } from './dockhallaren.ts';
import { Korten } from './korten.tsx';
import { Kopiera } from './kopiera.tsx';
import { minns, senastValda } from './minnet.ts';
import { ProvaDocka } from './prova-docka.tsx';
import { ProvaFilm } from './prova-film.tsx';
import { Rundan } from './rundan.tsx';
import type { Saknadgrupp } from './saknas.ts';
import { Scen, VisaSom } from './scen.tsx';
import { Spela } from './spela.tsx';
import { Tackning } from './tackning.tsx';
import { Utfallt } from './utfallt.tsx';
import { Valj } from './valj.tsx';

/** Så länge väntar adressen medan någon drar i färgen. Webbläsaren slutar svara på för många ändringar i följd. */
const DRAR = 200;

/** Samma gräns som lg i klasserna. */
const BRED = '(min-width: 64rem)';
function foljBredden(andrad: () => void): () => void {
  const fraga = window.matchMedia(BRED);
  fraga.addEventListener('change', andrad);
  return () => fraga.removeEventListener('change', andrad);
}

/** `drar` är sant när fler ändringar kommer strax. Bilden ändras ändå direkt. */
export type Andra = (nytt: Partial<Scenval>, drar?: boolean) => void;

type Sidans = {
  utbud: Utbud;
  bordsfil: string | null;
  /** Början på adressen till dockan och rörelserna. */
  dockfiler: string | null;
  rutor: readonly Ruta[];
  saknas: readonly Saknadgrupp[];
};

/** Steg 4: scenen och platserna runt den. Valen bor här och i adressen. Fliken minns dem bara till nästa besök. */
export function GraStudio({ utbud, bordsfil, dockfiler, rutor, saknas }: Sidans) {
  const fraga = useSearchParams();
  // Adressen läses en gång. Sedan är det valen här som skriver den.
  const [{ val, okant }, setLage] = useState(() => lasValen(fraga, utbud));
  const vantar = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [niva, setNiva] = useState<Niva>('dator');
  /** Scenen, från det att den är klar tills den stängs. En ny nivå är en ny scen. */
  const [uppspelare, setUppspelare] = useState<Uppspelare | null>(null);
  const dockaVald = val.dealer === 'docka';
  const dockan = useDockan(uppspelare, dockfiler, dockaVald);
  // Utan bordet finns ingen plats att visa dockan på.
  const harDockfiler = dockfiler !== null && bordsfil !== null;
  // Servern vet inte bredden och svarar som för en bred skärm.
  const bred = useSyncExternalStore(foljBredden, () => window.matchMedia(BRED).matches, () => true);

  const visa = (nasta: Scenval, drar = false) => {
    setLage({ val: nasta, okant: false });
    minns(nasta);
    clearTimeout(vantar.current);
    const skriv = () => window.history.replaceState(null, '', skrivValen(nasta));
    if (drar) vantar.current = setTimeout(skriv, DRAR);
    else skriv();
  };
  const andra: Andra = (nytt, drar) => visa({ ...val, ...nytt }, drar);

  // Stegens länkar bär inga val. Den som kommer tillbaka utan val i adressen får sina senaste, och en länk med val går alltid
  // före. Det händer efter första bilden, för servern vet inte vad fliken minns.
  const oppnad = useEffectEvent(() => {
    if (harVal(fraga)) return minns(val);
    const senaste = senastValda(utbud);
    if (senaste) visa(senaste);
  });
  useEffect(() => {
    // Next tar emot en ny adress först när hela sidan är igång.
    vantar.current = setTimeout(() => oppnad());
    return () => clearTimeout(vantar.current);
  }, []);

  const omScenen = (
    <div className="flex min-w-0 flex-col gap-6">
      {bordsfil === null ? null : <VisaSom niva={niva} onByt={setNiva} />}
      <Kopiera val={val} />
      <Spela />
    </div>
  );
  return (
    <div className="flex min-w-0 flex-col gap-6">
      {okant ? (
        <output className="block rounded-lg border border-varning/40 bg-varning/10 px-4 py-3 text-md text-varning">{ord.okant}</output>
      ) : null}
      {/*
        Scenen följer med medan man väljer. På en smal skärm ligger den överst, ensam, och det andra i spalten står efter valen.
        Den flyttas på riktigt, så att Tab går som man ser. Det som får fokus hamnar inte bakom scenen.
      */}
      <div className="flex min-w-0 flex-col gap-8 max-lg:**:scroll-mt-[calc(45svh+4rem)] lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)]">
        <div className={`flex min-w-0 flex-col gap-6 lg:top-6 lg:self-start ${bordsfil === null ? '' : 'sticky max-lg:top-0 max-lg:z-10 max-lg:bg-bakgrund max-lg:py-2'}`}>
          <Scen val={val} utbud={utbud} bordsfil={bordsfil} niva={niva} vidScen={setUppspelare} />
          {bred ? omScenen : null}
        </div>
        <div className="flex min-w-0 flex-col gap-8">
          <Valj
            val={val}
            utbud={utbud}
            andra={andra}
            omDockan={ord.underDealer(saknas.filter(({ kravs }) => kravs).map(saknadtext), harDockfiler)}
            provaFilm={<ProvaFilm uppspelare={uppspelare} />}
          />
          <Utfallt namn={ord.visaMer}>
            <Korten rutor={rutor} dockan={dockan} dockaVald={dockaVald} harDockfiler={harDockfiler} />
            <Tackning saknas={saknas} dockaVald={dockaVald} />
            <Rundan />
            <ProvaDocka />
          </Utfallt>
          {bred ? null : omScenen}
        </div>
      </div>
    </div>
  );
}
