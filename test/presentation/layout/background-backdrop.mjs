// Bakgrundens djup (Jakob 11 Nov 2026): the shared table draws a still background enlarged 1.3 times about the middle of
// the row three quarters down, so that most of the ceiling is outside the picture and only a little of its lamps may
// show, softened and a little darker (scene-standard.mjs SCENE_STANDARD.backdrop; the lead chose the values against the
// game's backgrounds). These tests hold which window of the picture shows at each format and look, that nothing but the
// background reads the backdrop, and that the softened copy is made once per picture.
import test from 'node:test';
import assert from 'node:assert/strict';
import {backdropRect,backgroundRect,backgroundTravel,sceneHeadroom,sceneShift,sceneTravel,stageGeometry,tableRect} from '../../../packages/presentation/compositor/geometry.js';
import {SCENE_STANDARD} from '../../../packages/presentation/contracts/scene-standard.mjs';
import {BACKDROP,backdropGeometry,backdropSigma,blurPixels,boxWidths,createBackdropStill,fallbackBlur} from '../../../packages/presentation/runtime/background-backdrop.mjs';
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

// The fallback's copy is small (its softness 1.25 of its own px, a quarter of a 1920 px picture's side) and the compositor
// enlarges it. In one dimension: a bright point at each of the four places within a block of four px is averaged into
// the copy's px (the halvings), blurred by fallbackBlur and read back at every px by linear interpolation (the compositor's
// enlargement). Together they spread it as a Gaussian of the asked softness, as the filter's copy does.
test('the fallback’s small copy, its blur and the compositor’s enlargement together are the asked softness',()=>{
  const soft=1.25,f=4,size=64;close(fallbackBlur(soft),Math.sqrt(soft*soft-.25),'a quarter of a px² comes off');assert.equal(fallbackBlur(.3),0);
  for(let phase=0;phase<f;phase++){
    const point=size*f/2+phase,copy=new Float32Array(4*size);copy[4*Math.floor(point/f)]=1/f;
    blurPixels(copy,size,1,fallbackBlur(soft));
    let mass=0,mean=0,square=0;
    for(let x=0;x<size*f;x++){const u=Math.max(0,Math.min(size-1,(x+.5)/f-.5)),i=Math.min(size-2,Math.floor(u)),t=u-i,v=copy[4*i]*(1-t)+copy[4*(i+1)]*t;mass+=v;mean+=v*x;square+=v*x*x;}
    mean/=mass;close(Math.sqrt(square/mass-mean*mean)/f,soft,`a point ${phase} px into its block`,.06);
  }
});

// A canvas and an <img> as the copy reads them. filter: whether the 2D context has the canvas filter; unreadable: its
// pixels cannot be read back (another origin).
function fakeDocument({filter=true,context=true,unreadable=false}={}){
  const canvases=[];
  const createElement=tag=>{
    if(tag!=='canvas')return {tagName:tag.toUpperCase()};
    const calls=[],pixels={data:new Uint8ClampedArray(0)};
    const ctx={calls,fillStyle:'',drawImage(...args){calls.push(['drawImage',ctx.filter,...args]);},fillRect(...args){calls.push(['fillRect',ctx.fillStyle,...args]);},
      getImageData(x,y,width,height){if(unreadable)throw Error('SecurityError');calls.push(['getImageData',width,height]);
        pixels.data=new Uint8ClampedArray(4*width*height);for(let i=0;i<pixels.data.length;i+=4)pixels.data.set([120,120,120,255],i);return pixels;},
      putImageData(image){calls.push(['putImageData',image.data.length,[...image.data.slice(0,4)]]);}};
    if(filter)ctx.filter='none';
    // options: what each getContext asked for (willReadFrequently: a canvas kept in memory).
    const canvas={tagName:'CANVAS',width:300,height:150,calls,options:[],getContext:(_kind,options)=>{canvas.options.push(options??null);return context?ctx:null;}};canvases.push(canvas);return canvas;
  };
  return {createElement,canvases};
}
// Runs the fallback's scheduled slices (and the decode before them) until none is left; how many ran.
async function runSlices(tasks){
  let ran=0;
  for(let rounds=0;rounds<1000;rounds++){await new Promise(done=>setImmediate(done));if(!tasks.length)return ran;while(tasks.length){tasks.shift()();ran++;}}
  throw Error('the slices never end');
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
  const padded=document.canvases[1];assert.deepEqual(padded.calls.map(call=>call.slice(3)),[[0,0,1266,954],[9,9,1248,936]]);assert.equal(padded.width,0,'the padded picture is given back');
  assert.equal(still.picture(room),copy,'the same copy while the picture is the same');
  assert.equal(still.picture(image(room.el.src)),copy,'and for the same picture mounted again');assert.equal(document.canvases.length,2);
  const other=still.picture(image('/api/presentation/layers/demo/'+id(2),3840,2160));
  assert.notEqual(other,copy);assert.deepEqual(released,[copy.el],'the old copy is released');assert.equal(copy.el.width,0);
  assert.deepEqual([other.el.width,other.el.height],[1248,702],'a larger picture gets a copy of the same width: sigma 9.2 px of it');
  still.close();still.close();assert.deepEqual(released,[copy.el,other.el]);assert.equal(still.picture(room),null,'closed');
});

test('no copy of a film or of a picture that has not loaded, and a failed copy is not tried again',()=>{
  const still=createBackdropStill(fakeDocument());
  assert.equal(still.picture(null),null);assert.equal(still.picture({el:{tagName:'VIDEO',videoWidth:1920,videoHeight:1080,src:'/film'},width:1920,height:1080}),null,'a film');
  assert.equal(still.picture({el:{tagName:'IMG',complete:false,naturalWidth:1920,naturalHeight:1440,src:'/a'},width:1920,height:1440}),null,'still loading');
  assert.equal(still.picture({el:{tagName:'IMG',complete:true,naturalWidth:0,naturalHeight:0,src:'/a'},width:0,height:0}),null,'broken');
  const none=fakeDocument({context:false}),missing=createBackdropStill(none);
  assert.equal(missing.picture(image('/a')),null);assert.equal(missing.picture(image('/a')),null);assert.equal(none.canvases.length,1,'not tried again for the same picture');
  const sharp=createBackdropStill(fakeDocument(),{backdrop:{...BACKDROP,blur:0,dim:0}}).picture(image('/a'));
  assert.deepEqual(sharp.el.calls.map(call=>call[0]),['drawImage'],'no blur and no dim: the picture as it is');assert.equal(sharp.el.width,1920);
});

// Fynd 1 of the review (11 Nov 2026): computed at once, the fallback's blur held the main thread 128–350 ms in Chrome, on
// every iPhone (Safari has no canvas filter) whenever the player chose another background in Utseende or it loaded late,
// and the film and the dealer's speech stuttered. It is now computed on a quarter-size copy in short slices between frames.
test('without the canvas filter the copy is computed in short slices on a small copy, and until it is ready the picture itself stands in its place',async()=>{
  const plain=fakeDocument({filter:false}),tasks=[],ready=[];let clock=0;
  // Every reading of the clock is a ms later: each step of the copy costs one, and a slice may take two.
  const still=createBackdropStill(plain,{schedule:task=>tasks.push(task),onReady:()=>ready.push(clock),now:()=>clock++,sliceMs:2});
  const room=image('/a');
  assert.equal(still.picture(room),room,'at once: the picture itself, drawn where its copy will stand');
  assert.equal(still.picture(room),room,'asked again while the copy is made: the same, and no second copy');
  const ran=await runSlices(tasks);
  assert.equal(ready.length,1,'one word when the copy is ready');
  const copy=still.picture(room);assert.equal(copy.el.tagName,'CANVAS');assert.deepEqual([copy.width,copy.height],[1920,1440],'the scene still reads the picture’s size');
  // Sigma 6 / 1.3 ≈ 4.6 px of the picture, 1.25 px of the copy: 0.27 of its size (0.43 before, 0.65 with the filter).
  assert.deepEqual([copy.el.width,copy.el.height,copy.el.naturalWidth,copy.el.naturalHeight],[520,390,520,390]);assert.match(copy.el.src,/^background-backdrop-\d+$/);
  // The copy and its halving are canvases in memory, whose draws and reads do not wait on the GPU; the first canvas only asked for the filter.
  const [probe,made,half]=plain.canvases;assert.equal(made,copy.el);assert.equal(probe.width,0,'the canvas that asked for the filter is given back');
  assert.deepEqual([made.options,half.options],[[{willReadFrequently:true}],[{willReadFrequently:true}]]);
  assert.deepEqual(half.calls[0].slice(2),[room.el,0,0,960,720],'halved once from the picture');assert.equal(half.width,0,'and given back');
  assert.deepEqual(made.calls.map(call=>call[0]),['drawImage','getImageData','putImageData'],'drawn at its size, read, blurred and written back');
  // A tenth darker in its pixels, exactly (120 × 0.9 + the near-black's tenth), instead of a fillRect rounded on the canvas.
  assert.deepEqual(made.calls[2][2],[109,109,109,255]);
  // 127 steps (two draws, a read, four box passes of 16 lines, seven of the dim and the write), at most two in a slice.
  assert.ok(ran>=64,`the work is spread over many slices (${ran})`);
  assert.equal(still.picture(room),copy,'made once');
  still.close();assert.equal(copy.el.width,0);assert.equal(still.picture(room),null,'closed');
});

test('a slow copy gives way: a new picture, close() and a picture that cannot be read back',async()=>{
  const plain=fakeDocument({filter:false}),tasks=[],ready=[];
  const still=createBackdropStill(plain,{schedule:task=>tasks.push(task),onReady:()=>ready.push(1)});
  const first=image('/a'),second=image('/b',3840,1080);
  assert.equal(still.picture(first),first);
  // The player chooses another background before the first copy is ready: that copy is dropped, the new one made.
  assert.equal(still.picture(second),second,'the new picture itself at once');
  await runSlices(tasks);
  assert.equal(ready.length,1,'only the new copy is announced');assert.equal(plain.canvases[1].width,0,'the first copy is given back');
  const wide=still.picture(second);assert.deepEqual([wide.el.width,wide.el.height],[1040,293],'a panorama at its height: sigma 4.6 px, the same share');
  // Its <img> released while the copy is made (another background chosen; presentation-composition.mjs takes the old
  // picture's src away): the copy ends without a failure, and the same background mounted again gets its copy.
  const released=createBackdropStill(fakeDocument({filter:false}),{schedule:task=>tasks.push(task),onReady:()=>ready.push(4)}),gone=image('/c');
  assert.equal(released.picture(gone),gone);gone.el.naturalWidth=gone.el.naturalHeight=0;await runSlices(tasks);
  assert.deepEqual(ready,[1],'nothing to announce');const back=image('/c');assert.equal(released.picture(back),back,'mounted again: made again, not a failure');
  await runSlices(tasks);assert.deepEqual(ready,[1,4]);assert.equal(released.picture(back).el.tagName,'CANVAS');ready.pop();
  // Closed while a copy is made: nothing more is done or announced.
  const closing=createBackdropStill(fakeDocument({filter:false}),{schedule:task=>tasks.push(task),onReady:()=>ready.push(2)});
  closing.picture(first);closing.close();await runSlices(tasks);assert.deepEqual(ready,[1]);assert.equal(closing.picture(first),null);
  // A picture of another origin cannot be read back: drawn as before (no copy, no enlargement) and not tried again.
  const tainted=fakeDocument({filter:false,unreadable:true}),failing=createBackdropStill(tainted,{schedule:task=>tasks.push(task),onReady:()=>ready.push(3)});
  assert.equal(failing.picture(first),first);await runSlices(tasks);
  assert.deepEqual(ready,[1,3],'the failure is announced, so the scene is drawn as before');assert.equal(failing.picture(first),null);
  const count=tainted.canvases.length;assert.equal(failing.picture(first),null);assert.equal(tainted.canvases.length,count,'not tried again');
});

// The game's scene host with a still background, as background-pan.mjs draws it; film: the background is a film.
// filter false: a 2D context without the canvas filter (Safari), whose pixels the copy reads and writes.
function gameHost({width=1440,height=900,picture=framed,filter=true}={}){
  const host={dataset:{},style:{setProperty(){},removeProperty(){}},clientWidth:width,clientHeight:height,append(){},getBoundingClientRect:()=>({left:0,top:0,width,height}),
    addEventListener(){},removeEventListener(){}};
  const element=tag=>{
    const ctx={fillStyle:'',clearRect(){},drawImage(){},fillRect(){},setTransform(){},getImageData:(x,y,w,h)=>({data:new Uint8ClampedArray(4*w*h).fill(255)}),putImageData(){}};
    if(filter)ctx.filter='none';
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

test('without the canvas filter the scene never waits for the copy: the picture itself is drawn enlarged until it comes, and nothing moves when it does',async()=>{
  for(const [width,height] of [[1440,900],[390,844]]){
    const g=gameHost({width,height,filter:false}),r=recorder(),where=`${width}x${height}`;
    const c=createLayerComposition(g.document,composition(),{loadRuntime:r.loadRuntime,backdrop:true});
    try{
      await c.prepareClip(KEY,undefined,{kind:'idle'});c.renderFrame(FRAME);
      const waiting=r.renders.at(-1),plane=JSON.stringify(c.referencePlane());
      assert.equal(waiting.background.el.tagName,'IMG',`${where}: the first frame draws the picture itself, not an empty room`);
      assert.deepEqual(waiting.scene.backdrop,backdropGeometry(),`${where}: already enlarged where the copy will stand`);assert.equal(waiting.scene.depth,false);
      assert.equal(waiting.background.original.el,waiting.background.el,`${where}: the dealer's grade from the same picture`);
      // The held frame is painted again when the copy is ready (no animation frames here).
      for(let wait=0;wait<200&&r.renders.at(-1).background.el.tagName!=='CANVAS';wait++)await new Promise(done=>setTimeout(done,5));
      const ready=r.renders.at(-1);
      assert.equal(ready.background.el.tagName,'CANVAS',`${where}: the copy comes`);assert.equal(ready.background.original.el,waiting.background.el);
      assert.deepEqual(ready.scene,waiting.scene,`${where}: the same scene, so the same rectangles: nothing moves`);
      assert.deepEqual([ready.background.width,ready.background.height],[waiting.background.width,waiting.background.height]);
      assert.equal(JSON.stringify(c.referencePlane()),plane,`${where}: the cards' plane`);
    }finally{c.close();}
  }
});
