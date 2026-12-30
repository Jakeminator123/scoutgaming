import type { Bolag } from '@scout/grund-bolag';
import { Listrad, Marke, Sektion, Tomt, type Ton } from '@scout/visning-utseende';
import type { Bolagetsspel } from '../../../../delar/spellage.ts';
import { bolaget, type Spelord, spelord } from '../../../../texter/chef/bolag.ts';
import { spelrader } from '../bolaget.ts';

const ton = (ord: Spelord): Ton => (ord === 'oppet' ? 'godkant' : ord === 'inte_oppnat' ? 'neutral' : 'varning');

/** Bolagets spel. Chefen ser dem, och pausar dem först i en senare leverans. */
export function Spel({ lage, spelen }: { lage: Bolag['lage']; spelen: readonly Bolagetsspel[] }) {
  const { rubrik, tomt, tomtRad } = bolaget.spel;
  return (
    <Sektion rubrik={rubrik}>
      {spelen.length === 0 ? (
        <Tomt rubrik={tomt}>{tomtRad}</Tomt>
      ) : (
        <ul className="grid gap-3">
          {spelrader(lage, spelen).map(({ id, namn, ord, rad }) => (
            <Listrad key={id} rubrik={namn} rad={rad} atgarder={<Marke ton={ton(ord)}>{spelord[ord]}</Marke>} />
          ))}
        </ul>
      )}
    </Sektion>
  );
}
