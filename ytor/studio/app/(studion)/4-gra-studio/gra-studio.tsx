'use client';

import type { Dealerklipp } from '@scout/innehall-filmklipp/lagring';
import type { Niva, Uppspelare } from '@scout/visning-scen3d';
import { useSearchParams } from 'next/navigation';
import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Dealerkarta } from '../../../klippvalsrutter.ts';
import { filmdealernDelar, graStudio as ord, saknadtext } from '../../../texter/gra-studio.ts';
import type { Utbud } from '../../../utbud.ts';
import { harVal, lasValen, type Scenval, skrivValen } from '../../../valen.ts';
import type { Ruta } from '../3-rorelser/karta.ts';
import { useDockan } from './dockhallaren.ts';
import { type Egenlage, skapaEgenDocka } from './egen-docka.ts';
import { skapaEgetBord } from './eget-bord.ts';
import { type Filmunderlag, filmrader } from './filmhanden.ts';
import { Korten } from './korten.tsx';
import { dealernsKarta, handensBort } from './ledklipp.ts';
import { dealernsHandrader } from './handrader.ts';
import type { Handrad, Handval, Provhandval } from './handtyper.ts';
import { Kopiera } from './kopiera.tsx';
import { minns, senastValda } from './minnet.ts';
import { ProvaBord } from './prova-bord.tsx';
import { ProvaDocka } from './prova-docka.tsx';
import { ProvaFilm } from './prova-film.tsx';
import { Rundan } from './rundan.tsx';
import type { Saknadgrupp } from './saknas.ts';
import { Scen, VisaSom } from './scen.tsx';
import { medScenen } from './scenminnet.ts';
import { Spara } from './spara.tsx';
import { Handvalen, Spela } from './spela.tsx';
import { Tackning } from './tackning.tsx';
import { glesningen, matTakten } from './takt.ts';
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
  /** Filmdealrarnas klipp, och början på filernas adress. Null när filmerna inte går att nå. */
  filmer: Filmunderlag | null;
  rutor: readonly Ruta[];
  saknas: readonly Saknadgrupp[];
  /** Raderna som valet av rörelser läser. */
  rader: readonly Handrad[];
  /** Varje inlagd dealers klipp, med valen som är sparade nu. */
  kartor: readonly Dealerkarta[];
  /** Serverns färdiga händer. Den första är vald från början. */
  hander: readonly Provhandval[];
};

/** Inget av det här sparas eller följer med i länken. */
const HANDVAL: Omit<Handval, 'bort'> = { stega: false, halvFart: false, ljud: false };

/** Provhanden med kort till alla sju platser. Den visar flest av en filmdealers kort. */
const FULLT_BORD = 'fullt-bord';

/** Den valda filmdealerns egna klipp. Null utan dem. */
function dealernsFilm(filmer: Filmunderlag | null, vald: string): Filmunderlag | null {
  const klipp: readonly Dealerklipp[] = filmer?.klipp.filter(({ dealer }) => dealer === vald) ?? [];
  return filmer && klipp.length > 0 ? { ...filmer, klipp } : null;
}

/** Bilder per sekund för den egna dockan, mätt medan något rör sig. Null tills det finns ett tal för just det svaret och den nivån. */
function useTakten(svar: Egenlage['svar'], niva: Niva, ror: boolean): number | null {
  const [takt, setTakt] = useState<{ readonly svar: Egenlage['svar']; readonly niva: Niva; readonly bilder: number } | null>(null);
  useEffect(() => {
    if (!ror) return;
    return matTakten((bilder) => setTakt((fore) => (fore?.svar === svar && fore.niva === niva && fore.bilder === bilder ? fore : { svar, niva, bilder })), glesningen(niva));
  }, [svar, niva, ror]);
  return takt?.svar === svar && takt.niva === niva ? takt.bilder : null;
}

/** Steg 4: scenen och platserna runt den. Valen bor här och i adressen. Fliken minns dem bara till nästa besök. */
export function GraStudio({ utbud: nyttUtbud, bordsfil, dockfiler, filmer: nyaFilmer, rutor, saknas, rader: nyaRader, kartor, hander }: Sidans) {
  // Ett sparat val läser om sidan, och då är varje objekt ett nytt. Scenen och handen byggs om när deras byts, så de första gäller så
  // länge sidan är öppen. Bara valen i kartor följer med.
  const [{ utbud, filmer, rader: listans }] = useState({ utbud: nyttUtbud, filmer: nyaFilmer, rader: nyaRader });
  // Dockans klipp på korten de ligger på nu. Samma objekt så länge inget klipp har bytt kort.
  const [rader, setRader] = useState(listans);
  const dockans = dealernsHandrader(listans, dealernsKarta(kartor, 'docka')?.rader ?? [], rader);
  if (dockans !== rader) setRader(dockans);
  const fraga = useSearchParams();
  // Adressen läses en gång. Sedan är det valen här som skriver den.
  const [{ val, okant }, setLage] = useState(() => lasValen(fraga, utbud));
  const vantar = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [niva, setNiva] = useState<Niva>('dator');
  /** Scenen, från det att den är klar tills den stängs. En ny nivå är en ny scen. */
  const [uppspelare, setUppspelare] = useState<Uppspelare | null>(null);
  const dockaVald = val.dealer === 'docka';
  const [egna, setEgna] = useState(HANDVAL);
  const [hand, setHand] = useState(hander[0]!);
  // Ett nytt objekt är en ny dealer för den som håller i handen.
  const film = useMemo(() => dealernsFilm(filmer, val.dealer), [filmer, val.dealer]);
  const filmrad = useMemo(() => film && filmrader(film.klipp), [film]);
  const karta = dealernsKarta(kartor, val.dealer);
  // Det sparade gäller nästa hand. En filmdealers klipp ändras först när en ny version är låst.
  const handval: Handval = { ...egna, bort: handensBort({ karta, medFilm: film !== null, rader }) };
  const [egendocka] = useState(() => skapaEgenDocka({ dockfiler }));
  const egen = useSyncExternalStore(egendocka.vidAndring, egendocka.lage, egendocka.lage);
  const [egetbord] = useState(() => skapaEgetBord());
  const bordslaget = useSyncExternalStore(egetbord.vidAndring, egetbord.lage, egetbord.lage);
  /** En egen docka står framme men kan inte dela. Då går varken handen eller korten att spela, och den vanliga dockan tas bort. */
  const egenStilla = dockaVald && egen.framme && egen.docka === null;
  const dockan = useDockan({ uppspelare, dockfiler, vald: dockaVald && !egenStilla, egen: egen.docka, film, rader, val: handval });
  const ror = egen.svar?.besked === 'ror-sig' || dockan.hand.lage.slag === 'spelar' || dockan.lage.slag === 'spelar';
  const takt = useTakten(egen.svar, niva, egen.framme && ror);
  const nagonHarFilm = utbud.filmdealrar.some(({ id }) => dealernsFilm(filmer, id));
  const utanDealer = egenStilla ? ord.handenEgenDocka : dockaVald || film ? null : val.dealer !== 'film' ? ord.handenUtanKlipp : nagonHarFilm ? ord.handenValjFilmdealer : ord.handenFilm;
  const handens = { hallare: dockan.hand, hander, hand, medFilm: film !== null };
  const bytHandval = (nytt: Partial<typeof HANDVAL>) => setEgna({ ...egna, ...nytt });
  // Utan bordet finns ingen plats att visa dockan på.
  const harDockfiler = dockfiler !== null && bordsfil !== null;
  // Servern vet inte bredden och svarar som för en bred skärm.
  const bred = useSyncExternalStore(foljBredden, () => window.matchMedia(BRED).matches, () => true);

  useEffect(() => {
    egendocka.vidScen(uppspelare);
    egetbord.vidScen(uppspelare);
  }, [egendocka, egetbord, uppspelare]);
  // Film, en lämnad sida och Ta bort släpper filen. Den står aldrig i adressen, i minnet eller i en sparad scen.
  useEffect(() => {
    if (!dockaVald) egendocka.taBort();
  }, [egendocka, dockaVald]);
  useEffect(
    () => () => {
      egendocka.taBort();
      egetbord.taBort();
    },
    [egendocka, egetbord],
  );

  /** Filen är vald men har inte fått sitt svar än. En ny nivå ställer fram samma docka igen, och då börjar ingen hand. */
  const nyFil = useRef(false);
  const borja = useEffectEvent(() => dockan.hand.spela?.(hand));
  useEffect(() => {
    if (!nyFil.current || egen.laser || !egen.svar) return;
    nyFil.current = false;
    if (egen.svar.besked === 'delar' && egen.docka) borja();
  }, [egen]);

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

  const spela = <Spela {...handens} utanDealer={utanDealer} harBord={bordsfil !== null} />;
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
            omDockan={egen.framme ? ord.egenFramme : ord.underDealer(saknas.filter(({ kravs }) => kravs).map(saknadtext), harDockfiler)}
            omFilmdealern={filmrad ? filmdealernDelar(filmrad, hander.find(({ id }) => id === FULLT_BORD)?.namn) : ord.filmdealernsKlipp}
            provaDocka={
              <ProvaDocka
                lage={egen}
                bilderPerSekund={takt}
                harScen={uppspelare !== null}
                onValj={(fil) => {
                  nyFil.current = true;
                  void egendocka.valj(fil);
                }}
                onAvbryt={() => {
                  // Det förra svaret gäller igen, och är ingen ny docka.
                  nyFil.current = false;
                  egendocka.avbryt();
                }}
                onTaBort={egendocka.taBort}
              />
            }
            provaBord={
              <ProvaBord
                lage={bordslaget}
                harScen={uppspelare !== null}
                onValj={(fil) => void egetbord.valj(fil)}
                onAvbryt={() => egetbord.avbryt()}
                onTaBort={egetbord.taBort}
              />
            }
            // En film i taget på scenen: de egna klippen visas inte när dealern har sina.
            provaFilm={film ? null : <ProvaFilm uppspelare={uppspelare} />}
          />
          <Utfallt namn={ord.visaMer}>
            {utanDealer === null ? (
              <>
                <Handvalen {...handens} onHand={setHand} val={handval} onVal={bytHandval} />
                {/* Samma hand har samma led igen, så den öppna raden gäller ännu. En annan hand börjar med alla stängda. */}
                <Rundan
                  key={dockan.hand.lage.hand}
                  lage={dockan.hand.lage}
                  medFilm={film !== null}
                  rader={filmrad ?? rader}
                  karta={karta}
                />
              </>
            ) : null}
            <Korten rutor={rutor} dockan={dockan} dockaVald={dockaVald} harDockfiler={harDockfiler} hinder={egenStilla ? ord.handenEgenDocka : null} />
            <Tackning saknas={saknas} dockaVald={dockaVald} />
          </Utfallt>
          {bred ? null : omScenen}
        </div>
      </div>
    </div>
  );
}
