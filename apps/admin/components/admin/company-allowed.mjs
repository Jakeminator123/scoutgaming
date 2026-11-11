// Får använda (Jakob 11 november 2026): bolagets sida i Admin där Scoutgaming bockar i bolagets dealers, bakgrunder, bord,
// nivåer och språk. Det här är sidans underlag, räknat på servern ur katalogen och det sparade projektet: bara data in och
// data ut. Läget, bockarna och Spara och publicera ligger i company-allowed-flow.mjs.
import { backgroundTooSmall, companyAppearance } from '../../../../packages/presentation/contracts/appearance-options.mjs';
import { materialLabel } from '../../../../packages/presentation/contracts/material-catalog.mjs';
import { roomLimitProfiles } from '../../lib/rooms/room-limit-profiles.mjs';
import { byName, displayName, isImage, layerAssetImage } from './admin-list-view.mjs';
import { initials, lobbyImage } from './dealer-list.mjs';

/** Dealerna i varje scen ur katalogens scener: förvalet och de tillåtna. { [scenens id]: dealerId[] } */
export const laneDealersOf = compositions => Object.fromEntries(compositions.map(scene =>
  [scene.id, [...new Set([scene.defaultDealerId, ...(scene.dealerIds ?? [])].filter(id => typeof id === 'string' && id))]]));

/** Materialets namn i Admin: utan märkningen inom parentes sist och utan V2/V3. */
export const materialName = asset => displayName(String(materialLabel(asset) ?? '').replace(/\s*\([^)]*\)\s*$/, ''), asset.id);

/**
 * Scenen som följer med när en dealer bockas i och bolaget saknar en scen med den: scenen bakom standarden för nya spel om
 * dealern står där, annars dealerns äldsta (projektets scener står i den ordning de gjordes). null när dealern saknar scen.
 */
export function dealerScene(project, dealerId) {
  const lanes = (project.lanes ?? []).filter(lane => lane?.layers?.dealer?.default === dealerId);
  return lanes.find(lane => lane.id === project.standardAppearance?.presentationLaneId)?.id ?? lanes[0]?.id ?? null;
}

/**
 * Vilka dealers varje bord passar, med publiceringens egen regel (appearance-options.mjs companyAppearance): bordet passar
 * en dealer när varje scen dealern har hos bolaget (annars scenen som följer med när den bockas i) kan erbjuda det.
 * En dealer utan scen räknas inte som passande; dess scen görs när sidan sparas.
 */
export function tableFits({ project, scenesOf, dealerIds, tableIds }) {
  const lanes = [...new Set(dealerIds.flatMap(id => scenesOf(id)))];
  return Object.fromEntries(tableIds.map(tableId => {
    const refused = new Set(companyAppearance(project, lanes, { tables: [tableId] }).notOffered
      .filter(row => row.role === 'table' && row.id === tableId).map(row => row.laneId));
    return [tableId, dealerIds.filter(id => scenesOf(id).length && scenesOf(id).every(laneId => !refused.has(laneId)))];
  }));
}

/**
 * Sidans underlag för ett bolag. `administration` är katalogens (readAdminCatalog), `project` det sparade projektet.
 * Bara bibliotekets bilder visas som bakgrunder och bord: rörelseklipp, lobbymedia, detaljer och ljud har andra roller
 * eller är filmer, och ett bolags eget material ligger aldrig i biblioteket.
 */
export function allowedModel({ administration, project, company }) {
  // Bolagets publicerade scener har sina frysta dealers (katalogens packageLaneDealers), som i company-allowed-flow.mjs sliceOf.
  const assets = project.layerAssets ?? [], laneDealers = { ...laneDealersOf(administration.compositions ?? []), ...(company.packageLaneDealers ?? {}) };
  const own = company.packageLanes ?? [];
  const dealers = administration.dealers.filter(dealer => !dealer.archived).map(dealer => ({ id: dealer.id, name: dealer.name,
    initials: initials(dealer.name || dealer.id), image: lobbyImage(project, dealer.id), scene: dealerScene(project, dealer.id) })).sort(byName);
  const images = role => assets.filter(asset => asset?.role === role && isImage(asset)).map(asset => ({ id: asset.id, name: materialName(asset), image: layerAssetImage(asset.id), asset })).sort(byName);
  const scenesOf = id => {
    const lanes = own.filter(laneId => laneDealers[laneId]?.includes(id));
    if (lanes.length) return lanes;
    const scene = dealers.find(row => row.id === id)?.scene;
    return scene ? [scene] : [];
  };
  const tables = images('table');
  const fits = tableFits({ project, scenesOf, dealerIds: dealers.map(row => row.id), tableIds: tables.map(row => row.id) });
  return {
    dealers,
    backgrounds: images('background').map(({ asset, ...row }) => ({ ...row, small: backgroundTooSmall(asset) })),
    tables: tables.map(({ asset, ...row }) => ({ ...row, fits: fits[row.id] })),
    levels: roomLimitProfiles().map(row => ({ id: row.id, label: row.label, stakes: row.stakes })),
  };
}
