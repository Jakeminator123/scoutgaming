import { Arbetsrad, Listbesked, Radlista } from '../../../../delar/arbetsrad.tsx';
import { Arbetsuppslag } from '../../../../delar/arbetssida.tsx';
import { bolaget, olast } from '../../../../texter/chef/bolag.ts';
import type { Bolagsscen } from '../bolaget.ts';
import { Scenknapp } from './scenknapp.tsx';

type Val = {
  /** null: de gick inte att läsa, och det är inte samma sak som inga. */
  scenerna: readonly Bolagsscen[] | null;
  /** Bolagets adress. null när scenerna inte går att ändra, som i ett avstängt bolag. */
  bolag: string | null;
  className?: string;
};

/** Scenerna som bolaget får använda, var och en med Ta bort. En ny läggs ut i studion. */
export function Scener({ scenerna, bolag, className }: Val) {
  const { rubrik, rad, tomt, tomtRad, rattighet: ratten, taBort } = bolaget.scener;
  return (
    <Arbetsuppslag niva={2} vy="portratt" rubrik={rubrik} ingress={rad} className={className}>
      {scenerna === null ? (
        <Listbesked rubrik={olast} />
      ) : scenerna.length === 0 ? (
        <Listbesked rubrik={tomt}>{tomtRad}</Listbesked>
      ) : (
        <Radlista namn={rubrik}>
          {scenerna.map(({ id, namn, rattighet }) => (
            <Arbetsrad
              key={id}
              namn={namn}
              fakta={rattighet && ratten[rattighet]}
              knapp={
                bolag === null ? null : (
                  <Scenknapp bolag={bolag} scen={{ id, namn }} knapp={taBort.knapp} fraga={{ rubrik: taBort.fraga(namn), foljder: taBort.foljder }} />
                )
              }
            />
          ))}
        </Radlista>
      )}
    </Arbetsuppslag>
  );
}
