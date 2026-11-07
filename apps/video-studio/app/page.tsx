// /skapa: ingången. Det enda verktyget för människor här är Ny dealer (/skapa/snabb). Den manuella
// videostudion (scen, katalog, generera, export i webbläsaren) är borttagen; bordsstandarden och
// snabbkedjan gör jobbet. Ytan får namnet Studio och adressen /studio i ett senare steg.
import { skapaUrl } from '../lib/base-path.mjs';

// Länken ut till Admin ligger utanför basePath /skapa, därför inte via skapaUrl.
const ADMIN_HOME = '/admin';

export const dynamic = 'force-dynamic';

export default function Overview() {
  return <main className="vs-overview vs-overview-body">
    <h1>Skapa</h1>
    <p>Här gör du en ny dealer ur ett foto eller en beskrivning. Klippen görs åt dig och dealern läggs in i Admin med klippen i klippkartans fack.</p>
    <p><a className="vs-btn vs-btn-brass" href={skapaUrl('/snabb')}>Ny dealer</a> <a className="vs-btn" href={ADMIN_HOME}>Till Admin</a></p>
    <p className="vs-note">Bakgrund, bord och stol ändras i Admin under Material och Miljöer. Den manuella videostudion finns inte längre.</p>
  </main>;
}
