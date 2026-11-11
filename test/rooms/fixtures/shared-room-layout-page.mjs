// A built shared-table page in real Chrome for layout checks: the production HTML, view, controller,
// presentation layout and card overlay, fed snapshots directly. No socket, command, media or database runs here,
// so this proves where controls land and what covers them, not table rules or K04 media acceptance.
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join, sep, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateSync, crc32 } from 'node:zlib';
import { createHash } from 'node:crypto';
import { build } from '../../../apps/web/tools/player-ui-build.mjs';
import { decorateGameEntryHtml } from '../../../services/game/public/game-entry-contract.mjs';
import { withSharedRoomEntry } from '../../../services/game/shared-room/shared-room-entry.mjs';
import { defaultBlackjackAutoScale, defaultBlackjackTableGeometry } from '../../../packages/presentation/contracts/composition-settings.mjs';
import { normalizeBackgroundAnimationProfile } from '../../../packages/presentation/contracts/background-animation-profile.mjs';
import { MEDIA_STANDARD_V3 } from '../../../packages/presentation/contracts/media-standard-v3.mjs';
import { SCENE_STANDARD } from '../../../packages/presentation/contracts/scene-standard.mjs';

// ?plane=table: published table geometry with automatic landing, card size and chips in both formats, so the
// cards and the seats stand on the dealer's filmed boxes as on a table drawn after the landing template.
const tableGeometry = defaultBlackjackTableGeometry('00000000-0000-4000-8000-0000000000aa');
for (const format of ['mobile', 'desktop']) tableGeometry[format].autoScale = defaultBlackjackAutoScale();
// ?plane=low: the same table with its desktop boxes low on the felt across the dealer plane's width, where Kevin V3's
// landings put them in the production play test of 2026-11-05 (box 4's betting spot at [693,773,54,44] at 1440x900).
// The bottom controls then have no room below the seat row.
const lowTableGeometry = structuredClone(tableGeometry);
lowTableGeometry.desktop.autoScale = { landing: false, cardSize: true, chips: true };
lowTableGeometry.desktop.seats = lowTableGeometry.desktop.seats.map((seat, i) => ({ ...seat, card: { x: .01 + .98 * i / 6, y: .782 + Math.sin(Math.PI * i / 6) * .068 } }));
// Two production placements on Vera · Nordisk's wide table (6 Nov 2026). ?plane=j1h (dealer scale 0.741) sets its
// desktop row by explicit landings where the betting spots stood at 1920x1080 (rings about x 760-1160, y 710-790).
// ?plane=j3 is the chosen larger dealer as published: desktop dealer {scale 1.1, x 0, y 0.105256} on the filmed
// landings (cards about x 668-1252, the middle spot's lower edge near y 849). The HUD must not depend on either.
const PLACEMENT = { j1h: [.207, .793, .6107, .033] };
const placedRow = (x0, x1, y, arc) => { const geometry = structuredClone(tableGeometry);
  geometry.desktop.autoScale = { landing: false, cardSize: true, chips: true };
  geometry.desktop.seats = geometry.desktop.seats.map((seat, i) => ({ ...seat, card: { x: x0 + (x1 - x0) * i / 6, y: y + Math.sin(Math.PI * i / 6) * arc } }));
  return geometry; };
// ?plane=wide: a low row reaching far past the dealer plane on both sides (review of #1046, finding 1), so the bottom
// controls can neither stand below it nor step aside to both sides of it.
// ?plane=spread: J3 with its boxes spread over the wide table (adjust.spread).
const spreadGeometry = structuredClone(tableGeometry);
spreadGeometry.desktop.autoScale = { ...spreadGeometry.desktop.autoScale, adjust: { spread: 1.7 } };
// ?plane=v2: placering v2 (8 Nov 2026), Standard 2 and PAOW on bord A, Natt and Bläck: the measured table geometry of
// the published manifests (spread 1.7 on a computer, automatic landing, card size and chips in both formats) and the
// dealer {scale 1.1, y 0.103381} on a computer, {scale 1, y -0.007194} on a phone.
const v2Row = (pairs, card) => pairs.map(([x, y]) => ({ bet: { x, y }, card: { x, y: y - card } }));
const v2Geometry = { tableId: tableGeometry.tableId,
  desktop: { ...tableGeometry.desktop, cardWidth: .02, dealer: { x: .5, y: .317498 }, autoScale: { chips: true, landing: true, cardSize: true, adjust: { spread: 1.7 } },
    seats: v2Row([[.352581, .501815], [.401606, .539645], [.450632, .562343], [.5, .569909], [.549368, .562343], [.598394, .539645], [.647419, .501815]], .085959) },
  mobile: { ...tableGeometry.mobile, cardWidth: .021559, dealer: { x: .5, y: .299987 }, autoScale: { chips: true, landing: true, cardSize: true },
    seats: v2Row([[.460199, .499449], [.5, .505549], [.539801, .499449]], .071367) } };
// ?plane=phonelow: placement v2 with the phone's dealer far down, so the boxes reach into the phone's bottom sheet.
export const placementGeometries = { j1h: placedRow(...PLACEMENT.j1h), j3: tableGeometry, wide: placedRow(-.8, 1.8, .8, .03), spread: spreadGeometry, v2: v2Geometry, phonelow: v2Geometry };
const dealerTransforms = { j3: { scale: 1.1, x: 0, y: .105256 }, spread: { scale: 1.1, x: 0, y: .105256 }, v2: { scale: 1.1, x: 0, y: .103381 } };
const phoneTransforms = { v2: { scale: 1, x: 0, y: -.007194 }, phonelow: { scale: 1, x: 0, y: .3 } };

// ?plane=room: the app's own composition (shared-room-app.mjs asks for Bakgrundens djup), drawn by the real compositor
// from synthetic pictures: a 1920 × 1440 room whose upper third is the ceiling (red), a wall with thin light stripes
// (the blur's measure) and a floor; an opaque table; and a keyed dealer frame the page paints (a block on key green).
const roomBackgroundId = '00000000-0000-4000-8000-0000000000ac', roomTableId = '00000000-0000-4000-8000-0000000000ab';
const roomGeometry = { ...tableGeometry, tableId: roomTableId };
function png(width, height, colourAt) {
  const raw = Buffer.alloc((4 * width + 1) * height);
  for (let y = 0, at = 0; y < height; y++) { at++; for (let x = 0; x < width; x++, at += 4) { const [r, g, b] = colourAt(x, y); raw[at] = r; raw[at + 1] = g; raw[at + 2] = b; raw[at + 3] = 255; } }
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
// ?plane=pan: the same table and dealer over a still background with Panorering: the scene standard's pan, saved as a
// version 3 profile's experience.pan the way Admin saves it (?recenter=ms changes its recentring). The 1920 × 1440
// picture tells where it stands by its colour: red rises evenly from PAN_RAMP.red[0] at its left edge to [1] at its
// right, green from the top to the bottom, blue is even and high, so no part of it reads as the probe's felt, dealer or
// ceiling, or as an empty strip. A ramp stays a ramp through the blur and the dim, so a straight line through the film's
// columns gives how far the picture has moved to about a px. Each value is dithered before it is rounded (16 steps that
// sum to nothing over any 16 neighbouring rows or columns), so a column's mean keeps the ramp's fraction of a level: a
// phone's film spans only some 40 levels of red.
const panBackgroundId = '00000000-0000-4000-8000-0000000000ad';
export const PAN_RAMP = Object.freeze({ red: Object.freeze([20, 250]), green: Object.freeze([150, 240]), blue: 230 });
const ramp = ([from, to], at, size, across) => Math.round(from + (to - from) * at / (size - 1) + ((at * 7 + across * 13) % 16) / 16 - 15 / 32);
const roomPictures = new Map();
function roomPicture(id) {
  if (!roomPictures.has(id)) roomPictures.set(id, id === roomBackgroundId
    ? png(1920, 1440, (x, y) => y < 480 ? [200, 30, 30] : y >= 1200 ? [90, 60, 40] : x % 64 < 24 ? [120, 140, 200] : [40, 60, 120])
    : id === panBackgroundId ? png(1920, 1440, (x, y) => [ramp(PAN_RAMP.red, x, 1920, y), ramp(PAN_RAMP.green, y, 1440, x), PAN_RAMP.blue])
    : png(1024, 464, () => [31, 122, 77]));
  return roomPictures.get(id);
}
// The pan background's layer and its frozen experience, bound to the picture's exact bytes as a published scene binds them
// (a scene with an experience names every layer's bytes, so the table's too).
let panScene = null;
const fixtureLayer = (id, role, label, width, height) => { const bytes = roomPicture(id);
  return { id, role, label, contentType: 'image/png', src: `/api/presentation/layers/fixture/${id}`, sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length, width, height }; };
function panComposition() {
  if (panScene) return panScene;
  const background = fixtureLayer(panBackgroundId, 'background', 'Synthetic ramp', 1920, 1440), { sha256, size, width, height } = background;
  const source = { assetVersion: 'fixture-pan-1', sha256, width, height };
  const profile = normalizeBackgroundAnimationProfile({ schemaVersion: 3, source, quality: { target: 'high' }, playback: { enabled: true }, zones: [], effects: [],
    experience: { timeline: { durationSeconds: 120, start: 0, autoplay: false, loop: false }, audio: [], pan: { ...SCENE_STANDARD.pan } } });
  const sourceManifest = { schemaVersion: 1, standard: { ...MEDIA_STANDARD_V3 }, kind: 'background', assetVersion: source.assetVersion, sha256, size,
    contentType: 'image/png', width, height, binding: { sceneCanvas: { width: 1920, height: 1080 } } };
  panScene = { background, table: fixtureLayer(roomTableId, 'table', 'Synthetic table', 1024, 464),
    experience: { schemaVersion: 1, versionId: '00000000-0000-4000-8000-0000000000ae', backgroundId: panBackgroundId, sourceManifest, profile, media: [] } };
  return panScene;
}

export const roomId = 'layout-room', actorId = 'layout-alice';
const selection = { lane: 'layout-lane', dealer: 'paow', localDealer: 'paow', presentation: 'local', operator: 'fixture',
  packageRevision: 1, branding: {}, roomId, registeredDealers: [{ id: 'paow', label: 'PAOW' }] };
const pageScript = `
  const root=document.documentElement;delete root.dataset.sharedRoom;
  const {mountSharedRoomApp}=await import('/shared-room-app.mjs');
  const {mountSharedRoomPresentation}=await import('/shared-room-presentation.mjs');
  const {createLocalCardOverlay}=await import('/local-card-overlay.mjs');
  root.dataset.sharedRoom='1';
  const selection=${JSON.stringify(selection)};
  // sendDelay: milliseconds before a command's reply, so a test sees the pending state (every control closed) in frames.
  // cardOverlay: the table's card overlay, so a test can lay a round's cards as the film leaves them (window.fixture.cards).
  let restore,sendDelay=0,replyVersion=0,cardOverlay=null;const connection=new AbortController(),sent=[];
  class Player{dispose(){}}
  // ?plane=film: a composition plane without table geometry, the film contain-fitted to the scene (no Admin boxes).
  const search=new URLSearchParams(location.search),mode=search.get('plane'),plane=mode==='film';
  // ?plane=table: the composed canvas (1920x1080, a phone 1080x1920) contain-fitted to the scene, as the compositor
  // draws it; the dealer plane is that canvas's 1080x1920 stage, which places the cards and the seats.
  // A placement's desktop dealer transform ({scale, x, y} as in the composition settings) moves the dealer plane.
  const transforms=${JSON.stringify(dealerTransforms)},phoneTransforms=${JSON.stringify(phoneTransforms)};let transform=transforms[mode]??{scale:1,x:0,y:0};
  const stage=()=>{const scene=document.getElementById('scene').getBoundingClientRect(),phone=scene.width<scene.height,t=phone?phoneTransforms[mode]??{scale:1,x:0,y:0}:transform;
    const dims=phone?[1080,1920]:[1920,1080],fit=Math.min(scene.width/dims[0],scene.height/dims[1]),s=Math.min(dims[0]/1080,dims[1]/1920)*t.scale;
    return {layout:phone?'mobile':'desktop',x:(scene.width-dims[0]*fit)/2+((dims[0]-1080*s)/2+t.x*dims[0])*fit,y:(scene.height-dims[1]*fit)/2+((dims[1]-1920*s)/2+t.y*dims[1])*fit,scale:s*fit};};
  const geometries={table:${JSON.stringify(tableGeometry)},low:${JSON.stringify(lowTableGeometry)},...${JSON.stringify(placementGeometries)}};
  let tableGeometry=geometries[mode]??geometries.table;const geometryListeners=new Set();
  let composition=plane?{referencePlane(){const scene=document.getElementById('scene').getBoundingClientRect(),scale=Math.min(scene.width/1080,scene.height/1920);
      return{x:(scene.width-1080*scale)/2,y:(scene.height-1920*scale)/2,scale,sourceAligned:true};},onGeometryChange:()=>()=>{},setBackground(){},setTable(){},close(){}}
    :['table','low','j1h','j3','wide','spread','v2','phonelow'].includes(mode)?{referencePlane(){const {layout,...dealerPlane}=stage();
      return{tableGeometry,tableLayout:layout,tableId:tableGeometry.tableId,rect:{x:dealerPlane.x,y:dealerPlane.y,width:1080*dealerPlane.scale,height:1920*dealerPlane.scale},dealerPlane};},
      // A published placement can change under an open table (a table image or dealer plane that loads late): the
      // presentation then lays the seats out again without a new snapshot (window.fixture.placement).
      onGeometryChange:listener=>{geometryListeners.add(listener);return()=>geometryListeners.delete(listener);},setBackground(){},setTable(){},close(){}}:null;
  // Rotation coverage uses the real scene selector and reference plane. Only
  // drawing/media bytes are synthetic; stage/table geometry is production code.
  if(mode==='composed'){
    const {createLayerComposition}=await import('/packages/presentation/runtime/presentation-composition.mjs');
    const {defaultCompositionSettings}=await import('/packages/presentation/contracts/composition-settings.mjs');
    const {stageGeometry,tableRect}=await import('/packages/presentation/compositor/geometry.js');
    const settings=defaultCompositionSettings();settings.blackjackTables=[tableGeometry];
    const tableId=tableGeometry.tableId;
    class Compositor{constructor(canvas){this.canvas=canvas;}geometry(scene){return stageGeometry(scene);}
      tableGeometry(scene,image){return tableRect(scene,image,this.geometry(scene));}render(){}dispose(){}}
    composition=createLayerComposition(document,{schemaVersion:1,settings,dealer:{enabled:true,compatibility:'per-clip'},
      background:{enabled:false,mode:'baked',default:null,allowed:[]},table:{enabled:true,default:tableId,allowed:[tableId]},
      assets:[{id:tableId,role:'table',label:'Synthetic table',contentType:'image/png',src:'/api/presentation/layers/fixture/'+tableId}]},
      {loadRuntime:async()=>({Compositor})});
    await composition.prepareClip({mode:'alpha'},undefined,{kind:'idle'});
    const frame=document.createElement('canvas');frame.width=1080;frame.height=1920;frame.videoWidth=1080;frame.videoHeight=1920;
    composition.renderFrame(frame);
  }
  // ?plane=room: the published scene carries a still background and a table, and the app makes the composition itself.
  // ?plane=pan: the same over the ramp picture with its experience and pan (?recenter=ms: the pan's recentring).
  let room=null;
  if(mode==='room'||mode==='pan'){
    const {defaultCompositionSettings}=await import('/packages/presentation/contracts/composition-settings.mjs');
    const settings=defaultCompositionSettings();settings.blackjackTables=[${JSON.stringify(roomGeometry)}];
    const layer=(id,role,label)=>({id,role,label,contentType:'image/png',src:'/api/presentation/layers/fixture/'+id});
    const pan=mode==='pan'?await (await fetch('/fixture-pan.json')).json():null;
    if(pan&&search.has('recenter'))pan.experience.profile.experience.pan.recenterMs=Number(search.get('recenter'));
    const background=pan?.background??layer('${roomBackgroundId}','background','Synthetic room'),table=pan?.table??layer('${roomTableId}','table','Synthetic table');
    selection.composition={schemaVersion:1,settings,dealer:{enabled:true,compatibility:'per-clip'},
      background:{enabled:true,mode:'image',default:background.id,allowed:[background.id]},table:{enabled:true,default:table.id,allowed:[table.id]},
      assets:[background,table],...(pan?{backgroundExperience:pan.experience}:{})};
  }
  // The dealer's film for ?plane=room and ?plane=pan: one keyed frame, a block where the dealer stands on key green.
  const film=async()=>{
    const frame=document.createElement('canvas');frame.width=1920;frame.height=1080;frame.videoWidth=1920;frame.videoHeight=1080;
    const paint=frame.getContext('2d');paint.fillStyle='rgb(0,177,64)';paint.fillRect(0,0,1920,1080);paint.fillStyle='rgb(230,40,180)';paint.fillRect(760,180,400,820);
    await room.prepareClip({mode:'green-screen',threshold:.23,softness:.15,despill:0},undefined,{kind:'idle'});room.renderFrame(frame);
  };
  // What the scene shows, read from the composed film in the frame it was drawn in: where the table's felt, the dealer's
  // block and the ceiling are (boxes in canvas px, and how many px), on the film and on the dealer's front canvas, and
  // the wall at the scene's left side just below the table picture, clear of the dealer (mean of twelve rows per
  // column): its darkest tone and its sharpest step between neighbouring columns.
  const probe=()=>{
    room.hold();
    const read=canvas=>{if(!canvas||!canvas.width||!canvas.height)return null;const copy=document.createElement('canvas');copy.width=canvas.width;copy.height=canvas.height;
      const context=copy.getContext('2d',{willReadFrequently:true});context.drawImage(canvas,0,0);return {width:copy.width,height:copy.height,data:context.getImageData(0,0,copy.width,copy.height).data};};
    // The dealer's magenta block, also graded toward the room, but no blend of the ceiling's red and the wall's blue (the
    // blurred edge between them, inside the picture since the backdrop keeps a strip of the ceiling).
    const kinds={felt:(r,g,b)=>g>90&&r<80&&g-r>45&&g-b>20,dealer:(r,g,b)=>r>140&&b>100&&g<r*.4,ceiling:(r,g,b)=>r>130&&g<90&&b<90};
    const boxes=image=>{const out={};if(!image)return out;for(const name in kinds)out[name]={count:0,x0:image.width,y0:image.height,x1:-1,y1:-1};
      for(let y=0,i=0;y<image.height;y++)for(let x=0;x<image.width;x++,i+=4){if(image.data[i+3]<200)continue;const r=image.data[i],g=image.data[i+1],b=image.data[i+2];
        for(const name in kinds)if(kinds[name](r,g,b)){const box=out[name];box.count++;if(x<box.x0)box.x0=x;if(x>box.x1)box.x1=x;if(y<box.y0)box.y0=y;if(y>box.y1)box.y1=y;}}
      // The dealer's colour as she is graded: the mean of her block's middle (a quarter in from each side of its box, away
      // from her edge, which takes the colour of the room behind it).
      const dealer=out.dealer;
      if(dealer?.count){const sum=[0,0,0],x0=dealer.x0+(dealer.x1-dealer.x0)/4,x1=dealer.x1-(dealer.x1-dealer.x0)/4,y0=dealer.y0+(dealer.y1-dealer.y0)/4,y1=dealer.y1-(dealer.y1-dealer.y0)/4;let n=0;
        for(let y=Math.ceil(y0);y<=y1;y++)for(let x=Math.ceil(x0);x<=x1;x++){const i=4*(y*image.width+x);if(image.data[i+3]<200||!kinds.dealer(image.data[i],image.data[i+1],image.data[i+2]))continue;n++;for(let k=0;k<3;k++)sum[k]+=image.data[i+k];}
        dealer.colour=n?sum.map(v=>v/n):null;}
      return out;};
    const image=read(document.querySelector('canvas.presentation-composed-film')),front=read(document.querySelector('canvas.presentation-dealer-front'));
    const wall={dark:255,step:0},found=boxes(image);
    if(image&&found.felt.count){const top=Math.min(image.height-12,found.felt.y1+24),from=Math.round(image.width*.02),to=Math.round(image.width*.14);let last=null;
      for(let x=from;x<to;x++){let sum=0;for(let y=top;y<top+12;y++)sum+=image.data[4*(y*image.width+x)+2];const value=sum/12;
        wall.dark=Math.min(wall.dark,value);if(last!==null)wall.step=Math.max(wall.step,Math.abs(value-last));last=value;}}
    // ?plane=pan: a straight line (value = a + b × px) through the mean red of each column and through the mean green of
    // each row, both in the film's top rows (1–8 % of its height: the room above the dealer and the table); rms is how far
    // the means lie from it. And the film's four edge lines: how many of their px are empty (not opaque, or as dark as the
    // compositor's clear colour, which no part of the scene is).
    const line=(values,from)=>{let n=0,sx=0,sy=0,sxy=0,sxx=0;values.forEach((v,i)=>{const x=from+i;n++;sx+=x;sy+=v;sxy+=x*v;sxx+=x*x;});
      const b=(n*sxy-sx*sy)/(n*sxx-sx*sx),a=(sy-b*sx)/n;return {a,b,rms:Math.sqrt(values.reduce((s,v,i)=>s+(v-a-b*(from+i))**2,0)/n)};};
    let ramps=null,edges=null;
    if(image){
      const at=(x,y,c)=>image.data[4*(y*image.width+x)+c],y0=Math.round(image.height*.01),y1=Math.round(image.height*.08);
      const columns=[];for(let x=0;x<image.width;x++){let sum=0;for(let y=y0;y<y1;y++)sum+=at(x,y,0);columns.push(sum/(y1-y0));}
      const rows=[];for(let y=y0;y<y1;y++){let sum=0;for(let x=0;x<image.width;x++)sum+=at(x,y,1);rows.push(sum/image.width);}
      ramps={red:line(columns,0),green:line(rows,y0)};
      const empty=(x,y)=>at(x,y,3)<200||Math.max(at(x,y,0),at(x,y,1),at(x,y,2))<40?1:0;let left=0,right=0,top=0,bottom=0;
      for(let y=0;y<image.height;y++){left+=empty(0,y);right+=empty(image.width-1,y);}
      for(let x=0;x<image.width;x++){top+=empty(x,0);bottom+=empty(x,image.height-1);}
      edges={left,right,top,bottom};
    }
    return {size:image?[image.width,image.height]:null,film:found,front:boxes(front),wall,ramps,edges};
  };
  const app=await mountSharedRoomApp({
    fetchImpl:async url=>{const query=new URL(url,location.origin).searchParams;
      return Response.json({owner:'web',roomId:selection.roomId,configVersion:query.get('configVersion'),windowId:query.get('windowId'),
        presentationContext:{operatorSlug:selection.operator,roomId:selection.roomId,packageRevision:selection.packageRevision,dealerId:selection.dealer},selection});},
    createCommands:()=>({state:'idle',async send(intent){if(sendDelay>0)await new Promise(done=>setTimeout(done,sendDelay));sent.push(intent);return{status:'ok',result:{op:intent.op,version:replyVersion,...(intent.op==='pause'?{pausedUntil:0}:{})}};},retry(){},stop(){this.state='stopped';}}),
    createSocket:options=>{restore=options.restoreSnapshot;return{start(){},stop(){},reconnect(){},status:()=>({state:'running'})};},
    createPresentation:async options=>mountSharedRoomPresentation({...options,createComposition:mode==='room'||mode==='pan'?(...args)=>(room=options.createComposition(...args)):()=>composition,
      loadAdapters:async()=>[{PerformancePlayer:Player},{createLocalPresentation:async media=>({state(){},prepareSequence(){},present:async()=>true,close(){},start(){media.onIdle();}})},{createLocalCardOverlay:(...args)=>{const overlay=createLocalCardOverlay(...args);cardOverlay=overlay;
        // The last layout the presentation handed the cards (geometryWarning, filmed projection) for the tests.
        return {...overlay,setProjection(projection,...rest){if(window.fixture)window.fixture.projection=projection;return overlay.setProjection(projection,...rest);}};}}]})});
  // pan(): Panorering's own look and whether it is on its way (presentation-composition.mjs panView), for ?plane=pan.
  window.fixture={app,sent,stage,film,probe,backdrop:value=>room.setBackdrop(value),pan:()=>room?.panView()??null,cards:round=>cardOverlay?.restore(round),referencePlane:()=>(room??composition)?.referencePlane(),push:snapshot=>restore(snapshot,{signal:connection.signal,receivedAt:Date.now()}),delay:ms=>{sendDelay=ms;},replyVersion:version=>{replyVersion=version;},placement:name=>{tableGeometry=geometries[name];transform=transforms[name]??{scale:1,x:0,y:0};for(const listener of geometryListeners)listener();},ready:true};
`;

export function tableSnapshot({ version = 1, own = [], active = own.length > 0, others = {}, phase = 'bets', bets = {}, round = null, plan = null, settings = {}, currency = 'USD', lastSettlement = null } = {}) {
  const owners = Array.from({ length: 7 }, (_, i) => own.includes(i) ? actorId : others[i] ?? null);
  const players = [...(active ? [{ id: actorId, seats: [...own], ready: false, leaving: false }] : []),
    ...[...new Set(Object.values(others))].map(id => ({ id, seats: owners.flatMap((owner, i) => owner === id ? [i] : []), ready: false, leaving: false }))];
  return { contract: 'blackjack-table/1', roomId, version, presentationVer: 0, configVersion: 'layout-config', windowId: 'window-a',
    phase, roundId: phase === 'bets' ? null : 'round-a', turnSeq: 0, owners, seatGen: owners.map(owner => owner ? 1 : 0),
    bets: Array.from({ length: 7 }, (_, i) => ({ main: 0, pp: 0, tp: 0, ...bets[i] })), players, deadline: null, actionDeadline: null,
    plan, round, shoe: null, serverNow: Date.now(),
    settings: { configVersion: 'layout-config', language: 'sv', betMs: 20000, actionMs: 15000,
      limits: { min: 5, max: 2000, sideMax: 200 }, chips: [5, 10, 25, 50, 100, 500], refill: 1000, ...settings },
    me: { id: actorId, seats: [...own], memberGen: active ? 1 : 0, active, available: 1000, currency, pausedUntil: 0, insuranceDue: false, lastSettlement } };
}

// The production game page as the browser fixtures serve it: no external links, no Studio widget and
// /fixture.mjs in place of the real app. Each literal must be in the page; a silent miss would keep the
// widget or the real app in a test that still passes.
export function sharedRoomFixtureHtml(originalHtml, pageSelection) {
  let html = withSharedRoomEntry(decorateGameEntryHtml(originalHtml, pageSelection, { offline: true }), { enabled: true, selection: pageSelection })
    .replace(/<link\b[^>]*href="https?:\/\/[^>]*>/g, '');
  for (const [from, to] of [['src="/shared-room-app.mjs"', 'src="/fixture.mjs"']]) {
    if (!html.includes(from)) throw Error(`shared-room fixture page: the game page no longer contains ${from}`);
    html = html.replace(from, to);
  }
  return html;
}

// Serves one built page per call; close() stops the server, the browser and removes the temporary build.
export async function openLayoutFixture(browserModule, { channel } = {}) {
  const html = sharedRoomFixtureHtml(await readFile(new URL('../../../services/game/public/index.html', import.meta.url), 'utf8'), selection);
  const output = await mkdtemp(join(tmpdir(), 'croupier-shared-layout-'));
  const outputRoot = resolve(output);
  await build({ origin: 'http://127.0.0.1:1', local: true, frontendPreview: true, output: pathToFileURL(output + sep) });
  const unexpected = [];
  const server = createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
      if (pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(html); return; }
      if (pathname === '/fixture.mjs') { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(pageScript); return; }
      if (/\.(?:png|jpg|webp)$/.test(pathname)||pathname===`/api/presentation/layers/fixture/${tableGeometry.tableId}`) { res.writeHead(200, { 'content-type': 'image/png' }); res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64')); return; }
      // ?plane=room: the real compositor (as services/game/presentation/composition-runtime.mjs serves it) and its pictures.
      const runtime = /^\/composition-runtime\/(compositor|geometry)\.js$/.exec(pathname);
      if (runtime) { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end(await readFile(new URL(`../../../packages/presentation/compositor/${runtime[1]}.js`, import.meta.url))); return; }
      const picture = [roomBackgroundId, roomTableId, panBackgroundId].find(id => pathname === `/api/presentation/layers/fixture/${id}`);
      if (picture) { res.writeHead(200, { 'content-type': 'image/png' }); res.end(roomPicture(picture)); return; }
      if (pathname === '/fixture-pan.json') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(panComposition())); return; }
      const file = resolve(outputRoot, '.' + pathname);
      if (!file.startsWith(outputRoot + sep)) throw Error('Outside temporary layout fixture');
      const content = await readFile(file);
      res.writeHead(200, { 'content-type': ['.mjs', '.js'].includes(extname(file)) ? 'text/javascript' : extname(file) === '.css' ? 'text/css'
        : extname(file) === '.svg' ? 'image/svg+xml' : 'application/json' }); res.end(content);
    } catch (error) { unexpected.push({ path: req.url, error: error.code ?? error.message }); res.writeHead(404); res.end(); }
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const { chromium } = await import(pathToFileURL(browserModule).href);
  const browser = await chromium.launch({ headless: true, ...(channel ? { channel } : {}),
    args: ['--disable-background-networking', '--disable-component-update', '--disable-domain-reliability'] });
  const pageErrors = [];
  // params: more of the page's query (?recenter=ms for ?plane=pan); reducedMotion: 'reduce' for prefers-reduced-motion;
  // canvasFilter false: the page's 2D contexts have no `filter`, as Safari's (the backdrop then makes no copy).
  async function open(viewport, { plane = null, params = {}, reducedMotion = null, canvasFilter = true } = {}) {
    const context = await browser.newContext({ viewport, isMobile: viewport.width < 860, hasTouch: viewport.width < 860, serviceWorkers: 'block',
      ...(reducedMotion ? { reducedMotion } : {}) });
    context.setDefaultTimeout(7000);
    if (!canvasFilter) await context.addInitScript(() => { delete CanvasRenderingContext2D.prototype.filter; });
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue()
      : (unexpected.push({ external: route.request().url() }), route.abort('blockedbyclient')));
    const page = await context.newPage();
    page.on('pageerror', error => pageErrors.push(error.message));
    const query = new URLSearchParams({ ...(plane ? { plane } : {}), ...params }).toString();
    await page.goto(origin + (query ? `/?${query}` : '')); await page.waitForFunction(() => window.fixture?.ready);
    return { page, context,
      // Replies to commands wait this long from now on (0 answers at once).
      delay: ms => page.evaluate(value => window.fixture.delay(value), ms),
      replyVersion: version => page.evaluate(value => window.fixture.replyVersion(value), version),
      async show(snapshot) {
        await page.evaluate(value => window.fixture.push(value), snapshot);
        await page.waitForFunction(version => window.fixture.app.controller.state.snapshot?.version === version
          && window.fixture.app.controller.state.connected, snapshot.version);
        // Two frames: the view lays out after its render and again on the presentation's first frame.
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
        // A button that came to a place where another stood takes presses again after 400 ms (shared-room-view.mjs
        // settle); the tests click and measure the table at rest.
        await page.waitForFunction(() => !document.querySelector('#hud-bottom [data-settling]'));
      } };
  }
  return { open, unexpected, pageErrors,
    async close() { await browser.close(); await new Promise(done => server.close(done)); server.closeAllConnections?.();
      if (outputRoot.startsWith(resolve(tmpdir()) + sep)) await rm(outputRoot, { recursive: true, force: true }); } };
}

// Every visible control must be the topmost element at its own centre, no two controls may overlap, the status line
// may cover none of them and no bottom control covers a box. Returns readable findings, empty when the layout holds.
export function measureLayout() {
  const shown = node => { for (let el = node; el; el = el.parentElement) { const style = getComputedStyle(el);
    if (el.hidden || style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false; } return true; };
  const name = node => node.getAttribute('aria-label') || node.textContent.trim().replace(/\s+/g, ' ') || node.id || node.tagName;
  const controls = [...document.querySelectorAll('#scene button, #scene select, #scene summary, #scene a[href], #dealer-picker a[href]')]
    .filter(node => shown(node)).map(node => ({ node, rect: node.getBoundingClientRect(), label: name(node) }))
    .filter(item => item.rect.width > 0 && item.rect.height > 0);
  const findings = [];
  const inside = rect => rect.left >= -0.5 && rect.top >= -0.5 && rect.right <= innerWidth + 0.5 && rect.bottom <= innerHeight + 0.5;
  for (const { node, rect, label } of controls) {
    if (!inside(rect)) { findings.push(`${label}: utanför skärmen`); continue; }
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    if (hit !== node && !node.contains(hit)) findings.push(`${label}: täckt av ${hit ? name(hit.closest('button,select,a,[id]') ?? hit) : 'inget'}`);
    // The table's own controls (seats, seat bar, dock, action zone) keep 44 px touch targets; on a phone (the HUD's
    // 860 px query, standing or lying) a betting spot is a finger wide too, not only a finger high.
    if (rect.height < 43.5 && node.closest('#seats,#shared-room-controls,#shared-room-dock,#shared-room-actions,#shared-room-connection')) findings.push(`${label}: ${Math.round(rect.height)} px hög`);
    if (rect.width < 43.5 && innerWidth <= 860 && node.closest('#seats')) findings.push(`${label}: ${Math.round(rect.width)} px bred`);
  }
  const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  for (let i = 0; i < controls.length; i++) for (let j = i + 1; j < controls.length; j++)
    if (!controls[i].node.contains(controls[j].node) && !controls[j].node.contains(controls[i].node) && overlap(controls[i].rect, controls[j].rect))
      findings.push(`${controls[i].label} överlappar ${controls[j].label}`);
  const banner = document.getElementById('banner');
  if (banner && shown(banner)) for (const { rect, label } of controls) if (overlap(banner.getBoundingClientRect(), rect)) findings.push(`statusraden täcker ${label}`);
  // The bottom controls (status line, Nästa runda, wallet, chips, table buttons, dock, decisions) cover no visible part
  // of a box: its betting spot, number and state, cards or hand total, wherever the placement put them.
  const visible = selector => [...document.querySelectorAll(selector)].filter(node => shown(node))
    .map(node => ({ node, rect: node.getBoundingClientRect() })).filter(item => item.rect.width > 0 && item.rect.height > 0);
  const hud = visible('#hud-bottom button, #hud-bottom select, #hud-bottom summary, #banner, #wallet, #shared-room-timer');
  const boxes = visible('#seats .seat:not([hidden]) :is(.seat-shared-join, .seat-shared-number, .seat-shared-state), #local-card-overlay .playing-card, #local-card-overlay .card-totals [data-seat]');
  const parts = { 'seat-shared-join': 'insatsring', 'seat-shared-number': 'nummer', 'seat-shared-state': 'status' };
  const part = node => node.closest('.seat') ? `ruta ${Number(node.closest('.seat').dataset.seat) + 1} ${parts[[...node.classList].find(c => parts[c])]}`
    : node.matches('.playing-card') ? 'kort' : `summa ${node.dataset.seat}`;
  const bar = node => ({ banner: 'statusraden', wallet: 'saldoraden', 'shared-room-timer': 'tiden' })[node.id] ?? name(node);
  for (const item of hud) for (const box of boxes) if (!item.node.contains(box.node) && overlap(item.rect, box.rect))
    findings.push(`${bar(item.node)} täcker ${part(box.node)}`);
  if (document.documentElement.scrollWidth > innerWidth + 0.5) findings.push(`vågrät scroll: ${document.documentElement.scrollWidth} > ${innerWidth}`);
  return findings;
}
