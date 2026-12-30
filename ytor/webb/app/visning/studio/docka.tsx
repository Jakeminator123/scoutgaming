'use client';

import { Bekrafta, Falt, Knapp, Lankknapp, Segment, useKvitto } from '@scout/visning-utseende';
import { useState } from 'react';
import { studio } from '../../../texter/visning/studio.ts';
import { Bockruta } from './bockruta.tsx';
import { Bygge } from './bygge.tsx';
import { Dockbild, Nasta, Skarmen } from './dockbild.tsx';
import { Kop } from './kop.tsx';
import { TVA_SPALTER, useScen, Vidare } from './meny.tsx';
import { useSkapa } from './minne.tsx';
import { DELAR, type Hand, stegFor, stopp } from './skapa.ts';
import { stegadress } from './steg.ts';

const { docka } = studio;
const { granska: ord } = docka;
const HANDER: readonly Hand[] = ['liten', 'mellan', 'stor'];

/** Tre närbilder bockas av. En annan hand är en annan docka, så då börjar granskningen om. */
function Granska() {
  const [lage, stega] = useSkapa();
  const visaKvitto = useKvitto();
  const [fragar, fraga] = useState(false);
  return (
    <Skarmen rubrik={ord.rubrik} rad={ord.rad} onTillbaka={lage.satt === 'docka' ? () => stega({ gor: 'tillbaka' }) : undefined}>
      <ul className="grid gap-4 md:grid-cols-3">
        {DELAR.map((del) => (
          <li key={del} className="flex min-w-0 flex-col gap-2">
            <Dockbild utsnitt={del} hand={lage.hand} className="block aspect-video w-full rounded-lg border border-linje md:aspect-4/3" />
            <Bockruta vald={lage.bockar[del]} onByt={(ja) => stega({ gor: 'bocka', del, ja })} namn={docka.delar[del].namn} rad={docka.delar[del].rad} />
          </li>
        ))}
      </ul>
      <div className="grid items-start gap-6 md:grid-cols-2">
        <div className="min-w-0">
          <Segment etikett={ord.hand} val={HANDER.map((hand) => ({ varde: hand, namn: ord.hander[hand] }))} valt={lage.hand} onByt={(hand) => stega({ gor: 'hand', hand })} />
          <p className="mt-2 text-sm text-svag">{ord.handRad}</p>
        </div>
        <Falt etikett={ord.namn} value={lage.namn} maxLength={24} autoComplete="off" onChange={(handelse) => stega({ gor: 'namn', namn: handelse.target.value })} />
      </div>
      <div className="flex flex-col items-start gap-x-3 sm:flex-row *:max-sm:w-full">
        <Nasta stoppad={stopp(lage)} onTryck={() => stega({ gor: 'vidare' })}>
          {ord.godkann}
        </Nasta>
        <Knapp className="min-h-13" onClick={() => fraga(true)}>
          {ord.godkannInte}
        </Knapp>
        <Knapp slag="tyst" className="min-h-13" onClick={() => stega({ gor: 'bygg-om' })}>
          {ord.byggOm}
        </Knapp>
      </div>
      <Bekrafta
        oppen={fragar}
        rubrik={ord.inteFraga(lage.namn)}
        foljder={ord.inteFoljder}
        slag="fara"
        knapp={ord.godkannInte}
        avbryt={ord.inteAvbryt}
        onAvbryt={() => fraga(false)}
        onJa={() => {
          fraga(false);
          stega({ gor: 'godkann-inte' });
          visaKvitto({ sak: 'arbete', text: ord.inteGodkand(lage.namn) });
        }}
      />
    </Skarmen>
  );
}

function Klar() {
  const [{ namn, hand }, stega] = useSkapa();
  return (
    <div className={TVA_SPALTER}>
      <Dockbild hand={hand} namn={docka.bild} className="block aspect-4/3 w-full self-start rounded-xl border border-linje" />
      <Skarmen rubrik={docka.klar.rubrik(namn)} rad={docka.klar.rad}>
        <div className="flex flex-wrap gap-3">
          <Vidare till="3-rorelser">{docka.klar.vidare}</Vidare>
          <Knapp className="min-h-13 max-sm:w-full" onClick={() => stega({ gor: 'vidare' })}>
            {docka.klar.tillDealrarna}
          </Knapp>
        </div>
      </Skarmen>
    </div>
  );
}

/** Steg 2 öppnat mitt i steg 1. Det man har lämnat ligger kvar. */
function InteKlar() {
  const scen = useScen();
  return (
    <Skarmen rubrik={docka.inteKlar.rubrik} rad={docka.inteKlar.rad}>
      <div>
        <Lankknapp href={stegadress('1-input', scen)} slag="primar" storlek="stor" className="w-full sm:w-auto">
          {docka.inteKlar.tillbaka}
        </Lankknapp>
      </div>
    </Skarmen>
  );
}

/** Steg 2: från köpet till en godkänd dealer. */
export function Docka() {
  const [{ skarm }] = useSkapa();
  if (stegFor(skarm) === '1-input') return <InteKlar />;
  if (skarm === 'kop-bilder' || skarm === 'kop-figur') return <Kop vad={skarm} />;
  if (skarm === 'granska') return <Granska />;
  if (skarm === 'klar') return <Klar />;
  return <Bygge />;
}
