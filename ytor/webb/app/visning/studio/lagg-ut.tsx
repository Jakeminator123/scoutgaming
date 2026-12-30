'use client';

import { Knapp, Lankknapp } from '@scout/visning-utseende';
import { PilHoger } from '@scout/visning-utseende/ikoner';
import { useState } from 'react';
import { exempel } from '../../../texter/visning/exempel.ts';
import { studio } from '../../../texter/visning/studio.ts';
import { nyttSpelAdress, scennamn, visatBolag } from '../scen.ts';
import { Bockruta } from './bockruta.tsx';
import { TVA_SPALTER, useScen } from './meny.tsx';
import { Scenkort } from './scenkort.tsx';
import { stegadress } from './steg.ts';

const { laggUt: ord } = studio;

/** Steg 5: välj bolag och lägg ut. Bara scenen: namn, språk och gräns för spelet är bolagets. */
export function LaggUt() {
  const scen = useScen();
  const [valda, valj] = useState<readonly string[]>([exempel.bolag[0].id]);
  const [lage, bytLage] = useState<'val' | 'saknas' | 'klart'>('val');
  const namn = scennamn(scen);
  const bolagen = exempel.bolag.filter(({ id }) => valda.includes(id));
  const visat = visatBolag(bolagen);
  return (
    <div className={TVA_SPALTER}>
      <div className="flex min-w-0 flex-col items-start gap-1 self-start">
        <Scenkort scen={scen} />
        {lage === 'klart' ? null : (
          <Lankknapp href={stegadress('4-gra-studio', scen)} slag="tyst" className="-ml-4">
            {ord.andra}
          </Lankknapp>
        )}
      </div>
      {lage === 'klart' ? (
        <div className="flex min-w-0 flex-col items-start gap-4">
          {/* Knappen som hade fokus är borta, så rubriken tar över det och läses upp. */}
          <h2 tabIndex={-1} ref={(rubrik) => rubrik?.focus()} className="text-2xl outline-none">
            {ord.klart}
          </h2>
          <p className="text-lg text-pretty">{ord.klartRad(namn, new Intl.ListFormat('sv').format(bolagen.map((bolag) => bolag.namn)))}</p>
          <p className="text-md text-svag">{ord.sedan}</p>
          <Lankknapp href={nyttSpelAdress(scen, visat)} slag="primar" storlek="stor" ikonEfter={<PilHoger aria-hidden />} className="w-full sm:w-auto">
            {ord.vidare(visat.namn)}
          </Lankknapp>
          <Knapp slag="tyst" onClick={() => bytLage('val')} className="w-full sm:w-auto">
            {ord.igen}
          </Knapp>
        </div>
      ) : (
        <div className="flex min-w-0 flex-col gap-6">
          <fieldset className="min-w-0">
            <legend className="mb-2 text-base font-medium">{ord.bolag}</legend>
            <div className="flex flex-col gap-2">
              {exempel.bolag.map((bolag) => (
                <Bockruta
                  key={bolag.id}
                  namn={bolag.namn}
                  vald={valda.includes(bolag.id)}
                  onByt={(ja) => {
                    valj(ja ? [...valda, bolag.id] : valda.filter((id) => id !== bolag.id));
                    bytLage('val');
                  }}
                />
              ))}
            </div>
          </fieldset>
          <div className="flex flex-col gap-3">
            <Knapp slag="primar" storlek="stor" className="w-full sm:w-auto" onClick={() => bytLage(bolagen.length === 0 ? 'saknas' : 'klart')}>
              {ord.knapp}
            </Knapp>
            <output className="text-base text-varning">{lage === 'saknas' ? ord.saknas : null}</output>
          </div>
        </div>
      )}
    </div>
  );
}
