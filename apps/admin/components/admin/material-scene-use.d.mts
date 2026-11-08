import type { StudioProject } from '../../../../packages/presentation/contracts/studio-model.mjs';

export type SceneUseScene = { id: string; name: string; href: string; background: string | null; table: string | null; tables: string[]; companies: { name: string; href: string }[] };
export type SceneUseChoices = { scenes: SceneUseScene[]; backgrounds: string[] };
export type SceneUseMaterial = { id: string; role: string };
export function sceneUseChoices(options: { project: StudioProject; manifests?: readonly unknown[]; administration?: unknown }): SceneUseChoices;
export function sceneUseTargets(choices: SceneUseChoices, material: SceneUseMaterial): (SceneUseScene & { current: boolean })[];
export function putMaterialInScene(options: {
  client: { load(): Promise<{ project: StudioProject }>; save(project: StudioProject): Promise<StudioProject> };
  readPlacement: (dealerId: string, sceneId: string, tableId: string) => Promise<{ status?: string } | null>;
  sceneId: string; material: SceneUseMaterial;
}): Promise<{ changed: boolean }>;
