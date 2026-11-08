import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import * as contract from '../../../packages/presentation/contracts/composition-settings.mjs';
import * as anchors from '../../../packages/presentation/runtime/composition-anchors.mjs';
import * as overlay from '../../../packages/presentation/runtime/game-overlay-layout.mjs';
import * as profiles from '../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import * as cardView from '../../../packages/presentation/contracts/card-view.mjs';
const require=createRequire(new URL('../package.json',import.meta.url)),React=require('react'),{transformSync}=require('esbuild');
const nodes=(node,p)=>!node||typeof node!=='object'?[]:Array.isArray(node)?node.flatMap(n=>nodes(n,p)):[...(p(node)?[node]:[]),...nodes(node.props?.children,p)];
const text=node=>typeof node==='string'?node:Array.isArray(node)?node.map(text).join(''):node?.props?text(node.props.children):'';
function fixture(){
  const slots=[],effects=[],module={exports:{}};let cursor=0;
  const hooks={...React,useState(initial){const i=cursor++;if(!(i in slots))slots[i]=initial;return [slots[i],v=>slots[i]=typeof v==='function'?v(slots[i]):v];},useRef(v){return slots[cursor++]??={current:v};},useEffect(fn){effects.push(fn);}};
  const source=readFileSync(new URL('./blackjack-scene-placement-editor.tsx',import.meta.url),'utf8');
  runInNewContext(transformSync(source,{loader:'tsx',format:'cjs',jsx:'automatic'}).code,{module,exports:module.exports,structuredClone,ResizeObserver:class{observe(){}disconnect(){}},require:name=>{
    if(name==='react')return hooks;if(name.endsWith('.css'))return {};
    if(name.includes('composition-settings'))return contract;if(name.includes('composition-anchors'))return anchors;
    if(name.includes('game-overlay-layout'))return overlay;if(name.includes('filmed-profiles/registry'))return profiles;if(name.includes('card-view'))return cardView;return require(name);
  }});
  const value=contract.defaultBlackjackTableGeometry('00000000-0000-4000-8000-000000000002'),settings=contract.defaultCompositionSettings();settings.blackjackTables=[value];
  const edits=[],props={tableId:value.tableId,value,savedValue:structuredClone(value),layout:'desktop',disabled:false,scene:{settings,width:1672,height:941},renderPreview:overlay=>React.createElement('div',{},overlay),onChange:next=>{next=structuredClone(next);const settings={...props.scene.settings,blackjackTables:next?[next]:[]};contract.validateCompositionSettings(settings);edits.push(next);props.value=next;props.scene.settings=settings;}};
  return {props,edits,render:()=>{cursor=0;return module.exports.BlackjackScenePlacementEditor(props);},field:(tree,label)=>nodes(tree,n=>n.props?.['aria-label']===label)[0],button:(tree,label)=>nodes(tree,n=>n.type==='button'&&text(n)===label)[0],
    preview(width,height){const render=()=>{cursor=0;const tree=module.exports.BlackjackScenePlacementEditor(props),scene=nodes(tree,n=>typeof n.type==='function'&&n.type.name==='SceneOverlay')[0];return scene.type(scene.props);};
      const tree=render(),svg=nodes(tree,n=>n.type==='svg')[0];svg.props.ref.current={getBoundingClientRect:()=>({width,height})};for(const effect of effects.splice(0))effect();return render();}};
}

test('a small mobile preview keeps device-sized touch geometry and never invents thumbnail overflow',()=>{
  const h=fixture();h.props.layout='mobile';h.props.scene.settings.mobile.table={width:1.75,x:0,y:.35};
  h.props.value.mobile={betMode:'under-cards',cardWidth:.038,dealer:{x:.5,y:.13},seats:Array.from({length:7},(_,i)=>({card:{x:.31+.063*i,y:i===3?.22:.19},bet:{x:.31+.063*i,y:.43}}))};
  const small=h.preview(151,151*16/9),large=h.preview(390,390*16/9);
  const marks=tree=>nodes(tree,n=>n.props?.['data-mark']).map(n=>n.props.transform);
  assert.deepEqual(marks(small),marks(large),'CSS preview size does not move the physical card or chip targets');
  assert.equal(nodes(small,n=>n.props?.role==='status').length,0,'valid device geometry must not report thumbnail-only overflow');
});
test('a phone layout saved with three seats shows seven, and an edit saves all seven',()=>{
  const h=fixture();h.props.layout='mobile';h.props.value.mobile.seats=h.props.value.mobile.seats.slice(2,5);
  const marks=nodes(h.preview(390,390*16/9),n=>n.props?.['data-mark']).map(n=>n.props['data-mark']);
  assert.deepEqual(marks.filter(id=>id.startsWith('card:')),['card:0','card:1','card:2','card:3','card:4','card:5','card:6']);
  const tree=h.render();assert.match(text(tree),/Mobil · sju platser/);
  const scene=nodes(tree,n=>typeof n.type==='function'&&n.type.name==='SceneOverlay')[0],frames=anchors.compositionAnchorFrames(h.props.scene.settings,'mobile',h.props.scene);
  scene.props.onPlace('card:6',{x:frames.table.x+frames.table.width*.8,y:frames.table.y+frames.table.height*.5});
  assert.equal(h.edits.at(-1).mobile.seats.length,7);assert.deepEqual(h.edits.at(-1).mobile.seats[6].card,{x:.8,y:.5});
  assert.deepEqual(h.edits.at(-1).mobile.seats.slice(2,5),h.props.savedValue.mobile.seats.slice(2,5),'the three saved seats stay where they were');
});
test('real editor rebinds without a jump, retains manual markers through follow-cards and resets only saved cards',()=>{
  const h=fixture(),before=structuredClone(h.props.value),frames=anchors.compositionAnchorFrames(h.props.scene.settings,'desktop',h.props.scene);let tree=h.render();
  h.field(tree,'Landningarna följer').props.onChange({target:{value:'dealer'}});tree=h.render();
  const r=anchors.resolveAnchorRect(h.props.value.desktop.anchors.cards,frames);for(const k of Object.keys(r))assert.ok(Math.abs(r[k]-frames.table[k])<1e-8);
  h.field(tree,'Insatserna följer').props.onChange({target:{value:'scene'}});tree=h.render();
  h.field(tree,'Insatser grupp x').props.onChange({target:{valueAsNumber:15}});tree=h.render();
  const manual=structuredClone(h.props.value.desktop.anchors.bets);
  h.field(tree,'Insatserna följer landningarna').props.onChange({target:{checked:true}});tree=h.render();
  assert.equal(h.field(tree,'Insatserna följer').props.disabled,true);
  h.field(tree,'Insatserna följer landningarna').props.onChange({target:{checked:false}});tree=h.render();
  assert.deepEqual(h.props.value.desktop.anchors.bets,manual);
  h.button(tree,'Återställ sparade landningar').props.onClick();assert.deepEqual(h.props.value.desktop.dealer,before.desktop.dealer);
  assert.equal(h.props.value.desktop.anchors.cards,undefined);assert.deepEqual(h.props.value.desktop.anchors.bets,manual);assert.deepEqual(h.props.value.mobile,before.mobile);
});
test('drag callback and numeric editing change only the selected point; locked editor cannot stage changes',()=>{
  const h=fixture();let tree=h.render();const frames=anchors.compositionAnchorFrames(h.props.scene.settings,'desktop',h.props.scene);
  const scene=nodes(tree,n=>typeof n.type==='function'&&n.type.name==='SceneOverlay')[0];
  scene.props.onPlace('card:2',{x:frames.table.x+frames.table.width*.7,y:frames.table.y+frames.table.height*.6});
  assert.deepEqual(h.props.value.desktop.seats[2].card,{x:.7,y:.6});assert.equal(h.props.value.desktop.seats[1].card.y,h.props.savedValue.desktop.seats[1].card.y);
  h.props.disabled=true;tree=h.render();const before=structuredClone(h.props.value);
  h.field(tree,'Landningarna följer').props.onChange({target:{value:'scene'}});h.button(tree,'Ta bort bordets placering').props.onClick();assert.deepEqual(h.props.value,before);
});
const overlayMarks=h=>{const tree=h.render(),scene=nodes(tree,n=>typeof n.type==='function'&&n.type.name==='SceneOverlay')[0];
  return Object.fromEntries(nodes(scene.type(scene.props),n=>n.props?.['data-mark']).map(n=>[n.props['data-mark'],n.props.transform]));};
test('new geometry starts with autoScale in both formats; an existing one stays manual until the box is ticked, and edits only this format',()=>{
  const fresh=fixture();fresh.props.value=undefined;fresh.props.savedValue=undefined;
  fresh.button(fresh.render(),'Placera på detta bord').props.onClick();
  for(const format of ['mobile','desktop'])assert.deepEqual(fresh.props.value[format].autoScale,contract.defaultBlackjackAutoScale());
  const h=fixture();let tree=h.render();const box=h.field(tree,'Autoskala efter dealern');assert.equal(box.props.checked,false);
  box.props.onChange({target:{checked:true}});tree=h.render();
  assert.deepEqual(h.props.value.desktop.autoScale,contract.defaultBlackjackAutoScale());assert.equal(Object.hasOwn(h.props.value.mobile,'autoScale'),false);
  h.field(tree,'Kortstorlek ovanpå autoskalan').props.onChange({target:{valueAsNumber:120}});tree=h.render();
  h.field(tree,'Marker vågrätt ovanpå autoskalan').props.onChange({target:{valueAsNumber:4}});tree=h.render();
  h.field(tree,'Markerstorlek ovanpå autoskalan').props.onChange({target:{valueAsNumber:150}});tree=h.render();
  assert.deepEqual(h.props.value.desktop.autoScale.adjust,{cards:{scale:1.2},chips:{dx:.04,dy:0,scale:1.5}});
  // A neutral adjustment is not stored; the contract validated every edit.
  h.field(tree,'Kortstorlek ovanpå autoskalan').props.onChange({target:{valueAsNumber:100}});
  assert.deepEqual(h.props.value.desktop.autoScale.adjust,{chips:{dx:.04,dy:0,scale:1.5}});
  for(const label of ['Korten landar där filmen visar','Kortstorlek som dealerns rekvisitakort','Marker under korten, skalade med dealern'])
    h.field(h.render(),label).props.onChange({target:{checked:false}});
  assert.equal(Object.hasOwn(h.props.value.desktop,'autoScale'),false,'no part chosen removes the field');
  assert.equal(h.field(h.render(),'Autoskala efter dealern').props.checked,false);assert.equal(h.edits.length,8);
});
test('filmed landings and automatic chips are not dragged; the scene marks follow the Admin dealer only with autoScale',()=>{
  const h=fixture(),manual=overlayMarks(h),dealer=structuredClone(h.props.scene.settings);dealer.desktop.dealer={scale:1.4,x:.1,y:.05};
  h.props.scene.settings=dealer;assert.deepEqual(overlayMarks(h),manual,'without autoScale the marks stay on the table');
  h.props.value.desktop.autoScale=contract.defaultBlackjackAutoScale();h.props.scene.settings={...dealer,blackjackTables:[h.props.value]};
  const followed=overlayMarks(h);h.props.scene.settings={...contract.defaultCompositionSettings(),blackjackTables:[h.props.value]};
  const still=overlayMarks(h);for(const id of ['dealer','card:3','bet:3'])assert.notEqual(followed[id],still[id]);
  const tree=h.render(),before=structuredClone(h.props.value);
  assert.equal(nodes(tree,n=>n.type==='option'&&/· (landning|insats)$/.test(text(n))).length,0,'no manual point to move');
  assert.equal(h.field(tree,'Landningarna följer').props.disabled,true);assert.equal(h.field(tree,'Insatserna följer landningarna').props.disabled,true);
  const scene=nodes(tree,n=>typeof n.type==='function'&&n.type.name==='SceneOverlay')[0];
  scene.props.onPlace('card:2',{x:100,y:100});scene.props.onPlace('dealer',{x:100,y:100});scene.props.onPlace('bet:2',{x:100,y:100});
  assert.deepEqual(h.props.value,before);
});

test('card display changes only the active format, preserves manual placements and cannot edit a locked scene',()=>{
  const h=fixture(),before=structuredClone(h.props.value);
  h.field(h.render(),'Kortvisning').props.onChange({target:{value:'raised'}});
  assert.equal(h.props.value.desktop.cardView,'raised');
  const expected=structuredClone(before);expected.desktop.cardView='raised';assert.deepEqual(h.props.value,expected);
  h.props.layout='mobile';h.field(h.render(),'Kortvisning').props.onChange({target:{value:'table'}});
  assert.equal(h.props.value.mobile.cardView,'table');assert.equal(h.props.value.desktop.cardView,'raised');
  h.props.disabled=true;const locked=structuredClone(h.props.value);
  h.field(h.render(),'Kortvisning').props.onChange({target:{value:'raised'}});assert.deepEqual(h.props.value,locked);
});
test('Admin uses the player film calibration and published card depth for each dealer',()=>{
  const h=fixture();h.props.value.desktop.autoScale=contract.defaultBlackjackAutoScale();
  const rect=()=>{const scene=nodes(h.render(),n=>typeof n.type==='function'&&n.type.name==='SceneOverlay')[0];
    return nodes(scene.type(scene.props),n=>n.type==='rect')[0].props;};
  const generic=rect();h.props.scene.dealerId='dragan';const dragan=rect();
  assert.ok(Math.abs(dragan.width/generic.width-78/63)<1e-8,'Dragan has a 78px prop, not the 63px default');
  // The film's landing draws its prop card raised (its own proportions) unless Kortvisning says otherwise.
  h.props.value.desktop.cardView='raised';const raised=rect();
  assert.deepEqual(raised,dragan);
  h.props.value.desktop.cardView='table';const flat=rect();
  assert.equal(flat.width,dragan.width);assert.ok(Math.abs(flat.height/dragan.height-.62)<1e-8);
});

// Mergarens granskning av #1185 (fynd 8): Kortvisning shows what the scene draws, with the game's own default.
test('Kortvisning shows the card view the scene draws, with the default the game uses',()=>{
  const h=fixture();h.props.scene.dealerId='dragan';
  const shown=()=>{const tree=h.render(),scene=nodes(tree,n=>typeof n.type==='function'&&n.type.name==='SceneOverlay')[0];
    const card=nodes(scene.type(scene.props),n=>n.type==='rect')[0].props;
    return [h.field(tree,'Kortvisning').props.value,Math.abs(card.height/card.width-85/63*.62)<1e-8?'table':'raised'];};
  assert.deepEqual(shown(),['table','table'],'without autoscale the cards lie on the table');
  h.props.value.desktop.autoScale=contract.defaultBlackjackAutoScale();
  assert.deepEqual(shown(),['raised','raised'],'a filmed landing draws them raised');
  for(const view of ['table','raised']){h.props.value.desktop.cardView=view;assert.deepEqual(shown(),[view,view]);}
  // A key without a value (an edit in progress) is no choice: the game falls back to 'table', and so does the menu.
  h.props.value.desktop.cardView=undefined;assert.deepEqual(shown(),['table','table']);
});

test('Admin projects the same reference framing as the player and exposes unresolved geometry warnings',()=>{
 const h=fixture();h.props.value.desktop.autoScale=contract.defaultBlackjackAutoScale();
 h.props.scene.framing={scale:1.4,x:2,y:.05};
 const tree=h.render(),scene=nodes(tree,n=>typeof n.type==='function'&&n.type.name==='SceneOverlay')[0];
 const rendered=scene.type(scene.props),viewport={width:960,height:540};
 const planes=anchors.projectAnchorRects(h.props.value.desktop,scene.props.frames,viewport,h.props.scene.framing);
 const runtime=overlay.layoutGameOverlay({tableGeometry:h.props.value,tableLayout:'desktop',rect:planes.cardsRect,...planes},[0,1,2,3,4,5,6],{left:0,right:960,top:0,bottom:540});
 const dealer=nodes(rendered,n=>n.props?.['data-mark']==='dealer')[0];
 assert.equal(dealer.props.transform,'translate('+runtime.dealer.x+' '+runtime.dealer.y+')');
 assert.ok(runtime.geometryWarning);assert.equal(text(nodes(rendered,n=>n.props?.role==='status')[0]),runtime.geometryWarning);
});
test('Kort och marker names three layers per table graphic and format',()=>{
  for(const layout of ['mobile','desktop']){
    const h=fixture();h.props.layout=layout;const tree=h.render(),all=text(tree);
    const list=nodes(tree,n=>n.type==='ul'&&n.props['aria-label']==='Tre lager per plats');assert.equal(list.length,1,layout);
    assert.deepEqual(nodes(list[0],n=>n.type==='li').map(li=>text(li).split(' ')[0]),['Plats','Insats','Landning']);
    assert.match(all,/sparas för den här bordsgrafiken och det här formatet/);assert.match(all,/ovanpå bordsgrafiken i spelvyn/);
  }
});
