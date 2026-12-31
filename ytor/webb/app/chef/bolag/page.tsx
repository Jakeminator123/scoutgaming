import { Lankknapp, Listrad, Marke, Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { lasKalla } from '../../../delar/las.ts';
import { menyFor } from '../../../delar/meny.ts';
import { Skal } from '../../../delar/skal.tsx';
import { skyddadSida } from '../../../sida.ts';
import { lista, olast } from '../../../texter/chef/bolag.ts';
import { journal } from '../../../texter/chef/journal.ts';
import { bolagsrader, type Listat, lasBolagslistan, lasResultaten } from './bolagslista.ts';
import { Fakta } from './fakta.tsx';

export const metadata: Metadata = { title: lista.rubrik };

export default skyddadSida<'/chef/bolag', readonly Listat[]>(
  '/chef/bolag',
  async ({ aktor, data }) => {
    const resultaten = await lasKalla('Bolagens resultat', (tx) => lasResultaten(tx, aktor, new Date()));
    return (
      <Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef/bolag')}>
        <Sida
          rubrik={lista.rubrik}
          ingress={lista.ingress}
          atgarder={
            <>
              <Lankknapp href="/chef/bolag/journal">{journal.rubrik}</Lankknapp>
              <Lankknapp href="/chef/bolag/nytt" slag="primar">
                {lista.nytt}
              </Lankknapp>
            </>
          }
        >
          <ul aria-label={lista.rubrik} className="grid gap-3">
            {bolagsrader(data, resultaten).map(({ id, namn, href, avstangt, oppna, resultat }) => (
              <Listrad
                key={id}
                href={href}
                rubrik={<span className="text-lg">{namn}</span>}
                rad={
                  <dl className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-x-6 gap-y-3">
                    <Fakta namn={lista.lage.namn}>
                      <Marke ton={avstangt ? 'varning' : 'godkant'}>{avstangt ? lista.lage.avstangt : lista.lage.aktivt}</Marke>
                    </Fakta>
                    <Fakta namn={lista.oppna}>{oppna}</Fakta>
                    <Fakta namn={lista.resultat}>
                      {resultat === null ? olast : resultat.map((text) => <span key={text} className="block">{text}</span>)}
                    </Fakta>
                  </dl>
                }
              />
            ))}
          </ul>
        </Sida>
      </Skal>
    );
  },
  (tx, aktor) => lasBolagslistan(tx, aktor),
);
