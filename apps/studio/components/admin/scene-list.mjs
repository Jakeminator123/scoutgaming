// Scener i nya Admin: uppmätta (dealerns sparade versioner) och äldre (project.lanes) i en lista.
import { activeBackgroundPan } from '../../../../packages/presentation/contracts/background-pan.mjs';
import { desktopSceneStill, stillRectPercent } from '../../../../packages/presentation/runtime/scene-still.mjs';
import { environmentHref } from '../../../../packages/navigation/admin-navigation.mjs';
import { V3_STATUS, v3Environments } from '../../client/admin/lib/scenes/v3-environments.mjs';
import { byName, displayName, isImage, layerAssetImage, studioPath, tablesText } from './admin-list-view.mjs';

const asset = (assets, id, role) => { const row = id ? assets.find(item => item.id === id && item.role === role) : null; return isImage(row) ? row : null; };
const percent = rect => { const box = stillRectPercent(rect); return { left: `${box.left}%`, top: `${box.top}%`, width: `${box.width}%`, height: `${box.height}%` }; };

/** En äldre scens bild: dess sparade bild, annars bakgrund och bord som i gamla Admins kort (scene-cover.tsx). */
export function laneCover(lane, assets) {
  const picture = asset(assets, lane.illustration, 'illustration');
  if (picture) return { picture: layerAssetImage(picture.id), background: null, table: null, caption: null };
  const { background: backgroundLayer, table: tableLayer } = lane.layers, baked = backgroundLayer.mode === 'baked';
  const background = baked ? null : asset(assets, backgroundLayer.default ?? backgroundLayer.allowed[0], 'background');
  const table = asset(assets, tableLayer.default ?? tableLayer.allowed[0], 'table');
  const still = desktopSceneStill({ composition: lane.composition, background, table,
    backgroundPan: background ? activeBackgroundPan(lane.backgroundExperience, background.id) : null });
  const place = (row, role) => { const layer = still.layers.find(item => item.role === role); return row && layer ? { url: layerAssetImage(row.id), style: percent(layer.rect) } : null; };
  return { picture: null, background: place(background, 'background'), table: place(table, 'table'), caption: background ? null : baked ? 'Bakgrund i dealerfilmen' : 'Ingen bakgrund vald' };
}

/** En uppmätt scens bild, med gamla Admins geometri (v3-environments.mjs) på Admins adress. */
const measuredCover = ({ background, table, caption }) => ({ picture: null, caption: caption ?? null,
  background: background && { ...background, url: studioPath(background.url) }, table: table && { ...table, url: studioPath(table.url) } });

/** Uppmätta först, som i gamla Admin. Bara äldre scener kan användas av spelbord än (sidkartans beslut 1). */
export function sceneRows({ states, lanes, assets, rooms }) {
  const open = rooms.filter(room => room.state !== 'archived');
  const measured = v3Environments(states).map(row => ({ key: `${row.dealerId}:${row.id}`, name: displayName(row.name, `Scen ${row.sequence}`), dealer: row.dealerLabel,
    badge: V3_STATUS[row.status], tables: tablesText([]), href: row.href, cover: measuredCover(row.cover) }));
  const older = lanes.map(lane => ({ key: lane.id, name: displayName(lane.label, lane.id), dealer: null, badge: { label: 'Ej uppmätt', tone: '' },
    tables: tablesText(open.filter(room => room.compositionId === lane.id).map(room => room.name)), href: environmentHref(lane.id), cover: laneCover(lane, assets) })).sort(byName);
  return [...measured, ...older];
}
