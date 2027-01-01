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
import type { Handrad, Handval, Provhandval } from './handtyper.ts';
import { Kopiera } from './kopiera.tsx';
import { minns, senastValda } from './minnet.ts';
import { ProvaDocka } from './prova-docka.tsx';
import { ProvaFilm } from './prova-film.tsx';
import { Rundan } from './rundan.tsx';
import type { Saknadgrupp } from './saknas.ts';
import { Scen, VisaSom } from './scen.tsx';
import { medScenen } from './scenminnet.ts';
import { Spara } from './spara.tsx';
import { Handvalen, Spela } from './spela.tsx';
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
  /** Raderna som valet av rörelser läser. */
  rader: readonly Handrad[];
  /** Serverns färdiga händer. Den första är vald från början. */
  hander: readonly Provhandval[];
};

/** Inget av det här sparas eller följer med i länken. */
const HANDVAL: Handval = { stega: false, halvFart: false, ljud: false, bort: new Set() };

/** Steg 4: scenen och platserna runt den. Valen bor här och i adressen. Fliken minns dem bara till nästa besök. */
export function GraStudio({ utbud, bordsfil, dockfiler, rutor, saknas, rader, hander }: Sidans) {
  const fraga = useSearchParams();
  // Adressen läses en gång. Sedan är det valen här som skriver den.
  const [{ val, okant }, setLage] = useState(() => lasValen(fraga, utbud));
  const vantar = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [niva, setNiva] = useState<Niva>('dator');
  /** Scenen, från det att den är klar tills den stängs. En ny nivå är en ny scen. */
  const [uppspelare, setUppspelare] = useState<Uppspelare | null>(null);
  const dockaVald = val.dealer === 'docka';
  const [handval, setHandval] = useState(HANDVAL);
  const [hand, setHand] = useState(hander[0]!);
  const dockan = useDockan(uppspelare, dockfiler, dockaVald, rader, handval);
  const handens = { hallare: dockan.hand, hander, hand };
  const bytHandval = (nytt: Partial<Handval>) => setHandval({ ...handval, ...nytt });
  // Utan bordet finns ingen plats att visa dockan på.
  const harDockfiler = dockfiler !== null && bordsfil !== null;
  // Servern vet inte bredden och svarar som för en bred skärm.
  const bred = useSyncExternalStore(foljBredden, () => window.matchMedia(BRED).matches, () => true);

  const visa = (nasta: Scenval, drar = false) => {
    setLage({ val: nasta, okant: false });
    minns(nasta);
    clearTimeout(vantar.current);
    const skriv = () => window.history.replaceState(null, '', medScenen(skrivValen(nasta)));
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

  const spela = <Spela {...handens} dockaVald={dockaVald} harBord={bordsfil !== null} />;
  const omScenen = (
    <div className="flex min-w-0 flex-col gap-6">
      {bordsfil === null ? null : <VisaSom niva={niva} onByt={setNiva} />}
      <Kopiera val={val} />
    </div>
  );
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Spara val={val} utbud={utbud} visa={visa} />
      {okant ? (
        <output className="block rounded-lg border border-varning/40 bg-varning/10 px-4 py-3 text-md text-varning">{ord.okant}</output>
      ) : null}
      {/*
        Scenen följer med medan man väljer. På en smal skärm ligger den överst, ensam, med Spela en hel hand direkt under, och det
        andra i spalten står efter valen.
        Den flyttas på riktigt, så att Tab går som man ser. Det som får fokus hamnar inte bakom scenen.
      */}
      <div className="flex min-w-0 flex-col gap-8 max-lg:**:scroll-mt-[calc(45svh+4rem)] lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)]">
        <div className={`flex min-w-0 flex-col gap-6 lg:top-6 lg:self-start ${bordsfil === null ? '' : 'sticky max-lg:top-0 max-lg:z-10 max-lg:bg-bakgrund max-lg:py-2'}`}>
          <Scen val={val} utbud={utbud} bordsfil={bordsfil} niva={niva} vidScen={setUppspelare} />
          {bred ? spela : null}
          {bred ? omScenen : null}
        </div>
        <div className="flex min-w-0 flex-col gap-8">
          {bred ? null : spela}
          <Valj
            val={val}
            utbud={utbud}
            andra={andra}
            omDockan={ord.underDealer(saknas.filter(({ kravs }) => kravs).map(saknadtext), harDockfiler)}
            provaFilm={<ProvaFilm uppspelare={uppspelare} />}
          />
          <Utfallt namn={ord.visaMer}>
            {dockaVald ? (
              <>
                <Handvalen {...handens} onHand={setHand} val={handval} onVal={bytHandval} />
                {/* Samma hand har samma led igen, så den öppna raden gäller ännu. En annan hand börjar med alla stängda. */}
                <Rundan key={dockan.hand.lage.hand} lage={dockan.hand.lage} rader={rader} bort={handval.bort} onBort={(bort) => bytHandval({ bort })} />
              </>
            ) : null}
            <Korten rutor={rutor} dockan={dockan} dockaVald={dockaVald} harDockfiler={harDockfiler} />
            <Tackning saknas={saknas} dockaVald={dockaVald} />
            <ProvaDocka />
          </Utfallt>
          {bred ? null : omScenen}
        </div>
      </div>
    </div>
  );
}
