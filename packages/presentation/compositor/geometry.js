// The scene's band: the 16:9 (computer) or 9:16 (phone) plane the table, dealer, details and cards stand in.
export const sceneBand=layout=>layout==='mobile'?[1080,1920]:[1920,1080];
// Scenram (scene-standard.mjs SCENE_STANDARD.frame): a 4:3 background has its own 16:9 band at its bottom and room above
// it. scene.headroom (scene units, 0 without) puts that room above the band: dims grow upwards, and the band, with
// every measured place in it, keeps its own coordinates shifted down by the headroom. Without headroom nothing changes.
// This file has no imports (it is served beside the compositor); the 4:3 is the frame's 1920 × 1440, held equal by test.
export const SCENE_FRAME_ASPECT=4/3;
const headroomOf=scene=>Number.isFinite(scene?.headroom)&&scene.headroom>0?scene.headroom:0;
/** True for a background of the frame's shape (4:3): its lower 16:9 is the band, the rest is room above the dealer. */
export const framedBackground=asset=>Boolean(asset?.width>0&&asset?.height>0&&Math.abs(asset.width/asset.height-SCENE_FRAME_ASPECT)<.01);
// A framed background's scale: its own 16:9 band (the full width, 9/16 of it high) covers the scene's band.
const framedScale=(asset,layout)=>{const [bw,bh]=sceneBand(layout);return Math.max(bw/asset.width,bh/(asset.width*9/16));};
/** Scene units above the band the background can fill in this layout: 0 unless it is framed (360 on a computer for 1920 × 1440). */
export function backgroundHeadroom(asset,layout){
  return framedBackground(asset)?framedScale(asset,layout)*(asset.height-asset.width*9/16):0;
}
/** The headroom a window of this size shows: the room above the band its height leaves, at most what the background has. */
export function sceneHeadroom(layout,viewport,asset){
  const room=backgroundHeadroom(asset,layout);
  if(!room||!(viewport?.width>0&&viewport?.height>0))return 0;
  const [bw,bh]=sceneBand(layout);
  return Math.round(Math.min(room,Math.max(0,bw*viewport.height/viewport.width-bh)));
}
// One reference plane for dealer, cards and fitted layers in both renderers.
export function stageGeometry(scene) {
  const band=sceneBand(scene.layout),top=headroomOf(scene),dims=[band[0],band[1]+top],t=scene.stage[scene.layout];
  const s=Math.min(band[0]/1080,band[1]/1920)*t.scale;
  return {dims,s,x:(band[0]-1080*s)/2+t.x*band[0],y:top+(band[1]-1920*s)/2+t.y*band[1],band,top};
}

// Panorering (a background profile's experience.pan) is one camera over the whole scene: a look in [-1, 1] moves
// the background, and the table, dealer and cards by the pan's depth of that distance (sceneShift; without depth as
// far as the background, scene-standard.mjs depth 0.6 for new pans: 2.5D parallax). The background alone is zoomed
// around the stage centre, also at rest: its overscan is the room to look into, while the table keeps its margin and no
// rail is cut at rest. The reference plane stays: the shift is painted on top of it. Like Palma Lounge's
// cameraTravel (lounge-view-geometry.ts) the zoomed picture moves at most as far as it still covers
// the stage, less one percent, and at most the pan's share of the width (mobile shows the picture's sides)
// and BACKGROUND_PAN_VERTICAL of the height. Zones and effects are painted into the background's own pixels,
// so they follow it.
// Panorama (Jakob 7 Nov 2026, "vegas panorama"): a background wider than the standard 16:9 picture (3840 × 1080, say)
// is cut centred like any cover fit, and its extra width on each side is room to pan into: the look moves it across
// the whole of that width on top of the pan's share (the look-around every 16:9 picture has). The table plane follows
// the look-around alone (sceneShift), so the room sweeps behind a table that keeps its place. A 16:9 or 4:3 picture
// has no extra width and moves exactly as before. Nothing is stored: no capability.
export const BACKGROUND_PAN_VERTICAL=.055;
export const clampLook=value=>Number.isFinite(value)?Math.max(-1,Math.min(1,value)):0;
const zoomed=([x,y,width,height],dims,zoom)=>[dims[0]/2+(x-dims[0]/2)*zoom,dims[1]/2+(y-dims[1]/2)*zoom,width*zoom,height*zoom];
/** Scene units a background rect is wider than the 16:9 picture of its height, on each side: 0 for 16:9 and 4:3. */
export function panoramaExcess([,,width,height]){const [bw,bh]=sceneBand('desktop');return Math.max(0,(width-height*bw/bh)/2);}
// Bakgrundens djup (Jakob 11 Nov 2026, about Takvåningen: "förstora bilden mycket samtidigt som man blurrar bakgrunden",
// "vinkla upp bakgrunden så att varken taket eller ljusen syns"): scene.backdrop {zoom, anchorX, anchorY, sweep} enlarges
// the fitted background about a point of the picture itself (anchorX, anchorY: fractions of its width and height; the
// standard's 0.5 and 0.75 keep its middle and the row three quarters down where they were, so most of the ceiling leaves
// at the top, a strip of the floor at the bottom and a little of each side). With an anchor inside the picture the
// enlarged picture covers everything the fitted one covered. Only the background's rect changes: the stage,
// the table, the dealer, the details and every measured place never read it. The picture's softness and darkness are
// not geometry (runtime/background-backdrop.mjs). The values are the scene standard's (scene-standard.mjs
// SCENE_STANDARD.backdrop); the scene carries them, since this file has no imports. A contained background and a scene
// without backdrop are exactly as before.
const share=(value,fallback)=>Number.isFinite(value)?Math.max(0,Math.min(1,value)):fallback;
const backdropOf=scene=>scene?.backgroundFit!=='contain'&&scene?.backdrop?.zoom>1?scene.backdrop:null;
/** A fitted background rect as a backdrop shows it: enlarged by its zoom about its own anchor. The same rect without one. */
export function backdropRect(rect,backdrop) {
  if(!(backdrop?.zoom>1))return rect;
  const [x,y,width,height]=rect,grow=backdrop.zoom-1;
  return [x-share(backdrop.anchorX,.5)*width*grow,y-share(backdrop.anchorY,1)*height*grow,width*backdrop.zoom,height*backdrop.zoom];
}
/** Scene units the background may move at |look| = 1, for its fitted rect (without view and backdrop) and an enabled pan:
 * x sideways with a panorama's whole extra width, y within the vertical limit, lookAround the pan's share of the
 * width alone (what a 16:9 picture moves, and what the table plane follows).
 * backdrop (scene.backdrop): the width its zoom adds on each side is the background's alone too, by its sweep (1: all of
 * it, 0: none), like a panorama's. lookAround and y stay those of the fitted picture, so the table plane moves as before. */
export function backgroundTravel(rect,dims,layout,pan,backdrop=null) {
  if(!pan?.enabled)return {x:0,y:0,lookAround:0};
  const picture=zoomed(rect,dims,pan.zoom),[x,y,width,height]=picture;
  const room=(start,size,stage)=>Math.max(0,Math.min(-start,start+size-stage)-stage*.01);
  const lookAround=Math.min(room(x,width,dims[0]),dims[0]*(layout==='mobile'?pan.rangeMobile:pan.rangeDesktop));
  const travel={x:Math.min(room(x,width,dims[0]),lookAround+panoramaExcess(picture)),y:Math.min(room(y,height,dims[1]),dims[1]*BACKGROUND_PAN_VERTICAL),lookAround};
  const deep=backdropRect(rect,backdrop);if(deep===rect)return travel;
  const [deepX,,deepWidth]=zoomed(deep,dims,pan.zoom),side=share(backdrop.anchorX,.5);
  return {...travel,x:Math.min(room(deepX,deepWidth,dims[0]),travel.x+share(backdrop.sweep,1)*Math.min(side,1-side)*(deepWidth-width))};
}

// The background as it is fitted to the scene: without view (the pan) and without backdrop.
function fittedBackground(scene,asset,dims) {
  const t=scene.backgroundTransform?.[scene.layout]||{scale:1,x:0,y:0};
  if(framedBackground(asset)&&scene.backgroundFit!=='contain'){
    // The background's own band (its bottom 16:9) centred on the scene's band, which stands at the bottom of dims.
    const [,bh]=sceneBand(scene.layout),top=dims[1]-bh,k=framedScale(asset,scene.layout)*t.scale,width=asset.width*k,height=asset.height*k;
    return [(dims[0]-width)/2+t.x*dims[0],top+bh/2-(asset.height-asset.width*9/32)*k+t.y*bh,width,height];
  }
  const fit=scene.backgroundFit==='contain'?Math.min:Math.max;
  const s=fit(dims[0]/asset.width,dims[1]/asset.height)*t.scale;
  const width=asset.width*s,height=asset.height*s;
  return [(dims[0]-width)/2+t.x*dims[0],(dims[1]-height)/2+t.y*dims[1],width,height];
}
/** The travel (backgroundTravel) of this scene's background for a pan, its backdrop included. */
export function sceneTravel(scene,asset,dims,pan) {
  return backgroundTravel(fittedBackground(scene,asset,dims),dims,scene.layout,pan,backdropOf(scene));
}

/** view: {lookX, lookY, pan} or null. A look to the right (lookX > 0) moves the picture left. */
export function backgroundRect(scene,asset,dims,view=scene.backgroundView) {
  const fitted=fittedBackground(scene,asset,dims),backdrop=backdropOf(scene),rect=backdropRect(fitted,backdrop);
  if(!view?.pan?.enabled)return rect;
  const travel=backgroundTravel(fitted,dims,scene.layout,view.pan,backdrop),[x,y,w,h]=zoomed(rect,dims,view.pan.zoom);
  return [x-clampLook(view.lookX)*travel.x,y-clampLook(view.lookY)*travel.y,w,h];
}

/** The share of the background's movement the table plane follows: the pan's depth, 1 without one. */
export const panDepth=pan=>Number.isFinite(pan?.depth)?Math.max(0,Math.min(1,pan.depth)):1;
// Jakob 6 Nov 2026: "allt ska ju med i draget, dealer och även bordet". Jakob 7 Nov 2026: bättre i 2.5D, so the table
// plane follows by its depth (parallax against the background). A panorama's extra width is the background's alone, and
// so is a backdrop's.
/** [x, y] scene units the table, dealer and cards stand beside their reference plane for a view: the background's look-around times the depth. */
export function sceneShift(scene,asset,dims,view=scene.backgroundView) {
  if(!view?.pan?.enabled||!asset)return [0,0];
  const travel=backgroundTravel(fittedBackground(scene,asset,dims),dims,scene.layout,view.pan),depth=panDepth(view.pan);
  return [-clampLook(view.lookX)*travel.lookAround*depth||0,-clampLook(view.lookY)*travel.y*depth||0];
}

// Published compositions place the table independently of dealer framing.
// Old preview scenes retain their existing reference-plane coordinates. The placement is in the band; with headroom
// (geometry.top) the band stands lower in dims.
export function tableRect(scene, asset, geometry) {
  const {dims, x, y, s} = geometry, t = scene.tablePlacement;
  if (t) {
    const width = t.width * dims[0], top = geometry.top ?? 0, height = geometry.band?.[1] ?? dims[1];
    return [(dims[0] - width) / 2 + t.x * dims[0], top + t.y * height, width, width * asset.height / asset.width];
  }
  const transform = scene.tableTransform, width = transform.width * 1080 * s;
  return [x + transform.x * 1080 * s, y + transform.y * 1920 * s, width, width * asset.height / asset.width];
}

// Detaljer bakom dealern (scene-details.mjs, v57): a detail row with behind: true stands between the table and the dealer, as
// the film's shoe does. With the dealer split at the rail (layerMode 'split', no tableFront) it is drawn whole before her
// body, which covers it, and again below the rail after the table, in its place among the details: on the felt, under the
// cards and her hands. Without the split the dealer is one pass after every detail, so a detail behind her is drawn like the
// rest; with tableFront every detail stands on the table in front of her, as before. A row without behind is drawn as before.
/** The scene's details in two passes: drawn whole before the dealer, and after the table (below: only below the rail). */
export function detailPasses(scene) {
  const rows=scene?.details??[],split=scene?.layerMode==='split'&&scene?.tableFront!==true,behind=row=>split&&row?.behind===true;
  return {beforeDealer:rows.filter(behind),afterTable:rows.map(row=>({row,below:behind(row)}))};
}
/** The dealer's straight contact row (scene.splitY, a fraction of her plane `dealerRect`) as a fraction of `rect` from its top. */
export const splitRowIn=(scene,dealerRect,rect)=>(dealerRect[1]+scene.splitY*dealerRect[3]-rect[1])/rect[3];
// A table's contour has at most this many points in a scene (the shader's uniform array).
export const MAX_CONTOUR_POINTS=16;
/** The rail across `rect`, a polyline in scene units from left to right: the shown table's contour (scene.tableContour on
 * `tableAt`, its ends held out to the rect's sides like contourRow), else the dealer's straight contact row. */
export function railLine(scene,tableAt,dealerRect,rect){
  const [left,,width]=rect,right=left+width;
  const rail=Array.isArray(scene.tableContour)&&scene.tableContour.length>1&&tableAt
    ?scene.tableContour.slice(0,MAX_CONTOUR_POINTS).map(([x,y])=>[tableAt[0]+x*tableAt[2],tableAt[1]+y*tableAt[3]])
    :[[left,dealerRect[1]+scene.splitY*dealerRect[3]],[right,dealerRect[1]+scene.splitY*dealerRect[3]]];
  return [[Math.min(left,rail[0][0]),rail[0][1]],...rail,[Math.max(right,rail.at(-1)[0]),rail.at(-1)[1]]];
}
/** The area of `rect` below the rail (railLine), a polygon in scene units. Canvas2D clips a detail behind the dealer to it. */
export function belowRail(scene,tableAt,dealerRect,rect){
  const line=railLine(scene,tableAt,dealerRect,rect),bottom=rect[1]+rect[3];
  return [...line,[line.at(-1)[0],bottom],[line[0][0],bottom]];
}
/** The rail's y at x (a polyline from railLine, left to right; the ends hold). */
export function railAt(line,x){
  let y=line[0][1];
  for(let i=1;i<line.length;i++){const [ax,ay]=line[i-1],[bx,by]=line[i];if(x>=ax)y=x>=bx?by:ay+(by-ay)*(x-ax)/Math.max(bx-ax,1e-6);}
  return y;
}
