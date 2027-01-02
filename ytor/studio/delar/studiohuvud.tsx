import type { AktorFor } from '@scout/grund-konton';
import { vyerFor } from '@scout/grund-konton/regler';
import { knappklass, MENYORD, type Menyval, Varumarke } from '@scout/visning-utseende';
import type { Studiovag } from '../sidor.ts';
import { studio } from '../texter/studio.ts';
import { Studiolank } from './studiolank.tsx';
import { Utloggning } from './utloggning.tsx';

/** När raden är full bryter ordet i märket ned på en rad som inte syns. Då är bara sökaren kvar. */
const MARKE = 'h-8 min-w-8 flex-wrap overflow-hidden gap-y-2';
// På en telefon ligger valen i en ruta som webbläsaren själv öppnar och stänger (popover). På en bredare skärm är samma ruta en rad i huvudet.
const RUTA =
  'max-lg:glas max-lg:fixed max-lg:inset-auto max-lg:top-17 max-lg:right-kant max-lg:m-0 max-lg:max-w-[calc(100vw-2*var(--spacing-kant))] max-lg:min-w-[min(16rem,calc(100vw-2*var(--spacing-kant)))] max-lg:p-2 max-lg:text-skrift ' +
  'lg:static lg:m-0 lg:flex lg:size-auto lg:min-w-0 lg:flex-1 lg:items-center lg:gap-1 lg:overflow-visible lg:border-0 lg:bg-transparent lg:p-0 lg:text-inherit';
const IRUTAN = 'max-lg:w-full max-lg:justify-start';

/** Huvudet på varje sida i studion: en rad ovanpå bilden, som spelarens i webben. Menyn är ord, och kontot står längst till höger. */
export function Studiohuvud({ aktor, rader }: { aktor: AktorFor<'scout'>; rader: readonly (Menyval & { vag: Studiovag })[] }) {
  return (
    <header className="sidhuvud fixed! inset-x-0">
      <div className="flex min-h-19 items-center gap-x-2 px-kant py-3 lg:gap-x-5 liggande:min-h-15 liggande:py-2">
        <Studiolank till="/" className="mr-auto inline-flex min-h-11 min-w-0 items-center rounded-md lg:mr-0">
          <Varumarke className={MARKE} />
          <span className="sr-only">, {studio.tillForsta}</span>
        </Studiolank>
        <button type="button" popoverTarget="studiomeny" aria-label={studio.menyn} className={knappklass({ className: 'size-11 shrink-0 px-0 lg:hidden' })}>
          <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
            <path d="M5 9h14M5 15h14" />
          </svg>
        </button>
        <div id="studiomeny" popover="auto" className={RUTA}>
          <nav aria-label={studio.menyn}>
            <ul className="flex max-lg:flex-col">
              {rader.map(({ namn, vag, aktuell }) => (
                <li key={vag}>
                  <Studiolank till={vag} aria-current={aktuell ? 'page' : undefined} className={`${MENYORD} ${IRUTAN}`}>
                    {namn}
                  </Studiolank>
                </li>
              ))}
            </ul>
          </nav>
          <div className="flex min-w-0 max-lg:mt-2 max-lg:flex-col max-lg:border-t max-lg:pt-2 lg:ml-auto lg:items-center">
            <p className="truncate text-md text-svag max-lg:px-3.5 max-lg:py-2.5 lg:mr-2 lg:max-w-40 lg:max-xl:hidden">{aktor.namn}</p>
            {/* Den som inte har vyn hade fått ett nej på chefens sidor. */}
            {vyerFor(aktor.roll).includes('chef') ? (
              // oxlint-disable-next-line nextjs/no-html-link-for-pages -- Chefens sidor är en annan app, så next/link når dem inte
              <a href="/chef" className={`${MENYORD} ${IRUTAN}`}>
                {studio.tillChefen}
              </a>
            ) : null}
            <Utloggning />
          </div>
        </div>
      </div>
    </header>
  );
}
