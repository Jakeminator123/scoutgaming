import test from 'node:test';
import assert from 'node:assert/strict';
import { createRevisionCache, createStudioRevisionCaches } from '../../services/game/storage/studio-revision-cache.mjs';
import { createDealerSpeechRuntime } from '../../services/game/speech/dealer-speech-runtime.mjs';
import { createMovingSpeechSourceSet } from '../../services/game/speech/moving/moving-speech-bank.mjs';
import { createPglitePool } from '../fixtures/pglite-pool.mjs';

// Rörligt tal (10 Nov 2026, latency): the speech checks' project and registry are rebuilt only when a row version
// changed. The key is read on every call, so a change is seen at the very next check, as before.
const scope = Object.freeze({ environment: 'production', workspaceId: 'workspace-1' });
const other = ['production', 'workspace-2'];
const media = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

async function studio(t) {
  const pool = await createPglitePool(); t.after(() => pool.end());
  // The three Studio tables the keys read, with the columns they use (ops/neon-studio 001 and 012).
  await pool.query(`CREATE SCHEMA croupier_studio;
    CREATE TABLE croupier_studio.documents (environment_id text NOT NULL, workspace_id text NOT NULL, kind text NOT NULL,
      revision text NOT NULL, value jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (environment_id, workspace_id, kind));
    CREATE TABLE croupier_studio.runtime_media_catalogs (environment_id text NOT NULL, workspace_id text NOT NULL,
      revision text NOT NULL, value jsonb NOT NULL, PRIMARY KEY (environment_id, workspace_id));
    CREATE TABLE croupier_studio.media_records (environment_id text NOT NULL, workspace_id text NOT NULL, id uuid NOT NULL,
      revision text NOT NULL, record jsonb NOT NULL, PRIMARY KEY (environment_id, workspace_id, id));`);
  const sql = (text, values = []) => pool.query(text, values);
  for (const [environment, workspace] of [[scope.environment, scope.workspaceId], other]) {
    await sql(`INSERT INTO croupier_studio.documents VALUES ($1,$2,'project','studio-p1','{"revision":"studio-p1"}'),($1,$2,'administration','studio-a1','{}')`, [environment, workspace]);
    await sql(`INSERT INTO croupier_studio.runtime_media_catalogs VALUES ($1,$2,$3,'{"schemaVersion":1}')`, [environment, workspace, 'c'.repeat(64)]);
    await sql(`INSERT INTO croupier_studio.media_records VALUES ($1,$2,$3,'studio-m1','{}'),($1,$2,$4,'studio-m1','{}')`, [environment, workspace, media(1), media(2)]);
  }
  let queries = 0;
  const caches = createStudioRevisionCaches({ query: (text, values) => { queries++; return pool.query(text, values); }, scope });
  return { pool, sql, caches, queries: () => queries };
}
const counted = make => { const loader = async () => { loader.calls++; return make(loader.calls); }; loader.calls = 0; return loader; };

test('project: one cheap version read per call; the same versions reuse the validated value, a change is seen at the next call', async t => {
  const s = await studio(t), load = counted(n => ({ dealers: [{ id: 'dragan', speechProfile: { state: 'enabled', n } }] }));
  const read = s.caches.project(load);
  const first = await read(), second = await read();
  assert.equal(load.calls, 1, 'one full read for unchanged versions');
  assert.equal(second, first);
  assert.equal(s.queries(), 2, 'one version query per call, never the document');
  // A Studio save: new revision.
  await s.sql(`UPDATE croupier_studio.documents SET revision='studio-p2',value='{"revision":"studio-p2"}' WHERE environment_id=$1 AND workspace_id=$2 AND kind='project'`, [scope.environment, scope.workspaceId]);
  assert.equal((await read()).dealers[0].speechProfile.n, 2); assert.equal(load.calls, 2);
  // A write that keeps the revision (by hand) changes xmin, so it is seen too.
  await s.sql(`UPDATE croupier_studio.documents SET value='{"revision":"studio-p2","edited":true}' WHERE environment_id=$1 AND workspace_id=$2 AND kind='project'`, [scope.environment, scope.workspaceId]);
  await read(); assert.equal(load.calls, 3);
  // The administration document is part of the game policy's project read.
  await s.sql(`UPDATE croupier_studio.documents SET revision='studio-a2' WHERE environment_id=$1 AND workspace_id=$2 AND kind='administration'`, [scope.environment, scope.workspaceId]);
  await read(); assert.equal(load.calls, 4);
  // Another workspace's rows never change this scope's key.
  await s.sql(`UPDATE croupier_studio.documents SET revision='studio-p9' WHERE environment_id=$1 AND workspace_id=$2 AND kind='project'`, other);
  await read(); assert.equal(load.calls, 4);
});

test('registry: the catalogue, the project and every media row of the scope are in the key', async t => {
  const s = await studio(t), load = counted(n => ({ videos: [{ id: media(1), n }] }));
  const read = s.caches.registry(load);
  await read(); await read(); assert.equal(load.calls, 1);
  const where = 'environment_id=$1 AND workspace_id=$2';
  const changes = [
    [`UPDATE croupier_studio.media_records SET revision='studio-m2' WHERE ${where} AND id=$3`, [media(1)]],
    [`UPDATE croupier_studio.media_records SET record='{"archived":true}' WHERE ${where} AND id=$3`, [media(2)]],
    [`INSERT INTO croupier_studio.media_records VALUES ($1,$2,$3,'studio-m1','{}')`, [media(3)]],
    [`DELETE FROM croupier_studio.media_records WHERE ${where} AND id=$3`, [media(3)]],
    [`UPDATE croupier_studio.runtime_media_catalogs SET revision=$3 WHERE ${where}`, ['d'.repeat(64)]],
    [`UPDATE croupier_studio.documents SET revision='studio-p2' WHERE ${where} AND kind='project'`, []],
  ];
  for (const [index, [text, values]] of changes.entries()) {
    await s.sql(text, [scope.environment, scope.workspaceId, ...values]);
    await read(); assert.equal(load.calls, index + 2, text);
    await read(); assert.equal(load.calls, index + 2, 'and reused again until the next change');
  }
  // Rows of another workspace and the administration document are not the registry's.
  await s.sql(`UPDATE croupier_studio.media_records SET revision='studio-m9' WHERE environment_id=$1 AND workspace_id=$2`, other);
  await s.sql(`UPDATE croupier_studio.documents SET revision='studio-a2' WHERE environment_id=$1 AND workspace_id=$2 AND kind='administration'`, [scope.environment, scope.workspaceId]);
  await read(); assert.equal(load.calls, changes.length + 1);
});

test('a caller cannot change the cached value for the next one', async t => {
  const s = await studio(t), read = s.caches.project(counted(() => ({ dealers: [{ id: 'dragan', speechProfile: { state: 'enabled' } }] })));
  const value = await read();
  assert.ok(Object.isFrozen(value) && Object.isFrozen(value.dealers) && Object.isFrozen(value.dealers[0].speechProfile));
  assert.throws(() => { value.dealers[0].speechProfile.state = 'off'; }, TypeError);
  assert.throws(() => { value.dealers.push({ id: 'other' }); }, TypeError);
  assert.equal((await read()).dealers[0].speechProfile.state, 'enabled');
  // Also below an object the loader had frozen already.
  const nested = createRevisionCache({ readKey: async () => 'k', load: async () => ({ outer: Object.freeze({ inner: { value: 1 } }) }) });
  const shared = await nested();
  assert.throws(() => { shared.outer.inner.value = 2; }, TypeError);
});

test('failures: a failed load is never kept, and a failed version read never serves the cache (the full read decides, as before)', async () => {
  let key = 'k1', keyFails = false, loadFails = null, loads = 0;
  const read = createRevisionCache({ readKey: async () => { if (keyFails) throw Error('connection lost'); return key; },
    load: async () => { loads++; if (loadFails) throw loadFails; return { loads }; } });
  const first = await read(); assert.equal(loads, 1);
  keyFails = true;
  const uncached = await read(); assert.equal(loads, 2); assert.notEqual(uncached, first, 'not the cached value');
  loadFails = Object.assign(Error('studio_corrupt_game_policy'), { code: 'studio_corrupt_game_policy' });
  await assert.rejects(read(), error => error === loadFails, 'the same error as the read without the cache');
  keyFails = false; key = 'k2';
  await assert.rejects(read(), error => error === loadFails); assert.equal(loads, 4);
  loadFails = null;
  assert.equal((await read()).loads, 5, 'the failed load was not kept'); assert.equal((await read()).loads, 5);
});

test('concurrent calls with one key share one load; a slower load of an older key never replaces a newer value', async () => {
  let key = 'k1', loads = 0; const gates = [];
  const read = createRevisionCache({ readKey: async () => key,
    load: () => { const n = ++loads; return new Promise(resolve => gates.push(() => resolve({ n }))); } });
  const a = read(), b = read();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(loads, 1, 'one load for both'); gates[0](); assert.equal(await a, await b);
  key = 'k2'; const older = read(); await new Promise(resolve => setImmediate(resolve));
  key = 'k3'; const newer = read(); await new Promise(resolve => setImmediate(resolve));
  gates[2](); assert.equal((await newer).n, 3);
  gates[1](); assert.equal((await older).n, 2);
  assert.equal((await read()).n, 3, 'k3 is still cached'); assert.equal(loads, 3);
});

// The dealer runtime over the cache: a changed profile is seen at the next check and fails as it does today.
test('the voice check over the cache: unchanged rows read only versions, a changed profile fails generated_speech_profile_changed', async () => {
  const videoId = '11111111-1111-4111-8111-111111111111', sha256 = 'a'.repeat(64);
  const sourceSet = createMovingSpeechSourceSet({ dealerId: 'dragan', clips: [{ videoId, sha256, bytes: 100, fps: 24, frameCount: 48, width: 1080, height: 1920 }], rest: { videoId, frame: 0 } });
  const row = { version: 1, voiceId: 'own-dragan-voice' }, counts = { project: 0, registry: 0, keys: 0 };
  const profile = () => ({ schemaVersion: 2, state: 'enabled', voice: { provider: 'elevenlabs', voiceId: row.voiceId, modelId: 'eleven_multilingual_v2' },
    reference: { kind: 'motion-video', videoId, sha256, offsetMs: 0 } });
  const key = async () => { counts.keys++; return 'v' + row.version; };
  const runtime = createDealerSpeechRuntime({
    readProject: createRevisionCache({ readKey: key, load: async () => { counts.project++; return { dealers: [{ id: 'dragan', speechProfile: profile() }] }; } }),
    readVideoRegistry: createRevisionCache({ readKey: key, load: async () => { counts.registry++; return { videos: [{ id: videoId, dealer: 'dragan', revision: 'studio-media-1',
      available: true, storage: 'private-blob', contentType: 'video/mp4', bytes: 100, sha256, classification: { kind: 'idle', dealerId: 'dragan' } }] }; } }),
    env: { CROUPIER_DEALER_SPEECH_PROFILES: '1', ELEVENLABS_API_KEY: 'fixture-only' },
    referenceService: { async prepare() { assert.fail('no still image'); } },
    fetchImpl: async () => Response.json({ voice_id: row.voiceId }),
  });
  const prepared = await runtime.prepareMoving({ dealerId: 'dragan', sourceSet, beforeCostly: async () => {} });
  for (let i = 0; i < 5; i++) await prepared.assertFresh();
  assert.deepEqual([counts.project, counts.registry], [1, 1], 'five checks and the preparation: one full read of each');
  row.version = 2; row.voiceId = 'another-voice';
  await assert.rejects(prepared.assertFresh(), { code: 'generated_speech_profile_changed' });
  assert.equal(counts.project, 2, 'the change was read at the next check');
});
