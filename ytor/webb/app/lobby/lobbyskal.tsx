import { Lankknapp, Sidfot } from '@scout/visning-utseende';
import { Varningsikon } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import type { ReactNode } from 'react';
import { Bordsbild } from '../../delar/bordsbild.tsx';
import { Felstatus } from '../../delar/felstatus.ts';
import { Sidsprak } from '../../delar/sidsprak.tsx';
import type { Huvudlage } from '../../delar/spelare.ts';
import { Spelarhuvud } from '../../delar/spelarhuvud.tsx';
import { Utloggning } from '../../delar/utloggning.tsx';
import { entre } from '../../texter/spelare/entre.ts';
import { lobby } from '../../texter/spelare/lobby.ts';
import type { Sprak } from '../../texter/sprak.ts';
import type { Bolag } from './katalog.ts';
import { efterUtloggning } from './lobbyval.ts';

/**
 * Det som varje läge i lobbyn delar. tillbaka är sidans egen adress med valet.
 * egen är ledet i adressen till bolagets egen lobby. Den behövs när bolaget inte gick att läsa: annars är hemmet Scouts startsida.
 */
export type Skalval = { sprak: Sprak; spelare: Huvudlage; tillbaka: string; bolag?: Bolag; egen?: string };

/** Rubrikens storlek. Ett ord på tolv tecken ryms inte i den största på en telefon, och ett långt namn inte alls. */
function rubrikstorlek(forsta: string): string {
  if (forsta.length > 24) return 'text-sidrubrik';
  return forsta.split(/\s/).some((ord) => ord.length >= 12) ? 'text-sidrubrik lg:text-storrubrik' : 'text-storrubrik';
}

/** Ramen: bilden bakom, spelarens huvud, innehållet och sidfoten. Med klar syns bilden tydligt också på telefon: då får texten ligga under den. */
function Ram({ children, klar = false, egen, ...huvud }: Skalval & { klar?: boolean; children: ReactNode }) {
  const { sprak, bolag } = huvud;
  const hem = efterUtloggning(bolag, egen);
  return (
    <div lang={sprak} className="relative isolate flex flex-1 flex-col overflow-x-clip">
      {/* Efter layoutens, som bara vet webbläsarens språk. */}
      <Sidsprak onskat={sprak} />
      <div aria-hidden className="absolute inset-x-0 top-0 -z-10 h-svh max-h-full overflow-hidden">
        <Bordsbild
          tryck={entre[sprak].tryck}
          className={klassnamn(
            'absolute top-16 left-1/2 h-auto w-[46rem] max-w-none -translate-x-1/2 lg:top-[7svh] lg:right-[-8vw] lg:left-auto lg:w-[max(68vw,60rem)] lg:translate-x-0 lg:opacity-80',
            klar ? 'opacity-80 liggande:opacity-30' : 'opacity-30',
          )}
        />
        {/* Toningen gör texten läsbar: nerifrån, och på en bred skärm från vänster. */}
        <div className="absolute inset-0 bg-linear-to-t from-bakgrund from-30% via-bakgrund/75 via-60% to-bakgrund/20 lg:from-4% lg:via-bakgrund/50 lg:via-40% lg:to-bakgrund/30" />
        <div className="absolute inset-0 hidden bg-linear-to-r from-bakgrund via-bakgrund/75 via-35% to-transparent to-75% lg:block" />
      </div>
      <Spelarhuvud {...huvud} hem={hem} loggaUt={<Utloggning yta="player" till={hem} sprak={sprak} />} />
      <main className="flex w-full flex-1 flex-col gap-8 px-kant pb-6 sm:pb-8">{children}</main>
      <Sidfot bred>{lobby[sprak].sidfot}</Sidfot>
    </div>
  );
}

const TEXT = 'flex min-h-[min(38svh,26rem)] flex-1 flex-col justify-end pt-10 sm:justify-center sm:pt-6 liggande:min-h-0 liggande:pt-4';

/** En lobby att välja i: den stora rubriken, ett besked om länken är trasig, och korten. */
export function Lobbyskal({
  rubrik,
  ingress,
  steg,
  trasig,
  children,
  ...ram
}: Skalval & { rubrik: readonly [string, string]; ingress: string; steg?: ReactNode; trasig: boolean; children: ReactNode }) {
  const [forsta, andra] = rubrik;
  return (
    <Ram {...ram}>
      <div className={TEXT}>
        {steg}
        <h1 className={klassnamn('mt-5 wrap-break-word liggande:mt-3 liggande:text-sidrubrik', rubrikstorlek(forsta))}>
          {forsta} <span className="block text-accent">{andra}</span>
        </h1>
        <p className="mt-4 max-w-lg text-lg text-pretty text-svag liggande:mt-2">{ingress}</p>
        {trasig ? (
          <p className="mt-5 flex w-fit max-w-full items-center gap-3 rounded-xl border border-varning/50 bg-bakgrund/70 px-4 py-3 text-md backdrop-blur">
            <Varningsikon aria-hidden className="size-5 shrink-0 text-varning" />
            {lobby[ram.sprak].trasig}
          </p>
        ) : null}
      </div>
      {children}
    </Ram>
  );
}

/** Lobbyn utan något att välja: tom, inte öppen än, eller ett fel, som svarar 500. byt är adressen till de andra spelbolagen. */
export function Lobbybesked({ slag, byt, ...ram }: Skalval & { slag: 'tomt' | 'fel' | 'stangd'; byt?: string }) {
  const ord = lobby[ram.sprak];
  const { rubrik, ingress } = ord[slag];
  const sidan = (
    <Ram {...ram} klar>
      <div className="flex flex-1 flex-col justify-end pt-72 pb-10 sm:justify-center sm:pt-10 liggande:pt-4">
        <div role={slag === 'fel' ? 'alert' : undefined}>
          <h1 className="max-w-[8em] text-sidrubrik wrap-break-word lg:text-storrubrik liggande:text-sidrubrik">{rubrik}</h1>
          <p className="mt-5 max-w-lg text-lg text-pretty text-svag">{ingress}</p>
        </div>
        <div className="mt-7 flex flex-wrap gap-3">
          {slag === 'fel' ? (
            <Lankknapp href={ram.tillbaka} slag="primar" storlek="stor" rund>
              {ord.fel.igen}
            </Lankknapp>
          ) : null}
          {byt ? (
            <Lankknapp href={byt} slag="primar" storlek="stor" rund>
              {ord.steg.bytBolag}
            </Lankknapp>
          ) : null}
          {/* I bolagets egen lobby finns ingen väg till Scouts startsida, inte heller när bolaget inte gick att läsa. */}
          {efterUtloggning(ram.bolag, ram.egen) === '/' ? (
            <Lankknapp href="/" storlek="stor" rund className="bg-bakgrund/70 backdrop-blur">
              {ord.hem}
            </Lankknapp>
          ) : null}
        </div>
      </div>
    </Ram>
  );
  return slag === 'fel' ? <Felstatus>{sidan}</Felstatus> : sidan;
}
