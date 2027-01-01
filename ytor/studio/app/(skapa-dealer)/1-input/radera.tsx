'use client';

import type { Kortlage, Personkort as Person, Raderingsspel } from '@scout/innehall-personer/format';
import { Bekrafta, Falt, Knapp, Marke } from '@scout/visning-utseende';
import { type SyntheticEvent, useEffect, useRef, useState } from 'react';
import type { Jobbuppgift } from '../../../delar/jobblage.ts';
import { Jobbrad } from '../../../delar/jobbrad.tsx';
import type { Foljdsvar } from '../../../personrutter.ts';
import { personer } from '../../../texter/personer.ts';
import { arRattNamn, foljdrader, forloppsrader, kanHaBorjat, type Raderingsfel, type Raderingsvag, skapaRadering } from './raderingen.ts';

const ord = personer.radera;

type Radering = ReturnType<typeof skapaRadering>;
/** Det som rutan öppnas med. Gick följden inte att läsa står bara felet där, och inget går att radera. */
type Forst = { vag: Raderingsvag; svar: Foljdsvar | null; fel: Raderingsfel | null };

/**
 * Raderingen på personens kort: knapparna och rutan, och sedan förloppet. jobb är det senaste försöket, null innan någon har
 * tryckt. onBorjat får jobbet när servern har sagt ja, och onAndrat läser om sidan. onOkand ropas när ingen vet om raderingen
 * började. Så länge okand är sant läses sidan om när rutan stängs.
 */
export function Radering({ person, lage, jobb, taTillbaka, beskrivs, levande, okand, onOkand, onBorjat, onAndrat }: {
  person: Person;
  lage: Exclude<Kortlage, 'raderad'>;
  jobb: Jobbuppgift | null;
  taTillbaka: boolean;
  beskrivs: string;
  levande: boolean;
  okand: boolean;
  onOkand(): void;
  onBorjat(jobb: Jobbuppgift): void;
  onAndrat(): void;
}) {
  const [radering] = useState(() => skapaRadering(person.id));
  const [laser, setLaser] = useState<Raderingsvag | null>(null);
  const [forst, setForst] = useState<Forst | null>(null);

  // Rutan öppnas när följden är läst. Då läser skärmläsaren upp allt på en gång, och inget flyttar sig under fingret.
  const oppna = async (vag: Raderingsvag) => {
    if (laser !== null) return;
    setLaser(vag);
    const utfall = await radering.las();
    setLaser(null);
    if (utfall.lage === 'raderad') return onAndrat();
    setForst(utfall.lage === 'last' ? { vag, svar: utfall.svar, fel: null } : { vag, svar: null, fel: utfall.fel });
  };
  const stangMed = (gor: () => void) => () => {
    setForst(null);
    gor();
  };
  const knapp = (vag: Raderingsvag, namn: string) => (
    <Knapp disabled={!levande} laddar={laser === vag} aria-describedby={beskrivs} onClick={() => void oppna(vag)}>
      {namn}
    </Knapp>
  );

  return (
    <>
      {lage === 'raderas' ? (
        jobb === null ? null : (
          <Jobbrad jobb={jobb} rubrik={ord.forlopp} rader={forloppsrader} igen={() => void oppna('radera')} onKlar={onAndrat} />
        )
      ) : (
        <div className="flex flex-wrap gap-2 border-t border-linje pt-3">
          {taTillbaka ? knapp('samtycket', ord.samtycket) : null}
          {knapp('radera', ord.knapp)}
        </div>
      )}
      {forst === null ? null : (
        <Raderingsruta
          person={person}
          radering={radering}
          forst={forst}
          onStang={stangMed(() => okand && onAndrat())}
          onOkand={onOkand}
          onBorjat={(nytt) => stangMed(() => onBorjat(nytt))()}
          onLasOm={stangMed(onAndrat)}
        />
      )}
    </>
  );
}

/** Vad som försvinner, och fältet där personens namn skrivs. Finns bara medan den är öppen. */
function Raderingsruta({ person, radering, forst, onStang, onOkand, onBorjat, onLasOm }: {
  person: Person;
  radering: Radering;
  forst: Forst;
  onStang(): void;
  onOkand(): void;
  onBorjat(jobb: Jobbuppgift): void;
  /** Stänger rutan och läser om sidan: personen är redan raderad. */
  onLasOm(): void;
}) {
  const namn = person.namn ?? '';
  const [svar, setSvar] = useState(forst.svar);
  const [fel, setFel] = useState(forst.fel);
  const [skrivet, setSkrivet] = useState('');
  const [arbetar, setArbetar] = useState(false);
  const falt = useRef<HTMLInputElement>(null);
  const ratt = svar !== null && arRattNamn(skrivet, namn);

  // Felet står vid knapparna, som då täcker mer av en liten skärm. Fältet ska synas, eller raderna när de ska läsas igen.
  useEffect(() => {
    if (fel !== 'namnet' && fel !== 'andrad') return;
    falt.current?.focus({ preventScroll: true });
    if (fel === 'namnet') falt.current?.scrollIntoView({ block: 'center' });
    else falt.current?.closest('[role="alertdialog"]')?.scrollTo({ top: 0 });
  }, [fel]);

  const radera = async () => {
    if (svar === null) return;
    if (!ratt) return setFel('namnet');
    setFel(null);
    setArbetar(true);
    const utfall = await radering.radera(skrivet, svar.foljd.kvitto);
    if (utfall.lage === 'pagar') return;
    if (utfall.lage === 'borjad') return onBorjat(utfall.jobb);
    if (utfall.lage === 'raderad') return onLasOm();
    let felet = utfall.fel;
    if (felet === 'andrad') {
      // Namnet skrivs en gång till, så att ingen raderar något annat än det som står i rutan nu.
      setSkrivet('');
      const nytt = await radering.las();
      if (nytt.lage === 'raderad') return onLasOm();
      if (nytt.lage === 'last') setSvar(nytt.svar);
      else felet = nytt.fel;
    }
    if (kanHaBorjat(felet)) onOkand();
    setFel(felet);
    setArbetar(false);
  };
  const skicka = (handelse: SyntheticEvent) => {
    handelse.preventDefault();
    if (!arbetar) void radera();
  };

  return (
    <Bekrafta
      oppen
      rubrik={forst.vag === 'samtycket' ? ord.samtycketRubrik(namn) : ord.rubrik(namn)}
      foljder={foljdrader(svar, forst.vag, person.id)}
      knapp={ord.ja}
      slag="fara"
      arbetar={arbetar}
      stoppad={!ratt && !arbetar}
      fel={fel === null ? undefined : ord.fel[fel]}
      onJa={() => void radera()}
      onAvbryt={onStang}
    >
      {svar === null ? null : (
        <>
          <Spelen bolag={svar.spel.bolag} />
          <p className="text-md font-medium">{ord.slutgiltigt}</p>
          {/* Fältet har inget name: då kan namnet aldrig hamna i sidans adress. */}
          <form noValidate onSubmit={skicka}>
            <Falt
              ref={falt}
              etikett={ord.falt}
              hjalp={ord.hjalp}
              aria-invalid={fel === 'namnet'}
              value={skrivet}
              onChange={({ target }) => {
                setSkrivet(target.value);
                setFel(null);
              }}
              readOnly={arbetar}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              required
            />
          </form>
        </>
      )}
    </Bekrafta>
  );
}

/** Namnen på spelen som byter namn, hos Scout först och sedan hos varje bolag. */
function Spelen({ bolag }: { bolag: Raderingsspel['bolag'] }) {
  if (bolag.length === 0) return null;
  return (
    <ul aria-label={ord.spelen} className="flex flex-col gap-3 rounded-md border border-linje p-3 text-base">
      {bolag.map(({ id, namn, spel }) => (
        <li key={id} className="min-w-0">
          <p className="font-medium wrap-anywhere">{namn}</p>
          <ul className="mt-1 flex flex-col gap-1 text-svag">
            {spel.map((ett) => (
              <li key={ett.id} className="flex items-start justify-between gap-3">
                <span className="min-w-0 wrap-anywhere">{ett.namn}</span>
                {ett.visas ? <Marke>{ord.pausasMarke}</Marke> : null}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
