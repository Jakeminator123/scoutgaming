import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import {setImmediate as tick} from 'node:timers/promises';
import * as adminNavigation from '../../../../../../packages/navigation/admin-navigation.mjs';
import * as studioModel from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import * as compositionSettings from '../../../../../../packages/presentation/contracts/composition-settings.mjs';
import * as anchors from '../../../../../../packages/presentation/runtime/composition-anchors.mjs';
import * as overlayLayout from '../../../../../../packages/presentation/runtime/game-overlay-layout.mjs';
import * as filmedProfiles from '../../../../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import * as cardView from '../../../../../../packages/presentation/contracts/card-view.mjs';
import {layerAssetPath} from '../../../../../../packages/presentation/contracts/layer-asset-contract.mjs';
import * as environmentWorkspace from '../environment-workspace.mjs';
import {compositionUses} from '../connected-studio.mjs';

// The saved baseline of Lager och placering on the Miljöer path (ported from the clip map's old layers panel):
// the real draft hook (environment-workspace.tsx: save, 409, compare → rebaseProjectDraft → setBase), the real
// environment editor, the real StudioCompositionPanel (savedValue from savedProject) and the real placement editor
// (Återställ sparade landningar/insatser). The server is a stub; leaves with their own reads are stubbed.
const require=createRequire(import.meta.url),React=require('react'),{transformSync}=require('esbuild');
const h=React.createElement;

function createHooks(){
  const slots=[],effects=[],cleanups=[];let cursor=0;
  const changed=(before,next)=>!before||!next||next.length!==before.length||next.some((dep,i)=>!Object.is(dep,before[i]));
  const hooks={...React,
    useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],next=>{slots[i]=typeof next==='function'?next(slots[i]):next;}];},
    useRef(initial){return slots[cursor++]??={current:initial};},
    useMemo(factory,deps){const i=cursor++;if(!slots[i]||changed(slots[i].deps,deps))slots[i]={deps,value:factory()};return slots[i].value;},
    useCallback(fn,deps){return hooks.useMemo(()=>fn,deps);},
    useEffect(effect,deps){const i=cursor++;if(!slots[i]||changed(slots[i].deps,deps)){slots[i]={deps};effects.push(()=>{cleanups[i]?.();cleanups[i]=effect();});}},
    useLayoutEffect(effect,deps){hooks.useEffect(effect,deps);},
    useId(){const i=cursor++;return slots[i]??='id'+i;}};
  return {hooks,reset:()=>{cursor=0;},flush(){for(const effect of effects.splice(0))effect();},cleanup(){for(const cleanup of cleanups)cleanup?.();}};
}
// Depth-first expansion of function components; host elements keep their props so buttons can be found and clicked.
const expand=node=>Array.isArray(node)?node.map(expand):!node||typeof node!=='object'?node
  :typeof node.type==='function'?expand(node.type(node.props))
  :node.props&&'children' in node.props?{...node,props:{...node.props,children:expand(node.props.children)}}:node;
const nodes=(node,predicate)=>Array.isArray(node)?node.flatMap(child=>nodes(child,predicate)):!node||typeof node!=='object'?[]:[...(predicate(node)?[node]:[]),...nodes(node.props?.children,predicate)];
const text=node=>typeof node==='string'||typeof node==='number'?String(node):Array.isArray(node)?node.map(text).join(''):node?.props?text(node.props.children):'';

const sceneGeometry=project=>project.lanes[0].composition.blackjackTables[0];
function movedGeometry(source,offset){
  const next=structuredClone(source);
  for(const layout of ['mobile','desktop']){
    const value=next[layout];value.dealer={x:.2+offset,y:.1+offset};value.cardWidth=.05+offset/10;
    value.seats.forEach((seat,i)=>{seat.card={x:.1+i*.1,y:.2+offset};seat.bet={x:.15+i*.1,y:.4+offset};});
    value.anchors={cards:{target:'dealer',rect:{x:offset,y:offset,width:1,height:1}},bets:{target:'scene',rect:{x:-offset,y:offset,width:1,height:1}}};
    value.betMode='under-cards';
  }
  return next;
}
function geometryGroup(value,group){
  return group==='cards'?{dealer:value.dealer,width:value.cardWidth,points:value.seats.map(seat=>seat.card),anchor:value.anchors?.cards}
    :{points:value.seats.map(seat=>seat.bet),mode:value.betMode,anchor:value.anchors?.bets};
}

async function mount(){
  const {hooks,reset,flush,cleanup}=createHooks();
  const table={schemaVersion:1,id:'00000000-0000-4000-8000-000000000002',role:'table',game:'blackjack',label:'Oak',sha256:'a'.repeat(64),size:1024,contentType:'image/png',width:1672,height:941};
  const project=studioModel.addDealer(studioModel.createSeedProject(),'nora','Nora');
  project.lanes=['scene-a','scene-b'].map(id=>({...studioModel.defaultPresentationLane('astrid'),id,label:id}));
  project.layerAssets=[{...table,pathname:layerAssetPath(table)}];
  for(const lane of project.lanes){lane.layers.table={enabled:true,default:table.id,allowed:[table.id]};lane.composition={...compositionSettings.defaultCompositionSettings(),blackjackTables:[compositionSettings.defaultBlackjackTableGeometry(table.id)]};}
  studioModel.validateProject(project);
  const catalog={source:'registered',administration:{operators:[{id:'a',name:'A',slug:'a',status:'active',archivedAt:null}],
    rooms:[{id:'room-a',name:'Bord A',operatorId:'a',compositionId:'scene-a',state:'live',game:'blackjack',published:true}],dealers:[{id:'astrid'},{id:'nora'}]}};
  const server={project,inventory:{videos:[]},catalog},saveAttempts=[];
  const client={load:async()=>structuredClone(server),save:async next=>{
    saveAttempts.push(structuredClone(next));
    if(next.revision!==server.project.revision)throw new Error('En annan ändring har sparats. Ditt utkast finns kvar; läs in den nya revisionen innan du sparar igen.');
    server.project=structuredClone({...next,revision:'fixture.scene.saved'});return structuredClone(server.project);}};
  const context={structuredClone,URL,URLSearchParams,AbortController,setTimeout,clearTimeout,console,confirm:()=>true,
    window:{addEventListener(){},removeEventListener(){}},ResizeObserver:class{observe(){}disconnect(){}unobserve(){}}};
  const compile=(url,resolve)=>{const module={exports:{}};runInNewContext(transformSync(readFileSync(url,'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code,{...context,module,exports:module.exports,require:resolve});return module.exports;};
  const nil=new Proxy({},{get:(_,key)=>key==='__esModule'?true:()=>null});
  const common=name=>name==='react'?hooks:name==='react/jsx-runtime'?require(name):name==='lucide-react'?nil:name.endsWith('.css')?{}:null;
  const studio=name=>new URL('../../components/studio/'+name,import.meta.url);
  // The real placement editor, as its own test mounts it.
  const editorUrl=new URL('../../../../components/blackjack-scene-placement-editor.tsx',import.meta.url),editorRequire=createRequire(editorUrl);
  const placement=compile(editorUrl,name=>common(name)??(name.includes('composition-settings')?compositionSettings:name.includes('composition-anchors')?anchors
    :name.includes('game-overlay-layout')?overlayLayout:name.includes('filmed-profiles/registry')?filmedProfiles:name.includes('card-view')?cardView:editorRequire(name)));
  let editorProps=null;
  const RealEditor=placement.BlackjackScenePlacementEditor,Editor=props=>{editorProps=props;return RealEditor(props);};
  const panelUrl=studio('studio-composition-panel.tsx'),panelRequire=createRequire(panelUrl);
  const panel=compile(panelUrl,name=>common(name)??(name.endsWith('studio-model.mjs')?studioModel:name.endsWith('composition-settings.mjs')?compositionSettings
    :name.endsWith('/blackjack-scene-placement-editor')?{BlackjackScenePlacementEditor:Editor}
    :name.endsWith('scene-preview-media.mjs')?{useScenePreviewMedia:({project,lane,dealerId})=>{const tableAsset=lane?project.layerAssets?.find(asset=>asset.id===lane.layers.table.default):undefined;
      return {dealerId,backgroundId:lane?.layers.background.default??null,backgroundBases:[],tables:tableAsset?[tableAsset]:[],tableAsset,video:null,media:()=>null};}}
    :name.endsWith('connected-studio.mjs')?{}:name.endsWith('dealer-compositing.mjs')||name.endsWith('dealer-directory.mjs')?panelRequire(name):nil));
  const hookUrl=studio('environment-workspace.tsx'),hookRequire=createRequire(hookUrl);
  const workspace=compile(hookUrl,name=>common(name)??(name.endsWith('connected-studio.mjs')?{createStudioClient:()=>client}:name.endsWith('environment-workspace.mjs')?environmentWorkspace
    :name.endsWith('studio-model.mjs')?studioModel:hookRequire(name)));
  const kit={Badge:()=>null,Button:({children,variant,...rest})=>h('button',rest,children),Card:({title,aside,children})=>h('section',null,aside,children),Loading:()=>null,buttonVariants:()=>'',plural:(count,one,many)=>`${count} ${count===1?one:many}`};
  const hub={HubPage:({actions,chip,children})=>h('section',null,actions,chip,children),Empty:()=>null,Note:({children})=>h('p',null,children)};
  const navigation={__esModule:true,default:({children})=>h('a',null,children),navigate(){}};
  const editor=compile(studio('environment-editor.tsx'),name=>common(name)??(name.endsWith('runtime/navigation')?navigation:name==='../ui/hub'?hub:name==='../ui/kit'?kit:name==='../ui/form'?nil
    :name==='../../lib/admin-navigation'?adminNavigation:name.endsWith('connected-studio.mjs')?{compositionUses}:name.endsWith('environment-workspace.mjs')?environmentWorkspace
    :name==='./studio-composition-panel'?panel:name==='./room-settings-warning'?{RoomSettingsWarning:()=>null,roomPreparing:()=>false}:nil));
  let current=null,tree=null;
  const Root=()=>{current=workspace.useEnvironmentWorkspace({active:true,refreshKey:'0',onChanged(){}});
    return h(editor.EnvironmentEditor,{workspace:current,laneId:'scene-a',game:'blackjack',visible:true,blocked:false,onChanged(){}});};
  const render=()=>{reset();editorProps=null;tree=expand(h(Root));return tree;};
  const settle=async()=>{for(let i=0;i<8;i++){render();flush();await tick();}};
  const button=label=>{const match=nodes(tree,node=>node.type==='button'&&text(node)===label);assert.equal(match.length,1,'one button labelled '+label);return match[0];};
  const click=async label=>{render();button(label).props.onClick();await settle();};
  await settle();
  assert.equal(current.status,'ready','the fixture project loads');
  return {ws:()=>current,server,saveAttempts,click,editor:()=>editorProps,
    async edit(geometry){render();assert.equal(editorProps.disabled,false,'the placement editor is unlocked');editorProps.onChange(structuredClone(geometry));await settle();},
    unmount:cleanup};
}

test('Miljöer: reset uses the compared server baseline while preserving the rebased draft',async()=>{
  const m=await mount();try{
    const saved=sceneGeometry(m.ws().base),revision=m.ws().base.revision;
    await m.click('Redigera gemensam miljö');
    const draft=movedGeometry(saved,.1);await m.edit(draft);
    assert.deepEqual(sceneGeometry(m.ws().data.project),draft);assert.equal(m.ws().dirty,true);
    const remote=structuredClone(m.server.project);remote.revision='fixture.scene.remote';remote.lanes[0].composition.blackjackTables=[movedGeometry(saved,.2)];m.server.project=remote;
    await m.click('Spara utkast');
    assert.equal(m.saveAttempts.length,1,'one click sends the draft directly');assert.notEqual(m.saveAttempts[0].revision,remote.revision);
    assert.equal(m.ws().data.project.revision,revision,'a rejected save must not advance the draft revision');
    assert.deepEqual(sceneGeometry(m.ws().data.project),draft,'a rejected save retains the local geometry');
    assert.equal(m.ws().stale,true,'the 409 offers Jämför senaste revision');
    await m.click('Jämför senaste revision');
    assert.equal(m.ws().base.revision,remote.revision,'compare hands the server baseline to the editor');
    assert.deepEqual(sceneGeometry(m.ws().data.project),draft,'conflicting local points remain in the draft');
    await m.click('Desktop');
    assert.deepEqual(m.editor().savedValue,sceneGeometry(remote),'savedValue comes from the compared baseline, not the first load');
    assert.deepEqual(m.editor().value,draft);
    await m.click('Återställ sparade landningar');
    const actual=sceneGeometry(m.ws().data.project);
    assert.deepEqual(geometryGroup(actual.desktop,'cards'),geometryGroup(sceneGeometry(remote).desktop,'cards'),'reset returns the compared baseline');
    assert.deepEqual(geometryGroup(actual.desktop,'bets'),geometryGroup(draft.desktop,'bets'),'the other group keeps the draft');
    assert.deepEqual(actual.mobile,draft.mobile,'the other format keeps the draft');
  }finally{m.unmount();}
});

for(const layout of ['mobile','desktop'])for(const group of ['cards','bets'])test(`Miljöer: reset uses the saved ${layout} ${group} through retained drafts and a later save`,async()=>{
  const m=await mount();try{
    const saved=sceneGeometry(m.ws().base);
    await m.click('Redigera gemensam miljö');await m.click(layout==='mobile'?'Mobil':'Desktop');
    const draftC=movedGeometry(saved,.2);await m.edit(draftC);
    const reset=group==='cards'?'Återställ sparade landningar':'Återställ sparade insatser',otherGroup=group==='cards'?'bets':'cards',otherLayout=layout==='mobile'?'desktop':'mobile';
    await m.click(reset);let actual=sceneGeometry(m.ws().data.project);
    assert.deepEqual(geometryGroup(actual[layout],group),geometryGroup(saved[layout],group),'reset returns the saved baseline');
    assert.deepEqual(geometryGroup(actual[layout],otherGroup),geometryGroup(draftC[layout],otherGroup),'the other group keeps the draft');
    assert.deepEqual(actual[otherLayout],draftC[otherLayout],'the other format keeps the draft');
    await m.edit(movedGeometry(saved,.25));await m.click('Spara utkast');
    assert.equal(m.ws().base.revision,'fixture.scene.saved','a successful save becomes the baseline');assert.equal(m.ws().dirty,false);
    const newlySaved=sceneGeometry(m.ws().base);
    const draftD=movedGeometry(saved,.3);await m.edit(draftD);await m.click(reset);
    actual=sceneGeometry(m.ws().data.project);
    assert.deepEqual(geometryGroup(actual[layout],group),geometryGroup(newlySaved[layout],group),'a successful save advances the reset baseline');
    assert.deepEqual(geometryGroup(actual[layout],otherGroup),geometryGroup(draftD[layout],otherGroup));assert.deepEqual(actual[otherLayout],draftD[otherLayout]);
  }finally{m.unmount();}
});
