// /studio: Studios ingång. Det enda verktyget för människor här är Ny dealer (/studio/snabb). Den manuella
// videostudion (scen, katalog, generera, export i webbläsaren) är borttagen; bordsstandarden och
// snabbkedjan gör jobbet. Den gamla adressen /skapa leder hit (next.config.mjs).
import { studioUrl } from '../lib/base-path.mjs';

// Länken ut till Admin ligger utanför basePath /studio, därför inte via studioUrl.
const ADMIN_HOME = '/admin';

export const dynamic = 'force-dynamic';

export default function Overview() {
  return <main className="vs-overview vs-overview-body">
    <h1>Studio</h1>
    <p>Här gör du en ny dealer ur ett foto eller en beskrivning. Klippen görs åt dig och dealern läggs in i Admin med klippen i klippkartans fack.</p>
    <p><a className="vs-btn vs-btn-brass" href={studioUrl('/snabb')}>Ny dealer</a> <a className="vs-btn" href={ADMIN_HOME}>Till Admin</a></p>
    <p className="vs-note">Bakgrund, bord och stol ändras i Admin under Material och Miljöer. Den manuella videostudion finns inte längre.</p>
  </main>;
}
