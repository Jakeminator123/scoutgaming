// The warm workers before a demo (Emil 23 Nov): 1-3 of them, bookings the server starts and stops on its own and that
// outlive a restart, and the vakt reading RunPod through GraphQL (its REST host stopped resolving).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRouletteLipsync } from '../server/roulette-lipsync.mjs';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const katalog = JSON.parse(readFileSync(path.join(PUBLIC, 'roulette', 'katalog.json'), 'utf8'));
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };

// RunPod as the server sees it: the endpoint's workersMin, its workers, and what was asked of it
function runpod({ pods = [] } = {}) {
  const rp = { min: 0, pods, borttagna: [], urls: [] };
  rp.fetch = async (url, init) => {
    rp.urls.push(String(url));
    const q = String(init?.body ?? '');
    if (!String(url).includes('graphql')) return { ok: true, json: async () => ({ id: 'jobb' }) };
    const m = q.match(/workersMin: (\d+)/), t = q.match(/podTerminate\(input: \{ podId: \\"(\w+)\\"/);
    if (m) { rp.min = +m[1]; return { ok: true, json: async () => ({ data: { saveEndpoint: { id: 'e', workersMin: rp.min } } }) }; }
    if (t) { rp.borttagna.push(t[1]); rp.pods = rp.pods.filter((p) => p.id !== t[1]); return { ok: true, json: async () => ({ data: { podTerminate: null } }) }; }
    return { ok: true, json: async () => ({ data: { myself: { endpoints: [{ id: 'e', name: 'e', templateId: 't', gpuIds: 'x', workersMin: rp.min, workersMax: 3, idleTimeout: 5, scalerType: 'QUEUE_DELAY', scalerValue: 4, executionTimeoutMs: 1, pods: rp.pods }] } } }) };
  };
  return rp;
}
const skapa = (rp, bokfil = null) => createRouletteLipsync({ apiKey: 'k', endpointId: 'e', publicBase: () => 'https://x', publicDir: PUBLIC, katalog, voice: async () => Buffer.alloc(0), log: () => {}, fetchImpl: rp.fetch, bokfil });

test('the vakt reads the endpoint\'s workers through GraphQL and removes a poor one there (no REST host)', async () => {
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 3_000_000 });
  try {
    const rp = runpod({ pods: [{ id: 'w1', desiredStatus: 'RUNNING', costPerHr: 1.39, machine: { dataCenterId: 'US-TX-3', gpuDisplayName: 'RTX 5090' } }, { id: 'w0', desiredStatus: 'EXITED', machine: {} }] });
    const lip = skapa(rp);
    lip._rorlig.ready = () => true; lip._rorlig.speak = async () => {};
    await lip._vakta();
    assert.ok(rp.urls.every((u) => !u.includes('rest.runpod.io')), 'nothing asked of the REST host');
    assert.deepEqual(rp.borttagna, ['w1'], 'the one outside Europe is removed (podTerminate); the stopped one is not a worker');
    assert.equal(lip.status().vakt.bytta[0].dc, 'US-TX-3');
    rp.pods = [{ id: 'w2', desiredStatus: 'RUNNING', costPerHr: 1.39, machine: { dataCenterId: 'EUR-IS-2', gpuDisplayName: 'RTX 5090' } }];
    await lip._vakta();
    const a = lip.status().vakt.arbetare[0];
    assert.deepEqual([a.id, a.dc, a.gpu, a.pris], ['w2', 'EUR-IS-2', 'RTX 5090', 1.39]);
  } finally { mock.timers.reset(); }
});

test('warm workers: 1-3 of them, and the one running comes back after a restart of the server', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'varm-')), fil = path.join(dir, 'gpu-bokningar.json');
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 5_000_000 });
  try {
    const rp = runpod();
    const lip = skapa(rp, fil);
    const v = await lip.varmStart(60, 2);
    assert.deepEqual([v.pa, v.antal, rp.min], [true, 2, 2]);
    assert.equal((await lip.varmStart(60, 9)).antal, 3, 'never more than three');
    assert.equal(rp.min, 3);
    assert.deepEqual(JSON.parse(readFileSync(fil, 'utf8')).map((b) => [b.id, b.antal]), [['nu', 3]], 'kept on disk');
    // the server restarts 10 min in (a deploy): RunPod still has min 3; the new server reads the file and goes on
    mock.timers.tick(10 * 60_000);
    const lip2 = skapa(rp, fil);
    assert.equal(lip2.status().varm.pa, false);
    mock.timers.tick(5000); await flush();
    const v2 = lip2.status().varm;
    assert.deepEqual([v2.pa, v2.antal, rp.min], [true, 3, 3], 'on again, not set to 0');
    assert.equal(v2.kvarMs, 50 * 60_000 - 5000, 'with the time that was left');
    // stopped by hand: off, and a third start of the server leaves it off
    await lip2.varmStopp();
    assert.equal(rp.min, 0);
    assert.deepEqual(JSON.parse(readFileSync(fil, 'utf8')), []);
    rp.min = 2;                                                      // (left on by something else)
    const lip3 = skapa(rp, fil);
    mock.timers.tick(5000); await flush();
    assert.deepEqual([lip3.status().varm.pa, rp.min], [false, 0], 'no booking: a restart sets the endpoint to 0, as before');
  } finally { mock.timers.reset(); rmSync(dir, { recursive: true, force: true }); }
});

test('a booking starts and stops on its own, and can be removed', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'varm-')), fil = path.join(dir, 'gpu-bokningar.json');
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 7_000_000 });
  try {
    const rp = runpod(), H = 3600_000, t0 = Date.now();
    const lip = skapa(rp, fil);
    assert.throws(() => lip.varmBoka({ fran: t0 + H, tills: t0 + H }), (e) => e.status === 400);
    assert.throws(() => lip.varmBoka({ fran: t0 + H, tills: t0 + 14 * H }), (e) => e.status === 400, 'at most 12 h');
    const v = lip.varmBoka({ fran: t0 + H, tills: t0 + 3 * H, antal: 2 });
    assert.deepEqual([v.pa, v.bokningar.length, v.bokningar[0].antal, rp.min], [false, 1, 2, 0], 'booked, nothing on yet');
    const bort = lip.varmBoka({ fran: t0 + 5 * H, tills: t0 + 6 * H }).bokningar[1].id;
    assert.equal(lip.varmAvboka(bort).bokningar.length, 1);
    mock.timers.tick(H - 30_000); await flush();
    assert.equal(rp.min, 0, 'not before its time');
    mock.timers.tick(60_000); await flush();
    const p = lip.status().varm;
    assert.deepEqual([p.pa, p.antal, rp.min, p.bokningar.length], [true, 2, 2, 0], 'on at its time');
    mock.timers.tick(2 * H); await flush();
    assert.deepEqual([lip.status().varm.pa, rp.min], [false, 0], 'off when its time is up');
    assert.deepEqual(JSON.parse(readFileSync(fil, 'utf8')), []);
  } finally { mock.timers.reset(); rmSync(dir, { recursive: true, force: true }); }
});

test('the loading screen is told when no worker is to be had: RunPod refuses the order, or none comes in 3 min', async () => {
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 9_000_000 });
  try {
    let svar = { error: 'insufficient balance' };
    const lip = createRouletteLipsync({ apiKey: 'k', endpointId: 'e', publicBase: () => 'https://x', publicDir: PUBLIC, katalog, voice: async () => Buffer.alloc(0), log: () => {},
      fetchImpl: async () => ({ ok: true, json: async () => svar }) });
    assert.deepEqual(lip.gpu(), { redo: false, steg: 'vilar' }, 'nobody waiting: nothing to say');
    mock.timers.tick(31_000);                                        // (no order in the server's first 30 s: its pods may dial back)
    lip.warm(); await flush();
    assert.deepEqual(lip.gpu(), { redo: false, steg: 'hyr', fel: 'order' }, 'RunPod said no (an empty account)');
    mock.timers.tick(95_000);
    assert.equal(lip.gpu().fel, undefined, 'an old refusal is not said for ever');
    svar = { id: 'jobb' };
    mock.timers.tick(150_000); lip.warm(); lip._rorlig.tick(); await flush();   // (a new order 4 min after the first)
    assert.equal(lip.gpu().fel, undefined);
    mock.timers.tick(170_000); lip.warm();
    assert.equal(lip.gpu().fel, undefined, 'a cold start is given its time');
    mock.timers.tick(20_000); lip.warm();
    assert.equal(lip.gpu().fel, 'slow', 'ordered, and nobody came in 3 min');
  } finally { mock.timers.reset(); }
});
