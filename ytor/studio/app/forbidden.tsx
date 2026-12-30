import { Lankknapp } from '@scout/visning-utseende';
import { Beskedsida } from '../delar/beskedsida.tsx';
import { Utloggning } from '../delar/utloggning.tsx';
import { studio } from '../texter/studio.ts';

const { rubrik, ingress } = studio.nekad;

/** Utan Logga ut går det inte att byta konto: inloggningen skickar tillbaka hit. */
export default function Nekad() {
  return (
    <Beskedsida rubrik={rubrik} ingress={ingress}>
      <Lankknapp href="/" slag="primar" storlek="stor" rund>
        {studio.tillStart}
      </Lankknapp>
      <Utloggning stor />
    </Beskedsida>
  );
}
