// Standardbord (Jakob 2026-11-05): a film bank names its standard table graphic by its exact bytes
// (filmed-profiles/registry.mjs) and that image's V3 manifest carries how it is placed for the bank
// (media-standard-v3.mjs placements). Here the two meet the environment: which uploaded table graphic
// (project.layerAssets, matched by sha256) is the standard, whether a manifest for exactly those bytes
// has a placement for the dealer's bank, and the environment's composition-settings with that placement.
// Pure and browser-safe: the server resolves the manifests, Admin applies the result to its own draft.
//
// Bordsstandarden (Jakob 2026-11-07): one standard that Admin, the game and /snabb read (TABLE_STANDARD below).
import {checkMediaStandardV3,tablePlacementFor,validateMediaStandardV3} from './media-standard-v3.mjs';
import {BLACKJACK_SEATS,LEGACY_MOBILE_BOXES,blackjackLayoutSeats,defaultCompositionSettings,validateCompositionSettings,withBlackjackSeats} from './composition-settings.mjs';
import {layerAssetFitsGame} from './layer-asset-contract.mjs';
import {STANDARD_FILM_BANK_ID,filmBankLabel,registeredDetails,registeredTableStandard} from './filmed-profiles/registry.mjs';
import {filmBankFor} from './filmed-profiles/studio-profile.mjs';

const LAYOUTS=['desktop','mobile'];
const r6=value=>Math.round(value*1e6)/1e6;
// The deep wide table J3 (bord A, 2048 × 928; every J3 table has the same alpha byte for byte): the top edge of its rail,
// measured on the alpha (>= 128) of A-oliv-tryckt.png and djupt-olivbord-J3.png 2026-11-07, in table pixels. The corners
// curve down to the sides; between columns 713 and 1334 the rail steps back into the notch at the dealer's waist.
const J3_RAIL=[[23,334],[40,222],[63,178],[100,147],[150,126],[208,147],[712,153],[714,180],[1334,177],[1336,148],
  [1840,143],[1900,126],[1960,157],[1987,182],[2011,232]];
const J3_SIZE=Object.freeze({width:2048,height:928});
/**
 * The standard. Every value is named once here (the seat count and the old phone window in composition-settings.mjs,
 * the shoe in filmed-profiles/registry.mjs), and each reader takes it from here:
 * - seats: boxes in every layout, phone included. legacyMobileBoxes: the boxes of a three-seat phone row saved before.
 * - contactRow: the dealer's straight contact row (dealerSplit.y, a fraction of her plane from the top) for J3: the rail's
 *   lower edge on the felt. It is the fallback where a table has no contour.
 * - spread: how far the boxes spread from the dealer's middle on a computer (autoScale.adjust.spread).
 * - rail: the film bank's rail, its top edge on row 737 of the dealer's 1920 rows (/snabb's FILMBANK_BORDSKANT); y = 737/1920.
 * - table: the J3 image, and contour: the top edge of its rail as [x, y] fractions of that image. The body above it stands
 *   behind the table; arms and hands on the rail and the felt come in front (compositor.js).
 * - shoe (sko): the one detail of the standard, on the dealer plane, x, y and width as fractions of the 1080 × 1920 plane,
 *   and behind the dealer (behind: true, scene-details.mjs): between the table and her, so her arm passes in front of it.
 *   The standard has no chip tray (Jakob 2026-11-07): one in front of the dealer covered her arms and hands on the rail,
 *   and the player's chips are interface. The table is bord A (filmed-profiles/registry.mjs) whatever the film bank.
 * The card view (cardView, card-view.mjs) is not part of the standard: it belongs to the placement's geometry (the table
 * image's V3 manifest, copied by applyTableStandard) or to Admin's Kortvisning. A row without it whose cards land on the
 * dealer's film (autoScale.landing, as the standard's) is drawn 'raised', the film's prop card in its own proportions;
 * any other row is drawn 'table' (layoutGameOverlay and the placement editor both decide so).
 */
export const TABLE_STANDARD=Object.freeze({
  seats:BLACKJACK_SEATS,
  legacyMobileBoxes:LEGACY_MOBILE_BOXES,
  contactRow:.3925,
  spread:1.7,
  rail:Object.freeze({row:737,rows:1920,y:r6(737/1920)}),
  table:J3_SIZE,
  contour:Object.freeze(J3_RAIL.map(([x,y])=>Object.freeze([r6(x/J3_SIZE.width),r6(y/J3_SIZE.height)]))),
  shoe:registeredDetails(STANDARD_FILM_BANK_ID).sko,
});
/** The contour for a table graphic of these dimensions, or null: the J3 contour belongs to every 2048 × 928 table of the standard. */
export function tableContourFor(asset){
  return asset?.width===J3_SIZE.width&&asset?.height===J3_SIZE.height?TABLE_STANDARD.contour.map(point=>[...point]):null;
}
/**
 * Where a film bank's details stand: the bank's own (the shoe, registry.mjs). Empty without any. A chip tray (bricka) is
 * no part of the standard: a scene may still carry one as its own detail (composition.details), placed by hand.
 */
export function standardDetails(bankId){
  return Object.freeze({...registeredDetails(bankId)});
}
export {blackjackLayoutSeats};
const BYTES=['sha256','size','contentType','width','height'];
const canonical=value=>Array.isArray(value)?`[${value.map(canonical).join(',')}]`
  :value&&typeof value==='object'?`{${Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')}}`:JSON.stringify(value);

/** The bank's standard with the uploaded table graphic of exactly those bytes, or null. */
const standardAsset=(standard,assets)=>
  assets.find(asset=>asset?.role==='table'&&asset.sha256===standard.tableSha256&&layerAssetFitsGame(asset,'blackjack'))??null;

/** The placement for the bank in a manifest of the uploaded bytes: sha256, size, type and dimensions must all
 * match what the server measured at upload, or the manifest describes another file. The last manifest of the
 * same bytes wins: a measurement is corrected by adding a manifest, and the old one stays with its material. */
function placementOf(asset,manifests,filmBank,label) {
  const measured=Object.fromEntries(BYTES.map(key=>[key,asset[key]]));
  for(const raw of [...manifests].reverse()) {
    let manifest;try{manifest=validateMediaStandardV3(raw);}catch{continue;}
    if(manifest.kind!=='table'||manifest.sha256!==asset.sha256)continue;
    const report=checkMediaStandardV3(manifest,measured,{filmBank,filmBankLabel:label});
    if(BYTES.some(id=>report.checks.find(check=>check.id===id)?.status!=='passed'))continue;
    const placement=tablePlacementFor(manifest,filmBank);
    if(placement)return {placement,detail:report.checks.find(check=>check.id==='placement').detail};
  }
  return null;
}

/**
 * The dealer's Standardbord, or null when the dealer has no film bank or the bank no standard.
 * There is one standard table (bord A, Jakob 2026-11-07): whatever table graphic is in view, the standard is that
 * one (callers may still name the table in view as tableId; it no longer chooses anything).
 * status: 'table-missing' (no uploaded graphic has the bytes), 'placement-missing'
 * (no manifest of those bytes has a placement for the bank) or 'ready' (with tableId and placement).
 */
export function tableStandardFor({dealerId,project,manifests=[]}={}) {
  return tableStandardForBank({filmBank:filmBankFor(dealerId,{project}),project,manifests});
}
/**
 * The same read for a film bank rather than a dealer (a /snabb chain's bank before its dealer exists). A manifest's
 * placements are per bank (placements[].filmBank), so the manifests may come from any dealer's materials: only a
 * placement for exactly this bank counts, and the last manifest of the bytes with one wins.
 */
export function tableStandardForBank({filmBank,project,manifests=[]}={}) {
  const standard=typeof filmBank==='string'?registeredTableStandard(filmBank):null;
  if(!standard)return null;
  const label=filmBankLabel(filmBank),asset=standardAsset(standard,project?.layerAssets??[]);
  const base={filmBank,filmBankLabel:label,table:{sha256:standard.tableSha256,label:standard.label}};
  if(!asset)return {...base,status:'table-missing'};
  const found=placementOf(asset,Array.isArray(manifests)?manifests:[],filmBank,label);
  if(!found)return {...base,status:'placement-missing',tableId:asset.id};
  const contour=tableContourFor(asset);
  return {...base,status:'ready',tableId:asset.id,placement:structuredClone(found.placement),detail:found.detail,...(contour?{contour}:{})};
}

// What makes two placements the same measures: the planes, the boxes (three saved phone seats are the same seven) and the
// contact row. When it was measured, by which method and the note are about the measurement, not the place.
const measures=placement=>canonical({desktop:placement.desktop,mobile:placement.mobile,geometry:withBlackjackSeats(structuredClone(placement.geometry)),
  dealerSplit:placement.dealerSplit??null,contactY:placement.contactY??null});
/**
 * One uploaded table graphic's own placement for a film bank (Jakob 2026-11-08: Natt and Bläck, bord A recoloured with its
 * frame, contour and placement): a V3 manifest of exactly its bytes with a placement for the bank, read like the standard's.
 * The same shape as a standard ('ready' with tableId, placement and its frame's contour), so laneWithTableStandard and
 * usesTableStandard take it. The bank's standard table answers as the standard. sameMeasures: the bank's standard is ready and
 * this table has its frame (width and height, so its contour) and the same placement; only how it looks differs.
 * null when the bank has no standard table. bankStandard: tableStandardForBank's answer for the same bank, project and
 * manifests, when the caller has it already (a list of tables reads it once).
 */
export function tablePlacementForTable({filmBank,project,manifests=[],tableId,bankStandard}={}) {
  const standard=bankStandard===undefined?tableStandardForBank({filmBank,project,manifests}):bankStandard;
  if(!standard)return null;
  const assets=project?.layerAssets??[];
  if(standard.tableId&&standard.tableId===tableId)
    return {...standard,sameMeasures:standard.status==='ready'&&hasStandardFrame(assets.find(row=>row?.id===tableId))};
  const asset=assets.find(row=>row?.id===tableId&&row.role==='table'&&layerAssetFitsGame(row,'blackjack'));
  const base={filmBank,filmBankLabel:standard.filmBankLabel,table:{sha256:asset?.sha256??null,label:asset?.label??null},sameMeasures:false};
  if(!asset)return {...base,status:'table-missing'};
  const found=placementOf(asset,Array.isArray(manifests)?manifests:[],filmBank,standard.filmBankLabel);
  if(!found)return {...base,status:'placement-missing',tableId:asset.id};
  const contour=tableContourFor(asset),frame=standard.status==='ready'?assets.find(row=>row?.id===standard.tableId):null;
  const sameMeasures=Boolean(frame&&frame.width===asset.width&&frame.height===asset.height
    &&canonical(tableContourFor(frame))===canonical(contour)&&measures(standard.placement)===measures(found.placement));
  return {...base,status:'ready',tableId:asset.id,placement:structuredClone(found.placement),detail:found.detail,...(contour?{contour}:{}),sameMeasures};
}

/** True for a table graphic of the standard's frame (bord A's 2048 × 928, so the J3 contour). */
const hasStandardFrame=asset=>asset?.width===J3_SIZE.width&&asset?.height===J3_SIZE.height;
/**
 * The one rule for "the standard's measures" (Följer standardens mått, Jakob 2026-11-08), for the badge, the scene check and
 * Återställ: the table in view (tableId) has its own ready placement from tablePlacementForTable with sameMeasures, and the
 * uploaded graphic really has the standard's frame. bord A itself answers true when it is the standard on its frame.
 */
export function followsStandardMeasures(placement,tableId,assets=[]){
  if(!tableId||placement?.status!=='ready'||placement.sameMeasures!==true||placement.tableId!==tableId)return false;
  return hasStandardFrame((assets??[]).find(row=>row?.id===tableId&&row.role==='table'));
}

/** The composition with the standard's dealer and table planes in both layouts and its blackjackTables row
 * for tableId, in the row's own place (other tables' rows, the background, gameUi and tableFront stay).
 * The row has seven seats in both layouts: a manifest measured with three phone seats gets the other four derived
 * (blackjackLayoutSeats). contour: the table graphic's rail (tableContourFor), written on the row when given.
 * dealerSplit: true also takes the placement's contact row, or removes the environment's when it has none: a row
 * measured for another table would cut the dealer in the wrong place. Off, the composition's own is kept. */
export function applyTableStandard(composition,{tableId,placement,contour},{dealerSplit=false}={}) {
  const next=validateCompositionSettings(composition??defaultCompositionSettings());
  for(const layout of LAYOUTS)next[layout]={...next[layout],dealer:{...placement[layout].dealer},table:{...placement[layout].table}};
  const row={tableId,...withBlackjackSeats({desktop:structuredClone(placement.geometry.desktop),mobile:structuredClone(placement.geometry.mobile)}),
    ...(contour?{contour:contour.map(point=>[...point])}:{})};
  const rows=next.blackjackTables??[],at=rows.findIndex(item=>item.tableId===tableId);
  next.blackjackTables=at<0?[...rows,row]:rows.map((item,index)=>index===at?row:item);
  if(dealerSplit){if(placement.dealerSplit)next.dealerSplit={...placement.dealerSplit};else delete next.dealerSplit;}
  return validateCompositionSettings(next);
}

// The rows are one per table graphic; their order carries no meaning, so a comparison ignores it. A three-seat phone
// layout is the same as its seven derived seats.
const unordered=composition=>composition.blackjackTables
  ?{...composition,blackjackTables:composition.blackjackTables.map(withBlackjackSeats).sort((a,b)=>a.tableId<b.tableId?-1:a.tableId>b.tableId?1:0)}:composition;
/** True when the composition already has the standard's planes and row (dealerSplit and row order aside). */
export function usesTableStandard(composition,standard) {
  if(!composition||standard?.status!=='ready')return false;
  try{return canonical(unordered(applyTableStandard(composition,standard)))===canonical(unordered(validateCompositionSettings(composition)));}catch{return false;}
}

/** An environment places its table by hand once its composition has a blackjackTables row or planes other
 * than the defaults; one without composition-settings, or with the untouched defaults, has none of its own. */
export function laneHasOwnPlacement(lane) {
  const composition=lane?.composition;
  if(!composition)return false;
  if(composition.blackjackTables?.length)return true;
  const defaults=defaultCompositionSettings();
  return LAYOUTS.some(layout=>['dealer','table'].some(part=>canonical(composition[layout]?.[part])!==canonical(defaults[layout][part])));
}

/**
 * The environment (lane) with the Standardbord: its composition-settings and, when the environment has no
 * default table graphic, the standard allowed and chosen as default, so the spelbord's Materialval shows it.
 * mode 'prefill' (a new environment for a dealer of the bank): only the bank's standard table graphic
 * (tableStandard.tableSha256), only a measured placement ('uppmätt'), only when the environment has no
 * default table graphic and no placement of its own.
 * mode 'reset' (Återställ till standarden): the standard, when it is the table in view (tableId, else the
 * default) or there is none, whatever was placed before. The table and dealer planes are shared by every table graphic in
 * the environment, so a standard always sets them for the whole environment.
 * Returns {lane, changed, reason}: reason is null when the lane carries the standard, else why not.
 */
export function laneWithTableStandard({project,compositionId,dealerId,standard,mode='prefill',tableId}={}) {
  const lane=(project?.lanes??[]).find(row=>row?.id===compositionId);
  const stop=reason=>({lane:lane?structuredClone(lane):null,changed:false,reason});
  if(!lane)return stop('lane-missing');
  if(!['prefill','reset'].includes(mode))return stop('invalid');
  if(!lane.layers.dealer.allowed.includes(dealerId))return stop('dealer-not-allowed');
  if(!standard)return stop('no-standard');
  if(standard.status!=='ready')return stop(standard.status);
  if(mode==='prefill'){
    if(lane.layers.table.default!==null&&lane.layers.table.default!==undefined)return stop('has-default');
    if(standard.placement.method!=='uppmätt')return stop('proposal');
    if(laneHasOwnPlacement(lane))return stop('own-placement');
  } else {
    const target=tableId??lane.layers.table.default;
    if(target&&target!==standard.tableId)return stop('other-table');
  }
  const next=structuredClone(lane),table=next.layers.table;
  table.enabled=true;
  if(!table.allowed.includes(standard.tableId))table.allowed=[...table.allowed,standard.tableId];
  if(table.default===null||table.default===undefined)table.default=standard.tableId;
  next.renderer='layered';
  try{next.composition=validateCompositionSettings(applyTableStandard(lane.composition,standard,{dealerSplit:true}),{tableIds:table.allowed,assets:project.layerAssets??[]});}
  catch{return stop('invalid');}
  return {lane:next,changed:canonical(next)!==canonical(lane),reason:null};
}
