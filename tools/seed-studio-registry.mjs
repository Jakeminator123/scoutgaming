#!/usr/bin/env node
// Seed the Studio registry's base documents for one scope in a database built from the schema
// rather than from a dump (plan Ren produktion 2.5). The engine (Render) and Studio (Vercel)
// require `project` and `administration` in croupier_studio.documents for
// (CROUPIER_STUDIO_ENVIRONMENT_ID, CROUPIER_STUDIO_WORKSPACE_ID) and stop with
// studio_game_policy_missing before listening; the product itself never seeds them.
// Only missing documents are initialized, through the registry's own initializeDocument:
// project = createEmptyProject(), administration = {} (no lanes or rooms). The engine's saved-policy
// check runs in the same transaction, so a combination the engine would refuse is rolled back.
// Checks product-v1 and the Studio schema exactly as the engine's startup does. --dry-run only
// reads; writing requires --actor. A second run changes nothing. Output holds codes, revisions
// and counts only: never a connection string, scope value, document value or driver message.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { createPostgresStore } from '../services/game/storage/postgres-store.mjs';
import { planStudioMigrations, isStudioMigrationPlanReady } from '../ops/neon-studio/migrations.mjs';
import { createStudioRepository } from '../packages/studio-registry/server/document-repository.mjs';
import * as documentContract from '../packages/studio-registry/server/document-contract.mjs';
import { validateActor, validateStudioScope } from '../packages/studio-registry/server/storage-contract.mjs';
import { createSavedGamePolicy } from '../packages/presentation/server/saved-game-policy.mjs';
import { createEmptyProject } from '../packages/presentation/contracts/studio-model.mjs';
import { migrationDatabaseGuard } from './check-migration-readiness.mjs';

export const SEED_KINDS = Object.freeze(['project', 'administration']);
const VARIABLES = Object.freeze(['CROUPIER_GAME_DATABASE_URL', 'CROUPIER_STUDIO_ENVIRONMENT_ID', 'CROUPIER_STUDIO_WORKSPACE_ID']);
const initialValue = kind => kind === 'project' ? createEmptyProject() : {};
const { createStudioGamePolicy } = createSavedGamePolicy({ documentContract });

export const SEED_STUDIO_REGISTRY_USAGE = `Användning: node tools/seed-studio-registry.mjs [--dry-run] [--actor <namn>] [--env-file <fil>]

Sår registrets grunddokument för ett scope i en databas som byggts från schemat i stället för en dump.
Motorn och Studio kräver dokumenten project och administration i croupier_studio.documents och stoppar
annars med studio_game_policy_missing före lyssning. Bara saknade dokument skapas: project som tomt
projekt, administration som {} (inga spelvägar eller bord). Befintliga dokument ändras aldrig, och en
andra körning ändrar inget.

  --dry-run         läser och visar planen, skriver inget
  --actor <namn>    krävs vid skrivning; står i registrets granskningslogg
  --env-file <fil>  läser de tre variablerna ur filen; samma namn med annat värde i terminalen nekas
  --help            den här texten

Miljö: CROUPIER_GAME_DATABASE_URL (Neon, approllen eller migratorn), CROUPIER_STUDIO_ENVIRONMENT_ID
och CROUPIER_STUDIO_WORKSPACE_ID (exakt som motorns). product-v1 och Studios schema måste vara
installerade. Ett nytt scope i en databas där ett annat scope redan har dokument nekas.
Utdata: koder, revisioner och antal. Exit 0: klart (även inget att göra); 2: nekad körning.`;

const MESSAGES = Object.freeze({
  seed_studio_registry_usage: 'Ogiltiga flaggor. Se node tools/seed-studio-registry.mjs --help.',
  seed_studio_registry_env_file_unreadable: 'Env-filen gick inte att läsa.',
  seed_studio_registry_env_conflict: 'Env-filen och terminalen anger olika värden för samma variabel.',
  seed_studio_registry_actor_required: 'Skrivning kräver --actor <namn>; --dry-run skriver inget.',
  seed_studio_registry_database_required: 'CROUPIER_GAME_DATABASE_URL krävs.',
  seed_studio_registry_host_rejected: 'CROUPIER_GAME_DATABASE_URL måste peka på en Neon-värd.',
  seed_studio_registry_unreachable: 'Databasen gick inte att läsa.',
  seed_studio_registry_product_schema_missing: 'product-v1 saknas eller har ändrats i spelets ledger, inget är skrivet.',
  seed_studio_registry_studio_schema_missing: 'Studios schema är inte komplett (readiness), inget är skrivet.',
  seed_studio_registry_other_scope_present: 'Ett annat scope har redan dokument i databasen och detta scope inga, inget är skrivet.',
  seed_studio_registry_failed: 'Körningen misslyckades, inget är skrivet.',
});
const refuse = code => Object.assign(new Error(code), { code });
const failureLine = error => {
  const code = typeof error?.code === 'string' ? error.code : '';
  if (Object.hasOwn(MESSAGES, code)) return `${code}: ${MESSAGES[code]}`;
  return /^studio_[a-z0-9_]{1,100}$/.test(code) ? code : `seed_studio_registry_failed: ${MESSAGES.seed_studio_registry_failed}`;
};

export function parseSeedArguments(argv) {
  if (argv.length === 1 && argv[0] === '--help') return { help: true };
  const options = { help: false, dryRun: false, actor: null, envFile: null };
  const value = index => typeof argv[index] === 'string' && argv[index] && !argv[index].startsWith('--') ? argv[index] : null;
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index];
    if (flag === '--dry-run' && !options.dryRun) options.dryRun = true;
    else if (flag === '--actor' && options.actor === null && value(index + 1)) options.actor = argv[++index];
    else if (flag === '--env-file' && options.envFile === null && value(index + 1)) options.envFile = argv[++index];
    else throw refuse('seed_studio_registry_usage');
  }
  return options;
}

/** The three variables from the process, or from --env-file; a differing duplicate is refused. */
export function seedEnvironment(env, file = null) {
  const values = {};
  for (const name of VARIABLES) {
    const fromFile = file?.[name], fromProcess = env[name];
    if (fromFile !== undefined && fromProcess !== undefined && fromFile !== fromProcess) throw refuse('seed_studio_registry_env_conflict');
    values[name] = fromFile ?? fromProcess;
  }
  return values;
}

/** The engine's own scope rule (validateStudioScope): exact identifiers, no trimming or defaults. */
export function seedConfiguration(env) {
  const scope = validateStudioScope({ environment: env.CROUPIER_STUDIO_ENVIRONMENT_ID, workspaceId: env.CROUPIER_STUDIO_WORKSPACE_ID });
  return { scope, connectionString: env.CROUPIER_GAME_DATABASE_URL };
}

async function assertSchema({ pool, storage }) {
  try { await pool.query('/* seed-studio-registry:target */ SELECT 1 AS reachable'); }
  catch { throw refuse('seed_studio_registry_unreachable'); }
  // Same order and checks as packages/presentation/server/studio-policy-runtime.mjs.
  try { await storage.db.assertInstalled(); }
  catch { throw refuse('seed_studio_registry_product_schema_missing'); }
  if (!isStudioMigrationPlanReady(await planStudioMigrations({ pool }))) throw refuse('seed_studio_registry_studio_schema_missing');
}

async function otherScopes(pool, scope) {
  let result;
  try {
    result = await pool.query(`/* seed-studio-registry:other-scopes */ SELECT count(*)::integer AS scopes FROM (
      SELECT DISTINCT environment_id, workspace_id FROM croupier_studio.documents
      WHERE NOT (environment_id = $1 AND workspace_id = $2)) other`, [scope.environment, scope.workspaceId]);
  } catch { throw refuse('seed_studio_registry_unreachable'); }
  return Number(result?.rows?.[0]?.scopes ?? Number.NaN);
}

/** Reads both documents and initializes the missing ones in one scoped transaction. The engine's
 * saved-policy check runs inside it: a combination the engine would refuse is never committed. */
export async function seedStudioRegistry({ pool, scope, dryRun = true, actor } = {}) {
  scope = validateStudioScope(scope);
  if (!dryRun) {
    if (actor === undefined || actor === null) throw refuse('seed_studio_registry_actor_required');
    validateActor(actor);
  }
  const storage = createPostgresStore({ pool });
  await assertSchema({ pool, storage });
  const others = await otherScopes(pool, scope);
  if (!Number.isSafeInteger(others) || others < 0) throw refuse('seed_studio_registry_unreachable');
  const repository = createStudioRepository({ pool, scope });
  const policy = createStudioGamePolicy({ repository, scope, dealerIdle: async () => null }); // Seeding never assigns dealers.
  const documents = await repository.transaction(async repo => {
    const rows = [];
    for (const kind of SEED_KINDS) {
      const saved = await repo.readDocument(kind);
      rows.push({ kind, state: saved ? 'present' : 'missing', revision: saved?.revision ?? null });
    }
    // Returned, not thrown: the repository reduces foreign error codes to studio_storage_unavailable.
    if (rows.every(row => row.state === 'missing') && others > 0) return { refused: true };
    if (!dryRun) for (const row of rows.filter(entry => entry.state === 'missing')) {
      const created = await repo.initializeDocument(row.kind, { value: initialValue(row.kind), actor });
      Object.assign(row, { state: 'created', revision: created.revision });
    }
    const policyRevision = rows.some(row => row.state === 'missing') ? null : (await policy.readSaved()).revision;
    return { rows, policyRevision };
  }, { readOnly: dryRun });
  if (documents.refused) throw refuse('seed_studio_registry_other_scope_present');
  const count = state => documents.rows.filter(row => row.state === state).length;
  const counts = { present: count('present'), missing: count('missing'), created: count('created'), otherScopes: others };
  const code = counts.created ? 'seed_studio_registry_seeded' : counts.missing ? 'seed_studio_registry_planned' : 'seed_studio_registry_unchanged';
  return { code, dryRun, documents: documents.rows, counts, policyRevision: documents.policyRevision };
}

const createPool = connectionString => {
  const { Pool } = createRequire(new URL('../apps/studio/package.json', import.meta.url))('@neondatabase/serverless');
  return new Pool({ connectionString, max: 1, connectionTimeoutMillis: 10000 });
};

/** Injectable IO and pool, so the real CLI orchestration runs against an isolated database. */
export async function runSeedCli({ argv = process.argv.slice(2), env = process.env, makePool = createPool,
  readText = path => readFile(path, 'utf8'), stdout = line => console.log(line), stderr = line => console.error(line) } = {}) {
  let pool;
  try {
    const options = parseSeedArguments(argv);
    if (options.help) { stdout(SEED_STUDIO_REGISTRY_USAGE); return 0; }
    let file = null;
    if (options.envFile !== null) {
      try { file = parseEnv(await readText(resolve(options.envFile))); } catch { throw refuse('seed_studio_registry_env_file_unreadable'); }
    }
    const { scope, connectionString } = seedConfiguration(seedEnvironment(env, file));
    if (!options.dryRun && options.actor === null) throw refuse('seed_studio_registry_actor_required');
    if (options.actor !== null) validateActor(options.actor);
    const guard = migrationDatabaseGuard(connectionString);
    if (!guard.ok) throw refuse(guard.code === 'migration_check_host_rejected' ? 'seed_studio_registry_host_rejected' : 'seed_studio_registry_database_required');
    pool = makePool(connectionString);
    if (typeof pool?.on === 'function') pool.on('error', () => {}); // Never print asynchronous driver errors or credentials.
    const result = await seedStudioRegistry({ pool, scope, dryRun: options.dryRun, actor: options.actor ?? undefined });
    stdout(JSON.stringify(result, null, 2));
    return 0;
  } catch (error) {
    stderr(failureLine(error));
    return 2;
  } finally {
    if (pool) try { await pool.end(); } catch { /* Never print driver shutdown details. */ }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await runSeedCli());
