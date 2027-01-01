import { Marke, Sida, Tomt } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { medBolag } from '../../../../delar/med-bolag.ts';
import { skyddadSida } from '../../../../sida.ts';
import { nytt } from '../../../../texter/spelbolag/nytt.ts';
import { Bolagsskal } from '../../bolagsskal.tsx';
import { Spelformular } from '../../spelval.tsx';
import { lasNyttSpelsidan, type NyttSpelsidan } from './nytt.ts';

export const metadata: Metadata = { title: nytt.rubrik };

export default skyddadSida<'/spelbolag/[bolag]/nytt', NyttSpelsidan>(
  '/spelbolag/[bolag]/nytt',
  ({ aktor, data: { bolag, harFlera, valen, forval } }) => (
    <Bolagsskal bolag={bolag} harFlera={harFlera} vag="/spelbolag/[bolag]">
      <Sida rubrik={nytt.rubrik} ingress={forval ? nytt.ingress : undefined} atgarder={<Marke>{nytt.demo}</Marke>} className="gap-8">
        {forval ? (
          <Spelformular konto={aktor.kontoId} bolag={bolag.slug} valuta={bolag.valuta} valen={valen} forval={forval} />
        ) : (
          <Tomt rubrik={nytt.tomt.rubrik}>{nytt.tomt.rad}</Tomt>
        )}
      </Sida>
    </Bolagsskal>
  ),
  medBolag('spel.skapa', lasNyttSpelsidan),
);
