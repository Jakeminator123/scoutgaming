import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {loadRuntimeSpeechInputs} from '../../ops/neon-studio/runtime-speech-provenance.mjs';
import {planRuntimeObjectRetirement,replanPendingRuntimeObjectRetirement,markRuntimeObjectsPending,resumeRuntimeObjectRetirement} from '../../ops/neon-studio/runtime-object-retirement.mjs';
import {retirementHarness} from '../fixtures/runtime-retirement-runner.mjs';
import {addBoundSpeech,boundSpeechFixture} from '../fixtures/runtime-speech-provenance.mjs';
import {canonicalStudioJson} from '../../packages/studio-registry/server/storage-contract.mjs';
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
 h.options.expectedPlan=(await replanPendingRuntimeObjectRetirement(h.options)).plan;
 await markRuntimeObjectsPending(h.options);await resumeRuntimeObjectRetirement({...h.options,provider});
 assert.equal(deletes,1);assert.equal(h.catalog.value.runtimeObjectRetirements[0].state,'deleted');
});

test('explicit replan after recovery or terminal change keeps tombstones and requires a new committed token',async()=>{
 for(const mutate of [f=>f.session.lease_fence++,f=>{f.session.state='terminal';f.session.terminal_status='COMPLETED';f.request.state='completed';}]){
  const {h,f}=await planned(),oldPlan=h.options.expectedPlan;await markRuntimeObjectsPending(h.options);
  const pending=h.catalog;mutate(f);let providerCalls=0;
  const provider={verifyStore:async()=>{providerCalls++;return h.options.storeId;},head:async()=>{providerCalls++;return null;},delete:async()=>{throw Error('absent object must not be deleted');}};
  await assert.rejects(resumeRuntimeObjectRetirement({...h.options,provider}),changed);assert.equal(providerCalls,0);
  await assert.rejects(planRuntimeObjectRetirement(h.options),{code:'studio_runtime_retirement_already_planned'});
  h.calls.length=0;const {plan,proof}=await replanPendingRuntimeObjectRetirement(h.options);
  assert.equal(proof.complete,true);assert.equal(plan.previousPlanHash,oldPlan.planHash);assert.notEqual(plan.planHash,oldPlan.planHash);
  assert.equal(plan.speech.sessions[0].session.lease_fence,f.session.lease_fence);assert.deepEqual(h.catalog,pending);assert.equal(h.audit.length,1);
  assert.ok(h.calls.indexOf('object-locks')<h.calls.indexOf('speech-lock'));assert.ok(h.calls.indexOf('speech-lock')<h.calls.indexOf('speech-sessions'));
  h.options.expectedPlan=plan;
  await assert.rejects(resumeRuntimeObjectRetirement({...h.options,provider}),{code:'studio_runtime_retirement_pending_mismatch'});assert.equal(providerCalls,0);
  await assert.rejects(markRuntimeObjectsPending({...h.options,assertCutover:async()=>({...oldPlan,receiptHash:'f'.repeat(64)})}),{code:'studio_runtime_retirement_cutover_required'});
  const stages=[];await markRuntimeObjectsPending({...h.options,assertCutover:async input=>{stages.push(input.stage);return h.options.assertCutover(input);}});
  assert.deepEqual(stages,['replan']);assert.equal(h.audit.length,2);
  assert.deepEqual(h.catalog.value.runtimeObjectRetirements,pending.value.runtimeObjectRetirements.map(entry=>({...entry,planHash:plan.planHash})));
  await assert.rejects(replanPendingRuntimeObjectRetirement({...h.options,expectedPlan:oldPlan}),{code:'studio_runtime_retirement_pending_mismatch'});
  await assert.rejects(resumeRuntimeObjectRetirement({...h.options,expectedPlan:oldPlan,provider}),changed);assert.equal(providerCalls,0);
  assert.equal((await markRuntimeObjectsPending(h.options)).changed,false);assert.equal(h.audit.length,2);
  await resumeRuntimeObjectRetirement({...h.options,provider});assert.equal(h.catalog.value.runtimeObjectRetirements[0].state,'deleted');
 }
});

test('replan and rebind reject unknown sessions, incomplete banks and fresh drift without weakening pending',async()=>{
 const mutations=[h=>h.source['speech-sessions'].push({session:{environment_id:'unknown'}}),h=>h.options.boundSpeechBanks=[],
  h=>h.options.readSpeechBankObject=async()=>new Uint8Array(0),(_,f)=>f.bound.media_references=[],
  (_,f)=>f.bound.binding.releaseSha256='0'.repeat(64),h=>h.source.coverage={live_lease:true,unresolved_fullfile:false}];
 for(const stage of ['proposal','rebind'])for(const mutate of mutations){
  const {h,f}=await planned();await markRuntimeObjectsPending(h.options);f.session.lease_fence++;
  if(stage==='rebind')h.options.expectedPlan=(await replanPendingRuntimeObjectRetirement(h.options)).plan;
  const pending=h.catalog;mutate(h,f);
  await assert.rejects(stage==='proposal'?replanPendingRuntimeObjectRetirement(h.options):markRuntimeObjectsPending(h.options),incomplete);
  assert.deepEqual(h.catalog,pending);assert.equal(h.audit.length,1);
 }
 const {h,f}=await planned();await markRuntimeObjectsPending(h.options);f.session.lease_fence++;
 h.options.expectedPlan=(await replanPendingRuntimeObjectRetirement(h.options)).plan;const pending=h.catalog;f.session.lease_fence++;
 await assert.rejects(markRuntimeObjectsPending(h.options),changed);assert.deepEqual(h.catalog,pending);assert.equal(h.audit.length,1);
});

test('released sessions need explicit fresh input coverage before a pending batch can be rebound',async()=>{
 const {h}=await planned();await markRuntimeObjectsPending(h.options);h.source['speech-sessions']=[];
 await assert.rejects(replanPendingRuntimeObjectRetirement(h.options),incomplete);
 h.options.boundSpeechBanks=[];h.options.expectedPlan=(await replanPendingRuntimeObjectRetirement(h.options)).plan;
 assert.deepEqual(h.options.expectedPlan.speech.sessions,[]);await markRuntimeObjectsPending(h.options);
 assert.equal(h.catalog.value.runtimeObjectRetirements[0].planHash,h.options.expectedPlan.planHash);
});
test('partial batch recovery preserves exact deletion proof, full batch, fresh cutover and rejects old or subset tokens',async()=>{
 const h=await retirementHarness({twoObjects:true}),f=addBoundSpeech(h);
 const original=h.options.expectedPlan=(await planRuntimeObjectRetirement(h.options)).plan;await markRuntimeObjectsPending(h.options);
 const present=new Set(h.options.objects.map(object=>object.pathname)),deleted=[];let stages=0,providerCalls=0;
 const provider={verifyStore:async()=>{providerCalls++;return h.options.storeId;},head:async object=>{providerCalls++;return present.has(object.pathname)?object:null;},
  delete:async object=>{deleted.push(object.pathname);present.delete(object.pathname);}};
 await assert.rejects(resumeRuntimeObjectRetirement({...h.options,provider,assertCutover:async input=>{
  if(input.stage==='provider'&&++stages===2)f.session.lease_fence++;
  return h.options.assertCutover(input);
 }}),changed);
 const partial=h.catalog,completed=partial.value.runtimeObjectRetirements.find(entry=>entry.state==='deleted');
 assert.ok(completed);assert.equal(deleted.length,1);assert.equal(partial.value.runtimeObjectRetirements.filter(entry=>entry.state==='pending').length,1);
 // Even the completed member stays in the full fresh consumer inventory.
 h.source.documents=[{value:{clip:completed.object.pathname}}];
 await assert.rejects(replanPendingRuntimeObjectRetirement(h.options),{code:'studio_runtime_retirement_active_consumer'});h.source.documents=[];
 h.options.expectedPlan=(await replanPendingRuntimeObjectRetirement(h.options)).plan;assert.deepEqual(h.catalog,partial);
 await assert.rejects(markRuntimeObjectsPending({...h.options,assertCutover:null}),{code:'studio_runtime_retirement_cutover_required'});
 h.faults.set('audit',Error('partial rebind audit failure'));await assert.rejects(markRuntimeObjectsPending(h.options));assert.deepEqual(h.catalog,partial);
 await markRuntimeObjectsPending(h.options);
 for(let iteration=0;iteration<2;iteration++){
  const rebound=h.catalog.value.runtimeObjectRetirements.find(entry=>entry.object.pathname===completed.object.pathname);
  assert.deepEqual(rebound,{...completed,planHash:h.options.expectedPlan.planHash,deletedPlanHash:original.planHash});
  const count=providerCalls;await assert.rejects(resumeRuntimeObjectRetirement({...h.options,expectedPlan:original,provider}),changed);assert.equal(providerCalls,count);
  const proposal=(await replanPendingRuntimeObjectRetirement(h.options)).plan;
  const {planHash,...body}=proposal,candidates=proposal.candidates.filter(candidate=>candidate.object.pathname!==completed.object.pathname),subset={...body,candidates};
  const expectedPlan={...subset,planHash:createHash('sha256').update(canonicalStudioJson(subset)).digest('hex')};
  await assert.rejects(markRuntimeObjectsPending({...h.options,objects:h.options.objects.filter(object=>object.pathname!==completed.object.pathname),expectedPlan}),{code:'studio_runtime_retirement_pending_mismatch'});
  h.options.expectedPlan=proposal;await markRuntimeObjectsPending(h.options);
 }
 const before=h.catalog.value.runtimeObjectRetirements.find(entry=>entry.object.pathname===completed.object.pathname);
 assert.equal((await resumeRuntimeObjectRetirement({...h.options,provider})).completed,2);assert.equal(deleted.length,2);
 assert.deepEqual(h.catalog.value.runtimeObjectRetirements.find(entry=>entry.object.pathname===completed.object.pathname),before);
 assert.ok(h.catalog.value.runtimeObjectRetirements.every(entry=>entry.state==='deleted'));
});
test('SQL joins, pinned profile, plan/pending/resume and fence drift on PGlite (no contention claim)',async t=>{
 const [{createPglitePool},{planStudioMigrations,applyStudioMigrations},{runRuntimeSpeechProvenanceSqlChecks}]=await Promise.all([
  import('../fixtures/pglite-pool.mjs'),import('../../ops/neon-studio/migrations.mjs'),import('../fixtures/runtime-speech-provenance-sql-checks.mjs')]);
 const pool=await createPglitePool();t.after(()=>pool.end());await applyStudioMigrations({pool,expectedTarget:(await planStudioMigrations({pool})).target,confirm:true});
 await runRuntimeSpeechProvenanceSqlChecks({pool,concurrency:false});
});
