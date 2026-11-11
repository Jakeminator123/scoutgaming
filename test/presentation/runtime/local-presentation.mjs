import { presentationPublicModules, presentationPublicSource } from '../../../packages/presentation/public-modules.mjs';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once, EventEmitter, getEventListeners } from 'node:events';
import { Readable } from 'node:stream';
import { createHash } from 'node:crypto';
import { createPresentationApi as buildPresentationApi, presentationInput } from '../../../services/game/presentation/presentation-api.mjs';
import { addDealer, addVariant, createSeedProject as historicalProject } from '../../../packages/presentation/contracts/studio-model.mjs';
import { playLocalFilm } from '../../../services/game/public/local-film-player.mjs';
import { createPresentationStartup } from '../../../services/game/public/presentation-startup.mjs';
import {MAX_RECORDED_SPEECH_SECONDS} from '../../../packages/presentation/contracts/recorded-speech.mjs';
import { recordedSpeechIdentity } from '../../../packages/presentation/contracts/recorded-speech.mjs';
import { createLocalPresentation } from '../../../services/game/public/local-presentation.mjs';
import { createSharedRoomPresentationPorts } from '../../../services/game/public/shared-room-presentation.mjs';
import { DRAGAN_KEVIN_PROFILE as dragan } from '../../../packages/presentation/contracts/filmed-profiles/kevin-dragan-f15b2af1.mjs';
import { loadVideoRegistry as readVideoRegistry } from '../../../apps/admin/test/fixtures/local-video-registry.mjs';
import { videoIdFromSha256 } from '../../../packages/studio-registry/server/video-manifest.mjs';
import { selectPresentation } from '../../../services/game/presentation/presentation-selection.mjs';
import { createProjectStore } from '../../../apps/admin/lib/project-store.mjs';
import { nativeReceipts } from '../../fixtures/native-receipts.mjs';
import { createIdlePolicyFixture } from '../../../apps/admin/test/fixtures/idle-policy.mjs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// There is no dealer bank. These tests read synthetic uploads from an explicit local directory and
// group them into generic inventory families in memory (test data, not a product source).
const fixtureUploads=await mkdtemp(join(tmpdir(),'croupier-local-uploads-'));
after(()=>rm(fixtureUploads,{recursive:true,force:true}));
const fixtureFamilies=(()=>{
  const policy=createIdlePolicyFixture(),dealerId='astrid',rows=[];
  const add=(familyId,eventId,situation,kind,playbackType,clips)=>rows.push({familyId,eventId,situation,kind,playbackType,clips});
  add(`${dealerId}/idle.ready/ready`,'idle.ready','ready','idle','idle-pool',[...policy.base.map((row,i)=>({id:row.videoId,role:'standard',fileName:`idle-base-${i+1}.mp4`})),
    ...policy.variants.map((row,i)=>({id:row.videoId,role:'variant',fileName:`idle-variant-${i+1}.mp4`}))]);
  add(`${dealerId}/deal.player.left/box0`,'deal.player.left','box0','action','once',[{role:'standard',fileName:'deal_pos1.mp4'},{role:'variant',fileName:'deal_pos1-variant.mp4'}]);
  add(`${dealerId}/deal.player.left/box1`,'deal.player.left','box1','action','once',[{role:'standard',fileName:'deal_pos2.mp4'}]);
  add(`${dealerId}/deal.player.centre/box2`,'deal.player.centre','box2','action','once',[{role:'standard',fileName:'deal_pos3.mp4'}]);
  add(`${dealerId}/deal.player.centre/box3`,'deal.player.centre','box3','action','once',[{role:'standard',fileName:'deal_pos4.mp4'}]);
  add(`${dealerId}/reveal.dealer/dealer-hole`,'reveal.dealer','dealer-hole','action','once',[{role:'standard',fileName:'deal_flip.mp4'}]);
  const videos=[];
  for(const row of rows)for(const clip of row.clips){
    const bytes=Buffer.from(`0000ftypisom00000synthetic:${row.familyId}:${clip.fileName}`),sha256=createHash('sha256').update(bytes).digest('hex');
    videos.push({...clip,id:clip.id??videoIdFromSha256(sha256),bytes,sha256,row});
  }
  return {dealerId,rows,videos};
})();
await writeFile(join(fixtureUploads,'index.json'),JSON.stringify({schemaVersion:1,videos:fixtureFamilies.videos.map(video=>({id:video.id,sha256:video.sha256,size:video.bytes.length,extension:'mp4',
  classification:{label:video.fileName,dealerId:fixtureFamilies.dealerId,eventId:video.row.eventId,kind:video.row.kind,role:video.role==='standard'?'standard':'alternative',
    situation:video.row.eventId==='idle.ready'?'':video.row.situation,notes:''}}))}));
for(const video of fixtureFamilies.videos)await writeFile(join(fixtureUploads,video.id+'.mp4'),video.bytes);
const fixtureRegistryOptions=(options={})=>({uploadDir:fixtureUploads,project:historicalProject(),...options});
async function loadVideoRegistry(options={}) {
  const registry=await readVideoRegistry(fixtureRegistryOptions(options));
  const byId=new Map(fixtureFamilies.videos.map(video=>[video.id,video]));
  for(const video of registry.videos){
    const clip=byId.get(video.id);if(!clip)continue;
    Object.assign(video,{fileName:clip.fileName,familyId:clip.row.familyId,role:clip.role,eventId:clip.row.eventId,situation:clip.row.situation,
      playbackType:clip.row.playbackType,bindingScope:'shared-local'});
  }
  registry.families=fixtureFamilies.rows.map(row=>({id:row.familyId,dealerId:fixtureFamilies.dealerId,eventId:row.eventId,situation:row.situation,playbackType:row.playbackType,
    standardIds:fixtureFamilies.videos.filter(video=>video.row===row&&video.role==='standard').map(video=>video.id),
    variantIds:fixtureFamilies.videos.filter(video=>video.row===row&&video.role==='variant').map(video=>video.id)}));
  return registry;
}
function createSeedProject(){
  const project=historicalProject();
  project.idlePolicy=createIdlePolicyFixture();
  project.dealerIdlePolicies=[{dealerId:'astrid',policy:structuredClone(project.idlePolicy)}];
  return project;
}
function createPresentationApi(options={}){
 const registryOptions=fixtureRegistryOptions({env:options.env??{}});
 return buildPresentationApi({registryOptions,registryLoader:()=>loadVideoRegistry(registryOptions),...options});
}


test('local server dispatch serves GET/HEAD for the complete browser import graph without broadening web paths', async(t) => {
  // Exercise the production dispatch condition as well as the module handler:
  // calling the handler alone missed the dealer-identity alias regression.
  const serverSource = await readFile(new URL('../../../services/game/server.mjs', import.meta.url), 'utf8');
  const guard = serverSource.match(/^  if \((pathname\.startsWith\('\/api\/presentation\/'\).*?)\) \{\r?$/m)?.[1];
  assert.ok(guard, 'production presentation dispatch must be identifiable');
  const dispatches = pathname => new Function('pathname', 'presentationPublicSource', 'return Boolean(' + guard + ')')(pathname, presentationPublicSource);
  const handler = createPresentationApi({ env:{}, store:{load:async()=>assert.fail('public modules must not load private policy')} });
  const publicEntry = new Map([
    ['/local-presentation.mjs', '../../../services/game/public/local-presentation.mjs'],
    ['/dealer-identity.mjs', '../../../packages/presentation/contracts/dealer-identity.mjs'],
    ['/recorded-speech.mjs', '../../../packages/presentation/contracts/recorded-speech.mjs'],
  ]);
  const server = createServer(async(req,res) => {
    const pathname = new URL(req.url, 'http://local').pathname;
    if (dispatches(pathname) && await handler(req,res,pathname,null)) return;
    if (publicEntry.has(pathname) && req.method === 'GET') {
      res.writeHead(200, {'Content-Type':'text/javascript'});
      res.end(await readFile(new URL(publicEntry.get(pathname), import.meta.url))); return;
    }
    res.writeHead(404);res.end();
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const origin = 'http://127.0.0.1:' + server.address().port;
  const pending = ['/local-presentation.mjs', ...presentationPublicModules.flatMap(row => row.paths)], visited = new Set();
  while(pending.length) {
    const path = pending.shift();if(visited.has(path))continue;visited.add(path);
    const response = await fetch(origin+path);
    assert.equal(response.status,200,path);
    const body = await response.text();
    assert.match(response.headers.get('content-type'),path.endsWith('.json')?/application\/json/:/text\/javascript/,path);
    if (presentationPublicSource(path)) {
      assert.equal(body, await readFile(new URL('../../../'+presentationPublicSource(path), import.meta.url), 'utf8'), path+' canonical source bytes');
      const head = await fetch(origin+path, {method:'HEAD'});
      assert.equal(head.status,200,path);
      assert.equal(await head.text(),'',path);
      for (const header of ['content-type','cache-control','content-length']) {
        assert.equal(head.headers.get(header),response.headers.get(header),`${path} ${header}`);
      }
      assert.equal(head.headers.get('content-length'),String(Buffer.byteLength(body)),path);
    }
    if(path.endsWith('.json')){assert.equal(JSON.parse(body).schemaVersion,1);continue;}
    for(const imported of body.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) {
      assert.match(imported[1],/^\.{1,2}\//,'browser imports must stay relative');
      pending.push(new URL(imported[1],origin+path).pathname);
    }
  }
  for(const path of ['/packages/presentation/runtime/live-idle.mjs','/packages/presentation/runtime/idle-policy.mjs',
    '/packages/presentation/contracts/dealer-identity.mjs',
    '/web/public/dealer-identity.mjs',
    '/packages/presentation/contracts/game-lane-id.mjs','/packages/navigation/game-entry.mjs'])assert.ok(visited.has(path),path);
  for (const name of ['dealer-framing','composition-settings','default-voice-profile']) {
    const alias = await fetch(origin+'/'+name+'.mjs');
    const canonical = await fetch(origin+'/packages/presentation/contracts/'+name+'.mjs');
    assert.equal(alias.status,200);assert.equal(canonical.status,200);
    assert.equal(await alias.text(),await canonical.text(),name);
  }
  for(const name of ['live-idle','idle-policy']) {
    const legacy = await fetch(origin+'/presentation-runtime/'+name+'.mjs');
    assert.equal(legacy.status,200);
    assert.equal(await legacy.text(),await (await fetch(origin+'/packages/presentation/runtime/'+name+'.mjs')).text());
  }
  for(const path of ['/web/server.mjs','/web/public/app.mjs','/web/public/dealer-identity.mjs/extra',
    '/web/public/dealer-identity.mjs.bak','/packages/presentation/runtime/selection.mjs',
    '/packages/navigation/server/platform-routing.mjs','/apps/web/lib/platform-routing.mjs',
    '/packages/navigation/game-entry.mjs/extra','/packages/navigation/game-entry.mjs.bak','/game-entry.mjs',
    '/packages/presentation/contracts/presentation-room.mjs', '/packages/operators/contracts/operator-lifecycle-key.mjs',
    '/game-lanes.mjs', '/operator-rooms-contract.mjs', '/operator-preview-contract.mjs',
    '/packages/presentation/server/speech-journal-lease.mjs',
    '/packages/presentation/contracts/speech-journal-constants.mjs',
    '/packages/presentation/server/registered-dealer-idle.mjs', '/packages/studio-registry/server/repository.mjs',
    '/packages/presentation/contracts/game-lane-id.mjs/extra', '/packages/presentation/contracts/game-lane-id.mjs.bak',
    '/packages/presentation/runtime/live-idle.mjs/extra','/packages/presentation/runtime/idle-policy.mjs.bak',
    '/packages/presentation/contracts/studio-model.mjs','/packages/presentation/contracts/video-intake.mjs',
    '/packages/presentation/contracts/policies/project.seed.json','/packages/presentation/contracts/schemas/video.schema.json',
    '/packages/presentation/server/registered-idle-rules.mjs','/packages/presentation/server/selection.mjs',
    '/packages/presentation/contracts/dealer-identity.d.mts','/packages/presentation/contracts/dealer-identity.mjs/extra',
    '/presentation-runtime/registered-idle-rules.mjs','/dealer-identity.mjs.bak']) {
    assert.equal(dispatches(path),false,path);
    assert.equal((await fetch(origin+path)).status,404,path);
    const head = await fetch(origin+path, {method:'HEAD'});
    assert.equal(head.status,404,path);
    assert.equal(await head.text(),'',path);
  }
});

const source = { type: 'deal', to: 'box', box: 3, handIndex: 1, shoeDraw: 7, faceDown: false, card: { r: 'A', s: '♠' }, clip: { action: 'deal-centre' } };
test('retired playback context cannot expose a player session or load presentation state', async () => {
  const handler = buildPresentationApi({ store:{ load:() => assert.fail('unknown route must not load state') },
    nativeP6PlaybackContext:() => assert.fail('retired constructor input cannot expose ownership') });
  for (const playerId of [null, 'fixture-player']) {
    for (const method of ['GET', 'POST']) {
      const req = Readable.from([]); req.method = method; req.url = '/api/presentation/native-p6-playback-context'; req.headers = {};
      const res = { writeHead(status) { this.status = status; }, end(raw) { this.body = JSON.parse(raw); } };
      assert.equal(await handler(req, res, req.url, playerId), true);
      assert.equal(res.status, playerId ? 404 : 401);
      assert.equal(Object.hasOwn(res.body, 'actorSha256'), false);
    }
  }
});

async function presentationFixtureRequest(handler, playerId, payload, path = '/api/presentation/select') {
  const req = Readable.from([JSON.stringify(payload)]);req.method = 'POST';req.headers = {};
  const res = new EventEmitter();res.writableEnded = false;
  res.writeHead = status => { res.status = status; };
  res.end = raw => { res.body = JSON.parse(raw);res.writableEnded = true; };
  await handler(req,res,path,playerId);return res;
}
const directorProject = () => {
  const project = createSeedProject();
  for (const line of project.lines) for (const variant of line.variants) variant.videoGenerationId = null;
  return project;
};
// One OpenClaw-enabled alternative for the committed deal, so the Director has a candidate to be asked about.
const directorCandidateProject = () => {
  const project = addVariant(directorProject(), 'astrid', 'deal.player.centre', 'OpenClaw-kandidat');
  project.lines.find(line => line.dealerId === 'astrid' && line.eventId === 'deal.player.centre').variants.at(-1).selection.model = true;
  return project;
};
test('Nora with empty positional clips can test every committed destination without borrowing Astrid video', async () => {
  const project = addDealer(createSeedProject(), 'nora', 'Nora'), inventory = await loadVideoRegistry();
  const events = Array.from({ length: 7 }, (_, box) => ({ ...source, box, shoeDraw: box + 1, clip: { action: box < 2 ? 'deal-left' : box < 5 ? 'deal-centre' : 'deal-right' } }));
  for (const faceDown of [false, true]) events.push({ type: 'deal', to: 'dealer', box: null, handIndex: null, shoeDraw: events.length + 1, faceDown, card: faceDown ? null : { r: 'Q', s: '♥' }, clip: { action: 'deal-dealer' } });
  const handler = createPresentationApi({ db: { prepare: () => ({ get: async () => ({ version: 2, payload: JSON.stringify(events) }) }) },
    env: {}, store: { load: async () => project }, registryLoader: async () => inventory });
  for (const event of events) {
    const response = await presentationFixtureRequest(handler, 'nora-fixture', { dealerId: 'nora', version: 2, mode: 'off', event: { ...event, card: { r: 'K', s: '♦' } } });
    assert.equal(response.status, 200); assert.equal(response.body.video, null); assert.equal(response.body.standard, null);
    assert.equal(response.body.decision.media.reason, 'position_clip_missing');
    assert.deepEqual(response.body.decision.sourceEvent, event, 'missing media cannot change committed or hidden cards');
  }
});

test('an explicitly unavailable Nora positional baseline is skipped; available deals and other events keep their behavior', async () => {
  for (const [event, eventId, kind, situation, available] of [
    [source, 'deal.player.centre', 'action', 'box3', false],
    [source, 'deal.player.centre', 'action', 'box3', true],
    [{ type: 'speak', line: 'goodluck' }, 'speak.goodluck', 'speech', 'goodluck', false],
  ]) {
    const project = addDealer(createSeedProject(), 'nora', 'Nora');
    const id = '00000000-0000-4000-8000-000000000003';
    const baseline = project.lines.find(line => line.dealerId === 'nora' && line.eventId === eventId).variants[0];
    baseline.videoGenerationId = id;
    const video = { id, dealer: 'nora', fileName: 'nora-own-baseline.mp4', sha256: 'b'.repeat(64), available,
      classification: { dealerId: 'nora', eventId, kind, role: 'standard', situation, playback: 'once', label: 'Nora', notes: '' } };
    const inventory = { videos: [video], families: [] };
    const handler = createPresentationApi({ db: { prepare: () => ({ get: async () => ({ version: 2, payload: JSON.stringify([event]) }) }) },
      env: {}, store: { load: async () => project }, registryLoader: async () => inventory });
    const response = await presentationFixtureRequest(handler, 'nora-fixture', { dealerId: 'nora', version: 2, mode: 'off', event });
    assert.equal(response.status, 200, JSON.stringify(response.body)); assert.deepEqual(response.body.decision.sourceEvent, event);
    if (event.type === 'deal' && !available) {
      assert.equal(response.body.videoGenerationId, null); assert.equal(response.body.video, null); assert.equal(response.body.standard, null);
      assert.equal(response.body.decision.media.reason, 'position_clip_missing'); assert.equal(response.body.decision.media.situation, 'box3');
      assert.equal(response.body.trace.some(step => step.stage === 'media-family' && step.status === 'skipped'), true);
    } else {
      assert.equal(response.body.videoGenerationId, id); assert.equal(response.body.video.id, id);
      assert.equal(response.body.decision.media, null, 'this fix cannot change available positions or unrelated legacy event receipts');
    }
  }
});

test('owned Director factory is per authenticated request and receives saved policy and committed card projection', async () => {
  let saved = directorCandidateProject(),calls = 0;const transports = [],contexts = [];
  const db = { prepare: () => ({ get: async () => ({ version:2,payload:JSON.stringify([source]) }) }) };
  const handler = createPresentationApi({ db,env:{CROUPIER_PRESENTATION_DIRECTOR_URL:'https://own-qa.invalid',CROUPIER_PRESENTATION_DIRECTOR_TOKEN:'fixture-token'},
    store:{load:async()=>structuredClone(saved)},registryLoader:async()=>({families:[],videos:[]}),
    directorFetchFactory:async context=>{
      contexts.push(context);const owner = context.playerId;
      return async (url,options)=>{calls++;await Promise.resolve();
        assert.equal(url.pathname,'/api/studio/advice');
        const projected = JSON.parse(options.body);transports.push({owner,projected});
        assert.deepEqual(projected.input.event.card,source.card);
        assert.equal(projected.catalog.revision.includes('forged-browser'),false);
        assert.deepEqual(await context.readProject(),context.project);
        return Response.json({advice:null,provider:{status:'responded'}});
      };
    } });
  const payload={dealerId:'astrid',version:2,mode:'active',event:{...source,card:{r:'K',s:'♥'}},
    project:{revision:'forged-browser'},context:{injected:'browser context'}};
  const first = await Promise.all(['one','two'].map(player=>presentationFixtureRequest(handler,player,payload)));
  assert.deepEqual(first.map(r=>r.status),[200,200]);assert.equal(calls,2);
  assert.deepEqual(transports.map(t=>t.owner).sort(),['one','two']);
  assert.notEqual(contexts[0].req,contexts[1].req);assert.notEqual(contexts[0].signal,contexts[1].signal);
  const repeat=await presentationFixtureRequest(handler,'one',payload);
  assert.equal(repeat.status,200);assert.equal(calls,3,'Owned HTTP closure cannot be reused from presentation cache.');
});
test('revoked owners and changed saved policy can deny request-local Director before dispatch', async () => {
  for(const race of ['owner','policy']){
    let saved=directorCandidateProject(),owner='initial',dispatches=0;
    const handler=createPresentationApi({db:{prepare:()=>({get:async()=>({version:2,payload:JSON.stringify([source])})})},
      env:{CROUPIER_PRESENTATION_DIRECTOR_URL:'https://own-qa.invalid',CROUPIER_PRESENTATION_DIRECTOR_TOKEN:'fixture-token'},
      store:{load:async()=>structuredClone(saved)},registryLoader:async()=>({families:[],videos:[]}),
      directorFetchFactory:async ({project,readProject,signal})=>{
        const boundOwner=owner;
        queueMicrotask(()=>{if(race==='owner')owner='revoked';else saved={...saved,revision:'new-policy-revision'};});
        return async()=>{
          assert.equal(signal.aborted,false);
          if(owner!==boundOwner||JSON.stringify(await readProject())!==JSON.stringify(project))throw Error('fixture admission denied');
          dispatches++;return Response.json({advice:null,provider:{status:'responded'}});
        };
      }});
    const response=await presentationFixtureRequest(handler,'one',{dealerId:'astrid',version:2,mode:'active',event:source});
    assert.equal(response.status,200);assert.equal(response.body.provider,'remote_unavailable_baseline');assert.equal(dispatches,0);
  }
});
test('idle API forwards owner/policy scope and revalidates revoked owners before cached reply', async()=>{
  const project=createSeedProject(),inventory=await loadVideoRegistry(),at=new Date().toISOString();
  let revoked=false,calls=0;
  const handler=createPresentationApi({env:{CROUPIER_PRESENTATION_DIRECTOR_URL:'https://own-qa.invalid',CROUPIER_PRESENTATION_DIRECTOR_TOKEN:'fixture-token'},
    store:{load:async()=>structuredClone(project)},registryLoader:async()=>inventory,
    directorFetchFactory:async ({playerId})=>{
      if(revoked)throw Object.assign(Error('fixture revoked owner'),{statusCode:401});
      const owned=async (_url,options)=>{
        calls++;const projected=JSON.parse(options.body);
        return Response.json({advice:{requestId:projected.input.requestId,catalogRevision:projected.catalog.revision,variantId:null},
          provider:{status:'responded',contextContractVersion:2,observedChatMessages:projected.input.context.observedChat.messages.length}});
      };
      owned.cacheScope=createHash('sha256').update(JSON.stringify([playerId,project])).digest('hex');return owned;
    }});
  const payload={requestId:'identical-browser-id',dealerId:'astrid',mode:'active',
    sourceRef:{kind:'renderer-idle',channel:'identical-channel',revision:1,messageId:'identical-message',at},
    observedChat:{source:'native-observation',before:at,messages:[{role:'user',text:'Hello',at}]}};
  const path='/api/presentation/idle-advice';
  const replies=await Promise.all(['one','two'].map(player=>presentationFixtureRequest(handler,player,payload,path)));
  assert.deepEqual(replies.map(r=>r.body.provider),['responded','responded']);assert.equal(calls,2);
  assert.equal((await presentationFixtureRequest(handler,'one',payload,path)).status,200);assert.equal(calls,2);
  revoked=true;assert.equal((await presentationFixtureRequest(handler,'one',payload,path)).status,401);assert.equal(calls,2);
});
test('a browser can identify a deal but cannot change its card, hand or hidden state', () => {
  assert.deepEqual(presentationInput({ ...source, card: { r: 'K', s: '♥' }, handIndex: 0 }, [source]), source);
  const hole = { ...source, to: 'dealer', box: null, faceDown: true, card: { r: 'Q', s: '♠' } };
  assert.equal(presentationInput(hole, [hole]).card, null);
  assert.throws(() => presentationInput({ ...source, box: 2 }, [source]), /committed/);
  assert.throws(() => presentationInput({ ...source, shoeDraw: 8 }, [source]), /committed/);
  const reveal = { type: 'reveal', to: 'dealer', shoeDraw: 9, card: { r: 'Q', s: '♠' } };
  assert.throws(() => presentationInput(reveal, [hole]), /committed/);
  assert.deepEqual(presentationInput({ ...reveal, card: { r: 'A', s: '♥' } }, [reveal]), reveal);
});

test('select takes a speech line id of a lower-case letter and then letters or digits, 2 to 40 characters', () => {
  for (const line of ['chatter1', 'chatter2', 'farewell', 'ab', `a${'1'.repeat(39)}`])
    assert.deepEqual(presentationInput({ type: 'speak', line }, []), { type: 'speak', line }, line);
  const committed = { type: 'speak', line: 'chatter1', speechTake: 'take-1' };
  assert.deepEqual(presentationInput({ type: 'speak', line: 'chatter1' }, [committed]), committed);
  for (const line of ['Chatter1', 'CHATTER', 'chatter 1', ' chatter1', 'chatter1 ', 'chat_ter', 'chat-ter', '1chatter', '9', 'a',
    `a${'b'.repeat(40)}`, 'chatter1\n', '', 1])
    assert.throws(() => presentationInput({ type: 'speak', line }, []), /Unsupported presentation request/, JSON.stringify(line));
});

test('native endpoint selects the same exact family, deduplicates requests and rejects another player or revision', async t => {
  const receipts = new Map([['qa', { version: 2, payload: JSON.stringify([source]) }]]), db = nativeReceipts(receipts);
  const handler = createPresentationApi({ db, env: {}, store: { load: async () => createSeedProject(), configurationSource: 'fixture-store' } });
  const server = createServer(async (req, res) => { if (!await handler(req, res, new URL(req.url, 'http://local').pathname, req.headers['x-fixture-player'] ?? 'qa')) { res.writeHead(404); res.end(); } });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const choose = (patch = {}, headers = {}) => fetch(`${origin}/api/presentation/select`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ dealerId: 'astrid', version: 2, mode: 'off', event: { ...source, card: { r: 'K', s: '♥' } }, ...patch }) });
  const response = await choose(); assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.owner, 'web'); assert.equal(result.video.fileName, 'deal_pos4.mp4');
  assert.equal(result.projectRevision, createSeedProject().revision);
  assert.equal(result.configurationSource, 'fixture-store', 'the store names its own configuration source');
  assert.equal(result.decision.sourceEvent.card.r, 'A'); assert.equal(result.decision.sourceEvent.handIndex, 1);
  assert.deepEqual(await (await choose()).json(), result);
  assert.equal((await choose({ version: 1 })).status, 409);
  assert.equal((await choose({}, { 'x-fixture-player': 'somebody-else' })).status, 409);
  const reveal = { type: 'reveal', to: 'dealer', shoeDraw: 9, card: { r: 'Q', s: '♠' } };
  assert.equal((await choose({ event: reveal })).status, 409);
  receipts.set('qa', { ...receipts.get('qa'), payload: JSON.stringify([source, reveal]) });
  assert.equal((await choose({ event: reveal, version: 1 })).status, 409);
  assert.equal((await choose({ event: reveal }, { 'x-fixture-player': 'somebody-else' })).status, 409);
  const flip = await (await choose({ event: { ...reveal, card: { r: 'A', s: '♥' } } })).json();
  assert.equal(flip.video.fileName, 'deal_flip.mp4'); assert.deepEqual(flip.decision.sourceEvent.card, reveal.card);
  const media = await fetch(origin + result.video.src, { headers: { range: 'bytes=0-15' } });
  assert.equal(media.status, 206); assert.equal((await media.arrayBuffer()).byteLength, 16);
  assert.equal(media.headers.get('cache-control'), 'private, no-cache, must-revalidate');
  const unchanged = await fetch(origin + result.video.src, { headers: { 'if-none-match': media.headers.get('etag') } });
  assert.equal(unchanged.status, 304);
  assert.equal((await unchanged.arrayBuffer()).byteLength, 0);
  assert.equal(unchanged.headers.get('cache-control'), 'private, no-cache, must-revalidate');
  const missing = await choose({ event: { type: 'speak', line: 'unknownline' } });
  assert.equal(missing.status, 200); assert.equal((await missing.json()).video, null);
  const at = new Date().toISOString();
  const idle = await fetch(`${origin}/api/presentation/idle-advice`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
    requestId: 'native-idle-fixture', dealerId: 'astrid', mode: 'active', project: { untrusted: 'must use saved project instead' },
    sourceRef: { kind: 'renderer-idle', channel: 'native-qa-channel', revision: 2, messageId: 'native-qa-message', at },
    observedChat: { source: 'native-observation', before: at, messages: [{ role: 'user', text: 'Hello Astrid', at }] },
  }) });
  assert.equal(idle.status, 200); const advice = await idle.json();
  assert.equal(advice.videoId, null); assert.equal(advice.provider, 'openclaw_not_configured');
  assert.equal(advice.projectRevision, createSeedProject().revision);
  assert.equal(advice.configurationSource, 'fixture-store');
});

test('native player reads saved deal frequencies, caches retries and picks up an edited percentage without a restart', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'croupier-deal-frequency-'));
  const store = createProjectStore(directory), project = createSeedProject();
  project.dealers = project.dealers.filter(row => row.id === 'astrid');
  project.lines = project.lines.filter(row => row.dealerId === 'astrid');
  const registry = await loadVideoRegistry();
  const family = registry.families.find(row => row.situation === 'box0');
  const variant = registry.videos.find(row => family.variantIds.includes(row.id) && row.available);
  assert.ok(variant, 'The bank has a first-box variant.');
  project.mediaPolicy = [{ familyId: family.id, variants: [{ videoId: variant.id, priority: 10, triggerIds: [], selection: { model: false, random: false, rules: false }, frequencyPercent: 100 }] }];
  let saved = await store.save(project, project.revision), calls = 0;
  const committed = { ...source, box: 0, clip: { action: 'deal-left' } };
  const db = nativeReceipts(new Map([['frequency-qa', { version: 2, payload: JSON.stringify([committed]) }]]));
  const handler = createPresentationApi({ db, env: {}, store, select: (body, options) => {
    calls++;
    return selectPresentation(body, { ...options, random: () => 0.1, fetchImpl: () => assert.fail('Deal frequency must not call a model') });
  } });
  const server = createServer(async (req, res) => { await handler(req, res, '/api/presentation/select', 'frequency-qa'); });
  t.after(async () => { server.closeAllConnections(); server.close(); await rm(directory, { recursive: true, force: true }); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const choose = async () => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/presentation/select`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ dealerId: 'astrid', version: 2, mode: 'active', event: { ...committed, card: { r: '2', s: '♥' } } }),
    });
    assert.equal(response.status, 200); return response.json();
  };
  const first = await choose();
  assert.equal(first.video.id, variant.id); assert.equal(first.decision.reason, 'local_deal_frequency');
  assert.deepEqual(first.decision.sourceEvent.card, source.card, 'Published server cards remain authoritative.');
  assert.deepEqual(await choose(), first); assert.equal(calls, 1);
  saved.mediaPolicy[0].variants[0].frequencyPercent = 0;
  saved = await store.save(saved, saved.revision);
  const afterSave = await choose();
  assert.equal(afterSave.video.id, family.standardIds[0]); assert.equal(afterSave.projectRevision, saved.revision); assert.equal(calls, 2);
});

class Video extends EventTarget {
  constructor() { super(); this.style = {}; this.ended = false; this.paused = true; this.playCalls = 0; this.currentTime = 0; this.playbackRate = 1; this.videoWidth = 1080; this.videoHeight = 1920; this.frames = new Map(); this.serial = 0; }
  requestVideoFrameCallback(fn) { this.frames.set(++this.serial, fn); return this.serial; }
  cancelVideoFrameCallback(id) { this.frames.delete(id); }
  play() { this.playCalls++; this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; this.emit('pause'); }
  load() {}
  removeAttribute() {}
  remove() { this.removed = true; }
  emit(type) { this.dispatchEvent(new Event(type)); }
  frame(time = 1) { const callbacks = [...this.frames.values()]; this.frames.clear(); for (const callback of callbacks) callback(0, { mediaTime: time }); }
}
function filmFixture(t) {
  const original = globalThis.document, originalWindow = globalThis.window;
  const media = [], buttons = [];
  const page = globalThis.document = Object.assign(new EventTarget(), { hidden: false,
    body: {append: button => buttons.push(button)},
    createElement: name => {
      if (name === 'button') return {style:{},setAttribute(){},remove(){this.removed=true;}};
      const video = new Video(); media.push(video); return video;
    } });
  const view = globalThis.window = new EventTarget();
  t.after(() => { globalThis.document = original; globalThis.window = originalWindow; });
  return { media, buttons, page, view, host: { append() {} } };
}

test('mobile recovery starts the same blocked video directly in the user gesture', async t => {
  const {page,buttons,host} = filmFixture(t), owner = new AbortController(), receipts = [];
  const video = page.createElement('video'); let gesture = false;
  video.play = () => {
    video.playCalls++;
    if (video.playCalls === 1) return Promise.reject(new DOMException('Blocked', 'NotAllowedError'));
    assert.equal(gesture, true, 'play is called synchronously by the button');
    video.paused = false; return Promise.resolve();
  };
  const result = playLocalFilm({host,video,src:'blob:verified',signal:owner.signal,onReceipt:r=>receipts.push(r.state)});
  void result.catch(()=>{}); t.after(()=>owner.abort());
  await Promise.resolve(); await Promise.resolve();
  assert.notEqual(video.removed,true); assert.equal(buttons.length,1);
  assert.equal(video.src,'blob:verified'); assert.equal(video.muted,true);
  gesture=true; buttons[0].onclick(); gesture=false;
  assert.equal(video.playCalls,2);
  video.emit('playing'); assert.equal(receipts.includes('presented'),false);
  video.frame(); assert.equal(receipts.includes('presented'),true);
  video.ended=true; video.emit('ended'); await result;
  assert.equal(buttons[0].removed,true);
});

test('mobile gesture wait outlasts the page timeout without exposing reload or an unpresented scene', async t => {
  const {page,buttons,host} = filmFixture(t), owner = new AbortController();
  t.mock.timers.enable({apis:['setTimeout']});
  const reloadButtons = [], status = {hidden:false,textContent:'loading',setAttribute(){},append:button=>reloadButtons.push(button)};
  page.documentElement={dataset:{}}; page.querySelector=()=>status;
  const startup=createPresentationStartup({document:page,dealerId:'dragan'});
  t.after(()=>{startup.close();owner.abort();});
  const video=page.createElement('video'); let gesture=false;
  video.play=()=>{
    video.playCalls++;
    if(video.playCalls===1)return Promise.reject(new DOMException('Blocked','NotAllowedError'));
    assert.equal(gesture,true,'the real play call stays in the trusted click');
    video.paused=false;return Promise.resolve();
  };
  const result=playLocalFilm({host,video,src:'blob:verified',signal:owner.signal,
    onGestureWait:waiting=>startup.waitForGesture('dragan',waiting),
    onReceipt:event=>{if(event.state==='presented')startup.ready('dragan');}});
  void result.catch(()=>{});
  await Promise.resolve();await Promise.resolve();
  t.mock.timers.tick(31000);
  assert.equal(startup.state,'pending','awaiting a tap is not a page load failure');
  assert.equal(reloadButtons.length,0);assert.equal(status.hidden,false);
  assert.equal(video.src,'blob:verified');assert.notEqual(video.removed,true);
  gesture=true;buttons[0].onclick();gesture=false;
  video.emit('playing');
  assert.equal(startup.state,'pending','playing without a frame still hides the scene');
  video.frame();assert.equal(startup.state,'ready');assert.equal(status.hidden,true);
  video.ended=true;video.emit('ended');await result;
});

test('mobile recovery releases the blocked video, waiting signal and button on cancellation, deadline or decoding error', async t => {
  const {page,buttons,host} = filmFixture(t);
  t.mock.timers.enable({apis:['setTimeout']});
  for (const ending of ['abort','deadline','decode']) {
    const owner = new AbortController(), video=page.createElement('video'),waiting=[];
    video.play=()=>{video.playCalls++;return Promise.reject(new DOMException('Blocked','NotAllowedError'));};
    const result=playLocalFilm({host,video,src:'blob:verified',signal:owner.signal,onGestureWait:value=>waiting.push(value)});
    void result.catch(()=>{}); t.after(()=>owner.abort());
    await Promise.resolve(); await Promise.resolve();
    const button=buttons.at(-1); assert.ok(button);assert.deepEqual(waiting,[true]);
    if(ending==='abort') owner.abort();
    else if(ending==='decode')video.emit('error');
    else {
      t.mock.timers.tick(60000);button.onclick();await Promise.resolve();await Promise.resolve();
      assert.deepEqual(waiting,[true,false,true],'a denied second gesture re-enters waiting');
      t.mock.timers.tick((MAX_RECORDED_SPEECH_SECONDS+8)*1000-60001);
      assert.notEqual(video.removed,true);
      t.mock.timers.tick(1);
    }
    await assert.rejects(result,ending==='abort'?{name:'AbortError'}:ending==='decode'?/decoded/:/playback limit/);
    assert.equal(video.removed,true); assert.equal(button.removed,true);assert.equal(waiting.at(-1),false);
    const plays=video.playCalls;
    button.onclick(); assert.equal(video.playCalls,plays,'a stale gesture cannot resume the closed owner');
  }
});

test('mobile recovery retains the verified cache lease and rejects changed bytes before playback', async t => {
  const {page,buttons,host}=filmFixture(t), owner=new AbortController(), revoked=[],waiting=[];
  const {PerformancePlayer}=await import('../../../services/game/public/performance-player.mjs');
  const {createVerifiedVideoBuffer}=await import('../../../services/game/public/verified-video-buffer.mjs');
  const exact=text=>({src:'/'+text,sha256:createHash('sha256').update(text).digest('hex')});
  const cache=createVerifiedVideoBuffer({budget:3,fetchImpl:async src=>new Response(src.slice(1)),
    createUrl:()=>`blob:${crypto.randomUUID()}`,revokeUrl:url=>revoked.push(url)});
  t.after(()=>{owner.abort();cache.close();});
  const warm=await cache.acquire(exact('aaa'));warm.release();
  const player=Object.assign(Object.create(PerformancePlayer.prototype),{localBuffer:cache});
  const video=page.createElement('video');
  video.play=()=>{video.playCalls++;return Promise.reject(new DOMException('Blocked','NotAllowedError'));};
  const pending=player.playLocalClip({media:exact('aaa')},{host,video,signal:owner.signal,onGestureWait:value=>waiting.push(value)});
  void pending.catch(()=>{});
  await Promise.resolve();await Promise.resolve();await Promise.resolve();await Promise.resolve();
  assert.equal(buttons.length,1);assert.equal(video.src,warm.src);assert.deepEqual(waiting,[true]);
  const other=await cache.acquire(exact('bbb'));other.release();
  assert.equal(revoked.includes(warm.src),false,'the blocked video still owns its verified URL');
  owner.abort();await assert.rejects(pending,{name:'AbortError'});assert.deepEqual(waiting,[true,false]);
  const next=await cache.acquire(exact('bbb'));next.release();
  assert.equal(revoked.includes(warm.src),true,'cancellation released the pinned URL');
  await assert.rejects(player.playLocalClip({media:{...exact('ccc'),src:'/bad'}},{host,video,onGestureWait:value=>waiting.push(value)}),/changed since review/);
  assert.equal(video.playCalls,1,'changed bytes cannot reach playback or gesture recovery');
  assert.deepEqual(waiting,[true,false],'unverified bytes cannot pause the startup watchdog');
});
test('a selected or playing film is not completed until a real presented frame and ended event', async t => {
  const { media, host } = filmFixture(t); const receipts = []; let complete = false;
  const finished = playLocalFilm({ host, src: '/fixture.mp4', onReceipt: r => receipts.push(r), hold() {} }).then(() => { complete = true; });
  const video = media[0]; video.emit('playing'); await Promise.resolve(); assert.equal(complete, false);
  video.frame(); await Promise.resolve(); assert.equal(complete, false);
  video.ended = true; video.emit('ended'); await finished;
  assert.deepEqual(receipts.map(r => r.state), ['start', 'presented', 'end']); assert.equal(video.removed, true);
});
test('interruption cleans the old film and delayed callbacks cannot complete a new owner', async t => {
  const { media, host } = filmFixture(t); const controller = new AbortController(), receipts = [];
  const first = playLocalFilm({ host, src: '/one', signal: controller.signal, onReceipt: r => receipts.push(r) });
  const oldFrame = [...media[0].frames.values()][0]; media[0].emit('playing'); controller.abort();
  await assert.rejects(first, { name: 'AbortError' });
  const secondReceipts = [], second = playLocalFilm({ host, src: '/two', onReceipt: r => secondReceipts.push(r) });
  oldFrame(); media[0].ended = true; media[0].emit('ended');
  assert.deepEqual(receipts.map(r => r.state), ['start', 'interrupted']); assert.deepEqual(secondReceipts, []);
  media[1].emit('playing'); media[1].frame(); media[1].ended = true; media[1].emit('ended'); await second;
});
test('failed dealer keying never exposes the raw video or publishes a presented receipt',async t=>{
  const {media,host}=filmFixture(t),receipts=[];
  const result=playLocalFilm({host,src:'/green-source',renderFrame:()=>false,onReceipt:r=>receipts.push(r.state)});
  media[0].emit('playing');media[0].frame(0);
  await assert.rejects(result,/background removal unavailable/);
  assert.equal(media[0].style.visibility,'hidden');assert.equal(receipts.includes('presented'),false);
});
test('an ended event with no presented picture fails with bounded-retry diagnostics, never frame proof', async t => {
  const { media, host } = filmFixture(t), receipts = [];
  const result = playLocalFilm({ host, src: '/broken', onReceipt: row => receipts.push(row) });
  Object.assign(media[0], {readyState:4,currentTime:5,duration:5});
  media[0].emit('playing'); media[0].ended = true; media[0].emit('ended');
  await assert.rejects(result, {message:'Film ended without a presented frame',code:'local_film_no_presented_frame'});
  assert.deepEqual(receipts.map(row=>row.state), ['start','error']);
  assert.deepEqual(receipts.at(-1).playback, {started:true,presented:false,ended:true,readyState:4,paused:false,seeking:false,networkState:undefined,mediaTime:5,duration:5,visibility:'visible'});
  assert.equal(receipts.at(-1).code, 'local_film_no_presented_frame');
});

test('incomplete media lifecycle is not classified as a retryable missing first frame', async t => {
  const { media, host } = filmFixture(t);
  const unstarted = playLocalFilm({host,src:'/unstarted'}); media[0].ended = true; media[0].emit('ended');
  await assert.rejects(unstarted, {code:'local_film_incomplete'});
  const unfinished = playLocalFilm({host,src:'/unfinished'}); media[1].emit('playing'); media[1].emit('ended');
  await assert.rejects(unfinished, {code:'local_film_incomplete'});
});

test('card motion receives each presented media frame and stops at cancellation', async t => {
  const { media, host } = filmFixture(t), controller = new AbortController(), times = [], receipts = [];
  const result = playLocalFilm({ host, src: '/frames', signal: controller.signal, onFrame: time => times.push(time), onReceipt: r => receipts.push(r.state) });
  const video = media[0]; video.emit('playing'); video.frame(0); video.frame(31/24); video.frame(32/24);
  const stale = [...video.frames.values()][0]; controller.abort();
  await assert.rejects(result, { name: 'AbortError' }); stale(0, { mediaTime: 5 });
  assert.deepEqual(times, [0, 31/24, 32/24]);
  assert.deepEqual(receipts, ['start', 'presented', 'interrupted']); assert.equal(video.frames.size, 0);
});

test('a browser-paused film resumes its current frame without changing speech or completing a queued card', async t => {
  const { media, host } = filmFixture(t), owner = new AbortController(), receipts = [], times = [];
  t.after(() => owner.abort());
  const result = playLocalFilm({ host, src: '/exact-deal', signal: owner.signal, muted: false,
    onReceipt: row => receipts.push(row.state), onFrame: time => times.push(time) });
  const video = media[0]; video.emit('playing'); video.frame(.75);
  video.currentTime = .75; video.playbackRate = 1.25; video.pause();
  assert.equal(video.playCalls, 2); assert.equal(video.currentTime, .75);
  assert.equal(video.playbackRate, 1.25); assert.equal(video.muted, false);
  assert.deepEqual(receipts, ['start', 'presented']); assert.deepEqual(times, [.75]);
  video.emit('playing'); video.frame(1.25); video.ended = true; video.emit('ended');
  await result;
  assert.deepEqual(times, [.75, 1.25]); assert.deepEqual(receipts, ['start', 'presented', 'end']);
});

test('valid 120-second recorded speech passes the old 60-second cutoff while playback remains bounded', async t => {
  const {media,host} = filmFixture(t);
  t.mock.timers.enable({apis:['setTimeout']});
  const completed = playLocalFilm({host,src:'/maximum-recorded-speech',muted:false});
  const video = media[0]; video.emit('playing'); video.frame();
  for (let second = 4; second <= MAX_RECORDED_SPEECH_SECONDS; second += 4) {
    t.mock.timers.tick(4000); video.currentTime = second; video.emit('timeupdate');
    assert.notEqual(video.removed,true, `valid progress at ${second}s`);
  }
  video.ended = true; video.emit('ended'); await completed;
  assert.equal(video.muted,false);

  const oversized = playLocalFilm({host,src:'/over-limit-recorded-speech'});
  const long = media.at(-1); long.emit('playing'); long.frame();
  for (let second = 4; second < MAX_RECORDED_SPEECH_SECONDS + 8; second += 4) {
    t.mock.timers.tick(4000); long.currentTime = second; long.emit('timeupdate');
  }
  t.mock.timers.tick(4000);
  await assert.rejects(oversized,/exceeded playback limit/);
  assert.equal(long.removed,true);
});

test('loading, healthy and hidden films are not restarted by recovery events', async t => {
  const { media, host, page, view } = filmFixture(t), owner = new AbortController();
  t.after(() => owner.abort());
  const result = playLocalFilm({ host, src: '/exact-idle', signal: owner.signal });
  const video = media[0]; video.pause(); page.dispatchEvent(new Event('pointerdown'));
  view.dispatchEvent(new Event('focus')); assert.equal(video.playCalls, 1);
  video.paused = false; video.emit('playing'); video.frame();
  page.dispatchEvent(new Event('keydown')); view.dispatchEvent(new Event('focus'));
  assert.equal(video.playCalls, 1);
  page.hidden = true; video.pause(); page.dispatchEvent(new Event('visibilitychange'));
  view.dispatchEvent(new Event('focus')); assert.equal(video.playCalls, 1);
  owner.abort(); await assert.rejects(result, { name: 'AbortError' });
  page.hidden = false; page.dispatchEvent(new Event('visibilitychange'));
  assert.equal(video.playCalls, 1, 'returning to a cancelled film cannot resume its old owner');
});

test('simultaneous pause, focus and input recovery share one pending play request', async t => {
  const { media, host, page, view } = filmFixture(t), owner = new AbortController();
  t.after(() => owner.abort());
  const result = playLocalFilm({ host, src: '/exact-deal', signal: owner.signal });
  const video = media[0]; video.emit('playing'); video.frame();
  let resumed;
  video.play = () => { video.playCalls++; return new Promise(resolve => { resumed = resolve; }); };
  video.pause(); view.dispatchEvent(new Event('focus'));
  page.dispatchEvent(new Event('pointerdown')); page.dispatchEvent(new Event('keydown'));
  assert.equal(video.playCalls, 2);
  video.paused = false; resumed(); await Promise.resolve();
  video.ended = true; video.emit('ended'); await result;
});

test('missed ended events use actual media completion and retain the presented-frame requirement', async t => {
  const { media, host, view } = filmFixture(t);
  for (const presented of [true, false]) {
    const receipts = [], result = playLocalFilm({ host, src: '/exact-end', onReceipt: row => receipts.push(row.state) });
    const video = media.at(-1); video.emit('playing'); if (presented) video.frame();
    video.ended = true; video.paused = true; view.dispatchEvent(new Event('focus'));
    if (presented) { await result; assert.deepEqual(receipts, ['start', 'presented', 'end']); }
    else { await assert.rejects(result, /without a presented frame/); assert.deepEqual(receipts, ['start', 'error']); }
    assert.equal(video.playCalls, 1, 'an ended film must not replay from the beginning');
    assert.equal(video.removed, true);
  }
});

test('the film watchdog accepts a missed end but still rejects media that has actually stalled', async t => {
  const { media, host } = filmFixture(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const ended of [true, false]) {
    const result = playLocalFilm({ host, src: '/no-end-event' });
    const video = media.at(-1); video.emit('playing'); video.frame(); video.ended = ended;
    t.mock.timers.tick(8000);
    if (ended) await result;
    else await assert.rejects(result, /playback stalled/);
    assert.equal(video.playCalls, 1); assert.equal(video.removed, true);
  }
});

test('unchanged timeupdate and playing events cannot hide a visible unpaused film stall', async t => {
  const { media, host } = filmFixture(t), receipts = [];
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const result = playLocalFilm({host,src:'/stalled-idle',onReceipt:row=>receipts.push(row)});
  const video = media[0]; Object.assign(video,{readyState:4,networkState:1,duration:5,seeking:false});
  video.emit('playing'); video.currentTime=1; video.frame(1); video.emit('timeupdate');
  t.mock.timers.tick(4000); video.emit('timeupdate'); video.emit('playing');
  t.mock.timers.tick(4000);
  assert.equal(video.removed,true,'the unchanged media clock must trip the watchdog');
  await assert.rejects(result,{code:'local_film_stalled'});
  assert.deepEqual(receipts.map(row=>row.state),['start','presented','error']);
  assert.equal(receipts.at(-1).playback.mediaTime,1);
  assert.equal(receipts.at(-1).playback.paused,false);
  assert.equal(receipts.at(-1).playback.visibility,'visible');
  assert.equal(video.playCalls,1); assert.equal(video.removed,true);
});

test('denied speech recovery reports failure without muting or replaying silently', async t => {
  const { media, host, view } = filmFixture(t), receipts = [];
  const result = playLocalFilm({ host, src: '/exact-speech', muted: false, onReceipt: row => receipts.push(row.state) });
  const video = media[0]; video.emit('playing'); video.frame();
  video.play = async () => { video.playCalls++; throw new DOMException('Audio blocked', 'NotAllowedError'); };
  video.paused = true; view.dispatchEvent(new Event('focus'));
  await assert.rejects(result, { name: 'NotAllowedError' });
  assert.equal(video.muted, false); assert.equal(video.playCalls, 2);
  assert.deepEqual(receipts, ['start', 'presented', 'error']);
});

// Chrome's own rejection text; it must never reach the player.
const AUTOPLAY_REFUSAL = "play() failed because the user didn't interact with the document first. https://goo.gl/xX8pDD";
test('unmuted speech refused before any gesture waits for the owner sound control without a stall or a film button', async t => {
  const {page,buttons,host}=filmFixture(t),owner=new AbortController(),receipts=[],offers=[];
  t.mock.timers.enable({apis:['setTimeout']});
  const video=page.createElement('video');video.duration=20;let gesture=false;
  video.play=()=>{
    video.playCalls++;
    if(!gesture)return Promise.reject(new DOMException(AUTOPLAY_REFUSAL,'NotAllowedError'));
    video.paused=false;return Promise.resolve();
  };
  const result=playLocalFilm({host,video,src:'blob:speech',muted:false,signal:owner.signal,onSoundBlocked:resume=>offers.push(resume),onReceipt:row=>receipts.push(row.state)});
  void result.catch(()=>{});t.after(()=>owner.abort());
  await Promise.resolve();await Promise.resolve();
  assert.equal(offers.length,1);assert.equal(buttons.length,0,'the presentation owns the sound control, not the film');
  assert.equal(video.muted,false,'speech is never silently muted');assert.notEqual(video.removed,true);
  t.mock.timers.tick(19999);
  assert.notEqual(video.removed,true,'waiting for the click is not a stalled film');assert.deepEqual(receipts,[]);
  gesture=true;assert.equal(offers[0](),true);gesture=false;
  assert.equal(video.playCalls,2,'play is called synchronously inside the click');
  assert.equal(offers[0](),false,'one click resumes the line once');assert.equal(video.playCalls,2);
  video.emit('playing');video.frame();video.ended=true;video.emit('ended');
  assert.deepEqual(await result,{completed:true});
  assert.deepEqual(receipts,['start','presented','end']);assert.equal(video.muted,false);
});

test('an unanswered sound wait ends after the line length; refusal, cancellation and stale clicks stay closed', async t => {
  const {page,host,buttons}=filmFixture(t);
  t.mock.timers.enable({apis:['setTimeout']});
  for(const ending of ['length','metadata','fallback','refused','abort','no-owner']){
    const owner=new AbortController(),video=page.createElement('video'),offers=[],receipts=[];
    if(ending==='length')video.duration=3;
    video.play=()=>{video.playCalls++;return Promise.reject(new DOMException(AUTOPLAY_REFUSAL,'NotAllowedError'));};
    const result=playLocalFilm({host,video,src:'blob:speech',muted:false,signal:owner.signal,onReceipt:row=>receipts.push(row),
      ...(ending==='no-owner'?{}:{onSoundBlocked:resume=>offers.push(resume)})});
    void result.catch(()=>{});t.after(()=>owner.abort());
    await Promise.resolve();await Promise.resolve();
    if(ending==='no-owner'){
      await assert.rejects(result,{name:'NotAllowedError'},'other owners keep the immediate failure');
      assert.equal(video.removed,true);continue;
    }
    assert.equal(offers.length,1,ending);
    if(ending==='abort'){owner.abort();await assert.rejects(result,{name:'AbortError'});}
    else if(ending==='refused'){
      assert.equal(offers[0](),true);
      await assert.rejects(result,{name:'NotAllowedError'},'a refusal despite the click is a failure, not a new wait');
      assert.equal(offers.length,1);
    } else {
      if(ending==='metadata'){t.mock.timers.tick(1000);video.duration=2;video.emit('loadedmetadata');t.mock.timers.tick(1999);}
      else t.mock.timers.tick(ending==='length'?2999:7999);
      assert.notEqual(video.removed,true,ending);t.mock.timers.tick(1);
      await assert.rejects(result,{code:'local_film_sound_blocked'});
      assert.equal(receipts.at(-1).state,'error');assert.equal(receipts.at(-1).code,'local_film_sound_blocked');
    }
    assert.equal(video.removed,true,ending);
    const plays=video.playCalls;assert.equal(offers[0](),false);assert.equal(video.playCalls,plays,'a stale click cannot start the closed line');
  }
  assert.equal(buttons.length,0);
});

test('cancelled pending recovery cannot affect a replacement and all film listeners are released', async t => {
  const { media, host, page, view } = filmFixture(t), owner = new AbortController(), receipts = [];
  const first = playLocalFilm({ host, src: '/old', signal: owner.signal, muted: false, onReceipt: row => receipts.push(row.state) });
  const old = media[0]; old.emit('playing'); old.frame(); let rejectResume;
  old.play = () => { old.playCalls++; return new Promise((resolve, reject) => { rejectResume = reject; }); };
  old.pause(); owner.abort(); await assert.rejects(first, { name: 'AbortError' });
  for (const event of ['playing', 'timeupdate', 'ended', 'error', 'pause']) assert.equal(getEventListeners(old, event).length, 0);
  for (const event of ['visibilitychange', 'pointerdown', 'keydown']) assert.equal(getEventListeners(page, event).length, 0);
  assert.equal(getEventListeners(view, 'focus').length, 0);
  const nextReceipts = [], second = playLocalFilm({ host, src: '/replacement', muted: false, onReceipt: row => nextReceipts.push(row.state) });
  rejectResume(new DOMException('Old playback interrupted', 'AbortError')); await Promise.resolve();
  old.emit('playing'); old.ended = true; old.emit('ended');
  assert.deepEqual(receipts, ['start', 'presented', 'interrupted']); assert.deepEqual(nextReceipts, []);
  const next = media[1]; assert.equal(next.muted, false); assert.equal(next.playCalls, 1);
  next.emit('playing'); next.frame(); next.ended = true; next.emit('ended'); await second;
  page.dispatchEvent(new Event('pointerdown')); view.dispatchEvent(new Event('focus'));
  assert.equal(old.playCalls, 2); assert.equal(next.playCalls, 1);
  for (const event of ['playing', 'timeupdate', 'ended', 'error', 'pause']) assert.equal(getEventListeners(next, event).length, 0);
  for (const event of ['visibilitychange', 'pointerdown', 'keydown']) assert.equal(getEventListeners(page, event).length, 0);
  assert.equal(getEventListeners(view, 'focus').length, 0);
});

// External comparison with Kevin's table (28 Oct 2026, B3): every idle film read the package configuration again,
// twice through the engine's global lock per player and clip. A shared table's binding is confirmed by the server for
// its window, and its WS binding and 409 stale catch a package change, so its idle films skip that read.
test('a shared table whose binding is confirmed plays its idle films without reading the package again',async t=>{
  const ownIdle={id:'linnea-frozen',fileName:'Linneas Grundloop',sha256:'c'.repeat(64),src:'/api/presentation/registered-idle/north/room-linnea/7/linnea'};
  const f=await controllerFixture(t,{dealerId:'linnea',ownIdle,entry:{operator:'north',roomId:'room-linnea',packageRevision:7},idleConfigRead:false});
  const paths=()=>f.requests.map(request=>new URL(request.url,'https://game.invalid').pathname);
  f.controller.start();await settle();assert.deepEqual(paths(),['/api/presentation/config'],'startup only');
  f.controller.state({action:true});const played=f.controller.present(source);await settle();
  assert.deepEqual(paths().slice(1),['/api/presentation/select']);f.jobs.at(-1).resolve();assert.equal(await played,true);
  f.controller.state({action:false});await settle();
  assert.deepEqual(paths(),['/api/presentation/config','/api/presentation/select'],'the next idle play reads nothing');
  assert.ok(f.jobs.length>=2,'the idle film still plays');
});

async function controllerFixture(t, {dealerId = 'astrid', ownIdle = null, composition = null, missingPosition = false, entry = null, configStatus = 200, idlePolicy = null, customInventory = null, defaultMode = 'off', selectedVideo = null, standardVideo = null, transitions = null, openclaw = null, filmedMaterial = null, prepared = null, onGestureWait = () => {}, idlePhase = () => 'bets', player: customPlayer = null, configExtra = null, onError = () => {}, onRecovered = () => {}, idleConfigRead, connection, muted: mutedPort = () => false, arriving, onFilmFailed} = {}) {
  const originalDocument = globalThis.document, originalFetch = globalThis.fetch;
  const inventory = customInventory ?? await loadVideoRegistry(), jobs = [], receipts = [], elements = [], requests = [];
  const element = () => { const value = { style: {}, dataset: {}, appended: [], setAttribute() {}, append(...nodes) { value.appended.push(...nodes); }, remove() { value.removed = true; }, getContext: () => ({ drawImage() {} }) }; elements.push(value); return value; };
  const visibilityHandlers = new Set();
  globalThis.document = { hidden: false, createElement: element,
    addEventListener(type, handler) { if(type==='visibilitychange')visibilityHandlers.add(handler); },
    removeEventListener(type, handler) { if(type==='visibilitychange')visibilityHandlers.delete(handler); } };
  const selected = selectedVideo ?? inventory.videos.find(video => video.fileName === 'deal_pos4.mp4');
  globalThis.fetch = async (url,options={}) => { requests.push({url,options}); const configRequest=new URL(url,'https://game.invalid').pathname==='/api/presentation/config';return new Response(JSON.stringify(configRequest ? { inventory, idlePolicy: idlePolicy ?? createSeedProject().idlePolicy, defaultMode, ...(openclaw ? { openclaw } : {}), ...(filmedMaterial ? {filmedMaterial} : {}), projectRevision: 'studio-config-fixture', configurationSource: 'studio-selection-source', dealerIdle: {[dealerId]: ownIdle}, ...(configExtra ?? {}) }
    : { video: missingPosition ? null : selected, standard: standardVideo ?? selected, transitions, projectRevision: 'studio-selection-fixture', configurationSource: 'studio-selection-source', decision: { requestId: 'selection-fixture', sourceEvent: source, media: { familyId: missingPosition ? null : selected.familyId, ...(missingPosition ? { reason: 'position_clip_missing', situation: 'box3' } : {}) } } }), { status:configRequest?configStatus:200,headers: { 'content-type': 'application/json' } }); };
  let proofs = 0, busy = 0, tableVersion = 2;
  const player = customPlayer ?? { playLocalClip(take, options) { return new Promise((resolve, reject) => {
    const job = { take, options, resolve, reject }; jobs.push(job);
    options.signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true });
  }); }, ...(prepared ? { prepareLocalClip(take) { prepared.push(take); } } : {}) };
  const controller = await createLocalPresentation({ player, host: element(), dealerId, composition, entry, version: () => tableVersion,
    receipt: value => receipts.push(value), onIdle: () => proofs++, onBusy() {busy++;}, onGestureWait, idlePhase, onError, onRecovered, muted: mutedPort,
    ...(idleConfigRead === undefined ? {} : {idleConfigRead}), ...(connection === undefined ? {} : {connection}), ...(arriving === undefined ? {} : {arriving}), ...(onFilmFailed ? {onFilmFailed} : {}) });
  t.after(() => { controller.close(); globalThis.document = originalDocument; globalThis.fetch = originalFetch; });
  return { controller, jobs, receipts, requests, elements, setVersion(value){tableVersion=value;}, setHidden(value){globalThis.document.hidden=value;for(const handler of visibilityHandlers)handler();}, setConfigStatus(value){configStatus=value;}, setMissingPosition(value) { missingPosition = value; }, status: elements.find(value => value.className === 'local-presentation-status'), get proofs() { return proofs; }, get busy() {return busy;} };
}

test('a shared configuration rollover is not a revoked native package',async t=>{
  const previous=globalThis.fetch;t.after(()=>{globalThis.fetch=previous;});
  globalThis.fetch=async()=>Response.json({error:'shared_room_presentation_stale'},{status:409});
  await assert.rejects(createLocalPresentation({dealerId:'linnea',entry:{operator:'north',roomId:'room-a',packageRevision:1}}),{code:'shared_room_presentation_stale'});
});

for(const withPolicy of [false,true])test(`a stale shared idle read waits for an authoritative snapshot without latching reload (policy=${withPolicy})`,async t=>{
  const id='00000000-0000-4000-8000-000000000093',familyId='linnea/idle.ready/ready';
  const video={id,fileName:'idle.mp4',sha256:'a'.repeat(64),src:'/idle.mp4',dealer:'linnea',familyId,role:'standard',available:true};
  const idlePolicy=withPolicy?{schemaVersion:1,familyId,base:[{videoId:id,weight:100,durationMs:1000}],variants:[]}:null;
  const inventory={videos:[video],families:[{id:familyId,dealerId:'linnea',playbackType:'idle-pool',standardIds:[id],variantIds:[]}]};
  const f=await controllerFixture(t,{dealerId:'linnea',ownIdle:video,selectedVideo:video,idlePolicy,customInventory:inventory,entry:{operator:'north',roomId:'room-a',packageRevision:1}});
  const fetchConfig=globalThis.fetch;
  globalThis.fetch=async()=>Response.json({error:'shared_room_presentation_stale'},{status:409});
  f.controller.start();await new Promise(resolve=>setImmediate(resolve));
  assert.doesNotMatch(f.status.textContent??'',/Ladda om|Presentationspaketet/);
  assert.equal(f.jobs.length,0);
  globalThis.fetch=fetchConfig;f.controller.state({action:false});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.jobs.length,1,'next authorized snapshot can start the same published idle');
});

test('the local presenter exposes a detached frozen planning material',async t=>{
  const filmedMaterial={revision:'native-film-v2-'+'c'.repeat(64),film:{transitions:{toShoe:null,fromShoe:null}}};
  const current=await controllerFixture(t,{filmedMaterial});
  const exposed=current.controller.filmedMaterial;assert.deepEqual(exposed,filmedMaterial);
  exposed.film.transitions.toShoe={id:'changed'};
  assert.equal(current.controller.filmedMaterial.film.transitions.toShoe,null);
});

test('legacy local configuration has no frozen v2 planning material',async t=>{
  const legacy=await controllerFixture(t);assert.equal(legacy.controller.filmedMaterial,null);
});

test('pose rotation keeps a clasped clip through speech readiness and 2D actions, then exits before the standard pose', async t => {
  const ids=[1,2,3].map(n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`),familyId='paow/idle.ready/ready';
  const policy={schemaVersion:1,familyId,base:[{videoId:ids[0],durationMs:1625,weight:100}],
    variants:ids.slice(1).map(videoId=>({videoId,durationMs:1625,use:'rotation',automatic:null})),
    rotation:{clips:ids.map((videoId,i)=>({videoId,phase:i?'bets':'any',from:i===2?'clasped':'rest',to:i===1?'clasped':'rest',weight:20,head:false,calm:true}))}};
  const videos=ids.map((id,i)=>({id,dealer:'paow',familyId,available:true,role:i?'variant':'standard',fileName:id+'.mp4',sha256:String(i).repeat(64)}));
  const inventory={videos,families:[{id:familyId,dealerId:'paow',playbackType:'idle-pool',standardIds:[ids[0]],variantIds:ids.slice(1)}]};
  let phase='bets';const f=await controllerFixture(t,{dealerId:'paow',ownIdle:videos[0],idlePolicy:policy,customInventory:inventory,missingPosition:true,idlePhase:()=>phase});
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  f.controller.start();await tick();const base=f.jobs.at(-1);base.options.onReceipt({state:'presented'});base.resolve();await tick();
  const entry=f.jobs.at(-1);assert.equal(entry.take.media.sha256,videos[1].sha256);
  entry.options.onReceipt({state:'presented'});entry.options.onFrame(.5);
  f.controller.state({ready:true});assert.equal(entry.options.signal.aborted,false);
  f.controller.state({action:true});assert.equal(entry.options.signal.aborted,true);
  await f.controller.present(source);await tick();const resumed=f.jobs.at(-1);
  assert.equal(resumed.take.media.sha256,entry.take.media.sha256);assert.equal(resumed.options.startOffset,.5);
  f.controller.state({action:false});await tick();const resumedAgain=f.jobs.at(-1);assert.equal(resumedAgain.options.startOffset,.5);
  resumedAgain.options.onReceipt({state:'presented'});phase='decide';resumedAgain.resolve();await tick();
  const exit=f.jobs.at(-1);assert.equal(exit.take.media.sha256,videos[2].sha256);const proofs=f.proofs;
  exit.options.onReceipt({state:'presented'});assert.equal(f.proofs,proofs);exit.resolve();await tick();
  const standard=f.jobs.at(-1);assert.equal(standard.take.media.sha256,videos[0].sha256);standard.options.onReceipt({state:'presented'});assert.equal(f.proofs,proofs+1);
});

test('only the current presentation owner can notify a gesture wait and stopping releases it', async t => {
  const waiting=[];
  const f=await controllerFixture(t,{dealerId:'dragan',ownIdle:{id:'bound',fileName:'idle.mp4',sha256:'a'.repeat(64)},onGestureWait:value=>waiting.push(value)});
  f.controller.start();await new Promise(resolve=>setImmediate(resolve));
  const first=f.jobs[0].options;
  assert.equal(typeof first.onGestureWait,'function');
  first.onGestureWait(true);first.onGestureWait(true);assert.deepEqual(waiting,[true]);
  f.controller.state({speech:true});assert.deepEqual(waiting,[true,false]);
  first.onGestureWait(true);first.onGestureWait(false);assert.deepEqual(waiting,[true,false]);
  f.controller.state({speech:false});await new Promise(resolve=>setImmediate(resolve));
  const second=f.jobs[1].options;
  second.onGestureWait(true);assert.deepEqual(waiting,[true,false,true]);
  first.onGestureWait(false);assert.deepEqual(waiting,[true,false,true],'old cleanup cannot release a new video');
  f.setVersion(3);second.onGestureWait(false);second.onGestureWait(true);
  assert.deepEqual(waiting,[true,false,true],'a stale table version cannot report new wait state');
  f.controller.close();assert.deepEqual(waiting,[true,false,true,false]);
  second.onGestureWait(true);second.onGestureWait(false);assert.deepEqual(waiting,[true,false,true,false]);
});

test('native configuration and actual film receipts preserve their saved project revision and selection id', async t => {
  const { controller, jobs, receipts } = await controllerFixture(t);
  assert.equal(receipts[0].event, 'configuration'); assert.equal(receipts[0].mode, 'off');
  assert.equal(receipts[0].projectRevision, 'studio-config-fixture');
  const result = controller.present(source); await new Promise(resolve => setImmediate(resolve));
  jobs[0].options.onReceipt({ state: 'start' }); jobs[0].options.onReceipt({ state: 'presented' }); jobs[0].options.onReceipt({ state: 'end' });
  jobs[0].resolve({ completed: true }); assert.equal(await result, true);
  const deal = receipts.filter(row => row.event === 'deal');
  assert.deepEqual(deal.map(row => row.state), ['selected', 'start', 'presented', 'end']);
  for (const row of deal) {
    assert.equal(row.projectRevision, 'studio-selection-fixture'); assert.equal(row.configurationSource, 'studio-selection-source');
    assert.equal(row.requestId, 'selection-fixture');
  }
});

test('shoe transitions surround the card film, keep action ownership and never drive card frames', async t => {
  const before={id:'to',sha256:'1'.repeat(64),fileName:'to.mp4'},after={id:'from',sha256:'2'.repeat(64),fileName:'from.mp4'};
  const {controller,jobs,receipts}=await controllerFixture(t,{transitions:{before,after}});
  controller.state({action:true});
  const selections=[],frames=[];
  const result=controller.present(source,{onSelected:video=>selections.push(video.id),onFrame:time=>frames.push(time)});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(jobs[0].take.media.sha256,before.sha256);assert.deepEqual(selections,[]);assert.equal(jobs[0].options.onFrame,undefined);
  controller.state({speech:false});assert.equal(jobs[0].options.signal.aborted,false);
  jobs[0].options.onReceipt({state:'end'});jobs[0].resolve();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(selections.length,1);jobs[1].options.onFrame(.4);assert.deepEqual(frames,[.4]);
  jobs[1].resolve();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(jobs[2].take.media.sha256,after.sha256);assert.equal(jobs[2].options.onFrame,undefined);
  controller.state({ready:true});assert.equal(jobs[2].options.signal.aborted,false);
  jobs[2].options.onReceipt({state:'end'});jobs[2].resolve();assert.equal(await result,true);
  assert.deepEqual(receipts.filter(row=>row.event==='transition').map(row=>row.direction),['to-shoe','from-shoe']);
});

test('cancelling the entry transition cannot start a stale card film',async t=>{
  const {controller,jobs}=await controllerFixture(t,{transitions:{before:{id:'to',sha256:'1'.repeat(64),fileName:'to.mp4'}}});
  const abort=new AbortController(),selected=[];
  const result=controller.present(source,{signal:abort.signal,onSelected:video=>selected.push(video)});
  await new Promise(resolve=>setImmediate(resolve));abort.abort();
  assert.equal(await result,false);assert.equal(jobs.length,1);assert.deepEqual(selected,[]);
});

test('a missing exact position skips every video, keeps the committed card and does not report a playback error', async t => {
  const { controller, jobs, receipts, status, setMissingPosition } = await controllerFixture(t, { missingPosition: true });
  const selected = [], presented = [];
  assert.equal(await controller.present(source, { onSelected: (...args) => selected.push(args), onPresented: () => presented.push(true) }), false);
  assert.equal(jobs.length, 0, 'even a supplied standard must not replace a missing positional clip');
  assert.deepEqual(selected, []); assert.deepEqual(presented, []); assert.equal(status.textContent, '');
  const deal = receipts.filter(row => row.event === 'deal');
  assert.deepEqual(deal.map(row => row.state), ['selected', 'skipped']);
  assert.equal(deal[1].reason, 'position_clip_missing'); assert.equal(deal[1].situation, 'box3');
  assert.equal(deal[1].projectRevision, 'studio-selection-fixture'); assert.equal(deal[1].requestId, 'selection-fixture');
  assert.deepEqual(deal[1].sourceEvent, source);
  setMissingPosition(false);
  const next = controller.present({ ...source, box: 4, shoeDraw: 8 });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(jobs.length, 1, 'a skipped position must not block the next recorded event');
  jobs[0].resolve({ completed: true }); assert.equal(await next, true);
});

test('a published room follows the composition clip modes per phase and has no player-side mode control', async t => {
  const entry = { operator: 'north', roomId: 'room-astrid', packageRevision: 4 };
  const modes = { idle: 'rules', deal: 'random', reveal: 'off', speak: 'active', probe: 'off' };
  const f = await controllerFixture(t, { entry, openclaw: modes });
  assert.equal(f.receipts[0].mode, 'rules'); assert.equal(f.receipts[0].modeSource, 'composition');
  const host = f.elements.find(el => el.appended.some(child => child.className === 'local-presentation-status'));
  assert.equal(host.appended.some(child => child.className === 'local-presentation-mode'), false, 'the published player has no clip-mode control');
  const result = f.controller.present(source); await new Promise(resolve => setImmediate(resolve));
  const select = f.requests.find(row => new URL(row.url, 'https://game.invalid').pathname === '/api/presentation/select');
  assert.equal(JSON.parse(select.options.body).mode, 'random', 'deal selection uses the composition deal mode');
  assert.deepEqual(JSON.parse(select.options.body).presentationContext, { operatorSlug: 'north', roomId: 'room-astrid', packageRevision: 4, dealerId: 'astrid' });
  f.jobs[0].options.onReceipt({ state: 'start' }); f.jobs[0].options.onReceipt({ state: 'presented' }); f.jobs[0].options.onReceipt({ state: 'end' });
  f.jobs[0].resolve({ completed: true }); assert.equal(await result, true);
  assert.equal(f.receipts.find(row => row.event === 'deal' && row.state === 'selected').mode, 'random');
});

test('Studio rehearsal without a published room keeps its local clip-mode control', async t => {
  const local = await controllerFixture(t, { defaultMode: 'off' });
  const localHost = local.elements.find(el => el.appended.some(child => child.className === 'local-presentation-status'));
  assert.equal(localHost.appended.some(child => child.className === 'local-presentation-mode'), true);
  assert.equal(local.receipts[0].modeSource, undefined);
});

test('a film error keeps selection correlation without claiming a renderer or an end receipt', async t => {
  const { controller, jobs, receipts } = await controllerFixture(t);
  const result = controller.present(source); await new Promise(resolve => setImmediate(resolve));
  jobs[0].reject(new Error('fixture film unavailable')); assert.equal(await result, false);
  const fallback = receipts.find(row => row.state === 'fallback');
  assert.equal(fallback.renderer, 'none'); assert.equal(fallback.requestId, 'selection-fixture');
  assert.equal(fallback.projectRevision, 'studio-selection-fixture'); assert.ok(fallback.familyId);
  assert.equal(receipts.some(row => row.event === 'deal' && row.state === 'end'), false);
});

test('selection exposes server event and frames cannot outlive the action owner', async t => {
  const { controller, jobs } = await controllerFixture(t), selected = [], frames = [];
  const result = controller.present({ ...source, card: { r: 'K', s: '♦' } }, {
    onSelected: (video, event) => selected.push({ video, event }), onFrame: time => frames.push(time),
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(selected[0].event, source);
  jobs[0].options.onFrame(1); controller.state({ action: true }); jobs[0].options.onFrame(2);
  assert.equal(await result, false); assert.deepEqual(frames, [1]);
});
test('deal interrupts idle; neither selection nor a stale idle frame opens the speech gate', async t => {
  const fixture = await controllerFixture(t); const { controller, jobs } = fixture;
  controller.start(); assert.equal(jobs.length, 1); assert.equal(fixture.proofs, 0);
  jobs[0].options.onReceipt({ state: 'start' }); assert.equal(fixture.proofs, 0);
  controller.state({ action: true }); assert.equal(jobs[0].options.signal.aborted, true);
  jobs[0].options.onReceipt({ state: 'presented' }); assert.equal(fixture.proofs, 0);
  const deal = controller.present(source); await new Promise(resolve => setImmediate(resolve));
  assert.equal(jobs.length, 2);
  controller.state({ speech: false }); // Late cleanup from interrupted chat.
  assert.equal(jobs[1].options.signal.aborted, false);
  controller.state({ ready: true }); // Generation finishes while the card is moving.
  assert.equal(jobs[1].options.signal.aborted, false);
  assert.equal(fixture.proofs, 0);
  jobs[1].resolve({ completed: true }); assert.equal(await deal, true);
  controller.state({ action: false }); assert.equal(jobs.length, 3); assert.equal(fixture.proofs, 0);
  jobs[2].options.onReceipt({ state: 'presented' }); assert.equal(fixture.proofs, 1);
});
test('a power-save interruption retries the same base loop instead of blacklisting it, also after the tab was hidden', async t => {
  // Production 2026-10-19 16:51, 18:21 and 18:30 UTC: Chrome rejected the
  // video-only idle play() while the tab was hidden; the base loop was then
  // blacklisted, the dealer had no idle and generated speech waited forever.
  const fixture = await controllerFixture(t); const { controller, jobs, status } = fixture;
  const powerSave = () => new DOMException('The play() request was interrupted because video-only background media was paused to save power. https://goo.gl/LdLk22', 'AbortError');
  controller.start(); assert.equal(jobs.length, 1);
  jobs[0].reject(powerSave()); await new Promise(resolve => setImmediate(resolve));
  assert.match(status.textContent, /paused to save power/);
  assert.equal(jobs.length, 1, 'the retry is delayed, never an immediate tight loop');
  await new Promise(resolve => setTimeout(resolve, 800));
  assert.equal(jobs.length, 2, 'the same base loop is filmed again');
  assert.equal(jobs[1].take.media.src, jobs[0].take.media.src);
  // Interrupted again, and the tab is hidden before the retry fires: nothing
  // plays while hidden; becoming visible resumes the same loop.
  jobs[1].reject(powerSave()); await new Promise(resolve => setImmediate(resolve));
  fixture.setHidden(true); await new Promise(resolve => setTimeout(resolve, 800));
  assert.equal(jobs.length, 2);
  // A generated reply becomes ready while hidden: the gate needs a standard
  // base frame, which the speech-ready selection makes deterministic.
  controller.state({ ready: true }); assert.equal(jobs.length, 2);
  fixture.setHidden(false); await new Promise(resolve => setImmediate(resolve));
  assert.equal(jobs.length, 3);
  jobs[2].options.onReceipt({ state: 'start' }); jobs[2].options.onReceipt({ state: 'presented' });
  assert.equal(fixture.proofs, 1, 'the resumed standard base frame opens the speech gate'); assert.equal(status.textContent, '');
  // A genuinely broken clip still follows the ordinary failure path.
  jobs[2].reject(new Error('idle unavailable')); await new Promise(resolve => setImmediate(resolve));
  assert.equal(status.textContent, 'Idle: idle unavailable');
});

test('an idle warning survives selection and start, then clears on the current presented frame', async t => {
  const { controller, jobs, status } = await controllerFixture(t);
  controller.start(); jobs[0].reject(new Error('Film ended without a presented frame'));
  await new Promise(resolve => setImmediate(resolve));
  const warning = 'Idle: Film ended without a presented frame';
  assert.equal(jobs.length, 2); assert.equal(status.textContent, warning);
  jobs[1].options.onReceipt({ state: 'start' }); assert.equal(status.textContent, warning);
  jobs[1].options.onReceipt({ state: 'presented' }); assert.equal(status.textContent, '');
});

test('stale idle frames cannot clear a warning across ownership changes or closure', async t => {
  const { controller, jobs, status } = await controllerFixture(t);
  controller.start(); jobs[0].reject(new Error('idle unavailable'));
  await new Promise(resolve => setImmediate(resolve));
  const warning = status.textContent, stale = jobs[1].options.onReceipt;
  controller.state({ action: true }); stale({ state: 'presented' });
  assert.equal(status.textContent, warning);
  controller.state({ action: false });
  const current = jobs[2].options.onReceipt;
  stale({ state: 'presented' }); assert.equal(status.textContent, warning);
  controller.close(); current({ state: 'presented' }); assert.equal(status.textContent, warning);
});

test('a recovered idle frame preserves a newer action error on the shared status surface', async t => {
  const { controller, jobs, status, receipts } = await controllerFixture(t);
  controller.start(); jobs[0].reject(new Error('idle unavailable'));
  await new Promise(resolve => setImmediate(resolve));
  controller.state({ action: true });
  const action = controller.present(source); await new Promise(resolve => setImmediate(resolve));
  jobs[2].reject(new Error('Action clip unavailable')); assert.equal(await action, false);
  // A fixed Swedish line for the player; the film's own reason stays in the receipt.
  const warning = 'Filmen kunde inte spelas.'; assert.equal(status.textContent, warning);
  const failed = receipts.findLast(row => row.state === 'fallback'); assert.equal(failed.reason, 'Action clip unavailable'); assert.equal(failed.renderer, 'none');
  controller.state({ action: false });
  jobs[3].options.onReceipt({ state: 'presented' }); assert.equal(status.textContent, warning);
});

test('unassigned result speech and placebets skip silently without leaving a card fallback badge on idle', async t => {
  const f=await controllerFixture(t),original=globalThis.fetch;
  let reason;
  globalThis.fetch=async(url,options)=>url==='/api/presentation/select'?Response.json({video:null,standard:null,
    projectRevision:'speech-fixture',decision:{requestId:'speech-selection',sourceEvent:JSON.parse(options.body).event,
      ...(reason?{media:{familyId:null,reason}}:{})}}):original(url,options);
  for(reason of [undefined,'no_exact_video_2d','frozen_clip_missing']){
    for(const line of ['win','placebets']){
      f.controller.state({speech:true});
      assert.equal(await f.controller.present({type:'speak',line}),false);
      assert.equal(f.status.textContent,'');
      const skipped=f.receipts.at(-1);assert.equal(skipped.state,'skipped');assert.equal(skipped.renderer,'none');
      assert.equal(skipped.reason,reason??'speech_clip_missing');assert.equal(skipped.sourceEvent.line,line);
      f.controller.state({speech:false});
      f.jobs.at(-1).options.onReceipt({state:'presented'});
      assert.equal(f.status.textContent,'');
    }
  }
  assert.equal(f.receipts.some(row=>row.event==='speech'&&row.renderer==='2d'),false);
});

test('blocked recorded speech remains a visible review error and cannot masquerade as an optional missing line', async t => {
  const f=await controllerFixture(t),original=globalThis.fetch;
  globalThis.fetch=async(url,options)=>url==='/api/presentation/select'?Response.json({video:null,standard:null,
    decision:{requestId:'blocked-speech',sourceEvent:{type:'speak',line:'win'},media:{reason:'recorded_speech_unavailable'}}}):original(url,options);
  f.controller.state({speech:true});assert.equal(await f.controller.present({type:'speak',line:'win'}),false);
  // The player sees a fixed Swedish line; the review reason stays in the receipt.
  assert.equal(f.status.textContent,'Talet kunde inte spelas.');assert.doesNotMatch(f.status.textContent,/2D-reserv/);
  const error=f.receipts.at(-1);assert.match(error.reason,/granskning eller identitet/);assert.equal(error.renderer,'none');assert.notEqual(error.state,'skipped');assert.equal(error.requestId,'blocked-speech');
  const warning=f.status.textContent;f.controller.state({speech:false});f.jobs.at(-1).options.onReceipt({state:'presented'});
  assert.equal(f.status.textContent,warning,'idle must not silently clear an actual review failure');
});

test('a speech playback failure keeps its error and correlation without claiming a 2D card fallback', async t => {
  const f=await controllerFixture(t);f.controller.state({speech:true});
  const playing=f.controller.present({type:'speak',line:'win'});await new Promise(resolve=>setImmediate(resolve));
  f.jobs[0].reject(new Error('Audio/video unavailable'));assert.equal(await playing,false);
  // Browser and provider text never reaches the player; the receipt keeps it.
  assert.equal(f.status.textContent,'Talet kunde inte spelas.');
  const failed=f.receipts.at(-1);assert.equal(failed.reason,'Audio/video unavailable');assert.equal(failed.renderer,'none');assert.notEqual(failed.state,'skipped');assert.equal(failed.requestId,'selection-fixture');
});

// K04-i-d on staging (27 Oct 2026): the dealer's goodluck clip answered 404, the
// next step erased the line at once and the player saw no text at all.
const missingFile = (status = 404) => Object.assign(new Error('Local film unavailable'), { code: 'local_film_unavailable', status,
  retryable: false, serverCode: 'studio_presentation_idle_media_unavailable' });
const settle = () => new Promise(resolve => setImmediate(resolve));
for (const kind of ['deal', 'speech']) test(`a missing ${kind} file ends its step at once with a fixed readable line and no fallback film`, async t => {
  const f = await controllerFixture(t, { standardVideo: { id: 'other-standard', fileName: 'other.mp4', sha256: 'a'.repeat(64) } });
  f.controller.state(kind === 'speech' ? { speech: true } : { action: true });
  let unavailable = 0;
  const result = f.controller.present(kind === 'speech' ? { type: 'speak', line: 'goodluck' } : source, { onUnavailable: () => unavailable++ });
  await settle(); const started = f.jobs.length; assert.equal(started, 1);
  f.jobs[0].reject(missingFile()); assert.equal(await result, false);
  assert.equal(f.jobs.length, started, 'no standard film is tried for a file the server does not have');
  assert.equal(unavailable, 1, 'the shared table is told to end the film of this presentation');
  assert.equal(f.status.textContent, kind === 'speech' ? 'Talet kunde inte spelas.' : 'Filmen kunde inte spelas.');
  const failed = f.receipts.at(-1);
  assert.equal(failed.reason, 'Local film unavailable'); assert.equal(failed.code, 'local_film_unavailable'); assert.equal(failed.status, 404);
  assert.equal(failed.serverCode, 'studio_presentation_idle_media_unavailable'); assert.equal(failed.unavailable, true);
  assert.equal(failed.state, kind === 'speech' ? 'failed' : 'fallback'); assert.equal(failed.renderer, 'none');
});

// 11 Nov 2026: a shared table reports the failed step to the engine's log (public/shared-room-film-report.mjs).
test('a failed film step names its kind, code, status and the clip that failed to onFilmFailed; a cancelled one does not', async t => {
  const failures = [], f = await controllerFixture(t, { onFilmFailed: value => failures.push(value), standardVideo: { id: 'other-standard', fileName: 'other.mp4', sha256: 'a'.repeat(64) } });
  f.controller.state({ action: true });
  const result = f.controller.present(source); await settle();
  f.jobs[0].reject(missingFile()); assert.equal(await result, false);
  assert.equal(failures.length, 1); const { mediaId, ...failed } = failures[0];
  assert.deepEqual(failed, { kind: 'deal', code: 'local_film_unavailable', status: 404, shown: true });
  assert.ok(typeof mediaId === 'string' && f.jobs[0].take.media.src.endsWith(mediaId), 'the clip that was playing');
  const stalled = f.controller.present(source, { shown: () => true }); await settle();
  f.jobs.at(-1).reject(Object.assign(new Error('Film playback stalled'), { code: 'local_film_stalled' })); assert.equal(await stalled, true);
  assert.deepEqual([failures.at(-1).code, failures.at(-1).shown], ['local_film_stalled', false], 'a stall behind a shown card is reported, without the text');
  const before = failures.length, cancelled = new AbortController(), aborted = f.controller.present(source, { signal: cancelled.signal }); await settle();
  cancelled.abort(); await aborted; assert.equal(failures.length, before, 'a cancelled step is no failure');
});

// K04 F9 (omprov 5, 28 Oct 2026): a take that stalled after its card was on the table read
// "Filmen kunde inte spelas." for about 8 s. Its step now ends quietly; the receipt keeps the stall.
const stalledTake = () => Object.assign(new Error('Film playback stalled'), { code: 'local_film_stalled' });
for (const cardShown of [true, false]) test(`a stalled deal take ${cardShown ? 'whose card is already on the table ends its step without text' : 'before its card shows keeps the failure line'}`, async t => {
  const f = await controllerFixture(t, { standardVideo: { id: 'other-standard', fileName: 'other.mp4', sha256: 'a'.repeat(64) } });
  f.controller.state({ action: true }); let asked = 0;
  const result = f.controller.present(source, { shown: () => { asked++; return cardShown; } });
  await settle(); assert.equal(f.jobs.length, 1);
  f.jobs[0].reject(stalledTake());
  assert.equal(await result, cardShown, 'a shown card reports no media error to the shared table');
  assert.equal(f.jobs.length, 1, 'no standard film after a stall'); assert.equal(asked, 1);
  assert.equal(f.status.textContent, cardShown ? '' : 'Filmen kunde inte spelas.');
  const stalled = f.receipts.at(-1);
  assert.deepEqual([stalled.state, stalled.code, stalled.reason, stalled.renderer, stalled.cardShown],
    ['fallback', 'local_film_stalled', 'Film playback stalled', 'none', cardShown ? true : undefined]);
});

test('a stalled speech line and any other deal failure keep their failure line even when the card shows', async t => {
  const f = await controllerFixture(t); f.controller.state({ speech: true });
  const speech = f.controller.present({ type: 'speak', line: 'win' }, { shown: () => true }); await settle();
  f.jobs[0].reject(stalledTake()); assert.equal(await speech, false); assert.equal(f.status.textContent, 'Talet kunde inte spelas.');
  f.controller.state({ speech: false, action: true });
  const deal = f.controller.present(source, { shown: () => true }); await settle();
  f.jobs.at(-1).reject(missingFile()); assert.equal(await deal, false); assert.equal(f.status.textContent, 'Filmen kunde inte spelas.');
  assert.equal(f.receipts.at(-1).cardShown, undefined);
});

test('a retryable film failure still plays the standard film and does not end the shared presentation', async t => {
  const standard = { id: 'other-standard', fileName: 'other.mp4', sha256: 'a'.repeat(64) };
  const f = await controllerFixture(t, { standardVideo: standard });
  f.controller.state({ action: true }); let unavailable = 0;
  const result = f.controller.present(source, { onUnavailable: () => unavailable++ });
  await settle(); f.jobs[0].reject(Object.assign(new Error('Local film unavailable'), { code: 'local_film_unavailable', status: 503, retryable: true }));
  await settle(); assert.equal(f.jobs.length, 2); assert.equal(f.jobs[1].take.media.sha256, standard.sha256);
  f.jobs[1].resolve(); assert.equal(await result, true); assert.equal(unavailable, 0);
});

test('a failed step keeps its readable line while the next steps start, and a later step clears it', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const f = await controllerFixture(t); f.controller.state({ action: true });
  const first = f.controller.present(source); await settle(); f.jobs.at(-1).reject(missingFile()); assert.equal(await first, false);
  assert.equal(f.status.textContent, 'Filmen kunde inte spelas.');
  const next = f.controller.present({ ...source, shoeDraw: 8 }); await settle();
  assert.equal(f.status.textContent, 'Filmen kunde inte spelas.', 'the next step does not erase the line at once');
  f.jobs.at(-1).resolve(); assert.equal(await next, true);
  t.mock.timers.tick(6000);
  const later = f.controller.present({ ...source, shoeDraw: 9 }); await settle();
  assert.equal(f.status.textContent, '', 'a step after the hold starts with a clean line');
  f.jobs.at(-1).resolve(); assert.equal(await later, true);
});

test('verified download bytes reach the shared step progress through the performance player', async t => {
  const f = await controllerFixture(t); f.controller.state({ action: true }); const progress = [];
  const result = f.controller.present(source, { onProgress: value => progress.push(value) }); await settle();
  const job = f.jobs.at(-1); job.options.onDownloadProgress({ received: 512, total: 2048 }); job.options.onDownloadProgress({ received: 2048, total: 2048 });
  job.resolve(); assert.equal(await result, true);
  assert.deepEqual(progress.filter(row => row.phase === 'download'), [{ clip: 1, role: 'take', phase: 'download', received: 512 }, { clip: 1, role: 'take', phase: 'download', received: 2048 }]);
  const {PerformancePlayer} = await import('../../../services/game/public/performance-player.mjs');
  let acquired; const listener = () => {};
  const player = Object.assign(Object.create(PerformancePlayer.prototype), { localBuffer: { acquire: async (_media, _signal, options) => { acquired = options; throw new DOMException('stop', 'AbortError'); } } });
  await assert.rejects(player.playLocalClip({ media: { src: '/clip', sha256: 'b'.repeat(64) } }, { onDownloadProgress: listener }), { name: 'AbortError' });
  assert.equal(acquired.onProgress, listener, 'the verified buffer reports bytes to the playing step');
});

// The real film player behind the presentation; a browser that refuses
// unmuted play until the player's first real click (sticky activation).
async function soundFixture(t) {
  const originalWindow=globalThis.window,videos=[];let gesture=false,activated=false;
  globalThis.window=new EventTarget();t.after(()=>{globalThis.window=originalWindow;});
  const player={playLocalClip(take,options){
    const video=new Video();video.duration=4;videos.push(video);
    video.play=()=>{
      video.playCalls++;
      if(!video.muted&&!gesture&&!activated)return Promise.reject(new DOMException(AUTOPLAY_REFUSAL,'NotAllowedError'));
      video.paused=false;return Promise.resolve();
    };
    return playLocalFilm({host:{append(){}},src:take.media.src,video,...options});
  }};
  const f=await controllerFixture(t,{player});
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  return {...f,tick,
    speech:()=>videos.filter(video=>video.muted===false),
    soundButtons:()=>f.elements.filter(el=>String(el.className).split(' ').includes('local-presentation-sound')),
    click(button,event={isTrusted:true}){gesture=true;activated=true;try{button.onclick(event);}finally{gesture=false;}},
    finish(video){video.emit('playing');video.frame();video.ended=true;video.emit('ended');},
    visibleText:()=>f.elements.map(el=>String(el.textContent??'')).join(' ')};
}

test('speech refused by the autoplay policy shows Slå på ljud; a real click replays the same line and later speech plays normally', async t => {
  const f=await soundFixture(t);
  f.controller.state({speech:true});
  const playing=f.controller.present({type:'speak',line:'goodluck'});await f.tick();await f.tick();
  const [button]=f.soundButtons(),[line]=f.speech();
  assert.ok(button);assert.equal(button.textContent,'Slå på ljud');assert.equal(button.type,'button');
  assert.match(button.className,/\blocal-presentation-recovery\b/);
  assert.equal(f.status.textContent,'');assert.doesNotMatch(f.visibleText(),/play\(\)|interact|goo\.gl/);
  assert.equal(line.playCalls,1);assert.notEqual(line.removed,true,'the line waits for the click');
  button.onclick({isTrusted:false});
  assert.notEqual(button.removed,true,'a scripted click is not the player');assert.equal(line.playCalls,1);
  f.click(button);
  assert.equal(line.playCalls,2,'the same line is resumed synchronously inside the click');assert.equal(button.removed,true);
  f.finish(line);
  assert.equal(await playing,true);
  assert.deepEqual(f.receipts.filter(row=>row.event==='speech'&&row.mediaSha256).map(row=>row.state),['start','presented','end']);
  f.controller.state({speech:false});await f.tick();
  f.controller.state({speech:true});
  const later=f.controller.present({type:'speak',line:'win'});await f.tick();await f.tick();
  const next=f.speech().at(-1);assert.notEqual(next,line);assert.equal(next.playCalls,1);
  f.finish(next);
  assert.equal(await later,true);
  assert.equal(f.soundButtons().length,1,'unlocked sound needs no second control');assert.equal(f.status.textContent,'');
});

for(const moved of ['action','version'])test(`a sound click after the line stopped being current (${moved}) only unlocks and later speech plays normally`, async t => {
  const f=await soundFixture(t);
  f.controller.state({speech:true});
  const playing=f.controller.present({type:'speak',line:'goodluck'});await f.tick();await f.tick();
  const [button]=f.soundButtons(),[line]=f.speech();
  if(moved==='action'){
    f.controller.state({action:true});
    assert.equal(await playing,false,'the hand moves on without waiting for the click');
    assert.equal(line.removed,true);
  } else {
    // The table moved on while the old line still holds its place.
    f.setVersion(3);assert.notEqual(line.removed,true);
  }
  assert.equal(f.status.textContent,'');assert.notEqual(button.removed,true);
  f.click(button);
  assert.equal(line.playCalls,1,'a stale click cannot start the old line');assert.equal(button.removed,true);
  if(moved==='version'){f.controller.state({action:true});assert.equal(await playing,false);}
  f.controller.state({action:false,speech:true});
  const later=f.controller.present({type:'speak',line:'win'});await f.tick();await f.tick();
  const next=f.speech().at(-1);assert.notEqual(next,line);assert.equal(next.playCalls,1);assert.equal(f.soundButtons().length,1);
  f.finish(next);assert.equal(await later,true);
});

test('a line whose sound wait ran out is quiet; the control stays and a later click only unlocks', async t => {
  const f=await controllerFixture(t);f.controller.state({speech:true});
  let soundUnavailable=0;
  const playing=f.controller.present({type:'speak',line:'win'},{onSoundUnavailable:()=>soundUnavailable++});await new Promise(resolve=>setImmediate(resolve));
  const job=f.jobs[0];let resumed=0;
  assert.equal(job.options.muted,false);assert.equal(typeof job.options.onSoundBlocked,'function');
  job.options.onSoundBlocked(()=>{resumed++;return true;});
  const button=f.elements.find(el=>String(el.className).includes('local-presentation-sound'));
  assert.equal(button.textContent,'Slå på ljud');
  job.reject(Object.assign(new Error('Speech sound needs a user gesture'),{code:'local_film_sound_blocked',cause:new DOMException(AUTOPLAY_REFUSAL,'NotAllowedError')}));
  assert.equal(await playing,false);
  assert.equal(soundUnavailable,1,'the shared owner can distinguish sound policy from unavailable media');
  assert.equal(f.status.textContent,'','the sound control replaces any text');
  const failed=f.receipts.at(-1);assert.equal(failed.state,'failed');assert.equal(failed.code,'local_film_sound_blocked');assert.equal(failed.soundUnlocked,false);
  assert.notEqual(button.removed,true);
  button.onclick({isTrusted:true});assert.equal(resumed,0,'the finished line cannot be resumed');assert.equal(button.removed,true);
  f.controller.state({speech:false});f.controller.state({action:true});
  void f.controller.present(source);await new Promise(resolve=>setImmediate(resolve));
  const deal=f.jobs.at(-1);assert.notEqual(deal,job);
  assert.equal(deal.options.muted,true);assert.equal(deal.options.onSoundBlocked,undefined,'only audible speech can wait for sound');
});

test('a newer ownership change discards a late selection before it can start a film', async t => {
  const { controller, jobs } = await controllerFixture(t);
  let respond;
  globalThis.fetch = () => new Promise(resolve => { respond = resolve; });
  controller.state({ action: true });
  const pending = controller.present(source);
  controller.state({ action: false }); // New renderer boundary while selection is pending.
  const count = jobs.length;
  respond(new Response(JSON.stringify({ video: { id: 'old' }, decision: {} })));
  assert.equal(await pending, false); assert.equal(jobs.length, count);
});

test('Nora repeats only her exact configured silent idle, and stale frames cannot reopen the gate', async t => {
  const ownIdle = {id:'nora-bound-idle',fileName:'nora-idle.mp4',sha256:'b'.repeat(64),src:'/api/presentation/videos/nora-bound-idle',
    compositing:{mode:'green-screen',threshold:.23,softness:.15,despill:0}};
  const compositionCalls=[];
  const composition={prepareClip:async key=>compositionCalls.push(key),renderFrame:()=>true,hold(){}};
  const fixture=await controllerFixture(t,{dealerId:'nora',ownIdle,composition});
  fixture.controller.start();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(fixture.jobs.length,1);assert.equal(fixture.jobs[0].take.media.src,ownIdle.src);
  assert.equal(fixture.jobs[0].options.muted,true);assert.equal(fixture.proofs,0);
  fixture.jobs[0].options.onReceipt({state:'presented'});assert.equal(fixture.proofs,1);
  fixture.jobs[0].resolve();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(fixture.jobs.length,2);assert.equal(fixture.jobs[1].take.media.src,ownIdle.src);
  assert.equal(fixture.jobs[1].options.muted,true);assert.deepEqual(compositionCalls,[ownIdle.compositing,ownIdle.compositing]);
  fixture.controller.state({action:true});assert.equal(fixture.jobs[1].options.signal.aborted,true);
  fixture.jobs[1].options.onReceipt({state:'presented'});assert.equal(fixture.proofs,1);
});

test('holding a keyed idle never copies raw green pixels into the fallback still canvas',async t=>{
  let held=0;
  const composition={prepareClip:async()=>{},renderFrame:()=>true,hold(){held++;}};
  const f=await controllerFixture(t,{dealerId:'nora',ownIdle:{id:'own',fileName:'own.mp4',sha256:'a'.repeat(64)},composition});
  const still=f.elements.find(row=>row.className==='local-presentation-film local-presentation-still');
  still.getContext=()=>({drawImage(){assert.fail('raw source copied behind the compositor');}});
  f.controller.start();await new Promise(resolve=>setImmediate(resolve));
  f.jobs[0].options.hold({videoWidth:1080,videoHeight:1920});assert.equal(held,1);
});
test('Nora without a saved exact idle never borrows Astrid media',async t=>{
  const missing=await controllerFixture(t,{dealerId:'nora'});missing.controller.start();
  assert.equal(missing.jobs.length,0);assert.match(missing.status.textContent,/saknar en publicerad grundloop/);
});

test('Nora never spins on an idle failure',async t=>{
  const failed=await controllerFixture(t,{dealerId:'nora',ownIdle:{id:'own',fileName:'own.mp4',sha256:'a'.repeat(64)}});
  failed.controller.start();assert.equal(failed.jobs.length,1);
  failed.jobs[0].reject(new Error('own idle unavailable'));await new Promise(resolve=>setImmediate(resolve));
  assert.equal(failed.jobs.length,1);assert.equal(failed.status.textContent,'Idle: own idle unavailable');
});


const missingIdleFrame = () => Object.assign(new Error('Film ended without a presented frame'), {code:'local_film_no_presented_frame'});
const stalledIdle = () => Object.assign(new Error('Film playback stalled'), {code:'local_film_stalled'});
const idleRetryFixture = t => controllerFixture(t,{dealerId:'dragan',ownIdle:{id:'dragan-bound-idle',fileName:'breath.mp4',sha256:'b'.repeat(64),src:'/api/presentation/videos/dragan-bound-idle'}});
const flushIdle = () => new Promise(resolve=>setImmediate(resolve));

test('only a current frame of the failed exact idle reports recovery; asset errors remain failures',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const recovered=[],errors=[];
  const f=await controllerFixture(t,{dealerId:'nora',ownIdle:{id:'own',fileName:'own.mp4',sha256:'a'.repeat(64)},
    onError:error=>errors.push(error),onRecovered:error=>recovered.push(error)});
  f.controller.start();const failure=stalledIdle();f.jobs[0].reject(failure);await flushIdle();
  t.mock.timers.tick(500);await flushIdle();assert.equal(f.jobs.length,2);
  f.jobs[0].options.onReceipt({state:'presented'});assert.deepEqual(recovered,[],'failed owner is stale');
  f.jobs[1].options.onReceipt({state:'start'});assert.deepEqual(recovered,[],'playing is not a frame');
  f.jobs[1].options.onReceipt({state:'presented'});assert.deepEqual(recovered,[failure]);
  f.jobs[1].options.onReceipt({state:'presented'});assert.equal(recovered.length,1);
  const unavailable=Object.assign(new Error('missing exact media'),{status:404});
  f.jobs[1].reject(unavailable);await flushIdle();
  f.controller.state({action:true});f.controller.state({action:false});
  f.jobs.at(-1).options.onReceipt({state:'presented'});
  assert.deepEqual(errors,[failure,unavailable]);assert.deepEqual(recovered,[failure],'asset failure is not a recoverable playback interruption');
  f.controller.close();f.jobs.at(-1).options.onReceipt({state:'presented'});assert.equal(recovered.length,1);
});

test('a stalled own idle retries the exact clip once; frames and state changes cannot replenish its budget',async t=>{
  const f=await idleRetryFixture(t);t.mock.timers.enable({apis:['setTimeout']});
  f.controller.start();await flushIdle();f.jobs[0].options.onReceipt({state:'presented'});
  const busyBefore=f.busy;f.jobs[0].reject(stalledIdle());await flushIdle();
  assert.equal(f.busy,busyBefore+1,'a stalled loop revokes its ready gate');
  t.mock.timers.tick(500);await flushIdle();assert.equal(f.jobs.length,2);
  assert.deepEqual(f.jobs[1].take,f.jobs[0].take);assert.equal(f.jobs[1].options.muted,true);
  f.jobs[1].options.onReceipt({state:'presented'});assert.equal(f.status.textContent,'');
  f.jobs[1].reject(stalledIdle());await flushIdle();
  for(const patch of [{},{action:true},{action:false},{speech:true},{speech:false}])f.controller.state(patch);
  f.setHidden(true);f.setHidden(false);f.controller.start();
  t.mock.timers.tick(10000);await flushIdle();
  assert.equal(f.jobs.length,2);assert.equal(f.proofs,2);assert.match(f.status.textContent,/stalled/);
});

// Production 5 Nov 2026 (Vera): one 503 on the base loop left the dealer unshown until a reload.
const serverUnavailableIdle = (status=503) => Object.assign(new Error('Local film unavailable'), {code:'local_film_unavailable',status,retryable:true,serverCode:'shared_room_presentation_unavailable'});
test('a 502/503/504 on the own idle is read again after 250 ms and 1 s; a frame clears its warning and restores the budget',async t=>{
  const recovered=[],errors=[];
  const f=await controllerFixture(t,{dealerId:'nora',ownIdle:{id:'own',fileName:'own.mp4',sha256:'a'.repeat(64)},onError:error=>errors.push(error),onRecovered:error=>recovered.push(error)});
  t.mock.timers.enable({apis:['setTimeout']});
  f.controller.start();await flushIdle();
  const first=serverUnavailableIdle(503);f.jobs[0].reject(first);await flushIdle();
  assert.match(f.status.textContent,/unavailable/);t.mock.timers.tick(249);await flushIdle();assert.equal(f.jobs.length,1,'not before 250 ms');
  t.mock.timers.tick(1);await flushIdle();assert.equal(f.jobs.length,2);assert.deepEqual(f.jobs[1].take,f.jobs[0].take,'the same exact idle');
  f.jobs[1].reject(serverUnavailableIdle(504));await flushIdle();t.mock.timers.tick(999);await flushIdle();assert.equal(f.jobs.length,2);
  t.mock.timers.tick(1);await flushIdle();assert.equal(f.jobs.length,3);
  f.jobs[2].options.onReceipt({state:'presented'});assert.equal(f.status.textContent,'');assert.equal(f.proofs,1);
  assert.equal(recovered.length,1,'the dealer\'s warning clears with the first frame');
  f.jobs[2].reject(serverUnavailableIdle(502));await flushIdle();t.mock.timers.tick(250);await flushIdle();
  assert.equal(f.jobs.length,4,'a shown frame restores the budget');
  for(const answer of [serverUnavailableIdle(503),serverUnavailableIdle(503)]){f.jobs.at(-1).reject(answer);await flushIdle();t.mock.timers.tick(1000);await flushIdle();}
  assert.equal(f.jobs.length,5,'two more attempts, then the failure stands');
  await assert.rejects(createLocalPresentation({dealerId:'nora',idleServerRetryMs:[0,0,0,0,0]}),/Invalid idle retry policy/);
});
for(const [status,retryable] of [[404,false],[500,true]])test(`a ${status} on the own idle is not read again`,async t=>{
  const f=await controllerFixture(t,{dealerId:'nora',ownIdle:{id:'own',fileName:'own.mp4',sha256:'a'.repeat(64)}});
  t.mock.timers.enable({apis:['setTimeout']});
  f.controller.start();await flushIdle();
  f.jobs[0].reject(Object.assign(new Error('Local film unavailable'),{code:'local_film_unavailable',status,retryable}));await flushIdle();
  t.mock.timers.tick(5000);await flushIdle();assert.equal(f.jobs.length,1);
});

test('only a fully completed own idle restores the stall retry budget',async t=>{
  const f=await idleRetryFixture(t);t.mock.timers.enable({apis:['setTimeout']});
  f.controller.start();await flushIdle();f.jobs[0].reject(stalledIdle());await flushIdle();
  t.mock.timers.tick(500);await flushIdle();f.jobs[1].options.onReceipt({state:'presented'});
  f.jobs[1].resolve({completed:true});await flushIdle();assert.equal(f.jobs.length,3);
  f.jobs[2].reject(stalledIdle());await flushIdle();t.mock.timers.tick(500);await flushIdle();
  assert.equal(f.jobs.length,4);assert.deepEqual(f.jobs[3].take,f.jobs[0].take);
});

for(const kind of ['deal','speech'])test('a stalled '+kind+' never replays a different standard film or claims completion',async t=>{
  const f=await controllerFixture(t,{standardVideo:{id:'other-standard',fileName:'other.mp4',sha256:'a'.repeat(64)}});
  t.mock.timers.enable({apis:['setTimeout']});
  f.controller.state(kind==='speech'?{speech:true}:{action:true});
  let completed=0;const result=f.controller.present(kind==='speech'?{type:'speak',line:'win'}:source,{onPresented:()=>completed++});
  await flushIdle();f.jobs[0].reject(stalledIdle());await flushIdle();
  assert.equal(f.jobs.length,1);assert.equal(await result,false);assert.equal(completed,0);
  t.mock.timers.tick(10000);await flushIdle();assert.equal(f.jobs.length,1);
  assert.equal(f.receipts.some(row=>row.state==='end'),false);
});

test('own idle retries the exact clip once and only a new owner frame clears the warning and opens speech',async t=>{
  const f=await idleRetryFixture(t);t.mock.timers.enable({apis:['setTimeout']});
  f.controller.start();await flushIdle();f.jobs[0].reject(missingIdleFrame());await flushIdle();
  assert.match(f.status.textContent,/without a presented frame/);assert.equal(f.proofs,0);
  t.mock.timers.tick(499);await flushIdle();assert.equal(f.jobs.length,1);
  t.mock.timers.tick(1);await flushIdle();assert.equal(f.jobs.length,2);
  assert.deepEqual(f.jobs[1].take,f.jobs[0].take);
  f.jobs[0].options.onReceipt({state:'presented'});f.jobs[1].options.onReceipt({state:'start'});
  assert.match(f.status.textContent,/without a presented frame/);assert.equal(f.proofs,0);
  f.jobs[1].options.onReceipt({state:'presented'});assert.equal(f.status.textContent,'');assert.equal(f.proofs,1);
  f.jobs[1].resolve();await flushIdle();assert.equal(f.jobs.length,3);
  f.jobs[2].reject(missingIdleFrame());await flushIdle();t.mock.timers.tick(500);await flushIdle();
  assert.equal(f.jobs.length,4,'A truly recovered loop has a fresh retry budget.');
});

test('own idle stops after a second missing frame and does not spin or open speech',async t=>{
  const f=await idleRetryFixture(t);t.mock.timers.enable({apis:['setTimeout']});
  f.controller.start();await flushIdle();f.jobs[0].reject(missingIdleFrame());await flushIdle();
  t.mock.timers.tick(500);await flushIdle();f.jobs[1].reject(missingIdleFrame());await flushIdle();
  t.mock.timers.tick(10000);await flushIdle();
  assert.equal(f.jobs.length,2);assert.equal(f.proofs,0);assert.match(f.status.textContent,/without a presented frame/);
});

for(const failure of [missingIdleFrame,stalledIdle])test('own idle recovery rechecks the frozen package on '+failure().code,async t=>{
  const f=await controllerFixture(t,{dealerId:'dragan',ownIdle:{id:'bound',fileName:'breath.mp4',sha256:'b'.repeat(64)},entry:{operator:'swedish-games',roomId:'dragan-room',packageRevision:3}});
  t.mock.timers.enable({apis:['setTimeout']});
  f.controller.start();await flushIdle();f.jobs[0].reject(failure());await flushIdle();
  f.setConfigStatus(409);t.mock.timers.tick(500);await flushIdle();
  assert.equal(f.jobs.length,1);assert.equal(f.proofs,0);assert.match(f.status.textContent,/Ladda om spelet/);
  const requests=f.requests.length;t.mock.timers.tick(10000);await flushIdle();
  assert.equal(f.requests.length,requests);assert.equal(f.jobs.length,1);
});

for(const failure of [missingIdleFrame,stalledIdle])for(const boundary of ['action','speech','hidden','close'])test('pending '+failure().code+' recovery is cancelled by '+boundary,async t=>{
  const f=await idleRetryFixture(t);t.mock.timers.enable({apis:['setTimeout']});
  f.controller.start();await flushIdle();f.jobs[0].reject(failure());await flushIdle();
  if(boundary==='hidden')f.setHidden(true);
  else if(boundary==='close')f.controller.close();
  else f.controller.state({[boundary]:true});
  t.mock.timers.tick(10000);await flushIdle();f.jobs[0].options.onReceipt({state:'presented'});
  assert.equal(f.jobs.length,1);assert.equal(f.proofs,0);
});

test('composed output follows every presented source frame before the receipt without changing card time',async t=>{
  const {media,host}=filmFixture(t),owner=new AbortController(),events=[];
  const result=playLocalFilm({host,src:'/own-exact',signal:owner.signal,
    renderFrame:(source,metadata)=>{assert.equal(source,media[0]);events.push(['picture',metadata.mediaTime]);return true;},
    onFrame:time=>events.push(['card',time]),onReceipt:row=>events.push(['receipt',row.state])});
  media[0].emit('playing');media[0].frame(0);media[0].frame(31/24);
  assert.equal(media[0].style.visibility,'hidden');
  assert.deepEqual(events,[['receipt','start'],['picture',0],['receipt','presented'],['card',0],['picture',31/24],['card',31/24]]);
  owner.abort();await assert.rejects(result,{name:'AbortError'});assert.equal(media[0].frames.size,0);
});

test('published Linnea repeats her frozen silent idle, checks the exact package before cached playback and stops on 409',async t=>{
  const ownIdle={id:'linnea-frozen',fileName:'Linneas Grundloop',sha256:'c'.repeat(64),src:'/api/presentation/registered-idle/north/room-linnea/7/linnea',compositing:{mode:'green-screen',threshold:.23,softness:.15,despill:0}};
  const f=await controllerFixture(t,{dealerId:'linnea',ownIdle,entry:{operator:'north',roomId:'room-linnea',packageRevision:7}});
  f.controller.start();await new Promise(resolve=>setImmediate(resolve));assert.equal(f.jobs.length,1);
  assert.deepEqual(f.jobs[0].take.media,{src:ownIdle.src,sha256:ownIdle.sha256});assert.equal(f.jobs[0].options.muted,true);
  f.jobs[0].options.onReceipt({state:'presented'});f.jobs[0].resolve({completed:true});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.jobs.length,2);assert.equal(f.jobs[1].options.muted,true);assert.equal(f.proofs,1);
  for(const request of f.requests){const url=new URL(request.url,'https://game.invalid');assert.equal(url.pathname,'/api/presentation/config');assert.deepEqual(Object.fromEntries(url.searchParams),{operatorSlug:'north',roomId:'room-linnea',packageRevision:'7',dealerId:'linnea'});assert.equal(request.options.cache,'no-store');}
  assert.equal(f.requests.length,3,'configuration plus two distinct per-play authority reads');
  f.setConfigStatus(409);f.jobs[1].resolve({completed:true});await new Promise(resolve=>setImmediate(resolve));assert.equal(f.jobs.length,2);
  assert.match(f.status.textContent,/Ladda om spelet/);const reload=f.elements.find(element=>element.textContent==='Ladda om');assert.equal(typeof reload.onclick,'function');
  const before=f.requests.length;assert.equal(await f.controller.present(source),false);f.controller.start();f.controller.state({action:false});await new Promise(resolve=>setImmediate(resolve));assert.equal(f.requests.length,before);assert.equal(f.jobs.length,2);
});

test('Linnea with empty exact positions forwards only her package context without claiming film playback',async t=>{
  const f=await controllerFixture(t,{dealerId:'linnea',entry:{operator:'north',roomId:'room-linnea',packageRevision:7},missingPosition:true});
  assert.equal(await f.controller.present(source),false);assert.equal(f.jobs.length,0);
  const payload=JSON.parse(f.requests.find(request=>request.url==='/api/presentation/select').options.body);
  assert.deepEqual(payload.presentationContext,{operatorSlug:'north',roomId:'room-linnea',packageRevision:7,dealerId:'linnea'});
  assert.deepEqual(payload.event,source);assert.equal(payload.context,undefined);
  assert.equal(f.receipts.find(receipt=>receipt.state==='skipped').renderer,'none');assert.equal(f.receipts.some(receipt=>receipt.state==='end'),false);
});

test('a separately saved Linnea skips each empty exact position and preserves server-owned hidden and visible cards',async()=>{
  const project=addDealer(createSeedProject(),'linnea','Linnea'),inventory=await loadVideoRegistry();
  const events=Array.from({length:7},(_,box)=>({...source,box,shoeDraw:box+1,clip:{action:box<2?'deal-left':box<5?'deal-centre':'deal-right'}}));
  for(const faceDown of [false,true])events.push({type:'deal',to:'dealer',box:null,handIndex:null,shoeDraw:events.length+1,faceDown,card:faceDown?null:{r:'Q',s:'♥'},clip:{action:'deal-dealer'}});
  const handler=createPresentationApi({db:{prepare:()=>({get:async()=>({version:2,payload:JSON.stringify(events)})})},env:{},store:{load:async()=>project},registryLoader:async()=>inventory});
  for(const event of events){const response=await presentationFixtureRequest(handler,'linnea-fixture',{dealerId:'linnea',version:2,mode:'off',event:{...event,card:{r:'A',s:'♣'}}});assert.equal(response.status,200,JSON.stringify(response.body));assert.equal(response.body.video,null);assert.equal(response.body.standard,null);assert.equal(response.body.decision.media.reason,'position_clip_missing');assert.deepEqual(response.body.decision.sourceEvent,event);}
});

test('a stale committed card does not claim a package change, while an exact package conflict latches until reload',async t=>{
  const f=await controllerFixture(t,{dealerId:'linnea',entry:{operator:'north',roomId:'room-linnea',packageRevision:7}}),fetchConfig=globalThis.fetch;
  let code=null,requests=0;
  globalThis.fetch=async(url,options)=>url==='/api/presentation/select'?(requests++,Response.json({error:'Stale presentation',...(code?{code}: {})},{status:409})):fetchConfig(url,options);
  assert.equal(await f.controller.present(source),false);assert.equal(f.status.textContent,'Filmen kunde inte spelas.');assert.doesNotMatch(f.status.textContent,/paketet har ändrats/);
  assert.equal(f.receipts.at(-1).reason,'Inget verifierat klipp för instruktionen');
  code='studio_presentation_idle_package_changed';assert.equal(await f.controller.present(source),false);assert.match(f.status.textContent,/Ladda om spelet/);
  assert.equal(await f.controller.present(source),false);assert.equal(requests,2);
});

test('frozen event selection uses only the published own-dealer snapshot and committed card, with exact scoped URLs', async () => {
  const project = addDealer(createSeedProject(), 'linnea', 'Linnea');
  for (const line of project.lines) for (const variant of line.variants) variant.videoGenerationId = null;
  const id='00000000-0000-4000-8000-000000000093';
  project.lines.find(row=>row.dealerId==='linnea'&&row.eventId==='deal.player.centre').variants[0].videoGenerationId=id;
  const record={id,dealer:'linnea',fileName:'own-box3.mp4',sha256:'e'.repeat(64),available:true,
    classification:{dealerId:'linnea',eventId:'deal.player.centre',kind:'action',role:'standard',situation:'box3',playback:'once',label:'Linnea box3',notes:''}};
  const context={operatorSlug:'north',roomId:'room-linnea',packageRevision:9,dealerId:'linnea'};
  const frozen={project,inventory:{videos:[record],families:[]},projectRevision:'frozen-events',configurationSource:'operator-package-v3',
    lane:{openclaw:{idle:'off',deal:'random',reveal:'off',speak:'off',probe:'off'}}};
  let reads=0;const selectedModes=[];
  const handler=createPresentationApi({env:{},db:{prepare:()=>({get:async()=>({version:2,payload:JSON.stringify([source])})})},
    store:{load:async()=>{throw Error('live Studio must not be read');}},registryLoader:async()=>{throw Error('live inventory must not be read');},
    select:async(body,options)=>{selectedModes.push(body.mode);return selectPresentation(body,options);},
    frozenDealerContext:{resolve:async supplied=>{assert.deepEqual(supplied,context);reads++;return frozen;},
      publicVideo:(_frozen,mediaId)=>mediaId===id?{id,sha256:record.sha256,fileName:record.fileName,src:'/api/presentation/registered-video/north/room-linnea/9/linnea/'+id}:null}});
  const response=await presentationFixtureRequest(handler,'isolated-player',{dealerId:'linnea',version:2,mode:'off',
    event:{...source,card:{r:'K',s:'♦'}},presentationContext:context});
  assert.equal(response.status,200,JSON.stringify(response.body));
  assert.deepEqual(response.body.decision.sourceEvent,source);
  assert.equal(response.body.video.id,id);assert.equal(response.body.standard.id,id);
  assert.match(response.body.video.src,/registered-video\/north\/room-linnea\/9\/linnea\//);
  assert.equal(response.body.configurationSource,'operator-package-v3');assert.equal(reads,2);
  assert.deepEqual(selectedModes,['random','off'],'the saved composition deal mode overrides the request mode, with the exact standard as fallback');
  const absent=await presentationFixtureRequest(handler,'isolated-player',{dealerId:'linnea',version:2,mode:'off',
    event:{type:'speak',line:'goodluck'},presentationContext:context});
  assert.equal(absent.status,200);assert.equal(absent.body.video,null);assert.equal(absent.body.standard,null);
  assert.equal(absent.body.decision.media.reason,'frozen_clip_missing');
});

test('published selection modes come from the composition lane and fail closed without one', async () => {
  const { publishedSelectionMode } = await import('../../../services/game/shared-room/shared-room-presentation-selection.mjs');
  const lane = { openclaw: { idle: 'rules', deal: 'random', reveal: 'off', speak: 'active', probe: 'off' } };
  assert.equal(publishedSelectionMode(lane, { type: 'deal' }, 'active'), 'random');
  assert.equal(publishedSelectionMode(lane, { type: 'speak' }, 'off'), 'active');
  assert.equal(publishedSelectionMode(lane, { type: 'reveal' }, 'active'), 'off');
  assert.equal(publishedSelectionMode(lane, { type: 'turn' }, 'active'), 'rules', 'turn and settle are idle conditions');
  assert.equal(publishedSelectionMode({ openclaw: { deal: 'bogus' } }, { type: 'deal' }, 'active'), 'active', 'the caller decides the fallback');
  assert.equal(publishedSelectionMode({ openclaw: { deal: 'bogus' } }, { type: 'deal' }), 'off');
  assert.equal(publishedSelectionMode(undefined, { type: 'deal' }), 'off');
  assert.equal(publishedSelectionMode(null, { type: 'idle' }), 'off');
});

test('idle advice for a published room is refused when the composition keeps OpenClaw off for idle', async () => {
  const project = addDealer(directorProject(), 'linnea', 'Linnea');
  const context = { operatorSlug: 'north', roomId: 'room-linnea', packageRevision: 7, dealerId: 'linnea' };
  let advised = 0;
  const handler = createPresentationApi({ env: {}, store: { load: async () => { throw Error('live Studio must not be read'); } },
    registryLoader: async () => { advised++; return { videos: [], families: [] }; },
    frozenDealerContext: { resolve: async () => ({ project, inventory: { videos: [], families: [] }, idleInventory: { videos: [], families: [] }, context,
      projectRevision: 'frozen-idle', configurationSource: 'operator-package-v3', lane: { openclaw: { idle: 'off', deal: 'active', reveal: 'off', speak: 'off', probe: 'off' } } }), publicVideo: () => null } });
  const response = await presentationFixtureRequest(handler, 'fixture', { requestId: 'advice-1', dealerId: 'linnea', mode: 'active', version: 2, project: {},
    sourceRef: {}, observedChat: {}, presentationContext: context }, '/api/presentation/idle-advice');
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.deepEqual(response.body, { videoId: null, provider: 'idle_openclaw_off', projectRevision: 'frozen-idle' });
  assert.equal(advised, 0, 'no adviser or registry work for a room that keeps OpenClaw off');
});

test('an own dealer with only idle resumes that same film behind a missing card-position animation', async t=>{
  const ownIdle={id:'own-idle',fileName:'Linnea',sha256:'f'.repeat(64),src:'/frozen-idle'};
  const f=await controllerFixture(t,{dealerId:'linnea',ownIdle,missingPosition:true});
  f.controller.start();assert.equal(f.jobs.length,1);
  f.controller.state({action:true});assert.equal(f.jobs[0].options.signal.aborted,true);
  assert.equal(await f.controller.present(source),false);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.jobs.length,2);assert.equal(f.jobs[1].take.media.src,ownIdle.src);assert.equal(f.jobs[1].options.muted,true);
  f.jobs[1].resolve();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.jobs.length,3,'own idle continues even while the 2D card action is in progress');
  f.controller.state({action:false});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.jobs[2].options.signal.aborted,true);
  assert.equal(f.jobs[3].take.media.src,ownIdle.src);
});

test('published own idle policy uses the same automatic scheduler, returns to base and interrupts on a game action', async t => {
  let now=0;t.mock.method(performance,'now',()=>now);
  const base='00000000-0000-4000-8000-000000000081', alt='00000000-0000-4000-8000-000000000082', familyId='linnea/idle.ready/ready';
  const idlePolicy={schemaVersion:1,familyId,base:[{videoId:base,weight:100,durationMs:1000}],
    variants:[{videoId:alt,durationMs:1000,use:'automatic',automatic:{averageEveryMs:5000,jitterMs:0,cooldownMs:5000,maxPerMinute:12}}]};
  const videos=[base,alt].map((id,i)=>({id,dealer:'linnea',familyId,role:i?'variant':'standard',available:true,fileName:id+'.mp4',sha256:(i?'b':'a').repeat(64),src:'/frozen/'+id}));
  const customInventory={videos,families:[{id:familyId,dealerId:'linnea',playbackType:'idle-pool',standardIds:[base],variantIds:[alt]}]};
  const green={mode:'green-screen',threshold:.23,softness:.15,despill:0},alpha={mode:'alpha'},compositionCalls=[];
  for(const video of videos)video.classification={compositing:green};videos[0].compositing=alpha;
  const f=await controllerFixture(t,{dealerId:'linnea',ownIdle:videos[0],idlePolicy,customInventory,
    composition:{prepareClip:async value=>compositionCalls.push(value),hold(){},renderFrame(){return true;}}});
  f.controller.start();await new Promise(resolve=>setImmediate(resolve));assert.equal(f.jobs[0].take.media.src,videos[0].src);
  f.jobs[0].options.onReceipt({state:'start'});f.jobs[0].options.onReceipt({state:'presented'});
  now=6000;f.jobs[0].resolve();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.jobs[1].take.media.src,videos[1].src);
  f.jobs[1].options.onReceipt({state:'start'});f.jobs[1].options.onReceipt({state:'presented'});
  f.jobs[1].resolve();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.jobs[2].take.media.src,videos[0].src);
  assert.deepEqual(compositionCalls,[alpha,green,alpha],'raw local metadata and frozen top-level settings share the compositor');
  f.controller.state({action:true});assert.equal(f.jobs[2].options.signal.aborted,true);
});

test('server chat reaction uses the frozen hash; without a prepared idle element it waits for the idle boundary',async t=>{
  const base='00000000-0000-4000-8000-000000000083',alt='00000000-0000-4000-8000-000000000084',familyId='linnea/idle.ready/ready';
  const idlePolicy={schemaVersion:1,familyId,base:[{videoId:base,weight:100,durationMs:1000}],
    variants:[{videoId:alt,durationMs:1000,use:'openclaw',description:'Nickar vid en vänlig hälsning.',automatic:null}]};
  const videos=[base,alt].map((id,i)=>({id,dealer:'linnea',familyId,role:i?'variant':'standard',available:true,fileName:id+'.mp4',sha256:(i?'d':'c').repeat(64),src:'/frozen/'+id}));
  const customInventory={videos,families:[{id:familyId,dealerId:'linnea',playbackType:'idle-pool',standardIds:[base],variantIds:[alt]}]};
  const f=await controllerFixture(t,{dealerId:'linnea',ownIdle:videos[0],idlePolicy,customInventory,openclaw:{idle:'active'},
    entry:{operator:'north',roomId:'room-a',packageRevision:7}});
  f.controller.start();await new Promise(resolve=>setImmediate(resolve));
  const value={requestId:'q-'+'a'.repeat(24),videoId:alt,sha256:videos[1].sha256,expiresAt:Date.now()+20000};
  assert.equal(f.controller.offerChatReaction({...value,sha256:'e'.repeat(64)}),false,'changed bytes do not inherit permission');
  assert.equal(f.controller.offerChatReaction(value),true);assert.equal(f.jobs.length,1,'the base finishes first');
  f.jobs[0].options.onReceipt({state:'start'});f.jobs[0].options.onReceipt({state:'presented'});
  f.jobs[0].resolve();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.jobs[1].take.media.src,videos[1].src);
  f.controller.state({action:true});assert.equal(f.jobs[1].options.signal.aborted,true);
  assert.equal(f.controller.offerChatReaction({...value,requestId:'q-'+'b'.repeat(24)}),false,'a game action blocks advice');
});

test('own OpenClaw idle advice forwards the exact package context and plays only an offered frozen variant',async t=>{
  const base='00000000-0000-4000-8000-000000000083',alt='00000000-0000-4000-8000-000000000084',familyId='linnea/idle.ready/ready';
  const idlePolicy={schemaVersion:1,familyId,base:[{videoId:base,weight:100,durationMs:1000}],
    variants:[{videoId:alt,durationMs:1000,use:'openclaw',automatic:null}]};
  const videos=[base,alt].map((id,i)=>({id,dealer:'linnea',familyId,role:i?'variant':'standard',available:true,fileName:id+'.mp4',sha256:(i?'d':'c').repeat(64),src:'/frozen/'+id}));
  const customInventory={videos,families:[{id:familyId,dealerId:'linnea',playbackType:'idle-pool',standardIds:[base],variantIds:[alt]}]};
  // A published room takes OpenClaw idle advice from the composition's saved idle mode, never from a client default.
  const f=await controllerFixture(t,{dealerId:'linnea',ownIdle:videos[0],idlePolicy,customInventory,defaultMode:'off',
    openclaw:{idle:'active',deal:'off',reveal:'off',speak:'off',probe:'off'},
    entry:{operator:'north',roomId:'room-linnea',packageRevision:7}});
  const original=globalThis.fetch;let adviceBody;
  globalThis.fetch=async(url,options)=>url==='/api/presentation/idle-advice'
    ? (adviceBody=JSON.parse(options.body),Response.json({videoId:alt})):original(url,options);
  f.controller.start();await new Promise(resolve=>setImmediate(resolve));
  f.jobs[0].options.onReceipt({state:'start'});f.jobs[0].options.onReceipt({state:'presented'});
  await f.controller.observeChat('Hej Linnea');
  assert.deepEqual(adviceBody.presentationContext,{operatorSlug:'north',roomId:'room-linnea',packageRevision:7,dealerId:'linnea'});
  f.jobs[0].resolve();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.jobs[1].take.media.src,videos[1].src);assert.equal(f.jobs[1].options.muted,true);
});

test('chat in OpenClaw mode sends no idle advice request when no idle clip is marked OpenClaw',async t=>{
  const base='00000000-0000-4000-8000-000000000085',alt='00000000-0000-4000-8000-000000000086',familyId='linnea/idle.ready/ready';
  const idlePolicy={schemaVersion:1,familyId,base:[{videoId:base,weight:100,durationMs:1000}],
    variants:[{videoId:alt,durationMs:1000,use:'rules',automatic:null}]};
  const videos=[base,alt].map((id,i)=>({id,dealer:'linnea',familyId,role:i?'variant':'standard',available:true,fileName:id+'.mp4',sha256:(i?'d':'c').repeat(64),src:'/frozen/'+id}));
  const customInventory={videos,families:[{id:familyId,dealerId:'linnea',playbackType:'idle-pool',standardIds:[base],variantIds:[alt]}]};
  const f=await controllerFixture(t,{dealerId:'linnea',ownIdle:videos[0],idlePolicy,customInventory,defaultMode:'off',
    openclaw:{idle:'active',deal:'off',reveal:'off',speak:'off',probe:'off'},
    entry:{operator:'north',roomId:'room-linnea',packageRevision:7}});
  const original=globalThis.fetch;let advice=0;
  globalThis.fetch=async(url,options)=>url==='/api/presentation/idle-advice'?(advice++,Response.json({videoId:null})):original(url,options);
  f.controller.start();await new Promise(resolve=>setImmediate(resolve));
  await f.controller.observeChat('Hej Linnea');
  assert.equal(advice,0,'no candidates: nothing to ask and nothing to wait for');
  globalThis.fetch=original;f.jobs[0].resolve();
});


test('published own idle policy stops and offers reload after the package changes',async t=>{
  const id='00000000-0000-4000-8000-000000000093',familyId='linnea/idle.ready/ready';
  const idlePolicy={schemaVersion:1,familyId,base:[{videoId:id,weight:100,durationMs:1000}],variants:[]};
  const ownIdle={id,dealer:'linnea',familyId,role:'standard',available:true,fileName:id+'.mp4',sha256:'c'.repeat(64),src:'/frozen/'+id};
  const customInventory={videos:[ownIdle],families:[{id:familyId,dealerId:'linnea',playbackType:'idle-pool',standardIds:[id],variantIds:[]}]};
  const f=await controllerFixture(t,{dealerId:'linnea',ownIdle,idlePolicy,customInventory,entry:{operator:'north',roomId:'room-linnea',packageRevision:7}});
  f.controller.start();await new Promise(resolve=>setImmediate(resolve));assert.equal(f.jobs.length,1);
  f.jobs[0].options.onReceipt({state:'start'});f.jobs[0].options.onReceipt({state:'presented'});
  f.setConfigStatus(409);f.jobs[0].resolve();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.jobs.length,1);assert.match(f.status.textContent,/Ladda om spelet/);
  const before=f.requests.length;f.controller.start();f.controller.state({action:false});
  assert.equal(await f.controller.present(source),false);await new Promise(resolve=>setImmediate(resolve));assert.equal(f.requests.length,before);
});

test('own idle advice binds cached decisions and director rereads to each current frozen room',async()=>{
  const project=addDealer(createSeedProject(),'linnea','Linnea'),at=new Date().toISOString();
  const base='00000000-0000-4000-8000-000000000094',alt='00000000-0000-4000-8000-000000000095',familyId='linnea/idle.ready/ready';
  project.lines.find(line=>line.dealerId==='linnea'&&line.eventId==='idle.ready').variants[0].videoGenerationId=base;
  project.dealerIdlePolicies=[{dealerId:'linnea',policy:{schemaVersion:1,familyId,base:[{videoId:base,weight:100,durationMs:1000}],variants:[{videoId:alt,durationMs:1000,use:'openclaw',automatic:null}]}}];
  const idleInventory={videos:[base,alt].map((id,i)=>({id,dealer:'linnea',familyId,role:i?'variant':'standard',available:true,fileName:id+'.webm',sha256:'a'.repeat(64)})),
    families:[{id:familyId,dealerId:'linnea',eventId:'idle.ready',situation:'ready',playbackType:'idle-pool',standardIds:[base],variantIds:[alt]}]};
  let calls=0,reads=0,revoked=false;
  const handler=createPresentationApi({env:{CROUPIER_PRESENTATION_DIRECTOR_URL:'https://own-qa.invalid',CROUPIER_PRESENTATION_DIRECTOR_TOKEN:'fixture-token'},
    store:{load:async()=>{throw Error('live project must not be read');}},registryLoader:async()=>{throw Error('live registry must not be read');},
    frozenDealerContext:{resolve:async context=>{reads++;if(revoked)throw Object.assign(Error('republished'),{statusCode:409,code:'studio_presentation_idle_package_changed'});
      return {project:structuredClone(project),context,idleInventory,configurationSource:'operator-package-v3',lane:{openclaw:{idle:'active',deal:'off',reveal:'off',speak:'off',probe:'off'}}};}},
    directorFetchFactory:async context=>{
      assert.deepEqual(await context.readProject(),context.project);
      const owned=async (_url,options)=>{calls++;const projected=JSON.parse(options.body);
        return Response.json({advice:{requestId:projected.input.requestId,catalogRevision:projected.catalog.revision,variantId:null},
          provider:{status:'responded',contextContractVersion:2,observedChatMessages:projected.input.context.observedChat.messages.length}});};
      owned.cacheScope='e'.repeat(64);return owned;
    }});
  const payload={requestId:'same-frozen-advice',dealerId:'linnea',mode:'active',
    sourceRef:{kind:'renderer-idle',channel:'same-channel',revision:1,messageId:'same-message',at},
    observedChat:{source:'native-observation',before:at,messages:[{role:'user',text:'Hello',at}]}};
  const request=room=>presentationFixtureRequest(handler,'one',{...payload,presentationContext:{operatorSlug:'north',roomId:room,packageRevision:7,dealerId:'linnea'}},'/api/presentation/idle-advice');
  assert.equal((await request('room-one')).body.provider,'responded');
  assert.equal((await request('room-two')).body.provider,'responded');assert.equal(calls,2);
  assert.equal((await request('room-one')).status,200);assert.equal(calls,2);assert.equal(reads,6);
  revoked=true;assert.equal((await request('room-one')).status,409);assert.equal(calls,2);
});

test('frozen events use owned Director transport and revalidate the package after selection',async()=>{
  const project=addDealer(directorProject(),'linnea','Linnea');
  const context={operatorSlug:'north',roomId:'room-linnea',packageRevision:7,dealerId:'linnea'};
  const owned=async()=>Response.json({});
  for(const phase of ['valid','revoked-owner','republished']){
    let valid=true,selected=0,readbacks=0;
    const handler=createPresentationApi({env:{},db:{prepare:()=>({get:async()=>({version:2,payload:JSON.stringify([source])})})},
      store:{load:async()=>assert.fail('live policy forbidden')},registryLoader:async()=>assert.fail('live media forbidden'),
      frozenDealerContext:{resolve:async supplied=>{assert.deepEqual(supplied,context);
        if(!valid)throw Object.assign(Error('package changed'),{statusCode:409,code:'studio_presentation_idle_package_changed'});
        return {project,inventory:{videos:[],families:[]},context,projectRevision:'frozen',configurationSource:'operator-package-v3'};},publicVideo:()=>null},
      directorFetchFactory:async args=>{assert.equal(args.playerId,'fixture');assert.equal(args.signal.aborted,false);
        if(phase==='revoked-owner')throw Object.assign(Error('owner revoked'),{statusCode:401});
        assert.deepEqual(await args.readProject(),project);readbacks++;return owned;},
      select:async(body,options)=>{selected++;assert.equal(options.fetchImpl,owned);assert.deepEqual(body.sourceEvent,source);
        if(phase==='republished')valid=false;
        return {videoGenerationId:null,decision:{requestId:body.requestId,sourceEvent:body.sourceEvent}};}});
    const response=await presentationFixtureRequest(handler,'fixture',{dealerId:'linnea',mode:'active',version:2,event:source,presentationContext:context});
    assert.equal(response.status,phase==='valid'?200:phase==='revoked-owner'?401:409);
    assert.equal(selected,phase==='revoked-owner'?0:1);assert.equal(readbacks,phase==='revoked-owner'?0:1);
  }
});

// K04 F1 (staging 28 Oct 2026): select, the configuration again and the download ran in series before
// every clip. The select call is the package check for the clip it chooses (the server resolves the
// frozen context after selecting; a shared room checks its committed receipt), so the film no longer
// reads the configuration a second time. A package change still stops the clip before any film.
test('a frozen event checks package authority in its selection, even when its video could be cached, without a second configuration read',async t=>{
  const f=await controllerFixture(t,{dealerId:'linnea',entry:{operator:'north',roomId:'room-linnea',packageRevision:7}}),fetchConfig=globalThis.fetch;
  const before=f.requests.length;
  const played=f.controller.present(source);await settle();
  assert.deepEqual(f.requests.slice(before).map(request=>request.url),['/api/presentation/select'],'no configuration read between selection and film');
  assert.equal(f.jobs.length,1);f.jobs[0].resolve();assert.equal(await played,true);
  globalThis.fetch=async(url,options)=>url==='/api/presentation/select'?Response.json({error:'Package changed',code:'studio_presentation_idle_package_changed'},{status:409}):fetchConfig(url,options);
  assert.equal(await f.controller.present(source),false);assert.equal(f.jobs.length,1);
  assert.match(f.status.textContent,/Ladda om spelet/);
});

test('an idle film still reads the frozen package before every play while selected clips rely on their selection',async t=>{
  const ownIdle={id:'linnea-frozen',fileName:'Linneas Grundloop',sha256:'c'.repeat(64),src:'/api/presentation/registered-idle/north/room-linnea/7/linnea'};
  const f=await controllerFixture(t,{dealerId:'linnea',ownIdle,entry:{operator:'north',roomId:'room-linnea',packageRevision:7}});
  const paths=()=>f.requests.map(request=>new URL(request.url,'https://game.invalid').pathname);
  f.controller.start();await settle();assert.deepEqual(paths(),['/api/presentation/config','/api/presentation/config'],'startup plus the idle play');
  f.controller.state({action:true});const played=f.controller.present(source);await settle();
  assert.deepEqual(paths().slice(2),['/api/presentation/select']);f.jobs.at(-1).resolve();assert.equal(await played,true);
  f.controller.state({action:false});await settle();
  assert.deepEqual(paths().slice(3),['/api/presentation/config'],'the next idle play reads the package again');
});

test('saved idle rules cross the API with committed event and exact package ownership',async()=>{
  const project=addDealer(directorProject(),'linnea','Linnea'),base='00000000-0000-4000-8000-000000000097',alt='00000000-0000-4000-8000-000000000098';
  const line=project.lines.find(row=>row.dealerId==='linnea'&&row.eventId==='idle.ready');
  line.variants[0].videoGenerationId=base;
  line.variants.push({...structuredClone(line.variants[0]),id:'linnea.idle.ready.rule',videoGenerationId:alt,priority:50,triggerIds:['fixture.box3'],selection:{rules:true,model:false,random:false}});
  project.triggers.push({id:'fixture.box3',label:'Plats tre',category:'deterministic',path:'event.box',op:'eq',value:3});
  project.dealerIdlePolicies=[{dealerId:'linnea',policy:{schemaVersion:1,familyId:'linnea/idle.ready/ready',base:[{videoId:base,weight:100,durationMs:1000}],variants:[{videoId:alt,durationMs:1000,use:'rules',automatic:null}]}}];
  const inventory={families:[],videos:[base,alt].map((id,i)=>({id,dealer:'linnea',available:true,sha256:'a'.repeat(64),fileName:id+'.mp4',
    classification:{dealerId:'linnea',eventId:'idle.ready',kind:'idle',role:i?'alternative':'standard',situation:'',label:'Egen',notes:''}}))};
  const context={operatorSlug:'north',roomId:'room-linnea',packageRevision:7,dealerId:'linnea'};
  let published=source;
  const handler=createPresentationApi({env:{},db:{prepare:()=>({get:async()=>({version:2,payload:JSON.stringify([source])})})},
    frozenDealerContext:{resolve:async()=>({project,inventory,context,configurationSource:'operator-package-v3',lane:{openclaw:{idle:'rules',deal:'off',reveal:'off',speak:'off',probe:'off'}}}),publicVideo:()=>null}});
  const response=await presentationFixtureRequest(handler,'fixture',{dealerId:'linnea',mode:'rules',version:2,event:source,presentationContext:context});
  assert.equal(response.status,200,JSON.stringify(response.body));assert.equal(response.body.idleRule.videoId,alt);
  assert.equal(response.body.idleRule.requestId,response.body.decision.requestId);assert.equal(response.body.idleRule.version,2);
  assert.deepEqual(response.body.idleRule.presentationContext,context);
  assert.ok(Date.parse(response.body.idleRule.expiresAt)>Date.now());
  for(const frozen of [false,true])for(const type of ['turn','settle']){
    published=type==='turn'?{type,box:3,handIndex:1,legalActions:['stand']}
      :{type,dealerTotal:19,dealerBlackjack:false,hands:[{box:3,outcome:'win'}]};
    Object.assign(project.triggers.find(row=>row.id==='fixture.box3'),type==='turn'
      ?{path:'event.box',op:'eq',value:3}:{path:'event.hands.outcome',op:'includes',value:'win'});
    const api=createPresentationApi({env:{},store:{load:async()=>project},registryLoader:async()=>inventory,
      db:{prepare:()=>({get:async()=>({version:2,payload:JSON.stringify([published])})})},
      ...(frozen?{frozenDealerContext:{resolve:async()=>({project,inventory,context,configurationSource:'operator-package-v3',lane:{openclaw:{idle:'rules',deal:'off',reveal:'off',speak:'off',probe:'off'}}}),publicVideo:()=>null}}:{})});
    const body={dealerId:'linnea',mode:'rules',version:2,event:{...published,dealerTotal:99,hands:[{box:3,outcome:'lose'}]},...(frozen?{presentationContext:context}:{})};
    const observed=await presentationFixtureRequest(api,'fixture',body);
    assert.equal(observed.status,200,JSON.stringify(observed.body));assert.equal(observed.body.idleRule.videoId,alt);
    assert.deepEqual(observed.body.decision.sourceEvent,published,'client cannot change the public turn or result');
    assert.equal(observed.body.video,null,'the event is not a second media destination');
    assert.equal((await presentationFixtureRequest(api,'fixture',{...body,version:1})).status,409);
    assert.equal((await presentationFixtureRequest(api,'fixture',{...body,event:{type:type==='turn'?'settle':'turn',box:3,handIndex:1}})).status,409);
  }
});

for(const eventType of ['deal','turn','settle']) for(const cancel of [false,true,'next-round']) for(const collected of [false,true]) for(const delayed of [false,true]) test('own idle rule waits for action and base boundary; '+eventType+' cancelled='+cancel+' collected='+collected+' delayed='+delayed,async t=>{
    const base='00000000-0000-4000-8000-000000000097',alt='00000000-0000-4000-8000-000000000098',familyId='linnea/idle.ready/ready';
    const policy={schemaVersion:1,familyId,base:[{videoId:base,weight:100,durationMs:1000}],variants:[{videoId:alt,durationMs:1000,use:'rules',automatic:null}]};
    const videos=[base,alt].map((id,i)=>({id,dealer:'linnea',available:true,role:i?'variant':'standard',familyId,fileName:id+'.mp4',sha256:'c'.repeat(64),src:'/frozen/'+id}));
    const inventory={videos,families:[{id:familyId,dealerId:'linnea',eventId:'idle.ready',situation:'ready',playbackType:'idle-pool',standardIds:[base],variantIds:[alt]}]};
    const f=await controllerFixture(t,{dealerId:'linnea',ownIdle:videos[0],idlePolicy:policy,customInventory:inventory,missingPosition:true});
    const original=globalThis.fetch;let release,observing;
    const responseReady=delayed&&eventType!=='deal'?new Promise(resolve=>{release=resolve;}):Promise.resolve();
    globalThis.fetch=async(url,options)=>{
      const response=await original(url,options);if(url!=='/api/presentation/select')return response;
      const result=await response.json(),body=JSON.parse(options.body);await responseReady;
      return Response.json({...result,idleRule:{videoId:alt,requestId:result.decision.requestId,mode:'rules',version:body.version,presentationContext:null,expiresAt:new Date(Date.now()+30000).toISOString()}});
    };
    const control=f.elements.find(row=>row.className==='local-presentation-mode');control.value='rules';control.onchange();
    f.controller.state({action:true});
    if(eventType==='deal')assert.equal(await f.controller.present(source),false);
    else {
      const events=[{type:eventType,box:3,handIndex:0}];
      observing=f.controller.observeEvents(events);
      if(!delayed){await observing;const requests=f.requests.length;await f.controller.observeEvents(events);assert.equal(f.requests.length,requests,'one observation per committed event');}
    }
    if(collected){
      if(eventType==='settle'){f.controller.state({action:false});f.controller.state({action:true});}
      f.controller.state({action:true,command:'collect'});f.setVersion(3);
      await f.controller.observeEvents([{type:'speak',line:'placebets'},{type:'idle'}],{command:'collect',previousVersion:2});
    }
    if(cancel===true){control.value='off';control.onchange();}
    if(cancel==='next-round'){f.controller.state({action:true,command:'start'});f.setVersion(4);}
    release?.();await observing;
    f.controller.state({action:false});await new Promise(resolve=>setImmediate(resolve));
    const current=f.jobs.at(-1);assert.equal(current.take.media.src,videos[0].src);
    current.options.onReceipt({state:'start'});current.options.onReceipt({state:'presented'});current.resolve();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.jobs.at(-1).take.media.src,videos[cancel||collected&&eventType!=='settle'||!collected&&eventType==='settle'?0:1].src);
    f.controller.close();globalThis.fetch=original;
});


test('film selection binds card tracking only after clip framing is prepared', async t => {
  const order=[];let release;
  const ready=new Promise(resolve=>{release=resolve;});
  const composition={prepareClip:async()=>{order.push('preparing');await ready;order.push('prepared');},renderFrame:()=>true,hold(){}};
  const f=await controllerFixture(t,{composition});
  const playing=f.controller.present(source,{onSelected:()=>order.push('selected')});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(order,['preparing']);assert.equal(f.jobs.length,0);
  release();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(order,['preparing','prepared','selected']);assert.equal(f.jobs.length,1);
  f.jobs[0].resolve();assert.equal(await playing,true);
});

for(const where of ['video','classification'])test(`a selected clip placement (${where}.sourceFit) reaches the compositor with the presented frame time`, async t => {
  const fit={schemaVersion:1,plane:{width:1080,height:1920,fps:30},lead:1,cuts:[16],fits:[[0.97,17,14],[1,0,0]]};
  const base=(await loadVideoRegistry()).videos.find(video=>video.fileName==='deal_pos4.mp4');
  const selectedVideo=where==='video'?{...base,sourceFit:fit}:{...base,classification:{...base.classification,sourceFit:fit}};
  const prepared=[],frames=[];
  const composition={prepareClip:async(...args)=>{prepared.push(args);},renderFrame:(...args)=>{frames.push(args);return true;},hold(){}};
  const f=await controllerFixture(t,{composition,selectedVideo});
  const playing=f.controller.present(source);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(prepared.at(-1)[2],{kind:'deal',sourceFit:fit});
  const video={videoWidth:1080,videoHeight:1920,currentTime:9};
  assert.equal(f.jobs[0].options.renderFrame(video,{mediaTime:0.533333,presentedFrames:17}),true);
  assert.deepEqual(frames.at(-1),[video,undefined,0.533333],'the frame metadata.mediaTime, not the metadata object or the element clock');
  f.jobs[0].resolve();assert.equal(await playing,true);
});

test('cancelled clip preparation cannot select a track or start media', async t => {
  let release,selected=0;const ready=new Promise(resolve=>{release=resolve;});
  const composition={prepareClip:async()=>ready,renderFrame:()=>true,hold(){}};
  const f=await controllerFixture(t,{composition}),abort=new AbortController();
  const playing=f.controller.present(source,{signal:abort.signal,onSelected:()=>selected++});
  await new Promise(resolve=>setImmediate(resolve));abort.abort();release();
  assert.equal(await playing,false);assert.equal(selected,0);assert.equal(f.jobs.length,0);
});

test('new unreviewed speech metadata never reaches the live media player', async t => {
  const f=await controllerFixture(t,{selectedVideo:{id:'unreviewed',sha256:'a'.repeat(64),recordedSpeech:{review:{status:'pending'}}}});
  assert.equal(await f.controller.present({type:'speak',line:'goodluck'}),false);
  assert.equal(f.jobs.length,0);assert.equal(f.status.textContent,'Talet kunde inte spelas.');
  assert.match(f.receipts.at(-1).reason,/granskning eller identitet/);
});


// Game events trigger OpenClaw without chat: active plays its idle reaction once, shadow only records it, off asks nothing.
for(const [mode,shared] of [['active',true],['shadow',true],['off',true],['active',false],['shadow',false]])test(`a settled round on ${shared?'a shared':'a single-player'} table asks OpenClaw for an idle reaction in mode ${mode}`,async t=>{
  const base='00000000-0000-4000-8000-000000000097',alt='00000000-0000-4000-8000-000000000098',familyId='linnea/idle.ready/ready';
  const policy={schemaVersion:1,familyId,base:[{videoId:base,weight:100,durationMs:1000}],variants:[{videoId:alt,durationMs:1000,use:'openclaw',automatic:null,description:'jublar kort'}]};
  const videos=[base,alt].map((id,i)=>({id,dealer:'linnea',available:true,role:i?'variant':'standard',familyId,fileName:id+'.mp4',sha256:'c'.repeat(64),src:'/frozen/'+id}));
  const inventory={videos,families:[{id:familyId,dealerId:'linnea',eventId:'idle.ready',situation:'ready',playbackType:'idle-pool',standardIds:[base],variantIds:[alt]}]};
  // A shared table (idleConfigRead=false) gets OpenClaw's answer; a single-player table sends nothing.
  const f=await controllerFixture(t,{dealerId:'linnea',ownIdle:videos[0],idlePolicy:policy,customInventory:inventory,missingPosition:true,...(shared?{idleConfigRead:false}:{})});
  const original=globalThis.fetch,asked=[],asks=shared&&mode!=='off';
  globalThis.fetch=async(url,options)=>{
    const response=await original(url,options);if(url!=='/api/presentation/select')return response;
    const result=await response.json(),body=JSON.parse(options.body);asked.push(body);
    return Response.json({...result,idleAdvice:{requestId:result.decision.requestId,mode:body.mode,event:'win-big',videoId:body.mode==='active'?alt:null,wouldChooseId:alt,
      provider:'responded',expiresAt:new Date(Date.now()+30000).toISOString(),version:body.version,presentationContext:null}});
  };
  const control=f.elements.find(row=>row.className==='local-presentation-mode');control.value=mode;control.onchange();
  f.controller.state({action:true});
  await f.controller.observeEvents([{type:'settle',dealerTotal:22,dealerBlackjack:false,hands:[{box:3,stake:10,returned:20,outcome:'win'}]}]);
  f.controller.state({action:true,command:'collect'});f.setVersion(3);
  await f.controller.observeEvents([{type:'speak',line:'placebets'},{type:'idle'}],{command:'collect',previousVersion:2});
  f.controller.state({action:false});await new Promise(resolve=>setImmediate(resolve));
  const current=f.jobs.at(-1);assert.equal(current.take.media.src,videos[0].src);
  current.options.onReceipt({state:'start'});current.options.onReceipt({state:'presented'});current.resolve();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(asked.length,asks?1:0,'off and a single-player table make no request');
  if(asks)assert.equal(asked[0].mode,mode);
  assert.equal(f.jobs.at(-1).take.media.src,videos[asks&&mode==='active'?1:0].src,mode==='active'&&asks?'the reaction plays':'otherwise the base stays');
  const recorded=f.receipts.filter(row=>row.event==='idle-advice'&&row.source==='game-event');
  assert.equal(recorded.length,asks?1:0);
  if(asks&&mode==='shadow')assert.deepEqual([recorded[0].result.videoId,recorded[0].result.wouldChooseId],[null,alt]);
  f.controller.close();globalThis.fetch=original;
});

// OpenClaw (active) is a superset of Regler: a matching saved event rule plays first, OpenClaw's reaction only
// when no rule matched (and only on a shared table). Each clip's own choice decides which may play.
for(const [shared,ruled] of [[false,true],[false,false],[true,true],[true,false]])test(`OpenClaw on ${shared?'a shared':'a single-player'} table plays ${ruled?'the matching event rule':shared?"OpenClaw's reaction":'the base'}`,async t=>{
  const base='00000000-0000-4000-8000-000000000097',rule='00000000-0000-4000-8000-000000000098',claw='00000000-0000-4000-8000-000000000099',familyId='linnea/idle.ready/ready';
  const policy={schemaVersion:1,familyId,base:[{videoId:base,weight:100,durationMs:1000}],variants:[{videoId:rule,durationMs:1000,use:'rules',automatic:null},
    {videoId:claw,durationMs:1000,use:'openclaw',automatic:null,description:'jublar kort'}]};
  const videos=[base,rule,claw].map((id,i)=>({id,dealer:'linnea',available:true,role:i?'variant':'standard',familyId,fileName:id+'.mp4',sha256:'c'.repeat(64),src:'/frozen/'+id}));
  const inventory={videos,families:[{id:familyId,dealerId:'linnea',eventId:'idle.ready',situation:'ready',playbackType:'idle-pool',standardIds:[base],variantIds:[rule,claw]}]};
  const f=await controllerFixture(t,{dealerId:'linnea',ownIdle:videos[0],idlePolicy:policy,customInventory:inventory,missingPosition:true,...(shared?{idleConfigRead:false}:{})});
  const original=globalThis.fetch,asked=[];
  globalThis.fetch=async(url,options)=>{
    const response=await original(url,options);if(url!=='/api/presentation/select')return response;
    const result=await response.json(),body=JSON.parse(options.body);asked.push(body);
    const bound={requestId:result.decision.requestId,mode:body.mode,version:body.version,presentationContext:null,expiresAt:new Date(Date.now()+30000).toISOString()};
    return Response.json({...result,idleRule:ruled?{...bound,videoId:rule}:null,
      ...(shared?{idleAdvice:{...bound,event:'win-big',videoId:claw,wouldChooseId:claw,provider:'responded'}}:{})});
  };
  const control=f.elements.find(row=>row.className==='local-presentation-mode');control.value='active';control.onchange();
  f.controller.state({action:true});
  await f.controller.observeEvents([{type:'settle',dealerTotal:22,dealerBlackjack:false,hands:[{box:3,stake:10,returned:20,outcome:'win'}]}]);
  f.controller.state({action:true,command:'collect'});f.setVersion(3);
  await f.controller.observeEvents([{type:'speak',line:'placebets'},{type:'idle'}],{command:'collect',previousVersion:2});
  f.controller.state({action:false});await new Promise(resolve=>setImmediate(resolve));
  const current=f.jobs.at(-1);assert.equal(current.take.media.src,videos[0].src);
  current.options.onReceipt({state:'start'});current.options.onReceipt({state:'presented'});current.resolve();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(asked.length,1,'the saved rule clip makes OpenClaw ask for the committed event');assert.equal(asked[0].mode,'active');
  assert.equal(f.jobs.at(-1).take.media.src,'/frozen/'+(ruled?rule:shared?claw:base));
  f.controller.close();globalThis.fetch=original;
});


for(const late of ['response','json'])test('aborted rule observation cannot offer stale idle after '+late,async t=>{
  const base='00000000-0000-4000-8000-000000000097',alt='00000000-0000-4000-8000-000000000098',familyId='linnea/idle.ready/ready';
  const policy={schemaVersion:1,familyId,base:[{videoId:base,weight:100,durationMs:1000}],variants:[{videoId:alt,durationMs:1000,use:'rules',automatic:null}]};
  const videos=[base,alt].map((id,i)=>({id,dealer:'linnea',available:true,role:i?'variant':'standard',familyId,fileName:id+'.mp4',sha256:'c'.repeat(64),src:'/frozen/'+id}));
  const inventory={videos,families:[{id:familyId,dealerId:'linnea',eventId:'idle.ready',situation:'ready',playbackType:'idle-pool',standardIds:[base],variantIds:[alt]}]};
  const f=await controllerFixture(t,{dealerId:'linnea',ownIdle:videos[0],idlePolicy:policy,customInventory:inventory,missingPosition:true});
  const original=globalThis.fetch,connection=new AbortController();let release,entered;
  const gate=new Promise(resolve=>{release=resolve;}),started=new Promise(resolve=>{entered=resolve;});
  globalThis.fetch=async(url,options)=>{
    const response=await original(url,options);if(url!=='/api/presentation/select')return response;
    assert.equal(options.signal,connection.signal);
    const result=await response.json(),body=JSON.parse(options.body);
    const value={...result,idleRule:{videoId:alt,requestId:result.decision.requestId,mode:'rules',version:body.version,presentationContext:null,expiresAt:new Date(Date.now()+30000).toISOString()}};
    if(late==='response'){entered();await gate;return Response.json(value);}
    return{ok:true,json:async()=>{entered();await gate;return value;}};
  };
  const control=f.elements.find(row=>row.className==='local-presentation-mode');control.value='rules';control.onchange();
  f.controller.state({action:true});const observing=f.controller.observeEvents([{type:'turn',box:3,handIndex:0}],{signal:connection.signal});
  await started;connection.abort();release();await observing;f.controller.state({action:false});await new Promise(resolve=>setImmediate(resolve));
  const current=f.jobs.at(-1);current.options.onReceipt({state:'start'});current.options.onReceipt({state:'presented'});current.resolve();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.jobs.at(-1).take.media.src,videos[0].src,'cancelled optional rule never replaces the saved baseline');
  f.controller.close();globalThis.fetch=original;
});


test('shared media progress covers long before and after transitions without moving the main card cursor',async t=>{
  const before={id:'to-long',sha256:'1'.repeat(64),fileName:'to-long.mp4'},after={id:'from-long',sha256:'2'.repeat(64),fileName:'from-long.mp4'};
  let ports;t.after(()=>ports?.close());
  const f=await controllerFixture(t,{transitions:{before,after}});t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
  const progress=[],frames=[],selections=[];
  const media={...f.controller,present:(event,options)=>f.controller.present(event,{...options,onProgress:value=>{progress.push(value);options.onProgress?.(value);}})};
  const cards={restore(){},sync(){},clear(){},show(){},reveal(){},close(){},begin(video){selections.push(video.id);return 1;},frame(_token,time){frames.push(time);},finish(){}};
  ports=createSharedRoomPresentationPorts({media,cards,clock:Date.now});
  const connection=new AbortController(),state={roomId:'long-transitions',roundId:'round-a',round:null,presentationVer:1,players:[],me:{id:'alice'},serverNow:1000};
  ports.restoreSnapshot(state,{signal:connection.signal});ports.restoreSnapshot({...state,presentationVer:2},{signal:connection.signal});
  const jobStart=f.jobs.length; // Snapshot restoration may have started an idle that present() cancels.
  const result=ports.present({roomId:state.roomId,ver:2,talkId:'long-transition-plan',kind:'plan',endAt:300000,events:[source]},{signal:connection.signal});result.catch(()=>{});
  await new Promise(resolve=>setImmediate(resolve));
  for(let second=5;second<=45;second+=5){t.mock.timers.tick(5000);f.jobs[jobStart].options.onFrame?.(second);await new Promise(resolve=>setImmediate(resolve));assert.equal(f.jobs[jobStart].options.signal.aborted,false,'a progressing before transition stays live');}
  assert.deepEqual(selections,[]);assert.deepEqual(frames,[]);f.jobs[jobStart].resolve();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(f.jobs.length,jobStart+2);f.jobs[jobStart+1].options.onFrame(.4);assert.deepEqual(frames,[.4]);assert.equal(selections.length,1);
  f.jobs[jobStart+1].resolve();await new Promise(resolve=>setImmediate(resolve));assert.equal(f.jobs.length,jobStart+3);
  for(let second=5;second<=45;second+=5){t.mock.timers.tick(5000);f.jobs[jobStart+2].options.onFrame?.(second);await new Promise(resolve=>setImmediate(resolve));assert.equal(f.jobs[jobStart+2].options.signal.aborted,false,'a progressing after transition stays live');}
  assert.deepEqual(frames,[.4]);assert.equal(selections.length,1);f.jobs[jobStart+2].resolve();await result;
  assert.deepEqual([...new Set(progress.map(row=>row.clip))],[1,2,3]);
  for(const clip of [1,2,3])assert.deepEqual(progress.filter(row=>row.clip===clip&&row.phase!=='frame').map(row=>row.phase),['prepare','play','complete']);
  // Each film says what it is, so the shared table anchors its chain only on the entry and the exact take after it.
  assert.deepEqual([...new Set(progress.map(row=>`${row.clip}:${row.role}`))],['1:before','2:take','3:after']);
});


test('repeated frozen transition frames cannot renew shared playback liveness or reach the card film',async t=>{
  const before={id:'frozen-before',sha256:'1'.repeat(64),fileName:'frozen-before.mp4'};
  let ports;t.after(()=>ports?.close());
  const f=await controllerFixture(t,{transitions:{before}});t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
  const cards=Object.fromEntries(['restore','sync','clear','show','reveal','close'].map(key=>[key,()=>{}]));
  ports=createSharedRoomPresentationPorts({media:f.controller,cards,clock:Date.now});
  const signal=new AbortController().signal,state={roomId:'frozen-transition',roundId:'round-a',round:null,presentationVer:1,players:[],me:{id:'alice'},serverNow:1000};
  ports.restoreSnapshot(state,{signal});ports.restoreSnapshot({...state,presentationVer:2},{signal});
  const jobStart=f.jobs.length;
  const pending=assert.rejects(ports.present({roomId:state.roomId,ver:2,talkId:'frozen-plan',kind:'plan',endAt:300000,events:[source]},{signal}),error=>error.rendererTimeout===true);
  await new Promise(resolve=>setImmediate(resolve));f.jobs[jobStart].options.onFrame(0);
  for(let i=0;i<5;i++){t.mock.timers.tick(5000);f.jobs[jobStart].options.onFrame(0);await new Promise(resolve=>setImmediate(resolve));assert.equal(f.jobs.length,jobStart+1);}
  t.mock.timers.tick(5000);await pending;assert.equal(f.jobs[jobStart].options.signal.aborted,true);assert.equal(f.jobs.length,jobStart+1);
});


// Kevin's timed playback in the film player (K public/app.js:180-246 @ 5aa7ed10).
test('a timed film hands over on its last frames and holds the frame instead of waiting for ended', async t => {
  const { media, host } = filmFixture(t); const receipts = []; let held = 0, complete = false;
  const finished = playLocalFilm({ host, src: '/timed', handoverAt: 2.6875, onReceipt: r => receipts.push(r), hold() { held++; } }).then(() => { complete = true; });
  const video = media[0]; video.emit('playing'); video.frame(0); video.frame(2.6); await Promise.resolve();
  assert.equal(complete, false); assert.equal(video.frames.size, 1, 'frames keep coming for the handover without onFrame');
  video.frame(2.6875); await finished;
  assert.deepEqual(receipts.map(r => [r.state, r.handover ?? false]), [['start', false], ['presented', false], ['end', true]]);
  assert.equal(held, 1); assert.equal(video.removed, true); assert.equal(video.ended, false);
});

// K04 F1 (staging 28 Oct 2026, also without throttling): a deal or reveal take that was ready after its
// place on the table clock reported 'presented' and, in the same millisecond, error local_film_incomplete
// with handover:true and no start (the clock ended it on its first frame, before 'playing'). The table
// read "Filmen kunde inte spelas." and the shared table reported a media error for a late take.
test('a take that the table clock ends on its first frame before playback began is late, never a failed film', async t => {
  const { media, host } = filmFixture(t); const receipts = []; let held = 0;
  const late = playLocalFilm({ host, src: '/late', clockTime: () => 3, handoverAt: 2.24, onFrame() {}, onReceipt: r => receipts.push(r), hold() { held++; } });
  const video = media[0]; video.duration = 2.3;
  video.frame(0);
  assert.deepEqual(await late, { completed: false, late: true });
  assert.deepEqual(receipts.map(r => [r.state, r.late ?? false, r.handover ?? false]), [['presented', false, false], ['skipped', true, true]]);
  assert.equal(receipts[1].code, undefined); assert.equal(receipts[1].playback, undefined);
  assert.equal(held, 1, 'the late frame is held for the next step'); assert.equal(video.removed, true);
  const unended = playLocalFilm({ host, src: '/unended', onReceipt() {} }); media[1].frame(0); media[1].ended = true; media[1].emit('ended');
  await assert.rejects(unended, { code: 'local_film_incomplete' }, 'without the clock an unstarted film is still incomplete');
});

test('a late take skips its step without a fallback film or error text and prepares the next step', async t => {
  const originalWindow = globalThis.window; globalThis.window = new EventTarget(); t.after(() => { globalThis.window = originalWindow; });
  const videos = [], prepared = [];
  const player = { playLocalClip(take, options) { const video = new Video(); videos.push(video); return playLocalFilm({ host: { append() {} }, src: take.media.src, video, ...options }); },
    prepareLocalClip(take) { prepared.push(take.media.sha256); } };
  const standard = { id: 'other-standard', fileName: 'other.mp4', sha256: 'a'.repeat(64) };
  const f = await controllerFixture(t, { player, standardVideo: standard });
  f.controller.state({ action: true }); f.controller.prepareSequence([source, { ...source, shoeDraw: 8 }]);
  const result = f.controller.present(source, { clockTime: () => 3, handoverAt: 2.24, startOffset: 0 }); await settle();
  assert.equal(videos.length, 1); videos[0].duration = 2.3; videos[0].frame(0);
  assert.equal(await result, true, 'the shared table reports no media error');
  assert.equal(videos.length, 1, 'no standard film replaces a late take');
  assert.equal(f.status.textContent, '');
  const states = f.receipts.filter(row => row.event === 'deal').map(row => row.state);
  assert.deepEqual(states, ['selected', 'presented', 'skipped']); assert.equal(f.receipts.at(-1).late, true);
  assert.equal(prepared.length, 2, 'the next step is prepared although the late take never started');
});

test('a step the shared table leaves because its time is over is skipped as late, without a fallback or error text', async t => {
  const f = await controllerFixture(t, { standardVideo: { id: 'other-standard', fileName: 'other.mp4', sha256: 'a'.repeat(64) } });
  f.controller.state({ action: true }); const clip = new AbortController(); let unavailable = 0;
  const result = f.controller.present(source, { signal: clip.signal, onUnavailable: () => unavailable++ }); await settle();
  assert.equal(f.jobs.length, 1);
  clip.abort(Object.assign(new DOMException('Step time is over', 'AbortError'), { late: true }));
  assert.equal(await result, false); assert.equal(f.jobs.length, 1, 'no standard film'); assert.equal(f.status.textContent, '');
  const left = f.receipts.at(-1);
  assert.deepEqual([left.state, left.late, left.reason, left.renderer, left.requestId], ['skipped', true, 'step_time_over', 'none', 'selection-fixture']);
  assert.equal(unavailable, 0);
  const plain = new AbortController(), cancelled = f.controller.present(source, { signal: plain.signal }); await settle();
  const count = f.receipts.length; plain.abort(); assert.equal(await cancelled, false);
  assert.equal(f.receipts.length, count, 'an ordinary cancellation writes no late receipt');
});

test('a step reached late seeks into phase before play, plays at the fitted rate and follows the table clock', async t => {
  const { media, host } = filmFixture(t); let clock = 0;
  const result = playLocalFilm({ host, src: '/late', startOffset: .4, playbackRate: 1.25, clockTime: () => clock, onFrame() {} });
  const video = media[0];
  assert.equal(video.playbackRate, 1.25); assert.equal(video.currentTime, 0, 'no metadata yet: the seek waits for it');
  video.duration = 2.75; video.emit('loadedmetadata'); assert.equal(video.currentTime, .4);
  video.emit('playing'); clock = .5; video.frame(.4); assert.equal(video.currentTime, .4, 'drift under 0.4 s is left alone');
  clock = 1.5; video.frame(.6); assert.equal(video.currentTime, 1.5, 'catches up after buffering (K app.js:184)');
  clock = 2.74; video.frame(2.5); assert.equal(video.currentTime, 1.5, 'a 0.24 s drift is tolerated');
  clock = 3; video.frame(2.6); const outcome = await result;
  assert.deepEqual(outcome, { completed: true }); assert.equal(video.ended, false, 'the step ended on the table clock, not on the media');
  const prepared = new Video(); prepared.readyState = 1; prepared.duration = 1; const capped = [];
  const second = playLocalFilm({ host, src: '/capped', video: prepared, startOffset: 5, onReceipt: r => capped.push(r.state) });
  assert.ok(Math.abs(prepared.currentTime - .96) < 1e-9, 'never into the last 0.04 s (K video-preloader.js:19)');
  prepared.emit('playing'); prepared.frame(.97); prepared.ended = true; prepared.emit('ended'); await second;
  assert.deepEqual(capped, ['start', 'presented', 'end']);
  const plain = playLocalFilm({ host, src: '/plain', onReceipt() {} }); const untouched = media.at(-1);
  assert.equal(untouched.playbackRate, 1); assert.equal(untouched.currentTime, 0); assert.equal(untouched.frames.size, 1);
  untouched.emit('playing'); untouched.frame(); assert.equal(untouched.frames.size, 0, 'without timing the frame loop still stops after the first frame');
  untouched.ended = true; untouched.emit('ended'); await plain;
});

test('shared step timing reaches the exact take only: shoe clips play whole and the fallback standard is untimed', async t => {
  const before={id:'to',sha256:'1'.repeat(64),fileName:'to.mp4'},clockTime=()=>0;
  const withShoe=await controllerFixture(t,{transitions:{before}});
  const first=withShoe.controller.present(source,{startOffset:.4,handoverAt:2.6,playbackRate:1.2,clockTime});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(withShoe.jobs[0].take.media.sha256,before.sha256);
  for(const key of ['startOffset','handoverAt','playbackRate','clockTime'])assert.equal(withShoe.jobs[0].options[key],undefined,`${key} is not for the shoe clip`);
  withShoe.jobs[0].options.onReceipt({state:'end'});withShoe.jobs[0].resolve();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(withShoe.jobs[1].options.handoverAt,2.6);assert.equal(withShoe.jobs[1].options.playbackRate,1.2);
  assert.equal(withShoe.jobs[1].options.startOffset,undefined,'a shoe clip already played before the take: no seek into it');assert.equal(withShoe.jobs[1].options.clockTime,undefined);
  withShoe.jobs[1].resolve();assert.equal(await first,true);
});

test('shared step timing is dropped for the fallback standard, which has its own length', async t => {
  const clockTime=()=>0,inventory=await loadVideoRegistry(),standard=inventory.videos.find(video=>video.fileName==='deal_pos1.mp4');
  const plain=await controllerFixture(t,{standardVideo:standard});
  const second=plain.controller.present(source,{startOffset:.4,handoverAt:2.6,clockTime});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(plain.jobs[0].options.startOffset,.4);assert.equal(plain.jobs[0].options.handoverAt,2.6);assert.equal(plain.jobs[0].options.clockTime,clockTime);
  assert.equal(plain.jobs[0].options.playbackRate,undefined);
  plain.jobs[0].reject(new Error('decode'));await new Promise(resolve=>setImmediate(resolve));
  assert.equal(plain.jobs[1].take.media.sha256,standard.sha256);
  for(const key of ['startOffset','handoverAt','clockTime'])assert.equal(plain.jobs[1].options[key],undefined,`the fallback standard has its own length: no ${key}`);
  plain.jobs[1].resolve();assert.equal(await second,true);
});

test('the lookahead prepares a planned step exact take instead of the family standard', async t => {
  const inventory=await loadVideoRegistry(),prepared=[];
  const exact=inventory.videos.find(video=>video.fileName==='deal_pos1.mp4'),standard=inventory.videos.find(video=>video.fileName==='deal_pos4.mp4');
  assert.notEqual(exact.sha256,standard.sha256);
  const {controller}=await controllerFixture(t,{prepared});
  controller.prepareSequence([{...source,filmedTake:{profileId:'profile',takeKey:'4:i',sha256:exact.sha256}}]);
  assert.deepEqual(prepared.map(take=>take.media),[{src:`/api/presentation/videos/${exact.id}`,sha256:exact.sha256}]);
  controller.prepareSequence([source]);
  assert.deepEqual(prepared.map(take=>take.media.sha256),[exact.sha256,standard.sha256],'without a planned take the family standard is prepared as before');
  controller.prepareSequence([{...source,filmedTake:{sha256:'0'.repeat(64)}}]);
  assert.deepEqual(prepared.map(take=>take.media.sha256),[exact.sha256,standard.sha256,standard.sha256],'a take outside the inventory falls back to the standard');
});

// Dealer kommer in / går ut (capability v46): the configuration names the frozen slot standard per direction; the
// player draws it whole-scene (composition kind 'scene'), muted, and returns to idle. An empty slot plays nothing.
test('playSceneTransition plays the configured whole-scene clip once, muted and unkeyed, then hands back to idle', async t => {
  const inventory = await loadVideoRegistry(), prepared = [];
  const enter = { id: 'scene-enter', dealer: 'astrid', fileName: 'kevin-enter-palma.mp4', sha256: 'd'.repeat(64), available: true, src: '/api/presentation/videos/scene-enter',
    classification: { dealerId: 'astrid', eventId: 'transition.scene', situation: 'enter', kind: 'action', role: 'standard', label: 'Kevin kommer in', notes: '', playback: 'once', compositing: { mode: 'opaque' } } };
  const composition = { prepareClip: async (...args) => { prepared.push(args); return true; }, renderFrame: () => true, hold() {} };
  const exit = { ...enter, id: 'scene-exit', fileName: 'kevin-exit-palma.mp4', sha256: 'e'.repeat(64), src: '/api/presentation/videos/scene-exit',
    classification: { ...enter.classification, situation: 'exit', label: 'Kevin går ut' } };
  const f = await controllerFixture(t, { composition, customInventory: { ...inventory, videos: [...inventory.videos, enter, exit] },
    configExtra: { sceneTransitions: { enter: { id: enter.id, sha256: enter.sha256 }, exit: { id: exit.id, sha256: exit.sha256 } } } });
  f.controller.start(); await settle();
  const idleJobs = f.jobs.length; assert.ok(idleJobs >= 1, 'the idle plays first');
  const played = f.controller.playSceneTransition('enter'); await settle();
  const job = f.jobs.at(-1);
  assert.equal(job.take.media.src, '/api/presentation/videos/scene-enter'); assert.equal(job.take.media.sha256, enter.sha256);
  assert.equal(job.options.muted, true, 'a whole-scene clip is silent');
  assert.deepEqual(prepared.at(-1)[2], { kind: 'scene', sourceFit: undefined }, 'the composition enters full-scene mode');
  assert.equal(prepared.at(-1)[0].mode, 'opaque');
  assert.equal(f.controller.idleBackground, false);
  // The clip owns the stage: a ready flag, a chat event or a visibility change while it plays does not restart idle.
  f.controller.state({ ready: true }); f.controller.state({ ready: false }); await settle();
  assert.equal(job.options.signal.aborted, false, 'state() while the scene plays leaves the clip alone');
  assert.equal(f.jobs.at(-1), job, 'no idle was started under the scene clip');
  job.resolve(); assert.equal(await played, true);
  await settle();
  assert.equal(f.receipts.filter(row => row.event === 'scene' && row.state === 'selected').length, 0, 'no selection is made: the clip is the frozen standard');
  assert.ok(f.jobs.length > idleJobs + 1, 'idle resumes after the entry');
  // The exit leaves the scene empty: no idle until the dealer enters again or a game step needs the dealer.
  const left = f.controller.playSceneTransition('exit'); await settle();
  const exitJob = f.jobs.at(-1); assert.equal(exitJob.take.media.src, '/api/presentation/videos/scene-exit');
  exitJob.resolve(); assert.equal(await left, true); await settle();
  const afterExit = f.jobs.length;
  f.controller.state({}); await settle();
  assert.equal(f.jobs.length, afterExit, 'no idle resumes after the exit');
  const back = f.controller.playSceneTransition('enter'); await settle(); f.jobs.at(-1).resolve(); assert.equal(await back, true); await settle();
  assert.ok(f.jobs.length > afterExit + 1, 'the entry brings the idle back');
  assert.equal(await f.controller.playSceneTransition('sideways'), false);
});
// Capability v54: a dealer-plane clip on green screen (snabbläget's Till bord / Från bord) carries the dealer's green key
// and plays through the dealer layer (composition kind 'transition', keyed like the idle), never edge to edge; after
// the exit its empty green end leaves the empty table held until the entry.
test('playSceneTransition plays a green dealer-plane clip through the dealer layer with its key and holds the empty table after the exit', async t => {
  const inventory = await loadVideoRegistry(), prepared = [];
  const key = { mode: 'green-screen', threshold: 0.23, softness: 0.15, despill: 0 };
  const enter = { id: 'scene-enter', dealer: 'astrid', fileName: 'astrid_scen_enter_01.mp4', sha256: 'd'.repeat(64), available: true, src: '/api/presentation/videos/scene-enter',
    compositing: key, classification: { dealerId: 'astrid', eventId: 'transition.scene', situation: 'enter', kind: 'action', role: 'standard', label: 'Till bord', notes: '', playback: 'once', compositing: key } };
  const exit = { ...enter, id: 'scene-exit', fileName: 'astrid_scen_exit_01.mp4', sha256: 'e'.repeat(64), src: '/api/presentation/videos/scene-exit',
    classification: { ...enter.classification, situation: 'exit', label: 'Från bord' } };
  const composition = { prepareClip: async (...args) => { prepared.push(args); return true; }, renderFrame: () => true, hold() {} };
  const f = await controllerFixture(t, { composition, customInventory: { ...inventory, videos: [...inventory.videos, enter, exit] },
    configExtra: { sceneTransitions: { enter: { id: enter.id, sha256: enter.sha256 }, exit: { id: exit.id, sha256: exit.sha256 } } } });
  f.controller.start(); await settle();
  const left = f.controller.playSceneTransition('exit'); await settle();
  const exitJob = f.jobs.at(-1);
  assert.equal(exitJob.take.media.src, '/api/presentation/videos/scene-exit');
  assert.equal(exitJob.options.muted, true);
  assert.deepEqual(prepared.at(-1)[0], key, 'the clip keeps its green key');
  assert.equal(prepared.at(-1)[2].kind, 'transition', 'drawn through the dealer layer, not as a whole scene');
  exitJob.resolve(); assert.equal(await left, true); await settle();
  const afterExit = f.jobs.length;
  f.controller.state({}); await settle();
  assert.equal(f.jobs.length, afterExit, 'the empty table is held: no idle after the exit');
  const back = f.controller.playSceneTransition('enter'); await settle();
  assert.equal(prepared.at(-1)[2].kind, 'transition');
  f.jobs.at(-1).resolve(); assert.equal(await back, true); await settle();
  assert.ok(f.jobs.length > afterExit + 1, 'the entry brings the idle back');
});
// Dealerbyte (Jakob 7 Nov 2026): a dealer who takes over the table starts away and walks in with its entry clip (Dealer In);
// without an entry clip it comes to idle at once.
test('an arriving dealer starts away from the table and its entry clip brings it in', async t => {
  const inventory = await loadVideoRegistry();
  const enter = { id: 'scene-enter', dealer: 'astrid', fileName: 'astrid_scen_enter_01.mp4', sha256: 'd'.repeat(64), available: true, src: '/api/presentation/videos/scene-enter',
    classification: { dealerId: 'astrid', eventId: 'transition.scene', situation: 'enter', kind: 'action', role: 'standard', label: 'Till bord', notes: '', playback: 'once', compositing: { mode: 'opaque' } } };
  const f = await controllerFixture(t, { arriving: true, customInventory: { ...inventory, videos: [...inventory.videos, enter] },
    configExtra: { sceneTransitions: { enter: { id: enter.id, sha256: enter.sha256 }, exit: null } } });
  f.controller.start(); await settle();
  assert.equal(f.jobs.length, 0, 'no idle before the dealer has walked in');
  const walkIn = f.controller.playSceneTransition('enter'); await settle();
  assert.equal(f.jobs.at(-1).take.media.src, '/api/presentation/videos/scene-enter');
  f.jobs.at(-1).resolve(); assert.equal(await walkIn, true); await settle();
  assert.ok(f.jobs.length > 1, 'the idle follows the entry');
});
test('an arriving dealer without an entry clip comes to idle when the entry plays nothing', async t => {
  const g = await controllerFixture(t, { arriving: true, configExtra: { sceneTransitions: { enter: null, exit: null } } });
  g.controller.start(); await settle(); assert.equal(g.jobs.length, 0);
  assert.equal(await g.controller.playSceneTransition('enter'), false); await settle();
  assert.ok(g.jobs.length >= 1, 'an entry that plays nothing brings the dealer to idle');
});
test('playSceneTransition plays nothing for an empty slot', async t => {
  const inventory = await loadVideoRegistry();
  const f = await controllerFixture(t, { configExtra: { sceneTransitions: { enter: null, exit: null } } });
  f.controller.start(); await settle(); const before = f.jobs.length;
  assert.equal(await f.controller.playSceneTransition('exit'), false, 'an empty slot plays nothing');
  assert.equal(f.jobs.length, before); assert.equal(inventory.videos.length > 0, true);
});
test('playSceneTransition never cuts an action film short: it plays nothing while a step is in flight and plays once the step is done', async t => {
  const inventory = await loadVideoRegistry();
  const enter = { id: 'scene-enter', dealer: 'astrid', fileName: 'kevin-enter-palma.mp4', sha256: 'd'.repeat(64), available: true, src: '/api/presentation/videos/scene-enter',
    classification: { dealerId: 'astrid', eventId: 'transition.scene', situation: 'enter', kind: 'action', role: 'standard', label: 'Kevin kommer in', notes: '', playback: 'once', compositing: { mode: 'opaque' } } };
  const f = await controllerFixture(t, { customInventory: { ...inventory, videos: [...inventory.videos, enter] },
    configExtra: { sceneTransitions: { enter: { id: enter.id, sha256: enter.sha256 }, exit: null } } });
  f.controller.start(); await settle();
  f.controller.state({ action: true }); await settle(); const before = f.jobs.length;
  assert.equal(await f.controller.playSceneTransition('enter'), false, 'a deal or reveal in flight is left alone');
  assert.equal(f.jobs.length, before, 'no scene clip started under the step');
  f.controller.state({ action: false }); await settle();
  const played = f.controller.playSceneTransition('enter'); await settle();
  const job = f.jobs.at(-1); assert.equal(job.take.media.src, '/api/presentation/videos/scene-enter');
  job.resolve(); assert.equal(await played, true);
});
// The shared table starts these clips (shared-room-scene-transitions.mjs): a room with only an exit clip still gets its
// dealer back for the first player, and a tab hidden mid-clip gets its idle back with the tab.
test('playSceneTransition: an entry without a clip brings a departed dealer back, and a hidden tab releases a cut scene', async t => {
  const inventory = await loadVideoRegistry();
  const exit = { id: 'scene-exit', dealer: 'astrid', fileName: 'kevin-exit-palma.mp4', sha256: 'e'.repeat(64), available: true, src: '/api/presentation/videos/scene-exit',
    classification: { dealerId: 'astrid', eventId: 'transition.scene', situation: 'exit', kind: 'action', role: 'standard', label: 'Kevin går ut', notes: '', playback: 'once', compositing: { mode: 'opaque' } } };
  const f = await controllerFixture(t, { customInventory: { ...inventory, videos: [...inventory.videos, exit] },
    configExtra: { sceneTransitions: { enter: null, exit: { id: exit.id, sha256: exit.sha256 } } } });
  f.controller.start(); await settle();
  const left = f.controller.playSceneTransition('exit'); await settle(); f.jobs.at(-1).resolve(); assert.equal(await left, true); await settle();
  const afterExit = f.jobs.length; f.controller.state({}); await settle();
  assert.equal(f.jobs.length, afterExit, 'the scene stays empty after the exit');
  assert.equal(await f.controller.playSceneTransition('enter'), false, 'the empty entry slot plays nothing');
  await settle(); assert.ok(f.jobs.length > afterExit, 'the dealer is back at idle without an entry clip');
  // Hidden mid-clip: state() stops the clip; once visible again the idle resumes instead of waiting for the scene.
  const cut = f.controller.playSceneTransition('exit'); await settle(); const job = f.jobs.at(-1);
  assert.equal(job.take.media.src, '/api/presentation/videos/scene-exit');
  f.setHidden(true); await settle(); job.reject(new DOMException('stopped', 'AbortError'));
  assert.equal(await cut, false, 'the cut exit did not play'); await settle();
  assert.equal(await f.controller.playSceneTransition('exit'), false, 'a hidden tab starts no scene clip');
  const hidden = f.jobs.length; f.setHidden(false); await settle();
  assert.ok(f.jobs.length > hidden, 'the idle returns with the tab');
});
test('playSceneTransition plays nothing when the configured hash does not match the inventory', async t => {
  const inventory = await loadVideoRegistry();
  const enter = { id: 'scene-enter', dealer: 'astrid', fileName: 'kevin-enter-palma.mp4', sha256: 'd'.repeat(64), available: true, src: '/api/presentation/videos/scene-enter',
    classification: { dealerId: 'astrid', eventId: 'transition.scene', situation: 'enter', kind: 'action', role: 'standard', label: 'Kevin kommer in', notes: '', playback: 'once', compositing: { mode: 'opaque' } } };
  const g = await controllerFixture(t, { customInventory: { ...inventory, videos: [...inventory.videos, enter] },
    configExtra: { sceneTransitions: { enter: { id: enter.id, sha256: '0'.repeat(64) }, exit: null } } });
  g.controller.start(); await settle(); const before = g.jobs.length;
  assert.equal(await g.controller.playSceneTransition('enter'), false);
  assert.equal(g.jobs.length, before);
});

// K04 F4 on top of #476: only shared_room_presentation_stale is a moved window. A package conflict, or any
// other 409 from the configuration read, still reports a changed package that asks the player to reload.
test('a package conflict at startup keeps its reload error after the shared stale split', async () => {
  const start = request => createLocalPresentation({ player: {}, host: { append() {} }, dealerId: 'linnea', version: () => 1, receipt() {}, onIdle() {}, onBusy() {}, muted: () => true,
    entry: { operator: 'north', roomId: 'room-linnea', packageRevision: 7 }, transport: { request } });
  for (const response of [() => Response.json({ error: 'studio_presentation_idle_package_changed' }, { status: 409 }),
    () => Response.json({ error: 'other_conflict', code: 'shared_room_presentation_stale' }, { status: 409 }), () => new Response('conflict', { status: 409 })])
    await assert.rejects(start(async () => response()), { code: 'studio_presentation_idle_package_changed', message: /Ladda om spelet/ });
});

// K04 F5 (staging 28 Oct 2026, 43b7404e, no throttling): every filmed deal and reveal of a normal hand was
// skipped as late, 0.4-1.5 s after its 'selected' receipt. Each step asked the server for its clip only when
// its time began, and that answer (about 1-1.7 s) outlasted the step. The shared plan is committed as a whole,
// so its filmed steps are asked for when it begins; each step still plays only at its own time.
const plainEvent = ({ filmedTake, ...event }) => event;
test('a shared plan asks for its filmed steps when it begins: no receipt, card or film before each step, which plays the answer it has', async t => {
  const f = await controllerFixture(t, { entry: { operator: 'north', roomId: 'room-a', packageRevision: 7 } });
  const take = { profileId: 'profile', takeKey: 'take', sha256: 'd'.repeat(64) };
  const hole = { type: 'deal', to: 'dealer', box: null, shoeDraw: 9, faceDown: true, card: null };
  const plan = [{ type: 'speak', line: 'goodluck' }, { ...source, shoeDraw: 7, filmedTake: take }, { ...source, box: 2, shoeDraw: 8, filmedTake: take }, { ...hole, filmedTake: take }, { ...source, shoeDraw: 10 }];
  const selects = () => f.requests.filter(request => request.url === '/api/presentation/select').map(request => JSON.parse(request.options.body));
  f.controller.state({ action: true }); f.controller.prepareSequence(plan, { selectAhead: true }); await settle(); await settle();
  assert.deepEqual(selects().map(body => body.event.shoeDraw), [7, 8, 9], 'only the planned filmed steps, in their order');
  assert.deepEqual(selects().map(body => body.event), plan.slice(1, 4).map(plainEvent), 'each request is exactly the committed event its step sends');
  assert.equal(selects()[2].event.card, null, 'the hole card stays hidden');
  assert.deepEqual(f.receipts.filter(row => row.event === 'deal'), [], 'an early answer is not a presentation');
  assert.equal(f.jobs.length, 0, 'nothing plays before its step');
  const played = f.controller.present(plainEvent(plan[1])); await settle();
  assert.equal(selects().length, 3, 'the step plays the answer it already has'); assert.equal(f.jobs.length, 1);
  f.jobs[0].resolve(); assert.equal(await played, true);
  assert.deepEqual(f.receipts.filter(row => row.event === 'deal').map(row => row.state), ['selected'], 'the selection is recorded when its step plays');
  f.controller.prepareSequence([plan[1]]); await settle();
  assert.equal(selects().length, 3, 'without selectAhead (the native table) each step asks at its time');
  const unplanned = f.controller.present(plainEvent(plan[4])); await settle(); assert.equal(selects().length, 4); f.jobs[1].resolve(); assert.equal(await unplanned, true);
});

test('the plan asks two answers at a time; a step waits for its pending answer, and leaving it late prepares the next file', async t => {
  const inventory = await loadVideoRegistry(), prepared = [];
  const files = ['deal_pos1.mp4', 'deal_pos2.mp4', 'deal_pos3.mp4'].map(name => inventory.videos.find(video => video.fileName === name));
  const f = await controllerFixture(t, { entry: { operator: 'north', roomId: 'room-a', packageRevision: 7 }, prepared });
  const base = globalThis.fetch, answers = [];
  globalThis.fetch = (url, options) => url === '/api/presentation/select'
    ? new Promise(resolve => answers.push({ shoeDraw: JSON.parse(options.body).event.shoeDraw, send: () => resolve(base(url, options)) })) : base(url, options);
  const plan = files.map((file, index) => ({ ...source, box: index, shoeDraw: 7 + index, filmedTake: { profileId: 'p', takeKey: 'k' + index, sha256: file.sha256 } }));
  f.controller.state({ action: true }); f.controller.prepareSequence(plan, { selectAhead: true }); await settle();
  assert.deepEqual(answers.map(row => row.shoeDraw), [7, 8], 'two answers at a time');
  assert.deepEqual(prepared.map(take => take.media.sha256), [files[0].sha256]);
  const step = new AbortController(), first = f.controller.present(plainEvent(plan[0]), { signal: step.signal }); await settle();
  assert.equal(answers.length, 2, 'the step waits for its own pending answer instead of asking again');
  step.abort(Object.assign(new DOMException('Step time is over', 'AbortError'), { late: true }));
  assert.equal(await first, false); assert.equal(f.status.textContent, '');
  assert.deepEqual([f.receipts.at(-1).state, f.receipts.at(-1).late], ['skipped', true]);
  assert.deepEqual(prepared.map(take => take.media.sha256), [files[0].sha256, files[1].sha256], 'a step left before its answer still prepares the next file');
  answers[0].send(); await settle(); await settle();
  assert.deepEqual(answers.map(row => row.shoeDraw), [7, 8, 9], 'the next answer is asked when one arrives');
  answers[1].send(); answers[2].send(); await settle(); await settle();
  const second = f.controller.present(plainEvent(plan[1])); await settle(); await settle();
  assert.equal(answers.length, 3); assert.equal(f.jobs.length, 1); f.jobs[0].resolve(); assert.equal(await second, true);
  f.controller.state({ action: false }); const third = f.controller.present(plainEvent(plan[2])); await settle();
  assert.equal(answers.length, 4, 'a finished presentation keeps no answers'); answers[3].send(); await settle(); await settle(); f.jobs.at(-1).resolve(); await third;
});

test('with answers slower than a take, the deals after goodluck play their film, and no card shows before its step', async t => {
  const plays = [], cardLog = [];
  const player = { playLocalClip(take, options) {
    plays.push({ at: Date.now(), sha256: take.media.sha256 });
    return new Promise((resolve, reject) => {
      options.onReceipt?.({ state: 'start' }); options.onReceipt?.({ state: 'presented' }); options.onFrame?.(0);
      const timer = setTimeout(() => resolve({ completed: true }), 400);
      options.signal.addEventListener('abort', () => { clearTimeout(timer); reject(new DOMException('cancelled', 'AbortError')); }, { once: true });
    }); } };
  const f = await controllerFixture(t, { player, entry: { operator: 'north', roomId: 'room-a', packageRevision: 7 } });
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  // Longer than either take (7:i 2750 ms, 1:v 1625 ms): asked at the step, no answer would arrive in time.
  const ANSWER_MS = 3000, base = globalThis.fetch, asked = [];
  globalThis.fetch = async (url, options) => {
    if (url !== '/api/presentation/select') return base(url, options);
    const event = JSON.parse(options.body).event; asked.push({ at: Date.now(), type: event.type, shoeDraw: event.shoeDraw ?? null });
    await new Promise(resolve => setTimeout(resolve, ANSWER_MS));
    const body = await (await base(url, options)).json(); body.decision.sourceEvent = event; return Response.json(body);
  };
  const cards = { restore() {}, sync() {}, clear() {}, close() {}, frame() {},
    show: draw => cardLog.push(['show', draw, Date.now()]), reveal: () => cardLog.push(['reveal', null, Date.now()]),
    begin: (_video, event) => { cardLog.push(['begin', event.shoeDraw, Date.now()]); return event.shoeDraw; }, finish: (_token, draw) => cardLog.push(['finish', draw, Date.now()]) };
  const ports = createSharedRoomPresentationPorts({ media: f.controller, cards, clock: Date.now, filmedProfile: dragan, dealerId: 'dragan' });
  const signal = new AbortController().signal;
  const snapshot = (version, presentationVer) => ({ roomId: 'room-a', version, presentationVer, phase: 'round', roundId: 'round-1', windowId: 'window-1',
    serverNow: Date.now(), players: [], me: { id: 'alice' }, round: null, plan: null });
  ports.restoreSnapshot(snapshot(1, 0), { signal }); ports.restoreSnapshot(snapshot(2, 1), { signal });
  const box = (target, shoeDraw) => ({ type: 'deal', to: 'box', box: target, shoeDraw, faceDown: false });
  const presenting = ports.present({ roomId: 'room-a', ver: 1, talkId: 'talk-1', kind: 'plan', startAt: 1000, endAt: 31000,
    events: [{ type: 'speak', line: 'goodluck' }, box(6, 1), box(0, 2)] }, { signal });
  const until = async at => { while (Date.now() < at) { t.mock.timers.tick(Math.min(50, at - Date.now())); await settle(); await settle(); } };
  // The mocked clock advances in 50 ms ticks; each time is within one tick of its plan time.
  const near = (actual, expected, message) => assert.ok(actual.length === expected.length && actual.every((at, i) => at >= expected[i] && at <= expected[i] + 50), `${message ?? ''} ${JSON.stringify(actual)} ~ ${JSON.stringify(expected)}`);
  await settle(); await settle();
  assert.deepEqual(asked.filter(row => row.type === 'deal').map(row => [row.at, row.shoeDraw]), [[1000, 1], [1000, 2]], 'both filmed deals are asked for when the plan begins');
  await until(4000 + 1); assert.deepEqual(cardLog, [], 'the answers arrived, but no card shows before its step');
  // goodluck: answer at 4.0 s, plays 0.4 s; the chain anchors at 4.4 s; 7:i is due at 7.15 s, 1:v at 8.775 s.
  await until(4400 + 60);
  const selected = plays.find(row => row.at === 4000).sha256, steps = () => plays.filter(row => row.sha256 === selected).map(row => row.at);
  near(steps(), [4000, 4400], 'the first deal plays at its step with the answer it already has');
  assert.deepEqual(cardLog.map(([kind, draw]) => [kind, draw]), [['begin', 1]]); near(cardLog.map(row => row[2]), [4400]);
  await until(7150 + 60);
  near(steps(), [4000, 4400, 7150], 'the second deal plays at its own time');
  await until(9000); await presenting;
  const begun = cardLog.filter(([kind]) => kind === 'begin');
  assert.deepEqual(begun.map(([, draw]) => draw), [1, 2]); near(begun.map(row => row[2]), [4400, 7150], 'each card begins with its own step, not with its answer');
  assert.deepEqual(f.receipts.filter(row => row.state === 'skipped'), [], 'no step is left as late');
  assert.equal(f.status.textContent, '');
  ports.close();
});

// K04 R1 (review of #478): an early answer that failed (network, 5xx, 409 or the 10 s request limit) made its
// step read "Filmen kunde inte spelas." when it began. The step asks once more within its own time, as before F5.
const sharedStale = () => Response.json({ error: 'shared_room_presentation_stale' }, { status: 409 });
const filmedStep = (shoeDraw, sha256 = 'd'.repeat(64)) => ({ ...source, shoeDraw, filmedTake: { profileId: 'p', takeKey: 'k' + shoeDraw, sha256 } });
for (const [label, failure] of [
  ['a 503', () => Response.json({ error: 'shared_room_presentation_unavailable' }, { status: 503 })],
  ['a stale 409', () => sharedStale()],
  ['a network error', () => { throw new TypeError('fetch failed'); }],
  ['the request time limit', () => { throw new DOMException('The operation timed out.', 'TimeoutError'); }]])
test(`an early answer that failed with ${label} is asked for again within the step, which plays without error text`, async t => {
  const f = await controllerFixture(t, { entry: { operator: 'north', roomId: 'room-a', packageRevision: 7 } });
  const base = globalThis.fetch, asked = []; let failing = true;
  globalThis.fetch = async (url, options) => {
    if (url !== '/api/presentation/select') return base(url, options);
    asked.push(JSON.parse(options.body).event.shoeDraw);
    return failing ? failure() : base(url, options);
  };
  const step = filmedStep(7);
  f.controller.state({ action: true }); f.controller.prepareSequence([step], { selectAhead: true }); await settle(); await settle();
  assert.deepEqual(asked, [7]);
  failing = false; const played = f.controller.present(plainEvent(step)); await settle(); await settle();
  assert.deepEqual(asked, [7, 7], 'the step asks once more'); assert.equal(f.jobs.length, 1);
  f.jobs[0].resolve(); assert.equal(await played, true);
  assert.equal(f.status.textContent, ''); assert.deepEqual(f.receipts.filter(row => row.event === 'deal').map(row => row.state), ['selected']);
});

test('a step whose second answer does not arrive in time is left as late without text', async t => {
  const f = await controllerFixture(t, { entry: { operator: 'north', roomId: 'room-a', packageRevision: 7 } });
  const base = globalThis.fetch, asked = []; let answer = () => Response.json({ error: 'shared_room_presentation_unavailable' }, { status: 503 });
  globalThis.fetch = async (url, options) => {
    if (url !== '/api/presentation/select') return base(url, options);
    asked.push(JSON.parse(options.body).event.shoeDraw);
    return answer(options);
  };
  f.controller.state({ action: true }); f.controller.prepareSequence([filmedStep(7), filmedStep(8)], { selectAhead: true }); await settle(); await settle();
  assert.deepEqual(asked, [7, 8]);
  answer = options => new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true }));
  const step = new AbortController(), late = f.controller.present(plainEvent(filmedStep(7)), { signal: step.signal }); await settle(); await settle();
  assert.deepEqual(asked, [7, 8, 7]);
  step.abort(Object.assign(new DOMException('Step time is over', 'AbortError'), { late: true }));
  assert.equal(await late, false); assert.equal(f.status.textContent, '', 'no "Filmen kunde inte spelas."');
  assert.deepEqual([f.receipts.at(-1).state, f.receipts.at(-1).late], ['skipped', true]);
  assert.equal(f.receipts.some(row => row.state === 'fallback'), false);
});

test('an early answer that reports a package change fails its step at once and is not asked again', async t => {
  const fresh = await controllerFixture(t, { entry: { operator: 'north', roomId: 'room-a', packageRevision: 7 } }), freshBase = globalThis.fetch;
  let selects = 0;
  globalThis.fetch = async (url, options) => url === '/api/presentation/select'
    ? (selects++, Response.json({ error: 'Package changed', code: 'studio_presentation_idle_package_changed' }, { status: 409 })) : freshBase(url, options);
  fresh.controller.state({ action: true }); fresh.controller.prepareSequence([filmedStep(7)], { selectAhead: true }); await settle(); await settle();
  assert.equal(await fresh.controller.present(plainEvent(filmedStep(7))), false);
  assert.equal(selects, 1, 'a package change is not asked again'); assert.match(fresh.status.textContent, /Ladda om spelet/);
});

// K04 R5: early answers that are dropped cancel their requests, and nothing later is asked for.
for (const drop of ['the plan ends', 'a new plan begins', 'the tab is hidden', 'the presentation closes'])
test(`early answers are dropped and their requests aborted when ${drop}`, async t => {
  const f = await controllerFixture(t, { entry: { operator: 'north', roomId: 'room-a', packageRevision: 7 } });
  const base = globalThis.fetch, signals = [];
  globalThis.fetch = (url, options) => url === '/api/presentation/select'
    ? (signals.push(options.signal), new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true })))
    : base(url, options);
  f.controller.state({ action: true }); f.controller.prepareSequence([filmedStep(7), filmedStep(8), filmedStep(9)], { selectAhead: true }); await settle();
  assert.equal(signals.length, 2); assert.equal(signals.some(signal => signal.aborted), false);
  if (drop === 'the plan ends') f.controller.state({ action: false });
  else if (drop === 'a new plan begins') f.controller.prepareSequence([filmedStep(10)]);
  else if (drop === 'the tab is hidden') f.setHidden(true);
  else f.controller.close();
  assert.equal(signals.every(signal => signal.aborted), true, 'both requests in flight are aborted');
  await settle(); await settle();
  assert.equal(signals.length, 2, 'the third step is never asked for');
});

// K04 R5: a moved window during the base loop's package read is silent also for a dealer without any idle policy.
test('a stale read of the base loop without any idle policy is silent and the next snapshot plays the same loop', async t => {
  const ownIdle = { id: 'dragan-bound-idle', fileName: 'breath.mp4', sha256: 'b'.repeat(64), src: '/api/presentation/room-idle/north/room-a/7/dragan' };
  const f = await controllerFixture(t, { dealerId: 'dragan', ownIdle, idlePolicy: false, entry: { operator: 'north', roomId: 'room-a', packageRevision: 7 } });
  const base = globalThis.fetch; let reply = () => sharedStale();
  globalThis.fetch = async (url, options) => new URL(url, 'https://game.invalid').pathname === '/api/presentation/config' ? reply() : base(url, options);
  f.controller.start(); await settle(); await settle();
  assert.equal(f.jobs.length, 0); assert.equal(f.status.textContent ?? '', '', 'no idle error and no reload prompt'); assert.equal(f.proofs, 0);
  assert.equal(f.elements.some(element => element.textContent === 'Ladda om'), false);
  reply = () => base('/api/presentation/config?dealerId=dragan', {}); f.controller.state({ action: false }); await settle(); await settle();
  assert.equal(f.jobs.length, 1, 'the next snapshot starts the same base loop'); assert.equal(f.jobs[0].take.media.sha256, ownIdle.sha256);
  f.jobs[0].options.onReceipt({ state: 'presented' }); assert.equal(f.proofs, 1);
  reply = () => Response.json({ error: 'shared_room_presentation_unavailable' }, { status: 503 }); f.jobs[0].resolve(); await settle(); await settle();
  assert.match(f.status.textContent, /^Idle: /, 'any other failure of the read still shows the idle error');
});

// K04 F5b (staging 28 Oct 2026, 1f66245b): 1 of 44 filmed steps reached 'start'. The room's shared configuration
// lists its verified media without per-video dealer fields, and its families are empty, so owned() refused every
// deal, hole, reveal and speech file: prepare() never called prepareLocalClip and each file was fetched only when
// its step began (1.2-1.6 s), after the step was over. The answers asked for early (F5) arrived in time.
const roomVideo = (id, hex) => ({ id, sha256: hex.repeat(64), fileName: id + '.mp4', src: '/api/presentation/room-video/north/room-a/7/astrid/' + id, available: true });
function roomPlayer() {
  const player = { prepared: [], warming: [], plays: [], peak: 0,
    prepareLocalClip(take) { player.prepared.push(take.media.sha256); },
    warmLocalClip(take, signal) {
      return new Promise((resolve, reject) => {
        const row = { sha256: take.media.sha256, signal, done: false, finish: () => { row.done = true; resolve(); } };
        player.warming.push(row); player.peak = Math.max(player.peak, player.warming.filter(item => !item.done).length);
        signal.addEventListener('abort', () => { row.done = true; reject(signal.reason); }, { once: true });
      });
    },
    playLocalClip(take, options) {
      player.plays.push(take.media.sha256);
      return new Promise((resolve, reject) => {
        options.onReceipt?.({ state: 'start' }); player.finish = () => resolve({ completed: true });
        options.signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true });
      });
    } };
  return player;
}
const roomEntry = { operator: 'north', roomId: 'room-a', packageRevision: 7 };
const roomConfig = { dealer: { id: 'astrid', label: 'Astrid' } };

test('a shared configuration without dealer fields still prepares the exact deal and reveal takes of the plan', async t => {
  const deal = roomVideo('deal-take', 'a'), reveal = roomVideo('reveal-take', 'b'), foreign = { ...roomVideo('foreign-take', 'c'), dealer: 'nora' };
  const player = roomPlayer();
  const f = await controllerFixture(t, { player, entry: roomEntry, configExtra: roomConfig, selectedVideo: deal,
    customInventory: { videos: [deal, reveal, foreign], families: [] } });
  const take = video => ({ profileId: 'p', takeKey: video.id, sha256: video.sha256 });
  const plan = [{ ...source, shoeDraw: 7, filmedTake: take(deal) }, { type: 'reveal', to: 'dealer', shoeDraw: 9, filmedTake: take(reveal) }];
  f.controller.state({ action: true }); f.controller.prepareSequence(plan);
  assert.deepEqual(player.prepared, [deal.sha256], 'the deal take of the bound room is prepared before its step');
  const played = f.controller.present(plainEvent(plan[0])); await settle(); await settle();
  assert.deepEqual(player.plays, [deal.sha256]);
  assert.deepEqual(player.prepared, [deal.sha256, reveal.sha256], 'the reveal take is prepared as the deal starts');
  player.finish(); assert.equal(await played, true);
  f.controller.prepareSequence([{ ...plan[0], filmedTake: take(foreign) }]);
  assert.deepEqual(player.prepared, [deal.sha256, reveal.sha256], 'a row that names another dealer is never prepared');
});

test('a shared configuration that is not bound to this dealer does not lend its unowned rows', async t => {
  const deal = roomVideo('deal-take', 'a'), player = roomPlayer();
  const f = await controllerFixture(t, { player, entry: roomEntry, configExtra: { dealer: { id: 'nora', label: 'Nora' } }, customInventory: { videos: [deal], families: [] } });
  f.controller.prepareSequence([{ ...source, shoeDraw: 7, filmedTake: { profileId: 'p', takeKey: 'deal', sha256: deal.sha256 } }]);
  assert.deepEqual(player.prepared, []);
});

test('on a fast link the answered clip files of a shared plan are downloaded two at a time before their steps, and nothing plays or shows', async t => {
  const files = { 7: roomVideo('deal-take', 'a'), 9: roomVideo('reveal-take', 'b'), 11: roomVideo('hit-take', 'c') };
  const player = roomPlayer();
  const f = await controllerFixture(t, { player, entry: roomEntry, configExtra: roomConfig, customInventory: { videos: Object.values(files), families: [] },
    connection: { downlink: 10, effectiveType: '4g', saveData: false } });
  const base = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (url !== '/api/presentation/select') return base(url, options);
    const event = JSON.parse(options.body).event, video = files[event.shoeDraw];
    return Response.json({ video, standard: video, transitions: null, projectRevision: 'p', configurationSource: 's', decision: { requestId: 'r' + event.shoeDraw, sourceEvent: event, media: {} } });
  };
  const step = (shoeDraw, type = 'deal') => ({ ...(type === 'deal' ? source : { type: 'reveal', to: 'dealer' }), shoeDraw, filmedTake: { profileId: 'p', takeKey: 'k' + shoeDraw, sha256: files[shoeDraw].sha256 } });
  f.controller.state({ action: true }); f.controller.prepareSequence([step(7), step(9, 'reveal'), step(11)], { selectAhead: true });
  for (let i = 0; i < 6; i++) await settle();
  assert.deepEqual(player.warming.map(row => row.sha256), [files[7].sha256, files[9].sha256], 'the first two answered files load at once');
  assert.equal(player.peak, 2);
  player.warming[0].finish(); for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(player.warming.map(row => row.sha256), [files[7].sha256, files[9].sha256, files[11].sha256], 'the next file loads when one is done');
  assert.equal(player.peak, 2, 'never more than two at a time');
  assert.deepEqual(player.plays, [], 'nothing plays before its step'); assert.deepEqual(f.receipts.filter(row => row.event !== 'configuration'), [], 'no receipt before its step');
  f.controller.state({ action: false });
  assert.equal(player.warming.slice(1).every(row => row.signal.aborted), true, 'a finished presentation cancels the files still loading');
});

test('warming verifies a clip into the shared buffer without a video element, and the step then reads it from the cache', async t => {
  const { PerformancePlayer } = await import('../../../services/game/public/performance-player.mjs');
  const { createVerifiedVideoBuffer } = await import('../../../services/game/public/verified-video-buffer.mjs');
  const bytes = new TextEncoder().encode('verified clip'), sha256 = createHash('sha256').update(bytes).digest('hex');
  let fetches = 0;
  const buffer = createVerifiedVideoBuffer({ fetchImpl: async () => { fetches++; return new Response(bytes); }, createUrl: () => 'blob:clip', revokeUrl() {} });
  const player = Object.assign(Object.create(PerformancePlayer.prototype), { localBuffer: buffer });
  await player.warmLocalClip({ media: { src: '/clip', sha256 } }, new AbortController().signal);
  assert.equal(fetches, 1); assert.deepEqual(buffer.snapshot(), { bytes: bytes.byteLength, entries: 1 });
  const lease = await buffer.acquire({ src: '/clip', sha256 }); assert.equal(lease.cached, true); lease.release(); assert.equal(fetches, 1);
  const cancelled = new AbortController(); cancelled.abort();
  await assert.rejects(player.warmLocalClip({ media: { src: '/other', sha256: 'f'.repeat(64) } }, cancelled.signal), { name: 'AbortError' });
});

// K04 F4b (staging 28 Oct 2026, 1f66245b): 0.98 s after Nästa runda the room-idle download answered 409
// shared_room_presentation_stale. The verified buffer reports that as local_film_unavailable with the server's
// code in serverCode, so the status read "Idle: Local film unavailable", the dealer place "Dealern kunde inte
// visas.", and the dealer did not return for at least 37 s.
for (const withPolicy of [false, true])
test(`a stale room-idle download is silent and the next snapshot brings the same dealer loop back (policy=${withPolicy})`, async t => {
  const { createVerifiedVideoBuffer } = await import('../../../services/game/public/verified-video-buffer.mjs');
  const stale = await createVerifiedVideoBuffer({ fetchImpl: async () => Response.json({ error: 'shared_room_presentation_stale' }, { status: 409 }) })
    .acquire({ src: '/api/presentation/room-idle/north/room-a/7/linnea', sha256: 'a'.repeat(64) }).catch(error => error);
  assert.deepEqual([stale.code, stale.status, stale.serverCode], ['local_film_unavailable', 409, 'shared_room_presentation_stale']);
  const id = '00000000-0000-4000-8000-000000000093', familyId = 'linnea/idle.ready/ready';
  const video = { id, fileName: 'idle.mp4', sha256: 'a'.repeat(64), src: '/api/presentation/room-idle/north/room-a/7/linnea', dealer: 'linnea', familyId, role: 'standard', available: true };
  const idlePolicy = withPolicy ? { schemaVersion: 1, familyId, base: [{ videoId: id, weight: 100, durationMs: 1000 }], variants: [] } : false;
  const errors = [];
  const f = await controllerFixture(t, { dealerId: 'linnea', ownIdle: video, selectedVideo: video, idlePolicy, entry: roomEntry, onError: error => errors.push(error),
    customInventory: { videos: [video], families: [{ id: familyId, dealerId: 'linnea', playbackType: 'idle-pool', standardIds: [id], variantIds: [] }] } });
  f.controller.start(); await settle(); await settle(); assert.equal(f.jobs.length, 1);
  f.jobs[0].reject(stale); await settle(); await settle();
  assert.equal(f.status.textContent ?? '', '', 'no raw "Idle: Local film unavailable"'); assert.deepEqual(errors, [], 'the dealer place is not marked as failed');
  assert.equal(f.jobs.length, 1, 'the same loop is not asked for again at once');
  f.controller.state({ action: false }); await settle(); await settle();
  assert.equal(f.jobs.length, 2, 'the next snapshot brings the dealer back without a reload'); assert.equal(f.jobs[1].take.media.sha256, video.sha256);
  f.jobs[1].reject(Object.assign(new Error('Local film unavailable'), { code: 'local_film_unavailable', status: 404, retryable: false })); await settle(); await settle();
  assert.match(f.status.textContent, /^Idle: /, 'a missing file is still reported'); assert.equal(errors.length, 1);
});

// Production 6 Nov 2026 (Arga Clownen, room 40d63078, 21:55:45): 94 s into the room the room-video of the scheduled
// scratch answered 409 shared_room_presentation_stale. No snapshot followed, and the dealer stood still for 118 s.
const staleRoomVideo = async id => createVerifiedVideoBufferFor(async () => Response.json({ error: 'shared_room_presentation_stale' }, { status: 409 }))
  .then(buffer => buffer.acquire({ src: '/api/presentation/room-video/north/room-a/7/linnea/' + id, sha256: 'b'.repeat(64) })).catch(error => error);
async function createVerifiedVideoBufferFor(fetchImpl) {
  const { createVerifiedVideoBuffer } = await import('../../../services/game/public/verified-video-buffer.mjs');
  return createVerifiedVideoBuffer({ fetchImpl });
}
test('a stale answer on a scheduled idle clip plays the base loop at once, and the clip comes again at its next time', async t => {
  let now = 0; t.mock.method(performance, 'now', () => now);
  const base = '00000000-0000-4000-8000-000000000094', scratch = '00000000-0000-4000-8000-000000000095', familyId = 'linnea/idle.ready/ready';
  const idlePolicy = { schemaVersion: 1, familyId, base: [{ videoId: base, weight: 100, durationMs: 1000 }],
    variants: [{ videoId: scratch, durationMs: 1000, use: 'automatic', automatic: { averageEveryMs: 5000, jitterMs: 0, cooldownMs: 5000, maxPerMinute: 12 } }] };
  const videos = [base, scratch].map((id, i) => ({ id, dealer: 'linnea', familyId, role: i ? 'variant' : 'standard', available: true, fileName: id + '.mp4',
    sha256: (i ? 'b' : 'a').repeat(64), src: '/api/presentation/room-video/north/room-a/7/linnea/' + id }));
  const errors = [];
  const f = await controllerFixture(t, { dealerId: 'linnea', ownIdle: videos[0], idlePolicy, entry: roomEntry, idleConfigRead: false, onError: error => errors.push(error),
    customInventory: { videos, families: [{ id: familyId, dealerId: 'linnea', playbackType: 'idle-pool', standardIds: [base], variantIds: [scratch] }] } });
  const played = () => f.jobs.map(job => job.take.media.sha256[0]).join('');
  f.controller.start(); await settle();
  f.jobs[0].options.onReceipt({ state: 'start' }); f.jobs[0].options.onReceipt({ state: 'presented' });
  now = 6000; f.jobs[0].resolve(); await settle(); assert.equal(played(), 'ab', 'the scratch is due after the base');
  const stale = await staleRoomVideo(scratch); assert.equal(stale.serverCode, 'shared_room_presentation_stale');
  f.jobs[1].reject(stale); await settle(); await settle();
  assert.equal(played(), 'aba', 'the base loop plays at once, the dealer is not left still');
  assert.equal(f.status.textContent ?? '', ''); assert.deepEqual(errors, [], 'a stale answer is not a failed dealer');
  f.jobs[2].options.onReceipt({ state: 'start' }); f.jobs[2].options.onReceipt({ state: 'presented' });
  now = 9000; f.jobs[2].resolve(); await settle(); assert.equal(played(), 'abaa', 'no new ask for the scratch before its next time');
  f.jobs[3].options.onReceipt({ state: 'start' }); f.jobs[3].options.onReceipt({ state: 'presented' });
  now = 12000; f.jobs[3].resolve(); await settle(); assert.equal(played(), 'abaab', 'the scratch is not marked failed; it comes again at its next time');
});

test('a stale base loop is asked for again after 2, 5, 15 and 30 s, then waits for the room\'s next snapshot; a frame restores the budget', async t => {
  const errors = [];
  const f = await controllerFixture(t, { dealerId: 'nora', ownIdle: { id: 'own', fileName: 'own.mp4', sha256: 'a'.repeat(64) }, onError: error => errors.push(error) });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stale = () => Object.assign(new Error('Local film unavailable'), { code: 'local_film_unavailable', status: 409, retryable: false, serverCode: 'shared_room_presentation_stale' });
  f.controller.start(); await flushIdle(); assert.equal(f.jobs.length, 1);
  for (const [index, wait] of [2000, 5000, 15000, 30000].entries()) {
    f.jobs.at(-1).reject(stale()); await flushIdle();
    t.mock.timers.tick(wait - 1); await flushIdle(); assert.equal(f.jobs.length, index + 1, `not before ${wait} ms`);
    t.mock.timers.tick(1); await flushIdle(); assert.equal(f.jobs.length, index + 2, `again after ${wait} ms`);
    assert.deepEqual(f.jobs.at(-1).take, f.jobs[0].take, 'the same exact loop');
  }
  f.jobs.at(-1).reject(stale()); await flushIdle(); t.mock.timers.tick(120000); await flushIdle();
  assert.equal(f.jobs.length, 5, 'a spent budget asks for nothing more');
  assert.equal(f.status.textContent ?? '', ''); assert.deepEqual(errors, []);
  f.controller.state({ action: false }); await flushIdle(); assert.equal(f.jobs.length, 6, 'the room\'s next snapshot brings the loop back');
  f.jobs[5].options.onReceipt({ state: 'presented' });
  f.jobs[5].reject(stale()); await flushIdle(); t.mock.timers.tick(2000); await flushIdle();
  assert.equal(f.jobs.length, 7, 'a shown frame restores the budget');
});

// K04 F7 (rerun 4 on 6a158180, 400 kbit/s): the lookahead downloaded two 1.1-1.6 MB takes at a time, more at every
// plan, beside the dealer's first idle film (912 kB). The idle never finished and the dealer was not shown in three of
// four runs (183 s in the fourth; 68.6 s before #481; 54.9 s with every clip download blocked). Fast 3G: 50.7 s
// against 23.2 s. The dealer's idle file now goes first, and a slow or unknown link warms one file at a time.
function slowRoomPlayer() {
  const player = roomPlayer(), base = player.playLocalClip;
  player.idleShown = false;
  player.playLocalClip = (take, options) => {
    if (take.media.sha256 !== idleFile.sha256) return base(take, options);
    player.plays.push(take.media.sha256);
    return new Promise((resolve, reject) => {
      player.showIdle = () => { player.idleShown = true; options.onReceipt?.({ state: 'start' }); options.onReceipt?.({ state: 'presented' }); };
      options.signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true });
    });
  };
  return player;
}
const idleFile = { id: 'astrid-idle', fileName: 'Astrids grundloop', sha256: 'd'.repeat(64), src: '/api/presentation/room-idle/north/room-a/7/astrid' };
async function slowLinkRoom(t, { connection } = {}) {
  const files = { 7: roomVideo('deal-take', 'a'), 9: roomVideo('reveal-take', 'b'), 11: roomVideo('hit-take', 'c') };
  const player = slowRoomPlayer();
  // The room's saved baseline (resumeOwnIdle), not the seed project's rotation policy.
  const f = await controllerFixture(t, { player, ownIdle: idleFile, idlePolicy: { familyId: 'astrid/none' }, entry: roomEntry, configExtra: roomConfig, idleConfigRead: false,
    customInventory: { videos: Object.values(files), families: [] }, ...(connection ? { connection } : {}) });
  const base = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (url !== '/api/presentation/select') return base(url, options);
    const event = JSON.parse(options.body).event, video = files[event.shoeDraw];
    return Response.json({ video, standard: video, transitions: null, projectRevision: 'p', configurationSource: 's', decision: { requestId: 'r' + event.shoeDraw, sourceEvent: event, media: {} } });
  };
  const step = (shoeDraw, type = 'deal') => ({ ...(type === 'deal' ? source : { type: 'reveal', to: 'dealer' }), shoeDraw, filmedTake: { profileId: 'p', takeKey: 'k' + shoeDraw, sha256: files[shoeDraw].sha256 } });
  return { f, player, files, plan: [step(7), step(9, 'reveal'), step(11)] };
}

test('the dealer’s idle file downloads before any lookahead file; a slow or unknown link then warms one file at a time', async t => {
  const { f, player, files, plan } = await slowLinkRoom(t);
  f.controller.start(); for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(player.warming.map(row => row.sha256), [idleFile.sha256], 'the idle file is pinned first');
  f.controller.state({ action: true }); f.controller.prepareSequence(plan, { selectAhead: true }); for (let i = 0; i < 8; i++) await settle();
  assert.deepEqual(player.warming.map(row => row.sha256), [idleFile.sha256], 'no lookahead file while the idle file loads');
  assert.deepEqual(player.prepared, [], 'the next step is not prepared either');
  assert.equal(player.warming[0].signal.aborted, false, 'an action that stops the idle playback keeps its download');
  player.warming[0].finish(); for (let i = 0; i < 6; i++) await settle();
  assert.deepEqual(player.prepared, [files[7].sha256], 'the deferred step is prepared once the idle file is in');
  assert.deepEqual(player.warming.slice(1).map(row => row.sha256), [files[7].sha256], 'then one file at a time');
  player.warming[1].finish(); for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(player.warming.slice(1).map(row => row.sha256), [files[7].sha256, files[9].sha256]);
  assert.equal(player.peak, 1, 'never two lookahead files at once on an unknown link');
});

test('once the dealer has been shown, the lookahead no longer waits for later idle films', async t => {
  const { f, player, files, plan } = await slowLinkRoom(t, { connection: { downlink: 0.4, effectiveType: '2g', saveData: false } });
  f.controller.start(); for (let i = 0; i < 4; i++) await settle();
  player.warming[0].finish(); for (let i = 0; i < 4; i++) await settle();
  player.showIdle(); assert.equal(f.proofs > 0, true, 'the dealer shows its idle');
  f.controller.state({ action: true }); f.controller.prepareSequence(plan, { selectAhead: true }); for (let i = 0; i < 8; i++) await settle();
  assert.deepEqual(player.prepared, [files[7].sha256]); assert.deepEqual(player.warming.slice(1).map(row => row.sha256), [files[7].sha256]);
  assert.equal(player.peak, 1, 'a 2g link warms one file at a time');
});

// K04 F5c (rerun 4): 0 of 19 filmed steps of a plan after the player's decision reached start (hit card, reveal after
// stand, dealer draws). The plan starts with its filmed step at once, and each file was only warmed when the server's
// selection answered (median 3.3 s, p90 5.4 s in staging). The plan already names each step's exact take: its files
// are downloaded from the start of the plan, in order, before any answer. The answer still decides what plays.
test('a plan after a decision downloads its planned takes before the server answers; the answer still decides the film', async t => {
  const reveal = roomVideo('reveal-take', 'b'), draw = roomVideo('dealer-take', 'c'), files = { 9: reveal, 10: draw };
  const player = roomPlayer(), answers = [];
  const f = await controllerFixture(t, { player, entry: roomEntry, configExtra: roomConfig, customInventory: { videos: [reveal, draw], families: [] } });
  const base = globalThis.fetch;
  globalThis.fetch = (url, options) => {
    if (url !== '/api/presentation/select') return base(url, options);
    const event = JSON.parse(options.body).event, video = files[event.shoeDraw];
    return new Promise(resolve => answers.push({ shoeDraw: event.shoeDraw, answer: () => resolve(Response.json({ video, standard: video, transitions: null,
      projectRevision: 'p', configurationSource: 's', decision: { requestId: 'r' + event.shoeDraw, sourceEvent: event, media: {} } })) }));
  };
  const take = video => ({ profileId: 'p', takeKey: video.id, sha256: video.sha256 });
  const plan = [{ type: 'reveal', to: 'dealer', shoeDraw: 9, filmedTake: take(reveal) }, { type: 'deal', to: 'dealer', box: null, shoeDraw: 10, faceDown: false, filmedTake: take(draw) }];
  f.controller.state({ action: true }); f.controller.prepareSequence(plan, { selectAhead: true }); for (let i = 0; i < 6; i++) await settle();
  assert.equal(answers.length, 2, 'both selections are asked for at once');
  assert.deepEqual(player.prepared, [reveal.sha256], 'the reveal take is prepared before its step');
  assert.deepEqual(player.warming.map(row => row.sha256), [reveal.sha256], 'the planned takes download before any answer, one at a time');
  player.warming[0].finish(); for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(player.warming.map(row => row.sha256), [reveal.sha256, draw.sha256], 'the dealer draw follows before its answer');
  assert.deepEqual(player.plays, [], 'nothing plays before its step and its answer');
  const playing = f.controller.present({ type: 'reveal', to: 'dealer', shoeDraw: 9 }); await settle();
  assert.deepEqual(player.plays, [], 'the reveal waits for the server’s answer');
  answers.find(row => row.shoeDraw === 9).answer(); for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(player.plays, [reveal.sha256], 'then it starts with its prepared file'); player.finish(); assert.equal(await playing, true);
});

// K04 F5c, server half (#506): a native room's delivered plan carries each filmed step's server choice,
// filmedTake { profileId, takeKey, id, sha256 } and filmedTransitions { before, after } ({ id, sha256 } | null),
// computed as POST /api/presentation/select would (median 3.3 s in staging). The step plays it at once from this
// dealer's verified media, matched by sha256 in the bound configuration; select stays the reserve.
function planStep(take, before = null, after = null) {
  const ref = video => video ? { id: video.id, sha256: video.sha256 } : null;
  return { type: 'reveal', to: 'dealer', shoeDraw: 9, filmedTake: { profileId: 'p', takeKey: 'flip', ...ref(take) }, filmedTransitions: { before: ref(before), after: ref(after) } };
}
async function planRoom(t, videos) {
  const player = roomPlayer(), selects = [], answers = [];
  const f = await controllerFixture(t, { player, entry: roomEntry, configExtra: roomConfig, customInventory: { videos, families: [] } });
  const base = globalThis.fetch;
  globalThis.fetch = (url, options) => {
    if (url !== '/api/presentation/select') return base(url, options);
    const event = JSON.parse(options.body).event; selects.push(event);
    return new Promise(resolve => answers.push(video => resolve(Response.json({ video, standard: video, transitions: null, projectRevision: 'p', configurationSource: 's',
      decision: { requestId: 'r', sourceEvent: event, media: {} } }))));
  };
  return { f, player, selects, answers };
}

test('after stand the reveal of a plan that carries its server choice reaches start without any select answer', async t => {
  const reveal = roomVideo('reveal-take', 'b'), toShoe = roomVideo('to-shoe', 'e');
  const { f, player, selects } = await planRoom(t, [reveal, toShoe]);
  const step = planStep(reveal, toShoe), seen = [];
  f.controller.state({ action: true }); f.controller.prepareSequence([step], { selectAhead: true }); for (let i = 0; i < 6; i++) await settle();
  assert.deepEqual(selects, [], 'no select for a step the plan already chose');
  assert.deepEqual(player.warming.map(row => row.sha256), [toShoe.sha256], 'its files warm as the plan arrives, in order');
  player.warming[0].finish(); for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(player.warming.map(row => row.sha256), [toShoe.sha256, reveal.sha256]);
  const playing = f.controller.present(step, { onSelected: (video, source) => seen.push([video.sha256, video.filmedTake, source]) });
  for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(player.plays, [toShoe.sha256], 'the entry clip starts at once');
  player.finish(); for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(player.plays, [toShoe.sha256, reveal.sha256], 'then the chosen take');
  assert.deepEqual(seen, [[reveal.sha256, { profileId: 'p', takeKey: 'flip' }, { type: 'reveal', to: 'dealer', shoeDraw: 9 }]],
    'the card follows the server’s pose chain; the committed event carries no choice fields');
  const selected = f.receipts.find(row => row.event === 'reveal' && row.state === 'selected');
  assert.equal(selected.provider, 'filmed-deal-sequence');
  player.finish(); assert.equal(await playing, true); assert.deepEqual(selects, [], 'select was never needed');
});

test('a plan choice this dealer’s media cannot match falls back to select with the committed event only', async t => {
  const reveal = roomVideo('reveal-take', 'b'), unknown = roomVideo('unknown-take', 'f');
  const { f, player, selects, answers } = await planRoom(t, [reveal]);
  for (const step of [planStep(unknown), planStep(reveal, unknown)]) {
    selects.length = 0; answers.length = 0; const before = player.plays.length;
    const playing = f.controller.present(step); for (let i = 0; i < 4; i++) await settle();
    assert.deepEqual(selects, [{ type: 'reveal', to: 'dealer', shoeDraw: 9 }], 'select gets the committed event, never the plan’s choice');
    assert.equal(player.plays.length, before, 'nothing plays before the answer');
    answers[0](reveal); for (let i = 0; i < 4; i++) await settle();
    assert.equal(player.plays.length, before + 1); assert.equal(player.plays.at(-1), reveal.sha256);
    player.finish(); assert.equal(await playing, true);
  }
});

// Speech lag (preview 28 Oct 2026, 48 lines in 17 hands): a shared room lists no families, so no spoken line was
// prepared or warmed. Each one waited for select (0.9-4.3 s), then its GET (TTFB 0.5-4.4 s), then its hash.
// Synthetic approved recorded takes of PAOW's lines; no real media.
function speechRow(lineId, hex, { language = 'sv', dealerId = 'paow', id = `${lineId}-${language}`, bytes = 750000 } = {}) {
  const sha256 = hex.repeat(64);
  const value = { schemaVersion: 1, dealerId, lineId, takeId: `${lineId}_1`, language, exactText: 'En syntetisk testreplik.',
    videoSha256: sha256, audioSha256: 'e'.repeat(64), indexSha256: 'f'.repeat(64), fps: 24, frameCount: 72, audioDelayMs: 0,
    entryPose: 'VILA', exitPose: 'VILA', calibrationRevision: 'fixture-calibration-v1', recording: { status: 'pending' }, review: { status: 'pending' } };
  const identity = recordedSpeechIdentity(value), by = 'fixture-reviewer', at = '2026-10-28T00:00:00.000Z';
  value.recording = { status: 'verified-recording', by, at, identity: structuredClone(identity) };
  value.review = { status: 'approved', by, at, identity: structuredClone(identity) };
  return { id, sha256, fileName: id + '.mp4', src: `/api/presentation/room-video/north/room-a/7/${dealerId}/${id}`, available: true, contentType: 'video/mp4', bytes, recordedSpeech: value };
}
const speechRoom = { dealer: { id: 'paow', label: 'PAOW' } }, speechModes = { speak: 'off', idle: 'off', deal: 'off', reveal: 'off' };
const plannedDeal = video => ({ ...source, shoeDraw: 7, filmedTake: { profileId: 'p', takeKey: 'k', id: video.id, sha256: video.sha256 }, filmedTransitions: { before: null, after: null } });
const selectsOf = f => f.requests.filter(request => request.url === '/api/presentation/select');

test('a shared room without families prepares and warms each spoken line by its recorded take, never ahead of the plan\'s first card', async t => {
  const deal = roomVideo('deal-take', 'a'), goodluck = speechRow('goodluck', '1'), lose = speechRow('lose', '2'), english = speechRow('goodluck', '3', { language: 'en' });
  const player = roomPlayer();
  const f = await controllerFixture(t, { player, dealerId: 'paow', entry: roomEntry, configExtra: speechRoom, openclaw: speechModes,
    customInventory: { videos: [deal, goodluck, lose, english], families: [] } });
  const plan = [{ type: 'speak', line: 'goodluck', blocking: true }, plannedDeal(deal), { type: 'speak', line: 'lose' }];
  f.controller.state({ action: true }); f.controller.prepareSequence(plan, { selectAhead: true, language: 'sv' });
  for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(player.prepared, [goodluck.sha256], 'the opening line is prepared in the hidden element, found by its recorded line');
  assert.deepEqual(player.warming.map(row => row.sha256), [deal.sha256], 'one file at a time on an unknown link: the first card goes first');
  player.warming[0].finish(); for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(player.warming.map(row => row.sha256), [deal.sha256, goodluck.sha256]);
  player.warming[1].finish(); for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(player.warming.map(row => row.sha256), [deal.sha256, goodluck.sha256, lose.sha256], 'then the plan in order; the English take of goodluck is never fetched');
  assert.deepEqual(selectsOf(f), [], 'warming asks the server nothing');
});

test('without the room\'s language only an unambiguous line is prepared, and the plan\'s speechTake is the exact clip', async t => {
  const goodluck = speechRow('goodluck', '1'), lose = speechRow('lose', '2'), english = speechRow('goodluck', '3', { language: 'en' });
  const player = roomPlayer();
  const f = await controllerFixture(t, { player, dealerId: 'paow', entry: roomEntry, configExtra: speechRoom, openclaw: speechModes, customInventory: { videos: [goodluck, lose, english], families: [] } });
  f.controller.prepareSequence([{ type: 'speak', line: 'goodluck' }]);
  assert.deepEqual(player.prepared, [], 'two languages and no plan language: select chooses');
  f.controller.prepareSequence([{ type: 'speak', line: 'lose' }]);
  assert.deepEqual(player.prepared, [lose.sha256]);
  f.controller.prepareSequence([{ type: 'speak', line: 'goodluck' }], { language: 'sv' });
  assert.deepEqual(player.prepared, [lose.sha256, goodluck.sha256], 'the plan\'s language decides');
  f.controller.prepareSequence([{ type: 'speak', line: 'goodluck', speechTake: { id: english.id, sha256: english.sha256 } }]);
  assert.deepEqual(player.prepared, [lose.sha256, goodluck.sha256, english.sha256]);
});

test('a spoken line with the plan\'s speechTake plays at once without select in the off mode; an old engine or an unknown clip asks select as before', async t => {
  const goodluck = speechRow('goodluck', '1'), player = roomPlayer();
  const f = await controllerFixture(t, { player, dealerId: 'paow', entry: roomEntry, configExtra: speechRoom, openclaw: speechModes, selectedVideo: goodluck,
    customInventory: { videos: [goodluck], families: [] } });
  const line = { type: 'speak', line: 'goodluck', blocking: true, speechTake: { id: goodluck.id, sha256: goodluck.sha256 } };
  f.controller.state({ action: true });
  const played = f.controller.present(line); await settle(); await settle();
  assert.deepEqual(selectsOf(f), [], 'no select round trip');
  assert.deepEqual(player.plays, [goodluck.sha256]);
  const selected = f.receipts.find(row => row.event === 'speech' && row.state === 'selected');
  assert.equal(selected.provider, 'planned-speech'); assert.equal(selected.mode, 'off'); assert.deepEqual(selected.sourceEvent, { type: 'speak', line: 'goodluck', blocking: true });
  player.finish(); assert.equal(await played, true);
  for (const [label, event] of [['an old engine', { type: 'speak', line: 'goodluck', blocking: true }],
    ['an unknown clip', { ...line, speechTake: { id: goodluck.id, sha256: '9'.repeat(64) } }]]) {
    const before = selectsOf(f).length, playing = f.controller.present(event); await settle(); await settle();
    assert.equal(selectsOf(f).length, before + 1, label);
    assert.deepEqual(JSON.parse(selectsOf(f).at(-1).options.body).event, { type: 'speak', line: 'goodluck', blocking: true }, `${label}: select gets the committed event`);
    player.finish(); assert.equal(await playing, true, label);
  }
});

for (const [label, openclaw] of [['speech selected at random', { ...speechModes, speak: 'random' }], ['idle following rules', { ...speechModes, idle: 'rules' }]])
test(`a room with ${label} still asks select for a spoken line that carries speechTake`, async t => {
  const goodluck = speechRow('goodluck', '1'), player = roomPlayer();
  const f = await controllerFixture(t, { player, dealerId: 'paow', entry: roomEntry, configExtra: speechRoom, openclaw, selectedVideo: goodluck, customInventory: { videos: [goodluck], families: [] } });
  f.controller.state({ action: true });
  const played = f.controller.present({ type: 'speak', line: 'goodluck', speechTake: { id: goodluck.id, sha256: goodluck.sha256 } }); await settle(); await settle();
  assert.equal(selectsOf(f).length, 1); player.finish(); assert.equal(await played, true);
});

// The table's sound button ran state({}), which stops the film that plays: it cut the line it was meant to make heard.
test('the sound toggle changes only the playing line\'s video.muted: it never stops, restarts or selects the line again', async t => {
  let mutedNow = true; const elements = [], plays = [];
  const goodluck = speechRow('goodluck', '1'), ownIdle = { id: 'paow-idle', fileName: 'idle.mp4', sha256: 'b'.repeat(64), src: '/api/presentation/room-idle/north/room-a/7/paow' };
  const player = { playLocalClip(take, options) {
    const video = { muted: options.muted }; elements.push(video); options.onVideo?.(video); plays.push(options);
    return new Promise((resolve, reject) => { player.finish = () => resolve({ completed: true });
      options.signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true }); }); } };
  const f = await controllerFixture(t, { player, dealerId: 'paow', ownIdle, idlePolicy: false, entry: roomEntry, configExtra: speechRoom, openclaw: speechModes,
    idleConfigRead: false, customInventory: { videos: [goodluck], families: [] }, muted: () => mutedNow });
  f.controller.state({ action: true });
  const playing = f.controller.present({ type: 'speak', line: 'goodluck', speechTake: { id: goodluck.id, sha256: goodluck.sha256 } }); await settle(); await settle();
  assert.equal(elements.length, 1); assert.equal(elements[0].muted, true, 'the line starts as the player left the sound');
  mutedNow = false; f.controller.sound();
  assert.equal(elements[0].muted, false, 'the line that plays is heard at once');
  mutedNow = true; f.controller.sound();
  assert.equal(elements[0].muted, true);
  assert.equal(plays[0].signal.aborted, false, 'the line plays on'); assert.equal(plays.length, 1, 'nothing restarts'); assert.deepEqual(selectsOf(f), []);
  player.finish(); assert.equal(await playing, true);
  f.controller.state({ action: false }); await settle(); await settle();
  assert.equal(elements.length, 2, 'the dealer rests in its idle film'); mutedNow = false; f.controller.sound();
  assert.equal(elements[1].muted, true, 'an idle film stays silent');
});

// Smet slut (Jakob 11 Nov 2026): the server's recorded line outside every plan plays the exact take it named, with sound,
// and gives the dealer back to the idle film, also when an answer took the dealer from it.
test('playRecordedLine plays only the named approved take of the line, with sound and without select, and always releases the stage', async t => {
  const elements = [], plays = [];
  const nofunds = speechRow('nofunds', '3'), lose = speechRow('lose', '2'), ownIdle = { id: 'paow-idle', fileName: 'idle.mp4', sha256: 'b'.repeat(64), src: '/api/presentation/room-idle/north/room-a/7/paow' };
  const player = { playLocalClip(take, options) {
    const video = { muted: options.muted, sha256: take.media.sha256 }; elements.push(video); options.onVideo?.(video); plays.push(options);
    return new Promise((resolve, reject) => { player.finish = () => resolve({ completed: true });
      options.signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true }); }); } };
  const f = await controllerFixture(t, { player, dealerId: 'paow', ownIdle, idlePolicy: false, entry: roomEntry, configExtra: speechRoom, openclaw: speechModes,
    idleConfigRead: false, customInventory: { videos: [nofunds, lose], families: [] }, muted: () => false });
  const ref = row => ({ id: row.id, sha256: row.sha256 });
  for (const [label, line, value] of [['an unknown clip', 'nofunds', { id: nofunds.id, sha256: '9'.repeat(64) }], ['another line\'s take', 'nofunds', ref(lose)], ['no take', 'nofunds', null]])
    assert.equal(await f.controller.playRecordedLine(line, value), false, label);
  assert.equal(elements.length, 0, 'nothing played');
  const played = f.controller.playRecordedLine('nofunds', ref(nofunds)); await settle(); await settle();
  assert.deepEqual(elements.map(row => [row.sha256, row.muted]), [[nofunds.sha256, false]], 'the named take, heard');
  assert.equal(await f.controller.playRecordedLine('nofunds', ref(nofunds)), false, 'one at a time');
  player.finish(); assert.equal(await played, true); await settle(); await settle();
  assert.equal(elements.at(-1).sha256, ownIdle.sha256, 'the dealer rests in its idle film after the line');
  assert.deepEqual(selectsOf(f), [], 'no select round trip');
  // An answer takes the dealer at once; when it ends the idle returns, never a stage the line still held.
  const cut = f.controller.playRecordedLine('nofunds', ref(nofunds)); await settle(); await settle();
  assert.equal(elements.at(-1).sha256, nofunds.sha256);
  f.controller.state({ speech: true }); assert.equal(plays.at(-1).signal.aborted, true, 'the answer takes the dealer'); assert.equal(await cut, false);
  const before = elements.length; f.controller.state({ speech: false }); await settle(); await settle();
  assert.equal(elements.length, before + 1); assert.equal(elements.at(-1).sha256, ownIdle.sha256, 'the idle returns after the answer');
  f.controller.state({ action: true });
  assert.equal(await f.controller.playRecordedLine('nofunds', ref(nofunds)), false, 'never over a step');
});

// A silent gesture (capability v45) in a speech slot: the dealer gestures. Nothing waits for sound or a click.
const gestureRow = (lineId, hex, id = `${lineId}-gesture`) => ({ id, sha256: hex.repeat(64), fileName: id + '.mp4',
  src: `/api/presentation/room-video/north/room-a/7/paow/${id}`, available: true, contentType: 'video/mp4', bytes: 90000, silentGesture: true });
function soundPolicyPlayer() {
  // A browser that refuses unmuted sound before the player's first click: an audible line waits for the sound control.
  const player = { plays: [], elements: [], prepareLocalClip() {},
    playLocalClip(take, options) {
      const video = { muted: options.muted }; player.elements.push(video); options.onVideo?.(video); player.plays.push({ sha256: take.media.sha256, options });
      if (!options.muted) return new Promise((resolve, reject) => { options.onSoundBlocked?.(() => resolve({ completed: true }));
        options.signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true }); });
      options.onReceipt?.({ state: 'start' }); options.onReceipt?.({ state: 'presented' });
      return Promise.resolve({ completed: true }); } };
  return player;
}
test('a spoken line on a silent slot plays its gesture muted at once, with sound on: no sound control, click or select', async t => {
  const hush = gestureRow('goodluck', '6'), lose = speechRow('lose', '2'), player = soundPolicyPlayer();
  let mutedNow = false;
  const f = await controllerFixture(t, { player, dealerId: 'paow', entry: roomEntry, configExtra: speechRoom, openclaw: speechModes,
    customInventory: { videos: [hush, lose], families: [] }, muted: () => mutedNow });
  f.controller.state({ action: true });
  const played = await f.controller.present({ type: 'speak', line: 'goodluck', blocking: true, speechTake: { id: hush.id, sha256: hush.sha256 } });
  assert.equal(played, true, 'the step ends with its film');
  assert.deepEqual(player.plays.map(row => row.sha256), [hush.sha256]);
  assert.equal(player.plays[0].options.muted, true); assert.equal(Object.hasOwn(player.plays[0].options, 'onSoundBlocked'), false, 'nothing waits for sound');
  assert.deepEqual(selectsOf(f), [], 'the plan\'s speechTake is the gesture');
  assert.equal(f.elements.some(el => String(el.className).includes('local-presentation-sound')), false, 'no sound control is offered');
  const selected = f.receipts.find(row => row.event === 'speech' && row.state === 'selected');
  assert.equal(selected.provider, 'planned-speech');
  // The recorded line of the same hand still asks for sound as before.
  const recorded = f.controller.present({ type: 'speak', line: 'lose', speechTake: { id: lose.id, sha256: lose.sha256 } }); await settle(); await settle();
  assert.equal(player.plays[1].options.muted, false); assert.equal(typeof player.plays[1].options.onSoundBlocked, 'function');
  assert.equal(f.elements.some(el => String(el.className).includes('local-presentation-sound')), true, 'a recorded line offers the sound control');
  f.controller.close(); assert.equal(await recorded, false);
});
test('select\'s silent gesture answer plays muted, and the sound toggle never unmutes it', async t => {
  const hush = gestureRow('lose', '7'), player = soundPolicyPlayer();
  let mutedNow = true, finish;
  player.playLocalClip = (take, options) => { const video = { muted: options.muted }; player.elements.push(video); options.onVideo?.(video);
    player.plays.push({ sha256: take.media.sha256, options });
    return new Promise((resolve, reject) => { finish = () => resolve({ completed: true });
      options.signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true }); }); };
  const f = await controllerFixture(t, { player, dealerId: 'paow', entry: roomEntry, configExtra: speechRoom, openclaw: speechModes, selectedVideo: hush,
    customInventory: { videos: [hush], families: [] }, muted: () => mutedNow });
  f.controller.state({ action: true });
  const playing = f.controller.present({ type: 'speak', line: 'lose' }); await settle(); await settle();
  assert.equal(selectsOf(f).length, 1, 'without speechTake select chooses, as for any line');
  assert.equal(player.plays[0].options.muted, true);
  mutedNow = false; f.controller.sound();
  assert.equal(player.elements[0].muted, true, 'a gesture stays muted when the player turns sound on');
  finish(); assert.equal(await playing, true);
});

test('playLocalFilm hands its owner the element before it plays, with the sound it starts with', async t => {
  const { page, host } = filmFixture(t), owner = new AbortController(), video = page.createElement('video'); let handed;
  const result = playLocalFilm({ host, video, src: 'blob:speech', muted: true, signal: owner.signal, onVideo: element => { handed = { element, playCalls: element.playCalls, muted: element.muted }; } });
  void result.catch(() => {}); t.after(() => owner.abort());
  assert.deepEqual(handed, { element: video, playCalls: 0, muted: true });
});

// After the dealer's first frame every spoken line is warmed, one at a time, only between presentations.
function speechWarmPlayer() {
  const player = { warming: [], plays: [],
    warmLocalClip(take, signal) { return new Promise((resolve, reject) => {
      const row = { sha256: take.media.sha256, signal, done: false, finish: () => { row.done = true; resolve(); }, fail: () => { row.done = true; reject(new Error('Local film unavailable')); } };
      player.warming.push(row); signal.addEventListener('abort', () => { row.done = true; reject(signal.reason); }, { once: true }); }); },
    playLocalClip(take, options) { player.plays.push({ take, options }); return new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true }); }); } };
  player.loading = () => player.warming.filter(row => !row.done);
  return player;
}
async function speechWarmFixture(t, { connection, extra = [] } = {}) {
  const lines = { placebets: speechRow('placebets', '4'), goodluck: speechRow('goodluck', '1'), lose: speechRow('lose', '2'), english: speechRow('lose', '5', { language: 'en' }) };
  const ownIdle = { id: 'paow-idle', fileName: 'idle.mp4', sha256: 'b'.repeat(64), src: '/api/presentation/room-idle/north/room-a/7/paow' };
  const player = speechWarmPlayer();
  const f = await controllerFixture(t, { player, dealerId: 'paow', ownIdle, idlePolicy: false, entry: roomEntry, configExtra: speechRoom, openclaw: speechModes, idleConfigRead: false,
    filmedMaterial: { language: 'sv' }, customInventory: { videos: [...Object.values(lines), ...extra], families: [] }, ...(connection ? { connection } : {}) });
  f.controller.start(); for (let i = 0; i < 4; i++) await settle();
  return { f, player, lines, ownIdle, frame: () => player.plays.at(-1).options.onReceipt({ state: 'presented' }) };
}
const shas = rows => rows.map(row => row.sha256);

test('between hands one silent gesture file is warmed once after the spoken lines, however many slots it fills', async t => {
  const hush = ['win', 'push', 'dealerbust'].map(line => gestureRow(line, '8', `${line}-gesture`));
  const { player, lines, ownIdle, frame } = await speechWarmFixture(t, { extra: hush });
  frame(); player.warming[0].finish(); for (let i = 0; i < 4; i++) await settle();
  for (let i = 0; i < 4; i++) { player.loading()[0]?.finish(); for (let j = 0; j < 4; j++) await settle(); }
  assert.deepEqual(shas(player.warming), [ownIdle.sha256, lines.placebets.sha256, lines.goodluck.sha256, lines.lose.sha256, hush[0].sha256]);
  assert.deepEqual(player.loading(), []);
});

test('after the dealer\'s first frame every spoken line is warmed one at a time, the lines of every hand first, and a failed file is not asked again', async t => {
  const { player, lines, ownIdle, frame } = await speechWarmFixture(t);
  assert.deepEqual(shas(player.warming), [ownIdle.sha256], 'before the first frame only the dealer\'s own idle file loads');
  frame(); await settle();
  assert.deepEqual(shas(player.loading()), [ownIdle.sha256], 'the idle file still loads: no line competes with it');
  player.warming[0].finish(); for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(shas(player.loading()), [lines.placebets.sha256]);
  player.loading()[0].fail(); for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(shas(player.loading()), [lines.goodluck.sha256], 'a failed line is left for its step');
  player.loading()[0].finish(); for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(shas(player.loading()), [lines.lose.sha256]);
  player.loading()[0].finish(); for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(player.loading(), []);
  assert.deepEqual(shas(player.warming), [ownIdle.sha256, lines.placebets.sha256, lines.goodluck.sha256, lines.lose.sha256], 'once each; the other language never');
});

test('the speech warm gives the link back to a presentation and a hidden tab, and resumes between presentations', async t => {
  const { f, player, lines, frame } = await speechWarmFixture(t);
  frame(); player.warming[0].finish(); for (let i = 0; i < 4; i++) await settle();
  const first = player.loading()[0]; assert.equal(first.sha256, lines.placebets.sha256);
  f.controller.state({ action: true }); f.controller.prepareSequence([{ type: 'speak', line: 'win' }], { selectAhead: true }); for (let i = 0; i < 4; i++) await settle();
  assert.equal(first.signal.aborted, true, 'a plan takes the link at once');
  assert.deepEqual(player.loading(), [], 'no line loads in the background during a presentation');
  f.controller.state({ action: false }); for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(shas(player.loading()), [lines.placebets.sha256], 'between presentations the cancelled line is warmed again');
  const second = player.loading()[0];
  f.setHidden(true); for (let i = 0; i < 4; i++) await settle();
  assert.equal(second.signal.aborted, true); assert.deepEqual(player.loading(), [], 'nothing loads in a hidden tab');
  f.setHidden(false); for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(shas(player.loading()), [lines.placebets.sha256]);
  const third = player.loading()[0]; f.controller.close();
  assert.equal(third.signal.aborted, true, 'closing the table stops it');
});

for (const [label, connection] of [['a data saver', { saveData: true, downlink: 10, effectiveType: '4g' }], ['a 2G link', { saveData: false, downlink: 0.2, effectiveType: '2g' }]])
test(`no spoken line is warmed in the background on ${label}`, async t => {
  const { player, ownIdle, frame } = await speechWarmFixture(t, { connection });
  frame(); player.warming[0].finish(); for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(shas(player.warming), [ownIdle.sha256]);
});

// Klippgranskning UPPSPELNING.md (2026-11-06): the idle waited for 'ended' and made a new element for every loop,
// 83 ms median between frames at the seam on a 39-frame idle (100 ms at six times slower CPU) against 33 ms with an
// element made ready beforehand. Each idle film now prepares the next one and hands over on its last frame.
test('an idle film hands over on its last frame when the next film is ready, and plays to ended otherwise', async t => {
  const { media, host } = filmFixture(t);
  for (const ready of [true, false, 'throws']) {
    const receipts = [], asked = [];
    const result = playLocalFilm({ host, src: '/idle', onReceipt: row => receipts.push(row),
      handoverReady: () => { asked.push(true); if (ready === 'throws') throw Error('owner gone'); return ready; } });
    const video = media.at(-1); video.duration = 39 / 24; video.emit('playing');
    for (let i = 0; i < 38; i++) video.frame(i / 24);
    assert.equal(asked.length, 0, 'not asked before the last frame');
    video.frame(38 / 24);
    if (ready !== true) { assert.equal(video.removed, undefined); video.ended = true; video.emit('ended'); }
    assert.deepEqual(await result, { completed: true });
    assert.equal(receipts.at(-1).state, 'end'); assert.equal(receipts.at(-1).handover, ready === true ? true : undefined);
    assert.equal(video.removed, true);
  }
});

const { PerformancePlayer: PerformancePlayerClass } = await import('../../../services/game/public/performance-player.mjs');
function seamPlayer(t, { prepares = true, acquired = [] } = {}) {
  const player = Object.assign(Object.create(PerformancePlayerClass.prototype), { host: { append() {} },
    localBuffer: { acquire: async media => { acquired.push(media.sha256); return { src: 'blob:' + media.sha256.slice(0, 8), cached: true, release() {} }; }, observe: () => () => {} } });
  if (!prepares) player.prepareIdleClip = undefined;
  const originalWindow = globalThis.window; globalThis.window = new EventTarget(); t.after(() => { globalThis.window = originalWindow; });
  return player;
}
// Fake video elements for the real player and film: load() makes a source playable at once.
// loaded: the readyState a hidden element reaches (an iPhone that does not decode ahead stays at HAVE_METADATA).
function seamVideos(frames, loaded = 4) {
  const plain = globalThis.document.createElement, videos = [];
  globalThis.document.createElement = name => {
    if (name !== 'video') return plain(name);
    const video = Object.assign(new Video(), { readyState: 0, duration: frames / 24 });
    video.load = () => { video.readyState = video.src ? loaded : 0; };
    video.removeAttribute = name => { if (name === 'src') video.src = ''; }; videos.push(video); return video;
  };
  return videos;
}
const idleFrozen = { id: 'linnea-frozen', fileName: 'idle.mp4', sha256: 'c'.repeat(64), src: '/frozen/linnea-idle' };
async function measureIdleSeams(t, { prepares, loops = 6, frames = 39, entry = null, loaded = 4, onLoop = () => {} }) {
  const player = seamPlayer(t, { prepares });
  const f = await controllerFixture(t, { dealerId: 'linnea', ownIdle: idleFrozen, player, entry });
  const videos = seamVideos(frames, loaded), configReads = () => f.requests.filter(row => String(row.url).startsWith('/api/presentation/config')).length;
  f.controller.start(); await settle(); await settle();
  let current = videos.at(-1), endedWaits = 0, seamElements = 0, seamReads = 0;
  for (let loop = 0; loop < loops && current; loop++) {
    current.emit('playing'); current.frame(0); await settle(); await settle(); onLoop(loop, f);
    for (let i = 1; i < frames && !current.removed; i++) current.frame(i / 24);
    if (!current.removed) { endedWaits++; current.ended = true; current.emit('ended'); }
    const elements = videos.length, reads = configReads();
    await settle(); await settle(); await settle();
    seamElements += videos.length - elements; seamReads += configReads() - reads;
    current = videos.find(video => video.playCalls > 0 && !video.removed);
  }
  return { f, player, endedWaits, seamElements, seamReads, configReads: configReads(), handovers: f.receipts.filter(row => row.event === 'idle' && row.handover).length };
}

// Each table runs in its own subtest, so its fixture is closed before the next one replaces the document.
const measured = async (t, name, options) => { let value; await t.test(name, async st => { value = await measureIdleSeams(st, options); }); return value; };
test('the idle loop no longer waits for ended or makes a new element in the seam', async t => {
  const before = await measured(t, 'without a prepared idle', { prepares: false });
  assert.deepEqual([before.endedWaits, before.seamElements, before.handovers], [6, 6, 0], 'as main before: ended, then a new element');
  const after = await measured(t, 'with a prepared idle', { prepares: true });
  assert.deepEqual([after.endedWaits, after.seamElements, after.handovers], [0, 0, 6], 'the prepared element plays from the last frame');
  // A device whose hidden element is not ready in time keeps today's seam: it waits for ended, still without a new element.
  const late = await measured(t, 'a prepared idle not ready in time', { prepares: true, loaded: 1 });
  assert.deepEqual([late.endedWaits, late.seamElements, late.handovers], [6, 0, 0]);
});

test('a solo table still reads the package once per idle film, ahead of the seam, and a 409 still stops at the next film', async t => {
  const entry = { operator: 'north', roomId: 'room-linnea', packageRevision: 7 };
  const before = await measured(t, 'without a prepared idle', { prepares: false, entry }), after = await measured(t, 'with a prepared idle', { prepares: true, entry });
  assert.equal(after.configReads, before.configReads, 'one read per film, as before');
  assert.equal(before.seamReads, 6); assert.equal(after.seamReads, 0, 'no read waits in the seam');
  await t.test('a changed package', async st => {
    const changed = await measureIdleSeams(st, { prepares: true, entry, loops: 3, onLoop: (loop, f) => { if (loop === 1) f.setConfigStatus(409); } });
    assert.match(changed.f.status.textContent, /Presentationspaketet har ändrats/);
    assert.equal(changed.player.idlePrepared, null, 'the prepared element is released');
  });
});

test('a step prepared for the plan goes before the idle: it frees the idle element and the idle waits for ended', async t => {
  const original = globalThis.document; t.after(() => { globalThis.document = original; });
  globalThis.document = { createElement: () => ({}) };
  const player = seamPlayer(t), videos = seamVideos(39);
  const take = sha => ({ media: { sha256: sha, src: '/' + sha.slice(0, 4) } });
  assert.equal(player.prepareIdleClip(take('c'.repeat(64))), true); await settle();
  const idleElement = videos.at(-1); assert.equal(player.idleClipReady('c'.repeat(64)), true);
  player.prepareLocalClip(take('d'.repeat(64)));
  assert.equal(player.idlePrepared, null); assert.equal(player.idleClipReady('c'.repeat(64)), false);
  assert.equal(idleElement.readyState, 0, 'its element is emptied');
  assert.equal(player.prepareIdleClip(take('c'.repeat(64))), false, 'refused while a step is prepared');
  player.cancelLocalPreparation(); assert.equal(player.prepareIdleClip(take('c'.repeat(64))), true);
});

test('an accepted OpenClaw reaction is prepared at once and plays at the next seam without loading there', async t => {
  const base = '00000000-0000-4000-8000-000000000083', alt = '00000000-0000-4000-8000-000000000084', familyId = 'linnea/idle.ready/ready';
  const idlePolicy = { schemaVersion: 1, familyId, base: [{ videoId: base, weight: 100, durationMs: 1625 }],
    variants: [{ videoId: alt, durationMs: 1625, use: 'openclaw', description: 'Nickar vid en vänlig hälsning.', automatic: null }] };
  const videos = [base, alt].map((id, i) => ({ id, dealer: 'linnea', familyId, role: i ? 'variant' : 'standard', available: true, fileName: id + '.mp4', sha256: (i ? 'd' : 'c').repeat(64), src: '/frozen/' + id }));
  const customInventory = { videos, families: [{ id: familyId, dealerId: 'linnea', playbackType: 'idle-pool', standardIds: [base], variantIds: [alt] }] };
  const acquired = [], player = seamPlayer(t, { acquired });
  const f = await controllerFixture(t, { dealerId: 'linnea', ownIdle: videos[0], idlePolicy, customInventory, openclaw: { idle: 'active' },
    entry: { operator: 'north', roomId: 'room-a', packageRevision: 7 }, idleConfigRead: false, player });
  const elements = seamVideos(39);
  const value = { requestId: 'q-' + 'a'.repeat(24), videoId: alt, sha256: videos[1].sha256, expiresAt: Date.now() + 20000 };
  f.controller.start(); await settle(); await settle();
  const first = elements.at(-1); first.emit('playing'); first.frame(0); await settle(); await settle();
  assert.equal(player.idlePrepared.key, videos[0].sha256, 'the standard follows the standard');
  assert.equal(f.controller.offerChatReaction(value), true); await settle(); await settle();
  assert.equal(player.idlePrepared.key, videos[1].sha256, 'the accepted reaction is made ready for the next seam');
  const prepared = player.idlePrepared.video, count = elements.length, reads = acquired.length;
  for (let i = 1; i < 39 && !first.removed; i++) first.frame(i / 24);
  assert.equal(first.removed, true, 'handed over on the last frame');
  await settle(); await settle(); await settle();
  assert.equal(elements.length, count, 'no element is made in the seam');
  assert.equal(prepared.playCalls, 1); assert.equal(prepared.src, 'blob:dddddddd');
  assert.equal(acquired.length, reads, 'nothing is loaded in the seam');
  assert.equal(f.receipts.filter(row => row.event === 'idle' && row.state === 'end').at(-1).handover, true);
  prepared.emit('playing'); assert.equal(f.receipts.filter(row => row.event === 'idle' && row.state === 'start').at(-1).mediaId, alt);
});

// Chattklipp tar över (Jakob 8 Nov 2026; chatTakeover in live-idle.mjs): a 39-frame base loop, one chat clip. The
// takeover's clock and its readiness checks (every 50 ms) run on a fake clock: advance(ms) moves both, nothing waits.
// rotation: a pose rotation whose chat clip is a head turn (not calm) and whose phase is read from phase().
async function chatTakeoverFixture(t, { loaded = 4, at = 0, rotation = false, phase = () => 'bets' } = {}) {
  let now = 0; t.mock.method(performance, 'now', () => now);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const base = '00000000-0000-4000-8000-000000000083', alt = '00000000-0000-4000-8000-000000000084', familyId = 'linnea/idle.ready/ready';
  const idlePolicy = { schemaVersion: 1, familyId, base: [{ videoId: base, weight: 100, durationMs: 1625 }],
    variants: [{ videoId: alt, durationMs: 1625, use: 'openclaw', description: 'Nickar vid en vänlig hälsning.', automatic: null }],
    ...(rotation ? { rotation: { clips: [{ videoId: base, phase: 'any', from: 'rest', to: 'rest', weight: 20, head: false, calm: true },
      { videoId: alt, phase: 'any', from: 'rest', to: 'rest', weight: 1, head: true, calm: false }] } } : {}) };
  const videos = [base, alt].map((id, i) => ({ id, dealer: 'linnea', familyId, role: i ? 'variant' : 'standard', available: true, fileName: id + '.mp4', sha256: (i ? 'd' : 'c').repeat(64), src: '/frozen/' + id }));
  const customInventory = { videos, families: [{ id: familyId, dealerId: 'linnea', playbackType: 'idle-pool', standardIds: [base], variantIds: [alt] }] };
  const player = seamPlayer(t);
  const f = await controllerFixture(t, { dealerId: 'linnea', ownIdle: videos[0], idlePolicy, customInventory, openclaw: { idle: 'active' },
    entry: { operator: 'north', roomId: 'room-a', packageRevision: 7 }, idleConfigRead: false, player, idlePhase: phase });
  const elements = seamVideos(39, loaded);
  f.controller.start(); await settle(); await settle();
  const first = elements.at(-1); first.emit('playing'); first.frame(0); await settle(); await settle();
  first.currentTime = at;
  const accept = (requestId = 'q-' + 'a'.repeat(24)) => f.controller.offerChatReaction({ requestId, videoId: alt, sha256: videos[1].sha256, expiresAt: Date.now() + 20000 });
  const idleReceipts = state => f.receipts.filter(row => row.event === 'idle' && row.state === state);
  const advance = async ms => { now += ms; t.mock.timers.tick(ms); await settle(); await settle(); await settle(); };
  // Plays the film on screen to its last frame, and to 'ended' when it does not hand over there.
  const playOut = video => { for (let i = Math.round(video.currentTime * 24) + 1; i < 39 && !video.removed; i++) video.frame(i / 24);
    if (!video.removed) { video.ended = true; video.emit('ended'); } };
  const onScreen = () => elements.find(video => video.playCalls > 0 && !video.removed);
  return { f, player, elements, first, videos, accept, idleReceipts, advance, playOut, onScreen, host: f.elements[0] };
}

test('an accepted chat clip takes over the base loop from its prepared element; its receipt says taken_over', async t => {
  const c = await chatTakeoverFixture(t);
  assert.equal(c.accept(), true); await settle(); await settle();
  const prepared = c.player.idlePrepared.video, count = c.elements.length;
  assert.equal(c.first.removed, undefined, 'nothing is cut before the next check');
  await c.advance(50);
  assert.equal(c.first.removed, true, 'the base loop is cut on the frame it shows');
  const cut = c.idleReceipts('interrupted').at(-1);
  assert.deepEqual([cut.mediaId, cut.reason], [c.videos[0].id, 'taken_over'], 'its own reason, not a cancelled film');
  assert.equal(c.idleReceipts('error').length, 0); assert.equal(c.f.status.textContent ?? '', '');
  assert.equal(c.elements.length, count, 'no element is made for the chat clip');
  assert.equal(prepared.playCalls, 1); prepared.emit('playing');
  assert.equal(c.idleReceipts('start').at(-1).mediaId, c.videos[1].id);
  // The sequence goes on from the chat clip: the base loop follows it at its end.
  prepared.frame(0); await settle(); await settle(); c.playOut(prepared); await settle(); await settle(); await settle();
  c.onScreen().emit('playing'); assert.equal(c.idleReceipts('start').at(-1).mediaId, c.videos[0].id);
});

test('a base loop near its end lands for the chat clip on the landing a deal uses', async t => {
  const c = await chatTakeoverFixture(t, { at: 35 / 24 });
  assert.equal(c.accept(), true); await settle(); await settle();
  const prepared = c.player.idlePrepared.video;
  await c.advance(50);
  assert.equal(c.first.removed, undefined, 'not cut'); assert.equal(c.first.playbackRate, 1.5, '4 frames left: 1.5x');
  assert.equal(c.host.dataset.presentationLanding, '111', 'the landing is registered (startLanding)');
  c.playOut(c.first);
  assert.equal(c.first.removed, true); assert.equal(c.idleReceipts('end').at(-1).handover, true, 'handed over on its last frame');
  await settle(); await settle(); await settle(); prepared.emit('playing');
  assert.equal(c.idleReceipts('start').at(-1).mediaId, c.videos[1].id);
  await c.advance(300); assert.equal(prepared.removed, undefined, 'the landing\'s hard limit never cuts the chat clip');
});

test('a deal during the chat clip\'s landing waits for it; a landing past its hard limit is cut for the chat clip', async t => {
  await t.test('a deal', async st => {
    const c = await chatTakeoverFixture(st, { at: 35 / 24 });
    assert.equal(c.accept(), true); await settle(); await settle(); await c.advance(50);
    assert.equal(c.first.playbackRate, 1.5);
    c.f.controller.state({ action: true });
    assert.equal(c.first.removed, undefined, 'the deal lets the landing base finish (keepLanding)');
    assert.equal(c.idleReceipts('interrupted').length, 0);
    c.playOut(c.first); await settle();
    assert.equal(c.idleReceipts('end').at(-1).mediaId, c.videos[0].id, 'it lands on its last frame');
  });
  await t.test('the hard limit', async st => {
    const c = await chatTakeoverFixture(st, { at: 35 / 24 });
    assert.equal(c.accept(), true); await settle(); await settle(); await c.advance(50);
    const prepared = c.player.idlePrepared.video;
    await c.advance(500);
    assert.equal(c.first.removed, true, 'cut at the hard limit as the chat clip can play on');
    assert.equal(c.idleReceipts('interrupted').at(-1).reason, 'taken_over'); assert.equal(c.idleReceipts('error').length, 0);
    assert.equal(prepared.playCalls, 1);
  });
});

test('a chat clip whose element is not ready within its limit keeps the boundary: the base plays on at its own pace', async t => {
  const c = await chatTakeoverFixture(t, { loaded: 1 });
  assert.equal(c.accept(), true); await settle(); await settle();
  for (let waited = 0; waited < 1600; waited += 50) await c.advance(50);
  assert.equal(c.first.removed, undefined, 'the base loop plays on'); assert.equal(c.first.playbackRate, 1);
  c.playOut(c.first); await settle(); await settle(); await settle();
  c.onScreen().emit('playing');
  assert.equal(c.idleReceipts('start').at(-1).mediaId, c.videos[1].id, 'it starts at the boundary as before');
  assert.equal(c.idleReceipts('interrupted').length, 0);
});

test('a pose rotation reads the phase before the takeover: a head turn waits while the player decides', async t => {
  await t.test('the player decides', async st => {
    let phase = 'bets';
    const c = await chatTakeoverFixture(st, { rotation: true, phase: () => phase });
    // The player's decision began while the base loop plays: the controller's scene still says bets until it is read.
    phase = 'decide';
    assert.equal(c.accept(), true); await settle(); await settle();
    await c.advance(50); await c.advance(50);
    assert.equal(c.first.removed, undefined, 'the base is not cut for a clip that no longer fits the phase');
    assert.equal(c.idleReceipts('interrupted').length, 0);
    c.playOut(c.first); await settle(); await settle(); await settle();
    c.onScreen().emit('playing');
    assert.equal(c.idleReceipts('start').at(-1).mediaId, c.videos[0].id, 'and it does not start at the boundary either');
  });
  await t.test('the player bets', async st => {
    const c = await chatTakeoverFixture(st, { rotation: true });
    assert.equal(c.accept(), true); await settle(); await settle(); await c.advance(50);
    assert.equal(c.first.removed, true); assert.equal(c.idleReceipts('interrupted').at(-1).reason, 'taken_over');
    c.player.idlePrepared?.video?.emit?.('playing');
    c.onScreen().emit('playing'); assert.equal(c.idleReceipts('start').at(-1).mediaId, c.videos[1].id);
  });
});

test('a reaction accepted before the idle shows its first frame is fetched and verified at once', async t => {
  const base = '00000000-0000-4000-8000-000000000083', alt = '00000000-0000-4000-8000-000000000084', familyId = 'linnea/idle.ready/ready';
  const idlePolicy = { schemaVersion: 1, familyId, base: [{ videoId: base, weight: 100, durationMs: 1625 }],
    variants: [{ videoId: alt, durationMs: 1625, use: 'openclaw', description: 'Nickar vid en vänlig hälsning.', automatic: null }] };
  const videos = [base, alt].map((id, i) => ({ id, dealer: 'linnea', familyId, role: i ? 'variant' : 'standard', available: true, fileName: id + '.mp4', sha256: (i ? 'd' : 'c').repeat(64), src: '/frozen/' + id }));
  const customInventory = { videos, families: [{ id: familyId, dealerId: 'linnea', playbackType: 'idle-pool', standardIds: [base], variantIds: [alt] }] };
  const acquired = [], player = seamPlayer(t, { acquired });
  player.warmLocalClip = take => { acquired.push('warm:' + take.media.sha256); };
  const f = await controllerFixture(t, { dealerId: 'linnea', ownIdle: videos[0], idlePolicy, customInventory, openclaw: { idle: 'active' },
    entry: { operator: 'north', roomId: 'room-a', packageRevision: 7 }, idleConfigRead: false, player });
  seamVideos(39);
  f.controller.start(); await settle(); await settle();
  assert.equal(f.controller.offerChatReaction({ requestId: 'q-' + 'b'.repeat(24), videoId: alt, sha256: videos[1].sha256, expiresAt: Date.now() + 20000 }), true);
  await settle();
  assert.deepEqual(acquired.filter(row => row === 'warm:' + videos[1].sha256).length, 1);
});

// Preload at the place (Kevin's app.js:621, video-buffer.js:29-35): a taken box loads its deal takes, then the lines.
test('a taken place warms its boxes\' deal takes one at a time before the lines, and a plan takes the link back', async t => {
  const lines = { placebets: speechRow('placebets', '4'), goodluck: speechRow('goodluck', '1') };
  const two = roomVideo('deal-2', 'a'), five = roomVideo('deal-5', 'c'), other = roomVideo('deal-1', 'd');
  const filmedProfile = { takes: [{ key: 'pos2', target: '2', sha256: two.sha256 }, { key: 'pos5', target: '5', sha256: five.sha256 }, { key: 'pos1', target: '1', sha256: other.sha256 }] };
  const player = speechWarmPlayer();
  const f = await controllerFixture(t, { player, dealerId: 'paow', idlePolicy: false, entry: roomEntry, configExtra: { ...speechRoom, filmedProfile }, openclaw: speechModes, idleConfigRead: false,
    filmedMaterial: { language: 'sv' }, customInventory: { videos: [...Object.values(lines), two, five, other], families: [] } });
  const ready = f.controller.prepareSeats([1, 4]);
  for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(shas(player.loading()), [two.sha256], 'box 2 first, one file at a time');
  for (const expected of [five.sha256, lines.placebets.sha256, lines.goodluck.sha256]) {
    player.loading()[0].finish(); for (let i = 0; i < 4; i++) await settle();
    assert.deepEqual(shas(player.loading()), [expected]);
  }
  player.loading()[0].finish(); assert.equal(await ready, true);
  assert.equal(shas(player.warming).includes(other.sha256), false, 'a box not taken loads nothing');
  // A second place starts a new warm; a plan stops it at once.
  const again = f.controller.prepareSeats([0]); for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(shas(player.loading()), [other.sha256]);
  f.controller.state({ action: true }); f.controller.prepareSequence([{ type: 'speak', line: 'win' }], { selectAhead: true });
  assert.equal(await again, false); assert.deepEqual(player.loading(), [], 'the plan has the link');
});

// Production 7 Nov 2026 (Vera, package 42): a studio copy's frozen profile keys its takes by take key, not as a list.
// Read as a list it threw in the snapshot that seated the player: "Bordet kunde inte uppdateras" and a black scene.
test('a taken place warms the deal takes of a studio copy whose profile keys its takes by take key', async t => {
  const lines = { placebets: speechRow('placebets', '4') };
  const four = roomVideo('deal-4', 'a'), fourV = roomVideo('deal-4v', 'c'), other = roomVideo('deal-1', 'd');
  const filmedProfile = { base: 'kevin-paow-c7138759', id: 'studio-vera-v1-09372ebe', kind: 'copy', schemaVersion: 1,
    takes: { '4:base': { sha256: four.sha256 }, '4:v': { frames: 59, sha256: fourV.sha256, sourceTakeKey: '4:base' }, '1:base': { sha256: other.sha256 } } };
  const player = speechWarmPlayer();
  const f = await controllerFixture(t, { player, dealerId: 'paow', idlePolicy: false, entry: roomEntry, configExtra: { ...speechRoom, filmedProfile }, openclaw: speechModes, idleConfigRead: false,
    filmedMaterial: { language: 'sv' }, customInventory: { videos: [...Object.values(lines), four, fourV, other], families: [] } });
  const ready = f.controller.prepareSeats([3]);
  for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(shas(player.loading()), [four.sha256], 'box 4 of the copy first, one file at a time');
  for (const expected of [fourV.sha256, lines.placebets.sha256]) {
    player.loading()[0].finish(); for (let i = 0; i < 4; i++) await settle();
    assert.deepEqual(shas(player.loading()), [expected]);
  }
  player.loading()[0].finish(); assert.equal(await ready, true);
  assert.equal(shas(player.warming).includes(other.sha256), false, 'a box not taken loads nothing');
});

// Kevin's landing (K app.js:138-148, :419-431 on kevin-staging): an idle film near its VILA end runs to its last frame,
// a little faster, before the deal or the line; the next film starts on that frame. Further from the end, or on a hard
// event (a disconnect, a hidden tab, the table released again), it is cut as before.
const landingTick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
const landingIdle = { id: 'bound', fileName: 'idle.mp4', sha256: 'a'.repeat(64) };
const landingElement = currentTime => ({ duration: 2, currentTime, playbackRate: 1, paused: false, ended: false, seeking: false });
for (const patch of [{ action: true }, { speech: true, ready: false }])
  test(`an idle film near its VILA end lands faster before the next film, which starts on its last frame (${Object.keys(patch)[0]})`, async t => {
    const f = await controllerFixture(t, { dealerId: 'dragan', ownIdle: landingIdle });
    f.controller.start(); await landingTick(5);
    const idle = f.jobs[0], element = landingElement(1.5); idle.options.onVideo(element);
    f.controller.state(patch);
    assert.equal(idle.options.signal.aborted, false, 'the gesture is not cut');
    assert.equal(element.playbackRate, 1.5, '0.5 s left: 1.5x, so it lands in 333 ms');
    const result = f.controller.present(patch.action ? source : { type: 'speak', line: 'goodluck' }); await landingTick(20);
    assert.equal(f.jobs.length, 1, 'the next film waits for the idle film\'s last frame');
    idle.resolve(); await landingTick(10);
    assert.equal(f.jobs.length, 2); assert.notEqual(f.jobs[1].take.media.sha256, landingIdle.sha256);
    assert.equal(idle.options.signal.aborted, false, 'it ended on its own last frame');
    f.jobs[1].resolve(); assert.equal(await result, true);
  });

test('an idle film too far from its VILA end is cut as before', async t => {
  const far = await controllerFixture(t, { dealerId: 'dragan', ownIdle: landingIdle });
  far.controller.start(); await landingTick(5);
  const element = landingElement(.5); far.jobs[0].options.onVideo(element);
  far.controller.state({ action: true });
  assert.equal(far.jobs[0].options.signal.aborted, true, '1.5 s left would need 750 ms at 2x: cut');
  assert.equal(element.playbackRate, 1);
});

test('a landing never holds the next film past its limit', async t => {
  const stuck = await controllerFixture(t, { dealerId: 'dragan', ownIdle: landingIdle });
  stuck.controller.start(); await landingTick(5);
  stuck.jobs[0].options.onVideo(landingElement(1.95)); stuck.controller.state({ action: true });
  const started = Date.now(), result = stuck.controller.present(source); await landingTick(20);
  assert.equal(stuck.jobs.length, 1);
  while (stuck.jobs.length < 2 && Date.now() - started < 1000) await landingTick(10);
  assert.equal(stuck.jobs[0].options.signal.aborted, true, 'the missing end is cut at the hard limit');
  assert.ok(Date.now() - started < 400, 'the planned 33 ms plus the 100 ms grace, never the 8 s watchdog');
  assert.equal(stuck.jobs.length, 2); stuck.jobs[1].resolve(); assert.equal(await result, true);
});

for (const [name, cut] of [['a disconnect', f => f.controller.state({ action: true, speech: false, command: 'shared-disconnect' })],
  ['a hidden tab', f => { f.controller.state({ action: true }); f.setHidden(true); }],
  ['the table released again', f => { f.controller.state({ action: true }); f.controller.state({ action: false }); }]])
  test(`a hard event cuts a landing idle film at once: ${name}`, async t => {
    const f = await controllerFixture(t, { dealerId: 'dragan', ownIdle: landingIdle });
    f.controller.start(); await landingTick(5);
    f.jobs[0].options.onVideo(landingElement(1.8)); cut(f);
    assert.equal(f.jobs[0].options.signal.aborted, true);
  });

// A film waiting for the landing belongs to the serial it was asked under: a hard stop while it waits ends the wait,
// and the waiting film never starts under the newer serial.
for (const [name, cut] of [['a hidden tab', f => f.setHidden(true)],
  ['a disconnect', f => f.controller.state({ action: true, speech: false, command: 'shared-disconnect' })]])
  test(`a hard stop while the next film waits for the landing starts no film: ${name}`, async t => {
    const f = await controllerFixture(t, { dealerId: 'dragan', ownIdle: landingIdle });
    f.controller.start(); await landingTick(5);
    const idle = f.jobs[0]; idle.options.onVideo(landingElement(1.5));
    f.controller.state({ action: true });
    const result = f.controller.present(source); await landingTick(20);
    assert.equal(f.jobs.length, 1, 'the next film waits for the landing');
    cut(f); await landingTick(20);
    assert.equal(idle.options.signal.aborted, true, 'the hard stop cuts the landing');
    assert.equal(f.jobs.length, 1, 'the waiting film does not start');
    await result;
    assert.equal(f.jobs.length, 1);
  });

// Kevin's glide (K app.js:236-249, :300-307 on kevin-staging): a take a little behind the table clock plays faster until
// it is in phase instead of seeking (a held picture, then a jump). The rate is set when the glide begins and when it is
// in phase, never on every frame. Far behind it still seeks.
test('a take a little behind the table clock glides into phase by its contact frame; far behind it still seeks', async t => {
  const { media, host } = filmFixture(t); let clock = 0;
  const result = playLocalFilm({ host, src: '/glide', playbackRate: 1.2, clockTime: () => clock, contactTime: 2, onFrame() {} });
  const video = media[0]; video.duration = 2.75; video.emit('playing');
  let rate = video.playbackRate, sets = 0;
  Object.defineProperty(video, 'playbackRate', { get: () => rate, set: value => { rate = value; sets++; } });
  assert.equal(rate, 1.2);
  clock = .3; video.frame(0);
  assert.equal(video.currentTime, 0, 'no seek: no held picture, no jump');
  const glide = rate / 1.2; assert.ok(glide > 1 && glide <= 1.25, String(glide));
  assert.ok(Math.abs(2 / glide - (2 - .3)) < 1e-9, 'in phase when the clock reaches the contact frame');
  clock = .5; video.frame(.25); clock = .7; video.frame(.5); assert.equal(sets, 1, 'the rate is set once, not every frame');
  clock = 1; video.frame(.99); assert.equal(rate, 1.2, 'in phase: the take\'s own rate again'); assert.equal(sets, 2);
  clock = 2; video.frame(1.2); assert.equal(video.currentTime, 2, '0.8 s behind: seek as before'); assert.equal(sets, 2);
  clock = 3; video.frame(2.1); assert.deepEqual(await result, { completed: true });
});
