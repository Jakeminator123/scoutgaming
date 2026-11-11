// Bakgrundens djup (Jakob 11 Nov 2026): the shared table draws a still background enlarged, lifted so that the ceiling is
// outside the picture, softened and a little darker (scene-standard.mjs SCENE_STANDARD.backdrop). These tests hold which
// window of the picture shows at each format and look, that nothing but the background reads the backdrop, and that the
// softened copy is made once per picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import {backdropRect,backgroundRect,backgroundTravel,sceneHeadroom,sceneShift,sceneTravel,stageGeometry,tableRect} from '../../../packages/presentation/compositor/geometry.js';
import {SCENE_STANDARD} from '../../../packages/presentation/contracts/scene-standard.mjs';
import {BACKDROP,backdropGeometry,backdropSigma,blurPixels,boxWidths,createBackdropStill} from '../../../packages/presentation/runtime/background-backdrop.mjs';
import {createLayerComposition} from '../../../packages/presentation/runtime/presentation-composition.mjs';
import {defaultBlackjackTableGeometry,defaultCompositionSettings,sceneForComposition} from '../../../packages/presentation/contracts/composition-settings.mjs';

const close=(a,b,message,tolerance=1e-6)=>assert.ok(Math.abs(a-b)<tolerance,`${message}: ${a} != ${b}`);
const covers=([x,y,w,h],[W,H])=>x<=1e-9&&y<=1e-9&&x+w>=W-1e-9&&y+h>=H-1e-9;
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const backdrop=backdropGeometry(),framed={width:1920,height:1440},wide={width:1920,height:1080};
// The part of the picture a scene of `dims` shows, in fractions of the picture: [left, top, right, bottom].
const shown=([x,y,w,h],[W,H])=>[-x/w,-y/h,(W-x)/w,(H-y)/h];
const scene=(layout,viewport,asset)=>({layout,headroom:sceneHeadroom(layout,viewport,asset)});
// The scene's size in scene units: the band and the room above it.
const sizeOf=value=>stageGeometry({stage:{desktop:{scale:1,x:0,y:0},mobile:{scale:1,x:0,y:0}},...value}).dims;
const pan={enabled:true,rangeDesktop:.09,rangeMobile:.72,recenterMs:6000,zoom:1.2,depth:.6};

test('the standard: enlarged by half about the middle of the picture’s bottom edge, softened 6 px, darkened a tenth, the whole added width to look into',()=>{
  assert.deepEqual(SCENE_STANDARD.backdrop,{zoom:1.5,anchorX:.5,anchorY:1,blur:6,dim:.1,sweep:1});
  assert.equal(BACKDROP,SCENE_STANDARD.backdrop,'one place for the values');
  assert.deepEqual(backdropGeometry(),{zoom:1.5,anchorX:.5,anchorY:1,sweep:1},'the scene carries the enlargement alone');
});

test('which window of the background shows: the middle two thirds of the width and the lower part, the ceiling outside, in every format',()=>{
  const rows=[
    // Jakob's picture (the lead's test, a window close to 4:3): x 320, y 480, 1280 × 960 of the 1920 × 1440 frame.
    ['desktop',{width:1440,height:1087},framed,[1/6,1/3,5/6,1]],
    ['desktop',{width:1440,height:900},framed,[1/6,1-1200/2160,5/6,1]],
    ['desktop',{width:1920,height:1080},framed,[1/6,.5,5/6,1]],
    ['desktop',{width:1920,height:1080},wide,[1/6,1/3,5/6,1]],
    ['desktop',{width:1440,height:900},wide,[1/6,1/3,5/6,1]],
    ['mobile',{width:390,height:844},framed,[.5-540/5120,1-2337/3840,.5+540/5120,1]],
    ['mobile',{width:390,height:844},wide,[.5-540/5120,1/3,.5+540/5120,1]],
    ['desktop',{width:1920,height:1080},{width:3840,height:2880},[1/6,.5,5/6,1]],
  ];
  for(const [layout,viewport,asset,expected] of rows){
    const where=`${layout} ${viewport.width}x${viewport.height} over ${asset.width}x${asset.height}`;
    const plain=scene(layout,viewport,asset),deep={...plain,backdrop},dims=sizeOf(deep);
    const before=backgroundRect(plain,asset,dims,null),rect=backgroundRect(deep,asset,dims,null),window=shown(rect,dims);
    window.forEach((value,i)=>close(value,expected[i],`${where} window ${i}`));
    assert.ok(covers(rect,dims),`${where}: the enlarged picture covers the scene`);
    close(rect[2],before[2]*1.5,`${where}: half as wide again`);close(rect[1]+rect[3],before[1]+before[3],`${where}: its bottom edge stays`);
    close(rect[0]+rect[2]/2,before[0]+before[2]/2,`${where}: its middle stays`);
    assert.ok(window[1]>=shown(before,dims)[1]+1/6-1e-9,`${where}: at least a sixth more of the top is outside`);
  }
  // The frame's upper third, where the ceiling and its lamps are, is outside whenever the window shows the band or more.
  for(const viewport of [{width:1440,height:1080},{width:1440,height:900},{width:1920,height:1080},{width:2560,height:1080}]){
    const value={...scene('desktop',viewport,framed),backdrop},dims=sizeOf(value);
    assert.ok(shown(backgroundRect(value,framed,dims,null),dims)[1]>=1/3-1e-9,`${viewport.width}x${viewport.height}`);
  }
});

test('a saved background transform, a square picture and a panorama are enlarged about their own bottom edge and still cover the scene',()=>{
  for(const layout of ['desktop','mobile'])for(const asset of [framed,wide,{width:1672,height:941},{width:2000,height:2000},{width:3840,height:1080},{width:1080,height:1920}])
    for(const transform of [{scale:1,x:0,y:0},{scale:1.2,x:.03,y:-.02}]){
      const plain={layout,backgroundTransform:{[layout]:transform},headroom:sceneHeadroom(layout,{width:1000,height:layout==='mobile'?2000:700},asset)},deep={...plain,backdrop};
      const dims=sizeOf(deep),before=backgroundRect(plain,asset,dims,null),rect=backgroundRect(deep,asset,dims,null),where=`${layout} ${asset.width}x${asset.height} ${transform.scale}`;
      assert.deepEqual(rect,backdropRect(before,backdrop),where);
      for(const [edge,value] of [[before[0],rect[0]],[before[1],rect[1]]])assert.ok(value<=edge+1e-9,`${where}: never less to the left or the top`);
      assert.ok(rect[0]+rect[2]>=before[0]+before[2]-1e-9&&Math.abs(rect[1]+rect[3]-before[1]-before[3])<1e-6,`${where}: never less to the right, the same bottom`);
    }
});

test('nothing but the background reads the backdrop: the stage, the table, the headroom and a scene without it are exactly as before',()=>{
  const settings=defaultCompositionSettings(),tableId='11111111-1111-4111-8111-111111111111',table={width:2048,height:928};settings.blackjackTables=[defaultBlackjackTableGeometry(tableId)];
  for(const layout of ['desktop','mobile'])for(const headroom of [0,300]){
    const plain={...sceneForComposition(settings,layout,{},{},{tableId}),headroom},deep={...plain,backdrop};
    assert.deepEqual(stageGeometry(deep),stageGeometry(plain),`${layout} stage`);
    assert.deepEqual(tableRect(deep,table,stageGeometry(deep)),tableRect(plain,table,stageGeometry(plain)),`${layout} table`);
  }
  for(const layout of ['desktop','mobile'])for(const asset of [framed,wide]){
    const dims=sizeOf({layout}),plain=backgroundRect({layout},asset,dims,null);
    for(const value of [undefined,null,{},{zoom:1},{zoom:.5,anchorX:.5,anchorY:1},{zoom:Number.NaN}])
      assert.deepEqual(backgroundRect({layout,backdrop:value},asset,dims,null),plain,`${layout}: ${JSON.stringify(value)} is no backdrop`);
    assert.deepEqual(backgroundRect({layout,backgroundFit:'contain',backdrop},asset,dims,null),backgroundRect({layout,backgroundFit:'contain'},asset,dims,null),'a contained background is never enlarged');
  }
  assert.equal(backdropRect([1,2,3,4],null)[0],1);assert.deepEqual(backdropRect([0,0,100,50],{zoom:2,anchorX:0,anchorY:0}),[0,0,200,100],'about its top left corner');
  assert.deepEqual(backdropRect([0,0,100,50],{zoom:2}),[-50,-50,200,100],'the middle of the bottom edge without an anchor');
});

test('panned, the enlarged background has its added width to move over; the table plane, the height and the spring’s look-around move as before',()=>{
  for(const [layout,viewport] of [['desktop',{width:1440,height:900}],['desktop',{width:1920,height:1080}],['mobile',{width:390,height:844}]])for(const asset of [framed,wide]){
    const plain=scene(layout,viewport,asset),deep={...plain,backdrop},dims=sizeOf(deep),where=`${layout} ${viewport.width} ${asset.height}`;
    const before=sceneTravel(plain,asset,dims,pan),after=sceneTravel(deep,asset,dims,pan);
    assert.deepEqual(before,backgroundTravel(backgroundRect(plain,asset,dims,null),dims,layout,pan),`${where}: without a backdrop the travel is the old one`);
    assert.equal(after.lookAround,before.lookAround,`${where}: the look-around`);assert.equal(after.y,before.y,`${where}: the height`);
    // The zoom adds a quarter of the fitted width on each side (times the pan's own zoom): all of it is travel.
    const fitted=backgroundRect(plain,asset,dims,null),added=fitted[2]*.25*pan.zoom;
    close(after.x,before.x+added,`${where}: sideways`);assert.ok(after.x>before.x*2,`${where}: more than twice as far`);
    for(const lookX of [-1,-.5,0,.3,1])for(const lookY of [-1,0,1]){
      const view={pan,lookX,lookY},rect=backgroundRect(deep,asset,dims,view);
      assert.ok(covers(rect,dims),`${where}: covers the scene at ${lookX}, ${lookY}`);
      assert.deepEqual(sceneShift(deep,asset,dims,view),sceneShift(plain,asset,dims,view),`${where}: the table plane at ${lookX}, ${lookY}`);
    }
    const rest=backgroundRect(deep,asset,dims,{pan,lookX:0,lookY:0}),left=backgroundRect(deep,asset,dims,{pan,lookX:-1,lookY:0}),right=backgroundRect(deep,asset,dims,{pan,lookX:1,lookY:0});
    close(left[0]-rest[0],after.x,`${where}: a look to the left moves the picture right`);close(rest[0]-right[0],after.x,`${where}: and to the right, left`);
    close(rest[0]+rest[2]/2,dims[0]/2,`${where}: centred at rest`);
  }
  // On a computer the whole added width is within reach: at a full look the picture's side is a hundredth of the scene inside.
  const deep={...scene('desktop',{width:1920,height:1080},framed),backdrop},dims=[1920,1080];
  close(backgroundRect(deep,framed,dims,{pan,lookX:-1,lookY:0})[0],-19.2,'the left end');
  // sweep is the share of the added width: none of it leaves the travel as it was, and so does an anchor at a side.
  const plain=sceneTravel({layout:'desktop'},framed,dims,pan);
  assert.deepEqual(sceneTravel({layout:'desktop',backdrop:{...backdrop,sweep:0}},framed,dims,pan),plain);
  assert.deepEqual(sceneTravel({layout:'desktop',backdrop:{...backdrop,anchorX:0}},framed,dims,pan),plain);
  close(sceneTravel({layout:'desktop',backdrop:{...backdrop,sweep:.5}},framed,dims,pan).x,plain.x+288,'half of it');
  assert.deepEqual(sceneTravel(deep,framed,dims,{...pan,enabled:false}),{x:0,y:0,lookAround:0});
});

test('the softness is the same on the screen for every picture size: 4 px of a 1920 px picture, 8 px of one twice as large',()=>{
  close(backdropSigma(framed),4,'1920 × 1440');close(backdropSigma(wide),4,'1920 × 1080');
  close(backdropSigma({width:3840,height:2880}),8,'3840 × 2880');close(backdropSigma({width:3840,height:2160}),8,'3840 × 2160');
  close(backdropSigma({width:3840,height:1080}),4,'a panorama is drawn at its height');
  assert.equal(backdropSigma(null),0);assert.equal(backdropSigma(framed,{...BACKDROP,blur:0}),0);
  close(backdropSigma(framed,{...BACKDROP,zoom:1}),6,'without zoom the blur is the picture’s own px');
});

test('the fallback blur: three box passes are a Gaussian of the asked sigma, the picture keeps its light and its border stays whole',()=>{
  for(const sigma of [1,1.5,2,3,4.5]){
    const widths=boxWidths(sigma);assert.equal(widths.length,3);assert.ok(widths.every(width=>width%2===1&&width>=1),`${sigma}: odd widths ${widths}`);
    close(Math.sqrt(widths.reduce((sum,width)=>sum+(width*width-1)/12,0)),sigma,`${sigma}: the boxes' sigma`,.3);
  }
  // One bright point spreads to a blob with the sigma's variance, and no light is lost.
  // Read in float (the bytes of a point's tails would round to nothing): blurPixels takes any typed array.
  const width=41,height=41,float=new Float32Array(4*width*height);for(let i=3;i<float.length;i+=4)float[i]=255;
  const centre=4*(20*width+20);float[centre]=float[centre+1]=float[centre+2]=255;
  blurPixels(float,width,height,2);
  let sum=0,variance=0;for(let y=0;y<height;y++)for(let x=0;x<width;x++){const v=float[4*(y*width+x)];sum+=v;variance+=v*(x-20)*(x-20);}
  close(sum,255,'the light is kept',.01);close(Math.sqrt(variance/sum),2,'sigma 2',.25);
  for(let i=3;i<float.length;i+=4)assert.equal(float[i],255,'opaque stays opaque');
  // A picture of one colour stays that colour up to its border (the edge is held outwards, nothing fades in).
  const flat=new Uint8ClampedArray(4*8*6).fill(200);blurPixels(flat,8,6,3);assert.ok(flat.every(value=>value===200));
  // A step keeps its two sides at the border and is soft in between.
  const step=new Uint8ClampedArray(4*16*2);for(let i=0;i<step.length;i+=4){const bright=(i/4)%16>=8;step[i]=step[i+1]=step[i+2]=bright?240:20;step[i+3]=255;}
  blurPixels(step,16,2,1.5);assert.equal(step[0],20);assert.equal(step[4*15],240);assert.ok(step[4*7]>20&&step[4*7]<step[4*8]&&step[4*8]<240);
  assert.equal(blurPixels(flat,8,6,0),flat,'no sigma, no work');
});

// A canvas and an <img> as the copy reads them. filter: whether the 2D context has the canvas filter.
function fakeDocument({filter=true,context=true}={}){
  const canvases=[];
  const createElement=tag=>{
    if(tag!=='canvas')return {tagName:tag.toUpperCase()};
    const calls=[],pixels={data:new Uint8ClampedArray(0)};
    const ctx={calls,fillStyle:'',drawImage(...args){calls.push(['drawImage',ctx.filter,...args]);},fillRect(...args){calls.push(['fillRect',ctx.fillStyle,...args]);},
      getImageData(x,y,width,height){calls.push(['getImageData',width,height]);pixels.data=new Uint8ClampedArray(4*width*height).fill(120);return pixels;},
      putImageData(image){calls.push(['putImageData',image.data.length]);}};
    if(filter)ctx.filter='none';
    const canvas={tagName:'CANVAS',width:300,height:150,calls,getContext:()=>context?ctx:null};canvases.push(canvas);return canvas;
  };
  return {createElement,canvases};
}
const image=(src,width=1920,height=1440)=>({el:{tagName:'IMG',complete:true,naturalWidth:width,naturalHeight:height,src},width,height});

test('the copy is made once per picture: softened through the canvas filter at the size its softness needs, darkened, and replaced with the picture',()=>{
  const document=fakeDocument(),released=[],still=createBackdropStill(document,{onRelease:canvas=>released.push(canvas)});
  const room=image('/api/presentation/layers/demo/'+id(1)),copy=still.picture(room);
  assert.equal(copy.el.tagName,'CANVAS');assert.deepEqual([copy.width,copy.height],[1920,1440],'the scene still reads the picture’s own size');
  // Sigma 4 px of the picture, 3 px of the copy: three quarters of its size.
  assert.deepEqual([copy.el.width,copy.el.height,copy.el.naturalWidth,copy.el.naturalHeight],[1440,1080,1440,1080]);
  assert.match(copy.el.src,/^background-backdrop-\d+$/);
  const [first,second,third]=copy.el.calls;
  assert.equal(first[0],'drawImage');assert.equal(first[1],'blur(3.00px)','softened in one draw');assert.deepEqual(first.slice(3),[-9,-9],'from a padded picture, so its border is whole');
  assert.deepEqual(second,['fillRect','rgba(6,8,12,0.1)',0,0,1440,1080],'a tenth darker');assert.equal(third,undefined);assert.equal(copy.el.getContext().filter,'none');
  const padded=document.canvases[1];assert.deepEqual(padded.calls.map(call=>call.slice(3)),[[0,0,1458,1098],[9,9,1440,1080]]);assert.equal(padded.width,0,'the padded picture is given back');
  assert.equal(still.picture(room),copy,'the same copy while the picture is the same');
  assert.equal(still.picture(image(room.el.src)),copy,'and for the same picture mounted again');assert.equal(document.canvases.length,2);
  const other=still.picture(image('/api/presentation/layers/demo/'+id(2),3840,2160));
  assert.notEqual(other,copy);assert.deepEqual(released,[copy.el],'the old copy is released');assert.equal(copy.el.width,0);
  assert.deepEqual([other.el.width,other.el.height],[1440,810],'a larger picture gets a copy of the same size: sigma 8 px of it');
  still.close();still.close();assert.deepEqual(released,[copy.el,other.el]);assert.equal(still.picture(room),null,'closed');
});

test('no copy of a film or of a picture that has not loaded; without the canvas filter the blur is computed, and a failed copy is not tried again',()=>{
  const still=createBackdropStill(fakeDocument());
  assert.equal(still.picture(null),null);assert.equal(still.picture({el:{tagName:'VIDEO',videoWidth:1920,videoHeight:1080,src:'/film'},width:1920,height:1080}),null,'a film');
  assert.equal(still.picture({el:{tagName:'IMG',complete:false,naturalWidth:1920,naturalHeight:1440,src:'/a'},width:1920,height:1440}),null,'still loading');
  assert.equal(still.picture({el:{tagName:'IMG',complete:true,naturalWidth:0,naturalHeight:0,src:'/a'},width:0,height:0}),null,'broken');
  const plain=fakeDocument({filter:false}),computed=createBackdropStill(plain).picture(image('/a'));
  // Sigma 4 px of the picture, 2 px of the copy: half its size.
  assert.deepEqual([computed.el.width,computed.el.height],[960,720]);
  assert.deepEqual(computed.el.calls.map(call=>call[0]),['drawImage','getImageData','putImageData','fillRect']);assert.equal(plain.canvases.length,1);
  const none=fakeDocument({context:false}),missing=createBackdropStill(none);
  assert.equal(missing.picture(image('/a')),null);assert.equal(missing.picture(image('/a')),null);assert.equal(none.canvases.length,1,'not tried again for the same picture');
  const sharp=createBackdropStill(fakeDocument(),{backdrop:{...BACKDROP,blur:0,dim:0}}).picture(image('/a'));
  assert.deepEqual(sharp.el.calls.map(call=>call[0]),['drawImage'],'no blur and no dim: the picture as it is');assert.equal(sharp.el.width,1920);
});

// The game's scene host with a still background, as background-pan.mjs draws it; film: the background is a film.
function gameHost({width=1440,height=900,picture=framed}={}){
  const host={dataset:{},style:{setProperty(){},removeProperty(){}},clientWidth:width,clientHeight:height,append(){},getBoundingClientRect:()=>({left:0,top:0,width,height}),
    addEventListener(){},removeEventListener(){}};
  const element=tag=>{
    const ctx={filter:'none',fillStyle:'',clearRect(){},drawImage(){},fillRect(){},setTransform(){}};
    return {tagName:tag.toUpperCase(),dataset:{},style:{setProperty(){}},complete:true,naturalWidth:picture.width,naturalHeight:picture.height,videoWidth:tag==='video'?1920:0,videoHeight:tag==='video'?1080:0,
      width:0,height:0,readyState:4,setAttribute(){},removeAttribute(){},remove(){},addEventListener(){},removeEventListener(){},load(){},pause(){},play:async()=>{},getContext:()=>ctx};
  };
  const document={documentElement:{dataset:{}},querySelector:()=>host,createElement:element,addEventListener(){},removeEventListener(){},hidden:false,
    defaultView:{matchMedia:()=>({matches:false}),performance:{now:()=>0}}};
  return {host,document};
}
const tableId='11111111-1111-4111-8111-111111111111';
function composition({contentType='image/png',playback=false}={}){
  const background={id:id(1),role:'background',label:'Bakgrund',contentType,src:'/api/presentation/layers/demo/'+id(1)};
  const table={id:tableId,role:'table',label:'Bord',contentType:'image/png',src:'/api/presentation/layers/demo/'+tableId};
  const clip={id:id(3),role:'background',label:'Klipp',contentType:'video/mp4',src:'/api/presentation/layers/demo/'+id(3)};
  const settings=defaultCompositionSettings();settings.blackjackTables=[defaultBlackjackTableGeometry(tableId)];
  return {schemaVersion:1,background:{enabled:true,mode:contentType.startsWith('video/')?'video':'image',default:background.id,allowed:playback?[background.id,clip.id]:[background.id]},
    table:{enabled:true,default:tableId,allowed:[tableId]},dealer:{enabled:true,compatibility:'per-clip'},settings,assets:playback?[background,table,clip]:[background,table],
    ...(playback?{backgroundPlayback:{schemaVersion:1,rules:[{id:'greeting',assetId:clip.id,trigger:{eventId:'speak.greeting'},maxDurationMs:5000,cooldownMs:0,maxPerMinute:1,maxSecondsPerMinute:5}]}}:{})};
}
const KEY={mode:'green-screen',threshold:.23,softness:.15,despill:0},FRAME={videoWidth:1920,videoHeight:1080};
function recorder(){
  const renders=[],released=[];
  class Recorder{constructor(canvas){this.canvas=canvas;}geometry(value){return stageGeometry(value);}tableGeometry(value,asset){return tableRect(value,asset,this.geometry(value));}
    render(value,_actor,assets){renders.push({scene:structuredClone(value),background:assets.get('background')});}release(node){released.push(node);}dispose(){}}
  return {renders,released,loadRuntime:async()=>({Compositor:Recorder})};
}

test('the shared table asks for the backdrop: the compositor gets the enlarged scene and the copy, and the reference plane and the table are exactly where they were',async()=>{
  for(const [width,height] of [[1440,900],[390,844],[1920,1080]]){
    const g=gameHost({width,height}),r=recorder(),where=`${width}x${height}`;
    const c=createLayerComposition(g.document,composition(),{loadRuntime:r.loadRuntime,backdrop:true});
    try{
      await c.prepareClip(KEY,undefined,{kind:'idle'});c.renderFrame(FRAME);
      const deep=r.renders.at(-1),plane=JSON.stringify(c.referencePlane());
      assert.deepEqual(deep.scene.backdrop,backdropGeometry(),where);assert.equal(deep.scene.depth,false,`${where}: the copy is the softness, the compositor adds none`);
      assert.equal(deep.background.el.tagName,'CANVAS',`${where}: the softened copy is drawn`);assert.deepEqual([deep.background.width,deep.background.height],[1920,1440]);
      c.setBackdrop(false);c.hold();
      const plain=r.renders.at(-1);
      assert.equal(plain.scene.backdrop,undefined,where);assert.equal(plain.scene.depth,undefined);assert.equal(plain.background.el.tagName,'IMG',`${where}: the picture itself`);
      assert.equal(JSON.stringify(c.referencePlane()),plane,`${where}: cards, seats and boxes keep their plane`);
      const {backdrop:_backdrop,depth:_depth,...rest}=deep.scene;assert.deepEqual(rest,plain.scene,`${where}: nothing else in the scene differs`);
      const table={width:1920,height:1440},a=stageGeometry(deep.scene),b=stageGeometry(plain.scene);
      assert.deepEqual(a,b,`${where}: the stage`);assert.deepEqual(tableRect(deep.scene,table,a),tableRect(plain.scene,table,b),`${where}: the table`);
      assert.notDeepEqual(backgroundRect(deep.scene,framed,a.dims),backgroundRect(plain.scene,framed,b.dims),`${where}: only the background`);
      c.setBackdrop(true);c.hold();assert.equal(r.renders.at(-1).background,deep.background,`${where}: the copy is made once`);
      // Dealer kommer in / går ut is a whole scene: no background layer, no backdrop.
      await c.prepareClip(KEY,undefined,{kind:'scene'});c.renderFrame(FRAME);
      assert.equal(r.renders.at(-1).scene.backdrop,undefined,`${where}: a full-scene clip`);assert.equal(r.renders.at(-1).scene.show.background,false);
    }finally{c.close();}
    assert.ok(r.released.some(node=>node.tagName==='CANVAS'),`${where}: the copy's texture is released on close`);
  }
});

test('drawn as before: a compositor user that does not ask, a background film and a scene with living background clips',async()=>{
  const cases=[['no option (Admin, the video studio, the solo client)',composition(),{}],['a background film',composition({contentType:'video/mp4'}),{backdrop:true}],
    ['living background clips',composition({playback:true}),{backdrop:true}]];
  for(const [name,descriptor,options] of cases){
    const g=gameHost(),r=recorder(),c=createLayerComposition(g.document,descriptor,{loadRuntime:r.loadRuntime,...options});
    try{
      await c.prepareClip(KEY,undefined,{kind:'idle'});c.renderFrame(FRAME);
      const {scene:painted,background}=r.renders.at(-1);
      assert.equal(painted.show.background,true,name);assert.equal(painted.backdrop,undefined,name);assert.equal(painted.depth,undefined,name);
      assert.notEqual(background.el.tagName,'CANVAS',`${name}: the mounted picture or film itself`);
    }finally{c.close();}
  }
});
