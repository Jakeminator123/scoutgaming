import {defaultCompositionSettings,validateCompositionSettings,sceneForComposition} from '../../../packages/presentation/contracts/composition-settings.mjs';
import {dealerPlaneSpan,drawDealerFrame,drawFullSceneFrame,filmRectOnFrame,validateDealerFraming} from '../../../packages/presentation/contracts/dealer-framing.mjs';
import {validateDealerSourceFit,sourceFitFrame,sourceFitHolds} from '../../../packages/presentation/contracts/dealer-source-fit.mjs';
import {effectiveDealerCompositing} from '../../../packages/presentation/contracts/dealer-compositing.mjs';
import {validateLayerPlayback} from '../../../packages/presentation/contracts/background-playback-policy.mjs';
import {createBackgroundPlayback} from '../../../packages/presentation/runtime/background-playback.mjs';
import {projectGamePlane,projectTableGamePlane,BLACKJACK_COMPACT_QUERY} from '../../../packages/presentation/runtime/game-overlay-layout.mjs';
import {compositionAnchorFrames,projectAnchorRects} from './composition-anchors.mjs';
import {validateBackgroundExperience,backgroundExperienceAssetIds} from '../../../packages/presentation/contracts/background-experience.mjs';
import {validateLayerAsset,layerAssetPath} from '../../../packages/presentation/contracts/layer-asset-contract.mjs';
import {detailAssetIds} from '../../../packages/presentation/contracts/scene-details.mjs';
import {createBackgroundExperience} from '../../../packages/presentation/runtime/background-experience.mjs';
import {activeBackgroundPan} from '../../../packages/presentation/contracts/background-pan.mjs';
import {createBackgroundPan} from '../../../packages/presentation/runtime/background-pan.mjs';
import {mountBackgroundZones} from '../../../packages/presentation/runtime/background-zones.mjs';
import {backgroundRect,sceneTravel,sceneHeadroom,sceneShift,tableRect} from '../../../packages/presentation/compositor/geometry.js';
import {createBackdropStill,backdropGeometry} from '../../../packages/presentation/runtime/background-backdrop.mjs';
import {contactShadowStandard} from '../../../packages/presentation/contracts/scene-standard.mjs';
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
// K04 (rerun 4 and the production measure, 28 Oct 2026): a film waits at most LAYER_WAIT_MS for its background and
// table (layersSettled); the layers still loading then stop holding films and show whenever they arrive. Without a
// waiting film, a layer that has not loaded within LAYER_DEADLINE_MS of its request stops holding the films that
// start later. A failed layer is requested again after each LAYER_RETRY_MS. No layer ever fails a film.
// DEFERRED_LAYER_MS: a background film deferred for the dealer's first frame loads anyway after this long.
const LAYER_WAIT_MS = 3000, LAYER_DEADLINE_MS = 12000, LAYER_RETRY_MS = [2000, 6000], DEFERRED_LAYER_MS = 20000;
// The shared table's link rule (K04 F7): only a known fast link is fast; unknown, 2g/3g or saveData is slow.
const FAST_LINK_MBPS = 5;
const fastLink = link => Boolean(link) && !link.saveData && Number.isFinite(link.downlink) && link.downlink >= FAST_LINK_MBPS
  && !['slow-2g', '2g', '3g'].includes(link.effectiveType);
const fail = () => {throw Error('Invalid layer composition');};
function roomLayerSource(src,id){
  const match=new RegExp(`^/api/presentation/room-layers/[a-z][a-z0-9-]{0,62}/[a-z0-9_-]{1,128}/([1-9][0-9]{0,15})/${id}$`).exec(src);
  return Boolean(match&&Number.isSafeInteger(Number(match[1])));
}
export function validateComposition(value) {
  if (!value || value.schemaVersion!==1 || Object.keys(value).filter(key=>!['settings','backgroundPlayback','tablePlayback','backgroundExperience','colourMatch'].includes(key)).sort().join(',')!=='assets,background,dealer,schemaVersion,table'
    || !Array.isArray(value.assets) || value.assets.length>(value.backgroundExperience?80:64)) fail();
  if (Object.keys(value.dealer??{}).sort().join(',')!=='compatibility,enabled' || !['full-frame','per-clip'].includes(value.dealer.compatibility) || typeof value.dealer.enabled!=='boolean') fail();
  if(value.settings!==undefined)validateCompositionSettings(value.settings);
  // colourMatch: false turns off the keyed dealer's grade toward the shown background for this scene (absent: on).
  if(value.colourMatch!==undefined&&typeof value.colourMatch!=='boolean')fail();
  const ids=new Set();
  for(const asset of value.assets) {
    const extra=value.backgroundExperience?['sha256','size','width','height','video','audio']:[];
    if(Object.keys(asset).filter(key=>!extra.includes(key)).sort().join(',')!=='contentType,id,label,role,src' || !idPattern.test(asset.id)||ids.has(asset.id)
      || !['background','table','detail',...(value.backgroundExperience?['background-audio']:[])].includes(asset.role)||typeof asset.label!=='string'||asset.label.length>80
      || !['image/png','image/jpeg','image/webp','video/mp4','video/webm',...(value.backgroundExperience?['audio/wav']:[])].includes(asset.contentType)
      || !(new RegExp(`^/api/presentation/layers/[a-z][a-z0-9-]{0,62}/${asset.id}$`).test(asset.src)
        || roomLayerSource(asset.src,asset.id)))fail();
    if(value.backgroundExperience){const {src,...record}=asset;validateLayerAsset({...record,schemaVersion:1,pathname:layerAssetPath(record)});}
    ids.add(asset.id);
  }
  for(const role of ['background','table']) {
    const layer=value[role];
    if(!layer||Object.keys(layer).sort().join(',')!== (role==='background'?'allowed,default,enabled,mode':'allowed,default,enabled')
      ||typeof layer.enabled!=='boolean'||!Array.isArray(layer.allowed)||layer.allowed.length>32||new Set(layer.allowed).size!==layer.allowed.length
      ||layer.allowed.some(id=>!value.assets.some(asset=>asset.id===id&&asset.role===role))
      ||layer.default!==null&&!layer.allowed.includes(layer.default))fail();
    if(role==='background'&&!['baked','image','video'].includes(layer.mode))fail();
  }
  // Silent living clips per layer: rules only reference granted videos of the
  // same role and need the layer enabled with a base to return to.
  for(const role of ['background','table']){
    const playback=value[`${role}Playback`];if(playback===undefined)continue;
    const policy=validateLayerPlayback(playback,{role,assets:value.assets,allowed:value[role].allowed,defaultAssetId:value[role].default});
    if(policy.rules.length&&!value[role].enabled)fail();
  }
  if(value.settings!==undefined)validateCompositionSettings(value.settings,{tableIds:value.table.allowed,assets:value.assets});
  if(value.backgroundExperience){
    validateBackgroundExperience(value.backgroundExperience,{assets:value.assets,allowed:value.background.allowed});
    if(!value.background.enabled)fail();
    const used=new Set([...value.background.allowed,...value.table.allowed,...detailAssetIds(value.settings),...backgroundExperienceAssetIds(value.backgroundExperience)]);
    if(value.assets.some(asset=>!used.has(asset.id)))fail();
  }
  return structuredClone(value);
}
export function clipCompositing(value) {
  value=effectiveDealerCompositing(value);
  if(value.mode==='alpha')return {enabled:false,mode:'composite'};
  if(!value||Object.keys(value).sort().join(',')!=='despill,mode,softness,threshold'||value.mode!=='green-screen'
    ||!Number.isFinite(value.threshold)||value.threshold<0||value.threshold>1
    ||!Number.isFinite(value.softness)||value.softness<=0||value.softness>1
    ||!Number.isFinite(value.despill)||value.despill<0||value.despill>1)fail();
  return {enabled:true,mode:'composite',threshold:value.threshold,softness:value.softness,despill:value.despill};
}
// Same exact decoded dealer frame and clock as local-film-player. The shared
// Nora compositor only changes pixels; card, speech and clip selection stay owned.
// dealerFront: her hands (the dealer pass drawn in front of the table) go on their own canvas above the game's cards
// (.presentation-dealer-front, compositor.js render's front), so a dealt card lies under her fingers until she lets go.
// backdrop: Bakgrundens djup (scene-standard.mjs SCENE_STANDARD.backdrop), off unless asked for; the shared table asks.
export function createLayerComposition(document, initial, {loadRuntime=()=>import(/* webpackIgnore: true */ '/composition-runtime/compositor.js'),backgroundPlaybackOptions={},
  connection=globalThis.navigator?.connection??null,dealerFront=true,backdrop=false}={}) {
  const host=document.querySelector('#scene');if(!host)return null;
  document.documentElement.dataset.presentationStandard='three-layer';
  let current=initial?validateComposition(initial):null,compositor=null,runtime=null,key=null,framing=null,sourceFit=null,framePresented=false,frameNumber=0,preparation=0,raf=null,closed=false;
  // fullScene: the prepared clip is Dealer kommer in / går ut (kind 'scene'): a whole 16:9 scene with the
  // environment baked in, drawn edge to edge over background and table, without key, framing or sourceFit.
  let fullScene=false;
  // The canvas above the cards that takes her hands (dealerFront); it shows and hides with the composed film.
  let front=null;
  function showFilm(visible){if(!compositor)return;const value=visible?'':'hidden';compositor.canvas.style.visibility=value;if(front?.style)front.style.visibility=value;}
  const mounts=new Map(),selected=new Map(),pending=new Map(),cancelLoads=new Map();
  // deferred: a background film that waits for the dealer's first frame on a slow link (dealerShown).
  const deferred=new Map();let dealerShown=false,deferredTimer;
  // The dealer's first frame, a dealer reported unavailable or DEFERRED_LAYER_MS without either releases them.
  function releaseDeferred(){clearTimeout(deferredTimer);deferredTimer=undefined;for(const resume of [...deferred.values()])resume();deferred.clear();}
  // One silent scheduler and at most one running event clip per layer role.
  const PLAYBACK_ROLES=['background','table'],players=new Map(),events=new Map();let backgroundVisible=!document.hidden;
  let experiencePlayer=null,experienceEnabled=true,experienceAudio=false,experienceMuted=false;
  // Panorering: the experience's pan, applied while its own background is drawn behind a keyed dealer.
  let backgroundPan=null,panControl=null;
  // Clickable zones (trigger toggle/once) over the same background rect, so they follow the pan.
  let zoneButtons=null,zoneScene=null,zoneSampler=null;
  // Bakgrundens djup (Jakob 11 Nov 2026): a still background is drawn enlarged, so most of the ceiling is outside the picture
  // (geometry.js backdropRect through scene.backdrop), from a softened and darkened copy made once per picture
  // (background-backdrop.mjs); nothing is blurred per frame. The reference plane and every measured place never read it.
  // Drawn exactly as without it: a background film, a scene with living background clips (a film takes the still's place
  // for a while and cannot be softened once), a whole baked scene (no background layer) and a picture whose copy cannot be made.
  // Without the canvas filter (Safari) there is no copy: the picture itself is drawn on the same enlarged rect, sharp and
  // not darkened, and everything else is as with the copy.
  let backdropOn=Boolean(backdrop);
  const backdropStill=createBackdropStill(document,{onRelease:canvas=>compositor?.release?.(canvas)});
  // What the backdrop draws for the still `asset`: its copy, the asset itself (no canvas filter) or null (drawn as before).
  function backdropPicture(asset=mountedAsset('background')){
    if(!backdropOn||!key||fullScene||!current?.background.enabled||current.backgroundPlayback?.rules.length)return null;
    return backdropStill.picture(asset);
  }
  const view=document.defaultView??globalThis;
  const compactQuery=view.matchMedia?.(BLACKJACK_COMPACT_QUERY);
  const geometryListeners=new Set(),tableListeners=new Set();
  let referenceFraming=null,lastGeometry='';
  // feltColour: the table colour the felt takes ('#rrggbb' or null); colourMatch: the page may turn the grade off too.
  let feltColour=null,colourMatch=true;
  // The grade the dealer gets in the shown room (compositor.js look: the room's black point, the scene's tone and the
  // contrast, `shown`), published on <html data-room-grade> when its text changes: the compositor updates it in place.
  // Its only reader, the contact take in performance-player.mjs, was removed 7 Nov 2026.
  let publishedGrade;
  function publishGrade(scene=null){const value=scene?.roomMatch!==false&&scene?.show?.background&&scene?.key?.enabled?compositor?.grade?.value??null:null,root=document.documentElement;
    const shown=value?.shown??(value?{lift:value.lift,gain:[1,1,1]}:null),text=shown?JSON.stringify({lift:shown.lift.map(v=>+v.toFixed(4)),gain:shown.gain.map(v=>+v.toFixed(4))}):null;
    if(text===publishedGrade||!root?.dataset)return;publishedGrade=text;
    if(text)root.dataset.roomGrade=text;else delete root.dataset.roomGrade;}
  function markColourMatch(){if(!(current?.colourMatch!==false&&colourMatch))publishGrade(null);}
  // presented: the scene the compositor paints. A full-scene clip hides background and table and
  // puts the 16:9 actor frame edge to edge (stage identity: the frame covers the composed 16:9 or 9:16
  // canvas at either orientation; the canvas sits in #scene exactly as every other scene does).
  // referencePlane() reads the unpainted scene, so cards keep their geometry.
  function compositionScene(presented=false){
    // Bordsstandarden (table-standard.mjs): both scenes have all seven boxes, so a portrait window shows the
    // portrait scene and a landscape one the wide scene, whatever its width.
    const portrait=host.clientWidth<host.clientHeight;
    const layout=portrait?'mobile':'desktop';
    // A prepared alpha clip composes layers without chroma key or board anchors.
    const layersVisible=Boolean(key);
    const scene=sceneForComposition(current?.settings??defaultCompositionSettings(),layout,
      {dealer:current?.dealer.enabled??true,background:Boolean(layersVisible&&current?.background.enabled&&mounts.has('background')),
        table:Boolean(layersVisible&&current?.table.enabled&&mounts.has('table'))},key??{},{tableId:selected.get('table')});
    if(presented&&fullScene){
      // One pass: a dealerSplit seam would cut a line through the baked scene.
      scene.show.background=false;scene.show.table=false;scene.show.dealer=true;scene.layerMode='full';
      const plane={scale:1,x:0,y:0};scene.stage={mobile:plane,desktop:{...plane}};
    }
    // Scenram (scene-standard.mjs): a 4:3 background in a window taller than the band shows room above the dealer; the
    // band and every measured place keep their coordinates below it. A full-scene clip is 16:9 and keeps the band alone.
    scene.headroom=fullScene?0:frameHeadroom(scene);
    const shadow=contactShadowStandard();if(shadow)scene.contactShadow=shadow;
    // The dealer's grade toward the room (compositor.js roomGrade) and the felt's colour (feltTone) are paint only.
    scene.roomMatch=current?.colourMatch!==false&&colourMatch;
    if(feltColour)scene.feltTone=feltColour;
    // The copy is the background's softness: the compositor's own djupskärpa (scene.depth) is not added to it, nor to the
    // sharp picture drawn without the canvas filter.
    if(scene.show.background&&backdropPicture()){scene.backdrop=backdropGeometry();scene.depth=false;}
    // The view moves the painted scene; referencePlane() and every measured card, seat and table rect ignore it.
    if(presented&&panControl&&scene.show.background&&panApplies())scene.backgroundView={...panControl.view(),pan:backgroundPan};
    return scene;
  }
  function frameHeadroom(scene){
    return scene.show.background?sceneHeadroom(scene.layout,{width:host.clientWidth,height:host.clientHeight},mountedAsset('background')):0;
  }
  function panApplies(){return Boolean(backgroundPan&&key&&!fullScene&&current?.background.enabled&&selected.get('background')===current.backgroundExperience?.backgroundId);}
  // The client px the picture moves at a full look: the scene's travel through the canvas's object-fit: contain. lookAround
  // is the share a 16:9 picture moves sideways; a panorama's longer travel slows its spring by the ratio (background-pan.mjs).
  function panTravelPixels(){
    const asset=mountedAsset('background');if(!compositor?.geometry||!asset||!backgroundPan)return {x:0,y:0,lookAround:0};
    const scene=compositionScene(),{dims}=compositor.geometry(scene),travel=sceneTravel(scene,asset,dims,backgroundPan);
    const scale=Math.min(host.clientWidth/dims[0],host.clientHeight/dims[1]);
    return Number.isFinite(scale)&&scale>0?{x:travel.x*scale,y:travel.y*scale,lookAround:travel.lookAround*scale}:{x:0,y:0,lookAround:0};
  }
  function repaintPan(){movePanOverlay();if(raf===null)paintHeld();}
  // The seats and cards are DOM above the film: one variable moves them with the painted table (styles.css).
  function movePanOverlay(){
    const asset=mountedAsset('background');if(!compositor?.geometry||!asset||!backgroundPan||!panControl)return;
    const scene=compositionScene(),{dims}=compositor.geometry(scene),scale=Math.min(host.clientWidth/dims[0],host.clientHeight/dims[1]);
    const [x,y]=panApplies()&&Number.isFinite(scale)?sceneShift(scene,asset,dims,{...panControl.view(),pan:backgroundPan}):[0,0];
    host.style?.setProperty?.('--scene-pan-x',`${x*scale}px`);host.style?.setProperty?.('--scene-pan-y',`${y*scale}px`);
  }
  // As assets() runs the experience's clock: its own background, effects on, no background event clip over it.
  function experienceShown(){return Boolean(experiencePlayer&&key&&!fullScene&&current?.background.enabled&&experienceEnabled&&backgroundVisible
    &&selected.get('background')===experiencePlayer.backgroundId&&mounts.has('background')&&!events.has('background'));}
  // The zones' client rects: background fractions through the painted background rect and the canvas's object-fit: contain.
  // Client px to scene units through the canvas's object-fit: contain.
  function stageFit(dims){
    const scale=Math.min(host.clientWidth/dims[0],host.clientHeight/dims[1]);
    return {scale,ox:(host.clientWidth-dims[0]*scale)/2,oy:(host.clientHeight-dims[1]*scale)/2};
  }
  function pixelAt(source,x,y){
    zoneSampler??=document.createElement('canvas');zoneSampler.width=zoneSampler.height=1;
    const context=zoneSampler.getContext('2d',{willReadFrequently:true});context.clearRect(0,0,1,1);
    context.drawImage(source,Math.floor(x),Math.floor(y),1,1,0,0,1,1);return context.getImageData(0,0,1,1).data;
  }
  // The zones are the background's: where the painted table graphic or the keyed dealer covers the point, the click is not a zone's.
  // An unreadable pixel (no context, a tainted frame) leaves the zone clickable.
  function zoneUncovered(clientX,clientY){
    try{
      const scene=zoneScene;if(!scene||!compositor?.geometry)return true;
      const geometry=compositor.geometry(scene),{dims,s,y}=geometry,{scale,ox,oy}=stageFit(dims),box=host.getBoundingClientRect?.()??{left:0,top:0};
      // The table and dealer stand where the camera has moved them, the point is read on their plane.
      const [shiftX,shiftY]=sceneShift(scene,mountedAsset('background'),dims),sx=(clientX-box.left-ox)/scale-shiftX,sy=(clientY-box.top-oy)/scale-shiftY;
      const at=([rx,ry,rw,rh],source,width,height)=>sx>=rx&&sx<rx+rw&&sy>=ry&&sy<ry+rh?pixelAt(source,(sx-rx)/rw*width,(sy-ry)/rh*height):null;
      const table=mountedAsset('table');
      if(scene.show.table&&table){const pixel=at(tableRect(scene,table,geometry),table.el,table.width,table.height);if(pixel&&pixel[3]>=128)return false;}
      if(scene.show.dealer&&actorFrame.width){
        const width=1920*s*(scene.dealerAspect??16/9),pixel=at([(dims[0]-width)/2+scene.stage[scene.layout].x*dims[0],y,width,1920*s],actorFrame,actorFrame.width,actorFrame.height);
        if(pixel){const [r,g,b,a]=pixel,keyed=Boolean(key?.enabled)&&g>=.32*255&&(g-Math.max(r,b))/Math.max(g,1)>=key.threshold+key.softness/2;
          if(a>=128&&!keyed)return false;}
      }
      return true;
    }catch{return true;}
  }
  function placeZones(scene){
    if(!zoneButtons)return;
    zoneScene=scene;
    const asset=mountedAsset('background'),shown=Boolean(compositor?.geometry&&asset&&scene.show.background&&experienceShown());
    if(!shown){zoneButtons.update(false);return;}
    const {dims}=compositor.geometry(scene),[bx,by,bw,bh]=backgroundRect(scene,asset,dims),{scale,ox,oy}=stageFit(dims);
    zoneButtons.update(Number.isFinite(scale)&&scale>0,([zx,zy,zw,zh])=>{
      const x0=Math.max(0,bx+zx*bw),y0=Math.max(0,by+zy*bh),x1=Math.min(dims[0],bx+(zx+zw)*bw),y1=Math.min(dims[1],by+(zy+zh)*bh);
      return x1-x0>=1&&y1-y0>=1?[ox+x0*scale,oy+y0*scale,(x1-x0)*scale,(y1-y0)*scale]:null;
    });
  }
  function referencePlane() {
    if(!compositor?.geometry)return null;
    const scene=compositionScene();
    const board=current?.settings?.blackjackTables?.find(row=>row.tableId===selected.get('table'));
    // Geometry belongs to the mounted base table. A living table clip only
    // changes pixels; its own size never moves seats, bets or dealer cards.
    // An autoScale layout follows the dealer plane of the reference (idle)
    // clip instead, so talking/variant crops never move resting cards either.
    const asset=mountedAsset('table');
    if(board&&scene.show.table&&asset&&compositor.tableGeometry){
      return {...projectTableGamePlane(compositor.geometry(scene).dims,compositor.tableGeometry(scene,asset),
        {width:host.clientWidth,height:host.clientHeight},board,scene.layout),
        ...projectAnchorRects(board[scene.layout],compositionAnchorFrames(current.settings,scene.layout,asset,scene.headroom),{width:host.clientWidth,height:host.clientHeight},referenceFraming??undefined),tableId:board.tableId,
        sourcePlane:projectGamePlane(compositor.geometry(scene),{width:host.clientWidth,height:host.clientHeight},framing??undefined)};
    }
    const missing=Boolean(current?.settings?.blackjackTables?.length);
    return {...projectGamePlane(compositor.geometry(scene),{width:host.clientWidth,height:host.clientHeight},referenceFraming??undefined),
      ...(missing?{geometryWarning:'Bordet saknar egna kort- och insatsplatser. Justera det i Miljö.'}:{}),
      sourceAligned:!missing&&['scale','x','y'].every(name=>(referenceFraming?.[name]??(name==='scale'?1:0))===(framing?.[name]??(name==='scale'?1:0)))};
  }
  const actorFrame=document.createElement('canvas');
  let propCard=null,actorSource=null;
  let movingSpeech=null,unpatchedFrame=null;
  function setMovingSpeechLayer(layer) {
    if(layer!==null&&(!layer||typeof layer.paint!=='function'||typeof layer.close!=='function'))throw Error('Invalid moving speech layer');
    if(layer===movingSpeech)return;
    movingSpeech?.close();movingSpeech=null;
    // Cancellation/replanning also removes a mouth from a held dealer frame.
    if(unpatchedFrame){const context=actorFrame.getContext('2d');context.clearRect(0,0,actorFrame.width,actorFrame.height);context.drawImage(unpatchedFrame,0,0);actorFrame.src=`presented-frame-${++frameNumber}`;unpatchedFrame.width=unpatchedFrame.height=0;unpatchedFrame=null;paintHeld();}
    if(closed){layer?.close();return;}movingSpeech=layer;
  }
  function mountedAsset(role) {
    const node=mounts.get(role);if(!node)return null;
    const width=node.videoWidth||node.naturalWidth,height=node.videoHeight||node.naturalHeight;
    return width&&height?{el:node,width,height}:null;
  }
  function assets() {
    const map=new Map();
    for(const role of mounts.keys()){const asset=mountedAsset(role);if(asset)map.set(role,asset);}
    // The backdrop's copy stands in for the still, under the experience's effects (painted into the picture's pixels).
    // Without the canvas filter there is none: the still itself, as always.
    const still=map.get('background'),drawn=still?backdropPicture(still):null,soft=drawn!==still?drawn:null;if(soft)map.set('background',soft);
    if(experiencePlayer){
      const active=backgroundVisible&&experienceEnabled&&selected.get('background')===experiencePlayer.backgroundId&&!events.has('background');
      experiencePlayer.setRunning(active);
      if(selected.get('background')===experiencePlayer.backgroundId&&map.has('background')){
        map.set('background',experiencePlayer.paint(map.get('background'),view.performance?.now?.()??performance.now(),
          {active,reducedMotion:view.matchMedia?.('(prefers-reduced-motion: reduce)').matches??false}));
      }
    }
    // The picture itself goes with the copy (original): the compositor reads the dealer's grade from it, so she looks as she
    // does without the backdrop and the darker room stays darker than she is (compositor.js look).
    if(soft)map.set('background',{...map.get('background'),original:still});
    for(const [role,event]of events)if(event.loaded){const node=event.node;if(node.videoWidth&&node.videoHeight)map.set(role,{el:node,width:node.videoWidth,height:node.videoHeight});}
    return map;
  }
  function paintHeld() {
    if(!compositor||!key||!actorFrame.width||closed)return;
    const scene=compositionScene(true);
    scene.dealerAspect=16/9;
    // Her hands pass in front of the table only inside her own plane (compositor.js contourInSpan): the sides of a 16:9
    // Dealer kommer in / går ut clip, where her whole figure walks, stay behind the table.
    if(!fullScene)scene.handsSpan=dealerPlaneSpan(1920,1080,framing??undefined);
    if(propCard)scene.propCard=propCard;
    // A whole baked scene (fullScene) is opaque edge to edge: it stays under the cards and the front is cleared.
    compositor.render(scene,actorFrame,assets(),[],null,front?{front,inFront:!fullScene}:undefined);
    publishGrade(scene);
    placeZones(scene);
    const plane=referencePlane(),signature=JSON.stringify(plane);
    if(signature!==lastGeometry){lastGeometry=signature;for(const listener of geometryListeners)listener();}
  }
  function animate() {paintHeld();if(!closed&&key&&view.requestAnimationFrame)raf=view.requestAnimationFrame(animate);}
  function stopAnimation(){if(raf!==null)view.cancelAnimationFrame?.(raf);raf=null;}
  function stopLayerEvent(role,token) {
    const event=events.get(role);if(event?.token!==token)return;
    const {node,ready,ended,failed}=event;events.delete(role);
    node.removeEventListener?.('loadeddata',ready);node.removeEventListener?.('ended',ended);node.removeEventListener?.('error',failed);
    node.pause?.();compositor?.release?.(node);node.removeAttribute?.('src');node.load?.();node.remove();paintHeld();
  }
  function closePlayers(){for(const player of players.values())player.close();players.clear();}
  // Table rules are authored for the default table. Another selected table
  // (player choice or room override) keeps its player paused: no clip over it.
  const playbackAllowed=role=>role!=='table'||selected.get('table')===current?.table.default;
  function configureLayerPlayback(role) {
    players.get(role)?.close();players.delete(role);
    const policy=current?.[`${role}Playback`];if(!policy?.rules.length)return;
    const player=createBackgroundPlayback(policy,{...backgroundPlaybackOptions,role,
      onStart(rule,token){
        const asset=current.assets.find(row=>row.id===rule.assetId&&row.role===role&&current[role].allowed.includes(row.id));
        if(!asset||!asset.contentType.startsWith('video/')||!playbackAllowed(role))throw Error('Layer event unavailable');
        const node=document.createElement('video');
        node.className=`presentation-plane presentation-${role} presentation-${role}-event`;node.dataset.layerAsset=asset.id;node.setAttribute('aria-hidden','true');
        node.muted=true;node.loop=false;node.playsInline=true;node.preload='auto';
        node.style.visibility='hidden';
        const owns=()=>events.get(role)?.token===token&&events.get(role).node===node;
        const ended=()=>{if(owns())players.get(role)?.finish(token);},failed=()=>{if(owns())players.get(role)?.finish(token,'error');};
        const ready=()=>{if(!owns())return;node.removeEventListener('loadeddata',ready);
          Promise.resolve(node.play()).then(()=>{if(owns()){events.get(role).loaded=true;node.style.visibility=current.dealer.enabled?'hidden':'';paintHeld();}}).catch(failed);};
        events.set(role,{token,node,ready,ended,failed,loaded:false});
        // This load is deliberately absent from pending: an event clip can
        // never delay prepareClip, dealer speech, dealing or card reveal.
        node.addEventListener('loadeddata',ready,{once:true});node.addEventListener('ended',ended,{once:true});node.addEventListener('error',failed,{once:true});
        node.src=asset.src;host.append(node);node.load?.();if(node.readyState>=2)ready();
      },onStop:token=>stopLayerEvent(role,token)});
    players.set(role,player);
    if(backgroundVisible&&playbackAllowed(role))player.start();
  }
  function releaseLayer(role){
    cancelLoads.get(role)?.();cancelLoads.delete(role);pending.delete(role);deferred.delete(role);
    const node=mounts.get(role);if(!node)return;
    node.pause?.();compositor?.release?.(node);node.removeAttribute?.('src');if(node.tagName==='VIDEO')node.load?.();node.remove();mounts.delete(role);
  }
  // hold: the next film may wait for this layer (a scene's first mount); a choice made while the table plays never holds one.
  function render(role,id,{hold=true}={}) {
    releaseLayer(role);
    selected.set(role,id);
    if(!current||!current[role].enabled)return;
    const asset=current.assets.find(row=>row.id===id&&row.role===role);if(!asset)return;
    const video=asset.contentType.startsWith('video/'),node=document.createElement(video?'video':'img');
    node.className=`presentation-plane presentation-${role}`;node.dataset.layerAsset=asset.id;node.setAttribute('aria-hidden','true');
    // K04 (production: a 3.97 MB background film beside the dealer's 0.9 MB idle film): on a slow or unknown link the
    // background film loads nothing until the dealer's first frame; the compositor shows a dark surface until then.
    const defer=video&&role==='background'&&!dealerShown&&!fastLink(connection);
    if(video){node.muted=true;node.loop=true;node.playsInline=true;node.preload=defer?'none':'auto';node.autoplay=!defer&&(role!=='background'||backgroundVisible);}
    else node.alt='';
    // Independent source planes appear through the mandatory keyed dealer layer.
    if(node.style)node.style.visibility=current.dealer.enabled?'hidden':'';host.append(node);mounts.set(role,node);
    if(defer){deferredTimer??=setTimeout(releaseDeferred,DEFERRED_LAYER_MS);deferred.set(role,()=>{node.preload='auto';node.autoplay=backgroundVisible;load(role,node,asset,{hold:false});
      if(backgroundVisible)Promise.resolve(node.play?.()).catch(()=>{});});return;}
    load(role,node,asset,{hold});
  }
  // A detail is one still image per kind: no film waits for it, and it shows on the frame after it has loaded.
  function renderDetails(){
    for(const role of [...mounts.keys()])if(role.startsWith('detail:'))releaseLayer(role);
    for(const row of current.settings?.details??[]){
      const asset=current.assets.find(item=>item.id===row.assetId&&item.role==='detail');if(!asset)continue;
      const role=`detail:${row.kind}`,node=document.createElement('img');node.className='presentation-plane presentation-detail';node.dataset.layerAsset=asset.id;
      node.setAttribute('aria-hidden','true');node.alt='';if(node.style)node.style.visibility='hidden';host.append(node);mounts.set(role,node);load(role,node,asset,{hold:false});
    }
  }
  // hold: a film may wait (LAYER_WAIT_MS) for this layer. A deferred background never holds one.
  function load(role,node,asset,{hold}){
    node.src=asset.src;if(!node.addEventListener)return;
    const video=node.tagName==='VIDEO',type=video?'loadeddata':'load';
    if(video?node.readyState>=2:node.complete&&node.naturalWidth)return;
    let release,retries=0,retryTimer,deadline;
    const entry=new Promise(resolve=>{release=resolve;});
    const done=()=>{clearTimeout(deadline);deadline=undefined;if(pending.get(role)===entry)pending.delete(role);release();};
    const stop=()=>{clearTimeout(retryTimer);retryTimer=undefined;node.removeEventListener(type,loaded);node.removeEventListener('error',failed);
      if(cancelLoads.get(role)===cancel)cancelLoads.delete(role);};
    const cancel=()=>{stop();done();};
    // It shows on the next composed frame; a held dealer frame is repainted now.
    const loaded=()=>{cancel();paintHeld();};
    const failed=()=>{done();if(retries>=LAYER_RETRY_MS.length){stop();gaveUp(role);return;}
      clearTimeout(retryTimer);retryTimer=setTimeout(()=>{retryTimer=undefined;node.src=asset.src;},LAYER_RETRY_MS[retries++]);};
    node.addEventListener(type,loaded);node.addEventListener('error',failed);cancelLoads.set(role,cancel);
    if(hold){pending.set(role,entry);deadline=setTimeout(done,LAYER_DEADLINE_MS);}
  }
  // A chosen table whose picture never loads gives way to the scene's own table. Until then no table is drawn, never a
  // broken one. The app is told (onTableUnavailable) so it forgets the choice and returns to the scene's table between
  // rounds; without a listener the scene's table comes back at once.
  function gaveUp(role){
    const broken=selected.get('table'),fallback=current?.table.default;
    if(closed||role!=='table'||!fallback||broken===fallback)return;
    releaseLayer('table');paintHeld();
    if(tableListeners.size)for(const listener of [...tableListeners])listener(broken,fallback);else set('table',fallback);
  }
  // A film waits at most LAYER_WAIT_MS for its layers; one still loading then stops holding films.
  function layersSettled(){
    if(!pending.size)return Promise.resolve();
    return new Promise(resolve=>{
      let timer;const finish=()=>{clearTimeout(timer);resolve();};
      timer=setTimeout(()=>{pending.clear();finish();},LAYER_WAIT_MS);
      void Promise.all(pending.values()).then(finish);
    });
  }
  function set(role,id) {if(!closed&&current&&current[role].allowed.includes(id)){
    players.get(role)?.pause();
    if(role==='background'&&id!==selected.get('background'))panControl?.reset();
    render(role,id,{hold:false});paintHeld();if(backgroundVisible&&playbackAllowed(role))players.get(role)?.start();
  }}
  function replace(value) {
    if(closed)return;
    framePresented=false; // A lead hold never shows a frame from an earlier composition.
    setMovingSpeechLayer(null);
    closePlayers();
    if(experiencePlayer){compositor?.release?.(experiencePlayer.canvas);experiencePlayer.close();experiencePlayer=null;}
    panControl?.close();panControl=null;backgroundPan=null;for(const name of ['--scene-pan-x','--scene-pan-y'])host.style?.removeProperty?.(name);zoneButtons?.close();zoneButtons=null;
    ++preparation;current=validateComposition(value);markColourMatch();key=null;referenceFraming=null;lastGeometry='';stopAnimation();showFilm(false);
    if(current.backgroundExperience){
      experiencePlayer=createBackgroundExperience(document,current.backgroundExperience,current.assets);
      experiencePlayer.setMuted(experienceMuted);experiencePlayer.setAudioEnabled(experienceAudio);
      backgroundPan=activeBackgroundPan(current.backgroundExperience);
      // Host events only: a missing pointer API leaves a still background, never a failed composition.
      if(backgroundPan&&typeof host.addEventListener==='function'){
        panControl=createBackgroundPan(host,backgroundPan,{travelPixels:panTravelPixels,active:panApplies,onChange:repaintPan,
          reducedMotion:()=>view.matchMedia?.('(prefers-reduced-motion: reduce)').matches??false});
        if(compositor)panControl.keyboard(compositor.canvas);
      }
      if(experiencePlayer.zones().length&&typeof host.append==='function')zoneButtons=mountBackgroundZones(document,host,experiencePlayer,{onTrigger:repaintPan,uncovered:zoneUncovered});
    }
    for(const role of ['background','table'])render(role,current[role].default);
    renderDetails();
    host.dataset.dealerLayerEnabled=String(current.dealer.enabled);host.dataset.presentationClipMode='pending';
    for(const role of PLAYBACK_ROLES)configureLayerPlayback(role);
  }
  // sourceFit is the clip's measured placement on its reference plane. It moves
  // only the dealer's pixels; framing, the card plane and every landing stay.
  async function prepareClip(compositing,sourceFraming,{kind,sourceFit:fit}={}) {
    const revision=++preparation;stopAnimation();key=null;propCard=null;
    // kind 'scene' (Dealer kommer in / går ut): no key, framing or fit; the stored opaque compositing is not a dealer key.
    const scene=kind==='scene';
    framing=!scene&&sourceFraming?validateDealerFraming(sourceFraming):null;
    sourceFit=!scene&&fit?validateDealerSourceFit(fit):null;
    const nextKey=scene?{enabled:false,mode:'composite'}:clipCompositing(compositing);
    runtime??=loadRuntime();const {Compositor}=await runtime;
    if(closed||revision!==preparation)return false;
    await layersSettled();if(closed||revision!==preparation)return false;
    // The mode switch belongs to the preparation that survives: a superseded call never leaves the flag flipped.
    if(scene!==fullScene){fullScene=scene;actorFrame.width=actorFrame.height=0;framePresented=false;}
    if(!compositor){const canvas=document.createElement('canvas');canvas.className='presentation-composed-film';host.append(canvas);
      compositor=new Compositor(canvas,undefined,{alpha:dealerFront});panControl?.keyboard(canvas);
      if(dealerFront){front=document.createElement('canvas');front.className='presentation-dealer-front';front.setAttribute?.('aria-hidden','true');
        if(front.style)front.style.visibility='hidden';host.append(front);}}
    // Talking/variant crops must not make bets and resting cards jump.
    if(referenceFraming===null&&(kind===undefined||kind==='idle'))referenceFraming=framing??{scale:1,x:0,y:0};
    key=nextKey;
    // Publish the selected source framing before the card cursor binds to it.
    // A later resize still invalidates that exact binding.
    const plane=referencePlane(),signature=JSON.stringify(plane);
    if(signature!==lastGeometry){lastGeometry=signature;for(const listener of geometryListeners)listener();}
    return true;
  }
  // mediaTime: the presented frame's own time (requestVideoFrameCallback), so a
  // measured cut or lead hold applies to the exact source frame on screen.
  function renderFrame(video,presented,mediaTime) {
    if(closed)return false;
    if(!key||!compositor){host.dataset.presentationClipMode='unavailable';showFilm(false);throw Error('Dealer background removal unavailable');}
    if(!video.videoWidth||!video.videoHeight)throw Error('Dealer frame unavailable');
    const targetWidth=1920,targetHeight=1080;actorSource={width:video.videoWidth,height:video.videoHeight};
    if(actorFrame.width!==targetWidth||actorFrame.height!==targetHeight){actorFrame.width=targetWidth;actorFrame.height=targetHeight;}
    if(fullScene){
      // The whole scene edge to edge: no key, dealer plane, hold or moving mouth.
      drawFullSceneFrame(actorFrame.getContext('2d'),video,targetWidth,targetHeight);framePresented=true;
      actorFrame.src=`presented-frame-${++frameNumber}`;
      paintHeld();showFilm(true);host.dataset.presentationClipMode='full-scene';
      if(!dealerShown){dealerShown=true;releaseDeferred();}
      if(raf===null&&view.requestAnimationFrame)raf=view.requestAnimationFrame(animate);
      return true;
    }
    const sourceFrame=sourceFit?sourceFitFrame(sourceFit,Number.isFinite(mediaTime)?mediaTime:video.currentTime):0;
    // A measured lead is never presented: keep the previous presented frame.
    if(sourceFitHolds(sourceFit,sourceFrame)&&framePresented&&!movingSpeech){
      paintHeld();showFilm(true);host.dataset.presentationClipMode='green-screen';
      if(raf===null&&view.requestAnimationFrame)raf=view.requestAnimationFrame(animate);
      return true;
    }
    const context=actorFrame.getContext('2d');
    // Mouth pixels belong to the source dealer before framing, keying, table
    // occlusion and authoritative cards. No independent foreground overlay.
    const source=movingSpeech?.paint(video,presented)??video;
    if(source!==video){
      unpatchedFrame??=document.createElement('canvas');
      unpatchedFrame.width=targetWidth;unpatchedFrame.height=targetHeight;
      drawDealerFrame(unpatchedFrame.getContext('2d'),video,targetWidth,targetHeight,framing??undefined,false,sourceFit,sourceFrame);
    }else if(unpatchedFrame){unpatchedFrame.width=unpatchedFrame.height=0;unpatchedFrame=null;}
    drawDealerFrame(context,source,targetWidth,targetHeight,framing??undefined,false,sourceFit,sourceFrame);framePresented=true;
    actorFrame.src=`presented-frame-${++frameNumber}`;
    paintHeld();showFilm(true);host.dataset.presentationClipMode='green-screen';
    if(!dealerShown){dealerShown=true;releaseDeferred();}
    if(raf===null&&view.requestAnimationFrame)raf=view.requestAnimationFrame(animate);
    return true;
  }
  // The filmed card the game's own card stands in for, in the film's plane (local-card-overlay prop): its resting
  // rectangle and/or its four tracked corners (quad). It stays out of the dealer until the next clip is prepared, so the
  // held last frame does not bring it back.
  function setPropCard(value,plane,mediaTime) {
    if(!value||!plane||!actorSource||fullScene){propCard=null;return;}
    const frame=sourceFit?sourceFitFrame(sourceFit,mediaTime):0;
    propCard=filmRectOnFrame(value,plane,actorSource.width,actorSource.height,1920,1080,framing??undefined,sourceFit,frame);
  }
  if(current)replace(current);
  return {setBackground:id=>set('background',id),setTable:id=>set('table',id),replace,prepareClip,renderFrame,setPropCard,setMovingSpeechLayer,
    gameUi:()=>current?.settings?.[(compactQuery?.matches??host.clientWidth<=860)?'mobile':'desktop']?.gameUi,
    referencePlane,onGeometryChange(listener){geometryListeners.add(listener);return()=>geometryListeners.delete(listener);},
    // (brokenId, defaultId) when a chosen table's picture cannot be loaded (gaveUp).
    onTableUnavailable(listener){tableListeners.add(listener);return()=>tableListeners.delete(listener);},
    backgroundEvent:(eventId,eventKey)=>players.get('background')?.event(eventId,eventKey)??false,
    tableEvent:(eventId,eventKey)=>players.get('table')?.event(eventId,eventKey)??false,
    setBackgroundVisible(visible){backgroundVisible=Boolean(visible);
      if(!backgroundVisible)experiencePlayer?.setRunning(false);
      for(const [role,player] of players)if(backgroundVisible&&playbackAllowed(role))player.start();else player.pause();
      const base=mounts.get('background');if(base?.tagName==='VIDEO'){base.autoplay=backgroundVisible;
        if(backgroundVisible)Promise.resolve(base.play?.()).catch(()=>{});else base.pause?.();}},
    setBackgroundAudioEnabled(value){experienceAudio=Boolean(value);experiencePlayer?.setAudioEnabled(experienceAudio);},
    setBackgroundAudioMuted(value){experienceMuted=Boolean(value);experiencePlayer?.setMuted(experienceMuted);},
    // The felt takes this colour, keeping its own light and grain (compositor.js feltTone); null prints it as it is.
    setTableTone(value){feltColour=/^#[0-9a-f]{6}$/i.test(value??'')?value:null;paintHeld();},
    setColourMatch(value){colourMatch=value!==false;markColourMatch();paintHeld();},
    setBackgroundExperienceEnabled(value){experienceEnabled=Boolean(value);if(!experienceEnabled)experiencePlayer?.setRunning(false);paintHeld();},
    // Bakgrundens djup on or off (the option `backdrop`), from the next painted frame.
    setBackdrop(value){backdropOn=Boolean(value);repaintPan();},
    // Panorering's own look ({lookX, lookY}, background-pan.mjs) and whether it is on its way (moving); null without a pan.
    panView:()=>panControl?{...panControl.view(),moving:panControl.moving()}:null,
    hold:()=>{if(key)paintHeld();},
    dealerUnavailable:()=>{if(!closed)releaseDeferred();},
    close(){if(closed)return;closed=true;clearTimeout(deferredTimer);deferredTimer=undefined;setMovingSpeechLayer(null);geometryListeners.clear();tableListeners.clear();closePlayers();++preparation;stopAnimation();
      experiencePlayer?.close();experiencePlayer=null;panControl?.close();panControl=null;zoneButtons?.close();zoneButtons=null;backdropStill.close();for(const role of [...mounts.keys()])releaseLayer(role);compositor?.dispose();compositor?.canvas.remove();front?.remove();front=null;}};
}
