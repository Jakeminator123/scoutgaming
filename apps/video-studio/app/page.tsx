// Översikt: ingång till studion och en lista över koordinatfilerna med mediastatus.
import { listAll } from '../lib/coordinates/store.mjs';
import { readMediaIndex } from '../lib/coordinates/media.mjs';
import { mediaEntries } from '../lib/coordinates/validate.mjs';
import type { Kind, MediaIndex } from '../lib/coordinates/types.mjs';
import { STATUS_LABEL, mediaStatus } from '../scene/model';
import { skapaUrl } from '../lib/base-path.mjs';
import { runsOnVercel } from '../lib/platform.mjs';

export const dynamic = 'force-dynamic';
const SECTIONS: { kind: Kind; title: string; folder: string }[] = [
  { kind: 'scene', title: 'Scener', folder: 'scenes' }, { kind: 'background', title: 'Bakgrunder', folder: 'backgrounds' },
  { kind: 'table', title: 'Bord', folder: 'tables' }, { kind: 'chair', title: 'Stolar', folder: 'chairs' }, { kind: 'dealer', title: 'Dealers', folder: 'dealers' },
];

function MediaSummary({ doc, index }: { doc: unknown; index: MediaIndex | null }) {
  const entries = mediaEntries(doc);
  if (!entries.length) return <>Ingen media</>;
  const counts = entries.reduce<Record<string, number>>((sum, { entry }) => { const s = mediaStatus(index, entry.path, entry.sha256); sum[s] = (sum[s] ?? 0) + 1; return sum; }, {});
  return <>{Object.entries(counts).map(([status, count]) => <span key={status} className="vs-card-status" data-status={status}>{STATUS_LABEL[status as keyof typeof STATUS_LABEL]} {count}</span>)}</>;
}

export default async function Overview() {
  const [lists, index] = await Promise.all([listAll(), readMediaIndex()]);
  const web = runsOnVercel();
  return <div className="vs-overview">
    <header className="vs-topbar">
      <a className="vs-logo" href={skapaUrl('/')}><svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="12.5" fill="none" stroke="currentColor" strokeWidth="1.5" /><circle cx="14" cy="14" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 2.5" /><circle cx="14" cy="14" r="2.5" fill="currentColor" /></svg><span>Dealer Studio</span></a>
      <span className="vs-grow" />
      <span className="vs-status-local"><span className="vs-dot" aria-hidden="true" />{web ? 'Webben · sparas i lagret' : 'Lokal · 127.0.0.1:64690'}</span>
      <a className="vs-btn" href={skapaUrl('/katalog')}>Katalog</a>
      <a className="vs-btn vs-btn-brass" href={skapaUrl('/scen')}>Öppna studion</a>
    </header>
    <main className="vs-overview-body">
    <h1>Översikt</h1>
    {web
      ? <p>Bakgrund, stol, bord och dealer sätts ihop i studion. Repots koordinatfiler är standardvärden; det du sparar här hamnar i studions privata lager (verktygsutkast, inte produktens register). Media läses ur samma lager.</p>
      : <p>Bakgrund, stol, bord och dealer sätts ihop i studion och spelas in som video. Koordinaterna ligger i <code>apps/video-studio/coordinates/</code>, media i <code>workspace/media/</code>.</p>}
    {!index && (web
      ? <p className="vs-note" data-error="">Medieindexet saknas i lagret. Media läggs upp med <code>scripts/push-media.mjs</code> på datorn; enstaka filer kan laddas upp i studions inspektör.</p>
      : <p className="vs-note" data-error="">workspace/media/index.json saknas. Kör <code>npm run media:import</code> i apps/video-studio, eller dubbelklicka på <code>Starta.cmd</code> som gör det åt dig.</p>)}
    {index && <p className="vs-note">Medieindex skrivet {new Date(index.generatedAt).toLocaleString('sv-SE')} · {Object.keys(index.files).length} filer.</p>}
    {SECTIONS.map(section => <section key={section.kind}>
      <h2>{section.title} ({lists[section.kind].length})</h2>
      {lists[section.kind].length ? <table>
        <thead><tr><th scope="col">Id</th><th scope="col">Namn</th><th scope="col">Media</th><th scope="col"></th></tr></thead>
        <tbody>{lists[section.kind].map(item => <tr key={item.id}>
          <td><code>{item.id}</code></td>
          <td>{(item.doc as { label?: string } | null)?.label ?? '–'}</td>
          <td>{item.doc ? <MediaSummary doc={item.doc} index={index} /> : <span className="vs-card-status" data-status="error">{item.error}</span>}</td>
          <td>{section.kind === 'scene' && item.doc ? <a href={skapaUrl(`/scen?scene=${encodeURIComponent(item.id)}`)}>Öppna</a> : null}</td>
        </tr>)}</tbody>
      </table> : <p className="vs-note">Inga filer i coordinates/{section.folder}.</p>}
    </section>)}
    </main>
  </div>;
}
