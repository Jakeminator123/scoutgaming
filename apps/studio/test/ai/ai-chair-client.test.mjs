import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import sharp from 'sharp';
import {aiChairManifest,aiImageConfiguration,aiImageModels} from '../../lib/ai-background-api.mjs';
import {filmedChairTemplate} from '../../lib/filmed-chair-template.mjs';
import {validateStudioMaterial} from '../../lib/dealers/studio-material-versions.mjs';
import {readAiImageStatus} from '../../client/admin/lib/ai-background.mjs';
import * as chair from '../../client/admin/lib/ai-chair.mjs';

// "Skapa med AI: stol" from the browser side: model and price from the generate route's status, proposals with the
// server's own V3 chair manifest (aiChairManifest), and "Använd" through Dealer Studio's intake with role chair.
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const template=filmedChairTemplate('paow');
const webp=async()=>sharp({create:{width:template.canvas.width,height:template.canvas.height,channels:4,background:{r:60,g:20,b:20,alpha:1}}}).webp({quality:40}).toBuffer();
async function proposal(id,{tableId=null}={}) {
  const bytes=await webp(),{width,height}=template.canvas;
  return {bytes,image:{id,dataUrl:'data:image/webp;base64,'+bytes.toString('base64'),width,height,check:null,
    manifest:aiChairManifest(bytes,{template,width,height,tableId,sourceSha256:'a'.repeat(64)})}};
}
const env={OPENAI_API_KEY:'sk-fixture-not-real',CROUPIER_AI_IMAGE_ENABLED:'1'};

test('model and price come from the server before anything is ordered; only filmed dealers can get a chair',async()=>{
  const settings=aiImageConfiguration({...env,CROUPIER_AI_IMAGE_QUALITY:'high'});assert.ok(settings,'the fixture configuration is valid');
  const status=await readAiImageStatus({fetchImpl:async()=>Response.json({enabled:true,configured:true,problem:null,dailyLimit:20,remaining:19,models:aiImageModels(settings)})});
  assert.deepEqual(status.models.chair,{model:'gpt-6.1-sol',renderer:'gpt-image-2.5-sunburst',reasoning:'xhigh',estimateUsd:.21});
  assert.deepEqual(chair.aiChairOffer(status,2),{model:'gpt-6.1-sol',renderer:'gpt-image-2.5-sunburst',reasoning:'xhigh',estimateUsd:.21,totalUsd:.42});
  // The default top quality has no stated price, and an unknown renderer no estimate: the dialog says so instead of inventing one.
  const top=await readAiImageStatus({fetchImpl:async()=>Response.json({enabled:true,configured:true,dailyLimit:20,remaining:20,models:aiImageModels(aiImageConfiguration(env))})});
  assert.equal(chair.aiChairOffer(top,2).totalUsd,null);
  const unpriced=await readAiImageStatus({fetchImpl:async()=>Response.json({enabled:true,configured:true,dailyLimit:20,remaining:20,models:{chair:{model:'gpt-6.1-sol',renderer:'egen-renderare',reasoning:'high',estimateUsd:null}}})});
  assert.equal(chair.aiChairOffer(unpriced,3).totalUsd,null);
  // Off, unconfigured or without a chair model: no offer, so no order button.
  assert.equal(chair.aiChairOffer(await readAiImageStatus({fetchImpl:async()=>Response.json({enabled:false,configured:false,problem:null,dailyLimit:0,remaining:0})}),1),null);
  assert.equal(chair.aiChairOffer(await readAiImageStatus({fetchImpl:async()=>Response.json({enabled:true,configured:true,dailyLimit:20,remaining:20,models:{background:{model:'m',renderer:'r'}}})}),1),null);
  assert.deepEqual(chair.aiChairDealers([{id:'paow',label:'Kevin'},{id:'astrid',label:'Astrid'},{id:'nobody',label:'Ingen'},{id:'Ogiltig id',label:'X'}]).map(row=>row.id),['paow']);
  assert.equal(chair.aiChairTableId('paow-table-v1'),'paow-table-v1');assert.equal(chair.aiChairTableId('bord med mellanslag'),null);assert.equal(chair.aiChairTableId(7),null);
});

test('proposals are requested for exactly one dealer and table; malformed ones and answers for another order are dropped',async()=>{
  const good=await proposal('00000000-0000-4000-8000-000000000001',{tableId:'paow-table-v1'}),other=await proposal('00000000-0000-4000-8000-000000000002');
  const sent=[];
  const answer=(images,extra={})=>async(url,init)=>{sent.push({url,init,body:JSON.parse(init.body)});
    return Response.json({ok:true,images,remaining:18,model:{model:'gpt-6.1-sol'},chair:{dealerId:'paow',profileId:template.profileId,tableId:'paow-table-v1'},...extra});};
  const broken={...good.image,id:'x',manifest:{...good.image.manifest,size:good.image.manifest.size+1}};
  const table={...good.image,id:'y',manifest:{...good.image.manifest,kind:'table'}};
  const result=await chair.requestAiChairs({prompt:'Hög stol i mörkt läder',preset:'dark-luxury',count:2,dealerId:'paow',tableId:'paow-table-v1'},{fetchImpl:answer([good.image,broken,table])});
  assert.equal(sent[0].url,'/api/layer-assets/generate');assert.equal(sent[0].init.method,'POST');assert.equal(sent[0].init.credentials,'same-origin');
  assert.deepEqual(sent[0].body,{role:'chair',prompt:'Hög stol i mörkt läder',preset:'dark-luxury',count:2,dealerId:'paow',tableId:'paow-table-v1'});
  assert.deepEqual(result.images.map(row=>row.id),[good.image.id],'a size that is not the bytes, or another kind, is dropped');
  assert.equal(result.remaining,18);assert.equal(result.images[0].manifest.binding.tableId,'paow-table-v1');
  // Without a table no tableId is sent; an answer drawn for another dealer or table is not this order.
  await assert.rejects(chair.requestAiChairs({prompt:'Stol',preset:'casino',count:1,dealerId:'paow'},{fetchImpl:answer([other.image])}),/kunde inte skapas/);
  assert.equal(Object.hasOwn(sent.at(-1).body,'tableId'),false);
  await assert.rejects(chair.requestAiChairs({prompt:'Stol',preset:'casino',count:1,dealerId:'paow',tableId:'paow-table-v1'},{fetchImpl:answer([good.image],{chair:{dealerId:'annan',tableId:'paow-table-v1'}})}),/kunde inte skapas/);
  // Only the route's fixed codes become text.
  await assert.rejects(chair.requestAiChairs({prompt:'Stol',preset:'casino',count:1,dealerId:'paow'},{fetchImpl:async()=>Response.json({error:'ai_image_limit_reached',code:'ai_image_limit_reached'},{status:429})}),/Dagens gräns/);
  await assert.rejects(chair.requestAiChairs({prompt:'Stol',preset:'casino',count:1,dealerId:'paow'},{fetchImpl:async()=>Response.json({code:'<script>'},{status:500})}),/kunde inte skapas/);
});

test('"Använd" saves the chair as the dealer\'s measured material through the intake with role chair and the server\'s manifest',async()=>{
  const {bytes,image}=await proposal('00000000-0000-4000-8000-000000000003');
  const requestId='00000000-0000-4000-8000-0000000000c1',calls=[];
  // The intake's own validator over what the dialog sends: bytes, role, label and manifest must agree.
  const intake=async(url,init)=>{
    const metadata=JSON.parse(init.body.get('metadata')),file=init.body.get('file'),uploaded=Buffer.from(await file.arrayBuffer());
    calls.push({url,method:init.method,credentials:init.credentials,metadata,file:{type:file.type,size:file.size,sha256:sha(uploaded)}});
    const material=validateStudioMaterial({kind:'studio-material',id:metadata.requestId,role:metadata.role,label:metadata.label,
      pathname:`croupier/media/dealers/paow/source/studio-material/${metadata.requestId}/${sha(uploaded)}.webp`,sha256:sha(uploaded),size:uploaded.length,contentType:file.type,
      width:image.width,height:image.height,manifest:metadata.manifest,createdAt:1,requestHash:'b'.repeat(64)});
    return Response.json({material,revision:8});
  };
  const saved=await chair.saveAiChair(image,{dealerId:'paow',expectedRevision:7,label:'  AI · Hög stol  ',requestId},{fetchImpl:intake});
  assert.equal(calls[0].url,'/api/forge/paow/studio/materials');assert.equal(calls[0].method,'POST');assert.equal(calls[0].credentials,'same-origin');
  assert.deepEqual(calls[0].metadata,{requestId,expectedRevision:7,label:'AI · Hög stol',role:'chair',manifest:image.manifest});
  assert.deepEqual(calls[0].file,{type:'image/webp',size:bytes.length,sha256:sha(bytes)});
  assert.equal(saved.revision,8);assert.equal(saved.material.role,'chair');assert.equal(saved.material.manifest.kind,'chair');
  // The server's own words on a refusal; an unconfirmed answer is never taken as saved.
  await assert.rejects(chair.saveAiChair(image,{dealerId:'paow',expectedRevision:7,label:'Stol',requestId},{fetchImpl:async()=>Response.json({error:'studio_forge_conflict',message:'Underlaget har ändrats. Läs in senaste.'},{status:409})}),/Underlaget har ändrats/);
  await assert.rejects(chair.saveAiChair(image,{dealerId:'paow',expectedRevision:7,label:'Stol',requestId},{fetchImpl:async()=>Response.json({material:{id:requestId,role:'table',sha256:image.manifest.sha256},revision:8})}),/kunde inte bekräftas/);
  await assert.rejects(chair.saveAiChair(image,{dealerId:'paow',expectedRevision:7,label:'Stol',requestId},{fetchImpl:async()=>{throw new TypeError('fetch failed');}}),/sparas bara en gång/);
  await assert.rejects(chair.saveAiChair(image,{dealerId:'paow',expectedRevision:7,label:'  ',requestId},{fetchImpl:intake}),/ge stolen ett namn/);
});

// The dialog's trigger in its two places, rendered with the real Admin kit (content renders only while open).
const require=createRequire(new URL('../../client/admin/entry.tsx',import.meta.url)),React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{transformSync}=require('esbuild');
const compile=(url,resolve)=>{const module={exports:{}};runInNewContext(transformSync(readFileSync(url,'utf8'),{loader:'tsx',format:'cjs',jsx:'automatic'}).code,
  {module,exports:module.exports,URLSearchParams,URL,structuredClone,require:resolve});return module.exports;};
const ui={},uiUrl=name=>new URL('../../client/admin/components/ui/'+name+'.tsx',import.meta.url);
const navigation={__esModule:true,default:({href,children})=>React.createElement('a',{href},children),usePathname:()=>'/admin',useSearchParams:()=>new URLSearchParams()};
const uiRequire=name=>name.endsWith('runtime/navigation')?navigation:name.startsWith('./')?(ui[name]??=compile(uiUrl(name.slice(2)),uiRequire)):name.endsWith('lib/admin-navigation')?{}:require(name);

test('the trigger is a secondary button that names what it creates, and is off while the dealers are read',async()=>{
  const contract=await import('../../lib/ai-image-contract.mjs'),background=await import('../../client/admin/lib/ai-background.mjs');
  const dialog=compile(new URL('../../client/admin/components/studio/ai-chair-dialog.tsx',import.meta.url),name=>name==='../../lib/ai-chair.mjs'?chair:name==='../../lib/ai-background.mjs'?background
    :name==='../../../../lib/ai-image-contract.mjs'?contract:name.startsWith('../ui/')?uiRequire('./'+name.slice(6)):require(name));
  const render=props=>renderToStaticMarkup(React.createElement(dialog.AiChairDialog,{dealers:[{id:'paow',label:'Kevin',revision:3}],onSaved(){},...props}));
  const material=render({});
  assert.match(material,/Skapa med AI<\/button>/);assert.doesNotMatch(material,/hover:bg-sg-lime-hover/,'R1: the trigger is secondary');assert.match(material,/aria-haspopup="dialog"/);
  assert.match(render({label:'Skapa stol med AI'}),/Skapa stol med AI<\/button>/);
  assert.match(render({loading:true}),/disabled=""/);
});
