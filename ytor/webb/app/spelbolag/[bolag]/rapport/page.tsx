import type { Metadata } from 'next';
import { Arbetsuppslag, SIST } from '../../../../delar/arbetssida.tsx';
import { lasKalla } from '../../../../delar/las.ts';
import { medBolag } from '../../../../delar/med-bolag.ts';
import { lasVal } from '../../../../delar/rapport.ts';
import { Rapportvy, Spelrapport } from '../../../../delar/rapportvy.tsx';
import { skyddadSida } from '../../../../sida.ts';
import { rapportord } from '../../../../texter/rapport.ts';
import { Bolagsskal } from '../../bolagsskal.tsx';
import { lasEgenRapport, lasRapportsidan, type Rapportsidan } from './rapporten.ts';

export const metadata: Metadata = { title: rapportord.rubrik };

export default skyddadSida<'/spelbolag/[bolag]/rapport', Rapportsidan>(
  '/spelbolag/[bolag]/rapport',
  async ({ aktor, sok, data: { bolag, harFlera } }) => {
    // Resultatet först, och spelen på nästa skärm. Pengarna läses för sig, när sidans egen läsning är stängd. Går det inte säger rutan det.
    const rapport = await lasKalla('Bolagets rapport', (tx) => lasEgenRapport(tx, aktor, bolag.slug, { val: lasVal(sok), nu: new Date() }));
    const spelen = rapport !== null && rapport.spelen.length > 0 ? rapport : null;
    return (
      <Bolagsskal bolag={bolag} harFlera={harFlera} vag="/spelbolag/[bolag]/rapport">
        <main className="flex flex-1 flex-col">
          <Arbetsuppslag vy="hem" rubrik={rapportord.rubrik} rubrikklass="text-xl text-skrift/80" className={spelen ? undefined : SIST}>
            <Rapportvy rapport={rapport} vag={`/spelbolag/${bolag.slug}/rapport`} />
          </Arbetsuppslag>
          {spelen ? (
            <Arbetsuppslag
              niva={2}
              vy="sida"
              rubrik={rapportord.perSpel.rubrik}
              ingress={spelen.spelen.length > 1 ? rapportord.perSpel.rad : undefined}
              className={SIST}
            >
              <Spelrapport rapport={spelen} />
            </Arbetsuppslag>
          ) : null}
        </main>
      </Bolagsskal>
    );
  },
  medBolag('rapport.lasa', lasRapportsidan),
);
