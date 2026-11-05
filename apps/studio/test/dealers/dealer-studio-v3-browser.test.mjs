import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {dirname,resolve} from 'node:path';
import {build} from 'esbuild';
import {fixture,fakeImages,scope,MP4,sha} from '../fixtures/dealer-forge-fixture.mjs';
import {createDealerForgeApi} from '../../lib/dealers/dealer-forge-api.mjs';
import {inspectStudioImage} from '../../lib/dealers/dealer-forge-images.mjs';

const browserModule=process.env.CROUPIER_BROWSER_FIXTURE_MODULE;
const skip=browserModule?false:'set CROUPIER_BROWSER_FIXTURE_MODULE (required in browser CI)';
const origin='https://dealer-studio-v3.fixture.invalid',base='/api/forge/paow/studio';
const studio=dirname(dirname(dirname(fileURLToPath(import.meta.url)))),client=resolve(studio,'client');
let bundle;
async function source(){return bundle??=build({stdin:{resolveDir:studio,loader:'tsx',contents:`
  import React from 'react';import{createRoot}from'react-dom/client';import{DealerStudioV3}from'./client/admin/components/studio/dealer-studio-v3';
  createRoot(document.getElementById('root')).render(<DealerStudioV3 dealerId="paow" workspace={null} onChanged={()=>{}} onDirtyChange={dirty=>{window.__versionDirty=dirty;}}/>);`},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
  define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_LAB_BASE_PATH':'""','process.env.NEXT_PUBLIC_ADMIN_WORKSPACE':'"1"'},
  alias:{react:resolve(studio,'node_modules/react'),'react-dom':resolve(studio,'node_modules/react-dom')},plugins:[{name:'isolated-v3',setup(builder){
    builder.onResolve({filter:/\/ai-background-dialog$/},()=>({path:'ai',namespace:'fixture'}));
    builder.onResolve({filter:/upload-native-video\.mjs$/},()=>({path:'upload',namespace:'fixture'}));
    builder.onLoad({filter:/.*/,namespace:'fixture'},args=>({contents:args.path==='ai'?'export const AiBackgroundDialog=()=>null;':
      'export async function uploadNativeVideo(file,classification){const r=await fetch("/__video",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({classification,size:file.size})});if(!r.ok)throw Error("Uppladdningen misslyckades");return r.json();}'}));
  }}]}).then(result=>result.outputFiles[0].text);}
// A new version is an explicit choice (Nytt underlag); `compose:false` opens the tab as a person does, without one.
async function withPage(width,run,setup=()=>{},{compose=true}={}){
  const {chromium}=await import(pathToFileURL(browserModule).href),browser=await chromium.launch({headless:true,...(process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL?{channel:process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL}:{})});
  const context=await browser.newContext({viewport:{width,height:1000}}),page=await context.newPage();page.setDefaultTimeout(12000);
  const f=fixture({images:{...fakeImages(),inspectStudioImage}}),errors=[],responses=[];let uploads=0,failNextSave=false;
  await setup(f);
  const api=createDealerForgeApi({config:{scope,unifiedUi:true,apiBase:'/api/admin',authBase:'/api/auth',allowedOrigins:[origin],publicHosts:[new URL(origin).host]},authorize:async()=>({user:'tester',role:'admin',scope})},{service:f.service});
  page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin!==origin){errors.push('external-request:'+url.origin);return route.abort();}
    if(request.isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="sv"><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;font:16px system-ui}img,video{max-width:100%}button,input,textarea,select{font:inherit;max-width:100%}table{max-width:100%}#root{max-width:100vw}</style><div id="root"></div><script src="/app.js"></script></html>'});
    if(url.pathname==='/app.js')return route.fulfill({contentType:'text/javascript',body:await source()});
    if(url.pathname==='/__video'){
      uploads++;const {classification}=request.postDataJSON(),id=randomUUID(),sha256=sha(MP4);
      await f.repository.registerMedia({id,sha256,size:MP4.length,contentType:'video/mp4',pathname:`croupier/media/dealers/paow/review/uploads/${id}/${sha256}.mp4`,classification});
      return route.fulfill({json:{id,duplicate:false}});
    }
    if(url.pathname.startsWith('/api/videos/'))return route.fulfill({contentType:'video/mp4',body:MP4});
    if(url.pathname.startsWith(base)){
      if(request.method()==='POST'&&failNextSave){failNextSave=false;return route.fulfill({status:409,json:{message:'Samtidig ändring. Läs in senaste.'}});}
      // Chromium's intercepted synthetic HTTPS request omits Fetch Metadata.
      // The fixture supplies same-origin transport only after the origin fence above;
      // real absent/cross-site headers are separately rejected by native-request tests.
      const headers=new Headers(await request.allHeaders());if(!headers.has('sec-fetch-site'))headers.set('sec-fetch-site','same-origin');
      const response=await api.handle(new Request(request.url(),{method:request.method(),headers,...(!['GET','HEAD'].includes(request.method())?{body:request.postDataBuffer()}:{})}));
      responses.push({method:request.method(),origin:request.headers().origin,site:request.headers()['sec-fetch-site'],status:response.status,error:response.ok?null:await response.clone().text()});
      return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
    }
    return route.fulfill({status:404,body:'isolated'});
  });
  try{await page.goto(origin+'/admin/dealers/paow?flik=studio');
    const startNew=page.getByRole('button',{name:'Nytt underlag',exact:true});await startNew.waitFor();
    if(compose){await page.waitForFunction(()=>!document.querySelector('[data-action="new-version"]').disabled);await startNew.click();
      await page.getByRole('textbox',{name:'Namn',exact:true}).waitFor();await page.waitForFunction(()=>!document.querySelector('fieldset').disabled);}
    await run({page,f,uploads:()=>uploads,failNextSave:()=>{failNextSave=true;}});assert.deepEqual(errors,[]);
  }catch(error){throw new Error('Visible fixture status: '+(await page.locator('[role="alert"]').allTextContents()).join(' | ')+'; API: '+JSON.stringify(responses)+'; Browser errors: '+errors.join(' | '),{cause:error});
  }finally{await context.close();await browser.close();}
}

// Jakobs fynd på fliken Miljö (2026-11-05): opening the tab creates no draft, says nothing about unsaved work and
// does not hold the page; the empty form appears only after Nytt underlag, and an untouched form is no draft either.
test('opening Miljö creates no version draft: no form, no warning, leaving is free; Nytt underlag opens a clean form',{skip},()=>withPage(1440,async({page})=>{
  await page.locator('[data-empty="no-version"]').waitFor();
  assert.equal(await page.getByRole('textbox',{name:'Namn',exact:true}).count(),0,'no empty form on open');
  assert.equal(await page.locator('[role="alert"]').count(),0,'no unsaved warning');
  const dirty=()=>page.evaluate(()=>window.__versionDirty===true);
  // The page's in-app navigation asks before it leaves (entry.tsx); true means nothing held it.
  const leave=()=>page.evaluate(()=>window.dispatchEvent(new CustomEvent('scout:navigate',{cancelable:true,detail:{href:'/admin/dealers/paow?flik=tal'}})));
  assert.equal(await dirty(),false,'nothing is unsaved on open');assert.equal(await leave(),true,'leaving is free');
  await page.getByRole('button',{name:'Nytt underlag',exact:true}).click();
  const name=page.getByRole('textbox',{name:'Namn',exact:true});await name.waitFor();
  const placeholder=await name.getAttribute('placeholder');assert.match(placeholder,/^Till exempel Paow · lugn vila$/i,'the example uses the dealer name');
  assert.equal(await dirty(),false,'an untouched form is no draft');assert.equal(await leave(),true);
  await name.fill('Ändrad');await page.waitForFunction(()=>window.__versionDirty===true);
  assert.equal(await leave(),false,'a changed form holds the page');
  await page.getByRole('alert').getByText('Spara versionen eller kasta utkastet innan du lämnar sidan.',{exact:false}).waitFor();
  await name.fill('');await page.waitForFunction(()=>window.__versionDirty===false);
  assert.equal(await leave(),true,'back to the blank form is no draft');
},()=>{},{compose:false}));

for(const width of [1440,390])test(`Studio at ${width}px saves immutable revisions and keeps an unsaved copy through navigation`,{skip},()=>withPage(width,async({page,f})=>{
  await page.getByRole('textbox',{name:'Namn',exact:true}).fill('Kevin · underlag');
  await page.getByRole('textbox',{name:'Beskrivning',exact:true}).fill('Vit skjorta. Första versionen.');
  // The environment link leads to Miljöer (Lager och placering, or the list when the dealer has no environment yet); the unsaved version guards it.
  await page.getByRole('link',{name:/^(Öppna i Lager och placering|Till Miljöer)/}).click();
  await page.getByRole('alert').getByText(/Spara versionen eller kasta/).waitFor();
  assert.equal(new URL(page.url()).pathname,'/admin/dealers/paow');
  await page.getByRole('button',{name:'Spara ny version',exact:true}).click();
  await page.getByRole('heading',{name:'Tekniska kontroller',exact:true}).waitFor();
  assert.equal(await page.getByRole('table').getByText('Ej verifierad',{exact:true}).count(),4);
  // The saved version is selected in the list, which says so without relying on colour.
  assert.equal(await page.getByRole('button',{name:/^Version 1.*Kevin/,pressed:true}).count(),1);
  await page.getByRole('button',{name:'Utgå från denna version',exact:true}).click();
  await page.getByRole('textbox',{name:'Beskrivning',exact:true}).fill('Andra versionens beskrivning.');
  await page.getByRole('button',{name:'Spara ny version',exact:true}).click();
  await page.getByRole('status').getByText(/Version 2 sparad/).waitFor();
  const versions=f.store.profiles.get('paow').profile.studioVersions;
  assert.equal(versions.length,2);assert.equal(versions[0].description,'Vit skjorta. Första versionen.');
  assert.equal(versions[1].description,'Andra versionens beskrivning.');
  await page.reload();await page.getByRole('button',{name:/Version 1.*Kevin/}).click();
  await page.getByText('Vit skjorta. Första versionen.',{exact:true}).first().waitFor();
  assert.equal(f.submitted.length,0);assert.equal(f.projectSaves.length,0);
}));

test('pasted image survives a failed commit, refresh and retry, with exact bytes in the retained version',{skip},()=>withPage(1440,async({page,f,failNextSave})=>{
  const sharp=(await import('sharp')).default,bytes=await sharp({create:{width:64,height:96,channels:4,background:'#446688'}}).png().toBuffer();
  await page.getByRole('group',{name:'Klistra in eller släpp underlag'}).evaluate((target,encoded)=>{
    const raw=atob(encoded),data=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)data[i]=raw.charCodeAt(i);
    const transfer=new DataTransfer();transfer.items.add(new File([data],'reference.png',{type:'image/png'}));
    target.dispatchEvent(new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true}));
  },bytes.toString('base64'));
  await page.getByRole('textbox',{name:'Namn',exact:true}).fill('Bildreferens');
  failNextSave();await page.getByRole('button',{name:'Spara ny version',exact:true}).click();
  await page.getByRole('alert').getByText(/Samtidig ändring/).waitFor();
  assert.equal(await page.getByRole('textbox',{name:'Namn',exact:true}).inputValue(),'Bildreferens');
  await page.getByRole('button',{name:'Läs in senaste',exact:true}).click();
  await page.getByText(/Senaste versionerna är inlästa/).waitFor();
  await page.getByRole('button',{name:'Spara ny version',exact:true}).click();
  await page.getByRole('heading',{name:'Tekniska kontroller',exact:true}).waitFor();
  const version=f.store.profiles.get('paow').profile.studioVersions[0];
  assert.equal(version.source.sha256,sha(bytes));assert.deepEqual(f.blobs.get(version.source.pathname),bytes);
  assert.equal(version.source.width,64);assert.equal(version.source.height,96);
}));

test('a video commit failure retains the uploaded media ID and does not upload a second copy on retry',{skip},()=>withPage(1440,async({page,f,uploads,failNextSave})=>{
  await page.getByLabel('Välj dealerfoto eller video',{exact:true}).setInputFiles({name:'silent-idle.mp4',mimeType:'video/mp4',buffer:MP4});
  failNextSave();await page.getByRole('button',{name:'Spara ny version',exact:true}).click();
  await page.getByRole('alert').getByText(/Samtidig ändring/).waitFor();
  assert.equal(uploads(),1);
  await page.getByRole('button',{name:'Spara ny version',exact:true}).click();
  await page.getByRole('heading',{name:'Tekniska kontroller',exact:true}).waitFor();
  assert.equal(uploads(),1);assert.equal(f.media.size,1);assert.equal(f.projectSaves.length,0);
  assert.equal(f.store.profiles.get('paow').profile.studioVersions[0].source.kind,'video');
}));

test('changing a material removes its former manifest; imported metadata can also be removed explicitly',{skip},async()=>{
  const id=randomUUID(),sha256='a'.repeat(64),asset={schemaVersion:1,id,role:'background',label:'Testbakgrund',sha256,size:48,contentType:'image/png',width:1920,height:1080,pathname:`croupier/media/backgrounds/${id}/${sha256}.png`};
  const manifest={schemaVersion:1,standard:{id:'scoutgaming-media-v3',revision:1},kind:'background',assetVersion:randomUUID(),sha256,size:48,contentType:'image/png',width:1920,height:1080,binding:{sceneCanvas:{width:1920,height:1080}}};
  await withPage(1440,async({page,f})=>{
    await page.getByRole('textbox',{name:'Namn',exact:true}).fill('Med bakgrund');
    await page.getByRole('textbox',{name:'Beskrivning',exact:true}).fill('Version med manifest');
    await page.getByLabel('Bakgrund',{exact:true}).selectOption(id);
    await page.getByText('V3-metadata och kompatibilitet',{exact:true}).click();
    const file={name:'background.v3.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(manifest))};
    await page.getByLabel('Importera V3-manifest',{exact:true}).setInputFiles(file);
    await page.getByRole('button',{name:'Ta bort metadata för background',exact:true}).click();
    await page.getByLabel('Importera V3-manifest',{exact:true}).setInputFiles(file);
    await page.getByRole('button',{name:'Ta bort metadata för background',exact:true}).waitFor();
    await page.getByRole('button',{name:'Spara ny version',exact:true}).click();
    await page.getByRole('button',{name:'Utgå från denna version',exact:true}).click();
    await page.getByLabel('Bakgrund',{exact:true}).selectOption('');
    await page.getByRole('button',{name:'Spara ny version',exact:true}).click();
    await page.getByRole('status').getByText(/Version 2 sparad/).waitFor();
    const versions=f.store.profiles.get('paow').profile.studioVersions;
    assert.deepEqual(versions[0].manifests.background,manifest);
    assert.equal(versions[1].background,null);assert.deepEqual(versions[1].manifests,{});
  },f=>{f.documents.get('project').value.layerAssets=[asset];});
});

test('table and chair uploads remain versioned after a conflict and freeze their paired manifests on save',{skip},()=>withPage(390,async({page,f,failNextSave})=>{
  const sharp=(await import('sharp')).default,bytes=await sharp({create:{width:80,height:48,channels:4,background:{r:10,g:50,b:20,alpha:.5}}}).webp({lossless:true}).toBuffer();
  for(const role of ['table','chair']){
    await page.getByRole('button',{name:'Lägg till material',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Ny materialversion'});
    await dialog.getByLabel('Materialbild',{exact:true}).setInputFiles({name:role+'.webp',mimeType:'image/webp',buffer:bytes});
    if(role==='table'){
      await dialog.getByLabel('Materialbild',{exact:true}).setInputFiles({name:'too-large.webp',mimeType:'image/webp',buffer:Buffer.alloc(4*1024*1024)});
      await dialog.getByRole('alert').getByText(/Välj PNG/).waitFor();
      assert.equal(await dialog.getByRole('button',{name:'Spara materialversion',exact:true}).isDisabled(),true);
      await dialog.getByLabel('Materialbild',{exact:true}).setInputFiles({name:role+'.webp',mimeType:'image/webp',buffer:bytes});
    }
    const manifest={schemaVersion:1,standard:{id:'scoutgaming-media-v3',revision:1},kind:role,assetVersion:randomUUID(),sha256:sha(bytes),size:bytes.length,contentType:'image/webp',width:80,height:48,binding:{sceneCanvas:{width:1920,height:1080},tableId:'paired-table',transform:[1,0,0,1,300,600]}};
    await dialog.getByLabel('Materialets V3-manifest',{exact:true}).setInputFiles({name:role+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(manifest))});
    await dialog.getByRole('button',{name:'Ta bort metadata',exact:true}).waitFor();
    if(role==='chair')failNextSave();
    await dialog.getByRole('button',{name:'Spara materialversion',exact:true}).click();
    if(role==='chair'){
      await dialog.getByRole('alert').getByText(/Samtidig ändring/).waitFor();
      await dialog.getByRole('button',{name:'Uppdatera versioner',exact:true}).click();
      await dialog.getByText(/Senaste versionen är inläst/).waitFor();
      await dialog.getByRole('button',{name:'Spara materialversion',exact:true}).click();
    }
    await dialog.waitFor({state:'hidden'});
  }
  await page.getByRole('textbox',{name:'Namn',exact:true}).fill('Mitt möbelpar');
  await page.getByRole('button',{name:'Spara ny version',exact:true}).click();
  await page.getByRole('heading',{name:'Tekniska kontroller',exact:true}).waitFor();
  const profile=f.store.profiles.get('paow').profile,version=profile.studioVersions[0];
  assert.equal(profile.studioMaterials.length,2);assert.equal(f.blobs.size,2);
  assert.equal(version.manifests.table.binding.tableId,version.manifests.chair.binding.tableId);
  assert.equal(f.projectSaves.length,0);assert.equal(f.submitted.length,0);
  await page.reload();await page.getByRole('button',{name:/Version 1.*Mitt möbelpar/}).click();
  await page.getByLabel('Stol i underlagsvyn',{exact:true}).waitFor();
}));
