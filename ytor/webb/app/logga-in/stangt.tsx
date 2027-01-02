import { Lankknapp } from '@scout/visning-utseende';
import { Beskedsida } from '../../delar/beskedsida.tsx';
import { loggaIn } from '../../texter/spelare/logga-in.ts';
import type { Sprak } from '../../texter/sprak.ts';

/** Utan inställningar går det varken att logga in eller att välja lösenord. Länkarna är hela sidladdningar: adressen kan bära koden ur mejlet. */
export function Stangt({ sprak }: { sprak: Sprak }) {
  const { rubrik, ingress, hem } = loggaIn[sprak].stangt;
  return (
    <Beskedsida sprak={sprak} rubrik={rubrik} ingress={ingress} hel>
      <Lankknapp href="/" slag="primar" storlek="stor">
        {hem}
      </Lankknapp>
    </Beskedsida>
  );
}
