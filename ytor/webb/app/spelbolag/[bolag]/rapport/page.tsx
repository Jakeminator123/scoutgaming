import { Sida } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { lasKalla } from '../../../../delar/las.ts';
import { medBolag } from '../../../../delar/med-bolag.ts';
import { lasVal } from '../../../../delar/rapport.ts';
import { Rapportvy } from '../../../../delar/rapportvy.tsx';
import { skyddadSida } from '../../../../sida.ts';
import { rapportord } from '../../../../texter/rapport.ts';
import { Bolagsskal } from '../../bolagsskal.tsx';
import { lasEgenRapport, lasRapportsidan, type Rapportsidan } from './rapporten.ts';

export const metadata: Metadata = { title: rapportord.rubrik };

export default skyddadSida<'/spelbolag/[bolag]/rapport', Rapportsidan>(
  '/spelbolag/[bolag]/rapport',
  async ({ aktor, sok, data: { bolag, harFlera } }) => {
    // Pengarna läses för sig, när sidans egen läsning är stängd. Går det inte säger rutan det.
    const rapport = await lasKalla('Bolagets rapport', (tx) => lasEgenRapport(tx, aktor, bolag.slug, { val: lasVal(sok), nu: new Date() }));
    return (
      <Bolagsskal bolag={bolag} harFlera={harFlera} vag="/spelbolag/[bolag]/rapport">
        <Sida rubrik={rapportord.rubrik} ingress={rapportord.demo}>
          <Rapportvy rapport={rapport} vag={`/spelbolag/${bolag.slug}/rapport`} />
        </Sida>
      </Bolagsskal>
    );
  },
  medBolag('rapport.lasa', lasRapportsidan),
);
