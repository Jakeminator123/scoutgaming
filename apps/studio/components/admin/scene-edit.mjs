// Scenens sida i Admin: vad som går att välja och hur ett val ändrar scenen. Inga anrop här.
import { registeredTableStandard } from '../../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import { DETAIL_KINDS, detailsInDrawOrder } from '../../../../packages/presentation/contracts/scene-details.mjs';
import { filmBankFor } from '../../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import { laneWithTableStandard, standardDetails } from '../../../../packages/presentation/contracts/table-standard.mjs';
import { companyHref } from './admin-companies.mjs';
import { layerAssetImage } from './admin-list-view.mjs';
import { ADMIN_BASE } from './admin-menu.mjs';
import { standardBackgrounds } from './dealer-table-flow.mjs';

const chosen = layer => layer.default ?? layer.allowed[0] ?? null;
const plain = label => String(label ?? '').replace(/\s*\([^)]*\)\s*$/, '') || String(label ?? '');
// Nycklarnas ordning säger inget: en scen som fått tillbaka sin rörelse är samma scen.
const canonical = value => Array.isArray(value) ? `[${value.map(canonical).join(',')}]`
  : value && typeof value === 'object' ? `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}` : JSON.stringify(value ?? null);
const same = (a, b) => canonical(a) === canonical(b);
/** Bordets namn utan beskrivningen efter punkten: "Djupt olivbord J3 · oliv läder, valnöt, ben" blir "Djupt olivbord J3". */
const tableName = label => plain(label).split(' · ')[0];

export const sceneHref = id => `${ADMIN_BASE}/scenes/${encodeURIComponent(id)}`;
/** Bordets plats: gamla Admins placeringsverktyg för scenen, på en egen sida under scenen. */
export const scenePlaceHref = id => `${sceneHref(id)}/plats`;

/** Scenen för adressens id. Next kan lämna segmentet kodat, och ett trasigt segment är bara en okänd scen. */
export function sceneFor(project, segment) {
  let id;
  try { id = decodeURIComponent(segment); } catch { return null; }
  return (project.lanes ?? []).find(lane => lane.id === id) ?? null;
}

/** Bakgrunderna att välja bland: de i 1920 × 1080, och scenens egen när den inte är en av dem. */
export function sceneBackgrounds(project, lane) {
  const rows = standardBackgrounds(project), current = chosen(lane.layers.background);
  const own = current && !rows.some(row => row.id === current) ? (project.layerAssets ?? []).find(row => row.id === current) : null;
  return own ? [{ id: own.id, name: plain(own.label), image: layerAssetImage(own.id) }, ...rows] : rows;
}

/**
 * Borden att välja bland: dealerns djupa breda standardbord (2048 × 928, filmbankens Standardbord) och scenens eget
 * när det är ett annat. `own` säger att bordet har scenens egen placering och inte går att välja tillbaka efter ett byte.
 */
export function sceneTables(project, lane) {
  const assets = project.layerAssets ?? [], bank = filmBankFor(chosen(lane.layers.dealer), { project }), standard = bank ? registeredTableStandard(bank) : null;
  const hashes = standard ? [standard.tableSha256, ...(standard.alternatives ?? []).map(row => row.tableSha256)] : [];
  const rows = hashes.map(sha256 => assets.find(row => row.role === 'table' && row.sha256 === sha256 && row.width === 2048 && row.height === 928)).filter(Boolean)
    .map(row => ({ id: row.id, name: tableName(row.label), own: false }));
  const current = chosen(lane.layers.table), mine = current && !rows.some(row => row.id === current) ? assets.find(row => row.id === current) : null;
  return mine ? [{ id: mine.id, name: tableName(mine.label), own: true }, ...rows] : rows;
}

/**
 * Scenen med en annan bakgrund. Rörelsen (rörelseklipp, dagsljus) hör till sin bakgrund och följer inte med;
 * den sparade scenens egen bakgrund ger tillbaka allt som det var.
 */
export function withBackground(saved, draft, backgroundId) {
  const next = structuredClone(draft);
  if (backgroundId === chosen(saved.layers.background)) {
    next.layers.background = structuredClone(saved.layers.background);
    for (const key of ['backgroundPlayback', 'backgroundExperience']) { if (Object.hasOwn(saved, key)) next[key] = structuredClone(saved[key]); else delete next[key]; }
    return next;
  }
  next.layers.background = { ...next.layers.background, enabled: true, mode: 'image', default: backgroundId, allowed: [backgroundId] };
  if (next.backgroundPlayback) next.backgroundPlayback = { ...next.backgroundPlayback, rules: next.backgroundPlayback.rules.filter(rule => rule.assetId === backgroundId) };
  if (next.backgroundExperience?.backgroundId !== backgroundId) delete next.backgroundExperience;
  return next;
}

/** True när bytet av bakgrund tar bort scenens rörelse. */
export const dropsMotion = (saved, draft) => Boolean(saved.backgroundExperience) && !draft.backgroundExperience;

/** Scenen med ett standardbord och dess uppmätta placering (dealern och bordet får standardens plats), eller null. */
export function withTable(project, draft, tableId, standard) {
  const lane = structuredClone(draft), table = lane.layers.table;
  table.enabled = true; table.default = tableId;
  if (!table.allowed.includes(tableId)) table.allowed = [...table.allowed, tableId];
  const lanes = (project.lanes ?? []).map(row => row.id === lane.id ? lane : row);
  const result = laneWithTableStandard({ project: { ...project, lanes }, compositionId: lane.id, dealerId: chosen(lane.layers.dealer), standard, mode: 'reset', tableId });
  return result.reason ? null : result.lane;
}

/** Detaljerna scenen kan ha: de bordsstandarden har en plats för (skon ur filmbanken, brickan ur standardbordet), med materialet i rollen Detalj. Scenen behöver en egen placering. */
export function sceneDetails(project, lane) {
  const bank = filmBankFor(chosen(lane.layers.dealer), { project }), places = bank && lane.composition ? standardDetails(bank) : {};
  const assets = (project.layerAssets ?? []).filter(row => row.role === 'detail').map(row => ({ id: row.id, name: plain(row.label) }));
  return Object.entries(places).map(([kind, place]) => ({ kind, label: DETAIL_KINDS[kind].label, place, assets,
    assetId: lane.composition.details?.find(row => row.kind === kind)?.assetId ?? '' }));
}

/** Scenen med en detalj på standardens plats, eller utan den när inget material är valt. Detaljerna ritas i DETAIL_KINDS ordning. */
export function withDetail(draft, { kind, place }, assetId) {
  const next = structuredClone(draft), rows = (next.composition.details ?? []).filter(row => row.kind !== kind);
  if (assetId) rows.push({ kind, assetId, ...place });
  if (rows.length) next.composition.details = detailsInDrawOrder(rows); else delete next.composition.details;
  return next;
}

export const sceneChanged = (saved, draft) => !same(saved, draft);
export const withScene = (project, lane) => ({ ...project, lanes: (project.lanes ?? []).map(row => row.id === lane.id ? lane : row) });

/** Spelborden som visar scenen, med vägen till sitt bolag där de publiceras. */
export function sceneTablesInUse(catalog, laneId) {
  const { rooms = [], operators = [] } = catalog?.administration ?? {};
  return rooms.filter(room => room.compositionId === laneId && room.state !== 'archived')
    .map(room => ({ id: room.id, name: room.name, company: operators.find(row => row.id === room.operatorId)?.name ?? '', href: companyHref(room.operatorId) }));
}
