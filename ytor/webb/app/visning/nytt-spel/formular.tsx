'use client';

import { Bekrafta, Bildkort, Bildval, Falt, Knapp, Segment, Sida } from '@scout/visning-utseende';
import { antal } from '@scout/visning-utseende/belopp';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { type SyntheticEvent, useEffect, useRef, useState } from 'react';
import { useOsparat } from '../../../delar/osparat.ts';
import { Scenbild } from '../../../delar/scenbild.tsx';
import type { Exempelscen } from '../../../texter/visning/exempel.ts';
import { nyttSpel as ord } from '../../../texter/visning/nytt-spel.ts';
import { andrat, bytScen, forval, GRANSER, namnfel } from './spelval.ts';

const SPRAK = (['sv', 'en'] as const).map((varde) => ({ varde, namn: ord.sprak[varde] }));
const gransrad = (grans: keyof typeof GRANSER) => ord.grans.fran(antal(GRANSER[grans].minst), antal(GRANSER[grans].mest));
const NIVAER = (['lag', 'mellan', 'hog'] as const).map((varde) => ({ varde, namn: ord.grans[varde], rad: gransrad(varde) }));

/** Fyra val med förval, och kortet som spelaren får se. Publicera visar det färdiga spelet, men sparar inget. */
export function Formular({ scener, bolag }: { scener: readonly [Exempelscen, ...Exempelscen[]]; bolag: string }) {
  const [val, setVal] = useState(() => forval(scener));
  const [sparat, setSparat] = useState(val);
  const [fel, setFel] = useState(false);
  const [klart, setKlart] = useState(false);
  const rubrik = useRef<HTMLSpanElement>(null);
  const namnfalt = useRef<HTMLInputElement>(null);
  const bytt = useRef(false);
  const { fragar, lamna, stanna } = useOsparat(andrat(val, sparat));
  const scen = scener.find(({ id }) => id === val.scen) ?? scener[0];

  // Sidan byter innehåll utan att laddas om. Då flyttas fokus till rubriken, som också rullar upp sidan.
  useEffect(() => {
    if (bytt.current) rubrik.current?.focus();
    bytt.current = false;
  }, [klart]);

  function visa(fardigt: boolean) {
    bytt.current = true;
    setKlart(fardigt);
  }

  function publicera(handelse: SyntheticEvent) {
    handelse.preventDefault();
    if (namnfel(val.namn)) {
      setFel(true);
      namnfalt.current?.focus();
    } else {
      setSparat(val);
      visa(true);
    }
  }

  const lobbykort = (
    <Bildkort
      bild={<Scenbild bakgrund={scen.bakgrund} bord={scen.bord} dealer={scen.dealer} className="h-auto w-full" />}
      rubrik={val.namn.trim() || ord.lobbyn.utanNamn}
      rad={ord.lobbyn.rad(ord.sprak[val.sprak], gransrad(val.grans))}
      lage={{ ord: ord.lobbyn.oppet, ton: 'godkant' }}
    />
  );
  const rubriktext = (text: string) => (
    <span ref={rubrik} tabIndex={-1} className="scroll-mt-6">
      {text}
    </span>
  );

  if (klart) {
    return (
      <Sida rubrik={rubriktext(ord.klart.rubrik)} ingress={ord.klart.ingress(bolag)} className="gap-8">
        <div className="max-w-md">{lobbykort}</div>
        <div className="flex flex-wrap gap-3">
          <Knapp
            slag="primar"
            onClick={() => {
              const nytt = forval(scener);
              setVal(nytt);
              setSparat(nytt);
              visa(false);
            }}
            className="max-sm:w-full"
          >
            {ord.klart.nytt}
          </Knapp>
          <Knapp onClick={() => visa(false)} className="max-sm:w-full">
            {ord.klart.andra}
          </Knapp>
        </div>
      </Sida>
    );
  }
  return (
    <Sida rubrik={rubriktext(ord.rubrik)} ingress={ord.ingress(bolag)} className="gap-8">
      <form noValidate onSubmit={publicera} className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-12">
        <div className="grid min-w-0 content-start gap-10">
          <fieldset className="min-w-0">
            <legend className="font-rubrik text-xl font-medium">{ord.scen.rubrik}</legend>
            <p className="mt-1 mb-4 text-base text-svag">{ord.scen.rad}</p>
            <div className={klassnamn('grid gap-4 sm:grid-cols-2', scener.length === 3 && 'sm:grid-cols-3')}>
              {scener.map((en) => (
                <Bildval
                  key={en.id}
                  grupp="scen"
                  bild={<Scenbild bakgrund={en.bakgrund} bord={en.bord} dealer={en.dealer} className="h-auto w-full" />}
                  rubrik={en.namn}
                  rad={en.dealer}
                  vald={en.id === scen.id}
                  onVal={() => {
                    setVal(bytScen(val, en, scener));
                    setFel(false);
                  }}
                />
              ))}
            </div>
          </fieldset>
          <section className="grid min-w-0 gap-6">
            <h2 className="text-xl">{ord.uppgifter}</h2>
            <Falt
              ref={namnfalt}
              etikett={ord.namn.etikett}
              value={val.namn}
              maxLength={40}
              autoComplete="off"
              onChange={({ target }) => {
                setVal({ ...val, namn: target.value });
                setFel(false);
              }}
              fel={fel ? ord.namn.saknas : undefined}
            />
            <Segment etikett={ord.sprak.etikett} val={SPRAK} valt={val.sprak} onByt={(sprak) => setVal({ ...val, sprak })} />
            <Segment etikett={ord.grans.etikett} val={NIVAER} valt={val.grans} onByt={(grans) => setVal({ ...val, grans })} />
          </section>
        </div>
        <aside className="grid min-w-0 content-start gap-4 lg:sticky lg:top-6 lg:self-start">
          <h2 className="text-xl">{ord.lobbyn.rubrik}</h2>
          {lobbykort}
          <Knapp type="submit" slag="primar" storlek="stor" className="w-full">
            {ord.publicera}
          </Knapp>
        </aside>
      </form>
      <Bekrafta
        oppen={fragar}
        slag="fara"
        rubrik={ord.lamna.rubrik}
        foljder={[ord.lamna.foljd]}
        knapp={ord.lamna.knapp}
        avbryt={ord.lamna.stanna}
        onJa={lamna}
        onAvbryt={stanna}
      />
    </Sida>
  );
}
