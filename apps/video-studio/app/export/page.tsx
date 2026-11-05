// /export: spela in en scen till MP4 och se tidigare exporter. Tar emot ?scene=<id> (knappen
// Exportera video i studion). Två vägar (README §7): lokalt headless Chromium + ffmpeg (jobb via
// /api/export, med lobbymedia), och i webbläsaren (flikfångst + WebCodecs). På webben finns ingen
// serverexport (R3), så sidan visar bara webbläsarens export; lokalt finns den på ?browser=1.
import type { Metadata } from 'next';
import { listAll, studioRoot } from '../../lib/coordinates/store.mjs';
import { readMediaIndex } from '../../lib/coordinates/media.mjs';
import { isValidId } from '../../lib/coordinates/validate.mjs';
import { buildTimeline } from '../../lib/clipmap/timeline.mjs';
import { currentExportJob, listExports, listLobbyMedia } from '../../lib/export/jobs.mjs';
import { skapaUrl } from '../../lib/base-path.mjs';
import { runsOnVercel } from '../../lib/platform.mjs';
import { ExportPanel, type SceneOption } from './export-panel';
import { WebExportPanel } from './web-export-panel';

export const metadata: Metadata = { title: 'Export · Dealer Studio' };
export const dynamic = 'force-dynamic';

type Search = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? null;

export default async function ExportPage({ searchParams }: { searchParams: Promise<Search> }) {
  const params = await searchParams;
  const wanted = one(params.scene);
  const web = runsOnVercel();
  if (web || one(params.browser) === '1') {
    const [lists, index] = await Promise.all([listAll(), readMediaIndex()]);
    const initial = wanted && isValidId(wanted) && lists.scene.some(item => item.id === wanted && item.doc) ? wanted : null;
    return <WebExportPanel lists={lists} index={index} initialScene={initial} canSave={web} serverExportHref={web ? null : skapaUrl('/export')} />;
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
  const initialScene = wanted && isValidId(wanted) && scenes.some(scene => scene.id === wanted) ? wanted : scenes[0]?.id ?? null;
  return <ExportPanel scenes={scenes} initialScene={initialScene} initialExports={exports} initialLobbyMedia={lobbyMedia} initialJob={currentExportJob()} browserExportHref={skapaUrl('/export?browser=1')} />;
}
