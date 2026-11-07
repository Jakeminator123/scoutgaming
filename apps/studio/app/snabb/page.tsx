// /studio/snabb: en dealer ur ett foto och/eller en beskrivning, i fyra steg (Vem är dealern?, Så här blir det,
// förloppet, Klar). Kräver Admin-inloggningen som resten av /studio (proxy.ts). Kedjan körs av jobbtjänsten och
// ligger i jobbkön, så sidan kan stängas och öppnas igen (adressen bär kedjans id: ?kedja=<id>).
import { SnabbFlow } from './snabb-flow';

export const dynamic = 'force-dynamic';

export default function SnabbPage() {
  return <SnabbFlow />;
}
