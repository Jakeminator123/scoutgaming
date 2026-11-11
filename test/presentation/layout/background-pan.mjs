import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {backgroundHeadroom,backgroundRect,backgroundTravel,clampLook,framedBackground,panDepth,panoramaExcess,sceneHeadroom,sceneShift,stageGeometry,tableRect,BACKGROUND_PAN_VERTICAL,SCENE_FRAME_ASPECT} from '../../../packages/presentation/compositor/geometry.js';
import {SCENE_STANDARD,SCENE_HEADROOM,backgroundFitsBand,wallInFrame,contactShadowStandard} from '../../../packages/presentation/contracts/scene-standard.mjs';
import {compositionAnchorFrames,projectAnchorRects} from '../../../packages/presentation/runtime/composition-anchors.mjs';
import {projectGamePlane} from '../../../packages/presentation/runtime/game-overlay-layout.mjs';
import {normalizeBackgroundAnimationProfile,backgroundAnimationReviewKey} from '../../../packages/presentation/contracts/background-animation-profile.mjs';
import {validateBackgroundExperience} from '../../../packages/presentation/contracts/background-experience.mjs';
import {BACKGROUND_PAN_DEFAULTS,normalizeBackgroundPan,activeBackgroundPan,backgroundPanFields,backgroundPanFromFields} from '../../../packages/presentation/contracts/background-pan.mjs';
import {createBackgroundPan,dragLook,PAN_DRAG_THRESHOLD_PX} from '../../../packages/presentation/runtime/background-pan.mjs';
import {createLayerComposition} from '../../../packages/presentation/runtime/presentation-composition.mjs';
import {desktopSceneStill} from '../../../packages/presentation/runtime/scene-still.mjs';
import {defaultBlackjackTableGeometry,defaultCompositionSettings,sceneForComposition} from '../../../packages/presentation/contracts/composition-settings.mjs';
import {layerAssetPath} from '../../../packages/presentation/contracts/layer-asset-contract.mjs';

const pan={enabled:true,rangeDesktop:.055,rangeMobile:.72,recenterMs:6000,zoom:1.14};
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const DIMS={desktop:[1920,1080],mobile:[1080,1920]};
const close=(a,b,message)=>assert.ok(Math.abs(a-b)<1e-6,`${message}: ${a} != ${b}`);
const covers=([x,y,w,h],[W,H])=>x<=1e-9&&y<=1e-9&&x+w>=W-1e-9&&y+h>=H-1e-9;

test('the look moves only the zoomed background, within the range, the vertical limit and the stage it must cover',()=>{
  for(const layout of ['desktop','mobile'])for(const asset of [{width:1672,height:941},{width:1920,height:1080},{width:3840,height:2160},{width:1080,height:1920}])
    for(const zoom of [1,1.14,1.3])for(const transform of [{scale:1,x:0,y:0},{scale:1.2,x:.04,y:-.03}]){
      const dims=DIMS[layout],scene={layout,backgroundFit:'cover',backgroundTransform:{[layout]:transform}},view={...pan,zoom},where=`${layout} ${asset.width}x${asset.height} zoom ${zoom}`;
      const rect=backgroundRect(scene,asset,dims,null),travel=backgroundTravel(rect,dims,layout,view);
      assert.ok(travel.x<=dims[0]*(layout==='mobile'?view.rangeMobile:view.rangeDesktop)+1e-9&&travel.y<=dims[1]*BACKGROUND_PAN_VERTICAL+1e-9,where);
      const centre=backgroundRect(scene,asset,dims,{pan:view,lookX:0,lookY:0});
      close(centre[2],rect[2]*zoom,`${where}: zoom`);close(centre[0]+centre[2]/2,dims[0]/2+(rect[0]+rect[2]/2-dims[0]/2)*zoom,`${where}: zoom around the stage centre`);
      for(const [lookX,lookY] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,-1],[3,-7]]){
        const moved=backgroundRect(scene,asset,dims,{pan:view,lookX,lookY});
        close(moved[0],centre[0]-clampLook(lookX)*travel.x,`${where}: x at ${lookX}`);close(moved[1],centre[1]-clampLook(lookY)*travel.y,`${where}: y at ${lookY}`);
        assert.deepEqual(moved.slice(2),centre.slice(2),`${where}: size`);
        if(covers(centre,dims))assert.ok(covers(moved,dims),`${where}: the stage stays covered at ${lookX},${lookY}`);
      }
    }
  // Palma Lounge's numbers: 5.5 % of the width on a computer, 72 % on a phone, 5.5 % vertically.
  for(const [layout,expected] of [['desktop',{x:105.6,y:59.4}],['mobile',{x:777.6,y:105.6}]]){
    const scene={layout,backgroundFit:'cover'},rect=backgroundRect(scene,{width:1672,height:941},DIMS[layout],null),travel=backgroundTravel(rect,DIMS[layout],layout,pan);
    close(travel.x,expected.x,layout);close(travel.y,expected.y,layout);
  }
  const scene={layout:'desktop',backgroundFit:'contain'},rect=backgroundRect(scene,{width:1080,height:1920},DIMS.desktop,null);
  assert.equal(backgroundTravel(rect,DIMS.desktop,'desktop',pan).x,0,'a contained background never moves across the side it does not cover');
  const covered=backgroundRect({layout:'desktop',backgroundFit:'cover'},{width:1672,height:941},DIMS.desktop,null);
  assert.deepEqual(backgroundTravel(covered,DIMS.desktop,'desktop',{...pan,rangeDesktop:0}),{x:0,y:59.4,lookAround:0},'a range of 0 keeps it sideways; the vertical limit is fixed');
});

// Panorama (Jakob 7 Nov 2026): a background wider than 16:9 pans across its whole extra width; the table plane follows the look-around alone.
test('a panorama is cut centred and pans across its whole extra width; the table plane follows only the look-around',()=>{
  const wide={width:3840,height:1080},tall={width:3840,height:1440},plain={width:1920,height:1080},framed={width:1920,height:1440};
  assert.equal(panoramaExcess([0,0,3840,1080]),960);assert.equal(panoramaExcess([0,0,1920,1080]),0);assert.equal(panoramaExcess([0,0,1920,1440]),0,'the 4:3 frame has none');
  const desktop={layout:'desktop',backgroundFit:'cover'},view={...pan,rangeDesktop:.09,zoom:1.2},deep={...view,depth:.6};
  // Cut centred like any cover fit: 960 scene units beyond the stage on each side, at the band's height.
  assert.deepEqual(backgroundRect(desktop,wide,DIMS.desktop,null),[-960,0,3840,1080]);
  const travel=backgroundTravel(backgroundRect(desktop,wide,DIMS.desktop,null),DIMS.desktop,'desktop',view),same=backgroundTravel(backgroundRect(desktop,plain,DIMS.desktop,null),DIMS.desktop,'desktop',view);
  close(same.x,172.8,'a 16:9 picture moves the pan share of the width');close(same.lookAround,same.x,'and that is its whole travel');
  close(travel.lookAround,172.8,'the panorama has the same look-around');close(travel.x,172.8+960*1.2,'plus its whole extra width, zoomed');
  close(travel.x,1344-19.2,'which brings the picture edge one percent past the stage edge');close(travel.y,same.y,'the height is not a panorama');
  const moved=backgroundRect(desktop,wide,DIMS.desktop,{pan:view,lookX:-1,lookY:0});close(moved[0],-19.2,'looking left shows the left end');assert.ok(covers(moved,DIMS.desktop));
  // The table plane follows the look-around by the depth, exactly as for a 16:9 scene: the room sweeps behind a table that keeps its place.
  const shift=sceneShift(desktop,wide,DIMS.desktop,{pan:deep,lookX:1,lookY:0});
  assert.deepEqual(shift,sceneShift(desktop,plain,DIMS.desktop,{pan:deep,lookX:1,lookY:0}));close(shift[0],-172.8*.6,'0.6 of the look-around');
  // A range of 0 leaves no look-around: the table stands still while the panorama still shows its extra width.
  const still=backgroundTravel(backgroundRect(desktop,wide,DIMS.desktop,null),DIMS.desktop,'desktop',{...view,rangeDesktop:0});
  assert.equal(still.lookAround,0);close(still.x,1152,'the extra width alone');assert.deepEqual(sceneShift(desktop,wide,DIMS.desktop,{pan:{...view,rangeDesktop:0},lookX:1,lookY:0}).map(Math.abs),[0,0]);
  // Phone: the same look-around as a 16:9 picture (72 %), plus the extra width at the phone's scale.
  const mobile={layout:'mobile',backgroundFit:'cover'},phone=backgroundTravel(backgroundRect(mobile,wide,DIMS.mobile,null),DIMS.mobile,'mobile',view),phonePlain=backgroundTravel(backgroundRect(mobile,plain,DIMS.mobile,null),DIMS.mobile,'mobile',view);
  close(phonePlain.x,777.6,'16:9 on a phone as before');close(phone.lookAround,777.6,'phone look-around');close(phone.x,777.6+(3840-1920)*(1920/1080)/2*1.2,'plus the extra width');
  // A taller panorama (3840 × 1440) is shown at the band's height, 2880 wide: a shorter pan and no room above the dealer.
  assert.deepEqual(backgroundRect(desktop,tall,DIMS.desktop,null),[-480,0,2880,1080]);assert.equal(backgroundHeadroom(tall,'desktop'),0);
  close(backgroundTravel(backgroundRect(desktop,tall,DIMS.desktop,null),DIMS.desktop,'desktop',view).x,172.8+480*1.2,'3840 × 1440');
  // 16:9 (also 4K) and the 4:3 frame have no extra width and move exactly as before, on both layouts.
  for(const asset of [plain,framed,{width:3840,height:2160},{width:1672,height:941}])for(const layout of ['desktop','mobile']){
    const t=backgroundTravel(backgroundRect({layout,backgroundFit:'cover'},asset,DIMS[layout],null),DIMS[layout],layout,view);close(t.x,t.lookAround,`${layout} ${asset.width}x${asset.height}`);
  }
  // Contained, the panorama already shows its whole width: only the zoom's room is left, as before.
  const contained=backgroundTravel(backgroundRect({layout:'desktop',backgroundFit:'contain'},wide,DIMS.desktop,null),DIMS.desktop,'desktop',view);close(contained.x,contained.lookAround,'contained');
  // Admin's rule (scene-standard.mjs): at least the band both ways, whatever the width.
  for(const asset of [plain,framed,wide,tall,{width:3840,height:2160}])assert.ok(backgroundFitsBand(asset),`${asset.width}x${asset.height} fits`);
  for(const asset of [{width:1774,height:887},{width:1280,height:720},{width:1920,height:1079},{width:1919,height:1080},{width:'1920',height:1080},null,undefined,{}])assert.ok(!backgroundFitsBand(asset),`${JSON.stringify(asset)} does not`);
});

test('without an enabled pan every caller keeps the previous rect; looks are clamped and NaN is the centre',()=>{
  const scene={layout:'desktop',backgroundFit:'cover'},asset={width:1672,height:941},plain=backgroundRect(scene,asset,DIMS.desktop);
  for(const view of [undefined,null,{lookX:1},{pan:{...pan,enabled:false},lookX:1},{pan:null,lookX:-1}])assert.deepEqual(backgroundRect(scene,asset,DIMS.desktop,view),plain);
  assert.deepEqual(backgroundRect({...scene,backgroundView:{pan,lookX:1,lookY:0}},asset,DIMS.desktop),backgroundRect(scene,asset,DIMS.desktop,{pan,lookX:1,lookY:0}),'the scene carries the view');
  for(const [value,expected] of [[2,1],[-2,-1],[.25,.25],[NaN,0],[Infinity,0],[undefined,0]])assert.equal(clampLook(value),expected);
  assert.deepEqual(dragLook({lookX:0,lookY:0},{x:-50,y:0},{x:100,y:40}),{lookX:.5,lookY:0},'dragging left looks right: the picture follows the finger');
  assert.deepEqual(dragLook({lookX:.9,lookY:0},{x:-5000,y:400},{x:100,y:0}),{lookX:1,lookY:-1},'never past the edge; no travel cannot divide by zero');
  const near=dragLook({lookX:0,lookY:0},{x:-100,y:0},{x:100,y:40}).lookX,far=dragLook({lookX:0,lookY:0},{x:-150,y:0},{x:100,y:40}).lookX;
  assert.ok(near>.7&&near<far&&far<1,`the edge is soft, not a stop: ${near}, ${far}`);
  for(const look of [.4,.8,.95])close(dragLook({lookX:look,lookY:0},{x:0,y:0},{x:100,y:40}).lookX,look,'a drag starts where the view is');
});

const source={assetVersion:id(9),sha256:'a'.repeat(64),width:1920,height:1080};
const profile=v=>({schemaVersion:v,source,quality:{target:'high'},playback:{enabled:true},
  zones:[{id:'lamp',label:'Lampan',rect:[0,0,1,1],...(v===3?{description:'Ett stilla ljus'}:{})}],
  effects:[{id:'glow',zoneId:'lamp',kind:'light-glow',enabled:true,intensity:.1,cycleSeconds:10,color:'#ffd8a1',clip:null}],
  ...(v>=2?{experience:{timeline:{durationSeconds:120,start:0,autoplay:false,loop:false},audio:[]}}:{})});
const withPan=(value=pan)=>{const next=profile(3);next.experience.pan=value;return next;};

test('profiles without pan normalize and review exactly as before; pan is version 3, exact and bounded',()=>{
  // SHA256 of the review keys on main before Panorering (89fbec758): unchanged old approvals.
  const before={1:'7263ffda2e64354bafd507eb52ee7f8dbfc80a253ec288a6b76cbab637584c62',2:'51a9b38ddc576ce0f74c9e9f4c05cc065e232e7e734d74c4890b8d6403cb6a95',3:'19c9480237195666c538c5110b249c2773c27693c284707e97c79406983a82bd'};
  for(const v of [1,2,3]){
    const value=profile(v),normalized=normalizeBackgroundAnimationProfile(value);
    assert.equal(createHash('sha256').update(backgroundAnimationReviewKey(value)).digest('hex'),before[v],`v${v}`);
    assert.equal(Object.hasOwn(normalized.experience??{},'pan'),false,`v${v}: no pan is invented`);
  }
  const normalized=normalizeBackgroundAnimationProfile(withPan());
  assert.deepEqual(normalized.experience.pan,pan);
  assert.notEqual(backgroundAnimationReviewKey(withPan()),backgroundAnimationReviewKey(profile(3)),'a profile that sets pan has its own review key');
  assert.notEqual(backgroundAnimationReviewKey(withPan()),backgroundAnimationReviewKey(withPan({...pan,rangeMobile:.5})));
  const v2=profile(2);v2.experience.pan=pan;assert.throws(()=>normalizeBackgroundAnimationProfile(v2),/profilversion 3/);
  for(const bad of [null,[],{},{...pan,extra:1},(({zoom,...rest})=>rest)(pan),{...pan,enabled:'ja'},{...pan,rangeDesktop:.21},{...pan,rangeDesktop:-.01},
    {...pan,rangeMobile:.81},{...pan,recenterMs:999},{...pan,recenterMs:500},{...pan,recenterMs:30001},{...pan,recenterMs:6000.5},{...pan,zoom:.99},{...pan,zoom:1.31},{...pan,zoom:NaN}])
    assert.throws(()=>normalizeBackgroundPan(bad),TypeError,JSON.stringify(bad));
  for(const good of [{...pan,recenterMs:0},{...pan,rangeDesktop:0,rangeMobile:.8,recenterMs:30000,zoom:1},{...pan,enabled:false,zoom:1.3,recenterMs:1000}])
    assert.deepEqual(normalizeBackgroundPan(good),good);
});

// value: the pan, or null for a version 3 profile without one.
function experienceFixture(value=pan){
  const asset={schemaVersion:1,id:id(1),role:'background',label:'Lounge',sha256:source.sha256,size:128,contentType:'image/webp',width:1920,height:1080};asset.pathname=layerAssetPath(asset);
  const sourceManifest={schemaVersion:1,standard:{id:'scoutgaming-media-v3',revision:1},kind:'background',assetVersion:source.assetVersion,sha256:source.sha256,size:128,contentType:'image/webp',width:1920,height:1080,binding:{sceneCanvas:{width:1920,height:1080}}};
  const experience={schemaVersion:1,versionId:id(3),backgroundId:asset.id,sourceManifest,profile:normalizeBackgroundAnimationProfile(value===null?profile(3):withPan(value)),media:[]};
  return {asset,experience};
}

test('the frozen experience fails closed on any unknown or changed pan field and exposes only an enabled pan',()=>{
  const {asset,experience}=experienceFixture();
  assert.deepEqual(validateBackgroundExperience(experience,{assets:[asset],allowed:[asset.id]}).profile.experience.pan,pan);
  for(const mutate of [value=>value.profile.experience.pan.drift=true,value=>value.profile.experience.pan.zoom=2,value=>{delete value.profile.experience.pan.recenterMs;},
    value=>value.profile.experience.pan=null,value=>{value.profile.schemaVersion=2;delete value.profile.zones[0].description;delete value.profile.effects[0].trigger;}]){
    const value=structuredClone(experience);mutate(value);assert.throws(()=>validateBackgroundExperience(value,{assets:[asset]}));
  }
  assert.equal(activeBackgroundPan(experience),experience.profile.experience.pan);
  assert.equal(activeBackgroundPan(experience,id(7)),null,'another background is not panned');
  assert.equal(activeBackgroundPan(experienceFixture({...pan,enabled:false}).experience),null);
  assert.equal(activeBackgroundPan(experienceFixture(null).experience),null);
  assert.equal(activeBackgroundPan(null),null);
});

test("Admin's three fields: percent and seconds in, exact pan out; first use starts from the defaults and zoom is kept",()=>{
  assert.deepEqual(backgroundPanFields(undefined),{enabled:false,desktopPercent:9,mobilePercent:72,recenterSeconds:6,zoom:1.2});
  assert.deepEqual(backgroundPanFromFields(undefined,{enabled:true}),{...BACKGROUND_PAN_DEFAULTS});
  const custom=backgroundPanFromFields({...pan,zoom:1.2},{desktopPercent:12.5,mobilePercent:40,recenterSeconds:0});
  assert.deepEqual(custom,{...pan,zoom:1.2,rangeDesktop:.125,rangeMobile:.4,recenterMs:0});
  assert.deepEqual(backgroundPanFields(custom),{enabled:true,desktopPercent:12.5,mobilePercent:40,recenterSeconds:0,zoom:1.2});
  assert.deepEqual(backgroundPanFromFields(custom,{enabled:false}),{...custom,enabled:false},'turning it off keeps the values');
  for(const fields of [{desktopPercent:21},{mobilePercent:81},{recenterSeconds:.5},{recenterSeconds:31},{desktopPercent:NaN}])
    assert.throws(()=>backgroundPanFromFields(pan,fields),TypeError,JSON.stringify(fields));
});

// A host with real listener bookkeeping, a manual clock, manual frames and manual timers.
function harness({recenterMs=pan.recenterMs,reduced=false,mouseLook=false,travel={x:100,y:40},active=()=>true}={}){
  const listeners=new Map(),captured=new Set(),looks=[];let time=0,serial=0;const frames=new Map(),timers=new Map();
  const host={style:{touchAction:'manipulation'},dataset:{},
    addEventListener(name,listener,capture){const key=name+(capture?':capture':'');listeners.set(key,[...(listeners.get(key)??[]),listener]);},
    removeEventListener(name,listener,capture){const key=name+(capture?':capture':'');listeners.set(key,(listeners.get(key)??[]).filter(row=>row!==listener));},
    setPointerCapture(id){captured.add(id);},releasePointerCapture(id){captured.delete(id);},
    getBoundingClientRect:()=>({left:0,top:0,width:800,height:450})};
  const control=createBackgroundPan(host,{...pan,recenterMs},{travelPixels:()=>travel,active,mouseLook,reducedMotion:()=>reduced,now:()=>time,
    requestFrame:callback=>{const token=++serial;frames.set(token,callback);return token;},cancelFrame:token=>frames.delete(token),
    setTimer:(callback,ms)=>{const token=++serial;timers.set(token,{callback,at:time+ms});return token;},clearTimer:token=>timers.delete(token),onChange:look=>looks.push(look)});
  const element=(closest=null)=>({closest:selector=>closest&&selector.split(',').some(part=>part.trim()===closest)?{}:null});
  const fire=(name,values={},capture=false)=>{
    const event={pointerId:1,isPrimary:true,pointerType:'touch',button:0,clientX:0,clientY:0,target:element(),defaultPrevented:false,stopped:false,
      preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.stopped=true;},...values};
    for(const listener of listeners.get(name+(capture?':capture':''))??[])listener(event);return event;};
  const advance=ms=>{const end=time+ms;
    for(;;){const due=[...timers].filter(([,row])=>row.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!due)break;time=Math.max(time,due[1].at);timers.delete(due[0]);due[1].callback();}
    while(time<end){time=Math.min(end,time+16);for(const [token,callback] of [...frames]){frames.delete(token);callback();}}};
  return {host,control,fire,advance,element,captured,looks,listeners,timers,frames,get time(){return time;}};
}

test('a press under the drag threshold stays a click; a longer drag moves the look, captures the pointer and swallows its own click',()=>{
  const h=harness();
  assert.equal(h.host.style.touchAction,'pan-y pinch-zoom');assert.equal(h.host.dataset.backgroundPan,'on');
  h.fire('pointerdown',{clientX:300,clientY:200});h.fire('pointermove',{clientX:300+PAN_DRAG_THRESHOLD_PX-1,clientY:200});h.fire('pointerup',{clientX:307,clientY:200});
  assert.deepEqual(h.control.view(),{lookX:0,lookY:0});assert.equal(h.captured.size,0);assert.equal(h.fire('click',{},true).defaultPrevented,false,'a tap is an ordinary click');
  h.fire('pointerdown',{clientX:300,clientY:200});h.fire('pointermove',{clientX:250,clientY:200});
  assert.deepEqual(h.control.view(),{lookX:.5,lookY:0},'50 px left of 100 px travel looks half right');assert.ok(h.captured.has(1));assert.equal(h.host.dataset.backgroundPanning,'true');
  h.fire('pointermove',{clientX:-90000,clientY:90000});assert.deepEqual(h.control.view(),{lookX:1,lookY:-1},'never past the edge');
  h.fire('pointermove',{pointerId:2,clientX:900,clientY:200});assert.deepEqual(h.control.view(),{lookX:1,lookY:-1},'another pointer does not steer');
  h.fire('pointerup',{clientX:-90000,clientY:90000});assert.equal(h.captured.size,0);assert.equal(h.host.dataset.backgroundPanning,undefined);
  const click=h.fire('click',{},true);assert.ok(click.defaultPrevented&&click.stopped,'the drag never clicks what lies under the finger');
  assert.equal(h.fire('click',{},true).defaultPrevented,false,'only that one click');
});

test('a touch drag fires no click: the next tap within the guard is still a click; a mouse drag swallows only its own click',()=>{
  const h=harness();
  h.fire('pointerdown',{clientX:300});h.fire('pointermove',{clientX:200});h.fire('pointerup',{clientX:200});
  // No click after the touch drag. The next tap, 100 ms later, is the player's own.
  h.advance(100);h.fire('pointerdown',{clientX:300});h.fire('pointerup',{clientX:301});
  assert.equal(h.fire('click',{},true).defaultPrevented,false,'the tap after a touch drag is not swallowed');
  h.fire('pointerdown',{pointerType:'mouse',clientX:300});h.fire('pointermove',{pointerType:'mouse',clientX:200});h.fire('pointerup',{pointerType:'mouse',clientX:200});
  assert.ok(h.fire('click',{},true).defaultPrevented,"the mouse drag's own click");
  assert.equal(h.fire('click',{},true).defaultPrevented,false);
});

test('a press catches the picture on its way home and a release sends it on; a press on a control leaves it going',()=>{
  const h=harness();h.fire('pointerdown');h.fire('pointermove',{clientX:-60});h.advance(200);h.fire('pointerup',{clientX:-60});
  h.advance(100);const caught=h.control.view().lookX;assert.ok(caught>0&&caught<.6,`on its way: ${caught}`);
  h.fire('pointerdown',{clientX:5});h.advance(3000);assert.equal(h.control.view().lookX,caught,'held under the finger');
  h.fire('pointerup',{clientX:5});h.advance(2000);assert.deepEqual(h.control.view(),{lookX:0,lookY:0},'and released it goes home');
  h.fire('pointerdown');h.fire('pointermove',{clientX:-60});h.advance(200);h.fire('pointerup',{clientX:-60});
  h.advance(50);h.fire('pointerdown',{target:h.element('button')});h.advance(2000);
  assert.deepEqual(h.control.view(),{lookX:0,lookY:0},'a press on a control does not catch it');h.fire('pointerup',{target:h.element('button')});
});

test('presses on controls, secondary buttons, other pointers and an inactive pan are never captured',()=>{
  for(const target of ['button','#hud-bottom','.spot','#chat','[data-no-pan]','input']){
    const h=harness();h.fire('pointerdown',{target:h.element(target)});h.fire('pointermove',{clientX:-200});
    assert.deepEqual(h.control.view(),{lookX:0,lookY:0},target);assert.equal(h.captured.size,0,target);
  }
  for(const values of [{pointerType:'mouse',button:2},{isPrimary:false}]){
    const h=harness();h.fire('pointerdown',values);h.fire('pointermove',{...values,clientX:-200});assert.deepEqual(h.control.view(),{lookX:0,lookY:0});
  }
  let on=false;const h=harness({active:()=>on});h.fire('pointerdown');h.fire('pointermove',{clientX:-200});assert.equal(h.captured.size,0,'inactive');
  on=true;h.fire('pointerdown');h.fire('pointermove',{clientX:-50});assert.equal(h.control.view().lookX,.5);
});

test('a released picture springs home at once, past the centre and back; 0 keeps it, reduced motion never moves it',()=>{
  const h=harness();h.fire('pointerdown');h.fire('pointermove',{clientX:-60});h.advance(200);h.fire('pointerup',{clientX:-60});
  assert.equal(h.control.view().lookX,.6,'no jump at the release');
  const seen=[];for(let at=0;at<1500;at+=16){h.advance(16);seen.push(h.control.view().lookX);}
  assert.ok(seen[0]>0&&seen[0]<.6,`moving from the first frame: ${seen[0]}`);
  assert.ok(Math.min(...seen)<-.01,`overshoots the centre: ${Math.min(...seen)}`);
  assert.ok(Math.min(...seen)>-.2,'by a little');
  h.advance(1500);assert.deepEqual(h.control.view(),{lookX:0,lookY:0});assert.equal(h.frames.size,0,'no frames once settled');
  // The release's speed carries on: a flick goes further out before it turns.
  const flick=harness();flick.fire('pointerdown');flick.fire('pointermove',{clientX:-10});flick.advance(16);flick.fire('pointermove',{clientX:-30});flick.advance(16);flick.fire('pointermove',{clientX:-50});flick.fire('pointerup',{clientX:-50});
  const out=[];for(let at=0;at<160;at+=16){flick.advance(16);out.push(flick.control.view().lookX);}
  assert.ok(Math.max(...out)>.5,`it keeps going: ${Math.max(...out)}`);
  // A finger that stopped has no speed to give.
  const still=harness();still.fire('pointerdown');still.fire('pointermove',{clientX:-50});still.advance(500);still.fire('pointerup',{clientX:-50});
  still.advance(16);assert.ok(still.control.view().lookX<.5,'it only comes back');
  const zero=harness({recenterMs:0});zero.fire('pointerdown');zero.fire('pointermove',{clientX:-60});zero.fire('pointerup');zero.advance(60000);
  assert.equal(zero.control.view().lookX,.6,'0 keeps the view where it was left');
  const reduced=harness({reduced:true,mouseLook:true});reduced.fire('pointerdown');reduced.fire('pointermove',{clientX:-60});reduced.fire('pointerup');
  assert.equal(reduced.control.view().lookX,.6,'dragging still works');reduced.advance(60000);assert.equal(reduced.control.view().lookX,.6,'no automatic recentring');
  assert.equal(reduced.timers.size,0);reduced.fire('pointermove',{pointerType:'mouse',clientX:0,clientY:0});assert.equal(reduced.control.view().lookX,.6,'no mouse look');
});

// Panorama (Jakob 7 Nov 2026): sideways the travel is many times the look-around (geometry.js panoramaExcess), and the look is
// the spring's unit, so the spring runs in time stretched by √(travel / look-around): the wide room glides home instead of whipping.
test('a panorama glides home: sideways the spring is stretched by the square root of travel over look-around; the height and a 16:9 picture are as before',()=>{
  const wide=harness({travel:{x:770,y:40,lookAround:100}}),plain=harness({travel:{x:100,y:40,lookAround:100}}),studio=harness({travel:{x:770,y:40}});
  // The same look, .6 both ways, released by a finger that had stopped, in all three.
  for(const [h,px] of [[wide,-462],[plain,-60],[studio,-462]]){
    h.fire('pointerdown');h.fire('pointermove',{clientX:px,clientY:-24});h.advance(500);h.fire('pointerup',{clientX:px,clientY:-24});
    close(h.control.view().lookX,.6,'the look at the release');close(h.control.view().lookY,.6,'and up');
  }
  const rows=[];for(let at=0;at<5000;at+=16){wide.advance(16);plain.advance(16);studio.advance(16);rows.push([wide.control.view(),plain.control.view(),studio.control.view()]);}
  const crossing=column=>rows.findIndex(row=>row[column].lookX<0)*16;
  assert.ok(crossing(1)>200&&crossing(1)<340,`a 16:9 picture crosses the centre after about 270 ms: ${crossing(1)}`);
  assert.ok(crossing(0)>2.4*crossing(1)&&crossing(0)<3.2*crossing(1),`the panorama after about √7.7 times that: ${crossing(0)} against ${crossing(1)}`);
  assert.equal(crossing(2),crossing(1),'a travel without lookAround (the video studio) springs as before');
  for(const [a,b] of rows.slice(0,60))close(a.lookY,b.lookY,'the height springs exactly as before');
  const lowest=Math.min(...rows.map(row=>row[0].lookX));assert.ok(lowest<-.01&&lowest>-.2,`the same small overshoot in looks: ${lowest}`);
  assert.deepEqual(rows.at(-1)[0],{lookX:0,lookY:0},'home');
  // A range of 0 leaves no look-around to compare with: the stretch is capped, and the picture still comes home.
  const alone=harness({travel:{x:1152,y:40,lookAround:0}});alone.fire('pointerdown');alone.fire('pointermove',{clientX:-691.2});alone.advance(500);alone.fire('pointerup',{clientX:-691.2});
  close(alone.control.view().lookX,.6,'the whole extra width alone');alone.advance(8000);assert.deepEqual(alone.control.view(),{lookX:0,lookY:0},'home within seconds');
  // The release cap follows the stretch: the same flick (to .3 of the look, faster than the cap) launches a panorama about
  // √7.7 times as far in pixels in the first frame, not 7.7 times as the unstretched cap would.
  const flick=travel=>{const h=harness({travel});h.fire('pointerdown');for(const share of [.1,.2,.3])h.fire('pointermove',{clientX:-share*travel.x});h.fire('pointerup',{clientX:-.3*travel.x});
    const start=h.control.view().lookX;close(start,.3,'released at .3');h.advance(16);return (h.control.view().lookX-start)*travel.x;};
  const plainPx=flick({x:100,y:40,lookAround:100}),widePx=flick({x:770,y:40,lookAround:100});
  assert.ok(plainPx>10&&plainPx<20,`a 16:9 picture is launched at the cap: ${plainPx} px in a frame`);
  assert.ok(widePx>plainPx*2.4&&widePx<plainPx*3.6,`the panorama about √7.7 times as far, not 7.7: ${widePx} against ${plainPx}`);
});

test('arrow keys and Home work on the focused film; mouse look is optional and leaves the centre on leave',()=>{
  const h=harness(),keys={attributes:{},listeners:{},setAttribute(name,value){this.attributes[name]=value;},removeAttribute(name){delete this.attributes[name];},
    addEventListener(name,listener){this.listeners[name]=listener;},removeEventListener(name){delete this.listeners[name];}};
  h.control.keyboard(keys);assert.equal(keys.attributes.tabindex,'0');assert.match(keys.attributes['aria-label'],/pil panorerar/);
  const press=(key,target=keys)=>{const event={key,target,prevented:false,preventDefault(){this.prevented=true;}};keys.listeners.keydown(event);return event;};
  assert.ok(press('ArrowRight').prevented);h.advance(1000);close(h.control.view().lookX,.3,'right');
  press('ArrowLeft');press('ArrowLeft');h.advance(1000);close(h.control.view().lookX,-.3,'left twice');
  assert.equal(press('ArrowRight',{}).prevented,false,'keys on a control inside are not ours');assert.equal(press('a').prevented,false);
  press('Home');h.advance(1000);assert.deepEqual(h.control.view(),{lookX:0,lookY:0});
  press('ArrowRight');h.advance(7000);assert.deepEqual(h.control.view(),{lookX:0,lookY:0},'a key step recentres too');
  h.control.keyboard(null);assert.deepEqual(keys.attributes,{});assert.equal(keys.listeners.keydown,undefined);
  const off=harness();off.fire('pointermove',{pointerType:'mouse',clientX:800,clientY:225});assert.equal(off.control.view().lookX,0,'mouse look is off by default');
  const mouse=harness({mouseLook:true});mouse.fire('pointermove',{pointerType:'mouse',clientX:800,clientY:225});mouse.advance(1000);close(mouse.control.view().lookX,1,'right edge');
  mouse.fire('pointermove',{pointerType:'mouse',clientX:0,clientY:225,target:mouse.element('button')});mouse.advance(1000);close(mouse.control.view().lookX,1,'not over controls');
  mouse.fire('pointerleave',{pointerType:'mouse'});mouse.advance(1000);assert.deepEqual(mouse.control.view(),{lookX:0,lookY:0});
});

// The browser test (shared-room-layout-browser.mjs, Panorering with Bakgrundens djup) waits on this instead of counting
// frames: without a GPU the scene draws one or two frames a second.
test('moving() is true while the look eases to its aim or springs home by itself, and false once it stands exactly there',()=>{
  const h=harness(),keys={listeners:{},setAttribute(){},removeAttribute(){},addEventListener(name,listener){this.listeners[name]=listener;},removeEventListener(){}};
  h.control.keyboard(keys);const press=key=>keys.listeners.keydown({key,target:keys,preventDefault(){}});
  const arrive=()=>{let frames=0;while(h.control.moving()&&frames<1000){h.advance(16);frames++;}return frames;};
  assert.equal(h.control.moving(),false,'at rest');
  press('ArrowRight');assert.equal(h.control.moving(),true,'easing to the key’s aim');
  assert.ok(arrive()>3);assert.deepEqual(h.control.view(),{lookX:.3,lookY:0},'then exactly at it');
  h.fire('pointerdown');h.fire('pointermove',{clientX:-60});assert.equal(h.control.moving(),false,'under the finger it moves only with the finger');
  h.advance(500);h.fire('pointerup',{clientX:-60});assert.equal(h.control.moving(),true,'released, it springs home');
  assert.ok(arrive()>20);assert.deepEqual(h.control.view(),{lookX:0,lookY:0},'then exactly home');assert.equal(h.frames.size,0);
  press('Home');assert.equal(h.control.moving(),false,'Home at home: nothing to do');
  h.fire('pointerdown');h.fire('pointermove',{clientX:-60});h.fire('pointerup',{clientX:-60});h.control.reset();assert.equal(h.control.moving(),false,'reset stops it');
});

test('reset centres at once and close restores the host and removes every listener',()=>{
  const h=harness();h.fire('pointerdown');h.fire('pointermove',{clientX:-100});h.control.reset();
  assert.deepEqual(h.control.view(),{lookX:0,lookY:0});assert.equal(h.host.dataset.backgroundPanning,undefined);
  h.fire('pointermove',{clientX:-300});assert.deepEqual(h.control.view(),{lookX:0,lookY:0},'the reset gesture is gone');
  h.control.close();h.control.close();
  assert.equal(h.host.style.touchAction,'manipulation');assert.equal(h.host.dataset.backgroundPan,undefined);
  assert.ok([...h.listeners.values()].every(rows=>rows.length===0));assert.equal(h.timers.size+h.frames.size,0);
});

function compositionFixture(value=pan){
  const {asset,experience}=experienceFixture(value),other={...asset,id:id(2),sha256:'c'.repeat(64)};other.pathname=layerAssetPath(other);
  const strip=({pathname,schemaVersion,...row})=>({...row,src:'/api/presentation/layers/demo/'+row.id});
  return {schemaVersion:1,background:{enabled:true,mode:'image',default:asset.id,allowed:[asset.id,other.id]},table:{enabled:false,default:null,allowed:[]},
    dealer:{enabled:true,compatibility:'per-clip'},settings:defaultCompositionSettings(),backgroundExperience:experience,assets:[strip(asset),strip(other)]};
}
function gameHost(){
  const listeners=new Map(),vars=new Map(),host={dataset:{},style:{setProperty:(name,value)=>vars.set(name,value),getPropertyValue:name=>vars.get(name)??'',removeProperty:name=>vars.delete(name)},clientWidth:1920,clientHeight:1080,append(){},getBoundingClientRect:()=>({left:0,top:0,width:1920,height:1080}),
    addEventListener(name,listener){listeners.set(name,[...(listeners.get(name)??[]),listener]);},removeEventListener(name,listener){listeners.set(name,(listeners.get(name)??[]).filter(row=>row!==listener));},
    setPointerCapture(){},releasePointerCapture(){}};
  const fire=(name,values)=>{for(const listener of listeners.get(name)??[])listener({pointerId:1,isPrimary:true,pointerType:'touch',button:0,clientX:0,clientY:0,target:{closest:()=>null},...values});};
  const element=tag=>({tagName:tag.toUpperCase(),dataset:{},style:{setProperty(){}},complete:true,naturalWidth:1920,naturalHeight:1080,width:0,height:0,attributes:{},
    setAttribute(name,value){this.attributes[name]=value;},removeAttribute(name){delete this.attributes[name];},remove(){},addEventListener(){},removeEventListener(){},
    getContext:()=>({clearRect(){},drawImage(){},setTransform(){},fillRect(){},save(){},restore(){},beginPath(){},rect(){},clip(){},translate(){},scale(){},createRadialGradient:()=>({addColorStop(){}}),fill(){},arc(){}})});
  const document={documentElement:{dataset:{}},querySelector:()=>host,createElement:element,addEventListener(){},removeEventListener(){},hidden:false,
    defaultView:{matchMedia:()=>({matches:false}),performance:{now:()=>0}}};
  return {host,document,fire,listeners};
}

test('in the game the painted scene gets the view: the reference plane stays, the seats and cards follow, full-scene clips and other backgrounds are not panned',async()=>{
  const g=gameHost(),renders=[];let painted=null;
  class SharedCompositor{constructor(canvas){this.canvas=canvas;}geometry(scene){return stageGeometry(scene);}tableGeometry(scene,image){return tableRect(scene,image,this.geometry(scene));}
    render(scene,_actor,assets){renders.push(structuredClone(scene));painted=assets.get('background');}dispose(){}release(){}}
  const descriptor=compositionFixture(),c=createLayerComposition(g.document,descriptor,{loadRuntime:async()=>({Compositor:SharedCompositor})});
  try{
    await c.prepareClip({mode:'green-screen',threshold:.23,softness:.15,despill:0},undefined,{kind:'idle'});
    assert.equal(g.host.dataset.backgroundPan,'on');assert.equal(g.host.style.touchAction,'pan-y pinch-zoom');
    c.renderFrame({videoWidth:1920,videoHeight:1080});
    assert.deepEqual(renders.at(-1).backgroundView,{lookX:0,lookY:0,pan});
    // The zones' light is painted into the background's own pixels, so the view moves the effects with the picture.
    assert.equal(painted.el.tagName,'CANVAS','the background drawn through the view is the experience canvas with its effects');
    const plane=JSON.stringify(c.referencePlane()),stage=JSON.stringify(renders.at(-1).stage);
    // Travel on a 1920 x 1080 host is 105.6 client px: a 52.8 px drag left looks half right.
    g.fire('pointerdown',{clientX:900});g.fire('pointermove',{clientX:847.2});
    c.renderFrame({videoWidth:1920,videoHeight:1080});
    close(renders.at(-1).backgroundView.lookX,.5,'drag');
    assert.equal(JSON.stringify(c.referencePlane()),plane,'cards, seats and table keep their plane');assert.equal(JSON.stringify(renders.at(-1).stage),stage);
    close(Number.parseFloat(g.host.style.getPropertyValue('--scene-pan-x')),-52.8,'the seats and cards go as far as the finger');
    g.fire('pointerup',{clientX:847.2});
    c.setBackground(id(2));c.renderFrame({videoWidth:1920,videoHeight:1080});
    assert.equal(renders.at(-1).backgroundView,undefined,'another background is not this experience');
    c.setBackground(id(1));c.renderFrame({videoWidth:1920,videoHeight:1080});
    assert.deepEqual(renders.at(-1).backgroundView,{lookX:0,lookY:0,pan},'back at the centre after a background change');
    await c.prepareClip({mode:'green-screen',threshold:.23,softness:.15,despill:0},undefined,{kind:'scene'});c.renderFrame({videoWidth:1920,videoHeight:1080});
    assert.equal(renders.at(-1).show.background,false);assert.equal(renders.at(-1).backgroundView,undefined,'a full-scene clip is not panned');
  }finally{c.close();}
  assert.equal(g.host.dataset.backgroundPan,undefined);assert.ok([...g.listeners.values()].every(rows=>rows.length===0));
  for(const value of [null,{...pan,enabled:false}]){
    const h=gameHost(),seen=[];
    class Quiet{constructor(canvas){this.canvas=canvas;}geometry(scene){return stageGeometry(scene);}render(scene){seen.push(scene);}dispose(){}release(){}}
    const quiet=createLayerComposition(h.document,compositionFixture(value),{loadRuntime:async()=>({Compositor:Quiet})});
    await quiet.prepareClip({mode:'green-screen',threshold:.23,softness:.15,despill:0},undefined,{kind:'idle'});quiet.renderFrame({videoWidth:1920,videoHeight:1080});
    assert.equal(seen.at(-1).backgroundView,undefined);assert.equal(h.listeners.size,0,'no pan, no listeners');quiet.close();
  }
});

// Bakgrundens djup (scene-standard.mjs backdrop; its own tests are in background-backdrop.mjs): the enlarged background has
// the width its zoom adds to move over, as a panorama has its extra width.
test('with the backdrop a drag moves the enlarged background as far as the finger and the table plane by the same look as before; the effects lie over the softened copy',async()=>{
  const run=async backdrop=>{
    const g=gameHost(),renders=[],drawn=[];let painted=null;
    // A 2D context with the canvas filter, which records what is drawn into each canvas.
    const make=g.document.createElement;g.document.createElement=tag=>{const node=make(tag);if(tag!=='canvas')return node;
      const context={...node.getContext(),filter:'none',fillStyle:'',drawImage(source){drawn.push([node,source]);}};node.getContext=()=>context;return node;};
    class SharedCompositor{constructor(canvas){this.canvas=canvas;}geometry(scene){return stageGeometry(scene);}tableGeometry(scene,image){return tableRect(scene,image,this.geometry(scene));}
      render(scene,_actor,assets){renders.push(structuredClone(scene));painted=assets.get('background');}dispose(){}release(){}}
    const c=createLayerComposition(g.document,compositionFixture(),{loadRuntime:async()=>({Compositor:SharedCompositor}),backdrop});
    try{
      await c.prepareClip({mode:'green-screen',threshold:.23,softness:.15,despill:0},undefined,{kind:'idle'});c.renderFrame({videoWidth:1920,videoHeight:1080});
      const rest=renders.at(-1),plane=JSON.stringify(c.referencePlane());
      g.fire('pointerdown',{clientX:900});g.fire('pointermove',{clientX:847.2});c.renderFrame({videoWidth:1920,videoHeight:1080});
      const scene=renders.at(-1),asset={width:1920,height:1080},look=scene.backgroundView.lookX;
      assert.equal(JSON.stringify(c.referencePlane()),plane,'cards, seats and table keep their plane');
      const result={rest,scene,look,painted,drawn,moved:backgroundRect(rest,asset,DIMS.desktop)[0]-backgroundRect(scene,asset,DIMS.desktop)[0],
        seats:Number.parseFloat(g.host.style.getPropertyValue('--scene-pan-x')),shift:sceneShift(scene,asset,DIMS.desktop)[0]};
      g.fire('pointerup',{clientX:847.2});return result;
    }finally{c.close();}
  };
  const plain=await run(false),deep=await run(true);
  assert.equal(plain.rest.backdrop,undefined);assert.deepEqual(deep.rest.backdrop,{zoom:1.3,anchorX:.5,anchorY:.75,sweep:1});
  // The fitted picture travels 105.6 px at a full look; the zoom adds 0.15 of the width (288 px) on each side, times the pan's 1.14.
  close(plain.look,.5,'52.8 px of 105.6');close(deep.look,52.8/(105.6+288*1.14),'52.8 px of the longer travel');
  close(plain.moved,52.8,'the background goes with the finger');close(deep.moved,52.8,'and so does the enlarged one');
  close(deep.shift,-deep.look*105.6,'the table plane: the same look-around as without the backdrop');close(deep.seats,deep.shift,'the seats and cards with it');
  close(plain.seats,-52.8,'without the backdrop as before');
  // The experience paints its effects into the picture's pixels: over the softened copy, which is made once.
  assert.equal(deep.painted.el.tagName,'CANVAS');assert.equal(plain.painted.el.tagName,'CANVAS');
  const base=rows=>rows.filter(([node])=>node===rows.at(-1)[0]).map(([,source])=>source.tagName),copies=deep.drawn.filter(([,source])=>source.tagName==='IMG');
  assert.deepEqual([...new Set(base(plain.drawn.filter(([node])=>node===plain.painted.el)))],['IMG'],'without it the effects lie over the picture');
  assert.deepEqual([...new Set(base(deep.drawn.filter(([node])=>node===deep.painted.el)))],['CANVAS'],'with it over the copy');
  assert.equal(copies.length,2,'the copy: the picture drawn into its padded canvas twice, once');
});

test('a look is one camera: the table, dealer and cards move exactly as far as the background, and the rest position is the plane',()=>{
  const scene={layout:'desktop',backgroundFit:'cover',backgroundTransform:{desktop:{scale:1,x:0,y:0}}},asset={width:1920,height:1080},dims=DIMS.desktop;
  const pan={enabled:true,rangeDesktop:.09,rangeMobile:.72,recenterMs:1000,zoom:1.2},at=(lookX,lookY=0)=>({pan,lookX,lookY});
  const rest=backgroundRect(scene,asset,dims,at(0));
  assert.deepEqual(sceneShift(scene,asset,dims,at(0)),[0,0],'at rest it stands on its reference plane');
  for(const look of [[1,0],[-1,0],[.5,-.5],[.25,1]]){
    const moved=backgroundRect(scene,asset,dims,at(...look)),[x,y]=sceneShift(scene,asset,dims,at(...look));
    close(x,moved[0]-rest[0],'sideways as far as the background');close(y,moved[1]-rest[1],'upwards and downwards too');
  }
  // The zoom leaves room for the whole travel, and the table its margin at rest: no rail is cut until the scene is dragged.
  close(sceneShift(scene,asset,dims,at(1))[0],-.09*1920,'the published range');
  assert.ok(rest[0]+.09*1920<=0&&rest[0]+rest[2]-.09*1920>=1920,'the background still covers the stage at full travel');
  assert.deepEqual(sceneShift(scene,asset,dims,null),[0,0]);assert.deepEqual(sceneShift(scene,null,dims,at(1)),[0,0],'no background, no look');
});

test('a scene still never looks aside: the pan zooms the background at the centre, table and dealer are unchanged',()=>{
  const composition=defaultCompositionSettings(),background={width:1672,height:941},table={width:2048,height:768};
  const plain=desktopSceneStill({composition,background,table,dealer:true}),zoomed=desktopSceneStill({composition,background,table,dealer:true,backgroundPan:pan});
  const scene=sceneForComposition(composition,'desktop');
  assert.deepEqual(zoomed.layers.find(row=>row.role==='background').rect,backgroundRect(scene,background,DIMS.desktop,{pan,lookX:0,lookY:0}));
  assert.notDeepEqual(zoomed.layers[0].rect,plain.layers[0].rect);
  assert.deepEqual(zoomed.layers.filter(row=>row.role!=='background'),plain.layers.filter(row=>row.role!=='background'));
  assert.deepEqual(desktopSceneStill({composition,background,table,backgroundPan:{...pan,enabled:false}}),desktopSceneStill({composition,background,table}));
  assert.deepEqual(desktopSceneStill({composition,background,table,backgroundPan:null}),desktopSceneStill({composition,background,table}));
});

// Djup (v56, Jakob 7 Nov 2026: bättre i 2.5D): the table plane follows the background by the pan's depth.
test('a pan may carry a depth 0–1; without it the table plane follows all the way, new pans start from the standard 0.6',()=>{
  for(const depth of [0,.6,1])assert.deepEqual(normalizeBackgroundPan({...pan,depth}),{...pan,depth});
  for(const depth of [-.01,1.01,NaN,'0.6',null])assert.throws(()=>normalizeBackgroundPan({...pan,depth}),TypeError,String(depth));
  assert.equal(Object.hasOwn(normalizeBackgroundPan(pan),'depth'),false,'no depth is invented');
  assert.equal(BACKGROUND_PAN_DEFAULTS,SCENE_STANDARD.pan);assert.equal(BACKGROUND_PAN_DEFAULTS.depth,.6);
  assert.equal(backgroundPanFromFields(undefined,{enabled:true}).depth,.6,'a pan turned on in Admin starts from the standard');
  assert.equal(Object.hasOwn(backgroundPanFromFields(pan,{desktopPercent:8}),'depth'),false,'an edited pan from before v56 stays without depth');
  assert.equal(backgroundPanFromFields({...pan,depth:.4},{enabled:false}).depth,.4,'and a depth is kept');
  assert.deepEqual(normalizeBackgroundAnimationProfile(withPan({...pan,depth:.6})).experience.pan,{...pan,depth:.6});
  assert.equal(panDepth(pan),1);assert.equal(panDepth({...pan,depth:.6}),.6);assert.equal(panDepth(null),1);
  const scene={layout:'desktop',backgroundFit:'cover'},asset={width:1920,height:1080},dims=DIMS.desktop;
  for(const look of [[1,0],[-.5,.5],[.25,-1]]){
    const full=sceneShift(scene,asset,dims,{pan,lookX:look[0],lookY:look[1]}),deep=sceneShift(scene,asset,dims,{pan:{...pan,depth:.6},lookX:look[0],lookY:look[1]});
    close(deep[0],full[0]*.6,'sideways at 0.6');close(deep[1],full[1]*.6,'upwards at 0.6');
    assert.deepEqual(backgroundRect(scene,asset,dims,{pan:{...pan,depth:.6},lookX:look[0],lookY:look[1]}),backgroundRect(scene,asset,dims,{pan,lookX:look[0],lookY:look[1]}),'the background moves as before');
  }
  assert.deepEqual(sceneShift(scene,asset,dims,{pan:{...pan,depth:0},lookX:1,lookY:0}).map(Math.abs),[0,0],'depth 0: only the background moves');
});

// Scenram (scene-standard.mjs): a 1920 × 1440 background has its band at the bottom and headroom above the dealer.
test('the scene standard: a 1920 × 1440 frame with the 16:9 band at its bottom, the wall, the booth in the picture and the depths',()=>{
  const {frame}=SCENE_STANDARD;
  assert.equal(frame.width/frame.height,SCENE_FRAME_ASPECT,'geometry.js repeats the frame shape');
  assert.deepEqual([frame.band.width,frame.band.height,frame.band.anchor,SCENE_HEADROOM],[1920,1080,'bottom',360]);
  assert.deepEqual(wallInFrame(),[760,420,1160,775]);assert.equal(SCENE_STANDARD.booth.layer,'background');
  assert.deepEqual(SCENE_STANDARD.depth,{background:1,booth:.8,table:.6,dealer:.6,details:.6,cards:.6});
  // Off by default until someone has seen it in the game: on, it changes every published scene at the next deploy.
  assert.equal(SCENE_STANDARD.contactShadow.enabled,false);assert.equal(contactShadowStandard(),null);
});
test('a framed background fills the band like a 16:9 one and the room above it; other shapes keep their old place',()=>{
  const framed={width:1920,height:1440},wide={width:1920,height:1080},square={width:1920,height:1920};
  assert.ok(framedBackground(framed)&&framedBackground({width:2880,height:2160}));assert.ok(!framedBackground(wide)&&!framedBackground(square)&&!framedBackground(null));
  const desktop={layout:'desktop',backgroundFit:'cover'},mobile={layout:'mobile',backgroundFit:'cover'};
  assert.deepEqual(backgroundRect(desktop,framed,[1920,1080],null),[0,-360,1920,1440],'without headroom its lower 1080 rows are the band');
  assert.deepEqual(backgroundRect(desktop,framed,[1920,1440],null),[0,0,1920,1440],'with all its headroom the whole picture');
  assert.deepEqual(backgroundRect(desktop,framed,[1920,1280],null),[0,-160,1920,1440]);
  for(const dims of [[1920,1080],[1920,1440]])assert.deepEqual(backgroundRect(desktop,{width:3840,height:2880},dims,null),backgroundRect(desktop,framed,dims,null),'only the shape counts');
  assert.deepEqual(backgroundRect(desktop,wide,[1920,1080],null),[0,0,1920,1080],'a 16:9 background exactly as before');
  assert.deepEqual(backgroundRect(desktop,square,[1920,1080],null),[0,-420,1920,1920],'a square one keeps its centring');
  const phone=backgroundRect(mobile,framed,[1080,1920],null);close(phone[1]+phone[3],1920,'phone: the bottom on the band bottom');close(phone[3],2560,'phone: its band covers the height');
  close(backgroundHeadroom(framed,'desktop'),360,'desktop room');close(backgroundHeadroom(framed,'mobile'),640,'phone room');
  assert.equal(backgroundHeadroom(wide,'desktop'),0);assert.equal(backgroundHeadroom(square,'mobile'),0);
  // The window decides how much of the room shows: 16:9 none, 3:2 200, 4:3 all of it, taller never more.
  assert.equal(sceneHeadroom('desktop',{width:1920,height:1080},framed),0);assert.equal(sceneHeadroom('desktop',{width:1440,height:960},framed),200);
  assert.equal(sceneHeadroom('desktop',{width:1440,height:1080},framed),360);assert.equal(sceneHeadroom('desktop',{width:1000,height:1000},framed),360);
  assert.equal(sceneHeadroom('desktop',{width:2560,height:1080},framed),0,'a wider window is letterboxed as before');
  assert.equal(sceneHeadroom('mobile',{width:390,height:844},framed),417);assert.equal(sceneHeadroom('desktop',{width:1440,height:1080},wide),0,'a 16:9 background has none');
  assert.equal(sceneHeadroom('desktop',{width:0,height:0},framed),0);
});
test('with headroom the band, the dealer, the table and every anchor keep their coordinates, only lower in a taller scene',()=>{
  const settings=defaultCompositionSettings(),table={width:2048,height:928};
  for(const layout of ['desktop','mobile']){
    const flat=sceneForComposition(settings,layout),tall={...flat,headroom:300},a=stageGeometry(flat),b=stageGeometry(tall);
    assert.deepEqual(b.dims,[a.dims[0],a.dims[1]+300]);assert.equal(b.s,a.s);assert.equal(b.x,a.x);assert.equal(b.y,a.y+300);
    const [tx,ty,tw,th]=tableRect(flat,table,a),[ux,uy,uw,uh]=tableRect(tall,table,b);
    [ux,uy-300,uw,uh].forEach((value,i)=>close(value,[tx,ty,tw,th][i],layout));
    const before=compositionAnchorFrames(settings,layout,table),after=compositionAnchorFrames(settings,layout,table,300);
    for(const part of ['table','dealer'])for(const key of ['x','y','width','height'])close(after[part][key]-(key==='y'?300:0),before[part][key],`${layout} ${part} ${key}`);
    assert.equal(after.scene.height,before.scene.height+300);
  }
  // A 4:3 window with all the headroom: the canvas fills it, and the band stands at its bottom, as wide as the window.
  const tall={...sceneForComposition(settings,'desktop'),headroom:360},g=stageGeometry(tall),viewport={width:1440,height:1080};
  const plane=projectGamePlane(g,viewport),flatPlane=projectGamePlane(stageGeometry(sceneForComposition(settings,'desktop')),{width:1440,height:810});
  close(plane.scale,flatPlane.scale,'the band at the window width');close(plane.y-270,flatPlane.y,'the band at the window bottom');close(plane.x,flatPlane.x,'x');
  const board=defaultBlackjackTableGeometry('11111111-1111-4111-8111-111111111111').desktop,rects=projectAnchorRects(board,compositionAnchorFrames(settings,'desktop',{width:2048,height:928},360),viewport);
  const flatRects=projectAnchorRects(board,compositionAnchorFrames(settings,'desktop',{width:2048,height:928}),{width:1440,height:810});
  close(rects.cardsRect.y-270,flatRects.cardsRect.y,'cards');close(rects.cardsRect.width,flatRects.cardsRect.width,'cards width');
  // Panned, a taller scene moves the same: the shift is the background's travel times the depth.
  const framed={width:1920,height:1440},view={pan:{...pan,depth:.6},lookX:1,lookY:1},shift=sceneShift(tall,framed,g.dims,view);
  const rest=backgroundRect(tall,framed,g.dims,{...view,lookX:0,lookY:0}),moved=backgroundRect(tall,framed,g.dims,view);
  close(shift[0],(moved[0]-rest[0])*.6,'x');close(shift[1],(moved[1]-rest[1])*.6,'y');
});
function plainComposition(){
  const asset={id:id(1),role:'background',label:'Bakgrund',contentType:'image/png',src:'/api/presentation/layers/demo/'+id(1)};
  return {schemaVersion:1,background:{enabled:true,mode:'image',default:asset.id,allowed:[asset.id]},table:{enabled:false,default:null,allowed:[]},
    dealer:{enabled:true,compatibility:'per-clip'},settings:defaultCompositionSettings(),assets:[asset]};
}
test('in the game a 4:3 window over a 1920 × 1440 background shows the room above the dealer; a 16:9 background or window none',async()=>{
  for(const [width,height,image,expected] of [[1440,1080,{width:1920,height:1440},360],[1920,1080,{width:1920,height:1440},0],[1440,1080,{width:1920,height:1080},0],[1440,960,{width:1920,height:1440},200]]){
    const g=gameHost(),renders=[];g.host.clientWidth=width;g.host.clientHeight=height;
    const make=g.document.createElement;g.document.createElement=tag=>Object.assign(make(tag),tag==='img'?{naturalWidth:image.width,naturalHeight:image.height}:{});
    class Recorder{constructor(canvas){this.canvas=canvas;}geometry(scene){return stageGeometry(scene);}tableGeometry(scene,asset){return tableRect(scene,asset,this.geometry(scene));}
      render(scene){renders.push(structuredClone(scene));}dispose(){}release(){}}
    const c=createLayerComposition(g.document,plainComposition(),{loadRuntime:async()=>({Compositor:Recorder})});
    try{
      await c.prepareClip({mode:'green-screen',threshold:.23,softness:.15,despill:0},undefined,{kind:'idle'});c.renderFrame({videoWidth:1920,videoHeight:1080});
      const where=`${width}x${height} over ${image.width}x${image.height}`,scene=renders.at(-1);
      assert.equal(scene.headroom,expected,where);
      assert.equal(scene.contactShadow,undefined,'the standard has the contact shadow off');
      // The seats' plane: the band as wide as the window when the room fills it, at the window's bottom.
      const plane=c.referencePlane(),band=projectGamePlane(stageGeometry({...scene,headroom:0}),{width,height:width*9/16});
      if(expected===360){close(plane.scale,band.scale,where);close(plane.y-(height-width*9/16),band.y,where);}
      await c.prepareClip({mode:'green-screen',threshold:.23,softness:.15,despill:0},undefined,{kind:'scene'});c.renderFrame({videoWidth:1920,videoHeight:1080});
      assert.equal(renders.at(-1).headroom,0,'a full-scene clip is 16:9');
    }finally{c.close();}
  }
});
