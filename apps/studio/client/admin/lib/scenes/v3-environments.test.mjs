import test from 'node:test';
import assert from 'node:assert/strict';
import {MEDIA_STANDARD_V3} from '../../../../../../packages/presentation/contracts/media-standard-v3.mjs';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import * as sceneStill from '../../../../../../packages/presentation/runtime/scene-still.mjs';
import * as v3Module from './v3-environments.mjs';
import {V3_STATUS,dealerEnvironmentHref,laneVersionMatch,v3Environments,v3Materials,versionChecks,versionCover,versionName} from './v3-environments.mjs';

// Miljöer and Material read each dealer's Dealer Studio state (GET /api/forge/<dealer>/studio); these are the rows they show.
const sha=letter=>letter.repeat(64);
const file=(id,role,letter,extra={})=>({kind:'studio-material',id,role,label:id,pathname:'x/'+id,sha256:sha(letter),size:100,contentType:'image/png',width:1920,height:1080,createdAt:1,requestHash:sha('0'),manifest:null,...extra});
const manifest=(kind,material,extra={})=>({schemaVersion:1,standard:MEDIA_STANDARD_V3,kind,assetVersion:kind+'-1',sha256:material.sha256,size:material.size,contentType:material.contentType,
  width:material.width,height:material.height,binding:{sceneCanvas:{width:1920,height:1080}},...extra});
function version(id,sequence,{background,table,chair,manifests={}}={}){
  return {id,standardVersion:3,sequence,title:'Version '+id,description:'',createdAt:sequence,requestHash:sha('0'),source:null,framing:{fit:'contain',zoom:1,x:0,y:0},
    background:background??null,table:table??null,chair:chair??null,manifests};
}

test('a version is as measured as its worst part: one deviation is a deviation, an unbound part is not verified',()=>{
  const background=file('bg','background','a');
  const matching=version('ok',1,{background,manifests:{background:manifest('background',background)}});
  const checked=versionChecks(matching);
  assert.equal(checked.parts.find(part=>part.part==='background').status,'passed','bytes that match the manifest are measured');
  assert.equal(checked.parts.find(part=>part.part==='source').status,'unverified','a version without a dealer source is not verified');
  assert.equal(checked.status,'unverified');
  const deviating=version('bad',2,{background,manifests:{background:{...manifest('background',background),width:1280}}});
  assert.equal(versionChecks(deviating).status,'failed');
  assert.match(versionChecks(deviating).parts.find(part=>part.part==='background').details.join(' '),/width avviker/);
  assert.deepEqual(Object.values(V3_STATUS).map(row=>row.label),['Uppmätt','Avvikelse','Ej verifierad']);
});

test('environments list each dealer\'s versions newest first and open the dealer\'s Miljö tab with the version selected',()=>{
  const states=[{dealer:{id:'nora',label:'Nora'},revision:3,versions:[version('a',1),version('b',2)],materials:[]},{dealer:{id:'kim',label:'Kim'},revision:1,versions:[version('c',1)],materials:[]}];
  const rows=v3Environments(states);
  assert.deepEqual(rows.map(row=>[row.dealerLabel,row.id,row.sequence]),[['Nora','b',2],['Nora','a',1],['Kim','c',1]]);
  assert.equal(rows[0].href,'/admin/dealers/nora?flik=miljo&version=b');
  assert.equal(dealerEnvironmentHref('a b'),'/admin/dealers/a%20b?flik=miljo');
  assert.deepEqual(v3Environments([]),[]);
});

test('measured material is the V3 intake only, per role, with the versions that use it',()=>{
  const chair=file('chair-1','chair','c'),table=file('table-1','table','b',{manifest:{}});
  const older={schemaVersion:1,id:'legacy',role:'table',label:'legacy',sha256:sha('d'),size:1,contentType:'image/png',pathname:'y',width:1,height:1};
  const states=[{dealer:{id:'nora',label:'Nora'},revision:2,versions:[version('v1',1,{table,chair}),version('v2',2,{chair})],materials:[older,table,chair]}];
  const tables=v3Materials(states,'table');
  assert.deepEqual(tables.map(row=>[row.id,row.dealerLabel,row.manifest,row.uses.map(use=>use.id)]),[['table-1','Nora',true,['v1']]],'the older layer asset the dealer state also lists is not measured');
  assert.equal(tables[0].url,'/api/forge/nora/studio/materials/table-1');
  assert.deepEqual(v3Materials(states,'chair')[0].uses.map(use=>use.id),['v1','v2']);
  assert.deepEqual(v3Materials(states,'background'),[]);
});

test('an older environment opened from a version names where it departs from the measured files',()=>{
  const background=file('bg','background','a'),table=file('tb','table','b');
  const asset=(id,role,letter)=>({schemaVersion:1,id,role,label:id+' (V2)',sha256:sha(letter),size:1,contentType:'image/png',pathname:'z',width:1,height:1});
  const assets=[asset('same-bg','background','a'),asset('other-table','table','e')];
  const lane={layers:{background:{default:'same-bg',allowed:['same-bg']},table:{default:'other-table',allowed:['other-table']},dealer:{default:'nora',allowed:['nora']}}};
  const parts=laneVersionMatch(lane,assets,version('v',1,{background,table,chair:file('ch','chair','c')}));
  assert.deepEqual(parts.map(part=>[part.part,part.state]),[['background','same'],['table','different'],['chair','not-in-v2']]);
  const bare=laneVersionMatch({layers:{background:{default:null},table:{default:null}}},assets,version('v',1,{background}));
  assert.deepEqual(bare.map(part=>part.state),['unset','missing','missing']);
});

test('a version card names the version without the content hash its title ends with',()=>{
  assert.deepEqual(versionName('Kevin V3 · stabil vila · b511e4f6'),{name:'Kevin V3 · stabil vila',hash:'b511e4f6'});
  assert.deepEqual(versionName('Kevin V3 · referens e7494e33'),{name:'Kevin V3 · referens',hash:'e7494e33'});
  for(const title of ['Vera · olivbord · lounge möblerad v2','Vera · Lounge (vila)','Kevin 2026','Facade decade','b511e4f6'])
    assert.deepEqual(versionName(title),{name:title,hash:''},title+' keeps its name');
});

test('a version card draws its background and table graphics as the older cards do, the table at its measured binding',()=>{
  const background=file('bg','background','a'),table=file('tb','table','b',{width:800,height:200});
  const measured=version('v1',1,{background,table,manifests:{table:manifest('table',table,{binding:{sceneCanvas:{width:1920,height:1080},transform:[1,0,0,1,560,700]}})}});
  const cover=versionCover('nora',measured);
  assert.equal(cover.background.url,'/api/forge/nora/studio/v1/background/preview','read through the version, as Dealer Studio does, at card size');
  assert.deepEqual(cover.background.style,{left:'0%',top:'0%',width:'100%',height:'100%'},'a 16:9 background fills the frame');
  assert.deepEqual(cover.table.measured,{canvas:[1920,1080],transform:[1,0,0,1,560,700]});assert.equal(cover.table.style,null);
  assert.equal(cover.caption,null);
  // Without a binding the table sits where the compositor puts it by default, as on an older environment's card.
  const loose=versionCover('nora',version('v2',2,{table}));
  assert.equal(loose.table.measured,null);assert.ok(loose.table.style&&parseFloat(loose.table.style.width)>0);
  assert.equal(loose.background,null);assert.equal(loose.caption,'Ingen bakgrund vald');
  const video=versionCover('nora',version('v3',3,{background:file('bgv','background','c',{contentType:'video/mp4'})}));
  assert.equal(video.background,null);assert.equal(video.caption,'Bakgrunden är en video');
});

// The real card (v3-environments.tsx) with the real kit and card frame (scene-cover.tsx), rendered on the server.
function renderCard(row){
  const require=createRequire(import.meta.url),React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{transformSync}=require('esbuild');
  const h=React.createElement;
  const compile=(url,resolve)=>{const module={exports:{}};runInNewContext(transformSync(readFileSync(url,'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code,
    {module,exports:module.exports,URLSearchParams,URL,require:resolve});return module.exports;};
  const navigation={__esModule:true,default:({href,children,className,role})=>h('a',{href,className,role},children),navigate(){},usePathname:()=>'/admin/scenes',useSearchParams:()=>new URLSearchParams()};
  const ui={},base=name=>name==='react'||name.startsWith('react/')||!name.startsWith('.')?require(name):name.endsWith('runtime/navigation')?navigation:name.endsWith('lib/admin-navigation')?{}:null;
  const uiRequire=name=>base(name)??(ui[name]??=compile(new URL('../../components/ui/'+name.slice(2)+'.tsx',import.meta.url),uiRequire));
  const component=compile(new URL('../../components/studio/v3-environments.tsx',import.meta.url),name=>name.startsWith('../ui/')?uiRequire('./'+name.slice(6))
    :name==='../../lib/scenes/v3-environments.mjs'?v3Module:name.endsWith('lib/lab-url.mjs')?{labUrl:value=>'/studio'+value}
    :name==='./dealer-identity-portrait'?{DealerFaces:({dealers})=>h('span',{'data-dealers':dealers.map(row=>row.id+':'+row.label).join(',')})}
    :name==='./scene-cover'?compile(new URL('../../components/studio/scene-cover.tsx',import.meta.url),inner=>inner.endsWith('scene-still.mjs')?sceneStill:require(inner))
    :base(name)??assert.fail('Unexpected import '+name));
  return renderToStaticMarkup(h(component.V3EnvironmentCard,{row}));
}

test('a measured version is a card like an older environment: picture, name, whole chips, the dealer and the hash on a quiet line',()=>{
  const background=file('bg','background','a'),table=file('tb','table','b');
  const saved={...version('v1',2,{background,table,manifests:{table:manifest('table',table,{binding:{sceneCanvas:{width:1920,height:1080},transform:[.5,0,0,.5,480,600]}})}}),title:'Kevin V3 · stabil vila · b511e4f6'};
  const [row]=v3Environments([{dealer:{id:'kevin',label:'Kevin V3'},revision:1,versions:[saved],materials:[]}]);
  const html=renderCard(row);
  assert.match(html,/href="\/admin\/dealers\/kevin\?flik=miljo&amp;version=v1"/);
  assert.match(html,/<img src="\/studio\/api\/forge\/kevin\/studio\/v1\/background\/preview"[^>]*loading="lazy"[^>]*decoding="async"[^>]*data-cover="background"/);
  assert.match(html,/data-cover="table"[^>]*viewBox="0 0 1920 1080"/);assert.match(html,/transform="matrix\(0.5 0 0 0.5 480 600\)"/);
  assert.match(html,/title="Kevin V3 · stabil vila · b511e4f6">Kevin V3 · stabil vila<\/span>/,'the name drops the hash; the tooltip keeps the whole title');
  assert.match(html,/>Kandidat</);assert.match(html,/>Kontroll: (<!-- -->)?Ej verifierad</);
  assert.match(html,/data-dealers="kevin:Kevin V3"/);
  assert.match(html,/>Version (<!-- -->)?2(<!-- -->)? · b511e4f6</);
  assert.doesNotMatch(html,/Används av/,'a version is a candidate: no spelbord uses it');
  // Without a background the card says so, in the frame the older environments use.
  const [bare]=v3Environments([{dealer:{id:'vera',label:'Vera'},revision:1,versions:[{...version('v2',1),title:'Vera · Lounge (vila)'}],materials:[]}]);
  const empty=renderCard(bare);
  assert.match(empty,/Ingen bakgrund vald/);assert.match(empty,/>Vera · Lounge \(vila\)</);assert.match(empty,/>Version (<!-- -->)?1<\/span>/);
});
