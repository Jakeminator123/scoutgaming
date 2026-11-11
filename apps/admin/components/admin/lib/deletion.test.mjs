import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import * as deletion from './deletion.mjs';

const {createDeletionClient,deletionApplyRequest,deletionCheckRequest,deletionMessage,deletionView}=deletion;
const token='a'.repeat(64),other='b'.repeat(64),sha256='c'.repeat(64);
const keeps=['journal','ledger','publicationHistory'];

// A fetch that answers each path from a queue and records exactly what was sent.
function server(answers){
  const sent=[];
  const fetchImpl=async(path,init)=>{
    sent.push({path,body:JSON.parse(init.body)});
    const answer=answers.shift();
    if(!answer)throw Error('no answer for '+path);
    return {ok:answer.status===undefined||answer.status<400,status:answer.status??200,json:async()=>answer.body};
  };
  return {sent,client:createDeletionClient({fetchImpl})};
}
const room={id:'bord-1',operatorId:'nordic'};
const roomCheck=(extra={})=>({kind:'room',id:'bord-1',operatorId:'nordic',name:'Bord 1',allowed:true,requires:[],keeps,token,
  affects:{operators:[{id:'nordic',name:'Nordic'}],rooms:[{id:'bord-1',name:'Bord 1',operatorId:'nordic',state:'live',published:true}],
    versions:[{operatorId:'nordic',packageRevision:7}],compositions:[]},removes:{room:true},...extra});

test('the dialog shows the consequence: tables, companies, versions, what is never deleted and that files go later',()=>{
  const view=deletionView('room',roomCheck(),{target:room});
  assert.deepEqual(view.sections.map(row=>row.label),['Spelbord','Bolag','Publiceringar']);
  assert.deepEqual(view.sections[0].items,['Bord 1 · Nordic · öppet · publicerat']);
  assert.match(view.sections[0].note,/tas bort ur bolagets nästa publicering/);
  assert.deepEqual(view.sections[2].items,['Nordic, publicering 7']);
  assert.equal(view.keepsText,'Raderas aldrig: journalen, ledgern (saldon och spelomgångar) och publiceringshistoriken.');
  assert.equal(view.ready,true);assert.match(view.summary,/går inte att ångra/);
  const material=deletionView('material',{kind:'material',id:'m1',name:'Filt',allowed:true,requires:[],keeps,planHash:token,cleanupPending:true,
    affects:{compositions:[{id:'lane-1',name:'Salong'}],operators:[{id:'nordic',name:'Nordic'}],rooms:[],versions:[{operatorId:'nordic',packageRevision:3}],coverage:'complete'}});
  assert.ok(material.sections.some(row=>row.label==='Scener'&&row.items[0]==='Salong'));
  assert.match(material.sections.find(row=>row.label==='Publiceringar').note,/historik och ändras inte/);
  assert.equal(material.cleanupPending,true);assert.match(material.cleanupText,/raderas senare/);
  const company=deletionView('operator',{kind:'operator',id:'nordic',name:'Nordic',allowed:true,requires:[],keeps,token,
    affects:{operators:[{id:'nordic',name:'Nordic'}],rooms:[],versions:[],publishedVersions:4,players:12,apiKeys:[{id:'k1',name:'Prod'}],materials:0,coverage:'incomplete'}},{target:{id:'nordic'}});
  assert.deepEqual(company.sections.find(row=>row.label==='Finns kvar som historik').items,['4 publiceringar','12 spelare med saldo och historik','1 API-nyckel: Prod']);
  assert.match(company.coverage,/ofullständig/);
  assert.equal(deletionView('room',null,{target:room}).ready,false,'nothing is ready before the server answered');
});

test('Bekräfta sends the token of the check it confirms, for every kind',async()=>{
  const {sent,client}=server([{body:roomCheck()},{body:{ok:true,deleted:{kind:'room',id:'bord-1',operatorId:'nordic',name:'Bord 1'},keeps}}]);
  const check=await client.check('room',room);
  await client.remove('room',room,check);
  assert.deepEqual(sent.map(row=>row.path),['/admin-app/api/admin/resource-delete-check','/admin-app/api/admin/resource-delete']);
  assert.deepEqual(sent[0].body,{kind:'room',id:'bord-1',operatorId:'nordic'});
  assert.deepEqual(sent[1].body,{kind:'room',id:'bord-1',operatorId:'nordic',token});
  const dealer={dealerId:'paow',expectedRevision:'r1',active:true};
  assert.deepEqual(deletionApplyRequest('dealer',dealer,{id:'paow',allowed:true,requires:[],keeps,token}),
    {path:'/admin-app/api/dealers/delete',body:{dealerId:'paow',expectedRevision:'r1',impactToken:token}});
  const asset={id:'m1',pathname:'backgrounds/m1.png',sha256,size:2048,expectedRevision:'r2'};
  assert.deepEqual(deletionApplyRequest('material',asset,{id:'m1',allowed:true,requires:[],keeps,planHash:other}).body,{...asset,planHash:other});
  // A clip is bound by its revision and hash; the delete repeats exactly what was checked.
  const clip={id:'11111111-1111-4111-8111-111111111111',sha256,expectedRevision:'studio.clip.4'};
  assert.deepEqual(deletionApplyRequest('clip',clip,{id:clip.id,allowed:true,requires:[],keeps}),{path:'/admin-app/api/videos/delete',body:clip});
  // An old trash dealer has no token, and the server rejects one.
  assert.deepEqual(deletionApplyRequest('dealer',{...dealer,active:false},{id:'paow',allowed:true,requires:[],keeps}).body,{dealerId:'paow',expectedRevision:'r1'});
  assert.throws(()=>deletionApplyRequest('composition',{id:'lane-1'},{id:'lane-1',allowed:true,requires:[],keeps}),/Kontrollen saknas/);
});

test('a requirement blocks Bekräfta until a replacement is chosen, and the delete carries that replacement',async()=>{
  const dealer={dealerId:'paow',expectedRevision:'r1',active:true};
  const blocked={kind:'dealer',id:'paow',name:'PAOW',allowed:false,requires:[{code:'studio_dealer_replacement_required',items:[{id:'bord-1',name:'Bord 1'}]}],keeps,token,
    replacements:[{id:'mira',label:'Mira',compatible:true,blockers:[]},{id:'olle',label:'Olle',compatible:false,blockers:['studio_dealer_replacement_incompatible']}],
    affects:{rooms:[{id:'bord-1',name:'Bord 1',operatorId:'nordic'}],operators:[{id:'nordic',name:'Nordic'}],versions:[],compositions:[],clips:5},cleanupPending:true};
  const view=deletionView('dealer',blocked,{target:dealer});
  assert.equal(view.ready,false);assert.match(view.summary,/Välj en ersättare/);
  assert.equal(view.requires[0].replaceable,true);assert.deepEqual(view.requires[0].items,['Bord 1']);
  assert.equal(view.replacement.kind,'dealer');assert.deepEqual(view.replacement.options.map(row=>[row.id,row.compatible]),[['mira',true],['olle',false]]);
  assert.match(view.replacement.options[1].reason,/täcker inte/);
  const {sent,client}=server([{body:blocked},{body:{...blocked,allowed:true,requires:[],token:other}},
    {body:{project:{dealers:[],dealerTrash:[]},inventory:{videos:[]},deleted:{kind:'dealer',id:'paow'},keeps}}]);
  const first=await client.check('dealer',dealer);
  await assert.rejects(client.remove('dealer',dealer,first),/Kontrollen saknas/,'a blocked check is never sent as a delete');
  assert.equal(sent.length,1);
  const chosen=await client.check('dealer',dealer,{replacementDealerId:'mira'});
  assert.equal(deletionView('dealer',chosen,{target:dealer,choice:{replacementDealerId:'mira'}}).ready,true);
  await client.remove('dealer',dealer,chosen,{replacementDealerId:'mira'});
  assert.deepEqual(sent[1].body,{dealerId:'paow',expectedRevision:'r1',replacementDealerId:'mira'});
  assert.deepEqual(sent[2].body,{dealerId:'paow',expectedRevision:'r1',replacementDealerId:'mira',impactToken:other});
  // Miljö: the replacement is the standard for new games, offered only when one exists.
  const lane={id:'lane-1'},used={kind:'composition',id:'lane-1',name:'Salong',allowed:false,requires:[{code:'composition_used_by_rooms',items:[{id:'bord-1',name:'Bord 1 (Nordic)'}]}],keeps,token,replacementAvailable:false,affects:{operators:[],rooms:[],versions:[],compositions:[{id:'lane-1',name:'Salong'}]}};
  const none=deletionView('composition',used,{target:lane});
  assert.equal(none.ready,false);assert.deepEqual(none.replacement,{kind:'standard',chosen:false,available:false,retainedWindows:null});
  assert.deepEqual(deletionCheckRequest('composition',lane,{useStandard:true}).body,{kind:'composition',id:'lane-1',useStandard:true});
  const standard=deletionView('composition',{...used,allowed:true,requires:[],replacementAvailable:undefined,replacement:{rooms:[{id:'bord-1',name:'Bord 1',operatorId:'nordic'}],retainedWindows:2}},{target:lane,choice:{useStandard:true}});
  assert.equal(standard.ready,true);assert.equal(standard.replacement.retainedWindows,2);assert.match(standard.sections[0].note,/standarden för nya spel/);
  // Requirements without a replacement say where to act and keep Bekräfta off.
  const assigned=deletionView('composition',{...used,requires:[{code:'composition_assigned',items:[{id:'nordic',name:'Nordic'}]}]},{target:lane});
  assert.equal(assigned.ready,false);assert.equal(assigned.replacement,null);assert.match(assigned.requires[0].text,/bolagets Får använda/);
});

test('server errors reach the dialog as plain words, never provider text',async()=>{
  const answers=[{status:409,body:{error:'Conflict',code:'studio_conflict'}},{status:403,body:{error:'Access denied'}},
    {status:500,body:{error:'Neon: connection refused at 10.0.0.1'}},{status:409,body:{error:'studio_media_published',code:'studio_media_published'}},
    {status:409,body:{error:'Conflict',code:'studio_scene_replacement_scope_conflict'}}];
  const {client}=server(answers);
  await assert.rejects(client.check('room',room),error=>error.message===deletionMessage('studio_conflict')&&/ändrats sedan kontrollen/.test(error.message)&&error.code==='studio_conflict');
  await assert.rejects(client.check('room',room),/Bara Admin får ta bort/);
  await assert.rejects(client.check('room',room),error=>!/Neon|10\.0\.0\.1/.test(error.message)&&/försök igen om en stund/.test(error.message));
  await assert.rejects(client.check('clip',{id:'x',sha256,expectedRevision:'r'}),/En publicering spelar klippet/);
  await assert.rejects(client.check('composition',{id:'lane-1'},{useStandard:true}),/avgränsas säkert/);
  // An answer that does not match what was asked is not shown as a consequence.
  const wrong=server([{body:{...roomCheck(),id:'bord-2'}}]);
  await assert.rejects(wrong.client.check('room',room),/kunde inte bekräftas/);
  // 423: something else held the registry (studio_busy). Nothing changed, and the page need not be read again.
  assert.match(deletionMessage('studio_native_unavailable',423),/^Något annat sparades samtidigt, så inget ändrades\. Kontrollera igen\.$/);
});

// En misslyckad Ta bort lämnade sidan med en gammal revision (Jakob 11 november 2026): nästa kort och Kontrollera igen
// nekades med "Uppgifterna har ändrats" tills sidan lästes om. Materialets kontroll läser nu projektets aktuella revision
// och kontrollerar en gång till; Bekräfta skickar den revision kontrollen läste och dess token.
test('a material check with the page\'s old revision checks once more against the current one, and Bekräfta sends what it read',async()=>{
  const material={id:'m1',pathname:'backgrounds/m1.png',sha256,size:2048,expectedRevision:'r1'};
  const checked={kind:'material',id:'m1',name:'Bord',allowed:true,requires:[],keeps,planHash:other,expectedRevision:'r2',affects:{operators:[],rooms:[],versions:[],compositions:[]}};
  const conflict={status:409,body:{error:'studio_conflict',code:'studio_conflict'}},sent=[],answers=[conflict,{body:checked},{body:{deleted:true,id:'m1',project:{}}}];
  let reads=0;
  const client=createDeletionClient({currentRevision:async()=>{reads++;return 'r2';},fetchImpl:async(path,init)=>{
    sent.push({path,body:JSON.parse(init.body)});const answer=answers.shift();
    return {ok:(answer.status??200)<400,status:answer.status??200,json:async()=>answer.body};
  }});
  const check=await client.check('material',material);
  assert.equal(reads,1);assert.deepEqual(sent.map(row=>row.body.expectedRevision),['r1','r2']);
  await client.remove('material',material,check);
  assert.deepEqual(sent[2],{path:'/admin-app/api/layer-assets/delete',body:{...material,expectedRevision:'r2',planHash:other}});
  // Unchanged revision: the conflict is real and shown; other kinds never retry; a delete is never repeated.
  const same=createDeletionClient({currentRevision:async()=> 'r1',fetchImpl:async()=>({ok:false,status:409,json:async()=>conflict.body})});
  await assert.rejects(same.check('material',material),{code:'studio_conflict'});
  let calls=0;
  const room=createDeletionClient({currentRevision:async()=>assert.fail('only a material reads the revision'),fetchImpl:async()=>{calls++;return {ok:false,status:409,json:async()=>conflict.body};}});
  await assert.rejects(room.check('room',{id:'bord-1',operatorId:'nordic'}),{code:'studio_conflict'});
  await assert.rejects(room.remove('material',material,check),{code:'studio_conflict'});assert.equal(calls,2);
  // The current revision is the project's (GET /admin-app/api/project), as Ersätt and Ta bort valda read it.
  const read=[];
  const plain=createDeletionClient({fetchImpl:async(path,init)=>{
    read.push([path,init.method]);
    if(init.method==='GET')return {ok:true,status:200,json:async()=>({project:{revision:'r3'}})};
    return read.length===1?{ok:false,status:409,json:async()=>conflict.body}:{ok:true,status:200,json:async()=>({...checked,expectedRevision:'r3'})};
  }});
  assert.equal((await plain.check('material',material)).expectedRevision,'r3');
  assert.deepEqual(read,[['/admin-app/api/layer-assets/delete-check','POST'],['/admin-app/api/project','GET'],['/admin-app/api/layer-assets/delete-check','POST']]);
});

// The dialog itself, rendered from one check: consequence, requirement, replacement, error.
const require=createRequire(import.meta.url),React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{transformSync}=require('esbuild');
const source=path=>transformSync(readFileSync(new URL(path,import.meta.url),'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code;
function load(path,extra={}){
  const module={exports:{}};
  runInNewContext(source(path),{module,exports:module.exports,require:dep=>Object.hasOwn(extra,dep)?extra[dep]:require(dep)});
  return module.exports;
}
const kit=load('../kit/kit.tsx'),dialog=load('../kit/dialog.tsx',{'./kit':kit});
const {DeleteDialogView}=load('../tools/delete-dialog.tsx',{'../kit/dialog':dialog,'../kit/kit':kit,'../lib/deletion.mjs':deletion});
const html=props=>renderToStaticMarkup(React.createElement(DeleteDialogView,{open:true,kind:'room',name:'Bord 1',target:room,check:null,checking:false,error:'',choice:{},busy:false,
  onChoice(){},onConfirm(){},onCancel(){},onRetry(){},...props}));
const confirmButton=out=>out.match(/<button[^>]*>Bekräfta<\/button>/)?.[0]??'';

test('the rendered dialog shows the consequence and enables Bekräfta only for an allowed check',()=>{
  const out=html({check:roomCheck()});
  assert.match(out,/Ta bort Bord 1\?/);assert.match(out,/Bord 1 · Nordic · öppet · publicerat/);assert.match(out,/Nordic, publicering 7/);
  assert.match(out,/Raderas aldrig: journalen/);
  assert.ok(confirmButton(out));assert.doesNotMatch(confirmButton(out),/disabled=""/);
  assert.ok(out.indexOf('>Avbryt<')<out.indexOf('>Bekräfta<'),'the safe choice comes first');
  const checking=html({checking:true});
  assert.match(checking,/Kontrollerar vad som påverkas/);assert.equal(confirmButton(checking),'','no Bekräfta before the server answered');
});

test('the rendered dialog keeps Bekräfta disabled while a requirement waits for a replacement',()=>{
  const dealer={dealerId:'paow',expectedRevision:'r1',active:true};
  const check={kind:'dealer',id:'paow',name:'PAOW',allowed:false,requires:[{code:'studio_dealer_replacement_required',items:[{id:'bord-1',name:'Bord 1'}]}],keeps,token,
    replacements:[{id:'mira',label:'Mira',compatible:true,blockers:[]}],affects:{rooms:[],operators:[],versions:[],compositions:[],clips:0}};
  const out=html({kind:'dealer',name:'PAOW',target:dealer,check});
  assert.match(out,/data-requires="studio_dealer_replacement_required"/);assert.match(out,/behöver en ersättare/);
  assert.match(out,/<select[^>]*>.*Välj en ersättare.*Mira/s);
  assert.match(confirmButton(out),/disabled=""/);
  const chosen=html({kind:'dealer',name:'PAOW',target:dealer,check:{...check,allowed:true,requires:[]},choice:{replacementDealerId:'mira'}});
  assert.doesNotMatch(confirmButton(chosen),/disabled=""/);assert.match(chosen,/byter till den valda ersättaren|Välj en ersättare/);
});

test('the rendered dialog shows a server error in plain words and offers a new check',()=>{
  const out=html({error:deletionMessage('studio_conflict')});
  assert.match(out,/role="alert"[^>]*>Uppgifterna har ändrats sedan kontrollen/);
  assert.match(out,/>Kontrollera igen</);assert.match(out,/>Stäng</);assert.equal(confirmButton(out),'');
  assert.doesNotMatch(out,/Kontrollera utan ersättare/);
  // A refused replacement (the standard could not be scoped, for example) can be left without closing the dialog.
  let choice=null;const refused=renderToStaticMarkup(React.createElement(DeleteDialogView,{open:true,kind:'composition',name:'Salong',target:{id:'lane-1'},check:null,checking:false,
    error:deletionMessage('studio_scene_replacement_scope_conflict'),choice:{useStandard:true},busy:false,onChoice:value=>{choice=value;},onConfirm(){},onCancel(){},onRetry(){}}));
  assert.match(refused,/avgränsas säkert/);assert.match(refused,/>Kontrollera utan ersättare</);
});

test('a clip is offered Ta bort only with its registered hash and revision, and the dialog gets exactly those',()=>{
  const opened=[];
  const {ClipDeleteAction}=load('../tools/clip-delete-action.tsx',{'react':{...React,useState:initial=>[true,()=>{}]},
    './delete-dialog':{DeleteDialog:props=>{opened.push(props);return null;}},'../lib/deletion.mjs':deletion,'lucide-react':{Trash2:()=>null}});
  const video={id:'11111111-1111-4111-8111-111111111111',label:'Vila 1',sha256,revision:'studio.clip.4',classification:{label:'Vila 1',dealerId:'paow'}};
  const catalog={source:'registered',administration:{dealers:[{id:'paow',name:'PAOW'}]}};
  const tree=props=>ClipDeleteAction({inventory:{videos:[video]},catalog,dealerId:'paow',videoId:video.id,...props});
  const render=props=>{const out=tree(props);return out.props.children;};
  const [button,dialog]=render();
  assert.equal(button.props.disabled,false);assert.equal(dialog.props.kind,'clip');
  assert.deepEqual({...dialog.props.target},{id:video.id,sha256,expectedRevision:'studio.clip.4'});
  for(const change of [{deletion:{state:'pending'}},{revision:undefined},{classification:{label:'Vila 1',dealerId:'other'}}]){
    Object.assign(video,change);const [blocked,none]=render();
    assert.equal(blocked.props.disabled,true);assert.equal(none,false);
    delete video.deletion;video.revision='studio.clip.4';video.classification={label:'Vila 1',dealerId:'paow'};
  }
});

test('a standard replacement is confirmed only with the rooms it moves and the locked games it keeps, in check and receipt',async()=>{
  const lane={id:'lane-1'},standard={kind:'composition',id:'lane-1',name:'Salong',allowed:true,requires:[],keeps,token,
    replacement:{rooms:[{id:'bord-1',name:'Bord 1',operatorId:'nordic'}],retainedWindows:1},affects:{operators:[],rooms:[],versions:[],compositions:[]}};
  const missing=server([{body:{...standard,replacement:undefined}}]);
  await assert.rejects(missing.client.check('composition',lane,{useStandard:true}),/kunde inte bekräftas/,'a check without the replacement is not shown');
  const {sent,client}=server([{body:standard},{body:{ok:true,deleted:{kind:'composition',id:'lane-1',name:'Salong'},keeps}},{body:standard},
    {body:{ok:true,deleted:{kind:'composition',id:'lane-1',name:'Salong'},keeps,replacement:standard.replacement}}]);
  const first=await client.check('composition',lane,{useStandard:true});
  await assert.rejects(client.remove('composition',lane,first,{useStandard:true}),/kunde inte bekräftas/,'a receipt without the replacement is not a success');
  assert.deepEqual(sent[1].body,{kind:'composition',id:'lane-1',useStandard:true,token});
  const second=await client.check('composition',lane,{useStandard:true});
  assert.equal((await client.remove('composition',lane,second,{useStandard:true})).replacement.retainedWindows,1);
});

test('material som bara är ett val: dialogen säger att bolaget publiceras igen, att spelborden visar samma sak och vilka dealermaterial som följer med',()=>{
  const view=deletionView('material',{kind:'material',id:'m',name:'Eget bord',allowed:true,requires:[],keeps:[],planHash:'a'.repeat(64),
    affects:{rooms:[{id:'b1',name:'Bord 1',operatorId:'n',state:'live',published:true,shows:false}],operators:[{id:'n',name:'Nordic'}],
      republish:[{operatorId:'n',name:'Nordic',packageRevision:4}],versions:[{operatorId:'n',packageRevision:4}],compositions:[],
      archive:[{dealerId:'vera',dealerName:'Vera',versionId:'v',name:'Scen',action:'remove'},{dealerId:'vera',dealerName:'Vera',versionId:null,materialId:'m1',name:'Eget bord',action:'remove'}]}});
  const of=label=>view.sections.find(row=>row.label===label);
  assert.match(of('Spelbord').note,/samma sak som förut/);
  assert.deepEqual(of('Publiceras igen').items,['Nordic']);
  assert.deepEqual([of('Sparade scener i Arkivet').items,of('Dealernas sparade material').items],[['Scen (Vera)'],['Eget bord (Vera)']]);
  for(const row of view.sections)assert.doesNotMatch(`${row.label} ${row.note} ${row.items.join(' ')}`,/miljö|version/i);
});
