import test from 'node:test';
import assert from 'node:assert/strict';
import {validMovingBudgetAmendment,freshMovingBudgetAmendment,movingTrialBudget,MOVING_TRIAL_BUDGET_SERIES,MOVING_BUDGET_MAX_MICRO_USD,MOVING_PROVIDER_BUDGET_MAX_MICRO_USD,
  movingSpeechCostPolicy,movingSessionCostEstimate,movingSettledMicroUsd,movingSpeechCostSettingErrors,MOVING_BILLABLE_MAX_MS,MOVING_SPEECH_COST_ENV} from '../../../services/game/speech/moving/moving-speech-budget.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { loadPGlite, PGLITE_QUERY_OPTIONS } from '../../fixtures/pglite-pool.mjs';
import { createSpeechJournal } from '../../../services/game/speech/postgres-speech-journal.mjs';
import { runMovingBudgetSettle, formatSettlementPlan } from '../../../tools/moving-budget-settle.mjs';
const DRAGAN_BUDGET = movingTrialBudget('dragan');
// Recorded decision labels, not credentials. Kept apart from the authorization
// field so generic secret scanners do not read the labels as API keys.
const DECISION=Object.freeze({
  d1:'jakob-dragan-runpod-total-15-20261017',
  d2:'fixture-trial-three',
  d3:'fixture-two-production-replies',
  d4:'fixture-funded-capacity',
  d5:'fixture-cumulative-150',
  d6:'fixture-delegated-provider-50',
  d7:'jakob-chat-20261019-satt-pa-alla-flaggor',
  d8:'jakob-chat-20261021-hoj-budgeten',
});
const input={amendmentId:'11111111-1111-4111-8111-111111111111',budgetId:'dragan-test-20261017',actor:'Jakob',
  authorizationId:DECISION.d1,evidenceSha256:'a'.repeat(64),observedAtMs:1000000,
  expectedLimitMicroUsd:4800000,expectedReservedMicroUsd:4800000,expectedReservationCount:4,newLimitMicroUsd:6000000,
  globalLimitMicroUsd:15000000,providerSpentMicroUsd:499028,otherReservedMicroUsd:11736667,windowReserveMicroUsd:2333334};
test('one additional reservation fits the existing ID and cumulative human cap',()=>{
 assert.equal(validMovingBudgetAmendment(input),true);
 assert.equal(DRAGAN_BUDGET.budgetId,input.budgetId);
 assert.equal(input.newLimitMicroUsd-input.expectedReservedMicroUsd,DRAGAN_BUDGET.reserveMicroUsd);
 assert.equal(freshMovingBudgetAmendment(input,1300000),true);
 assert.equal(freshMovingBudgetAmendment(input,1300001),false);
 assert.equal(freshMovingBudgetAmendment(input,999999),false);
});
test('insufficient coverage, grant above 150 USD, provider cap above 250 USD or refund cannot authorize',()=>{
 for(const patch of [{globalLimitMicroUsd:250000001},{newLimitMicroUsd:150000001},{newLimitMicroUsd:4800000},
  {newLimitMicroUsd:4700000},{expectedReservedMicroUsd:4800001},{windowReserveMicroUsd:1199999},
  {otherReservedMicroUsd:14000000},{providerSpentMicroUsd:-1},{expectedReservationCount:0},
  {globalLimitMicroUsd:'15000000'},{authorizationId:''},{evidenceSha256:'unverified'},{unexpected:true}]){
   assert.equal(validMovingBudgetAmendment({...input,...patch}),false,JSON.stringify(patch));
 }
});

// Freeze the historical trial-three amendment independently of current capacity.
test('historical third production trial permitted one additional 1.20 USD reservation',()=>{
 const next={...input,authorizationId:DECISION.d2,
  expectedLimitMicroUsd:9600000,expectedReservedMicroUsd:9600000,expectedReservationCount:8,
  newLimitMicroUsd:10800000,globalLimitMicroUsd:40000000,
  providerSpentMicroUsd:525826,otherReservedMicroUsd:21070001};
 assert.equal(validMovingBudgetAmendment(next),true);
 assert.equal(next.newLimitMicroUsd-next.expectedReservedMicroUsd,DRAGAN_BUDGET.reserveMicroUsd);
 assert.equal(DRAGAN_BUDGET.reserveMicroUsd,1200000);
 assert.equal(MOVING_PROVIDER_BUDGET_MAX_MICRO_USD,250000000);
 assert.equal(validMovingBudgetAmendment({...next,otherReservedMicroUsd:16000000}),true);
 for(const patch of [{newLimitMicroUsd:12000000},{newLimitMicroUsd:40000001},{globalLimitMicroUsd:250000001},
   {providerSpentMicroUsd:45000001},{otherReservedMicroUsd:45000001},{otherReservedMicroUsd:38000000},
  {windowReserveMicroUsd:1199999},{globalLimitMicroUsd:'40000000'}])
  assert.equal(validMovingBudgetAmendment({...next,...patch}),false,JSON.stringify(patch));
});

test('historical two-reply amendment required coverage for both unchanged reservations',()=>{
 const twoReplies={...input,authorizationId:DECISION.d3,
  expectedLimitMicroUsd:10800000,expectedReservedMicroUsd:10800000,expectedReservationCount:9,
  newLimitMicroUsd:13200000,globalLimitMicroUsd:40000000,
  providerSpentMicroUsd:600000,otherReservedMicroUsd:24000000,windowReserveMicroUsd:2400000};
 assert.equal(validMovingBudgetAmendment(twoReplies),true);
 assert.equal(twoReplies.newLimitMicroUsd,13200000);
 assert.equal(twoReplies.newLimitMicroUsd-twoReplies.expectedReservedMicroUsd,2*DRAGAN_BUDGET.reserveMicroUsd);
 assert.equal(DRAGAN_BUDGET.reserveMicroUsd,1200000);
 assert.equal(validMovingBudgetAmendment({...twoReplies,windowReserveMicroUsd:2333334}),false,'old one-trial reserve cannot cover two replies');
 assert.equal(validMovingBudgetAmendment({...twoReplies,newLimitMicroUsd:14400000}),false,'a third reply has no coverage in this amendment');
});

test('technical capacity permits funded amendments beyond 15 USD without granting them',()=>{
 assert.equal(MOVING_BUDGET_MAX_MICRO_USD,150000000);
 assert.equal(DRAGAN_BUDGET.totalBudgetMicroUsd,MOVING_BUDGET_MAX_MICRO_USD);
  assert.equal(DRAGAN_BUDGET.initialBudgetMicroUsd,13200000);
 assert.equal(DRAGAN_BUDGET.currentDailyBudgetMicroUsd,80000000);
 assert.equal(DRAGAN_BUDGET.reserveMicroUsd,1200000);
 const funded={...input,authorizationId:DECISION.d4,globalLimitMicroUsd:40000000,
  expectedLimitMicroUsd:13200000,expectedReservedMicroUsd:13200000,expectedReservationCount:11,
  newLimitMicroUsd:15600000,providerSpentMicroUsd:600000,otherReservedMicroUsd:24000000,windowReserveMicroUsd:2400000};
 assert.equal(validMovingBudgetAmendment(funded),true);
 assert.equal(validMovingBudgetAmendment({...funded,windowReserveMicroUsd:1200000}),false);
 assert.equal(validMovingBudgetAmendment({...funded,otherReservedMicroUsd:37000001}),false);
 const ceiling={...funded,expectedLimitMicroUsd:38800000,expectedReservedMicroUsd:38800000,
  newLimitMicroUsd:40000000,windowReserveMicroUsd:1200000};
 assert.equal(validMovingBudgetAmendment(ceiling),true);
 assert.equal(validMovingBudgetAmendment({...ceiling,newLimitMicroUsd:40000001}),false);
 // The next intended 13.2 -> 14.4 amendment is distinct from the code ceiling.
 assert.equal(validMovingBudgetAmendment({...funded,expectedReservedMicroUsd:12000000,
  expectedReservationCount:10,newLimitMicroUsd:14400000}),true);
});

test('the durable grant still stops at 150 USD while provider accounting has its own ceiling',()=>{
 const ceiling={...input,authorizationId:DECISION.d5,
  expectedLimitMicroUsd:148800000,expectedReservedMicroUsd:148800000,expectedReservationCount:124,
  newLimitMicroUsd:150000000,globalLimitMicroUsd:150000000,
  providerSpentMicroUsd:600000,otherReservedMicroUsd:24000000,windowReserveMicroUsd:1200000};
 const saved=structuredClone(ceiling);
 assert.equal(validMovingBudgetAmendment(ceiling),true);
 for(const patch of [{newLimitMicroUsd:150000001},{globalLimitMicroUsd:250000001},
   {providerSpentMicroUsd:250000001},{otherReservedMicroUsd:250000001}])
  assert.equal(validMovingBudgetAmendment({...ceiling,...patch}),false,JSON.stringify(patch));
 assert.equal(validMovingBudgetAmendment({...ceiling,providerSpentMicroUsd:124800001}),false,'all provider coverage shares the same 150 USD cap');
 assert.deepEqual(ceiling,saved,'validation cannot rewrite historical amounts');
 assert.equal(DRAGAN_BUDGET.totalBudgetMicroUsd,150000000);
});

test('a funded 50 USD provider window retains old reservations without increasing journal capacity',()=>{
 const next={...input,authorizationId:DECISION.d6,
  expectedLimitMicroUsd:20400000,expectedReservedMicroUsd:20400000,expectedReservationCount:17,
  newLimitMicroUsd:21600000,globalLimitMicroUsd:50000000,
  providerSpentMicroUsd:1000000,otherReservedMicroUsd:42203335,windowReserveMicroUsd:2400000};
 const saved=structuredClone(next);
 assert.equal(validMovingBudgetAmendment(next),true);
 assert.equal(next.newLimitMicroUsd-next.expectedReservedMicroUsd,DRAGAN_BUDGET.reserveMicroUsd);
 assert.equal(validMovingBudgetAmendment({...next,globalLimitMicroUsd:45000000}),false,'retained costs cannot be discarded to reuse the old cap');
 const exact={...next,providerSpentMicroUsd:5396665};
 assert.equal(validMovingBudgetAmendment(exact),true,'all retained costs and the new window fit exactly at50USD');
 assert.equal(validMovingBudgetAmendment({...exact,providerSpentMicroUsd:5396666}),false,'one extra micro-dollar is unfunded');
 const grantBoundary={...next,expectedLimitMicroUsd:148800000,expectedReservedMicroUsd:148800000,
  newLimitMicroUsd:150000000,globalLimitMicroUsd:250000000,windowReserveMicroUsd:1200001,otherReservedMicroUsd:0};
 assert.equal(validMovingBudgetAmendment(grantBoundary),true,'the control case has enough window and provider coverage');
 assert.equal(validMovingBudgetAmendment({...grantBoundary,newLimitMicroUsd:150000001}),false,'provider coverage cannot expand durable schema capacity even when the window funds it');
 assert.equal(validMovingBudgetAmendment({...next,globalLimitMicroUsd:250000001}),false);
 // Jakob's 19 October decision: retained windows plus five more 1.20 USD trials fit under 75 USD.
 const widened={...next,authorizationId:DECISION.d7,expectedLimitMicroUsd:24000000,expectedReservedMicroUsd:24000000,
  expectedReservationCount:20,newLimitMicroUsd:30000000,globalLimitMicroUsd:75000000,providerSpentMicroUsd:1015650,otherReservedMicroUsd:47003335,windowReserveMicroUsd:6000000};
 assert.equal(validMovingBudgetAmendment(widened),true);
 assert.equal(validMovingBudgetAmendment({...widened,globalLimitMicroUsd:50000000}),false,'the same window does not fit under the former 50 USD cap');
 // Jakob's 21 October decision: 150 USD grant and 250 USD provider coverage.
 const evening={...widened,authorizationId:DECISION.d8,expectedLimitMicroUsd:45000000,expectedReservedMicroUsd:42000000,
  expectedReservationCount:35,newLimitMicroUsd:150000000,globalLimitMicroUsd:250000000,providerSpentMicroUsd:1800000,otherReservedMicroUsd:47003335,windowReserveMicroUsd:108000000};
 assert.equal(validMovingBudgetAmendment(evening),true);
 assert.equal(validMovingBudgetAmendment({...evening,globalLimitMicroUsd:75000000}),false,'the 150 USD grant does not fit under the former 75 USD coverage');
 assert.deepEqual(next,saved,'validation cannot rewrite historical reservations');
 assert.equal(MOVING_BUDGET_MAX_MICRO_USD,150000000);
 assert.equal(DRAGAN_BUDGET.totalBudgetMicroUsd,150000000);
});

test('each dealer has its own cumulative budget ID in the series; the first dealer keeps its durable ID',()=>{
 assert.equal(MOVING_TRIAL_BUDGET_SERIES,'test-20261017');
 assert.equal(DRAGAN_BUDGET.budgetId,'dragan-test-20261017');
 const paow=movingTrialBudget('paow');
 assert.equal(paow.budgetId,'paow-test-20261017');
 // A new dealer starts at the same initial grant and per-reply reserve; the daily ceiling is the environment's.
 assert.deepEqual({...paow,budgetId:DRAGAN_BUDGET.budgetId},{...DRAGAN_BUDGET});
 assert.equal(Object.isFrozen(paow),true);
 for(const bad of [undefined,'','Dragan','dragan/other','-dragan','x'.repeat(41),'__proto__'])
  assert.throws(()=>movingTrialBudget(bad),/invalid_moving_budget_dealer/);
});

// PR F (9 November 2026): the reservation follows the estimated cost.
const POLICY=movingSpeechCostPolicy({});
test('cost policy: code defaults, server overrides; a malformed value falls back in the engine and is refused strictly',()=>{
 assert.deepEqual({...POLICY},{gpuRateMicroUsdPerSecond:760,minChargeMicroUsd:50000,warmReserveMicroUsd:250000});
 assert.deepEqual({...movingSpeechCostPolicy({CROUPIER_MOVING_SPEECH_GPU_RATE_USD_PER_SECOND:'0.00031',CROUPIER_MOVING_SPEECH_MIN_CHARGE_USD:'0.02',
  CROUPIER_MOVING_SPEECH_WARM_RESERVE_USD:'0.4'})},{gpuRateMicroUsdPerSecond:310,minChargeMicroUsd:20000,warmReserveMicroUsd:400000});
 assert.deepEqual({...movingSpeechCostPolicy({CROUPIER_MOVING_SPEECH_GPU_RATE_USD_PER_SECOND:''})},{...POLICY},'an empty entry is unset');
 for(const env of [{CROUPIER_MOVING_SPEECH_GPU_RATE_USD_PER_SECOND:'0'},{CROUPIER_MOVING_SPEECH_GPU_RATE_USD_PER_SECOND:'0.02'},
  {CROUPIER_MOVING_SPEECH_GPU_RATE_USD_PER_SECOND:'1e-4'},{CROUPIER_MOVING_SPEECH_MIN_CHARGE_USD:'-0.05'},{CROUPIER_MOVING_SPEECH_MIN_CHARGE_USD:'1.21'},
  {CROUPIER_MOVING_SPEECH_WARM_RESERVE_USD:'2'},{CROUPIER_MOVING_SPEECH_WARM_RESERVE_USD:'abc'}]){
  // The deploy check names the setting (never the value); the settlement tool refuses it.
  assert.deepEqual(movingSpeechCostSettingErrors(env),Object.keys(env),JSON.stringify(env));
  assert.throws(()=>movingSpeechCostPolicy(env,{strict:true}),/invalid_moving_speech_cost_policy/,JSON.stringify(env));
  // The engine never stops on it: that one setting takes its default.
  assert.deepEqual({...movingSpeechCostPolicy(env)},{...POLICY},JSON.stringify(env));
  assert.doesNotThrow(()=>movingTrialBudget('dragan',env));
 }
 assert.deepEqual({...movingSpeechCostPolicy({CROUPIER_MOVING_SPEECH_GPU_RATE_USD_PER_SECOND:'x',CROUPIER_MOVING_SPEECH_MIN_CHARGE_USD:'0.02'})},
  {gpuRateMicroUsdPerSecond:760,minChargeMicroUsd:20000,warmReserveMicroUsd:250000},'a valid neighbour still applies');
 assert.deepEqual(movingSpeechCostSettingErrors({}),[]);
 assert.deepEqual(MOVING_SPEECH_COST_ENV,['CROUPIER_MOVING_SPEECH_GPU_RATE_USD_PER_SECOND','CROUPIER_MOVING_SPEECH_MIN_CHARGE_USD','CROUPIER_MOVING_SPEECH_WARM_RESERVE_USD']);
 // The warm amount never drops below the minimum charge.
 assert.equal(movingSpeechCostPolicy({CROUPIER_MOVING_SPEECH_MIN_CHARGE_USD:'0.3',CROUPIER_MOVING_SPEECH_WARM_RESERVE_USD:'0.25'}).warmReserveMicroUsd,300000);
 const vera=movingTrialBudget('vera-v1',{CROUPIER_MOVING_SPEECH_WARM_RESERVE_USD:'0.3'});
 assert.equal(vera.reserveMicroUsd,1200000,'cold stays 1.20 USD');
 assert.equal(vera.warmReserveMicroUsd,300000);
 assert.deepEqual({...vera.costPolicy},{gpuRateMicroUsdPerSecond:760,minChargeMicroUsd:50000});
 assert.equal(DRAGAN_BUDGET.warmReserveMicroUsd,250000);
 assert.equal(DRAGAN_BUDGET.currentDailyBudgetMicroUsd,80000000,'the daily ceiling is unchanged');
});

test('cost estimate: minimum charge only when never submitted, execution plus delay time, journal bound capped at ttl plus idle tail',()=>{
 assert.deepEqual({...movingSessionCostEstimate({hasJob:false,notSubmitted:true,createdAtMs:0,releasedAtMs:900000},POLICY)},{estimateMicroUsd:50000,basis:'no_job',billableMs:0});
 // Reached submission_started/uncertain without a job ID (lost POST reply): may have run, so it counts as a job.
 assert.deepEqual({...movingSessionCostEstimate({hasJob:false,createdAtMs:0,releasedAtMs:240000},POLICY)},{estimateMicroUsd:50000+182400,basis:'journal_bound',billableMs:240000});
 assert.deepEqual({...movingSessionCostEstimate({hasJob:false,notSubmitted:false},POLICY)},{estimateMicroUsd:50000+456000,basis:'journal_bound',billableMs:600000},'no span: the whole bound');
 // The cold start (delayTime) bills too.
 assert.deepEqual({...movingSessionCostEstimate({hasJob:true,executionMs:20000,delayMs:90000},POLICY)},{estimateMicroUsd:50000+83600,basis:'execution_time',billableMs:110000});
 assert.equal(movingSessionCostEstimate({hasJob:true,executionMs:20000,delayMs:-1},POLICY).billableMs,20000,'an invalid delay is ignored');
 assert.deepEqual({...movingSessionCostEstimate({hasJob:true,executionMs:180000},POLICY)},{estimateMicroUsd:50000+136800,basis:'execution_time',billableMs:180000});
 assert.deepEqual({...movingSessionCostEstimate({hasJob:true,createdAtMs:1000,releasedAtMs:61000},POLICY)},{estimateMicroUsd:50000+45600,basis:'journal_bound',billableMs:60000});
 assert.equal(MOVING_BILLABLE_MAX_MS,600000);
 for(const facts of [{hasJob:true,createdAtMs:0,releasedAtMs:86400000},{hasJob:true},{hasJob:true,executionMs:10_000_000}])
  assert.equal(movingSessionCostEstimate(facts,POLICY).estimateMicroUsd,50000+456000,JSON.stringify(facts));
 assert.ok(movingSessionCostEstimate({hasJob:true,executionMs:180000},POLICY).estimateMicroUsd<1200000,'a full execution stays under the cold reserve');
 assert.equal(movingSessionCostEstimate({hasJob:true,executionMs:1},{gpuRateMicroUsdPerSecond:310.5,minChargeMicroUsd:1}).estimateMicroUsd,2,'rounded up');
 for(const policy of [undefined,{},{gpuRateMicroUsdPerSecond:0,minChargeMicroUsd:1},{gpuRateMicroUsdPerSecond:760,minChargeMicroUsd:0},
  {gpuRateMicroUsdPerSecond:760,minChargeMicroUsd:1200001},{gpuRateMicroUsdPerSecond:760,minChargeMicroUsd:50000,warmReserveMicroUsd:40000}])
  assert.throws(()=>movingSessionCostEstimate({hasJob:false},policy),/invalid_moving_speech_cost_policy/);
});

test('settled amount: lowered to the estimate, a warm reservation raised to it, never above the cold 1.20 USD',()=>{
 assert.equal(movingSettledMicroUsd(1200000,95600),95600);
 assert.equal(movingSettledMicroUsd(250000,95600),95600);
 assert.equal(movingSettledMicroUsd(250000,506000),506000,'the warm worker left: cold start billed');
 assert.equal(movingSettledMicroUsd(250000,6050000),1200000,'capped at the cold reservation');
 assert.equal(movingSettledMicroUsd(2400000,6050000),2400000,'an older larger row is never raised');
});

// Studio 002+004+013+014 DDL on real PostgreSQL (PGlite). Historical rows the
// way production holds them: terminal, released, 1.20 USD per UTC day row.
async function settlementDb(t,{time=Date.parse('2026-11-09T12:00:00Z')}={}){
 const db=await (await loadPGlite()).create();
 t.after(()=>db.close());
 await db.exec('CREATE SCHEMA croupier_studio;');
 for(const file of ['002-generation-journals.sql','004-fullfile-reservations.sql','013-moving-speech-admission.sql','014-moving-speech-budget-amendments.sql'])
  await db.exec(await readFile(new URL(`../../../ops/neon-studio/${file}`,import.meta.url),'utf8'));
 const client={query:(sql,values=[])=>db.query(sql,values.map(value=>value===null||value===undefined||typeof value==='string'?value??null:String(value)),PGLITE_QUERY_OPTIONS)};
 await db.query(`INSERT INTO croupier_studio.speech_execution_leases VALUES ('isolated-qa','stream-session','old-runtime',1,0,false)`);
 await db.query(`INSERT INTO croupier_studio.gpu_budget_policies VALUES ('isolated-qa',1,10000000,0)`);
 let count=0;
 const seed=async({budgetId='vera-v1-test-20261017',jobId=null,status='COMPLETED',reason='provider',createdAt,releasedAt,days=['2026-11-07'],reserve=1200000,safeError=null})=>{
  const id=(++count).toString(16).padStart(32,'0');
  await db.query(`INSERT INTO croupier_studio.gpu_sessions (environment_id,session_id,endpoint_id,worker_id,holder_id,lease_fence,state,job_id,created_at_ms,terminal_status,terminal_reason,released_at_ms)
   VALUES ('isolated-qa',$1,'endpoint-fixture',$2,'old-runtime',1,$3,$4,$5,$6,$7,$8)`,[id,`croupier-${id}`,status?'terminal':'running',jobId,createdAt,status,status?reason:null,releasedAt??null]);
  for(const day of days)await db.query(`INSERT INTO croupier_studio.gpu_reservations VALUES ('isolated-qa',$1,$2::date,$3)`,[id,day,reserve]);
  await db.query(`INSERT INTO croupier_studio.speech_requests (environment_id,request_key,owner_hash,request_id,fingerprint,capability,state,lease_resource,holder_id,lease_fence,created_at_ms,updated_at_ms)
   VALUES ('isolated-qa',$1,$2,$3,$2,'stream','failed','stream-session','old-runtime',1,$4,$4)`,[id+id,'a'.repeat(64),`request-${count}`,createdAt]);
  if(safeError)await db.query('UPDATE croupier_studio.speech_requests SET safe_error=$2 WHERE request_key=$1',[id+id,safeError]);
  await db.query(`INSERT INTO croupier_studio.moving_speech_bindings (environment_id,workspace_id,session_id,request_key,project_revision,binding,media_references,budget_id,budget_limit_micro_usd,reserved_micro_usd,created_at_ms)
   VALUES ('isolated-qa','qa',$1,$2,'project','{}','[{}]',$3,13200000,$4,$5)`,[id,id+id,budgetId,reserve,createdAt]);
  return id;
 };
 const amounts=async id=>({binding:(await db.query('SELECT reserved_micro_usd::int AS v FROM croupier_studio.moving_speech_bindings WHERE session_id=$1',[id])).rows[0].v,
  days:(await db.query('SELECT reserved_micro_usd::int AS v FROM croupier_studio.gpu_reservations WHERE session_id=$1 ORDER BY day',[id])).rows.map(row=>row.v)});
 const journal=await createSpeechJournal({pool:client,environmentId:'isolated-qa',now:()=>time});
 return {db,client,seed,amounts,journal};
}
const rejectsWith=(code,status)=>error=>error.code===code&&(status===undefined||error.statusCode===status);

test('settlement moves a released attempt to its estimate on PostgreSQL and is repeatable',async t=>{
 const f=await settlementDb(t),created=Date.parse('2026-11-07T23:59:00Z');
 // Crosses UTC midnight: both day rows held the full 1.20 USD.
 const done=await f.seed({jobId:'job-done',createdAt:created,releasedAt:created+60000,days:['2026-11-07','2026-11-08']});
 const first=await f.journal.settleMovingSession({sessionId:done,policy:POLICY});
 assert.deepEqual([first.basis,first.estimateMicroUsd,first.beforeMicroUsd,first.afterMicroUsd,first.dayBeforeMicroUsd,first.dayAfterMicroUsd,first.changed,first.bindingKept],
  ['journal_bound',95600,1200000,95600,2400000,191200,true,false]);
 assert.deepEqual(await f.amounts(done),{binding:95600,days:[95600,95600]});
 const again=await f.journal.settleMovingSession({sessionId:done,policy:POLICY});
 assert.equal(again.changed,false,'the same facts settle once');assert.deepEqual(await f.amounts(done),{binding:95600,days:[95600,95600]});
 // Newer provider facts move the amount to the newer estimate, up as well as down.
 const longer=await f.journal.settleMovingSession({sessionId:done,policy:POLICY,executionMs:400000,delayMs:100000});
 assert.deepEqual([longer.basis,longer.afterMicroUsd,longer.changed],['execution_time',430000,true]);
 assert.deepEqual(await f.amounts(done),{binding:430000,days:[430000,430000]});
 const measured=await f.journal.settleMovingSession({sessionId:done,policy:POLICY,executionMs:10000});
 assert.deepEqual([measured.basis,measured.afterMicroUsd],['execution_time',57600]);
 await assert.rejects(f.journal.settleMovingSession({sessionId:done,policy:POLICY,executionMs:10000,delayMs:-1}),rejectsWith('invalid_generated_speech_journal_input',422));
 // A lost POST reply (submission_started/uncertain, later expired_missing_status) may have run: the journal bound.
 const lost=await f.seed({status:'CANCELLED',reason:'expired_missing_status',createdAt:created,releasedAt:created+720000,safeError:'generated_speech_moving_submission_expired'});
 const lostSettled=await f.journal.settleMovingSession({sessionId:lost,policy:POLICY});
 assert.deepEqual([lostSettled.basis,lostSettled.afterMicroUsd],['journal_bound',506000]);
 // Released from 'reserved' before the only POST: provably never submitted, minimum charge only.
 const unsent=await f.seed({status:'CANCELLED',reason:'expired_missing_status',createdAt:created,releasedAt:created+5000,safeError:'generated_speech_moving_not_submitted'});
 const unsentSettled=await f.journal.settleMovingSession({sessionId:unsent,policy:POLICY});
 assert.deepEqual([unsentSettled.basis,unsentSettled.afterMicroUsd],['no_job',50000]);
 // An open session (terminal or not, not released) is never settled.
 const open=await f.seed({jobId:'job-open',status:null,createdAt:created});
 await assert.rejects(f.journal.settleMovingSession({sessionId:open,policy:POLICY}),rejectsWith('generated_speech_session_not_released',409));
 assert.deepEqual(await f.amounts(open),{binding:1200000,days:[1200000]});
 await assert.rejects(f.journal.settleMovingSession({sessionId:'f'.repeat(32),policy:POLICY}),rejectsWith('generated_speech_not_found',404));
 await assert.rejects(f.journal.settleMovingSession({sessionId:done,policy:{gpuRateMicroUsdPerSecond:760}}),rejectsWith('invalid_generated_speech_budget',422));
 await assert.rejects(f.journal.settleMovingSession({sessionId:done,policy:POLICY,executionMs:-1}),rejectsWith('invalid_generated_speech_journal_input',422));
 // The dealer's cumulative budget and the shared day both see the settled amounts.
 const {rows:[sum]}=await f.db.query("SELECT sum(reserved_micro_usd)::int AS used FROM croupier_studio.moving_speech_bindings WHERE budget_id='vera-v1-test-20261017'");
 assert.equal(sum.used,57600+506000+50000+1200000);
});

test('a warm reservation the attempt outgrew is raised to the estimate, at most the cold 1.20 USD',async t=>{
 const f=await settlementDb(t),created=Date.parse('2026-11-09T08:00:00Z');
 // The warm worker left before the job: the attempt cold-started for 300 s.
 const outgrown=await f.seed({jobId:'job-warm',createdAt:created,releasedAt:created+300000,reserve:250000});
 const raised=await f.journal.settleMovingSession({sessionId:outgrown,policy:POLICY});
 assert.deepEqual([raised.beforeMicroUsd,raised.afterMicroUsd,raised.dayAfterMicroUsd,raised.changed],[250000,278000,278000,true]);
 assert.deepEqual(await f.amounts(outgrown),{binding:278000,days:[278000]});
 // A warm attempt that stayed warm is still lowered.
 const quick=await f.seed({jobId:'job-quick',createdAt:created,releasedAt:created+20000,reserve:250000});
 assert.equal((await f.journal.settleMovingSession({sessionId:quick,policy:POLICY})).afterMicroUsd,50000+15200);
 // A price above the cold reservation never lifts a row past it.
 const dear=await f.seed({jobId:'job-dear',createdAt:created,releasedAt:created+600000,reserve:250000});
 const capped=await f.journal.settleMovingSession({sessionId:dear,policy:{gpuRateMicroUsdPerSecond:10000,minChargeMicroUsd:50000}});
 assert.deepEqual([capped.estimateMicroUsd,capped.afterMicroUsd],[6050000,1200000]);
 assert.deepEqual(await f.amounts(dear),{binding:1200000,days:[1200000]});
});

test('a binding counted by a durable amendment keeps its amount; its day rows are still settled',async t=>{
 const f=await settlementDb(t),created=Date.parse('2026-11-08T01:30:00Z');
 const covered=await f.seed({budgetId:'maud-test-20261017',jobId:'job-covered',createdAt:created,releasedAt:created+17000});
 await f.db.query(`INSERT INTO croupier_studio.moving_speech_budget_amendments VALUES ('isolated-qa','qa','maud-test-20261017','11111111-1111-4111-8111-111111111111',13200000,14400000,1200000,'{}',$1)`,[created+60000]);
 const later=await f.seed({budgetId:'maud-test-20261017',jobId:'job-later',createdAt:created+120000,releasedAt:created+137000});
 const kept=await f.journal.settleMovingSession({sessionId:covered,policy:POLICY});
 assert.deepEqual([kept.bindingKept,kept.afterMicroUsd,kept.dayAfterMicroUsd],[true,1200000,50000+12920]);
 assert.deepEqual(await f.amounts(covered),{binding:1200000,days:[62920]});
 assert.equal((await f.journal.settleMovingSession({sessionId:later,policy:POLICY})).afterMicroUsd,62920,'after the amendment: settled');
});

test('settlement tool: the dry run writes nothing, --apply settles once and prints a receipt without ids or URLs',async t=>{
 const f=await settlementDb(t),created=Date.parse('2026-11-07T06:35:00Z');
 const a=await f.seed({jobId:'job-a',createdAt:created,releasedAt:created+50000});
 const b=await f.seed({status:'CANCELLED',reason:'expired_missing_status',createdAt:created+300000,releasedAt:created+1020000,safeError:'generated_speech_moving_not_submitted'});
 const open=await f.seed({budgetId:'maud-test-20261017',jobId:'job-open',status:null,createdAt:created+400000});
 const dry=await runMovingBudgetSettle({client:f.client,policy:POLICY});
 assert.equal(dry.receipt,undefined);assert.equal(dry.database,'postgres');
 assert.deepEqual(dry.privileges,{gpuReservations:true,bindings:true});
 assert.deepEqual(dry.plan.sessions.map(item=>[item.sessionId,item.basis,item.afterMicroUsd,item.settle]),
  [[open,null,1200000,false],[a,'journal_bound',88000,true],[b,'no_job',50000,true]]);
 assert.deepEqual(dry.plan.budgets.map(item=>[item.budgetId,item.sessions,item.open,item.beforeMicroUsd,item.afterMicroUsd]),
  [['maud-test-20261017',1,1,1200000,1200000],['vera-v1-test-20261017',2,0,2400000,138000]]);
 assert.deepEqual([await f.amounts(a),await f.amounts(b)],[{binding:1200000,days:[1200000]},{binding:1200000,days:[1200000]}],'the dry run wrote nothing');
 const text=formatSettlementPlan(dry.plan,{policy:POLICY,database:dry.database,privileges:dry.privileges});
 assert.match(text,/torrkörning/);assert.match(text,/vera-v1-test-20261017 +2 +0 +2\.40 +0\.14 +13\.20/);
 assert.equal(text.includes(a),false,'only a short attempt prefix is printed');
 // --apply writes one named environment only.
 await assert.rejects(runMovingBudgetSettle({client:f.client,policy:POLICY,apply:true}),/moving_budget_settle_environment_required/);
 assert.deepEqual([await f.amounts(a),await f.amounts(b)],[{binding:1200000,days:[1200000]},{binding:1200000,days:[1200000]}]);
 // The CLI passes a connected pg.Client, which has connect() and refuses a second call.
 const connected={...f.client,connect:()=>Promise.reject(new Error('Client has already been connected. You cannot reuse a client.'))};
 const applied=await runMovingBudgetSettle({client:connected,policy:POLICY,apply:true,environmentId:'isolated-qa',now:()=>Date.parse('2026-11-09T12:00:00Z')});
 assert.deepEqual(applied.receipt,{kind:'moving_budget_settle_receipt',appliedAtUtc:'2026-11-09T12:00:00.000Z',database:'postgres',
  policy:{gpuRateUsdPerSecond:0.00076,minChargeUsd:0.05},
  budgets:[{budgetId:'maud-test-20261017',sessions:1,settled:0,beforeMicroUsd:1200000,afterMicroUsd:1200000},
   {budgetId:'vera-v1-test-20261017',sessions:2,settled:2,beforeMicroUsd:2400000,afterMicroUsd:138000}],failures:[]});
 assert.deepEqual([await f.amounts(a),await f.amounts(b),await f.amounts(open)],
  [{binding:88000,days:[88000]},{binding:50000,days:[50000]},{binding:1200000,days:[1200000]}]);
 const twice=await runMovingBudgetSettle({client:f.client,policy:POLICY,apply:true,environmentId:'isolated-qa'});
 assert.equal(twice.plan.sessions.filter(item=>item.settle).length,0,'a second run has nothing to settle');
 assert.deepEqual(twice.receipt.budgets.map(item=>item.settled),[0,0]);
 // Without UPDATE for the app role, --apply refuses before any write.
 await f.db.query('CREATE ROLE settle_reader');await f.db.query('GRANT USAGE ON SCHEMA croupier_studio TO settle_reader');
 await f.db.query('GRANT SELECT ON ALL TABLES IN SCHEMA croupier_studio TO settle_reader');await f.db.query('SET ROLE settle_reader');
 await assert.rejects(runMovingBudgetSettle({client:f.client,policy:POLICY,apply:true,environmentId:'isolated-qa'}),/moving_budget_settle_privilege_missing/);
 await f.db.query('RESET ROLE');
});

test('settlement tool CLI: --apply without --environment and a malformed local price stop before any connection',()=>{
 const tool=fileURLToPath(new URL('../../../tools/moving-budget-settle.mjs',import.meta.url));
 const run=(args,env={})=>spawnSync(process.execPath,[tool,...args],{encoding:'utf8',env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,
  SCOUTGAMING_MAIN_APP_URL:'postgresql://fixture.invalid/none',...env}});
 const noEnv=run(['--apply']);
 assert.equal(noEnv.status,2);assert.match(noEnv.stderr,/--apply kräver --environment <id>/);assert.match(noEnv.stderr,/lokala miljön/);
 assert.equal(run(['--apply','--environment']).status,2,'the id itself is required');
 const badPrice=run(['--apply','--environment','production'],{CROUPIER_MOVING_SPEECH_MIN_CHARGE_USD:'abc'});
 assert.equal(badPrice.status,2);assert.match(badPrice.stderr,/Ogiltigt pris i den lokala miljön/);
});

// Preload (10 Nov 2026, moving-speech-runtime.mjs preload): a job without text that loads the model when a warm period
// begins. It reserves and is settled exactly as a question's prewarm; these are the amounts behind the documentation.
test('a preload is reserved as any attempt and settled to what its job ran: about 0.11 USD cold, 0.05 USD when the model was already loaded',()=>{
  const policy=movingSpeechCostPolicy({}),reserve=DRAGAN_BUDGET;
  assert.equal(reserve.reserveMicroUsd,1200000,'admitted before the kept-warm worker runs: the cold reservation');
  assert.equal(reserve.warmReserveMicroUsd,250000,'admitted beside a running worker: the warm one');
  // Cold: the worker starts and loads the model (about 85 s measured for vera-v1), then ends its own job.
  const cold=movingSessionCostEstimate({hasJob:true,executionMs:85000,delayMs:0},policy);
  assert.deepEqual({...cold},{estimateMicroUsd:114600,basis:'execution_time',billableMs:85000});
  assert.equal(movingSettledMicroUsd(reserve.reserveMicroUsd,cold.estimateMicroUsd),114600,'the cold reservation is lowered to the estimate');
  // The model was already loaded (a worker still up after a deploy): a job of a few seconds.
  const loaded=movingSessionCostEstimate({hasJob:true,executionMs:5000,delayMs:0},policy);
  assert.equal(movingSettledMicroUsd(reserve.warmReserveMicroUsd,loaded.estimateMicroUsd),53800);
  // Without the provider's execution time the journal's own span bounds it, and no estimate exceeds the cold reservation.
  const bound=movingSessionCostEstimate({hasJob:true,createdAtMs:0,releasedAtMs:120000},policy);
  assert.deepEqual({...bound},{estimateMicroUsd:141200,basis:'journal_bound',billableMs:120000});
  const longest=movingSessionCostEstimate({hasJob:true},policy);
  assert.equal(movingSettledMicroUsd(reserve.warmReserveMicroUsd,longest.estimateMicroUsd)<=reserve.reserveMicroUsd,true);
  // A preload whose admission was refused after the reservation but before the POST costs the minimum charge only.
  assert.equal(movingSessionCostEstimate({hasJob:false,notSubmitted:true},policy).estimateMicroUsd,50000);
});
