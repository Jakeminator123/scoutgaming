// Scener i nya Admin: miljöerna (project.lanes), med dem spelbord använder först, och dealernas sparade versioner i ett arkiv.
import { activeBackgroundPan } from '../../../../packages/presentation/contracts/background-pan.mjs';
import { tableStandardFor, usesTableStandard } from '../../../../packages/presentation/contracts/table-standard.mjs';
import { desktopSceneStill, stillRectPercent } from '../../../../packages/presentation/runtime/scene-still.mjs';
import { sceneHref } from './scene-edit.mjs';
import { V3_STATUS, v3Environments } from '../../client/admin/lib/scenes/v3-environments.mjs';
import { backgroundFitsBand, byName, displayName, isImage, layerAssetImage, studioPath, tablesText } from './admin-list-view.mjs';

const asset = (assets, id, role) => { const row = id ? assets.find(item => item.id === id && item.role === role) : null; return isImage(row) ? row : null; };
const percent = rect => { const box = stillRectPercent(rect); return { left: `${box.left}%`, top: `${box.top}%`, width: `${box.width}%`, height: `${box.height}%` }; };
const chosen = layer => layer.default ?? layer.allowed[0] ?? null;
const sized = (row, width, height) => row?.width === width && row?.height === height;
const listed = parts => parts.length > 1 ? `${parts.slice(0, -1).join(', ')} och ${parts.at(-1)}` : parts[0];

/** En äldre scens bild: dess sparade bild, annars bakgrund och bord som i gamla Admins kort (scene-cover.tsx). */
export function laneCover(lane, assets) {
  const picture = asset(assets, lane.illustration, 'illustration');
  if (picture) return { picture: layerAssetImage(picture.id), background: null, table: null, caption: null };
  const { background: backgroundLayer, table: tableLayer } = lane.layers, baked = backgroundLayer.mode === 'baked';
  const background = baked ? null : asset(assets, chosen(backgroundLayer), 'background');
  const table = asset(assets, chosen(tableLayer), 'table');
  const still = desktopSceneStill({ composition: lane.composition, background, table,
    backgroundPan: background ? activeBackgroundPan(lane.backgroundExperience, background.id) : null });
  const place = (row, role) => { const layer = still.layers.find(item => item.role === role); return row && layer ? { url: layerAssetImage(row.id), style: percent(layer.rect) } : null; };
  return { picture: null, background: place(background, 'background'), table: place(table, 'table'), caption: background ? null : baked ? 'Bakgrund i dealerfilmen' : 'Ingen bakgrund vald' };
}

/** En uppmätt scens bild, med gamla Admins geometri (v3-environments.mjs) på Admins adress. */
const measuredCover = ({ background, table, caption }) => ({ picture: null, caption: caption ?? null,
  background: background && { ...background, url: studioPath(background.url) }, table: table && { ...table, url: studioPath(table.url) } });

/** Bordsmanifesten ur dealernas material och versioner, samma som Standardbordet läser (dealer-studio-service.mjs). */
const tableManifests = states => states.flatMap(({ materials, versions }) => [
  ...materials.filter(row => row.role === 'table' && row.manifest).map(row => row.manifest),
  ...versions.map(row => row.manifests?.table).filter(Boolean)]);

/**
 * Det som skiljer miljön från Standard 4: ett djupt brett bord (2048 × 928) ur filmbankens Standardbord, bakgrund i minst
 * 1920 × 1080 (16:9, 4:3-ramen eller ett panorama) och bordets uppmätta placering. Ett bord utan läsbart manifest går
 * inte att jämföra och räknas som avvikelse.
 */
export function standardFourGaps(lane, project, manifests) {
  const { background, table, dealer } = lane.layers, tableId = chosen(table);
  const byId = id => (project.layerAssets ?? []).find(row => row.id === id);
  const standard = tableStandardFor({ dealerId: chosen(dealer), project, manifests, tableId });
  return [standard?.tableId === tableId && sized(byId(tableId), 2048, 928) ? null : 'bord',
    backgroundFitsBand(byId(chosen(background))) ? null : 'bakgrund',
    usesTableStandard(lane.composition, standard) ? null : 'bordets plats'].filter(Boolean);
}

/** Sidans tre delar: miljöerna spelbord använder, övriga miljöer och arkivet. Bara miljöer kan användas av spelbord (sidkartans beslut 1). */
/** Dealers att välja i Ny scen: de som inte är arkiverade, i namnordning. */
export const sceneDealers = dealers => dealers.filter(dealer => !dealer.archived).map(dealer => ({ id: dealer.id, name: dealer.name })).sort(byName);

export function sceneRows({ states, project, rooms }) {
  const open = rooms.filter(room => room.state !== 'archived'), manifests = tableManifests(states);
  const environments = (project.lanes ?? []).map(lane => {
    const tables = open.filter(room => room.compositionId === lane.id).map(room => room.name), gaps = standardFourGaps(lane, project, manifests);
    return { key: lane.id, name: displayName(lane.label, lane.id), href: sceneHref(lane.id), cover: laneCover(lane, project.layerAssets ?? []),
      badge: gaps.length ? { label: 'Blandad', tone: '' } : { label: 'Standard 4', tone: 'ok' },
      lines: [tablesText(tables), gaps.length ? `Avviker: ${listed(gaps)}` : null], used: tables.length > 0 };
  }).sort(byName);
  const archive = v3Environments(states).map(row => ({ key: `${row.dealerId}:${row.id}`, name: displayName(row.name, `Scen ${row.sequence}`), href: row.href, remove: { dealerId: row.dealerId, versionId: row.id },
    badge: V3_STATUS[row.status], lines: [`Dealer: ${row.dealerLabel}`], cover: measuredCover(row.cover) }));
  return { used: environments.filter(row => row.used), unused: environments.filter(row => !row.used), archive };
}
