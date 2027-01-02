import { Sidbyte } from '@scout/visning-uppslag';
import { Sidfot, Varumarke } from '@scout/visning-utseende';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { huvud } from '../texter/spelare/huvud.ts';
import { lobby } from '../texter/spelare/lobby.ts';
import type { Sprak } from '../texter/sprak.ts';

// Samma rad som i spelarens huvud. Är den full är bara sökaren i märket kvar.
const HEM = { href: '/', className: 'mr-auto inline-flex min-h-11 min-w-0 items-center rounded-md' };
const MARKE = 'h-8 min-w-8 flex-wrap overflow-hidden gap-y-2';

/**
 * Ramen för inloggningen och beskeden, där ingen meny hör hemma. Huvudet är bara märket, och leder hem. Innehållet glider när sidan byts,
 * och huvudet och rummet bakom står kvar. hel gör länken till en hel sidladdning: där något har gått fel, och där adressen bär en hemlig kod.
 */
export function Markesram({ sprak, hel = false, children }: { sprak: Sprak; hel?: boolean | undefined; children: ReactNode }) {
  const market = (
    <>
      <Varumarke className={MARKE} />
      <span className="sr-only">, {huvud[sprak].tillStartsidan}</span>
    </>
  );
  return (
    <>
      <header className="sidhuvud fixed! inset-x-0">
        <div className="flex min-h-19 items-center gap-x-2 px-kant py-3 liggande:min-h-15 liggande:py-2">
          {hel ? (
            <a {...HEM}>{market}</a>
          ) : (
            <Link {...HEM} prefetch={false} transitionTypes={['bakat']}>
              {market}
            </Link>
          )}
        </div>
      </header>
      <Sidbyte>
        <div className="flex flex-1 flex-col">
          {children}
          <Sidfot bred>{lobby[sprak].sidfot}</Sidfot>
        </div>
      </Sidbyte>
    </>
  );
}
