// Studio-jobbens kontrakt (packages/studio-registry/server/studio-jobs-contract.mjs) och dess koppling till
// workern: jobbtyperna, Blob-nycklarna utanför produktens mediakontrakt, progress och felraden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  STUDIO_JOB_KINDS, StudioJobError, canonicalJobJson, isStudioJobFileName, parseStudioJobBlobKey, studioJobBlobKey, studioJobErrorText,
  studioJobFileType, studioJobPrivateUrl, validateStudioJobProgress, validateStudioJobRequest,
} from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { validatePrivateMedia } from '../../../packages/studio-registry/server/private-media-contract.mjs';
import { WORKER_KINDS } from '../kinds/index.mjs';
import { WORKER_ROLES } from '../lib/config.mjs';

const id = '6f1c2b3a-4d5e-4f60-8a71-92b3c4d5e6f7';
const code = expected => error => error instanceof StudioJobError && error.code === expected;

test('a request is exactly {kind, payload}, validated by its kind and normalized', () => {
  assert.deepEqual(validateStudioJobRequest({ kind: 'echo', payload: { message: 'hej' } }),
    { kind: 'echo', payload: { delayMs: 0, message: 'hej', steps: 1 }, maxAttempts: 3, leaseSeconds: 300 });
  for (const body of [null, [], { kind: 'echo' }, { kind: 'echo', payload: { message: 'hej' }, extra: 1 }, { kind: 'echo', payload: [] },
    { kind: 'echo', payload: { message: '' } }, { kind: 'echo', payload: { message: ' padded ' } }, { kind: 'echo', payload: { message: 'x', steps: 6 } },
    { kind: 'echo', payload: { message: 'x', delayMs: -1 } }, { kind: 'echo', payload: { message: 'x', other: true } }]) {
    assert.throws(() => validateStudioJobRequest(body), code('studio_job_invalid'), JSON.stringify(body));
  }
  for (const kind of ['nope', 'Echo', '__proto__', 'constructor', 'snabb-lage']) {
    assert.throws(() => validateStudioJobRequest({ kind, payload: {} }), code('studio_job_kind_unknown'), kind);
  }
  assert.equal(canonicalJobJson({ b: 1, a: [true, null, 'x'] }), '{"a":[true,null,"x"],"b":1}');
  assert.throws(() => canonicalJobJson({ a: Number.NaN }), code('studio_job_invalid'));
});

test('every kind the worker runs is in the contract with bounded attempts, lease and timeout', () => {
  // GPU kinds (tal) are run by the GPU runner (tools/tal-korare.mjs), never by the Render worker, which leaves them queued.
  assert.deepEqual(Object.keys(WORKER_KINDS).sort(), Object.keys(STUDIO_JOB_KINDS).filter(kind => STUDIO_JOB_KINDS[kind].gpu !== true).sort());
  assert.deepEqual(Object.keys(STUDIO_JOB_KINDS).filter(kind => STUDIO_JOB_KINDS[kind].gpu === true), ['tal']);
  for (const [kind, definition] of Object.entries(STUDIO_JOB_KINDS)) {
    assert.ok(Number.isInteger(definition.maxAttempts) && definition.maxAttempts >= 1 && definition.maxAttempts <= 20, kind);
    assert.ok(definition.leaseSeconds >= 30 && definition.leaseSeconds <= 86400, kind);
    assert.ok(definition.timeoutSeconds >= 1 && definition.timeoutSeconds * 1000 <= 24 * 3600 * 1000, kind);
    // A paid kind never restarts by itself: the journal's PLAN/BETALT shows what was already paid.
    if (definition.paid) assert.equal(definition.maxAttempts, 1, kind);
  }
});

test('job files live under croupier/jobs/<id>/ with known types, and the product never accepts them as media', () => {
  assert.equal(studioJobBlobKey(id, 'journal.json'), `croupier/jobs/${id}/journal.json`);
  assert.deepEqual(parseStudioJobBlobKey(`croupier/jobs/${id}/artifacts/echo.txt`), { jobId: id, name: 'artifacts/echo.txt' });
  for (const name of ['journal.json', 'PAKET.md', 'artifacts/echo.txt', 'artifacts/paket.zip', 'artifacts/vila.mp4']) assert.equal(isStudioJobFileName(name), true, name);
  for (const name of ['', 'journal.txt', 'artifacts/', 'artifacts/../journal.json', 'artifacts/a/b.txt', 'artifacts/x.html', 'artifacts/x.svg',
    'artifacts/X.txt', 'artifacts/.hidden.txt', 'paket.md', '../journal.json']) assert.equal(isStudioJobFileName(name), false, name);
  assert.equal(parseStudioJobBlobKey(`croupier/media/backgrounds/${id}/${'a'.repeat(64)}.png`), null);
  assert.equal(parseStudioJobBlobKey(`croupier/jobs/not-a-uuid/journal.json`), null);
  assert.throws(() => studioJobBlobKey('x', 'journal.json'), code('studio_job_file_invalid'));
  assert.equal(studioJobFileType('PAKET.md'), 'text/markdown; charset=utf-8');
  // validatePrivateMedia is the product's media contract: a job key is never material.
  for (const pathname of [`croupier/jobs/${id}/journal.json`, `croupier/jobs/${id}/artifacts/vila.mp4`]) {
    assert.throws(() => validatePrivateMedia({ provider: 'vercel-blob', pathname, sha256: 'a'.repeat(64), size: 10, contentType: 'video/mp4' }));
  }
});

test('journal_url is only the private store address of that exact key', () => {
  const key = studioJobBlobKey(id, 'journal.json');
  assert.equal(studioJobPrivateUrl(`https://abc123.private.blob.vercel-storage.com/${key}`, key), `https://abc123.private.blob.vercel-storage.com/${key}`);
  for (const url of [`https://abc123.public.blob.vercel-storage.com/${key}`, `http://abc123.private.blob.vercel-storage.com/${key}`,
    `https://abc123.private.blob.vercel-storage.com/${key}?download=1`, `https://abc123.private.blob.vercel-storage.com/croupier/jobs/${id}/PAKET.md`,
    'not a url', `https://user:pw@abc123.private.blob.vercel-storage.com/${key}`]) assert.equal(studioJobPrivateUrl(url, key), null, url);
});

test('progress is a bounded list of steps; the stored error is a fixed code and a short line', () => {
  assert.deepEqual(validateStudioJobProgress({ steps: [{ id: 'steg-1', label: 'Steg 1', status: 'done' }], note: 'ok' }),
    { steps: [{ id: 'steg-1', label: 'Steg 1', status: 'done' }], note: 'ok' });
  for (const progress of [{ steps: 'x' }, { steps: [{ id: 'A', label: 'x', status: 'done' }] }, { steps: [{ id: 'a', label: 'x', status: 'paused' }] },
    { steps: [{ id: 'a', label: 'x', status: 'done' }, { id: 'a', label: 'y', status: 'done' }] }, { steps: Array.from({ length: 41 }, (_, i) => ({ id: `s${i}`, label: 'x', status: 'done' })) },
    { steps: [], other: 1 }]) assert.throws(() => validateStudioJobProgress(progress), code('studio_job_invalid'), JSON.stringify(progress).slice(0, 80));
  assert.equal(studioJobErrorText('studio_job_timeout'), 'studio_job_timeout');
  assert.equal(studioJobErrorText('Not A Code', 'rad\nett\u0000två'), 'studio_job_failed: rad ett två');
  assert.ok(studioJobErrorText('studio_job_failed', 'x'.repeat(5000)).length <= 420);
});

test('the worker role names agree with both worker role files', async () => {
  for (const file of ['ops/neon-studio/roles/02-worker-role.sql', 'ops/neon-studio/roles/03-worker-grants.sql']) {
    const text = await readFile(new URL(`../../../${file}`, import.meta.url), 'utf8');
    const named = Object.fromEntries([...text.matchAll(/\('([a-z_]+)', (?:'[a-z_]+', )?'([a-z_]+_worker)'\)/g)].map(([, database, role]) => [database, role]));
    assert.deepEqual(named, WORKER_ROLES, file);
  }
});
