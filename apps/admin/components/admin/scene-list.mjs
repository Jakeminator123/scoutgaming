// Scener i nya Admin: miljöerna (project.lanes), med dem spelbord använder först, och dealernas sparade versioner i ett arkiv.
import { activeBackgroundPan } from '../../../../packages/presentation/contracts/background-pan.mjs';
import { tableStandardFor, usesTableStandard } from '../../../../packages/presentation/contracts/table-standard.mjs';
import { desktopSceneStill, stillRectPercent } from '../../../../packages/presentation/runtime/scene-still.mjs';
import { sceneHref } from './scene-edit.mjs';
import { V3_STATUS, v3Environments } from '../../client/admin/lib/scenes/v3-environments.mjs';
import { backgroundFollowsStandard } from '../../../../packages/presentation/contracts/appearance-options.mjs';
import { byName, displayName, isImage, layerAssetImage, studioPath, tablesText } from './admin-list-view.mjs';

const asset = (assets, id, role) => { const row = id ? assets.find(item => item.id === id && item.role === role) : null; return isImage(row) ? row : null; };
const percent = rect => { const box = stillRectPercent(rect); return { left: `${box.left}%`, top: `${box.top}%`, width: `${box.width}%`, height: `${box.height}%` }; };
const chosen = layer => layer.default ?? layer.allowed[0] ?? null;
const sized = (row, width, height) => row?.width === width && row?.height === height;
const listed = parts => parts.length > 1 ? `${parts.slice(0, -1).join(', ')} och ${parts.at(-1)}` : parts[0];

// Detaljen nedanför relingen (scene-still `rail`) som CSS-klippning i procent av detaljens egen ruta.
const belowRailClip = ({ rect: [x, y, width, height], rail }) => {
  const at = ([px, py]) => `${(px - x) / width * 100}% ${(py - y) / height * 100}%`;
  return `polygon(${[...rail.map(at), at([rail.at(-1)[0], y + height]), at([rail[0][0], y + height])].join(', ')})`;
};

/** En äldre scens bild: dess sparade bild, annars bakgrund och bord som i gamla Admins kort (scene-cover.tsx), med scenens
 * detaljer (skon) i spelets ordning (scene-still.mjs): en detalj bakom dealern ligger hel under bordet och nedanför bordets
 * reling över det (under: före bordet; klippningen längs relingen). */
export function laneCover(lane, assets) {
  const picture = asset(assets, lane.illustration, 'illustration');
  if (picture) return { picture: layerAssetImage(picture.id), background: null, table: null, caption: null };
  const { background: backgroundLayer, table: tableLayer } = lane.layers, baked = backgroundLayer.mode === 'baked';
  const background = baked ? null : asset(assets, chosen(backgroundLayer), 'background');
  const table = asset(assets, chosen(tableLayer), 'table');
  const detailAssets = new Map((lane.composition?.details ?? []).map(row => [row.kind, asset(assets, row.assetId, 'detail')]).filter(([, row]) => row));
  const still = desktopSceneStill({ composition: lane.composition, background, table, details: Object.fromEntries(detailAssets), tableId: table?.id ?? null,
    backgroundPan: background ? activeBackgroundPan(lane.backgroundExperience, background.id) : null });
  const place = (row, role) => { const layer = still.layers.find(item => item.role === role); return row && layer ? { url: layerAssetImage(row.id), style: percent(layer.rect) } : null; };
  const tableAt = still.layers.findIndex(item => item.role === 'table');
  const details = still.layers.flatMap((layer, index) => layer.role !== 'detail' ? [] : [{ url: layerAssetImage(detailAssets.get(layer.kind).id),
    style: { ...percent(layer.rect), ...(layer.rail ? { clipPath: belowRailClip(layer) } : {}) }, under: tableAt >= 0 && index < tableAt }]);
  return { picture: null, background: place(background, 'background'), table: place(table, 'table'), details, caption: background ? null : baked ? 'Bakgrund i dealerfilmen' : 'Ingen bakgrund vald' };
}

/** En uppmätt scens bild, med gamla Admins geometri (v3-environments.mjs) på Admins adress. */
const measuredCover = ({ background, table, caption }) => ({ picture: null, caption: caption ?? null,
  background: background && { ...background, url: studioPath(background.url) }, table: table && { ...table, url: studioPath(table.url) } });

/** Bordsmanifesten ur dealernas material och versioner, samma som Standardbordet läser (dealer-studio-service.mjs). */
const tableManifests = states => states.flatMap(({ materials, versions }) => [
  ...materials.filter(row => row.role === 'table' && row.manifest).map(row => row.manifest),
  ...versions.map(row => row.manifests?.table).filter(Boolean)]);

/**
 * Det som skiljer scenen från standarden: standardbordet (bord A, 2048 × 928) ur filmbankens Standardbord, bakgrund i minst
 * 1920 × 1080 (backgroundFollowsStandard i appearance-options.mjs: en bild, 16:9, 4:3-ramen eller ett panorama; samma
 * funktion som materialets märke och spelarens val, så en video i rätt storlek följer inte standarden) och bordets uppmätta placering. Ett bord utan läsbart manifest går inte att jämföra och räknas
 * som avvikelse.
 */
export function standardFourGaps(lane, project, manifests) {
  const { background, table, dealer } = lane.layers, tableId = chosen(table);
  const byId = id => (project.layerAssets ?? []).find(row => row.id === id);
  const standard = tableStandardFor({ dealerId: chosen(dealer), project, manifests, tableId });
  return [standard?.tableId === tableId && sized(byId(tableId), 2048, 928) ? null : 'bord',
    backgroundFollowsStandard(byId(chosen(background))) ? null : 'bakgrund',
    usesTableStandard(lane.composition, standard) ? null : 'bordets plats'].filter(Boolean);
}

/** Dealers att välja i Ny scen: de som inte är arkiverade, i namnordning. */
export const sceneDealers = dealers => dealers.filter(dealer => !dealer.archived).map(dealer => ({ id: dealer.id, name: dealer.name })).sort(byName);

/** Märket för bordsstandarden: grönt när inget avviker, annars orange med det som avviker. */
export const FOLLOWS_STANDARD = 'Följer standarden';
export const standardBadge = gaps => gaps.length ? { label: `Avviker: ${listed(gaps)}`, tone: 'warn' } : { label: FOLLOWS_STANDARD, tone: 'ok' };
/** Det Återställ till standarden rättar: bordet och bordets plats. Bakgrunden byts på scenens sida. */
const RESETTABLE = ['bord', 'bordets plats'];

/**
 * Sidans tre delar: miljöerna spelbord använder, övriga miljöer och arkivet. Bara miljöer kan användas av spelbord (sidkartans
 * beslut 1). Miljöerna är V2 (scener i Admin), arkivets sparade versioner V3 (dealerns sida); kortet säger vilken (version).
 */
export function sceneRows({ states, project, rooms }) {
  const open = rooms.filter(room => room.state !== 'archived'), manifests = tableManifests(states);
  const environments = (project.lanes ?? []).map(lane => {
    const tables = open.filter(room => room.compositionId === lane.id).map(room => room.name), gaps = standardFourGaps(lane, project, manifests);
    return { key: lane.id, name: displayName(lane.label, lane.id), href: sceneHref(lane.id), cover: laneCover(lane, project.layerAssets ?? []),
      version: 'v2', badge: standardBadge(gaps), follows: !gaps.length, gaps: gaps.length ? `Avviker: ${listed(gaps)}` : null,
      resettable: gaps.some(gap => RESETTABLE.includes(gap)), lines: [tablesText(tables)], used: tables.length > 0 };
  }).sort(byName);
  const archive = v3Environments(states).map(row => ({ key: `${row.dealerId}:${row.id}`, name: displayName(row.name, `Scen ${row.sequence}`), href: row.href, remove: { dealerId: row.dealerId, versionId: row.id },
    version: 'v3', badge: V3_STATUS[row.status], lines: [`Dealer: ${row.dealerLabel}`], cover: measuredCover(row.cover) }));
  return { used: environments.filter(row => row.used), unused: environments.filter(row => !row.used), archive };
}

/** Scenerna Återställ alla scener till standarden ändrar: de vars bord eller bordets plats avviker. */
export const resettableScenes = rows => rows.filter(row => row.resettable).map(row => ({ id: row.key, name: row.name }));
