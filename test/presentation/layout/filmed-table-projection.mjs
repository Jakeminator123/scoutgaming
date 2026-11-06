import test from 'node:test';
import assert from 'node:assert/strict';
import { DRAGAN_KEVIN_PROFILE as profile } from '../../../packages/presentation/contracts/filmed-profiles/kevin-dragan-f15b2af1.mjs';
import { filmedFaceAtTime } from '../../../packages/presentation/contracts/filmed-profile.mjs';
import { filmRectOnFrame } from '../../../packages/presentation/contracts/dealer-framing.mjs';
import { filmedPropRect, filmedTableBinding, filmedTrackLean, filmedTransferTiming, projectFilmedFace } from '../../../services/game/public/card-presentation/filmed-table-projection.mjs';

function projection(boxes = [0,1,2,3,4,5,6]) {
  return {x:40,y:320,scale:.4,adjusted:true,boxes,
    positions:{dealer:{cx:700,cy:120},...Object.fromEntries(boxes.map(box=>[String(box+1),{cx:100+box*180,cy:350}]))},
    filmedLayout:{profileId:profile.id,tableId:'oak',layout:boxes.length===3?'mobile':'desktop',sourcePlane:{x:150,y:40,scale:.7}}};
}
const close = (actual,expected) => assert.ok(Math.abs(actual-expected)<1e-8,`${actual} != ${expected}`);

test('filmed binding requires an explicit exact profile, source plane and complete visible board seats',()=>{
  const p=projection();assert.ok(filmedTableBinding(profile,p));
  for(const edit of [p=>delete p.filmedLayout,p=>p.filmedLayout.profileId='other',p=>p.filmedLayout.layout='wide',
    p=>p.filmedLayout.sourcePlane.scale=0,p=>p.scale=NaN,p=>delete p.positions['7'],p=>p.boxes=[0,0],
    p=>p.geometryWarning='Bordet ryms inte',p=>p.boxes=[],p=>p.boxes.pop(),p=>p.offsets={'4':NaN}]){
    const invalid=structuredClone(p);edit(invalid);assert.equal(filmedTableBinding(profile,invalid),null);
  }
  const mobile=projection([4,5,6]);assert.ok(filmedTableBinding(profile,mobile));
  assert.deepEqual(Object.keys(filmedTableBinding(profile,mobile).positions),['5','6','7','dealer']);
});

test('changing source framing, board identity, seats or projection revokes the old binding',()=>{
  const p=projection(),key=filmedTableBinding(profile,p).key;
  for(const edit of [p=>p.filmedLayout.tableId='other',p=>p.filmedLayout.sourcePlane.x++,p=>p.filmedLayout.sourcePlane.scale*=2,
    p=>p.positions['4'].cy++,p=>p.x++,p=>p.y++,p=>p.scale*=2,p=>p.boxes.reverse(),p=>p.offsets={'4':1}]){
    const changed=structuredClone(p);edit(changed);assert.notEqual(filmedTableBinding(profile,changed).key,key);
  }
  assert.equal(filmedTableBinding(profile,structuredClone(p)).key,key);
});

test('every exact tracked take stays on dealer film before release even when board, card size and split anchor move',()=>{
  for(const take of profile.takes.filter(t=>profile.tracks[t.track])){
    const p=projection(),binding=filmedTableBinding(profile,p),time=take.firstFaceFrame/24;
    const face=filmedFaceAtTime(profile,take,time),pose={x:913,y:682};
    const projected=projectFilmedFace(profile,take,face,binding,pose,time,63,85);
    assert.ok(projected,take.key);
    const origin=profile.positions[take.target==='flip'?'dealer':take.target];
    for(const kind of ['q','p','body'])for(let i=0;i<face[kind].length;i++)for(let axis=0;axis<2;axis++){
      const dimension=axis?'y':'x',centre=axis?'cy':'cx';
      close(p[dimension]+(pose[dimension]+projected[kind][i][axis])*p.scale,
        binding.source[dimension]+(origin[centre]+face[kind][i][axis])*binding.source.scale);
    }
  }
});

test('the card leans into its place along the track and stands there at the release cue',()=>{
  const take=profile.takes.find(t=>t.key==='4:base'),binding=filmedTableBinding(profile,projection()),pose={x:640,y:350};
  const timing=filmedTransferTiming(profile,take),target=[[-31.5,-42.5],[31.5,-42.5],[31.5,42.5],[-31.5,42.5]];
  const at=frame=>projectFilmedFace(profile,take,filmedFaceAtTime(profile,take,frame/24),binding,pose,frame/24,63,85);
  const gap=frame=>Math.max(...at(frame).q.flatMap((p,i)=>p.map((v,axis)=>Math.abs(v-target[i][axis]))));
  assert.deepEqual(at(timing.release).q,target);assert.deepEqual(at(timing.release).p,target);assert.deepEqual(at(timing.release).body,target);
  assert.deepEqual(at(timing.end-1).q,target);
  assert.ok(gap(timing.release-1)<gap(take.firstFaceFrame),'it comes closer on the way');
  const face=filmedFaceAtTime(profile,take,timing.release/24);
  assert.equal(projectFilmedFace(profile,take,face,binding,pose,timing.end/24,63,85),null);
  assert.equal(filmedTransferTiming(profile,{...take,clearFrame:take.frames-1}),null);
  assert.equal(projectFilmedFace(profile,take,{...face,q:[[NaN,0]]},binding,pose,1,63,85),null);
});

test('the lean is the track travelled: nothing at the first face, all at the release, and it never goes back',()=>{
  for(const take of profile.takes.filter(t=>profile.tracks[t.track]&&filmedTransferTiming(profile,t))){
    const timing=filmedTransferTiming(profile,take),values=[];
    for(let frame=0;frame<=timing.release;frame++)values.push(filmedTrackLean(profile,take,frame/24));
    assert.equal(values[0],0,take.key);assert.equal(values.at(-1),1,take.key);
    values.forEach((v,i)=>assert.ok(!i||v>=values[i-1],take.key));
  }
  assert.equal(filmedTrackLean(profile,{key:'none'},1),1,'without a track nothing is left to wait for');
});

test('a measured landing without a track moves nothing before the card touches down',()=>{
  const take={...profile.takes.find(t=>t.key==='4:base'),contactFrame:20,landFrame:24,clearFrame:24},measured={...profile,tracks:{}};
  assert.equal(filmedTrackLean(measured,take,0),0);assert.equal(filmedTrackLean(measured,take,20/24),0);
  assert.equal(filmedTrackLean(measured,take,22/24),.5);assert.equal(filmedTrackLean(measured,take,24/24),1);
  const sudden={...take,contactFrame:24};
  assert.equal(filmedTrackLean(measured,sudden,23/24),0);assert.equal(filmedTrackLean(measured,sudden,24/24),1);
});

test('card view invalidates a filmed binding and sets the shape the card leans into',()=>{
  const p=projection(),raised=filmedTableBinding(profile,p);p.cardView='table';const flat=filmedTableBinding(profile,p);
  assert.notEqual(flat.key,raised.key);
  const take=profile.takes.find(t=>t.key==='4:base'),timing=filmedTransferTiming(profile,take),pose={x:640,y:350};
  const face=filmedFaceAtTime(profile,take,take.firstFaceFrame/24);
  assert.deepEqual(projectFilmedFace(profile,take,face,flat,pose,take.firstFaceFrame/24,63,85,.62),projectFilmedFace(profile,take,face,flat,pose,take.firstFaceFrame/24,63,85,1));
  assert.deepEqual(projectFilmedFace(profile,take,face,flat,pose,timing.release/24,63,85,.62).q,[[-31.5,-26.35],[31.5,-26.35],[31.5,26.35],[-31.5,26.35]]);
});

test('the filmed card is cut on its track and at rest, never before the game face takes over',()=>{
  const take=profile.takes.find(t=>t.key==='4:i'),{fps}=profile.plane,origin=profile.positions['4'],{width,height}=profile.card;
  assert.equal(filmedPropRect(profile,take,0),null);
  const rest=filmedPropRect(profile,take,(take.frames-1)/fps);
  assert.ok(rest.x<origin.cx-width/2&&rest.x+rest.width>origin.cx+width/2&&rest.y<origin.cy-height/2&&rest.y+rest.height>origin.cy+height/2);
  for(const key of ['hole:base','flip:base']){
    const row=profile.takes.find(t=>t.key===key);if(!row)continue;
    const spot=filmedPropRect(profile,row,(row.frames-1)/fps),dealer=profile.positions.dealer;
    assert.ok(spot.x<dealer.cx&&spot.x+spot.width>dealer.cx&&spot.y<dealer.cy&&spot.y+spot.height>dealer.cy,key);
  }
});

test('a card still tilted in the hand is left alone, and a measured profile has only its landing',()=>{
  const take=profile.takes.find(t=>t.key==='4:base'),{fps}=profile.plane,frame=take.offsetFrames;
  const tilted=[[0,-50],[50,0],[0,50],[-50,0]],flat=[[-40,-50],[40,-50],[40,50],[-40,50]];
  const withQuad=q=>({...profile,tracks:{...profile.tracks,[take.track]:{firstFrame:0,frames:[{q,p:q,body:q,paper:[235,235,235]}]}}});
  const early={...take,landFrame:frame+5};
  assert.equal(filmedPropRect(withQuad(tilted),early,frame/fps),null);
  assert.deepEqual(filmedPropRect(withQuad(flat),early,frame/fps),{x:profile.positions['4'].cx-45,y:profile.positions['4'].cy-55,width:90,height:110});
  assert.equal(filmedPropRect(profile,take,(take.landFrame-1)/fps,{measuredLanding:true}),null);
  assert.equal(filmedPropRect(profile,take,take.landFrame/fps,{measuredLanding:true}).width,profile.card.width+10);
});

test('a rectangle in the film plane lands where the frame draws the film, klippassning included',()=>{
  const plane={width:1080,height:1920},box={x:500,y:800,width:80,height:120};
  assert.deepEqual(filmRectOnFrame(box,plane,1080,1920,1920,1080),{x:656.25+500*.5625,y:800*.5625,width:45,height:67.5});
  const fit={schemaVersion:1,plane:{...plane,fps:24},lead:0,cuts:[],fits:[[2,0,0]]};
  assert.deepEqual(filmRectOnFrame(box,plane,1080,1920,1920,1080,undefined,fit,0),{x:656.25+500*1.125,y:800*1.125,width:90,height:135});
});
