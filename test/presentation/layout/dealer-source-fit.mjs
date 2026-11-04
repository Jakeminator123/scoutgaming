import test from 'node:test';
import assert from 'node:assert/strict';
import {validateDealerSourceFit,sourceFitAt,sourceFitFrame,sourceFitHolds,fittedDealerRect} from '../../../packages/presentation/contracts/dealer-source-fit.mjs';
import {dealerFrameRect,drawDealerFrame} from '../../../packages/presentation/contracts/dealer-framing.mjs';
import {validateVideoMetadata} from '../../../packages/presentation/contracts/video-intake.mjs';
import {extendedDealerMediaFeatures} from '../../../packages/presentation/contracts/dealer-media-features.mjs';
import {createLayerComposition} from '../../../packages/presentation/runtime/presentation-composition.mjs';
import {defaultCompositionSettings} from '../../../packages/presentation/contracts/composition-settings.mjs';
import {stageGeometry} from '../../../packages/presentation/compositor/geometry.js';
import {presentationPublicSource} from '../../../packages/presentation/public-modules.mjs';

const plane={width:1080,height:1920,fps:24};
// Kevin V3 vila_till_redo from the clip map: source frame 0 is the conditioning keyframe.
const kevinShoe={schemaVersion:1,plane,lead:1,cuts:[1],fits:[[0.9681,17,14],[0.9893,5.7,8]]};
const key={mode:'green-screen',threshold:.23,softness:.15,despill:0};

test('a measured clip placement is exact, bounded and keeps its own source-frame grid',()=>{
  assert.deepEqual(validateDealerSourceFit(kevinShoe),kevinShoe);
  assert.notEqual(validateDealerSourceFit(kevinShoe).fits[0],kevinShoe.fits[0],'normalized copy');
  for(const bad of [
    {...kevinShoe,schemaVersion:2},{...kevinShoe,extra:true},{...kevinShoe,plane:{width:1080,height:1920}},
    {...kevinShoe,cuts:[1,1],fits:[[1,0,0],[1,0,0],[1,0,0]]},{...kevinShoe,cuts:[0],fits:[[1,0,0],[1,0,0]]},
    {...kevinShoe,fits:[[1,0,0]]},{...kevinShoe,fits:[[1,0],[1,0,0]]},{...kevinShoe,fits:[[0.4,0,0],[1,0,0]]},
    {...kevinShoe,fits:[[1,1081,0],[1,0,0]]},{...kevinShoe,lead:-1},{...kevinShoe,lead:1.5},{...kevinShoe,fits:[[1,NaN,0],[1,0,0]]},
  ]) assert.throws(()=>validateDealerSourceFit(bad),error=>error.code==='invalid_dealer_source_fit');
  assert.equal(sourceFitFrame(kevinShoe,0),0);assert.equal(sourceFitFrame(kevinShoe,1/24),1);assert.equal(sourceFitFrame(kevinShoe,20/24),20);
  assert.deepEqual(sourceFitAt(kevinShoe,0),[0.9681,17,14]);assert.deepEqual(sourceFitAt(kevinShoe,1),[0.9893,5.7,8]);
  assert.equal(sourceFitHolds(kevinShoe,0),true);assert.equal(sourceFitHolds(kevinShoe,1),false);assert.equal(sourceFitHolds(null,0),false);
});

test('a presented frame time selects its own source frame on every common frame grid',()=>{
  // Presentation times are index/fps rounded to whole microseconds (media-timing.mjs);
  // 30 fps frame 16 is 0.533333 s, just below 16/30. Accept a microsecond either way,
  // and a browser that reports whole milliseconds.
  for(const fps of [24,25,30,50,60,24000/1001,30000/1001]){
    const fit={...kevinShoe,plane:{...plane,fps}};
    for(let frame=0;frame<2000;frame++){
      const us=Math.round(frame*1e6/fps);
      for(const time of [us,us-1,us+1,Math.round(us/1000)*1000].filter(value=>value>=0).map(value=>value/1e6))
        assert.equal(sourceFitFrame(fit,time),frame,`${fps} fps, ${time} s`);
    }
  }
  assert.equal(sourceFitFrame({...kevinShoe,plane:{...plane,fps:30}},0.533333),16);
  assert.equal(sourceFitFrame({...kevinShoe,plane:{...plane,fps:60}},0.016667),1);
  assert.equal(sourceFitFrame(kevinShoe,-1),0);assert.equal(sourceFitFrame(kevinShoe,NaN),0);
});

test('the fit maps every source pixel by R = s*C + t inside the unchanged framing rectangle',()=>{
  const fit={schemaVersion:1,plane,lead:0,cuts:[],fits:[[1.0191,-7.4,-1.6]]};
  for(const framing of [undefined,{scale:.8,x:.05,y:-.02}]) {
    const rect=dealerFrameRect(1080,1920,1920,1080,framing),[x,y,w,h]=rect,k=w/1080;
    for(const source of [[1080,1920],[540,960]]) {
      const [fx,fy,fw,fh]=fittedDealerRect(rect,fit,0,...source);
      for(const [u,v] of [[0,0],[540,960],[970,1025],[1080,1920]]) {
        // A plane pixel C (in either rendition) lands where its reference R would.
        const expected=[x+(1.0191*u-7.4)*k,y+(1.0191*v-1.6)*k];
        assert.ok(Math.abs(fx+u/1080*fw-expected[0])<1e-9&&Math.abs(fy+v/1920*fh-expected[1])<1e-9);
      }
    }
  }
  assert.throws(()=>fittedDealerRect([0,0,100,100],fit,0,1920,1080),/bildformat/);
  const draws=[],context={clearRect(){},fillRect(){},drawImage(...args){draws.push(args.slice(1));}};
  drawDealerFrame(context,{videoWidth:1080,videoHeight:1920},1920,1080,undefined,false,kevinShoe,5);
  assert.deepEqual(draws[0],fittedDealerRect(dealerFrameRect(1080,1920,1920,1080),kevinShoe,5,1080,1920));
  drawDealerFrame(context,{videoWidth:1080,videoHeight:1920},1920,1080,undefined);
  assert.deepEqual(draws[1],dealerFrameRect(1080,1920,1920,1080),'no fit draws exactly as before');
});

test('only blackjack idle and action clips may carry a fit, and it selects the new reader',()=>{
  const action={label:'pos1',dealerId:'kevin-v3',eventId:'deal.player.left',kind:'action',role:'standard',situation:'box0',notes:'',
    playback:'once',compositing:key,startPose:'REDO',endPose:'REDO'};
  assert.deepEqual(validateVideoMetadata({...action,sourceFit:kevinShoe},{forWrite:true}).sourceFit,kevinShoe);
  assert.equal(Object.hasOwn(validateVideoMetadata(action,{forWrite:true}),'sourceFit'),false);
  assert.throws(()=>validateVideoMetadata({...action,sourceFit:{...kevinShoe,lead:-1}},{forWrite:true}),/klippassning/i);
  const speech={label:'tal',dealerId:'kevin-v3',eventId:'speak.other',kind:'speech',role:'standard',situation:'win',notes:'',playback:'once',compositing:key};
  assert.throws(()=>validateVideoMetadata({...speech,sourceFit:kevinShoe},{forWrite:true}),/tysta gestklipp/);
  // A silent gesture is drawn like any rest/action clip, so it may carry its measured placement.
  assert.deepEqual(validateVideoMetadata({...speech,silentGesture:true,sourceFit:kevinShoe},{forWrite:true}).sourceFit,kevinShoe);
  assert.equal(extendedDealerMediaFeatures({...action,sourceFit:kevinShoe}).dealerSourceFit,true);
  assert.equal(extendedDealerMediaFeatures(action).dealerSourceFit,false);
  for(const path of ['/dealer-source-fit.mjs','/packages/presentation/contracts/dealer-source-fit.mjs'])
    assert.equal(presentationPublicSource(path),'packages/presentation/contracts/dealer-source-fit.mjs','browser can resolve the framing import');
});

const compositionFixtureDescriptor=()=>({schemaVersion:1,dealer:{enabled:true,compatibility:'per-clip'},background:{enabled:false,mode:'image',default:null,allowed:[]},
  table:{enabled:false,default:null,allowed:[]},settings:defaultCompositionSettings(),assets:[]});
function compositionFixture(){
  const host={dataset:{},clientWidth:1920,clientHeight:1080,append(){}},renders=[],canvases=[];
  const document={documentElement:{dataset:{}},querySelector:()=>host,createElement:tag=>{
    const context={draws:[],clearRect(){},fillRect(){},drawImage(...args){this.draws.push(args);}};
    const node={tagName:tag.toUpperCase(),dataset:{},style:{setProperty(){}},complete:true,setAttribute(){},remove(){},
      addEventListener(){},removeEventListener(){},getContext:()=>context};
    if(tag==='canvas')canvases.push(node);return node;
  },defaultView:{requestAnimationFrame:()=>1,cancelAnimationFrame(){}}};
  class Compositor{constructor(canvas){this.canvas=canvas;}geometry(scene){return stageGeometry(scene);}render(scene,actor){renders.push(actor.src);}dispose(){}}
  return {composition:createLayerComposition(document,compositionFixtureDescriptor(),{loadRuntime:async()=>({Compositor})}),renders,canvases};
}

test('the game compositor moves only dealer pixels, holds the measured lead and never moves the card plane',async()=>{
  const {composition:c,renders,canvases}=compositionFixture();
  const video={videoWidth:1080,videoHeight:1920,currentTime:0};
  await c.prepareClip(key,undefined,{kind:'idle'});
  assert.equal(c.renderFrame(video,undefined,0),true);
  const plane=c.referencePlane(),actor=canvases.find(node=>node.getContext().draws.length);
  const draws=actor.getContext().draws;assert.deepEqual(draws.at(-1).slice(1),dealerFrameRect(1080,1920,1920,1080));
  await c.prepareClip(key,undefined,{kind:'action',sourceFit:kevinShoe});
  const before=draws.length,frames=renders.length;
  assert.equal(c.renderFrame(video,undefined,0),true,'lead frame is a successful held presentation');
  assert.equal(draws.length,before,'source frame 0 is never drawn after a presented frame');
  assert.equal(renders.length,frames+1,'the previous frame is repainted');
  assert.equal(c.renderFrame(video,undefined,1/24),true);
  assert.deepEqual(draws.at(-1).slice(1),fittedDealerRect(dealerFrameRect(1080,1920,1920,1080),kevinShoe,1,1080,1920));
  assert.deepEqual(c.referencePlane(),plane,'landings and resting cards keep the reference plane');
  // Without mediaTime the element's own clock selects the frame.
  assert.equal(c.renderFrame({...video,currentTime:12/24}),true);
  assert.deepEqual(draws.at(-1).slice(1),fittedDealerRect(dealerFrameRect(1080,1920,1920,1080),kevinShoe,12,1080,1920));
  await c.prepareClip(key,undefined,{kind:'idle'});c.renderFrame(video,undefined,0);
  assert.deepEqual(draws.at(-1).slice(1),dealerFrameRect(1080,1920,1920,1080),'the next clip starts without the old fit');
  await assert.rejects(()=>c.prepareClip(key,undefined,{kind:'action',sourceFit:{...kevinShoe,cuts:[]}}),error=>error.code==='invalid_dealer_source_fit');
  c.close();
});

test('the very first presented frame is drawn even inside a lead, with its own segment',async()=>{
  const {composition:c,canvases}=compositionFixture();
  await c.prepareClip(key,undefined,{kind:'action',sourceFit:kevinShoe});
  assert.equal(c.renderFrame({videoWidth:1080,videoHeight:1920,currentTime:0},undefined,0),true);
  const draws=canvases.find(node=>node.getContext().draws.length).getContext().draws;
  assert.deepEqual(draws.at(-1).slice(1),fittedDealerRect(dealerFrameRect(1080,1920,1920,1080),kevinShoe,0,1080,1920));
  c.close();
});

test('a replaced composition never holds an earlier frame, and another aspect draws unfitted instead of failing',async()=>{
  const {composition:c,canvases}=compositionFixture(),video={videoWidth:1080,videoHeight:1920,currentTime:0};
  await c.prepareClip(key,undefined,{kind:'idle'});c.renderFrame(video,undefined,0);
  const draws=canvases.find(node=>node.getContext().draws.length).getContext().draws,count=draws.length;
  c.replace(compositionFixtureDescriptor());
  await c.prepareClip(key,undefined,{kind:'action',sourceFit:kevinShoe});
  assert.equal(c.renderFrame(video,undefined,0),true);
  assert.equal(draws.length,count+1,'the lead frame is drawn after replace, not the old frame');
  assert.deepEqual(draws.at(-1).slice(1),fittedDealerRect(dealerFrameRect(1080,1920,1920,1080),kevinShoe,0,1080,1920));
  assert.equal(c.renderFrame({videoWidth:1920,videoHeight:1080,currentTime:2/24},undefined,2/24),true);
  assert.deepEqual(draws.at(-1).slice(1),dealerFrameRect(1920,1080,1920,1080),'wrong aspect: unfitted, clip continues');
  c.close();
});
