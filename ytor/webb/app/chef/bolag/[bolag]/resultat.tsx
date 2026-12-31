import { Sektion } from '@scout/visning-utseende';
import type { Rapport } from '../../../../delar/rapport.ts';
import { Rapportvy } from '../../../../delar/rapportvy.tsx';
import { rapportord } from '../../../../texter/rapport.ts';

/** Samma rapport som bolaget ser, med Scouts del. Länkarna för dagar och valuta kommer tillbaka hit och inte till sidans topp. */
export function Resultat({ rapport, slug }: { rapport: Rapport | null; slug: string }) {
  return (
    <div id="rapport" className="min-w-0 scroll-mt-6">
      <Sektion rubrik={rapportord.rubrik} rad={rapportord.demo}>
        <Rapportvy rapport={rapport} vag={`/chef/bolag/${slug}#rapport`} />
      </Sektion>
    </div>
  );
}
