// Scenloggen (scenkontrollen, scene-check.mjs): en rad per körning med fönstrens mått, fynden och åtgärden. Servern
// (lib/scene-log-api.mjs) kontrollerar varje rad med validateSceneLogEntry och sätter tiden. Inga importer: delas av
// scenens sida och servern.

/** Fönstren kontrollen komponerar scenen i: layouten spelet väljer och fönstrets mått i px. */
export const SCENE_CHECK_VIEWS = Object.freeze([
  Object.freeze({ id: 'dator', label: 'Dator 16:9', layout: 'desktop', width: 1920, height: 1080 }),
  Object.freeze({ id: 'hogt', label: 'Högt fönster 4:3', layout: 'desktop', width: 1440, height: 1080 }),
  Object.freeze({ id: 'mobil', label: 'Mobil 390 × 844', layout: 'mobile', width: 390, height: 844 }),
]);
/** Checklistans längd och antalet anmärkningar. */
export const SCENE_CHECK_LIMIT = 15, SCENE_CHECK_REMARKS = 3;

export const SCENE_LOG_SCHEMA = 'scenlogg/1';
export const SCENE_LOG_LIMIT = 30;
export const SCENE_LOG_TRIGGERS = Object.freeze(['sparad', 'kontroll', 'rättning', 'nytt-utkast']);
const FIX_IDS = ['standard', 'plats', 'sko'];
const ITEM_ID = /^[a-z][a-z0-9-]{0,39}$/;
const text = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
const exact = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).sort().join(',') === [...keys].sort().join(',');

/** Loggradens form, strikt (servern kontrollerar varje rad den tar emot). Svarar med raden eller kastar. */
export function validateSceneLogEntry(value) {
  const fail = () => { throw new TypeError('invalid_scene_log_entry'); };
  if (!exact(value, ['schema', 'trigger', 'views', 'findings', 'action']) || value.schema !== SCENE_LOG_SCHEMA || !SCENE_LOG_TRIGGERS.includes(value.trigger)) fail();
  if (!Array.isArray(value.views) || value.views.length > SCENE_CHECK_VIEWS.length) fail();
  for (const row of value.views) {
    if (!exact(row, ['id', 'width', 'height', 'railPx']) || !SCENE_CHECK_VIEWS.some(view => view.id === row.id && view.width === row.width && view.height === row.height)
      || !(row.railPx === null || Number.isSafeInteger(row.railPx) && Math.abs(row.railPx) < 100000)) fail();
  }
  if (!Array.isArray(value.findings) || value.findings.length > SCENE_CHECK_LIMIT || value.findings.filter(row => row?.remark === true).length > SCENE_CHECK_REMARKS) fail();
  for (const row of value.findings) if (!exact(row, ['id', 'text', 'remark']) || !ITEM_ID.test(row.id) || !text(row.text, 300) || typeof row.remark !== 'boolean') fail();
  const action = value.action;
  if (action !== null) {
    if (exact(action, ['kind', 'applied']) && action.kind === 'rätta') { if (!Array.isArray(action.applied) || action.applied.some(fix => !FIX_IDS.includes(fix)) || new Set(action.applied).size !== action.applied.length) fail(); }
    else if (!exact(action, ['kind']) || action.kind !== 'nytt-utkast') fail();
  }
  return value;
}
