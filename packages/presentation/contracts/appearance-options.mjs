// Utseende (Jakob 2026-11-07): a spelbord is not tied to one background or one table. The player chooses both in the game
// among the company's published options; the dealer stays the table's own.
// The company's options come from its tilldelning (apps/admin/lib/partner-assignment.mjs). A list Admin has stated
// (`assignment.backgrounds`, `assignment.tables`) is the truth for its layer: every frozen scene offers exactly that list,
// placed where it can be, and its own default. Without a stated list the options are derived as before: an option is
// offered only when it follows the standard, a background image of at least the band's 1920 × 1080 (scene-standard.mjs
// backgroundFitsBand: 16:9, the 4:3 frame or a wider panorama; the one rule Admin's scene and material badges use too),
// and a table graphic of the table standard's size (table-standard.mjs) whose measured row stands on the same dealer and
// table planes as the spelbord's scene, so cards and boxes stay where they are.
// A stated background is offered whatever its size (the tilldelning flags a small one); a stated table still needs real
// geometry: the scene's own measured row, or the standard's size and a measured row from a scene with the same placement.
// The publication (frozen-presentation-capture.mjs) applies this to the scenes it freezes, so the package carries the
// options and every reader (binding, layers, grants) serves exactly what was published. The game's menu
// (player-choices.mjs appearanceOptions) lists what the package carries.
import {backgroundFitsBand} from './scene-standard.mjs';
import {TABLE_STANDARD} from './table-standard.mjs';
import {selectableLayerBases} from './background-playback-policy.mjs';
import {backgroundExperienceAssetIds} from './background-experience.mjs';

const MAX_ALLOWED = 32;
const image = asset => typeof asset?.contentType === 'string' && asset.contentType.startsWith('image/');
const sized = (asset, {width, height}) => asset?.width === width && asset?.height === height;
const canonical = value => Array.isArray(value) ? `[${value.map(canonical).join(',')}]`
  : value && typeof value === 'object' ? `{${Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',')}}` : JSON.stringify(value ?? null);

/** A background image of at least the band's 1920 × 1080 both ways (16:9, the 4:3 frame or a panorama), whatever its width. */
export const backgroundFollowsStandard = asset => asset?.role === 'background' && image(asset) && backgroundFitsBand(asset);
/** A background image smaller than the band: offered when Admin states it, shown with a mark. */
export const backgroundTooSmall = asset => asset?.role === 'background' && image(asset) && !backgroundFitsBand(asset);
/** A table graphic in the standard's size (the deep wide table, 2048 × 928). */
export const tableFollowsStandard = asset => asset?.role === 'table' && image(asset) && sized(asset, TABLE_STANDARD.table);

/** Where a scene puts its dealer and table: two scenes with the same key place a measured table row alike. */
export function placementKey(composition) {
  if (!composition) return null;
  const plane = layout => ({dealer:composition[layout]?.dealer ?? null, table:composition[layout]?.table ?? null});
  return canonical({desktop:plane('desktop'), mobile:plane('mobile'), dealerSplit:composition.dealerSplit ?? null, tableFront:composition.tableFront ?? null});
}

const backgroundBases = lane => lane.layers.background.enabled && lane.layers.background.mode === 'image'
  ? selectableLayerBases(lane.layers.background.allowed, lane.backgroundPlayback, lane.layers.background.default) : [];
const tableBases = lane => lane.layers.table.enabled ? selectableLayerBases(lane.layers.table.allowed, lane.tablePlayback, lane.layers.table.default) : [];
const statedList = value => Array.isArray(value) ? [...new Set(value.filter(id => typeof id === 'string'))] : null;
const unusable = (asset, role) => !asset || asset.role !== role ? 'missing' : image(asset) ? null : 'not-image';
// The same options in another order are no change: the scene keeps its own list, so an unchanged scene is never republished.
const sameOptions = (a, b) => a.length === b.length && a.every(id => b.includes(id));

/**
 * The project with each selected scene's background and table options for one company, and what it could not offer.
 * assigned: the company's stated lists ({backgrounds?, tables?}); a missing list keeps the derivation for its layer, where each
 * selected scene offers the other selected scenes' standard options (at least two scenes). A scene keeps its default (first)
 * and its playback clips. Nothing outside selectedLaneIds changes, and the saved project is never changed.
 * derive: false leaves a layer without a stated list as it is (Får använda lays the lists over frozen scenes, which already
 * carry what their own publication derived).
 * notOffered: one row per stated material a scene cannot offer: {role, id, laneId, dealerId, reason}, reason one of
 * 'missing' (not in the library with that role), 'not-image', 'fixed-background' (the scene's background is baked or a film), 'no-table-layer',
 * 'placement' (no measured row for the scene's placement) or 'full' (32 options).
 */
export function companyAppearance(project, selectedLaneIds, assigned = null, {derive: deriving = true} = {}) {
  const assets = project?.layerAssets ?? [], byId = new Map(assets.map(asset => [asset.id, asset]));
  const selected = (selectedLaneIds ?? []).map(id => (project?.lanes ?? []).find(lane => lane?.id === id)).filter(Boolean);
  const statedBackgrounds = statedList(assigned?.backgrounds), statedTables = statedList(assigned?.tables);
  const derive = deriving && selected.length >= 2;
  const backgrounds = derive && !statedBackgrounds ? [...new Set(selected.flatMap(backgroundBases))].filter(id => backgroundFollowsStandard(byId.get(id))) : [];
  const tables = derive && !statedTables ? selected.flatMap(lane => {
    const key = placementKey(lane.composition), bases = tableBases(lane);
    return (lane.composition?.blackjackTables ?? []).filter(row => bases.includes(row.tableId) && tableFollowsStandard(byId.get(row.tableId)))
      .map(row => ({key, row}));
  }) : [];
  // A stated table's measured rows, from any scene in the library: the geometry belongs to the placement, not to a scene.
  const measured = statedTables ? (project?.lanes ?? []).flatMap(lane => {
    const key = placementKey(lane.composition);
    return (lane.composition?.blackjackTables ?? []).filter(row => statedTables.includes(row.tableId) && tableFollowsStandard(byId.get(row.tableId)))
      .map(row => ({key, row}));
  }) : [];
  const notOffered = [];
  let changed = false;
  const lanes = (project?.lanes ?? []).map(lane => {
    if (!selected.includes(lane) || !statedBackgrounds && !statedTables && !derive) return lane;
    const next = structuredClone(lane), background = next.layers.background, table = next.layers.table;
    const report = (role, id, reason) => notOffered.push({role, id, laneId:lane.id, dealerId:lane.layers.dealer.default ?? null, reason});
    if (statedBackgrounds) {
      if (background.enabled && background.mode === 'image') {
        const bases = selectableLayerBases(background.allowed, lane.backgroundPlayback, background.default);
        const experience = backgroundExperienceAssetIds(lane.backgroundExperience);
        const allowed = background.allowed.filter(id => id === background.default || !bases.includes(id) || experience.includes(id));
        for (const id of statedBackgrounds) {
          if (allowed.includes(id)) continue;
          const problem = unusable(byId.get(id), 'background');
          if (problem) { report('background', id, problem); continue; }
          if (allowed.length >= MAX_ALLOWED) { report('background', id, 'full'); continue; }
          allowed.push(id);
        }
        if (!sameOptions(allowed, background.allowed)) { background.allowed = allowed; changed = true; }
      } else for (const id of statedBackgrounds) if (id !== background.default) report('background', id, 'fixed-background');
    } else if (background.enabled && background.mode === 'image') {
      for (const id of backgrounds) if (!background.allowed.includes(id) && background.allowed.length < MAX_ALLOWED) { background.allowed.push(id); changed = true; }
    }
    const key = placementKey(next.composition), rows = next.composition?.blackjackTables ?? [];
    if (statedTables) {
      if (table.enabled) {
        const bases = selectableLayerBases(table.allowed, lane.tablePlayback, table.default);
        const allowed = table.allowed.filter(id => id === table.default || !bases.includes(id)), added = [];
        for (const id of statedTables) {
          if (allowed.includes(id)) continue;
          const problem = unusable(byId.get(id), 'table');
          if (problem) { report('table', id, problem); continue; }
          // A table the scene already offers keeps its own geometry; another needs a measured row for this placement.
          const own = table.allowed.includes(id);
          const row = own ? null : key && rows.length ? measured.find(item => item.key === key && item.row.tableId === id)?.row : null;
          if (!own && !row) { report('table', id, 'placement'); continue; }
          if (allowed.length >= MAX_ALLOWED) { report('table', id, 'full'); continue; }
          allowed.push(id);
          if (row) added.push(structuredClone(row));
        }
        if (!sameOptions(allowed, table.allowed)) {
          table.allowed = allowed; changed = true;
          // A measured row stays only for a table the scene offers (validateCompositionSettings).
          if (next.composition) {
            const kept = [...rows.filter(row => allowed.includes(row.tableId)), ...added];
            if (kept.length) next.composition.blackjackTables = kept; else delete next.composition.blackjackTables;
          }
        }
      } else for (const id of statedTables) if (id !== table.default) report('table', id, 'no-table-layer');
    } else if (table.enabled && key && rows.length) {
      for (const {key: own, row} of tables) {
        if (own !== key || table.allowed.includes(row.tableId) || table.allowed.length >= MAX_ALLOWED) continue;
        table.allowed.push(row.tableId); next.composition.blackjackTables.push(structuredClone(row)); changed = true;
      }
    }
    return next;
  });
  return {project:changed ? {...project, lanes} : project, notOffered};
}
