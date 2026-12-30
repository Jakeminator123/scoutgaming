import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { test } from 'node:test';
import { medTidsgrans, slaIhopSignaler, type Tidtagare } from '../avbryt.ts';

const lyssnare = (signal: AbortSignal) => getEventListeners(signal, 'abort').length;

function skapaTid() {
  const timrar = new Map<unknown, () => void>();
  const tid: Tidtagare = {
    satt(gor, ms) { assert.equal(ms, 10_000); const id = {}; timrar.set(id, gor); return id; },
    rensa(id) { timrar.delete(id); },
  };
  return { tid, timrar };
}

test('den första som avbryter ger skälet, och alla lyssnare släpps', () => {
  for (const forst of [0, 1] as const) {
    const styr = [new AbortController(), new AbortController()] as const;
    const skal = new Error(`nummer ${forst}`);
    const signal = slaIhopSignaler([undefined, styr[0].signal, null, styr[1].signal, styr[0].signal]);
    assert.equal(lyssnare(styr[0].signal), 1, 'samma signal två gånger ger en lyssnare');
    styr[forst].abort(skal);
    assert.equal(signal.reason, skal);
    for (const s of styr) assert.equal(lyssnare(s.signal), 0);
    for (const s of styr) s.abort(new Error('sent'));
    assert.equal(signal.reason, skal);
  }
});

test('en källa som redan är avbruten avbryter genast, utan att lämna lyssnare', () => {
  const [fore, stoppad, efter] = [new AbortController(), new AbortController(), new AbortController()];
  stoppad.abort(new Error('stängd'));
  const signal = slaIhopSignaler([fore.signal, stoppad.signal, efter.signal]);
  assert.equal(signal.reason, stoppad.signal.reason);
  for (const s of [fore, stoppad, efter]) assert.equal(lyssnare(s.signal), 0);
  assert.equal(slaIhopSignaler([]).aborted, false);
});

test('tidsgränsen behåller det första skälet och släpper timer och lyssnare', () => {
  for (const vag of ['redan avbruten', 'källan', 'tiden'] as const) {
    const { tid, timrar } = skapaTid();
    const styr = new AbortController(), skal = new Error('källan');
    if (vag === 'redan avbruten') styr.abort(skal);
    const { signal } = medTidsgrans([styr.signal, styr.signal], 10_000, tid);
    assert.equal(timrar.size, vag === 'redan avbruten' ? 0 : 1);
    if (vag === 'tiden') [...timrar.values()][0]!();
    else styr.abort(skal);
    const forsta: unknown = signal.reason;
    styr.abort(new Error('sent'));
    assert.equal(signal.reason, forsta);
    if (vag === 'tiden') assert.equal((forsta as DOMException).name, 'TimeoutError');
    else assert.equal(forsta, skal);
    assert.equal(timrar.size, 0, vag);
    assert.equal(lyssnare(styr.signal), 0, vag);
    assert.equal(lyssnare(signal), 0, vag);
  }
});

test('slapp tar bort timern och lyssnarna utan att avbryta', () => {
  const { tid, timrar } = skapaTid();
  const styr = new AbortController();
  const { signal, slapp } = medTidsgrans([styr.signal], 10_000, tid);
  slapp(); slapp();
  assert.equal(timrar.size, 0);
  assert.equal(lyssnare(styr.signal), 0);
  assert.equal(lyssnare(signal), 0);
  styr.abort();
  assert.equal(signal.aborted, false);
});
