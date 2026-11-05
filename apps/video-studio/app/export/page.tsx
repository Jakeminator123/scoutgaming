// /export: spela in en scen till MP4 (headless Chromium + ffmpeg), följ förloppet och se tidigare
// exporter och lobbymedia. Tar emot ?scene=<id> (knappen Exportera video i studion). På webben finns
// ingen serverexport (R3): sidan säger det i stället för att visa en knapp som inte fungerar.
import type { Metadata } from 'next';
import { listAll, studioRoot } from '../../lib/coordinates/store.mjs';
import { readMediaIndex } from '../../lib/coordinates/media.mjs';
import { isValidId } from '../../lib/coordinates/validate.mjs';
import { buildTimeline } from '../../lib/clipmap/timeline.mjs';
import { currentExportJob, listExports, listLobbyMedia } from '../../lib/export/jobs.mjs';
import { EXPORT_WEB_MESSAGE } from '../../lib/export/routes.mjs';
import { skapaUrl } from '../../lib/base-path.mjs';
import { runsOnVercel } from '../../lib/platform.mjs';
import { ExportPanel, type SceneOption } from './export-panel';

export const metadata: Metadata = { title: 'Export · Dealer Studio' };
export const dynamic = 'force-dynamic';

type Search = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? null;

export default async function ExportPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  if (runsOnVercel()) {
    return <main className="vs-overview-body">
      <h1>Exportera video</h1>
      <p>{EXPORT_WEB_MESSAGE} Den kräver Chromium och ffmpeg på datorn: starta studion lokalt med Starta.cmd och exportera där. Export direkt i webbläsaren kommer i en senare version.</p>
      <p><a className="vs-btn" href={skapaUrl('/scen')}>Till studion</a></p>
    </main>;
  }
  const root = studioRoot();
  const [lists, index, exports, lobbyMedia] = await Promise.all([listAll(), readMediaIndex(), listExports(root), listLobbyMedia(root)]);
  const dealers = new Map(lists.dealer.flatMap(item => (item.doc ? [[item.id, item.doc] as const] : [])));
  const scenes: SceneOption[] = lists.scene.flatMap(item => {
    const scene = item.doc;
    if (!scene) return [];
    const dealer = scene.dealer ? dealers.get(scene.dealer) ?? null : null;
    const timeline = buildTimeline(scene, dealer, { framesFor: path => index?.files?.[path]?.frames ?? null });
    const view = scene.view ?? 'desktop';
    return [{
      id: scene.id, label: scene.label ?? scene.id, view, dealer: scene.dealer ?? null, dealerLabel: dealer?.label ?? null,
      frames: timeline.durationFrames, durationMs: timeline.durationMs,
      width: scene.export?.width ?? (view === 'mobile' ? 1080 : 1920), height: scene.export?.height ?? (view === 'mobile' ? 1920 : 1080),
      speech: timeline.items.filter(row => row.hasAudio === true).length,
    }];
  });
  const wanted = one(params.scene);
  const initialScene = wanted && isValidId(wanted) && scenes.some(scene => scene.id === wanted) ? wanted : scenes[0]?.id ?? null;
  return <ExportPanel scenes={scenes} initialScene={initialScene} initialExports={exports} initialLobbyMedia={lobbyMedia} initialJob={currentExportJob()} />;
}
