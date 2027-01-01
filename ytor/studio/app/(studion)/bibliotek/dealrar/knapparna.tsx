'use client';

import { Bekrafta, Knapp } from '@scout/visning-utseende';
import { Varningsikon } from '@scout/visning-utseende/ikoner';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { createContext, type ReactNode, useContext, useEffect, useRef, useState, useSyncExternalStore, useTransition } from 'react';
import { dealrar as ord } from '../../../../texter/dealrar.ts';
import { type Dealerkort, type Hinder, raderingensFoljder } from './dealerkort.ts';
import { bytDealerlage, type Lagesfel, raderaDealern, type Raderingsfel } from './dealertryck.ts';

/** Servern ritar sidan som inte levande, och webbläsaren ritar om den när skripten är igång. */
const ingenAndring = () => () => {};
const useLevande = (): boolean => useSyncExternalStore(ingenAndring, () => true, () => false);

/** Läser om sidan på plats. Sant så länge det pågår. */
function useOmlasning(): [boolean, () => void] {
  const router = useRouter();
  const [laser, borja] = useTransition();
  return [laser, () => borja(() => router.refresh())];
}

const Beratta = createContext<(besked: string | null) => void>(() => {});

/**
 * Runt korten: raden som säger vad som hände. När kortet flyttar eller försvinner gör knappen som hade fokus det också. Då får raden
 * fokus. korten ändras när listorna har gjort det.
 */
export function Beskedet({ korten, children }: { korten: string; children: ReactNode }) {
  const [besked, setBesked] = useState<string | null>(null);
  const rad = useRef<HTMLOutputElement>(null);
  useEffect(() => {
    if (besked !== null && document.activeElement === document.body) rad.current?.focus();
  }, [besked, korten]);
  return (
    <Beratta value={setBesked}>
      {/* Finns från början, så att skärmläsaren läser det som kommer. Tom tar den ingen plats. */}
      <output ref={rad} tabIndex={-1} className="block text-md text-pretty wrap-anywhere text-godkant empty:absolute">
        {besked}
      </output>
      {children}
    </Beratta>
  );
}

/** Det som knappen gör, och sedan dealerns namn för skärmläsaren. */
const Knapptext = ({ gor, namn }: { gor: string; namn: string }) => (
  <span>
    {gor}
    <span className="sr-only"> {namn}</span>
  </span>
);

/** Ta ur listan eller Ta tillbaka. Har en utlagd scen dealern, eller är den den enda som går att lägga ut, frågar Ta ur först. */
export function Lagesknapp({ id, namn, lage, fragarForst, enda }: Pick<Dealerkort, 'id' | 'namn' | 'lage' | 'fragarForst' | 'enda'>) {
  const levande = useLevande();
  const beratta = useContext(Beratta);
  const [laserOm, lasOm] = useOmlasning();
  const [fragar, setFragar] = useState(false);
  const [skickar, setSkickar] = useState(false);
  const [fel, setFel] = useState<Lagesfel | null>(null);
  const urListan = lage === 'ur-listan';

  const byt = async () => {
    setFel(null);
    beratta(null);
    setSkickar(true);
    const felet = await bytDealerlage(id, !urListan);
    setSkickar(false);
    if (felet !== null) return setFel(felet);
    setFragar(false);
    beratta(urListan ? ord.tillbaka(namn) : ord.urListanNu(namn));
    lasOm();
  };
  const tryck = () => {
    if (urListan || !fragarForst) return void byt();
    setFel(null);
    setFragar(true);
  };
  const avbryt = () => {
    setFragar(false);
    setFel(null);
    if (fel === 'oklart') lasOm();
  };

  return (
    <>
      <Knapp disabled={!levande} laddar={(skickar && !fragar) || laserOm} onClick={tryck}>
        <Knapptext gor={urListan ? ord.taTillbaka : ord.taUr} namn={namn} />
      </Knapp>
      {fel === null || fragar ? null : (
        <p role="alert" className="order-last flex basis-full items-start gap-2 text-base text-pretty text-fel">
          <Varningsikon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0">{ord.lagesfel[fel]}</span>
        </p>
      )}
      <Bekrafta
        oppen={fragar}
        rubrik={ord.taUrFraga(namn)}
        foljder={enda ? [...ord.taUrFoljder, ord.endaDealern] : ord.taUrFoljder}
        knapp={ord.taUr}
        arbetar={skickar}
        fel={fel === null ? undefined : ord.lagesfel[fel]}
        onJa={() => void byt()}
        onAvbryt={avbryt}
      />
    </>
  );
}

/** Radera dealern. Rutan öppnas alltid. Finns ett hinder står det där, och då går knappen i rutan inte att trycka på. */
export function Raderaknapp({ id, namn, lage, hinder, utkast }: Pick<Dealerkort, 'id' | 'namn' | 'lage' | 'hinder' | 'utkast'>) {
  const levande = useLevande();
  const beratta = useContext(Beratta);
  const [laserOm, lasOm] = useOmlasning();
  const [oppen, setOppen] = useState(false);
  const [skickar, setSkickar] = useState(false);
  const [fel, setFel] = useState<Raderingsfel | null>(null);

  const radera = async () => {
    setFel(null);
    beratta(null);
    setSkickar(true);
    const utfall = await raderaDealern(id);
    setSkickar(false);
    if (utfall.lage === 'raderad') {
      setOppen(false);
      beratta(ord.radera.raderad(namn, utfall.filer));
      return lasOm();
    }
    setFel(utfall.fel);
    // Sidan var gammal. Omläst visar rutan vad som har dealern nu.
    if (utfall.fel === 'anvands' || utfall.fel === 'person') lasOm();
  };
  const avbryt = () => {
    setOppen(false);
    setFel(null);
    // Ingen vet om den är raderad, så listan får säga det.
    if (fel === 'oklart') lasOm();
  };

  return (
    <>
      <Knapp slag="tyst" disabled={!levande} laddar={!oppen && laserOm} onClick={() => setOppen(true)}>
        <Knapptext gor={ord.radera.knapp} namn={namn} />
      </Knapp>
      <Bekrafta
        oppen={oppen}
        rubrik={ord.radera.rubrik(namn)}
        foljder={raderingensFoljder(hinder, utkast)}
        knapp={ord.radera.ja}
        slag="fara"
        arbetar={skickar || (oppen && laserOm)}
        stoppad={hinder !== null}
        fel={fel === null ? undefined : ord.radera.fel[fel]}
        onJa={() => void radera()}
        onAvbryt={avbryt}
      >
        {hinder?.slag === 'scener' ? <Anvands hinder={hinder} iListan={lage !== 'ur-listan'} nytt={fel !== null} /> : null}
      </Bekrafta>
    </>
  );
}

/** Spelen och scenerna som har dealern. nytt: de kom medan rutan var öppen. Då låses knappen som hade fokus, och listan får det. */
function Anvands({ hinder: { scener, spel }, iListan, nytt }: { hinder: Extract<Hinder, { slag: 'scener' }>; iListan: boolean; nytt: boolean }) {
  const rutan = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (nytt) rutan.current?.focus();
  }, [nytt]);
  return (
    <div ref={rutan} tabIndex={-1} className="flex flex-col gap-3">
      {spel.length === 0 ? null : (
        <Namnlista rubrik={ord.radera.spel} rader={spel.map(({ id, namn, bolag }) => ({ id, namn, hos: bolag }))} />
      )}
      <Namnlista rubrik={ord.radera.scener} rader={scener} />
      {iListan ? <p className="text-md font-medium">{ord.radera.iStallet}</p> : null}
    </div>
  );
}

function Namnlista({ rubrik, rader }: { rubrik: string; rader: readonly { id: string; namn: string; hos?: string }[] }) {
  return (
    <div className="rounded-md border border-linje p-3 text-base">
      <h3 className="font-medium">{rubrik}</h3>
      <ul aria-label={rubrik} className="mt-1 flex flex-col gap-1">
        {rader.map(({ id, namn, hos }) => (
          <li key={id} className="min-w-0 wrap-anywhere">
            {namn}
            {hos === undefined ? null : <span className="text-svag">, {hos}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Dealerns egen bild. Går den inte att hämta ritas children i stället. */
export function Egenbild({ adress, children }: { adress: string; children: ReactNode }) {
  const [borta, setBorta] = useState(false);
  // unoptimized: webbläsaren hämtar bilden själv, med kontots kaka.
  return borta ? children : <Image src={adress} alt="" width={640} height={360} unoptimized onError={() => setBorta(true)} />;
}
