'use client';
// Fel när en sida läses, till exempel när lagret inte svarar på webben: en ärlig sida i stället för
// Nexts tomma felsida (R3). Felets text visas inte; den kan innehålla serverns detaljer.
import { studioUrl } from '../lib/base-path.mjs';

export default function StudioError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="vs-overview-body">
    <h1>Sidan kunde inte läsas</h1>
    <p>Något gick fel när sidan lästes. Inget har sparats eller ändrats.</p>
    <p><button type="button" className="vs-btn" onClick={reset}>Försök igen</button> <a className="vs-btn" href={studioUrl('/')}>Till start</a></p>
  </main>;
}
