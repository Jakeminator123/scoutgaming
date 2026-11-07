// Utseende (Jakob 2026-11-07): a spelbord is not tied to one background or one table. The player chooses both in the game
// among the company's published options; the dealer stays the table's own. An option is offered only when it follows the
// standard: a background image of at least the band's 1920 × 1080 (scene-standard.mjs backgroundFitsBand: 16:9, the 4:3
// frame or a wider panorama; the one rule Admin's scene and material badges use too), and a table graphic of the table
// standard's size (table-standard.mjs) whose measured row stands on the same dealer and table planes as the spelbord's
// scene, so cards and boxes stay where they are.
// The publication (frozen-presentation-capture.mjs) widens each scene it freezes with the other scenes' options, so the
// package carries them and every reader (binding, layers, grants) serves exactly what was published. The game's menu
// (player-choices.mjs appearanceOptions) lists what the package carries.
import {backgroundFitsBand} from './scene-standard.mjs';
import {TABLE_STANDARD} from './table-standard.mjs';
import {selectableLayerBases} from './background-playback-policy.mjs';

const MAX_ALLOWED = 32;
const image = asset => typeof asset?.contentType === 'string' && asset.contentType.startsWith('image/');
const sized = (asset, {width, height}) => asset?.width === width && asset?.height === height;
const canonical = value => Array.isArray(value) ? `[${value.map(canonical).join(',')}]`
  : value && typeof value === 'object' ? `{${Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',')}}` : JSON.stringify(value ?? null);

/** A background image of at least the band's 1920 × 1080 both ways (16:9, the 4:3 frame or a panorama), whatever its width. */
export const backgroundFollowsStandard = asset => asset?.role === 'background' && image(asset) && backgroundFitsBand(asset);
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

/**
 * The project with each selected scene offering the other selected scenes' standard backgrounds and tables. A scene keeps
 * everything it had (its own default first); a background goes to scenes with a separate image background, a table to
 * scenes with the same placement (placementKey), with its measured row. Nothing outside selectedLaneIds changes.
 */
export function withCompanyAppearance(project, selectedLaneIds) {
  const assets = project?.layerAssets ?? [], byId = new Map(assets.map(asset => [asset.id, asset]));
  const selected = (selectedLaneIds ?? []).map(id => (project?.lanes ?? []).find(lane => lane?.id === id)).filter(Boolean);
  if (selected.length < 2) return project;
  const backgrounds = [...new Set(selected.flatMap(backgroundBases))].filter(id => backgroundFollowsStandard(byId.get(id)));
  const tables = selected.flatMap(lane => {
    const key = placementKey(lane.composition), bases = tableBases(lane);
    return (lane.composition?.blackjackTables ?? []).filter(row => bases.includes(row.tableId) && tableFollowsStandard(byId.get(row.tableId)))
      .map(row => ({key, row}));
  });
  let changed = false;
  const lanes = project.lanes.map(lane => {
    if (!selected.includes(lane)) return lane;
    const next = structuredClone(lane), background = next.layers.background, table = next.layers.table;
    if (background.enabled && background.mode === 'image') {
      for (const id of backgrounds) if (!background.allowed.includes(id) && background.allowed.length < MAX_ALLOWED) { background.allowed.push(id); changed = true; }
    }
    const key = placementKey(next.composition);
    if (table.enabled && key && next.composition.blackjackTables?.length) {
      for (const {key: own, row} of tables) {
        if (own !== key || table.allowed.includes(row.tableId) || table.allowed.length >= MAX_ALLOWED) continue;
        table.allowed.push(row.tableId); next.composition.blackjackTables.push(structuredClone(row)); changed = true;
      }
    }
    return next;
  });
  return changed ? {...project, lanes} : project;
}
