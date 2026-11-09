import {cardViewDepth,normalizeCardView} from '../../../packages/presentation/contracts/card-view.mjs';
import { calibration } from '../../../packages/presentation/contracts/calibration.mjs';
import { blackjackLayoutSeats } from '../../../packages/presentation/contracts/composition-settings.mjs';
// A phone's controls (the bottom dock, chips and buttons). The table shows its seven boxes in every format
// (Bordsstandarden, table-standard.mjs); a phone only makes their touch targets smaller.
export const BLACKJACK_COMPACT_MAX_WIDTH=860;
export const BLACKJACK_COMPACT_QUERY=`(max-width: ${BLACKJACK_COMPACT_MAX_WIDTH}px)`;
// Overlay compact (spread the seven touch targets) is a standing phone: the compositor's portrait scene
// and a phone-width window. HUD/menu keep BLACKJACK_COMPACT_QUERY, including a landscape phone.
export function isStandingPhone(width,height,maxWidth=BLACKJACK_COMPACT_MAX_WIDTH){
  return Number(width)<Number(height)&&Number(width)<=maxWidth;
}
// A lying phone: the compositor's desktop scene (width ≥ height) in a phone-width window, played with a finger. Its
// boxes keep the desktop row; only the touch targets move apart to TOUCH_ROW_PITCH_PX (options.touchRow).
export function isLyingPhone(width,height,maxWidth=BLACKJACK_COMPACT_MAX_WIDTH){
  return Number(width)>=Number(height)&&Number(width)<=maxWidth;
}
// The smallest touch target of a box on a phone, in px (WCAG 2.5.5's 44 × 44), and the largest a box takes.
export const MIN_TOUCH_PX=44,MAX_TOUCH_PX=98;
// Centre to centre of two touch targets on a lying phone: MIN_TOUCH_PX boxes with the standing phone's 6 px between them
// (shared-room-layout.mjs seatSpotWidth leaves the gap), so a crowded 16:9 row never shrinks under a finger.
export const TOUCH_ROW_PITCH_PX=MIN_TOUCH_PX+6;

// Reference coordinates are the same 1080 x 1920 plane as the card renderer.
// Include both the source framing and the compositor's logical canvas/contain.
export function projectGamePlane({ dims, s, x, y }, viewport, framing = { scale: 1, x: 0, y: 0 }) {
  const fit = Math.min(viewport.width / dims[0], viewport.height / dims[1]);
  const scale = s * fit * framing.scale;
  return {
    x: (viewport.width - dims[0] * fit) / 2 + (x + s * (540 * (1 - framing.scale) + 1920 * framing.x)) * fit,
    y: (viewport.height - dims[1] * fit) / 2 + (y + s * (960 * (1 - framing.scale) + 1920 * framing.y)) * fit,
    scale,
  };
}

// Use the compositor's exact image rectangle, including transparent margins.
// Board anchors are static UI; source-video framing must never move them.
export function projectTableGamePlane(dims, rect, viewport, tableGeometry,tableLayout) {
  const fit=Math.min(viewport.width/dims[0],viewport.height/dims[1]);
  return {tableGeometry,...(tableLayout?{tableLayout}:{}),rect:{x:(viewport.width-dims[0]*fit)/2+rect[0]*fit,
    y:(viewport.height-dims[1]*fit)/2+rect[1]*fit,width:rect[2]*fit,height:rect[3]*fit}};
}

// Each target moves as little as it can from its box, evenly to both sides (pooled adjacent groups), so a middle box
// keeps its own circle; then the row moves inside [left, right] as a whole. A row wider than that stays as it is.
// dx: an explicit Admin offset, added after fitting so it remains an actual override; the fit leaves room for it
// on screen when the row allows.
function spreadTouchRow(seats,gap,left,right,dx=0){
  const span=gap*(seats.length-1);
  if(right-left<span-1e-6)return;
  const lo=left-Math.min(0,dx),hi=right-Math.max(0,dx),[from,to]=hi-lo>=span-1e-6?[lo,hi]:[left,right];
  const groups=[];
  seats.forEach((seat,i)=>{groups.push({sum:seat.x-dx-i*gap,n:1});
    while(groups.length>1&&groups.at(-2).sum/groups.at(-2).n>groups.at(-1).sum/groups.at(-1).n){const last=groups.pop();groups.at(-1).sum+=last.sum;groups.at(-1).n+=last.n;}});
  let i=0;for(const group of groups)for(let k=0;k<group.n;k++,i++)seats[i].x=group.sum/group.n+i*gap;
  const shift=Math.max(from-seats[0].x,Math.min(0,to-seats.at(-1).x));
  seats.forEach(seat=>{seat.x+=shift+dx;});
}
/** Half a phone's touch target: the row's share of the width, from MIN_TOUCH_PX up to MAX_TOUCH_PX (times scale). */
const touchHalf=(bounds,count,scale=1)=>Math.max(MIN_TOUCH_PX,Math.min(MAX_TOUCH_PX*scale,(bounds.right-bounds.left)/Math.max(1,count)))/2;

function layoutTableGameOverlay({rect,tableGeometry,tableLayout,tableId,sourcePlane,dealerPlane,cardsRect=rect,betsRect=rect},boxes,bounds,compact,cardView,filmedProfile,seatHalf,touchRow=false){
  const layout=tableLayout??(compact?'mobile':'desktop'),geometry=tableGeometry[layout];
  // Kevin's model, opt-in per layout: the composited dealer plane decides the
  // filmed landing, the resting card size (the dealer's prop card) and the
  // chips. Absent, or without a dealer plane, the table geometry is unchanged.
  const auto=dealerPlane?geometry.autoScale:undefined,adjust=auto?.adjust??{},chips=adjust.chips??{dx:0,dy:0,scale:1};
  const film=filmedProfile?.positions??calibration.positions,prop=filmedProfile?.card?.width??calibration.width;
  const scale=auto?.cardSize?dealerPlane.scale*prop/calibration.width*(adjust.cards?.scale??1):cardsRect.width*geometry.cardWidth/calibration.width;
  const origin=auto?.landing?dealerPlane:cardsRect;
  // A filmed landing keeps its real box, also for the phone's visible seats.
  const local=(seat,point)=>auto?.landing?{cx:film[seat].cx*dealerPlane.scale/scale,cy:film[seat].cy*dealerPlane.scale/scale}
    :{cx:point.x*cardsRect.width/scale,cy:point.y*cardsRect.height/scale};
  const screen=(point,frame=cardsRect)=>({x:frame.x+point.x*frame.width,y:frame.y+point.y*frame.height});
  const cardAt=(seat,point)=>auto?.landing?{x:dealerPlane.x+film[seat].cx*dealerPlane.scale,y:dealerPlane.y+film[seat].cy*dealerPlane.scale}:screen(point);
  const positions={dealer:local('dealer',geometry.dealer)};
  const followCards=Boolean(auto?.chips)||geometry.betMode==='under-cards';
  // Automatic chip tiles scale with the dealer plane, like the boxes in Kevin's
  // frame; a phone keeps the shared room's 0.8 minimum.
  const controlScale=auto?.chips?Math.max(compact?.8:0,dealerPlane.scale*chips.scale)
    :compact?Math.min(1,Math.max(.01,(bounds.right-bounds.left)/330)):(followCards?scale:betsRect.width*geometry.cardWidth/calibration.width);
  // Keep one vertical column per hand. Its chip target clears the resting card
  // and total badge in either view, including phone-sized touch controls.
  // The badge scales with the cards; a seat circle drawn at a fixed size (the
  // shared table's, seatHalf px) keeps the same few pixels below it at every
  // screen size, else the circle scales with controlScale.
  const betGap=(calibration.height/2*cardViewDepth(cardView)+38)*scale+(seatHalf??26*controlScale)+6;
  // Seven seats in both layouts; a phone row saved with three is derived (composition-settings.mjs blackjackLayoutSeats).
  const layoutSeats=blackjackLayoutSeats(tableGeometry,layout);
  const seats=boxes.map(box=>{
    const seat=layoutSeats[box],id=String(box+1);
    positions[id]=local(id,seat.card);
    const card=cardAt(id,seat.card);
    return {box,...(auto?.chips?{x:card.x+chips.dx*1080*dealerPlane.scale,y:card.y+betGap+chips.dy*1920*dealerPlane.scale}
      :followCards?{x:card.x,y:card.y+betGap}:screen(seat.bet,betsRect))};
  });
  // adjust.spread: on a computer the boxes spread out from the dealer's middle across a wide table, and the cards go with
  // them (offsets, as on a phone). The film's landings stand within the dealer's reach, a third of a deep table.
  const offsets={};
  if(!compact&&auto?.landing&&adjust.spread>1){
    const middle=dealerPlane.x+540*dealerPlane.scale;
    for(const seat of seats){const dx=(seat.x-middle)*(adjust.spread-1);seat.x+=dx;offsets[String(seat.box+1)]=dx/scale;}
  }
  // Touch targets may spread independently; film contacts and server box IDs stay fixed.
  // Apply an explicit Admin offset after fitting, so it remains an actual override;
  // the fit leaves room for it on screen when the row allows. A phone's seven targets share the row's width:
  // each takes what the row leaves, from MIN_TOUCH_PX up to MAX_TOUCH_PX.
  const touchScale=compact?Math.max(1,controlScale):controlScale;
  // A lying phone keeps the desktop row and its card landings; two targets closer than TOUCH_ROW_PITCH_PX move apart
  // to that pitch around their boxes (spreadTouchRow pools them), so the touch row stays centred on the table.
  const half=compact?touchHalf(bounds,seats.length,touchScale):touchRow?TOUCH_ROW_PITCH_PX/2:MAX_TOUCH_PX/2*touchScale;
  if(compact||touchRow)spreadTouchRow(seats,2*half,bounds.left+half,bounds.right-half,auto?.chips?chips.dx*1080*dealerPlane.scale:0);
  const inside=(x,y,left,right,top,bottom)=>x-left>=bounds.left-1e-6&&x+right<=bounds.right+1e-6&&y-top>=bounds.top-1e-6&&y+bottom<=bounds.bottom+1e-6;
  // A filmed landing keeps the film's box spacing, which never leaves room for
  // a worst-case fan on a phone. Check the landed card and the touch row then.
  const fanSpread=geometry.fanSpread??1;
  const [hand,dealerHand]=auto?.landing?Array(2).fill([calibration.width/2,calibration.width/2,calibration.height/2,calibration.height/2])
    :[[84+60*fanSpread,90,120+110*fanSpread,55],[130+180*fanSpread,45,130,55]];
  const fits=seats.every((seat,index)=>{
    const id=String(seat.box+1),card=positions[id],x=origin.x+(card.cx+(offsets[id]??0))*scale,y=origin.y+card.cy*scale;
    return inside(seat.x,seat.y,half,half,45*controlScale,45*controlScale)
      &&inside(x,y,...hand.map(value=>value*scale))
      &&(!index||seat.x-seats[index-1].x>=2*half-1e-6);
  });
  const dealer=cardAt('dealer',geometry.dealer);
  const geometryWarning=fits&&inside(dealer.x,dealer.y,...dealerHand.map(value=>value*scale))?''
    :`Kort eller insatsplatser ryms inte. Justera ${auto?.landing?'dealerns':'bordets'} placering i Miljö.`;
  // The dealer's film and this table share one plane, so the game's card may follow her filmed card
  // (filmedTableBinding). The single-player and the shared table take the same binding from here.
  const filmed=filmedProfile&&sourcePlane&&tableId&&!geometryWarning?{filmedLayout:{profileId:filmedProfile.id,tableId,layout,sourcePlane}}:{};
  return {x:origin.x,y:origin.y,scale,positions,offsets,boxes,seats,dealer,controlScale,touchSize:2*half,adjusted:true,cardView,followCards,fanSpread,
    ...(sourcePlane&&tableId?{sourcePlane,tableId,tableLayout:layout}:{}),...filmed,geometryWarning};
}

// Keep server seat identities and card anchors together, including a resumed
// desktop hand on a phone. A heavily cropped actor must not crop game controls.
// An adjusted plane is static presentation, never evidence of filmed contact.
// filmedProfile only supplies an autoScale layout's prop card size and landings.
// seatHalf: half the height in px of a seat circle that the client draws at a fixed size.
/**
 * Kortvisning, the one default for the game and Admin's placement editor. An explicit geometry.cardView decides.
 * Without the key, a filmed landing (autoScale.landing on a composited dealer plane) lays the dealer's prop card,
 * already seen at the camera's angle: the game's card takes its proportions (raised, depth 1); flattened to the
 * 'table' view's 62 % it would shrink as it lands. Otherwise the caller's view, else 'table'.
 * @param {{cardView?:string|null, autoScale?:{landing?:boolean}}|null|undefined} geometry
 * @param {{dealerPlane?:boolean, cardView?:string}} [options]
 */
export function tableCardView(geometry,{dealerPlane=false,cardView}={}){
  if(dealerPlane&&geometry?.autoScale?.landing&&!Object.hasOwn(geometry,'cardView'))return 'raised';
  return normalizeCardView(geometry?.cardView??cardView??'table');
}
/** touchRow: a lying phone (isLyingPhone); the desktop row whose targets stand at least TOUCH_ROW_PITCH_PX apart.
 * @param {{compact?:boolean, touchRow?:boolean, cardView?:string, seatHalf?:number, filmedProfile?:{positions:Record<string,{cx:number,cy:number}>,card:{width:number}}|null}} [options] */
export function layoutGameOverlay(plane, boxes, bounds, options={}) {
  const {compact=false,filmedProfile=null,seatHalf}=options,touchRow=!compact&&Boolean(options.touchRow);
  const format=plane.tableLayout??(compact?'mobile':'desktop');
  const cardView=tableCardView(plane.tableGeometry?.[format],{dealerPlane:Boolean(plane.tableGeometry&&plane.dealerPlane),cardView:options.cardView});
  if(plane.tableGeometry)return layoutTableGameOverlay(plane,boxes,bounds,compact,cardView,filmedProfile,seatHalf,touchRow);
  const anchors = boxes.map(box => ({ box, ...calibration.positions[String(box + 1)] }));
  const left = Math.min(calibration.positions.dealer.cx - 310,...anchors.map(p => p.cx - 144));
  const right = Math.max(calibration.positions.dealer.cx + 45,...anchors.map(p => p.cx + 90));
  const top = calibration.positions.dealer.cy - 130;
  const bottom = Math.max(...anchors.map(p => p.cy)) + 175;
  const availableWidth=Math.max(1,bounds.right-bounds.left);
  // A phone showing a few boxes spreads them over the width as columns, the cards shrunk until every column keeps
  // room for a split hand (144 left, 90 right of its anchor) beside 98 px targets. The seven boxes of the standard
  // keep the film's row instead, fitted to the width, and only their touch targets (at least 44 px) spread.
  const columns=compact&&anchors.length<=3;
  const compactScale=columns?Math.max(.01,Math.min((availableWidth-196-49)/144,(availableWidth-196-49)/90,(availableWidth-196)/234)):Infinity;
  const scale = Math.min(plane.scale, compactScale, availableWidth / (right - left), Math.max(1,bounds.bottom - bounds.top) / (bottom - top));
  // Shrink about the original centre only when the playable group cannot fit.
  let x = plane.x + 540 * (plane.scale - scale), y = plane.y;
  x = Math.max(bounds.left - left * scale, Math.min(bounds.right - right * scale, x));
  y = Math.max(bounds.top - top * scale, Math.min(bounds.bottom - bottom * scale, y));
  const columnLeft=bounds.left+Math.max(49,144*scale),columnRight=bounds.right-Math.max(49,90*scale);
  const seats=anchors.map((p,i)=>({box:p.box,
    x:columns?columnLeft+(columnRight-columnLeft)*i/Math.max(1,anchors.length-1):x+p.cx*scale,
    y:y+(p.cy+108)*scale}));
  const offsets=Object.fromEntries(anchors.map((p,i)=>[String(p.box+1),(seats[i].x-x)/scale-p.cx]));
  if(compact&&!columns){const half=touchHalf(bounds,seats.length);spreadTouchRow(seats,2*half,bounds.left+half,bounds.right-half);}
  else if(touchRow){const half=TOUCH_ROW_PITCH_PX/2;spreadTouchRow(seats,2*half,bounds.left+half,bounds.right-half);}
  const adjusted = plane.sourceAligned===false || Math.abs(scale - plane.scale) > .001 || Math.abs(x - plane.x) > .5 || Math.abs(y - plane.y) > .5
    || Object.values(offsets).some(dx=>Math.abs(dx)>.5);
  return { x, y, scale, adjusted,offsets,boxes,cardView,controlScale:compact?Math.min(1,availableWidth/330):scale,
    ...(plane.geometryWarning?{geometryWarning:plane.geometryWarning}:{}),
    seats,
    dealer: { x: x + calibration.positions.dealer.cx * scale, y: y + calibration.positions.dealer.cy * scale },
  };
}
