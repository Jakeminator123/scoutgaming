'use client';

// Ett uppslag: rubriken och texten till vänster, och en plats i rummet till höger. På en telefon ligger platsen överst. Sidorna är byggda
// av uppslag, så texten står på samma ställe när man går från sida till sida, och kameran flyger bakom den.
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import type { ComponentProps, ReactNode } from 'react';
import { Bordsbild } from './bordsbild.tsx';
import { Fonster, Vy } from './rummet.tsx';
import { rubrikstorlek } from './uppstallning.ts';

/** Textens bredd. Rutan med motivet börjar där den slutar. En bred text är för listor med knappar på varje rad. */
const TEXT = { smal: '[--text:min(42vw,max(32.5rem,31vw))]', bred: '[--text:min(60vw,58rem)]' } as const;

export type Uppslagsval = Omit<ComponentProps<typeof Vy>, 'children'> & {
  /** 1 är sidans egen rubrik, och 2 är en del längre ned på samma sida. */
  niva?: 1 | 2;
  rubrik: string;
  /** Rubrikens storlek, när något annat i texten är det stora på skärmen, till exempel ett tal. */
  rubrikklass?: string | undefined;
  ingress?: ReactNode;
  /** Det som står över rubriken, till exempel vilket steg man är på. */
  ovan?: ReactNode;
  children?: ReactNode;
  bred?: boolean;
  /** Ingressen syns inte på en telefon, där det viktiga är det som står under den. */
  kort?: boolean;
  /** Motivet tar bara en tredjedel av en telefon. För sidor där man läser eller skriver. */
  lag?: boolean;
  /** Sökarens hörn syns medan rummet hämtas, och ett ritat bord om det inte går att visa. Med `kvar` står hörnen kvar runt motivet. */
  sokare?: boolean | 'kvar';
  /** Det som ligger ovanpå motivet. Skärmläsaren läser det inte. */
  motiv?: ReactNode;
  /** Det som händer när någon pekar på motivet. */
  motivval?: ComponentProps<typeof Fonster>;
  /** En rad längst ned på skärmen. På en telefon ligger den mellan bilden och texten. */
  under?: ReactNode;
  /** Det som sitter fast vid punkter i rummet. */
  iRummet?: ReactNode;
};

export function Uppslag({
  niva = 1,
  rubrik,
  rubrikklass,
  ingress,
  ovan,
  children,
  bred = false,
  kort = false,
  lag = false,
  sokare = niva === 1,
  motiv,
  motivval,
  under,
  iRummet,
  className,
  ...plats
}: Uppslagsval) {
  const Rubrik = niva === 1 ? 'h1' : 'h2';
  const glid = niva === 1 ? '' : 'glid-in';
  return (
    <Vy
      {...plats}
      data-lag={lag || undefined}
      className={klassnamn(
        'uppslag relative flex min-h-svh flex-col justify-center px-kant pt-26 pb-12 liggande:pt-20 liggande:pb-6',
        'staende:min-h-0 staende:justify-start staende:px-0 staende:pt-(--scenslut) staende:pb-0',
        bred ? TEXT.bred : TEXT.smal,
        className,
      )}
    >
      {/* Händelser i texten, som pekaren över en rad, når uppslaget. Det som ligger ovanpå motivet gör det inte. */}
      <div
        className={
          'relative z-1 flex w-(--text) flex-col gap-5.5 ' +
          'staende:w-full staende:bg-linear-to-b staende:from-transparent staende:to-bakgrund staende:to-[5rem] staende:px-5 staende:pb-16'
        }
      >
        {ovan}
        <Rubrik id={plats.id && `${plats.id}-rubrik`} className={klassnamn('wrap-break-word', niva === 1 ? rubrikstorlek(rubrik) : 'text-sidrubrik', rubrikklass, glid)}>
          {rubrik}
        </Rubrik>
        {ingress ? <p className={klassnamn('max-w-[44ch] text-lg text-pretty text-skrift/90', glid, kort && 'staende:hidden')}>{ingress}</p> : null}
        {children}
      </div>
      <Fonster
        {...motivval}
        className={klassnamn(
          'absolute top-20 right-0 left-[calc(var(--spacing-kant)+var(--text)+1rem)] h-[calc(100svh-6rem)]',
          'staende:inset-x-0 staende:top-16 staende:h-[calc(var(--scenslut)-5rem)]',
          under ? 'h-[calc(100svh-14rem)] liggande:h-[calc(100svh-6rem)]' : undefined,
          motivval?.className,
        )}
        sokare={sokare}
      >
        {sokare ? <Bordsbild tryck="" className="utan-rum absolute inset-0 m-auto h-auto w-full max-w-3xl" /> : null}
        {motiv}
      </Fonster>
      {under}
      {iRummet}
    </Vy>
  );
}
