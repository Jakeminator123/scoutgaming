import { DETAIL_KINDS } from './scene-details.mjs';
// Bordsstandarden (Jakob 2026-11-07): seven boxes in every layout, also on a standing phone. A table row saved
// before then has three phone seats (the window of boxes 2–4); it is still read, and blackjackLayoutSeats gives it
// seven by deriving the phone's other four from the computer's seven. table-standard.mjs gathers the standard.
export const BLACKJACK_SEATS = 7;
export const LEGACY_MOBILE_BOXES = Object.freeze([2, 3, 4]);
// A table graphic's contour (blackjackTables[].contour): the top edge of its rail, where the dealer's body goes
// behind the table and her arms on the rail come in front. Points [x, y] are fractions of the table image.
export const TABLE_CONTOUR_POINTS = Object.freeze({ min: 2, max: 16 });
const fail = () => { throw Object.assign(Error('Invalid composition settings'), { statusCode: 422 }); };
const object = value => value && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
function exact(value, keys) {
  if (!object(value) || Object.keys(value).sort().join(',') !== [...keys].sort().join(',')) fail();
}
function placement(value, dimension) {
  exact(value, [dimension, 'x', 'y']);
  if (!Number.isFinite(value[dimension]) || value[dimension] < .1 || value[dimension] > 4
    || ['x', 'y'].some(key => !Number.isFinite(value[key]) || value[key] < -2 || value[key] > 2)) fail();
}
export function defaultCompositionSettings() {
  const plane = () => ({ scale: 1, x: 0, y: 0 });
  return { mobile: { dealer: plane(), background: plane(), table: { width: 1, x: 0, y: .04 } },
    desktop: { dealer: plane(), background: plane(), table: { width: .31640625, x: 0, y: .04 } }, tableFront: false };
}
export function validateCompositionSettings(value,{tableIds,assets}={}) {
  exact(value, ['mobile', 'desktop', 'tableFront', ...['blackjackTables','dealerSplit','details'].filter(key=>Object.hasOwn(value??{}, key))]);
  if (typeof value.tableFront !== 'boolean') fail();
  // dealerSplit.y: the dealer's contact row (waist at the table edge) as a fraction of her 16:9 actor
  // plane from the top, strictly inside it. Absent keeps the whole dealer in one pass.
  if (Object.hasOwn(value, 'dealerSplit')) {
    exact(value.dealerSplit, ['y']);
    if (!Number.isFinite(value.dealerSplit.y) || value.dealerSplit.y <= 0 || value.dealerSplit.y >= 1) fail();
  }
  // details: one row per kind, in draw order. x, y and width are fractions of the dealer plane, like a film's own pixels.
  // behind (v57, only true): the detail stands behind the dealer, between the table and her (scene-details.mjs); absent: in front.
  if (Object.hasOwn(value, 'details')) {
    if (!Array.isArray(value.details) || !value.details.length || new Set(value.details.map(row => row?.kind)).size !== value.details.length) fail();
    for (const row of value.details) {
      exact(row, ['kind', 'assetId', 'x', 'y', 'width', ...(Object.hasOwn(row ?? {}, 'behind') ? ['behind'] : [])]);
      if (Object.hasOwn(row, 'behind') && row.behind !== true) fail();
      if (!Object.hasOwn(DETAIL_KINDS, row.kind) || typeof row.assetId !== 'string' || !row.assetId
        || ![row.x, row.y, row.width].every(Number.isFinite) || Math.abs(row.x) > 2 || Math.abs(row.y) > 2 || row.width <= 0 || row.width > 3) fail();
      if (assets !== undefined && !assets.some(asset => asset.id === row.assetId && asset.role === 'detail')) fail();
    }
  }
  for (const layout of ['mobile', 'desktop']) {
    exact(value[layout], ['dealer', 'background', 'table', ...(Object.hasOwn(value[layout]??{},'gameUi')?['gameUi']:[])]);
    placement(value[layout].dealer, 'scale'); placement(value[layout].background, 'scale'); placement(value[layout].table, 'width');
    if(Object.hasOwn(value[layout],'gameUi')){
      const ui=value[layout].gameUi;exact(ui,['actions','chat']);
      if(ui.actions!==null)point(ui.actions);
      exact(ui.chat,['x','y','width','height']);point({x:ui.chat.x,y:ui.chat.y});
      if(['width','height'].some(key=>!Number.isFinite(ui.chat[key])||ui.chat[key]<.15||ui.chat[key]>1))fail();
    }
  }
  if(value.blackjackTables!==undefined){
    if(!Array.isArray(value.blackjackTables)||value.blackjackTables.length>32)fail();
    const ids=new Set();
    for(const table of value.blackjackTables){
      exact(table,['tableId','mobile','desktop',...(Object.hasOwn(table??{},'contour')?['contour']:[])]);
      if(Object.hasOwn(table,'contour'))contour(table.contour);
      if(typeof table.tableId!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(table.tableId)||ids.has(table.tableId))fail();
      ids.add(table.tableId);
      if(tableIds!==undefined&&!tableIds.includes(table.tableId))fail();
      if(assets!==undefined&&!assets.some(asset=>asset.id===table.tableId&&asset.role==='table'&&asset.game!=='roulette'))fail();
      for(const layout of ['mobile','desktop']){
        const geometry=table[layout];exact(geometry,['cardWidth','dealer','seats',...['betMode','anchors','autoScale','cardView','fanSpread'].filter(key=>Object.hasOwn(geometry??{},key))]);
        if(Object.hasOwn(geometry,'fanSpread')&&(!Number.isFinite(geometry.fanSpread)||geometry.fanSpread<.25||geometry.fanSpread>1.5))fail();
        if(Object.hasOwn(geometry,'autoScale'))autoScale(geometry.autoScale);
        if(Object.hasOwn(geometry,'cardView')&&!['table','raised'].includes(geometry.cardView))fail();
        if(Object.hasOwn(geometry,'anchors')){
          const anchors=geometry.anchors;
          if(!object(anchors)||!Object.keys(anchors).length||Object.keys(anchors).some(key=>!['cards','bets'].includes(key)))fail();
          for(const anchor of Object.values(anchors)){
            exact(anchor,['target','rect']);if(!['table','dealer','scene'].includes(anchor.target))fail();
            exact(anchor.rect,['x','y','width','height']);
            if(['x','y'].some(key=>!Number.isFinite(anchor.rect[key])||Math.abs(anchor.rect[key])>40)
              ||['width','height'].some(key=>!Number.isFinite(anchor.rect[key])||anchor.rect[key]<.0001||anchor.rect[key]>80))fail();
          }
        }
        if(Object.hasOwn(geometry,'betMode')&&geometry.betMode!=='under-cards')fail();
        if(!Number.isFinite(geometry.cardWidth)||geometry.cardWidth<.02||geometry.cardWidth>.15)fail();
        point(geometry.dealer);
        if(!Array.isArray(geometry.seats)||geometry.seats.length!==BLACKJACK_SEATS&&!(layout==='mobile'&&geometry.seats.length===LEGACY_MOBILE_BOXES.length))fail();
        for(const seat of geometry.seats){exact(seat,['card','bet']);point(seat.card);point(seat.bet);}
      }
    }
  }
  return structuredClone(value);
}
// Kevin's model, opt-in per board layout: the composited dealer plane decides
// the landing point, the resting card size (the dealer's prop card) and the
// chips. Adjustments sit on top of that scale; the filmed landing has no offset.
function autoScale(value){
  exact(value,['landing','cardSize','chips',...(Object.hasOwn(value??{},'adjust')?['adjust']:[])]);
  if(['landing','cardSize','chips'].some(key=>typeof value[key]!=='boolean')||!(value.landing||value.cardSize||value.chips))fail();
  if(!Object.hasOwn(value,'adjust'))return;
  const adjust=value.adjust,ratio=v=>Number.isFinite(v)&&v>=.5&&v<=2;
  if(!object(adjust)||!Object.keys(adjust).length||Object.keys(adjust).some(key=>!['cards','chips','spread'].includes(key)))fail();
  if(Object.hasOwn(adjust,'spread')&&(!Number.isFinite(adjust.spread)||adjust.spread<1||adjust.spread>3))fail();
  if(Object.hasOwn(adjust,'cards')){exact(adjust.cards,['scale']);if(!ratio(adjust.cards.scale))fail();}
  if(Object.hasOwn(adjust,'chips')){
    exact(adjust.chips,['dx','dy','scale']);
    if(!ratio(adjust.chips.scale)||['dx','dy'].some(key=>!Number.isFinite(adjust.chips[key])||Math.abs(adjust.chips[key])>.5))fail();
  }
}
// New board geometry starts with every automatic part on; absent stays manual.
export function defaultBlackjackAutoScale(){return {landing:true,cardSize:true,chips:true};}
function point(value){
  exact(value,['x','y']);
  if(['x','y'].some(key=>!Number.isFinite(value[key])||value[key]<0||value[key]>1))fail();
}
// A polyline left to right: x strictly increasing, both coordinates within the table image.
function contour(value){
  if(!Array.isArray(value)||value.length<TABLE_CONTOUR_POINTS.min||value.length>TABLE_CONTOUR_POINTS.max)fail();
  value.forEach((row,index)=>{
    if(!Array.isArray(row)||row.length!==2||row.some(n=>!Number.isFinite(n)||n<0||n>1)||index&&row[0]<=value[index-1][0])fail();
  });
}
const clamp01=value=>Math.min(1,Math.max(0,value));
const round6=value=>Math.round(value*1e6)/1e6;
/**
 * The seven seats of a table row's layout. A phone row saved with three seats (boxes 2–4) keeps those three and gets
 * the other four from the computer's seven, at the same relative places: the computer's row scaled and moved as the
 * three saved seats are (least squares over boxes 2–4), the bet as far below its card as the saved seats have it.
 */
export function blackjackLayoutSeats(table,layout){
  const seats=table?.[layout]?.seats;
  if(!Array.isArray(seats))return [];
  if(seats.length===BLACKJACK_SEATS||layout!=='mobile'||seats.length!==LEGACY_MOBILE_BOXES.length)return structuredClone(seats);
  const wide=table.desktop?.seats;
  if(!Array.isArray(wide)||wide.length!==BLACKJACK_SEATS)return structuredClone(seats);
  const pairs=LEGACY_MOBILE_BOXES.map((box,index)=>({from:wide[box],to:seats[index]}));
  const mean=values=>values.reduce((sum,value)=>sum+value,0)/values.length;
  const fromX=mean(pairs.map(row=>row.from.card.x)),toX=mean(pairs.map(row=>row.to.card.x));
  const spread=pairs.reduce((sum,row)=>sum+(row.from.card.x-fromX)**2,0);
  const scale=spread>1e-12?pairs.reduce((sum,row)=>sum+(row.from.card.x-fromX)*(row.to.card.x-toX),0)/spread:1;
  const shiftX=toX-scale*fromX,shiftY=mean(pairs.map(row=>row.to.card.y-scale*row.from.card.y));
  const gaps=pairs.map(row=>row.from.bet.y-row.from.card.y).every(gap=>Math.abs(gap)>1e-9)
    ?mean(pairs.map(row=>(row.to.bet.y-row.to.card.y)/(row.from.bet.y-row.from.card.y))):scale;
  return wide.map((seat,box)=>{
    const at=LEGACY_MOBILE_BOXES.indexOf(box);
    if(at>=0)return structuredClone(seats[at]);
    const card={x:round6(clamp01(scale*seat.card.x+shiftX)),y:round6(clamp01(scale*seat.card.y+shiftY))};
    return {card,bet:{x:round6(clamp01(card.x+scale*(seat.bet.x-seat.card.x))),y:round6(clamp01(card.y+gaps*(seat.bet.y-seat.card.y)))}};
  });
}
/** The table row with seven seats in both layouts (a saved three-seat phone layout derived, see blackjackLayoutSeats). */
export function withBlackjackSeats(table){
  if(!table)return table;
  const next=structuredClone(table);
  for(const layout of ['mobile','desktop'])if(next[layout])next[layout].seats=blackjackLayoutSeats(table,layout);
  return next;
}
// Starting handles, not an accepted calibration for any particular design.
export function defaultBlackjackTableGeometry(tableId){
  const layout=count=>({cardWidth:.06,dealer:{x:.5,y:.18},seats:Array.from({length:count},(_,i)=>{
    const x=.18+.64*i/(count-1),arc=Math.sin(Math.PI*i/(count-1))*.08;
    return {card:{x,y:.3+arc},bet:{x,y:.48+arc}};
  })});
  return {tableId,mobile:layout(BLACKJACK_SEATS),desktop:layout(BLACKJACK_SEATS)};
}
export function retainBlackjackTableGeometry(settings,tableIds){
  if(!settings?.blackjackTables)return;
  settings.blackjackTables=settings.blackjackTables.filter(row=>tableIds.includes(row.tableId));
  if(!settings.blackjackTables.length)delete settings.blackjackTables;
}
// The dealer's passes around the table (compositor.js render). A saved dealerSplit draws her body above
// the contact row behind the table, so its edge can cover her waist, and her hands below it in front.
// Without it the whole dealer passes over the table. tableFront: true still draws all of her behind it.
// tableId: the table graphic in view. When its row has a contour, the split follows the table's rail (tableContour, in
// fractions of the table image; the compositor maps it onto the dealer) and splitY stays the straight fallback.
export function dealerLayering(settings, tableId) {
  const y = settings?.dealerSplit?.y;
  if (!Number.isFinite(y)) return { layerMode: 'full', splitY: .4 };
  const contour = tableId ? settings.blackjackTables?.find(row => row.tableId === tableId)?.contour : undefined;
  return { layerMode: 'split', splitY: y, ...(contour ? { tableContour: structuredClone(contour) } : {}) };
}
export function sceneForComposition(settings, layout, show = {}, key = {}, { tableId } = {}) {
  const checked = validateCompositionSettings(settings);
  if (!['mobile', 'desktop'].includes(layout)) fail();
  return { layout, stage: { mobile: checked.mobile.dealer, desktop: checked.desktop.dealer },
    background: 'background', table: 'table', backgroundFit: 'cover',
    backgroundTransform: { mobile: checked.mobile.background, desktop: checked.desktop.background },
    tablePlacement: checked[layout].table, tableFront: checked.tableFront,
    tableTransform: { width: 1, x: 0, y: 0 }, ...dealerLayering(checked, tableId), details: checked.details ?? [], anchors: false,
    key: { mode: 'composite', enabled: false, threshold: .23, softness: .15, despill: 0, ...key },
    show: { background: true, dealer: true, table: true, cards: false, foreground: false, overlay: false, ...show } };
}
