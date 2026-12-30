import { Kort, Listrad, Sektion, Tomt } from '@scout/visning-utseende';
import { bolaget, olast } from '../../../../texter/chef/bolag.ts';

/** Scenerna som bolaget får använda. null: de gick inte att läsa, och det är inte samma sak som inga. */
export function Scener({ scenerna }: { scenerna: readonly { id: string; namn: string }[] | null }) {
  const { rubrik, rad, tomt, tomtRad } = bolaget.scener;
  return (
    <Sektion rubrik={rubrik} rad={rad}>
      {scenerna === null ? (
        <Kort>{olast}</Kort>
      ) : scenerna.length === 0 ? (
        <Tomt rubrik={tomt}>{tomtRad}</Tomt>
      ) : (
        <ul className="grid gap-3">
          {scenerna.map(({ id, namn }) => <Listrad key={id} rubrik={namn} />)}
        </ul>
      )}
    </Sektion>
  );
}
