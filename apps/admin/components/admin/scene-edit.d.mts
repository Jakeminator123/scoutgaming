import type { Catalog } from '../../client/admin/lib/connected-studio.mjs';
import type { StudioLane, StudioProject } from '../../../../packages/presentation/contracts/studio-model.mjs';

export function sceneHref(id: string): string;
export function scenePlaceHref(id: string): string;
export function sceneFor(project: { lanes?: StudioLane[] }, segment: string): StudioLane | null;
/** `gap` är etiketten på en för liten bakgrund; den går att välja bara när den redan är scenens. */
export function sceneBackgrounds(project: StudioProject, lane: StudioLane): { id: string; name: string; image: string; gap?: string }[];
export function sceneBackgroundOptions(rows: readonly { id: string; name: string; gap?: string }[], saved: StudioLane, draft: StudioLane): [string, string, boolean][];
export type SceneTableChoice = { id: string; name: string; own: boolean; standard: boolean; sameMeasures: boolean };
export function sceneTables(project: StudioProject, lane: StudioLane, manifests?: readonly unknown[]): SceneTableChoice[];
export function withBackground(saved: StudioLane, draft: StudioLane, backgroundId: string): StudioLane;
export function dropsMotion(saved: StudioLane, draft: StudioLane): boolean;
export function withTable(project: StudioProject, draft: StudioLane, tableId: string, standard: unknown): StudioLane | null;
export type DetailPlace = { x: number; y: number; width: number; behind?: true };
export type SceneDetailChoice = { kind: string; label: string; place: DetailPlace; standard: DetailPlace; assets: { id: string; name: string }[]; assetId: string };
export function sceneDetails(project: StudioProject, lane: StudioLane): SceneDetailChoice[];
export function withDetail(draft: StudioLane, detail: Pick<SceneDetailChoice, 'kind' | 'place'>, assetId: string): StudioLane;
export const DETAIL_PLACE_FIELDS: ReadonlyArray<readonly ['x' | 'y' | 'width', string]>;
export function detailPlacePercent(place: DetailPlace): DetailPlace;
export function withDetailPlace(draft: StudioLane, kind: string, field: 'x' | 'y' | 'width', percent: number): StudioLane;
export function sceneChanged(saved: StudioLane, draft: StudioLane): boolean;
export function withScene(project: StudioProject, lane: StudioLane): StudioProject;
export function sceneTablesInUse(catalog: Catalog | null | undefined, laneId: string): { id: string; name: string; company: string; href: string }[];
export function sceneStandardQuery(lane: StudioLane): { dealerId: string; tableId: string };
export function withScenesReset(project: StudioProject, scenes: readonly { id: string; name: string }[], standards: Record<string, unknown>, tables?: Record<string, unknown>): { project: StudioProject; done: string[]; failed: string[] };
