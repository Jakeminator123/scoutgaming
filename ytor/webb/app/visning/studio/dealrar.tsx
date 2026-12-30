'use client';

import { Bekrafta, Bildkort, Knapp, useKvitto } from '@scout/visning-utseende';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { useState } from 'react';
import { studio } from '../../../texter/visning/studio.ts';
import { Dockbild, Skarmen } from './dockbild.tsx';
import { useSkapa } from './minne.tsx';
import type { Dealer } from './skapa.ts';

const { dealrar: ord } = studio.input;
const lista = (namn: readonly string[]) => new Intl.ListFormat('sv').format(namn);

/** Dealrarna: ett kort per dealer med bild och läge, och vägen till en ny. */
export function Dealrar() {
  const [{ dealrar }, stega] = useSkapa();
  const visaKvitto = useKvitto();
  const [fraga, stall] = useState<Dealer | null>(null);
  const [oppen, oppna] = useState(false);
  const last = fraga !== null && fraga.spel.length > 0;
  const byt = ({ id, namn, lage }: Dealer) => {
    const ur = lage === 'klar';
    stega({ gor: ur ? 'ur-listan' : 'ta-tillbaka', dealer: id });
    visaKvitto({ sak: id, text: ur ? ord.tagenUr(namn) : ord.tillbakatagen(namn), rad: ur ? ord.taUrRad : undefined });
  };
  return (
    <Skarmen
      rubrik={ord.rubrik}
      nyckel={`${ord.rubrik} ${dealrar.length}`}
      atgard={
        <Knapp slag="primar" storlek="stor" className="w-full sm:w-auto" onClick={() => stega({ gor: 'valj-satt' })}>
          {ord.ny}
        </Knapp>
      }
    >
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {dealrar.map((dealer) => (
          // Texten överst och knapparna nederst, så att korten i samma rad linjerar.
          <li key={dealer.id} className="min-w-0 [&>article>div]:content-between">
            <Bildkort
              bild={<Dockbild dealer={dealer.id} utsnitt="portratt" className={klassnamn(dealer.lage === 'ur-listan' && 'opacity-45 grayscale')} />}
              rubrik={dealer.namn}
              rad={dealer.spel.length > 0 ? ord.anvands(lista(dealer.spel)) : ord.ledig}
              lage={{ ord: ord.lagen[dealer.lage], ton: dealer.lage === 'klar' ? 'godkant' : 'neutral' }}
              atgard={
                <div className="grid w-full grid-cols-2 gap-1 lg:grid-cols-1">
                  <Knapp onClick={() => byt(dealer)}>{dealer.lage === 'klar' ? ord.taUr : ord.taTillbaka}</Knapp>
                  <Knapp
                    slag="tyst"
                    onClick={() => {
                      stall(dealer);
                      oppna(true);
                    }}
                  >
                    {ord.radera}
                  </Knapp>
                </div>
              }
            />
          </li>
        ))}
      </ul>
      {dealrar.length === 0 ? <p className="text-md text-svag">{ord.ingen}</p> : null}
      <Bekrafta
        oppen={oppen}
        rubrik={ord.raderaFraga(fraga?.namn ?? '')}
        foljder={last ? [] : [ord.raderaRad]}
        fel={last ? ord.last(lista(fraga.spel)) : undefined}
        stoppad={last}
        slag="fara"
        knapp={ord.radera}
        avbryt={ord.behall}
        onAvbryt={() => oppna(false)}
        onJa={() => {
          oppna(false);
          if (!fraga) return;
          stega({ gor: 'radera', dealer: fraga.id });
          visaKvitto({ sak: fraga.id, text: ord.raderad(fraga.namn) });
        }}
      />
    </Skarmen>
  );
}
