import test from 'node:test';
import assert from 'node:assert/strict';
import { appendAssistantHistory, applyImportProposals, compatibleImportSlot, importBatchError, importClassification, importErrorMessage, importFileError, importRowError, uniqueImportFiles, planImportFiles, importDealerId, registerImportDealer } from './dealer-import.mjs';
import { createSeedProject, addDealer } from '../../../../../../packages/presentation/contracts/studio-model.mjs';

test('runtime readiness error is explained without rewriting the retained failure',()=>{
  const failure={message:'studio_presentation_runtime_update_required Kontrollera biblioteket innan filen läggs till igen.'};
  assert.match(importErrorMessage(failure.message),/Spelmotorn behöver uppdateras/);
  assert.match(importErrorMessage(failure.message),/inget nytt försök görs automatiskt/);
  assert.match(failure.message,/^studio_presentation_runtime_update_required/);
  assert.equal(importErrorMessage('Behörigheten har gått ut.'),'Behörigheten har gått ut.');
});

test('unsupported content type is explained while retaining unrelated failures',()=>{
  const failure={message:'studio_media_content_type_unsupported Kontrollera biblioteket innan filen läggs till igen.'};
  assert.match(importErrorMessage(failure.message),/Endast MP4 och WebM kan sparas/);
  assert.match(importErrorMessage(failure.message),/inget nytt försök görs automatiskt/);
  assert.match(failure.message,/^studio_media_content_type_unsupported/);
  assert.equal(importErrorMessage('studio_media_content_type_unsupported_extra'),'studio_media_content_type_unsupported_extra');
  assert.equal(importErrorMessage('Behörigheten har gått ut.'),'Behörigheten har gått ut.');
});

test('shared assistant history retains complete recent pairs within message and total bounds',()=>{
  let history=[];
  for(let index=0;index<6;index++)history=appendAssistantHistory(history,`user${index}`,`answer${index}`);
  assert.equal(history.length,8);assert.equal(history[0].content,'user2');assert.equal(history.at(-1).content,'answer5');
  const original=structuredClone(history);
  const long=appendAssistantHistory(appendAssistantHistory(history,'u'.repeat(2000),'a'.repeat(5000)),'v'.repeat(2000),'b'.repeat(5000));
  assert.deepEqual(history,original);assert.ok(long.length<=8);assert.ok(long.reduce((size,row)=>size+row.content.length,0)<=12000);
  assert.ok(long.every((row,index)=>row.role===(index%2?'assistant':'user')&&row.content.length<=3000));
  assert.equal(long.at(-1).content,'b'.repeat(3000));
});

const catalog = {dealers:[{id:'nora',label:'Nora'}],limits:{maxFileBytes:134217728},slots:[
  {id:'deal.player.left/box0',label:'Plats 1',eventId:'deal.player.left',situation:'box0',kind:'action',category:'deal'},
  {id:'speak.goodluck/goodluck',label:'Lycka till',eventId:'speak.goodluck',situation:'goodluck',kind:'speech',category:'speech'},
  {id:'pose/vila',pose:'vila',label:'VILA'},
]};
const row = (patch={}) => ({id:'file-1',file:{name:'nora-box1.mp4',size:100},label:'Plats 1',slotId:catalog.slots[0].id,background:'green-screen',state:'ready',...patch});

test('unsupported unsaved rows block the whole batch, including failed rows, without changing files or placements',()=>{
  const video=row({background:'alpha'});
  for(const name of ['pose.png','pose.jpg','pose.jpeg','pose.webp','speech.mp3','speech.wav','unknown.mov','unknown']){
    for(const state of ['ready','error']){
      const unsupported=row({id:'unsupported',file:{name,size:100},slotId:'pose/vila',state});
      const batch=[video,unsupported],before=structuredClone(batch);
      assert.match(importBatchError(batch),/Ta bort ljud, posebilder och andra filformat/);
      assert.match(importBatchError(batch),/innan videorna kan sparas/);
      assert.deepEqual(batch,before);assert.equal(batch[0],video);assert.equal(batch[1],unsupported);
    }
  }
  assert.equal(importBatchError([row(),row({file:{name:'clip.WEBM',size:100}})]),'');
  assert.equal(importBatchError([row(),row({file:{name:'old.wav',size:100},state:'saved'})]),'');
  assert.equal(importBatchError([]),'');
});

test('reviewed classification preserves exact box and dealer with alternative role', () => {
  const result = importClassification(row(), 'nora', catalog);
  assert.equal(result.dealerId,'nora'); assert.equal(result.situation,'box0'); assert.equal(result.eventId,'deal.player.left');
  assert.equal(result.role,'alternative'); assert.equal(result.playback,'once'); assert.equal(result.compositing.mode,'green-screen');
  assert.throws(()=>importClassification(row(),'invented-dealer',catalog));
  assert.throws(()=>importClassification(row({slotId:'deal.player.left/box7'}),'nora',catalog));
  assert.throws(()=>importClassification(row({background:''}),'nora',catalog));
  assert.throws(()=>importClassification(row({background:'alpha'}),'nora',catalog),/Assistentens kontroll och granskning.*inte färdig/);
});
test('same local file is not added twice, including saved and uncertain rows', () => {
  const file={name:'nora-pos1.mp4',size:100,lastModified:42};
  assert.deepEqual(uniqueImportFiles([file,{...file}],[]),{files:[file],duplicates:1});
  for(const state of ['ready','saved','error'])assert.deepEqual(uniqueImportFiles([{...file}],[row({file,state})]),{files:[],duplicates:1});
  const other={...file,name:'nora-pos1-alt.mp4'};
  assert.deepEqual(uniqueImportFiles([other],[row({file})]),{files:[other],duplicates:0});
});

test('new upload batches retire saved receipts while retaining uncertain files and duplicate protection',()=>{
  const saved=Array.from({length:10},(_,i)=>row({id:`saved-${i}`,state:'saved',file:{name:`old-${i}.mp4`,size:100,lastModified:i}}));
  const fresh=Array.from({length:10},(_,i)=>({name:`new-${i}.mp4`,size:100,lastModified:i}));
  const next=planImportFiles(fresh,saved,10);
  assert.equal(next.files.length,10);assert.deepEqual(next.rows,[]);assert.equal(saved.length,10);
  assert.deepEqual(planImportFiles([saved[0].file],saved,10),{files:[],duplicates:1,rows:saved});
  const uncertain=row({id:'uncertain',state:'error',file:{name:'uncertain.mp4',size:100,lastModified:1}});
  assert.throws(()=>planImportFiles(fresh,[...saved,uncertain],10),/1 finns redan/);
  const partial=planImportFiles(fresh.slice(0,9),[...saved,uncertain],10);
  assert.deepEqual(partial.rows,[uncertain]);assert.equal(partial.rows[0].state,'error');
  assert.throws(()=>planImportFiles([{name:'extra.mp4',size:100,lastModified:1}],fresh.map((file,i)=>row({id:String(i),file})),10),/10 finns redan/);
});

test('dealer registration adds only an empty identity with current CAS revision through the normal project writer',async()=>{
  const original=createSeedProject(),calls=[];
  const saved=await registerImportDealer({id:'dragge',name:'Dragge'},async(path,options)=>{
    calls.push({path,options});if(!options)return {project:original};
    const body=JSON.parse(options.body);
    assert.equal(path,'/api/project');assert.equal(options.method,'PUT');assert.equal(body.expectedRevision,original.revision);
    return {project:{...body.project,revision:'new-revision'}};
  });
  assert.equal(calls.length,2);assert.equal(saved.dealers.at(-1).id,'dragge');
  assert.deepEqual(saved.dealers.slice(0,-1),original.dealers);assert.deepEqual(saved.lanes,original.lanes);
  assert.ok(saved.lines.filter(line=>line.dealerId==='dragge').every(line=>line.variants.every(variant=>variant.videoGenerationId===null)));
  assert.equal(original.dealers.some(row=>row.id==='dragge'),false);
  assert.equal(importDealerId('  Drägge Ny  '),'dragge-ny');
});

test('dealer registration rejects duplicates/capacity and never replays uncertain writes',async()=>{
  const original=addDealer(createSeedProject(),'dragge','Dragge');let puts=0;
  const request=async(_path,options)=>{if(options){puts++;throw Error('network failed');}return {project:original};};
  await assert.rejects(registerImportDealer({id:'dragge',name:'Dragge'},request),/finns redan/);
  assert.equal(puts,0);
  await assert.rejects(registerImportDealer({id:'new-dealer',name:'New'},request),/Läs om dealerlistan/);
  assert.equal(puts,1);
  for(const input of [{id:'../other',name:'Test'},{id:'admin',name:'Test'},{id:'valid',name:' '}])
    await assert.rejects(registerImportDealer(input,()=>assert.fail('invalid identity must not request')));
  let full=createSeedProject();for(let i=full.dealers.length;i<32;i++)full=addDealer(full,`own-${i}`,`Own ${i}`);
  await assert.rejects(registerImportDealer({id:'one-more',name:'More'},async(_path,options)=>{assert.equal(options,undefined);return {project:full};}),/gränsen 32/);
});
test('images stay local references, audio only uses exact speech slots', () => {
  assert.equal(compatibleImportSlot({name:'VILA.png'},catalog.slots[2]),true);
  assert.equal(compatibleImportSlot({name:'VILA.png'},catalog.slots[0]),false);
  assert.throws(()=>importClassification(row({file:{name:'VILA.png',size:100},slotId:'pose/vila'}),'nora',catalog));
  assert.throws(()=>importClassification(row({file:{name:'greeting.wav',size:100}}),'nora',catalog));
  const audio = importClassification(row({file:{name:'goodluck.wav',size:100},slotId:catalog.slots[1].id,background:''}),'nora',catalog);
  assert.equal(audio.mediaType,'audio'); assert.equal(audio.compositing,undefined);
});
test('declared pose chains follow deal and reveal rows into the upload classification but never speech or foreign slots', () => {
  const chained = importClassification(row({poses:{start:'VILA',end:'REDO'}}), 'nora', catalog);
  assert.equal(chained.startPose,'VILA'); assert.equal(chained.endPose,'REDO');
  assert.equal(importClassification(row(), 'nora', catalog).startPose, undefined);
  const transition = {id:'transition.shoe/from-shoe',label:'Från skon',eventId:'transition.shoe',situation:'from-shoe',kind:'action',category:'transition'};
  const fixed = importClassification(row({slotId:transition.id,poses:{start:'VILA',end:'VILA'}}), 'nora', {...catalog,slots:[...catalog.slots,transition]});
  assert.equal(fixed.startPose,'REDO'); assert.equal(fixed.endPose,'VILA');
  const speech = importClassification(row({slotId:'speak.goodluck/goodluck',poses:{start:'VILA',end:'VILA'}}), 'nora', catalog);
  assert.equal(speech.startPose, undefined);
  // A non-blackjack pose on the row is ignored rather than written.
  assert.equal(importClassification(row({poses:{start:'WHEEL',end:'VILA'}}), 'nora', catalog).startPose, undefined);
  const original=row();
  const applied=applyImportProposals([original],[{fileId:original.id,slotId:original.slotId,reason:'name',confidence:'high',poses:{start:'REDO',end:'VILA'}}],catalog.slots);
  assert.deepEqual(applied[0].poses,{start:'REDO',end:'VILA'});
  const forged=applyImportProposals([original],[{fileId:original.id,slotId:original.slotId,reason:'name',confidence:'high',poses:{start:'WHEEL',end:'VILA'}}],catalog.slots);
  assert.equal(forged[0].poses,undefined);
});

test('proposal cannot change saved rows, files, dealer or upload classification', () => {
  const original = row(); const saved=row({id:'saved',state:'saved'});
  const next=applyImportProposals([original,saved],[{fileId:original.id,slotId:'invented',reason:'model suggestion',classification:{dealerId:'other'}},{fileId:'saved',slotId:catalog.slots[1].id}],catalog.slots);
  assert.equal(next[0].slotId,''); assert.equal(next[0].file,original.file); assert.equal(next[1],saved);
  assert.equal(next[0].classification,undefined);
  assert.ok(importFileError({name:'unknown.svg',size:100})); assert.ok(importFileError({name:'idle.mp4',size:134217729}));
});

test('proposal notes survive as text only, with current catalogue capabilities and the reviewed name',()=>{
  const original=row({label:'Eget granskat namn'}),saved=row({id:'saved',state:'saved',notes:'Sparad notis'});
  const notes='Importförslag · innehållet är inte visuellt godkänt. Språk i filnamnet: sv. Tagning 2 enligt filnamnet.';
  const proposal={fileId:original.id,slotId:original.slotId,classification:{notes,label:'Annat namn',dealerId:'other',eventId:'speak.other',situation:'bust',role:'standard',recordedSpeech:{recording:{status:'approved'}}}};
  const [mapped,receipt]=applyImportProposals([original,saved],[proposal,{...proposal,fileId:saved.id}],catalog.slots);
  const metadata=importClassification(mapped,'nora',catalog);
  assert.equal(metadata.notes,notes);assert.equal(metadata.label,'Eget granskat namn');
  assert.equal(metadata.dealerId,'nora');assert.equal(metadata.eventId,'deal.player.left');assert.equal(metadata.situation,'box0');
  assert.equal(metadata.role,'alternative');assert.equal(metadata.recordedSpeech,undefined);assert.equal(receipt,saved);
  assert.equal(mapped.classification,undefined);
  for(const next of [{fileId:original.id,slotId:original.slotId},{...proposal,slotId:'invented'}]){
    assert.equal(applyImportProposals([mapped],[next],catalog.slots)[0].notes,'','replaced advice must not retain stale source notes');
  }
  for(const bad of ['x'.repeat(1501),'bad\u0000notes']){
    const [invalid]=applyImportProposals([original],[{...proposal,classification:{notes:bad}}],catalog.slots);
    assert.throws(()=>importClassification(invalid,'nora',catalog),/notes/);
  }
});

const saveButton=h=>h.nodes(node=>node.type==='button'&&node.props.className==='dealer-import-primary').at(-1);

test('failed or unsupported rows still block approval while saved rows do not',()=>{
  assert.equal(importRowError(row(),'nora',catalog),'');
  assert.match(importRowError(row({file:{name:'pose.png',size:100}}),'nora',catalog),/Endast MP4 och WebM/);
  assert.equal(importRowError(row({state:'error',message:'Kontrollera biblioteket.'}),'nora',catalog),'Kontrollera biblioteket.');
  assert.equal(importRowError(row({state:'saved',slotId:''}),'nora',catalog),'');
  assert.match(importRowError(row({background:''}),'nora',catalog),/grön bakgrund/);
});
