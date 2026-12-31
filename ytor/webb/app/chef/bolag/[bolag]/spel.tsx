import type { Bolag } from '@scout/grund-bolag';
import { Listrad, Marke, Sektion, Tomt, type Ton } from '@scout/visning-utseende';
import type { Bolagetsspel } from '../../../../delar/spellage.ts';
import { bolaget, type Spelord, spelord } from '../../../../texter/chef/bolag.ts';
import { spelet } from '../../../../texter/chef/kontroll.ts';
import { TaBort } from '../../ta-bort.tsx';
import { spelrader } from '../bolaget.ts';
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
          {spelrader(bolag.lage, spelen).map(({ id, namn, ord, rad, revision, knappar }) => (
            <Listrad
              key={id}
              rubrik={namn}
              rad={rad}
              atgarder={
                <>
                  <Marke ton={ton(ord)}>{spelord[ord]}</Marke>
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
