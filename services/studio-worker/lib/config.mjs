// Workerns miljö (docs/environment-variables.json, tjänsten render-studio-worker). Läser bara namnen nedan
// och skriver aldrig ut ett värde. Saknas något som krävs stannar starten med en fast kod.
//   STUDIO_WORKER_DATABASE_URL    workerns egen roll (<databas>_worker), aldrig approllen eller migratorn
//   CROUPIER_STUDIO_ENVIRONMENT_ID, CROUPIER_STUDIO_WORKSPACE_ID   Studios scope, samma som Studio och motorn
//   BLOB_READ_WRITE_TOKEN         miljöns privata lager (journal och artefakter under croupier/jobs/)
//   STUDIO_WORKER_TOKEN           Bearer-token för /status och /wake (minst 32 tecken)
//   RUNWAY_API_KEY                valfri: betalda jobbtyper; RUNWAY_API_KEY_DESKTOP nekas
//   STUDIO_WORKER_ADMIN_TOKEN     valfri: Bearer-nyckeln till Admins importväg för snabbjobbet (samma värde i Admin)
//   CROUPIER_PUBLIC_ORIGIN        valfri: Admins publika ursprung (https), dit snabbjobbets import och talbanken går
//   STUDIO_WORKER_RUNPOD_API_KEY  valfri: RunPod-nyckeln för talbankens bankförberedelse (op "prep"); bara jobbtypen talbank
//   STUDIO_WORKER_MOVING_PREP_ENDPOINT_ID  valfri: förvald endpoint för talbanken och replikerna när dealern saknar egen (Admins driftprofil)
//   ELEVENLABS_API_KEY            valfri: röstnyckeln för jobbtypen repliker (dealerns inspelade repliker, betalt per tecken)
//   PORT, RENDER_GIT_COMMIT       sätts av Render
import { hostname } from 'node:os';
import { randomBytes } from 'node:crypto';

export class WorkerConfigError extends Error {
  constructor(code) { super(code); this.name = 'WorkerConfigError'; this.code = code; }
}
const refuse = code => { throw new WorkerConfigError(code); };
const SCOPE_ENV = /^[a-z][a-z0-9_-]{0,62}$/, SCOPE_WORKSPACE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/;
/** Workerns roll per databas; samma tabell som ops/neon-studio/roles/02-worker-role.sql och 03-worker-grants.sql. */
export const WORKER_ROLES = Object.freeze({ croupier_staging: 'croupier_staging_worker', scoutgaming_main: 'scoutgaming_main_worker' });

export function readWorkerConfig(env = process.env) {
  if (env.RUNWAY_API_KEY_DESKTOP) refuse('studio_worker_desktop_key_refused');
  let database;
  try { database = new URL(env.STUDIO_WORKER_DATABASE_URL); } catch { refuse('studio_worker_database_url_missing'); }
  if (!['postgres:', 'postgresql:'].includes(database.protocol) || !database.hostname.endsWith('.neon.tech') || !database.username
    || !['require', 'verify-full'].includes(database.searchParams.get('sslmode'))) refuse('studio_worker_database_url_invalid');
  const scope = { environment: env.CROUPIER_STUDIO_ENVIRONMENT_ID, workspaceId: env.CROUPIER_STUDIO_WORKSPACE_ID };
  if (!SCOPE_ENV.test(scope.environment ?? '') || !SCOPE_WORKSPACE.test(scope.workspaceId ?? '')) refuse('studio_worker_scope_invalid');
  if (!env.BLOB_READ_WRITE_TOKEN?.trim()) refuse('studio_worker_blob_token_missing');
  const token = env.STUDIO_WORKER_TOKEN ?? '';
  if (token.length < 32 || /\s/.test(token)) refuse('studio_worker_token_invalid');
  const port = env.PORT === undefined ? 10000 : Number(env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) refuse('studio_worker_port_invalid');
  const version = /^[a-f0-9]{40}$/.test(env.RENDER_GIT_COMMIT ?? '') ? env.RENDER_GIT_COMMIT : null;
  const adminToken = env.STUDIO_WORKER_ADMIN_TOKEN?.trim() ?? '';
  if (adminToken && (adminToken.length < 32 || /\s/.test(adminToken))) refuse('studio_worker_admin_token_invalid');
  let publicOrigin = '';
  if (env.CROUPIER_PUBLIC_ORIGIN) {
    let url; try { url = new URL(env.CROUPIER_PUBLIC_ORIGIN); } catch { refuse('studio_worker_public_origin_invalid'); }
    // Ett avslutande snedstreck godtas (ursprunget normaliseras); en sökväg, fråga eller inloggning gör det inte.
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) refuse('studio_worker_public_origin_invalid');
    publicOrigin = url.origin;
  }
  const runpodKey = env.STUDIO_WORKER_RUNPOD_API_KEY?.trim() ?? '';
  if (runpodKey && /\s/.test(runpodKey)) refuse('studio_worker_runpod_key_invalid');
  const prepEndpoint = env.STUDIO_WORKER_MOVING_PREP_ENDPOINT_ID?.trim() ?? '';
  if (prepEndpoint && !/^[a-z0-9]{8,40}$/.test(prepEndpoint)) refuse('studio_worker_prep_endpoint_invalid');
  const elevenLabsKey = env.ELEVENLABS_API_KEY?.trim() ?? '';
  if (elevenLabsKey && (elevenLabsKey.length > 2048 || /[\s\u0000-\u001f]/.test(elevenLabsKey))) refuse('studio_worker_elevenlabs_key_invalid');
  return Object.freeze({
    connectionString: database.href, scope: Object.freeze(scope), token, port, version,
    blobEnv: Object.freeze({ BLOB_READ_WRITE_TOKEN: env.BLOB_READ_WRITE_TOKEN.trim() }),
    // Jobbtypernas miljö. Snabblägets stegprocess får bara RUNWAY_API_KEY ur den (childEnv i kinds/snabblage.mjs);
    // importnyckeln och ursprunget används bara av snabbjobbets importsteg i workerns egen process.
    kindEnv: Object.freeze({
      ...(env.RUNWAY_API_KEY ? { RUNWAY_API_KEY: env.RUNWAY_API_KEY } : {}),
      ...(adminToken ? { STUDIO_WORKER_ADMIN_TOKEN: adminToken } : {}),
      ...(publicOrigin ? { CROUPIER_PUBLIC_ORIGIN: publicOrigin } : {}),
      // Talbankens RunPod-nyckel och förvalda endpoint: bara jobbtypen talbank, i workerns egen process.
      ...(runpodKey ? { STUDIO_WORKER_RUNPOD_API_KEY: runpodKey } : {}),
      ...(prepEndpoint ? { STUDIO_WORKER_MOVING_PREP_ENDPOINT_ID: prepEndpoint } : {}),
      // Röstnyckeln: bara jobbtypen repliker (kinds/repliker.mjs), i workerns egen process, aldrig i en stegprocess.
      ...(elevenLabsKey ? { ELEVENLABS_API_KEY: elevenLabsKey } : {}),
    }),
  });
}

/**
 * Poolens inställningar. Bara klientsidans gränser: Neons pooler (PgBouncer) nekar okända startparametrar
 * som statement_timeout, så servertidsgränsen sätts med SET LOCAL i varje transaktion (lib/queue.mjs).
 */
/**
 * Nedstängningens tidsbudget, i ordning efter SIGTERM: pågående försök får graceMs att bli klart; sedan
 * avbryts det, och ett snabblägessteg dödas inom stepKillMs; journalens sista skrivning får finishBudgetMs;
 * omköningen är en sats som högst tar poolens query_timeout. forcedExitMs ligger efter allt det och före
 * Renders fönster (maxShutdownDelaySeconds i render.yaml), så ett avbrutet jobb är köat igen innan
 * processen avslutas. test/shutdown-budget.test.mjs kontrollerar ordningen.
 */
export const SHUTDOWN = Object.freeze({ graceMs: 15_000, stepKillMs: 5_000, finishBudgetMs: 3_000, forcedExitMs: 50_000, renderDelaySeconds: 60 });

export function workerPoolOptions(config) {
  return Object.freeze({ connectionString: config.connectionString, max: 3, connectionTimeoutMillis: 10_000, idleTimeoutMillis: 30_000, query_timeout: 20_000 });
}

/**
 * Nyckeln först i worker_id: något som är detsamma efter en omstart. En Render-container som startas om efter att minnet tog
 * slut kan få ett nytt värdnamn, men tjänsten (RENDER_SERVICE_ID) och oftast instansen är desamma; värdnamnet är reserven.
 */
export function workerKey(env = process.env, host = hostname()) {
  const safe = value => (typeof value === 'string' && /^[A-Za-z0-9._-]{1,80}$/.test(value) ? value : null);
  return safe(env.RENDER_SERVICE_ID) ?? safe(env.RENDER_INSTANCE_ID) ?? host;
}
/** Ett id per process: nyckeln (workerKey, annars värden), pid och slump, i formatet som worker_id-kolumnen godtar. */
export function workerId({ host = hostname(), pid = process.pid, random = randomBytes(3).toString('hex') } = {}) {
  const safeHost = String(host).replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 80) || 'worker';
  return `${safeHost}:${pid}:${random}`;
}

/** Nekar start som approll, migrator eller annan roll: workern kör bara som sin egen roll. */
export async function assertWorkerRole(pool) {
  const { rows } = await pool.query("/* studio-worker:role */ SELECT current_database() AS database, current_user AS role");
  const expected = WORKER_ROLES[rows[0]?.database];
  if (!expected || rows[0].role !== expected) refuse('studio_worker_role_refused');
  return Object.freeze({ database: rows[0].database, role: rows[0].role });
}
