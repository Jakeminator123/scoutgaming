import test from 'node:test';
import assert from 'node:assert/strict';
import {createPglitePool} from '../../../../test/fixtures/pglite-pool.mjs';
import {planStudioMigrations,applyStudioMigrations} from '../../../../ops/neon-studio/migrations.mjs';
import {createStudioRepository} from '../../../../packages/studio-registry/server/document-repository.mjs';
import {addDealer,createSeedProject} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {createStudioDealerApi} from '../../lib/studio-dealer-api.mjs';
import {dealerPersonaProfileView} from '../../../../packages/presentation/contracts/dealer-chat-persona.mjs';

// Isolated PostgreSQL fixture; the production API writer and audit, no cloud calls.
const scope={environment:'persona-test',workspaceId:'isolated'},origin='https://studio.example.invalid';
const config={scope,apiBase:'/api/admin',allowedOrigins:['https://public.example.invalid',origin],publicHosts:['public.example.invalid',new URL(origin).host]};
const PAOW='WZVEBKUreb9jAKojf0QF',DRAGGE='7f95xPL4S3ySZ4OS1pw8',OTHER='AbCdEfGhIjKlMnOpQrSt';
const reference={kind:'video-frame',videoId:'paow-reference',sha256:'1'.repeat(64),offsetMs:0};
const req=(body,headers={})=>new Request(origin+'/api/dealers/persona',{method:'POST',headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json',...headers},body:JSON.stringify(body)});

async function fixture(t,{role='admin',users=['Admin']}={}){
  const pool=await createPglitePool();t.after(()=>pool.end());
  const plan=await planStudioMigrations({pool});await applyStudioMigrations({pool,expectedTarget:plan.target,confirm:true});
  const repository=createStudioRepository({pool,scope});
  const project=addDealer(addDealer(createSeedProject(),'paow','Paow'),'dragan','Dragan');
  project.dealers.find(row=>row.id==='paow').speechProfile={schemaVersion:2,state:'enabled',reference,
    voice:{provider:'elevenlabs',voiceId:PAOW,modelId:'eleven_v3',language:'sv',settings:{stability:0.5,similarity_boost:0.85}}};
  const saved=await repository.initializeDocument('project',{value:project,actor:'fixture'});
  let calls=0;
  const api=createStudioDealerApi({repository,config,mutationTransaction:async work=>work(),videoRegistry:async()=>({videos:[]}),
    authorize:async()=>({user:users[Math.min(calls++,users.length-1)],role,scope})});
  const journal=async()=>({
    revision:(await pool.query('SELECT revision FROM croupier_studio.documents WHERE environment_id=$1 AND kind=$2',[scope.environment,'project'])).rows[0].revision,
    history:(await pool.query('SELECT revision,replaced_by,actor FROM croupier_studio.document_history WHERE environment_id=$1 ORDER BY revision',[scope.environment])).rows,
    audit:(await pool.query("SELECT action,subject,revision,actor FROM croupier_studio.audit_events WHERE environment_id=$1 AND action<>'initialize_document' ORDER BY at",[scope.environment])).rows});
  return {pool,repository,api,revision:saved.revision,journal};
}

const profile=dealerPersonaProfileView({id:'paow'}).profile;
test('persona save changes only the selected dealer, with CAS, history and actor audit',async t=>{
  const f=await fixture(t),before=structuredClone((await f.repository.readDocument('project')).value);
  const response=await f.api.handle(req({dealerId:'paow',expectedRevision:f.revision,personaProfile:{...profile,persona:'Lugn och varm.'}}));
  assert.equal(response.status,200);
  const {project}=await response.json(),stored=(await f.repository.readDocument('project')).value;
  assert.deepEqual(project,stored);
  before.revision=stored.revision;before.dealers.find(d=>d.id==='paow').personaProfile={...profile,persona:'Lugn och varm.'};
  assert.deepEqual(stored,before,'no other dealer, voice, lane or published package changed');
  const journal=await f.journal();
  assert.deepEqual(journal.history,[{revision:f.revision,replaced_by:journal.revision,actor:'Admin'}]);
  assert.deepEqual(journal.audit,[{action:'save_document',subject:'project',revision:journal.revision,actor:'Admin'}]);
  assert.equal((await f.api.handle(req({dealerId:'paow',expectedRevision:f.revision,personaProfile:profile}))).status,409);
  assert.deepEqual(await f.journal(),journal);
});
test('reader, cross-origin and changed principal cannot save a persona',async t=>{
  for(const [options,headers] of [[{role:'reader'},{}],[{},{origin:'https://evil.invalid'}],[{users:['Admin','Other']},{}]]){
    const f=await fixture(t,options),before=await f.journal();
    assert.equal((await f.api.handle(req({dealerId:'paow',expectedRevision:f.revision,personaProfile:profile},headers))).status,403);
    assert.deepEqual(await f.journal(),before);
  }
});
test('invalid profiles, unknown dealer and foreign scope cannot mutate the project',async t=>{
  const f=await fixture(t),before=await f.journal();
  for(const [patch,status] of [
    [{personaProfile:{...profile,tools:['wallet']}},422], [{personaProfile:{...profile,persona:'x'.repeat(1601)}},422],
    [{personaProfile:{...profile,language:'xx'}},422], [{personaProfile:{...profile,replyStyle:{maxCharacters:999,maxSentences:2}}},422],
    [{personaProfile:{...profile,replyStyle:{maxCharacters:39,maxSentences:1}}},422], [{personaProfile:{...profile,replyStyle:{maxCharacters:120,maxSentences:3}}},422],
    [{personaProfile:{...profile,replyStyle:{maxCharacters:120.5,maxSentences:1}}},422], [{personaProfile:{...profile,replyStyle:{maxCharacters:120,maxSentences:1,tableRules:'x'}}},422],
    [{dealerId:'ghost'},409], [{scope:{environment:'other',workspaceId:'other'}},400],
  ])assert.equal((await f.api.handle(req({dealerId:'paow',expectedRevision:f.revision,personaProfile:profile,...patch}))).status,status);
  assert.deepEqual(await f.journal(),before);
});
test('Admin reply length (Svarslängd) is saved with CAS at the contract bounds',async t=>{
  const f=await fixture(t);let revision=f.revision;
  for(const replyStyle of [{maxSentences:1,maxCharacters:40},{maxSentences:2,maxCharacters:220},{maxSentences:1,maxCharacters:120}]){
    const response=await f.api.handle(req({dealerId:'paow',expectedRevision:revision,personaProfile:{...profile,replyStyle}}));
    assert.equal(response.status,200);const {project}=await response.json();
    assert.deepEqual(project.dealers.find(d=>d.id==='paow').personaProfile.replyStyle,replyStyle);revision=project.revision;
  }
  assert.equal((await f.api.handle(req({dealerId:'paow',expectedRevision:f.revision,personaProfile:profile}))).status,409,'a stale revision is still refused');
});
