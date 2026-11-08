import test from 'node:test';
import assert from 'node:assert/strict';
import { loadStudioMigrations, planStudioMigrations, applyStudioMigrations, isStudioMigrationPlanReady, planStudioMigrationVersions } from '../../ops/neon-studio/migrations.mjs';
import { mkdtemp, copyFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { StudioStorageError } from '../../packages/studio-registry/server/document-contract.mjs';
import { checkMigrationReadiness } from '../../tools/check-migration-readiness.mjs';
import { OPERATOR_AUDIT_ACTIONS, OPERATOR_AUDIT_ACTIONS_006, OPERATOR_AUDIT_ACTIONS_022, OPERATOR_AUDIT_ACTION_CONSTRAINT, operatorAuditActionCheck } from '../../packages/operators/server/operator-audit-actions.mjs';

import { EXTENDED_PRESENTATION_STORAGE_CHECKSUM, LARGE_PRESENTATION_STORAGE_CHECKSUM, presentationBrandingCheck } from '../../packages/presentation/server/presentation-storage.mjs';
import { PACKAGE_ROOMS_MAX_TEXT } from '../../packages/presentation/contracts/package-rooms.mjs';

const brandingCheck = (table,limit) => ({table_name:table,name:`${table}_branding_check`,kind:'c',validated:true,deferrable:false,deferred:false,definition:presentationBrandingCheck(limit)});
const setBranding = (state,limit) => {for(const row of state.constraints)if(['operator_packages','operator_branding_drafts'].some(table=>row.table_name===table&&row.name===`${table}_branding_check`))row.definition=presentationBrandingCheck(limit);};
const materialTables=['operator_materials','operator_material_policies','operator_ai_attempts'];
const auditCheck = actions => ({table_name:'operator_audit_events',name:OPERATOR_AUDIT_ACTION_CONSTRAINT,kind:'c',validated:true,deferrable:false,deferred:false,definition:operatorAuditActionCheck(actions)});
const setAudit = (state,actions) => {const row=state.constraints.find(row=>row.name===OPERATOR_AUDIT_ACTION_CONSTRAINT);if(row)row.definition=auditCheck(actions).definition;};
const roomsCheck = `CHECK (rooms IS NULL OR length(rooms) >= 2 AND length(rooms) <= ${PACKAGE_ROOMS_MAX_TEXT})`;
// 026 raises 020's branding CHECKs; without it they are back at 32 768.
const remove026 = state => {state.ledger=state.ledger.filter(row=>row.version!=='026');setBranding(state,32768);};
// 025 (Studio-jobbens kö) kommer efter 023: att ta bort 023 tar först bort 025 och dess tabeller.
const jobTables=['studio_jobs','studio_job_cancellations'];
const remove025 = state => {
  state.ledger=state.ledger.filter(row=>row.version!=='025');
  state.relations=state.relations.filter(row=>!jobTables.includes(row.name)&&!jobTables.includes(row.table_name));
  for(const key of ['columns','constraints','indexes'])state[key]=state[key].filter(row=>!jobTables.includes(row.table_name));
};
const remove023 = state => {
  remove028(state);
  remove027(state);
  remove026(state);
  remove025(state);
  state.ledger=state.ledger.filter(row=>row.version!=='023');
  state.columns=state.columns.filter(row=>!(row.table_name==='operator_packages'&&row.name==='rooms'));
  state.constraints=state.constraints.filter(row=>row.name!=='operator_packages_rooms_check');
};
// 028 (operatörsvägen) needs 022: removing 022 first removes 028, its tables and its two journal actions.
const portalTables=['operator_table_addresses','operator_portal_settings'];
const remove028 = state => {
  state.ledger=state.ledger.filter(row=>row.version!=='028');
  state.relations=state.relations.filter(row=>!portalTables.includes(row.name)&&!portalTables.includes(row.table_name));
  for(const key of ['columns','constraints','indexes'])state[key]=state[key].filter(row=>!portalTables.includes(row.table_name));
  // Only 028 widened the list to its two actions; an earlier removal already reset it.
  if(state.constraints.some(row=>row.name===OPERATOR_AUDIT_ACTION_CONSTRAINT&&row.definition===auditCheck(OPERATOR_AUDIT_ACTIONS).definition))setAudit(state,OPERATOR_AUDIT_ACTIONS_022);
};
const remove022 = state => {remove028(state);state.ledger=state.ledger.filter(row=>row.version!=='022');setAudit(state,OPERATOR_AUDIT_ACTIONS_006);};
const remove021 = state => {
  remove022(state);
  state.ledger=state.ledger.filter(row=>row.version!=='021');
  state.relations=state.relations.filter(row=>!materialTables.includes(row.name)&&!materialTables.includes(row.table_name));
  for(const key of ['columns','constraints','indexes'])state[key]=state[key].filter(row=>!materialTables.includes(row.table_name));
};
const remove020 = state => {remove023(state);remove021(state);state.ledger=state.ledger.filter(row=>row.version!=='020');setBranding(state,8000);};

const target = Object.freeze({ database: 'croupier_isolated_studio_test', role: 'studio_migrator', address: '127.0.0.1', port: 55432 });
const refusal = code => error => error instanceof StudioStorageError && error.code === code;
const copy = value => structuredClone(value);
const budgetCheck = ceiling => ({ table_name:'gpu_budget_policies', name:'gpu_budget_policies_daily_budget_micro_usd_check', kind:'c', validated:true, deferrable:false, deferred:false, definition:`CHECK (daily_budget_micro_usd >= 1 AND daily_budget_micro_usd <= ${ceiling})` });
const movingCheck = ceiling => ({table_name:'moving_speech_bindings',name:'moving_speech_bindings_budget_limit_micro_usd_check',kind:'c',validated:true,deferrable:false,deferred:false,definition:`CHECK (budget_limit_micro_usd >= 1 AND budget_limit_micro_usd <= ${ceiling})`});
const amendmentCheck = (column,ceiling) => ({table_name:'moving_speech_budget_amendments',name:`moving_speech_budget_amendments_${column}_check`,kind:'c',validated:true,deferrable:false,deferred:false,definition:`CHECK (${column} >= 1 AND ${column} <= ${ceiling})`});
const capacityChecks = ceiling => [movingCheck(ceiling),amendmentCheck('previous_limit_micro_usd',ceiling),amendmentCheck('budget_limit_micro_usd',ceiling)];
const setCapacity = (state,ceiling) => {
  for(const expected of capacityChecks(ceiling)) {
    const found=state.constraints.find(row=>row.table_name===expected.table_name&&row.name===expected.name);
    if(found)found.definition=expected.definition;
  }
};
const remove016 = state => {
  state.ledger=state.ledger.filter(row=>row.version!=='016');
  state.relations=state.relations.filter(row=>row.name!=='moving_drift_control'&&row.table_name!=='moving_drift_control');
  for(const key of ['columns','constraints','indexes'])state[key]=state[key].filter(row=>row.table_name!=='moving_drift_control');
};
const setDaily = (state,ceiling) => {const row=state.constraints.find(row=>row.name===budgetCheck(0).name);if(row)row.definition=budgetCheck(ceiling).definition;};
const reservationCheck = ceiling => ({ table_name:'gpu_reservations', name:'gpu_reservations_reserved_micro_usd_check', kind:'c', validated:true, deferrable:false, deferred:false, definition:`CHECK (reserved_micro_usd >= 1 AND reserved_micro_usd <= ${ceiling})` });
const setReservation = (state,ceiling) => {const row=state.constraints.find(row=>row.name===reservationCheck(0).name);if(row)row.definition=reservationCheck(ceiling).definition;};
// 027 (7 November 2026) raises the daily CHECK to 80 USD and the reservation CHECK to 18 USD.
const remove027 = state => {
  state.ledger=state.ledger.filter(row=>row.version!=='027');
  // Only 027 raised the reservation CHECK; an earlier removal already reset both.
  if(state.constraints.some(row=>row.name===reservationCheck(0).name&&row.definition===reservationCheck(18000000).definition)){setDaily(state,60000000);setReservation(state,10000000);}
};
const remove019 = state => {remove027(state);remove020(state);state.ledger=state.ledger.filter(row=>row.version!=='019');setCapacity(state,45000000);setDaily(state,40000000);};
const remove018 = state => {remove019(state);state.ledger=state.ledger.filter(row=>row.version!=='018');setDaily(state,20000000);};
const remove017 = state => {remove018(state);state.ledger=state.ledger.filter(row=>row.version!=='017');setCapacity(state,40000000);};
const remove015 = state => {remove016(state);remove017(state);state.ledger=state.ledger.filter(row=>row.version!=='015');setCapacity(state,15000000);};
const remove014 = state => {
  remove015(state);
  state.ledger=state.ledger.filter(row=>row.version!=='014');
  state.relations=state.relations.filter(row=>row.name!=='moving_speech_budget_amendments'&&row.table_name!=='moving_speech_budget_amendments');
  for(const key of ['columns','constraints','indexes'])state[key]=state[key].filter(row=>row.table_name!=='moving_speech_budget_amendments');
  const old=state.constraints.find(row=>row.name===movingCheck(0).name);if(old)old.definition=movingCheck(5000000).definition;
};
const priorBudget = state => { remove020(state); setReservation(state,10000000); const row=state.constraints.find(row=>row.name===budgetCheck(0).name); if(row)row.definition=budgetCheck(10000000).definition; };
const remove012 = state => {
  remove018(state);
  const gone=['moving_drift_control','moving_speech_budget_amendments','moving_speech_bindings','runtime_media_catalogs','speech_reply_records'];
  state.relations=state.relations.filter(row=>!gone.includes(row.name)&&!gone.includes(row.table_name));
  for(const key of ['columns','constraints','indexes'])state[key]=state[key].filter(row=>!gone.includes(row.table_name));
};
const remove013 = state => {
  remove014(state);
  state.ledger=state.ledger.filter(row=>row.version!=='013');
  state.relations=state.relations.filter(row=>row.name!=='moving_speech_bindings'&&row.table_name!=='moving_speech_bindings');
  for(const key of ['columns','constraints','indexes'])state[key]=state[key].filter(row=>row.table_name!=='moving_speech_bindings');
};

// Deliberately synthetic catalog: proves fail-closed runner behavior and client
// lifecycle, not DDL/parser/Postgres isolation. Real PG is tested separately.
async function fixture() {
  const migrations = await loadStudioMigrations(), faults = new Map(), calls = [];
  let state = { present: false, relations: [], columns: [], constraints: [], indexes: [], ledger: [], extras: [], publicGrants: [] }, tail = Promise.resolve();
  const pool = {
    calls, connects: 0, releases: 0, commitRollback: false,
    snapshot: () => copy(state), change: edit => edit(state),
    failNext: (marker, error = new Error('private postgres host and password')) => faults.set(marker, error),
    async connect() {
      pool.connects++; let working, readOnly, releaseLock;
      const unlock = () => { releaseLock?.(); releaseLock = undefined; };
      return {
        async query(sql, values = []) {
          const migration = migrations.find(row => row.sql === sql);
          const marker = /\/\* studio-migrations:([a-z-]+) \*\//.exec(sql)?.[1] ?? (migration ? `ddl-${migration.version}` : sql.split(/\s/)[0]);
          calls.push({ sql, values: copy(values), marker });
          if (faults.has(marker)) { const error = faults.get(marker); faults.delete(marker); throw error; }
          const result = (rows = [], command = 'SELECT') => ({ rows: copy(rows), rowCount: rows.length, command });
          if (sql.startsWith('BEGIN')) { readOnly = sql.includes('READ ONLY'); working = copy(state); return result([], 'BEGIN'); }
          if (sql.startsWith('SET LOCAL')) return result([], 'SET');
          if (marker === 'lock') { const previous = tail; tail = new Promise(resolve => { releaseLock = resolve; }); await previous; working = copy(state); return result(); }
          if (sql === 'COMMIT') {
            if (pool.commitRollback) { pool.commitRollback = false; unlock(); return result([], 'ROLLBACK'); }
            if (!readOnly) state = working; unlock(); return result([], 'COMMIT');
          }
          if (sql === 'ROLLBACK') { working = undefined; unlock(); return result([], 'ROLLBACK'); }
          if (marker === 'target') return result([target]);
          if (marker === 'namespace') return result(working.present ? [{ oid: 1 }] : []);
          if (['relations', 'columns', 'constraints', 'indexes', 'extras'].includes(marker)) return result(working[marker]);
          if (marker === 'public-grants') return result(working.publicGrants);
          if (marker === 'ledger') return result(working.ledger);
          if (marker === 'record') {
            if (working.ledger.some(row => row.version === values[0])) throw Object.assign(new Error('duplicate ledger'), { code: '23505' });
            working.ledger.push({ version: values[0], checksum: values[1], structure_checksum: values[2] });
            working.ledger.sort((a,b)=>a.version.localeCompare(b.version)); return result([], 'INSERT');
          }
          if (migration) {
            if (migration.version === '001') {
              if (working.present) throw new Error('would overwrite existing schema');
              working.present = true;
            }
            for (const table of migration.tables) {
              working.relations.push({ name: table, kind: 'r', table_name: null, is_constraint: false });
              const names = table === 'storage_migrations' ? ['version', 'checksum', 'structure_checksum', 'applied_at'] : ['fixture_column'];
              names.forEach((name, index) => working.columns.push({ table_name: table, position: index + 1, name, type: 'text', not_null: true, identity: '', generated: '', default_expression: null }));
              working.constraints.push({ table_name: table, name: `${table}_pkey`, kind: 'p', validated: true, deferrable: false, deferred: false, definition: `fixture primary key for ${table}` });
              working.relations.push({ name: `${table}_pkey`, kind: 'i', table_name: table, is_constraint: true });
              working.indexes.push({ table_name: table, name: `${table}_pkey`, valid: true, ready: true, definition: `fixture primary key index for ${table}` });
            }
            if (migration.version === '005') working.constraints.push(brandingCheck('operator_packages',8000));
            if (migration.version === '007') working.constraints.push(brandingCheck('operator_branding_drafts',8000));
            if (migration.version === '020') setBranding(working,32768);
            if (migration.version === '026') setBranding(working,131072);
            if (migration.version === '006') working.constraints.push(auditCheck(OPERATOR_AUDIT_ACTIONS_006));
            if (migration.version === '022') setAudit(working,OPERATOR_AUDIT_ACTIONS_022);
            if (migration.version === '028') setAudit(working,OPERATOR_AUDIT_ACTIONS);
            if (migration.version === '023') {
              working.columns.push({ table_name: 'operator_packages', position: 2, name: 'rooms', type: 'text', not_null: false, identity: '', generated: '', default_expression: null });
              working.constraints.push({ table_name: 'operator_packages', name: 'operator_packages_rooms_check', kind: 'c', validated: true, deferrable: false, deferred: false, definition: roomsCheck });
            }
            if (migration.version === '013') working.constraints.push(movingCheck(5000000));
            if (migration.version === '014') {
              working.constraints.push(amendmentCheck('previous_limit_micro_usd',15000000),amendmentCheck('budget_limit_micro_usd',15000000));
              setCapacity(working,15000000);
            }
            if (migration.version === '015') setCapacity(working,40000000);
            if (migration.version === '017') setCapacity(working,45000000);
            if (migration.version === '002') working.constraints.push(budgetCheck(10000000),reservationCheck(10000000));
            if (migration.version === '011') working.constraints.find(row=>row.name===budgetCheck(0).name).definition=budgetCheck(20000000).definition;
            if (migration.version === '018') working.constraints.find(row=>row.name===budgetCheck(0).name).definition=budgetCheck(40000000).definition;
            if (migration.version === '019') { setCapacity(working,150000000); working.constraints.find(row=>row.name===budgetCheck(0).name).definition=budgetCheck(60000000).definition; }
            if (migration.version === '027') { setDaily(working,80000000); setReservation(working,18000000); }
            for (const name of migration.indexes) {
              const table = name.startsWith('studio_jobs') ? 'studio_jobs' : name.startsWith('operator_table_addresses') ? 'operator_table_addresses' : name.startsWith('operator_materials') ? 'operator_materials' : name.startsWith('operator_ai_attempts') ? 'operator_ai_attempts' : name.startsWith('forge_jobs') ? 'forge_jobs' : name.startsWith('operator_branding_drafts') ? 'operator_branding_drafts' : name.startsWith('operator_audit_events') ? 'operator_audit_events' : name.startsWith('operator_memberships') ? 'operator_memberships'
                : name.startsWith('fullfile_reservations') ? 'fullfile_reservations'
                  : name.startsWith('gpu_reservations') ? 'gpu_reservations' : 'gpu_sessions';
              working.relations.push({ name, kind: 'i', table_name: table, is_constraint: false });
              working.indexes.push({ table_name: table, name, valid: true, ready: true, definition: `fixture explicit ${name}` });
            }
            for (const property of ['relations', 'indexes']) working[property].sort((a, b) => (a.table_name ?? '').localeCompare(b.table_name ?? '') || (a.name ?? '').localeCompare(b.name ?? ''));
            working.columns.sort((a, b) => a.table_name.localeCompare(b.table_name) || a.position - b.position);
            working.constraints.sort((a, b) => a.table_name.localeCompare(b.table_name) || a.name.localeCompare(b.name));
            return result([], 'CREATE');
          }
          throw new Error(`unknown fixture query ${marker}`);
        },
        release() { pool.releases++; unlock(); },
      };
    },
  };
  return pool;
}

async function installed() {
  const pool = await fixture(), plan = await planStudioMigrations({ pool });
  await applyStudioMigrations({ pool, expectedTarget: plan.target, confirm: true });
  return pool;
}

test('Studio migration sources are fixed, ordered, bounded and independent of runtime environment', async () => {
  const migrations = await loadStudioMigrations();
  assert.deepEqual(migrations.map(row => row.version), ['001', '002', '003', '004', '005', '006', '007', '008', '011', '012', '013', '014','015','016','017','018','019','020','021','022','023','025','026','027','028']);
  assert.deepEqual(migrations.map(row => row.file), ['001-studio-metadata.sql', '002-generation-journals.sql', '003-operator-speech-qa.sql', '004-fullfile-reservations.sql', '005-operators.sql', '006-operator-audit.sql', '007-partner-branding-drafts.sql', '008-dealer-forge.sql', '011-gpu-daily-budget.sql', '012-runtime-media-catalog.sql', '013-moving-speech-admission.sql','014-moving-speech-budget-amendments.sql','015-moving-budget-capacity.sql','016-moving-drift-control.sql','017-moving-budget-capacity.sql','018-gpu-daily-budget-40.sql','019-trial-budget-ceilings.sql','020-extended-presentation.sql','021-operator-materials.sql','022-partner-journal.sql','023-operator-package-rooms.sql','025-studio-jobs.sql','026-presentation-package-limit.sql', '027-speech-budget-ceilings.sql','028-operator-table-addresses.sql']);
  assert.ok(migrations.every(row => /^[a-f0-9]{64}$/.test(row.checksum) && Object.isFrozen(row)));
  assert.equal(migrations[0].tables.includes('storage_migrations'), true);
  assert.equal(migrations[1].tables.includes('storage_migrations'), false);
  assert.ok(migrations.every(row => !/\bIF NOT EXISTS\b|\bBEGIN;|\bCOMMIT;/.test(row.sql)));
});

test('plan is strictly read-only and does not bootstrap absent schema/ledger', async () => {
  const pool = await fixture(), before = pool.snapshot(), plan = await planStudioMigrations({ pool });
  assert.deepEqual(plan.target, target); assert.equal(plan.schemaPresent, false); assert.equal(plan.applied.length, 0);
  assert.deepEqual(plan.toApply.map(row => row.version), ['001', '002', '003', '004', '005', '006', '007', '008', '011', '012', '013','014','015','017','023']); assert.deepEqual(plan.pending, plan.toApply);
  assert.deepEqual(plan.optionalPending.map(row=>row.version), ['016','018','019','020','021','022','025','026','027','028']);
  assert.deepEqual(pool.snapshot(), before);
  assert.equal(pool.calls[0].sql, 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  assert.equal(pool.calls.some(row => row.marker === 'lock' || row.marker.startsWith('ddl-') || row.marker === 'record'), false);
  assert.equal(pool.connects, pool.releases);
});

test('apply needs explicit confirmation and an exactly matching freshly verified target', async () => {
  const pool = await fixture();
  await assert.rejects(applyStudioMigrations({ pool, expectedTarget: target }), refusal('studio_migration_apply_requires_confirmation'));
  assert.equal(pool.connects, 0);
  await assert.rejects(applyStudioMigrations({ pool, expectedTarget: { ...target, database: 'production' }, confirm: true }), refusal('studio_migration_target_mismatch'));
  assert.equal(pool.snapshot().present, false); assert.equal(pool.calls.some(row => row.marker.startsWith('ddl-')), false);
  const lock = pool.calls.find(row => row.marker === 'lock'); assert.equal(lock.values.length, 2);
  assert.ok(lock.values.every(Number.isInteger)); assert.equal(pool.connects, pool.releases);
});

test('explicit apply records immutable source and structure checksums once; subsequent apply is a no-op', async () => {
  const pool = await fixture(), plan = await planStudioMigrations({ pool });
  const first = await applyStudioMigrations({ pool, expectedTarget: plan.target, confirm: true });
  assert.deepEqual(first.appliedNow, ['001', '002', '003', '004', '005', '006', '007', '008', '011', '012', '013', '014','015','016','017','018','019','020','021','022','023','025','026','027','028']); assert.deepEqual(first.toApply, []);
  assert.equal(pool.snapshot().ledger.length, 25);
  assert.ok(first.applied.every(row => /^[a-f0-9]{64}$/.test(row.checksum) && /^[a-f0-9]{64}$/.test(row.structureChecksum)));
  const before = pool.snapshot(), ddlCalls = pool.calls.filter(row => row.marker.startsWith('ddl-')).length;
  assert.deepEqual((await applyStudioMigrations({ pool, expectedTarget: plan.target, confirm: true })).appliedNow, []);
  assert.deepEqual(pool.snapshot(), before); assert.equal(pool.calls.filter(row => row.marker.startsWith('ddl-')).length, ddlCalls);
});

test('004 and 005 upgrade an exact 001/002/003 catalog while preserving all prior ledger bytes', async () => {
  const pool=await installed();
  pool.change(state=>{
    state.ledger=state.ledger.slice(0,3); priorBudget(state);
    const newTables=['moving_drift_control','moving_speech_budget_amendments','moving_speech_bindings','runtime_media_catalogs','speech_reply_records','fullfile_budget_policies','fullfile_reservations','operators','operator_roles','operator_memberships','operator_packages','operator_audit_events','operator_branding_drafts','forge_dealers','forge_jobs'];
    state.relations=state.relations.filter(row=>!newTables.includes(row.name)&&!newTables.includes(row.table_name));
    for(const key of ['columns','constraints','indexes'])state[key]=state[key].filter(row=>!newTables.includes(row.table_name));
  });
  const original=pool.snapshot().ledger;
  assert.deepEqual((await planStudioMigrations({pool})).toApply.map(row=>row.version),['004','005','006','007','008', '011', '012', '013','014','015','017','023']);
  assert.deepEqual((await applyStudioMigrations({pool,expectedTarget:target,confirm:true})).appliedNow,['004','005','006','007','008', '011', '012', '013', '014','015','016','017','018','019','020','021','022','023','025','026','027','028']);
  assert.deepEqual(pool.snapshot().ledger.slice(0,3),original);
});

test('005 upgrades an exact 001/002/003/004 catalog while preserving all prior ledger bytes', async () => {
  const pool = await installed();
  pool.change(state => {
    state.ledger = state.ledger.slice(0, 4); priorBudget(state);
    const newTables = ['moving_drift_control','moving_speech_budget_amendments','moving_speech_bindings','runtime_media_catalogs','speech_reply_records','operators', 'operator_roles', 'operator_memberships', 'operator_packages','operator_audit_events','operator_branding_drafts','forge_dealers','forge_jobs'];
    state.relations = state.relations.filter(row => !newTables.includes(row.name) && !newTables.includes(row.table_name));
    for (const key of ['columns', 'constraints', 'indexes']) state[key] = state[key].filter(row => !newTables.includes(row.table_name));
  });
  const original = pool.snapshot().ledger;
  assert.deepEqual((await planStudioMigrations({ pool })).toApply.map(row => row.version), ['005', '006', '007', '008', '011', '012', '013','014','015','017','023']);
  assert.deepEqual((await applyStudioMigrations({ pool, expectedTarget: target, confirm: true })).appliedNow, ['005', '006', '007', '008', '011', '012', '013', '014','015','016','017','018','019','020','021','022','023','025','026','027','028']);
  assert.deepEqual(pool.snapshot().ledger.slice(0, 4), original);
});

test('checksum drift is refused without repairing, backfilling or replaying the ledger', async () => {
  const pool = await installed(); pool.change(state => { state.ledger[0].checksum = '0'.repeat(64); });
  const before = pool.snapshot(), ddlCalls = pool.calls.filter(row => row.marker.startsWith('ddl-')).length;
  await assert.rejects(planStudioMigrations({ pool }), refusal('studio_migration_checksum_mismatch'));
  await assert.rejects(applyStudioMigrations({ pool, expectedTarget: target, confirm: true }), refusal('studio_migration_checksum_mismatch'));
  assert.deepEqual(pool.snapshot(), before); assert.equal(pool.calls.filter(row => row.marker.startsWith('ddl-')).length, ddlCalls);
});

test('unledgered schema, missing structure checksum, unknown and gapped versions fail closed', async () => {
  for (const change of [state => { state.ledger = []; }, state => { state.ledger[0].structure_checksum = null; },
    state => { state.ledger[1].version = '099'; }, state => { state.ledger.shift(); }, state => { state.columns = state.columns.filter(row => row.name !== 'structure_checksum'); }]) {
    const pool = await installed(); pool.change(change); const before = pool.snapshot();
    await assert.rejects(planStudioMigrations({ pool }), refusal('studio_migration_ambiguous_ledger'));
    assert.deepEqual(pool.snapshot(), before);
  }
});

test('unexpected relations/functions/privileges and altered columns/constraints/indexes block migration', async () => {
  for (const [change, code] of [
    [state => { state.relations.push({ name: 'unexpected', kind: 'r', table_name: null, is_constraint: false }); }, 'studio_migration_unexpected_structure'],
    [state => { state.extras.push({ kind: 'function', name: 'unexpected' }); }, 'studio_migration_unexpected_structure'],
    [state => { state.publicGrants.push({ name: 'documents' }); }, 'studio_migration_public_privilege'],
    [state => { state.columns.find(row => row.table_name === 'documents').type = 'integer'; }, 'studio_migration_structure_mismatch'],
    [state => { state.constraints[0].definition = 'different constraint'; }, 'studio_migration_structure_mismatch'],
    [state => { state.indexes[0].definition = 'different index'; }, 'studio_migration_structure_mismatch'],
    [state => { state.indexes[0].valid = false; }, 'studio_migration_unexpected_structure'],
  ]) {
    const pool = await installed(); pool.change(change); const before = pool.snapshot();
    await assert.rejects(planStudioMigrations({ pool }), refusal(code)); assert.deepEqual(pool.snapshot(), before);
  }
});

test('DDL and ledger insertion roll back together, including failure in the second version', async () => {
  for (const marker of ['record', 'ddl-002']) {
    const pool = await fixture(), before = pool.snapshot(); pool.failNext(marker);
    await assert.rejects(applyStudioMigrations({ pool, expectedTarget: target, confirm: true }), refusal('studio_storage_unavailable'));
    assert.deepEqual(pool.snapshot(), before); assert.equal(pool.connects, pool.releases);
    assert.ok(pool.calls.some(row => row.sql === 'ROLLBACK'));
  }
});

test('COMMIT returning rollback cannot report installed migrations', async () => {
  const pool = await fixture(); pool.commitRollback = true;
  await assert.rejects(applyStudioMigrations({ pool, expectedTarget: target, confirm: true }), refusal('studio_migration_rolled_back'));
  assert.equal(pool.snapshot().present, false); assert.equal(pool.snapshot().ledger.length, 0);
});

test('concurrent explicit applies share the short global lock and ledger every version once', async () => {
  const pool = await fixture(), plan = await planStudioMigrations({ pool });
  const results = await Promise.all([1, 2].map(() => applyStudioMigrations({ pool, expectedTarget: plan.target, confirm: true })));
  const expected = (await loadStudioMigrations()).length;
  assert.deepEqual(results.map(row => row.appliedNow.length).sort((a,b)=>a-b), [0, expected]);
  assert.equal(pool.snapshot().ledger.length, expected); assert.equal(pool.calls.filter(row => row.marker.startsWith('ddl-')).length, expected);
});

test('private database diagnostics never leak through planning/apply failures', async () => {
  const pool = await fixture(); pool.failNext('target');
  await assert.rejects(planStudioMigrations({ pool }), error => {
    assert.equal(error.message, 'studio_storage_unavailable'); assert.equal(error.code, 'studio_storage_unavailable');
    assert.equal(error.cause, undefined); assert.equal(error.statusCode, 503); return true;
  });
  assert.equal(pool.connects, pool.releases);
});

test('006 adds only the scoped journal while retaining every preexisting ledger fingerprint', async()=>{
 const pool=await installed();
 pool.change(state=>{
   state.ledger=state.ledger.slice(0,5); priorBudget(state);
   const gone=['moving_drift_control','moving_speech_budget_amendments','moving_speech_bindings','runtime_media_catalogs','speech_reply_records','operator_audit_events','operator_branding_drafts','forge_dealers','forge_jobs'];
   state.relations=state.relations.filter(row=>!gone.includes(row.name)&&!gone.includes(row.table_name));
   for(const key of ['columns','constraints','indexes'])state[key]=state[key].filter(row=>!gone.includes(row.table_name));
 });
 const original=pool.snapshot().ledger;
 assert.deepEqual((await planStudioMigrations({pool})).toApply.map(row=>row.version),['006','007','008', '011', '012', '013','014','015','017','023']);
 assert.deepEqual((await applyStudioMigrations({pool,expectedTarget:target,confirm:true})).appliedNow,['006','007','008', '011', '012', '013', '014','015','016','017','018','019','020','021','022','023','025','026','027','028']);
 assert.deepEqual(pool.snapshot().ledger.slice(0,5),original);
 pool.change(state=>state.ledger[5].checksum='f'.repeat(64));
 await assert.rejects(planStudioMigrations({pool}),refusal('studio_migration_checksum_mismatch'));
});

test('007 adds draft revisions without changing existing ledger fingerprints and rejects malformed installed007',async()=>{
 const pool=await installed();
 pool.change(state=>{
   state.ledger=state.ledger.slice(0,6); priorBudget(state);
   const gone=['moving_drift_control','moving_speech_budget_amendments','moving_speech_bindings','runtime_media_catalogs','speech_reply_records','operator_branding_drafts','forge_dealers','forge_jobs'];
   state.relations=state.relations.filter(row=>!gone.includes(row.name)&&!gone.includes(row.table_name));
   for(const key of ['columns','constraints','indexes'])state[key]=state[key].filter(row=>!gone.includes(row.table_name));
 });
 const original=pool.snapshot().ledger,plan=await planStudioMigrations({pool});
 assert.deepEqual(plan.toApply.map(row=>row.version),['007','008', '011', '012', '013','014','015','017','023']);
 assert.deepEqual(plan.pending.map(row=>row.version),['007','008', '011', '012', '013','014','015','017','023']);
 assert.deepEqual((await applyStudioMigrations({pool,expectedTarget:target,confirm:true})).appliedNow,['007','008', '011', '012', '013', '014','015','016','017','018','019','020','021','022','023','025','026','027','028']);
 assert.deepEqual(pool.snapshot().ledger.slice(0,6),original);
 assert.deepEqual((await planStudioMigrations({pool})).pending,[]);
 pool.change(state=>state.ledger[6].checksum='f'.repeat(64));
 await assert.rejects(planStudioMigrations({pool}),refusal('studio_migration_checksum_mismatch'));
});

test('008 (Dealer Forge) is pinned: pending blocks readiness until applied, ledger before it untouched',async()=>{
 const pool=await installed();
 pool.change(state=>{
   state.ledger=state.ledger.slice(0,7); priorBudget(state);
   const gone=['moving_drift_control','moving_speech_budget_amendments','moving_speech_bindings','runtime_media_catalogs','speech_reply_records','forge_dealers','forge_jobs'];
   state.relations=state.relations.filter(row=>!gone.includes(row.name)&&!gone.includes(row.table_name));
   for(const key of ['columns','constraints','indexes'])state[key]=state[key].filter(row=>!gone.includes(row.table_name));
 });
 const original=pool.snapshot().ledger,plan=await planStudioMigrations({pool});
 assert.deepEqual(plan.applied.map(row=>row.version),['001','002','003','004','005','006','007']);
 assert.deepEqual(plan.toApply.map(row=>row.version),['008', '011', '012', '013','014','015','017','023']); assert.deepEqual(plan.pending.map(row=>row.version),['008', '011', '012', '013','014','015','017','023']);
 assert.deepEqual(plan.optionalPending.map(row=>row.version),['016','018','019','020','021','022','025','026','027','028']);
 assert.deepEqual((await applyStudioMigrations({pool,expectedTarget:target,confirm:true})).appliedNow,['008', '011', '012', '013', '014','015','016','017','018','019','020','021','022','023','025','026','027','028']);
 assert.deepEqual(pool.snapshot().ledger.slice(0,7),original);
 const after=await planStudioMigrations({pool});
 assert.deepEqual(after.applied.map(row=>row.version).at(-1),'028'); assert.deepEqual(after.optionalPending,[]);
 pool.change(state=>state.ledger[7].checksum='f'.repeat(64));
 await assert.rejects(planStudioMigrations({pool}),refusal('studio_migration_checksum_mismatch'));
});

 test('011 preserves historical ledger, rejects unledgered widening and unrelated drift', async () => {
   const pool=await installed();
   const complete=pool.snapshot();
   pool.change(state=>{state.ledger=state.ledger.slice(0,8); remove012(state); priorBudget(state);});
   const original=pool.snapshot().ledger;
   assert.deepEqual((await planStudioMigrations({pool})).pending.map(row=>row.version),['011', '012', '013','014','015','017','023']);
   await applyStudioMigrations({pool,expectedTarget:target,confirm:true});
   assert.deepEqual(pool.snapshot().ledger.slice(0,8),original);
   assert.deepEqual(pool.snapshot().ledger,complete.ledger);
   for (const change of [state=>{remove012(state);state.ledger=state.ledger.slice(0,8);},state=>{priorBudget(state);},state=>{state.constraints.find(row=>row.name===budgetCheck(0).name).definition=budgetCheck(21000000).definition;}]) {
     const broken=await installed(); broken.change(change);
     await assert.rejects(planStudioMigrations({pool:broken}),refusal('studio_migration_structure_mismatch'));
   }
 });

test('011 source admits only the exact reviewed constraint and is never deployment-optional', async t=>{
 const migrations=await loadStudioMigrations(), evolution=migrations.find(row=>row.version==='011');
 assert.equal(evolution.version,'011'); assert.equal(evolution.deploymentOptional,undefined);
 const directory=await mkdtemp(join(tmpdir(),'croupier-budget-source-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 for(const migration of migrations)await copyFile(new URL('../../ops/neon-studio/'+migration.file,import.meta.url),join(directory,migration.file));
 for(const sql of [evolution.sql.replace('20000000','21000000'),evolution.sql+'DROP TABLE croupier_studio.gpu_reservations;' ,evolution.sql.replaceAll('gpu_budget_policies_daily_budget_micro_usd_check','wrong_check')]){
  await writeFile(join(directory,evolution.file),sql);
  await assert.rejects(loadStudioMigrations({directory}),refusal('studio_migration_invalid_source'));
 }
});

test('012 is required for runtime readiness; applying it preserves all earlier ledger fingerprints',async()=>{
  const migrations=await loadStudioMigrations(),bridge=migrations.find(row=>row.version==='012');
  assert.equal(bridge.deploymentOptional,undefined);
  assert.deepEqual(bridge.tables,['runtime_media_catalogs','speech_reply_records']);
  assert.deepEqual(bridge.indexes,[]);
  assert.match(bridge.sql,/PRIMARY KEY \(environment_id, workspace_id\)/);
  assert.match(bridge.sql,/PRIMARY KEY \(environment_id, workspace_id, dealer_id, id\)/);
  assert.match(bridge.sql,/value->>'dealerId' = dealer_id/);
  assert.match(bridge.sql,/value->>'id' = id::text/);
  assert.match(bridge.sql,/value->>'revision' = revision::text/);
  const pool=await installed();
  pool.change(state=>{state.ledger=state.ledger.slice(0,9);remove012(state);});
  const original=pool.snapshot().ledger;
  const before=await planStudioMigrations({pool});
  assert.equal(before.applied.at(-1).version,'011');
  assert.deepEqual(before.pending.map(row=>row.version),['012','013','014','015','017','023']);
  assert.deepEqual(before.optionalPending.map(row=>row.version),['016','018','019','020','021','022','025','026','027','028']);
  const blocked=await checkMigrationReadiness({pool});
  assert.equal(blocked.ready,false);assert.equal(blocked.exitCode,1);
  assert.deepEqual(blocked.pending,['012','013','014','015','017','023']);assert.deepEqual(blocked.optionalPending,['016','018','019','020','021','022','025','026','027','028']);
  const applied=await applyStudioMigrations({pool,expectedTarget:target,confirm:true});
  assert.deepEqual(applied.appliedNow,['012', '013', '014','015','016','017','018','019','020','021','022','023','025','026','027','028']);assert.deepEqual(applied.optionalPending,[]);
  assert.deepEqual(pool.snapshot().ledger.slice(0,9),original);
  assert.deepEqual((await planStudioMigrations({pool})).applied.map(row=>row.version),migrations.map(row=>row.version));
  const ready=await checkMigrationReadiness({pool});
  assert.equal(ready.ready,true);assert.equal(ready.exitCode,0);
  assert.deepEqual(ready.pending,[]);assert.deepEqual(ready.optionalPending,[]);
});

test('012 rejects unledgered tables or changed source/structure fingerprints',async()=>{
  for(const [edit,code] of [
    [state=>state.ledger.pop(),'studio_migration_unexpected_structure'],
    [state=>{state.ledger.at(-1).checksum='f'.repeat(64);},'studio_migration_checksum_mismatch'],
    [state=>{state.columns.find(row=>row.table_name==='runtime_media_catalogs').type='jsonb';},'studio_migration_structure_mismatch'],
  ]) {
    const pool=await installed();pool.change(remove013);pool.change(edit);const before=pool.snapshot();
    await assert.rejects(planStudioMigrations({pool}),refusal(code));assert.deepEqual(pool.snapshot(),before);
  }
});

test('013 is required for readiness and adds only moving bindings without rewriting prior ledger',async()=>{
  const pool=await installed();pool.change(remove013);const before=pool.snapshot().ledger;
  const ready=await checkMigrationReadiness({pool});
  assert.equal(ready.ready,false);assert.equal(ready.exitCode,1);assert.deepEqual(ready.pending,['013','014','015','017','023']);assert.deepEqual(ready.optionalPending,['016','018','019','020','021','022','025','026','027','028']);
  const planned=await planStudioMigrations({pool});assert.deepEqual(planned.toApply.map(row=>row.version),['013','014','015','017','023']);
  assert.equal(isStudioMigrationPlanReady(planned),false);assert.deepEqual(planned.optionalPending.map(row=>row.version),['016','018','019','020','021','022','025','026','027','028']);
  const applied=await applyStudioMigrations({pool,expectedTarget:target,confirm:true});
  assert.deepEqual(applied.appliedNow,['013', '014','015','016','017','018','019','020','021','022','023','025','026','027','028']);assert.deepEqual(pool.snapshot().ledger.slice(0,10),before);
  const migration=(await loadStudioMigrations()).find(row=>row.version==='013');
  assert.equal(migration.deploymentOptional,undefined);
  assert.equal((await checkMigrationReadiness({pool})).ready,true);
  assert.equal(isStudioMigrationPlanReady(await planStudioMigrations({pool})),true);
  assert.deepEqual(migration.tables,['moving_speech_bindings']);assert.deepEqual(migration.indexes,[]);
  assert.match(migration.sql,/reserved_micro_usd BETWEEN 1 AND 5000000/);
});


test('runtime readiness rejects missing required013 even if a caller labels it optional',async()=>{
  const pool=await fixture();assert.equal(isStudioMigrationPlanReady(await planStudioMigrations({pool})),false);
  const complete=await applyStudioMigrations({pool,expectedTarget:target,confirm:true});
  assert.equal(isStudioMigrationPlanReady(complete),true);
  const optionalPending=copy(complete);optionalPending.applied=optionalPending.applied.filter(row=>row.version!=='013');
  optionalPending.optionalPending=[{version:'013'}];assert.equal(isStudioMigrationPlanReady(optionalPending),false);
  for(const mutate of [
    value=>{value.applied=value.applied.filter(row=>row.version!=='012');},
    value=>value.applied.push({...value.applied.at(-1),version:'999'}),
    value=>value.applied.push({...value.applied.at(-1)}),
    value=>{value.applied[0].checksum='invalid';},
    value=>{value.applied.at(-1).structureChecksum='invalid';},
    value=>{value.toApply=[{version:'012'}];},
    value=>{value.schemaPresent=false;},
    value=>{value.applied.reverse();},
  ]){
    const invalid=copy(complete);mutate(invalid);assert.equal(isStudioMigrationPlanReady(invalid),false);
  }
  for(const malformed of [null,{}, {schemaPresent:true,toApply:[],applied:null}])assert.equal(isStudioMigrationPlanReady(malformed),false);
});

test('014 blocks missing schema, preserves 013 history and rejects unledgered or altered widening',async()=>{
  const pool=await installed(),complete=pool.snapshot();pool.change(remove014);
  const old=pool.snapshot().ledger,plan=await planStudioMigrations({pool});
  assert.equal(isStudioMigrationPlanReady(plan),false);assert.deepEqual(plan.toApply.map(row=>row.version),['014','015','017','023']);
  const mislabeled=copy(plan);mislabeled.toApply=[];mislabeled.optionalPending=[{version:'014'}];
  assert.equal(isStudioMigrationPlanReady(mislabeled),false);
  const blocked=await checkMigrationReadiness({pool});
  assert.equal(blocked.ready,false);assert.deepEqual(blocked.pending,['014','015','017','023']);
  assert.deepEqual(plan.optionalPending.map(row=>row.version),['016','018','019','020','021','022','025','026','027','028']);
  const applied=await applyStudioMigrations({pool,expectedTarget:target,confirm:true});
  assert.deepEqual(applied.appliedNow,['014','015','016','017','018','019','020','021','022','023','025','026','027','028']);assert.deepEqual(pool.snapshot().ledger.slice(0,11),old);
  assert.deepEqual(pool.snapshot().ledger,complete.ledger);
  for(const mutate of [
    state=>{remove015(state);state.ledger.pop();},
    state=>{state.constraints.find(row=>row.name===movingCheck(0).name).definition=movingCheck(16000000).definition;},
    state=>{state.constraints.find(row=>row.name===movingCheck(0).name).definition=movingCheck(5000000).definition;},
  ]) { const broken=await installed();broken.change(mutate);await assert.rejects(planStudioMigrations({pool:broken})); }
  const unledgered=await installed();unledgered.change(remove014);
  unledgered.change(state=>{state.constraints.find(row=>row.name===movingCheck(0).name).definition=movingCheck(15000000).definition;});
  await assert.rejects(planStudioMigrations({pool:unledgered}),refusal('studio_migration_structure_mismatch'));
});

test('014 source allows only its reviewed limit evolution and creates no budget grant',async t=>{
  const migrations=await loadStudioMigrations(),evolution=migrations.find(row=>row.version==='014');
  const directory=await mkdtemp(join(tmpdir(),'croupier-moving-budget-source-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  for(const migration of migrations)await copyFile(new URL('../../ops/neon-studio/'+migration.file,import.meta.url),join(directory,migration.file));
  assert.equal(evolution.deploymentOptional,undefined);
  assert.equal(/\b(?:INSERT|UPDATE|DELETE)\b/.test(evolution.sql),false);
  for(const sql of [evolution.sql.replaceAll('15000000','16000000'),evolution.sql+'DROP TABLE croupier_studio.gpu_reservations;',evolution.sql.replaceAll('moving_speech_bindings_budget_limit_micro_usd_check','wrong_check')]){
    await writeFile(join(directory,evolution.file),sql);
    await assert.rejects(loadStudioMigrations({directory}),refusal('studio_migration_invalid_source'));
  }
});

test('015 is required for readiness and preserves historical proofs without accepting unledgered widening',async()=>{
  const pool=await installed(),complete=pool.snapshot();pool.change(remove015);
  const old=pool.snapshot().ledger,plan=await planStudioMigrations({pool});
  assert.deepEqual(plan.toApply.map(row=>row.version),['015','017','023']);assert.deepEqual(plan.optionalPending.map(row=>row.version),['016','018','019','020','021','022','025','026','027','028']);
  assert.equal(isStudioMigrationPlanReady(plan),false);
  const mislabeled=copy(plan);mislabeled.toApply=[];mislabeled.pending=[];mislabeled.optionalPending=[{version:'015'}];
  assert.equal(isStudioMigrationPlanReady(mislabeled),false,'caller cannot relabel required015 as optional');
  const readiness=await checkMigrationReadiness({pool});
  assert.equal(readiness.ready,false);assert.equal(readiness.exitCode,1);
  assert.deepEqual(readiness.pending,['015','017','023']);assert.deepEqual(readiness.optionalPending,['016','018','019','020','021','022','025','026','027','028']);
  const applied=await applyStudioMigrations({pool,expectedTarget:target,confirm:true});
  assert.deepEqual(applied.appliedNow,['015','016','017','018','019','020','021','022','023','025','026','027','028']);assert.equal(isStudioMigrationPlanReady(applied),true);
  const ready=await checkMigrationReadiness({pool});assert.equal(ready.ready,true);assert.equal(ready.exitCode,0);
  assert.deepEqual(pool.snapshot().ledger.slice(0,old.length),old);
  assert.deepEqual(pool.snapshot().ledger,complete.ledger);
  for(const check of capacityChecks(40000000)) {
    const broken=await installed();broken.change(remove017);broken.change(state=>{
      state.constraints.find(row=>row.table_name===check.table_name&&row.name===check.name).definition=check.definition.replaceAll('40000000','40000001');
    });
    await assert.rejects(planStudioMigrations({pool:broken}),refusal('studio_migration_structure_mismatch'));
  }
  const unledgered=await installed();unledgered.change(remove016);unledgered.change(remove017);unledgered.change(state=>{state.ledger.pop();});
  await assert.rejects(planStudioMigrations({pool:unledgered}),refusal('studio_migration_structure_mismatch'));
  const altered=await installed();altered.change(state=>{
    state.constraints.find(row=>row.table_name==='moving_speech_budget_amendments'&&row.kind==='p').definition='changed unrelated constraint';
  });
  await assert.rejects(planStudioMigrations({pool:altered}),refusal('studio_migration_structure_mismatch'));
});

test('015 source changes only the three reviewed capacities and never grants or rewrites budget',async t=>{
  const migrations=await loadStudioMigrations(),evolution=migrations.find(row=>row.version==='015');
  const directory=await mkdtemp(join(tmpdir(),'croupier-moving-capacity-source-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  for(const migration of migrations)await copyFile(new URL('../../ops/neon-studio/'+migration.file,import.meta.url),join(directory,migration.file));
  assert.equal(evolution.deploymentOptional,undefined);
  assert.equal(/\b(?:INSERT|UPDATE|DELETE|GRANT)\b/.test(evolution.sql),false);
  for(const sql of [evolution.sql.replaceAll('40000000','40000001'),evolution.sql+'DELETE FROM croupier_studio.gpu_reservations;',
    evolution.sql.replaceAll('moving_speech_budget_amendments_previous_limit_micro_usd_check','wrong_check'),
    evolution.sql.replace(/ALTER TABLE[^;]+;/,'')]) {
    await writeFile(join(directory,evolution.file),sql);
    await assert.rejects(loadStudioMigrations({directory}),refusal('studio_migration_invalid_source'));
  }
});

test('017 is required for readiness and preserves every013/014/015 proof at exactly45USD',async()=>{
  const pool=await installed(),complete=pool.snapshot();pool.change(remove017);
  const old=pool.snapshot().ledger,plan=await planStudioMigrations({pool});
  assert.equal(isStudioMigrationPlanReady(plan),false);assert.deepEqual(plan.toApply.map(row=>row.version),['017','023']);
  assert.deepEqual(plan.optionalPending.map(row=>row.version),['018','019','020','021','022','025','026','027','028']);
  const mislabeled=copy(plan);mislabeled.toApply=[];mislabeled.pending=[];mislabeled.optionalPending=[{version:'017'}];
  assert.equal(isStudioMigrationPlanReady(mislabeled),false,'caller cannot relabel required017 as optional');
  const before=await checkMigrationReadiness({pool});
  assert.equal(before.ready,false);assert.equal(before.exitCode,1);assert.deepEqual(before.pending,['017','023']);assert.deepEqual(before.optionalPending,['018','019','020','021','022','025','026','027','028']);
  const applied=await applyStudioMigrations({pool,expectedTarget:target,confirm:true});
  assert.deepEqual(applied.appliedNow,['017','018','019','020','021','022','023','025','026','027','028']);assert.equal(isStudioMigrationPlanReady(applied),true);
  assert.deepEqual(pool.snapshot().ledger.slice(0,old.length),old);
  assert.deepEqual(pool.snapshot().ledger,complete.ledger);
  for(const check of capacityChecks(45000000)){
    const broken=await installed();broken.change(state=>{
      state.constraints.find(row=>row.table_name===check.table_name&&row.name===check.name).definition=check.definition.replaceAll('45000000','45000001');
    });
    await assert.rejects(planStudioMigrations({pool:broken}),refusal('studio_migration_structure_mismatch'));
  }
  const unledgered=await installed();unledgered.change(state=>{remove018(state);state.ledger=state.ledger.filter(row=>row.version!=='017');});
  await assert.rejects(planStudioMigrations({pool:unledgered}),refusal('studio_migration_structure_mismatch'));
  const changedProof=await installed();changedProof.change(state=>{state.ledger.find(row=>row.version==='015').structure_checksum='f'.repeat(64);});
  await assert.rejects(planStudioMigrations({pool:changedProof}),refusal('studio_migration_structure_mismatch'));
});

test('the ledger version planner permits actual optional016 before installed017, but no required gap',async()=>{
  const migrations=await loadStudioMigrations(),installed=migrations.filter(row=>row.version!=='016'),versions=installed.map(row=>row.version);
  const optional=migrations.find(row=>row.version==='016');
  assert.equal(optional.deploymentOptional,true);
  const plan=planStudioMigrationVersions(migrations,versions);
  assert.deepEqual(plan.installed,installed,'installed sources and checksums are preserved');
  assert.deepEqual(plan.toApply,[optional],'the actual optional migration remains explicitly pending');
  assert.throws(()=>planStudioMigrationVersions(migrations.map(row=>row.version==='016'?{...row,deploymentOptional:false}:row),versions),refusal('studio_migration_ambiguous_ledger'));
  assert.throws(()=>planStudioMigrationVersions(migrations,versions.filter(version=>version!=='015')),refusal('studio_migration_ambiguous_ledger'));
});

test('017 SQL only raises the three reviewed capacities to45USD without modifying historical data',async t=>{
  const migrations=await loadStudioMigrations(),evolution=migrations.find(row=>row.version==='017');
  assert.equal(evolution.deploymentOptional,undefined);
  assert.equal(evolution.checksum,'116e00730d93dd0605e73f162f0e7d7487fb6b2fdd2e98be87b360cb2561532b');
  assert.equal(/\b(?:INSERT|UPDATE|DELETE|GRANT)\b/.test(evolution.sql),false);
  const directory=await mkdtemp(join(tmpdir(),'croupier-moving-45-source-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  for(const migration of migrations)await copyFile(new URL('../../ops/neon-studio/'+migration.file,import.meta.url),join(directory,migration.file));
  for(const sql of [evolution.sql.replaceAll('45000000','45000001'),evolution.sql+'DELETE FROM croupier_studio.gpu_reservations;',
    evolution.sql.replaceAll('moving_speech_budget_amendments_previous_limit_micro_usd_check','wrong_check'),evolution.sql.replace(/ALTER TABLE[^;]+;/,'')]){
    await writeFile(join(directory,evolution.file),sql);
    await assert.rejects(loadStudioMigrations({directory}),refusal('studio_migration_invalid_source'));
  }
});


test('016 is deployment-optional, preserves required readiness and retains installed structure proofs',async()=>{
  const pool=await installed(),complete=pool.snapshot();pool.change(remove016);
  const before=pool.snapshot().ledger,plan=await planStudioMigrations({pool});
  assert.equal(isStudioMigrationPlanReady(plan),true);assert.deepEqual(plan.toApply,[]);
  assert.deepEqual(plan.optionalPending.map(row=>row.version),['016']);
  const readiness=await checkMigrationReadiness({pool});
  assert.equal(readiness.ready,true);assert.deepEqual(readiness.optionalPending,['016']);
  const applied=await applyStudioMigrations({pool,expectedTarget:target,confirm:true});
  assert.deepEqual(applied.appliedNow,['016']);
  assert.deepEqual(pool.snapshot().ledger.filter(row=>row.version!=='016'),before);
  assert.deepEqual(pool.snapshot(),complete);
  pool.change(state=>state.columns.find(row=>row.table_name==='moving_drift_control').type='integer');
  await assert.rejects(planStudioMigrations({pool}),refusal('studio_migration_structure_mismatch'));
});

test('deferOptional can install017 before016 without changing existing source or structure proofs',async()=>{
  const pool=await fixture(),migrations=await loadStudioMigrations();
  const deferred=await applyStudioMigrations({pool,expectedTarget:target,confirm:true,deferOptional:['016']});
  assert.deepEqual(deferred.appliedNow,migrations.filter(row=>row.version!=='016').map(row=>row.version));
  assert.deepEqual(deferred.optionalPending.map(row=>row.version),['016']);
  assert.equal(isStudioMigrationPlanReady(deferred),true);
  const before=pool.snapshot().ledger,plan=await planStudioMigrations({pool});
  assert.deepEqual(plan.applied.map(row=>row.version),before.map(row=>row.version));
  assert.deepEqual(plan.toApply,[]);assert.deepEqual(plan.optionalPending.map(row=>row.version),['016']);
  const applied=await applyStudioMigrations({pool,expectedTarget:target,confirm:true});
  assert.deepEqual(applied.appliedNow,['016']);assert.deepEqual(applied.optionalPending,[]);
  assert.deepEqual(pool.snapshot().ledger.filter(row=>row.version!=='016'),before);
  assert.equal(isStudioMigrationPlanReady(applied),true);
  assert.deepEqual((await applyStudioMigrations({pool,expectedTarget:target,confirm:true})).appliedNow,[]);
});

test('required017 cannot be deferred alone or together with optional016',async()=>{
  for(const deferOptional of [['017'],['016','017']]){
    const pool=await fixture();
    await assert.rejects(applyStudioMigrations({pool,expectedTarget:target,confirm:true,deferOptional}),
      error=>refusal('studio_migration_invalid_defer_optional')(error)&&error.statusCode===422);
    assert.equal(pool.connects,0);assert.deepEqual(pool.calls,[]);assert.deepEqual(pool.snapshot().ledger,[]);
  }
});

test('invalid deferOptional arguments are rejected before any transaction or database connection',async()=>{
  for(const deferOptional of [null,{},'016',[16],['999'],['015'],['016','016'],['016','015']]){
    const pool=await fixture();
    await assert.rejects(applyStudioMigrations({pool,expectedTarget:target,confirm:true,deferOptional}),error=>refusal('studio_migration_invalid_defer_optional')(error)&&error.statusCode===422);
    assert.equal(pool.connects,0);assert.deepEqual(pool.calls,[]);assert.deepEqual(pool.snapshot().ledger,[]);
  }
});

test('020 is optional, preserves previous proofs and rejects unledgered or altered branding limits',async()=>{
  const pool=await installed(),complete=pool.snapshot();pool.change(remove020);
  const old=pool.snapshot().ledger,plan=await planStudioMigrations({pool});
  assert.equal(isStudioMigrationPlanReady(plan),false);assert.deepEqual(plan.toApply.map(row=>row.version),['023']);
  assert.deepEqual(plan.optionalPending.map(row=>row.version),['020','021','022','025','026','027','028']);
  assert.equal((await checkMigrationReadiness({pool})).ready,false);
  const applied=await applyStudioMigrations({pool,expectedTarget:target,confirm:true});
  assert.deepEqual(applied.appliedNow,['020','021','022','023','025','026','027','028']);assert.deepEqual(pool.snapshot().ledger.slice(0,-8),old);
  assert.deepEqual(pool.snapshot(),complete);
  for(const edit of [state=>{state.ledger=state.ledger.filter(row=>row.version!=='020');},state=>{setBranding(state,32769);},state=>{
    state.constraints.find(row=>row.name==='operator_packages_branding_check').validated=false;
  },state=>{state.ledger.find(row=>row.version==='005').structure_checksum='f'.repeat(64);}]) {
    const broken=await installed();broken.change(edit);
    await assert.rejects(planStudioMigrations({pool:broken}),error=>error.code==='studio_migration_structure_mismatch'||error.code==='studio_migration_unexpected_structure');
  }
});

test('020 may be explicitly deferred and its exact source cannot mutate data or widen other checks',async t=>{
  // 026 raises 020's CHECKs and needs 020, so it waits with it.
  const pool=await fixture(),deferred=await applyStudioMigrations({pool,expectedTarget:target,confirm:true,deferOptional:['020','026']});
  assert.equal(isStudioMigrationPlanReady(deferred),true);assert.deepEqual(deferred.optionalPending.map(row=>row.version),['020','026']);
  assert.equal(pool.calls.some(row=>row.marker==='ddl-020'),false);
  const migrations=await loadStudioMigrations(),evolution=migrations.find(row=>row.version==='020');
  assert.equal(evolution.deploymentOptional,true);assert.equal(evolution.checksum,EXTENDED_PRESENTATION_STORAGE_CHECKSUM);
  assert.deepEqual(evolution.tables,[]);assert.deepEqual(evolution.indexes,[]);
  const directory=await mkdtemp(join(tmpdir(),'croupier-extended-source-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  for(const migration of migrations)await copyFile(new URL('../../ops/neon-studio/'+migration.file,import.meta.url),join(directory,migration.file));
  for(const sql of [evolution.sql.replaceAll('32768','32769'),evolution.sql+'DELETE FROM croupier_studio.operator_packages;',
    evolution.sql.replaceAll('operator_packages_branding_check','wrong_check'),evolution.sql.replace(/ALTER TABLE[^;]+;/,'')]) {
    await writeFile(join(directory,evolution.file),sql);
    await assert.rejects(loadStudioMigrations({directory}),refusal('studio_migration_invalid_source'));
  }
});

test('021 is optional, creates only the three reviewed material tables and preserves every earlier proof',async t=>{
  const pool=await installed(),complete=pool.snapshot();pool.change(remove021);
  const old=pool.snapshot().ledger,plan=await planStudioMigrations({pool});
  assert.equal(isStudioMigrationPlanReady(plan),true,'tolerant code: missing 021 never blocks readiness');
  assert.deepEqual(plan.toApply,[]);assert.deepEqual(plan.optionalPending.map(row=>row.version),['021','022','028']);
  assert.equal((await checkMigrationReadiness({pool})).ready,true);
  const applied=await applyStudioMigrations({pool,expectedTarget:target,confirm:true});
  assert.deepEqual(applied.appliedNow,['021','022','028']);assert.deepEqual(pool.snapshot().ledger.filter(row=>!['021','022','028'].includes(row.version)),old);
  assert.deepEqual(pool.snapshot(),complete);
  const unledgered=await installed();unledgered.change(state=>{state.ledger=state.ledger.filter(row=>row.version!=='021');});
  await assert.rejects(planStudioMigrations({pool:unledgered}),refusal('studio_migration_unexpected_structure'));
  const deferredPool=await fixture(),deferred=await applyStudioMigrations({pool:deferredPool,expectedTarget:target,confirm:true,deferOptional:['021','022','028']});
  assert.equal(isStudioMigrationPlanReady(deferred),true);assert.deepEqual(deferred.optionalPending.map(row=>row.version),['021','022','028']);
  assert.equal(deferredPool.calls.some(row=>row.marker==='ddl-021'),false);
  const migrations=await loadStudioMigrations(),material=migrations.find(row=>row.version==='021');
  assert.equal(material.deploymentOptional,true);
  assert.deepEqual(material.tables,['operator_materials','operator_material_policies','operator_ai_attempts']);
  assert.deepEqual(material.indexes,['operator_materials_time_idx','operator_ai_attempts_day_idx']);
  assert.equal(/\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|GRANT)\b/.test(material.sql.replace(/--[^\n]*/g,'')),false);
  const directory=await mkdtemp(join(tmpdir(),'croupier-material-source-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  for(const migration of migrations)await copyFile(new URL('../../ops/neon-studio/'+migration.file,import.meta.url),join(directory,migration.file));
  for(const sql of [material.sql+'DELETE FROM croupier_studio.operator_packages;',material.sql+'ALTER TABLE croupier_studio.operator_packages DROP COLUMN branding;',
    material.sql.replace('CREATE INDEX operator_ai_attempts_day_idx','CREATE INDEX unreviewed_idx'),material.sql.replace(/CREATE TABLE croupier_studio\.operator_ai_attempts[^;]+;/,''),
    material.sql.replace('REFERENCES croupier_studio.operators','REFERENCES croupier_game.players')]) {
    await writeFile(join(directory,material.file),sql);
    await assert.rejects(loadStudioMigrations({directory}),refusal('studio_migration_invalid_source'));
  }
});

// --only/--skip: the operator approves an exact list; nothing else may run.
async function optionalGap() {
  const pool=await installed();pool.change(state=>{remove016(state);remove018(state);});
  await applyStudioMigrations({pool,expectedTarget:target,confirm:true,deferOptional:['016','018','019','021','022','027','028']});pool.calls.length=0;
  return pool;
}
const pendingOf=async pool=>(await planStudioMigrations({pool})).optionalPending.map(row=>row.version);

test('022 is optional, widens only the journal action CHECK and preserves 006\'s proof',async t=>{
  const pool=await installed(),complete=pool.snapshot();pool.change(remove022);
  const old=pool.snapshot().ledger,plan=await planStudioMigrations({pool});
  assert.equal(isStudioMigrationPlanReady(plan),true,'tolerant code: missing 022 never blocks readiness');
  assert.deepEqual(plan.toApply,[]);assert.deepEqual(plan.optionalPending.map(row=>row.version),['022','028']);
  const applied=await applyStudioMigrations({pool,expectedTarget:target,confirm:true});
  assert.deepEqual(applied.appliedNow,['022','028']);assert.deepEqual(pool.snapshot().ledger.filter(row=>!['022','028'].includes(row.version)),old);
  assert.deepEqual(pool.snapshot(),complete);
  // Ett vidgat CHECK utan ledgerrad, eller en annan lista med raden, bryter strukturbeviset.
  for(const edit of [state=>{state.ledger=state.ledger.filter(row=>row.version!=='022');},state=>{setAudit(state,[...OPERATOR_AUDIT_ACTIONS,'room.other']);}]) {
    const broken=await installed();broken.change(edit);
    await assert.rejects(planStudioMigrations({pool:broken}),refusal('studio_migration_structure_mismatch'));
  }
  const migrations=await loadStudioMigrations(),journal=migrations.find(row=>row.version==='022');
  assert.equal(journal.deploymentOptional,true);assert.deepEqual([journal.tables,journal.indexes,journal.fingerprintTables],[[],[],['operator_audit_events']]);
  const directory=await mkdtemp(join(tmpdir(),'croupier-journal-source-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  for(const migration of migrations)await copyFile(new URL('../../ops/neon-studio/'+migration.file,import.meta.url),join(directory,migration.file));
  // Den sista åtgärden i listan följs av '));: en extra åtgärd läggs till där.
  for(const sql of [journal.sql+'DELETE FROM croupier_studio.operator_audit_events;',journal.sql.replace("'))","','team.delete'))"),
    journal.sql.replace('operator_audit_events DROP','operator_packages DROP')]) {
    assert.notEqual(sql,journal.sql);
    await writeFile(join(directory,journal.file),sql);
    await assert.rejects(loadStudioMigrations({directory}),refusal('studio_migration_invalid_source'));
  }
});

test('023 is required, adds only operator_packages.rooms with its CHECK and keeps the 005/020 proofs',async t=>{
  const pool=await installed(),complete=pool.snapshot();pool.change(remove023);
  const old=pool.snapshot().ledger,plan=await planStudioMigrations({pool});
  assert.equal(isStudioMigrationPlanReady(plan),false,'package-only readers require Studio 023');
  assert.deepEqual(plan.toApply.map(row=>row.version),['023']);assert.deepEqual(plan.optionalPending.map(row=>row.version),['025','026','027','028']);
  const applied=await applyStudioMigrations({pool,expectedTarget:target,confirm:true});
  assert.deepEqual(applied.appliedNow,['023','025','026','027','028']);assert.deepEqual(pool.snapshot().ledger.slice(0,-5),old);
  assert.deepEqual(pool.snapshot(),complete);
  // 020 after 023 directly against the runner fails its structure proof and rolls back (as 019 without 018).
  const late=await fixture();await applyStudioMigrations({pool:late,expectedTarget:target,confirm:true,deferOptional:['020','026']});
  const lateBefore=late.snapshot();
  await assert.rejects(applyStudioMigrations({pool:late,expectedTarget:target,confirm:true}),refusal('studio_migration_structure_mismatch'));
  assert.deepEqual(late.snapshot(),lateBefore);
  // The column without its ledger row, or another column or CHECK with it, breaks the proof.
  for(const edit of [state=>{remove028(state);remove027(state);remove026(state);remove025(state);state.ledger=state.ledger.filter(row=>row.version!=='023');},
    state=>{state.constraints.find(row=>row.name==='operator_packages_rooms_check').definition=roomsCheck.replace(`<= ${PACKAGE_ROOMS_MAX_TEXT}`,'<= 16000');},
    state=>{state.columns.find(row=>row.name==='rooms').not_null=true;},state=>{state.columns.find(row=>row.name==='rooms').type='jsonb';}]) {
    const broken=await installed();broken.change(edit);
    await assert.rejects(planStudioMigrations({pool:broken}),refusal('studio_migration_structure_mismatch'));
  }
  // Jakob's step while 021 and 022 still wait: --apply --only 023 --skip 021,022. 020 shares
  // operator_packages with 023 and can never be skipped under it.
  const waiting=await installed();waiting.change(state=>{remove021(state);remove023(state);});
  const only=await checkMigrationReadiness({pool:waiting,apply:true,confirm:true,only:['023'],skip:['021','022']});
  assert.equal(only.exitCode,0);assert.deepEqual(only.appliedNow,['023']);assert.deepEqual(only.optionalPending,['021','022','025','026','027','028']);
  const gap=await installed();gap.change(remove020);
  assert.equal((await checkMigrationReadiness({pool:gap,apply:true,confirm:true,only:['023'],skip:['020','021','022']})).code,'migration_check_skip_conflict');
  const migrations=await loadStudioMigrations(),rooms=migrations.find(row=>row.version==='023');
  assert.notEqual(rooms.deploymentOptional,true);assert.deepEqual([rooms.tables,rooms.indexes,rooms.fingerprintTables],[[],[],['operator_packages']]);
  const directory=await mkdtemp(join(tmpdir(),'croupier-package-rooms-source-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  for(const migration of migrations)await copyFile(new URL('../../ops/neon-studio/'+migration.file,import.meta.url),join(directory,migration.file));
  for(const sql of [rooms.sql+'UPDATE croupier_studio.operator_packages SET rooms=tables;',rooms.sql.replace('rooms text','rooms jsonb'),
    rooms.sql.replace(String(PACKAGE_ROOMS_MAX_TEXT),'16000'),rooms.sql.replace('rooms IS NULL OR ',''),rooms.sql.replace('operator_packages ADD','operator_branding_drafts ADD')]) {
    assert.notEqual(sql,rooms.sql);
    await writeFile(join(directory,rooms.file),sql);
    await assert.rejects(loadStudioMigrations({directory}),refusal('studio_migration_invalid_source'));
  }
});

test('026 is optional, raises only 020\'s two branding CHECKs to 131072 and keeps the 005/007/020/023 proofs',async t=>{
  const pool=await installed(),complete=pool.snapshot();pool.change(remove026);
  const old=pool.snapshot().ledger,plan=await planStudioMigrations({pool});
  assert.equal(isStudioMigrationPlanReady(plan),true,'tolerant code: missing 026 never blocks readiness');
  assert.deepEqual(plan.toApply,[]);assert.deepEqual(plan.optionalPending.map(row=>row.version),['026']);
  const ready=await checkMigrationReadiness({pool});
  assert.equal(ready.ready,true);assert.deepEqual(ready.optionalPending,['026']);
  // Jakob's step: --apply --only 026 (CROUPIER_MIGRATION_CONFIRM=apply-pending, the migrator's URL).
  const only=await checkMigrationReadiness({pool,apply:true,confirm:true,only:['026']});
  assert.equal(only.exitCode,0);assert.deepEqual(only.appliedNow,['026']);assert.deepEqual(only.optionalPending,[]);
  assert.deepEqual(pool.snapshot().ledger.filter(row=>row.version!=='026'),old);assert.deepEqual(pool.snapshot(),complete);
  assert.equal(pool.snapshot().ledger.find(row=>row.version==='026').checksum,LARGE_PRESENTATION_STORAGE_CHECKSUM);
  assert.ok(pool.snapshot().constraints.filter(row=>row.name.endsWith('_branding_check')).every(row=>row.definition===presentationBrandingCheck(131072)));
  // While 021 and 022 still wait: --apply --only 026 --skip 021,022 (they share no table with 026).
  const waiting=await installed();waiting.change(state=>{remove021(state);remove026(state);});
  const skipped=await checkMigrationReadiness({pool:waiting,apply:true,confirm:true,only:['026'],skip:['021','022']});
  assert.equal(skipped.exitCode,0);assert.deepEqual(skipped.appliedNow,['026']);assert.deepEqual(skipped.optionalPending,['021','022','028']);
  // A raised CHECK without its ledger row, another bound with it, a lowered one, or a changed 023 proof is refused.
  for(const edit of [state=>{state.ledger=state.ledger.filter(row=>row.version!=='026');},state=>{setBranding(state,131073);},
    state=>{setBranding(state,32768);},state=>{state.ledger.find(row=>row.version==='023').structure_checksum='f'.repeat(64);},
    state=>{state.constraints.find(row=>row.name==='operator_branding_drafts_branding_check').validated=false;}]) {
    const broken=await installed();broken.change(edit);
    await assert.rejects(planStudioMigrations({pool:broken}),error=>['studio_migration_structure_mismatch','studio_migration_unexpected_structure'].includes(error.code));
  }
  // 026 needs 020: over a deferred 020 the runner refuses and rolls everything back.
  const early=await fixture();
  await assert.rejects(applyStudioMigrations({pool:early,expectedTarget:target,confirm:true,deferOptional:['020']}),refusal('studio_migration_structure_mismatch'));
  assert.equal(early.snapshot().present,false);
  const migrations=await loadStudioMigrations(),large=migrations.find(row=>row.version==='026');
  assert.equal(large.deploymentOptional,true);assert.equal(large.checksum,LARGE_PRESENTATION_STORAGE_CHECKSUM);
  assert.deepEqual([large.tables,large.indexes,large.fingerprintTables],[[],[],['operator_packages','operator_branding_drafts']]);
  const directory=await mkdtemp(join(tmpdir(),'croupier-package-limit-source-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  for(const migration of migrations)await copyFile(new URL('../../ops/neon-studio/'+migration.file,import.meta.url),join(directory,migration.file));
  for(const sql of [large.sql.replaceAll('131072','131073'),large.sql.replaceAll('131072','32768'),large.sql+'DELETE FROM croupier_studio.operator_packages;',
    large.sql.replaceAll('operator_packages_branding_check','wrong_check'),large.sql.replace(/ALTER TABLE[^;]+;/,''),
    large.sql+'ALTER TABLE croupier_studio.operator_packages DROP CONSTRAINT operator_packages_rooms_check;']) {
    assert.notEqual(sql,large.sql);
    await writeFile(join(directory,large.file),sql);
    await assert.rejects(loadStudioMigrations({directory}),refusal('studio_migration_invalid_source'));
  }
});

test('027 is optional, raises only the daily CHECK to 80 USD and the reservation CHECK to 18 USD and keeps the 002/011/018/019 proofs',async t=>{
  const pool=await installed(),complete=pool.snapshot();pool.change(remove027);
  const old=pool.snapshot().ledger,plan=await planStudioMigrations({pool});
  assert.equal(isStudioMigrationPlanReady(plan),true,'tolerant code: missing 027 never blocks readiness');
  assert.deepEqual(plan.toApply,[]);assert.deepEqual(plan.optionalPending.map(row=>row.version),['027']);
  // Jakob's step after merge and deploy: --apply --only 027 (CROUPIER_MIGRATION_CONFIRM=apply-pending, the migrator's URL).
  const only=await checkMigrationReadiness({pool,apply:true,confirm:true,only:['027']});
  assert.equal(only.exitCode,0);assert.deepEqual(only.appliedNow,['027']);assert.deepEqual(only.optionalPending,[]);
  assert.deepEqual(pool.snapshot().ledger.filter(row=>row.version!=='027'),old);assert.deepEqual(pool.snapshot(),complete);
  const definitions=pool.snapshot().constraints.filter(row=>[budgetCheck(0).name,reservationCheck(0).name].includes(row.name)).map(row=>row.definition);
  assert.deepEqual(definitions,[budgetCheck(80000000).definition,reservationCheck(18000000).definition]);
  // Raised CHECKs without the ledger row, another bound, a lowered one or a changed 019 proof are refused.
  for(const edit of [state=>{state.ledger=state.ledger.filter(row=>row.version!=='027');},state=>{setReservation(state,18000001);},
    state=>{setDaily(state,80000001);},state=>{setDaily(state,60000000);},state=>{setReservation(state,10000000);},
    state=>{state.ledger.find(row=>row.version==='019').structure_checksum='f'.repeat(64);}]) {
    const broken=await installed();broken.change(edit);
    await assert.rejects(planStudioMigrations({pool:broken}),refusal('studio_migration_structure_mismatch'));
  }
  // Like 025/026, a ledgered 027 over a missing required 023 is an ambiguous ledger, not a pending 023.
  const stale=await installed();stale.change(state=>{remove026(state);remove025(state);state.ledger=state.ledger.filter(row=>row.version!=='023');});
  await assert.rejects(planStudioMigrations({pool:stale}),refusal('studio_migration_ambiguous_ledger'));
  stale.change(remove023);
  assert.deepEqual((await planStudioMigrations({pool:stale})).pending.map(row=>row.version),['023']);
  // 027 needs 019: --only 027 over a pending 019 refuses, and the runner fails closed without it.
  const gap=await installed();gap.change(state=>{remove016(state);remove018(state);});
  await applyStudioMigrations({pool:gap,expectedTarget:target,confirm:true,deferOptional:['016','018','019','021','022','027','028']});
  const gapBefore=gap.snapshot();
  for(const [skip,code] of [[[],'migration_check_selection_order'],[['016','018','019','021','022'],'migration_check_skip_conflict']]){
    const refused=await checkMigrationReadiness({pool:gap,apply:true,confirm:true,only:['027'],skip});
    assert.equal(refused.exitCode,2);assert.equal(refused.code,code);
  }
  await assert.rejects(applyStudioMigrations({pool:gap,expectedTarget:target,confirm:true,deferOptional:['016','018','019','021','022','028'],expectedVersions:['027']}),
    refusal('studio_migration_structure_mismatch'));
  assert.deepEqual(gap.snapshot(),gapBefore);
  const migrations=await loadStudioMigrations(),lift=migrations.find(row=>row.version==='027');
  assert.equal(lift.deploymentOptional,true);
  assert.deepEqual([lift.tables,lift.indexes,lift.fingerprintTables],[[],[],['gpu_budget_policies','gpu_reservations']]);
  const directory=await mkdtemp(join(tmpdir(),'croupier-speech-budget-source-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  for(const migration of migrations)await copyFile(new URL('../../ops/neon-studio/'+migration.file,import.meta.url),join(directory,migration.file));
  for(const sql of [lift.sql.replaceAll('80000000','80000001'),lift.sql.replaceAll('18000000','18000001'),lift.sql+'UPDATE croupier_studio.gpu_budget_policies SET daily_budget_micro_usd=80000000;',
    lift.sql.replaceAll('gpu_reservations_reserved_micro_usd_check','wrong_check'),lift.sql.replace(/ALTER TABLE[^;]+;/,'')]) {
    assert.notEqual(sql,lift.sql);
    await writeFile(join(directory,lift.file),sql);
    await assert.rejects(loadStudioMigrations({directory}),refusal('studio_migration_invalid_source'));
  }
});

test('--only applies exactly the named pending version and leaves the rest pending',async()=>{
  const pool=await optionalGap(),before=pool.snapshot().ledger,printed=[];
  assert.deepEqual(await pendingOf(pool),['016','018','019','021','022','027','028']);
  const result=await checkMigrationReadiness({pool,apply:true,confirm:true,only:['016'],onPlan:list=>printed.push(list)});
  assert.equal(result.exitCode,0);assert.deepEqual(printed,[['016']]);
  assert.deepEqual(result.selected,['016']);assert.deepEqual(result.appliedNow,['016']);
  assert.deepEqual(result.optionalPending,['018','019','021','022','027','028']);
  assert.deepEqual(pool.snapshot().ledger.map(row=>row.version),[...before.map(row=>row.version),'016'].sort());
  assert.equal(pool.calls.some(row=>['ddl-018','ddl-019','ddl-020','ddl-021'].includes(row.marker)),false);
});

test('--only with explicit --skip of an independent earlier version applies only the selection',async()=>{
  const pool=await optionalGap();
  const result=await checkMigrationReadiness({pool,apply:true,confirm:true,only:['019','018'],skip:['016']});
  assert.equal(result.exitCode,0);assert.deepEqual(result.appliedNow,['018','019']);
  assert.deepEqual(result.optionalPending,['016','021','022','027','028']);assert.equal(pool.calls.some(row=>row.marker==='ddl-016'),false);
});

test('--only refuses unknown, already applied, order breaks and conflicting skips without writing',async()=>{
  for(const [only,skip,code] of [
    [['999'],undefined,'migration_check_selection_unknown'],
    [['015'],undefined,'migration_check_selection_not_pending'],
    [['019'],undefined,'migration_check_selection_order'],
    [['021'],['016'],'migration_check_selection_order'],
    [['019'],['016','018'],'migration_check_skip_conflict'],
    [['016'],['018'],'migration_check_skip_invalid'],
    [['016','016'],undefined,'migration_check_selection_invalid'],
    [['018'],['018'],'migration_check_selection_invalid'],
  ]) {
    const pool=await optionalGap(),before=pool.snapshot();let printed=false;
    const result=await checkMigrationReadiness({pool,apply:true,confirm:true,only,skip,onPlan:()=>{printed=true;}});
    assert.equal(result.exitCode,2,code);assert.equal(result.code,code);assert.equal(printed,false);assert.ok(Array.isArray(result.versions));
    assert.deepEqual(pool.snapshot(),before);assert.equal(pool.calls.some(row=>row.marker==='lock'),false);
  }
});

test('--only without --apply only previews the selection',async()=>{
  const pool=await optionalGap(),before=pool.snapshot();
  const result=await checkMigrationReadiness({pool,only:['016','018'],skip:[]});
  assert.equal(result.exitCode,0);assert.deepEqual(result.selected,['016','018']);assert.equal(result.appliedNow,undefined);
  assert.deepEqual(pool.snapshot(),before);assert.equal(pool.calls.some(row=>row.marker==='lock'),false);
});

test('plain --apply prints and applies exactly the full pending list',async()=>{
  const pool=await optionalGap(),printed=[];
  const result=await checkMigrationReadiness({pool,apply:true,confirm:true,onPlan:list=>printed.push(list)});
  assert.deepEqual(printed,[['016','018','019','021','022','027','028']]);assert.deepEqual(result.appliedNow,['016','018','019','021','022','027','028']);
  assert.deepEqual(result.optionalPending,[]);assert.equal(result.ready,true);
});

test('the runner refuses a pending set that differs from the approved list under its lock',async()=>{
  for(const expectedVersions of [['016'],['016','018','019'],['018','016','019'],[]]){
    const pool=await optionalGap(),before=pool.snapshot();
    await assert.rejects(applyStudioMigrations({pool,expectedTarget:target,confirm:true,expectedVersions}),refusal('studio_migration_selection_mismatch'));
    assert.deepEqual(pool.snapshot(),before);assert.equal(pool.calls.some(row=>row.marker?.startsWith('ddl-')),false);
  }
  for(const expectedVersions of [null,'016',['999'],['016','016'],[16]]){
    const pool=await optionalGap();
    await assert.rejects(applyStudioMigrations({pool,expectedTarget:target,confirm:true,expectedVersions}),refusal('studio_migration_invalid_selection'));
  }
});

test('a stale plan is refused under the lock when a selected version was applied after planning',async()=>{
  const pool=await optionalGap();
  const plan=async args=>{
    const planned=await planStudioMigrations(args);
    await applyStudioMigrations({pool,expectedTarget:target,confirm:true,deferOptional:['018','019','021','022','027','028'],expectedVersions:['016']});
    return planned;
  };
  const after=[];
  const result=await checkMigrationReadiness({pool,plan,apply:true,confirm:true,only:['016'],onPlan:()=>{after.push(pool.snapshot());}});
  assert.equal(result.exitCode,2);assert.equal(result.code,'studio_migration_selection_mismatch');
  assert.deepEqual(pool.snapshot(),after[0]);assert.deepEqual(await pendingOf(pool),['018','019','021','022','027','028']);
});

test('a ledger that shrinks after planning makes --only refuse instead of silently deferring the new gap',async()=>{
  const pool=await installed();pool.change(remove020);pool.calls.length=0;
  const plan=async args=>{const planned=await planStudioMigrations(args);pool.change(remove016);return planned;};
  const shrunk=[];
  const result=await checkMigrationReadiness({pool,plan,apply:true,confirm:true,only:['020','023'],skip:['021','022'],onPlan:list=>{shrunk.push(pool.snapshot());assert.deepEqual(list,['020','023']);}});
  assert.equal(result.exitCode,2);assert.equal(result.code,'studio_migration_selection_mismatch');
  assert.deepEqual(pool.snapshot(),shrunk[0]);assert.equal(pool.calls.some(row=>row.marker?.startsWith('ddl-')),false);
  assert.deepEqual(await pendingOf(pool),['016','020','021','022','025','026','027','028']);
});

test('019 without 018 directly against the runner fails its structure proof and rolls back completely',async()=>{
  const pool=await optionalGap(),before=pool.snapshot();
  await assert.rejects(applyStudioMigrations({pool,expectedTarget:target,confirm:true,deferOptional:['016','018','021','022','027','028'],expectedVersions:['019']}),
    refusal('studio_migration_structure_mismatch'));
  assert.equal(pool.calls.some(row=>row.marker==='ddl-019'),true);assert.equal(pool.calls.some(row=>row.marker==='ROLLBACK'),true);
  assert.deepEqual(pool.snapshot(),before);assert.deepEqual(await pendingOf(pool),['016','018','019','021','022','027','028']);
});

test('--apply --only 021 installs exactly 021 when nothing earlier is pending, and refuses an unnamed earlier gap',async()=>{
  const pool=await installed();pool.change(remove021);pool.calls.length=0;
  // 022 kommer efter 021 och väntar kvar som valfri; den installeras aldrig utan att namnges.
  const printed=[],result=await checkMigrationReadiness({pool,apply:true,confirm:true,only:['021'],onPlan:list=>printed.push(list)});
  assert.equal(result.exitCode,0);assert.deepEqual(printed,[['021']]);assert.deepEqual(result.appliedNow,['021']);assert.deepEqual(result.optionalPending,['022','028']);
  assert.equal(pool.calls.some(row=>row.marker==='ddl-022'),false);
  // An earlier pending version must be named with --only or skipped with --skip.
  const gap=await installed();gap.change(remove016);gap.change(remove021);gap.calls.length=0;const before=gap.snapshot();
  const refused=await checkMigrationReadiness({pool:gap,apply:true,confirm:true,only:['021','022']});
  assert.equal(refused.exitCode,2);assert.equal(refused.code,'migration_check_selection_order');assert.deepEqual(gap.snapshot(),before);
  const skipped=await checkMigrationReadiness({pool:gap,apply:true,confirm:true,only:['021'],skip:['016']});
  assert.equal(skipped.exitCode,0);assert.deepEqual(skipped.appliedNow,['021']);assert.deepEqual(skipped.optionalPending,['016','022','028']);
});

test('--apply --only 022 --skip 021 installs exactly 022 and leaves 021 pending',async()=>{
  const pool=await installed();pool.change(remove021);pool.calls.length=0;
  const unnamed=await checkMigrationReadiness({pool,apply:true,confirm:true,only:['022']});
  assert.equal(unnamed.exitCode,2);assert.equal(unnamed.code,'migration_check_selection_order');
  const printed=[],result=await checkMigrationReadiness({pool,apply:true,confirm:true,only:['022'],skip:['021'],onPlan:list=>printed.push(list)});
  assert.equal(result.exitCode,0);assert.deepEqual(printed,[['022']]);assert.deepEqual(result.appliedNow,['022']);assert.deepEqual(result.optionalPending,['021','028']);
  assert.equal(pool.calls.some(row=>row.marker==='ddl-021'),false);
});

test('028 is optional, adds only the two portal tables, their index and two journal actions, and keeps the 006/022 proofs',async t=>{
  const pool=await installed(),complete=pool.snapshot();pool.change(remove028);
  const old=pool.snapshot().ledger,plan=await planStudioMigrations({pool});
  assert.equal(isStudioMigrationPlanReady(plan),true,'tolerant code: missing 028 never blocks readiness');
  assert.deepEqual(plan.toApply,[]);assert.deepEqual(plan.optionalPending.map(row=>row.version),['028']);
  // Jakob's step after "ja 028": --apply --only 028 (CROUPIER_MIGRATION_CONFIRM=apply-pending, the migrator's URL).
  const only=await checkMigrationReadiness({pool,apply:true,confirm:true,only:['028']});
  assert.equal(only.exitCode,0);assert.deepEqual(only.appliedNow,['028']);assert.deepEqual(only.optionalPending,[]);
  assert.deepEqual(pool.snapshot().ledger.filter(row=>row.version!=='028'),old);assert.deepEqual(pool.snapshot(),complete);
  // While 022 still waits, 028 cannot run alone: --only 028 names an earlier gap, and skipping 022 is a conflict.
  const waiting=await installed();waiting.change(remove022);
  for(const [skip,code] of [[[],'migration_check_selection_order'],[['022'],'migration_check_skip_conflict']]){
    const refused=await checkMigrationReadiness({pool:waiting,apply:true,confirm:true,only:['028'],skip});
    assert.equal(refused.exitCode,2);assert.equal(refused.code,code);
  }
  // Deferring 022 leaves 028 pending with it: the database still answers studio_migration_required,
  // never a broken proof, and naming 028 alone is refused before a statement runs.
  waiting.calls.length=0;
  const deferred=await applyStudioMigrations({pool:waiting,expectedTarget:target,confirm:true,deferOptional:['022']});
  assert.deepEqual(deferred.appliedNow,[]);assert.deepEqual(deferred.optionalPending.map(row=>row.version),['022','028']);
  assert.equal(waiting.calls.some(row=>row.marker==='ddl-028'),false);assert.equal(isStudioMigrationPlanReady(await planStudioMigrations({pool:waiting})),true);
  await assert.rejects(applyStudioMigrations({pool:waiting,expectedTarget:target,confirm:true,deferOptional:['022'],expectedVersions:['028']}),refusal('studio_migration_selection_mismatch'));
  assert.equal((await loadStudioMigrations()).find(row=>row.version==='028').requires.join(','),'022');
  // 028 without a ledgered 022 (022 after 028 would narrow the list), the widened CHECK without its
  // ledger row, or another list with it, breaks the proof.
  for(const edit of [state=>{state.ledger=state.ledger.filter(row=>row.version!=='022');},state=>{state.ledger=state.ledger.filter(row=>row.version!=='028');},
    state=>{setAudit(state,OPERATOR_AUDIT_ACTIONS_022);},state=>{setAudit(state,[...OPERATOR_AUDIT_ACTIONS,'table.other']);}]) {
    const broken=await installed();broken.change(edit);
    await assert.rejects(planStudioMigrations({pool:broken}),error=>['studio_migration_structure_mismatch','studio_migration_unexpected_structure'].includes(error.code));
  }
  const migrations=await loadStudioMigrations(),portal=migrations.find(row=>row.version==='028');
  assert.equal(portal.deploymentOptional,true);
  assert.deepEqual([portal.tables,portal.indexes,portal.fingerprintTables],[['operator_table_addresses','operator_portal_settings'],['operator_table_addresses_current_idx'],
    ['operator_table_addresses','operator_portal_settings','operator_audit_events']]);
  const directory=await mkdtemp(join(tmpdir(),'croupier-portal-source-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  for(const migration of migrations)await copyFile(new URL('../../ops/neon-studio/'+migration.file,import.meta.url),join(directory,migration.file));
  for(const sql of [portal.sql+'DELETE FROM croupier_studio.operator_audit_events;',portal.sql.replace("'portal-settings.update'))","'portal-settings.update','team.delete'))"),
    portal.sql.replace(/ALTER TABLE[^;]+;/,''),portal.sql.replace('CREATE TABLE croupier_studio.operator_portal_settings','CREATE TABLE IF NOT EXISTS croupier_studio.operator_portal_settings'),
    portal.sql.replace('operator_table_addresses_current_idx','unreviewed_idx'),portal.sql.replace(/REFERENCES croupier_studio\.operators/g,'REFERENCES croupier_game.players'),
    portal.sql+'GRANT SELECT ON croupier_studio.operator_portal_settings TO PUBLIC;']) {
    assert.notEqual(sql,portal.sql);
    await writeFile(join(directory,portal.file),sql);
    await assert.rejects(loadStudioMigrations({directory}),refusal('studio_migration_invalid_source'));
  }
});
