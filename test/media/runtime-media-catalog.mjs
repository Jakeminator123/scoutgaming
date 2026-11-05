import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm,access} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {buildRuntimeMediaCatalog} from '../../tools/build-runtime-media-catalog.mjs';
import {createStudioMediaRuntime} from '../../apps/studio/lib/studio-media-runtime.mjs';
import {createRegisteredDealerIdle} from '../../packages/presentation/server/registered-dealer-idle.mjs';
import {createStudioMemoryPool} from '../fixtures/studio-memory-pool.mjs';
import {readRuntimeCatalogFixture} from '../fixtures/runtime-media-catalog.mjs';
import {withSyntheticBank} from '../fixtures/presentation-bank.mjs';
import {createStudioRepository} from '../../packages/studio-registry/server/document-repository.mjs';
import {createSeedProject,addDealer} from '../../packages/presentation/contracts/studio-model.mjs';
const source=fileURLToPath(new URL('../../',import.meta.url));
test('shared deployment catalog matches original authoring metadata',async()=>{await buildRuntimeMediaCatalog(resolve(source),{check:true});});
test('historical catalog remains readable while only an explicitly saved cloud idle can play without dealer directories',async t=>{
  const root=await mkdtemp(join(tmpdir(),'croupier-catalog-'));
  t.after(async()=>{assert.equal(dirname(root),resolve(tmpdir()));await rm(root,{recursive:true,force:true});});
  await assert.rejects(access(join(root,'media')));
  const scope={environment:'catalog_test',workspaceId:'croupier'},pool=createStudioMemoryPool(),repository=createStudioRepository({pool,scope});
  // A historical catalogue still carries a bank; the repository's own catalogue no longer does.
  pool.seedRuntimeCatalog(scope,withSyntheticBank(readRuntimeCatalogFixture()));
  const dealers=['paow','jakob-2','dragge'],sha256='b'.repeat(64);
  let project=createSeedProject();
  for(const dealer of dealers)project=addDealer(project,dealer,dealer);
  const clips=dealers.map((dealer,index)=>({dealer,id:`11111111-1111-4111-8111-11111111111${index}`}));
  for(const {dealer,id}of clips){
    const line=project.lines.find(row=>row.dealerId===dealer&&row.eventId==='idle.ready');
    line.variants.find(row=>row.id===line.baselineVariantId).videoGenerationId=id;
  }
  await repository.initializeDocument('project',{value:project,revision:'catalog-project',actor:'fixture'});
  await repository.initializeDocument('administration',{value:{rooms:[],legacyClipReview:{sourceSha256:'a'.repeat(64),neverAgain:{}}},revision:'catalog-admin',actor:'fixture'});
  for(const {dealer,id}of clips)await repository.registerMedia({id,sha256,size:32,contentType:'video/mp4',pathname:'croupier/media/dealers/'+dealer+'/review/uploads/'+id+'/'+sha256+'.mp4',classification:{dealerId:dealer,eventId:'idle.ready',kind:'idle',role:'standard',situation:'',label:dealer+' idle',notes:''}},{actor:'fixture'});
  const env={BLOB_READ_WRITE_TOKEN:'fixture'};
  const media=createStudioMediaRuntime({repository,scope,repositoryRoot:root,env});
  const idle=createRegisteredDealerIdle({registryLoader:media.videoRegistry});
  for(const dealer of ['astrid','vera','amira','mei'])assert.equal(await idle(dealer,project),null,'catalog metadata cannot supply a missing saved baseline');
  const inventory=await media.videoRegistry();
  for(const {dealer,id}of clips){
    assert.deepEqual(await idle(dealer,project),{dealerId:dealer,mediaId:id,sha256,available:true});
    assert.equal(await idle(dealer,{...project,lines:[]}),null,'registered identity alone cannot supply an idle');
    assert.equal(inventory.videos.find(row=>row.id===id).dealer,dealer);
  }
  assert.ok(inventory.families.length>0);
});

test('deployment catalog rebuilds from the layout alone and matches the committed documents',async t=>{
 const {readFile,writeFile}=await import('node:fs/promises');
 const root=await mkdtemp(join(tmpdir(),'croupier-retired-catalog-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const put=async(path,content)=>{const file=join(root,path);await mkdir(dirname(file),{recursive:true});await writeFile(file,content);};
 await put('media/layout.json',await readFile(join(source,'media/layout.json')));
 const legacy=JSON.parse(await readFile(join(source,'media/catalog/legacy.json'),'utf8'));
 for(const [path,content]of Object.entries(legacy.entries))await put(path,content);
 const result=await buildRuntimeMediaCatalog(root);assert.equal(result.metadataSources,Object.keys(legacy.entries).length);
 for(const name of ['presentation.json','legacy.json'])
  assert.equal(await readFile(join(root,'media/catalog',name),'utf8'),await readFile(join(source,'media/catalog',name),'utf8'),name);
});
test('deployment catalog without a presentation bank keeps game metadata and writes the empty presentation',async t=>{
 const {readFile,writeFile}=await import('node:fs/promises'),{createHash}=await import('node:crypto');
 const {PRESENTATION_BANK_PATH}=await import('../../tools/media-layout.mjs');
 const {mediaBlobPath,MEDIA_MIME}=await import('../../packages/studio-registry/server/private-media-contract.mjs');
 const {createEmptyRuntimeMediaCatalog,validateRuntimeMediaCatalog}=await import('../../packages/studio-registry/server/runtime-catalog.mjs');
 const root=await mkdtemp(join(tmpdir(),'croupier-bankless-catalog-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const put=async(path,content)=>{const file=join(root,path);await mkdir(dirname(file),{recursive:true});await writeFile(file,content);};
 const metadata=JSON.stringify({fixture:{label:'game configuration'}}),bytes=Buffer.from(metadata),sha256=createHash('sha256').update(bytes).digest('hex');
 const layout={schemaVersion:1,roots:{},files:[
  {path:'game/runtime/assets/fixture-config.json',legacyPath:'web/public/assets/fixture-config.json',access:'public',sha256,size:bytes.length,publicUrl:'/assets/fixture-config.json'},
  {path:'game/runtime/assets/fixture-table.png',legacyPath:'web/public/assets/fixture-table.png',access:'public',sha256:'c'.repeat(64),size:12,publicUrl:'/assets/fixture-table.png'}]};
 await put('media/layout.json',JSON.stringify(layout));await put('media/game/runtime/assets/fixture-config.json',metadata);
 assert.deepEqual(await buildRuntimeMediaCatalog(root),{files:2,metadataSources:1});
 const presentation=JSON.parse(await readFile(join(root,'media/catalog/presentation.json'),'utf8'));
 assert.deepEqual(presentation,createEmptyRuntimeMediaCatalog().presentation);
 const legacy=JSON.parse(await readFile(join(root,'media/catalog/legacy.json'),'utf8'));
 assert.deepEqual(legacy,{schemaVersion:2,entries:{'media/game/runtime/assets/fixture-config.json':metadata}});
 await buildRuntimeMediaCatalog(root,{check:true});
 // The generated documents form a valid catalogue with an indexed public asset.
 const blobIndex={schemaVersion:1,namespace:'croupier/media',verification:'readback-sha256',files:layout.files.map(row=>{
  const id=`${row.sha256.slice(0,8)}-${row.sha256.slice(8,12)}-${row.sha256.slice(12,16)}-${row.sha256.slice(16,20)}-${row.sha256.slice(20,32)}`,extension=row.path.split('.').at(-1);
  return {logicalPath:row.path,id,sha256:row.sha256,size:row.size,access:row.access,legacyUrls:[row.publicUrl],
   storage:{provider:'vercel-blob',pathname:mediaBlobPath(dirname(row.path),id,row.sha256,extension),sha256:row.sha256,size:row.size,contentType:MEDIA_MIME[extension]}};
 })};
 assert.equal(validateRuntimeMediaCatalog({schemaVersion:1,layout,blobIndex,presentation,legacy}).presentation.items.length,0);
 // A layout that still lists a bank cannot silently become a catalogue without one.
 layout.files.push({path:PRESENTATION_BANK_PATH+'/lab-video-manifest.json',legacyPath:'fixture/lab-video-manifest.json',access:'source',sha256:'d'.repeat(64),size:2});
 await put('media/layout.json',JSON.stringify(layout));
 await assert.rejects(buildRuntimeMediaCatalog(root),/presentation bank/);
});
test('retired dealer media, public aliases and Blob pointers are gone from the committed registers',async()=>{
 const {readFile}=await import('node:fs/promises');const {resolvePublicMedia}=await import('../../tools/media-layout.mjs');
 assert.equal(resolvePublicMedia('/review/amira-green-speak/win.mp4'),null);
 for(const url of ['/review/astrid-green-speak/speak.json','/assets/table.png','/assets/room-extended.png','/scene.jpg','/dealer-fallback.png',
  '/kevin-cards/back-scout.png','/bo/img/scout-mark.png','/review/astrid-green-speak/win.mp4','/review/astrid-seam-repair/back-fc3615057eaa.mp4','/lab/astrid-pilot.mp4','/dealers/astrid-hands/streams/index.json'])assert.equal(resolvePublicMedia(url),null);
 const index=JSON.parse(await readFile(join(source,'media/blob-index.json'),'utf8')),layout=JSON.parse(await readFile(join(source,'media/layout.json'),'utf8'));
 assert.equal(layout.files.some(row=>row.path.startsWith('dealers/')),false,'no dealer media remains in the layout');
 assert.equal(index.files.some(row=>row.logicalPath.startsWith('dealers/')),false,'no dealer media remains in the Blob index');
 for(const dealer of ['vera','mei','amira','johanna','astrid']){
  assert.equal(index.files.some(row=>row.logicalPath.startsWith(`dealers/${dealer}/`)),false);
  assert.equal(index.files.some(row=>row.logicalPath===`site/runtime/backoffice/img/${dealer}-portrait.jpg`),false);
  for(const url of [`/lab/${dealer}-pilot.mp4`,`/lab/${dealer}-pilot-debug.mp4`,`/bo/img/${dealer}-portrait.jpg`])assert.equal(resolvePublicMedia(url),null);
 }
 assert.equal(resolvePublicMedia('/dealer-hands/streams/index.json'),null);
 assert.equal(resolvePublicMedia('/speech-media.json'),null);
});
test('the committed public rows are exactly the media the game client requests',async()=>{
 const {readFile}=await import('node:fs/promises'),{execFileSync}=await import('node:child_process');
 const {resolvePublicMedia}=await import('../../tools/media-layout.mjs');
 // Read the client's own relative and root asset requests (url('assets/x'), load('assets/x'), Audio('sfx/x')).
 const files=execFileSync('git',['ls-files','-z','--','services/game/public'],{cwd:source,encoding:'utf8'}).split('\0')
  .filter(path=>/\.(?:css|html|m?js)$/.test(path)&&!path.startsWith('services/game/public/vendor/'));
 const requested=new Set();
 for(const path of files){
  const text=await readFile(join(source,path),'utf8');
  // A built path cannot be read statically (templates, a prefix variable, a bare folder
  // literal or concatenation); extend this scan before adding one.
  for(const built of [/(?:assets|sfx)\/?\$\{/,/\}\/?(?:assets|sfx)\//,/['"`]\/?(?:assets|sfx)\/?['"`]/,
   /['"`]\s*\+\s*['"`]\/?(?:assets|sfx)\//,/(?:assets|sfx)\/[\w./-]*['"`]\s*\+/])assert.doesNotMatch(text,built,`${path} builds an asset path dynamically`);
  for(const match of text.matchAll(/(?<=['"`(])\/?((?:assets|sfx)\/[\w./-]+\.[a-z0-9]+)(?=['"`)])/g))requested.add('/'+match[1]);
 }
 assert.ok(requested.size>0,'the scan finds the client requests');
 for(const url of requested)assert.ok(url.split('/').slice(1).every(part=>part&&part!=='.'&&part!=='..'),`${url} is not a canonical path`);
 for(const url of requested)assert.ok(resolvePublicMedia(url),url);
 const layout=JSON.parse(await readFile(join(source,'media/layout.json'),'utf8'));
 const registered=layout.files.filter(row=>row.access==='public'&&row.path.startsWith('game/')).map(row=>row.publicUrl).sort();
 assert.deepEqual(registered,[...requested].sort(),'a public row without a client request is dead; one missing is a broken asset');
});
// The site's runtime media (docs/storage/BLOB-NEON.md#lobby--och-admin-media): lobby artwork, the four web
// aliases and the roulette table. The checkout carries their rows so a fresh environment's additive import
// (ops/neon-studio/runtime-media-import-run.mjs) restores them; their bytes live only in Blob.
test('the committed site rows are exactly the lobby, web and roulette media a live consumer requests',async()=>{
 const {readFile}=await import('node:fs/promises'),{execFileSync}=await import('node:child_process');
 const {webMediaPath}=await import('../../packages/studio-registry/web-media-aliases.mjs');
 const tracked=prefix=>execFileSync('git',['ls-files','-z','--',prefix],{cwd:source,encoding:'utf8'}).split('\0').filter(Boolean);
 // The four unchanged web URLs (about/page.tsx, about-lounge.tsx, page.tsx, hero-card.tsx) and their aliases.
 const requested=new Set(['/about/scout-lounge.png','/about/scout-lounge.mp4','/videos/ai-casino-demo.mp4','/videos/fantasy-card.mp4']
  .map(url=>webMediaPath(url).slice('/media/'.length)));
 // The lobby addresses its artwork as …/_assets/lobby/{images|videos}/… (literal or via an assets base).
 const lobbySources=tracked('apps/studio/client/lobby').filter(path=>/\.(?:tsx?|mjs)$/.test(path)&&!/\.test\.|\.d\.mts$/.test(path));
 for(const path of lobbySources)for(const match of (await readFile(join(source,path),'utf8')).matchAll(/(?<=['"`/}])((?:images|videos)\/(?:[\w-]+\/)*[\w-]+\.(?:png|jpe?g|webp|mp4))(?=['"`])/g))
  requested.add('site/runtime/lobby/'+match[1]);
 // The build still ships these two portraits from Git; they need no row.
 for(const path of tracked('apps/studio/client/lobby/public'))requested.delete('site/runtime/lobby/'+path.slice('apps/studio/client/lobby/public/'.length));
 for(const path of tracked('services/game').filter(path=>/\.m?js$/.test(path)&&!path.includes('/public/vendor/')))
  for(const match of (await readFile(join(source,path),'utf8')).matchAll(/['"`]\/media\/(site\/runtime\/[\w./-]+\.(?:png|jpe?g|webp|mp4))['"`]/g))requested.add(match[1]);
 assert.ok(requested.has('site/runtime/lobby/images/lobby/hero-table.png')&&requested.has('site/runtime/roulette/assets/roulette-bord.png'),'the scan finds the consumers');
 const layout=JSON.parse(await readFile(join(source,'media/layout.json'),'utf8')),index=JSON.parse(await readFile(join(source,'media/blob-index.json'),'utf8'));
 const site=layout.files.filter(row=>row.path.startsWith('site/'));
 assert.deepEqual(site.map(row=>row.path).sort(),[...requested].sort(),'a site row without a consumer is dead; one missing is a broken page');
 for(const row of site){
  assert.equal(row.access,'public',row.path);
  const blob=index.files.find(entry=>entry.logicalPath===row.path);
  assert.ok(blob,`${row.path} has its Blob tuple`);
  assert.deepEqual([blob.access,blob.sha256,blob.size,blob.storage.sha256,blob.storage.size],['public',row.sha256,row.size,row.sha256,row.size],row.path);
  assert.equal(blob.storage.pathname,`croupier/media/${row.path.split('/').slice(0,-1).join('/')}/${blob.id}/${row.sha256}.${row.path.split('.').at(-1)}`,row.path);
 }
});
test('the retired layered preview cannot return through a registry entry',async t=>{
 const {dealerVersionPath}=await import('../../services/game/public/dealer-version-switcher.mjs');
 const previous=globalThis.document;t.after(()=>{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;});
 globalThis.document={documentElement:{dataset:{gamePresentation:'layered',gameLane:'layer-preview',gameRegisteredDealers:JSON.stringify([{id:'paow',label:'PAOW'}])}}};
 assert.throws(()=>dealerVersionPath('paow',1),/not registered/);
 assert.throws(()=>dealerVersionPath('dragge',1),/not registered/);
});
