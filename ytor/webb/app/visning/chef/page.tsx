import { Lankknapp, Listrad, Nyckeltal, Sektion, Sida, Sidhuvud } from '@scout/visning-utseende';
import { antal } from '@scout/visning-utseende/belopp';
import type { Metadata } from 'next';
import { oppenSida } from '../../../sida.ts';
import { chef } from '../../../texter/visning/chef.ts';
import { exempel } from '../../../texter/visning/exempel.ts';
import { Spelen } from './spelkort.tsx';
import { summa } from './summa.ts';

export const metadata: Metadata = { title: chef.titel };

const MENY = [
  { namn: chef.meny.oversikt, href: '/visning/chef', aktuell: true },
  { namn: chef.meny.bolag, href: '/visning/chef/bolag', kommer: true },
  { namn: chef.meny.konton, href: '/visning/chef/konton', kommer: true },
];

export default oppenSida('/visning/chef', () => {
  const tal = summa(exempel.bolag);
  return (
    <>
      <Sidhuvud hem="/visning" meny={MENY} hoger={<Lankknapp href="/visning/studio" className="max-sm:px-3">{chef.tillStudion}</Lankknapp>} />
      <Sida rubrik={chef.rubrik} ingress={chef.ingress}>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-x-5 gap-y-5">
          {(['insats', 'utbetalning', 'resultat', 'rundor'] as const).map((namn) => (
            <Nyckeltal key={namn} tal={antal(tal[namn])} ord={chef.tal[namn]} />
          ))}
        </div>
        <Spelen />
        <Sektion rubrik={chef.bolag.rubrik}>
          <ul className="grid gap-3">
            {exempel.bolag.map((ett) => (
              <Listrad
                key={ett.id}
                rubrik={ett.namn}
                rad={chef.bolag.rad(antal(ett.insats), antal(ett.rundor))}
                atgarder={
                  <p className="text-right">
                    <span className="block text-sm text-svag">{chef.bolag.resultat}</span>
                    <span className="font-tal text-md whitespace-nowrap sm:text-lg tabular-nums">{chef.bolag.kronor(antal(summa([ett]).resultat))}</span>
                  </p>
                }
              />
            ))}
          </ul>
        </Sektion>
      </Sida>
    </>
  );
});
