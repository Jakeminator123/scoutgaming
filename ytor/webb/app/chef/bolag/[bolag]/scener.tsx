import { Kort, Listrad, Sektion, Tomt } from '@scout/visning-utseende';
import { bolaget, olast } from '../../../../texter/chef/bolag.ts';
import type { Bolagsscen } from '../bolaget.ts';
import { Scenknapp } from './scenknapp.tsx';

type Val = {
  /** null: de gick inte att läsa, och det är inte samma sak som inga. */
  scenerna: readonly Bolagsscen[] | null;
  /** Bolagets adress. null när scenerna inte går att ändra, som i ett avstängt bolag. */
  bolag: string | null;
};

/** Scenerna som bolaget får använda, var och en med Ta bort. */
export function Scener({ scenerna, bolag }: Val) {
  const { rubrik, rad, tomt, tomtRad, rattighet: ratten, taBort } = bolaget.scener;
  return (
    <Sektion rubrik={rubrik} rad={rad}>
      {scenerna === null ? (
        <Kort>{olast}</Kort>
      ) : scenerna.length === 0 ? (
        <Tomt rubrik={tomt}>{tomtRad}</Tomt>
      ) : (
        <ul aria-label={rubrik} className="grid gap-3">
          {scenerna.map(({ id, namn, rattighet }) => (
            <Listrad
              key={id}
              rubrik={namn}
              rad={rattighet && ratten[rattighet]}
              atgarder={
                bolag === null ? null : (
                  <Scenknapp
                    bolag={bolag}
                    scen={{ id, namn }}
                    far={false}
                    knapp={taBort.knapp}
                    fraga={{ rubrik: taBort.fraga(namn), foljder: taBort.foljder }}
                  />
                )
              }
            />
          ))}
        </ul>
      )}
    </Sektion>
  );
}
