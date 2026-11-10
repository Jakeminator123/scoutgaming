// Rörligt tal (10 Nov 2026, latency): every freshness check of a spoken answer read the whole Studio project
// document (about 325,000 characters) and the whole video registry anew, parsed, validated and hashed them, and an
// answer passes five such checks before its GPU job is submitted. The speech checks now read only the rows' versions
// (one small SELECT each) and reuse the already validated result while the versions are unchanged. Freshness is
// unchanged: the versions are read on every call, so a changed document, catalogue or media row is seen at the very
// next check, exactly as before; only the expensive rebuild of an unchanged one is skipped.
//
// A row's version is its revision plus xmin, the transaction that wrote that row version. Every Studio save writes
// a new random revision; xmin also changes on a write that keeps the revision (a migration by hand), so the key
// changes whenever the row's content can have changed. The key is read BEFORE the value it guards: a value loaded
// after key K is at least as new as K, and K can never come back once the row changed, so a cached value is served
// only while no write happened since its key was read.

// Every reachable object, also below an object that was frozen already; byte views (none expected) cannot be frozen.
const deepFreeze = (value, seen = new WeakSet()) => {
  if (value && typeof value === 'object' && !ArrayBuffer.isView(value) && !seen.has(value)) {
    seen.add(value); Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child, seen);
  }
  return value;
};

/** One cached value per key. readKey() reads the cheap version; load() the full value, which is deep-frozen and
 * shared by every caller with the same key (a caller cannot change it for the next). Concurrent calls with the same
 * key share one load. A failed load is not kept. A failed key read never serves the cache: the full load decides,
 * with the same error as without the cache. */
export function createRevisionCache({ readKey, load } = {}) {
  if (typeof readKey !== 'function' || typeof load !== 'function') throw new TypeError('Revision cache ports required');
  let entry = null, pending = null, sequence = 0, stored = 0;
  return async function read() {
    let key;
    try {
      key = await readKey();
      if (typeof key !== 'string' || !key) throw new TypeError('revision_cache_key_invalid');
    } catch { return load(); }
    if (entry?.key === key) return entry.value;
    if (pending?.key === key) return pending.promise;
    const order = ++sequence;
    const promise = Promise.resolve().then(load).then(value => {
      deepFreeze(value);
      // A slower load of an older key never replaces a newer one.
      if (order > stored) { entry = { key, value }; stored = order; }
      return value;
    });
    pending = { key, promise };
    promise.then(() => {}, () => {}).finally(() => { if (pending?.promise === promise) pending = null; });
    return promise;
  };
}

const versionOf = column => `${column}||'@'||xmin::text`;

/** The two readers the speech checks use, over the engine's own pool (query(text, values) -> {rows}).
 * project(load): load is the saved game policy's project read (project and administration documents).
 * registry(load): load is the Studio video registry (runtime catalogue, the project's dealer registration and every
 * media record of the scope). */
export function createStudioRevisionCaches({ query, scope } = {}) {
  if (typeof query !== 'function' || typeof scope?.environment !== 'string' || typeof scope?.workspaceId !== 'string') {
    throw new TypeError('Studio revision cache ports required');
  }
  const parameters = [scope.environment, scope.workspaceId];
  const documentsKey = async () => {
    const { rows } = await query(`/* speech:revision-cache:documents */ SELECT kind, ${versionOf('revision')} AS version
      FROM croupier_studio.documents WHERE environment_id=$1 AND workspace_id=$2 AND kind IN ('project','administration')
      ORDER BY kind`, parameters);
    return JSON.stringify(rows.map(row => [row.kind, row.version]));
  };
  // The registry's three sources in one statement (one snapshot). The media part is the count and a digest of every
  // row's id and version, so an added, removed or rewritten record changes the key.
  const registryKey = async () => {
    const { rows } = await query(`/* speech:revision-cache:registry */ SELECT
      (SELECT ${versionOf('revision')} FROM croupier_studio.runtime_media_catalogs WHERE environment_id=$1 AND workspace_id=$2) AS catalog,
      (SELECT ${versionOf('revision')} FROM croupier_studio.documents WHERE environment_id=$1 AND workspace_id=$2 AND kind='project') AS project,
      (SELECT count(*)::text||':'||coalesce(md5(string_agg(id::text||'/'||${versionOf('revision')},',' ORDER BY id)),'')
        FROM croupier_studio.media_records WHERE environment_id=$1 AND workspace_id=$2) AS media`, parameters);
    if (rows.length !== 1) throw new TypeError('revision_cache_key_invalid');
    return JSON.stringify([rows[0].catalog, rows[0].project, rows[0].media]);
  };
  return Object.freeze({
    project: load => createRevisionCache({ readKey: documentsKey, load }),
    registry: load => createRevisionCache({ readKey: registryKey, load }),
  });
}
