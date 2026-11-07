import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {AI_CHAIR_RECIPE,aiImageEnabled,aiImageSetup,aiRenderSize,createAiBackgroundApi,createAiImageDailyLimit} from '../../lib/ai-background-api.mjs';
import {CHAIR_SCENE_CANVAS,filmedChairBinding,filmedChairRequestSize,filmedChairSvg,filmedChairTemplate} from '../../lib/filmed-chair-template.mjs';
import {filmedTableBody,filmedTableTemplate} from '../../lib/filmed-table-template.mjs';
import {AI_CHAIR_STYLES} from '../../lib/ai-chair-style.mjs';
import {AI_IMAGE_PRESETS,AI_BACKGROUND_CAMERA} from '../../lib/ai-image-contract.mjs';
import {checkMediaStandardV3,validateMediaStandardV3} from '../../../../packages/presentation/contracts/media-standard-v3.mjs';
import {INHERITED_FILM_BANK_ID,STANDARD_FILM_BANK_ID,registeredFilmedProfile,registeredFilmedProfileById} from '../../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import {studioCopyProfile} from '../../../../test/fixtures/native-room-game-material.mjs';
import {defaultCompositionSettings} from '../../../../packages/presentation/contracts/composition-settings.mjs';
import {stageGeometry} from '../../../../packages/presentation/compositor/geometry.js';
// Read only: Dealer Studio's material intake must accept the server's manifest as it is.
import {validateStudioMaterial} from '../../lib/dealers/studio-material-versions.mjs';

// No real provider call anywhere: every test injects fetchImpl.
const origin='https://studio.example.invalid',scope={environment:'test',workspaceId:'studio-test'};
const config={scope,apiBase:'/admin-app/api/admin',authBase:'/admin-app/api/auth',allowedOrigins:['https://public.example.invalid',origin],publicHosts:['public.example.invalid','studio.example.invalid']};
const env={OPENAI_API_KEY:'fixture-openai-key-not-real',CROUPIER_AI_IMAGE_ENABLED:'1',CROUPIER_AI_IMAGE_RENDERER_CHAIR:'gpt-image-2.5-flare'};
const url=origin+'/admin-app/api/layer-assets/generate';
const post=body=>new Request(url,{method:'POST',headers:{'content-type':'application/json',origin,'sec-fetch-site':'same-origin'},body:JSON.stringify(body)});
const chair={role:'chair',prompt:'Hög stol i mörkt läder',preset:'dark-luxury',count:1,dealerId:'jakob-2'};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
// A dealer with the standard bank's landings (a studio copy or an inheriting dealer).
const standard=registeredFilmedProfileById(INHERITED_FILM_BANK_ID),profileFor=id=>id==='jakob-2'?standard:registeredFilmedProfile(id);

function api({calls=[],settings=env,limiter=createAiImageDailyLimit(),...rest}={}) {
  return createAiBackgroundApi({authorize:async()=>({user:'Personal',role:'admin',scope}),config,setup:()=>aiImageSetup(settings),enabled:()=>aiImageEnabled(settings),
    templateFor:(dealerId,composition)=>filmedTableTemplate(dealerId,{profileFor,...(composition?{composition}:{})}),
    chairTemplateFor:(dealerId,composition)=>filmedChairTemplate(dealerId,{profileFor,...(composition?{composition}:{})}),
    log:()=>{},limiter,fetchImpl:async(target,init)=>{
      const body=JSON.parse(init.body);calls.push({target,body});
      const [width,height]=body.tools[0].size.split('x').map(Number);
      // Each proposal differs, as a real one does.
      const result=await sharp({create:{width,height,channels:3,background:{r:90,g:30+10*calls.length,b:30}}}).png().toBuffer();
      return Response.json({status:'completed',output:[{type:'image_generation_call',status:'completed',result:result.toString('base64')}]});
    },...rest});
}

test('the chair template sits behind the filmed dealer: centred on the dealer spot, at shoulder height, continuing behind the table',()=>{
  const template=filmedChairTemplate('jakob-2',{profileFor}),profile=profileFor('jakob-2');
  assert.ok(template);assert.equal(template.profileId,profile.id);
  assert.equal(filmedChairTemplate('Ogiltig'),null);assert.equal(filmedChairTemplate(''),null);
  assert.equal(filmedChairTemplate('astrid').profileId,profile.id,'a dealer without a profile of its own inherits the standard bank');
  // The image model's custom-size rules: multiples of 16, 1:3-3:1, at least 655,360 pixels.
  const size=filmedChairRequestSize(template);
  assert.equal(size.width%16,0);assert.equal(size.height%16,0);assert.ok(size.width*size.height>=655_360);
  assert.ok(Math.max(size.width/size.height,size.height/size.width)<=3);
  // Canvas -> scene through the same desktop stage the compositor uses for the dealer.
  const composition=defaultCompositionSettings(),geometry=stageGeometry({layout:'desktop',stage:{mobile:composition.mobile.dealer,desktop:composition.desktop.dealer}});
  const [a,,,d,e,f]=template.transform,scene=([x,y])=>[a*x+e,d*y+f];
  const [centre]=scene([template.chair.centre,0]);
  assert.ok(Math.abs(centre-(geometry.x+geometry.s*profile.positions.dealer.cx))<.5,'centred on the dealer spot');
  const [,top]=scene([0,template.chair.top]);
  assert.ok(top>=AI_BACKGROUND_CAMERA.lights.min*1080&&top<=AI_BACKGROUND_CAMERA.lights.max*1080,`top at y ${top}`);
  // The table body's back edge in the scene: the chair reaches below it, so the table hides its lower end.
  const table=filmedTableTemplate('jakob-2',{profileFor}),tableTop=geometry.y+geometry.s*(table.plane.offset.y+filmedTableBody(table).top/table.plane.scale);
  const [,bottom]=scene([0,template.chair.bottom]),[,back]=scene([0,template.chair.tableBack]);
  assert.ok(Math.abs(back-tableTop)<.5);assert.ok(bottom>tableTop);
  // Wider than the dealer card spot by far, inside the desktop dealer column.
  const [left]=scene([template.chair.centre-template.chair.half,0]),[right]=scene([template.chair.centre+template.chair.half,0]);
  assert.ok(left>=geometry.x&&right<=geometry.x+1080*geometry.s);
  // The binding scales with a smaller image and keeps the placement.
  const full=filmedChairBinding(template,{...template.canvas}),half=filmedChairBinding(template,{width:template.canvas.width/2|0,height:Math.round(template.canvas.height/2)});
  assert.deepEqual(full.sceneCanvas,CHAIR_SCENE_CANVAS);assert.equal(full.calibrationId,profile.id);assert.equal(full.tableId,undefined);
  assert.ok(Math.abs(half.transform[0]-2*full.transform[0])<.01);assert.equal(half.transform[4],full.transform[4]);
  assert.throws(()=>filmedChairBinding(template,{width:100,height:400}));
});

test('every preset has a chair look the mock-up accepts; the mask is the silhouette only',async()=>{
  const template=filmedChairTemplate('jakob-2',{profileFor});
  for (const {id} of AI_IMAGE_PRESETS) {
    const svg=filmedChairSvg(template,'reference',{look:AI_CHAIR_STYLES[id].look??undefined});
    const {width,height}=await sharp(Buffer.from(svg)).metadata();assert.deepEqual([width,height],[template.canvas.width,template.canvas.height]);
  }
  const mask=await sharp(Buffer.from(filmedChairSvg(template,'mask'))).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const alpha=(x,y)=>mask.data[(y*mask.info.width+x)*4+3];
  assert.equal(alpha(2,2),0,'outside the rounded corner');assert.equal(alpha(Math.round(template.chair.centre),Math.round(template.chair.top)+20),255);
  assert.throws(()=>filmedChairSvg(template,'boxes'));
});

test('a chair proposal uses the chair renderer, edits the mock-up and carries a V3 manifest the material intake accepts',async()=>{
  const calls=[],response=await api({calls}).handle(post({...chair,count:2,tableId:'paow-table-v1'}));
  assert.equal(response.status,200);
  const body=await response.json(),template=filmedChairTemplate('jakob-2',{profileFor}),size=filmedChairRequestSize(template),rendered=aiRenderSize(size);
  assert.deepEqual(body.chair,{dealerId:'jakob-2',profileId:'kevin-paow-c7138759',tableId:'paow-table-v1'});
  assert.deepEqual(body.model,{model:'gpt-6.1-sol',renderer:'gpt-image-2.5-flare',reasoning:'xhigh'});
  assert.equal(body.fit,undefined);assert.equal(calls.length,2);
  for (const {body:sent} of calls) {
    assert.deepEqual(sent.tools,[{type:'image_generation',model:'gpt-image-2.5-flare',size:`${rendered.width}x${rendered.height}`,quality:'max',output_format:'png',action:'edit'}]);
    const [part,mockup]=sent.input[0].content;
    for (const phrase of ['high-back chair','FRAME: the FIRST attached image','black tufted leather','PLACEMENT: dealer jakob-2, filmed profile kevin-paow-c7138759','FORBIDDEN']) assert.ok(part.text.includes(phrase),phrase);
    assert.match(mockup.image_url,/^data:image\/png;base64,/);
  }
  for (const image of body.images) {
    const bytes=Buffer.from(image.dataUrl.split(',')[1],'base64'),metadata=await sharp(bytes).metadata(),manifest=validateMediaStandardV3(image.manifest);
    assert.deepEqual([metadata.format,metadata.width,metadata.height],['webp',image.width,image.height]);
    assert.equal(image.check,null);
    assert.equal(manifest.kind,'chair');assert.equal(manifest.sha256,sha(bytes));assert.equal(manifest.size,bytes.length);assert.equal(manifest.contentType,'image/webp');
    assert.deepEqual([manifest.width,manifest.height],[metadata.width,metadata.height]);
    assert.deepEqual(manifest.binding,filmedChairBinding(template,{width:image.width,height:image.height,tableId:'paow-table-v1'}));
    assert.equal(manifest.provenance.recipeId,AI_CHAIR_RECIPE.recipeId);assert.match(manifest.provenance.sourceSha256,/^[a-f0-9]{64}$/);
    assert.match(manifest.assetVersion,/^ai-chair-[a-f0-9]{24}$/);
    // Cut to the silhouette: the top corner is transparent.
    const {data,info}=await sharp(bytes).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    assert.equal(data[3],0);assert.equal(info.channels,4);
    // The server's own byte facts and the table binding pass; placement stays unverified until reviewed.
    const report=checkMediaStandardV3(manifest,{sha256:sha(bytes),size:bytes.length,contentType:'image/webp',width:metadata.width,height:metadata.height},{tableId:'paow-table-v1',calibrationId:'kevin-paow-c7138759'});
    assert.equal(report.status,'unverified');
    assert.deepEqual(report.checks.filter(row=>row.status!=='passed').map(row=>row.id),['placement']);
    const material=validateStudioMaterial({kind:'studio-material',id:'0b6f2a3e-1c4d-4e5f-8a9b-0c1d2e3f4a5b',role:'chair',label:'AI · stol',
      pathname:`croupier/media/dealers/jakob-2/source/studio-material/0b6f2a3e-1c4d-4e5f-8a9b-0c1d2e3f4a5b/${manifest.sha256}.webp`,sha256:manifest.sha256,size:bytes.length,
      contentType:'image/webp',width:metadata.width,height:metadata.height,createdAt:1,requestHash:'a'.repeat(64),manifest:image.manifest});
    assert.deepEqual(material.manifest,manifest);
  }
  // Other bytes, another material version.
  assert.notEqual(body.images[0].manifest.assetVersion,body.images[1].manifest.assetVersion);
  // Without a table the binding names none; the profile is still the calibration.
  const plain=await (await api().handle(post(chair))).json();
  assert.equal(plain.images[0].manifest.binding.tableId,undefined);assert.equal(plain.chair.tableId,null);
});

test('the route draws the chair after the saved studio profile of the dealer; an invalid saved profile is refused before any provider call',async()=>{
  const copy=studioCopyProfile('jakob-2',STANDARD_FILM_BANK_ID),saved=filmedProfile=>async()=>({dealers:[{id:'jakob-2',label:'Jakob 2',filmedProfile}]});
  const calls=[],response=await api({calls,templateFor:undefined,chairTemplateFor:undefined,readProject:saved(copy)}).handle(post(chair));
  assert.equal(response.status,200);assert.equal((await response.json()).chair.profileId,copy.id);assert.equal(calls.length,1);
  const refused=[],answer=await api({calls:refused,templateFor:undefined,chairTemplateFor:undefined,readProject:saved({})}).handle(post(chair));
  assert.equal(answer.ok,false);assert.equal(refused.length,0);
});

test('invalid chair requests are refused without a provider call and without spending the cap',async()=>{
  const calls=[],limiter=createAiImageDailyLimit(),handler=api({calls,limiter});
  for (const body of [{...chair,dealerId:undefined},{...chair,dealerId:'Ogiltig'},{...chair,tableId:'bord med mellanslag'},{...chair,tableId:7},
    {role:'table',prompt:'Grönt bord',preset:'casino',count:1,dealerId:'jakob-2',tableId:'paow-table-v1'},
    {role:'background',prompt:'Lugn studio',preset:'dark-studio',count:1,tableId:'paow-table-v1'},
    {...chair,sceneTemplate:{id:'miljo',composition:{mobile:{}}}}]) {
    const response=await handler.handle(post(body));
    assert.equal(response.status,400,JSON.stringify(body));assert.equal((await response.json()).code,'ai_image_invalid_request');
  }
  assert.equal(calls.length,0);assert.equal(limiter.remaining(20),20);
});
