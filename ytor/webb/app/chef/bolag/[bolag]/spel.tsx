import type { Bolag } from '@scout/grund-bolag';
import { knappklass } from '@scout/visning-utseende';
import Link from 'next/link';
import { Arbetsrad, Avvikelse, Listbesked, Radlista, RADORD } from '../../../../delar/arbetsrad.tsx';
import type { Bolagetsspel } from '../../../../delar/spellage.ts';
import { bolaget, spelord } from '../../../../texter/chef/bolag.ts';
import { spelet } from '../../../../texter/chef/kontroll.ts';
import { kortleken as kortleksord } from '../../../../texter/kortleken.ts';
import { TaBort } from '../../ta-bort.tsx';
import { kortlekensSida, spelrader } from '../bolaget.ts';
import { Lageknapp } from './lageknapp.tsx';

/** Bolagets spel, vart och ett med knapparna för sitt läge. */
export function Spel({ bolag, spelen }: { bolag: Bolag; spelen: readonly Bolagetsspel[] }) {
  const { rubrik, tomt, tomtRad } = bolaget.spel;
  if (spelen.length === 0) return <Listbesked rubrik={tomt}>{tomtRad}</Listbesked>;
  return (
    <section>
      <h2 className="sr-only">{rubrik}</h2>
      <Radlista namn={rubrik}>
        {spelrader(bolag.lage, spelen).map(({ id, adress, namn, ord, rad, kortleken, revision, knappar }) => (
          <Arbetsrad
            key={id}
            id={`spel-${id}`}
            rum={adress}
            namn={namn}
            fakta={rad}
            lage={ord === 'oppet' ? spelord[ord] : <Avvikelse>{spelord[ord]}</Avvikelse>}
            knappar={
              <>
                {kortleken === null ? null : (
                  <Link
                    href={kortlekensSida(bolag.slug, kortleken)}
                    prefetch={false}
                    transitionTypes={['framat']}
                    aria-describedby={`spel-${id}`}
                    className={knappklass({ slag: 'tyst', className: RADORD })}
                  >
                    {kortleksord.rubrik}
                  </Link>
                )}
                {knappar.map((knapp) =>
                  knapp === 'ta-bort' ? (
                    <TaBort key={knapp} bolag={bolag.slug} namn={namn} spel={id} />
                  ) : (
                    <Lageknapp
                      key={knapp}
                      bolag={bolag.slug}
                      spel={{ id, namn }}
                      revision={revision}
                      lage={knapp === 'oppna' ? 'live' : 'paused'}
                      fraga={spelet[knapp](namn)}
                    />
                  ))}
              </>
            }
          />
        ))}
      </Radlista>
    </section>
  );
}
