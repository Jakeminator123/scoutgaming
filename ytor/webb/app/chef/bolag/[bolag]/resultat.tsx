import { Arbetsuppslag } from '../../../../delar/arbetssida.tsx';
import type { Rapport } from '../../../../delar/rapport.ts';
import { Rapportvy, Spelrapport } from '../../../../delar/rapportvy.tsx';
import { rapportord } from '../../../../texter/rapport.ts';

/** Samma rapport som bolaget ser, med Scouts del. Länkarna för dagar och valuta kommer tillbaka hit och inte till sidans topp. */
export function Resultat({ rapport, slug }: { rapport: Rapport | null; slug: string }) {
  return (
    <Arbetsuppslag niva={2} id="rapport" vy="sida" rubrik={rapportord.rubrik} rubrikklass="text-xl text-skrift/80">
      <Rapportvy rapport={rapport} vag={`/chef/bolag/${slug}#rapport`} />
      {rapport !== null && rapport.spelen.length > 0 ? <Spelrapport rapport={rapport} /> : null}
    </Arbetsuppslag>
  );
}
