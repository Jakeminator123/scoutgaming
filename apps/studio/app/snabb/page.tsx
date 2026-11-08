// /studio/snabb: en dealer ur ett foto och/eller en beskrivning, i sex steg (Foto, Namn och röst, Omfattning, Kör,
// Granska, Sätt vid bord; snabb-flow.tsx). Kräver Admin-inloggningen som resten av /studio (proxy.ts). Kedjan körs av jobbtjänsten och
// ligger i jobbkön, så sidan kan stängas och öppnas igen (adressen bär kedjans id: ?kedja=<id>).
import { SnabbFlow } from './snabb-flow';

export const dynamic = 'force-dynamic';

export default function SnabbPage() {
  return <SnabbFlow />;
}
