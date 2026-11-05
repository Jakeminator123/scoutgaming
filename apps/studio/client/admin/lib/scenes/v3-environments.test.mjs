import test from 'node:test';
import assert from 'node:assert/strict';
import {MEDIA_STANDARD_V3} from '../../../../../../packages/presentation/contracts/media-standard-v3.mjs';
import {V3_STATUS,dealerEnvironmentHref,laneVersionMatch,v3Environments,v3Materials,versionChecks} from './v3-environments.mjs';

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
