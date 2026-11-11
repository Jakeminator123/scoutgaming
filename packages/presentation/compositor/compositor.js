import {stageGeometry,backgroundRect,sceneShift,tableRect,detailPasses,splitRowIn,belowRail,MAX_CONTOUR_POINTS} from './geometry.js';
export {belowRail,MAX_CONTOUR_POINTS};
/* One WebGL compositor, one decoded dealer frame, multiple complementary passes.
 * No AI segmentation; split mask is an explicit authoring aid.
 * Green-screen clips get Kevin's matte refinement (kevin/.../public/dealer-layer.js @ 5aa7ed10):
 * stored threshold/softness/despill stay the only tunables; unspill toward the dealer's
 * skin tone, edge cleaning, the kantbehandling (EDGE) and skin in front of the prop card are runtime behaviour. */
export const DEFAULT_SKIN=Object.freeze([.07,.45]);
// Like the eyedropper on normal skin (dealer-layer.js:105-118): median hue and saturation of the
// RGBA pixels the shader calls skin (warm, red above green, not the greenish ones).
export function pickSkin(data,fallback=DEFAULT_SKIN){
  const hues=[],sats=[];
  for(let i=0;i<data.length;i+=4){const r=data[i]/255,g=data[i+1]/255,b=data[i+2]/255;
    if(r<.2||g>r||r-b<.06||g<.42*r)continue;
    const d=r-Math.min(g,b);hues.push(((g-b)/d/6+1)%1);sats.push(d/r);}
  if(hues.length<50)return [...fallback];
  const mid=a=>a.sort((p,q)=>p-q)[a.length>>1];
  return [mid(hues),mid(sats)];
}
// The canvas draws what the window shows through object-fit: contain, never below 1280 px on the long side and never
// above the scene's own size, which no source goes beyond. The ratio stops at 1.5: a phone's dense screen would pay for
// pixels nobody sees.
export function renderScale(canvas,dims){
  const shown=Math.min((canvas.clientWidth||0)/dims[0],(canvas.clientHeight||0)/dims[1])*Math.min(globalThis.devicePixelRatio||1,1.5);
  return Math.min(1,Math.max(1280/Math.max(...dims),shown));
}
// Bordsstandarden (table-standard.mjs): a table's contour is the top edge of its rail, [x, y] fractions of the table
// image. On the dealer's texture (uv of rect) it is the row where her body goes behind the table: below it her arms and
// hands lie on the rail, the tray and the felt and pass in front. Both rects are axis-aligned, so the polyline stays one.
export function contourOnDealer(contour,tableRect,dealerRect){
  if(!Array.isArray(contour)||contour.length<2||!tableRect||!dealerRect||!(dealerRect[2]>0&&dealerRect[3]>0))return null;
  return contour.slice(0,MAX_CONTOUR_POINTS).map(([x,y])=>[(tableRect[0]+x*tableRect[2]-dealerRect[0])/dealerRect[2],(tableRect[1]+y*tableRect[3]-dealerRect[1])/dealerRect[3]]);
}
/** The contour's row at u (uv of the dealer's texture): the first and last points hold beyond the ends. */
export function contourRow(points,u){
  let y=points[0][1];
  for(let i=1;i<points.length;i++){const [ax,ay]=points[i-1],[bx,by]=points[i];if(u>=ax)y=u>=bx?by:ay+(by-ay)*(u-ax)/Math.max(bx-ax,1e-6);}
  return y;
}
// Helfigur (Jakob 2026-11-07, "Dealern går ut och dealern går in … hela hennes figur"): only her hands on the rail pass in
// front of the table, and they rest inside her own 9:16 plane. Dealer kommer in / går ut is a 16:9 clip whose sides show
// her whole figure beside and behind the table; there the split row drops below the frame (y 2), so her legs stay behind
// the table and show only where no table stands. span: [u0, u1] of the dealer's texture (scene.handsSpan, the plane's
// width, dealerPlaneSpan); null leaves the contour as it was. Without a contour the straight splitY is the row inside.
export function contourInSpan(points,span,splitY=.4){
  if(!Array.isArray(span)||!(span[0]<span[1]))return points;
  const line=Array.isArray(points)&&points.length>1?points:[[0,splitY],[1,splitY]],[u0,u1]=span,e=1e-4;
  const inner=line.filter(([u])=>u>u0&&u<u1),room=MAX_CONTOUR_POINTS-4,step=Math.max(1,Math.ceil(inner.length/room));
  return [[u0-e,2],[u0,contourRow(line,u0)],...inner.filter((_,i)=>i%step===0).slice(0,room),[u1,contourRow(line,u1)],[u1+e,2]];
}
/** The split's row on the dealer's texture: the table's contour (or the straight splitY) inside scene.handsSpan, below the frame outside it. */
export function handsContour(scene,tableAt,dealerRect){
  const contour=contourOnDealer(scene.tableContour,tableAt,dealerRect);
  return Array.isArray(scene.handsSpan)?contourInSpan(contour,scene.handsSpan,scene.splitY):contour;
}
// The split's two passes are drawn "over" each other (premultiplied, ONE / ONE_MINUS_SRC_ALPHA). Across the soft contact
// row the hands pass has alpha a·h; a body pass of a·(1-h) would leave h·(1-h)·a of the room showing through, a quarter in
// the middle: a thin line of the room across a light shirt (Empa, 7 Nov 2026). The body therefore takes the coverage the
// hands pass leaves, so the two together are exactly a; where the table stands in between, the table hides the body and
// the hands fade in over it as before.
// alpha is the final alpha (opacity included); handsAlpha the hands pass's own, smaller where its contact-shadow clip
// applies. Together the two passes cover alpha·(1-hands) + handsAlpha. Under 1/256 left the body is dropped, as in the shader.
export function splitBodyAlpha(alpha,hands,handsAlpha=alpha*hands){const rest=1-handsAlpha;return rest<1/256?0:Math.min(1,alpha*(1-hands)/rest);}
// Kontaktskugga (scene-standard.mjs contactShadow, passed as scene.contactShadow): a soft dark band on the table where the
// dealer meets the rail, following the rail (the contour on the dealer plane, else the straight contact row) across
// [from, to] of the plane's width, offset below the rail and thickest in the middle. Painted once per change on a small
// canvas the size of a quarter of the plane, blurred with the canvas shadow (no ctx.filter), drawn after the table and the
// details and before the cards and her hands. Without scene.contactShadow, a contact row or a shown table: no shadow.
export const SHADOW_CANVAS=Object.freeze([270,480]);
/** The shadow's outline in uv of the dealer plane: upper edge left to right, then the lower edge back. */
export function contactShadowOutline(points,shadow,steps=24){
  const top=[],bottom=[];
  for(let i=0;i<=steps;i++){const t=i/steps,u=shadow.from+(shadow.to-shadow.from)*t,half=shadow.thickness/2*Math.sqrt(Math.max(0,1-(2*t-1)**2));
    const middle=contourRow(points,u)+shadow.offset+shadow.thickness/2;top.push([u,middle-half]);bottom.push([u,middle+half]);}
  return [...top,...bottom.reverse()];
}
export function paintContactShadow(canvas,points,shadow){
  const [width,height]=SHADOW_CANVAS;if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
  const ctx=canvas.getContext('2d');if(!ctx)return;ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,width,height);
  // Only the shadow lands on the canvas: the shape itself is drawn two canvas widths to the left.
  ctx.shadowColor=`rgba(8,6,4,${shadow.opacity})`;ctx.shadowBlur=shadow.blur*height;ctx.shadowOffsetX=2*width;ctx.shadowOffsetY=0;ctx.fillStyle='#000';
  ctx.beginPath();contactShadowOutline(points,shadow).forEach(([u,v],i)=>ctx[i?'lineTo':'moveTo'](u*width-2*width,v*height));ctx.closePath();ctx.fill();
}
/** The owner's shadow canvas for this rail, repainted only when the rail or the parameters change; null without a shadow. */
export function contactShadowCanvas(owner,scene,tableAt,plane){
  const shadow=scene.contactShadow;
  if(!shadow||!tableAt||scene.layerMode!=='split'||!scene.show.dealer)return null;
  const points=contourOnDealer(scene.tableContour,tableAt,plane)??[[0,scene.splitY],[1,scene.splitY]];
  const signature=JSON.stringify([points,shadow]);
  owner.shadowCanvas??=document.createElement('canvas');
  if(owner.shadowSignature!==signature){owner.shadowSignature=signature;paintContactShadow(owner.shadowCanvas,points,shadow);owner.shadowCanvas.src=`contact-shadow-${owner.shadowRevision=(owner.shadowRevision??0)+1}`;}
  return owner.shadowCanvas;
}
// The filmed prop card along its track (Kevin's dealer-layer.js:246-262): its own four corners in pixels of the dealer
// frame, keyed out with a soft edge, fully PROP_QUAD_GROW px outside each edge and gone PROP_QUAD_GROW+PROP_QUAD_SOFT px
// out (at 1080 rows; scaled with the frame's height), so its white rim goes and the cuff beside it stays.
export const PROP_QUAD_GROW=3,PROP_QUAD_SOFT=2;
/** Four finite corners with an area above one pixel, clockwise on screen (y down) as the shader reads them; else null. */
export function propQuad(value){
  if(!Array.isArray(value)||value.length!==4||value.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)))return null;
  const area=value.reduce((sum,[x,y],i)=>sum+x*value[(i+1)%4][1]-value[(i+1)%4][0]*y,0)/2;
  if(Math.abs(area)<1)return null;
  return (area>0?value:[...value].reverse()).map(([x,y])=>[x,y]);
}
/** quadEdge() in JS: signed distance of p inside edge a->b of a clockwise quad, positive inside. */
const quadEdge=(p,a,b)=>{const e=[b[0]-a[0],b[1]-a[1]];return (e[0]*(p[1]-a[1])-e[1]*(p[0]-a[0]))/Math.max(Math.hypot(...e),1e-3);};
/** How much of the frame pixel at `point` the quad keys out (the shader's inQuad), 0..1; `rows` is the frame's height. */
export function propQuadCoverage(quad,point,rows=1080){
  const q=propQuad(quad);if(!q)return 0;
  const d=Math.min(...q.map((a,i)=>quadEdge(point,a,q[(i+1)%4]))),k=rows/1080,t=Math.max(0,Math.min(1,(d+(PROP_QUAD_GROW+PROP_QUAD_SOFT)*k)/(PROP_QUAD_SOFT*k)));
  return t*t*(3-2*t);
}
/** Where the scene's layers stand, in scene units, as both renderers draw them: her plane (the card plane, and the
 * dealer's own rect for a 16:9 dealer), the shown table's rect, the split's contour and the background picture's rect.
 * moved() shifts a reference-plane rect with the pan. */
export function scenePlace(scene,background,table,geometry=stageGeometry(scene)){
  const {dims,s,x,y}=geometry,[shiftX,shiftY]=sceneShift(scene,background,dims),moved=([left,top,...rest])=>[left+shiftX,top+shiftY,...rest];
  const plane=moved([x,y,1080*s,1920*s]),dealer=scene.dealerAspect?moved([(dims[0]-1920*s*scene.dealerAspect)/2+scene.stage[scene.layout].x*dims[0],y,1920*s*scene.dealerAspect,1920*s]):plane;
  const tableAt=scene.show.table&&table?.el?moved(tableRect(scene,table,geometry)):null,contour=scene.layerMode==='split'?handsContour(scene,tableAt,dealer):null;
  return {dims,moved,plane,dealer,table:tableAt,contour,background:scene.show.background&&background?.el?backgroundRect(scene,background,dims):null};
}
/** The hands' shadow (HAND_SHADOW) is drawn for a keyed dealer split at the rail of a shown table. */
export const handShadowShown=(scene,tableAt)=>Boolean(tableAt&&scene.show.dealer&&scene.key?.enabled&&scene.key.mode==='composite'&&scene.layerMode==='split'&&scene.tableFront!==true);
// Djupskärpa (Jakob 8 Nov 2026, comparing the rooms: Kasinohallen is best, its background a little dimmed so that the
// sharpness lies on the dealer; Takvåningen and Skogen feel too sharp and unnatural). The background picture alone is
// softened, never the table, the details, the dealer or the cards, by how sharp the picture is: the variance of its
// Laplacian at 512 px wide over that at 128 px (backgroundSharpness), read once per picture in the part behind the dealer
// (SCENE_DEPTH.region). Both copies have a fixed width, so a 4K picture and a 1920 one read alike. A sharp photograph keeps
// about the same detail at every scale; a picture already out of focus loses it at the fine scale (in the game:
// Kasinohallen .11, Takvåningen .69, Skogen .86). Below `soft` nothing is softened, from `sharp` up fully, linearly in
// between (depthStrength). The full radius is `radius` of the scene's short side (1080 scene units: about 4.3), so the
// blur on screen is the same for every picture's own size (depthRadius). A still picture is softened once on a canvas
// (Compositor.softPicture) that both renderers draw and the edge's colour behind reads; a film, or a browser without the
// canvas filter, is softened as it is drawn. Nothing is stored: scene.depth === false turns it off.
export const SCENE_DEPTH=Object.freeze({soft:.25,sharp:.65,radius:.004,region:Object.freeze({x:[.1,.9],y:[.1,.62]})});
/** The variance of the Laplacian (4-neighbour) of the Rec. 709 luma of RGBA bytes `width` x `height`; null when too small. */
export function laplaceVariance(data,width,height){
  if(!(width>2&&height>2))return null;
  const at=(x,y)=>{const i=4*(y*width+x);return (.2126*data[i]+.7152*data[i+1]+.0722*data[i+2])/255;};
  let n=0,sum=0,square=0;
  for(let y=1;y<height-1;y++)for(let x=1;x<width-1;x++){const v=4*at(x,y)-at(x-1,y)-at(x+1,y)-at(x,y-1)-at(x,y+1);n++;sum+=v;square+=v*v;}
  return square/n-(sum/n)**2;
}
/** How sharp a picture is: the Laplacian's variance in a fine copy over that in a coarse one ({data,width,height}); null without both. */
export function backgroundSharpness(fine,coarse){
  const a=fine?laplaceVariance(fine.data,fine.width,fine.height):null,b=coarse?laplaceVariance(coarse.data,coarse.width,coarse.height):null;
  return a!==null&&b>1e-6?a/b:null;
}
/** How strongly a picture of this sharpness is softened, 0..1 (SCENE_DEPTH); 0 for an unread one. */
export function depthStrength(sharpness){
  return Number.isFinite(sharpness)?clamp01((sharpness-SCENE_DEPTH.soft)/(SCENE_DEPTH.sharp-SCENE_DEPTH.soft)):0;
}
/** The background's blur radius in scene units for a strength in a scene of `dims`. */
export function depthRadius(strength,dims){return Number.isFinite(strength)&&Array.isArray(dims)?SCENE_DEPTH.radius*Math.min(...dims)*clamp01(strength):0;}
/** A signature of her silhouette on her keyed quarter copy: its box to a twenty-fifth and its area to a fiftieth; '' without her. */
export function silhouetteSignature(data,width,height,key={}){
  const off=notDealer(key);let n=0,x0=width,y0=height,x1=-1,y1=-1;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=4*(y*width+x);if(!(data[i+3]>200)||off([data[i]/255,data[i+1]/255,data[i+2]/255]))continue;n++;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);}
  if(!n)return '';const q=(v,k)=>Math.round(v*k);
  return [q(x0/width,25),q(y0/height,25),q(x1/width,25),q(y1/height,25),q(n/(width*height),50)].join(',');
}
// Filmkorn (Jakob 8 Nov 2026: Emil's clips have visible grain, ours are smooth): one very weak grain over the whole frame,
// after every layer, so dealer, table and background look as if one camera took them. `amount` of light at most, a
// triangular noise (two random bytes) from a 128 px tile, moved to a new place `fps` times a second; on her hands above
// the cards (the front frame) too, where she is. Nothing is stored: scene.grain === false turns it off.
export const FILM_GRAIN=Object.freeze({amount:.03,fps:24,tile:128});
/** This moment's offset into the grain's tile (0..1 both ways): a new one `fps` times a second. */
export function grainOffset(now=Date.now()){const tick=Math.floor(now*FILM_GRAIN.fps/1000);return [(tick*.6180339887)%1,(tick*.4142135624)%1];}
// Dealerns händer över korten: a 2D canvas laid over the game's own cards takes what is drawn after them (her hands
// pass, the whole dealer without a split, foreground and overlay); null clears it.
// A picture the GPU cannot take yet: a video without its current frame, or an <img> whose bytes have not all arrived. Such an
// <img> already has its size (naturalWidth from the header), but texImage2D fails on it ("bad image data") and leaves the
// texture without data, which samples as opaque black: a table chosen in Utseende drew as a black rectangle over the
// dealer and the felt (production 8 Nov 2026). The one readiness check for WebGL, the CPU fallback and pixel sampling.
export function pictureUnready(source){
  return source instanceof HTMLVideoElement?source.readyState<2:source?.complete===false||source?.naturalWidth===0;
}
function paintFront(front,source,width,height){
  if(!front)return;
  if(front.width!==width||front.height!==height){front.width=width;front.height=height;}
  const ctx=front.getContext?.('2d');if(!ctx)return;
  ctx.setTransform?.(1,0,0,1,0,0);ctx.clearRect(0,0,width,height);if(source)ctx.drawImage(source,0,0);
}
// Layout is read twice a second at most, not on every frame.
function heldScale(owner,dims){
  const now=Date.now();if(now-owner.scaleAt<500&&owner.scaleWidth===dims[0])return owner.scale;
  owner.scaleAt=now;owner.scaleWidth=dims[0];return owner.scale=renderScale(owner.canvas,dims);
}
// Kevin's room grade (dealer-layer.js roomGrade, 131-143): the keyed dealer takes the room's black point (the darkest 2%
// of the room) on her blacks. Read from the background the scene shows, above the table (the upper ROOM_ROWS of the
// picture). RGBA bytes in. Her light and colour follow the scene's tone instead (toneGain): the room's mean colour no
// longer nudges her white balance on its own (Jakob 7 Nov 2026: one pull, with a ceiling).
export const ROOM_ROWS=.62;
export function roomGradeFromPixels(data){
  const all=[];for(let i=0;i+3<data.length;i+=4)if(data[i+3]>200)all.push([data[i]/255,data[i+1]/255,data[i+2]/255]);
  if(all.length<16)return null;
  const lum=c=>.2126*c[0]+.7152*c[1]+.0722*c[2],avg=list=>[0,1,2].map(k=>list.reduce((t,c)=>t+c[k],0)/list.length);
  const dark=[...all].sort((p,q)=>lum(p)-lum(q)).slice(0,Math.max(1,Math.round(all.length*.02)));
  // A black point above a fifth would wash a dark suit grey.
  return {lift:avg(dark).map(v=>Math.min(v,.2))};
}
// Scenton (Jakob 7 Nov 2026: every background and table carries its darkness or lightness, and the dealer is matched to
// the scene chosen; 8 Nov 2026, Maud on Kasinohallen: "lite dov belysning, hon känns lite för ljus"). A picture's tone is
// its light (Rec. 709 luma, 0..1) and warmth ((R-B)/(R+G+B) of the mean colour) over the opaque pixels of a region; `key`
// is the log-average light (exp of the mean log, Reinhard's key), which a few bright lamps barely move. The room's and the
// dealer's light are both keys, so a dark room and a dealer with dark clothes are measured alike (NEUTRAL 2.1: Maud's key
// is .96 of her mean, so 2.2 on her mean before).
// The scene's tone is the room as the player sees it (toneView: the part of the background picture the scene shows, her
// own silhouette left out, viewSkip): its key and its warmth. Until 8 Nov it was the mean of the picture's middle, two
// parts, and of the table's far third, one part: Kasinohallen's tube lamps and lit wall read as a bright room while the
// player saw a dark hall, and the table, the same picture in every room, pulled every room toward itself. The table's
// far third (TABLE_REGION) still gives the colour behind her arms. The dealer's own tone is read on her keyed frame, green
// left out. toneGain() turns the two into her gain: her light toward NEUTRAL times the scene's (a studio-lit dealer stands
// out from the room about that much), LIGHT_PULL of the way in log, her warmth WARMTH_PULL of the gap, never lighter
// than +15 % or darker than -25 % (TONE_LIMITS), whatever the pictures are. In a dim room her contrast also comes down,
// by up to TONE.contrast at the floor (dimContrast, softenContrast).
export const TONE_LIMITS=Object.freeze({light:.15,dark:.25,warmth:.1}),DEALER_TONE_STEP=.1;
export const TONE=Object.freeze({neutral:2.1,lightPull:.5,warmthPull:.6,contrast:.08});
export const TABLE_REGION=Object.freeze({x:[.2,.8],y:[0,1/3]}),VIEW_SAMPLE=Object.freeze([64,48]);
const luma=([r,g,b])=>.2126*r+.7152*g+.0722*b,clamp01=v=>Math.max(0,Math.min(1,v));
/** Mean light, log-average light (key), warmth and colour of the opaque RGBA pixels in a region (fractions of width and
 * height); null under 64. skip(colour, column, row) leaves a pixel out. */
export function toneOf(data,width,height,{x=[0,1],y=[0,1],skip=null}={}){
  let n=0,light=0,log=0;const sum=[0,0,0];
  for(let row=Math.floor(height*y[0]);row<Math.min(height,Math.ceil(height*y[1]));row++)for(let col=Math.floor(width*x[0]);col<Math.min(width,Math.ceil(width*x[1]));col++){
    const i=4*(row*width+col);if(!(data[i+3]>200))continue;
    const c=[data[i]/255,data[i+1]/255,data[i+2]/255];if(skip?.(c,col,row))continue;
    const l=luma(c);n++;light+=l;log+=Math.log(l+.01);for(let k=0;k<3;k++)sum[k]+=c[k];
  }
  if(n<64)return null;
  const colour=sum.map(v=>v/n),total=colour[0]+colour[1]+colour[2];
  return {light:light/n,key:Math.exp(log/n)-.01,warmth:total>1e-6?(colour[0]-colour[2])/total:0,colour};
}
/** The scene's tone from the room the scene shows (a copy of its visible part, {data,width,height}, read with `skip`;
 * without a view the whole picture read in `region`, SCENE_REGION) and the table picture ({data,width,height}): its light
 * is the room's key (the table's only where no room reads). Its warmth stays as on 7 Nov: the colour of the whole
 * picture's middle (`whole`, SCENE_REGION; the room without it) WARMTH_PARTS parts and the table's far third one part.
 * Read on the visible part alone, Takvåningen's blue windows turned her sweater grey in a warm booth. The table's colour
 * is also the colour behind her arms. */
export const SCENE_REGION=Object.freeze({x:[.2,.8],y:[.15,.85]}),WARMTH_PARTS=2;
export function sceneToneFromPixels(background,table,{skip=null,whole=null,region=null}={}){
  const room=background?toneOf(background.data,background.width,background.height,{...(region??{}),skip}):null;
  const rail=table?toneOf(table.data,table.width,table.height,TABLE_REGION):null;
  const tone=room??rail;if(!tone)return null;
  const middle=(whole?toneOf(whole.data,whole.width,whole.height,SCENE_REGION):null)??room;
  const colour=middle&&rail?middle.colour.map((v,k)=>(WARMTH_PARTS*v+rail.colour[k])/(WARMTH_PARTS+1)):(middle??tone).colour,sum=colour[0]+colour[1]+colour[2];
  return {light:tone.key,warmth:sum>1e-6?(colour[0]-colour[2])/sum:0,colour,background:room?.colour??null,table:rail?.colour??null};
}
/** Not her on her keyed frame: the stored key's green and the near-black (an empty frame). */
const notDealer=key=>{const threshold=Number.isFinite(key?.threshold)?key.threshold:.23;return ([r,g,b])=>Math.max(r,g,b)<.06||(g-Math.max(r,b))/Math.max(g,.001)>=threshold;};
/** The dealer's own tone on her frame: the stored key's green and the near-black (an empty frame) are left out. */
export function dealerToneFromPixels(data,width,height,key={}){
  return toneOf(data,width,height,{skip:notDealer(key)});
}
/** The part of the background picture the scene shows, in fractions of the picture: the scene (place.dims) on the
 * picture's rect (place.background), both in scene units; null without one or when under a fiftieth of it shows. */
export function toneView(place){
  const picture=place?.background;
  if(!Array.isArray(place?.dims)||!Array.isArray(picture)||!(picture[2]>0&&picture[3]>0))return null;
  const x=[clamp01(-picture[0]/picture[2]),clamp01((place.dims[0]-picture[0])/picture[2])],y=[clamp01(-picture[1]/picture[3]),clamp01((place.dims[1]-picture[1])/picture[3])];
  return x[1]-x[0]>.02&&y[1]-y[0]>.02?{x,y}:null;
}
/** skip() for toneOf on a copy `width` x `height` of the view: a sample where her keyed frame (matte: her quarter copy
 * {data,width,height} on her rect place.dealer) shows her, or two of its pixels away, is left out. null without her frame. */
export function viewSkip(view,place,matte,key={},width=VIEW_SAMPLE[0],height=VIEW_SAMPLE[1]){
  if(!matte?.data||!view||!Array.isArray(place?.dealer)||!Array.isArray(place?.background))return null;
  const off=notDealer(key),[dx,dy,dw,dh]=place.dealer,[px,py,pw,ph]=place.background;
  const her=(col,row)=>{if(col<0||row<0||col>=matte.width||row>=matte.height)return false;const i=4*(row*matte.width+col);return matte.data[i+3]>200&&!off([matte.data[i]/255,matte.data[i+1]/255,matte.data[i+2]/255]);};
  return (_,col,row)=>{
    const sx=px+pw*(view.x[0]+(col+.5)/width*(view.x[1]-view.x[0])),sy=py+ph*(view.y[0]+(row+.5)/height*(view.y[1]-view.y[0]));
    const u=Math.floor((sx-dx)/dw*matte.width),v=Math.floor((sy-dy)/dh*matte.height);
    return [[0,0],[2,0],[-2,0],[0,2],[0,-2]].some(([a,b])=>her(u+a,v+b));
  };
}
const clampTo=(value,limit)=>Math.max(-limit,Math.min(limit,value));
/** The dealer's RGB gain toward the scene's tone: her light ×(1-TONE_LIMITS.dark … 1+TONE_LIMITS.light), her warmth
 * ±TONE_LIMITS.warmth. Her key is her light where she has one (dealerToneFromPixels), as the scene's light is its key. */
export function toneGain(scene,dealer,{neutral=TONE.neutral,lightPull=TONE.lightPull,warmthPull=TONE.warmthPull}={}){
  const own=dealer?.key>0?dealer.key:dealer?.light;
  if(!scene||!dealer||!(scene.light>0)||!(own>0))return [1,1,1];
  const light=1+Math.max(-TONE_LIMITS.dark,Math.min(TONE_LIMITS.light,(scene.light*neutral/own)**lightPull-1));
  const warm=clampTo(warmthPull*(scene.warmth-dealer.warmth),TONE_LIMITS.warmth),base=[1+warm,1,1-warm],scale=light/luma(base);
  return base.map(v=>v*scale);
}
/** Her contrast in a dim room: 1 at a gain of 1 or more, down to 1 - TONE.contrast where her light is down by TONE_LIMITS.dark. */
export function dimContrast(gain){return 1-TONE.contrast*clamp01((1-luma(gain))/TONE_LIMITS.dark);}
/** The grade lift + c·(gain - lift) with its contrast times k around `pivot` (her mean light after the grade), in the same
 * formula, so both renderers take it as it is. */
export function softenContrast({lift,gain},pivot,k){
  if(!(k<1))return {lift,gain};
  const softLift=lift.map(v=>pivot*(1-k)+k*v);
  return {lift:softLift,gain:gain.map((v,i)=>softLift[i]+k*(v-lift[i]))};
}
// Kantbehandling (Jakob 7 Nov 2026, Maud on Kasinohallen: "det sprakar lite i övergångarna"): the keyed matte is blurred
// over `soft` source px in nine taps (EDGE_TAPS) and eroded by `erode` px (edgeAlpha), and a pixel at the edge with green
// in it takes up to `spill` of the colour behind it (edgeSpill: the background's for her body, the table's for her arms)
// instead of a skin-pink or grey rim. Inner pixels (alpha 1, no green) keep their colour. The defaults hold for every
// green-screen dealer; key.edge {erode,soft,spill} overrides them for one dealer when her compositing carries it.
export const EDGE=Object.freeze({erode:1,soft:2,spill:.6});
const EDGE_BOUNDS=Object.freeze({erode:[0,3],soft:[.5,4],spill:[0,1]});
export function edgeSettings(key){
  const own=key?.edge&&typeof key.edge==='object'?key.edge:{};
  return Object.fromEntries(Object.entries(EDGE).map(([name,fallback])=>{const value=own[name],[lo,hi]=EDGE_BOUNDS[name];return [name,Number.isFinite(value)&&value>=lo&&value<=hi?value:fallback];}));
}
/** [dx, dy, weight] in units of `soft`: the centre, four along the axes and four on the diagonals at the same distance. */
export const EDGE_TAPS=Object.freeze([[0,0,.2],[1,0,.12],[-1,0,.12],[0,1,.12],[0,-1,.12],[.7071,.7071,.08],[-.7071,-.7071,.08],[.7071,-.7071,.08],[-.7071,.7071,.08]]);
/** The eroded alpha of a blurred matte value: below erode/(2·soft) (at most .6) it goes, above it is stretched to 0..1. */
export function edgeAlpha(blurred,{erode=EDGE.erode,soft=EDGE.soft}=EDGE){const k=Math.min(.6,erode/(2*soft));return Math.max(0,Math.min(1,(blurred-k)/(1-k)));}
const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
/** The stored key's solid matte for one 0..1 pixel: the band with its dark floor, then the black/white clip (shader solid()). */
export function solidMatte(r,g,b,key){const green=smooth(key.threshold,key.threshold+key.softness,(g-Math.max(r,b))/Math.max(g,.001))*smooth(.18,.32,g);return Math.max(0,Math.min(1,(1-green-.04)/.92));}
/** A pixel at the edge (alpha under 1, or `near` the screen: screenRim) with green in its raw colour leans toward
 * `behind`; inside her (alpha 1, away from the screen) or without green it keeps its colour. */
export function edgeSpill(rgb,raw,alpha,behind,amount=EDGE.spill,near=0){
  if(!behind)return rgb;
  const t=amount*Math.max(1-smooth(.75,1,alpha),near)*smooth(0,.06,raw[1]-Math.max(raw[0],raw[2]));
  return rgb.map((v,k)=>v+(behind[k]-v)*t);
}
/** How near the screen a pixel is (the shader's `near`): the green excess read 3 source px away in eight directions, each
 * a soft 0..1 (.06 to .14), summed as directions; a straight edge beside her gives 1, a pixel inside her 0. Also the
 * screen's own excess there (the most of the eight) and the way into her (against the screen), for edgeUnmix. */
export function screenRim(excessAt){
  let x=0,y=0,screen=0;
  for(let i=0;i<8;i++){const an=i*Math.PI/4,excess=excessAt(Math.cos(an),Math.sin(an)),w=smooth(.06,.14,excess);x+=Math.cos(an)*w;y+=Math.sin(an)*w;screen=Math.max(screen,excess);}
  const length=Math.hypot(x,y);
  return {near:Math.min(1,length/2),screen,inward:length>0?[-x/length,-y/length]:[0,0]};
}

// Kantens genomsynlighet (Jakob 8 Nov 2026, Maud: "kanterna kring händerna skimrar inte så stilfullt", "fingrarna ser
// inklistrade ut"): the key keeps a pixel that is part her and part screen whole as long as green does not lead by the
// threshold, and the rim's cleaning then gives it her inner colour: her outline became a hard rim of skin, a pixel wide,
// cut out of the felt. The film's own blend tells how much of the pixel is her: its green excess between the screen's
// (`screen`, the most read 3 px out) and hers (`inner`, 6 px in), weighed in by how near the screen it is and only where
// the inner pixel is her (no green). The edge then keeps the soft pixel the film has, in her colour.
/** The most of a pixel's alpha its own colour allows at her edge: 1 inside her, or where screen and inner do not differ. */
export function edgeUnmix(own,screen,inner,near){
  const span=screen-inner;if(!(span>.1))return 1;
  const her=near*(1-smooth(.02,.08,inner));return 1+(Math.max(0,Math.min(1,(screen-own)/span))-1)*her;
}
// Handskugga (Jakob 8 Nov 2026, same words): the film's shadow under her hands is green-led and goes with the screen, so
// her fingers stood on the felt without touching it. The hands pass casts its own shadow on the table instead: its
// matte `drop` source px lower (of the 1920-high plane), blurred over `blur` px, at most `opacity`, below the rail only,
// after the table and its details and before the cards and her hands (pass 3 in the shader; the hands canvas's canvas
// shadow in the CPU copy). A key, the split and a shown table are needed; nothing is stored.
export const HAND_SHADOW=Object.freeze({opacity:.6,blur:8,drop:3});
/** The kantbehandling on RGBA bytes `width` wide (the CPU copy): each pixel's solidMatte blurred with EDGE_TAPS at `soft`
 * source px (dx, dy: one source px in pixels of this copy, read bilinearly, the borders held) and eroded (edgeAlpha), and
 * how near the screen it is (screenRim at 3 source px). */
export function edgeMatte(data,width,key,edge,dx,dy){
  const n=data.length>>2,height=Math.max(1,Math.ceil(n/width)),solid=new Float32Array(n),excess=new Float32Array(n),alpha=new Float32Array(n),near=new Float32Array(n);
  for(let p=0;p<n;p++){const r=data[4*p]/255,g=data[4*p+1]/255,b=data[4*p+2]/255;solid[p]=solidMatte(r,g,b,key);excess[p]=g-Math.max(r,b);}
  const index=(x,y)=>Math.min(n-1,Math.max(0,Math.min(height-1,y))*width+Math.max(0,Math.min(width-1,x)));
  const sample=(field,x,y)=>{const x0=Math.floor(x),y0=Math.floor(y),fx=x-x0,fy=y-y0,at=(i,j)=>field[index(i,j)];
    return (at(x0,y0)*(1-fx)+at(x0+1,y0)*fx)*(1-fy)+(at(x0,y0+1)*(1-fx)+at(x0+1,y0+1)*fx)*fy;};
  for(let p=0;p<n;p++){const x=p%width,y=(p-x)/width;let blurred=0;
    for(const [tx,ty,w] of EDGE_TAPS)blurred+=w*sample(solid,x+tx*edge.soft*dx,y+ty*edge.soft*dy);
    alpha[p]=edgeAlpha(blurred,edge);const rim=screenRim((ux,uy)=>sample(excess,x+3*ux*dx,y+3*uy*dy));near[p]=rim.near;
    if(alpha[p]>.01&&rim.near>0)alpha[p]=Math.min(alpha[p],edgeUnmix(excess[p],rim.screen,sample(excess,x+6*rim.inward[0]*dx,y+6*rim.inward[1]*dy),rim.near));}
  return {alpha,near};
}
// The felt's own colour in a table image (bord A's PNG): the median hue and saturation of the saturated, lit pixels in
// the middle of the table, where the felt is. The shader recolours pixels near that hue only, so rail, wood, print
// and chips keep theirs. RGBA bytes of the whole image, its width and height.
export function feltReference(data,width,height){
  const hues=[],sats=[];
  for(let y=Math.floor(height*.35);y<Math.floor(height*.9);y++)for(let x=Math.floor(width*.2);x<Math.floor(width*.8);x++){
    const i=4*(y*width+x);if(data[i+3]<200)continue;
    const r=data[i]/255,g=data[i+1]/255,b=data[i+2]/255,hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo;
    if(hi<.08||hi>.9||d/hi<.18)continue;
    const h=hi===r?((g-b)/d+6)%6:hi===g?(b-r)/d+2:(r-g)/d+4;hues.push(h/6);sats.push(d/hi);
  }
  if(hues.length<32)return null;
  // The median on the hue circle, read around the mean direction, so a red felt across 0/1 is not split in two.
  const angle=Math.atan2(hues.reduce((t,h)=>t+Math.sin(2*Math.PI*h),0),hues.reduce((t,h)=>t+Math.cos(2*Math.PI*h),0))/(2*Math.PI);
  const around=hues.map(h=>((h-angle+1.5)%1+1)%1-.5).sort((a,b)=>a-b),mid=a=>a[a.length>>1];
  return [((mid(around)+angle)%1+1)%1,mid(sats.sort((a,b)=>a-b))];
}
/** '#rrggbb' as 0..1 RGB, or null. */
export function toneColour(value){
  const match=/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value??'');
  return match?match.slice(1).map(hex=>parseInt(hex,16)/255):null;
}
export class Compositor {
  // alpha: the game's compositor paints a transparent hands-only frame to copy above the cards (render's front); the
  // frame it shows stays opaque (an opaque clear under every draw).
  constructor(canvas, onError = console.error, {alpha = false} = {}) {
    this.canvas = canvas; this.onError = onError; this.images = new Map(); this.textures = new Map();
    this.cardCanvas = document.createElement('canvas'); this.cardCanvas.width=1080; this.cardCanvas.height=1920;
    this.cardRevision=0; this.lastCards=''; this.ready=true; this.skin=null; this.skinAt=-Infinity; this.alpha=Boolean(alpha);
    this.gl=canvas.getContext('webgl',{alpha:Boolean(alpha), antialias:false, premultipliedAlpha:true});
    if (!this.gl) { this.cpu=new CanvasFallback(canvas,this.cardCanvas); this.onError('WebGL är avstängt här. Reservvisning med CPU används – lägre förhandsupplösning, oförändrade exportfiler.'); return; }
    canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();this.ready=false;this.onError('Grafikkontexten tappades. Väntar på återställning.');});
    canvas.addEventListener('webglcontextrestored',()=>{this.textures.clear();this.init();this.ready=true;this.onError('Grafiken har återställts.');});
    this.init();
  }
  init(){
    const gl=this.gl;
    const vertex=`attribute vec2 a; uniform vec4 rect; uniform vec2 res; varying vec2 uv; varying vec2 pos;
      void main(){uv=a;pos=rect.xy+a*rect.zw;vec2 p=pos/res;gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0.,1.);}`;
    // Offsets of 1.5/3/6 source px next to uv 1.0 need more than fp16; phones without highp keep mediump like Kevin's layer.
    const fragment=`#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
      varying vec2 uv;varying vec2 pos;uniform sampler2D image;uniform sampler2D mask;uniform sampler2D hand;uniform sampler2D under;
      uniform float keyOn,threshold,softness,despill,debugMode,pass,splitY,hasHand,hasMask,opacity;
      uniform vec2 skin;      // the dealer's skin hue and saturation (0..1): where surviving green cast goes (dealer-layer.js:12)
      uniform vec2 sourcePx;  // one pixel of the 1920-high dealer plane in uv: Kevin's 1.5/3/6 px distances in this texture
      uniform vec4 propCard;  // x,y,width,height in uv of the filmed prop card to key out; only while propCardOn
      uniform float propCardOn;
      uniform vec2 propQuad[4];uniform float propQuadOn;  // the filmed card's four corners in pixels of the frame, clockwise (propQuad)
      uniform vec2 propSize;  // the frame's width and height in pixels: the quad's edge is measured there
      uniform vec2 contour[16];uniform float contourCount;  // the table's rail on this texture (contourOnDealer); 0: the straight splitY
      uniform float gradeOn;uniform vec3 lift,gain;  // the room's grade on the keyed dealer (roomGradeFromPixels)
      uniform float toneOn;uniform vec3 tone;uniform vec2 feltRef;  // the felt's new colour and its own hue and saturation (feltReference)
      uniform vec3 edge;uniform vec3 behind;  // kantbehandling: erode px, soft px, spill (edgeSettings); the colour behind this pass's edge
      uniform vec4 underRect;uniform float underOn,underFelt;  // the picture behind this pass (the room behind her body, the table behind her arms) and its rect in scene units; underFelt: its felt takes the chosen colour
      uniform vec3 shadow;  // the hands' shadow (pass 3, HAND_SHADOW): opacity, blur and drop in source px
      uniform vec2 soften,underSoften;  // djupskärpa: a film background's blur radius in uv (depthRadius), drawn and behind her edges; 0 otherwise
      uniform sampler2D noise;uniform vec3 grain;  // filmkorn (pass 4, FILM_GRAIN): amount, and this frame's offset into the noise tile
      // contourRow() in GLSL: the last segment that starts left of u decides; the ends hold.
      float railRow(float u){float y=contour[0].y;
        for(int i=1;i<16;i++){if(float(i)>=contourCount)break;vec2 a=contour[i-1],b=contour[i];
          if(u>=a.x)y=u>=b.x?b.y:mix(a.y,b.y,(u-a.x)/max(b.x-a.x,1e-6));}
        return y;}
      // Signed distance of p inside edge a->b of a clockwise quad (screen, y down), positive inside (dealer-layer.js edge()).
      float quadEdge(vec2 p,vec2 a,vec2 b){vec2 e=b-a;return (e.x*(p.y-a.y)-e.y*(p.x-a.x))/max(length(e),1e-3);}
      // Green excess of a source texel (dealer-layer.js:18).
      float gx(vec2 t){vec3 k=texture2D(image,t).rgb;return k.g-max(k.r,k.b);}
      // The stored key: dominance band threshold..threshold+softness with a dark floor. Generated film tints dark
      // suits and metal green (Orbit's waist, RGB 12/27/10); the screen itself stays far above the floor (G 131+).
      float keyed(vec2 t){vec3 k=texture2D(image,t).rgb;float dominance=(k.g-max(k.r,k.b))/max(k.g,.001);
        return smoothstep(threshold,threshold+softness,dominance)*smoothstep(.18,.32,k.g);}
      // Keylight-style matte (dealer-layer.js:21): the stored band, then clip black/white so faint green
      // noise in the suit or hair never turns see-through.
      float solid(vec2 t){return clamp((1.-keyed(t)-.04)/.92,0.,1.);}
      vec3 hsv(vec3 c){vec4 K=vec4(0.,-1./3.,2./3.,-1.);vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g));
        vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r));float d=q.x-min(q.w,q.y);
        return vec3(abs(q.z+(q.w-q.y)/(6.*d+1e-4)),d/(q.x+1e-4),q.x);}
      vec3 rgb(vec3 h){return h.z*mix(vec3(1.),clamp(abs(fract(h.xxx+vec3(1.,2./3.,1./3.))*6.-3.)-1.,0.,1.),h.y);}
      // Spill to skin (dealer-layer.js:26-30): green cast that survives the key (motion-blurred fingers, see-through
      // edges) takes the skin hue at its own brightness instead of turning grey. Only hues where green leads
      // (past yellow, up to cyan); saturation capped at the skin's, so no orange fringe.
      vec3 unspill(vec3 c){vec3 h=hsv(c);float band=smoothstep(.17,.22,h.x)*(1.-smoothstep(.45,.50,h.x));
        return mix(c,rgb(vec3(skin.x,min(h.y,skin.y),h.z)),band);}
      // Kevin's felt (table-style.js:20-40): the felt keeps its own light, grain and shade and takes only the colour's hue,
      // a 'color' blend then 'soft-light' at .55. Only pixels near the felt's own hue, saturated and lit, are felt.
      float lum(vec3 c){return dot(c,vec3(.3,.59,.11));}
      vec3 setLum(vec3 c,float l){c+=l-lum(c);float L=lum(c),n=min(c.r,min(c.g,c.b)),x=max(c.r,max(c.g,c.b));
        if(n<0.)c=L+(c-L)*L/max(L-n,.0001);if(x>1.)c=L+(c-L)*(1.-L)/max(x-L,.0001);return c;}
      vec3 softLight(vec3 b,vec3 s){vec3 d=mix(sqrt(max(b,0.)),((16.*b-12.)*b+4.)*b,step(b,vec3(.25)));
        return mix(b+(2.*s-1.)*(d-b),b-(1.-2.*s)*b*(1.-b),step(s,vec3(.5)));}
      vec3 feltTone(vec3 c){vec3 h=hsv(c);float dh=abs(h.x-feltRef.x);dh=min(dh,1.-dh);
        float key=(1.-smoothstep(.05,.11,dh))*smoothstep(.04,.1,h.z)*smoothstep(feltRef.y*.3,feltRef.y*.55,h.y);
        vec3 t=setLum(tone,lum(c));return mix(c,mix(t,softLight(t,tone),.55),key);}
      // The colour behind this pixel for the edge's despill: the picture this pass stands before, read where the pixel is on
      // the screen, its felt in the chosen colour; the mean colour (behind) where the picture is see-through or ends.
      // Djupskärpa: a picture read over a disc of radius r (uv), its centre and three rings of eight, the middle ring turned
      // against the others, weighted like a gaussian of half the radius.
      vec4 softAt(sampler2D s,vec2 t,vec2 r){vec4 sum=.1*texture2D(s,t);
        for(int i=0;i<8;i++){float an=float(i)*.7853982;vec2 d=vec2(cos(an),sin(an)),e=vec2(cos(an+.3927),sin(an+.3927));
          sum+=.05*texture2D(s,t+d*r/3.)+.035*texture2D(s,t+e*r*2./3.)+.0275*texture2D(s,t+d*r);}
        return sum;}
      vec3 behindAt(){if(underOn<.5)return behind;vec2 t=(pos-underRect.xy)/underRect.zw;
        if(t.x<0.||t.y<0.||t.x>1.||t.y>1.)return behind;vec4 b=underSoften.x>0.?softAt(under,t,underSoften):texture2D(under,t);
        return mix(behind,underFelt>.5?feltTone(b.rgb):b.rgb,b.a);}
      // Below the rail at t (the contour, or the straight splitY): the table, where the hands' shadow lands.
      float belowRail(vec2 t){float row=contourCount>1.5?railRow(t.x):splitY;return smoothstep(row-.002,row+.002,t.y);}
      // The hands pass's share at t: the hand matte, else below the rail.
      float handsAt(vec2 t){return hasHand>.5?texture2D(hand,t).r:belowRail(t);}
      // What of her casts the hands' shadow at t: the keyed matte of the hands pass, the alpha matte included.
      float caster(vec2 t){float m=solid(t)*handsAt(t);return hasMask>.5?m*texture2D(mask,t).r:m;}
      void main(){
        // Filmkorn (pass 4, FILM_GRAIN): a triangular noise n in -1..1 from the tile, per pixel of the frame; drawn with
        // DST_ALPHA so it lands only where the frame has something (her hands on the front frame), toward white for n above
        // 0 and toward black below, by |n| times the amount.
        if(pass>3.5){vec4 q=texture2D(noise,gl_FragCoord.xy/${FILM_GRAIN.tile}.+grain.yz);float n=q.r+q.g-1.,g=abs(n)*grain.x;gl_FragColor=vec4(vec3(step(0.,n))*g,g);return;}
        // Handskugga (pass 3, HAND_SHADOW): the hands pass's matte shadow.z px higher, blurred over shadow.y px in seventeen
        // taps, dark at shadow.x, on the table below the rail only (the same rail as the CPU copy's clip).
        if(pass>2.5){float below=belowRail(uv),s=0.;
          if(below>0.){vec2 o=uv-vec2(0.,shadow.z)*sourcePx,d=shadow.y*sourcePx;s=.2*caster(o);
            for(int i=0;i<8;i++){float an=float(i)*.7853982;vec2 dir=vec2(cos(an),sin(an));
              s+=.04*caster(o+.5*dir*d)+.06*caster(o+dir*d);}}
          float dark=shadow.x*s*below*opacity;gl_FragColor=vec4(vec3(.03,.024,.016)*dark,dark);return;}
        vec4 c=soften.x>0.?softAt(image,uv,soften):texture2D(image,uv);float alpha=c.a;
        if(toneOn>.5)c.rgb=feltTone(c.rgb);
        float row=contourCount>1.5?railRow(uv.x):splitY;
        float hands=hasHand>.5?texture2D(hand,uv).r:smoothstep(row-.002,row+.002,uv.y);
        // The hands pass's contact-shadow clip on the matte; the body reads it too where the hands pass covers it.
        float keep=1.;
        if(keyOn>.5){float green=keyed(uv);
          // Kantbehandling (EDGE_TAPS, edgeAlpha): the matte blurred over edge.y px in nine taps so edges blend instead of
          // stair-stepping or flickering (Kevin's 5-tap cross at 1.5 px, dealer-layer.js:50-52, with the diagonals), then
          // eroded by edge.x px: the outermost pixel, where the screen's noise lives, goes; inside, a stays 1.
          vec2 d=edge.y*sourcePx;vec2 e=.7071*d;
          float a=.2*solid(uv)+.12*(solid(uv+vec2(d.x,0.))+solid(uv-vec2(d.x,0.))+solid(uv+vec2(0.,d.y))+solid(uv-vec2(0.,d.y)))
            +.08*(solid(uv+e)+solid(uv-e)+solid(uv+vec2(e.x,-e.y))+solid(uv-vec2(e.x,-e.y)));
          float k=min(.6,edge.x/(2.*max(edge.y,.001)));a=clamp((a-k)/(1.-k),0.,1.);
          // The stored despill keeps its old meaning on keyed pixels; the clean-up below runs on every green-screen clip.
          c.g=mix(c.g,min(c.g,max(c.r,c.b)),despill*green);
          // Skin (his fingers) is read before the colour clean-up and stays in front of the prop card (dealer-layer.js:54).
          float skinPx=step(.2,c.r)*step(c.g,c.r)*step(.06,c.r-c.b)*step(.42*c.r,c.g);
          // Spill: inside him green may lead by .02; where he is see-through it is clamped to the mean of red and blue (dealer-layer.js:58-62).
          float edgeW=1.-smoothstep(.75,1.,a);
          c.rgb=unspill(c.rgb);
          c.g=min(c.g,mix(max(c.r,c.b)+.02,(c.r+c.b)*.5,edgeW));
          // Edge decontamination (dealer-layer.js:63-80): plates carry a 1-3 px dark rim between hair and green with no
          // green in it, so no key removes it. Any pixel within 3 px of the screen takes the colour from 6 px further
          // inside instead. The screen is read with a soft ramp, not a step, so the film's noise does not switch the rim on and
          // off from frame to frame; the erosion above took over Keylight's screen shrink (the old choke of .3 by the screen).
          vec2 rim=vec2(0.);float screen=0.;
          for(int i=0;i<8;i++){float an=float(i)*.7853982;vec2 dir=vec2(cos(an),sin(an));float ge=gx(uv+dir*3.*sourcePx);rim+=dir*smoothstep(.06,.14,ge);screen=max(screen,ge);}
          float near=clamp(length(rim)/2.,0.,1.);
          if(a>.01&&near>0.){vec2 inward=-normalize(rim);vec2 iuv=uv+inward*6.*sourcePx;vec3 inner=unspill(texture2D(image,iuv).rgb);
            float fg=gx(iuv),her=near*(1.-smoothstep(.02,.08,fg));c.rgb=mix(c.rgb,inner,her);
            // edgeUnmix(): the film's own blend of her and the screen is this pixel's see-through, between the screen's green
            // excess and hers, so a soft mixed pixel of her outline is not made whole in her inner colour.
            float span=screen-fg;if(span>.1)a=min(a,mix(1.,clamp((screen-gx(uv))/span,0.,1.),her));}
          // Kantbehandling's despill (edgeSpill): a pixel at the edge (see-through, or within 3 px of the screen) with green in
          // the film takes up to edge.z of the colour behind it (the room behind her body, the table behind her arms) instead
          // of the pink rim unspill gives a light sleeve over green; inside her, or without green, the colour stays.
          vec3 film=texture2D(image,uv).rgb;
          // edgeW again after edgeUnmix, as the CPU copy reads its alpha.
          edgeW=1.-smoothstep(.75,1.,a);c.rgb=mix(c.rgb,behindAt(),edge.z*max(edgeW,near)*smoothstep(0.,.06,film.g-max(film.r,film.b)));
          // A contact shadow on the filmed table is dark and led by green, so the dark floor above keeps it as a restless rim
          // round hands and cuffs (Jakob 6 Nov 2026, Vera). Orbit's waist needs that floor, so only a pixel beside the screen is shadow.
          // Hands pass only: a dark garment's green fringe has the same colour, and this bit Arga Clownen's black vest above the table.
          // The body pass reads it only inside the contact row's band, to leave exactly the coverage the hands pass leaves.
          if(pass>1.5||(pass>.5&&hands>0.)){vec3 raw=texture2D(image,uv).rgb;float shade=smoothstep(.3,.5,gx(uv)/max(raw.g,.001))*(1.-smoothstep(.25,.42,raw.g)),wide=step(.001,near);
            for(int i=0;i<4;i++){float an=.7853982+float(i)*1.570796;wide=max(wide,step(.1,gx(uv+vec2(cos(an),sin(an))*6.*sourcePx)));}
            keep=1.-.9*shade*wide;}
          // His filmed prop card goes where the game draws its own card; his fingers in front of it stay (dealer-layer.js:96-98).
          float inCard=0.;
          if(propCardOn>.5){vec2 q=(uv-propCard.xy)/propCard.zw;inCard=step(0.,q.x)*step(q.x,1.)*step(0.,q.y)*step(q.y,1.);}
          // Along the track the card's own corners, with a soft edge (propQuadCoverage), for the whole movement.
          if(propQuadOn>.5){vec2 p=uv*propSize;float k=propSize.y/1080.;
            float d=min(min(quadEdge(p,propQuad[0],propQuad[1]),quadEdge(p,propQuad[1],propQuad[2])),min(quadEdge(p,propQuad[2],propQuad[3]),quadEdge(p,propQuad[3],propQuad[0])));
            inCard=max(inCard,smoothstep(-${PROP_QUAD_GROW+PROP_QUAD_SOFT}.*k,-${PROP_QUAD_GROW}.*k,d));}
          a*=1.-inCard*(1.-skinPx);
          alpha*=a;}
        if(hasMask>.5) alpha*=texture2D(mask,uv).r;
        // The split works on the final alpha (opacity included), so the two passes together are what one pass would be.
        alpha*=opacity;float handsAlpha=alpha*keep*hands;
        // splitBodyAlpha() in GLSL: the body takes what the hands pass over it leaves, so the seam is never see-through.
        // Below 1/256 left the body is under a byte and dropped: mediump would only add noise there.
        if(pass>.5&&pass<1.5){float rest=1.-handsAlpha;alpha=rest<1./256.?0.:min(1.,alpha*(1.-hands)/rest);}
        if(pass>1.5)alpha=handsAlpha;
        // The room's grade (dealer-layer.js:111): his blacks lift to the room's black point, his light leans to its colour.
        if(gradeOn>.5)c.rgb=lift+c.rgb*(gain-lift);
        // The matte view shows this pass's matte (the body's own in pass 1), at the draw's opacity as before.
        if(debugMode>1.5){c.rgb=vec3(alpha/max(opacity,1e-4));alpha=opacity;}
        gl_FragColor=vec4(c.rgb*alpha,alpha);
      }`;
    const compile=(type,src)=>{const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;};
    const vs=compile(gl.VERTEX_SHADER,vertex),fs=compile(gl.FRAGMENT_SHADER,fragment),p=gl.createProgram();
    gl.attachShader(p,vs);gl.attachShader(p,fs);gl.linkProgram(p);gl.deleteShader(vs);gl.deleteShader(fs);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));this.program=p;gl.useProgram(p);
    this.u={};for(const n of ['rect','res','image','mask','hand','keyOn','threshold','softness','despill','debugMode','pass','splitY','hasHand','hasMask','opacity','skin','sourcePx','propCard','propCardOn','propQuad','propQuadOn','propSize','contour','contourCount','gradeOn','lift','gain','toneOn','tone','feltRef','edge','behind','under','underRect','underOn','underFelt','shadow','soften','underSoften','noise','grain'])this.u[n]=gl.getUniformLocation(p,n);
    const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([0,0,1,0,0,1,0,1,1,0,1,1]),gl.STATIC_DRAW);
    const attr=gl.getAttribLocation(p,'a');gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0);
    gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
    this.white=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,this.white);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    // Filmkorn's tile (FILM_GRAIN): random bytes, read pixel by pixel and repeated (a power of two, so WebGL 1 repeats it).
    const tile=FILM_GRAIN.tile,bytes=new Uint8Array(4*tile*tile);for(let i=0;i<bytes.length;i++)bytes[i]=Math.floor(Math.random()*256);
    this.noise=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,this.noise);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,tile,tile,0,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
    for(const [name,value] of [[gl.TEXTURE_MIN_FILTER,gl.NEAREST],[gl.TEXTURE_MAG_FILTER,gl.NEAREST],[gl.TEXTURE_WRAP_S,gl.REPEAT],[gl.TEXTURE_WRAP_T,gl.REPEAT]])gl.texParameteri(gl.TEXTURE_2D,name,value);
  }
  // Filmkorn over everything drawn so far on this frame (pass 4), at this moment's place in the tile.
  grainPass(offset=grainOffset()){
    const gl=this.gl,u=this.u;gl.useProgram(this.program);gl.activeTexture(gl.TEXTURE0+4);gl.bindTexture(gl.TEXTURE_2D,this.noise);
    gl.uniform1i(u.noise,4);gl.uniform4f(u.rect,0,0,...this.logical);gl.uniform2f(u.res,...this.logical);gl.uniform1f(u.pass,4);gl.uniform3f(u.grain,FILM_GRAIN.amount,...offset);
    gl.blendFuncSeparate?.(gl.DST_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ZERO,gl.ONE);gl.drawArrays(gl.TRIANGLES,0,6);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  }
  // How strongly the background picture is softened (depthStrength of backgroundSharpness), read once per picture (a
  // film's first frame); a picture that cannot be read (not decoded, or without CORS) is tried again once a second at most.
  depthOf(source){
    const key=source?.currentSrc||source?.src||'',now=Date.now();this.depth??=new Map();
    const held=this.depth.get(key);if(held&&(held.strength!==null||now-held.at<1000))return held.strength??0;
    const w=source.videoWidth||source.naturalWidth||source.width||0,h=source.videoHeight||source.naturalHeight||source.height||0;
    const {x,y}=SCENE_DEPTH.region,aspect=w&&h?(y[1]-y[0])*h/((x[1]-x[0])*w):1,read=width=>{const height=Math.max(3,Math.round(width*aspect)),data=w&&h?this.samplePixels(source,width,height,1,SCENE_DEPTH.region):null;return data?{data,width,height}:null;};
    const fine=read(512),coarse=fine?read(128):null,sharpness=coarse?backgroundSharpness(fine,coarse):null;
    this.depth.set(key,{strength:sharpness===null?null:depthStrength(sharpness),sharpness,at:now});return this.depth.get(key).strength??0;
  }
  // A still background softened once (per picture and radius) on a canvas through the canvas's blur filter, over the picture
  // itself so its borders stay whole; null for a film, without the filter, or with nothing to soften.
  softPicture(source,radius){
    if(!(radius>.25)||source instanceof HTMLVideoElement)return null;
    const key=`${source.currentSrc||source.src||''}@${radius.toFixed(1)}`;if(this.soft?.key===key)return this.soft.canvas;
    const w=source.naturalWidth||source.width||0,h=source.naturalHeight||source.height||0;if(!w||!h)return null;
    const canvas=this.soft?.canvas??document.createElement('canvas'),ctx=canvas.getContext?.('2d');if(!ctx||!('filter' in ctx))return null;
    canvas.width=w;canvas.height=h;
    try{ctx.clearRect(0,0,w,h);ctx.filter='none';ctx.drawImage(source,0,0,w,h);ctx.filter=`blur(${(radius/2).toFixed(2)}px)`;ctx.drawImage(source,0,0,w,h);ctx.filter='none';}catch{return null;}
    canvas.naturalWidth=w;canvas.naturalHeight=h;canvas.src=`soft-picture-${this.softRevision=(this.softRevision??0)+1}`;
    this.soft={key,canvas};return canvas;
  }
  // The background as it is drawn: {el, soften} with the softened still picture (soften 0), or a film and its radius in
  // its own px for the shader (soften); null without a shown background.
  backgroundPicture(scene,background,place){
    if(!scene.show.background||!background?.el||!place?.background)return null;
    const el=background.el,strength=scene.depth!==false?this.depthOf(el):0,w=el.videoWidth||el.naturalWidth||el.width||1;
    const radius=strength>0?depthRadius(strength,place.dims)*w/place.background[2]:0,soft=radius>0?this.softPicture(el,radius):null;
    return {el:soft??el,soften:soft?0:radius};
  }
  // Binds the source's texture; true when it holds a picture. Only a finished upload counts: a picture that is not ready
  // (pictureUnready) is tried again on the next frame, and until one upload has succeeded draw() leaves the layer out
  // instead of drawing an empty, black texture. A picture that cannot be read (cross-origin without CORS) is not tried
  // again for the same address.
  texture(source,unit=0){
    const gl=this.gl;gl.activeTexture(gl.TEXTURE0+unit);
    if(!source){gl.bindTexture(gl.TEXTURE_2D,this.white);return true;}
    let record=this.textures.get(source);
    if(!record){record={tex:gl.createTexture(),version:null,uploaded:false};this.textures.set(source,record);gl.bindTexture(gl.TEXTURE_2D,record.tex);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);}
    gl.bindTexture(gl.TEXTURE_2D,record.tex);
    const version=source instanceof HTMLVideoElement?source.currentSrc+'@'+source.currentTime:source===this.cardCanvas?this.cardRevision:source.src||'static';
    if(record.version!==version){
      const address=source.currentSrc||source.src||'';
      if(record.unreadable===address||pictureUnready(source))return record.uploaded;
      try{gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);}catch{record.unreadable=address;return record.uploaded;}
      record.version=version;record.uploaded=true;
    }
    return record.uploaded;
  }
  // Kevin picked the skin from the rest image; this flow has only the keyed frame itself, so the
  // eyedropper reads a quarter-size copy of it at most once a second and keeps the last good pick.
  // The same copy gives her own tone (dealerToneFromPixels): the first reading holds at once, later ones move it a tenth
  // of the way (DEALER_TONE_STEP), so a clip with her arms elsewhere never makes her visibly lighter or darker.
  skinTone(source,width,height,key=null){
    const now=Date.now();if(this.skin&&now-this.skinAt<1000)return this.skin;
    this.skinAt=now;
    try{
      const w=Math.max(1,Math.round(width/4)),h=Math.max(1,Math.round(height/4));
      this.skinCanvas??=document.createElement('canvas');
      if(this.skinCanvas.width!==w||this.skinCanvas.height!==h){this.skinCanvas.width=w;this.skinCanvas.height=h;}
      const context=this.skinCanvas.getContext('2d',{willReadFrequently:true});
      context.clearRect(0,0,w,h);context.drawImage(source,0,0,w,h);
      const data=context.getImageData(0,0,w,h).data;
      this.skin=pickSkin(data,this.skin??DEFAULT_SKIN);
      const own=dealerToneFromPixels(data,w,h,key??{}),held=this.dealerTone,step=(a,b)=>held?a+(b-a)*DEALER_TONE_STEP:b;
      if(own)this.dealerTone={light:step(held?.light,own.light),key:step(held?.key??held?.light,own.key),warmth:step(held?.warmth,own.warmth)};
      // Her silhouette in the same copy: the room is read around her (viewSkip). A frame without her, or another source,
      // leaves no silhouette behind; its version (bumped only when her outline moves visibly) is part of the scene tone's key.
      this.setDealerMatte(own?{data,width:w,height:h}:null,own?silhouetteSignature(data,w,h,key??{}):'');
    }catch{this.skin??=[...DEFAULT_SKIN];this.setDealerMatte(null,'');}
    return this.skin;
  }
  setDealerMatte(matte,signature=matte?'?':''){
    this.dealerMatte=matte;if(signature===this.dealerSignature)return;
    this.dealerSignature=signature;this.dealerMatteVersion=(this.dealerMatteVersion??0)+1;
  }
  // A small copy of a layer's picture (the upper `rows` of it) for the room grade and the felt reference. null when it
  // cannot be read (not decoded yet, or a cross-origin picture without CORS): the dealer and the felt then stay as they are.
  // region: {x, y} fractions of the picture to read instead (the tone's band).
  samplePixels(source,width,height,rows=1,region=null){
    const w=source.videoWidth||source.naturalWidth||source.width||0,h=source.videoHeight||source.naturalHeight||source.height||0;
    if(!w||!h||pictureUnready(source))return null;
    const [x0,x1]=region?.x??[0,1],[y0,y1]=region?.y??[0,rows];
    try{this.sampleCanvas??=document.createElement('canvas');this.sampleCanvas.width=width;this.sampleCanvas.height=height;
      const context=this.sampleCanvas.getContext('2d',{willReadFrequently:true});context.imageSmoothingQuality='high';context.clearRect(0,0,width,height);
      context.drawImage(source,x0*w,y0*h,(x1-x0)*w,(y1-y0)*h,0,0,width,height);return context.getImageData(0,0,width,height).data;}catch{return null;}
  }
  // The room's grade from the background the scene shows: an image once, a film at most every two seconds.
  roomGrade(source){
    const now=Date.now(),key=source.currentSrc||source.src||'',film=source instanceof HTMLVideoElement,held=this.grade;
    if(held?.key===key&&(!film||now-held.at<2000)&&(held.value||now-held.at<1000))return held.value;
    const data=this.samplePixels(source,64,Math.round(36*ROOM_ROWS),ROOM_ROWS);
    const value=data?roomGradeFromPixels(data):held?.key===key?held.value:null;
    this.grade={key,at:now,value};return value;
  }
  // The scene's tone (sceneToneFromPixels) from the room the scene shows and the table: once per pair of pictures and view
  // (toneView, to a fiftieth of the picture; without one the picture's middle, SCENE_REGION) and silhouette (its
  // version: her copy is read once a second), a film background at most every two seconds, like the room grade. skip
  // leaves her silhouette out (viewSkip on VIEW_SAMPLE).
  sceneTone(background,table,view=null,skip=null){
    const where=view?[...view.x,...view.y].map(v=>Math.round(v*50)/50).join(',')+`@${skip?this.dealerMatteVersion??0:'-'}`:'middle';
    const now=Date.now(),key=`${background?.currentSrc||background?.src||''}|${table?.currentSrc||table?.src||''}|${where}`,film=background instanceof HTMLVideoElement,held=this.tone;
    if(held?.key===key&&(!film||now-held.at<2000)&&(held.value||now-held.at<1000))return held.value;
    const read=(source,width,height,region=null)=>{const data=source?this.samplePixels(source,width,height,1,region):null;return data?{data,width,height}:null;};
    const whole=read(background,64,48),rail=read(table,64,32);
    // A reading that fails keeps the last good tone, whatever changed: she does not drop out of the room's grade.
    const value=(view?sceneToneFromPixels(read(background,...VIEW_SAMPLE,view),rail,{skip,whole}):sceneToneFromPixels(whole,rail,{region:SCENE_REGION}))??held?.value??null;
    this.tone={key,at:now,value};return value;
  }
  // The dealer's look in this scene: the room's black point and the scene's tone as her grade, the colours behind her body
  // and her arms for the edge's despill, and the edge settings. Without colour matching (roomMatch false), a shown
  // background or a keyed dealer: no grade and no colour behind, the edge alone.
  // place (scenePlace): where her plane, the background and the table stand; with it the tone is read on the part of the
  // room the scene shows and the edge takes the colour behind it from the picture itself (under), the mean colour where
  // none is read.
  // picture (backgroundPicture): the background as it is drawn, softened, for the colour behind her body.
  look(scene,actor,background,table,place=null,picture=null){
    const edge=edgeSettings(scene.key);
    if(scene.roomMatch===false||!scene.show.background||!background?.el||!scene.key.enabled)return {grade:null,behind:null,edge};
    const width=actor?.videoWidth||actor?.naturalWidth||actor?.width||0,height=actor?.videoHeight||actor?.naturalHeight||actor?.height||0;
    if(actor&&width&&height&&!pictureUnready(actor))this.skinTone(actor,width,height,scene.key);
    // Bakgrundens djup (scene.backdrop, runtime/background-backdrop.mjs) draws the background enlarged, from a softened and
    // darker copy that carries the picture itself (background.original; without the canvas filter there is no copy and the
    // picture itself is drawn). Her grade is read as without it: from that picture, on the part of it the scene shows
    // without the enlargement, so the darker room does not darken her too. The colour behind her edge (under) stays the
    // drawn picture's.
    const toneSource=background.original?.el??background.el,tonePlace=scene.backdrop&&place?.background?{...place,background:backgroundRect({...scene,backdrop:null},background,place.dims)}:place;
    const tableEl=scene.show.table?table?.el??null:null,view=toneView(tonePlace);
    const room=this.roomGrade(toneSource),tone=this.sceneTone(toneSource,tableEl,view,view?viewSkip(view,tonePlace,this.dealerMatte,scene.key):null);
    if(!room&&!tone)return {grade:null,behind:null,edge};
    const gain=toneGain(tone,this.dealerTone),grade=softenContrast({lift:room?.lift??[0,0,0],gain},(this.dealerTone?.light??0)*luma(gain),dimContrast(gain));
    // data-room-grade (presentation-composition.mjs) publishes the grade she gets (shown), contrast included; gain stays
    // for a page that still reads it (an older presentation-composition.mjs beside this file during a deploy).
    if(room){room.shown=grade;room.gain=gain;}
    const under=place?{plane:place.dealer,body:place.background?{el:picture?.el??background.el,rect:place.background,soften:picture?.soften??0}:null,
      hands:tableEl&&place.table?{el:tableEl,rect:place.table,tone:scene.feltTone?this.feltTone(tableEl,scene.feltTone):null}:null}:null;
    return {grade,behind:tone?{body:tone.background??tone.colour,hands:tone.table??tone.colour}:null,edge,under};
  }
  // The felt's reference hue of a table image, once per picture; the colour is the player's or the room's.
  feltTone(source,colour){
    const rgb=toneColour(colour);if(!rgb)return null;
    const key=source.currentSrc||source.src||'';
    if(this.felt?.key!==key||!this.felt.ref&&Date.now()-this.felt.at>1000){const data=this.samplePixels(source,96,96);this.felt={key,at:Date.now(),ref:data?feltReference(data,96,96):null};}
    return this.felt.ref?{colour:rgb,ref:this.felt.ref}:null;
  }
  // propCard: {x,y,width,height} in pixels of `source` (the decoded dealer frame handed here; 1920x1080 in the
  // presentation runtime), and/or `quad`, the filmed card's four corners in the same pixels (propQuad). Keyed out, skin
  // excepted, only while given. skin: [hue,saturation] override of the eyedropper.
  // contour: the table's rail on this texture's uv (contourOnDealer), or null for the straight splitY.
  // grade: the dealer's {lift,gain} on a keyed dealer (look); tone: the felt's {colour,ref} on the table (feltTone).
  // edge: the kantbehandling {erode,soft,spill} (edgeSettings of the key when not given); behind: the colour behind this
  // pass's edge, without which the edge keeps its own colour.
  // under: {el, rect, tone} the picture behind this pass and its rect in scene units (look), read per pixel for the edge;
  // tone there is the felt's chosen colour. shadow: HAND_SHADOW for pass 3, the hands' shadow.
  // soften: the picture's blur radius in its own px (djupskärpa, the background alone).
  draw(source,rect,{key=null,pass=0,mask=null,hand=null,splitY=.4,opacity=1,debug=0,propCard=null,skin=null,contour=null,grade=null,tone=null,edge=null,behind=null,under=null,shadow=null,soften=0}={}){
    if(!source)return;const gl=this.gl,u=this.u;gl.useProgram(this.program);
    const candidate=behind&&under?.el&&Array.isArray(under.rect)&&under.rect[2]>0&&under.rect[3]>0?under:null;
    // A layer without a picture yet is left out, and so is a layer whose matte has none: an absent matte would show the
    // dealer film's own background opaque, the same rectangle as an empty table texture. A picture behind her that is not
    // ready yet is read as the mean colour instead.
    if(!this.texture(source,0)||!this.texture(mask,1)||!this.texture(hand,2))return;
    const below=candidate&&this.texture(candidate.el,3)?candidate:null;if(!below)this.texture(null,3);
    gl.uniform1i(u.image,0);gl.uniform1i(u.mask,1);gl.uniform1i(u.hand,2);gl.uniform1i(u.under,3);
    gl.uniform4f(u.underRect,...(below?.rect??[0,0,1,1]));gl.uniform1f(u.underOn,below?1:0);gl.uniform1f(u.underFelt,below?.tone?1:0);
    gl.uniform3f(u.shadow,...(shadow?[shadow.opacity,shadow.blur,shadow.drop]:[0,0,0]));
    const underWidth=below?.el?.videoWidth||below?.el?.naturalWidth||below?.el?.width||1,underHeight=below?.el?.videoHeight||below?.el?.naturalHeight||below?.el?.height||1;
    gl.uniform2f(u.underSoften,...(below?.soften>0?[below.soften/underWidth,below.soften/underHeight]:[0,0]));
    const width=source.videoWidth||source.naturalWidth||source.width||1,height=source.videoHeight||source.naturalHeight||source.height||1;
    gl.uniform2f(u.soften,...(soften>0?[soften/width,soften/height]:[0,0]));
    gl.uniform4f(u.rect,...rect);gl.uniform2f(u.res,...this.logical);
    const keyOn=Boolean(key?.enabled);
    gl.uniform1f(u.keyOn,keyOn?1:0);gl.uniform1f(u.threshold,key?.threshold??.23);gl.uniform1f(u.softness,key?.softness??.15);
    gl.uniform1f(u.despill,key?.despill??0);gl.uniform1f(u.debugMode,debug);gl.uniform1f(u.pass,pass);gl.uniform1f(u.splitY,splitY);
    gl.uniform2f(u.skin,...(keyOn?skin??this.skinTone(source,width,height,key):DEFAULT_SKIN));
    const settings=edge??edgeSettings(key);
    gl.uniform3f(u.edge,settings.erode,settings.soft,behind?settings.spill:0);gl.uniform3f(u.behind,...(behind??[0,0,0]));
    gl.uniform2f(u.sourcePx,(height/1920)/width,1/1920);
    const card=keyOn&&propCard&&[propCard.x,propCard.y,propCard.width,propCard.height].every(Number.isFinite)&&propCard.width>0&&propCard.height>0;
    gl.uniform4f(u.propCard,...(card?[propCard.x/width,propCard.y/height,propCard.width/width,propCard.height/height]:[0,0,0,0]));gl.uniform1f(u.propCardOn,card?1:0);
    const quad=keyOn?propQuad(propCard?.quad):null;
    gl.uniform2fv(u.propQuad,new Float32Array(quad?quad.flat():8));gl.uniform1f(u.propQuadOn,quad?1:0);gl.uniform2f(u.propSize,width,height);
    const points=new Float32Array(2*MAX_CONTOUR_POINTS),count=contour?Math.min(contour.length,MAX_CONTOUR_POINTS):0;
    for(let i=0;i<count;i++){points[2*i]=contour[i][0];points[2*i+1]=contour[i][1];}
    gl.uniform2fv(u.contour,points);gl.uniform1f(u.contourCount,count);
    gl.uniform1f(u.gradeOn,grade?1:0);gl.uniform3f(u.lift,...(grade?.lift??[0,0,0]));gl.uniform3f(u.gain,...(grade?.gain??[1,1,1]));
    const felt=tone??below?.tone??null;
    gl.uniform1f(u.toneOn,tone?1:0);gl.uniform3f(u.tone,...(felt?.colour??[0,0,0]));gl.uniform2f(u.feltRef,...(felt?.ref??[0,0]));
    gl.uniform1f(u.hasMask,mask?1:0);gl.uniform1f(u.hasHand,hand?1:0);gl.uniform1f(u.opacity,opacity);gl.drawArrays(gl.TRIANGLES,0,6);
  }
  geometry(scene){return stageGeometry(scene);}
  tableGeometry(scene,asset){return tableRect(scene,asset,this.geometry(scene));}
  paintCards(cards,metadata,anchors){
    const signature=JSON.stringify([cards,metadata?.positioner,anchors]);if(signature===this.lastCards)return;
    this.lastCards=signature;this.cardRevision++;const ctx=this.cardCanvas.getContext('2d');ctx.clearRect(0,0,1080,1920);
    const positions=metadata?.positioner||{};const w=metadata?.kort_bredd||79,h=metadata?.kort_hojd||106;
    for(const target of [...Object.keys(positions)]){
      const point=positions[target];const group=cards.filter(c=>(c.target==='hole'?'dealer':c.target)===target);
      group.forEach((card,i)=>{const x=point.cx-w/2-(group.length-1-i)*w*.26,y=point.cy-h/2;
        ctx.save();ctx.shadowColor='#0009';ctx.shadowBlur=8;ctx.fillStyle=card.faceDown?'#1c2b46':'#fffaf0';ctx.strokeStyle='#d8c8a1';ctx.lineWidth=2;
        ctx.beginPath();ctx.roundRect(x,y,w,h,5);ctx.fill();ctx.shadowBlur=0;ctx.stroke();
        if(card.faceDown){ctx.strokeStyle='#b8a170';for(let k=10;k<w;k+=10){ctx.beginPath();ctx.moveTo(x+k,y+7);ctx.lineTo(x+k,y+h-7);ctx.stroke();}}
        else {const red=['H','D','♥','♦','hearts','diamonds'].includes(card.s);const suit={S:'♠',H:'♥',D:'♦',C:'♣',spades:'♠',hearts:'♥',diamonds:'♦',clubs:'♣'}[card.s]||card.s||'♠';
          ctx.fillStyle=red?'#b52237':'#182332';ctx.font='bold 25px Arial';ctx.textAlign='left';ctx.fillText(String(card.r||'?'),x+7,y+27);ctx.font='30px Arial';ctx.textAlign='center';ctx.fillText(suit,x+w/2,y+72);}
        ctx.restore();});
      if(anchors){ctx.strokeStyle='#62d7ed';ctx.lineWidth=2;ctx.setLineDash([5,4]);ctx.strokeRect(point.cx-w/2,point.cy-h/2,w,h);ctx.setLineDash([]);
        ctx.fillStyle='#62d7ed';ctx.font='bold 20px Arial';ctx.textAlign='center';ctx.fillText(target==='dealer'?'DEALER':'P'+target,point.cx,point.cy+h/2+27);}
    }
  }
  // scene.propCard (optional, per frame): the filmed prop card to key out, in pixels of the actor frame.
  // front (optional): a 2D canvas laid above the game's own cards (presentation-composition.mjs). What this canvas would
  // draw after the cards (her hands pass, or the whole dealer without a split; foreground and overlay) is painted there
  // instead, on a transparent frame, so her fingers and arms lie over every card as in Kevin's dealer layer
  // (dealer-layer.js:3-7, 150) and the cards still lie over the table, the felt and her body behind the rail.
  // inFront false (a whole baked scene, which would cover the cards) clears the front and keeps the old order here.
  render(scene,actor,assets,cards,metadata,{front=null,inFront:useFront=true}={}){
    if(!this.ready)return;
    if(this.cpu){paintFront(front,null,front?.width??0,front?.height??0);this.paintCards(cards,metadata,scene.anchors);
      const background=assets.get(scene.background),table=assets.get(scene.table);
      const place=scenePlace(scene,background,table),picture=this.backgroundPicture(scene,background,place);
      this.cpu.render(scene,actor,assets,this.cardCanvas,this.look(scene,actor,background,table,place,picture),place,picture);return;}
    const gl=this.gl,geometry=this.geometry(scene),{dims,s,x,y}=geometry;this.logical=dims;
    const scale=heldScale(this,dims);const width=Math.round(dims[0]*scale),height=Math.round(dims[1]*scale);
    if(this.canvas.width!==width||this.canvas.height!==height){this.canvas.width=width;this.canvas.height=height;}
    // Only a canvas with alpha can hand over a transparent frame; an opaque one keeps the old order and clears the front.
    if(front&&(!this.alpha||!useFront)){paintFront(front,null,width,height);front=null;}
    gl.viewport(0,0,width,height);
    const clear=(alpha=1)=>{gl.clearColor(.018*alpha,.025*alpha,.04*alpha,alpha);gl.clear(gl.COLOR_BUFFER_BIT);};
    const get=role=>assets.get(scene[role]),background=get('background'),table=get('table'),place=scenePlace(scene,background,table,geometry),{moved}=place;
    const rect=place.plane,dealerRect=place.dealer;
    const sceneRect=(a,t)=>moved([x+t.x*1080*s,y+t.y*1920*s,t.width*1080*s,t.width*1080*s*(a.height/a.width)]);
    const mask=get('matte')?.el,hand=get('handmatte')?.el,propCard=scene.propCard??null;
    // The keyed dealer matches the room he is shown in, unless the scene turns it off (scene.roomMatch false).
    // Djupskärpa on the background alone (backgroundPicture); filmkorn over each finished frame (the front one too).
    const picture=this.backgroundPicture?this.backgroundPicture(scene,background,place):null,grained=scene.grain!==false&&Boolean(this.noise),offset=grainOffset();
    const {grade,behind,edge,under}=Compositor.prototype.look.call(this,scene,actor,background,table,place,picture);
    const drawBackground=()=>{if(scene.show.background&&background?.el)this.draw(picture?.el??background.el,backgroundRect(scene,background,dims),{soften:picture?.soften??0});};
    if(scene.key.mode!=='composite'){
      if(front)paintFront(front,null,width,height);clear();drawBackground();
      this.draw(actor,dealerRect,{key:{...scene.key,enabled:scene.key.enabled&&scene.key.mode==='alpha'},mask:scene.key.mode==='alpha'?mask:null,debug:scene.key.mode==='alpha'?2:0,propCard});return;
    }
    // The split follows the shown table's rail when its row has a contour, else the straight contact row (scenePlace).
    const tableAt=place.table,contour=place.contour;
    // The room behind her body (passes 0 and 1), the table behind her arms (pass 2).
    const actorPass=p=>{if(scene.show.dealer)this.draw(actor,dealerRect,{key:scene.key,mask,hand,pass:p,splitY:scene.splitY,propCard,contour,grade,edge,behind:behind?(p===2?behind.hands:behind.body):null,under:under?(p===2?under.hands:under.body):null});};
    // Everything in front of the cards, in draw order.
    const inFront=()=>{
      if(scene.tableFront!==true)actorPass(scene.layerMode==='split'?2:0);
      for(const [role,transform] of [['foreground','foregroundTransform'],['overlay','overlayTransform']]){
        const a=get(role);if(scene.show[role]&&a?.el)this.draw(a.el,sceneRect(a,scene[transform]));}
    };
    // The front frame first, alone on a transparent clear, copied out before this canvas paints its own frame.
    if(front){clear(0);inFront();if(grained)this.grainPass(offset);paintFront(front,this.canvas,width,height);}
    clear();drawBackground();
    // Detaljer (the tray, the shoe) stand on the dealer plane (scene-details.mjs), opaque with their own alpha (no key, mask or
    // opacity). One behind the dealer (detailPasses) is drawn whole before her body and again below the rail after the table:
    // the split's hands pass on the detail's own pixels, at the rail mapped onto its rect.
    const details=scene.show.table?detailPasses(scene):{beforeDealer:[],afterTable:[]},detail=row=>assets.get(`detail:${row.kind}`);
    for(const row of details.beforeDealer){const a=detail(row);if(a?.el)this.draw(a.el,sceneRect(a,row));}
    if(scene.tableFront===true)actorPass(0);
    else if(scene.layerMode==='split')actorPass(1);
    if(tableAt)this.draw(table.el,tableAt,{tone:scene.feltTone?this.feltTone(table.el,scene.feltTone):null});
    // The rest after the table and before her front pass: on the table.
    for(const {row,below} of details.afterTable){const a=detail(row);if(!a?.el)continue;const at=sceneRect(a,row);
      if(below)this.draw(a.el,at,{pass:2,splitY:splitRowIn(scene,dealerRect,at),contour:contourOnDealer(scene.tableContour,tableAt,at)});else this.draw(a.el,at);}
    const shadow=contactShadowCanvas(this,scene,tableAt,rect);if(shadow)this.draw(shadow,rect);
    if(handShadowShown(scene,tableAt))this.draw(actor,dealerRect,{key:scene.key,mask,hand,pass:3,splitY:scene.splitY,contour,shadow:HAND_SHADOW});
    this.paintCards(cards,metadata,scene.anchors);if(scene.show.cards)this.draw(this.cardCanvas,rect);
    if(!front)inFront();
    if(grained)this.grainPass(offset);
  }
  release(source){const r=this.textures.get(source);if(r&&this.gl)this.gl.deleteTexture(r.tex);this.textures.delete(source);}
  dispose(){if(!this.gl)return;for(const r of this.textures.values())this.gl.deleteTexture(r.tex);this.textures.clear();
    for(const tex of [this.white,this.noise])if(tex)this.gl.deleteTexture(tex);this.white=this.noise=null;this.gl.deleteProgram(this.program);}
}


/* Deliberately slower compatibility path. A preview, not a performance benchmark.
 * In particular: the distributed source/export resolutions are NOT reduced.
 * It keeps the stored key with the kantbehandling and the dealer's grade (look), as the shader; Kevin's further matte
 * refinement (unspill toward skin, rim colour from inside, contact shadows, the prop card) lives in the WebGL shader only. */
class CanvasFallback {
  constructor(canvas){this.canvas=canvas;this.ctx=canvas.getContext('2d');this.cacheKey=null;this.maskCache=new WeakMap();
    this.raw=document.createElement('canvas');this.raw.width=360;this.raw.height=640;this.rawctx=this.raw.getContext('2d',{willReadFrequently:true});
    this.full=document.createElement('canvas');this.full.width=360;this.full.height=640;
    this.body=document.createElement('canvas');this.body.width=360;this.body.height=640;
    this.hands=document.createElement('canvas');this.hands.width=360;this.hands.height=640;
    this.alpha=document.createElement('canvas');this.alpha.width=360;this.alpha.height=640;
  }
  // false: a matte that is not ready (pictureUnready), so the dealer waits for it; null: no matte.
  mask(el){if(!el)return null;if(pictureUnready(el))return false;
    // Canvas masks publish decoded-frame revisions through src, like WebGL textures.
    const version=(el.currentSrc||el.src||'')+'@'+(el.currentTime??''),width=el.videoWidth||el.naturalWidth||el.width||0,height=el.videoHeight||el.naturalHeight||el.height||0;
    let record=this.maskCache.get(el);
    if(record&&record.version===version&&record.width===width&&record.height===height)return record.data;
    if(!record){const c=document.createElement('canvas');c.width=360;c.height=640;record={ctx:c.getContext('2d',{willReadFrequently:true})};}
    record.ctx.clearRect(0,0,360,640);record.ctx.drawImage(el,0,0,360,640);
    const data=record.ctx.getImageData(0,0,360,640).data;
    Object.assign(record,{version,width,height,data});this.maskCache.set(el,record);return data;}
  // contour: the table's rail on the actor's uv (contourOnDealer), or null for the straight splitY. look: the dealer's
  // grade, the colours behind her and the edge settings (Compositor.look), the same as the shader's.
  prepare(actor,scene,assets,contour=null,look=null){if(!actor||pictureUnready(actor))return false;
    // The tone (grade, the colours behind her) follows the room and drifts a little every second (look()): the key holds
    // it at two decimals, so a still frame is not prepared again (edgeMatte and the pixel pass) for a change no one sees.
    const under=look?.under,source=entry=>entry?.el?.currentSrc||entry?.el?.src||'';
    const key=(actor.currentSrc||actor.src||'')+'@'+(actor.currentTime||0)+'/'+JSON.stringify([scene.key,scene.matte,scene.handmatte,scene.splitY,scene.layerMode,contour,look?.edge??null])
      +'/'+JSON.stringify([look?.grade??null,look?.behind??null,under?[under.plane,under.body?.rect,under.hands?.rect,source(under.body),source(under.hands)]:null],(_,value)=>typeof value==='number'?Math.round(value*100)/100:value);
    const mask=this.mask(assets.get(scene.matte)?.el),hand=this.mask(assets.get(scene.handmatte)?.el);if(mask===false||hand===false)return false;
    if(this.cacheKey===key&&this.lastMask===mask&&this.lastHand===hand)return true;
    this.rawctx.clearRect(0,0,360,640);this.rawctx.drawImage(actor,0,0,360,640);const raw=this.rawctx.getImageData(0,0,360,640),src=raw.data;
    const full=new ImageData(new Uint8ClampedArray(src),360,640),body=new ImageData(new Uint8ClampedArray(src),360,640),hands=new ImageData(new Uint8ClampedArray(src),360,640),alpha=new ImageData(360,640);
    const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
    const rows=Array.from({length:360},(_,column)=>contour?contourRow(contour,(column+.5)/360):scene.splitY);
    // Kantbehandling at the shader's distances: one source px of the 1920-high dealer plane in this 360 x 640 copy.
    const keyOn=Boolean(scene.key.enabled),width=actor.videoWidth||actor.naturalWidth||actor.width||1,height=actor.videoHeight||actor.naturalHeight||actor.height||1;
    const matte=keyOn?edgeMatte(src,360,scene.key,look?.edge??edgeSettings(scene.key),360*(height/1920)/width,640/1920):null;
    const grade=look?.grade,behind=look?.behind,spill=(look?.edge??EDGE).spill;
    // The colour behind each pixel, as the shader's behindAt(): the background behind her body and the table behind her arms
    // in this copy's pixels, the mean colour where the picture is see-through or ends.
    const room=behind?this.underCopy(under?.body,under?.plane,'underBody'):null,felt=behind?this.underCopy(under?.hands,under?.plane,'underHands'):null;
    const at=(data,i,mean)=>data&&mean&&data[i+3]>0?mean.map((v,k)=>v+(data[i+k]/255-v)*data[i+3]/255):mean;
    const finish=(rgb,film,a,colour,near)=>{let c=behind?edgeSpill(rgb,film,a,colour,spill,near):rgb;if(grade)c=c.map((v,k)=>grade.lift[k]+v*(grade.gain[k]-grade.lift[k]));return c.map(v=>v*255);};
    for(let i=0;i<src.length;i+=4){const r=src[i]/255,g=src[i+1]/255,b=src[i+2]/255;let a=src[i+3]/255,green=0;
      if(keyOn){green=smooth(scene.key.threshold,scene.key.threshold+scene.key.softness,(g-Math.max(r,b))/Math.max(g,.001))*smooth(.18,.32,g);a*=matte.alpha[i/4];}
      if(mask)a*=mask[i]/255;
      const y=Math.floor(i/4/360)/640,row=rows[(i/4)%360],h=hand?hand[i]/255:smooth(row-.002,row+.002,y);
      const despilled=g+(Math.min(g,Math.max(r,b))-g)*scene.key.despill*green;
      if(keyOn&&(behind||grade)){const film=[r,g,b],rgb=[r,despilled,b],near=matte.near[i/4],front=finish(rgb,film,a,at(room,i,behind?.body),near),arms=finish(rgb,film,a,at(felt,i,behind?.hands),near);
        for(let k=0;k<3;k++){full.data[i+k]=body.data[i+k]=front[k];hands.data[i+k]=arms[k];}}
      else full.data[i+1]=body.data[i+1]=hands.data[i+1]=255*despilled;
      full.data[i+3]=a*255;body.data[i+3]=splitBodyAlpha(a,h)*255;hands.data[i+3]=a*h*255;
      alpha.data[i]=alpha.data[i+1]=alpha.data[i+2]=a*255;alpha.data[i+3]=255;
    }
    this.full.getContext('2d').putImageData(full,0,0);this.body.getContext('2d').putImageData(body,0,0);this.hands.getContext('2d').putImageData(hands,0,0);this.alpha.getContext('2d').putImageData(alpha,0,0);
    this.cacheKey=key;this.lastMask=mask;this.lastHand=hand;return true;
  }
  // The hands' shadow on a canvas of the scene's size in canvas pixels (a third of scene units): the hands canvas drawn
  // wholly left of it, its canvas shadow `drop` lower and blurred, moved back onto her hands. Only the shadow lands here.
  handShadow(actorRect,width,height){
    this.shadowLayer??=document.createElement('canvas');const canvas=this.shadowLayer;
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
    const ctx=canvas.getContext('2d'),k=actorRect[3]/1920/3,[x,y,w,h]=actorRect.map(v=>v/3),away=Math.max(0,x+w)+HAND_SHADOW.blur*k*3+1;
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,width,height);
    ctx.shadowColor=`rgba(8,6,4,${HAND_SHADOW.opacity})`;ctx.shadowBlur=HAND_SHADOW.blur*k;ctx.shadowOffsetX=away;ctx.shadowOffsetY=HAND_SHADOW.drop*k;
    ctx.drawImage(this.hands,x-away,y,w,h);ctx.shadowColor='transparent';ctx.shadowBlur=0;ctx.shadowOffsetX=0;ctx.shadowOffsetY=0;
    return canvas;
  }
  // A picture behind her (look's under: {el, rect}) drawn into this copy's 360 x 640 pixels of her plane; null without one.
  // Kept per picture (a film per frame), rect and plane, so a still room is not copied again for every frame of her.
  underCopy(entry,plane,name){
    if(!entry?.el||!Array.isArray(entry.rect)||!Array.isArray(plane)||!(plane[2]>0&&plane[3]>0))return null;
    if(pictureUnready(entry.el))return null;
    const signature=JSON.stringify([entry.el.currentSrc||entry.el.src||'',entry.el.currentTime??null,entry.rect,plane,entry.soften??0]);
    this.underHeld??={};const held=this.underHeld[name];if(held?.signature===signature&&held.el===entry.el)return held.data;
    this[name]??=document.createElement('canvas');const canvas=this[name];canvas.width=360;canvas.height=640;
    const ctx=canvas.getContext('2d',{willReadFrequently:true}),[x,y,width,height]=entry.rect,[px,py,pw,ph]=plane;
    // A film background softened as it is drawn (soften, its own px) is softened here too, in this copy's pixels.
    const own=entry.el.videoWidth||entry.el.naturalWidth||entry.el.width||1,sigma=(entry.soften??0)/2*(width*360/pw)/own;
    let data=null;
    try{ctx.clearRect(0,0,360,640);if(sigma>.05&&'filter' in ctx)ctx.filter=`blur(${sigma.toFixed(2)}px)`;ctx.drawImage(entry.el,(x-px)*360/pw,(y-py)*640/ph,width*360/pw,height*640/ph);if('filter' in ctx)ctx.filter='none';data=ctx.getImageData(0,0,360,640).data;}catch{data=null;}
    this.underHeld[name]={signature,el:entry.el,data};return data;
  }
  // place: scenePlace(), as Compositor.render() gives it; read here when not given. picture: the background as it is
  // drawn (Compositor.backgroundPicture), else the picture itself.
  render(scene,actor,assets,cards,look=null,place=null,picture=null){const {dims,s,x,y}=stageGeometry(scene),width=dims[0]/3,height=dims[1]/3;
    if(this.canvas.width!==width||this.canvas.height!==height){this.canvas.width=width;this.canvas.height=height;}
    const ctx=this.ctx;ctx.setTransform(1,0,0,1,0,0);ctx.fillStyle='#05070b';ctx.fillRect(0,0,width,height);ctx.scale(1/3,1/3);
    const get=role=>assets.get(scene[role]),bg=get('background'),table=get('table'),at=place??scenePlace(scene,bg,table),{moved}=at;
    const rect=(a,trans)=>moved([x+trans.x*1080*s,y+trans.y*1920*s,trans.width*1080*s,trans.width*1080*s*a.height/a.width]);
    const draw=(el,r)=>{if(el&&!pictureUnready(el))ctx.drawImage(el,...r);};
    // Djupskärpa: the softened still picture as it is, or a film softened by the canvas filter as it is drawn (a standard
    // deviation of half the radius, in this canvas's pixels).
    if(at.background){const pic=picture??{el:bg.el,soften:0},own=pic.el.videoWidth||pic.el.naturalWidth||pic.el.width||1,sigma=pic.soften/2*(at.background[2]/own)/3;
      if(sigma>.05&&'filter' in ctx){ctx.filter=`blur(${sigma.toFixed(2)}px)`;draw(pic.el,at.background);ctx.filter='none';}else draw(pic.el,at.background);}
    const cardRect=at.plane,actorRect=at.dealer,tableAt=at.table;
    const ready=this.prepare(actor,scene,assets,at.contour,look);
    if(scene.key.mode!=='composite'){if(ready)draw(scene.key.mode==='alpha'?this.alpha:actor,actorRect);return;}
    const details=scene.show.table?detailPasses(scene):{beforeDealer:[],afterTable:[]},detail=row=>assets.get(`detail:${row.kind}`);
    for(const row of details.beforeDealer){const a=detail(row);if(a?.el)draw(a.el,rect(a,row));}
    if(ready&&scene.show.dealer&&scene.tableFront===true)draw(this.full,actorRect);
    else if(ready&&scene.show.dealer&&scene.layerMode==='split')draw(this.body,actorRect);
    if(tableAt)draw(table.el,tableAt);
    // A detail behind the dealer is clipped to below the rail here (the table's contour in scene units, else her contact row).
    for(const {row,below} of details.afterTable){const a=detail(row);if(!a?.el)continue;const at=rect(a,row);
      if(!below){draw(a.el,at);continue;}
      ctx.save();ctx.beginPath();belowRail(scene,tableAt,actorRect,at).forEach(([px,py],i)=>ctx[i?'lineTo':'moveTo'](px,py));ctx.closePath();ctx.clip();draw(a.el,at);ctx.restore();}
    const shadow=contactShadowCanvas(this,scene,tableAt,cardRect);if(shadow)draw(shadow,cardRect);
    // Handskugga (HAND_SHADOW): painted on its own canvas the size of this one (handShadow), then drawn here below the
    // rail only.
    if(ready&&handShadowShown(scene,tableAt)){const shade=this.handShadow(actorRect,width,height);
      ctx.save();ctx.beginPath();belowRail(scene,tableAt,actorRect,[0,0,dims[0],dims[1]]).forEach(([px,py],i)=>ctx[i?'lineTo':'moveTo'](px,py));ctx.closePath();ctx.clip();
      draw(shade,[0,0,dims[0],dims[1]]);ctx.restore();}
    if(scene.show.cards)draw(cards,cardRect);
    if(ready&&scene.show.dealer&&scene.tableFront!==true)draw(scene.layerMode==='split'?this.hands:this.full,actorRect);
    for(const role of ['foreground','overlay']){const a=get(role);if(a?.el&&scene.show[role])draw(a.el,rect(a,scene[role+'Transform']));}
    // Filmkorn as in the shader: a tile of grey noise around the middle laid over with 'overlay', which leaves middle grey
    // alone and moves the light by about twice the tile's distance from it, at this moment's place.
    if(scene.grain!==false&&ctx.createPattern){const tile=this.grainTile(),[ox,oy]=grainOffset(),pattern=ctx.createPattern(tile,'repeat');
      if(pattern){ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.globalCompositeOperation='overlay';ctx.translate(-ox*tile.width,-oy*tile.height);ctx.fillStyle=pattern;ctx.fillRect(0,0,width+tile.width,height+tile.height);ctx.restore();}}
  }
  grainTile(){
    if(this.tile)return this.tile;const size=FILM_GRAIN.tile;this.tile=document.createElement('canvas');this.tile.width=size;this.tile.height=size;
    const ctx=this.tile.getContext('2d'),image=ctx.createImageData(size,size);
    for(let i=0;i<image.data.length;i+=4){const n=Math.random()+Math.random()-1,v=Math.round(255*(.5+n*FILM_GRAIN.amount/2));image.data[i]=image.data[i+1]=image.data[i+2]=v;image.data[i+3]=255;}
    ctx.putImageData(image,0,0);return this.tile;
  }

}
