import {studioRoots} from './studio-roots.mjs';
import { resolve } from 'node:path';
import { readSettings } from './director-settings.mjs';
import { selectPresentation } from './presentation-selection.mjs';
import { studioRenderPersistence, assertRenderStudioWritable } from './studio-render-persistence.mjs';

const LAB_DIR = studioRoots().appRoot;
export function studioStore() {
  return {
    async load() { return (await studioRenderPersistence()).projectStore.load(); },
    async save() { assertRenderStudioWritable(); },
  };
}
export async function studioVideoRegistry() {
  return (await studioRenderPersistence()).videoRegistry();
}
const settingsNow = () => readSettings({ envFiles: [resolve(LAB_DIR, '../../.env'), resolve(LAB_DIR, '.env.local')] });

export function connectionStatus(settings = settingsNow()) {
  const remote = Boolean(settings.remoteUrl && settings.remoteToken);
  const direct = Boolean(settings.baseUrl && settings.gatewayKey);
  return {
    configured: remote || direct,
    provider: remote ? 'render-relay' : direct ? 'openclaw' : 'none',
    message: remote ? 'Render-anslutning inställd. Studio-endpoints måste finnas i driftsatt Director; inget hälsotest är gjort.' : direct ? 'Gateway inställd. Inget modellanrop är verifierat.' : 'Ingen lokal modellanslutning. Regler, editor och videobank fungerar utan OpenClaw.',
    dashboardUrl: 'https://croupier-lab-director.onrender.com/openclaw/',
  };
}

export async function studioInitialData() {
  const [project, videos] = await Promise.all([studioStore().load(), studioVideoRegistry()]);
  return { project, videos, status: connectionStatus() };
}

export { decisionCatalog } from './presentation-selection.mjs';
export { validateVideoBindings } from '../../../packages/presentation/server/default-video-bindings.mjs';
export async function simulateStudio(body, options = {}) {
  return selectPresentation(body, { settings: settingsNow(),...options,videoRegistry: options.videoRegistry ?? await studioVideoRegistry() });
}
