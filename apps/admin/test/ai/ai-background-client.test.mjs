import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import vm from 'node:vm';
import sharp from 'sharp';
import {AI_IMAGE_MESSAGES,AI_TABLE_MISFIT,adoptInRoom,adoptInTemplate,aiImageErrorMessage,aiReferenceMaterials,aiSceneTemplates,aiLandingsFor,aiTableDealers,aiTableFitsTemplate,aiTableShapePreview,aiTableWidthSuggestion,
  dataUrlFile,prepareMaterialReference,prepareReferenceImage,readAiImageStatus,registerAiProposal,requestAiProposals} from '../../components/admin/lib/ai-background.mjs';
import {AI_IMAGE_PRESETS} from '../../lib/ai-image-contract.mjs';
import {AI_TABLE_STYLES,aiTableLookFromColour} from '../../lib/ai-table-style.mjs';
import {nativeRoomMaterialFixture,studioCopyProfile} from '../../../../test/fixtures/native-room-game-material.mjs';
import {STANDARD_FILM_BANK_ID} from '../../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import {aiImageLabel,aiPlacementHash,aiTableLabelFit,sha256Hex} from '../../lib/ai-image-contract.mjs';
import {defaultCompositionSettings} from '../../../../packages/presentation/contracts/composition-settings.mjs';
import {layerAssetPath} from '../../../../packages/presentation/contracts/layer-asset-contract.mjs';
import {materialById} from '../../../../packages/presentation/contracts/material-catalog.mjs';
import {filmedTableSvg,filmedTableTemplate} from '../../lib/filmed-table-template.mjs';

const webp=async(width,height)=>sharp({create:{width,height,channels:3,background:{r:30,g:30,b:40}}}).webp().toBuffer();
const proposalOf=async(width=1920,height=1080)=>({id:'00000000-0000-4000-8000-00000000000a',dataUrl:'data:image/webp;base64,'+(await webp(width,height)).toString('base64'),width,height});

// The existing manual upload: prepare, private Blob put, commit. The fixture
// answers like layer-upload-service and records what the dialog sent.
function uploadServer(calls) {
  const id='00000000-0000-4000-8000-0000000000aa';let prepared;
  return async (url,init)=>{
    const body=JSON.parse(init.body);calls.push({url,method:init.method,credentials:init.credentials,body});
    if (body.operation==='prepare') {
      prepared=body;
      return Response.json({id,pathname:layerAssetPath({id,role:body.role,sha256:body.sha256,contentType:body.contentType}),clientToken:'client-token',ticket:'ticket'});
    }
    const {operation:_o,...asset}=prepared;
    return Response.json({id,project:{layerAssets:[{schemaVersion:1,id,...asset,pathname:layerAssetPath({id,role:asset.role,sha256:asset.sha256,contentType:asset.contentType})}]}});
  };
}

test('"Använd" registers the chosen background through the existing layer-asset upload with role and AI label',async()=>{
  const calls=[],puts=[],proposal=await proposalOf();
  const prompt='Lugn kvällsstudio med mjukt sidoljus och djupblå toner bakom dealern, utan föremål i mitten';
  const saved=await registerAiProposal(proposal,{role:'background',prompt},{fetchImpl:uploadServer(calls),put:async(pathname,file,options)=>{puts.push({pathname,file,options});return {pathname};}});
  assert.equal(saved.id,'00000000-0000-4000-8000-0000000000aa');
  assert.deepEqual(calls.map(row=>[row.url,row.method,row.credentials,row.body.operation]),
    [['/api/layer-assets/upload','POST','same-origin','prepare'],['/api/layer-assets/upload','POST','same-origin','commit']]);
  const bytes=Buffer.from(proposal.dataUrl.split(',')[1],'base64'),prepare=calls[0].body;
  assert.deepEqual(prepare,{operation:'prepare',role:'background',label:aiImageLabel(prompt),sha256:createHash('sha256').update(bytes).digest('hex'),
    size:bytes.length,contentType:'image/webp',width:1920,height:1080});
  assert.match(prepare.label,/^AI · Lugn kvällsstudio/);assert.ok(prepare.label.length<=80);assert.equal(Object.hasOwn(prepare,'game'),false);
  assert.equal(puts.length,1);assert.equal(puts[0].options.access,'private');assert.equal(puts[0].options.token,'client-token');
  assert.equal(puts[0].file.type,'image/webp');assert.equal(puts[0].file.size,bytes.length);
});

test('"Använd" for a table graphic registers a Blackjack table labelled with dealer and placement',async()=>{
  const calls=[],proposal=await proposalOf(1215,2074),fit={dealerId:'paow',placement:aiPlacementHash(defaultCompositionSettings())};
  await registerAiProposal(proposal,{role:'table',prompt:'Grön filt',fit},{fetchImpl:uploadServer(calls),put:async pathname=>({pathname})});
  assert.equal(calls[0].body.role,'table');assert.equal(calls[0].body.game,'blackjack');
  assert.equal(calls[0].body.label,`AI · Grön filt · paow · ${fit.placement}`);assert.deepEqual(aiTableLabelFit(calls[0].body.label),fit);
  assert.deepEqual([calls[0].body.width,calls[0].body.height],[1215,2074]);
  await assert.rejects(registerAiProposal(proposal,{role:'table',prompt:'Grön filt'},{fetchImpl:uploadServer([]),put:async pathname=>({pathname})}),/dealer och placering/);
  const long=aiImageLabel('x'.repeat(600),fit);assert.ok(long.length<=80);assert.deepEqual(aiTableLabelFit(long),fit);
});

test('proposal requests go to the one AI route and only fixed codes become text',async()=>{
  const sent=[],image=await proposalOf();
  const fetchImpl=async(url,init)=>{sent.push({url,init});return Response.json({ok:true,images:[image,{id:'x',dataUrl:'https://evil.invalid/x.png',width:1,height:1}],remaining:7});};
  const tableAnswer=async(url,init)=>{sent.push({url,init});return Response.json({ok:true,images:[image],remaining:7,fit:{dealerId:'paow',placement:'0a1b2c3d'}});};
  const withFit=await requestAiProposals({role:'table',prompt:'Filt',preset:'casino',count:1,dealerId:'paow'},{fetchImpl:tableAnswer});
  assert.deepEqual(withFit.fit,{dealerId:'paow',placement:'0a1b2c3d'});sent.length=0;
  await assert.rejects(requestAiProposals({role:'table',prompt:'Filt',preset:'casino',count:1,dealerId:'paow'},{fetchImpl}),/kunde inte skapas/,'a table answer without fit is refused');sent.length=0;
  const result=await requestAiProposals({role:'background',prompt:'Filt',preset:'casino',count:2,reference:'data:image/png;base64,AAAA'},{fetchImpl});
  assert.equal(sent[0].url,'/api/layer-assets/generate');assert.equal(sent[0].init.method,'POST');assert.equal(sent[0].init.credentials,'same-origin');
  assert.deepEqual(JSON.parse(sent[0].init.body),{role:'background',prompt:'Filt',preset:'casino',count:2,reference:'data:image/png;base64,AAAA'});
  assert.deepEqual(result,{images:[image],remaining:7,fit:null},'malformed proposals are dropped');
  await requestAiProposals({role:'background',prompt:'Studio',preset:'free',count:1,dealerId:'paow',sceneTemplate:{id:'miljö'}},{fetchImpl});
  assert.deepEqual(JSON.parse(sent[1].init.body),{role:'background',prompt:'Studio',preset:'free',count:1});
  const composition={mobile:{},desktop:{}};
  await requestAiProposals({role:'table',prompt:'Filt',preset:'casino',count:1,dealerId:'paow',sceneTemplate:{id:'paow-bord',composition}},{fetchImpl:tableAnswer});
  assert.deepEqual(JSON.parse(sent[2].init.body).sceneTemplate,{id:'paow-bord',composition},'the scene template and its composition go along');
  await requestAiProposals({role:'table',prompt:'Filt',preset:'casino',count:1,dealerId:'paow',sceneTemplate:null},{fetchImpl:tableAnswer});
  assert.equal(Object.hasOwn(JSON.parse(sent[3].init.body),'sceneTemplate'),false,'no template: the server uses the composition defaults');
  for (const [code,message] of Object.entries(AI_IMAGE_MESSAGES)) {
    const error=await requestAiProposals({role:'background',prompt:'Studio',preset:'free',count:1},{fetchImpl:async()=>Response.json({code,error:'secret provider text'},{status:503})}).catch(cause=>cause);
    assert.equal(aiImageErrorMessage(error),message);
  }
  assert.match(AI_IMAGE_MESSAGES.ai_image_unavailable,/^Inte anslutet\./);assert.match(AI_IMAGE_MESSAGES.ai_image_disabled,/^Inte påslaget\./);
  assert.equal(AI_IMAGE_MESSAGES.ai_image_budget_exhausted,'AI-budgeten är slut. Kontakta den som äger OpenAI-kontot.');
  assert.doesNotMatch(AI_IMAGE_MESSAGES.ai_image_budget_exhausted,/i morgon/);
  const unknown=await requestAiProposals({role:'background',prompt:'Studio',preset:'free',count:1},{fetchImpl:async()=>Response.json({code:'provider_said',error:'secret provider text'},{status:500})}).catch(cause=>cause);
  assert.equal(aiImageErrorMessage(unknown),'Förslagen kunde inte skapas. Försök igen.');assert.doesNotMatch(aiImageErrorMessage(unknown),/secret|provider/);
  assert.deepEqual(await readAiImageStatus({fetchImpl:async()=>Response.json({enabled:false,configured:false,problem:null,dailyLimit:0,remaining:0})}),{enabled:false,configured:false,problem:null,dailyLimit:0,remaining:0});
  assert.equal((await readAiImageStatus({fetchImpl:async()=>Response.json({enabled:true,configured:false,problem:'invalid_setting'})})).problem,'invalid_setting');
  assert.equal((await readAiImageStatus({fetchImpl:async()=>Response.json({enabled:true,configured:false,problem:'<script>'})})).problem,null);
  assert.equal(AI_IMAGE_MESSAGES.ai_image_misconfigured,'AI-inställningen är ogiltig. Kontakta den som driftar Scoutgaming.');
});

test('inspiration images: PNG, JPEG or WebP, shrunk in the browser to at most 1536 px and under 2 MB',async()=>{
  const png=await sharp({create:{width:20,height:20,channels:3,background:{r:1,g:2,b:3}}}).png().toBuffer();
  const measure=size=>async()=>size,never=async()=>assert.fail('small images are sent as they are');
  assert.equal(await prepareReferenceImage(new File([png],'bord.png',{type:'image/png'}),{measure:measure({width:1536,height:900}),shrink:never}),'data:image/png;base64,'+png.toString('base64'));
  const shrinks=[],jpeg=new Blob([new Uint8Array(1000)],{type:'image/jpeg'});
  const shrunk=await prepareReferenceImage(new File([png],'foto.png',{type:'image/png'}),{measure:measure({width:4000,height:3000}),shrink:async(_file,size,quality)=>{shrinks.push({size,quality});return jpeg;}});
  assert.match(shrunk,/^data:image\/jpeg;base64,/);assert.deepEqual(shrinks,[{size:{width:1536,height:1152},quality:.88}]);
  const big=new File([new Uint8Array(2*1024*1024)],'stor.webp',{type:'image/webp'}),qualities=[];
  await prepareReferenceImage(big,{measure:measure({width:1200,height:800}),shrink:async(_file,size,quality)=>{qualities.push([size.width,quality]);return quality<.7?jpeg:new Blob([new Uint8Array(2*1024*1024)]);}});
  assert.deepEqual(qualities,[[1200,.88],[1200,.75],[1200,.6]],'2 MB or more is re-encoded until it is under 2 MB');
  await assert.rejects(prepareReferenceImage(big,{measure:measure({width:1200,height:800}),shrink:async()=>new Blob([new Uint8Array(3*1024*1024)])}),/mindre än 2 MB/);
  await assert.rejects(prepareReferenceImage(new File([png],'bord.gif',{type:'image/gif'}),{measure:measure({width:20,height:20})}),/PNG, JPEG eller WebP/);
  await assert.rejects(prepareReferenceImage(new File([new Uint8Array(8*1024*1024+1)],'stor.jpg',{type:'image/jpeg'}),{measure:measure({width:20,height:20})}),/högst 8 MB/);
  assert.equal(dataUrlFile('data:image/webp;base64,'+png.toString('base64'),'a.webp').size,png.length);
  assert.throws(()=>dataUrlFile('https://example.invalid/a.webp','a.webp'));
});

test('labels and table dealers follow the layer contract and the filmed profile registry',()=>{
  assert.equal(aiImageLabel('  Mörk <studio>\n med   ljus '),'AI · Mörk studio med ljus');
  assert.ok(aiImageLabel('x'.repeat(600)).length<=80);assert.equal(aiImageLabel(''),'AI · bild');
  // Code dealers and dealers inheriting the standard bank; not a studio profile of its own or an invalid id.
  assert.deepEqual(aiTableDealers([{id:'astrid',label:'Astrid'},{id:'dragan',label:'Dragan'},{id:'ny',label:'Ny'},{id:'egen',label:'Egen',filmedProfile:{}},{id:'Ogiltig',label:'Ogiltig'}]).map(row=>row.id),['astrid','dragan','ny']);
  // A dealer with its saved studio profile is offered too, drawn after that profile (dealerLandingsProfile).
  const copy={id:'kopia',label:'Kopia',filmedProfile:studioCopyProfile('kopia',STANDARD_FILM_BANK_ID)};
  assert.deepEqual(aiTableDealers([copy,{id:'egen',label:'Egen',filmedProfile:{}}]).map(row=>row.id),['kopia']);
  assert.ok(aiTableShapePreview('kopia',undefined,'dark-luxury',{profileFor:aiLandingsFor({dealers:[copy]})}));
  const lanes=[{id:'roulette',label:'Roulette',dealers:['anna']},{id:'paow-bord',label:'PAOW-bord',dealers:['paow','dragan']},{id:'andra',label:'Andra',dealers:['paow']}];
  assert.deepEqual(aiSceneTemplates(lanes,'paow').map(row=>row.id),['paow-bord','andra'],'the first template that allows the dealer comes first');
  assert.deepEqual(aiSceneTemplates(lanes,'astrid'),[]);assert.deepEqual(aiSceneTemplates(undefined,'paow'),[]);
});

// Render the exported dialog's closed state: it compiles, resolves its client
// libraries and shows the trigger; table mode needs Blackjack and a filmed dealer.
const require=createRequire(import.meta.url),{transformSync}=require('next/dist/build/swc');
function loadTs(fileUrl) {
  const output=transformSync(readFileSync(fileUrl,'utf8'),{filename:fileURLToPath(fileUrl),jsc:{parser:{syntax:'typescript',tsx:true},transform:{react:{runtime:'automatic'}}},module:{type:'commonjs'}});
  const module={exports:{}},localRequire=createRequire(fileUrl);
  vm.runInNewContext(output.code,{module,exports:module.exports,require:name=>{
    // Portalens form.tsx importerar sin stilmall; den laddas av Next, inte här.
    if (name.endsWith('.css')) return {};
    if (name.startsWith('./')||name.startsWith('../')) for (const suffix of ['','.tsx','.ts','.mjs','.js']) {
      const path=fileURLToPath(new URL(name+suffix,fileUrl));if(!existsSync(path))continue;
      return /\.(mjs|js|json)$/.test(path)?localRequire(path):loadTs(pathToFileURL(path)).exports;
    }
    return localRequire(name);
  },process,URL,AbortController,Response,Request,Headers,fetch},{filename:fileURLToPath(fileUrl)});
  return {exports:module.exports,localRequire};
}
test('the exported dialog renders its trigger and stays closed until opened',()=>{
  const {exports:{AiBackgroundDialog},localRequire}=loadTs(new URL('../../components/admin/tools/ai-background-dialog.tsx',import.meta.url));
  const {createElement}=localRequire('react'),{renderToStaticMarkup}=localRequire('react-dom/server');
  const html=props=>renderToStaticMarkup(createElement(AiBackgroundDialog,{onRegistered:()=>assert.fail('closed dialog cannot register'),...props}));
  const closed=html({});
  // One trigger, "Skapa med AI", in the portal's form parts; their native dialog renders nothing until opened.
  assert.match(closed,/Skapa med AI<\/button>/);assert.doesNotMatch(closed,/Beskriv bakgrunden|Skapa bakgrund med AI|role="dialog"/);assert.doesNotMatch(closed,/disabled=""/);
  assert.match(closed,/<dialog[^>]*><\/dialog>/,'the closed dialog has no content');
  for (const id of ['dragan','astrid']) assert.doesNotMatch(html({role:'table',dealers:[{id,label:id}]}),/<button[^>]*disabled=""/,id);
  for (const props of [{role:'table',game:'roulette',dealers:[{id:'dragan',label:'Dragan'}]},{role:'table',dealers:[{id:'egen',label:'Egen',filmedProfile:{}}]},{disabled:true}]) {
    assert.match(html(props),/<button[^>]*disabled=""/,JSON.stringify(props));
  }
});

test('SHA-256 runs synchronously in the browser and matches Node',()=>{
  for (const text of ['','abc','å'.repeat(31),'x'.repeat(55),'x'.repeat(56),'x'.repeat(64),'y'.repeat(1000)]) {
    assert.equal(sha256Hex(text),createHash('sha256').update(text,'utf8').digest('hex'),text.slice(0,8));
  }
  const composition=defaultCompositionSettings(),moved=defaultCompositionSettings();moved.desktop.table.y=.05;
  assert.match(aiPlacementHash(composition),/^[a-f0-9]{8}$/);assert.notEqual(aiPlacementHash(moved),aiPlacementHash(composition));
  // Card geometry, game UI and table order do not move the graphic.
  const extra={...defaultCompositionSettings(),blackjackTables:[{tableId:'00000000-0000-4000-8000-0000000000aa',mobile:{},desktop:{}}]};
  assert.equal(aiPlacementHash(extra),aiPlacementHash(composition));
});

test('an AI table graphic fits only a scene template with its dealer landings and placement; all other material passes',()=>{
  const fit={dealerId:'dragan',placement:aiPlacementHash(defaultCompositionSettings())};
  const asset={role:'table',label:aiImageLabel('Grön filt',fit)},lane={dealers:['dragan']};
  assert.deepEqual(aiTableFitsTemplate(asset,lane),{ok:true},'no composition: the defaults it was drawn for');
  assert.deepEqual(aiTableFitsTemplate(asset,{dealers:['dragan'],composition:defaultCompositionSettings()}),{ok:true},'the explicit default placement it was drawn for');
  // The standard bank lands on Dragan's boxes, so a dealer inheriting it fits; no dealer or an invalid one does not.
  for (const same of [{dealers:['astrid']},{dealers:['dragan','ny-dealer']}]) assert.deepEqual(aiTableFitsTemplate(asset,same),{ok:true});
  for (const other of [{dealers:['dragan','Ogiltig']},{dealers:[]}]) {
    assert.deepEqual(aiTableFitsTemplate(asset,other),{ok:false,code:'ai_table_other_dealer',reason:AI_TABLE_MISFIT.ai_table_other_dealer});
  }
  const moved=defaultCompositionSettings();moved.mobile.table={width:1.58,x:0,y:.35};
  assert.deepEqual(aiTableFitsTemplate(asset,{dealers:['dragan'],composition:moved}),{ok:false,code:'ai_table_other_placement',reason:AI_TABLE_MISFIT.ai_table_other_placement});
  assert.equal(aiTableFitsTemplate(asset,{dealers:['dragan'],composition:{mobile:{}}}).code,'ai_table_other_placement');
  for (const material of [{role:'table',label:'Blackjack · grön filt'},{role:'background',label:asset.label},{role:'table',label:'Bord från AI, omdöpt'},null]) {
    assert.deepEqual(aiTableFitsTemplate(material,{dealers:['astrid'],composition:moved}),{ok:true});
  }
  // With the saved project a dealer's own landings count: a measured dealer landing elsewhere no longer fits Dragan's table.
  const own=id=>id==='egen'?{positions:{1:{cx:1,cy:1}},card:{width:1,height:1}}:aiLandingsFor({dealers:[]})(id);
  assert.deepEqual(aiTableFitsTemplate(asset,{dealers:['dragan','egen']}),{ok:true},'without the project every dealer without code film is the reserve');
  assert.equal(aiTableFitsTemplate(asset,{dealers:['dragan','egen']},{profileFor:own}).code,'ai_table_other_dealer');
  assert.deepEqual(aiTableFitsTemplate(asset,{dealers:['dragan','ny-dealer']},{profileFor:own}),{ok:true});
});

test('choosing a table in a scene template blocks a misfit AI graphic and explains why',()=>{
  const {exports:{LayerAssetSelect},localRequire}=loadTs(new URL('../../components/layer-selectors.tsx',import.meta.url));
  const {createElement}=localRequire('react'),{renderToStaticMarkup}=localRequire('react-dom/server');
  const placement=aiPlacementHash(defaultCompositionSettings()),asset=(id,label)=>({schemaVersion:1,id,role:'table',game:'blackjack',label,sha256:'a'.repeat(64),size:100,contentType:'image/webp',pathname:'x',width:1215,height:2074});
  const ai=asset('00000000-0000-4000-8000-0000000000a1',`AI · Grön filt · dragan · ${placement}`),manual=asset('00000000-0000-4000-8000-0000000000a2','Blackjack · eget bord');
  const lane=dealers=>({id:'miljö',label:'Miljö',dealers,layers:{table:{enabled:true,default:null,allowed:[]},background:{enabled:false,default:null,allowed:[],mode:'baked'}}});
  const html=props=>renderToStaticMarkup(createElement(LayerAssetSelect,{role:'table',assets:[ai,manual],onChange:()=>{},...props}));
  const fits=html({lane:lane(['dragan'])});
  assert.doesNotMatch(fits,/passar inte miljön/);assert.doesNotMatch(fits,/<option[^>]*disabled=""[^>]*value="00000000-0000-4000-8000-0000000000a1"|value="00000000-0000-4000-8000-0000000000a1"[^>]*disabled=""/);
  const other=html({lane:lane([])});
  assert.match(other,/value="00000000-0000-4000-8000-0000000000a1" disabled=""/);assert.match(other,/passar inte miljön/);
  assert.doesNotMatch(other,/value="00000000-0000-4000-8000-0000000000a2" disabled=""/,'manual material is never blocked');
  const chosen={...lane([]),layers:{...lane([]).layers,table:{enabled:true,default:ai.id,allowed:[ai.id]}}};
  assert.match(html({lane:chosen}),new RegExp('role="alert">'+ai.label.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+': Bordsgrafiken är ritad för en annan dealer'));
});

test('styles: the bolder presets come first, every preset has a table style, and "Fri" takes the inspiration\'s colour',()=>{
  assert.deepEqual(AI_IMAGE_PRESETS.map(row=>row.label),['Mörk lyx','Aggressiv neon','Klassiskt casino','Mörk studio','Varm lounge','Ljus studio','Fri']);
  assert.deepEqual(Object.keys(AI_TABLE_STYLES).sort(),AI_IMAGE_PRESETS.map(row=>row.id).sort());
  for (const [id,style] of Object.entries(AI_TABLE_STYLES)) assert.match(style.stroke,/^rgba\(/,id);
  assert.deepEqual(aiTableLookFromColour({r:20,g:120,b:60}),{felt:'#0d4f28',light:'#218b4b'},'kept dark enough for the white box stroke');
  assert.equal(aiTableLookFromColour({r:300,g:0,b:0}),null);
});

test('the dialog suggests Bordsbredd % from the dealer\'s reach',()=>{
  const suggestion=aiTableWidthSuggestion('dragan',defaultCompositionSettings());
  assert.equal(suggestion.changed,true);assert.deepEqual(suggestion.current.percent,{desktop:31.6,mobile:100});
  assert.deepEqual(suggestion.suggested.percent,{desktop:37.7,mobile:119});
  assert.ok(suggestion.suggested.share>=suggestion.range.min&&suggestion.suggested.share<=suggestion.range.max);
  assert.deepEqual(suggestion.suggested.tableWidth,{mobile:suggestion.suggested.composition.mobile.table.width,desktop:suggestion.suggested.composition.desktop.table.width});
  assert.deepEqual(aiTableWidthSuggestion('astrid',defaultCompositionSettings()),suggestion,'a dealer inheriting the standard bank gets the same reach');
  assert.equal(aiTableWidthSuggestion('Ogiltig',defaultCompositionSettings()),null);
});

test('the shape preview uses the provider geometry and cuts away pixels outside the server silhouette',async()=>{
  const composition=aiTableWidthSuggestion('dragan').suggested.composition;
  const template=filmedTableTemplate('dragan',{composition});
  for (const preset of ['casino','neon']) {
    const preview=aiTableShapePreview('dragan',composition,preset);
    assert.deepEqual([preview.width,preview.height],[template.canvas.width,template.canvas.height]);
    const actual=await sharp(Buffer.from(decodeURIComponent(preview.dataUrl.split(',')[1]))).ensureAlpha().raw().toBuffer();
    const expected=await sharp(Buffer.from(filmedTableSvg(template,'reference',{look:AI_TABLE_STYLES[preset].look})))
      .ensureAlpha().composite([{input:Buffer.from(filmedTableSvg(template,'mask')),blend:'dest-in'}]).raw().toBuffer();
    // Browser SVG masking and libvips compositing can round a boundary pixel by one.
    assert.equal(actual.length,expected.length);
    let differences=0;for(let at=0;at<actual.length;at++)if(Math.abs(actual[at]-expected[at])>2)differences++;
    assert.ok(differences<actual.length*.002,`${preset}: ${differences} changed channels`);
    assert.equal(actual[3],0,'the background and dealer remain visible outside the table');
    const at=(Math.round(template.dealer.center.y)*preview.width+Math.round(template.dealer.center.x))*4;
    assert.equal(actual[at+3],255,'dealer cards land on opaque felt');
  }
  const bad=structuredClone(composition);bad.mobile.table.y+=.2;
  assert.equal(aiTableShapePreview('dragan',bad,'casino'),null);
  assert.equal(aiTableShapePreview('Ogiltig',composition,'casino'),null);
});

test('library inspiration keeps catalogue identities and only lists registered, bounded images of the requested role',()=>{
  const source=(material,id)=>({id,role:'table',label:'old label',...materialById(material).sources[0]});
  const oak=source('blackjack-oak','00000000-0000-4000-8000-000000000001'),purple=source('blackjack-purple-rain','00000000-0000-4000-8000-000000000002');
  const references=aiReferenceMaterials([oak,purple,{...oak,id:'https://other.invalid/a.png'},{...oak,role:'background'},
    {...oak,contentType:'video/mp4'},{...oak,size:8*1024*1024+1}], 'table');
  assert.deepEqual(references.map(row=>[row.id,row.label]),[[oak.id,'Blackjack · Oak'],[purple.id,'Blackjack · Purple Rain']]);
  assert.deepEqual(references.map(row=>row.url),[oak,purple].map(row=>'/api/layer-assets/'+row.id));
});

test('library inspiration uses the authenticated media route, rejects foreign paths and errors, and bounds streamed bytes',async()=>{
  const id='00000000-0000-4000-8000-000000000001',bytes=await webp(32,32),calls=[],files=[];
  const prepare=async file=>{files.push(file);return 'prepared';};
  const fetchImpl=async(url,init)=>{calls.push({url,init});return new Response(bytes,{headers:{'content-type':'image/webp'}});};
  const controller=new AbortController();
  assert.equal(await prepareMaterialReference(id,{fetchImpl,signal:controller.signal,prepare}),'prepared');
  assert.equal(calls[0].url,'/api/layer-assets/'+id);assert.equal(calls[0].init.credentials,'same-origin');
  assert.equal(calls[0].init.redirect,'error');assert.equal(calls[0].init.signal,controller.signal);
  assert.equal(files[0].type,'image/webp');assert.deepEqual(Buffer.from(await files[0].arrayBuffer()),bytes);
  for (const invalid of ['https://evil.invalid/image.png','../secrets',id+'?url=https://evil.invalid']) {
    await assert.rejects(prepareMaterialReference(invalid,{fetchImpl:()=>assert.fail('no external fetch')}));
  }
  for(const response of [new Response(null,{status:403}),new Response('login',{headers:{'content-type':'text/html'}})]) {
    await assert.rejects(prepareMaterialReference(id,{fetchImpl:async()=>response,prepare}),/kunde inte hämtas/);
  }
  let cancelled=false;
  const oversized=new ReadableStream({start(stream){stream.enqueue(new Uint8Array(8*1024*1024));stream.enqueue(new Uint8Array(1));},cancel(){cancelled=true;}});
  await assert.rejects(prepareMaterialReference(id,{fetchImpl:async()=>new Response(oversized,{headers:{'content-type':'image/png'}}),prepare}),/högst 8 MB/);
  assert.equal(cancelled,true);assert.equal(files.length,1,'invalid responses never reach image preparation');
});

const TABLE='00000000-0000-4000-8000-0000000000a1';
test('"Använd i miljön och i spelbordet" posts one adopt request and reads only a matching receipt',async()=>{
  const sent=[],receipt={ok:true,operatorId:'north',roomId:'north-a',previousPackageRevision:7,packageRevision:8,projectRevision:'project-9',configVersion:'cfg-2',publishedAt:'2026-10-29T20:00:00.000Z',actor:'jakob',changes:[]};
  const input={operatorId:'north',roomId:'north-a',compositionId:'paow-bord',materials:[{role:'table',assetId:TABLE}],tableWidth:{mobile:1.19,desktop:.377},expectedProjectRevision:'project-8'};
  const ok=await adoptInRoom(input,{fetchImpl:async(url,init)=>{sent.push({url,init});return Response.json(receipt);}});
  assert.deepEqual(ok,{ok:true,receipt});
  assert.equal(sent.length,1);assert.equal(sent[0].url,'/api/admin/operator-package');assert.equal(sent[0].init.method,'POST');assert.equal(sent[0].init.credentials,'same-origin');
  assert.deepEqual(JSON.parse(sent[0].init.body),{action:'adopt-room-material',...input});
  const wrong=await adoptInRoom(input,{fetchImpl:async()=>Response.json({...receipt,roomId:'north-b'})});
  assert.equal(wrong.ok,false);assert.match(wrong.error,/kvittot/);
  const refused=await adoptInRoom(input,{fetchImpl:async()=>Response.json({error:'studio_release_invalid',code:'studio_release_invalid',reason:'studio_release_other_changes'},{status:422})});
  assert.equal(refused.ok,false);assert.equal(refused.reason,'studio_release_other_changes');assert.match(refused.error,/andra opublicerade ändringar.*Inget publicerades/);
  const lost=await adoptInRoom(input,{fetchImpl:async()=>{throw Error('offline');}});
  assert.equal(lost.ok,false);assert.match(lost.error,/Svaret kom inte fram/);
});

test('"Använd i miljön" without a spelbord saves the adopted scene template as the project draft',async()=>{
  const project=structuredClone(nativeRoomMaterialFixture({capture:false}).project),lane=project.lanes[0].id;
  const asset={schemaVersion:1,id:TABLE,role:'table',game:'blackjack',label:aiImageLabel('Mörk lyx',{dealerId:'dragan',placement:aiPlacementHash(defaultCompositionSettings())}),
    sha256:'b'.repeat(64),size:100,contentType:'image/webp',width:1215,height:2074};
  project.layerAssets=[...(project.layerAssets??[]),{...asset,pathname:layerAssetPath(asset)}];
  const saves=[];
  const result=await adoptInTemplate({project,compositionId:lane,materials:[{role:'table',assetId:TABLE}]},{save:async next=>{saves.push(next);return next;}});
  assert.equal(saves.length,1);assert.equal(result.lanes[0].layers.table.default,TABLE);assert.deepEqual(result.lanes[0].layers.table.allowed,[TABLE]);
  assert.equal(project.lanes[0].layers.table.default,null,'the loaded project is not changed in place');
  await assert.rejects(adoptInTemplate({project,compositionId:'saknas',materials:[{role:'table',assetId:TABLE}]},{save:async()=>assert.fail('nothing is saved')}),/Miljön finns inte/);
});
