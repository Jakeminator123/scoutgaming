// Scener i nya Admin: miljöerna (project.lanes), med dem spelbord använder först, och dealernas sparade versioner i ett arkiv.
import { activeBackgroundPan } from '../../../../packages/presentation/contracts/background-pan.mjs';
import { followsStandardMeasures, tablePlacementForTable, tableStandardFor, usesTableStandard } from '../../../../packages/presentation/contracts/table-standard.mjs';
import { DEFAULT_DEALER_FRAMING, validateDealerFraming } from '../../../../packages/presentation/contracts/dealer-framing.mjs';
import { effectiveDealerCompositing } from '../../../../packages/presentation/contracts/dealer-compositing.mjs';
import { sourceFitAt, validateDealerSourceFit } from '../../../../packages/presentation/contracts/dealer-source-fit.mjs';
import { ownDealerIdle } from '../../../../packages/presentation/runtime/registered-idle.mjs';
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

/**
 * Dealerns vila i scenens bild (Jakob 8 nov 2026: "ska inte dealern finnas med på bilderna?"): den första visade rutan ur
 * dealerns grundloop (ownDealerIdle, samma klipp som lobbybilden görs av), med klippets inramning, nyckling och klippassning som
 * i spelet. Webbläsaren tar rutan ur filmen och nycklar den (dealer-rest.tsx); här står bara vad den behöver. null utan grundloop
 * eller med trasiga inställningar: kortet visar då bakgrund och bord som förut.
 */
export function dealerRest(project, inventory, dealerId) {
  const video = dealerId && project && inventory ? ownDealerIdle(project, inventory, dealerId) : null;
  if (!video?.id) return null;
  const meta = video.classification ?? {};
  let framing, compositing, sourceFit = null;
  try { framing = validateDealerFraming(video.framing ?? meta.framing ?? DEFAULT_DEALER_FRAMING); compositing = effectiveDealerCompositing(video.compositing ?? meta.compositing); }
  catch { return null; }
  try { const fit = video.sourceFit ?? meta.sourceFit; sourceFit = fit ? validateDealerSourceFit(fit) : null; } catch { sourceFit = null; }
  // Klippassningens första visade ruta (lead): bara den rutans passning behövs. Sökningen går till rutans mitt, så att
  // avrundningen av tiden aldrig visar rutan före.
  const frame = sourceFit?.lead ?? 0, fit = sourceFit ? { ...sourceFit, cuts: [], fits: [sourceFitAt(sourceFit, frame)] } : null;
  const source = { url: studioPath(`/api/videos/${encodeURIComponent(video.id)}`), framing, compositing, sourceFit: fit, frame, time: fit ? (frame + .5) / fit.plane.fps : 0 };
  return { ...source, key: JSON.stringify([video.sha256, framing, compositing, fit, frame]) };
}

const share = value => `${Math.round(value * 1e6) / 1e4}%`;
/** Dealerns delar i bildens ritordning: hela dealern, eller kroppen bakom bordet och händerna framför (dealerSplit, scene-still `rows`). */
const dealerParts = (still, tableAt) => still.layers.flatMap((layer, index) => layer.role !== 'dealer' ? [] : [{ under: tableAt >= 0 && index < tableAt,
  clip: layer.rows && (layer.rows[0] > 0 || layer.rows[1] < 1) ? `inset(${share(layer.rows[0])} 0 ${share(1 - layer.rows[1])} 0)` : null }]);

/** En äldre scens bild: dess sparade bild, annars bakgrund och bord som i gamla Admins kort (scene-cover.tsx), med scenens
 * detaljer (skon) i spelets ordning (scene-still.mjs): en detalj bakom dealern ligger hel under bordet och nedanför bordets
 * reling över det (under: före bordet; klippningen längs relingen). `rest` (dealerRest) lägger dealerns vila på sin plats:
 * hel efter bordet, eller med en delning kroppen före bordet och händerna efter. En sparad bild har redan dealern i sig. */
export function laneCover(lane, assets, rest = /** @type {ReturnType<typeof dealerRest>} */ (null)) {
  const picture = asset(assets, lane.illustration, 'illustration');
  if (picture) return { picture: layerAssetImage(picture.id), background: null, table: null, caption: null, dealer: null };
  const { background: backgroundLayer, table: tableLayer } = lane.layers, baked = backgroundLayer.mode === 'baked';
  const background = baked ? null : asset(assets, chosen(backgroundLayer), 'background');
  const table = asset(assets, chosen(tableLayer), 'table');
  const detailAssets = new Map((lane.composition?.details ?? []).map(row => [row.kind, asset(assets, row.assetId, 'detail')]).filter(([, row]) => row));
  // En film med inbakad miljö (baked) har dealern i bakgrunden; där läggs ingen vila ovanpå.
  const dealer = rest && !baked ? rest : null;
  const still = desktopSceneStill({ composition: lane.composition, background, table, details: Object.fromEntries(detailAssets), tableId: table?.id ?? null,
    backgroundPan: background ? activeBackgroundPan(lane.backgroundExperience, background.id) : null, dealer: Boolean(dealer) });
  const place = (row, role) => { const layer = still.layers.find(item => item.role === role); return row && layer ? { url: layerAssetImage(row.id), style: percent(layer.rect) } : null; };
  const tableAt = still.layers.findIndex(item => item.role === 'table');
  const details = still.layers.flatMap((layer, index) => layer.role !== 'detail' ? [] : [{ url: layerAssetImage(detailAssets.get(layer.kind).id),
    style: { ...percent(layer.rect), ...(layer.rail ? { clipPath: belowRailClip(layer) } : {}) }, under: tableAt >= 0 && index < tableAt }]);
  const dealerLayer = dealer ? still.layers.find(item => item.role === 'dealer') : null;
  return { picture: null, background: place(background, 'background'), table: place(table, 'table'), details,
    dealer: dealer && dealerLayer ? { source: dealer, style: percent(dealerLayer.rect), parts: dealerParts(still, tableAt) } : null,
    caption: background ? null : baked ? 'Bakgrund i dealerfilmen' : 'Ingen bakgrund vald' };
}

/** En uppmätt scens bild, med gamla Admins geometri (v3-environments.mjs) på Admins adress. */
const measuredCover = ({ background, table, caption }) => ({ picture: null, caption: caption ?? null,
  background: background && { ...background, url: studioPath(background.url) }, table: table && { ...table, url: studioPath(table.url) } });

/** Bordsmanifesten ur dealernas material och versioner, samma som Standardbordet läser (dealer-studio-service.mjs). */
export const tableManifests = states => states.flatMap(({ materials, versions }) => [
  ...materials.filter(row => row.role === 'table' && row.manifest).map(row => row.manifest),
  ...versions.map(row => row.manifests?.table).filter(Boolean)]);

/**
 * Det som skiljer scenen från standarden: standardbordet (bord A, 2048 × 928) ur filmbankens Standardbord, bakgrund i minst
 * 1920 × 1080 (backgroundFollowsStandard i appearance-options.mjs: en bild, 16:9, 4:3-ramen eller ett panorama; samma
 * funktion som materialets märke och spelarens val, så en video i rätt storlek följer inte standarden) och bordets uppmätta placering. Ett bord utan läsbart manifest går inte att jämföra och räknas
 * som avvikelse. Ett annat bord med bord A:s ram, kontur och plats i sitt eget manifest (Natt, Bläck: tablePlacementForTable
 * sameMeasures) avviker inte: `sameMeasures` säger att bara bordets utseende skiljer, och placeringen jämförs med bordets egen.
 */
export function sceneStandard(lane, project, manifests) {
  const { background, table, dealer } = lane.layers, tableId = chosen(table);
  const byId = id => (project.layerAssets ?? []).find(row => row.id === id);
  const standard = tableStandardFor({ dealerId: chosen(dealer), project, manifests, tableId });
  const isStandard = standard?.tableId === tableId && sized(byId(tableId), 2048, 928);
  const own = !isStandard && tableId && standard ? tablePlacementForTable({ filmBank: standard.filmBank, project, manifests, tableId, bankStandard: standard }) : null;
  const sameMeasures = followsStandardMeasures(own, tableId, project.layerAssets);
  const gaps = [isStandard || sameMeasures ? null : 'bord',
    backgroundFollowsStandard(byId(chosen(background))) ? null : 'bakgrund',
    usesTableStandard(lane.composition, sameMeasures ? own : standard) ? null : 'bordets plats'].filter(Boolean);
  return { gaps, sameMeasures };
}

/** Dealers att välja i Ny scen: de som inte är arkiverade, i namnordning. */
export const sceneDealers = dealers => dealers.filter(dealer => !dealer.archived).map(dealer => ({ id: dealer.id, name: dealer.name })).sort(byName);

/** Märket för bordsstandarden: grönt när inget avviker, annars orange med det som avviker. */
export const FOLLOWS_STANDARD = 'Följer standarden';
/** Ett annat bord än bord A med standardens mått och plats: bara utseendet skiljer. */
export const FOLLOWS_MEASURES = 'Följer standardens mått';
export const standardBadge = (gaps, sameMeasures = false) => gaps.length ? { label: `Avviker: ${listed(gaps)}`, tone: 'warn' }
  : { label: sameMeasures ? FOLLOWS_MEASURES : FOLLOWS_STANDARD, tone: 'ok' };
/** Det Återställ till standarden rättar: bordet och bordets plats. Bakgrunden byts på scenens sida. */
const RESETTABLE = ['bord', 'bordets plats'];

/**
 * Sidans tre delar: miljöerna spelbord använder, övriga miljöer och arkivet. Bara miljöer kan användas av spelbord (sidkartans
 * beslut 1). Miljöerna är V2 (scener i Admin), arkivets sparade versioner V3 (dealerns sida); kortet säger vilken (version).
 * `inventory` är klippregistret (GET /admin-app/api/videos): med det får miljöernas bilder dealerns vila. Utan det, eller när
 * det inte gick att läsa, visar de bakgrund och bord.
 */
export function sceneRows({ states, project, rooms, inventory = null }) {
  const open = rooms.filter(room => room.state !== 'archived'), manifests = tableManifests(states);
  const rests = new Map();
  const restOf = dealerId => { if (!rests.has(dealerId)) rests.set(dealerId, dealerRest(project, inventory, dealerId)); return rests.get(dealerId); };
  const environments = (project.lanes ?? []).map(lane => {
    const tables = open.filter(room => room.compositionId === lane.id).map(room => room.name), { gaps, sameMeasures } = sceneStandard(lane, project, manifests);
    return { key: lane.id, name: displayName(lane.label, lane.id), href: sceneHref(lane.id), cover: laneCover(lane, project.layerAssets ?? [], restOf(chosen(lane.layers.dealer))),
      version: 'v2', badge: standardBadge(gaps, sameMeasures), follows: !gaps.length, sameMeasures, gaps: gaps.length ? `Avviker: ${listed(gaps)}` : null,
      resettable: gaps.some(gap => RESETTABLE.includes(gap)), lines: [tablesText(tables)], used: tables.length > 0 };
  }).sort(byName);
  const archive = v3Environments(states).map(row => ({ key: `${row.dealerId}:${row.id}`, name: displayName(row.name, `Scen ${row.sequence}`), href: row.href, remove: { dealerId: row.dealerId, versionId: row.id },
    version: 'v3', badge: V3_STATUS[row.status], lines: [`Dealer: ${row.dealerLabel}`], cover: measuredCover(row.cover) }));
  return { used: environments.filter(row => row.used), unused: environments.filter(row => !row.used), archive };
}

/** Scenerna Återställ alla scener till standarden ändrar: de vars bord eller bordets plats avviker. */
export const resettableScenes = rows => rows.filter(row => row.resettable).map(row => ({ id: row.key, name: row.name }));
