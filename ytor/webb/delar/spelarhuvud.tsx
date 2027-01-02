import type { Bolagslobby } from '@scout/grund-publicering/lobbyform';
import { knappklass, MENYORD, Varumarke } from '@scout/visning-utseende';
import { belopp } from '@scout/visning-utseende/belopp';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { registreringsvag } from '../app/logga-in/registrera/vag.ts';
import { finns, lobbyadress } from '../sidor.ts';
import { huvud } from '../texter/spelare/huvud.ts';
import type { Sprak } from '../texter/sprak.ts';
import type { Huvudlage } from './spelare.ts';
import { type Menyvag, spelarmeny } from './spelarmeny.ts';

type Val = {
  sprak: Sprak;
  spelare: Huvudlage;
  /** Sidans egen adress med sina val. Dit kommer spelaren tillbaka efter inloggningen, och ur den räknas var ett nytt konto gäller. */
  tillbaka: string;
  /** Bolagets egen lobby har bolagets namn. Utan bolag är det Scouts märke. */
  bolag?: Bolagslobby['bolag'] | undefined;
  /** Dit märket leder när bolaget saknas: bolagets egen adress när lobbyn inte gick att läsa. Utan den är det startsidan. */
  hem?: string;
  /** Sidan man är på, när den står i menyn. */
  har?: Menyvag | undefined;
  /** Knappen som loggar ut. Utan den visas inget val för det. */
  loggaUt?: ReactNode;
};

/** Tar det som blir över. Med mycket stor text på en smal telefon bryts raden i stället för att sticka ut. */
const HEM = 'flex min-h-11 min-w-11 grow basis-11 items-center rounded-md';
/** När raden är full bryter ordet i märket ned på en rad som inte syns. Då är bara sökaren kvar. */
const MARKE = 'h-8 min-w-8 flex-wrap overflow-hidden gap-y-2';

/** Spelarens huvud: samma rad som på startsidan, ovanpå rummet. */
export function Spelarhuvud({ sprak, spelare, tillbaka, bolag, hem = '/', har, loggaUt }: Val) {
  const ord = huvud[sprak];
  // Aldrig ur bolag: den saknas när lobbyn visar ett fel, och då hade kontot hamnat hos Scout.
  const registreringen = spelare.lage === 'utloggad' ? registreringsvag(tillbaka) : null;
  return (
    <header lang={sprak} className="sidhuvud fixed! inset-x-0">
      <div className="flex min-h-19 flex-wrap items-center justify-end gap-x-1 gap-y-1 px-kant py-3 sm:gap-x-2 liggande:min-h-15 liggande:py-2">
        {bolag ? (
          <Link href={lobbyadress(bolag.slug)} prefetch={false} transitionTypes={['bakat']} className={HEM}>
            <span className="truncate font-rubrik text-xl font-medium">{bolag.namn}</span>
          </Link>
        ) : (
          <Link href={hem} prefetch={false} transitionTypes={['bakat']} className={HEM}>
            <Varumarke className={MARKE} />
            {hem === '/' ? <span className="sr-only">, {ord.tillStartsidan}</span> : null}
          </Link>
        )}
        {registreringen ? (
          <Link href={registreringen} transitionTypes={['framat']} className={MENYORD}>
            {ord.skapaKonto}
          </Link>
        ) : null}
        {spelare.lage === 'utloggad' ? (
          <Link
            href={`/logga-in?${new URLSearchParams({ till: tillbaka })}`}
            transitionTypes={['framat']}
            className={knappklass({ className: 'border-accent bg-bakgrund/40 px-4 font-medium' })}
          >
            {ord.loggaIn}
          </Link>
        ) : null}
        {spelare.lage === 'fel' ? <p className="text-base text-svag">{ord.fel}</p> : null}
        {spelare.lage === 'inne' ? <Inne sprak={sprak} spelare={spelare} har={har} loggaUt={loggaUt} /> : null}
      </div>
    </header>
  );
}

// På en telefon ligger valen i en ruta som webbläsaren själv öppnar och stänger (popover). På en bredare skärm är samma ruta en rad i huvudet.
const RUTA =
  'max-sm:glas max-sm:fixed max-sm:inset-auto max-sm:top-17 max-sm:right-kant max-sm:m-0 max-sm:min-w-[min(13rem,calc(100vw-2*var(--spacing-kant)))] max-sm:p-2 max-sm:text-skrift ' +
  'sm:static sm:m-0 sm:flex sm:size-auto sm:items-center sm:gap-1 sm:overflow-visible sm:border-0 sm:bg-transparent sm:p-0 sm:text-inherit';

function Inne({ sprak, spelare, har, loggaUt }: Pick<Val, 'sprak' | 'har' | 'loggaUt'> & { spelare: Extract<Huvudlage, { lage: 'inne' }> }) {
  const ord = huvud[sprak];
  const meny = spelarmeny(finns);
  return (
    <>
      <p className="flex min-h-11 shrink-0 items-center gap-3 text-md sm:mr-2">
        <span className="max-w-40 truncate text-svag max-sm:sr-only">{spelare.namn}</span>
        <span className="font-rubrik text-lg font-medium whitespace-nowrap tabular-nums">
          <span className="sr-only">{ord.saldo} </span>
          {belopp(spelare.saldo, spelare.valuta, sprak)}
        </span>
      </p>
      <button type="button" popoverTarget="spelarmeny" aria-label={ord.meny} className={knappklass({ className: 'size-11 shrink-0 px-0 sm:hidden' })}>
        <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
          <path d="M5 9h14M5 15h14" />
        </svg>
      </button>
      <div id="spelarmeny" popover="auto" className={RUTA}>
        {meny.length > 0 ? (
          <nav aria-label={ord.meny}>
            <ul className="flex gap-1 max-sm:flex-col">
              {meny.map((vag) => (
                <li key={vag}>
                  <Link
                    href={vag}
                    prefetch={false}
                    transitionTypes={['framat']}
                    aria-current={vag === har ? 'page' : undefined}
                    className={`${MENYORD} max-sm:w-full`}
                  >
                    {ord.val[vag]}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        {loggaUt}
      </div>
    </>
  );
}
