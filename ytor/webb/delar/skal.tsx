import type { Yta } from '@scout/grund-konton/regler';
import { Sidbyte } from '@scout/visning-uppslag';
import { knappklass, MENYORD, type Menyval, Sidfot, Varumarke } from '@scout/visning-utseende';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { rapportord } from '../texter/rapport.ts';
import { skal as ord } from '../texter/skal.ts';
import { Utloggning } from './utloggning.tsx';

type Val = {
  /** Dit märket leder: ytans egen första sida. */
  hem: string;
  /** Vem sidan gäller: personen hos Scout, bolaget hos ett spelbolag. */
  vem?: string;
  /** Kontot som Logga ut stänger. */
  yta: Yta;
  meny?: readonly Menyval[];
  /** Vägen bort från det som namnet säger, som Byt bolag. Den står bredvid namnet, också på en telefon. hel: till en annan app. */
  hoger?: { href: string; namn: string; hel?: boolean } | null;
  children: ReactNode;
};

/** När raden är full bryter ordet i märket ned på en rad som inte syns. Då är bara sökaren kvar. */
const MARKE = 'h-8 min-w-8 flex-wrap overflow-hidden gap-y-2';

/** Namnet kortas innan raden bryts. Bara med mycket stor text på en smal telefon blir det två rader. */
const NAMN = 'max-w-[max(5.5rem,calc(100%-11.75rem))] truncate pl-1 text-md text-svag sm:max-w-64';

// På en telefon ligger valen i en ruta som webbläsaren själv öppnar och stänger (popover). På en bredare skärm är samma ruta en rad i huvudet.
const RUTA =
  'max-sm:glas max-sm:fixed max-sm:inset-auto max-sm:top-17 max-sm:right-kant max-sm:m-0 max-sm:min-w-[min(13rem,calc(100vw-2*var(--spacing-kant)))] max-sm:p-2 max-sm:text-skrift ' +
  'sm:static sm:m-0 sm:flex sm:size-auto sm:items-center sm:gap-1 sm:overflow-visible sm:border-0 sm:bg-transparent sm:p-0 sm:text-inherit';

/**
 * Ramen på Scouts och bolagens sidor: samma rad ovanpå rummet som i spelarens huvud, innehållet och raden längst ned. Innehållet glider
 * när sidan byts, och huvudet och rummet bakom står kvar. Ramen ritar bara: sidan skickar in namnet och menyn.
 */
export function Skal({ hem, vem, yta, meny = [], hoger = null, children }: Val) {
  return (
    <>
      <header className="sidhuvud fixed! inset-x-0">
        <div className="flex min-h-19 flex-wrap items-center justify-end gap-x-1.5 gap-y-1 px-kant py-3 sm:gap-x-2 liggande:min-h-15 liggande:py-2">
          <Link href={hem} prefetch={false} transitionTypes={['bakat']} className="flex min-h-11 min-w-8 grow basis-8 items-center rounded-md">
            <Varumarke className={MARKE} />
            <span className="sr-only">, {ord.tillStartsidan}</span>
          </Link>
          {vem ? <p className={NAMN}>{vem}</p> : null}
          {hoger ? <Hoger {...hoger} /> : null}
          {meny.length > 0 ? (
            <button type="button" popoverTarget="skalmeny" aria-label={ord.meny} className={knappklass({ className: 'size-11 shrink-0 px-0 sm:hidden' })}>
              <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                <path d="M5 9h14M5 15h14" />
              </svg>
            </button>
          ) : null}
          {meny.length > 0 ? (
            <div id="skalmeny" popover="auto" className={RUTA}>
              <nav aria-label={ord.meny}>
                <ul className="flex gap-1 max-sm:flex-col">
                  {meny.map(({ namn, href, aktuell, kommer }) => (
                    <li key={href}>
                      {kommer ? (
                        <span className={`${MENYORD} text-svag max-sm:w-full`}>{ord.kommer(namn)}</span>
                      ) : (
                        <Link
                          href={href}
                          prefetch={false}
                          transitionTypes={['framat']}
                          aria-current={aktuell ? 'page' : undefined}
                          className={`${MENYORD} max-sm:w-full`}
                        >
                          {namn}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </nav>
              <Utloggning yta={yta} />
            </div>
          ) : (
            <Utloggning yta={yta} />
          )}
        </div>
      </header>
      <Sidbyte>
        <div className="flex flex-1 flex-col">
          {children}
          <Sidfot bred>{rapportord.demo}</Sidfot>
        </div>
      </Sidbyte>
    </>
  );
}

function Hoger({ href, namn, hel = false }: NonNullable<Val['hoger']>) {
  const klass = `${MENYORD} shrink-0 max-sm:px-2 sm:mr-3`;
  return hel ? (
    <a href={href} className={klass}>
      {namn}
    </a>
  ) : (
    <Link href={href} prefetch={false} transitionTypes={['bakat']} className={klass}>
      {namn}
    </Link>
  );
}
