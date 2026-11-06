// One reference plane for dealer, cards and fitted layers in both renderers.
export function stageGeometry(scene) {
  const dims=scene.layout==='mobile'?[1080,1920]:[1920,1080],t=scene.stage[scene.layout];
  const s=Math.min(dims[0]/1080,dims[1]/1920)*t.scale;
  return {dims,s,x:(dims[0]-1080*s)/2+t.x*dims[0],y:(dims[1]-1920*s)/2+t.y*dims[1]};
}

// Panorering (a background profile's experience.pan): the background is zoomed around the stage centre and moved
// by a look in [-1, 1], and the table, dealer and cards follow it part of the way (foregroundShift), like a camera
// circling the table. The reference plane stays: the shift is painted on top of it. Like Palma Lounge's
// cameraTravel (lounge-view-geometry.ts) the zoomed picture moves at most as far as it still covers
// the stage, less one percent, and at most the pan's share of the width (mobile shows the picture's sides)
// and BACKGROUND_PAN_VERTICAL of the height. Zones and effects are painted into the background's own pixels,
// so they follow it. This file has no imports: it is served beside the compositor.
export const BACKGROUND_PAN_VERTICAL=.055;
export const clampLook=value=>Number.isFinite(value)?Math.max(-1,Math.min(1,value)):0;
const zoomed=([x,y,width,height],dims,zoom)=>[dims[0]/2+(x-dims[0]/2)*zoom,dims[1]/2+(y-dims[1]/2)*zoom,width*zoom,height*zoom];
/** Scene units the background may move at |look| = 1, for its fitted rect (without view) and an enabled pan. */
export function backgroundTravel(rect,dims,layout,pan) {
  if(!pan?.enabled)return {x:0,y:0};
  const [x,y,width,height]=zoomed(rect,dims,pan.zoom);
  const room=(start,size,stage)=>Math.max(0,Math.min(-start,start+size-stage)-stage*.01);
  return {x:Math.min(room(x,width,dims[0]),dims[0]*(layout==='mobile'?pan.rangeMobile:pan.rangeDesktop)),
    y:Math.min(room(y,height,dims[1]),dims[1]*BACKGROUND_PAN_VERTICAL)};
}

/** view: {lookX, lookY, pan} or null. A look to the right (lookX > 0) moves the picture left. */
export function backgroundRect(scene,asset,dims,view=scene.backgroundView) {
  const t=scene.backgroundTransform?.[scene.layout]||{scale:1,x:0,y:0};
  const fit=scene.backgroundFit==='contain'?Math.min:Math.max;
  const s=fit(dims[0]/asset.width,dims[1]/asset.height)*t.scale;
  const width=asset.width*s,height=asset.height*s;
  const rect=[(dims[0]-width)/2+t.x*dims[0],(dims[1]-height)/2+t.y*dims[1],width,height];
  if(!view?.pan?.enabled)return rect;
  const travel=backgroundTravel(rect,dims,scene.layout,view.pan),[x,y,w,h]=zoomed(rect,dims,view.pan.zoom);
  return [x-clampLook(view.lookX)*travel.x,y-clampLook(view.lookY)*travel.y,w,h];
}

// Jakob 6 Nov 2026: "jag drar ju bara bakgrunden och inte hela spelet". The table, dealer and cards move together, so the
// dealer's hands stay on the felt and every card on its box, and only sideways: a seat's height decides what the bottom
// controls clear. They move a share of the background's travel, at most a share of the stage.
export const SCENE_PAN_DEPTH=.35,SCENE_PAN_LIMIT=.06;
/** Scene units the table, dealer and cards stand beside their reference plane for a view; 0 without one. */
export function foregroundShift(scene,asset,dims,view=scene.backgroundView) {
  if(!view?.pan?.enabled||!asset)return 0;
  const travel=backgroundTravel(backgroundRect(scene,asset,dims,null),dims,scene.layout,view.pan);
  return -clampLook(view.lookX)*Math.min(travel.x*SCENE_PAN_DEPTH,dims[0]*SCENE_PAN_LIMIT)||0;
}

// Published compositions place the table independently of dealer framing.
// Old preview scenes retain their existing reference-plane coordinates.
export function tableRect(scene, asset, geometry) {
  const {dims, x, y, s} = geometry, t = scene.tablePlacement;
  if (t) {
    const width = t.width * dims[0];
    return [(dims[0] - width) / 2 + t.x * dims[0], t.y * dims[1], width, width * asset.height / asset.width];
  }
  const transform = scene.tableTransform, width = transform.width * 1080 * s;
  return [x + transform.x * 1080 * s, y + transform.y * 1920 * s, width, width * asset.height / asset.width];
}
