// Får använda (Jakob 11 november 2026): Spara och publicera publicerar listorna, inget annat. Bolagets publicerade scener
// behålls frysta som de är, och bara deras tillåtna bakgrunder och bord räknas om ur listorna (appearance-options.mjs
// companyAppearance). En scen som är ny för bolaget (en nyss ibockad dealer) fångas ur projektet av anroparen
// (operator-package-api.mjs) och läggs till som Sätt vid bord gör (presentation-room-api.mjs mergePresentation). Projektets
// sparade men opublicerade scenändringar och nya dealerklipp följer alltså inte med, och ett spelbord vars scen inte ändras
// behåller sitt frysta innehåll (room-game-publication.mjs roomPresentationEffect) och sina spelinställningar.
import {companyAppearance} from '../../../packages/presentation/contracts/appearance-options.mjs';
import {laneMaterialIds,validatePresentationPackage} from '../../../packages/presentation/contracts/presentation-layers.mjs';
import {lobbyMediaAssetIds} from '../../../packages/presentation/contracts/lobby-media.mjs';
import {withoutPresentationLanes} from '../../../packages/presentation/contracts/retained-presentation.mjs';
import {roomPresentationEffect} from '../../../packages/presentation/server/room-game-publication.mjs';
import {normalizePresentationBranding} from '../../../packages/presentation/server/presentation-package.mjs';
import {listPackageRooms} from '../../../packages/presentation/server/package-rooms.mjs';
import {isPresentationRoom} from '../../../packages/presentation/contracts/presentation-room.mjs';
import {canonicalStudioJson,StudioStorageError} from '../../../packages/studio-registry/server/document-contract.mjs';

export const COMPANY_ROOM_PAUSED='studio_company_room_paused';
// Sidan skickade andra scener än servern räknar fram ur bolagets frysta scener (assertCompanyLanes).
export const COMPANY_LANES_MISMATCH='studio_company_lanes_mismatch';

/** En scens dealers: förvalet och de tillåtna, utan dubbletter. */
export const sceneDealers=lane=>[...new Set([lane?.layers?.dealer?.default,...(lane?.layers?.dealer?.allowed??[])]
  .filter(id=>typeof id==='string'&&id))];
/** Dealerna i varje fryst scen: { [scenens id]: dealerId[] } (katalogens packageLaneDealers). {} utan presentation. */
export function frozenSceneDealers(presentation) {
  return Object.fromEntries((presentation?.lanes??[]).map(lane=>[lane.id,sceneDealers(lane)]));
}

/**
 * Scenerna som sidan skickade, prövade mot samma regel som sidan räknar med (company-allowed-flow.mjs planLanes), men på
 * de FRYSTA scenernas dealers och aldrig på projektets. En publicerad scen står kvar när ett av bolagets spelbord använder
 * den, när den saknar dealer eller när en av dess frysta dealers är ibockad, och går annars. En scen ur projektet läggs
 * bara till för en ibockad dealer (scenens förval) som ingen fryst scen som står kvar, och ingen ny scen före den, redan
 * har. Allt annat nekas (COMPANY_LANES_MISMATCH, 422) innan något läses ur projektet för en ny scen eller skrivs.
 * frozen: bolagets frysta presentation; dealers: dealerlistan som skickades; project: det sparade projektet.
 */
export function assertCompanyLanes({frozen,lanes,dealers,administration,operatorId,project}) {
  const mismatch=()=>{throw new StudioStorageError(COMPANY_LANES_MISMATCH,422);};
  const checked=new Set(dealers),frozenDealers=new Map((frozen?.lanes??[]).map(lane=>[lane.id,sceneDealers(lane)]));
  const used=new Set((administration?.rooms??[]).filter(room=>isPresentationRoom(room)&&room.operatorId===operatorId&&room.state!=='archived')
    .map(room=>room.presentationLaneId));
  const keep=[...frozenDealers].filter(([id,ids])=>used.has(id)||!ids.length||ids.some(dealer=>checked.has(dealer))).map(([id])=>id);
  const sent=lanes.filter(id=>frozenDealers.has(id));
  if(sent.length!==keep.length||keep.some(id=>!sent.includes(id)))mismatch();
  const covered=new Set(keep.flatMap(id=>frozenDealers.get(id)));
  for(const id of lanes.filter(id=>!frozenDealers.has(id))) {
    const lane=(project?.lanes??[]).find(row=>row?.id===id),dealer=lane?.layers?.dealer?.default;
    if(typeof dealer!=='string'||!checked.has(dealer)||covered.has(dealer))mismatch();
    for(const other of sceneDealers(lane))covered.add(other);
  }
}

/**
 * Bolagets frysta presentation (utan bolagets eget material) med bara de scener som ska stå kvar, i samma ordning.
 * added: scenerna som är nya för bolaget och ska fångas ur projektet. retained är null när ingen frusen scen står kvar.
 */
export function retainedCompanyPresentation(frozen,laneIds) {
  const keep=new Set(laneIds),removed=frozen.lanes.filter(lane=>!keep.has(lane.id)).map(lane=>lane.id);
  return {retained:removed.length?withoutPresentationLanes(frozen,removed):frozen,
    added:laneIds.filter(id=>!frozen.lanes.some(lane=>lane.id===id))};
}

/**
 * Presentationen med varje scens bakgrunder och bord ur de uttryckliga listorna. Ett lager utan lista står kvar som det är
 * frusen. Mätta bordsrader hämtas ur både de frysta scenerna och projektets: geometrin hör till placeringen, inte till en
 * scen. Material som redan är fruset behåller sin frysta post; nytt material hämtas ur biblioteket.
 * notOffered: tilldelat material som en scen inte kan erbjuda (appearance-options.mjs).
 */
export function withListedOptions(presentation,project,assigned) {
  const frozenAssets=new Set(presentation.assets.map(asset=>asset.id));
  const library={...project,lanes:[...presentation.lanes,...(project?.lanes??[])],
    layerAssets:[...presentation.assets,...(project?.layerAssets??[]).filter(asset=>!frozenAssets.has(asset?.id))]};
  const applied=companyAppearance(library,presentation.lanes.map(lane=>lane.id),assigned,{derive:false});
  if(applied.project===library)return {presentation,notOffered:applied.notOffered};
  const lanes=applied.project.lanes.slice(0,presentation.lanes.length);
  const used=new Set([...lanes.flatMap(laneMaterialIds),...(presentation.registeredDealers??[]).flatMap(dealer=>lobbyMediaAssetIds(dealer.lobby))]);
  return {presentation:validatePresentationPackage({...presentation,lanes,assets:library.layerAssets.filter(asset=>used.has(asset.id))}),
    notOffered:applied.notOffered};
}

/** De scener vars frysta innehåll skiljer sig mellan två presentationer, och de nya. */
export function changedLanes(before,after) {
  return after.lanes.filter(lane=>{
    const old=before?.lanes.find(row=>row.id===lane.id);
    return !old||canonicalStudioJson(old)!==canonicalStudioJson(lane);
  });
}

/**
 * Bolagets spelbord vars frysta innehåll ändras av publiceringen (samma effekt som spelinställningarna binds till,
 * room-game-publication.mjs roomPresentationEffect). open: öppna spelbord; paused: pausade spelbord med publicerade
 * spelinställningar, som publiceringen nekar (409) så länge de är pausade. [{ id, name }].
 */
export function affectedRooms({administration,current,lanes,presentation}) {
  let rooms=[];
  try{rooms=listPackageRooms({administration,package:current,operatorId:current.operatorId});}catch{rooms=[];}
  // The publication's branding is normalized against the new presentation (presentation-package.mjs withPackagePresentation).
  const next={...current,lanes:[...lanes],branding:normalizePresentationBranding(current.branding,presentation)};
  const bound=current.branding?.roomGameConfigVersions??{},names=new Map((administration?.rooms??[]).map(room=>[room.id,room.name]));
  const open=[],paused=[];
  for(const room of rooms) {
    if(room.state==='archived')continue;
    let same=false;
    try{same=canonicalStudioJson(roomPresentationEffect(current,room))===canonicalStudioJson(roomPresentationEffect(next,room,presentation));}catch{same=false;}
    if(same)continue;
    const row={id:room.id,name:names.get(room.id)??room.name??room.id};
    if(room.state==='live')open.push(row);
    else if(Object.hasOwn(bound,room.id))paused.push(row);
  }
  return {open,paused};
}

/** Ett pausat spelbord vars innehåll ändras stoppar publiceringen med spelbordets id, aldrig mer. */
export function assertNoPausedRoom(affected) {
  const [room]=affected.paused;
  if(room)throw Object.assign(new StudioStorageError(COMPANY_ROOM_PAUSED,409),{roomId:room.id});
}
