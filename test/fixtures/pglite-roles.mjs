import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { PGLITE_QUERY_OPTIONS, loadPGlite } from './pglite-pool.mjs';

const { prepareValue } = createRequire(new URL('../../services/game/package.json', import.meta.url))('pg/lib/utils');

// PGlite with a named database and real roles, for the database-role proof
// (test/storage/database-roles.mjs, docs/operations/DATABASE-ROLES.md). The initial session
// user is PGlite's superuser; every pool from `as(role)` first runs SET SESSION AUTHORIZATION,
// so current_user and session_user are that role and PostgreSQL itself checks every privilege.
//
// Same limits as pglite-pool.mjs: one backend session, so all pools share one FIFO queue and
// a nested checkout fails after `waitMs`. It proves privileges, ownership and default
// privileges, not network login, passwords, the Neon pooler or connection limits.
const quote = name => '"' + String(name).replaceAll('"', '""') + '"';

/** `bootstrap` runs as the superuser in the `postgres` database before `database` exists:
 * create the roles there. The database is created with `owner` and opened. */
export async function createPgliteRoleDatabase({ database, owner, bootstrap = [], waitMs = 5000 }) {
  const PGlite = await loadPGlite();
  const initial = await PGlite.create();
  let dataDir;
  try {
    for (const sql of bootstrap) await initial.exec(sql);
    await initial.exec(`CREATE DATABASE ${quote(database)} OWNER ${quote(owner)}`);
    dataDir = await initial.dumpDataDir('none');
  } finally { await initial.close(); }
  const db = await PGlite.create({ loadDataDir: dataDir, database });
  // RESET SESSION AUTHORIZATION does not return to PGlite's superuser, so name it explicitly.
  const superuser = (await db.query('SELECT session_user AS name')).rows[0].name;
  let tail = Promise.resolve(), closed = false;
  const notices = [];
  const options = { ...PGLITE_QUERY_OPTIONS, onNotice: notice => notices.push(notice.message) };
  const shape = result => ({ command: result.command ?? null, rowCount: result.rowCount ?? null, rows: result.rows, fields: result.fields });
  async function run(sql, values) {
    if (closed) throw new Error('pglite_pool_closed');
    if (!values?.length) {
      const results = (await db.exec(sql, options)).map(shape);
      return results.length === 1 ? results[0] : results;
    }
    return shape(await db.query(sql, values.map(value => prepareValue(value)), options));
  }
  function acquire() {
    let release, abandoned = false;
    const held = new Promise(resolve => { release = resolve; });
    const previous = tail; tail = previous.then(() => held);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { abandoned = true; reject(new Error('pglite_pool_wait_timeout: one session is held; a nested client or pool.query would deadlock')); }, waitMs);
      previous.then(() => { clearTimeout(timer); if (abandoned) release(); else resolve(release); });
    });
  }
  const settle = async () => { if (!closed && db.isInTransaction()) await db.exec('ROLLBACK'); };
  // `role` null is the superuser: fixture setup only, never a product path.
  const authorize = role => db.exec(`SET SESSION AUTHORIZATION ${quote(role ?? superuser)}`);
  function as(role) {
    return {
      pglite: db,
      role,
      async query(sql, values) {
        const release = await acquire();
        try { await authorize(role); return await run(sql, values); }
        finally { try { await settle(); } finally { release(); } }
      },
      async connect() {
        const release = await acquire();
        try { await authorize(role); } catch (error) { release(); throw error; }
        let released = false;
        return Object.assign(new EventEmitter(), {
          query: (sql, values) => released ? Promise.reject(new Error('pglite_client_released')) : run(sql, values),
          async release() {
            if (released) return; released = true;
            try { await settle(); } finally { release(); }
          },
        });
      },
      async end() { /* The database is closed once, by the owner of the fixture. */ },
    };
  }
  return {
    db, as, notices,
    async end() {
      if (closed) return; closed = true;
      await Promise.race([tail, new Promise(resolve => setTimeout(resolve, waitMs).unref())]);
      await db.close();
    },
  };
}
