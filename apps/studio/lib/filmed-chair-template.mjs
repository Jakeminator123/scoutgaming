// Pure geometry for AI chairs: a high-back chair directly behind a filmed
// dealer, placed from the same filmed profile and composition as the table
// graphic (filmed-table-template.mjs). The layer order is background -> chair
// -> dealer -> table: the dealer covers the backrest's middle and the table
// covers everything below its back edge, so the chair shows above and beside
// the shoulders. Nothing is copied into Studio; a dealer without a filmed profile
// of its own uses the standard bank (filmedProfileOrStandard), as the table
// does; an invalid dealer id, or a placement the table template refuses, gets null.
import {stageGeometry} from '../../../packages/presentation/compositor/geometry.js';
import {defaultCompositionSettings} from '../../../packages/presentation/contracts/composition-settings.mjs';
import {filmedProfileOrStandard} from '../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import {filmedTableBody,filmedTableTemplate} from './filmed-table-template.mjs';

// V3's scene plane (media-standard-v3.mjs): the chair binds to it with an affine transform.
export const CHAIR_SCENE_CANVAS = Object.freeze({width:1920,height:1080});
// The chair's shape in the filmed plane, in card widths (w) and heights (h) of
// the dealer's own profile; the card is the only physical scale a profile
// carries (a 63 mm poker card: 1 w is about 6.3 cm at the dealer's depth).
// halfWidth 4.2 w: a backrest of about 53 cm, a little wider than the dealer's
// shoulders, so it shows on both sides. top 5 h above the table's back edge:
// about 45 cm, at the dealer's shoulders, inside the background camera's
// head-and-shoulder band (AI_BACKGROUND_CAMERA.lights, 10-35 % of the scene).
// below 0.6 h: the chair continues behind the table so no gap opens at its edge.
const CHAIR = Object.freeze({halfWidth:4.2,top:5,below:.6,taper:.9,radius:1.1,frame:.35,margin:.25});
// The image model's custom sizes: at least 655,360 pixels (OpenAI image guide);
// aim at about 1 MP so the chair stays sharp at two canvas pixels per scene pixel or more.
const MIN_PIXELS = 1_048_576, MAX_PIXELS = 8_294_400, MAX_EDGE = 3840;
const round = value => Math.round(value*100)/100;

/**
 * Chair template for one dealer and composition, or null. canvas is the
 * graphic's pixel size; plane maps canvas pixels to the filmed plane
 * (plane = offset + canvas / scale); transform maps canvas pixels to the
 * 1920 x 1080 scene (V3 binding.transform, SVG matrix order).
 */
export function filmedChairTemplate(dealerId,{profileFor=filmedProfileOrStandard,composition=defaultCompositionSettings()}={}) {
  const table=filmedTableTemplate(dealerId,{profileFor,composition});
  if (!table) return null;
  const profile=profileFor(dealerId),card=profile.card,dealer=profile.positions.dealer;
  // The table body's back edge (filmedTableBody) in filmed-plane pixels.
  const tableBack=table.plane.offset.y+filmedTableBody(table).top/table.plane.scale;
  const half=CHAIR.halfWidth*card.width,margin=CHAIR.margin*card.width;
  const top=tableBack-CHAIR.top*card.height,bottom=tableBack+CHAIR.below*card.height;
  const left=dealer.cx-half-margin,right=dealer.cx+half+margin,upper=top-margin;
  if (upper<0||left<0||right>profile.plane.width||bottom>profile.plane.height) return null;
  const geometry=stageGeometry({layout:'desktop',stage:{mobile:composition.mobile.dealer,desktop:composition.desktop.dealer}});
  const area=(right-left)*(bottom-upper);
  const scale=Math.max(2*geometry.s,Math.sqrt(MIN_PIXELS/area));
  const width=Math.ceil((right-left)*scale),height=Math.ceil((bottom-upper)*scale);
  if (Math.max(width,height)>MAX_EDGE||width*height>MAX_PIXELS||Math.max(width/height,height/width)>3) return null;
  const toCanvas=(x,y)=>({x:round((x-left)*scale),y:round((y-upper)*scale)});
  const centre=toCanvas(dealer.cx,top);
  return Object.freeze({
    dealerId,profileId:profile.id,
    canvas:{width,height},
    plane:{offset:{x:round(left),y:round(upper)},scale},
    // Scene pixel = geometry + geometry.s * plane pixel; canvas pixel -> plane is 1/scale.
    transform:[geometry.s/scale,0,0,geometry.s/scale,geometry.x+geometry.s*left,geometry.y+geometry.s*upper],
    card:{width:round(card.width*scale),height:round(card.height*scale)},
    chair:{centre:centre.x,top:centre.y,bottom:height,half:round(half*scale),bottomHalf:round(half*CHAIR.taper*scale),
      radius:round(CHAIR.radius*card.width*scale),frame:round(CHAIR.frame*card.width*scale),tableBack:toCanvas(dealer.cx,tableBack).y},
  });
}

// The model renders sizes in multiples of 16; keep the template's aspect.
export function filmedChairRequestSize(template) {
  const width=Math.ceil(template.canvas.width/16)*16;
  return {width,height:Math.round(template.canvas.height*width/template.canvas.width/16)*16};
}

/**
 * V3 binding for a chair image of width x height made from this template
 * (the server may send it smaller than the canvas). calibrationId is the
 * filmed profile the placement comes from; tableId only when the caller names
 * the table the chair belongs to.
 */
export function filmedChairBinding(template,{width,height,tableId}={}) {
  if (![width,height].every(n=>Number.isSafeInteger(n)&&n>0)||Math.abs(width/height-template.canvas.width/template.canvas.height)>.01) throw Error('invalid_chair_size');
  const [a,,,d,e,f]=template.transform,factor=template.canvas.width/width;
  const exact=value=>Math.round(value*1e6)/1e6;
  return {sceneCanvas:{...CHAIR_SCENE_CANVAS},calibrationId:template.profileId,...(tableId?{tableId}:{}),
    transform:[exact(a*factor),0,0,exact(d*factor),exact(e),exact(f)]};
}

// The backrest outline: rounded top corners, sides tapering a little toward the
// seat, down to the canvas bottom behind the table.
function outline(template,inset=0) {
  const {centre,top,bottom,half,bottomHalf,radius}=template.chair;
  const upper=half-inset,lower=bottomHalf-inset,y=top+inset,r=Math.max(1,radius-inset);
  const p=value=>round(value);
  return `M${p(centre-lower)},${p(bottom)} L${p(centre-upper)},${p(y+r)} Q${p(centre-upper)},${p(y)} ${p(centre-upper+r)},${p(y)}`
    +` L${p(centre+upper-r)},${p(y)} Q${p(centre+upper)},${p(y)} ${p(centre+upper)},${p(y+r)} L${p(centre+lower)},${p(bottom)} Z`;
}

const DEFAULT_LOOK=Object.freeze({frame:'#2a2a2e',upholstery:['#4a4d55','#1c1d22'],highlight:'#8a8f99'});
const hex=/^#[0-9a-f]{6}$/i;
const lookOf=look=>{
  const value={...DEFAULT_LOOK,...(look??{})};
  if (!hex.test(value.frame)||!hex.test(value.highlight)||!Array.isArray(value.upholstery)||value.upholstery.length!==2||!value.upholstery.every(c=>hex.test(c))) throw Error('invalid_chair_look');
  return value;
};

/**
 * SVG parts in canvas pixels:
 * reference: the mock-up sent to the image model (black outside the chair; a
 *   frame band around a padded backrest, lit from the front and above);
 * mask: the chair's silhouette for cutting the model's image.
 */
export function filmedChairSvg(template,part,{look}={}) {
  const {width,height}=template.canvas,open=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`;
  if (part==='mask') return `${open}<path d="${outline(template)}" fill="#fff"/></svg>`;
  if (part!=='reference') throw Error('invalid_chair_template_part');
  const colours=lookOf(look),{centre,top,half,frame}=template.chair;
  return `${open}<defs><linearGradient id="pad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${colours.upholstery[0]}"/><stop offset="1" stop-color="${colours.upholstery[1]}"/></linearGradient>`
    +`<radialGradient id="light" gradientUnits="userSpaceOnUse" cx="${centre}" cy="${top}" r="${round(half*1.4)}"><stop offset="0" stop-color="${colours.highlight}" stop-opacity=".55"/><stop offset="1" stop-color="${colours.highlight}" stop-opacity="0"/></radialGradient></defs>`
    +`<rect width="${width}" height="${height}" fill="#000"/><path d="${outline(template)}" fill="${colours.frame}"/>`
    +`<path d="${outline(template,frame)}" fill="url(#pad)"/><path d="${outline(template,frame)}" fill="url(#light)"/></svg>`;
}
