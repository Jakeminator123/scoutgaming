// Snabbjobbets import (POST /admin-app/api/jobs/<id>/import, apps/admin/lib/snabb-import-route.mjs): bara jobbtjänsten med
// servernyckeln, ingen Admin-session; bara ett körande importsteg vars föregående jobb är kedjans lyckade klippkarta;
// aktören är den som köade kedjan; provkörningen skapar inget; importens fel blir kod och mening. Importen själv
// provas i apps/admin/test/dealers/snabb-import.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStudioJobsApi } from '../../lib/studio-jobs-api.mjs';
import { sameWorkerToken } from '../../lib/snabb-import-route.mjs';

const origin = 'https://studio.example.invalid', scope = { environment: 'jobs-test', workspaceId: 'isolated' };
const config = { scope, apiBase: '/admin-app/api/admin', authBase: '/admin-app/api/auth', allowedOrigins: ['https://public.example.invalid', origin], publicHosts: ['public.example.invalid', 'studio.example.invalid'] };
const TOKEN = 't'.repeat(48);
const K = '6f1c2b3a-4d5e-4f60-8a71-000000000701', MAP = '6f1c2b3a-4d5e-4f60-8a71-000000000702', IMPORT = '6f1c2b3a-4d5e-4f60-8a71-000000000703';
const base = { kedja: K, namn: 'anna', etikett: 'Anna', prov: false };

function fixture({ env = { STUDIO_WORKER_ADMIN_TOKEN: TOKEN }, importResult = { done: true, phase: 'klar', counts: { klipp: 54 }, warnings: [], summary: 'Anna finns i Admin.' }, importError = null } = {}) {
  const rows = new Map([
    [MAP, { id: MAP, kind: 'snabb', status: 'succeeded', payload: { ...base, nr: 4, efter: K, steg: 'klippkarta', tak: 1867 }, createdBy: 'Personal' }],
    [IMPORT, { id: IMPORT, kind: 'snabb', status: 'running', payload: { ...base, nr: 5, efter: MAP, steg: 'import', tak: 1867 }, createdBy: 'Personal' }],
  ]);
  const runs = [];
  const store = { async ready() { return true; }, async get(id) { const row = rows.get(id); return row ? { ...row, cancelRequestedAt: row.cancelRequestedAt ?? null } : null; } };
  const importer = async files => ({ async run(options) {
    runs.push({ ...options, files, authorized: await options.stillAuthorized() });
    if (importError) throw importError;
    return importResult;
  } });
  const authorize = async () => { throw new Error('the import route never reads a session'); };
  const api = createStudioJobsApi({ authorize, config, store, blob: { get: async () => null }, env, importer });
  const call = async (id = IMPORT, headers = { authorization: `Bearer ${TOKEN}` }) => {
    const response = await api.handle(new Request(`${origin}/admin-app/api/jobs/${id}/import`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{}' }));
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  return { call, rows, runs };
}

test('the worker imports with the server key and no session; the actor is the one who queued the chain', async () => {
  const f = fixture();
  const answer = await f.call();
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
  assert.deepEqual(answer.body, { done: true, phase: 'klar', counts: { klipp: 54 }, warnings: [], summary: 'Anna finns i Admin.' });
  assert.equal(f.runs.length, 1);
  const [run] = f.runs;
  assert.deepEqual([run.leveransJobId, run.dealer, run.actor, run.authorized, run.budgetMs], [MAP, { id: 'anna', label: 'Anna' }, 'Personal', true, 45_000]);
  assert.equal('dryRun' in run, false, 'a real chain imports for real');
  // Dealern binds till kedjan i kedjans första jobbmapp (snabb-binding.mjs).
  for (const name of ['owned', 'state', 'ours', 'claim', 'confirm']) assert.equal(typeof run.binding?.[name], 'function', name);
  assert.deepEqual([await run.binding.owned(), await run.binding.state(), await run.binding.ours()], [false, null, false]);
  // A cancel request stops further writes.
  f.rows.get(IMPORT).cancelRequestedAt = '2026-11-06T12:00:00.000Z';
  assert.deepEqual([(await f.call()).status, f.runs.length], [409, 1]);
});

test('the route refuses without the key, with another key, and for anything but a running import step after its clip map', async () => {
  assert.deepEqual(Object.values(await fixture({ env: {} }).call()).map(value => value?.error ?? value), [503, 'studio_snabb_import_unconfigured']);
  const f = fixture();
  for (const headers of [{}, { authorization: `Bearer ${'x'.repeat(48)}` }, { authorization: TOKEN }, { cookie: 'bo_jwt=fixture', origin }]) {
    assert.equal((await f.call(IMPORT, headers)).status, 401, JSON.stringify(headers));
  }
  assert.equal((await f.call(MAP)).status, 404, 'the clip map job is no import step');
  assert.equal((await f.call('6f1c2b3a-4d5e-4f60-8a71-000000000799')).status, 404);
  f.rows.get(MAP).status = 'failed';
  assert.deepEqual([(await f.call()).status, (await f.call()).body.error], [409, 'studio_snabb_import_no_delivery']);
  f.rows.get(MAP).status = 'succeeded'; f.rows.get(IMPORT).status = 'succeeded';
  assert.deepEqual([(await f.call()).status, (await f.call()).body.error], [409, 'studio_snabb_import_not_running']);
  assert.equal(f.runs.length, 0, 'nothing was imported');
  assert.equal(sameWorkerToken(TOKEN, TOKEN), true); assert.equal(sameWorkerToken('short', 'short'), false);
});

test('a prov chain only proves the route and the key, and an import error becomes a code and a sentence for the worker', async () => {
  const f = fixture();
  f.rows.get(IMPORT).payload.prov = true;
  const prov = await f.call();
  assert.deepEqual([prov.status, prov.body.done, f.runs.length], [200, true, 0]);
  assert.match(prov.body.summary, /^Provkörning: importvägen till Admin svarar/);
  const failing = fixture({ importError: Object.assign(new Error('studio_snabb_import_invalid'), { code: 'studio_snabb_import_invalid', statusCode: 422, detail: 'klippkarta.json saknar talfack.', phase: 'leverans', problems: ['talfack'] }) });
  assert.deepEqual(await failing.call(), { status: 422, body: { error: 'studio_snabb_import_invalid', detail: 'klippkarta.json saknar talfack.', phase: 'leverans', problems: ['talfack'] } });
  const crashed = fixture({ importError: new TypeError('secret detail') });
  assert.deepEqual(await crashed.call(), { status: 503, body: { error: 'studio_snabb_import_failed' } });
  // Ett lås, en upptagen mätning eller en samtidig skrivning är tillfälligt: workern försöker igen.
  for (const error of [{ code: 'studio_snabb_import_failed', statusCode: 503, reason: 'studio_media_inspection_busy' }, { code: 'studio_snabb_import_conflict', statusCode: 409, reason: 'studio_conflict' }, { code: 'studio_snabb_import_conflict', statusCode: 423 }]) {
    const busy = fixture({ importError: Object.assign(new Error(error.code), error) });
    assert.deepEqual([(await busy.call()).status, (await busy.call()).body.error], [503, 'studio_snabb_import_retry'], JSON.stringify(error));
  }
  const taken = fixture({ importError: Object.assign(new Error('x'), { code: 'studio_snabb_import_conflict', statusCode: 409, detail: 'Dealern finns redan.' }) });
  assert.deepEqual((await taken.call()).body, { error: 'studio_snabb_import_conflict', detail: 'Dealern finns redan.' }, 'a real conflict is not retried');
});
