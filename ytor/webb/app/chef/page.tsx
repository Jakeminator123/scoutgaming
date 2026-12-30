import { Nyckeltal, Sida } from '@scout/visning-utseende';
import { antal } from '@scout/visning-utseende/belopp';
import type { Metadata } from 'next';
import { menyFor } from '../../delar/meny.ts';
import { Skal } from '../../delar/skal.tsx';
import { Snart } from '../../delar/snart.tsx';
import { skyddadSida } from '../../sida.ts';
import { oversikt } from '../../texter/chef/oversikt.ts';

export const metadata: Metadata = { title: oversikt.rubrik };

export default skyddadSida('/chef', ({ aktor }) => (
  <Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef')}>
    <Sida rubrik={oversikt.rubrik}>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-5">
        {(['insats', 'utbetalning', 'resultat', 'rundor'] as const).map((namn) => (
          // Ett streck tills talen finns, aldrig en nolla.
          <Nyckeltal key={namn} tal={antal(null)} ord={oversikt.tal[namn]} />
        ))}
      </div>
      <Snart scen={{ bakgrund: 'studio', bord: 'blatt', dealer: 'Dealer B' }} rubrik={oversikt.snart} rad={oversikt.rad} />
    </Sida>
  </Skal>
));
