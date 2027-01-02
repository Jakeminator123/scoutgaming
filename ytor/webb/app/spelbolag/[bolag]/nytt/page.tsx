import type { Metadata } from 'next';
import { Listbesked } from '../../../../delar/arbetsrad.tsx';
import { Arbetssida } from '../../../../delar/arbetssida.tsx';
import { medBolag } from '../../../../delar/med-bolag.ts';
import { skyddadSida } from '../../../../sida.ts';
import { nytt } from '../../../../texter/spelbolag/nytt.ts';
import { start } from '../../../../texter/spelbolag/start.ts';
import { Bolagsskal } from '../../bolagsskal.tsx';
import { bolagetsAdress } from '../../bolagsval.ts';
import { Spelformular } from '../../spelval.tsx';
import { lasNyttSpelsidan, type NyttSpelsidan } from './nytt.ts';

export const metadata: Metadata = { title: nytt.rubrik };

export default skyddadSida<'/spelbolag/[bolag]/nytt', NyttSpelsidan>(
  '/spelbolag/[bolag]/nytt',
  ({ aktor, data: { bolag, harFlera, valen, forval } }) => (
    <Bolagsskal bolag={bolag} harFlera={harFlera} vag="/spelbolag/[bolag]">
      {forval ? (
        <Spelformular
          ram={{ rubrik: nytt.rubrik, ingress: nytt.ingress, tillbaka: { href: bolagetsAdress(bolag.slug), namn: start.rubrik } }}
          konto={aktor.kontoId}
          bolag={bolag.slug}
          valuta={bolag.valuta}
          valen={valen}
          forval={forval}
        />
      ) : (
        <Arbetssida vy="plats" tillbaka={{ href: bolagetsAdress(bolag.slug), namn: start.rubrik }} rubrik={nytt.rubrik}>
          <Listbesked rubrik={nytt.tomt.rubrik}>{nytt.tomt.rad}</Listbesked>
        </Arbetssida>
      )}
    </Bolagsskal>
  ),
  medBolag('spel.skapa', lasNyttSpelsidan),
);
