// Bakgrundens djup (Jakob 11 Nov 2026): the shared table draws a still background enlarged 1.3 times about the middle of
// the row three quarters down, so that most of the ceiling is outside the picture and only a little of its lamps may
// show, softened and a little darker (scene-standard.mjs SCENE_STANDARD.backdrop; the lead chose the values against the
// game's backgrounds). These tests hold which window of the picture shows at each format and look, that nothing but the
// background reads the backdrop, that the softened copy is made once per picture, and that a browser without the canvas
// filter (Safari) gets no copy: the picture itself, enlarged alike.
import test from 'node:test';
import assert from 'node:assert/strict';
import {backdropRect,backgroundRect,backgroundTravel,sceneHeadroom,sceneShift,sceneTravel,stageGeometry,tableRect} from '../../../packages/presentation/compositor/geometry.js';
import {SCENE_STANDARD} from '../../../packages/presentation/contracts/scene-standard.mjs';
import {BACKDROP,backdropGeometry,backdropSigma,createBackdropStill} from '../../../packages/presentation/runtime/background-backdrop.mjs';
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

test('the standard: enlarged 1.3 times about the middle of the row three quarters down, softened 6 px, darkened a tenth, the whole added width to look into',()=>{
  assert.deepEqual(SCENE_STANDARD.backdrop,{zoom:1.3,anchorX:.5,anchorY:.75,blur:6,dim:.1,sweep:1});
  assert.equal(BACKDROP,SCENE_STANDARD.backdrop,'one place for the values');
  assert.deepEqual(backdropGeometry(),{zoom:1.3,anchorX:.5,anchorY:.75,sweep:1},'the scene carries the enlargement alone');
});

// A row of the picture at fraction f of its height is shown where the row .75 + (f - .75) / 1.3 of the enlarged one is: the
// window's top moves down by (.75 - top) × 3/13 and its bottom up from 1 to 49/52; the sides move in by 3/26 each.
test('which window of the background shows in every format: the middle 10/13 of the width, from 17 % (all the headroom) or 37 % (16:9) down to 94 % of the height',()=>{
  const rows=[
    // A window with all the headroom (Jakob's picture, the lead's first test): x 222–1698, y 249–1357 of the 1920 × 1440 frame.
    ['desktop',{width:1440,height:1087},framed,[3/26,9/52,23/26,49/52]],
    // 16:10: the fitted picture shows from a sixth down, the enlarged one from 30 %.
    ['desktop',{width:1440,height:900},framed,[3/26,47/156,23/26,49/52]],
    // 16:9: the fitted picture shows from a quarter down (the band), the enlarged one from 37 % (y 526 of the frame).
    ['desktop',{width:1920,height:1080},framed,[3/26,19/52,23/26,49/52]],
    // A 16:9 picture has no headroom: its whole height is fitted, and the enlarged one shows from 17 %.
    ['desktop',{width:1920,height:1080},wide,[3/26,9/52,23/26,49/52]],
    ['desktop',{width:1440,height:900},wide,[3/26,9/52,23/26,49/52]],
    // A standing phone (scene 1080 × 2337, the fitted picture 3413 × 2560 from 223 above the top): 24 % down, the middle 24 % of the width.
    ['mobile',{width:390,height:844},framed,[.5-405/3328,799/3328,.5+405/3328,49/52]],
    ['mobile',{width:390,height:844},wide,[.5-405/3328,9/52,.5+405/3328,49/52]],
    ['desktop',{width:1920,height:1080},{width:3840,height:2880},[3/26,19/52,23/26,49/52]],
  ];
  for(const [layout,viewport,asset,expected] of rows){
    const where=`${layout} ${viewport.width}x${viewport.height} over ${asset.width}x${asset.height}`;
    const plain=scene(layout,viewport,asset),deep={...plain,backdrop},dims=sizeOf(deep);
    const before=backgroundRect(plain,asset,dims,null),rect=backgroundRect(deep,asset,dims,null),window=shown(rect,dims),fitted=shown(before,dims);
    window.forEach((value,i)=>close(value,expected[i],`${where} window ${i}`));
    assert.ok(covers(rect,dims),`${where}: the enlarged picture covers the scene`);
    close(rect[2],before[2]*1.3,`${where}: 1.3 times as wide`);close(rect[3],before[3]*1.3,`${where}: and as high`);
    close(rect[1]+rect[3]*.75,before[1]+before[3]*.75,`${where}: the row three quarters down stays`);
    close(rect[0]+rect[2]/2,before[0]+before[2]/2,`${where}: its middle stays`);
    // Every fitted window here starts at most a quarter down: at least 3/26 (11.5 %) more of the top goes outside.
    assert.ok(fitted[1]<=.25+1e-9&&window[1]>=fitted[1]+3/26-1e-9,`${where}: more of the top is outside (${fitted[1]} → ${window[1]})`);
    close(fitted[3],1,`${where}: the fitted picture shows its bottom edge`);close(window[3],49/52,`${where}: the enlarged one not the lowest 3/52 (6 %)`);
  }
  // Only a little of the picture's upper edge shows. The share of the frame's upper third (the ceiling and its lamps in a
  // standard picture) that a computer window shows, without and with the backdrop: half of it or less with the backdrop
  // in the tallest window (all the headroom), a tenth at 16:10, none at 16:9 and wider. Without it: all, half, a quarter.
  const ceiling=([,top])=>Math.max(0,1/3-top)*3;
  for(const [viewport,plainShare,deepShare] of [[{width:1440,height:1080},1,25/52],[{width:1440,height:900},1/2,5/52],[{width:1920,height:1080},1/4,0],[{width:2560,height:1080},1/4,0]]){
    const plain=scene('desktop',viewport,framed),deep={...plain,backdrop},dims=sizeOf(deep),where=`${viewport.width}x${viewport.height}`;
    close(ceiling(shown(backgroundRect(plain,framed,dims,null),dims)),plainShare,`${where}: the ceiling without the backdrop`);
    close(ceiling(shown(backgroundRect(deep,framed,dims,null),dims)),deepShare,`${where}: with it`);
    assert.ok(deepShare<=plainShare/2,`${where}: at most half as much`);
  }
  // A standing phone shows 28 % of the top third with the backdrop, 74 % without.
  const phone=scene('mobile',{width:390,height:844},framed),phoneDims=sizeOf(phone);
  close(ceiling(shown(backgroundRect({...phone,backdrop},framed,phoneDims,null),phoneDims)),(1/3-799/3328)*3,'the phone with the backdrop');
  close(ceiling(shown(backgroundRect(phone,framed,phoneDims,null),phoneDims)),(1/3-223/2560)*3,'and without');
});

test('a saved background transform, a square picture and a panorama are enlarged about their own anchor and still cover the scene',()=>{
  for(const layout of ['desktop','mobile'])for(const asset of [framed,wide,{width:1672,height:941},{width:2000,height:2000},{width:3840,height:1080},{width:1080,height:1920}])
    for(const transform of [{scale:1,x:0,y:0},{scale:1.2,x:.03,y:-.02}]){
      const plain={layout,backgroundTransform:{[layout]:transform},headroom:sceneHeadroom(layout,{width:1000,height:layout==='mobile'?2000:700},asset)},deep={...plain,backdrop};
      const dims=sizeOf(deep),before=backgroundRect(plain,asset,dims,null),rect=backgroundRect(deep,asset,dims,null),where=`${layout} ${asset.width}x${asset.height} ${transform.scale}`;
      assert.deepEqual(rect,backdropRect(before,backdrop),where);
      // The enlarged rect holds the fitted one on every side, so whatever the fitted picture covered stays covered.
      assert.ok(rect[0]<=before[0]+1e-9&&rect[1]<=before[1]+1e-9,`${where}: never less to the left or the top`);
      assert.ok(rect[0]+rect[2]>=before[0]+before[2]-1e-9&&rect[1]+rect[3]>=before[1]+before[3]-1e-9,`${where}: never less to the right or the bottom`);
      close(rect[0]+rect[2]*.5,before[0]+before[2]*.5,`${where}: the anchor's column stays`);close(rect[1]+rect[3]*.75,before[1]+before[3]*.75,`${where}: and its row`);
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
    // The zoom adds 0.15 of the fitted width on each side (times the pan's own zoom): all of it is travel. A computer
    // looks 172.8 scene units (9 % of the width) to each side without the backdrop and 518.4 with it; a phone 777.6 and 1392.
    const fitted=backgroundRect(plain,asset,dims,null),added=fitted[2]*.15*pan.zoom;
    close(after.x,before.x+added,`${where}: sideways`);
    const [plainTravel,deepTravel]=layout==='mobile'?[777.6,1392]:[172.8,518.4];
    close(before.x,plainTravel,`${where}: without the backdrop`,1e-6);close(after.x,deepTravel,`${where}: with it`,1e-6);
    for(const lookX of [-1,-.5,0,.3,1])for(const lookY of [-1,0,1]){
      const view={pan,lookX,lookY},rect=backgroundRect(deep,asset,dims,view);
      assert.ok(covers(rect,dims),`${where}: covers the scene at ${lookX}, ${lookY}`);
      assert.deepEqual(sceneShift(deep,asset,dims,view),sceneShift(plain,asset,dims,view),`${where}: the table plane at ${lookX}, ${lookY}`);
    }
    const rest=backgroundRect(deep,asset,dims,{pan,lookX:0,lookY:0}),left=backgroundRect(deep,asset,dims,{pan,lookX:-1,lookY:0}),right=backgroundRect(deep,asset,dims,{pan,lookX:1,lookY:0});
    close(left[0]-rest[0],after.x,`${where}: a look to the left moves the picture right`);close(rest[0]-right[0],after.x,`${where}: and to the right, left`);
    close(rest[0]+rest[2]/2,dims[0]/2,`${where}: centred at rest`);
  }
  // On a computer the whole added width is within reach: at a full look the picture's side is a hundredth of the scene
  // outside the scene's side, never inside it (no empty strip), and the same to the right.
  const deep={...scene('desktop',{width:1920,height:1080},framed),backdrop},dims=[1920,1080];
  close(backgroundRect(deep,framed,dims,{pan,lookX:-1,lookY:0})[0],-19.2,'the left end');
  const right=backgroundRect(deep,framed,dims,{pan,lookX:1,lookY:0});close(right[0]+right[2],1920+19.2,'the right end');
  // On a standing phone the look-around and the added width stop short of the picture's sides: 730.4 scene units stay outside.
  const phone={...scene('mobile',{width:390,height:844},framed),backdrop},phoneDims=sizeOf(phone);
  close(backgroundRect(phone,framed,phoneDims,{pan,lookX:-1,lookY:0})[0],-730.4,'the phone’s left end',1e-6);
  // sweep is the share of the added width: none of it leaves the travel as it was, and so does an anchor at a side.
  const plain=sceneTravel({layout:'desktop'},framed,dims,pan);
  assert.deepEqual(sceneTravel({layout:'desktop',backdrop:{...backdrop,sweep:0}},framed,dims,pan),plain);
  assert.deepEqual(sceneTravel({layout:'desktop',backdrop:{...backdrop,anchorX:0}},framed,dims,pan),plain);
  close(sceneTravel({layout:'desktop',backdrop:{...backdrop,sweep:.5}},framed,dims,pan).x,plain.x+172.8,'half of it');
  assert.deepEqual(sceneTravel(deep,framed,dims,{...pan,enabled:false}),{x:0,y:0,lookAround:0});
});

test('the softness is the same on the screen for every picture size: 6 / 1.3 ≈ 4.6 px of a 1920 px picture, twice that of one twice as large',()=>{
  close(backdropSigma(framed),6/1.3,'1920 × 1440');close(backdropSigma(wide),6/1.3,'1920 × 1080');
  close(backdropSigma({width:3840,height:2880}),12/1.3,'3840 × 2880');close(backdropSigma({width:3840,height:2160}),12/1.3,'3840 × 2160');
  close(backdropSigma({width:3840,height:1080}),6/1.3,'a panorama is drawn at its height');
  assert.equal(backdropSigma(null),0);assert.equal(backdropSigma(framed,{...BACKDROP,blur:0}),0);
  close(backdropSigma(framed,{...BACKDROP,zoom:1}),6,'without zoom the blur is the picture’s own px');
});

// A canvas and an <img> as the copy reads them. filter: whether the 2D context has the canvas filter; context: whether a
// canvas has a 2D context at all; broken: drawing a picture throws (one that cannot be decoded).
function fakeDocument({filter=true,context=true,broken=false}={}){
  const canvases=[];
  const createElement=tag=>{
    if(tag!=='canvas')return {tagName:tag.toUpperCase()};
    const calls=[];
    const ctx={calls,fillStyle:'',drawImage(...args){if(broken&&args[0].tagName==='IMG')throw Error('InvalidStateError');calls.push(['drawImage',ctx.filter,...args]);},
      fillRect(...args){calls.push(['fillRect',ctx.fillStyle,...args]);}};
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
  // Sigma 6 / 1.3 ≈ 4.6 px of the picture, 3 px of the copy: 0.65 of its size.
  assert.deepEqual([copy.el.width,copy.el.height,copy.el.naturalWidth,copy.el.naturalHeight],[1248,936,1248,936]);
  assert.match(copy.el.src,/^background-backdrop-\d+$/);
  const [first,second,third]=copy.el.calls;
  assert.equal(first[0],'drawImage');assert.equal(first[1],'blur(3.00px)','softened in one draw');assert.deepEqual(first.slice(3),[-9,-9],'from a padded picture, so its border is whole');
  assert.deepEqual(second,['fillRect','rgba(6,8,12,0.1)',0,0,1248,936],'a tenth darker');assert.equal(third,undefined);assert.equal(copy.el.getContext().filter,'none');
  // The first canvas only asked whether the 2D context has the filter, once, and is given back.
  const [probe,made,padded]=document.canvases;assert.equal(made,copy.el);assert.deepEqual([probe.width,probe.height,probe.calls],[0,0,[]]);
  assert.deepEqual(padded.calls.map(call=>call.slice(3)),[[0,0,1266,954],[9,9,1248,936]]);assert.equal(padded.width,0,'the padded picture is given back');
  assert.equal(still.picture(room),copy,'the same copy while the picture is the same');
  assert.equal(still.picture(image(room.el.src)),copy,'and for the same picture mounted again');assert.equal(document.canvases.length,3);
  const other=still.picture(image('/api/presentation/layers/demo/'+id(2),3840,2160));
  assert.notEqual(other,copy);assert.deepEqual(released,[copy.el],'the old copy is released');assert.equal(copy.el.width,0);
  assert.deepEqual([other.el.width,other.el.height],[1248,702],'a larger picture gets a copy of the same width: sigma 9.2 px of it');
  const wide=still.picture(image('/b',3840,1080));assert.deepEqual([wide.el.width,wide.el.height],[2496,702],'a panorama at its height: sigma 4.6 px, the same share');
  still.close();still.close();assert.deepEqual(released,[copy.el,other.el,wide.el]);assert.equal(still.picture(room),null,'closed');
});

test('no copy of a film or of a picture that has not loaded, and a failed copy is not tried again',()=>{
  const still=createBackdropStill(fakeDocument());
  assert.equal(still.picture(null),null);assert.equal(still.picture({el:{tagName:'VIDEO',videoWidth:1920,videoHeight:1080,src:'/film'},width:1920,height:1080}),null,'a film');
  assert.equal(still.picture({el:{tagName:'IMG',complete:false,naturalWidth:1920,naturalHeight:1440,src:'/a'},width:1920,height:1440}),null,'still loading');
  assert.equal(still.picture({el:{tagName:'IMG',complete:true,naturalWidth:0,naturalHeight:0,src:'/a'},width:0,height:0}),null,'broken');
  // A picture that cannot be drawn: drawn as before (no copy, no enlargement) and not tried again.
  const broken=fakeDocument({broken:true}),failing=createBackdropStill(broken);
  assert.equal(failing.picture(image('/a')),null);const count=broken.canvases.length;
  assert.equal(failing.picture(image('/a')),null);assert.equal(broken.canvases.length,count,'not tried again for the same picture');
  const sharp=createBackdropStill(fakeDocument(),{backdrop:{...BACKDROP,blur:0,dim:0}}).picture(image('/a'));
  assert.deepEqual(sharp.el.calls.map(call=>call[0]),['drawImage'],'no blur and no dim: the picture as it is');assert.equal(sharp.el.width,1920);
});

// Jakob 11 Nov 2026: "Svaga telefoner kan få en vanlig bakgrund." Safari (every iPhone) has no canvas filter: no copy is
// computed in its place, and the picture itself is drawn on the same enlarged rect (presentation-composition.mjs).
test('without the canvas filter no copy is made: the picture itself, every time and for every picture',()=>{
  for(const options of [{filter:false},{context:false}]){
    const document=fakeDocument(options),released=[],still=createBackdropStill(document,{onRelease:canvas=>released.push(canvas)}),where=JSON.stringify(options);
    const room=image('/a'),panorama=image('/b',3840,1080);
    assert.equal(still.picture(room),room,`${where}: the picture itself`);assert.equal(still.picture(room),room);assert.equal(still.picture(panorama),panorama);
    assert.equal(document.canvases.length,1,`${where}: one canvas asked for the filter once, and no copy was made`);assert.equal(document.canvases[0].width,0);
    assert.deepEqual(document.canvases[0].calls,[],`${where}: nothing drawn`);
    assert.equal(still.picture({el:{tagName:'VIDEO',videoWidth:1920,videoHeight:1080,src:'/film'},width:1920,height:1080}),null,`${where}: a film is drawn as before`);
    still.close();assert.deepEqual(released,[],`${where}: nothing to release`);assert.equal(still.picture(room),null,`${where}: closed`);
  }
});

// The game's scene host with a still background, as background-pan.mjs draws it. filter false: a 2D context without the
// canvas filter (Safari). drawn: the tag of each element drawn into a canvas (the copy draws the <img>).
function gameHost({width=1440,height=900,picture=framed,filter=true}={}){
  const drawn=[];
  const host={dataset:{},style:{setProperty(){},removeProperty(){}},clientWidth:width,clientHeight:height,append(){},getBoundingClientRect:()=>({left:0,top:0,width,height}),
    addEventListener(){},removeEventListener(){}};
  const element=tag=>{
    const ctx={fillStyle:'',clearRect(){},drawImage(source){drawn.push(source.tagName);},fillRect(){},setTransform(){}};
    if(filter)ctx.filter='none';
    return {tagName:tag.toUpperCase(),dataset:{},style:{setProperty(){}},complete:true,naturalWidth:picture.width,naturalHeight:picture.height,videoWidth:tag==='video'?1920:0,videoHeight:tag==='video'?1080:0,
      width:0,height:0,readyState:4,setAttribute(){},removeAttribute(){},remove(){},addEventListener(){},removeEventListener(){},load(){},pause(){},play:async()=>{},getContext:()=>ctx};
  };
  const document={documentElement:{dataset:{}},querySelector:()=>host,createElement:element,addEventListener(){},removeEventListener(){},hidden:false,
    defaultView:{matchMedia:()=>({matches:false}),performance:{now:()=>0}}};
  return {host,document,drawn};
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
      // The picture itself goes with it: the compositor reads the dealer's grade there (Fynd 2 of the review).
      assert.equal(deep.background.original.el.tagName,'IMG',`${where}: the copy carries the picture it stands in for`);
      c.setBackdrop(false);c.hold();
      const plain=r.renders.at(-1);
      assert.equal(plain.scene.backdrop,undefined,where);assert.equal(plain.scene.depth,undefined);assert.equal(plain.background.el.tagName,'IMG',`${where}: the picture itself`);
      assert.equal(plain.background.original,undefined,`${where}: and nothing extra without the backdrop`);assert.equal(plain.background.el,deep.background.original.el);
      assert.equal(JSON.stringify(c.referencePlane()),plane,`${where}: cards, seats and boxes keep their plane`);
      const {backdrop:_backdrop,depth:_depth,...rest}=deep.scene;assert.deepEqual(rest,plain.scene,`${where}: nothing else in the scene differs`);
      const table={width:1920,height:1440},a=stageGeometry(deep.scene),b=stageGeometry(plain.scene);
      assert.deepEqual(a,b,`${where}: the stage`);assert.deepEqual(tableRect(deep.scene,table,a),tableRect(plain.scene,table,b),`${where}: the table`);
      assert.notDeepEqual(backgroundRect(deep.scene,framed,a.dims),backgroundRect(plain.scene,framed,b.dims),`${where}: only the background`);
      c.setBackdrop(true);c.hold();assert.equal(r.renders.at(-1).background.el,deep.background.el,`${where}: the copy is made once`);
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

test('without the canvas filter the picture itself is drawn on the enlarged rect: no copy, and the scene and the table plane are those of the filter path',async()=>{
  for(const [width,height] of [[1440,900],[390,844]]){
    const where=`${width}x${height}`,runs={};
    for(const filter of [true,false]){
      const g=gameHost({width,height,filter}),r=recorder(),c=createLayerComposition(g.document,composition(),{loadRuntime:r.loadRuntime,backdrop:true});
      try{
        await c.prepareClip(KEY,undefined,{kind:'idle'});c.renderFrame(FRAME);c.hold();
        const deep=r.renders.at(-1),plane=JSON.stringify(c.referencePlane()),copies=g.drawn.filter(tag=>tag==='IMG').length;
        c.setBackdrop(false);c.hold();
        runs[filter]={deep,plane,copies,plain:r.renders.at(-1),planeWithout:JSON.stringify(c.referencePlane())};
      }finally{c.close();}
    }
    const sharp=runs[false],soft=runs[true];
    assert.equal(soft.copies,2,`${where}: with the filter the copy draws the picture (into its padded canvas) once`);assert.equal(soft.deep.background.el.tagName,'CANVAS');
    assert.equal(sharp.copies,0,`${where}: without it no copy is made`);
    assert.equal(sharp.deep.background.el.tagName,'IMG',`${where}: the picture itself is drawn`);assert.equal(sharp.deep.background.el,sharp.plain.background.el,`${where}: the same picture as without the backdrop`);
    assert.deepEqual([sharp.deep.background.width,sharp.deep.background.height],[1920,1440]);
    // No original: the dealer's grade is read from the drawn picture, the usual way (compositor.js look).
    assert.equal(sharp.deep.background.original,undefined,`${where}: nothing extra goes with it`);
    // The same scene as with the copy: the same enlargement (the same rect) and no djupskärpa, so the picture is sharp.
    assert.deepEqual(sharp.deep.scene,soft.deep.scene,`${where}: the scene of the filter path`);
    assert.deepEqual(sharp.deep.scene.backdrop,backdropGeometry(),`${where}: enlarged`);assert.equal(sharp.deep.scene.depth,false,`${where}: and sharp`);
    const dims=stageGeometry(sharp.deep.scene).dims;
    assert.notDeepEqual(backgroundRect(sharp.deep.scene,framed,dims),backgroundRect(sharp.plain.scene,framed,dims),`${where}: on the enlarged rect, not the fitted one`);
    assert.equal(sharp.plane,soft.plane,`${where}: the table plane of the filter path`);assert.equal(sharp.plane,sharp.planeWithout,`${where}: and of the scene without the backdrop`);
    assert.deepEqual(sharp.plain.scene,soft.plain.scene,`${where}: without the backdrop both are the plain scene`);
  }
});
