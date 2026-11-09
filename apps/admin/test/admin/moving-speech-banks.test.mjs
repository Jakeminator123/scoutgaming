import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {createMovingSpeechBankReader,movingSpeechServedDealerIds} from '../../lib/moving-speech-banks.mjs';
import {withMovingSpeechDealers} from '../../lib/studio-native-runtime.mjs';

const hash=value=>createHash('sha256').update(value).digest('hex');
const record=dealerId=>{const sha256=hash('manifest '+dealerId);
  return {provider:'vercel-blob',pathname:`croupier/media/dealers/${dealerId}/runtime/moving-bank/${randomUUID()}/${sha256}.json`,sha256,size:2048,contentType:'application/json'};};
const field=(dealerId,overrides={})=>({schemaVersion:1,record:record(dealerId),bankHash:hash('archive '+dealerId),sourceSetSha256:hash('sources '+dealerId),
  enabled:true,jobId:null,builtAtMs:1_731_000_000_000,...overrides});
const profile=(dealerId,bankHash)=>({id:dealerId,label:dealerId,dealerId,endpointId:'endpoint'+dealerId.replace(/-/g,''),releaseDigest:hash('release'),bankHash});
const envWith=profiles=>({CROUPIER_STUDIO_MOVING_DRIFT_API:'1',CROUPIER_STUDIO_MOVING_DRIFT_PROFILES:JSON.stringify(profiles)});
const manifestOf=(dealerId,f,clips=3)=>({schemaVersion:1,archive:{sha256:f.bankHash},
  sourceSet:{dealerId,sourceSetSha256:f.sourceSetSha256,clips:Array.from({length:clips},(_,i)=>({videoId:String(i)}))}});

test('the dealer page reads each bank from the project document, with env as the fallback, and no reference leaves the server',async()=>{
  const vera=field('vera-v1'),maud=field('maud',{enabled:false}),dragan=field('dragan');
  const env=envWith([profile('vera-v1','document'),profile('maud','document'),profile('dragan',hash('env dragan')),profile('paow',hash('env paow'))]);
  const project={revision:'r1',value:{dealers:[{id:'vera-v1',movingSpeech:vera},{id:'maud',movingSpeech:maud},{id:'dragan',movingSpeech:dragan},{id:'paow'}]}};
  const manifests=new Map([[vera.record.sha256,manifestOf('vera-v1',vera,5)],[maud.record.sha256,manifestOf('maud',maud,2)],[dragan.record.sha256,manifestOf('dragan',dragan,4)]]);
  let reads=0;
  const read=createMovingSpeechBankReader({env,readProject:async()=>project,readManifest:async r=>{reads++;return manifests.get(r.sha256);}});
  const banks=await read();
  assert.deepEqual(banks,{
    'vera-v1':{bankHash:vera.bankHash,builtAtMs:vera.builtAtMs,clipCount:5,enabled:true,source:'document'},
    maud:{bankHash:maud.bankHash,builtAtMs:maud.builtAtMs,clipCount:2,enabled:false,source:'document'},
    // Same dealer in env and document with another hash: the engine keeps Dragan off.
    dragan:{bankHash:dragan.bankHash,builtAtMs:dragan.builtAtMs,clipCount:4,enabled:false,source:'document'},
    paow:{bankHash:hash('env paow'),builtAtMs:null,clipCount:null,enabled:true,source:'env'}});
  for (const value of Object.values(banks)) assert.deepEqual(Object.keys(value).sort(),['bankHash','builtAtMs','clipCount','enabled','source']);
  const text=JSON.stringify(banks);
  for (const secret of ['pathname','croupier/media','endpoint','record',vera.record.sha256]) assert.equal(text.includes(secret),false,secret);
  // A manifest never changes: its clip count is read once.
  await read();assert.equal(reads,3);
  // A manifest that does not match the field gives no clip count; the bank is still listed.
  const wrong=createMovingSpeechBankReader({env,readProject:async()=>project,readManifest:async()=>manifestOf('other',vera)});
  assert.equal((await wrong())['vera-v1'].clipCount,null);
  // The document cannot be read: env only, as before the registry.
  const fallback=createMovingSpeechBankReader({env,readProject:async()=>{throw Error('down');},readManifest:async()=>assert.fail('no manifest read')});
  assert.deepEqual(Object.keys(await fallback()).sort(),['dragan','paow']);
});

test('served dealer ids: the save check and the catalog count document banks; without a project only env, as before',async()=>{
  const env=envWith([profile('vera-v1','document'),profile('dragan',hash('env dragan'))]);
  const project={dealers:[{id:'vera-v1',movingSpeech:field('vera-v1')},{id:'astrid6',movingSpeech:field('astrid6')}]};
  assert.deepEqual(movingSpeechServedDealerIds(env),['dragan']);
  assert.deepEqual(movingSpeechServedDealerIds(env,project),['dragan','vera-v1'],'astrid6 has no endpoint profile');
  assert.deepEqual(movingSpeechServedDealerIds(env,null),['dragan']);
  assert.deepEqual(movingSpeechServedDealerIds({},project),[],'no drift profiles: nothing is served');
  // The catalog the browser gets carries ids only; a failed document read falls back to env.
  const catalog=await withMovingSpeechDealers(async()=>({source:'registered'}),env,async()=>({revision:'r',value:project}))();
  assert.deepEqual(catalog,{source:'registered',movingSpeech:{dealerIds:['dragan','vera-v1']}});
  const down=await withMovingSpeechDealers(async()=>({source:'registered'}),env,async()=>{throw Error('down');})();
  assert.deepEqual(down.movingSpeech.dealerIds,['dragan']);
});
