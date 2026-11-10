import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { createStreamCheckPacer } from '../../../services/game/speech/moving/moving-speech-stream-checks.mjs';

const gate = () => { let open; const opened = new Promise(resolve => { open = resolve; }); return { opened, open }; };

test('the first check of each phase is awaited; later ones run in the background, one at a time, after the interval', async () => {
  const runs = [], timed = [], held = gate();
  const checks = createStreamCheckPacer({ intervalMs: 40, onCheck: (phase, ms) => timed.push([phase, ms]) });
  let first = false;
  await checks.tick('output', async () => { runs.push('output'); await pause(20); first = true; });
  assert.equal(first, true, 'the first output check finished before tick returned');
  await checks.tick('output', async () => runs.push('too-early'));
  assert.deepEqual(runs, ['output'], 'no check before the interval has passed');
  await pause(50);
  await checks.tick('output', async () => { runs.push('background'); await held.opened; });
  assert.deepEqual(runs, ['output', 'background'], 'tick returned while the background check still runs');
  await pause(50);
  await checks.tick('output', async () => runs.push('second-background'));
  assert.deepEqual(runs, ['output', 'background'], 'at most one check at a time');
  held.open(); await checks.settle();
  // A new phase's first check is awaited again, after any running check.
  await checks.tick('current', async () => runs.push('current'));
  assert.deepEqual(runs, ['output', 'background', 'current']);
  assert.deepEqual(timed.map(([phase]) => phase), ['output', 'output', 'current']);
  assert.ok(timed.every(([, ms]) => Number.isSafeInteger(ms) && ms >= 0));
});

test('a failed background check stops the stream once: onFailure decides, tick and settle throw the kept failure', async () => {
  const offered = [], error = Object.assign(Error('moving_speech_context_changed'), { code: 'moving_speech_context_changed' });
  const checks = createStreamCheckPacer({ intervalMs: 0, onFailure: failure => { offered.push(failure); return true; } });
  await checks.tick('current', async () => {});
  await checks.tick('current', async () => { throw error; });
  await assert.rejects(checks.settle(), actual => actual === error);
  assert.deepEqual(offered, [error]); assert.equal(checks.failure, error);
  await assert.rejects(checks.tick('current', async () => assert.fail('no check after a failure')), actual => actual === error);
  // A consequence of a stream that is already ending is discarded.
  const ending = createStreamCheckPacer({ intervalMs: 0, onFailure: () => false });
  await ending.tick('current', async () => {});
  await ending.tick('current', async () => { throw Error('moving_worker_closed'); });
  await ending.settle(); assert.equal(ending.failure, null);
  // A throwing onFailure still fails closed.
  const unknown = createStreamCheckPacer({ intervalMs: 0, onFailure: () => { throw Error('sink'); } });
  await unknown.tick('current', async () => {});
  await unknown.tick('current', async () => { throw error; });
  await assert.rejects(unknown.settle(), actual => actual === error);
  // The first check's own failure is the caller's to throw, not a kept background failure.
  const awaited = createStreamCheckPacer({ intervalMs: 0 });
  await assert.rejects(awaited.tick('transfer', async () => { throw error; }), actual => actual === error);
  assert.equal(awaited.failure, null);
});

test('a hanging background check fails as moving_speech_check_timeout; the final chunk waits and starts none', async () => {
  const offered = [];
  const checks = createStreamCheckPacer({ intervalMs: 0, timeoutMs: 30, onFailure: failure => { offered.push(failure.code); return true; } });
  await checks.tick('current', async () => {});
  await checks.tick('current', () => new Promise(() => {}));
  await assert.rejects(checks.settle(), { code: 'moving_speech_check_timeout' });
  assert.deepEqual(offered, ['moving_speech_check_timeout']);
  const last = createStreamCheckPacer({ intervalMs: 0 }), held = gate(), runs = [];
  await last.tick('current', async () => {});
  await last.tick('current', async () => { await held.opened; runs.push('background'); });
  let settled = false;
  const final = last.tick('current', async () => runs.push('final'), { last: true }).then(() => { settled = true; });
  await pause(10); assert.equal(settled, false, 'the final chunk waits for the running check');
  held.open(); await final;
  assert.deepEqual(runs, ['background'], 'and starts none of its own');
  for (const options of [{ intervalMs: -1 }, { intervalMs: 1.5 }, { intervalMs: 60001 }, { intervalMs: 0, timeoutMs: 0 }, { intervalMs: 0, onCheck: 1 }])
    assert.throws(() => createStreamCheckPacer(options), /invalid_moving_speech_stream_checks/);
});
