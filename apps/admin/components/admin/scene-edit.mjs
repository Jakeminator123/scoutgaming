// Scenens sida i Admin: vad som går att välja och hur ett val ändrar scenen. Inga anrop här.
import { DETAIL_KINDS, detailsInDrawOrder } from '../../../../packages/presentation/contracts/scene-details.mjs';
import { filmBankFor } from '../../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import { followsStandardMeasures, laneWithTableStandard, standardDetails, tablePlacementForTable, tableStandardForBank } from '../../../../packages/presentation/contracts/table-standard.mjs';
import { companyHref } from './admin-companies.mjs';
import { backgroundSizeGap, layerAssetImage } from './admin-list-view.mjs';
import { ADMIN_BASE } from './admin-menu.mjs';
import { smallBackgrounds, standardBackgrounds } from './dealer-table-flow.mjs';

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

/**
 * Bakgrunderna att välja bland: de i minst 1920 × 1080 (16:9, 4:3-ramen eller ett panorama), scenens egen först när den
 * inte är en av dem, och sist de för små bilderna med sin etikett (`gap`): de visas men går inte att välja.
 */
export function sceneBackgrounds(project, lane) {
  const rows = standardBackgrounds(project), small = smallBackgrounds(project), current = chosen(lane.layers.background);
  const own = current && !rows.some(row => row.id === current) ? (project.layerAssets ?? []).find(row => row.id === current) : null;
  const gap = own ? backgroundSizeGap(own) : null;
  return [...(own ? [{ id: own.id, name: plain(own.label), image: layerAssetImage(own.id), ...(gap ? { gap } : {}) }] : []), ...rows, ...small.filter(row => row.id !== current)];
}

/**
 * Valen i scenens bakgrundsväljare: [id, text, avstängd]. En för liten bakgrund (`gap`) går inte att välja, utom den
 * sparade scenens egen och den som utkastet har nu: den egna ska alltid gå att välja tillbaka, så att rörelsen och
 * panoreringen följer med igen (withBackground, dropsMotion).
 */
export function sceneBackgroundOptions(rows, saved, draft) {
  const keep = new Set([chosen(saved.layers.background), chosen(draft.layers.background)].filter(Boolean));
  return rows.map(row => [row.id, row.gap ? `${row.name} · ${row.gap}` : row.name, Boolean(row.gap) && !keep.has(row.id)]);
}

/**
 * Borden att välja bland (Jakob 8 nov 2026): standardbordet (bord A, 2048 × 928, filmbankens Standardbord) först, sedan varje
 * annat bord med en uppmätt plats för scenens dealers filmbank, alltså ett manifest för just den bilden (tablePlacementForTable;
 * Natt och Bläck är bord A omfärgat). `manifests` är bordsmanifesten ur alla dealers material (scene-list.mjs tableManifests),
 * så ett bord som bara är uppmätt för en annan filmbank finns inte här. Scenens eget bord står först när det inte är ett av dem:
 * `own` säger att det har scenens egen placering och inte går att välja tillbaka efter ett byte. `standard`: bord A.
 * `sameMeasures`: bordet har bord A:s ram, kontur och plats; bara utseendet skiljer.
 */
export function sceneTables(project, lane, manifests = []) {
  const assets = project.layerAssets ?? [], bank = filmBankFor(chosen(lane.layers.dealer), { project });
  // Bankens standard läses en gång. Bara dess tableId är standardbordet; en kopia med samma bytes är ett vanligt uppmätt bord,
  // som märket och scenkontrollen räknar det (scene-list.mjs sceneStandard).
  const bankStandard = bank ? tableStandardForBank({ filmBank: bank, project, manifests }) : null, standardId = bankStandard?.tableId ?? null;
  const isStandard = row => row.id === standardId && row.width === 2048 && row.height === 928;
  const tables = assets.filter(row => row.role === 'table');
  const standards = tables.filter(isStandard).map(row => ({ id: row.id, name: tableName(row.label), own: false, standard: true, sameMeasures: true }));
  const placed = bankStandard ? tables.filter(row => !isStandard(row)).map(row => [row, tablePlacementForTable({ filmBank: bank, project, manifests, tableId: row.id, bankStandard })])
    .filter(([, found]) => found?.status === 'ready').map(([row, found]) => ({ id: row.id, name: tableName(row.label), own: false, standard: false, sameMeasures: followsStandardMeasures(found, row.id, assets) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'sv')) : [];
  const rows = [...standards, ...placed], current = chosen(lane.layers.table);
  const mine = current && !rows.some(row => row.id === current) ? assets.find(row => row.id === current) : null;
  return mine ? [{ id: mine.id, name: tableName(mine.label), own: true, standard: false, sameMeasures: false }, ...rows] : rows;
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

/** Scenen med ett bord och dess uppmätta placering (dealern och bordet får platsen), eller null. `standard` är bordsstandarden eller
 * bordets egen plats för filmbanken (tablePlacementForTable), som servern läser för bordet. */
export function withTable(project, draft, tableId, standard) {
  const lane = structuredClone(draft), table = lane.layers.table;
  table.enabled = true; table.default = tableId;
  if (!table.allowed.includes(tableId)) table.allowed = [...table.allowed, tableId];
  const lanes = (project.lanes ?? []).map(row => row.id === lane.id ? lane : row);
  const result = laneWithTableStandard({ project: { ...project, lanes }, compositionId: lane.id, dealerId: chosen(lane.layers.dealer), standard, mode: 'reset', tableId });
  return result.reason ? null : result.lane;
}

/** Detaljerna scenen kan ha: de bordsstandarden har en plats för (skon ur filmbanken), med materialet i rollen Detalj. Scenen behöver en egen placering.
 * Markerbrickan ingår inte i standarden (Jakob 7 nov 2026). En scen som redan har en detalj utanför standarden får behålla, flytta
 * eller ta bort den; dess egen plats är då standarden.
 * place: scenens egen plats för detaljen när den har en (justerad i Plats), annars standardens; standard: standardens. Ritordningen.
 * Bakom dealern (behind) följer standarden för dess detaljer (skon står bakom dealern sedan 7 nov 2026) och raden för övriga. */
export function sceneDetails(project, lane) {
  const bank = filmBankFor(chosen(lane.layers.dealer), { project }), standardPlaces = bank && lane.composition ? standardDetails(bank) : {};
  const at = row => ({ x: row.x, y: row.y, width: row.width, ...(row.behind === true ? { behind: true } : {}) });
  const own = (lane.composition?.details ?? []).filter(row => !Object.hasOwn(standardPlaces, row.kind)).map(row => [row.kind, at(row)]);
  const places = detailsInDrawOrder([...Object.entries(standardPlaces), ...own].map(([kind, place]) => ({ kind, place })));
  const assets = (project.layerAssets ?? []).filter(row => row.role === 'detail').map(row => ({ id: row.id, name: plain(row.label) }));
  return places.map(({ kind, place: standard }) => {
    const row = lane.composition.details?.find(item => item.kind === kind);
    const place = row ? { x: row.x, y: row.y, width: row.width, ...(standard.behind === true ? { behind: true } : {}) } : { ...standard };
    return { kind, label: DETAIL_KINDS[kind].label, place, standard, assets, assetId: row?.assetId ?? '' };
  });
}

/** Scenen med en detalj på sin plats (scenens egen eller standardens), eller utan den när inget material är valt. Detaljerna ritas i DETAIL_KINDS ordning. */
export function withDetail(draft, { kind, place }, assetId) {
  const next = structuredClone(draft), rows = (next.composition.details ?? []).filter(row => row.kind !== kind);
  if (assetId) rows.push({ kind, assetId, ...place });
  if (rows.length) next.composition.details = detailsInDrawOrder(rows); else delete next.composition.details;
  return next;
}

// Plats: vänsterkant, överkant och bredd i procent av dealerns bild, så att en ny bild (en ny sko) kan läggas rätt utan kodändring.
export const DETAIL_PLACE_FIELDS = Object.freeze([['x', 'Vänster'], ['y', 'Uppifrån'], ['width', 'Bredd']]);
const PLACE_LIMITS = { x: [-200, 200], y: [-200, 200], width: [.1, 300] };
/** Detaljens plats i procent (en decimal) för fälten. */
export const detailPlacePercent = place => Object.fromEntries(DETAIL_PLACE_FIELDS.map(([field]) => [field, Math.round(place[field] * 1000) / 10]));
/** Scenen med detaljens plats ändrad i ett fält (procent), eller oförändrad när detaljen inte är vald eller värdet är ogiltigt. */
export function withDetailPlace(draft, kind, field, percent) {
  const [low, high] = PLACE_LIMITS[field] ?? [];
  if (low === undefined || !Number.isFinite(percent) || percent < low || percent > high) return draft;
  const next = structuredClone(draft), row = next.composition?.details?.find(item => item.kind === kind);
  if (!row) return draft;
  row[field] = Math.round(percent * 10) / 1000;
  return next;
}

export const sceneChanged = (saved, draft) => !same(saved, draft);
export const withScene = (project, lane) => ({ ...project, lanes: (project.lanes ?? []).map(row => row.id === lane.id ? lane : row) });

/** Det scenens standard läses för: dealern och bordet scenen visar (inget bord: bankens eget standardbord). */
export const sceneStandardQuery = lane => ({ dealerId: chosen(lane.layers.dealer) ?? '', tableId: chosen(lane.layers.table) ?? '' });

/**
 * Återställ alla scener till standarden: varje scen får bordsstandardens bord på sin uppmätta plats, som när bordet väljs på
 * scenens sida (withTable). Ett bord utanför standarden byts mot standardbordet. standards: scenens id → standarden servern
 * läste, eller null. tables: scenens id → det valda bordets egen plats (serverns `table`). Ett bord med standardens mått
 * (Natt, Bläck: tablePlacementForTable sameMeasures) byts inte: bara dess plats återställs ur dess eget manifest.
 * Ger projektet att spara och namnen på scenerna som återställdes och som inte gick.
 */
export function withScenesReset(project, scenes, standards, tables = {}) {
  let next = project;
  const done = [], failed = [];
  for (const { id, name } of scenes) {
    const lane = (next.lanes ?? []).find(row => row.id === id), own = tables[id];
    const keep = lane && followsStandardMeasures(own, chosen(lane.layers.table), next.layerAssets) ? own : null;
    const standard = keep ?? standards[id];
    const reset = lane && standard?.status === 'ready' ? withTable(next, lane, standard.tableId, standard) : null;
    if (reset) { next = withScene(next, reset); done.push(name); } else failed.push(name);
  }
  return { project: next, done, failed };
}

/** Spelborden som visar scenen, med vägen till sitt bolag där de publiceras. */
export function sceneTablesInUse(catalog, laneId) {
  const { rooms = [], operators = [] } = catalog?.administration ?? {};
  return rooms.filter(room => room.compositionId === laneId && room.state !== 'archived')
    .map(room => ({ id: room.id, name: room.name, company: operators.find(row => row.id === room.operatorId)?.name ?? '', href: companyHref(room.operatorId) }));
}
