import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {loadRuntimeSpeechInputs} from '../../ops/neon-studio/runtime-speech-provenance.mjs';
import {planRuntimeObjectRetirement,markRuntimeObjectsPending,resumeRuntimeObjectRetirement} from '../../ops/neon-studio/runtime-object-retirement.mjs';
import {retirementHarness} from '../fixtures/runtime-retirement-runner.mjs';
import {addBoundSpeech,boundSpeechFixture} from '../fixtures/runtime-speech-provenance.mjs';
const incomplete={code:'studio_runtime_retirement_speech_provenance_incomplete'},changed={code:'studio_runtime_retirement_plan_changed'};
async function planned(){const h=await retirementHarness(),f=addBoundSpeech(h);h.options.expectedPlan=(await planRuntimeObjectRetirement(h.options)).plan;return {h,f};}
test('closed bank bytes and pinned profile bind inputs without interpreting reserved as terminal',async()=>{
 const {h,f}=await planned(),snapshot=h.options.expectedPlan.speech.sessions[0];
 assert.equal(snapshot.session.state,'reserved');assert.equal(snapshot.session.job_id,null);assert.equal(snapshot.session.released_at_ms,null);
 assert.deepEqual(snapshot.bound.binding,f.bound.binding);assert.equal(snapshot.records.length,1);assert.equal(f.reads.length,2);
 await markRuntimeObjectsPending(h.options);assert.equal(f.reads.length,4);
 assert.equal(h.catalog.value.runtimeObjectRetirements[0].state,'pending');
 const objects=h.calls.indexOf('object-locks'),speech=h.calls.indexOf('speech-lock'),scan=h.calls.lastIndexOf('speech-sessions');assert.ok(objects<speech&&speech<scan);
 f.session.lease_fence++;await assert.rejects(markRuntimeObjectsPending(h.options),changed);
});
test('boolean or serialized proof cannot substitute for measured bank bytes',async()=>{
 for(const mutate of [f=>f.options.readSpeechBankObject=async()=>true,f=>f.options.readSpeechBankObject=async()=>new Uint8Array(1),
  f=>f.options.boundSpeechBanks[0].manifest.sha256='0'.repeat(64),f=>f.options.boundSpeechBanks.push(f.options.boundSpeechBanks[0]),f=>f.options.boundSpeechBanks[0].safe=true]){
  const f=boundSpeechFixture();mutate(f);await assert.rejects(loadRuntimeSpeechInputs(f.options),incomplete);
 }
 const {h}=await planned();delete h.options.readSpeechBankObject;await assert.rejects(markRuntimeObjectsPending(h.options),incomplete);assert.equal(h.audit.length,0);
});
test('partial manifest, extra manifest input, changed receipt and missing bank artifact are rejected',async()=>{
 for(const mutate of [m=>delete m.sourceSet,m=>m.extraReference='https://unknown.invalid/source',m=>m.archive.sha256='0'.repeat(64)]){
  const f=boundSpeechFixture(),m=structuredClone(f.manifest);mutate(m);const bytes=Buffer.from(JSON.stringify(m)),sha=createHash('sha256').update(bytes).digest('hex');
  const record={...f.manifestRecord,sha256:sha,size:bytes.length,pathname:f.manifestRecord.pathname.replace(f.manifestRecord.sha256,sha)};
  f.options.boundSpeechBanks[0].manifest=record;f.bytes.set(record.pathname,bytes);await assert.rejects(loadRuntimeSpeechInputs(f.options),incomplete);
 }
 for(const replace of [undefined,Buffer.from('{}')]){
  const f=boundSpeechFixture();f.bytes.set(f.manifest.receipt.pathname,replace);await assert.rejects(loadRuntimeSpeechInputs(f.options),incomplete);
 }
});
test('unknown/extra/missing sessions, partial inputs, profiles, media and live coverage fail closed',async()=>{
 const mutations=[h=>h.source['speech-sessions'].push({session:{environment_id:'unknown',session_id:'b'.repeat(32)}}),h=>h.source['speech-sessions']=[],
  (_,f)=>delete f.bound.binding.sourceSetSha256,(_,f)=>f.bound.binding.releaseSha256='0'.repeat(64),(_,f)=>f.bound.workspace_id='other',(_,f)=>f.request.capability='fullfile',
  (_,f)=>f.bound.media_references.push({...f.bound.media_references[0],id:'44444444-4444-4444-8444-444444444444'}),(_,f)=>f.bound.media_references=[],
  (_,f)=>f.profileRow.value.dealers[0].speechProfile.reference.sha256='0'.repeat(64),(_,f)=>f.media.record.size++,(_,f)=>f.media.record.pathname+='-alias',
  (_,f)=>f.media.revision+='-changed',h=>h.source['speech-profiles']=[],(_,f)=>f.bound.binding.avatarSha256='0'.repeat(64)];
 for(const mutate of mutations){const h=await retirementHarness(),f=addBoundSpeech(h);mutate(h,f);await assert.rejects(planRuntimeObjectRetirement(h.options),incomplete);assert.equal(h.audit.length,0);}
 for(const coverage of [{live_lease:true,unresolved_fullfile:false},{live_lease:false,unresolved_fullfile:true},{}]){
  const h=await retirementHarness();addBoundSpeech(h);h.source.coverage=coverage;await assert.rejects(planRuntimeObjectRetirement(h.options),incomplete);
 }
});
test('fence, endpoint, holder, state and request changes invalidate pending and resume',async()=>{
 for(const mutate of [f=>f.session.lease_fence++,f=>f.session.endpoint_id+='-new',f=>f.session.holder_id+='-new',f=>f.session.state='submission_uncertain',f=>f.request.updated_at_ms++,f=>f.bound.reserved_micro_usd++]){
  const {h,f}=await planned();mutate(f);await assert.rejects(markRuntimeObjectsPending(h.options),changed);assert.equal(h.audit.length,0);
 }
 const {h,f}=await planned();await markRuntimeObjectsPending(h.options);let providerCalls=0;f.session.lease_fence++;
 await assert.rejects(resumeRuntimeObjectRetirement({...h.options,provider:{verifyStore:async()=>{providerCalls++;},head:async()=>{providerCalls++;},delete:async()=>{providerCalls++;}}}),changed);
 assert.equal(providerCalls,0);assert.equal(h.catalog.value.runtimeObjectRetirements[0].state,'pending');
});
test('an added or missing session after planning invalidates pending before any catalog write',async()=>{
 for(const mutate of [h=>h.source['speech-sessions']=[],h=>h.source['speech-sessions'].push({session:{environment_id:'unknown'}})]){
  const {h}=await planned();mutate(h);await assert.rejects(markRuntimeObjectsPending(h.options),incomplete);assert.equal(h.audit.length,0);
 }
});
test('aliases participate in candidate matching even with different direct identities',async()=>{
 const h=await retirementHarness(),f=addBoundSpeech(h);f.media.record.alias=h.options.preimage.value.blobIndex.files[0].legacyUrls[0];
 await assert.rejects(planRuntimeObjectRetirement(h.options),{code:'studio_runtime_retirement_active_consumer'});
});
test('resume revalidates before marking deleted when recovery changes fence after provider deletion',async()=>{
 const {h,f}=await planned();await markRuntimeObjectsPending(h.options);let deletes=0,present=true;
 const provider={verifyStore:async()=>h.options.storeId,head:async()=>present?h.options.objects[0]:null,delete:async()=>{deletes++;present=false;f.session.lease_fence++;}};
 await assert.rejects(resumeRuntimeObjectRetirement({...h.options,provider}),changed);assert.equal(deletes,1);assert.equal(h.catalog.value.runtimeObjectRetirements[0].state,'pending');
});
test('SQL joins, pinned profile, plan/pending/resume and fence drift on PGlite (no contention claim)',async t=>{
 const [{createPglitePool},{planStudioMigrations,applyStudioMigrations},{runRuntimeSpeechProvenanceSqlChecks}]=await Promise.all([
  import('../fixtures/pglite-pool.mjs'),import('../../ops/neon-studio/migrations.mjs'),import('../fixtures/runtime-speech-provenance-sql-checks.mjs')]);
 const pool=await createPglitePool();t.after(()=>pool.end());await applyStudioMigrations({pool,expectedTarget:(await planStudioMigrations({pool})).target,confirm:true});
 await runRuntimeSpeechProvenanceSqlChecks({pool,concurrency:false});
});
