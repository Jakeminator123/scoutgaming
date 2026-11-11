import { createPublicOperatorRooms, isUnplayableOperatorRooms, readRoomConfigHeads, roomSettingsMissing } from '../../../packages/operators/server/public-rooms.mjs';
import { validatePublicOperatorRooms } from '../../../packages/presentation/contracts/operator-rooms-contract.mjs';
import { roomEnvironment } from '../../../packages/presentation/contracts/room-environment.mjs';
import { gameLaneConfiguration } from '../../../packages/presentation/contracts/game-lanes.mjs';
import {isPresentationRoom, roomGame} from '../../../packages/presentation/contracts/presentation-room.mjs';
import {inspectPackageRooms} from '../../../packages/presentation/server/package-rooms.mjs';
import { readPackagePresentation, runWithPresentationMemo } from '../../../packages/presentation/server/presentation-package.mjs';
import { readOperatorLifecycle, isDeletedOperatorLifecycle } from '../../../packages/operators/server/operator-lifecycle.mjs';
import { createOperatorStore } from '../../../packages/operators/server/operator-store.mjs';
import { designPreviewHeaders } from './design-preview.mjs';
import { roomMaterialLists } from './material-shown.mjs';
import { adminAssignmentView, publishedRoomDealer } from './partner-assignment.mjs';
import { cleanBrandingDraft } from './partner-branding-api.mjs';
import { frozenSceneDealers } from './company-assignment-publication.mjs';

// Bolag › Tilldelat: Admins tilldelning ur det publicerade paketet (null utan fryst presentation).
// Ett paket vars presentation inte går att läsa visar ingen tilldelning i stället för att fälla katalogen.
function assignmentOf(pack) {
  try { return adminAssignmentView(pack, readPackagePresentation(pack)); } catch { return null; }
}
// Får använda: dealerna i bolagets frysta scener. Sidan räknar bolagets publicerade scener på dem och aldrig på projektets
// sparade scener (company-allowed-flow.mjs planLanes); servern prövar samma sak (company-assignment-publication.mjs).
// {} när paketet saknas eller presentationen inte går att läsa; då nekar servern scenerna i stället.
function frozenDealersOf(pack) {
  try { return pack ? frozenSceneDealers(readPackagePresentation(pack)) : {}; } catch { return {}; }
}
const unavailable = () => { throw Object.assign(new Error('design_catalog_unavailable'), { statusCode: 503 }); };

// Every company with its current package, one statement for all of them, and its published settings heads.
async function readCompanies(store) {
  const publications = await store.listOperatorPublications();
  if (!Array.isArray(publications) || publications.length > 1000) unavailable();
  const operators = [], packages = new Map(), seen = new Set();
  for (const { operator: row, package: pack, draft } of publications) {
    if (seen.has(row.id) || operators.some(item => item.slug === row.slug)) unavailable();
    seen.add(row.id);
    if (pack && pack.operatorId !== row.id) unavailable();
    // A company removed with Ta bort is gone from Admin; its rows stay as history.
    if (isDeletedOperatorLifecycle(readOperatorLifecycle(pack?.branding))) continue;
    packages.set(row.id, pack);
    // Bolagets öppna utseendeutkast (samma bedömning som publiceringen): Nytt spelbord startar inte då.
    const appearanceDraft = Boolean(pack && await cleanBrandingDraft(draft, pack, store));
    const lifecycle = readOperatorLifecycle(pack?.branding);
    operators.push({ id: row.id, slug: row.slug, name: row.name, status: row.status, packageRevision: pack?.revision ?? null,
      archivedAt: lifecycle.operator?.archivedAt ?? null, assignment: assignmentOf(pack), appearanceDraft,
      // Spelbord som arkiverades före Ta bort: inget visar dem, men de håller sin scen. Bolagets sida visar dem med Ta bort.
      archivedRooms: lifecycle.rooms.map(entry => ({ id: entry.room.id, name: entry.room.name, archivedAt: entry.archivedAt ?? null })),
      // Miljöerna i tilldelningen: Nytt spelbord kopierar en miljö som ett annat bolag har i stället för att låsa den.
      packageLanes: pack ? [...pack.lanes] : [], packageLaneDealers: frozenDealersOf(pack) });
  }
  // The published settings heads per company, read once and shared by Admin's warning and the lobby below,
  // so both say what the shared table says (room_config_missing).
  const heads = new Map(await Promise.all([...packages].filter(([, pack]) => pack)
    .map(async ([id, pack]) => [id, await readRoomConfigHeads(store, pack)])));
  return { listed: publications.map(row => row.operator), operators, packages, heads };
}

// Reads existing scoped registers only. No migrations, seeds, publication or
// mutation handlers are used, and no private package/media objects leave here.
// Everything that can change is read for every request. `presentations` holds decoded packages only, by their
// own bytes (runWithPresentationMemo): it saves work and cannot show an older state.
export async function registeredDesignCatalog({ store, policy, now = Date.now, presentations = new Map() }) {
  return runWithPresentationMemo(presentations, () => readRegisteredCatalog({ store, policy, now }));
}

async function readRegisteredCatalog({ store, policy, now }) {
  const [saved, { listed, operators, packages, heads }] = await Promise.all([policy.readSaved(), readCompanies(store)]);
  if (!saved?.project || !saved?.administration) unavailable();
  // Each public room is checked by the same selector used at game entry, using
  // captured data throughout the response. Game entry revalidates on launch.
  const frozenStore = {
    getOperatorBySlug: async slug => listed.find(row => row.slug === slug) ?? null,
    getCurrentPackage: async id => packages.get(id) ?? null,
    // The published bet profile per room, read for the captured package above (the lobby's room picture).
    ...(typeof store.getPublishedRoomLimitPresets === 'function' ? { getPublishedRoomLimitPresets: pack => store.getPublishedRoomLimitPresets(pack) } : {}),
    ...(typeof store.getPublishedRoomConfigHeads === 'function' ? { getPublishedRoomConfigHeads: async pack => heads.get(pack.operatorId) ?? null } : {}),
  };
  const roomReader = createPublicOperatorRooms({ store: frozenStore, policy: {
    readSaved: async () => saved,
    readGameConfiguration: async () => ({ ...gameLaneConfiguration(saved.administration),
      tiers: saved.administration.tiers, rooms: saved.administration.rooms, pitboss: saved.administration.pitboss,
      tournaments: saved.administration.tournaments, revision: saved.revision, projectRevision: saved.projectRevision,
      administrationRevision: saved.administrationRevision, configurationSource: saved.configurationSource }),
  } });
  const publications=new Map(operators.map(operator=>[operator.id,new Map(inspectPackageRooms({administration:saved.administration,
    package:packages.get(operator.id),operatorId:operator.id}).map(row=>[row.room.id,row]))]));
  // Companies are independent; the results keep the listed order.
  const lobbyReads = await Promise.all(operators.filter(row => row.status === 'active').map(async operator => {
    try {
      const value = await roomReader.read(operator.slug);
      return { catalog: value ? validatePublicOperatorRooms(value, { operatorSlug: operator.slug }) : null };
    } catch (error) {
      if (!isUnplayableOperatorRooms(error, operator.slug)) throw error;
      return { unavailable: operator.slug };
    }
  }));
  const catalogs = lobbyReads.flatMap(row => row.catalog?.rooms.length ? [row.catalog] : []);
  const unavailableOperators = lobbyReads.flatMap(row => row.unavailable ? [row.unavailable] : []);
  const project = saved.project;
  const dealers = [
    ...project.dealers.map(row => ({ id: row.id, name: row.label, archived: false })),
    ...(project.dealerTrash ?? []).map(row => ({ id: row.dealer.id, name: row.dealer.label, archived: true })),
  ];
  // A lane's saved miljöbild, for Admin's own pictures (scene cards, room pictures) through Admin's layer route.
  const illustrationOf = lane => typeof lane?.illustration === 'string' && (project.layerAssets ?? []).some(asset => asset.id === lane.illustration && asset.role === 'illustration')
    ? '/admin-app/api/layer-assets/' + encodeURIComponent(lane.illustration) : null;
  const compositions = (project.lanes ?? []).map(row => ({ id: row.id, name: row.label,
    dealerIds: [...row.layers.dealer.allowed], defaultDealerId: row.layers.dealer.default,
    ...(illustrationOf(row) ? { illustration: illustrationOf(row) } : {}) }));
  const rooms = (saved.administration.rooms ?? []).filter(isPresentationRoom).map(row => {
    const operator = operators.find(item => item.id === row.operatorId);
    const pack = packages.get(row.operatorId);
    const frozen = pack ? readPackagePresentation(pack) : null;
    const publication=publications.get(row.operatorId)?.get(row.id);
    const published = Boolean(publication);
    const playable = catalogs.find(item => item.operator.slug === operator?.slug)?.rooms.find(item => item.id === row.id);
    const composition = compositions.find(item => item.id === row.presentationLaneId);
    const frozenLane = published ? frozen.lanes.find(item => item.id === row.presentationLaneId) : null;
    const dealerIds = published ? [...frozenLane.layers.dealer.allowed] : composition?.dealerIds ?? [];
    const roomDealers = dealerIds.map(id => ({ id, name: (published ? frozen.registeredDealers?.find(item => item.id === id)?.label : null)
      ?? dealers.find(item => item.id === id)?.name ?? id }));
    // The dealer at the table (Får använda keeps it checked): the frozen row's choice, else the saved scene's default.
    const dealerId = (published ? publishedRoomDealer(pack, frozen, row) : composition?.defaultDealerId) ?? null;
    return { id: row.id, name: row.name, operatorId: row.operatorId, game: roomGame(row), state: row.state,
      compositionId: row.presentationLaneId, laneId: row.gameLaneId, published, playable: Boolean(playable),
      dealerIds, dealers: roomDealers, dealerId, dealerSource: published ? 'published' : 'saved',
      environment: playable ? roomEnvironment(playable, operator.slug) : null,
      ...(composition?.illustration ? { illustration: composition.illustration } : {}),
      playUrl: playable?.playUrl ?? null,
      ...(publication&&!publication.materialsCompatible?{materialWarning:'catalog_game_material_mismatch'}:{}),
      // Vad det publicerade spelbordet visar och håller av materialen (material-shown.mjs, samma regel som Ta bort på servern).
      ...(published&&frozen?roomMaterialLists(pack,frozen,(pack.rooms??[]).find(item=>item.id===row.id)??row,
        {paused:row.state==='pending',companyActive:operator?.status==='active'}):{}),
      // The shared table admits a blackjack seat only with the package's game settings binding and its published
      // head (services/game/shared-room/shared-room-access.mjs room_config_missing); Admin warns until they are published.
      ...(published&&roomGame(row)==='blackjack'&&roomSettingsMissing(pack,row.id,heads.get(row.operatorId)??null)?{settingsMissing:true}:{}) };
  });
  const result = { schemaVersion: 1, source: 'registered', readAt: new Date(now()).toISOString(),
    administration: { revisions: { project: saved.projectRevision, administration: saved.administrationRevision },
      operators, rooms, dealers, compositions }, lobby: { catalogs, unavailableOperators } };
  if (Buffer.byteLength(JSON.stringify(result), 'utf8') > 2 * 1024 * 1024) unavailable();
  return result;
}

export function createDesignCatalogReader({ pool, scope, policy }) {
  const presentations = new Map();
  return async () => registeredDesignCatalog({ store: await createOperatorStore({ sql: pool, scope }), policy, presentations });
}

export async function serveDesignCatalog(request, { authorize, readCatalog }) {
  const headers = { ...designPreviewHeaders, 'Content-Type': 'application/json; charset=utf-8' };
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers: { ...headers, Allow: 'GET, HEAD' } });
  if (typeof authorize !== 'function' || typeof readCatalog !== 'function') unavailable();
  await authorize(new Request(request.url, { method: 'GET', headers: request.headers, signal: request.signal }));
  if (new URL(request.url).search) return new Response(JSON.stringify({ error: 'Invalid request' }), { status: 400, headers });
  const catalog = await readCatalog();
  return new Response(request.method === 'HEAD' ? null : JSON.stringify(catalog), { headers });
}
