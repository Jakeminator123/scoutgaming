// SV2-903 (Ian, review of !51), the race: the check and the rename are one BEGIN IMMEDIATE transaction, so a second process
// that starts at the same moment finds the table already moved and renames nothing (the name clash is covered in
// roulette-server.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { migrera } from '../server/roulette-rounds.mjs';

const tempDb = () => { const dir = mkdtempSync(path.join(tmpdir(), 'roulette-legacy-')); return { file: path.join(dir, 'demo.sqlite'), done: () => rmSync(dir, { recursive: true, force: true }) }; };
// the earlier roulette's table, with objects called exactly like the new schema's (and one that is not)
const LEGACY = `CREATE TABLE roulette_rounds (room TEXT NOT NULL, round_id TEXT NOT NULL, number INTEGER NOT NULL, at INTEGER NOT NULL, bets TEXT NOT NULL, PRIMARY KEY(room,round_id));
  CREATE INDEX roulette_rounds_room ON roulette_rounds(room, at);
  CREATE INDEX legacy_rounds_at ON roulette_rounds(at);
  CREATE TRIGGER roulette_rounds_no_delete BEFORE DELETE ON roulette_rounds BEGIN SELECT RAISE(ABORT,'legacy rounds are kept'); END;
  CREATE TRIGGER "roulette_result_fixed" BEFORE UPDATE ON roulette_rounds BEGIN SELECT RAISE(ABORT,'legacy result fixed'); END;
  INSERT INTO roulette_rounds VALUES ('demo','old-1',17,1,'[]'),('demo','old-2',3,2,'[]');`;

test('the check and the rename are one transaction: a second process that starts at the same moment renames nothing', () => {
  const db = tempDb();
  try {
    const old = new DatabaseSync(db.file); old.exec(LEGACY); old.close();
    const a = new DatabaseSync(db.file), b = new DatabaseSync(db.file), w = Object.create(a), log = [];
    // process A has seen the legacy table; just before it takes the lock, process B migrates
    w.prepare = (sql) => a.prepare(sql);
    w.exec = (sql) => { log.push(sql.split(/\s/)[0] + (/^BEGIN/.test(sql) ? ' ' + sql.split(/\s/)[1] : '')); if (/^BEGIN IMMEDIATE/.test(sql) && log.filter((x) => x === 'BEGIN IMMEDIATE').length === 1) assert.equal(migrera(b), 'roulette_rounds_v1'); return a.exec(sql); };
    Object.defineProperty(w, 'isTransaction', { get: () => a.isTransaction });
    assert.equal(migrera(w), null, 'A finds the table already moved and does nothing');
    assert.deepEqual(log, ['BEGIN IMMEDIATE', 'COMMIT']);
    assert.equal(a.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name LIKE 'roulette_rounds_v1%'").get().n, 1, 'one moved table, no _v1_2');
    // one transaction when it does move: the rename and every object rename between BEGIN IMMEDIATE and COMMIT
    a.close(); b.close();
    const db2 = tempDb(); const c2 = new DatabaseSync(db2.file); c2.exec(LEGACY);
    const w2 = Object.create(c2), log2 = [];
    w2.prepare = (sql) => c2.prepare(sql); w2.exec = (sql) => { log2.push(sql.trim().split(/\s+/).slice(0, 2).join(' ')); return c2.exec(sql); };
    Object.defineProperty(w2, 'isTransaction', { get: () => c2.isTransaction });
    assert.equal(migrera(w2), 'roulette_rounds_v1');
    assert.equal(log2[0], 'BEGIN IMMEDIATE'); assert.equal(log2.at(-1), 'COMMIT');
    assert.ok(log2.indexOf('ALTER TABLE') > 0 && log2.filter((x) => x.startsWith('DROP')).length === 3, `the three clashing objects, inside: ${log2}`);
    c2.close(); db2.done();
  } finally { db.done(); }
});

