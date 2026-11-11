import {retainAvailableLaneMaterials} from '../../../packages/presentation/contracts/material-availability.mjs';
import {cloudPresentationFixture} from '../../../apps/admin/test/fixtures/cloud-presentation.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createPresentationApi} from '../../../services/game/presentation/presentation-api.mjs';
import {presentationCapabilitiesResponse} from '../../../services/game/presentation/presentation-capabilities.mjs';
import {defaultCompositionSettings,defaultBlackjackTableGeometry,defaultBlackjackAutoScale,validateCompositionSettings,sceneForComposition,dealerLayering} from '../../../packages/presentation/contracts/composition-settings.mjs';
import {foregroundLayering} from '../../../packages/presentation/runtime/published-scene.mjs';
import {desktopSceneStill} from '../../../packages/presentation/runtime/scene-still.mjs';
import {validateComposition,createLayerComposition,clipCompositing} from '../../../packages/presentation/runtime/presentation-composition.mjs';
import {compositionRuntimeResponse} from '../../../services/game/presentation/composition-runtime.mjs';
import {stageGeometry,tableRect,backgroundRect,detailPasses,splitRowIn,railLine,railAt,sceneHeadroom} from '../../../packages/presentation/compositor/geometry.js';
import {zoomComposition} from '../../../apps/admin/lib/composition-zoom.mjs';
import {keyAlpha} from '../../../packages/presentation/contracts/clip-fit-measure.mjs';
import {dealerPlaneSpan,keyGreenPixels} from '../../../packages/presentation/contracts/dealer-framing.mjs';
import {contourInSpan,handsContour} from '../../../packages/presentation/compositor/compositor.js';
import {lobbyFilterGraph} from '../../../packages/presentation/server/lobby-media-derivation.mjs';
import {Compositor,renderScale,pickSkin,DEFAULT_SKIN,contourOnDealer,contourRow,contactShadowOutline,splitBodyAlpha,MAX_CONTOUR_POINTS,SHADOW_CANVAS,roomGradeFromPixels,feltReference,toneColour,toneOf,sceneToneFromPixels,dealerToneFromPixels,toneGain,DEALER_TONE_STEP,TONE,TONE_LIMITS,TABLE_REGION,toneView,viewSkip,WARMTH_PARTS,dimContrast,softenContrast,EDGE,EDGE_TAPS,edgeSettings,edgeAlpha,edgeMatte,edgeSpill,edgeUnmix,HAND_SHADOW,SCENE_DEPTH,FILM_GRAIN,laplaceVariance,backgroundSharpness,depthStrength,depthRadius,silhouetteSignature,grainOffset,solidMatte,propQuad,propQuadCoverage,PROP_QUAD_GROW,PROP_QUAD_SOFT,belowRail} from '../../../packages/presentation/compositor/compositor.js';
import {SCENE_STANDARD} from '../../../packages/presentation/contracts/scene-standard.mjs';
import {TABLE_STANDARD} from '../../../packages/presentation/contracts/table-standard.mjs';
import {DETAIL_KINDS,detailsInDrawOrder} from '../../../packages/presentation/contracts/scene-details.mjs';
import {createSeedProject,addDealer,defaultPresentationLane,validateProject} from '../../../packages/presentation/contracts/studio-model.mjs';
import {buildPresentationPackage,layerAssetPath} from '../../../packages/presentation/contracts/presentation-layers.mjs';
import {withPackagePresentation,readPackagePresentation} from '../../../packages/presentation/server/presentation-package.mjs';
import {createGameEntrySelector} from '../../../packages/presentation/server/game-entry-selector.mjs';
import {decorateGameEntryHtml} from '../../../services/game/public/game-entry-contract.mjs';
import { validateGameLanes } from '../../../packages/presentation/contracts/game-lanes.mjs';
import {gameLaneFromDocument} from '../../../packages/presentation/contracts/game-selection.mjs';
import {layoutGameOverlay,BLACKJACK_COMPACT_QUERY,isStandingPhone} from '../../../packages/presentation/runtime/game-overlay-layout.mjs';
const key={mode:'green-screen',threshold:.23,softness:.15,despill:0};
test('independent anchors survive project save and frozen publication; later drafts cannot move published cards',()=>{
  const settings=defaultCompositionSettings(),board=defaultBlackjackTableGeometry(asset('table',2).id);settings.blackjackTables=[board];
  board.mobile.anchors={cards:{target:'dealer',rect:{x:-.3,y:.2,width:1.6,height:.8}}};
  board.desktop.anchors={bets:{target:'scene',rect:{x:.1,y:.2,width:.5,height:.4}}};
  const {project,pack,descriptor}=fixture('nora','Nora',settings);
  validateProject(JSON.parse(JSON.stringify(project)));
  assert.deepEqual(validateComposition(descriptor).settings,settings);
  const frozen=structuredClone(readPackagePresentation(pack));
  project.lanes[0].composition.blackjackTables[0].mobile.anchors.cards.rect.x=.9;
  assert.deepEqual(readPackagePresentation(pack),frozen);
  assert.equal(frozen.lanes[0].composition.blackjackTables[0].mobile.anchors.cards.rect.x,-.3);
});

test('saved scene zoom keeps all layer coordinates around the same centre at every viewport size',()=>{
  const settings=defaultCompositionSettings();settings.tableFront=true;
  for(const layout of ['mobile','desktop']) {
    Object.assign(settings[layout].dealer,{scale:1.2,x:.08,y:-.03});
    Object.assign(settings[layout].background,{scale:1.1,x:-.05,y:.06});
    Object.assign(settings[layout].table,{width:.8,x:.02,y:.2});
    const original=structuredClone(settings),factor=1.1;
    const zoomed=zoomComposition(settings,layout,factor);
    const before=sceneForComposition(settings,layout),after=sceneForComposition(zoomed,layout);
    const a=stageGeometry(before),b=stageGeometry(after);
    for(const asset of [{width:1672,height:941},{width:720,height:1280}]) {
      const rects=[[[a.x,a.y,1080*a.s,1920*a.s],[b.x,b.y,1080*b.s,1920*b.s]],
        [backgroundRect(before,asset,a.dims),backgroundRect(after,asset,b.dims)],
        [tableRect(before,asset,a),tableRect(after,asset,b)]];
      for(const viewportWidth of [390,768,1440]) for(const [oldRect,newRect] of rects) {
        const viewportScale=viewportWidth/a.dims[0];
        for(let i=0;i<4;i++) {
          const pivot=i<2?a.dims[i]/2:0;
          assert.ok(Math.abs(newRect[i]*viewportScale-(pivot+(oldRect[i]-pivot)*factor)*viewportScale)<1e-8);
        }
      }
    }
    const restored=zoomComposition(zoomed,layout,1/factor);
    for(const role of ['dealer','background','table']) for(const field of Object.keys(settings[layout][role]))
      assert.ok(Math.abs(restored[layout][role][field]-settings[layout][role][field])<1e-12);
    assert.deepEqual(zoomed[layout==='mobile'?'desktop':'mobile'],settings[layout==='mobile'?'desktop':'mobile']);
    assert.deepEqual(settings,original);assert.equal(zoomed.tableFront,true);
  }
});

test('zoom rejects a whole step at scale or position limits without mutating saved profiles',()=>{
  const settings=defaultCompositionSettings();
  settings.blackjackTables=[defaultBlackjackTableGeometry('10000000-0000-4000-8000-000000000001')];
  assert.deepEqual(zoomComposition(settings,'desktop',1.1).blackjackTables,settings.blackjackTables);
  for(const [role,field,value,factor] of [['dealer','scale',4,1.1],['background','scale',.1,1/1.1],['table','width',4,1.1],['table','y',-2,1.1],['dealer','x',2,1.1]]) {
    const source=structuredClone(settings);source.desktop[role][field]=value;const original=structuredClone(source);
    assert.throws(()=>zoomComposition(source,'desktop',factor));assert.deepEqual(source,original);
  }
  for(const factor of [NaN,Infinity,0,-1])assert.throws(()=>zoomComposition(settings,'desktop',factor));
  assert.throws(()=>zoomComposition(settings,'unknown',1.1));
});
function asset(role,n){const value={schemaVersion:1,id:`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,role,label:role,sha256:'a'.repeat(64),size:128,contentType:'image/png',width:720,height:1280};return {...value,pathname:layerAssetPath(value)};}
function fixture(dealerId='nora',label='Nora',settings=defaultCompositionSettings()){
  let project=addDealer(createSeedProject(),dealerId,label); const lane=defaultPresentationLane(dealerId),background=asset('background',1),table=asset('table',2);
  lane.id=`${dealerId}-lane`;lane.dealers=[dealerId];lane.layers.dealer={enabled:true,default:dealerId,allowed:[dealerId]};
  lane.layers.background={enabled:true,mode:'image',default:background.id,allowed:[background.id]};
  lane.layers.table={enabled:true,default:table.id,allowed:[table.id]};lane.composition=settings;
  project.lanes=[lane];project.layerAssets=[background,table];
  const serverLane={schemaVersion:1,id:lane.id,label,renderer:'portrait-video',dealer:dealerId,mediaCollection:`${dealerId}-presentation`};
  const administration={gameLane:lane.id,gameLanes:[serverLane]};
  const cloud=cloudPresentationFixture({project,lanes:[lane]});project=cloud.project;const presentation=cloud.presentation;
  const pack={operatorId:'north',revision:1,lanes:[lane.id],games:['blackjack'],tables:[],branding:withPackagePresentation({},presentation)};
  const descriptor={schemaVersion:1,dealer:{enabled:true,compatibility:'per-clip'},background:lane.layers.background,table:lane.layers.table,settings:lane.composition,
    assets:presentation.assets.map(({id,role,label,contentType})=>({id,role,label,contentType,src:`/api/presentation/layers/north/${id}`}))};
  return {project,lane,administration,presentation,pack,descriptor};
}
test('shared placements reject nonfinite or unknown fields and table placement stays independent of dealer',()=>{
  const settings=defaultCompositionSettings();assert.equal(settings.tableFront,false);
  for(const change of [s=>s.mobile.dealer.x=Infinity,s=>s.desktop.table.width=0,s=>s.tableFront=1,s=>s.mobile.background.provider='secret']){
    const changed=structuredClone(settings);change(changed);assert.throws(()=>validateCompositionSettings(changed));}
  const scene=sceneForComposition(settings,'desktop'),table={width:720,height:1280};
  const initial=tableRect(scene,table,stageGeometry(scene));scene.stage.desktop={scale:3,x:1,y:-1};
  assert.deepEqual(tableRect(scene,table,stageGeometry(scene)),initial);
  assert.equal(initial[2],607.5);assert.equal(scene.show.cards,false);
});

test('optional table geometry is strict, frozen with publication, and absent from legacy defaults',()=>{
  assert.equal(Object.hasOwn(defaultCompositionSettings(),'blackjackTables'),false);
  const settings=defaultCompositionSettings();settings.blackjackTables=[defaultBlackjackTableGeometry(asset('table',2).id)];
  assert.deepEqual(validateCompositionSettings(settings),settings);
  for(const change of [s=>s.blackjackTables.push(s.blackjackTables[0]),s=>s.blackjackTables[0].tableId='oak',
    s=>s.blackjackTables[0].mobile.seats.pop(),s=>s.blackjackTables[0].desktop.seats.push({}),
    s=>s.blackjackTables[0].mobile.dealer.x=NaN,s=>s.blackjackTables[0].mobile.cardWidth=0,
    s=>s.blackjackTables[0].mobile.seats[0].bet.y=1.01,s=>s.blackjackTables[0].mobile.seats[0].dealClip='unreviewed']){
    const invalid=structuredClone(settings);change(invalid);assert.throws(()=>validateCompositionSettings(invalid));
  }
  const {project,pack,descriptor}=fixture('nora','Nora',settings);
  assert.deepEqual(validateComposition(descriptor).settings.blackjackTables,settings.blackjackTables);
  const frozen=structuredClone(readPackagePresentation(pack));
  project.lanes[0].composition.blackjackTables[0].mobile.dealer.x=.8;
  assert.deepEqual(readPackagePresentation(pack),frozen);
  assert.equal(frozen.lanes[0].composition.blackjackTables[0].mobile.dealer.x,.5);
  for(const change of [p=>p.lanes[0].layers.table.allowed=[],p=>p.layerAssets=p.layerAssets.filter(row=>row.role!=='table'),
    p=>p.layerAssets.find(row=>row.role==='table').game='roulette']){
    const invalid=structuredClone(project);change(invalid);assert.throws(()=>validateProject(invalid));
  }
  const invalid=structuredClone(descriptor);invalid.settings.blackjackTables[0].tableId=asset('table',9).id;
  assert.throws(()=>validateComposition(invalid));
});

test('under-cards is optional per board layout, strictly validated and preserved in the frozen package',()=>{
  for(const layout of ['mobile','desktop']){
    const settings=defaultCompositionSettings(),tableId=asset('table',2).id,board=defaultBlackjackTableGeometry(tableId);
    assert.equal(Object.hasOwn(board.mobile,'betMode'),false);assert.equal(Object.hasOwn(board.desktop,'betMode'),false);
    board[layout].betMode='under-cards';settings.blackjackTables=[board];
    assert.deepEqual(validateCompositionSettings(settings,{tableIds:[tableId],assets:[asset('table',2)]}),settings);
    const {project,pack,descriptor}=fixture('nora','Nora',settings);
    assert.equal(validateComposition(descriptor).settings.blackjackTables[0][layout].betMode,'under-cards');
    delete project.lanes[0].composition.blackjackTables[0][layout].betMode;
    assert.equal(readPackagePresentation(pack).lanes[0].composition.blackjackTables[0][layout].betMode,'under-cards');
    for(const betMode of [undefined,null,'','manual','under_cards',false,{}]){
      const invalid=structuredClone(settings);invalid.blackjackTables[0][layout].betMode=betMode;
      assert.throws(()=>validateCompositionSettings(invalid));
    }
  }
});

test('room-specific table A uses its exact geometry without rewriting a shared A+B composition',async()=>{
  const f=fixture(),a=f.project.layerAssets.find(row=>row.role==='table'),b=asset('table',3),lane=f.project.lanes[0];
  f.project.layerAssets.push(b);lane.layers.table.allowed.push(b.id);
  lane.composition.blackjackTables=[defaultBlackjackTableGeometry(a.id),defaultBlackjackTableGeometry(b.id)];
  lane.composition.blackjackTables[1].mobile.dealer.y=.3;
  const cloud=cloudPresentationFixture({project:f.project,lanes:[lane],assets:f.project.layerAssets});
  f.pack.branding=withPackagePresentation({roomOverrides:{'room-a':{table:a.id}}},cloud.presentation);f.pack.tables=['room-a'];
  f.administration.rooms=[{schemaVersion:2,id:'room-a',name:'A',operatorId:'north',presentationLaneId:lane.id,gameLaneId:f.administration.gameLanes[0].id,state:'live'}];
  f.pack.rooms=structuredClone(f.administration.rooms);
  const before=structuredClone({project:f.project,pack:f.pack});
  const select=createGameEntrySelector({policy:{readGameConfiguration(){},readSaved:async()=>({project:f.project,administration:f.administration})},packages:{resolve:async()=>({operator:{id:'north'},package:f.pack})}});
  const result=await select('operator=north&table=room-a');assert.equal(result.status,200);
  assert.equal(result.selection.branding.table,a.id);
  assert.equal(validateComposition(result.selection.composition).settings.blackjackTables.length,2);
  assert.deepEqual({project:f.project,pack:f.pack},before);
});

test('runtime geometry follows only the selected exact table and warns for unconfigured choices',async()=>{
  const settings=defaultCompositionSettings(),tableId=asset('table',2).id;
  settings.blackjackTables=[defaultBlackjackTableGeometry(tableId)];
  const {descriptor}=fixture('nora','Nora',settings),other=asset('table',3);
  descriptor.assets.push({id:other.id,role:'table',label:'Other',contentType:other.contentType,src:`/api/presentation/layers/north/${other.id}`});
  descriptor.table.allowed.push(other.id);
  const host={dataset:{},clientWidth:390,clientHeight:844,append(){}};
  const document={documentElement:{dataset:{}},querySelector:()=>host,createElement:tag=>({tagName:tag.toUpperCase(),dataset:{},style:{setProperty(){}},complete:true,naturalWidth:1672,naturalHeight:941,
    setAttribute(){},remove(){},addEventListener(){},removeEventListener(){},getContext:()=>({clearRect(){},drawImage(){}})})};
  class SharedCompositor{constructor(canvas){this.canvas=canvas;}geometry(scene){return stageGeometry(scene);}tableGeometry(scene,image){return Compositor.prototype.tableGeometry.call(this,scene,image);}render(){}dispose(){}}
  const c=createLayerComposition(document,descriptor,{loadRuntime:async()=>({Compositor:SharedCompositor})});
  await c.prepareClip(key,undefined,{kind:'idle'});c.renderFrame({videoWidth:1080,videoHeight:1920});
  assert.equal(c.referencePlane().tableGeometry.tableId,tableId);
  c.setTable(other.id);assert.equal(c.referencePlane().tableGeometry,undefined);assert.match(c.referencePlane().geometryWarning,/saknar egna/);
  assert.equal(c.referencePlane().sourceAligned,false);
  c.setTable(tableId);assert.equal(c.referencePlane().tableGeometry.tableId,tableId);
  c.close();
});

test('saved scenes and board anchors follow phone rotation in both directions while controls keep their compact breakpoint',async()=>{
  for(const mode of ['legacy','board','hidden-table']){
    const configured=mode!=='legacy';
    const settings=defaultCompositionSettings();
    if(configured)settings.blackjackTables=[defaultBlackjackTableGeometry(asset('table',2).id)];
    const {descriptor}=fixture('nora','Nora',settings),renders=[];
    if(mode==='hidden-table')descriptor.table.enabled=false;
    const saved=structuredClone(descriptor),host={dataset:{},clientWidth:390,clientHeight:844,append(){}};
    const document={defaultView:{matchMedia(query){assert.equal(query,BLACKJACK_COMPACT_QUERY);return {get matches(){return host.clientWidth<=860;}};}},documentElement:{dataset:{}},querySelector:()=>host,
      createElement:tag=>({tagName:tag.toUpperCase(),dataset:{},style:{setProperty(){}},complete:true,naturalWidth:1672,naturalHeight:941,setAttribute(){},remove(){},addEventListener(){},removeEventListener(){},getContext:()=>({clearRect(){},drawImage(){}})})};
    class SharedCompositor{constructor(canvas){this.canvas=canvas;}geometry(scene){return stageGeometry(scene);}tableGeometry(scene,image){return tableRect(scene,image,this.geometry(scene));}render(scene){renders.push(scene);}dispose(){}}
    const c=createLayerComposition(document,descriptor,{loadRuntime:async()=>({Compositor:SharedCompositor})});
    try{
      await c.prepareClip(key,undefined,{kind:'idle'});
      for(const [width,height]of [[390,844],[844,390],[390,844],[412,915],[915,412],[412,915],[900,1200],[860,1200],[861,1200],[860,390],[861,390]]){
        host.clientWidth=width;host.clientHeight=height;c.renderFrame({videoWidth:1080,videoHeight:1920});
        // Bordsstandarden: both scenes carry all seven boxes, so a portrait window always gets the portrait scene.
        const hudCompact=width<=860,overlayCompact=isStandingPhone(width,height),expected=width<height?'mobile':'desktop',where=`${mode} ${width}x${height}`;
        assert.equal(renders.at(-1).layout,expected,where);
        assert.deepEqual(c.gameUi(),settings[hudCompact?'mobile':'desktop'].gameUi,`${where}: compact controls`);
        if(mode!=='board'){
          const plane=c.referencePlane();assert.equal(plane.tableGeometry,undefined);
          const boxes=[0,1,2,3,4,5,6],result=layoutGameOverlay(plane,boxes,{left:12,right:width-12,top:80,bottom:height-12},{compact:overlayCompact});
          assert.deepEqual(result.seats.map(row=>row.box),boxes);
          continue;
        }
        const plane=c.referencePlane();assert.equal(plane.tableLayout,expected,where);
        const geometry=settings.blackjackTables[0][expected],cardFrame=plane.cardsRect??plane.rect,betFrame=plane.betsRect??plane.rect;
        {
          const boxes=[0,1,2,3,4,5,6],result=layoutGameOverlay(plane,boxes,{left:12,right:width-12,top:80,bottom:height-12},{compact:overlayCompact});
          assert.deepEqual(result.seats.map(row=>row.box),boxes);
          assert.equal(Object.keys(result.positions).length,boxes.length+1);
          boxes.forEach((box,index)=>{
            const anchor=geometry.seats[box],card=result.positions[String(box+1)],bet=result.seats[index];
            const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${where} box ${box}: ${a} != ${b}`);
            close(result.x+card.cx*result.scale,cardFrame.x+anchor.card.x*cardFrame.width);
            close(result.y+card.cy*result.scale,cardFrame.y+anchor.card.y*cardFrame.height);
            // A standing phone spreads its seven touch targets round the middle box; landscape keeps every saved bet.
            if(!overlayCompact||box===3)close(bet.x,betFrame.x+anchor.bet.x*betFrame.width);
            close(bet.y,betFrame.y+anchor.bet.y*betFrame.height);
          });
        }
      }
      assert.deepEqual(descriptor,saved,'rotation never rewrites the published settings');
    }finally{c.close();}
  }
});

test('alpha layers stay visible with or without board geometry; disabled layers stay hidden',async()=>{
  for(const withBoard of [false,true])for(const [clientWidth,clientHeight]of [[390,844],[1920,1080]])for(const enabled of [true,false]){
    const settings=defaultCompositionSettings();if(withBoard)settings.blackjackTables=[defaultBlackjackTableGeometry(asset('table',2).id)];
    const {descriptor}=fixture('nora','Nora',settings);descriptor.table.enabled=enabled;
    const renders=[],host={dataset:{},clientWidth,clientHeight,append(){}};
    const document={documentElement:{dataset:{}},querySelector:()=>host,createElement:tag=>({tagName:tag.toUpperCase(),dataset:{},style:{setProperty(){}},complete:true,naturalWidth:1672,naturalHeight:941,
      setAttribute(){},remove(){},addEventListener(){},removeEventListener(){},getContext:()=>({clearRect(){},drawImage(){}})})};
    class SharedCompositor{constructor(canvas){this.canvas=canvas;}geometry(scene){return stageGeometry(scene);}tableGeometry(scene,image){return tableRect(scene,image,this.geometry(scene));}render(scene){renders.push(scene);}dispose(){}}
    const c=createLayerComposition(document,descriptor,{loadRuntime:async()=>({Compositor:SharedCompositor})});
    await c.prepareClip({mode:'alpha'},undefined,{kind:'idle'});c.renderFrame({videoWidth:1080,videoHeight:1920});
    assert.equal(renders.at(-1).key.enabled,false);assert.equal(renders.at(-1).show.table,enabled);assert.equal(renders.at(-1).show.background,true);
    assert.equal(Boolean(c.referencePlane().tableGeometry),enabled&&withBoard);
    descriptor.background.enabled=false;c.replace(descriptor);
    await c.prepareClip({mode:'alpha'},undefined,{kind:'idle'});c.renderFrame({videoWidth:1080,videoHeight:1920});
    assert.equal(renders.at(-1).show.background,false);assert.equal(renders.at(-1).show.table,enabled);
    c.close();
  }
});
test('compositor uses the same actor frame with explicit table order and never paints game cards',()=>{
  for(const tableFront of [false,true]){const calls=[],settings=defaultCompositionSettings();settings.tableFront=tableFront;
    const scene=sceneForComposition(settings,'mobile',{background:false},{enabled:true});
    const actor={},table={el:{table:true},width:720,height:1280};
    const compositor={ready:true,gl:{COLOR_BUFFER_BIT:1,viewport(){},clearColor(){},clear(){}},canvas:{},geometry:stageGeometry,draw:source=>calls.push(source===actor?'actor':'table'),paintCards(){calls.push('project-cards');}};
    Compositor.prototype.render.call(compositor,scene,actor,new Map([['table',table]]),[],null);
    assert.deepEqual(calls,tableFront?['actor','table','project-cards']:['table','project-cards','actor']);}
});

test('render forwards the per-frame prop card to dealer passes only, and nothing when absent',()=>{
  const settings=defaultCompositionSettings();settings.tableFront=false;
  const scene=sceneForComposition(settings,'mobile',{background:false},{enabled:true});scene.layerMode='split';
  const actor={},table={el:{table:true},width:720,height:1280},calls=[];
  const compositor={ready:true,gl:{COLOR_BUFFER_BIT:1,viewport(){},clearColor(){},clear(){}},canvas:{},geometry:stageGeometry,
    draw:(source,rect,options)=>calls.push([source===actor?'actor':'table',options?.propCard??null,options?.pass??0]),paintCards(){}};
  const propCard={x:870,y:416,width:191,height:68};scene.propCard=propCard;
  Compositor.prototype.render.call(compositor,scene,actor,new Map([['table',table]]),[],null);
  assert.deepEqual(calls,[['actor',propCard,1],['table',null,0],['actor',null,3],['actor',propCard,2]],'the hands\' shadow (pass 3) has no card to key');
  delete scene.propCard;calls.length=0;
  Compositor.prototype.render.call(compositor,scene,actor,new Map([['table',table]]),[],null);
  assert.deepEqual(calls,[['actor',null,1],['table',null,0],['actor',null,3],['actor',null,2]]);
});

// dealerSplit: the dealer's contact row (Vera's waist at 739/1920 of her plane). Optional and strict; absent is the old scene.
const split=(y=.385,edit=()=>{})=>{const settings=defaultCompositionSettings();settings.dealerSplit={y};edit(settings);return settings;};
// Draw calls of one composite render: [source, pass, splitY] for the dealer, [source, pass] for the table.
function passes(scene){
  const actor={},table={el:{table:true},width:720,height:1280},calls=[];
  const compositor={ready:true,gl:{COLOR_BUFFER_BIT:1,viewport(){},clearColor(){},clear(){}},canvas:{},geometry:stageGeometry,paintCards(){},
    draw:(source,rect,options)=>calls.push(source===actor?['actor',options?.pass??0,options?.splitY]:['table',options?.pass??0])};
  Compositor.prototype.render.call(compositor,scene,actor,new Map([['table',table]]),[],null);
  return calls;
}
test('dealerSplit is optional and strict, frozen with publication, and absent from defaults and older packages',()=>{
  const legacy=defaultCompositionSettings();
  assert.equal(Object.hasOwn(legacy,'dealerSplit'),false);
  assert.deepEqual(dealerLayering(legacy),{layerMode:'full',splitY:.4});assert.deepEqual(dealerLayering(null),{layerMode:'full',splitY:.4});
  const old=sceneForComposition(legacy,'desktop');assert.equal(old.layerMode,'full');assert.equal(old.splitY,.4);
  const settings=split();
  assert.deepEqual(validateCompositionSettings(settings),settings);
  for(const layout of ['mobile','desktop']){const scene=sceneForComposition(settings,layout);
    assert.equal(scene.layerMode,'split');assert.equal(scene.splitY,.385);assert.equal(scene.tableFront,false);}
  for(const dealerSplit of [null,undefined,.4,[],{},{y:0},{y:1},{y:-.1},{y:1.2},{y:NaN},{y:Infinity},{y:'.4'},{y:null},{y:.4,x:0},{splitY:.4}])
    assert.throws(()=>validateCompositionSettings({...defaultCompositionSettings(),dealerSplit}),/Invalid composition settings/,JSON.stringify(dealerSplit));
  for(const y of [.001,.5,.999])assert.equal(validateCompositionSettings(split(y)).dealerSplit.y,y);
  // The frozen package carries the contact row; a package frozen without it keeps the whole-dealer scene.
  const {pack,descriptor,project}=fixture('nora','Nora',settings);
  assert.deepEqual(validateComposition(descriptor).settings.dealerSplit,{y:.385});
  const frozen=structuredClone(readPackagePresentation(pack));
  project.lanes[0].composition.dealerSplit.y=.5;
  assert.deepEqual(readPackagePresentation(pack),frozen);assert.deepEqual(frozen.lanes[0].composition.dealerSplit,{y:.385});
  const before=readPackagePresentation(fixture('nora','Nora',defaultCompositionSettings()).pack).lanes[0].composition;
  assert.equal(Object.hasOwn(before,'dealerSplit'),false);assert.equal(sceneForComposition(before,'mobile').layerMode,'full');
});
test('a dealerSplit draws her body before the table and her hands after it; without it the dealer passes over the table as before',()=>{
  assert.deepEqual(passes(sceneForComposition(split(),'mobile',{background:false},{enabled:true})),[['actor',1,.385],['table',0],['actor',3,.385],['actor',2,.385]]);
  assert.deepEqual(passes(sceneForComposition(defaultCompositionSettings(),'mobile',{background:false},{enabled:true})),[['table',0],['actor',0,.4]]);
  // tableFront still puts the whole dealer behind the table, split or not (roulette's own table).
  assert.deepEqual(passes(sceneForComposition(split(.385,s=>{s.tableFront=true;}),'desktop',{background:false},{enabled:true})),[['actor',0,.385],['table',0]]);
});
test('Canvas2D splits at the dealerSplit row when no hand matte is given',()=>withCpuCompositor(f=>{
  Object.assign(f.scene,sceneForComposition(split(),'desktop',{background:false,table:false}));delete f.scene.handmatte;
  // The fixture's one pixel is the top row: above the contact row it belongs to the body, not the hands.
  f.render();const {cpu}=f.compositor;
  assert.equal(cpu.body.context.output[3],255);assert.equal(cpu.hands.context.output[3],0);
}));
test('a published scene keeps its dealerSplit without a hand matte, and roulette hand regions still win',()=>{
  const settings=split(),scene=sceneForComposition(settings,'mobile');
  foregroundLayering(scene,settings,'dealer-foreground');
  assert.deepEqual([scene.handmatte,scene.layerMode,scene.tableFront],['dealer-foreground','split',false]);
  // The next clip without polygons returns to the contact row, not to a whole dealer over the table.
  foregroundLayering(scene,settings);
  assert.equal(Object.hasOwn(scene,'handmatte'),false);assert.deepEqual([scene.layerMode,scene.splitY,scene.tableFront],['split',.385,false]);
  assert.deepEqual(passes({...scene,show:{...scene.show,dealer:true,table:true},key:{...scene.key,enabled:true}}),[['actor',1,.385],['table',0],['actor',3,.385],['actor',2,.385]]);
  // Without the field the published scene is unchanged: the whole dealer in front, tableFront from the settings.
  for(const [value,tableFront] of [[defaultCompositionSettings(),false],[{...defaultCompositionSettings(),tableFront:true},true],[null,false]]){
    const plain=sceneForComposition(value??defaultCompositionSettings(),'mobile');plain.handmatte='stale';plain.layerMode='split';
    foregroundLayering(plain,value);
    assert.deepEqual([Object.hasOwn(plain,'handmatte'),plain.layerMode,plain.splitY,plain.tableFront],[false,'full',.4,tableFront]);
  }
});
test('scene stills split the dealer at the contact row like the compositor; legacy, tableFront and table-less stills are unchanged',()=>{
  const sizes={background:{width:1920,height:1080},table:{width:400,height:200},dealer:true};
  const legacy=desktopSceneStill({composition:defaultCompositionSettings(),...sizes});
  assert.deepEqual(legacy.layers.map(row=>[row.role,row.rows]),[['background',undefined],['table',undefined],['dealer',undefined]]);
  const still=desktopSceneStill({composition:split(),...sizes});
  assert.deepEqual(still.layers.map(row=>[row.role,row.rows]),[['background',undefined],['dealer',[0,.385]],['table',undefined],['dealer',[.385,1]]]);
  assert.deepEqual(still.layers[1].rect,legacy.layers[2].rect);assert.deepEqual(still.layers[3].rect,legacy.layers[2].rect);
  assert.deepEqual(desktopSceneStill({composition:split(.385,s=>{s.tableFront=true;}),...sizes}).layers.map(row=>[row.role,row.rows]),[['background',undefined],['dealer',undefined],['table',undefined]]);
  assert.deepEqual(desktopSceneStill({composition:split(),...sizes,table:null}).layers.map(row=>[row.role,row.rows]),[['background',undefined],['dealer',undefined]]);
});

test("skin eyedropper takes the median hue and saturation of skin pixels and keeps Kevin's default below fifty",()=>{
  assert.deepEqual([...DEFAULT_SKIN],[.07,.45]);assert.ok(Object.isFrozen(DEFAULT_SKIN));
  const px=(r,g,b,n)=>Array.from({length:n},()=>[r,g,b,255]).flat();
  const few=Uint8ClampedArray.from(px(200,140,110,49));
  assert.deepEqual(pickSkin(few),[.07,.45]);assert.deepEqual(pickSkin(few,[.1,.2]),[.1,.2]);
  assert.notEqual(pickSkin(few),DEFAULT_SKIN,'a copy, never the frozen default itself');
  // 30 + 31 skin pixels of two tones; green screen, black suit, white shirt and magenta are not skin.
  const data=Uint8ClampedArray.from([...px(200,140,110,30),...px(220,120,100,31),...px(30,200,40,40),...px(20,20,25,40),...px(250,250,250,40),...px(250,50,250,40)]);
  const [hue,sat]=pickSkin(data);
  assert.ok(Math.abs(hue-1/36)<1e-9,'median hue is the 31st sorted value: tone (220,120,100)');
  assert.ok(Math.abs(sat-120/220)<1e-9,'median saturation is likewise the second tone');
});

function withGlCompositor(run) {
  const names=['document','HTMLVideoElement'],previous=names.map(name=>Object.getOwnPropertyDescriptor(globalThis,name));
  const calls=[],shaders=[];let samples=0,samplePixels=[];
  const gl={COLOR_BUFFER_BIT:1,VERTEX_SHADER:'vertex',FRAGMENT_SHADER:'fragment',COMPILE_STATUS:1,LINK_STATUS:1,ARRAY_BUFFER:1,STATIC_DRAW:1,FLOAT:1,BLEND:1,ONE:1,ONE_MINUS_SRC_ALPHA:1,
    UNPACK_PREMULTIPLY_ALPHA_WEBGL:1,TEXTURE_2D:1,RGBA:1,UNSIGNED_BYTE:1,TEXTURE0:0,TEXTURE_MIN_FILTER:1,TEXTURE_MAG_FILTER:1,TEXTURE_WRAP_S:1,TEXTURE_WRAP_T:1,LINEAR:1,CLAMP_TO_EDGE:1,TRIANGLES:4,
    createShader:type=>({type}),shaderSource:(shader,source)=>shaders.push([shader.type,source]),compileShader(){},getShaderParameter:()=>true,createProgram:()=>({}),attachShader(){},linkProgram(){},deleteShader(){},getProgramParameter:()=>true,useProgram(){},
    getUniformLocation:(program,name)=>name,createBuffer:()=>({}),bindBuffer(){},bufferData(){},getAttribLocation:()=>0,enableVertexAttribArray(){},vertexAttribPointer(){},enable(){},blendFunc(){},pixelStorei(){},
    createTexture:()=>({}),bindTexture(){},texImage2D(){},texParameteri(){},activeTexture(){},deleteTexture(){},deleteProgram(){},viewport(){},clearColor(){},clear(){},
    uniform1i:(name,value)=>calls.push([name,value]),uniform1f:(name,value)=>calls.push([name,value]),uniform2f:(name,...value)=>calls.push([name,value]),uniform3f:(name,...value)=>calls.push([name,value]),uniform2fv:(name,value)=>calls.push([name,[...value]]),uniform4f:(name,...value)=>calls.push([name,value]),drawArrays:()=>calls.push(['drawArrays'])};
  class Canvas {width=0;height=0;addEventListener(){}
    getContext(kind){return kind==='webgl'?gl:{clearRect(){},drawImage(){},getImageData(){samples++;return {data:Uint8ClampedArray.from(samplePixels)};}};}}
  try {
    globalThis.document={createElement:()=>new Canvas()};globalThis.HTMLVideoElement=class {};
    const compositor=new Compositor(new Canvas(),()=>{});compositor.logical=[1080,1920];
    // Uniforms recorded since the caller last cleared calls, by name.
    const uniforms=()=>Object.fromEntries(calls.filter(call=>call[0]!=='drawArrays'));
    return run({compositor,calls,shaders,uniforms,get samples(){return samples;},sample(pixels){samplePixels=pixels;}});
  } finally {names.forEach((name,index)=>{if(previous[index])Object.defineProperty(globalThis,name,previous[index]);else delete globalThis[name];});}
}

test('the canvas draws what the window shows, between 1280 px and the scene\'s own size',()=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'devicePixelRatio');
  const at=(ratio,clientWidth,clientHeight,dims=[1920,1080])=>{Object.defineProperty(globalThis,'devicePixelRatio',{value:ratio,configurable:true});return renderScale({clientWidth,clientHeight},dims);};
  try {
    assert.equal(at(1,1920,1080),1,'a full-HD window draws every scene pixel');
    assert.equal(at(1,1600,900),1600/1920);
    assert.equal(at(2,1440,900),1,'never above the scene');
    assert.equal(at(1,1024,600),1280/1920,'never below the old size');
    assert.equal(at(3,390,844,[1080,1920]),1280/1920,'a phone keeps 720 x 1280: its ratio stops at 1.5');
    assert.equal(at(1,1920,1080,[1080,1920]),1280/1920,'a portrait scene in a wide window is only as tall as the window');
    assert.equal(at(1,0,0),1280/1920,'a hidden canvas');
  } finally {if(previous)Object.defineProperty(globalThis,'devicePixelRatio',previous);else delete globalThis.devicePixelRatio;}
});

test('a dark green tint stays on the dealer and the screen goes, in every copy of the key',()=>{
  assert.equal(keyAlpha(12,27,10),1,'Orbit\'s waist in the rest clip, median of what the key used to remove');
  assert.equal(keyAlpha(22,201,53),0,'the screen');
  assert.equal(keyAlpha(20,131,40),0,'its darkest percent');
  const data=[12,27,10,255,22,201,53,255];
  keyGreenPixels(data,{mode:'green-screen',threshold:.23,softness:.15,despill:0});
  assert.deepEqual([data[3],data[7]],[255,0]);
  const graph=lobbyFilterGraph({crop:{x:0,y:0,size:100},side:100});
  assert.ok(graph.includes('clip((x-45.9)/35.7,0,1)'),'the lobby: .18 and .32 of 255');
});

test('WebGL shader keeps the stored key, its uniforms and the hand passes, and adds Kevin\'s matte clean-up',()=>withGlCompositor(f=>{
  const fragment=f.shaders.find(([type])=>type==='fragment')[1];
  for(const expected of [
    'uniform float keyOn,threshold,softness,despill,debugMode,pass,splitY,hasHand,hasMask,opacity;',
    'uniform vec2 skin;','uniform vec2 sourcePx;','uniform vec4 propCard;','uniform float propCardOn;',
    'smoothstep(threshold,threshold+softness,dominance)*smoothstep(.18,.32,k.g)', // the stored key
    'clamp((1.-keyed(t)-.04)/.92,0.,1.)', // black/white clip (dealer-layer.js:21)
    'vec2 d=edge.y*sourcePx;vec2 e=.7071*d;','float k=min(.6,edge.x/(2.*max(edge.y,.001)));a=clamp((a-k)/(1.-k),0.,1.);', // kantbehandling: nine taps and erosion (EDGE_TAPS, edgeAlpha)
    'smoothstep(.17,.22,h.x)*(1.-smoothstep(.45,.50,h.x))','rgb(vec3(skin.x,min(h.y,skin.y),h.z))', // unspill toward skin (:29-30)
    'c.g=min(c.g,mix(max(c.r,c.b)+.02,(c.r+c.b)*.5,edgeW));', // green clamp (:62)
    'float ge=gx(uv+dir*3.*sourcePx);rim+=dir*smoothstep(.06,.14,ge);screen=max(screen,ge);','iuv=uv+inward*6.*sourcePx', // edge cleaning 3 px / 6 px (:63-80), read softly so noise cannot switch it
    'float span=screen-fg;if(span>.1)a=min(a,mix(1.,clamp((screen-gx(uv))/span,0.,1.),her));', // the film's own blend at her edge (edgeUnmix)
    'c.rgb=mix(c.rgb,behindAt(),edge.z*max(edgeW,near)*smoothstep(0.,.06,film.g-max(film.r,film.b)));', // kantbehandling's despill (edgeSpill), the colour behind read per pixel
    'vec2 t=(pos-underRect.xy)/underRect.zw;','return mix(behind,underFelt>.5?feltTone(b.rgb):b.rgb,b.a);}', // the picture behind this pass where the pixel is, else the mean
    'if(pass>2.5){float below=belowRail(uv),s=0.;','float caster(vec2 t){float m=solid(t)*handsAt(t);return hasMask>.5?m*texture2D(mask,t).r:m;}','float dark=shadow.x*s*below*opacity;gl_FragColor=vec4(vec3(.03,.024,.016)*dark,dark);return;}', // the hands' shadow (HAND_SHADOW)
    'if(pass>1.5||(pass>.5&&hands>0.)){vec3 raw=texture2D(image,uv).rgb;float shade=','keep=1.-.9*shade*wide;}', // contact shadows clip the hands pass only; the body reads the clip in the band
    'float skinPx=step(.2,c.r)*step(c.g,c.r)*step(.06,c.r-c.b)*step(.42*c.r,c.g);','a*=1.-inCard*(1.-skinPx);', // skin in front of the card (:54, :98)
    'if(hasMask>.5) alpha*=texture2D(mask,uv).r;','alpha*=opacity;float handsAlpha=alpha*keep*hands;','if(pass>.5&&pass<1.5){float rest=1.-handsAlpha;alpha=rest<1./256.?0.:min(1.,alpha*(1.-hands)/rest);}','if(pass>1.5)alpha=handsAlpha;', // hand passes exactly, no seam (splitBodyAlpha)
    'if(debugMode>1.5){c.rgb=vec3(alpha/max(opacity,1e-4));alpha=opacity;}','gl_FragColor=vec4(c.rgb*alpha,alpha);',
    // Bordsstandarden: the split follows the table's rail when a contour is given, else the straight contact row.
    'uniform vec2 contour[16];uniform float contourCount;','float row=contourCount>1.5?railRow(uv.x):splitY;',
    'float hands=hasHand>.5?texture2D(hand,uv).r:smoothstep(row-.002,row+.002,uv.y);'])
    assert.ok(fragment.includes(expected),`fragment shader keeps ${expected}`);
  assert.ok(/#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif/.test(fragment),'preprocessor lines stand alone');
  assert.deepEqual(Object.keys(f.compositor.u),['rect','res','image','mask','hand','keyOn','threshold','softness','despill','debugMode','pass','splitY','hasHand','hasMask','opacity','skin','sourcePx','propCard','propCardOn','propQuad','propQuadOn','propSize','contour','contourCount','gradeOn','lift','gain','toneOn','tone','feltRef','edge','behind','under','underRect','underOn','underFelt','shadow','soften','underSoften','noise','grain']);
  const vertex=f.shaders.find(([type])=>type==='vertex')[1];
  assert.ok(vertex.includes('varying vec2 pos;')&&vertex.includes('pos=rect.xy+a*rect.zw;'),'the pixel\'s place in scene units, for the picture behind it');
  assert.equal(MAX_CONTOUR_POINTS,16);
  // Kevin's room grade (dealer-layer.js:111) and felt tone (table-style.js:20-40), both off unless a draw asks for them.
  for(const expected of ['if(gradeOn>.5)c.rgb=lift+c.rgb*(gain-lift);','if(toneOn>.5)c.rgb=feltTone(c.rgb);','vec3 t=setLum(tone,lum(c));return mix(c,mix(t,softLight(t,tone),.55),key);'])
    assert.ok(fragment.includes(expected),`fragment shader has ${expected}`);
}));

test('draw keys every green-screen clip with Kevin\'s defaults, samples the skin tone once a second and leaves alpha clips untouched',()=>withGlCompositor(f=>{
  const actor={src:'frame-1',width:1920,height:1080};
  f.calls.length=0;f.compositor.draw(actor,[-1166,0,3413,1920],{key:{enabled:false,mode:'composite'}});
  let u=f.uniforms();
  assert.equal(u.keyOn,0);assert.equal(f.samples,0,'alpha clips never run the eyedropper');
  assert.deepEqual(u.skin,[.07,.45]);assert.equal(u.propCardOn,0);assert.deepEqual(u.propCard,[0,0,0,0]);
  assert.deepEqual(u.sourcePx,[(1080/1920)/1920,1/1920]);
  f.calls.length=0;f.compositor.draw(actor,[-1166,0,3413,1920],{key:{enabled:true,threshold:.23,softness:.15,despill:0}});
  u=f.uniforms();
  assert.deepEqual([u.keyOn,u.threshold,u.softness,u.despill,u.pass,u.splitY,u.opacity,u.debugMode,u.hasMask,u.hasHand],[1,.23,.15,0,0,.4,1,0,0,0]);
  assert.equal(f.samples,1);assert.deepEqual(u.skin,[.07,.45],'fewer than fifty skin pixels keep Kevin\'s default');
  assert.deepEqual(u.propCard,[0,0,0,0]);assert.equal(u.propCardOn,0,'no prop card unless given');
  assert.equal(f.calls.at(-1)[0],'drawArrays');
  // Within a second the pick is reused; a stale pick re-reads the frame and takes its skin.
  f.sample(Array.from({length:60},()=>[220,120,100,255]).flat());
  f.calls.length=0;f.compositor.draw(actor,[-1166,0,3413,1920],{key:{enabled:true,threshold:.3,softness:.2,despill:.5},pass:2,hand:{src:'hand',width:1,height:1},splitY:.5});
  u=f.uniforms();assert.equal(f.samples,1);assert.deepEqual(u.skin,[.07,.45]);
  assert.deepEqual([u.threshold,u.softness,u.despill,u.pass,u.hasHand,u.splitY],[.3,.2,.5,2,1,.5]);
  f.compositor.skinAt=-Infinity;f.calls.length=0;f.compositor.draw(actor,[-1166,0,3413,1920],{key:{enabled:true,threshold:.23,softness:.15,despill:0}});
  u=f.uniforms();assert.equal(f.samples,2);assert.ok(Math.abs(u.skin[0]-1/36)<1e-9&&Math.abs(u.skin[1]-120/220)<1e-9);
  assert.deepEqual(f.compositor.skin,u.skin);
  // An explicit skin override skips the eyedropper.
  f.compositor.skinAt=-Infinity;f.calls.length=0;f.compositor.draw(actor,[-1166,0,3413,1920],{key:{enabled:true,threshold:.23,softness:.15,despill:0},skin:[.05,.4]});
  assert.deepEqual(f.uniforms().skin,[.05,.4]);assert.equal(f.samples,2);
  // A raw 1080x1920 clip gets Kevin's exact pixel distances; the actor frame scales them by its height.
  const video=Object.assign(new globalThis.HTMLVideoElement(),{videoWidth:1080,videoHeight:1920,readyState:2,currentSrc:'clip',currentTime:0});
  f.calls.length=0;f.compositor.draw(video,[0,0,1080,1920],{key:{enabled:true,threshold:.23,softness:.15,despill:0}});
  assert.deepEqual(f.uniforms().sourcePx,[1/1080,1/1920]);
}));

test('draw keys the prop card out only while a valid rect is given, in pixels of the dealer frame',()=>withGlCompositor(f=>{
  const actor={src:'frame-1',width:1920,height:1080},key={enabled:true,threshold:.23,softness:.15,despill:0};
  f.calls.length=0;f.compositor.draw(actor,[-1166,0,3413,1920],{key,propCard:{x:870,y:416,width:191,height:68}});
  let u=f.uniforms();assert.equal(u.propCardOn,1);assert.deepEqual(u.propCard,[870/1920,416/1080,191/1920,68/1080]);
  for(const bad of [null,undefined,{x:1,y:1,width:0,height:5},{x:1,y:1,width:5,height:-1},{x:NaN,y:1,width:5,height:5},{x:1,y:1,width:5}]){
    f.calls.length=0;f.compositor.draw(actor,[-1166,0,3413,1920],{key,propCard:bad});
    u=f.uniforms();assert.equal(u.propCardOn,0,`rect ${JSON.stringify(bad)} is off`);assert.deepEqual(u.propCard,[0,0,0,0]);}
  // An alpha clip has nothing to key: the card rect is ignored.
  f.calls.length=0;f.compositor.draw(actor,[-1166,0,3413,1920],{key:{enabled:false,mode:'composite'},propCard:{x:870,y:416,width:191,height:68}});
  u=f.uniforms();assert.equal(u.keyOn,0);assert.equal(u.propCardOn,0);
}));

test('the filmed card is keyed out by its own four corners with a soft edge, skin kept; without corners the rectangle alone',()=>withGlCompositor(f=>{
  const fragment=f.shaders.find(([type])=>type==='fragment')[1];
  for(const expected of ['uniform vec2 propQuad[4];uniform float propQuadOn;','uniform vec2 propSize;',
    'float quadEdge(vec2 p,vec2 a,vec2 b){vec2 e=b-a;return (e.x*(p.y-a.y)-e.y*(p.x-a.x))/max(length(e),1e-3);}',
    `inCard=max(inCard,smoothstep(-${PROP_QUAD_GROW+PROP_QUAD_SOFT}.*k,-${PROP_QUAD_GROW}.*k,d));`,'a*=1.-inCard*(1.-skinPx);'])
    assert.ok(fragment.includes(expected),`fragment shader has ${expected}`);
  const actor={src:'frame-1',width:1920,height:1080},key={enabled:true,threshold:.23,softness:.15,despill:0};
  // Counter-clockwise corners are turned clockwise for the shader; the rectangle stays off without its fields.
  const quad=[[900,400],[900,500],[1000,500],[1000,400]];
  f.calls.length=0;f.compositor.draw(actor,[-1166,0,3413,1920],{key,propCard:{quad}});
  let u=f.uniforms();assert.equal(u.propQuadOn,1);assert.equal(u.propCardOn,0);
  assert.deepEqual(u.propQuad,[1000,400,1000,500,900,500,900,400]);assert.deepEqual(u.propSize,[1920,1080]);
  // Rectangle and corners together after the landing.
  f.calls.length=0;f.compositor.draw(actor,[-1166,0,3413,1920],{key,propCard:{x:870,y:416,width:191,height:68,quad}});
  u=f.uniforms();assert.equal(u.propQuadOn,1);assert.equal(u.propCardOn,1);
  // Corners without area, too few or not numbers: off, and an alpha clip keys nothing.
  for(const bad of [[[0,0],[10,10],[20,20],[30,30]],quad.slice(0,3),[[0,0],[1,0],[1,NaN],[0,1]],'quad']){
    f.calls.length=0;f.compositor.draw(actor,[-1166,0,3413,1920],{key,propCard:{quad:bad}});
    u=f.uniforms();assert.equal(u.propQuadOn,0,JSON.stringify(bad));assert.deepEqual(u.propQuad,[0,0,0,0,0,0,0,0]);}
  f.calls.length=0;f.compositor.draw(actor,[-1166,0,3413,1920],{key:{enabled:false,mode:'composite'},propCard:{quad}});
  assert.equal(f.uniforms().propQuadOn,0);
}));

test('the quad mask covers the card and a soft rim outside it, scaled with the frame, in the order the shader reads',()=>{
  const card=[[100,100],[200,100],[200,250],[100,250]];
  assert.deepEqual(propQuad(card),card);
  assert.deepEqual(propQuad([...card].reverse()),card,'counter-clockwise turns clockwise');
  for(const bad of [null,[],card.slice(0,3),[[0,0],[1,1],[2,2],[3,3]],[[0,0],[1,0],[1,Infinity],[0,1]]])assert.equal(propQuad(bad),null,JSON.stringify(bad));
  assert.equal(propQuadCoverage(card,[150,175]),1,'inside');
  assert.equal(propQuadCoverage(card,[200+PROP_QUAD_GROW,175]),1,'the white rim right outside the edge goes too');
  assert.equal(propQuadCoverage(card,[200+PROP_QUAD_GROW+PROP_QUAD_SOFT,175]),0,'the cuff beside it stays');
  assert.equal(propQuadCoverage(card,[150,100-PROP_QUAD_GROW-PROP_QUAD_SOFT/2]),.5,'a soft edge, not a cut');
  assert.equal(propQuadCoverage([...card].reverse(),[150,175]),1,'either winding');
  // A 2160-row frame measures the same rim in its own, twice as many pixels.
  assert.equal(propQuadCoverage(card,[200+2*PROP_QUAD_GROW,175],2160),1);assert.equal(propQuadCoverage(card,[200+2*(PROP_QUAD_GROW+PROP_QUAD_SOFT),175],2160),0);
  // A tilted card: a point beside its corner but inside its bounding box is no card.
  const tilted=[[150,100],[200,150],[150,200],[100,150]];
  assert.equal(propQuadCoverage(tilted,[110,110]),0);assert.equal(propQuadCoverage(tilted,[150,150]),1);
  assert.equal(propQuadCoverage(null,[150,150]),0);
});

// A compositor with alpha and a front canvas: [what, detail] in call order across the WebGL canvas and the front.
function frontPasses(scene,{alpha=true,inFront}={}){
  const actor={},table={el:{table:true},width:720,height:1280},calls=[];
  const compositor={ready:true,alpha,canvas:{},geometry:stageGeometry,paintCards(){},
    gl:{COLOR_BUFFER_BIT:1,viewport(){},clearColor:(...rgba)=>calls.push(['clear',rgba[3]]),clear(){}},
    draw:(source,rect,options)=>calls.push(source===actor?['actor',options?.pass??0]:['table'])};
  const front={width:0,height:0,getContext:()=>({setTransform(){},clearRect:()=>calls.push(['front','clear']),drawImage:source=>calls.push(['front',source===compositor.canvas?'copy':'other'])})};
  Compositor.prototype.render.call(compositor,scene,actor,new Map([['table',table]]),[],null,{front,...(inFront===undefined?{}:{inFront})});
  assert.deepEqual([front.width,front.height],[compositor.canvas.width,compositor.canvas.height],'the front has the canvas size');
  return calls;
}
test('dealerns händer över korten: what follows the cards is painted first on a transparent clear and copied to the front',()=>{
  const splitScene=sceneForComposition(split(),'mobile',{background:false},{enabled:true});
  assert.deepEqual(frontPasses(splitScene),[['clear',0],['actor',2],['front','clear'],['front','copy'],['clear',1],['actor',1],['table'],['actor',3]],
    'her hands on the front; body, table, her hands\' shadow and the cards plane here');
  const whole=sceneForComposition(defaultCompositionSettings(),'mobile',{background:false},{enabled:true});
  assert.deepEqual(frontPasses(whole),[['clear',0],['actor',0],['front','clear'],['front','copy'],['clear',1],['table']],'without a split the whole dealer');
  // The table in front of her (roulette): nothing of her goes above the cards.
  const tableFront=sceneForComposition(split(.385,s=>{s.tableFront=true;}),'desktop',{background:false},{enabled:true});
  assert.deepEqual(frontPasses(tableFront),[['clear',0],['front','clear'],['front','copy'],['clear',1],['actor',0],['table']]);
  // A whole baked scene, or a canvas without alpha: the front is cleared and the old order stays here.
  for(const options of [{inFront:false},{alpha:false}])
    assert.deepEqual(frontPasses(splitScene,options),[['front','clear'],['clear',1],['actor',1],['table'],['actor',3],['actor',2]],JSON.stringify(options));
});

function withCpuCompositor(run) {
  const names=['document','HTMLVideoElement','ImageData'],previous=names.map(name=>Object.getOwnPropertyDescriptor(globalThis,name));
  let reads=0;
  class Canvas {
    width=360;height=640;
    context={clearRect(){},setTransform(){},fillRect(){},scale(){},save(){},restore(){},beginPath(){},moveTo(){},lineTo(){},closePath(){},clip(){},drawImage(source){this.source=source;},
      getImageData(){reads++;return {data:Uint8ClampedArray.from(this.source.pixels)};},putImageData(image){this.output=image.data;}};
    getContext(kind){return kind==='webgl'?null:this.context;}
  }
  // A one-pixel fixture exercises the real alpha split without allocating full frames.
  class Pixels {constructor(source){this.data=source instanceof Uint8ClampedArray?source:new Uint8ClampedArray(4);}}
  try {
    globalThis.document={createElement:()=>new Canvas()};globalThis.HTMLVideoElement=class {};globalThis.ImageData=Pixels;
    const compositor=new Compositor(new Canvas(),()=>{});
    const scene=sceneForComposition(defaultCompositionSettings(),'desktop',{background:false,table:false});scene.layerMode='split';scene.handmatte='hands';
    const actor={src:'actor-1',width:1920,height:1080,pixels:[180,130,90,255]};
    const hand={src:'hand-1',width:480,height:270,pixels:[0,0,0,255]},assets=new Map([['hands',{el:hand}]]);
    return run({compositor,scene,actor,hand,assets,get reads(){return reads;},render:()=>compositor.render(scene,actor,assets,[],null)});
  } finally {names.forEach((name,index)=>{if(previous[index])Object.defineProperty(globalThis,name,previous[index]);else delete globalThis[name];});}
}

// The two dealer passes blended like WebGL (premultiplied ONE / ONE_MINUS_SRC_ALPHA) over a dark room, with the shader's
// smoothstep band round the contact row: a flat light dealer (Empa's shirt) must come out flat at every row, every
// contact row and every canvas height, desktop and mobile. Before 7 Nov 2026 the body pass took a·(1-h) and the room
// showed through by a·h·(1-h): a grey line across his shirt at the contact row. The shader's order is modelled: the
// matte a, then the draw's opacity, then the split; the hands pass keeps `keep` of it (its contact-shadow clip).
const seamSmooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
const seamOver=(dst,colour,alpha)=>dst.map((v,k)=>colour[k]*alpha+v*(1-alpha));
// fp16 (mediump) rounding of a value in 0..1: 11 significant bits.
const half=value=>{if(value<=0)return 0;const step=2**(Math.floor(Math.log2(value))-10);return Math.round(value/step)*step;};
// The largest byte difference from the intended coverage a·o·(1-h) + a·o·keep·h over rows, contact rows and heights.
function worstSeam(split,{a=1,opacity=1,keep=1,quantize=value=>value}={}){
  const room=[25,25,25],shirt=[255,232,240];let most=0;
  for(const height of [1080,1920,720,853,1280])for(const row of [.3,.3925,.41,.5,.6531])for(let y=0;y<height;y++){
    const h=quantize(seamSmooth(row-.002,row+.002,(y+.5)/height)),[body,hands]=split(a,h,opacity,keep,quantize);
    const got=seamOver(seamOver(room,shirt,body),shirt,hands),want=seamOver(room,shirt,a*opacity*(1-h)+a*opacity*keep*h);
    most=Math.max(most,...got.map((value,k)=>Math.abs(value-want[k])));}
  return most;
}
// This shader: opacity first, the body leaves room for the hands pass's own (clipped) alpha.
const shaderSplit=(a,h,opacity,keep,q)=>{const alpha=q(a*opacity),hands=q(alpha*keep*h);return [splitBodyAlpha(alpha,h,hands),hands];};
test('a split dealer has no seam at the contact row: a flat light dealer stays flat over a dark room',()=>{
  assert.ok(worstSeam((a,h)=>[a*(1-h),a*h])>50,'the old body pass leaves a line of the room (a quarter of the difference)');
  for(const a of [1,.75,.5,.1])assert.ok(worstSeam(shaderSplit,{a})<1,`no seam at alpha ${a}: under a byte`);
  // Ends of the band: the body alone above the row, the hands alone below it, the matte's soft edge kept exactly.
  assert.equal(splitBodyAlpha(1,0),1);assert.equal(splitBodyAlpha(1,1),0);assert.equal(splitBodyAlpha(.4,0),.4);assert.equal(splitBodyAlpha(0,.5),0);
  assert.ok(Math.abs(1-(1-splitBodyAlpha(.5,.5))*(1-.25)-.5)<1e-12,'body over-composited with the hands is the own alpha of the matte');
});
test('the split holds under the draw opacity and the hands pass contact-shadow clip, also in mediump',()=>{
  // Split before the opacity (the first fix): the body over-covers the band while the dealer is faded.
  const splitThenOpacity=(a,h,opacity)=>[a*(1-h)/Math.max(1-a*h,1e-4)*opacity,a*h*opacity];
  assert.ok(worstSeam(splitThenOpacity,{opacity:.5})>20,'a darker, denser line while the dealer fades');
  for(const opacity of [.5,.25])assert.ok(worstSeam(shaderSplit,{opacity})<1,`no seam at opacity ${opacity}`);
  // The body read from the unclipped hands alpha covers the band fully where the clip meant ~.55 or .1 of it.
  const unclippedBody=(a,h,_opacity,keep)=>[splitBodyAlpha(a,h),a*keep*h];
  assert.ok(worstSeam(unclippedBody,{keep:.55})>40,'the dark rail fringe the clip removes comes back through the body');
  for(const keep of [.55,.1])for(const opacity of [1,.5])assert.ok(worstSeam(shaderSplit,{keep,opacity})<1,`clip ${keep} at opacity ${opacity}`);
  // mediump: alpha and hands in fp16 next to 1 leave the division a few steps; below 1/256 left the body is dropped.
  for(const keep of [1,.55])assert.ok(worstSeam(shaderSplit,{keep,quantize:half})<1,`fp16 with clip ${keep}`);
  assert.equal(splitBodyAlpha(1,1-1/512),0,'under 1/256 left the body drops out instead of dividing noise');
  for(let i=0;i<=64;i++){const h=half(1-i/4096),body=splitBodyAlpha(1,h,half(h));assert.ok(body===0||body>.9,`no sparkle in the body matte at hands ${h}`);}
});
test('Canvas2D splits a soft hand-matte pixel without a seam',()=>withCpuCompositor(f=>{
  const {cpu}=f.compositor;f.hand.pixels=[128,128,128,255];f.render();
  const h=128/255,body=cpu.body.context.output[3]/255,hands=cpu.hands.context.output[3]/255;
  assert.ok(Math.abs(hands-h)<1/255);assert.ok(Math.abs(body-splitBodyAlpha(1,h))<1/255);assert.equal(cpu.body.context.output[3],255,'the body of an opaque dealer covers the whole band');
}));
test('Canvas2D follows moving hand-mask frames and retains unchanged mask caches',()=>withCpuCompositor(f=>{
  const {cpu}=f.compositor;f.render();
  assert.equal(cpu.hands.context.output[3],0);assert.equal(cpu.body.context.output[3],255);
  const cached=cpu.mask(f.hand),initialReads=f.reads;f.render();
  assert.equal(f.reads,initialReads);assert.equal(cpu.mask(f.hand),cached);
  f.actor.src='actor-2';f.hand.src='hand-2';f.hand.pixels=[255,255,255,255];f.render();
  assert.equal(cpu.hands.context.output[3],255);assert.equal(cpu.body.context.output[3],0);
  assert.notEqual(cpu.mask(f.hand),cached);
  // A mask-only update must invalidate the prepared actor, even while it is paused.
  f.hand.src='hand-3';f.hand.pixels=[0,0,0,255];f.render();
  assert.equal(cpu.hands.context.output[3],0);assert.equal(cpu.body.context.output[3],255);
}));

test('Canvas2D invalidates resized, replaced, timed and removed masks without changing the actor source',()=>withCpuCompositor(f=>{
  const {cpu}=f.compositor;f.render();
  f.hand.width++;f.hand.pixels=[255,255,255,255];f.render();assert.equal(cpu.hands.context.output[3],255);
  f.hand.height++;f.hand.pixels=[0,0,0,255];f.render();assert.equal(cpu.hands.context.output[3],0);
  const next={...f.hand,pixels:[255,255,255,255]};f.assets.set('hands',{el:next});f.render();assert.equal(cpu.hands.context.output[3],255);
  next.currentTime=1;next.pixels=[0,0,0,255];f.render();assert.equal(cpu.hands.context.output[3],0);
  f.scene.matte='cutout';f.assets.set('cutout',{el:{src:'matte',width:1,height:1,pixels:[0,0,0,255]}});f.render();assert.equal(cpu.full.context.output[3],0);
  f.assets.delete('cutout');f.render();assert.equal(cpu.full.context.output[3],255);
  f.assets.delete('hands');f.render();assert.equal(cpu.mask(null),null);assert.equal(cpu.lastHand,null);
}));
test('published Nora uses the frozen named registry and rejects query requests for another dealer',async()=>{
  const {project,administration,pack,presentation}=fixture();
  const policy={readGameConfiguration(){},readSaved:async()=>({project,administration})};
  const select=createGameEntrySelector({policy,packages:{resolve:async()=>({operator:{id:'north'},package:pack})}});
  assert.equal((await select('operator=north&lane=nora-lane&dealer=astrid')).status,404);
  const {selection}=await select('operator=north&lane=nora-lane');
  assert.equal(selection.dealer,'nora');assert.equal(selection.presentation,'local');assert.equal(selection.localDealer,'nora');
  assert.equal(selection.composition.dealer.compatibility,'per-clip');
  project.lanes[0].composition.mobile.dealer.scale=3;
  assert.deepEqual(readPackagePresentation(pack),presentation);
  assert.equal(selection.composition.settings.mobile.dealer.scale,1);
  const ownLane=administration.gameLanes[0];
  administration.gameLanes=[{...ownLane,dealer:'astrid',mediaCollection:'astrid-presentation'}];
  await assert.rejects(select('operator=north'),error=>error.statusCode===503&&error.message==='presentation_dealer_mismatch');
  administration.gameLanes=[ownLane];
  const html=decorateGameEntryHtml('<html></html>',selection);
  assert.match(html,/data-game-local-dealer="nora"/);
  assert.equal(gameLaneFromDocument({gameLane:'nora-lane',gameDealer:'nora',gamePresentation:'local',gameLocalDealer:'nora',gameRegisteredDealers:JSON.stringify([{id:'nora',label:'Nora'}])}).dealer,'nora');
  assert.throws(()=>gameLaneFromDocument({gameLane:'nora-lane',gameDealer:'nora',gamePresentation:'local'}));
  project.dealers=project.dealers.filter(row=>row.id!=='nora');
  assert.equal((await select('operator=north')).selection.dealer,'nora','frozen registration survives mutable Studio edits');
  assert.throws(()=>buildPresentationPackage(project,['nora-lane'],project.layerAssets));
  assert.doesNotThrow(()=>validateGameLanes([{...administration.gameLanes[0],dealer:'unregistered',mediaCollection:'unregistered-presentation'}])); // syntax is not server registration
});
test('runtime serves only the two shared code files and refuses data, queries and writes',async()=>{
  const response=await compositionRuntimeResponse(new Request('https://local/composition-runtime/compositor.js'));
  assert.equal(response.status,200);assert.equal(await response.text(),await readFile(new URL('../../../packages/presentation/compositor/compositor.js',import.meta.url),'utf8'));
  assert.equal(await compositionRuntimeResponse(new Request('https://local/composition-runtime/catalog.json')),null);
  assert.equal(await compositionRuntimeResponse(new Request('https://local/composition-runtime/../../.env')),null);
  assert.equal((await compositionRuntimeResponse(new Request('https://local/composition-runtime/geometry.js?file=.env'))).status,400);
  assert.equal((await compositionRuntimeResponse(new Request('https://local/composition-runtime/geometry.js',{method:'POST'}))).status,405);
});
test('two exact dealer plays and legacy metadata always use the shared keyed compositor',async()=>{
  const {descriptor}=fixture(),painted=[],rectangles=[],nodes=new Set(),host={dataset:{},clientWidth:1080,clientHeight:1920,append:node=>nodes.add(node)};
  const document={documentElement:{dataset:{}},querySelector:()=>host,createElement:tag=>({tagName:tag.toUpperCase(),dataset:{},style:{setProperty(){}},complete:true,naturalWidth:720,naturalHeight:1280,
    setAttribute(){},remove(){nodes.delete(this);},addEventListener(){},removeEventListener(){},getContext:()=>({clearRect(){},drawImage:(video,...rect)=>{painted.push(video.id);rectangles.push(rect);}})})};
  const renders=[];class SharedCompositor{constructor(canvas){this.canvas=canvas;}render(scene,actor,assets,cards){renders.push({scene,frame:actor.src,roles:[...assets.keys()],cards});}dispose(){}}
  const composition=createLayerComposition(document,descriptor,{loadRuntime:async()=>({Compositor:SharedCompositor})});
  for(const id of ['exact-nora-1','exact-nora-2']){
    assert.equal(await composition.prepareClip(key),true);
    assert.equal(composition.renderFrame({id,videoWidth:1080,videoHeight:1920}),true);composition.hold();
  }
  composition.renderFrame({id:'wide-nora',videoWidth:1920,videoHeight:1080});
  assert.deepEqual(rectangles,[[656.25,0,607.5,1080],[656.25,0,607.5,1080],[0,0,1920,1080]]);
  assert.equal(renders.every(row=>row.scene.dealerAspect===16/9),true);
  assert.deepEqual(painted,['exact-nora-1','exact-nora-2','wide-nora']);assert.equal(host.dataset.presentationClipMode,'green-screen');
  assert.equal(renders.every(row=>row.scene.show.cards===false&&row.cards.length===0),true);
  assert.equal(await composition.prepareClip(undefined),true);assert.equal(host.dataset.presentationClipMode,'green-screen');
  assert.equal(composition.renderFrame({id:'legacy-astrid',videoWidth:1080,videoHeight:1920}),true);
  assert.equal(clipCompositing({mode:'opaque'}).enabled,true);assert.throws(()=>clipCompositing({...key,threshold:Infinity}));
  composition.close();
  let complete;const waiting=createLayerComposition(document,descriptor,{loadRuntime:()=>new Promise(resolve=>{complete=resolve;})});
  const stale=waiting.prepareClip(key),latest=waiting.prepareClip(undefined);
  assert.throws(()=>waiting.renderFrame({id:'not-ready'}),/background removal unavailable/);
  complete({Compositor:SharedCompositor});assert.equal(await stale,false);assert.equal(await latest,true);
  assert.equal(waiting.renderFrame({id:'latest-keyed',videoWidth:1080,videoHeight:1920}),true);
  assert.equal(host.dataset.presentationClipMode,'green-screen');waiting.close();
});

// Dealer kommer in / går ut (capability v46): a whole-scene 16:9 clip is drawn edge to edge over background and
// table, unkeyed, with the stage at identity, and the card plane keeps the idle's geometry throughout.
test('a full-scene clip covers the whole scene without key, framing or fit, and hands the dealer plane back to the next idle',async()=>{
  for(const [clientWidth,clientHeight,layout] of [[1920,1080,'desktop'],[390,844,'mobile']]){
    const settings=defaultCompositionSettings();Object.assign(settings.desktop.dealer,{scale:.8,x:.1,y:.05});Object.assign(settings.mobile.dealer,{scale:1.2,x:-.05,y:.1});settings.dealerSplit={y:.385};
    const {descriptor}=fixture('nora','Nora',settings),renders=[],draws=[],host={dataset:{},clientWidth,clientHeight,append(){}};
    const document={documentElement:{dataset:{}},querySelector:()=>host,createElement:tag=>({tagName:tag.toUpperCase(),dataset:{},style:{setProperty(){}},complete:true,naturalWidth:1672,naturalHeight:941,
      setAttribute(){},remove(){},addEventListener(){},removeEventListener(){},getContext:()=>({clearRect(){},drawImage:(video,...rect)=>{draws.push([video.id,...rect]);}})})};
    class SharedCompositor{constructor(canvas){this.canvas=canvas;}geometry(scene){return stageGeometry(scene);}tableGeometry(scene,image){return tableRect(scene,image,this.geometry(scene));}render(scene){renders.push(structuredClone(scene));}dispose(){}}
    const c=createLayerComposition(document,descriptor,{loadRuntime:async()=>({Compositor:SharedCompositor})});
    const idle={id:'idle',videoWidth:1080,videoHeight:1920},wide={id:'kevin-enter-palma',videoWidth:1920,videoHeight:1080};
    await c.prepareClip(key,{scale:1,x:0,y:0},{kind:'idle'});c.renderFrame(idle);
    const plane=c.referencePlane(),idleScene=renders.at(-1);
    assert.equal(idleScene.show.background,true);assert.equal(idleScene.show.table,true);assert.equal(idleScene.key.enabled,true);assert.equal(idleScene.layerMode,'split');
    // The stored opaque compositing is not a dealer key: kind 'scene' decides, framing and fit are ignored.
    assert.equal(await c.prepareClip({mode:'opaque'},{scale:2,x:.5,y:.5},{kind:'scene',sourceFit:{schemaVersion:1,plane:{width:1920,height:1080,fps:24},lead:4,cuts:[],fits:[[1.5,20,20]]}}),true);
    assert.equal(c.renderFrame(wide,undefined,0),true,'a lead never holds a full-scene clip');
    const scene=renders.at(-1);
    assert.equal(host.dataset.presentationClipMode,'full-scene',layout);
    assert.deepEqual(draws.at(-1),['kevin-enter-palma',0,0,1920,1080],`${layout}: the 16:9 source fills the actor frame edge to edge`);
    assert.equal(scene.show.background,false);assert.equal(scene.show.table,false);assert.equal(scene.show.dealer,true);
    assert.equal(scene.key.enabled,false);assert.equal(scene.key.mode,'composite');assert.equal(scene.layerMode,'full','a dealerSplit seam never cuts the baked scene');
    assert.deepEqual(scene.stage,{mobile:{scale:1,x:0,y:0},desktop:{scale:1,x:0,y:0}},'the actor frame covers the viewport in either orientation');
    assert.equal(scene.layout,layout);
    const {dims,s,y}=stageGeometry(scene);
    assert.deepEqual([(dims[0]-1920*s*16/9)/2,y,1920*s*16/9,1920*s].map(value=>Math.round(value)),layout==='desktop'?[0,0,1920,1080]:[-1167,0,3413,1920],'the dealer rect the compositor draws covers the scene');
    assert.deepEqual(c.referencePlane(),plane,'cards keep the idle geometry while the scene plays');
    // A 9:16 source is still cover-fitted, never letterboxed.
    c.renderFrame({id:'tall',videoWidth:1080,videoHeight:1920});assert.deepEqual(draws.at(-1).map(value=>typeof value==='number'?Math.round(value):value),['tall',0,-1167,1920,3413]);
    // Back to the dealer plane: the next idle prepares with the key again and the held full-scene frame is dropped.
    await c.prepareClip(key,{scale:1,x:0,y:0},{kind:'idle'});
    const before=renders.length;c.hold();assert.equal(renders.length,before,'no stale full-scene frame is repainted into the dealer plane');
    c.renderFrame(idle);assert.equal(host.dataset.presentationClipMode,'green-screen');
    assert.equal(renders.at(-1).show.background,true);assert.equal(renders.at(-1).key.enabled,true);assert.deepEqual(renders.at(-1).stage,idleScene.stage);
    c.close();
  }
});

test('game plane follows scene resize but stays anchored to the base idle during speech crops',async()=>{
  const {descriptor}=fixture(),host={dataset:{},clientWidth:1920,clientHeight:1080,append(){}};
  const document={documentElement:{dataset:{}},querySelector:()=>host,createElement:tag=>({tagName:tag.toUpperCase(),dataset:{},style:{setProperty(){}},complete:true,naturalWidth:720,naturalHeight:1280,
    setAttribute(){},remove(){},addEventListener(){},removeEventListener(){},getContext:()=>({clearRect(){},drawImage(){}})})};
  class SharedCompositor{constructor(canvas){this.canvas=canvas;}geometry(scene){return stageGeometry(scene);}render(){}dispose(){}}
  const c=createLayerComposition(document,descriptor,{loadRuntime:async()=>({Compositor:SharedCompositor})});
  let changed=0;c.onGeometryChange(()=>changed++);
  const source={videoWidth:1080,videoHeight:1920},base={scale:.75,x:.1,y:0};
  await c.prepareClip(key,base,{kind:'idle'});c.renderFrame(source);const p=c.referencePlane();
  assert.equal(changed,1);c.renderFrame(source);assert.equal(changed,1);
  await c.prepareClip(key,{scale:1.5,x:0,y:.1},{kind:'speech'});c.renderFrame(source);
  assert.deepEqual({...c.referencePlane(),sourceAligned:true},p);assert.equal(c.referencePlane().sourceAligned,false);
  host.clientWidth=390;host.clientHeight=844;c.hold();assert.notEqual(c.referencePlane().scale,p.scale);
  await c.prepareClip(key,base,{kind:'idle'});c.renderFrame(source);assert.equal(c.referencePlane().sourceAligned,true);
  c.close();
});

test('moving mouth stays inside the framed dealer; cancellation restores the held body and preserves card geometry',async()=>{
  const {descriptor}=fixture(),host={dataset:{},clientWidth:1920,clientHeight:1080,append(){}};
  const canvases=[],renders=[];
  const document={documentElement:{dataset:{}},querySelector:()=>host,createElement:tag=>{
    const context={draws:[],clearRect(){},drawImage(...args){this.draws.push(args);}};
    const node={tagName:tag.toUpperCase(),dataset:{},style:{setProperty(){}},complete:true,
      ...(tag==='canvas'?{}:{naturalWidth:720,naturalHeight:1280}),
      setAttribute(){},remove(){},addEventListener(){},removeEventListener(){},getContext:()=>context};
    if(tag==='canvas')canvases.push(node);return node;
  }};
  class SharedCompositor{constructor(canvas){this.canvas=canvas;}geometry(scene){return stageGeometry(scene);}render(scene,actor,assets){renders.push({scene,actor,assets});}dispose(){}}
  const c=createLayerComposition(document,descriptor,{loadRuntime:async()=>({Compositor:SharedCompositor})});
  const body={videoWidth:1080,videoHeight:1920},patched={width:1080,height:1920},presented={exact:'frame'};
  await c.prepareClip(key,{scale:.75,x:.1,y:0},{kind:'idle'});c.renderFrame(body);
  const plane=c.referencePlane(),actor=renders.at(-1).actor;let closed=0;
  const layer={paint(source,evidence){assert.equal(source,body);assert.equal(evidence,presented);return patched;},close(){closed++;}};
  c.setMovingSpeechLayer(layer);c.renderFrame(body,presented);
  assert.equal(actor.getContext().draws.at(-1)[0],patched);
  assert.deepEqual(actor.getContext().draws.at(-1).slice(1),actor.getContext().draws[0].slice(1),'same source framing');
  assert.deepEqual(c.referencePlane(),plane);
  assert.deepEqual([...renders.at(-1).assets.keys()],['background','table'],'no fourth scene plane');
  c.setMovingSpeechLayer(null);assert.equal(closed,1);
  const restored=actor.getContext().draws.at(-1)[0];
  assert.equal(restored.getContext().draws.at(-1)[0],body,'held frame restores original body');
  c.setMovingSpeechLayer(layer);c.replace(descriptor);assert.equal(closed,2);
  c.setMovingSpeechLayer(layer);c.close();assert.equal(closed,3);
});

test('public capability metadata is exact and cannot read data, select media or authorize writes',async()=>{
  let reads=0;const handler=createPresentationApi({store:{load:async()=>{reads++;throw Error('must not read');}},registryLoader:async()=>{reads++;}});
  for(const [method,query,status]of [['GET','',200],['HEAD','',200],['GET','?registeredDealerIds=astrid',400],['POST','',405]]){
    const req={method,url:'/api/presentation/capabilities'+query},res={writeHead(s,h){this.status=s;this.headers=h;},end(body){this.body=body;}};
    assert.equal(await handler(req,res,'/api/presentation/capabilities',null),true);assert.equal(res.status,status);
    assert.equal(res.headers['cache-control'],'no-store');
    if(method==='GET'&&status===200)assert.deepEqual(JSON.parse(res.body),{schemaVersion:2,registeredDealerIds:['nora'],compositing:'per-clip',rooms:'operator-owned-v2'});
    else assert.equal(res.body,method==='HEAD'?undefined:'');
  }
  assert.equal(reads,0);assert.equal(presentationCapabilitiesResponse(new Request('https://local/api/presentation/capabilities/media')),null);
});

test('dealerId-only config is refused: 401 without a player, 404 without reading the project or inventory',async()=>{
  const {project}=fixture(),id='00000000-0000-4000-8000-000000000010';
  const line=project.lines.find(row=>row.dealerId==='nora'&&row.eventId==='idle.ready');
  line.variants.find(row=>row.id===line.baselineVariantId).videoGenerationId=id;
  const video={id,dealer:'nora',fileName:'own-nora.mp4',sha256:'a'.repeat(64),available:true,
    classification:{dealerId:'nora',eventId:'idle.ready',kind:'idle',role:'standard',situation:'',label:'Nora idle',notes:'',playback:'once',compositing:key}};
  const inventory={families:[],videos:[video]};
  let reads=0;const handler=createPresentationApi({env:{},store:{load:async()=>{reads++;return project;}},registryLoader:async()=>{reads++;return inventory;}});
  const get=async (player,api=handler)=>{const res={writeHead(s){this.status=s;},end(body){this.body=JSON.parse(body);}};await api({method:'GET',url:'/api/presentation/config?dealerId=nora'},res,'/api/presentation/config',player);return res;};
  assert.equal((await get(null)).status,401);
  // L2 (O02): the engine answers 404 and reads neither the saved project nor the inventory.
  const denied=await get('own-fixture');assert.equal(denied.status,404);
  assert.equal(reads,0);assert.equal(JSON.stringify(denied.body).includes(id),false);assert.equal(Object.hasOwn(denied.body,'inventory'),false);
});

test('runtime selection accepts exactly saved registered dealers and rejects syntax-only identities',async()=>{
  for(const registered of [true,false]){
    let reads=0,selects=0;const handler=createPresentationApi({store:{load:async()=>{reads++;return registered?addDealer(createSeedProject(),'linnea','Linnea'):createSeedProject();}},
      registryLoader:async()=>({videos:[],families:[]}),db:{prepare:()=>({get:async()=>null})},select:async({dealerId})=>{selects++;assert.equal(dealerId,'linnea');return {status:'skipped',reason:'no_exact_media'};}});
    const req={method:'POST',url:'/api/presentation/select',async *[Symbol.asyncIterator](){yield JSON.stringify({dealerId:'linnea',version:1,mode:'off',event:{type:'speak',line:'goodluck'}});}};
    const res={once(){},removeListener(){},writeHead(status){this.status=status;},end(body){this.body=JSON.parse(body);}};
    await handler(req,res,'/api/presentation/select','own-fixture');assert.equal(res.status,registered?200:400);
    assert.equal(reads,1);assert.equal(selects,registered?1:0);
  }
});

test('published Linnea follows her own room and frozen display label through actual HTML and document choices',async()=>{
  const f=fixture('linnea','Linnea vid publicering');
  const presentation=f.presentation;
  const pack={...f.pack,tables:['room-linnea'],branding:withPackagePresentation({},presentation)};
  const room={schemaVersion:2,id:'room-linnea',name:'Linneas rum',operatorId:'north',presentationLaneId:f.lane.id,gameLaneId:f.lane.id,state:'live'};
  f.administration.rooms=[room];f.project.dealers=f.project.dealers.filter(row=>row.id!=='linnea');
  pack.rooms=[structuredClone(room)];
  const select=createGameEntrySelector({policy:{readGameConfiguration(){},readSaved:async()=>({project:f.project,administration:f.administration})},packages:{resolve:async()=>({operator:{id:'north',status:'active'},package:pack})}});
  assert.equal((await select('operator=north&table=room-linnea&dealer=astrid')).status,404);
  const {selection}=await select('operator=north&table=room-linnea');
  assert.equal(selection.dealer,'linnea');assert.equal(selection.roomId,room.id);assert.deepEqual(selection.registeredDealers,[{id:'linnea',label:'Linnea vid publicering'}]);
  assert.deepEqual(selection.choices.dealers,['linnea']);assert.equal(selection.packageRevision,1);
  const html=decorateGameEntryHtml('<html lang="sv"></html>',selection),dataset={};
  for(const [,attribute,value]of html.matchAll(/data-(game-[a-z-]+)="([^"]*)"/g)) dataset[attribute.replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase())]=value.replaceAll('&quot;','"').replaceAll('&amp;','&').replaceAll('&#39;',"'").replaceAll('&lt;','<').replaceAll('&gt;','>');
  const restored=gameLaneFromDocument(dataset);assert.equal(restored.dealer,'linnea');assert.equal(restored.roomId,room.id);
  assert.equal(restored.registeredDealers[0].label,'Linnea vid publicering');assert.deepEqual(restored.choices.dealers,['linnea']);
  for(const change of [()=>dataset.gameRegisteredDealers='[]',()=>dataset.gameLocalDealer='nora']){const before={...dataset};change();assert.throws(()=>gameLaneFromDocument(dataset));Object.assign(dataset,before);}
  f.administration.gameLanes[0].dealer='nora';f.administration.gameLanes[0].mediaCollection='nora-presentation';
  await assert.rejects(select('operator=north&table=room-linnea'),error=>error.statusCode===503||error.statusCode===404);
});

test('presentation API forwards the opt-in capability header and preserves default v2 without reading Studio',async()=>{
  const handler=createPresentationApi({store:{load:async()=>{throw Error('must not read');}},registryLoader:async()=>{throw Error('must not read');}});
  for(const [headers,version]of [[{},2],[{'x-presentation-capability-version':'3'},3]]){
    const res={writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=JSON.parse(body);}};
    await handler({method:'GET',url:'/api/presentation/capabilities',headers},res,'/api/presentation/capabilities',null);
    assert.equal(res.status,200);assert.equal(res.body.schemaVersion,version);assert.equal(res.headers.vary,'X-Presentation-Capability-Version');
  }
});

test('historical v2 room entry rejects a drifted portrait adapter even when both dealers remain frozen and allowed',async()=>{
  const f=fixture('linnea','Linnea');f.project=addDealer(f.project,'nora','Nora');f.lane=f.project.lanes[0];
  f.lane.dealers=['linnea','nora'];f.lane.layers.dealer.allowed=['linnea','nora'];
  const presentation=cloudPresentationFixture({project:f.project,lanes:[f.lane]}).presentation;presentation.schemaVersion=2;delete presentation.playback;
  const pack={...f.pack,tables:['room-overlap'],branding:withPackagePresentation({},presentation)};
  f.administration.rooms=[{schemaVersion:2,id:'room-overlap',name:'Overlap',operatorId:'north',presentationLaneId:f.lane.id,gameLaneId:f.lane.id,state:'live'}];
  pack.rooms=structuredClone(f.administration.rooms);
  const select=createGameEntrySelector({policy:{readGameConfiguration(){},readSaved:async()=>({project:f.project,administration:f.administration})},packages:{resolve:async()=>({operator:{id:'north',status:'active'},package:pack})}});
  assert.equal((await select('operator=north&table=room-overlap')).selection.dealer,'linnea');
  f.administration.gameLanes[0].dealer='nora';f.administration.gameLanes[0].mediaCollection='nora-presentation';
  await assert.rejects(select('operator=north&table=room-overlap&dealer=nora'),error=>error.statusCode===503&&error.message==='presentation_dealer_mismatch');
});

test('autoScale is optional per board layout, strictly validated and preserved in the frozen package',()=>{
  for(const layout of ['mobile','desktop']){
    const settings=defaultCompositionSettings(),tableId=asset('table',2).id,board=defaultBlackjackTableGeometry(tableId);
    assert.equal(Object.hasOwn(board[layout],'autoScale'),false);
    board[layout].autoScale={...defaultBlackjackAutoScale(),adjust:{cards:{scale:1.1},chips:{dx:-.02,dy:.03,scale:.9}}};settings.blackjackTables=[board];
    assert.deepEqual(validateCompositionSettings(settings,{tableIds:[tableId],assets:[asset('table',2)]}),settings);
    const {project,pack,descriptor}=fixture('nora','Nora',settings),saved=structuredClone(board[layout].autoScale);
    assert.deepEqual(validateComposition(descriptor).settings.blackjackTables[0][layout].autoScale,saved);
    delete project.lanes[0].composition.blackjackTables[0][layout].autoScale;
    assert.deepEqual(readPackagePresentation(pack).lanes[0].composition.blackjackTables[0][layout].autoScale,saved);
    const auto=defaultBlackjackAutoScale();
    for(const value of [undefined,null,{},true,'dealer',{landing:false,cardSize:false,chips:false},{landing:true,cardSize:true},{...auto,extra:true},{...auto,landing:1},
      {...auto,adjust:{}},{...auto,adjust:null},{...auto,adjust:{table:{scale:1}}},{...auto,adjust:{cards:{scale:2.01}}},{...auto,adjust:{cards:{scale:.49}}},
      {...auto,adjust:{cards:{scale:1,dx:0}}},{...auto,adjust:{chips:{dx:.51,dy:0,scale:1}}},{...auto,adjust:{chips:{dx:0,dy:NaN,scale:1}}},{...auto,adjust:{chips:{dx:0,dy:0}}}]){
      const invalid=structuredClone(settings);invalid.blackjackTables[0][layout].autoScale=value;assert.throws(()=>validateCompositionSettings(invalid));
    }
  }
});

test('frozen packages without autoScale keep their exact table layout; a later autoScale draft follows the dealer and never reaches them',async()=>{
  const tableId=asset('table',2).id,settings=defaultCompositionSettings();
  settings.blackjackTables=[defaultBlackjackTableGeometry(tableId)];settings.desktop.dealer={scale:1.4,x:.1,y:.05};settings.desktop.table.y=.35;
  const {project,pack}=fixture('nora','Nora',settings),frozen=structuredClone(readPackagePresentation(pack));
  project.lanes[0].composition.blackjackTables[0].desktop.autoScale=defaultBlackjackAutoScale();validateProject(project);
  assert.deepEqual(readPackagePresentation(pack),frozen);
  assert.equal(Object.hasOwn(frozen.lanes[0].composition.blackjackTables[0].desktop,'autoScale'),false);
  async function plane(composition){
    const {descriptor}=fixture('nora','Nora',composition),host={dataset:{},clientWidth:1920,clientHeight:1080,append(){}};
    const document={defaultView:{matchMedia:()=>({matches:false})},documentElement:{dataset:{}},querySelector:()=>host,createElement:tag=>({tagName:tag.toUpperCase(),dataset:{},style:{setProperty(){}},complete:true,naturalWidth:1672,naturalHeight:941,
      setAttribute(){},remove(){},addEventListener(){},removeEventListener(){},getContext:()=>({clearRect(){},drawImage(){}})})};
    class SharedCompositor{constructor(canvas){this.canvas=canvas;}geometry(scene){return stageGeometry(scene);}tableGeometry(scene,image){return tableRect(scene,image,this.geometry(scene));}render(){}dispose(){}}
    const c=createLayerComposition(document,descriptor,{loadRuntime:async()=>({Compositor:SharedCompositor})});
    await c.prepareClip(key,{scale:1.2,x:0,y:.02},{kind:'idle'});c.renderFrame({videoWidth:1080,videoHeight:1920});const value=c.referencePlane();c.close();return value;
  }
  const boxes=[0,1,2,3,4,5,6],bounds={left:12,right:1908,top:80,bottom:980},close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
  const published=await plane(frozen.lanes[0].composition),result=layoutGameOverlay(published,boxes,bounds);
  assert.equal(Object.hasOwn(published,'dealerPlane'),false);
  // Exactly the earlier static geometry: table points, cardWidth on the table rectangle.
  const board=frozen.lanes[0].composition.blackjackTables[0].desktop,rect=published.rect;
  close(result.scale,rect.width*board.cardWidth/63);close(result.x,rect.x);close(result.y,rect.y);
  boxes.forEach(box=>{close(result.seats[box].x,rect.x+board.seats[box].bet.x*rect.width);close(result.seats[box].y,rect.y+board.seats[box].bet.y*rect.height);});
  close(result.dealer.x,rect.x+board.dealer.x*rect.width);
  const draft=await plane(project.lanes[0].composition),moved=layoutGameOverlay(draft,boxes,bounds);
  // The draft follows the idle clip's dealer instead: its landing, prop size and chips.
  close(moved.scale,draft.dealerPlane.scale);close(moved.dealer.x,draft.dealerPlane.x+540*draft.dealerPlane.scale);
  close(draft.dealerPlane.scale,draft.sourcePlane.scale);
});

// adjust.spread: on a computer the boxes spread from the dealer's middle and the cards go with them.
test('spread moves the boxes and their cards out from the middle, and only on a computer',()=>{
  const row=defaultBlackjackTableGeometry('00000000-0000-4000-8000-0000000000aa');
  const auto={landing:true,cardSize:true,chips:true};
  const plane={rect:{x:0,y:0,width:1920,height:1080},dealerPlane:{x:600,y:0,scale:.6}};
  const bounds={left:0,right:1920,top:0,bottom:1080},boxes=[0,1,2,3,4,5,6];
  const lay=(adjust,compact=false)=>{row.desktop.autoScale={...auto,...(adjust?{adjust}:{})};row.mobile.autoScale=row.desktop.autoScale;
    return layoutGameOverlay({tableGeometry:row,tableLayout:compact?'mobile':'desktop',tableId:row.tableId,...plane},compact?[2,3,4]:boxes,bounds,{compact,seatHalf:22});};
  const flat=lay(),wide=lay({spread:1.5}),middle=600+540*.6;
  for(const [i,seat] of wide.seats.entries()){
    assert.ok(Math.abs((seat.x-middle)-(flat.seats[i].x-middle)*1.5)<1e-6,`box ${seat.box} spreads`);
    assert.ok(Math.abs(wide.offsets[String(seat.box+1)]*wide.scale-(seat.x-flat.seats[i].x))<1e-6,`its cards go with it`);
    assert.equal(seat.y,flat.seats[i].y);
  }
  assert.deepEqual(flat.offsets,{});
  assert.deepEqual(lay({spread:1.5},true).offsets,{},'a phone keeps its own three boxes');
  const settings=spread=>({...defaultCompositionSettings(),blackjackTables:[{...row,desktop:{...row.desktop,autoScale:{...auto,adjust:{spread}}}}]});
  assert.doesNotThrow(()=>validateCompositionSettings(settings(1.7)));
  for(const bad of [.9,3.1,NaN])assert.throws(()=>validateCompositionSettings(settings(bad)),/Invalid composition/);
});

// Detaljer (v52): a shoe stands on the dealer plane, between the table and the dealer's hands.
const detail=(row={})=>({...defaultCompositionSettings(),details:[{kind:'sko',assetId:'11111111-1111-4111-8111-111111111111',x:.68,y:.3,width:.44,...row}]});
test('a detail is optional and strict: a known kind once, numbers on the dealer plane, and material of the role detail',()=>{
  assert.deepEqual(validateCompositionSettings(detail()).details,detail().details);
  assert.equal(Object.hasOwn(defaultCompositionSettings(),'details'),false);
  for(const bad of [detail({kind:'hatt'}),detail({width:0}),detail({x:NaN}),detail({assetId:''}),{...defaultCompositionSettings(),details:[]},{...defaultCompositionSettings(),details:[...detail().details,...detail().details]}])
    assert.throws(()=>validateCompositionSettings(bad),/Invalid composition/);
  const assets=role=>[{id:'11111111-1111-4111-8111-111111111111',role}];
  assert.doesNotThrow(()=>validateCompositionSettings(detail(),{assets:assets('detail')}));
  assert.throws(()=>validateCompositionSettings(detail(),{assets:assets('table')}),/Invalid composition/);
  assert.deepEqual(sceneForComposition(detail(),'mobile').details,detail().details,'the scene carries it in both formats');
  assert.deepEqual(sceneForComposition(defaultCompositionSettings(),'desktop').details,[]);
});
test('a scene loses a detail whose material is gone, and keeps the rest of its composition',()=>{
  const lane={layers:{background:{enabled:false,allowed:[],default:null},table:{enabled:false,allowed:[],default:null}},composition:detail()};
  retainAvailableLaneMaterials(lane,[]);
  assert.equal(Object.hasOwn(lane.composition,'details'),false);
  assert.equal(lane.composition.tableFront,false);
});

// Bordsstandarden (table-standard.mjs): a table row's contour is the top edge of its rail. The dealer's split follows it.
test('a table contour is optional and strict on its row, and the scene carries it only for the table in view with a contact row',()=>{
  const id=asset('table',2).id,contour=TABLE_STANDARD.contour.map(point=>[...point]);
  const settings=split(.3925,s=>{s.blackjackTables=[{...defaultBlackjackTableGeometry(id),contour}];});
  assert.deepEqual(validateCompositionSettings(settings),settings);
  for(const bad of [[],[[0,.2]],[[0,.2],[0,.3]],[[.5,.2],[.4,.3]],[[0,.2],[1.1,.2]],[[0,-.1],[1,.2]],[[0,.2,1],[1,.2]],'[[0,.2],[1,.2]]',
    Array.from({length:17},(_,i)=>[i/17,.2])]){
    const invalid=structuredClone(settings);invalid.blackjackTables[0].contour=bad;
    assert.throws(()=>validateCompositionSettings(invalid),/Invalid composition settings/,JSON.stringify(bad));
  }
  assert.deepEqual(sceneForComposition(settings,'desktop',{},{}, {tableId:id}).tableContour,contour);
  assert.equal(Object.hasOwn(sceneForComposition(settings,'desktop'),'tableContour'),false,'no table in view: the straight row');
  assert.equal(Object.hasOwn(sceneForComposition(settings,'desktop',{},{},{tableId:asset('table',3).id}),'tableContour'),false);
  const whole=structuredClone(settings);delete whole.dealerSplit;
  assert.deepEqual(dealerLayering(whole,id),{layerMode:'full',splitY:.4},'without a contact row the whole dealer passes in front, contour or not');
  // The frozen package keeps the contour with its row.
  const {descriptor}=fixture('nora','Nora',settings);
  assert.deepEqual(validateComposition(descriptor).settings.blackjackTables[0].contour,contour);
});
test('the contour maps from the table image onto the dealer texture and holds its ends',()=>{
  const points=contourOnDealer([[0,.1],[.5,.2],[1,.1]],[100,200,1000,500],[0,0,2000,1000]);
  assert.deepEqual(points,[[.05,.25],[.3,.3],[.55,.25]]);
  assert.equal(contourRow(points,0),.25);assert.ok(Math.abs(contourRow(points,.175)-.275)<1e-12);assert.equal(contourRow(points,.3),.3);assert.equal(contourRow(points,.9),.25);
  for(const bad of [null,[[0,.1]],undefined])assert.equal(contourOnDealer(bad,[0,0,1,1],[0,0,1,1]),null);
  assert.equal(contourOnDealer([[0,.1],[1,.1]],null,[0,0,1,1]),null,'no table shown: the straight row');
  assert.equal(contourOnDealer(Array.from({length:20},(_,i)=>[i/20,.1]),[0,0,1,1],[0,0,1,1]).length,MAX_CONTOUR_POINTS);
});
test('render hands the dealer passes the shown table\'s contour; details come after the table and before her front pass',()=>{
  const id=asset('table',2).id,settings=split(.3925,s=>{s.blackjackTables=[{...defaultBlackjackTableGeometry(id),contour:[[0,.2],[1,.2]]}];
    s.details=[{kind:'bricka',assetId:asset('detail',5).id,x:.08,y:.36,width:.83},{kind:'sko',assetId:asset('detail',6).id,x:.68,y:.3,width:.44}];});
  const scene=sceneForComposition(settings,'desktop',{background:false},{enabled:true},{tableId:id});
  const actor={},table={el:{table:true},width:2048,height:928},calls=[],detail=name=>({el:{name},width:960,height:550});
  const compositor={ready:true,gl:{COLOR_BUFFER_BIT:1,viewport(){},clearColor(){},clear(){}},canvas:{},geometry:stageGeometry,paintCards(){},
    draw:(source,rect,options)=>calls.push(source===actor?['actor',options.pass,options.contour]:[source.table?'table':source.name,rect])};
  Compositor.prototype.render.call(compositor,scene,actor,new Map([['table',table],['detail:bricka',detail('bricka')],['detail:sko',detail('sko')]]),[],null);
  assert.deepEqual(calls.map(call=>call[0]==='actor'?`actor ${call[1]}`:call[0]),['actor 1','table','bricka','sko','actor 3','actor 2']);
  const g=stageGeometry(scene),{s,x,y}=g,tableAt=tableRect(scene,table,g),dealerRect=[x,y,1080*s,1920*s];
  const expected=contourOnDealer([[0,.2],[1,.2]],tableAt,dealerRect);
  assert.deepEqual(calls[0][2],expected);assert.deepEqual(calls.at(-1)[2],expected);
  // Without a shown table, or without a contact row, no contour reaches the passes.
  calls.length=0;Compositor.prototype.render.call(compositor,{...scene,show:{...scene.show,table:false}},actor,new Map([['table',table]]),[],null);
  assert.deepEqual(calls.filter(call=>call[0]==='actor').map(call=>call[2]),[null,null],'and no table: no hands\' shadow either');
});
// Bordsgeometri (7 Nov 2026): in a window taller than 16:9 a 4:3 background gives the scene headroom above the band. Both
// renderers drew the table from {dims,s,x,y} alone, so tableRect counted its placement from the top of dims instead of
// the band's (top + t.y·band) while the dealer stood in the band: the table rose ~17 % of the height and she stood in
// the felt. The far rail and her contact row (dealerSplit .3925 of her plane) must stay on one row at every window.
test("the table's far rail meets the dealer's contact row in a window taller than 16:9 with a 4:3 background, in both renderers",()=>{
  const id=asset('table',2).id,rail=.2,split3925=.3925,frame={width:1920,height:1440},tableSize={width:2048,height:928};
  const settings=split(split3925,s=>{s.blackjackTables=[{...defaultBlackjackTableGeometry(id),contour:[[0,rail],[1,rail]]}];});
  const sceneAt=(layout,viewport)=>{
    const scene=sceneForComposition(settings,layout,{background:false},{enabled:true},{tableId:id});
    // Placed so that in the band's own window (no headroom) the rail lies exactly on her contact row.
    const g=stageGeometry(scene),width=scene.tablePlacement.width*g.dims[0],height=width*tableSize.height/tableSize.width;
    scene.tablePlacement={...scene.tablePlacement,y:(g.y+split3925*1920*g.s-rail*height)/g.band[1]};
    scene.headroom=sceneHeadroom(layout,viewport,frame);return scene;
  };
  const windows=[['desktop',{width:1920,height:1080},false],['desktop',{width:1280,height:1300},true],['desktop',{width:1280,height:960},true],
    ['mobile',{width:1080,height:1920},false],['mobile',{width:390,height:844},true]];
  const near=(a,b,what)=>assert.ok(Math.abs(a-b)<=1,`${what}: ${a.toFixed(2)} vs ${b.toFixed(2)} scene units`);
  for(const [layout,viewport,tall] of windows){
    const scene=sceneAt(layout,viewport),label=`${layout} ${viewport.width}×${viewport.height}`,g=stageGeometry(scene);
    assert.equal(scene.headroom>0,tall,`${label}: headroom ${scene.headroom}`);
    const contact=g.y+split3925*1920*g.s;
    // WebGL path.
    const actor={},table={el:{table:true},...tableSize},calls=[];
    const compositor={ready:true,gl:{COLOR_BUFFER_BIT:1,viewport(){},clearColor(){},clear(){}},canvas:{},geometry:stageGeometry,paintCards(){},
      draw:(source,rect,options={})=>calls.push({source,rect,options})};
    Compositor.prototype.render.call(compositor,scene,actor,new Map([['table',table]]),[],null);
    const drawn=calls.find(call=>call.source===table.el).rect;
    near(drawn[1]+rail*drawn[3],contact,`${label} WebGL: far rail vs contact row`);
    const bodyPass=calls.find(call=>call.source===actor&&call.options.pass===1),dealerRect=bodyPass.rect;
    near(dealerRect[1]+contourRow(bodyPass.options.contour,.5)*dealerRect[3],contact,`${label} WebGL: the split's rail vs contact row`);
    if(!tall)assert.deepEqual(drawn,tableRect(scene,table,{dims:g.dims,s:g.s,x:g.x,y:g.y}),`${label}: unchanged without headroom`);
    // Canvas2D fallback.
    withCpuCompositor(f=>{
      const seen=[],ctx=f.compositor.cpu.ctx,drawImage=ctx.drawImage;ctx.drawImage=function(source,...rect){seen.push({source,rect});return drawImage.call(this,source,...rect);};
      Object.assign(f.scene,scene);delete f.scene.handmatte;f.assets.set('table',{el:{width:tableSize.width,height:tableSize.height},...tableSize});f.scene.table='table';
      f.render();const cpuTable=seen.find(call=>call.source===f.assets.get('table').el).rect;
      near(cpuTable[1]+rail*cpuTable[3],contact,`${label} Canvas2D: far rail vs contact row`);
      assert.deepEqual(cpuTable,drawn,`${label}: both renderers draw the table in one place`);
    });
  }
});
test('draw puts the contour in its uniforms, or none for the straight split',()=>withGlCompositor(f=>{
  const actor={src:'frame-1',width:1920,height:1080},key={enabled:true,threshold:.23,softness:.15,despill:0};
  f.calls.length=0;f.compositor.draw(actor,[0,0,1080,1920],{key,pass:1,splitY:.39,contour:[[0,.35],[.5,.38],[1,.35]]});
  let u=f.uniforms();assert.equal(u.contourCount,3);assert.equal(u.contour.length,32);
  assert.deepEqual(u.contour.slice(0,6).map(v=>Math.round(v*1e6)/1e6),[0,.35,.5,.38,1,.35]);assert.ok(u.contour.slice(6).every(v=>v===0));
  f.calls.length=0;f.compositor.draw(actor,[0,0,1080,1920],{key,pass:1,splitY:.39});
  u=f.uniforms();assert.equal(u.contourCount,0);assert.equal(u.splitY,.39);
}));
// The room's tone drifts a little every second (Compositor.look): a still dealer frame is prepared once, not every second.
test('Canvas2D prepares a still frame once while the tone drifts below two decimals, and again when it moves',()=>withCpuCompositor(f=>{
  f.scene.key={...f.scene.key,enabled:true};
  const look=gain=>({grade:{lift:[0,0,0],gain:[gain,gain,gain]},behind:{body:[.2,.3,.25],hands:[.4,.3,.2]},edge:EDGE});
  assert.equal(f.compositor.cpu.prepare(f.actor,f.scene,f.assets,null,look(1.0412)),true);const once=f.reads;
  assert.equal(f.compositor.cpu.prepare(f.actor,f.scene,f.assets,null,look(1.0438)),true);
  assert.equal(f.reads,once,'same frame, tone within two decimals: the cache holds');
  f.compositor.cpu.prepare(f.actor,f.scene,f.assets,null,look(1.06));
  assert.ok(f.reads>once,'a tone that moved is prepared again');
}));
test('Canvas2D splits each column at the contour when one is given',()=>withCpuCompositor(f=>{
  const id=asset('table',2).id;
  Object.assign(f.scene,sceneForComposition(split(.9,s=>{s.blackjackTables=[{...defaultBlackjackTableGeometry(id),contour:[[0,0],[1,0]]}];}),'desktop',{background:false},{},{tableId:id}));
  delete f.scene.handmatte;f.scene.table='table';
  // A table drawn over the top of the dealer plane: its rail lies above the fixture's top-row pixel, which then belongs to the hands.
  const {dims,s,x,y}=stageGeometry(f.scene);f.scene.tablePlacement={width:1080*s*16/9/dims[0],x:0,y:(y-20)/dims[1]};
  f.assets.set('table',{el:{width:2048,height:928},width:2048,height:928});f.scene.dealerAspect=16/9;
  f.render();const {cpu}=f.compositor;
  assert.equal(cpu.body.context.output[3],0);assert.equal(cpu.hands.context.output[3],255);
}));
// Bakom dealern (Jakob 2026-11-07, v57): the standard's shoe stands between the table and the dealer, so her arm passes in front of it.
test('a detail behind the dealer is strict: only behind true, and the standard shoe has it',()=>{
  assert.deepEqual(validateCompositionSettings(detail({behind:true})).details,detail({behind:true}).details);
  for(const bad of [false,1,'true',null])assert.throws(()=>validateCompositionSettings(detail({behind:bad})),/Invalid composition/,String(bad));
  assert.equal(TABLE_STANDARD.shoe.behind,true);
  assert.equal(sceneForComposition(detail({behind:true}),'desktop').details[0].behind,true,'the scene carries it');
});
test('a detail behind the dealer is drawn whole before her body and again below the rail after the table, among the details',()=>{
  const id=asset('table',2).id,shoe={kind:'sko',assetId:asset('detail',6).id,x:.68,y:.3,width:.44,behind:true};
  const settings=split(.3925,s=>{s.blackjackTables=[{...defaultBlackjackTableGeometry(id),contour:[[0,.2],[.5,.25],[1,.2]]}];
    s.details=[{kind:'bricka',assetId:asset('detail',5).id,x:.08,y:.36,width:.83},shoe];});
  const scene=sceneForComposition(settings,'desktop',{background:false},{enabled:true},{tableId:id});
  const actor={},table={el:{table:true},width:2048,height:928},calls=[],detail=name=>({el:{name},width:960,height:550});
  const compositor={ready:true,gl:{COLOR_BUFFER_BIT:1,viewport(){},clearColor(){},clear(){}},canvas:{},geometry:stageGeometry,paintCards(){},
    draw:(source,rect,options={})=>calls.push(source===actor?['actor',options.pass]:[source.table?'table':source.name,rect,options])};
  const assets=new Map([['table',table],['detail:bricka',detail('bricka')],['detail:sko',detail('sko')]]);
  const order=()=>calls.map(call=>call[0]==='actor'?`actor ${call[1]}`:call[0]);
  Compositor.prototype.render.call(compositor,scene,actor,assets,[],null);
  assert.deepEqual(order(),['sko','actor 1','table','bricka','sko','actor 3','actor 2']);
  const g=stageGeometry(scene),{s,x,y}=g,plane=[x,y,1080*s,1920*s],tableAt=tableRect(scene,table,g);
  const at=[x+.68*1080*s,y+.3*1920*s,.44*1080*s,.44*1080*s*550/960];
  assert.deepEqual(calls[0][1],at);assert.deepEqual(calls[0][2],{},'whole, opaque with its own alpha, under her body');
  assert.deepEqual(calls[3][2],{},'the tray in front as before');
  assert.deepEqual(calls[4][1],at);
  assert.deepEqual(calls[4][2],{pass:2,splitY:(plane[1]+.3925*plane[3]-at[1])/at[3],contour:contourOnDealer([[0,.2],[.5,.25],[1,.2]],tableAt,at)},
    'below the rail: the hands pass on its own pixels, the rail mapped onto its rect');
  // Without the split she is one pass after every detail, and with tableFront every detail stands in front of her: as before.
  for(const [edit,expected] of [[{layerMode:'full'},['table','bricka','sko','actor 0']],[{tableFront:true},['actor 0','table','bricka','sko']]]){
    calls.length=0;Compositor.prototype.render.call(compositor,{...scene,...edit},actor,assets,[],null);
    assert.deepEqual(order(),expected);
    assert.ok(calls.filter(call=>call[0]==='sko').every(call=>Object.keys(call[2]).length===0));
  }
  // A frozen package saved before v57 (no behind) draws exactly as before.
  calls.length=0;Compositor.prototype.render.call(compositor,{...scene,details:scene.details.map(({behind,...row})=>row)},actor,assets,[],null);
  assert.deepEqual(order(),['actor 1','table','bricka','sko','actor 3','actor 2']);
  // No table shown: no details at all, as before.
  calls.length=0;Compositor.prototype.render.call(compositor,{...scene,show:{...scene.show,table:false}},actor,assets,[],null);
  assert.ok(!calls.some(call=>['sko','bricka'].includes(call[0])));
  assert.deepEqual(detailPasses({details:[shoe],layerMode:'split'}),{beforeDealer:[shoe],afterTable:[{row:shoe,below:true}]});
});
test('the shader keeps a behind detail only below the rail: pass 2 without a key or hand matte',()=>withGlCompositor(f=>{
  f.calls.length=0;f.compositor.draw({src:'shoe',width:960,height:550},[0,0,960,550],{pass:2,splitY:.4,contour:[[0,.35],[1,.45]]});
  const u=f.uniforms();assert.equal(u.keyOn,0);assert.equal(u.pass,2);assert.equal(u.hasHand,0);assert.equal(u.contourCount,2);
}));
test('Canvas2D clips a behind detail to below the rail: the table contour in scene units, else her contact row',()=>{
  const scene={splitY:.4,tableContour:[[0,.2],[1,.3]]},table=[100,500,1000,400],dealer=[0,0,1080,1920],rect=[600,550,400,200];
  assert.deepEqual(belowRail(scene,table,dealer,rect),[[100,580],[100,580],[1100,620],[1100,620],[1100,750],[100,750]]);
  assert.deepEqual(belowRail({splitY:.4},null,dealer,rect),[[600,768],[600,768],[1000,768],[1000,768],[1000,750],[600,750]]);
  assert.equal(splitRowIn({splitY:.4},dealer,rect),(768-550)/200);
  const drawn=[],context={save(){drawn.push('save');},restore(){drawn.push('restore');},beginPath(){},moveTo(){},lineTo(){},closePath(){},
    clip(){drawn.push('clip');},drawImage(source){drawn.push(source.name);}};
  withCpuCompositor(f=>{
    Object.assign(f.compositor.cpu.ctx,context);
    const id=asset('table',2).id;
    Object.assign(f.scene,sceneForComposition(split(.39,s=>{s.blackjackTables=[{...defaultBlackjackTableGeometry(id),contour:[[0,.2],[1,.2]]}];
      s.details=[{kind:'sko',assetId:asset('detail',6).id,x:.68,y:.3,width:.44,behind:true}];}),'desktop',{background:false},{},{tableId:id}));
    delete f.scene.handmatte;f.scene.table='table';
    f.assets.set('table',{el:{name:'table',width:2048,height:928},width:2048,height:928});f.assets.set('detail:sko',{el:{name:'sko'},width:960,height:550});
    f.render();
    assert.deepEqual(drawn.filter(step=>['sko','table','save','clip','restore'].includes(step)),['sko','table','save','clip','sko','restore'],
      'whole under her body, then clipped below the rail after the table');
  });
});
test('the scene still draws a detail behind the dealer like the compositor: whole before her, from the contact row down after the table',()=>{
  const shoe={kind:'sko',assetId:asset('detail',6).id,x:.68,y:.3,width:.44,behind:true},tray={kind:'bricka',assetId:asset('detail',5).id,x:.08,y:.36,width:.83};
  const composition=split(.3925,s=>{s.details=[tray,shoe];}),sizes={background:{width:1920,height:1080},table:{width:2048,height:928}};
  const details={sko:{width:960,height:550},bricka:{width:629,height:102}},names=still=>still.layers.map(layer=>layer.kind??layer.role);
  const still=desktopSceneStill({composition,...sizes,dealer:true,details});
  assert.deepEqual(names(still),['background','sko','dealer','table','bricka','sko','dealer']);
  const scene=sceneForComposition(composition,'desktop'),{s,x,y}=stageGeometry(scene),plane=[x,y,1080*s,1920*s];
  const whole=still.layers[1],below=still.layers[5];
  assert.deepEqual(whole.rect,[x+.68*plane[2],y+.3*plane[3],.44*plane[2],.44*plane[2]*550/960]);assert.equal(whole.rows,undefined);
  assert.deepEqual(below.rect,whole.rect);assert.equal(below.rows,undefined);
  const row=y+.3925*plane[3],[left,,width]=whole.rect;
  assert.deepEqual(below.rail,[[left,row],[left,row],[left+width,row],[left+width,row]],'no table contour: her straight contact row');
  assert.equal(still.layers[4].rows,undefined,'the tray in front, whole');
  // In front (no behind), without the dealer split, or without a size for the kind: as before, details after the table.
  const front={kind:'sko',assetId:shoe.assetId,x:.68,y:.3,width:.44};
  assert.deepEqual(names(desktopSceneStill({composition:split(.3925,s=>{s.details=[tray,front];}),...sizes,dealer:true,details})),
    ['background','dealer','table','bricka','sko','dealer']);
  assert.deepEqual(names(desktopSceneStill({composition:{...defaultCompositionSettings(),details:[shoe]},...sizes,dealer:true,details})),['background','table','sko','dealer']);
  assert.deepEqual(names(desktopSceneStill({composition,...sizes})),['background','table'],'without detail sizes, as before');
  // With the table in view (tableId) the cut follows its row's contour, the rail the game splits her at.
  const id=asset('table',2).id,rail=[[0,.2],[.6,.2],[.62,.15],[1,.15]];
  const withRail=split(.3925,s=>{s.blackjackTables=[{...defaultBlackjackTableGeometry(id),contour:rail}];s.details=[shoe];});
  const cut=desktopSceneStill({composition:withRail,...sizes,dealer:true,details,tableId:id});
  const tableAt=cut.layers.find(layer=>layer.role==='table').rect,shoeAt=cut.layers.at(-2);
  assert.deepEqual(shoeAt.rail,railLine({tableContour:rail},tableAt,plane,shoeAt.rect));
  assert.equal(railAt(shoeAt.rail,tableAt[0]+.3*tableAt[2]),tableAt[1]+.2*tableAt[3]);assert.equal(railAt(shoeAt.rail,tableAt[0]+.8*tableAt[2]),tableAt[1]+.15*tableAt[3]);
  assert.equal(railAt(shoeAt.rail,-1e6),tableAt[1]+.2*tableAt[3],'the ends hold');
});

// The tray is no part of the table standard (Jakob 2026-11-07: only the shoe is), but a scene may still carry one.
test('the tray (bricka) is a detail kind beside the shoe, drawn first so the shoe stands over its end',()=>{
  assert.deepEqual(Object.keys(DETAIL_KINDS),['bricka','sko']);assert.equal(DETAIL_KINDS.bricka.label,'Markerbricka');
  assert.equal(Object.hasOwn(TABLE_STANDARD,'tray'),false);
  const tray=detail({kind:'bricka',x:.084596,y:.357371,width:.8295});
  assert.deepEqual(validateCompositionSettings(tray).details,tray.details);
  assert.deepEqual(detailsInDrawOrder([{kind:'sko'},{kind:'bricka'}]).map(row=>row.kind),['bricka','sko']);
});

// Kontaktskugga (scene-standard.mjs): a soft shadow on the table where the dealer meets the rail, following its contour.
test('the contact shadow follows the rail, stands on the table after the details and before the cards and her hands, and turns off',()=>{
  const id=asset('table',2).id,settings=split(.3925,s=>{s.blackjackTables=[{...defaultBlackjackTableGeometry(id),contour:[[0,.2],[.5,.25],[1,.2]]}];
    s.details=[{kind:'bricka',assetId:asset('detail',5).id,x:.08,y:.36,width:.83},{kind:'sko',assetId:asset('detail',6).id,x:.68,y:.3,width:.44}];});
  const scene={...sceneForComposition(settings,'desktop',{background:false,cards:true},{enabled:true},{tableId:id}),contactShadow:SCENE_STANDARD.contactShadow};
  const actor={},table={el:{table:true},width:2048,height:928},calls=[],detail=name=>({el:{name},width:960,height:550});
  const painted=[],context={setTransform(){},clearRect(){},beginPath(){painted.length=0;},moveTo(x,y){painted.push([x,y]);},lineTo(x,y){painted.push([x,y]);},closePath(){},fill(){context.filled=true;}};
  const shadowCanvas={name:'shadow',width:0,height:0,getContext:()=>context};
  const compositor={ready:true,gl:{COLOR_BUFFER_BIT:1,viewport(){},clearColor(){},clear(){}},canvas:{},geometry:stageGeometry,paintCards(){},cardCanvas:{name:'cards'},shadowCanvas,
    draw:(source,rect,options={})=>calls.push(source===actor?['actor',options.pass]:[source.table?'table':source.name,rect,options])};
  const assets=new Map([['table',table],['detail:bricka',detail('bricka')],['detail:sko',detail('sko')]]);
  Compositor.prototype.render.call(compositor,scene,actor,assets,[],null);
  assert.deepEqual(calls.map(call=>call[0]==='actor'?`actor ${call[1]}`:call[0]),['actor 1','table','bricka','sko','shadow','actor 3','cards','actor 2']);
  const {s,x,y}=stageGeometry(scene),plane=[x,y,1080*s,1920*s];
  assert.deepEqual(calls[4][1],plane,'on the dealer plane');assert.deepEqual(calls[4][2],{},'opaque with its own alpha, no key');
  for(const at of [2,3])assert.deepEqual(calls[at][2],{},`${calls[at][0]}: the detail is drawn opaque with its own alpha, on the table`);
  assert.ok(context.filled&&context.shadowBlur>0&&/rgba\(8,6,4,0\.32\)/.test(context.shadowColor),'blurred by the canvas shadow, at the standard opacity');
  assert.equal(shadowCanvas.src,'contact-shadow-1');
  // The outline hugs the rail on the plane: deepest in the middle where the contour dips.
  const rail=contourOnDealer([[0,.2],[.5,.25],[1,.2]],tableRect(scene,table,stageGeometry(scene)),plane),outline=contactShadowOutline(rail,SCENE_STANDARD.contactShadow);
  const {from,to,offset,thickness}=SCENE_STANDARD.contactShadow,middle=outline[12];
  assert.ok(Math.abs(outline[0][0]-from)<1e-12&&Math.abs(outline[24][0]-to)<1e-12,'from and to of the plane width');
  assert.ok(Math.abs(middle[1]-(contourRow(rail,middle[0])+offset))<1e-12,'its top just below the rail');
  assert.ok(Math.abs(outline[outline.length-13][1]-(contourRow(rail,middle[0])+offset+thickness))<1e-12,'thickest in the middle');
  // The same rail paints once; another table repaints.
  Compositor.prototype.render.call(compositor,scene,actor,assets,[],null);assert.equal(shadowCanvas.src,'contact-shadow-1');
  // Off: no standard, no contact row or no table shown.
  for(const off of [{...scene,contactShadow:undefined},{...scene,layerMode:'full'},{...scene,show:{...scene.show,table:false}}]){
    calls.length=0;Compositor.prototype.render.call(compositor,off,actor,assets,[],null);assert.ok(!calls.some(call=>call[0]==='shadow'));
  }
  assert.equal(SHADOW_CANVAS[0]/SHADOW_CANVAS[1],1080/1920,'the canvas has the plane’s shape');
});

// Kevin's dealer-layer.js roomGrade and table-style.js felt, written for the composed scene (Jakob 7 Nov 2026).
const pixels=(count,[r,g,b])=>Array.from({length:count},()=>[r,g,b,255]).flat();
test('the keyed dealer takes the shown room\'s black point and the scene\'s tone; a scene can turn it off',()=>{
  const warm=roomGradeFromPixels([...pixels(98,[180,120,80]),...pixels(2,[30,20,10])]);
  assert.deepEqual(warm.lift.map(v=>+v.toFixed(3)),[.118,.078,.039],'the darkest 2% is the black point');
  assert.equal(warm.gain,undefined,'the room\'s mean colour no longer sets her balance on its own (toneGain does)');
  assert.ok(roomGradeFromPixels(pixels(100,[255,255,255])).lift.every(v=>v<=.2),'a white room never washes his blacks grey');
  assert.equal(roomGradeFromPixels(pixels(4,[1,2,3])),null,'too little to read');
  withGlCompositor(f=>{
    const room={src:'/room.png',naturalWidth:640,naturalHeight:360},actor={src:'/clip.png',naturalWidth:1920,naturalHeight:1080},table={src:'/table.png',naturalWidth:800,naturalHeight:400};
    // Every sampled copy (room, table and the dealer's frame) reads the same warm brown here: a room as light as she is.
    f.sample(pixels(64*48,[180,120,80]));
    const scene={...sceneForComposition(defaultCompositionSettings(),'desktop',{background:true,table:true},{enabled:true}),dealerAspect:16/9};
    const assets=new Map([['background',{el:room,width:640,height:360}],['table',{el:table,width:800,height:400}]]);
    f.calls.length=0;f.compositor.render(scene,actor,assets,[],{});
    const draws=[];let current={};for(const call of f.calls){if(call[0]==='drawArrays'){draws.push(current);current={};}else current[call[0]]=call[1];}
    assert.equal(draws[0].gradeOn,0,'the room itself is not graded');
    const dealer=draws.find(draw=>draw.keyOn===1);assert.equal(dealer.gradeOn,1);
    // As light as the room is lighter than NEUTRAL wants: brighter, but only by the ceiling; the same warmth: no colour shift.
    const lightGain=.2126*dealer.gain[0]+.7152*dealer.gain[1]+.0722*dealer.gain[2];
    assert.ok(Math.abs(lightGain-1.15)<1e-6,`light at its ceiling: ${lightGain}`);assert.ok(Math.abs(dealer.gain[0]-dealer.gain[2])<1e-9,'same warmth');
    assert.deepEqual(dealer.behind.map(v=>+v.toFixed(4)),[180/255,120/255,80/255].map(v=>+v.toFixed(4)),'the edge leans to the room behind her');
    assert.ok(dealer.edge[2]>0,'with a colour behind, the despill is on');
    assert.equal(draws.find(draw=>draw.keyOn===0&&draw!==draws[0]).toneOn,0,'the felt keeps its colour until one is chosen');
    f.calls.length=0;f.compositor.render({...scene,roomMatch:false},actor,assets,[],{});
    assert.ok(f.calls.filter(call=>call[0]==='gradeOn').every(call=>call[1]===0),'roomMatch false: the dealer stays as filmed');
    assert.ok(f.calls.filter(call=>call[0]==='edge').every(call=>call[1][2]===0),'and no colour behind: the edge keeps its own');
  });
});
// Bakgrundens djup (scene.backdrop; Fynd 2 of the review, 11 Nov 2026): the background drawn is a copy a tenth darker, and
// read there her grade came out darker too (green 90 → 80 in the browser fixture) and took back part of the difference
// the dim makes. The copy carries the picture itself (original): her grade is read there, on the part of it the scene
// shows without the enlargement, so she is graded exactly as without the backdrop; only the edge reads the drawn copy.
test('Bakgrundens djup: the dealer is graded from the picture itself as without the backdrop, the edge from the drawn copy',()=>{
  const room={src:'/room.png',naturalWidth:1920,naturalHeight:1440},copy={src:'background-backdrop-1',naturalWidth:520,naturalHeight:390,width:520,height:390};
  const actor={src:'/clip.png',naturalWidth:1920,naturalHeight:1080},table={src:'/table.png',naturalWidth:800,naturalHeight:400};
  const plain={...sceneForComposition(defaultCompositionSettings(),'desktop',{background:true,table:true},{enabled:true}),dealerAspect:16/9,depth:false};
  const {zoom,anchorX,anchorY,sweep}=SCENE_STANDARD.backdrop,deep={...plain,backdrop:{zoom,anchorX,anchorY,sweep}};
  // A dim room (her grade inside its floor and ceiling) whose upper half is lighter than its lower, so the part of it that
  // is read matters; the copy is a tenth darker.
  const shade=(source,width,height,region)=>{const data=new Uint8ClampedArray(4*width*height),[y0,y1]=region?.y??[0,1];
    for(let row=0;row<height;row++){const y=y0+(row+.5)/height*(y1-y0),k=(y<.5?1.3:.8)*(source===copy?.9:1);
      for(let col=0;col<width;col++)data.set(source===table?[30,110,60,255]:source===actor?[200,150,120,255]:[90*k,60*k,40*k,255],4*(row*width+col));}
    return data;};
  const look=(scene,background)=>withGlCompositor(f=>{
    const reads=[];f.compositor.samplePixels=(source,width,height,rows=1,region=null)=>{reads.push([source.src,width,height,region?JSON.stringify(region):`rows ${rows}`]);return shade(source,width,height,region??{y:[0,rows]});};
    f.sample(pixels(480*270,[200,150,120]));
    f.calls.length=0;f.compositor.render(scene,actor,new Map([['background',background],['table',{el:table,width:800,height:400}]]),[],{});
    const draws=[];let current={};for(const call of f.calls){if(call[0]==='drawArrays'){draws.push(current);current={};}else current[call[0]]=call[1];}
    const body=draws.find(draw=>draw.keyOn===1&&draw.pass!==3);
    return {grade:[body.lift,body.gain],behind:body.behind,underRect:body.underRect,reads:reads.filter(([src])=>src!=='/table.png')};
  });
  const picture={el:room,width:1920,height:1440},without=look(plain,picture);
  const withBackdrop=look(deep,{el:copy,width:1920,height:1440,original:picture});
  assert.deepEqual(withBackdrop.grade,without.grade,'her black point, light and colour as without the backdrop');
  assert.deepEqual(withBackdrop.reads,without.reads,'read from the same picture, on the same part of it');
  assert.ok(withBackdrop.reads.every(([src])=>src==='/room.png'),'never from the darker copy');
  // Only the edge takes the colour behind it from the picture as it is drawn: the enlarged copy.
  const dims=stageGeometry(deep).dims;
  assert.deepEqual(withBackdrop.underRect,backgroundRect(deep,picture,dims),'the edge reads the enlarged copy where it is drawn');
  assert.notDeepEqual(withBackdrop.underRect,without.underRect);
  // Read from the copy (no original, as before the fix) she came out darker.
  // Her colour [200, 150, 120] as the grade gives it (the shader's lift + c × (gain − lift)).
  const graded=([lift,gain])=>[200,150,120].map((v,k)=>Math.round(255*(lift[k]+v/255*(gain[k]-lift[k]))));
  const darker=look(deep,{el:copy,width:1920,height:1440}),[before,after]=[graded(without.grade),graded(darker.grade)];
  assert.ok(after.every((v,k)=>v<before[k]),`read from the copy she came out darker: ${after} against ${before}`);
  assert.deepEqual(graded(withBackdrop.grade),before);
});

// Scenton (Jakob 7 Nov 2026): known pictures give known tones, and her gain never passes the ceiling.
const image=(width,height,paint)=>{const data=new Uint8ClampedArray(4*width*height);for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.set([...paint(x,y),255],4*(y*width+x));return {data,width,height};};
test('scenton: a picture\'s light, key and warmth; the scene\'s from the room it shows, the table for the colour behind her arms',()=>{
  const grey=toneOf(pixels(100,[128,128,128]),10,10);
  assert.ok(Math.abs(grey.light-128/255)<1e-9);assert.ok(Math.abs(grey.key-128/255)<1e-9,'one light: the key is that light');assert.equal(grey.warmth,0);
  const orange=toneOf(pixels(100,[200,100,0]),10,10);assert.ok(Math.abs(orange.warmth-2/3)<1e-9,'(R-B)/(R+G+B)');
  assert.equal(toneOf(pixels(63,[1,2,3]),63,1),null,'under 64 pixels nothing is read');
  assert.equal(toneOf([0,0,0,0,...pixels(99,[9,9,9])].slice(0,400).map((v,i)=>i%4===3?0:v),10,10),null,'transparent pixels are not the picture');
  // A dark hall with a few bright lamps (Kasinohallen): the mean is pulled up by the lamps, the key hardly.
  const hall=toneOf([...pixels(90,[40,32,24]),...pixels(10,[255,250,240])],10,10),dark=luma709([40,32,24]);
  assert.ok(hall.light>dark+.07,`the mean reads the lamps: ${hall.light}`);assert.ok(hall.key<dark+.04,`the key the hall: ${hall.key}`);
  // The scene is the room: its key and warmth; the table's far third gives only the colour behind her arms.
  const room=image(40,40,(x,y)=>y<4?[250,250,250]:[40,40,40]);
  const table=image(40,36,(x,y)=>y<12?[100,60,20]:[20,120,40]);
  const scene=sceneToneFromPixels(room,table);
  assert.ok(Math.abs(scene.light-toneOf(room.data,40,40).key)<1e-12,`the room's key: ${scene.light}`);const mixed=[0,1,2].map(k=>(WARMTH_PARTS*toneOf(room.data,40,40).colour[k]+[100,60,20][k]/255)/(WARMTH_PARTS+1));
  assert.ok(Math.abs(scene.warmth-(mixed[0]-mixed[2])/(mixed[0]+mixed[1]+mixed[2]))<1e-12,'warmth: the room\'s colour two parts, the far rail\'s one');assert.equal(WARMTH_PARTS,2);
  // With the whole picture the warmth is read in its middle, as on 7 Nov; the light stays the visible room's key.
  const whole=image(40,40,(x,y)=>x>=8&&x<32&&y>=6&&y<34?[200,100,40]:[40,60,200]),warm=sceneToneFromPixels(room,table,{whole});
  assert.equal(warm.light,scene.light);assert.ok(warm.warmth>scene.warmth+.2,`the warm middle: ${warm.warmth}`);
  assert.deepEqual(scene.table.map(v=>Math.round(v*255)),[100,60,20],'the far third only');assert.deepEqual(scene.background.map(v=>Math.round(v*255)),[61,61,61]);
  assert.ok(Math.abs(sceneToneFromPixels(null,table).light-toneOf(table.data,40,36,TABLE_REGION).key)<1e-12,'no room read: the table stands in');
  assert.equal(sceneToneFromPixels(null,null),null);assert.deepEqual(sceneToneFromPixels(room,null).table,null);
  // Her own tone leaves the screen and the black frame out.
  const dealer=dealerToneFromPixels(image(20,10,(x)=>x<3?[20,200,40]:x<4?[0,0,0]:[200,150,120]).data,20,10,{threshold:.23});
  assert.deepEqual(dealer.colour.map(v=>Math.round(v*255)),[200,150,120]);
});
test('scenton: her gain leans toward the scene and never passes light -25 % / +15 % or warmth ±10 %',()=>{
  const lum=g=>.2126*g[0]+.7152*g[1]+.0722*g[2],warmShift=g=>(g[0]-g[2])/(g[0]+g[2]);
  assert.deepEqual(toneGain(null,{light:.5,warmth:0}),[1,1,1]);assert.deepEqual(toneGain({light:.3,warmth:.2},null),[1,1,1]);
  // At NEUTRAL (her key 2.1 times the scene's) and the same warmth: no change.
  const neutral=toneGain({light:.25,warmth:.1},{light:.525,warmth:.1});neutral.forEach(v=>assert.ok(Math.abs(v-1)<1e-9));
  // Maud (.656, .12) on Kasinohallen's measured tone (.232, .212): a little darker and a little warmer, inside the ceiling.
  const kasino=toneGain({light:.232,warmth:.212},{light:.656,warmth:.12});
  assert.ok(lum(kasino)<.93&&lum(kasino)>.85,`darker: ${lum(kasino)}`);assert.ok(kasino[0]>kasino[2],'warmer');
  for(const [scene,dealer] of [[{light:.01,warmth:-1},{light:1,warmth:1}],[{light:1,warmth:1},{light:.01,warmth:-1}],[{light:.05,warmth:.6},{light:.9,warmth:0}]]){
    const gain=toneGain(scene,dealer);
    assert.ok(lum(gain)>=1-TONE_LIMITS.dark-1e-9&&lum(gain)<=1+TONE_LIMITS.light+1e-9,`light within -25 % / +15 %: ${lum(gain)}`);
    assert.ok(Math.abs(warmShift(gain))<=.1+1e-9,`warmth within ±10 %: ${warmShift(gain)}`);
  }
  assert.deepEqual(TONE_LIMITS,{light:.15,dark:.25,warmth:.1});
  assert.ok(Math.abs(lum(toneGain({light:.01,warmth:0},{light:1,warmth:0}))-.75)<1e-9,'a black room: darker by the floor, no more');
  assert.ok(Math.abs(lum(toneGain({light:1,warmth:0},{light:.1,warmth:0}))-1.15)<1e-9,'a white room: lighter by the ceiling, no more');
  // Maud (.67) on Kasinohallen as the phone shows it (key .185, 8 Nov 2026): clearly darker than the old reading (.226) made her.
  assert.ok(lum(toneGain({light:.185,warmth:.22},{light:.67,warmth:.125}))<lum(toneGain({light:.226,warmth:.22},{light:.67,warmth:.125}))-.05);
  // Her contrast comes down only in a dim room, by TONE.contrast at the floor, around her own light, in the grade's formula.
  assert.equal(dimContrast([1,1,1]),1);assert.equal(dimContrast([1.1,1.1,1.1]),1);
  assert.ok(Math.abs(dimContrast([.75,.75,.75])-(1-TONE.contrast))<1e-9);assert.ok(Math.abs(dimContrast([.875,.875,.875])-(1-TONE.contrast/2))<1e-9);
  const grade={lift:[.02,.02,.02],gain:[.8,.8,.8]},pivot=.5,soft=softenContrast(grade,pivot,.9),apply=(g,v)=>g.lift[0]+v*(g.gain[0]-g.lift[0]);
  for(const v of [0,.3,.7,1])assert.ok(Math.abs(apply(soft,v)-(pivot+(apply(grade,v)-pivot)*.9))<1e-12,`contrast .9 around the pivot at ${v}`);
  assert.deepEqual(softenContrast(grade,pivot,1),grade,'k 1: the grade as it was');
});
test('scenton: the room is read on the part of the picture the scene shows, her silhouette left out',()=>{
  // A 1080-wide phone scene on a 4:3 picture three times as wide (the phone's middle third), the picture's top cut off.
  const place={dims:[1080,1920],dealer:[0,0,1080,1920],background:[-1080,-400,3240,2430]};
  const view=toneView(place);
  assert.deepEqual(view.x.map(v=>+v.toFixed(4)),[1/3,2/3].map(v=>+v.toFixed(4)),'the phone\'s third');
  assert.deepEqual(view.y.map(v=>+v.toFixed(4)),[400/2430,2320/2430].map(v=>+v.toFixed(4)),'within the picture');
  assert.deepEqual(toneView({...place,background:[0,0,1080,1920]}),{x:[0,1],y:[0,1]},'a picture as large as the scene: all of it');
  assert.equal(toneView(null),null);assert.equal(toneView({...place,background:null}),null);assert.equal(toneView({...place,background:[2000,0,100,100]}),null,'nothing shows');
  // Her own silhouette (a light sweater in the middle of her quarter copy) is left out of the room.
  const full={dims:[1080,1920],dealer:[0,0,1080,1920],background:[0,0,1080,1920]},all={x:[0,1],y:[0,1]};
  const matte=image(20,40,(x,y)=>x>=7&&x<13&&y>=4?[220,200,170]:[20,200,40]);
  const skip=viewSkip(all,full,matte,{threshold:.23},64,48);
  const room=image(64,48,(x,y)=>x>=22&&x<42&&y>=8?[250,250,250]:[40,30,20]);
  const read=toneOf(room.data,64,48,{skip}),every=toneOf(room.data,64,48);
  assert.ok(read.light<every.light,'the light patch behind her is not read');assert.ok(Math.abs(read.light-luma709([40,30,20]))<.02,`only the room beside her: ${read.light}`);
  assert.equal(viewSkip(all,full,null),null,'no copy of her yet: nothing left out');
});
const luma709=([r,g,b])=>(.2126*r+.7152*g+.0722*b)/255;

// Jakob 8 Nov 2026 (Maud: "fingrarna ser inklistrade ut"): the edge takes the colour behind it from the very picture there,
// the room behind her body and the table behind her arms, and her hands cast their own shadow on the table.
test('the edge reads the room and the table behind it, and her hands cast a shadow on the table before the cards',()=>withGlCompositor(f=>{
  const room={src:'/room.png',naturalWidth:640,naturalHeight:360},actor={src:'/clip.png',naturalWidth:1920,naturalHeight:1080},table={src:'/table.png',naturalWidth:800,naturalHeight:400};
  f.sample(pixels(64*48,[180,120,80]));
  const scene=sceneForComposition(split(),'desktop',{background:true,table:true,cards:true},{enabled:true}),background={el:room,width:640,height:360},tableAsset={el:table,width:800,height:400};
  const assets=new Map([['background',background],['table',tableAsset]]);
  f.calls.length=0;f.compositor.render(scene,actor,assets,[],{});
  const draws=[];let current={};for(const call of f.calls){if(call[0]==='drawArrays'){draws.push(current);current={};}else current[call[0]]=call[1];}
  const keyed=draws.filter(draw=>draw.keyOn===1),g=stageGeometry(scene);
  assert.deepEqual(keyed.map(draw=>draw.pass),[1,3,2],'body, the hands\' shadow, hands');
  const [body,shade,hands]=keyed;
  assert.deepEqual([body.underOn,body.underRect],[1,backgroundRect(scene,background,g.dims)],'the room behind her body');
  assert.deepEqual([hands.underOn,hands.underRect],[1,tableRect(scene,tableAsset,g)],'the table behind her arms');
  assert.equal(hands.underFelt,0,'the felt as it is until a colour is chosen');
  assert.deepEqual([shade.shadow,shade.underOn],[[HAND_SHADOW.opacity,HAND_SHADOW.blur,HAND_SHADOW.drop],0]);
  assert.deepEqual([body.shadow,hands.shadow],[[0,0,0],[0,0,0]],'only pass 3 is a shadow');
  assert.deepEqual([draws.indexOf(shade)-draws.indexOf(body),draws.indexOf(hands)-draws.indexOf(shade)],[2,2],'the table between her body and the shadow, the cards between the shadow and her hands');
  // Without colour matching the edge keeps its own colour and reads no picture; the shadow stays.
  f.calls.length=0;f.compositor.render({...scene,roomMatch:false},actor,assets,[],{});
  const plain=[];current={};for(const call of f.calls){if(call[0]==='drawArrays'){plain.push(current);current={};}else current[call[0]]=call[1];}
  assert.ok(plain.filter(draw=>draw.keyOn===1).every(draw=>draw.underOn===0));assert.ok(plain.some(draw=>draw.pass===3));
}));
test('Canvas2D: the colour behind from the pictures, and the hands\' shadow below the rail',()=>withCpuCompositor(f=>{
  // A picture behind her drawn into her 360 x 640 copy where it stands on her plane.
  const drawn=[];
  const cpu=f.compositor.cpu;cpu.underBody={width:0,height:0,getContext:()=>({clearRect(){},drawImage:(...args)=>drawn.push(args.slice(1)),getImageData:()=>({data:'room'})})};
  assert.equal(cpu.underCopy({el:{src:'room'},rect:[100,0,200,400]},[0,0,100,200],'underBody'),'room');
  assert.deepEqual(drawn[0],[360,0,720,1280]);
  assert.equal(cpu.underCopy(null,[0,0,100,200],'underBody'),null);assert.equal(cpu.underCopy({el:{},rect:[0,0,1,1]},null,'underBody'),null);
  // The shadow: on its own canvas, the hands canvas drawn wholly left of it and its canvas shadow moved back onto her hands,
  // lower and blurred; that canvas is drawn here under a clip below the rail, after her body and before her hands.
  const id=asset('table',2).id,scene=sceneForComposition(split(.3925,s=>{s.blackjackTables=[{...defaultBlackjackTableGeometry(id),contour:[[0,.2],[1,.2]]}];}),'desktop',{background:false},{enabled:true},{tableId:id});
  const layerCalls=[],layer={width:0,height:0,getContext:()=>layerContext},layerContext={setTransform(){},clearRect(){},drawImage(source,...rect){layerCalls.push({source,rect,shadowBlur:this.shadowBlur,shadowOffsetX:this.shadowOffsetX,shadowOffsetY:this.shadowOffsetY,shadowColor:this.shadowColor});}};
  cpu.shadowLayer=layer;const seen=[],context=cpu.ctx;let clipped=false;
  Object.assign(context,{save(){clipped=false;},clip(){clipped=true;},drawImage(source,...rect){seen.push({source,rect,clip:clipped});},restore(){clipped=false;}});
  Object.assign(f.scene,scene);delete f.scene.handmatte;f.scene.table='table';f.assets.set('table',{el:{width:2048,height:928},width:2048,height:928});
  f.render();
  const shade=layerCalls.find(call=>call.source===cpu.hands),{dims,s,x}=stageGeometry(scene),k=s/3;
  assert.ok(shade.rect[0]+shade.rect[2]<=-HAND_SHADOW.blur*k,'wholly left of the canvas: nothing of her own lands on it');
  assert.ok(Math.abs(shade.rect[0]+shade.shadowOffsetX-x/3)<1e-9,'its shadow back onto her hands');
  assert.ok(Math.abs(shade.shadowOffsetY-HAND_SHADOW.drop*k)<1e-9&&Math.abs(shade.shadowBlur-HAND_SHADOW.blur*k)<1e-9);assert.equal(shade.shadowColor,`rgba(8,6,4,${HAND_SHADOW.opacity})`);
  const painted=seen.find(call=>call.source===layer);assert.ok(painted.clip,'below the rail');assert.deepEqual(painted.rect,[0,0,dims[0],dims[1]]);
  const order=seen.map(call=>call.source===layer?'shadow':call.source===cpu.hands?'hands':call.source===cpu.body?'body':'other');
  assert.ok(order.indexOf('body')<order.indexOf('shadow')&&order.indexOf('shadow')<order.indexOf('hands'),`${order}`);
}));
// Djupskärpa och filmkorn (Jakob 8 Nov 2026): the background alone is softened by how sharp it is; one weak grain lies over
// the whole frame, her hands on the front frame included.
test('djupskärpa: a sharp background is softened, one already soft is left, and nothing else is',()=>{
  const sharp=image(64,48,(x,y)=>(x+y)%2?[230,230,230]:[20,20,20]),flat=image(64,48,()=>[120,110,100]);
  assert.ok(laplaceVariance(sharp.data,64,48)>1,'a checkerboard is all fine detail');assert.equal(laplaceVariance(flat.data,64,48),0);
  assert.equal(laplaceVariance(flat.data,2,2),null,'too small');
  // The ratio of fine to coarse detail: a soft picture loses its fine detail, a sharp one keeps it.
  const ramp=(w,h,k)=>image(w,h,(x)=>{const v=Math.round(127+100*Math.sin(x*k));return [v,v,v];});
  assert.ok(backgroundSharpness(ramp(128,32,.2),ramp(32,8,.8))<backgroundSharpness(ramp(128,32,.8),ramp(32,8,.8)),'the finer the detail at 512, the sharper');
  assert.equal(backgroundSharpness(null,flat),null);assert.equal(backgroundSharpness(flat,flat),null,'no detail at all: nothing to read');
  // Kasinohallen (.11 in the game) is left as it is; Takvåningen (.69) and Skogen (.86) get the whole radius; in between, linearly.
  assert.equal(depthStrength(.11),0);assert.equal(depthStrength(.69),1);assert.equal(depthStrength(.86),1);
  assert.ok(Math.abs(depthStrength(.45)-.5)<1e-9);assert.equal(depthStrength(null),0);assert.equal(depthStrength(NaN),0);
  // The radius is a share of the scene's short side, the same on a computer and a phone, whatever the picture's own size.
  assert.ok(Math.abs(depthRadius(1,[1920,1080])-SCENE_DEPTH.radius*1080)<1e-9);assert.equal(depthRadius(1,[1080,1920]),depthRadius(1,[1920,1080]));
  assert.equal(depthRadius(.5,[1920,1080]),depthRadius(1,[1920,1080])/2);assert.equal(depthRadius(NaN,[1920,1080]),0);
  // Her silhouette's signature moves only when her outline does.
  const her=image(20,40,(x,y)=>x>=7&&x<13&&y>=4?[220,200,170]:[20,200,40]),moved=image(20,40,(x,y)=>x>=9&&x<15&&y>=4?[220,200,170]:[20,200,40]);
  assert.equal(silhouetteSignature(her.data,20,40,{threshold:.23}),silhouetteSignature(Uint8ClampedArray.from(her.data),20,40,{threshold:.23}));
  assert.notEqual(silhouetteSignature(her.data,20,40,{threshold:.23}),silhouetteSignature(moved.data,20,40,{threshold:.23}));
  assert.equal(silhouetteSignature(image(4,4,()=>[20,200,40]).data,4,4),'');
  // The grain's place in its tile moves 24 times a second and stays inside it.
  const [a,b]=[grainOffset(1000),grainOffset(1000+1000/FILM_GRAIN.fps)];assert.notDeepEqual(a,b);assert.deepEqual(grainOffset(1001),a);
  for(const v of [...a,...b])assert.ok(v>=0&&v<1);
});
test('djupskärpa and filmkorn in the shader: the background\'s draw alone is soft, and the grain is the frame\'s last draw',()=>withGlCompositor(f=>{
  const fragment=f.shaders.find(([type])=>type==='fragment')[1];
  for(const expected of ['vec4 c=soften.x>0.?softAt(image,uv,soften):texture2D(image,uv);','vec4 b=underSoften.x>0.?softAt(under,t,underSoften):texture2D(under,t);','if(pass>3.5){vec4 q=texture2D(noise,gl_FragCoord.xy/128.+grain.yz);'])
    assert.ok(fragment.includes(expected),`fragment shader has ${expected}`);
  const room={src:'/room.png',naturalWidth:640,naturalHeight:360},actor={src:'/clip.png',naturalWidth:1920,naturalHeight:1080},table={src:'/table.png',naturalWidth:800,naturalHeight:400};
  f.sample(pixels(512*512,[180,120,80]));
  const scene=sceneForComposition(split(),'desktop',{background:true,table:true,cards:true},{enabled:true});
  const assets=new Map([['background',{el:room,width:640,height:360}],['table',{el:table,width:800,height:400}]]);
  f.compositor.depth=new Map([['/room.png',{strength:1,at:Date.now()}]]);
  f.calls.length=0;f.compositor.render(scene,actor,assets,[],{});
  const draws=[];let current={};for(const call of f.calls){if(call[0]==='drawArrays'){draws.push(current);current={};}else current[call[0]]=call[1];}
  // Without the canvas filter (this fixture) the picture is softened as it is drawn: the radius of the scene in its own px.
  const g=stageGeometry(scene),bgRect=backgroundRect(scene,{el:room,width:640,height:360},g.dims),r=depthRadius(1,g.dims)*640/bgRect[2];
  assert.ok(Math.abs(draws[0].soften[0]-r/640)<1e-12&&Math.abs(draws[0].soften[1]-r/360)<1e-12,'the background, by the scene\'s radius in its own pixels');
  const body=draws.find(draw=>draw.keyOn===1&&draw.pass===1);assert.ok(Math.abs(body.underSoften[0]-r/640)<1e-12,'and the colour behind her body is read as softly');
  assert.ok(draws.slice(1,-1).every(draw=>!draw.soften||draw.soften.every(v=>v===0)),'nothing else');
  assert.equal(draws.at(-1).pass,4,'the grain last');assert.equal(draws.at(-1).grain[0],FILM_GRAIN.amount);
  f.calls.length=0;f.compositor.render({...scene,depth:false,grain:false},actor,assets,[],{});
  const off=f.calls.filter(call=>call[0]==='soften').every(call=>call[1].every(v=>v===0))&&!f.calls.some(call=>call[0]==='pass'&&call[1]===4);
  assert.ok(off,'scene.depth and scene.grain false: neither');
}));
test('djupskärpa: a still picture is softened once on a canvas, an unread one is tried once a second, and the tone survives a failed read',()=>withGlCompositor(f=>{
  // A canvas with the filter: the picture drawn whole, then blurred over it, once per picture and radius.
  const drawn=[],context={filter:'none',clearRect(){},drawImage(...args){drawn.push(this.filter);}},soft={getContext:()=>context};
  const picture={src:'/still.png',naturalWidth:1920,naturalHeight:1440};f.compositor.soft={key:'',canvas:soft};
  assert.equal(f.compositor.softPicture(picture,4),soft);assert.deepEqual(drawn,['none','blur(2.00px)']);assert.equal(context.filter,'none');
  assert.equal(f.compositor.softPicture(picture,4),soft);assert.equal(drawn.length,2,'kept');
  assert.equal(f.compositor.softPicture(picture,0),null);assert.equal(f.compositor.softPicture(Object.assign(new globalThis.HTMLVideoElement(),{src:'film'}),4),null,'a film: in the shader');
  // A picture that cannot be read is not read again within a second.
  const closed={src:'/cors.png',naturalWidth:640,naturalHeight:360};f.compositor.samplePixels=()=>null;
  assert.equal(f.compositor.depthOf(closed),0);const at=f.compositor.depth.get('/cors.png').at;assert.equal(f.compositor.depthOf(closed),0);
  assert.equal(f.compositor.depth.get('/cors.png').at,at,'no new reading');
  // The scene's tone keeps its last good value when a reading fails, also under a new key.
  f.compositor.tone={key:'old',at:0,value:{light:.3}};
  assert.deepEqual(f.compositor.sceneTone({src:'/new.png',naturalWidth:640,naturalHeight:360},null,{x:[0,1],y:[0,1]},null),{light:.3});
  // dispose takes the grain's tile and the white texture with it.
  const deleted=[];f.compositor.gl.deleteTexture=tex=>deleted.push(tex);const {noise,white}=f.compositor;f.compositor.dispose();
  assert.ok(deleted.includes(noise)&&deleted.includes(white));
}));
test('scenton: her own tone holds from the first reading and moves a tenth of the way per reading after it',()=>withGlCompositor(f=>{
  const actor={src:'frame-1',width:1920,height:1080},key={enabled:true,threshold:.23,softness:.15,despill:0};
  f.sample(pixels(480*270,[200,150,120]));f.compositor.draw(actor,[0,0,1,1],{key});
  const first=f.compositor.dealerTone;assert.ok(Math.abs(first.light-(.2126*200+.7152*150+.0722*120)/255)<1e-9,'the first reading at once');
  f.sample(pixels(480*270,[100,75,60]));f.compositor.skinAt=-Infinity;f.compositor.draw(actor,[0,0,1,1],{key});
  assert.ok(Math.abs(f.compositor.dealerTone.light-(first.light+(first.light/2-first.light)*DEALER_TONE_STEP))<1e-9,'then a tenth of the way');
  f.sample(pixels(480*270,[20,200,40]));f.compositor.skinAt=-Infinity;const held=f.compositor.dealerTone;f.compositor.draw(actor,[0,0,1,1],{key});
  assert.equal(f.compositor.dealerTone,held,'a frame of only screen reads nothing and keeps her tone');
  // Her silhouette goes with such a frame (another dealer, or none), and the scene's tone is read again for every new one.
  assert.equal(f.compositor.dealerMatte,null,'no silhouette left behind');
  f.sample(pixels(480*270,[200,150,120]));f.compositor.skinAt=-Infinity;f.compositor.draw(actor,[0,0,1,1],{key});
  assert.ok(f.compositor.dealerMatte?.data,'a frame with her: her silhouette');assert.ok(f.compositor.dealerTone.key>0,'and her key');
  const room={src:'/room.png',naturalWidth:640,naturalHeight:360},view={x:[0,1],y:[0,1]},skip=()=>false;
  f.sample(pixels(64*48,[90,80,70]));const before=f.samples;
  f.compositor.sceneTone(room,null,view,skip);f.compositor.sceneTone(room,null,view,skip);const once=f.samples;assert.ok(once>before,'read');
  f.compositor.sceneTone(room,null,view,skip);assert.equal(f.samples,once,'held for the same silhouette');
  f.compositor.setDealerMatte({data:[],width:1,height:1},'moved');f.compositor.sceneTone(room,null,view,skip);assert.ok(f.samples>once,'read again for a new one');
  const again=f.samples;f.compositor.setDealerMatte({data:[],width:1,height:1},'moved');f.compositor.sceneTone(room,null,view,skip);assert.equal(f.samples,again,'the same outline: held');
  // Her key is her light in the gain, as the scene's light is its key.
  toneGain({light:.25,warmth:0},{light:.9,key:.525,warmth:0}).forEach(v=>assert.ok(Math.abs(v-1)<1e-9));
}));
// Kantbehandling (Jakob 7 Nov 2026): the edge's alpha comes down, inner pixels stay as they are.
test('kantbehandling: erosion and a soft edge at the matte\'s border, the inside untouched, settings per dealer',()=>{
  assert.deepEqual(edgeSettings({}),{...EDGE});assert.deepEqual(edgeSettings(null),{...EDGE});
  assert.deepEqual(edgeSettings({edge:{erode:.5,soft:2,spill:0}}),{erode:.5,soft:2,spill:0},'a dealer\'s own values');
  assert.deepEqual(edgeSettings({edge:{erode:9,soft:'2',spill:-1}}),{...EDGE},'out of bounds or not numbers: the defaults');
  assert.ok(Math.abs(EDGE_TAPS.reduce((t,[,,w])=>t+w,0)-1)<1e-12,'the taps sum to one');
  assert.equal(edgeAlpha(1),1,'inside her the matte stays whole');assert.equal(edgeAlpha(0),0);
  assert.ok(edgeAlpha(.5)<.5&&edgeAlpha(.5)>0,'the border pixel comes down');assert.equal(edgeAlpha(.2),0,'the outermost goes');
  assert.equal(edgeAlpha(.5,{erode:0,soft:2}),.5,'no erosion: the blur alone');
  // A hard vertical edge, green left of column 10, beige right of it, in the CPU copy (one source px per pixel).
  const key={threshold:.23,softness:.15},beige=[200,180,150],green=[30,190,60];
  const frame=image(20,5,x=>x<10?green:beige),{alpha,near}=edgeMatte(frame.data,20,key,EDGE,1,1);
  const row=[...alpha.slice(40,60)];
  assert.ok(row.slice(0,8).every(v=>v===0),'the screen stays out');assert.ok(row.slice(13).every(v=>v===1),'inner pixels whole');
  assert.ok(row[10]<1&&row[10]>0,'the first pixel of her is soft');assert.ok(row[9]<.25,`the pixel beside her is mostly eroded away: ${row[9]}`);assert.ok(row[8]===0,'two pixels out: gone');
  for(let x=1;x<20;x++)assert.ok(row[x]>=row[x-1],'one ramp, no ring');
  assert.equal(near[40+19],0,'far from the screen: not near');assert.equal(near[40+10],1,'beside the screen: near');
  // The despill: an edge pixel with green leans toward the colour behind; an inner pixel or one without green keeps its colour.
  const behind=[.3,.3,.2],spilt=[.6,.7,.5];
  assert.deepEqual(edgeSpill(spilt,spilt,1,behind),spilt,'alpha 1 and away from the screen: untouched');
  assert.deepEqual(edgeSpill([.8,.7,.6],[.8,.7,.6],.5,behind),[.8,.7,.6],'no green in the film: untouched');
  const leaned=edgeSpill(spilt,spilt,.5,behind);assert.ok(Math.abs(leaned[1]-(.7+(.3-.7)*EDGE.spill))<1e-9,'a see-through green edge goes spill of the way');
  assert.ok(edgeSpill(spilt,spilt,1,behind,EDGE.spill,1)[1]<.7,'an opaque pixel beside the screen leans too');
  assert.deepEqual(edgeSpill(spilt,spilt,.5,null),spilt,'without a colour behind nothing changes');
  // The film's own blend at her edge (edgeUnmix): a pixel half her, half screen is half see-through, wherever the key put it.
  assert.equal(edgeUnmix(-.3,.55,-.3,1),1,'her own colour: whole');assert.equal(edgeUnmix(.55,.55,-.3,1),0,'the screen: gone');
  assert.ok(Math.abs(edgeUnmix(.125,.55,-.3,1)-.5)<1e-9,'half and half');assert.ok(Math.abs(edgeUnmix(.125,.55,-.3,.5)-.75)<1e-9,'weighed by near');
  assert.equal(edgeUnmix(.2,.55,.5,1),1,'the inner pixel is green, not her: nothing to read');assert.equal(edgeUnmix(.1,.15,.1,1),1,'no screen beside it');
  // In the CPU copy: a column mixed of screen and beige (the film's antialiasing, 70 % her) is whole to the key, and as
  // see-through as its own colour says at most.
  const mixed=[149,183,123],blend=image(20,5,x=>x<10?green:x===10?mixed:beige),soft=edgeMatte(blend.data,20,key,EDGE,1,1).alpha[40+10];
  const cap=edgeUnmix((183-149)/255,(190-60)/255,(180-200)/255,1);
  assert.equal(solidMatte(...mixed.map(v=>v/255),key),1,'the key alone keeps the mixed pixel whole');
  assert.ok(cap>.6&&cap<.7,`its colour says 70 % her: ${cap}`);assert.ok(soft<=cap+1e-9,`and the matte keeps to it: ${soft}`);
  assert.ok(solidMatte(30/255,190/255,60/255,key)===0&&solidMatte(200/255,180/255,150/255,key)===1);
});
test('Canvas2D: the kantbehandling and the grade as in the shader',()=>withCpuCompositor(f=>{
  // A keyed opaque beige pixel well inside her keeps alpha 1; with a grade the colour follows lift + c·(gain - lift).
  f.scene.key={...f.scene.key,enabled:true};f.actor.pixels=[200,180,150,255];
  f.compositor.cpu.render(f.scene,f.actor,f.assets,{},{grade:{lift:[0,0,0],gain:[.9,.9,.9]},behind:{body:[0,0,0],hands:[0,0,0]},edge:EDGE});
  const {cpu}=f.compositor;
  assert.equal(cpu.full.context.output[3],255,'inside: whole');
  assert.equal(cpu.full.context.output[0],Math.round(200*.9),'the grade, as in the shader');
  // A green pixel goes.
  f.actor.pixels=[30,190,60,255];f.actor.src='actor-2';f.compositor.cpu.render(f.scene,f.actor,f.assets,{},{grade:null,behind:null,edge:EDGE});
  assert.equal(cpu.full.context.output[3],0);
}));

test('the felt takes the chosen colour near its own hue only, keeping light and grain',()=>{
  // A 10x10 table image: a green felt in the middle, a brown rail band at the top.
  const width=10,height=10,data=[];
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.push(...(y<3?[110,70,40,255]:[20+x,110+y,60,255]));
  const [hue,saturation]=feltReference(data,width,height);
  assert.ok(hue>.35&&hue<.45,'green felt'); assert.ok(saturation>.4);
  assert.equal(feltReference(pixels(100,[128,128,128]),10,10),null,'a grey table has no felt to tone');
  // A red felt across the hue circle's 0/1 is read as one hue.
  const red=[];for(let i=0;i<100;i++)red.push(...(i%2?[200,20,30,255]:[200,30,20,255]));
  const [redHue]=feltReference(red,10,10);assert.ok(redHue<.02||redHue>.98);
  assert.deepEqual(toneColour('#ff8000'),[1,128/255,0]);assert.equal(toneColour('blue'),null);
});

test('a scene may turn the dealer\'s room grade off with colourMatch; any other value is refused',()=>{
  const {descriptor}=fixture('nora','Nora',defaultCompositionSettings());
  assert.equal(validateComposition({...descriptor,colourMatch:false}).colourMatch,false);
  assert.equal(validateComposition(descriptor).colourMatch,undefined,'absent: the grade is on');
  assert.throws(()=>validateComposition({...descriptor,colourMatch:'off'}));
});

// Helfigur (Jakob 2026-11-07): Dealer kommer in / går ut is a 16:9 clip whose sides show her whole figure. Only her hands in
// her own 9:16 plane pass in front of the table; outside it the split row lies below the frame, so her legs stay behind
// the table and show only where no table stands.
test('the hands pass stays inside the dealer plane, so a whole figure beside the plane stays behind the table', () => {
  const [u0,u1]=dealerPlaneSpan();
  assert.ok(Math.abs(u0*1920-656.25)<1e-6&&Math.abs(u1*1920-1263.75)<1e-6,'the plane is the middle 608 columns of the 16:9 clip');
  const [v0,v1]=dealerPlaneSpan(1920,1080,{scale:1.1,x:.05,y:0});
  assert.ok(Math.abs((v0+v1)/2-(960+.05*1080)/1920)<1e-9&&Math.abs((v1-v0)*1920-607.5*1.1)<1e-6,'framing moves and scales the plane');
  const rail=[[0,.3],[.2,.38],[.45,.4],[.55,.4],[.8,.38],[1,.3]],line=contourInSpan(rail,[u0,u1]);
  assert.ok(line.length<=MAX_CONTOUR_POINTS);
  for(const u of [.05,.2,u0-.01,u1+.01,.9])assert.equal(contourRow(line,u),2,`no hands pass at u ${u}`);
  for(const u of [.4,.5,.6])assert.ok(Math.abs(contourRow(line,u)-contourRow(rail,u))<1e-9,`the rail holds inside the plane at u ${u}`);
  // Without a table contour the straight contact row holds inside the plane.
  const straight=contourInSpan(null,[u0,u1],.3925);
  assert.equal(contourRow(straight,.5),.3925);assert.equal(contourRow(straight,.1),2);
  // A scene without handsSpan (Admin's previews) keeps the table's own contour.
  const tableAt=[0,0,1920,1080],dealerRect=[0,0,1920,1080];
  assert.deepEqual(handsContour({tableContour:rail,splitY:.4},tableAt,dealerRect),contourOnDealer(rail,tableAt,dealerRect));
  assert.equal(contourRow(handsContour({tableContour:rail,splitY:.4,handsSpan:[u0,u1]},tableAt,dealerRect),.1),2);
  // A long contour is thinned to the shader's sixteen points.
  const long=Array.from({length:40},(_,i)=>[i/39,.4]);
  assert.ok(contourInSpan(long,[.1,.9]).length<=MAX_CONTOUR_POINTS);
});

// Production 8 Nov 2026: a table chosen in Utseende drew as a black rectangle. Its <img> had its size before all its bytes
// had arrived; texImage2D failed on it ("bad image data") and the texture was marked current, so it was never uploaded
// again and sampled as opaque black. A picture is uploaded once it is whole, and a layer without one is left out.
test('a picture still loading is left out and uploaded once whole, never drawn as an empty black texture',()=>withGlCompositor(({compositor,calls})=>{
  const uploads=[],draws=()=>calls.filter(call=>call[0]==='drawArrays').length;compositor.gl.texImage2D=(...args)=>uploads.push(args.at(-1));
  const table={src:'/table.png',complete:false,naturalWidth:2048,naturalHeight:928};
  calls.length=0;compositor.draw(table,[0,0,10,10]);
  assert.deepEqual(uploads,[],'no upload of a partial picture');assert.equal(draws(),0,'and no draw');
  table.complete=true;compositor.draw(table,[0,0,10,10]);
  assert.deepEqual(uploads,[table],'uploaded once it is whole');assert.equal(draws(),1);
  compositor.draw(table,[0,0,10,10]);assert.equal(uploads.length,1,'and not again while it is unchanged');
}));

// Review of #1208 (2): a matte still loading is not "no matte". Drawn without it, the dealer film's own background shows
// opaque over the scene, the same rectangle; the dealer waits for her matte instead.
test('a dealer whose matte is still loading is not drawn until the matte is whole',()=>withGlCompositor(({compositor,calls,uniforms})=>{
  const draws=()=>calls.filter(call=>call[0]==='drawArrays').length,dealer={src:'/dealer.png',complete:true,naturalWidth:4};
  const mask={src:'/mask.png',complete:false,naturalWidth:4},hand={src:'/hand.png',complete:false,naturalWidth:4};
  calls.length=0;compositor.draw(dealer,[0,0,10,10],{mask,hand});assert.equal(draws(),0,'no dealer without her matte');
  mask.complete=true;compositor.draw(dealer,[0,0,10,10],{mask,hand});assert.equal(draws(),0,'nor without her hands matte');
  hand.complete=true;calls.length=0;compositor.draw(dealer,[0,0,10,10],{mask,hand});
  assert.equal(draws(),1);assert.equal(uniforms().hasMask,1);assert.equal(uniforms().hasHand,1);
}));

// Review of #1208 (7): a picture that cannot be read (cross-origin without CORS) is left out instead of failing the whole
// frame, and is not tried again every frame.
test('an unreadable picture is left out and not uploaded again for the same address',()=>withGlCompositor(({compositor,calls})=>{
  let tries=0;compositor.gl.texImage2D=()=>{tries++;throw new Error('SecurityError');};
  const foreign={src:'https://elsewhere.example/table.png',complete:true,naturalWidth:2048};calls.length=0;
  assert.doesNotThrow(()=>{compositor.draw(foreign,[0,0,10,10]);compositor.draw(foreign,[0,0,10,10]);});
  assert.equal(calls.filter(call=>call[0]==='drawArrays').length,0);assert.equal(tries,1,'one try per address');
}));

// Review of #1208 (3): the scene's tone and the felt reference are read from a whole picture only; a half-loaded table
// read once would be held for the session.
test('pixel sampling waits for a whole picture',()=>withGlCompositor(probe=>{
  const table={src:'/table.png',complete:false,naturalWidth:2048,naturalHeight:928};
  assert.equal(probe.compositor.samplePixels(table,8,8),null);assert.equal(probe.samples,0);
  table.complete=true;probe.sample(new Array(8*8*4).fill(1));assert.ok(probe.compositor.samplePixels(table,8,8));assert.equal(probe.samples,1);
}));

// Review of #1208 (4, 8): the CPU fallback shares the readiness check: a matte still loading holds the dealer back.
test('the CPU fallback waits for a matte that is still loading',()=>{
  const names=['document','HTMLVideoElement'],previous=names.map(name=>Object.getOwnPropertyDescriptor(globalThis,name));
  class Canvas{width=0;height=0;addEventListener(){}getContext(kind){return kind==='webgl'?null:{clearRect(){},drawImage(){},putImageData(){},getImageData:(x,y,w,h)=>({data:new Uint8ClampedArray(w*h*4)})};}}
  try{
    globalThis.document={createElement:()=>new Canvas()};globalThis.HTMLVideoElement=class {};
    const compositor=new Compositor(new Canvas(),()=>{});assert.ok(compositor.cpu);
    const scene={matte:'matte',handmatte:'handmatte',key:{enabled:false,threshold:.23,softness:.15,despill:0},splitY:.4,layerMode:'split'};
    const assets=new Map([['matte',{el:{src:'/mask.png',complete:false,naturalWidth:4}}]]);
    assert.equal(compositor.cpu.prepare(new Canvas(),scene,assets),false);
  }finally{names.forEach((name,index)=>{if(previous[index])Object.defineProperty(globalThis,name,previous[index]);else delete globalThis[name];});}
});
