import type { Bolag } from '@scout/grund-bolag';
import { Lankknapp, Listrad, Marke, Sektion, Tomt, type Ton } from '@scout/visning-utseende';
import type { Bolagetsspel } from '../../../../delar/spellage.ts';
import { bolaget, type Spelord, spelord } from '../../../../texter/chef/bolag.ts';
import { spelet } from '../../../../texter/chef/kontroll.ts';
import { kortleken as kortleksord } from '../../../../texter/kortleken.ts';
import { TaBort } from '../../ta-bort.tsx';
import { kortlekensSida, spelrader } from '../bolaget.ts';
import { Lageknapp } from './lageknapp.tsx';

const ton = (ord: Spelord): Ton => (ord === 'oppet' ? 'godkant' : ord === 'inte_oppnat' ? 'neutral' : 'varning');

/** Bolagets spel, vart och ett med knapparna för sitt läge. */
export function Spel({ bolag, spelen }: { bolag: Bolag; spelen: readonly Bolagetsspel[] }) {
  const { rubrik, tomt, tomtRad } = bolaget.spel;
  return (
    <Sektion rubrik={rubrik}>
      {spelen.length === 0 ? (
        <Tomt rubrik={tomt}>{tomtRad}</Tomt>
      ) : (
        <ul aria-label={rubrik} className="grid gap-3">
          {spelrader(bolag.lage, spelen).map(({ id, namn, ord, rad, kortleken, revision, knappar }) => (
            <Listrad
              key={id}
              rubrik={<span id={`spel-${id}`}>{namn}</span>}
              rad={rad}
              atgarder={
                <>
                  <Marke ton={ton(ord)}>{spelord[ord]}</Marke>
                  {kortleken === null ? null : (
                    <Lankknapp href={kortlekensSida(bolag.slug, kortleken)} aria-describedby={`spel-${id}`}>{kortleksord.rubrik}</Lankknapp>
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
        </ul>
      )}
    </Sektion>
  );
}
