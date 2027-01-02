import { MENYORD } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Arbetsuppslag, SIST, Tillbaka } from '../../../../delar/arbetssida.tsx';
import { dukningen } from '../../../../delar/dukning.ts';
import { lasKalla } from '../../../../delar/las.ts';
import { lobbylank } from '../../../../delar/lobbylank.ts';
import { Lobbyrad } from '../../../../delar/lobbyrad.tsx';
import { menyFor } from '../../../../delar/meny.ts';
import { lasVal } from '../../../../delar/rapport.ts';
import { Skal } from '../../../../delar/skal.tsx';
import { skyddadSida } from '../../../../sida.ts';
import { bolaget, lista } from '../../../../texter/chef/bolag.ts';
import { installningar } from '../../../../texter/chef/kontroll.ts';
import { lasBolaget, lasBolagetsRapport, lasScener } from '../bolaget.ts';
import { Knapplas } from './knapplas.tsx';
import { Resultat } from './resultat.tsx';
import { Scener } from './scener.tsx';
import { Spel } from './spel.tsx';

export const metadata: Metadata = { title: bolaget.titel };

// En sak per skärm: spelen, resultatet och scenerna. Pekar man på ett spel får bordet i rummet spelets filt.
export default skyddadSida<'/chef/bolag/[bolag]', Awaited<ReturnType<typeof lasBolaget>>>(
  '/chef/bolag/[bolag]',
  async ({ aktor, sok, data }) => {
    if (data === null) notFound();
    const { bolag, spelen } = data;
    const [rapport, scenerna] = await Promise.all([
      lasKalla('Bolagets rapport', (tx) => lasBolagetsRapport(tx, aktor, bolag, { val: lasVal(sok), nu: new Date() })),
      lasKalla('Bolagets scener', (tx) => lasScener(tx, aktor, bolag.id)),
    ]);
    const aktivt = bolag.lage === 'active';
    const vag = `/chef/bolag/${bolag.slug}`;
    return (
      <Skal hem="/chef" vem={aktor.namn} yta="scout" meny={menyFor('chef', '/chef/bolag')}>
        <main className="flex flex-1 flex-col">
          <Knapplas>
            <Arbetsuppslag
              vy="plats"
              rader={Object.fromEntries(spelen.map(({ adress }) => [adress, { ...dukningen(adress), bild: null }]))}
              ovan={<Tillbaka href="/chef/bolag" namn={lista.rubrik} />}
              rubrik={bolag.namn}
              ingress={aktivt ? undefined : bolaget.avstangt}
            >
              {aktivt ? <Lobbyrad adress={lobbylank(bolag)} /> : null}
              <ul className="-ml-3.5 flex flex-wrap gap-1">
                {[{ href: `${vag}/team`, namn: bolaget.team }, { href: `${vag}/installningar`, namn: installningar.titel }].map(({ href, namn }) => (
                  <li key={href}>
                    <Link href={href} prefetch={false} transitionTypes={['framat']} className={MENYORD}>
                      {namn}
                    </Link>
                  </li>
                ))}
              </ul>
              <Spel bolag={bolag} spelen={spelen} />
            </Arbetsuppslag>
            <Resultat rapport={rapport} slug={bolag.slug} />
            <Scener scenerna={scenerna} bolag={aktivt ? bolag.slug : null} className={SIST} />
          </Knapplas>
        </main>
      </Skal>
    );
  },
  (tx, aktor, { delar }) => lasBolaget(tx, aktor, delar.bolag ?? ''),
);
