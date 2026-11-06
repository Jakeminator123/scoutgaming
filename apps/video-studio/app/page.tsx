// Startsidan: en levande scen i helbild, vägarna in i studion och koordinatfilernas läge längst ned.
import { listAll } from '../lib/coordinates/store.mjs';
import { readMediaIndex } from '../lib/coordinates/media.mjs';
import { mediaEntries } from '../lib/coordinates/validate.mjs';
import type { Kind, MediaIndex } from '../lib/coordinates/types.mjs';
import { STATUS_LABEL, docsOf, find, mediaStatus, type StudioSceneDoc } from '../scene/model';
import { HomeStage, type HomeScene } from '../scene/HomeStage';
import { skapaUrl } from '../lib/base-path.mjs';
import { runsOnVercel } from '../lib/platform.mjs';
import styles from './home.module.css';

export const dynamic = 'force-dynamic';
const SECTIONS: { kind: Kind; title: string; folder: string }[] = [
  { kind: 'scene', title: 'Scener', folder: 'scenes' }, { kind: 'background', title: 'Bakgrunder', folder: 'backgrounds' },
  { kind: 'table', title: 'Bord', folder: 'tables' }, { kind: 'chair', title: 'Stolar', folder: 'chairs' }, { kind: 'dealer', title: 'Dealers', folder: 'dealers' },
];
// Scenerna som visar studion bäst står först; resten följer i filordning.
const FIRST = ['vera-olive', 'robot-orbit', 'nordisk-vera', 'vera-t2', 'robot-orbit-t2', 'palma-man-boden'];
const rank = (id: string) => FIRST.indexOf(id) + 1 || FIRST.length + 1;
const DOORS: { path: string; name: string; text: string; webOnly?: boolean }[] = [
  { path: '/scen', name: 'Studion', text: 'Bakgrund, stol, bord och dealer på samma ställe, med tidslinjen under.' },
  { path: '/snabb', name: 'Ny dealer', text: 'Ett foto eller några ord blir en dealer med klipp.', webOnly: true },
  { path: '/generera', name: 'Generera', text: 'Nya bakgrunder, bord och dealerklipp med Runway. Du ser priset före.' },
  { path: '/export', name: 'Exportera', text: 'Spela in scenen till MP4, ruta för ruta.' },
  { path: '/katalog', name: 'Katalogen', text: 'Alla dealers och miljöpaket som finns.' },
];

function MediaSummary({ doc, index }: { doc: unknown; index: MediaIndex | null }) {
  const entries = mediaEntries(doc);
  if (!entries.length) return <>Ingen media</>;
  const counts = entries.reduce<Record<string, number>>((sum, { entry }) => { const s = mediaStatus(index, entry.path, entry.sha256); sum[s] = (sum[s] ?? 0) + 1; return sum; }, {});
  return <>{Object.entries(counts).map(([status, count]) => <span key={status} className="vs-card-status" data-status={status}>{STATUS_LABEL[status as keyof typeof STATUS_LABEL]} {count}</span>)}</>;
}

export default async function Home() {
  const [lists, index] = await Promise.all([listAll(), readMediaIndex()]);
  const web = runsOnVercel();
  const ok = (ref?: { path?: string; sha256?: string } | null) => Boolean(ref?.path) && mediaStatus(index, ref?.path, ref?.sha256) === 'ok';
  // Hjälten tar bara scener där bakgrund och bord finns som filer här.
  const scenes = (docsOf(lists, 'scene') as StudioSceneDoc[]).flatMap<HomeScene>(scene => {
    const parts = {
      background: find(docsOf(lists, 'background'), scene.background), table: find(docsOf(lists, 'table'), scene.table),
      chair: find(docsOf(lists, 'chair'), scene.chair), dealer: find(docsOf(lists, 'dealer'), scene.dealer),
    };
    return parts.background?.renderer === 'image' && ok(parts.background.media) && ok(parts.table?.media) ? [{ scene, parts }] : [];
  }).sort((a, b) => rank(a.scene.id) - rank(b.scene.id));
  return <div className={styles.page}>
    <HomeStage scenes={scenes} index={index} web={web} />
    {!index && <p className={styles.notice}>{web
      ? <>Medieindexet saknas i lagret. Media läggs upp med <code>scripts/push-media.mjs</code> på datorn; enstaka filer kan laddas upp i studions inspektör.</>
      : <>workspace/media/index.json saknas. Kör <code>npm run media:import</code> i apps/video-studio, eller dubbelklicka på <code>Starta.cmd</code> som gör det åt dig.</>}</p>}
    <nav className={styles.doors} aria-label="Vägar in i studion">
      {DOORS.filter(door => web || !door.webOnly).map((door, i) => <a key={door.path} className={styles.door} href={skapaUrl(door.path)}>
        <span className={styles.doorNo}>0{i + 1}</span><span className={styles.doorName}>{door.name}</span><span className={styles.doorText}>{door.text}</span><span className={styles.doorArrow} aria-hidden="true">→</span>
      </a>)}
    </nav>
    <dl className={styles.facts}>
      {SECTIONS.map(section => <div key={section.kind}><dt>{section.title}</dt><dd>{lists[section.kind].length}</dd></div>)}
      {index && <div><dt>Mediefiler</dt><dd>{Object.keys(index.files).length}</dd></div>}
    </dl>
    <section className={styles.files}>
      <details>
        <summary>Koordinatfilerna{index ? ` · medieindex ${new Date(index.generatedAt).toLocaleString('sv-SE')}` : ''}</summary>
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
      </details>
    </section>
  </div>;
}
