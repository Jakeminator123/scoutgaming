'use client';

import type { Filmval } from '@scout/innehall-filmklipp/foljdval';
import { LANGSTA_FOLJD } from '@scout/innehall-filmklipp/tagningsjobb';
import { Knapp, Rullista } from '@scout/visning-utseende';
import { useEffect, useRef, useState } from 'react';
import { tagning } from '../../../../texter/tagning.ts';
import { flytta, type Foljdrad, fraga, kanFolja, motsInte, type Onskat } from './foljden.ts';

const ord = tagning.foljd;
const KNAPPARNA = [['upp', -1], ['ner', 1]] as const;
/** Den första frågan, annars Lägg till, annars den sista radens Ta bort. */
const FRAGAN = ['[role="combobox"]', '[data-knapp="lagg"]:enabled', 'li:last-child [data-knapp="bort"]'];

/**
 * Det som dealern gör i filmen, i ordning. Hopfällt från början. Listan bor hos den som använder den. egna är de två raderna som
 * betyder något annat när filmen redan är uppladdad.
 */
export function Foljden({ filmer, rader, onAndra, egna = ord }: {
  filmer: readonly Filmval[];
  rader: readonly Foljdrad[];
  onAndra(rader: readonly Foljdrad[]): void;
  egna?: { readonly rad: string; readonly motsInte: string };
}) {
  const [oppen, setOppen] = useState(false);
  const [onskat, setOnskat] = useState<Onskat>({});
  const [nasta, setNasta] = useState(1);
  const allt = useRef<HTMLDivElement>(null);
  /** Det som ska ha fokus när allt är ritat om, i den ordning det söks. Knappen som man tryckte på kan vara låst eller borta. */
  const sedan = useRef<readonly string[]>([]);

  useEffect(() => {
    for (const vad of sedan.current) {
      const mal = allt.current?.querySelector<HTMLElement>(vad);
      if (!mal) continue;
      mal.focus();
      break;
    }
    sedan.current = [];
  }, [rader, oppen]);

  const forra = rader.at(-1)?.film;
  const { fragor, film } = fraga(filmer, onskat, forra);
  const full = rader.length >= LANGSTA_FOLJD;
  const slut = forra !== undefined && kanFolja(filmer, forra).length === 0;
  const fel = motsInte(rader);

  const lagg = () => {
    if (film === null) return;
    sedan.current = FRAGAN;
    onAndra([...rader, { nr: nasta, film }]);
    setNasta(nasta + 1);
    setOnskat({});
  };
  const flyttaRaden = (nr: number, at: 'upp' | 'ner', steg: -1 | 1) => {
    const nya = flytta(rader, nr, steg);
    const plats = nya.findIndex((rad) => rad.nr === nr);
    const langstUt = plats === (steg === -1 ? 0 : nya.length - 1);
    sedan.current = [`[data-nr="${nr}"] [data-knapp="${langstUt ? (at === 'upp' ? 'ner' : 'upp') : at}"]`];
    onAndra(nya);
  };
  const taBort = (nr: number) => {
    const plats = rader.findIndex((rad) => rad.nr === nr);
    const granne = rader[plats + 1] ?? rader[plats - 1];
    sedan.current = granne ? [`[data-nr="${granne.nr}"] [data-knapp="bort"]`] : FRAGAN;
    onAndra(rader.filter((rad) => rad.nr !== nr));
  };

  return (
    <div ref={allt} className="flex min-w-0 flex-col gap-4">
      <div>
        <h3 className="text-lg">{ord.rubrik}</h3>
        <p className="mt-1 text-base text-pretty text-svag">{egna.rad}</p>
      </div>
      {oppen ? null : (
        <Knapp
          className="self-start"
          onClick={() => {
            sedan.current = FRAGAN;
            setOppen(true);
          }}
        >
          {ord.oppna}
        </Knapp>
      )}
      {rader.length > 0 ? (
        <ol aria-label={ord.listan} className="flex min-w-0 flex-col gap-2">
          {rader.map((rad, plats) => {
            const namn = ord.vad(rad.film);
            return (
              <li key={rad.nr} data-nr={rad.nr} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-linje bg-yta p-3">
                <span className="w-6 shrink-0 font-tal text-base text-svag">{plats + 1}</span>
                <div className="min-w-0 flex-1 basis-40 wrap-break-word">
                  <p className="text-md font-medium">{namn}</p>
                  <p className="text-sm text-svag">{ord.vag(rad.film)}</p>
                  {fel.includes(rad.nr) ? <p className="text-sm text-varning">{egna.motsInte}</p> : null}
                </div>
                <div className="flex flex-wrap gap-1">
                  {KNAPPARNA.map(([at, steg]) => (
                    <Knapp
                      key={at}
                      slag="tyst"
                      data-knapp={at}
                      disabled={plats === (steg === -1 ? 0 : rader.length - 1)}
                      aria-label={ord.forRaden(ord[at], plats + 1, namn)}
                      onClick={() => flyttaRaden(rad.nr, at, steg)}
                    >
                      {ord[at]}
                    </Knapp>
                  ))}
                  <Knapp slag="tyst" data-knapp="bort" aria-label={ord.forRaden(ord.taBort, plats + 1, namn)} onClick={() => taBort(rad.nr)}>
                    {ord.taBort}
                  </Knapp>
                </div>
              </li>
            );
          })}
        </ol>
      ) : null}
      {oppen ? (
        <>
          {full || slut ? <p className="text-base text-svag">{full ? ord.full : ord.slut}</p> : (
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              {fragor.map(({ del, valt, filmer: svaren }) => (
                <Rullista
                  key={del}
                  etikett={ord.delar[del].etikett}
                  tomt={ord.valjRorelse}
                  val={svaren.map(({ varde, film: svar }) => ({ varde, namn: ord.delar[del].svar(svar) }))}
                  valt={valt}
                  onByt={(varde) => setOnskat({ ...onskat, [del]: varde })}
                />
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Knapp data-knapp="lagg" disabled={film === null || full} onClick={lagg}>{ord.laggTill}</Knapp>
            {/* Är det bara en sak som kan komma härnäst ställs ingen fråga, och då säger raden vad det är. */}
            {film !== null && !full ? <p className="min-w-0 text-base text-svag">{ord.vad(film)}. {ord.vag(film)}.</p> : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
