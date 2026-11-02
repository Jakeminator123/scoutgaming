import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { combineAbortSignals, combineTimedAbortSignals } from '../../../services/game/public/abort-signals.mjs';

test('the first owner or timeout abort wins and all source listeners are removed', () => {
  for (const source of ['owner','timeout']) {
    const owner=new AbortController(), timeout=new AbortController();
    const inputs={owner,timeout}, reason=new DOMException(source,source==='owner'?'AbortError':'TimeoutError');
    const signal=combineAbortSignals([undefined,owner.signal,timeout.signal,owner.signal]);
    assert.equal(getEventListeners(owner.signal,'abort').length,1);
    inputs[source].abort(reason);
    assert.equal(signal.aborted,true); assert.equal(signal.reason,reason);
    assert.equal(getEventListeners(owner.signal,'abort').length,0);
    assert.equal(getEventListeners(timeout.signal,'abort').length,0);
    owner.abort(); timeout.abort(); assert.equal(signal.reason,reason);
  }
});

test('already aborted sources abort immediately without retaining earlier listeners', () => {
  const before=new AbortController(), stopped=new AbortController(), after=new AbortController();
  stopped.abort(new DOMException('Closed','AbortError'));
  const signal=combineAbortSignals([before.signal,stopped.signal,after.signal]);
  assert.equal(signal.reason,stopped.signal.reason);
  for(const owner of [before,stopped,after])assert.equal(getEventListeners(owner.signal,'abort').length,0);
  assert.equal(combineAbortSignals([]).aborted,false);
});

test('request deadlines use the native timeout when it is available', t => {
  const timeout=new AbortController(), owner=new AbortController();
  t.mock.method(AbortSignal,'timeout',ms=>{assert.equal(ms,10000);return timeout.signal;});
  const signal=combineTimedAbortSignals([owner.signal],10000);
  timeout.abort(new DOMException('native deadline','TimeoutError'));
  assert.equal(signal.reason,timeout.signal.reason);
  assert.equal(getEventListeners(owner.signal,'abort').length,0);
});

test('fallback deadlines preserve the first reason and release timers and listeners on every abort path', t => {
  const descriptor=Object.getOwnPropertyDescriptor(AbortSignal,'timeout');
  Object.defineProperty(AbortSignal,'timeout',{value:undefined,configurable:true});
  t.after(()=>Object.defineProperty(AbortSignal,'timeout',descriptor));
  const timers=new Map();let unrefs=0;
  t.mock.method(globalThis,'setTimeout',(callback,ms)=>{assert.equal(ms,10000);const timer={unref(){unrefs++;}};timers.set(timer,callback);return timer;});
  t.mock.method(globalThis,'clearTimeout',timer=>timers.delete(timer));
  for(const mode of ['already-aborted','owner','timeout']){
    const owner=new AbortController(), reason=new DOMException('owner closed','AbortError');
    if(mode==='already-aborted')owner.abort(reason);
    const signal=combineTimedAbortSignals([owner.signal,owner.signal],10000);
    assert.equal(timers.size,mode==='already-aborted'?0:1);
    if(mode==='timeout'){
      [...timers.values()][0]();
      assert.equal(signal.reason.name,'TimeoutError');assert.ok(signal.reason instanceof DOMException);
    }else owner.abort(reason);
    const firstReason=signal.reason;owner.abort();
    assert.equal(signal.reason,firstReason);
    if(mode!=='timeout')assert.equal(firstReason,reason);
    assert.equal(timers.size,0);
    assert.equal(getEventListeners(owner.signal,'abort').length,0);
    assert.equal(getEventListeners(signal,'abort').length,0);
  }
  assert.equal(unrefs,2,'fallback timers do not hold a finished Node process open');
});
