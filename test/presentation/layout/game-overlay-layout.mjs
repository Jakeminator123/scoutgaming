import test from 'node:test';
import assert from 'node:assert/strict';
import {createGameInterface} from '../../../services/game/public/game-interface.mjs';
import {projectGamePlane,projectTableGamePlane,layoutGameOverlay,tableCardView,BLACKJACK_COMPACT_QUERY,BLACKJACK_COMPACT_MAX_WIDTH,isStandingPhone,isLyingPhone,MIN_TOUCH_PX,TOUCH_ROW_PITCH_PX} from '../../../packages/presentation/runtime/game-overlay-layout.mjs';
const ALL=[0,1,2,3,4,5,6];
import {stageGeometry,tableRect} from '../../../packages/presentation/compositor/geometry.js';
import {sceneForComposition,defaultCompositionSettings,defaultBlackjackTableGeometry,defaultBlackjackAutoScale} from '../../../packages/presentation/contracts/composition-settings.mjs';
import {calibration} from '../../../packages/presentation/contracts/calibration.mjs';
import {DRAGAN_KEVIN_PROFILE} from '../../../packages/presentation/contracts/filmed-profiles/kevin-dragan-f15b2af1.mjs';
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
const settings=defaultCompositionSettings();
for(const [width,height]of [[390,844],[493,1438],[844,390],[1920,1080],[3440,1440]]){
  test(`overlay and dealer share contain coordinates at ${width}x${height}`,()=>{
    const scene=sceneForComposition(settings,width<height?'mobile':'desktop'),g=stageGeometry(scene);
    const p=projectGamePlane(g,{width,height});
    close(p.x+540*p.scale,width/2);close(p.y+960*p.scale,height/2);
    close(p.scale,Math.min(width/g.dims[0],height/g.dims[1])*g.s);
    const shifted=structuredClone(settings);shifted[scene.layout].dealer={scale:1.6,x:.1,y:-.1};
    const q=projectGamePlane(stageGeometry(sceneForComposition(shifted,scene.layout)),{width,height});
    close(q.scale,p.scale*1.6);
    const fit=Math.min(width/g.dims[0],height/g.dims[1]);
    close(q.x+540*q.scale,width/2+.1*g.dims[0]*fit);
    close(q.y+960*q.scale,height/2-.1*g.dims[1]*fit);
  });
}
test('source framing uses height-based offsets before stage and contain',()=>{
  const g=stageGeometry(sceneForComposition(settings,'desktop'));
  const p=projectGamePlane(g,{width:1920,height:1080},{scale:.75,x:.1,y:-.2});
  close(p.scale,.5625*.75);close(p.x+540*p.scale,960+108);close(p.y+960*p.scale,540-216);
});
test('PAOW desktop crop retains all seven controls above the HUD and never claims contact',()=>{
  const s=structuredClone(settings);s.desktop.dealer={scale:2,x:0,y:.4};
  const plane=projectGamePlane(stageGeometry(sceneForComposition(s,'desktop')),{width:1920,height:1080});
  const layout=layoutGameOverlay(plane,[0,1,2,3,4,5,6],{left:12,right:1908,top:80,bottom:960});
  assert.equal(layout.adjusted,true);assert.ok(layout.scale>1);
  for(const seat of layout.seats){assert.ok(seat.y<960);assert.ok(seat.x>12&&seat.x<1908);}
  assert.ok(layout.seats[6].x-layout.seats[0].x>900,'widescreen seats no longer trapped in a 450px portrait strip');
});
// Bordsstandarden: a phone shows all seven boxes, each with at least a 44 px touch target.
test('phone keeps cards, bets and server box ids together for all seven boxes',()=>{
  const plane=projectGamePlane(stageGeometry(sceneForComposition(settings,'mobile')),{width:390,height:844});
  const result=layoutGameOverlay(plane,ALL,{left:12,right:378,top:80,bottom:650},{compact:true});
  assert.deepEqual(result.seats.map(s=>s.box),ALL);assert.equal(result.controlScale,1);
  assert.equal(result.adjusted,true);
  // The cards keep the film's row; only the touch targets spread, evenly round the middle box.
  result.seats.forEach((seat,i)=>{
    const anchor=calibration.positions[String(seat.box+1)];
    assert.ok(Math.abs(result.offsets[String(seat.box+1)])<1e-9);
    close(result.y+anchor.cy*result.scale+108*result.scale,seat.y);
    assert.ok(seat.x-MIN_TOUCH_PX/2>=12-1e-6&&seat.x+MIN_TOUCH_PX/2<=378+1e-6);
    if(i)assert.ok(seat.x-result.seats[i-1].x>=MIN_TOUCH_PX-1e-6);
  });
  assert.ok(result.dealer.x>=12&&result.dealer.x<=378);
});
test('different source crop disables contact even if the plane fits',()=>{
  const p={x:420,y:0,scale:.5625,sourceAligned:false};
  assert.equal(layoutGameOverlay(p,[0,1,2,3,4,5,6],{left:0,right:1920,top:0,bottom:1080}).adjusted,true);
});
test('compact reflow reserves split-hand space and nonoverlapping touch targets at small and large phone sizes',()=>{
  for(const width of [360,390,768])for(const factor of [.5,1,1.4,3]){
    const p={x:-width/2,y:-100,scale:width/1080*factor};
    const r=layoutGameOverlay(p,ALL,{left:12,right:width-12,top:80,bottom:800},{compact:true});
    for(const box of ALL){const x=r.x+(calibration.positions[String(box+1)].cx+r.offsets[String(box+1)])*r.scale;
      assert.ok(x-144*r.scale>=12-.001);assert.ok(x+90*r.scale<=width-12+.001);}
    for(const seat of r.seats){assert.ok(seat.x-MIN_TOUCH_PX/2>=12-.001);assert.ok(seat.x+MIN_TOUCH_PX/2<=width-12+.001);}
    for(let i=1;i<r.seats.length;i++)assert.ok(r.seats[i].x-r.seats[i-1].x>=MIN_TOUCH_PX-.001);
  }
  // Three boxes (a caller that shows a few) keep the full 98 px targets.
  const three=layoutGameOverlay({x:-195,y:-100,scale:390/1080},[0,1,2],{left:12,right:378,top:80,bottom:800},{compact:true});
  assert.ok(three.seats[1].x-three.seats[0].x>=98-.001);
});
test('isStandingPhone is portrait and phone-width, never a landscape iPhone',()=>{
  assert.equal(BLACKJACK_COMPACT_QUERY,`(max-width: ${BLACKJACK_COMPACT_MAX_WIDTH}px)`);
  assert.equal(isStandingPhone(390,844),true);
  assert.equal(isStandingPhone(375,667),true);
  assert.equal(isStandingPhone(430,932),true);
  assert.equal(isStandingPhone(844,390),false);
  assert.equal(isStandingPhone(812,375),false);
  assert.equal(isStandingPhone(667,375),false);
  assert.equal(isStandingPhone(900,1200),false);
  assert.equal(isStandingPhone(1920,1080),false);
});
test('isLyingPhone is landscape and phone-width: a landscape iPhone, never a standing one or a computer',()=>{
  assert.equal(TOUCH_ROW_PITCH_PX,MIN_TOUCH_PX+6);
  for(const [w,h] of [[667,375],[812,375],[844,390],[852,393],[860,400]])assert.equal(isLyingPhone(w,h),true,`${w}x${h}`);
  for(const [w,h] of [[375,667],[390,844],[932,430],[1280,720],[1920,1080]])assert.equal(isLyingPhone(w,h),false,`${w}x${h}`);
  for(const [w,h] of [[375,667],[667,375],[1440,900],[844,390]])assert.equal(isStandingPhone(w,h)&&isLyingPhone(w,h),false,`${w}x${h} is one or the other`);
});
test('landscape phone overlay stays on the desktop table rect and does not spread over the width',()=>{
  const width=844,height=390,board=defaultBlackjackTableGeometry('00000000-0000-4000-8000-000000000002');
  const plane={tableGeometry:board,tableLayout:'desktop',rect:{x:80,y:160,width:684,height:200}};
  const compact=isStandingPhone(width,height),touchRow=isLyingPhone(width,height);
  assert.equal(compact,false);assert.equal(touchRow,true);
  const result=layoutGameOverlay(plane,ALL,{left:12,right:width-12,top:80,bottom:height-12},{compact,touchRow});
  result.seats.forEach((seat,i)=>{
    const slot=board.desktop.seats[seat.box];
    // A wide table already seats them further apart than the pitch: nothing moves.
    close(seat.x,plane.rect.x+slot.bet.x*plane.rect.width);
    close(seat.y,plane.rect.y+slot.bet.y*plane.rect.height);
    assert.ok(seat.x>=plane.rect.x-1&&seat.x<=plane.rect.x+plane.rect.width+1,`box ${seat.box} x on the table`);
    assert.ok(seat.y>=plane.rect.y-1&&seat.y<=plane.rect.y+plane.rect.height+1,`box ${seat.box} y on the table`);
    if(i)assert.ok(Math.abs(seat.x-result.seats[i-1].x)<98,'landscape seats keep table spacing, not a 44 px phone row');
  });
});
// Review of #1255 (finding 2): a short landscape iPhone shows the 16:9 table small, with the seven desktop boxes 12–25 px
// apart. The boxes then move apart to TOUCH_ROW_PITCH_PX around their places (a 44 px finger each), still centred on the
// table; the cards keep their landings. A standing phone's own spread (compact) is untouched.
test('a lying phone moves a crowded desktop row apart to the touch pitch, centred on the table, on both plane kinds',()=>{
  const width=667,height=218,board=defaultBlackjackTableGeometry('00000000-0000-4000-8000-000000000002');
  const narrow={tableGeometry:board,tableLayout:'desktop',rect:{x:266,y:12,width:135,height:200}};
  const still=layoutGameOverlay(narrow,ALL,{left:12,right:width-12,top:80,bottom:height-8},{compact:false});
  const touch=layoutGameOverlay(narrow,ALL,{left:12,right:width-12,top:80,bottom:height-8},{compact:false,touchRow:true});
  assert.ok(still.seats.slice(1).every((seat,i)=>seat.x-still.seats[i].x<30),'a computer keeps the crowded row as the table has it');
  touch.seats.slice(1).forEach((seat,i)=>assert.ok(seat.x-touch.seats[i].x>=TOUCH_ROW_PITCH_PX-1e-6,`box ${seat.box} is a finger from its neighbour`));
  const mean=seats=>seats.reduce((sum,seat)=>sum+seat.x,0)/seats.length;
  close(mean(touch.seats),mean(still.seats));
  touch.seats.forEach((seat,i)=>{close(seat.y,still.seats[i].y);assert.equal(seat.box,still.seats[i].box);});
  assert.deepEqual(touch.positions,still.positions,'the cards keep their landings');
  assert.ok(touch.seats[0].x-TOUCH_ROW_PITCH_PX/2>=12-1e-6&&touch.seats.at(-1).x+TOUCH_ROW_PITCH_PX/2<=width-12+1e-6,'the row stays inside the scene');
  assert.equal(touch.geometryWarning,still.geometryWarning,'the pitch changes no verdict on the board');
  // Standing: the width's share; touchRow makes no difference there.
  const standing=(touchRow)=>layoutGameOverlay({tableGeometry:board,tableLayout:'mobile',rect:{x:0,y:100,width:375,height:500}},ALL,{left:12,right:363,top:80,bottom:560},{compact:true,touchRow});
  assert.deepEqual(standing(true).seats,standing(false).seats);
  // The calibrated plane without table geometry (a dealer without a board) takes the same pitch.
  const plane={x:width/2-540*.08,y:-60,scale:.08};
  const stillCal=layoutGameOverlay(plane,ALL,{left:12,right:width-12,top:80,bottom:height-8});
  const touchCal=layoutGameOverlay(plane,ALL,{left:12,right:width-12,top:80,bottom:height-8},{touchRow:true});
  assert.ok(stillCal.seats.slice(1).some((seat,i)=>seat.x-stillCal.seats[i].x<TOUCH_ROW_PITCH_PX),'the calibrated row is crowded at this scale');
  touchCal.seats.slice(1).forEach((seat,i)=>assert.ok(seat.x-touchCal.seats[i].x>=TOUCH_ROW_PITCH_PX-1e-6));
  close(mean(touchCal.seats),mean(stillCal.seats));
  assert.deepEqual(touchCal.offsets,stillCal.offsets,'the cards keep their columns');
});
test('short landscape and temporarily collapsed HUD bounds never create negative scale',()=>{
  const p={x:0,y:0,scale:2};
  for(const bottom of [240,80,0]){
    const r=layoutGameOverlay(p,[0,1,2,3,4,5,6],{left:12,right:832,top:80,bottom});
    assert.ok(Number.isFinite(r.scale)&&r.scale>0);
  }
});

for(const [width,height,boxes]of [[390,844,ALL],[1920,1080,ALL]]){
  test(`saved board anchors follow image placement, not dealer crop, at ${width}x${height}: ${boxes}`,()=>{
    const s=defaultCompositionSettings(),layout=width<height?'mobile':'desktop';s[layout].table.y=.35;
    const board=defaultBlackjackTableGeometry('00000000-0000-4000-8000-000000000002');
    const image={width:1672,height:941},scene=sceneForComposition(s,layout),g=stageGeometry(scene),viewport={width,height};
    const rect=tableRect(scene,image,g),plane=projectTableGamePlane(g.dims,rect,viewport,board);
    const compact=isStandingPhone(width,height),result=layoutGameOverlay(plane,boxes,{left:12,right:width-12,top:80,bottom:height-100},{compact});
    assert.equal(result.adjusted,true);assert.equal(result.geometryWarning,'');
    assert.deepEqual(result.seats.map(row=>row.box),boxes);
    boxes.forEach((box,i)=>{
      const slot=board[compact?'mobile':'desktop'].seats[box],anchor=result.positions[String(box+1)];
      close(result.x+anchor.cx*result.scale,plane.rect.x+slot.card.x*plane.rect.width);
      close(result.y+anchor.cy*result.scale,plane.rect.y+slot.card.y*plane.rect.height);
      // A phone spreads the seven touch targets evenly round the middle box; a computer keeps the saved bet.
      if(!compact||box===3)close(result.seats[i].x,plane.rect.x+slot.bet.x*plane.rect.width);
      if(compact&&i)assert.ok(result.seats[i].x-result.seats[i-1].x>=MIN_TOUCH_PX-1e-6);
      close(result.seats[i].y,plane.rect.y+slot.bet.y*plane.rect.height);
    });
    scene.stage[layout]={scale:3,x:.7,y:-1};const moved=stageGeometry(scene);
    assert.deepEqual(projectTableGamePlane(moved.dims,tableRect(scene,image,moved),viewport,board),plane);
    scene.tablePlacement.y+=.1;
    const shifted=projectTableGamePlane(g.dims,tableRect(scene,image,g),viewport,board);
    close(shifted.rect.y-plane.rect.y,g.dims[1]*.1*Math.min(width/g.dims[0],height/g.dims[1]));
  });
}
test('static geometry reports clipped or overlapping controls instead of silently moving them off the board',()=>{
  const board=defaultBlackjackTableGeometry('00000000-0000-4000-8000-000000000002');
  const plane={tableGeometry:board,rect:{x:0,y:700,width:390,height:220}};
  const r=layoutGameOverlay(plane,ALL,{left:12,right:378,top:80,bottom:650},{compact:true});
  assert.match(r.geometryWarning,/ryms inte/);close(r.y,700);
  // Overlapping bets are spread on a phone; a row too narrow for seven 44 px targets is reported.
  plane.rect.y=300;board.mobile.seats[1].bet.x=board.mobile.seats[0].bet.x;
  assert.equal(layoutGameOverlay(plane,ALL,{left:12,right:378,top:80,bottom:700},{compact:true}).geometryWarning,'');
  assert.match(layoutGameOverlay({...plane,rect:{...plane.rect,width:290}},ALL,{left:0,right:290,top:80,bottom:700},{compact:true}).geometryWarning,/ryms inte/);
});

test('actual seat layout handles compositor resize before the query change event and retains a resumed outer hand',()=>{
  const query={matches:false},geometry=defaultBlackjackTableGeometry('00000000-0000-4000-8000-000000000002');
  let width=1920,height=1080,projection;
  const node=()=>({dataset:{},style:{setProperty(){}},classList:{toggle(){}},setAttribute(){},getBoundingClientRect:()=>({left:0,top:0,width,height})});
  const scene=node(),nodes={'#scene':scene,'#banner':node(),'#table2d':node(),'#dealer-cards':node(),'#hud-bottom':{getBoundingClientRect:()=>({top:height-80,height:80})}};
  scene.append=element=>{nodes['#'+element.id]=element;};
  const plane=()=>{
    const settings=defaultCompositionSettings(),layout=query.matches?'mobile':'desktop';settings[layout].table.y=.35;
    const scene=sceneForComposition(settings,layout),g=stageGeometry(scene);
    return projectTableGamePlane(g.dims,tableRect(scene,{width:1672,height:941},g),{width,height},geometry,layout);
  };
  nodes['#deal-now']={disabled:true,style:{}};
  const state={round:null,filmedProfile:null,localCards:{setProjection(value){projection=structuredClone(value);}}};
  const viewport={get innerWidth(){return width;},get innerHeight(){return height;},matchMedia:queryText=>{assert.equal(queryText,BLACKJACK_COMPACT_QUERY);return query;}};
  const seats=Array.from({length:7},node);
  const controls=createGameInterface({document:{querySelector:selector=>nodes[selector],createElement:node},viewport,state,
    seatEls:seats,layerComposition:{referencePlane:plane}});
  controls.layoutSeats();assert.deepEqual(projection.boxes,ALL);
  width=390;height=844;query.matches=true;state.round={active:0,live:()=>[{box:6}]};
  // No change event has run yet; the current compositor format still wins. A phone shows all seven boxes too,
  // so a resumed outer hand is always on screen.
  controls.layoutSeats();assert.deepEqual(projection.boxes,ALL);assert.equal(controls.compactSeats,true);
  state.round=null;controls.layoutSeats();assert.deepEqual(projection.boxes,ALL);
  width=900;height=1200;query.matches=false;
  controls.layoutSeats();assert.deepEqual(projection.boxes,ALL);assert.equal(controls.compactSeats,false);
  width=844;height=390;query.matches=true;
  controls.layoutSeats();assert.deepEqual(projection.boxes,ALL);assert.equal(controls.compactSeats,false,'landscape phone is not overlay-compact');
});

for(const width of [320,390,768,1440])test('linked bets clear the resting cards and totals in either view at '+width,()=>{
  const board=defaultBlackjackTableGeometry('00000000-0000-4000-8000-000000000002');
  const compact=isStandingPhone(width,width*16/9),layout=compact?'mobile':'desktop',boxes=ALL;
  board[layout].betMode='under-cards';
  board[layout].seats.forEach(seat=>{seat.bet={x:0,y:0};});
  const plane={rect:{x:0,y:160,width,height:width*.56},tableGeometry:board,tableLayout:layout};
  const bounds={left:0,right:width,top:0,bottom:1500};
  const raised=layoutGameOverlay(plane,boxes,bounds,{compact,cardView:'raised'});
  const flat=layoutGameOverlay(plane,boxes,bounds,{compact,cardView:'table'});
  for(let i=0;i<boxes.length;i++){
    for(const [result,depth]of [[raised,1],[flat,.62]]){
      const anchor=result.positions[String(boxes[i]+1)],seat=result.seats[i];
      if(!compact)close(seat.x,result.x+anchor.cx*result.scale);
      assert.ok(seat.y-26*result.controlScale>result.y+(anchor.cy+85/2*depth+34)*result.scale,'chip clears card and total');
    }
    assert.ok(flat.seats[i].y<raised.seats[i].y,'flat view brings the target closer without moving its card anchor');
  }
  assert.deepEqual(flat.positions,raised.positions);assert.deepEqual(flat.boxes,boxes);
});

test('compact collision check counts unscaled 44 px touch targets even when graphics shrink',()=>{
  const board=defaultBlackjackTableGeometry('00000000-0000-4000-8000-000000000002');
  board.mobile.seats.forEach((row,i)=>row.bet={x:(22+i*41)/300,y:.5});
  const result=layoutGameOverlay({tableGeometry:board,rect:{x:0,y:100,width:300,height:180}},ALL,{left:0,right:300,top:0,bottom:800},{compact:true});
  assert.match(result.geometryWarning,/ryms inte/,'seven 44 px targets do not fit 300 px');
  const wide=layoutGameOverlay({tableGeometry:board,rect:{x:0,y:100,width:300,height:180}},ALL,{left:0,right:330,top:0,bottom:800},{compact:true});
  assert.equal(wide.geometryWarning,'','41 px bets spread to 44 px targets where the row has room');
});

test('autoScale parts are independent: landing, card size and chips each follow the dealer plane only when chosen',()=>{
  const board=defaultBlackjackTableGeometry('00000000-0000-4000-8000-000000000002'),rect={x:300,y:500,width:1200,height:675};
  const dealerPlane={x:420,y:-200,scale:.7},boxes=[0,1,2,3,4,5,6],bounds={left:0,right:1920,top:0,bottom:1500};
  const run=autoScale=>{const b=structuredClone(board);if(autoScale)b.desktop.autoScale=autoScale;
    return layoutGameOverlay({tableGeometry:b,tableLayout:'desktop',rect,dealerPlane},boxes,bounds,{filmedProfile:DRAGAN_KEVIN_PROFILE});};
  const manual=run(),screen=(r,seat)=>({x:r.x+r.positions[seat].cx*r.scale,y:r.y+r.positions[seat].cy*r.scale});
  // A plane without the dealer (an older caller) keeps the exact manual layout.
  assert.deepEqual(layoutGameOverlay({tableGeometry:{...board,desktop:{...board.desktop,autoScale:defaultBlackjackAutoScale()}},tableLayout:'desktop',rect},boxes,bounds),
    layoutGameOverlay({tableGeometry:board,tableLayout:'desktop',rect},boxes,bounds));
  const landing=run({landing:true,cardSize:false,chips:false});
  close(landing.scale,manual.scale);assert.deepEqual(landing.seats,manual.seats);assert.equal(landing.followCards,false);
  for(const seat of ['dealer','1','4','7']){const p=screen(landing,seat);close(p.x,420+calibration.positions[seat].cx*.7);close(p.y,-200+calibration.positions[seat].cy*.7);}
  const size=run({landing:false,cardSize:true,chips:false});
  close(size.scale,.7*78/63);for(const seat of ['dealer','4'])for(const axis of ['x','y'])close(screen(size,seat)[axis],screen(manual,seat)[axis]);
  assert.deepEqual(size.seats,manual.seats);close(size.controlScale,manual.controlScale);
  const chips=run({landing:false,cardSize:false,chips:true});
  close(chips.scale,manual.scale);close(chips.controlScale,.7);assert.equal(chips.followCards,true);
  chips.seats.forEach((seat,i)=>{const card=screen(chips,String(i+1));close(seat.x,card.x);assert.ok(seat.y>card.y);});
});

test('phone autoScale: seven seats land on their own filmed boxes, hands outside a zoomed frame are reported, chip tiles keep a 0.8 minimum',()=>{
  const board=defaultBlackjackTableGeometry('00000000-0000-4000-8000-000000000002'),rect={x:0,y:420,width:390,height:220};
  board.mobile.autoScale=defaultBlackjackAutoScale();
  // The mobile dealer plane, centred on box 4 like an Admin dealer zoom.
  const plane=scale=>({x:195-540*scale,y:422-960*scale,scale});
  const run=(scale,boxes,adjust)=>{const b=structuredClone(board);if(adjust)b.mobile.autoScale.adjust=adjust;
    return layoutGameOverlay({tableGeometry:b,tableLayout:'mobile',rect,dealerPlane:plane(scale)},boxes,{left:12,right:378,top:80,bottom:800},{compact:true});};
  // Zoomed in on box 4, the outer boxes' hands leave the phone frame: reported, never moved off the filmed box.
  const zoomed=run(.8,ALL),d=plane(.8);assert.deepEqual(zoomed.seats.map(s=>s.box),ALL);
  ALL.forEach(box=>{const seat=String(box+1);close(zoomed.x+zoomed.positions[seat].cx*zoomed.scale,d.x+calibration.positions[seat].cx*d.scale);
    close(zoomed.y+zoomed.positions[seat].cy*zoomed.scale,d.y+calibration.positions[seat].cy*d.scale);});
  assert.equal(zoomed.geometryWarning,'Kort eller insatsplatser ryms inte. Justera dealerns placering i Miljö.');
  // At the plate's own size the seven filmed boxes share the row: each target takes its share of the width.
  const small=run(.36,ALL),share=366/7;assert.equal(small.geometryWarning,'');close(small.touchSize,share);
  for(let i=1;i<small.seats.length;i++)assert.ok(small.seats[i].x-small.seats[i-1].x>=share-1e-6);
  // The middle box keeps its own circle; the others move apart evenly (not the whole row to one side).
  close(small.seats[3].x,195);close(small.seats[3].x-small.seats[2].x,share);close(small.seats[4].x-small.seats[3].x,share);
  // An explicit Admin offset stays an override: with the row full it moves every target and is reported.
  const far=run(.36,ALL,{chips:{dx:.1,dy:0,scale:1}});
  far.seats.forEach((seat,i)=>close(seat.x-small.seats[i].x,.1*1080*.36));assert.match(far.geometryWarning,/ryms inte/);
  close(run(.36,ALL).controlScale,.8);close(run(1.2,ALL).controlScale,1.2);
  close(run(1.2,ALL,{chips:{dx:0,dy:0,scale:.5}}).controlScale,.8);close(run(1.2,ALL,{chips:{dx:0,dy:0,scale:1.5}}).controlScale,1.8);
});

test('published card display wins over a browser preference and stays format-specific',()=>{
 const board=defaultBlackjackTableGeometry('00000000-0000-4000-8000-000000000002');
 board.mobile.cardView='table';board.desktop.cardView='raised';
 for(const layout of ['mobile','desktop']){
  const compact=layout==='mobile',boxes=compact?[2,3,4]:[0,1,2,3,4,5,6];
  const plane={rect:{x:0,y:0,width:900,height:500},tableGeometry:board,tableLayout:layout};
  const result=layoutGameOverlay(plane,boxes,{left:0,right:900,top:0,bottom:1000},{compact,cardView:compact?'raised':'table'});
  assert.equal(result.cardView,board[layout].cardView);assert.deepEqual(result.boxes,boxes);
 }
 delete board.mobile.cardView;
 assert.equal(layoutGameOverlay({rect:{x:0,y:0,width:390,height:500},tableGeometry:board,tableLayout:'mobile'},[2,3,4],{left:0,right:390,top:0,bottom:844},{compact:true}).cardView,'table');
});

test('fractional manual offsets on a 320px phone do not create false overlap warnings',()=>{
 const board=defaultBlackjackTableGeometry('00000000-0000-4000-8000-000000000002');
 board.mobile.autoScale={...defaultBlackjackAutoScale(),adjust:{chips:{dx:-.005,dy:0,scale:1}}};
 const result=layoutGameOverlay({tableGeometry:board,tableLayout:'mobile',rect:{x:0,y:420,width:320,height:180},dealerPlane:{x:160-540*.34,y:422-960*.34,scale:.34}},[2,3,4],{left:12,right:308,top:80,bottom:800},{compact:true});
 assert.equal(result.geometryWarning,'');[61,159,257].forEach((x,i)=>close(result.seats[i].x,x));
});

test('Admin UI and card spread are format-specific, validated and reach card poses',async()=>{
 const {validateCompositionSettings}=await import('../../../packages/presentation/contracts/composition-settings.mjs');
 const {cardPose}=await import('../../../services/game/public/card-presentation/card-table-layout.js');
 const settings=defaultCompositionSettings(),board=defaultBlackjackTableGeometry('00000000-0000-4000-8000-000000000002');
 settings.blackjackTables=[board];board.mobile.fanSpread=.5;
 settings.mobile.gameUi={actions:{x:.2,y:.6},chat:{x:1,y:0,width:.9,height:.4}};
 assert.deepEqual(validateCompositionSettings(settings),settings);assert.equal(settings.desktop.gameUi,undefined);
 const plane={tableGeometry:board,tableLayout:'mobile',rect:{x:0,y:300,width:390,height:200}};
 const result=layoutGameOverlay(plane,[2,3,4],{left:0,right:390,top:0,bottom:844},{compact:true});assert.equal(result.fanSpread,.5);
 const input={index:0,count:2,anchor:{cx:100,cy:200},seat:'dealer'};
 assert.equal(cardPose({...input,fanSpread:result.fanSpread}).x,67);
 assert.deepEqual(cardPose({...input,index:1,fanSpread:.5}),{x:100,y:200});
 for(const mutate of [s=>s.mobile.gameUi.chat.width=0,s=>s.mobile.gameUi.actions.x=2,s=>s.blackjackTables[0].mobile.fanSpread=Infinity]){
  const invalid=structuredClone(settings);mutate(invalid);assert.throws(()=>validateCompositionSettings(invalid));
 }
});

// Mergarens granskning av #1185 (fynd 8): one Kortvisning default for the game and Admin's editor.
test('tableCardView: an explicit view decides; a filmed landing needs the dealer plane; otherwise the caller or table',()=>{
  const landing={autoScale:{landing:true}};
  assert.equal(tableCardView(landing,{dealerPlane:true}),'raised');
  assert.equal(tableCardView(landing),'table','no dealer plane, no filmed landing');
  assert.equal(tableCardView({...landing,cardView:'table'},{dealerPlane:true}),'table');
  assert.equal(tableCardView({...landing,cardView:undefined},{dealerPlane:true}),'table','the key decides, as the game reads it');
  assert.equal(tableCardView({cardView:'raised'}),'raised');
  assert.equal(tableCardView(undefined,{cardView:'raised'}),'raised');assert.equal(tableCardView(undefined),'table');
  const board=defaultBlackjackTableGeometry('00000000-0000-4000-8000-000000000002');board.desktop.autoScale=defaultBlackjackAutoScale();
  const plane={tableGeometry:board,tableLayout:'desktop',rect:{x:560,y:420,width:800,height:450}};
  const bounds={left:0,right:1920,top:0,bottom:1080};
  assert.equal(layoutGameOverlay(plane,ALL,bounds).cardView,tableCardView(board.desktop));
  assert.equal(layoutGameOverlay({...plane,dealerPlane:{x:420,y:-200,scale:.7}},ALL,bounds).cardView,tableCardView(board.desktop,{dealerPlane:true}));
});
