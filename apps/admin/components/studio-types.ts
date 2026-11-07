import { isActiveDealerId } from '../../../packages/presentation/contracts/dealer-identity.mjs';
import type { DealerId, StudioAsset, StudioProject, StudioVariant } from '../../../packages/presentation/contracts/studio-model.mjs';
import { labUrl, stripLabBasePath } from "../lib/lab-url.mjs";
import { canonicalControlHref } from '../../../packages/navigation/control-flow.mjs';

export type DirectorMode = 'off' | 'rules' | 'random' | 'shadow' | 'active';

export interface ConnectionStatus {
  configured?: boolean;
  provider?: string;
  mode?: string;
  reachable?: boolean;
  message?: string;
  dashboardUrl?: string;
  [key: string]: unknown;
}

export interface SimulationResult {
  decision?: { variantId?: string; reason?: string; [key: string]: unknown };
  trace?: unknown;
  eligible?: (string | { id?: string; variantId?: string; label?: string })[];
  variant?: StudioVariant;
  asset?: StudioAsset;
  videoGenerationId?: string | null;
  provider?: string;
  [key: string]: unknown;
}

const EDITOR_TABS = new Set(['event', 'triggers', 'variants']);

// Public document URL plus dealer, event, an optional variant and an optional allowlisted tab.
export function studioHref(path: string, selection: { dealerId?: string; eventId?: string; variantId?: string; tab?: string; situation?: string; laneId?: string; operatorId?: string; tableId?: string } = {}) {
  const base = path.split(/[?#]/, 1)[0];
  const params = new URLSearchParams(path.includes('?') ? path.slice(path.indexOf('?') + 1).split('#', 1)[0] : '');
  if (selection.dealerId) params.set('dealer', selection.dealerId);
  if (selection.eventId) params.set('event', selection.eventId);
  if (selection.variantId) params.set('variant', selection.variantId);
  if (selection.situation) params.set('situation', selection.situation);
  if (selection.laneId) params.set('composition', selection.laneId);
  if (selection.operatorId) params.set('operator', selection.operatorId);
  if (selection.tableId) params.set('table', selection.tableId);
  if (selection.tab === 'chat' || (selection.tab && EDITOR_TABS.has(selection.tab))) params.set('tab', selection.tab);
  const query = params.toString();
  return labUrl(canonicalControlHref(query ? `${base}?${query}` : base));
}

// Current document path with the selection written into dealer and event.
// Editor tab is kept only on the events page. OpenClaw chat tab is kept only there.
// A variant is kept only where a video binding targets it: events and videos.
export function selectionHref(pathname: string, search: string, dealerId: string, eventId: string, variantId = '') {
  const path = stripLabBasePath((pathname || '/').split(/[?#]/, 1)[0]) || '/';
  const tab = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search).get('tab') ?? '';
  const onEvents = path === '/events' || path.endsWith('/events');
  const onVideos = path === '/videos' || path.endsWith('/videos');
  const onOpenClaw = path === '/openclaw' || path.endsWith('/openclaw');
  const previous = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const situation = previous.get('event') === eventId ? previous.get('situation') ?? undefined : undefined;
  const nextTab = onEvents && EDITOR_TABS.has(tab) ? tab : onOpenClaw && tab === 'chat' ? tab : undefined;
  return studioHref(path, { dealerId, eventId, variantId: onEvents || onVideos ? variantId : undefined, tab: nextTab, situation, laneId: previous.get('composition') ?? previous.get('lane') ?? undefined, operatorId: previous.get('operator') ?? undefined, tableId: previous.get('table') ?? undefined });
}

/** Active views never remove historical dealers from the saved project. */
export function activeStudioDealers<T extends { id: string }>(project: { dealers: readonly T[] }): T[] {
  return project.dealers.filter(dealer => isActiveDealerId(dealer.id));
}

export function resolveStudioDealerId(project: StudioProject, initial?: string): DealerId {
  const match = activeStudioDealers(project).find(item => item.id === initial);
  return (match?.id ?? '') as DealerId;
}

export function resolveStudioEventId(project: StudioProject, initial?: string) {
  return initial && project.events.some(item => item.id === initial) ? initial : project.events[0].id;
}

export async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(labUrl(url), { ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = typeof data.error === 'string' ? data.error : typeof data.message === 'string' ? data.message : 'Begäran misslyckades.';
    throw Object.assign(new Error(`${detail}${Array.isArray(data.errors) ? ` ${data.errors.join(' ')}` : ''}`),{statusCode:response.status,...(typeof data.code==='string'?{code:data.code}:{})});
  }
  return data as T;
}
