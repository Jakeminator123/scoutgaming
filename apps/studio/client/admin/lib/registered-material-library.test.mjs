import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import {setImmediate} from 'node:timers/promises';
import {createSeedProject,defaultPresentationLane,validateProject} from '../../../../../packages/presentation/contracts/studio-model.mjs';
import {environmentHref,materialHref} from '../../../../../packages/navigation/admin-navigation.mjs';
import {layerAssetReferences} from '../../../lib/layer-asset-removal.mjs';
import {materialLabel} from '../../../../../packages/presentation/contracts/material-catalog.mjs';
import {layerAssetFitsGame,layerAssetPath} from '../../../../../packages/presentation/contracts/layer-asset-contract.mjs';
const require=createRequire(import.meta.url),React=require('react');
// The kit's library card (AssetCard) takes its parts as props; the helpers read those slots like children.
const SLOTS=['thumbnail','meta','status','menu','children','usedBy'];
const nodes=(node,predicate)=>!node||typeof node!=='object'?[]:Array.isArray(node)?node.flatMap(child=>nodes(child,predicate)):[...(predicate(node)?[node]:[]),...SLOTS.flatMap(key=>nodes(node.props?.[key],predicate))];
const text=node=>typeof node==='string'||typeof node==='number'?String(node):Array.isArray(node)?node.map(text).join(''):node?.props?SLOTS.map(key=>text(node.props[key])).join(''):'';
async function harness(search='?tab=bordsgrafik&game=roulette',role='table',rooms=[]) {
  const project=createSeedProject();
  project.layerAssets=[['roulette','Roulette board','table'],['blackjack','Blackjack board','table'],[undefined,'Legacy board','table'],[undefined,'Shared background','background']].map(([game,label,role],index)=>{
    const asset={schemaVersion:1,id:`10000000-0000-4000-8000-00000000000${index}`,role,label,sha256:'a'.repeat(64),size:128,contentType:'image/png',width:1920,height:1080,...(game?{game}:{})};
    return {...asset,pathname:layerAssetPath(asset)};
  });
  const newStore=()=>({states:[],effects:[],queue:[],cursor:0});
  const parent=newStore(),cards=new Map(),navigated=[];let current=parent,changed=0;
  const hooks={...React,useState(initial){const store=current,index=store.cursor++;if(!(index in store.states))store.states[index]=typeof initial==='function'?initial():initial;return [store.states[index],value=>store.states[index]=typeof value==='function'?value(store.states[index]):value];},
    useRef(value){const index=current.cursor++;return current.states[index]??={current:value};},
    useEffect(callback,deps){const store=current,index=store.cursor++;if(!store.effects[index]||deps.some((value,i)=>value!==store.effects[index].deps[i])){store.queue.push(()=>{store.effects[index]?.cleanup?.();store.effects[index]={deps,cleanup:callback()};});}}};
  const visibility=new Set(),doc={hidden:false,addEventListener:(name,fn)=>visibility.add(fn),removeEventListener:(name,fn)=>visibility.delete(fn)};
  const LayerLibrary=()=>null,LayerAssetManager=()=>null,AiBackgroundDialog=()=>null,module={exports:{}};
  // The kit's menu and dialogs stay unexpanded elements; tests read their props (actions, open, children).
  const ActionMenu=()=>null,Dialog=()=>null,Sheet=()=>null,ConfirmDialog=()=>null,Badge=()=>null,AssetCard=()=>null,Button=props=>React.createElement('button',props);
  const compile=file=>require('esbuild').transformSync(readFileSync(new URL('../components/studio/'+file,import.meta.url),'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code;
  const load=name=>{
    if(name==='react')return hooks;
    // Ersätt-stegen (material-replace.tsx) läses med samma utbytta kit och dialoger.
    if(name==='./material-replace'){const shared={exports:{}};runInNewContext(compile('material-replace.tsx'),{module:shared,exports:shared.exports,require:load});return shared.exports;}
    if(name.endsWith('/studio-types'))return {requestJson:async()=>({})};
    if(name.endsWith('/runtime/navigation'))return {__esModule:true,default:'a',useSearchParams:()=>new URLSearchParams(search),navigate:href=>{navigated.push(href);search=new URL(href,'https://fixture.invalid').search;}};
    if(name==='../../lib/admin-navigation')return {environmentHref,materialHref};
    if(name.includes('studio-model.mjs'))return {validateProject};
    if(name.includes('layer-asset-removal.mjs'))return {layerAssetReferences};
    if(name.includes('material-catalog.mjs'))return {materialLabel};
    if(name.includes('layer-asset-contract.mjs'))return {layerAssetFitsGame};
    if(name.endsWith('/layer-library'))return {LayerLibrary};
    if(name.endsWith('/layer-asset-manager'))return {LayerAssetManager};
    if(name==='./ai-background-dialog')return {AiBackgroundDialog};
    if(name==='../ui/hub')return {ActionMenu};
    if(name==='../ui/dialog')return {Dialog,Sheet,ConfirmDialog};
    if(name==='../ui/kit')return {AssetCard,Badge,Button,buttonVariants:()=>'button',chipVariants:({selected})=>selected?'chip selected':'chip',cn:(...names)=>names.filter(Boolean).join(' '),plural:(count,one,many)=>`${count} ${count===1?one:many}`};
    if(name==='lucide-react')return new Proxy({},{get:()=>()=>null});
    if(name.includes('connected-studio.mjs'))return {createStudioClient:()=>({load:async()=>({project,catalog:{administration:{rooms}}})})};
    return require(name);
  };
  runInNewContext(compile('registered-material-library.tsx'),{module,exports:module.exports,URLSearchParams,AbortController,document:doc,location:{search},window:{addEventListener(){},removeEventListener(){}},require:load});
  const props={role,base:'/admin/material',visible:true,disabled:false,refreshKey:'1',onChanged:()=>changed++};
  const renderWith=(store,Component,props)=>{current=store;store.cursor=0;const tree=Component(props);while(store.queue.length)store.queue.shift()();return tree;};
  const render=()=>renderWith(parent,module.exports.RegisteredMaterialLibrary,props);
  const manager=tree=>nodes(tree,node=>node.type===LayerAssetManager)[0];
  const visible=tree=>{const {role,filterAsset}=manager(tree).props;return project.layerAssets.filter(asset=>asset.role===role&&filterAsset(asset));};
  const card=(asset,actions={disabled:false,onReplace(){},onDelete(){}})=>{
    const element=manager(render()).props.renderAsset(asset,actions);
    if(!cards.has(asset.id))cards.set(asset.id,newStore());
    return renderWith(cards.get(asset.id),element.type,element.props);
  };
  render();await setImmediate();
  return {project,props,render,visible,card,LayerLibrary,LayerAssetManager,AiBackgroundDialog,ActionMenu,Dialog,Sheet,ConfirmDialog,AssetCard,navigated,hide:value=>{doc.hidden=value;visibility.forEach(fn=>fn());},query:()=>search,navigate:value=>{search=value;},changed:()=>changed,close:()=>[parent,...cards.values()].forEach(store=>store.effects.forEach(effect=>effect?.cleanup?.()))};
}

test('real assets page scopes table upload and visible library to explicit game, with shared backgrounds',async()=>{
  const h=await harness();try {
    let tree=h.render(),uploader=nodes(tree,node=>node.type===h.LayerLibrary)[0];
    assert.equal(uploader.props.game,'roulette');assert.equal(uploader.props.disabled,false);
    assert.deepEqual(h.visible(tree).map(asset=>asset.label),['Roulette board']);
    assert.equal(nodes(tree,node=>node.type==='li').length,0,'no duplicate gallery beside the lifecycle cards');
    assert.equal(nodes(tree,node=>node.type===h.LayerAssetManager)[0].props.project,h.project,'lifecycle manager retains complete dependency graph');
    assert.equal(nodes(tree,node=>node.props?.role==='tablist'||node.type==='h1').length,0,'the Scenes page owns the heading and the role tabs');
    const pill=(tree,label)=>nodes(tree,node=>node.type==='button'&&node.props['aria-pressed']!==undefined&&text(node)===label)[0];
    assert.equal(pill(tree,'Roulette').props['aria-pressed'],true);
    pill(tree,'Blackjack').props.onClick();tree=h.render();
    assert.deepEqual(h.navigated,['/admin/material?filter=bordsgrafik&game=blackjack'],'the game filter stays on Material with its filter');
    assert.equal(nodes(tree,node=>node.type===h.LayerLibrary)[0].props.game,'blackjack');
    assert.deepEqual(h.visible(tree).map(asset=>asset.label),['Blackjack board','Legacy board']);
    h.props.role='background';tree=h.render();
    assert.equal(nodes(tree,node=>node.type==='button'&&node.props['aria-pressed']!==undefined).length,0,'backgrounds are shared by every game');
    assert.equal(nodes(tree,node=>node.type===h.LayerLibrary)[0].props.role,'background');
    assert.deepEqual(h.visible(tree).map(asset=>asset.label),['Shared background']);
  } finally{h.close();}
});

test('upload readback cannot accept a table registered for another game; unspecified game preserves blackjack',async()=>{
  const h=await harness();try {
    nodes(h.render(),node=>node.type===h.LayerLibrary)[0].props.onRegistered(h.project,h.project.layerAssets[1].id);
    assert.match(text(h.render()),/Registreringen kunde inte bekräftas för valt spel/);assert.equal(h.changed(),0);
  } finally{h.close();}
  const legacy=await harness('?tab=bordsgrafik');try {
    const uploader=nodes(legacy.render(),node=>node.type===legacy.LayerLibrary)[0];assert.equal(uploader.props.game,'blackjack');
    uploader.props.onRegistered(legacy.project,legacy.project.layerAssets[1].id);assert.equal(legacy.changed(),1);
  } finally{legacy.close();}
});


test('Skapa med AI sits beside the upload with the project dealers and scene templates and passes the same readback check',async()=>{
  const h=await harness();try {
    const aside=()=>nodes(h.render(),node=>node.type===h.LayerLibrary)[0].props.aside,ai=()=>nodes(aside(),node=>node.type===h.AiBackgroundDialog)[0];
    assert.deepEqual([ai().props.role,ai().props.game,ai().props.disabled],['table','roulette',false]);
    assert.equal(ai().props.dealers,h.project.dealers);assert.equal(ai().props.templates,h.project.lanes);
    assert.doesNotMatch(text(aside()),/Kommer snart/);
    ai().props.onRegistered(h.project,h.project.layerAssets[1].id);
    assert.match(text(h.render()),/Registreringen kunde inte bekräftas för valt spel/,'a Blackjack table is refused on the Roulette tab');assert.equal(h.changed(),0);
    ai().props.onRegistered(h.project,h.project.layerAssets[3].id);assert.equal(h.changed(),0,'a background is refused as table graphics');
    ai().props.onRegistered(h.project,'10000000-0000-4000-8000-0000000000ff');assert.equal(h.changed(),0,'an id missing from the returned project is refused');
    ai().props.onRegistered(h.project,h.project.layerAssets[0].id);assert.equal(h.changed(),1,'the Roulette table is accepted');
    ai().props.onBusyChange(true);
    assert.equal(nodes(h.render(),node=>node.type===h.LayerLibrary)[0].props.disabled,true,'a running AI request blocks upload, Ersätt and Ta bort');
    ai().props.onBusyChange(false);
  } finally{h.close();}
});

test('material card shows loading, failed media and a retry while keeping the exact file identity',async()=>{
  const h=await harness();try{
    const asset=h.project.layerAssets[0],original=structuredClone(asset);
    let tree=h.card(asset),img=nodes(tree,node=>node.type==='img')[0];
    assert.equal(img.props.src,'/studio/api/layer-assets/'+asset.id);
    assert.match(text(tree),/Läser förhandsvisning/);
    img.props.onError();tree=h.card(asset);
    assert.match(text(tree),/Förhandsvisningen kunde inte läsas/);
    nodes(tree,node=>node.type==='button'&&text(node)==='Försök igen')[0].props.onClick();
    tree=h.card(asset);img=nodes(tree,node=>node.type==='img')[0];
    assert.equal(img.key,'1');assert.equal(img.props.src,'/studio/api/layer-assets/'+asset.id);
    img.props.onLoad();tree=h.card(asset);
    assert.doesNotMatch(text(tree),/Läser förhandsvisning|Förhandsvisningen kunde inte läsas/);
    // Var används and Tekniska detaljer are side panels (Sheet); Ersätt stays a dialog with its own action.
    const details=nodes(tree,node=>node.type===h.Sheet&&node.props.title==='Tekniska detaljer')[0];
    assert.equal(details.props.open,false,'technical details stay folded behind the ⋯ menu');
    assert.match(text(details),/PNG/);assert.match(text(details),new RegExp(asset.sha256));
    nodes(tree,node=>node.type===h.ActionMenu)[0].props.actions.find(action=>action.id==='details').onSelect();
    assert.equal(nodes(h.card(asset),node=>node.type===h.Sheet&&node.props.title==='Tekniska detaljer')[0].props.open,true);
    assert.deepEqual(asset,original,'presentation never rewrites media identity');
  }finally{h.close();}
});

test('video card waits for an explicit play with sound and lets the user recover from rejected playback',async()=>{
  const h=await harness();try{
    const asset={...h.project.layerAssets[3],contentType:'video/mp4',label:'Lounge_video'};
    let tree=h.card(asset),video=nodes(tree,node=>node.type==='video')[0],plays=0;
    const element={muted:true,play:async()=>{plays++;throw Error('blocked');}};
    video.props.ref.current=element;
    assert.equal(video.props.autoPlay,undefined);assert.equal(video.props.preload,'metadata');
    assert.equal(video.props.controls,false);assert.equal(plays,0);
    assert.equal(video.props.src,'/studio/api/layer-assets/'+asset.id+'#t=0.1');
    video.props.onLoadedData();tree=h.card(asset);
    const play=()=>nodes(tree,node=>node.type==='button'&&node.props['aria-label']==='Spela Lounge video med ljud')[0];
    assert.ok(play());play().props.onClick();await setImmediate();tree=h.card(asset);
    assert.equal(plays,1);assert.equal(element.muted,false);assert.match(text(tree),/Uppspelningen kunde inte starta/);
    element.play=async()=>{plays++;};play().props.onClick();await setImmediate();tree=h.card(asset);
    assert.equal(plays,2);assert.equal(nodes(tree,node=>node.type==='video')[0].props.controls,true);
    assert.doesNotMatch(text(tree),/Uppspelningen kunde inte starta/);
    nodes(tree,node=>node.type==='video')[0].props.onEnded();tree=h.card(asset);assert.ok(play());
  }finally{h.close();}
});

test('the material card offers Ta bort and Ersätt through the guarded actions and says why they wait',async()=>{
  const h=await harness();try{
    let deletes=0,replaced=[];const asset=h.project.layerAssets[0],actions={disabled:true,onDelete:()=>deletes++,onReplace:id=>replaced.push(id)};
    const entry=(tree,id)=>nodes(tree,node=>node.type===h.ActionMenu)[0].props.actions.find(action=>action.id===id);
    let tree=h.card(asset,actions);
    assert.equal(entry(tree,'trash'),undefined,'there is no trash entry');
    assert.ok(entry(tree,'delete').disabled,'a running change disables Ta bort and says why');assert.ok(entry(tree,'replace').disabled);
    actions.disabled=false;tree=h.card(asset,actions);assert.equal(entry(tree,'delete').disabled,undefined);
    entry(tree,'delete').onSelect();assert.equal(deletes,1,'Ta bort opens the dialog in the manager');
  }finally{h.close();}
});
test('the library is the same for every filter: no trash view, no restore',async()=>{
  const h=await harness();try{
    const tree=h.render(),manager=nodes(tree,node=>node.type===h.LayerAssetManager)[0];
    assert.equal(manager.props.view,undefined);assert.equal(h.props.trashOnly,undefined);
    assert.equal(nodes(tree,node=>node.type===h.LayerLibrary).length,1,'upload stays on the library');
  }finally{h.close();}
});

test('mounted material library follows alias context and keeps dealer and the chosen game\'s room while changing filters',async()=>{
  const live={id:'one',name:'Ett',operatorId:'north',compositionId:'lane-one',state:'live',published:true,game:'roulette'};
  const h=await harness('?tab=bordsgrafik&game=blackjack&dealer=dragan&room=one','table',[live,{...live,id:'bj',game:'blackjack'}]);try{
    const roulette=tree=>nodes(tree,node=>node.type==='button'&&node.props['aria-pressed']!==undefined&&text(node)==='Roulette')[0];
    roulette(h.render()).props.onClick();
    const query=new URLSearchParams(h.query());
    assert.equal(query.get('dealer'),'dragan');assert.equal(query.get('room'),'one','a known room of the chosen game follows');
    // A room of another game, an unknown room and several rooms never fold into one chosen room (the AI dialog would publish there).
    for(const search of ['?tab=bordsgrafik&game=blackjack&room=bj','?tab=bordsgrafik&game=blackjack&room=unknown','?tab=bordsgrafik&game=blackjack&room=one&room=bj']){
      h.navigate(search);roulette(h.render()).props.onClick();
      assert.deepEqual(new URLSearchParams(h.query()).getAll('room'),search.includes('room=one&')?['one']:[],search);
    }
    h.navigate('?tab=bordsgrafik&game=blackjack&dealer=dragan&room=one');roulette(h.render()).props.onClick();
    assert.equal(query.has('tab'),false,'Material has no tab');assert.equal(query.get('filter'),'bordsgrafik');assert.equal(query.get('game'),'roulette');
    assert.match(h.navigated.at(-1),/^\/admin\/material\?/);
    assert.deepEqual(h.visible(h.render()).map(asset=>asset.label),['Roulette board']);
    h.navigate('?tab=bakgrunder&game=roulette&dealer=astrid');h.props.role='background';
    assert.equal(nodes(h.render(),node=>node.type===h.LayerLibrary)[0].props.role,'background');
    assert.deepEqual(h.visible(h.render()).map(asset=>asset.label),['Shared background']);
    h.navigate('?tab=bordsgrafik&game=roulette&dealer=astrid');h.props.role='table';
    assert.deepEqual(h.visible(h.render()).map(asset=>asset.label),['Roulette board']);
  }finally{h.close();}
});

test('material previews are exclusive and pause on hidden workspace or document without restarting',async()=>{
  const h=await harness();let first=0,second=0;const a={pause:()=>first++},b={pause:()=>second++};
  try{
    h.render().props.onPlayCapture({target:a});h.render().props.onPlayCapture({target:b});
    assert.equal(first,1);assert.equal(second,0);
    h.props.visible=false;h.render();assert.ok(second>0);
    const count=second;h.props.visible=true;h.render();assert.ok(second>=count);
    h.render().props.onPlayCapture({target:a});h.hide(true);assert.ok(first>1);
    h.hide(false);assert.equal(a.play,undefined,'returning never requests playback');
  }finally{h.close();}
});

// "Skapa bord och bakgrund med AI för spelbordet" opens with the shared context keys (operator, room),
// which the Scenes tabs keep: the dialog still offers that spelbord after a switch to Bakgrunder.
test('the AI dialog takes its spelbord from the shared room key, which survives the tabs',async()=>{
  const live={id:'one',name:'Bord ett',operatorId:'north',compositionId:'lane-one',state:'live',published:true,game:'blackjack'};
  const rooms=[live,{...live,id:'two',name:'Roulette',game:'roulette'},{...live,id:'paused',state:'paused'}];
  const dialogRoom=async(search,role='table')=>{const h=await harness(search,role,rooms);try{const aside=nodes(h.render(),node=>node.type===h.LayerLibrary)[0].props.aside;const room=nodes(aside,node=>node.type===h.AiBackgroundDialog)[0].props.room;return room&&{...room};}finally{h.close();}};
  for (const role of ['table','background']) {
    assert.deepEqual(await dialogRoom(`?tab=${role==='table'?'bordsgrafik':'bakgrunder'}&game=blackjack&operator=north&room=one`,role),
      {id:'one',name:'Bord ett',operatorId:'north',compositionId:'lane-one'},role);
  }
  for (const search of ['?tab=bordsgrafik&room=one&room=paused','?tab=bordsgrafik&room=two','?tab=bordsgrafik&room=paused','?tab=bordsgrafik&spelbord=one'])
    assert.equal(await dialogRoom(search),null,search);
});


test('material usage links use exact environment identities, keep the game and leave archived environments read-only',async()=>{
  const h=await harness();try{
    const asset=h.project.layerAssets[0],lane=defaultPresentationLane(h.project.dealers[0].id);
    lane.layers.table={default:asset.id,allowed:[asset.id]};
    h.project.lanes=[{...structuredClone(lane),id:'same-name-a',label:'Samma namn'},{...structuredClone(lane),id:'same-name-b',label:'Samma namn'}];
    h.project.dealerTrash=[{compositions:[{...structuredClone(lane),id:'archived-scene',label:'Äldre miljö'}]}];
    let tree=h.card(asset);
    nodes(tree,node=>node.type===h.ActionMenu)[0].props.actions.find(action=>action.id==='uses').onSelect();
    tree=h.card(asset);
    const dialog=nodes(tree,node=>node.type===h.Sheet&&node.props.open)[0],links=nodes(dialog,node=>node.type==='a');
    assert.deepEqual(links.map(link=>link.props.href),['same-name-a','same-name-b'].map(id=>environmentHref(id,{game:'roulette'})+'#lager'));
    assert.match(text(dialog),/Arkiverad miljö/);assert.equal(links.some(link=>link.props.href.includes('archived-scene')),false);
    assert.equal(nodes(tree,node=>node.type===h.ActionMenu)[0].props.actions.some(action=>action.id==='rename'),false,'no action claims an unsupported rename');
    assert.equal(h.changed(),0,'opening a replacement editor never replaces or saves material');
  }finally{h.close();}
});

test('Ersätt names the environments, tables and companies the server checked and confirms only that plan',async()=>{
  const h=await harness();try{
    const asset=h.project.layerAssets[0],lane={...defaultPresentationLane(h.project.dealers[0].id),id:'scene-a',label:'Miljö A'};
    h.project.lanes=[lane];let confirmed=0;
    const manager=nodes(h.render(),node=>node.type===h.LayerAssetManager)[0];
    const plan={impact:{archived:false,label:asset.label,replacement:{id:'other',label:'Annan filt'},compositions:[{id:lane.id,label:lane.label}],rooms:[{id:'room-a',name:'Bord A',operatorId:'company-a'}],operators:[{id:'company-a',name:'Bolag A'}]},busy:false,onConfirm:()=>confirmed++,onCancel(){},replacementControl:null};
    const dialog=manager.props.renderPlan(plan);
    assert.equal(dialog.props.confirmLabel,'Ersätt');assert.equal(dialog.props.danger,false);assert.notEqual(dialog.props.confirmDisabled,true);
    assert.match(dialog.props.description,/Annan filt/);assert.match(dialog.props.description,/Originalet finns kvar/);
    assert.ok(dialog.props.consequences.some(value=>value.includes('Bord A · Bolag A')));assert.ok(dialog.props.consequences.some(value=>value.includes('Miljö A')));
    assert.equal(confirmed,0);assert.equal(h.changed(),0);
    dialog.props.onConfirm();assert.equal(confirmed,1);
  }finally{h.close();}
});

// The kit's library card (AssetCard), as for the measured (V3) files: thumbnail, title, the file's facts in mono, the
// Äldre (V2) mark and status, "används av" and the ⋯ menu; the game switch uses the kit's 40 px chips.
test('the older material card is the kit\'s library card and the game switch is a pair of kit chips',async()=>{
  const h=await harness();try{
    const asset=h.project.layerAssets[0],lane=defaultPresentationLane(h.project.dealers[0].id);
    lane.layers.table={default:asset.id,allowed:[asset.id]};h.project.lanes=[{...lane,id:'scene-a',label:'Miljö A'}];
    const tree=h.card(asset);
    const card=nodes(tree,node=>node.type===h.AssetCard)[0];
    assert.equal(card.props.standard,'v2','the older upload is marked Äldre (V2)');assert.match(card.props.meta,/^PNG · 1920 × 1080 · /);
    assert.equal(card.props.usedBy,'Används av Miljö A');
    assert.equal(nodes(tree,node=>node.type===h.ActionMenu).length,1);
    assert.equal(nodes(tree,node=>node.type===h.Dialog).length,1,'only Ersätt is a dialog');assert.equal(nodes(tree,node=>node.type===h.Sheet).length,2);
    const pill=label=>nodes(h.render(),node=>node.type==='button'&&node.props['aria-pressed']!==undefined&&text(node)===label)[0];
    assert.match(pill('Roulette').props.className,/chip selected/);assert.doesNotMatch(pill('Blackjack').props.className,/selected/);
  }finally{h.close();}
});