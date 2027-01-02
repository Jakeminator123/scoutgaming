'use client';

import { Bekrafta, Falt, Knapp } from '@scout/visning-utseende';
import { useRef, useState } from 'react';
import { RADORD } from '../../delar/arbetsrad.tsx';
import { felmening } from '../../delar/felmening.ts';
import { oklart } from '../../texter/chef/bolag.ts';
import { spelaren } from '../../texter/chef/konton.ts';
import { bolagsandringsfel, hinder as hinderord, kvar as kvarord, spelfel, taBort as ord } from '../../texter/chef/kontroll.ts';
import { lasOm, useKnapplas } from './bolag/[bolag]/knapplas.tsx';
import type { Kvar } from './bolag/hinder.ts';
import { farTaBort, PROVAR, type Provsvar, skapaBorttagning } from './borttagning.ts';

type Val = {
  /** Bolagets adress. */
  bolag: string;
  /** Namnet på det som tas bort. */
  namn: string;
  /** Spelets id. Utan det tas bolaget bort. */
  spel?: string;
};

const mening = { spel: felmening(spelfel), bolag: felmening(bolagsandringsfel) };

/**
 * Tar bort ett spel eller ett bolag. Servern kontrollerar när rutan öppnas, och rutan visar följden eller det som hindrar.
 * Sedan skriver chefen namnet. Rutan försöker aldrig igen av sig själv.
 */
export function TaBort({ bolag, namn, spel }: Val) {
  const slag = spel === undefined ? 'bolag' : 'spel';
  const { levande, last, lasAlla } = useKnapplas();
  const [oppen, setOppen] = useState(false);
  const [lage, setLage] = useState(PROVAR);
  const [skrivet, setSkrivet] = useState('');
  const [brist, setBrist] = useState(false);
  const falt = useRef<HTMLInputElement>(null);
  const [borttagning] = useState(() => skapaBorttagning({
    vag: `/api/chef/bolag/${bolag}${spel === undefined ? '' : '/spel'}`,
    mal: spel === undefined ? {} : { spel },
    visa: (nu) => {
      setLage(nu);
      // Följden är ny, så namnet ska skrivas igen.
      if (nu.igen) setSkrivet('');
      if (nu.last) lasAlla();
    },
    // Bolagets egna sidor finns inte längre.
    klar: spel === undefined ? () => location.replace('/chef/bolag') : lasOm,
  }));

  const { steg, arbetar, igen } = lage;
  const svar = steg.slag === 'fraga' && !last ? steg.svar : null;
  const hindrat = svar !== null && svar.hinder !== null;
  const fel = last ? oklart.besked : steg.slag === 'fel' ? mening[slag]({ kod: steg.kod }) : undefined;

  function oppna() {
    setSkrivet('');
    setBrist(false);
    setOppen(true);
    if (!last) void borttagning.prova();
  }

  function ja() {
    if (fel) return lasOm();
    const ratt = farTaBort(steg, skrivet);
    setBrist(!ratt);
    if (ratt) void borttagning.taBort(skrivet);
    else falt.current?.focus();
  }

  return (
    <>
      <Knapp slag="tyst" className={RADORD} aria-label={spel === undefined ? undefined : `${ord.spel.knapp} ${namn}`} disabled={!levande} onClick={oppna}>
        {ord[slag].knapp}
      </Knapp>
      <Bekrafta
        oppen={oppen}
        rubrik={ord.rubrik(namn)}
        foljder={svar && !hindrat ? foljder(slag, svar) : []}
        knapp={fel ? oklart.knapp : ord[slag].knapp}
        slag={fel ? 'primar' : 'fara'}
        arbetar={arbetar}
        // Under en ny kontroll efter ett tryck arbetar knappen i stället, så att den behåller fokus.
        stoppad={!fel && !arbetar && (svar === null || hindrat)}
        fel={fel}
        onJa={ja}
        onAvbryt={() => setOppen(false)}
      >
        {/* Finns från början, så att skärmläsaren hör när texten byts. */}
        <output className="block text-md text-pretty text-svag">
          {fel ? null : svar === null ? ord.provar : svar.hinder !== null ? hinderord[svar.hinder] : igen ? ord.igen : null}
        </output>
        {svar?.kvar ? <Spelarna kvar={svar.kvar} /> : null}
        {svar && !hindrat ? (
          <Falt
            ref={falt}
            etikett={ord.falt[slag]}
            hjalp={<span className="whitespace-pre-wrap wrap-anywhere">{ord.falt.hjalp(svar.namn)}</span>}
            fel={brist ? ord.falt.fel : undefined}
            value={skrivet}
            onChange={({ target }) => {
              setSkrivet(target.value);
              setBrist(false);
            }}
            readOnly={arbetar}
            autoComplete="off"
            spellCheck={false}
            required
          />
        ) : null}
      </Bekrafta>
    </>
  );
}

/** Spelarna som hindrar borttagningen. Varje namn leder till sidan där kontot stängs. */
function Spelarna({ kvar: { antal, fler, spelare } }: { kvar: Kvar }) {
  if (spelare.length === 0) return <p className="text-md text-pretty">{kvarord.olasta}</p>;
  return (
    <div>
      <p className="text-md font-medium">
        {kvarord.antal(antal, fler)}
        {antal > spelare.length ? ` ${kvarord.forsta(spelare.length)}` : null}
      </p>
      <ul aria-label={kvarord.lista} className="mt-1">
        {spelare.map(({ id, namn }) => (
          <li key={id}>
            <a href={`/chef/konton/${id}`} className="inline-flex min-h-11 max-w-full items-center rounded-md text-md underline underline-offset-4 wrap-anywhere hover:text-accent">
              {namn ?? spelaren.olastNamn}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function foljder(slag: 'spel' | 'bolag', { oppet, spelen }: Provsvar): readonly string[] {
  if (slag === 'spel') return [...(oppet ? ord.spel.oppet : []), ...ord.spel.alltid];
  const [forst, ...resten] = ord.bolag.alltid;
  return [forst, ...(spelen.length > 0 ? [ord.bolag.spelen(spelen)] : []), ...resten];
}
