import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { safeChildDiagnosticLine, createChildDiagnosticForwarder, withChildDiagnostics } from '../child-diagnostics.mjs';
import { childSpecifications, validateCloudConfig } from '../config.mjs';
import { startChildren } from '../process-group.mjs';
import { main } from '../start.mjs';
import { fixtureDatabaseUrl } from '../../../test/fixtures/database-url.mjs';

// Inert, per-run fixture credentials (test/fixtures/database-url.mjs), never a static password in Git.
const gameDatabaseUrl = fixtureDatabaseUrl('postgresql://game.neon.tech/game?sslmode=require', 'game');

const guard = { event: 'moving_drift_guard_rejected', phase: 'submit', reason: 'observation_unknown', desiredMode: 'saving', drainRequired: false,
  observedStatus: 'unknown', observedReason: 'drift_observation_stale', executionAge: 'fresh', observationAge: 'stale', lease: 'active',
  revisionMatches: true, operationMatches: true, profileMatches: true, endpointMatches: true, catalogueMatches: true, executorFenceMatches: true,
  appliedRevisionMatches: true, appliedOperationMatches: true, executionIdentityMatches: true, observationCatalogueMatches: true };

const socketIdentity = { event: 'shared_room_socket_identity', processId: '38657101-da59-4796-96e2-2dbf7e014c4b',
  socketNonce: '62fe0cc0-912f-4a4d-8a56-819794c8b2c1', at: 1793448000000 };

test('room socket correlation forwards only generated UUIDs and a safe timestamp, never extra fields', () => {
  const emitted=[];
  const {web}=withChildDiagnostics({web:{}},{emit:line=>emitted.push(JSON.parse(line))});
  const line=JSON.stringify({...socketIdentity,source:'private-source',cookie:'private-cookie',token:'private-token',
    text:'private-text',url:'https://private.invalid',headers:{authorization:'Bearer private-secret'},actorId:'private-actor'});
  web.onStdoutLine(line);web.onStderrLine(line);
  assert.deepEqual(emitted,[{...socketIdentity,source:'game'},{...socketIdentity,source:'game'}]);
  assert.equal(JSON.stringify(emitted).includes('private'),false);
});

test('room socket correlation drops missing, malformed or unsafe required fields', () => {
  for(const key of ['processId','socketNonce']) {
    for(const value of [undefined,null,1,{},[],socketIdentity[key].toUpperCase(),'private-token','https://private.invalid',
      socketIdentity[key]+'\n',socketIdentity[key].replace('-4','-1'),socketIdentity[key].slice(0,19)+'0'+socketIdentity[key].slice(20)]) {
      assert.equal(safeChildDiagnosticLine(JSON.stringify({...socketIdentity,[key]:value})),null,key);
    }
  }
  for(const at of [undefined,null,'1793448000000',true,{},-1,1.5,Number.MAX_SAFE_INTEGER,8640000000000001,Infinity])
    assert.equal(safeChildDiagnosticLine(JSON.stringify({...socketIdentity,at})),null);
  for(const at of [0,Date.now(),8640000000000000])
    assert.equal(JSON.parse(safeChildDiagnosticLine(JSON.stringify({...socketIdentity,at}))).at,at);
});

test('room socket diagnostics share the existing stream flood cap and never propagate emitter failures', () => {
  const emitted=[];
  const {web}=withChildDiagnostics({web:{}},{limit:2,emit:line=>{emitted.push(JSON.parse(line));throw Error('sink unavailable');}});
  web.onStdoutLine(JSON.stringify({...socketIdentity,processId:'invalid'}));
  web.onStdoutLine(JSON.stringify(socketIdentity));
  web.onStderrLine(JSON.stringify({event:'moving_speech_cleanup_requires_recovery'}));
  web.onStderrLine(JSON.stringify(socketIdentity));web.onStdoutLine(JSON.stringify(socketIdentity));
  assert.deepEqual(emitted,[{...socketIdentity,source:'game'},{event:'moving_speech_cleanup_requires_recovery',source:'game'}]);
});

test('the actual room upgrade console.info record crosses a real child stdout and production forwarder', {timeout:5000}, async t => {
  const emitted=[],startedAt=Date.now();let received;
  const observed=new Promise(resolve=>{received=resolve;});
  const moduleUrl=new URL('../../../services/game/shared-room/shared-room-upgrade.mjs',import.meta.url).href;
  const script=`
    import {EventEmitter} from 'node:events';
    import {createSharedRoomUpgrade} from ${JSON.stringify(moduleUrl)};
    class Server extends EventEmitter {
      handleUpgrade(request,socket,head,done){const client=new EventEmitter();client.readyState=3;done(client);}
      close(done){done();}
    }
    const request=Object.assign(new EventEmitter(),{method:'GET',url:'/shared-room/synthetic',rawHeaders:[],
      headers:{host:'engine.invalid',origin:'https://player.invalid',upgrade:'websocket',connection:'Upgrade',cookie:'private-cookie'}});
    const raw=Object.assign(new EventEmitter(),{readable:true,writable:true,readableEnded:false,destroyed:false,pause(){},resume(){}});
    const upgrade=createSharedRoomUpgrade({engineOrigin:'https://engine.invalid',origin:'https://player.invalid',WebSocketServer:Server,
      channel:{async prepare(){return {attach(){}};},close(){}}});
    console.info('private startup text https://private.invalid');
    await upgrade.handleUpgrade(request,raw,Buffer.alloc(0));await upgrade.close();
    setInterval(()=>{},1000);
  `;
  const specs=withChildDiagnostics({web:{command:process.execPath,args:['--input-type=module','-e',script],cwd:process.cwd(),
    env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot}}},{emit:line=>{emitted.push(JSON.parse(line));received();}});
  const group=await startChildren(specs,{portCheck:async()=>{},wait:async()=>{}});
  t.after(()=>group.stop());
  await Promise.race([observed,group.ended.then(()=>assert.fail('child exited before correlation log'))]);
  await group.stop();
  assert.equal(emitted.length,1);
  const row=emitted[0];
  assert.deepEqual(Object.keys(row).sort(),['at','event','processId','socketNonce','source']);
  assert.equal(row.event,socketIdentity.event);assert.equal(row.source,'game');
  assert.notEqual(row.processId,row.socketNonce);assert.ok(row.at>=startedAt && row.at<=Date.now());
  assert.equal(JSON.stringify(row).includes('private'),false);
});

test('allowlisted finite game diagnostics are forwarded verbatim and tagged as game output', () => {
  const forwarded = JSON.parse(safeChildDiagnosticLine(JSON.stringify(guard)));
  assert.equal(forwarded.event, 'moving_drift_guard_rejected'); assert.equal(forwarded.source, 'game');
  assert.equal(forwarded.reason, 'observation_unknown'); assert.equal(forwarded.observationAge, 'stale');
  assert.equal(Object.keys(forwarded).length, Object.keys(guard).length + 1);
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'moving_drift_readback_timing', phase: 'provider_observation', result: 'success', durationClass: 'overdue' }))),
    { event: 'moving_drift_readback_timing', source: 'game', phase: 'provider_observation', result: 'success', durationClass: 'overdue' });
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'moving_speech_preparation_failed', code: 'moving_worker_closed', cause: 'moving_worker_closed',
    phase: 'worker-ready', streamId: 'a'.repeat(32), requestId: '38657101-da59-4796-96e2-2dbf7e014c4b' }))),
    { event: 'moving_speech_preparation_failed', source: 'game', code: 'moving_worker_closed', phase: 'worker-ready', streamId: 'a'.repeat(32), requestId: '38657101-da59-4796-96e2-2dbf7e014c4b', cause: 'moving_worker_closed' });
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'moving_drift_readback_failed', code: 'drift_observation_unverified' }))),
    { event: 'moving_drift_readback_failed', source: 'game', code: 'drift_observation_unverified' });
});

// 10 Nov 2026: the stream receipt's original cause and one timing line per moving answer reach the log.
test('stream interruption cause and stream timing forward only safe codes, counts and durations', () => {
  const base = { event: 'moving_speech_stream_interrupted', code: 'moving_speech_unavailable', phase: 'chunk-current', streamId: 'a'.repeat(32), requestId: null };
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...base, cause: 'generated_speech_moving_session_inactive' }))),
    { ...base, source: 'game', cause: 'generated_speech_moving_session_inactive' });
  // 10 Nov 2026: any identifier of our own shape passes, the room chat's codes included.
  for (const cause of ['stale_round_revision', 'shared_room_chat_member_changed', 'drift_not_admitting'])
    assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...base, cause }))), { ...base, source: 'game', cause }, cause);
  // A missing or unsafe cause is null; the receipt itself still reaches the log.
  for (const cause of [undefined, null, 'Bearer secret', 'https://evil.invalid', 'moving_' + 'x'.repeat(75), 'Provider_secret', 'ab', '_x_y', 'provider-secret',
    'stale_round_revision\n', { code: 'moving_x' }])
    assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...base, cause }))), { ...base, source: 'game', cause: null }, String(cause));
  // The preparation receipt carries the same cause (moving-speech-runtime.mjs movingSpeechPreparationFailureReceipt).
  const preparation = { event: 'moving_speech_preparation_failed', code: 'moving_speech_unavailable', phase: 'worker-ready', streamId: 'a'.repeat(32), requestId: null };
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...preparation, cause: 'stale_round_revision', prewarm: true, text: 'private' }))),
    { ...preparation, source: 'game', cause: 'stale_round_revision' });
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...preparation, cause: 'Bearer secret' }))), { ...preparation, source: 'game', cause: null });
  const timing = { event: 'moving_speech_stream_timing', streamId: 'b'.repeat(32), dealerId: 'maud', room: true, outcome: 'complete', chunks: 10, frames: 120,
    firstChunkMs: 2400, totalMs: 7100, maxGapMs: 610, meanGapMs: 520, transferChecks: 1, transferMaxMs: 900, outputChecks: 4, outputMaxMs: 1300,
    currentChecks: 3, currentMaxMs: null };
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...timing, text: 'private spoken text', url: 'https://private.invalid' }))), { ...timing, source: 'game' });
  for (const change of [{ outcome: 'paused' }, { chunks: -1 }, { frames: 1.5 }, { totalMs: '7100' }, { maxGapMs: -5 }, { meanGapMs: 86400001 }, { streamId: 'private' },
    { dealerId: 'Maud' }, { room: 'yes' }, { currentChecks: undefined }])
    assert.equal(safeChildDiagnosticLine(JSON.stringify({ ...timing, ...change })), null, JSON.stringify(change));
});

// Review of #1262: one timing line per spoken answer must never spend the cap the recovery and cleanup lines need.
test('the stream timing line has its own cap of 300 per process inside the shared one', () => {
  const emitted = [];
  const forward = createChildDiagnosticForwarder({ emit: line => emitted.push(JSON.parse(line).event) });
  const timing = JSON.stringify({ event: 'moving_speech_stream_timing', streamId: 'b'.repeat(32), dealerId: 'maud', room: true, outcome: 'complete', chunks: 1, frames: 12,
    firstChunkMs: 1, totalMs: 2, maxGapMs: null, meanGapMs: null, transferChecks: 0, transferMaxMs: null, outputChecks: 0, outputMaxMs: null, currentChecks: 1, currentMaxMs: 1 });
  for (let i = 0; i < 2500; i++) forward(timing);
  forward(JSON.stringify({ event: 'moving_speech_recovery', dealerId: 'maud', unresolved: 1 }));
  forward(JSON.stringify({ event: 'moving_speech_cleanup_requires_recovery' }));
  assert.equal(emitted.filter(event => event === 'moving_speech_stream_timing').length, 300);
  assert.deepEqual(emitted.slice(300), ['moving_speech_recovery', 'moving_speech_cleanup_requires_recovery']);
  // The shared cap still bounds every event together, the capped one included.
  const few = [], capped = createChildDiagnosticForwarder({ emit: line => few.push(JSON.parse(line).event), limit: 2 });
  for (const line of [timing, JSON.stringify({ event: 'moving_speech_cleanup_requires_recovery' }), timing, JSON.stringify({ event: 'moving_speech_cleanup_requires_recovery' })]) capped(line);
  assert.deepEqual(few, ['moving_speech_stream_timing', 'moving_speech_cleanup_requires_recovery']);
});

test('unknown events, extra or unsafe fields, text, oversized and non-JSON lines are dropped', () => {
  assert.equal(safeChildDiagnosticLine('croupier demo on http://127.0.0.1:4173'), null);
  assert.equal(safeChildDiagnosticLine(JSON.stringify({ event: 'chat_speech_timing', trace: 'abcd', stage: 'text', ms: 5 })), null);
  assert.equal(safeChildDiagnosticLine(JSON.stringify({ event: 'speech_reply_library', status: 'ready' })), null);
  for (const status of [{ state: 'saved' }, { state: 'skipped', code: 'reply_library_save_failed' }, { state: 'failed' },
    { state: 'failed', code: 'https://evil.invalid' }, { code: 'reply_library_capture_limit' }, {}])
    assert.equal(safeChildDiagnosticLine(JSON.stringify({ event: 'speech_reply_library', ...status })), null, JSON.stringify(status));
  assert.equal(safeChildDiagnosticLine(JSON.stringify({ event: 'idle_game_event_advice', roomId: 'room-a', dealerId: 'paow', mode: 'active' })), null);
  assert.equal(safeChildDiagnosticLine(JSON.stringify({ ...guard, reason: 'https://evil.invalid/?ticket=abc' })), null);
  assert.equal(safeChildDiagnosticLine(JSON.stringify({ ...guard, observationAge: 'ancient' })), null);
  // A room chat's prefixed request id never hides the failure code: the id is dropped, the line kept.
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'moving_speech_preparation_failed', code: 'generated_speech_session_busy', phase: 'admission', streamId: null, requestId: 'chat-913902fb-c9cd-4bd1-8759-c0e2ab5653f3' }))),
    { event: 'moving_speech_preparation_failed', source: 'game', code: 'generated_speech_session_busy', phase: 'admission', streamId: null, requestId: null, cause: null });
  assert.equal(safeChildDiagnosticLine(JSON.stringify({ event: 'moving_speech_preparation_failed', code: 'Bearer secret', phase: 'x', streamId: null, requestId: null })), null);
  assert.equal(safeChildDiagnosticLine(JSON.stringify({ event: 'moving_speech_preparation_failed', code: 'moving_worker_closed', phase: 'submit', streamId: 'not-hex', requestId: null })), null);
  assert.equal(safeChildDiagnosticLine(JSON.stringify({ event: 'moving_drift_readback_timing', phase: 'provider_observation', result: 'success', durationClass: 'slow', extra: 'ignored' })).includes('extra'), false);
  assert.equal(safeChildDiagnosticLine(JSON.stringify({ event: 'moving_drift_readback_failed', code: 'drift_x', url: 'https://x' })).includes('url'), false);
  assert.equal(safeChildDiagnosticLine('{' + 'x'.repeat(5000) + '}'), null);
  assert.equal(safeChildDiagnosticLine('["event","moving_drift_readback_failed"]'), null);
  assert.equal(safeChildDiagnosticLine('{"event":{"toString":1}}'), null);
});

test('the forwarder is bounded, swallows emitter failures and is attached only by the production start default', async () => {
  const emitted = [];
  const forward = createChildDiagnosticForwarder({ emit: value => { emitted.push(value); if (emitted.length === 2) throw Error('log sink closed'); }, limit: 3 });
  for (let i = 0; i < 6; i++) forward(JSON.stringify({ event: 'moving_drift_readback_failed', code: 'drift_observation_unverified' }));
  forward('plain text');
  assert.equal(emitted.length, 3);
  const specs = withChildDiagnostics({ web: { command: 'node', env: {} } }, { emit: () => {} });
  assert.equal(typeof specs.web.onStdoutLine, 'function'); assert.equal(specs.web.onStderrLine, specs.web.onStdoutLine);
  assert.deepEqual(Object.keys(specs), ['web']);
  // Specifications stay stdio-free until start applies the transform; QA keeps its own transform.
  const env = { NODE_ENV:'production', CROUPIER_CLOUD_LAUNCH:'pilot', PUBLIC_URL:'https://game.example.test',
    CROUPIER_PUBLIC_ORIGIN:'https://game.example.test', CROUPIER_VERCEL_TRANSPORT_ORIGIN:'https://engine.example.test',
    CROUPIER_VERCEL_INGRESS_SECRET:'fixture-ingress-secret-'.repeat(2),
    RENDER_EXTERNAL_URL:'https://engine.example.test', PORT:'10000', CROUPIER_GAME_DATABASE_URL:gameDatabaseUrl,
    CROUPIER_STUDIO_ENVIRONMENT_ID:'production', CROUPIER_STUDIO_WORKSPACE_ID:'croupier',
    BLOB_READ_WRITE_TOKEN:'fixture-blob',
    OPENCLAW_PRODUCT_SPEECH_URL:'https://speech.example.test', OPENCLAW_PRODUCT_SPEECH_TOKEN:'fixture-speech' };
  const plain = childSpecifications(validateCloudConfig(env), env);
  assert.deepEqual(Object.keys(plain), ['web']);
  assert.equal(plain.web.onStdoutLine, undefined);
  await assert.rejects(main(['--bogus'], env), /Usage/);
});

test('a real child process: console.warn diagnostics on stderr reach the parent emitter, startup text and stdout noise do not', async () => {
  const emitted = [];
  const script = [
    "console.log('croupier demo on http://127.0.0.1:4173 private-startup-detail');",
    "console.warn('plain startup warning that must stay private');",
    "console.warn(JSON.stringify({event:'moving_drift_guard_rejected',phase:'submit',reason:'observation_unknown',desiredMode:'saving',drainRequired:false,observedStatus:'unknown',observedReason:'drift_observation_stale',executionAge:'fresh',observationAge:'stale',lease:'active',revisionMatches:true,operationMatches:true,profileMatches:true,endpointMatches:true,catalogueMatches:true,executorFenceMatches:true,appliedRevisionMatches:true,appliedOperationMatches:true,executionIdentityMatches:true,observationCatalogueMatches:true}));",
    "console.info(JSON.stringify({event:'moving_drift_readback_timing',phase:'provider_observation',result:'success',durationClass:'overdue'}));",
    "console.warn(JSON.stringify({event:'moving_speech_preparation_failed',code:'generated_speech_total_budget_exhausted',phase:'admission',streamId:null,requestId:'62fe0cc0-912f-4a4d-8a56-819794c8b2c1'}));",
    'setTimeout(()=>{},200);',
  ].join('\n');
  const specs = withChildDiagnostics({ web: { command: process.execPath, args: ['-e', script], cwd: process.cwd(), env: { PATH: process.env.PATH } } }, { emit: value => emitted.push(JSON.parse(value)) });
  let seenStdio;
  const group = await startChildren(specs, { portCheck: async () => {}, wait: async () => {},
    spawnProcess: (command, args, options) => { seenStdio ??= options.stdio; return spawn(command, args, options); } });
  await new Promise(resolve => setTimeout(resolve, 600));
  await group.stop();
  assert.deepEqual(seenStdio, ['ignore', 'pipe', 'pipe']);
  assert.deepEqual(emitted.map(row => row.event).sort(), ['moving_drift_guard_rejected', 'moving_drift_readback_timing', 'moving_speech_preparation_failed']);
  assert.equal(emitted.find(row => row.event === 'moving_speech_preparation_failed').code, 'generated_speech_total_budget_exhausted');
  assert.ok(emitted.every(row => row.source === 'game' && !JSON.stringify(row).includes('private') && !JSON.stringify(row).includes('startup')));
});

test('moving speech recovery is forwarded per dealer with a bounded dealer ID and count only', () => {
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'moving_speech_recovery', dealerId: 'paow', unresolved: 2, sessionIds: ['a'.repeat(32)] }))),
    { event: 'moving_speech_recovery', source: 'game', dealerId: 'paow', unresolved: 2 });
  for (const bad of [{ unresolved: 1 }, { dealerId: 'Paow', unresolved: 1 }, { dealerId: 'x'.repeat(41), unresolved: 1 },
    { dealerId: 'https://evil.invalid', unresolved: 1 }, { dealerId: 'paow', unresolved: -1 }, { dealerId: 'paow', unresolved: 100001 }, { dealerId: 'paow' }])
    assert.equal(safeChildDiagnosticLine(JSON.stringify({ event: 'moving_speech_recovery', ...bad })), null, JSON.stringify(bad));
});

test('moving speech bank verification is forwarded per dealer with a fixed state and reason only', () => {
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'moving_speech_bank', dealerId: 'paow', state: 'ready', error: 'private' }))),
    { event: 'moving_speech_bank', source: 'game', dealerId: 'paow', state: 'ready' });
  for (const reason of ['configuration_or_bank_invalid', 'bank_verification_timeout', 'bank_verification_error'])
    assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'moving_speech_bank', dealerId: 'paow', state: 'unavailable', reason }))),
      { event: 'moving_speech_bank', source: 'game', dealerId: 'paow', state: 'unavailable', reason });
  for (const bad of [{ dealerId: 'paow', state: 'unavailable' }, { dealerId: 'paow', state: 'unavailable', reason: 'https://private.invalid' },
    { dealerId: 'Paow', state: 'ready' }, { state: 'ready' }, { dealerId: 'paow', state: 'pending' }])
    assert.equal(safeChildDiagnosticLine(JSON.stringify({ event: 'moving_speech_bank', ...bad })), null, JSON.stringify(bad));
});

test('optional speech startup diagnostic forwards only fixed unavailable status and reasons',()=>{
  const emitted=[];
  const {web}=withChildDiagnostics({web:{}},{emit:line=>emitted.push(JSON.parse(line))});
  for(const reason of ['configuration_invalid','configuration_or_bank_invalid','bank_preflight_timeout']) {
    web.onStderrLine(JSON.stringify({event:'speech_startup_unavailable',state:'unavailable',reason,
      error:'private-provider-failure',url:'https://private.invalid',token:'private-token'}));
    assert.deepEqual(emitted.at(-1),{event:'speech_startup_unavailable',source:'game',state:'unavailable',reason});
  }
  for(const invalid of [{state:'ready',reason:'configuration_invalid'},
    {state:'unavailable',reason:'private-provider-failure'}, {reason:'configuration_invalid'}]) {
    assert.equal(safeChildDiagnosticLine(JSON.stringify({event:'speech_startup_unavailable',...invalid})),null);
  }
  assert.equal(emitted.length,3);assert.equal(JSON.stringify(emitted).includes('private'),false);
});

test('shared-table, still-speech, reply-library and settle failures reach the log in a bounded form', () => {
  const emitted = [];
  const {web} = withChildDiagnostics({web:{}}, {emit:line => emitted.push(JSON.parse(line))});
  // The exact lines services/game writes (server.mjs, generated-speech-stream.mjs, studio-game-commands.mjs).
  web.onStderrLine(JSON.stringify({event:'shared_room_runtime_unavailable'}));
  web.onStdoutLine(JSON.stringify({event:'generated_speech_still_disabled'}));
  web.onStdoutLine(JSON.stringify({event:'speech_reply_library',state:'skipped',code:'reply_library_capture_limit'}));
  web.onStdoutLine(JSON.stringify({event:'speech_reply_library',state:'failed',code:'reply_library_save_failed'}));
  web.onStderrLine(JSON.stringify({event:'studio_game_command_settle_failed',action:'players/password',hook:'players/password:cancel',
    code:'player_runtime_unavailable',statusCode:503,step:'speech',playerId:'private-player-id'}));
  web.onStderrLine(JSON.stringify({event:'studio_game_command_settle_failed',action:'apikeys/rotate',hook:'apikeys:cancel'}));
  assert.deepEqual(emitted, [
    {event:'shared_room_runtime_unavailable',source:'game'},
    {event:'generated_speech_still_disabled',source:'game'},
    {event:'speech_reply_library',source:'game',state:'skipped',code:'reply_library_capture_limit'},
    {event:'speech_reply_library',source:'game',state:'failed',code:'reply_library_save_failed'},
    {event:'studio_game_command_settle_failed',source:'game',action:'players/password',hook:'players/password:cancel',
      code:'player_runtime_unavailable',statusCode:503,step:'speech'},
    {event:'studio_game_command_settle_failed',source:'game',action:'apikeys/rotate',hook:'apikeys:cancel'},
  ]);
  assert.equal(JSON.stringify(emitted).includes('private'), false, 'the player is never named');
  // Extra fields on the field-less events are dropped, never copied.
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({event:'shared_room_runtime_unavailable',error:'private https://x.invalid'}))),
    {event:'shared_room_runtime_unavailable',source:'game'});
  for (const bad of [{action:'https://evil.invalid'},{action:'players'},{hook:'apikeys:cancel'}])
    assert.equal(safeChildDiagnosticLine(JSON.stringify({event:'studio_game_command_settle_failed',...bad})), null, JSON.stringify(bad));
  // An unexpected optional field is omitted, never copied, and the failure itself still reaches the log.
  for (const extra of [{hook:'https://evil.invalid'},{hook:'players/status:cancel.x'},{code:'Bearer secret'},{statusCode:'503'},
    {statusCode:600},{step:'provider'},{playerId:'private-player-id'}])
    assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({event:'studio_game_command_settle_failed',action:'players/password',...extra}))),
      {event:'studio_game_command_settle_failed',source:'game',action:'players/password'}, JSON.stringify(extra));
  assert.equal(JSON.parse(safeChildDiagnosticLine(JSON.stringify({event:'studio_game_command_settle_failed',action:'apikeys/rotate',
    hook:'apikeys:cancel-all',statusCode:302}))).hook, 'apikeys:cancel-all');
});

// 10 Nov 2026: whether an interrupted moving answer's worker ended its own job or the provider cancel ran.
test('moving speech session end forwards only the stream id, fixed outcomes and durations', () => {
  const line = { event: 'moving_speech_session_end', streamId: 'c'.repeat(32), reason: 'cancelled', avbryt: true, cancel: 'worker',
    graceMs: 812, status: 'COMPLETED', outcome: 'released', ms: 950 };
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...line, jobId: 'private-job', url: 'https://private.invalid' }))), { ...line, source: 'game' });
  const before = { ...line, avbryt: false, cancel: 'provider', graceMs: null, status: null, outcome: 'provider_not_terminal' };
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify(before))), { ...before, source: 'game' });
  for (const change of [{ streamId: null }, { streamId: 'private' }, { reason: 'complete' }, { avbryt: 'yes' }, { cancel: 'api' }, { graceMs: -1 },
    { status: 'IN_PROGRESS' }, { outcome: 'Bearer secret' }, { ms: null }, { ms: 1.5 }, { cancel: undefined }])
    assert.equal(safeChildDiagnosticLine(JSON.stringify({ ...line, ...change })), null, JSON.stringify(change));
});

// 10 Nov 2026: the table's chat timing line, the per-answer start line and the warm worker's lines reach the log, so a
// warm answer's 24.6 s can be split by step (prewarm, worker ready, first PCM byte, first frame).
const chatLine = { event: 'shared_room_chat_timing', memberMs: 41, contextMs: 230, memoryMs: 180, speechSelectMs: 310, modelMs: 5100,
  answerCheckMs: 260, speechMs: 9800, prewarmMs: 4200, warmHit: true, reserveWarm: true, ttsStartedBeforeReady: true, workerReadyMs: 8100,
  ttsFirstByteMs: 6900, firstFrameMs: 11800, routeStage: 'complete', escalated: false, requestedModel: 'gpt-6-luna', roundChanged: true,
  totalMs: 15600, speech: 'stream', reaction: 'none' };
test('the table chat timing line forwards ms, booleans and closed labels only, with its own cap', async () => {
  const forwarded = JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...chatLine, text: 'Hej Maud', requestId: 'chat-1', playerId: 'player-a',
    lineId: 'a-' + 'f'.repeat(24), url: 'https://private.invalid/?ticket=secret' })));
  const { event: _event, ...fields } = chatLine;
  assert.deepEqual(forwarded, { event: 'shared_room_chat_timing', source: 'game', ...fields });
  // A failed question: the steps it reached and its public code.
  for (const error of ['product_speech_timeout', 'stale_round_revision', 'shared_room_chat_cancelled', 'openclaw_gateway_unavailable'])
    assert.equal(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'shared_room_chat_timing', modelMs: 20000, totalMs: 20400, error }))).error, error);
  // An unsafe or unknown field is left out, never copied; the line itself is kept.
  for (const change of [{ requestedModel: 'some-private-model' }, { requestedModel: 'gpt-6-luna\nx' }, { error: 'Bearer secret' }, { error: 'private_detail' },
    { modelMs: -1 }, { modelMs: 1.5 }, { modelMs: '5100' }, { warmHit: 1 }, { speech: 'audio' }, { reaction: 'https://x.invalid' },
    { routeStage: 'deep' }, { escalated: 'no' }, { roundChanged: 'shared-room-a-round-5' }, { workerReadyMs: 86400001 }]) {
    const [key] = Object.keys(change), line = JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...chatLine, ...change })));
    assert.equal(Object.hasOwn(line, key), false, JSON.stringify(change)); assert.equal(line.totalMs, chatLine.totalMs);
  }
  for (const totalMs of [undefined, null, -1, 1.5, 'x']) assert.equal(safeChildDiagnosticLine(JSON.stringify({ ...chatLine, totalMs })), null, String(totalMs));
  // The closed model list is the Director's own (plus the relay's gateway-default).
  const { PRODUCT_SPEECH_MODELS } = await import('../../../packages/director/product-speech.mjs');
  const { CHAT_TIMING_MODELS } = await import('../child-diagnostics.mjs');
  assert.deepEqual([...CHAT_TIMING_MODELS].sort(), ['gateway-default', ...PRODUCT_SPEECH_MODELS].sort());
  const emitted = [], forward = createChildDiagnosticForwarder({ emit: line => emitted.push(JSON.parse(line).event) });
  for (let i = 0; i < 400; i++) forward(JSON.stringify(chatLine));
  forward(JSON.stringify({ event: 'moving_speech_cleanup_requires_recovery' }));
  assert.equal(emitted.filter(event => event === 'shared_room_chat_timing').length, 300);
  assert.deepEqual(emitted.slice(300), ['moving_speech_cleanup_requires_recovery']);
});

// 10 Nov 2026 (prewarm): the start line names its admission's phases in ms; the table's line the pool's queue.
test('the start line forwards each admission phase as an integer 0-86,400,000 and leaves anything else out', async () => {
  const { MOVING_SPEECH_START_PHASES } = await import('../child-diagnostics.mjs');
  const start = { event: 'moving_speech_start', dealerId: 'maud', room: true, workerState: 'warm', warmHit: true, textToFirstFrameMs: 5400 };
  const phases = Object.fromEntries(MOVING_SPEECH_START_PHASES.map((key, index) => [key, index * 100]));
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...start, ...phases, extraMs: 5 }))), { ...start, source: 'game', ...phases });
  for (const value of [-1, 1.5, '120', null, 86400001, true]) {
    const line = JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...start, guardMs: value, voiceMs: 300 })));
    assert.equal(Object.hasOwn(line, 'guardMs'), false, JSON.stringify(value)); assert.equal(line.voiceMs, 300); assert.equal(line.dealerId, 'maud');
  }
  assert.equal(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...start, admissionMs: 86400000 }))).admissionMs, 86400000);
  const table = JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...chatLine, poolWaitingMax: 4 })));
  assert.equal(table.poolWaitingMax, 4);
  for (const poolWaitingMax of [-1, 2.5, '3', null]) assert.equal(Object.hasOwn(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...chatLine, poolWaitingMax }))), 'poolWaitingMax'), false);
});

test('the moving start line and the warm worker lines forward the dealer, closed modes and reasons, and numbers only', () => {
  const start = { event: 'moving_speech_start', dealerId: 'maud', room: true, workerState: 'ready', warmHit: true, textToFirstFrameMs: 5400 };
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...start, streamId: 'a'.repeat(32), text: 'Hej' }))), { ...start, source: 'game' });
  assert.equal(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...start, textToFirstFrameMs: null }))).textToFirstFrameMs, null);
  for (const change of [{ dealerId: 'Maud' }, { workerState: 'hot' }, { room: 'yes' }, { warmHit: undefined }, { textToFirstFrameMs: -1 }])
    assert.equal(safeChildDiagnosticLine(JSON.stringify({ ...start, ...change })), null, JSON.stringify(change));
  const warm = { event: 'moving_speech_warm', dealerId: 'maud', mode: 'warm', reason: 'auto', untilMs: 1762790400000, estimatedMicroUsd: 275000 };
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...warm, endpointId: 'private-endpoint' }))), { ...warm, source: 'game' });
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'moving_speech_warm', dealerId: 'maud', mode: 'refused', reason: 'budget',
    code: 'warm_budget_unavailable', untilMs: 1762790400000 }))), { event: 'moving_speech_warm', source: 'game', dealerId: 'maud', mode: 'refused',
    reason: 'budget', untilMs: 1762790400000, code: 'warm_budget_unavailable' });
  for (const reason of ['fail_safe_tick_failed', 'shutdown_failed', 'warm_disabled', 'configuration_invalid'])
    assert.equal(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'moving_speech_warm', dealerId: 'maud', mode: 'cold', reason }))).reason, reason);
  for (const change of [{ mode: 'hot' }, { reason: 'https://x.invalid' }, { dealerId: undefined }])
    assert.equal(safeChildDiagnosticLine(JSON.stringify({ ...warm, ...change })), null, JSON.stringify(change));
  assert.deepEqual(Object.keys(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...warm, code: 'Bearer secret', estimatedMicroUsd: -5 })))).sort(),
    ['dealerId', 'event', 'mode', 'reason', 'source', 'untilMs']);
  const hold = { event: 'moving_speech_warm_hold', dealerId: 'maud', reason: 'speech', untilMs: 1762790400000 };
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...hold, playerId: 'private' }))), { ...hold, source: 'game' });
  assert.equal(safeChildDiagnosticLine(JSON.stringify({ ...hold, reason: 'player-a' })), null);
  // The preload's line (10 Nov 2026): the dealer, a closed mode, ms and our own identifiers.
  const preload = { event: 'moving_speech_preload', dealerId: 'vera-v1', mode: 'failed', ms: 81234, reason: 'worker_ready', code: 'moving_worker_startup_timeout' };
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...preload, requestId: 'preload-private', roomId: 'room-a' }))), { ...preload, source: 'game' });
  for (const mode of ['started', 'ready', 'adopted', 'skipped'])
    assert.equal(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'moving_speech_preload', dealerId: 'maud', mode, ms: 0 }))).mode, mode);
  for (const change of [{ mode: 'retried' }, { dealerId: null }, { dealerId: 'Vera' }])
    assert.equal(safeChildDiagnosticLine(JSON.stringify({ ...preload, ...change })), null, JSON.stringify(change));
  assert.deepEqual(Object.keys(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ ...preload, ms: -1, reason: 'Bearer secret', code: 'https://x.invalid' })))).sort(),
    ['dealerId', 'event', 'mode', 'source']);
});

// 10 Nov 2026: the opening line said over the deal was invisible in the engine log (its trace events were not listed),
// so nobody could tell why the dealer did not speak while dealing.
test('the opening line\'s steps are forwarded with dealer, time since the request and the drop\'s reason only', () => {
  const dropped = safeChildDiagnosticLine(JSON.stringify({ event: 'opening_line_dropped', dealerId: 'maud', sinceMs: 6400, reason: 'opening_line_late',
    roomId: 'room-1', roundKey: 'window-1', text: 'Lycka till, Jakob!' }));
  assert.deepEqual(JSON.parse(dropped), { event: 'opening_line_dropped', source: 'game', dealerId: 'maud', sinceMs: 6400, reason: 'opening_line_late' });
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'opening_line_ready', dealerId: 'maud', sinceMs: 15200, renders: 1 }))),
    { event: 'opening_line_ready', source: 'game', dealerId: 'maud', sinceMs: 15200, renders: 1 });
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'opening_line_used', dealerId: 'maud', sinceMs: 20010, ver: 12 }))),
    { event: 'opening_line_used', source: 'game', dealerId: 'maud', sinceMs: 20010, ver: 12 });
  // 11 Nov 2026: the line's tickets went out before the start (förbuffring), and a dropped ready line says which part of
  // the plan changed. Counts and fixed codes only.
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'opening_line_buffered', dealerId: 'blankurius', sinceMs: 4100, sockets: 2, roomId: 'room-1', speechId: 'a'.repeat(32) }))),
    { event: 'opening_line_buffered', source: 'game', dealerId: 'blankurius', sinceMs: 4100, sockets: 2 });
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'opening_line_dropped', dealerId: 'maud', sinceMs: 20652, reason: 'opening_line_plan_changed', detail: 'start_reveals' }))),
    { event: 'opening_line_dropped', source: 'game', dealerId: 'maud', sinceMs: 20652, reason: 'opening_line_plan_changed', detail: 'start_reveals' });
  // An unsafe field is left out; the line is kept.
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'opening_line_dropped', dealerId: 'maud', sinceMs: -1, reason: 'https://evil.invalid/x' }))),
    { event: 'opening_line_dropped', source: 'game', dealerId: 'maud' });
  for (const event of ['opening_line_requested', 'opening_line_text', 'opening_line_unheard'])
    assert.equal(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event, sinceMs: 0 }))).event, event);
  assert.equal(safeChildDiagnosticLine(JSON.stringify({ event: 'opening_line_other', sinceMs: 0 })), null);
});

test('the caps count per hour: a long-lived process logs again in the next hour, a loop is still bounded within one', () => {
  let at = 1000;
  const emitted = [], forward = createChildDiagnosticForwarder({ emit: line => emitted.push(JSON.parse(line).event), limit: 3, now: () => at,
    eventLimits: { opening_line_dropped: 2 } });
  const dropped = JSON.stringify({ event: 'opening_line_dropped', dealerId: 'maud', sinceMs: 1, reason: 'opening_line_late' });
  const cleanup = JSON.stringify({ event: 'moving_speech_cleanup_requires_recovery' });
  for (const line of [dropped, dropped, dropped, cleanup, cleanup]) forward(line);
  assert.deepEqual(emitted, ['opening_line_dropped', 'opening_line_dropped', 'moving_speech_cleanup_requires_recovery']);
  at += 3600000 - 1; forward(cleanup); assert.equal(emitted.length, 3, 'same hour: still capped');
  at += 1; for (const line of [dropped, dropped, dropped, cleanup]) forward(line);
  assert.deepEqual(emitted.slice(3), ['opening_line_dropped', 'opening_line_dropped', 'moving_speech_cleanup_requires_recovery']);
  // A clock that jumps back starts a new window instead of silencing the log.
  at = 5; forward(cleanup); assert.equal(emitted.length, 7);
});

// 11 Nov 2026 (kallstarten): retries and kept jobs of the preload, why a lane did not admit, and the lost POST reply.
test('the cold-start lines forward closed modes, classes and our own codes only', () => {
  const line = value => JSON.parse(safeChildDiagnosticLine(JSON.stringify(value)));
  const dropped = value => assert.equal(safeChildDiagnosticLine(JSON.stringify(value)), null, JSON.stringify(value));
  const preload = { event: 'moving_speech_preload', dealerId: 'maud', mode: 'failed', ms: 514, reason: 'guard', code: 'drift_not_admitting', detail: 'worker_starting', attempt: 3 };
  assert.deepEqual(line(preload), { ...preload, source: 'game' });
  assert.deepEqual(line({ event: 'moving_speech_preload', dealerId: 'maud', mode: 'kept', ms: 0, reason: 'opening_dropped' }),
    { event: 'moving_speech_preload', source: 'game', dealerId: 'maud', mode: 'kept', ms: 0, reason: 'opening_dropped' });
  assert.equal(Object.hasOwn(line({ ...preload, attempt: 0 }), 'attempt'), false);
  assert.equal(Object.hasOwn(line({ ...preload, detail: 'Session 1234 Open' }), 'detail'), false, 'an unsafe detail is left out, the line kept');
  dropped({ ...preload, mode: 'retried' });
  const uncertain = { event: 'moving_speech_submission_uncertain', streamId: 'a'.repeat(32), stage: 'post', response: 'http_4xx', status: 404, code: 'moving_runpod_unavailable', ms: 312 };
  assert.deepEqual(line(uncertain), { ...uncertain, source: 'game' });
  assert.deepEqual(line({ event: 'moving_speech_submission_uncertain', streamId: 'a'.repeat(32), stage: 'before_post', response: 'not_sent', body: 'private' }),
    { event: 'moving_speech_submission_uncertain', source: 'game', streamId: 'a'.repeat(32), stage: 'before_post', response: 'not_sent' });
  assert.equal(Object.hasOwn(line({ ...uncertain, status: 'private text' }), 'status'), false);
  dropped({ ...uncertain, response: 'HTTP 404 Not Found: private' }); dropped({ ...uncertain, stage: 'later' }); dropped({ ...uncertain, streamId: 'job-123' });
  // Marked but never sent, released at once: the failed check's code and the capacity proof's counters, nothing else.
  const unsent = { event: 'moving_speech_submission_unsent', streamId: 'a'.repeat(32), code: 'generated_speech_moving_capacity_unverified',
    running: 0, initializing: 0, throttled: 0, pods: 1, starting: 0, workersMin: 1 };
  assert.deepEqual(line(unsent), { ...unsent, source: 'game' });
  assert.deepEqual(line({ event: 'moving_speech_submission_unsent', streamId: 'a'.repeat(32), code: 'Pod abc123 is RUNNING', pods: 'abc123', workerId: 'private' }),
    { event: 'moving_speech_submission_unsent', source: 'game', streamId: 'a'.repeat(32) });
  dropped({ ...unsent, streamId: 'job-123' });
  assert.deepEqual(line({ event: 'moving_speech_submission_expired_released', state: 'submission_uncertain', evidence: { raw: { workers: {} } } }),
    { event: 'moving_speech_submission_expired_released', source: 'game', state: 'submission_uncertain' });
  assert.deepEqual(line({ event: 'moving_speech_submission_expired_kept', reason: 'recovery_unverified' }),
    { event: 'moving_speech_submission_expired_kept', source: 'game', reason: 'recovery_unverified' });
  assert.deepEqual(line({ event: 'moving_speech_recovery_lease_unverified', sessionId: 'private' }), { event: 'moving_speech_recovery_lease_unverified', source: 'game' });
  assert.equal(line({ event: 'moving_speech_warm', dealerId: 'maud', mode: 'cold', reason: 'submission_pending', untilMs: null, estimatedMicroUsd: 0 }).reason, 'submission_pending');
  assert.equal(line({ event: 'opening_line_dropped', dealerId: 'maud', sinceMs: 5561, reason: 'drift_not_admitting', detail: 'worker_starting' }).detail, 'worker_starting');
  assert.equal(line({ event: 'moving_speech_preparation_failed', code: 'moving_speech_unavailable', phase: 'guard', streamId: null, requestId: null,
    cause: 'drift_not_admitting', detail: 'session_open' }).detail, 'session_open');
  const chat = line({ event: 'shared_room_chat_timing', totalMs: 6132, speech: 'text-only', speechReason: 'drift_not_admitting', speechDetail: 'worker_starting' });
  assert.deepEqual([chat.speechReason, chat.speechDetail], ['drift_not_admitting', 'worker_starting']);
  assert.equal(Object.hasOwn(line({ event: 'shared_room_chat_timing', totalMs: 1, speechReason: 'Jakob asked: why?' }), 'speechReason'), false);
});

// 11 Nov 2026 (Maud's table): a room socket closed about 4 s after a bet and nothing in the log said why.
test('a room socket\'s close and slow-read lines forward the socket nonce, codes, causes and milliseconds only', () => {
  const read = value => { const line = safeChildDiagnosticLine(JSON.stringify(value)); return line === null ? null : JSON.parse(line); };
  const nonce = socketIdentity.socketNonce, secrets = { actorId: 'private-actor', sessionId: 'private-session', roomId: 'private-room', cookie: 'private-cookie' };
  const closed = { event: 'shared_room_socket_closed', socketNonce: nonce, by: 'engine', code: 1011, reason: 'shared_room_unavailable',
    cause: 'read_timeout', ageMs: 90600, lastReadMs: 4001, frames: 12 };
  assert.deepEqual(read({ ...closed, ...secrets }), { ...closed, source: 'game' });
  const peer = { event: 'shared_room_socket_closed', by: 'peer', code: null, reason: 'transport_closed', ageMs: 590001, lastReadMs: null, frames: 0 };
  assert.deepEqual(read(peer), { ...peer, source: 'game' });
  const unsafe = read({ ...closed, reason: 'Jakob <private>', cause: 'something_else', socketNonce: 'player-a', frames: -1 });
  assert.deepEqual(unsafe, { event: 'shared_room_socket_closed', source: 'game', by: 'engine', code: 1011, ageMs: 90600, lastReadMs: 4001 });
  for (const bad of [{ ...closed, by: 'client' }, { ...closed, code: 999 }, { ...closed, code: '1011' }, { ...closed, ageMs: -1 }])
    assert.equal(read(bad), null);
  // Review 11 Nov 2026: a peer's reason is chosen by the browser; only the channel's own reasons pass, not any identifier.
  assert.equal(Object.hasOwn(read({ ...peer, code: 4000, reason: 'jakob_eberg_private' }), 'reason'), false);
  // A read in flight (or its retry wait) when the socket closed: its age and step.
  const hung = { ...closed, by: 'peer', code: 1000, reason: 'shared_room_closed', readingMs: 3900, readingStep: 'read' };
  delete hung.cause;
  assert.deepEqual(read(hung), { ...hung, source: 'game' });
  assert.equal(read({ ...closed, readingMs: 10, readingStep: 'retry_wait' }).readingStep, 'retry_wait');
  const odd = read({ ...closed, readingMs: -1, readingStep: 'sql text' });
  assert.equal(Object.hasOwn(odd, 'readingMs') || Object.hasOwn(odd, 'readingStep'), false);
  const timing = { event: 'shared_room_read_timing', socketNonce: nonce, outcome: 'retry', cause: 'read_timeout', retry: false, timeoutMs: 4000,
    checkMs: 3100, snapshotMs: 400, presentationMs: 380, totalMs: 4001, pending: 'recheck', poolWaitingMax: 5 };
  assert.deepEqual(read({ ...timing, ...secrets }), { ...timing, source: 'game' });
  assert.equal(read({ ...timing, outcome: 'other' }), null);
  assert.equal(Object.hasOwn(read({ ...timing, pending: 'sql text' }), 'pending'), false);
  const command = { event: 'shared_room_command_timing', op: 'doubleBets', authorizeMs: 310, transactionMs: 820, replay: false };
  assert.deepEqual(read({ ...command, ...secrets }), { ...command, source: 'game' });
  assert.equal(read({ ...command, op: 'bet; drop' }), null);
  const film = { event: 'shared_room_film_failed', code: 'local_film_no_presented_frame', device: 'phone', os: 'ios', kind: 'deal',
    clipId: '20000000-0000-4000-8000-000000000002', hidden: false, shown: true };
  assert.deepEqual(read({ ...film, ...secrets, userAgent: 'private-agent' }), { ...film, source: 'game' });
  assert.equal(read({ ...film, code: 'local_film_custom' }), null);
  assert.equal(Object.hasOwn(read({ ...film, clipId: 'jakob@example.invalid' }), 'clipId'), false);
});
