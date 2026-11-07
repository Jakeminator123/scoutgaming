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
import {filmBankLabel,registeredDetails,registeredTableStandard} from './filmed-profiles/registry.mjs';
import {PAOW_KEVIN_PROFILE} from './filmed-profiles/kevin-paow-c7138759.mjs';
import {filmBankFor} from './filmed-profiles/studio-profile.mjs';

const LAYOUTS=['desktop','mobile'];
const r6=value=>Math.round(value*1e6)/1e6;
// The deep wide table J3 (bord A and its alternatives, 2048 × 928, one alpha byte for byte): the top edge of its rail,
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
 *   behind the table; arms and hands on the rail, the tray and the felt come in front (compositor.js).
 * - shoe (sko) and tray (bricka): details on the dealer plane, x, y and width as fractions of the 1080 × 1920 plane. The tray
 *   is bord A's chip tray (table columns 709–1338, rows 148–226) through J3's desktop placement.
 * The card view (cardView, card-view.mjs) is not part of the standard: it belongs to the placement's geometry (the table
 * image's V3 manifest, copied by applyTableStandard) or to Admin's Kortvisning. A row without it is drawn 'table'
 * (layoutGameOverlay and the placement editor both fall back to 'table'; normalizeCardView alone would say 'raised',
 * but no reader hands it an absent value), so naming 'raised' here would change how the standard table is drawn.
 */
export const TABLE_STANDARD=Object.freeze({
  seats:BLACKJACK_SEATS,
  legacyMobileBoxes:LEGACY_MOBILE_BOXES,
  contactRow:.3925,
  spread:1.7,
  rail:Object.freeze({row:737,rows:1920,y:r6(737/1920)}),
  table:J3_SIZE,
  contour:Object.freeze(J3_RAIL.map(([x,y])=>Object.freeze([r6(x/J3_SIZE.width),r6(y/J3_SIZE.height)]))),
  shoe:registeredDetails(PAOW_KEVIN_PROFILE.id).sko,
  tray:Object.freeze({x:.084596,y:.357371,width:.8295}),
});
/** The contour for a table graphic of these dimensions, or null: the J3 contour belongs to every 2048 × 928 table of the standard. */
export function tableContourFor(asset){
  return asset?.width===J3_SIZE.width&&asset?.height===J3_SIZE.height?TABLE_STANDARD.contour.map(point=>[...point]):null;
}
const WIDE_TABLE=registeredTableStandard(PAOW_KEVIN_PROFILE.id)?.tableSha256??null;
/**
 * Where a film bank's details stand: the bank's own (the shoe, registry.mjs) and, for a bank whose standard is the wide
 * table, the tray of the table standard. Empty without any.
 */
export function standardDetails(bankId){
  const own=registeredDetails(bankId),wide=WIDE_TABLE!==null&&registeredTableStandard(bankId)?.tableSha256===WIDE_TABLE;
  return Object.freeze({...own,...(wide?{bricka:TABLE_STANDARD.tray}:{})});
}
export {blackjackLayoutSeats};
const BYTES=['sha256','size','contentType','width','height'];
const canonical=value=>Array.isArray(value)?`[${value.map(canonical).join(',')}]`
  :value&&typeof value==='object'?`{${Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')}}`:JSON.stringify(value);

/** The bank's standard first, then its alternatives, each with the uploaded table graphic of exactly those bytes. */
function candidates(standard,assets) {
  return [{...standard,alternative:false},...(standard.alternatives??[]).map(row=>({...row,alternative:true}))].map(row=>({
    sha256:row.tableSha256,label:row.label,alternative:row.alternative,
    asset:assets.find(asset=>asset?.role==='table'&&asset.sha256===row.tableSha256&&layerAssetFitsGame(asset,'blackjack'))??null}));
}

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
 * tableId: the table graphic in view; when it is the standard or an alternative its own placement is used,
 * otherwise the standard's. status: 'table-missing' (no uploaded graphic has the bytes), 'placement-missing'
 * (no manifest of those bytes has a placement for the bank) or 'ready' (with tableId and placement).
 */
export function tableStandardFor({dealerId,project,manifests=[],tableId}={}) {
  const filmBank=filmBankFor(dealerId,{project}),standard=filmBank?registeredTableStandard(filmBank):null;
  if(!standard)return null;
  const label=filmBankLabel(filmBank),rows=candidates(standard,project?.layerAssets??[]);
  const row=rows.find(item=>item.asset&&item.asset.id===tableId)??rows[0];
  const base={filmBank,filmBankLabel:label,table:{sha256:row.sha256,label:row.label,alternative:row.alternative}};
  if(!row.asset)return {...base,status:'table-missing'};
  const found=placementOf(row.asset,Array.isArray(manifests)?manifests:[],filmBank,label);
  if(!found)return {...base,status:'placement-missing',tableId:row.asset.id};
  const contour=tableContourFor(row.asset);
  return {...base,status:'ready',tableId:row.asset.id,placement:structuredClone(found.placement),detail:found.detail,...(contour?{contour}:{})};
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
 * mode 'prefill' (a new environment for a dealer of the bank): only the bank's own standard table graphic
 * (tableStandard.tableSha256, never an alternative that is merely open in the preview), only a measured
 * placement ('uppmätt'), only when the environment has no default table graphic and no placement of its own.
 * mode 'reset' (Återställ till standarden): the standard or alternative for the table in view (tableId, else
 * the default) whatever was placed before. The table and dealer planes are shared by every table graphic in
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
    if(standard.table.alternative)return stop('alternative');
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
