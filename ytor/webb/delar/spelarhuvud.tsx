import type { Bolagslobby } from '@scout/grund-publicering/lobbyform';
import { Lankknapp, Varumarke } from '@scout/visning-utseende';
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
  bolag?: Bolagslobby['bolag'];
  /** Dit märket leder när bolaget saknas: bolagets egen adress när lobbyn inte gick att läsa. Utan den är det startsidan. */
  hem?: string;
  /** Sidan man är på, när den står i menyn. */
  har?: Menyvag;
  /** Knappen som loggar ut. Utan den visas inget val för det. */
  loggaUt?: ReactNode;
};

const HEM = 'inline-flex min-h-11 min-w-0 max-w-full items-center rounded-md';

/** Spelarens huvud. Det är genomskinligt, så att bilden bakom lobbyn når skärmens kant. */
export function Spelarhuvud({ sprak, spelare, tillbaka, bolag, hem = '/', har, loggaUt }: Val) {
  const ord = huvud[sprak];
  // Aldrig ur bolag: den saknas när lobbyn visar ett fel, och då hade kontot hamnat hos Scout.
  const registreringen = spelare.lage === 'utloggad' ? registreringsvag(tillbaka) : null;
  return (
    <header className="relative z-10 flex min-h-16 w-full flex-wrap items-center gap-x-1.5 gap-y-1 px-kant py-2 sm:gap-x-4">
      {bolag ? (
        <a href={lobbyadress(bolag.slug)} className={HEM}>
          <span className="truncate font-rubrik text-xl font-medium">{bolag.namn}</span>
        </a>
      ) : (
        <Link href={hem} className={HEM}>
          <Varumarke />
          {hem === '/' ? <span className="sr-only">, {ord.tillStartsidan}</span> : null}
        </Link>
      )}
      <div className="ml-auto flex max-w-full min-w-0 flex-wrap items-center justify-end gap-2">
        {spelare.lage === 'utloggad' ? (
          <Lankknapp href={`/logga-in?${new URLSearchParams({ till: tillbaka })}`} rund className="bg-bakgrund/70 backdrop-blur max-sm:px-2.5">
            {ord.loggaIn}
          </Lankknapp>
        ) : null}
        {registreringen ? (
          <Lankknapp href={registreringen} rund className="bg-bakgrund/70 backdrop-blur max-sm:px-2.5">
            {ord.skapaKonto}
          </Lankknapp>
        ) : null}
        {spelare.lage === 'fel' ? <p className="text-sm text-svag">{ord.fel}</p> : null}
        {spelare.lage === 'inne' ? <Inne sprak={sprak} spelare={spelare} har={har} loggaUt={loggaUt} /> : null}
      </div>
    </header>
  );
}

function Inne({ sprak, spelare, har, loggaUt }: Pick<Val, 'sprak' | 'har' | 'loggaUt'> & { spelare: Extract<Huvudlage, { lage: 'inne' }> }) {
  const ord = huvud[sprak];
  const meny = spelarmeny(finns);
  return (
    <>
      <p className="flex min-h-11 max-w-full min-w-0 items-center gap-3 rounded-full border border-linje bg-bakgrund/70 px-4 backdrop-blur">
        <span className="max-w-40 truncate text-md">{spelare.namn}</span>
        <span className="font-tal text-md whitespace-nowrap text-accent tabular-nums">
          <span className="sr-only">{ord.saldo} </span>
          {belopp(spelare.saldo, spelare.valuta, sprak)}
        </span>
      </p>
      {meny.length > 0 ? (
        <nav aria-label={ord.meny}>
          <ul className="flex flex-wrap rounded-full bg-bakgrund/70 backdrop-blur">
            {meny.map((vag) => (
              <li key={vag}>
                <a
                  href={vag}
                  aria-current={vag === har ? 'page' : undefined}
                  className={
                    'inline-flex min-h-11 items-center rounded-full px-3 text-md text-svag underline-offset-8 transition-colors duration-150 ' +
                    'hover:bg-upphojd hover:text-skrift aria-[current=page]:text-skrift aria-[current=page]:underline ' +
                    'aria-[current=page]:decoration-accent aria-[current=page]:decoration-2'
                  }
                >
                  {ord.val[vag]}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      {loggaUt}
    </>
  );
}
