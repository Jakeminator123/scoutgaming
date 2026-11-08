export type SceneCheckView = { id: 'dator' | 'hogt' | 'mobil'; label: string; layout: 'desktop' | 'mobile'; width: number; height: number };
export const SCENE_CHECK_VIEWS: readonly SceneCheckView[];
export const SCENE_CHECK_LIMIT: number;
export const SCENE_CHECK_REMARKS: number;
export const SCENE_LOG_SCHEMA: 'scenlogg/1';
export const SCENE_LOG_LIMIT: number;
export type SceneLogTrigger = 'sparad' | 'kontroll' | 'rättning' | 'nytt-utkast';
export const SCENE_LOG_TRIGGERS: readonly SceneLogTrigger[];
export type SceneFix = 'standard' | 'plats' | 'sko';
export type SceneLogAction = null | { kind: 'rätta'; applied: SceneFix[] } | { kind: 'nytt-utkast' };
export type SceneLogEntry = {
  schema: 'scenlogg/1'; trigger: SceneLogTrigger;
  views: { id: SceneCheckView['id']; width: number; height: number; railPx: number | null }[];
  findings: { id: string; text: string; remark: boolean }[];
  action: SceneLogAction;
};
/** En sparad rad: servern sätter tiden. */
export type SceneLogRow = SceneLogEntry & { at: string };
export function validateSceneLogEntry(value: unknown): SceneLogEntry;
