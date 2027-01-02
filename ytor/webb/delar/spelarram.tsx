import { Sidbyte } from '@scout/visning-uppslag';
import { Sidfot } from '@scout/visning-utseende';
import type { ComponentProps, ReactNode } from 'react';
import { lobby } from '../texter/spelare/lobby.ts';
import { Sidsprak } from './sidsprak.tsx';
import { Spelarhuvud } from './spelarhuvud.tsx';
import { Utloggning } from './utloggning.tsx';

/**
 * Ramen för lobbyn och spelarens egna sidor: huvudet, innehållet och sidfoten. Innehållet glider när sidan eller `steg` byts, och huvudet
 * och rummet bakom står kvar. `efter` är sidan man hamnar på när man har loggat ut.
 */
export function Spelarram({
  steg,
  efter,
  children,
  ...huvud
}: Omit<ComponentProps<typeof Spelarhuvud>, 'loggaUt'> & { steg: string; efter: string; children: ReactNode }) {
  const { sprak } = huvud;
  return (
    <>
      {/* Efter layoutens, som bara vet webbläsarens språk. */}
      <Sidsprak onskat={sprak} />
      <Spelarhuvud {...huvud} loggaUt={<Utloggning yta="player" till={efter} sprak={sprak} />} />
      <Sidbyte key={steg}>
        <div lang={sprak} className="flex flex-1 flex-col">
          {children}
          <Sidfot bred>{lobby[sprak].sidfot}</Sidfot>
        </div>
      </Sidbyte>
    </>
  );
}
