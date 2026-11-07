// Admin-sessionen för /studio på Vercel. Samma inloggning som /admin: kakan bo_jwt (Path=/, satt av
// Studio) eller lab_session, verifierad mot Neon med packages/studio-access/studio-native-auth.mjs.
// Bara rollen admin släpps in. Konfigurationen följer Studios regler (apps/admin/lib/
// studio-native-runtime.mjs, nativeStudioAdminConfiguration): exakt https-origin, serverägt scope och en
// spel-databas på .neon.tech med TLS. Saknas något svarar studion 503; ingen reserv, inget lokalt läge.
// Inget cachas mellan anrop: varje kontroll läser kontot, rollen och epoken på nytt. Server only.
import { createStudioNativeAuth } from '../../../../packages/studio-access/studio-native-auth.mjs';
import { validateStudioScope } from '../../../../packages/studio-access/studio-scope.mjs';
import { studioRoleMeetsMinimum } from '../../../../packages/studio-access/studio-access-policy.mjs';
import { createPostgresStore, validateGameConnection } from '../../../../packages/storage/server/postgres-store.mjs';

/**
 * Inloggningen i Admin, som leder tillbaka till Studio: Admins studioLoginReturnTo godtar Studios egna sidor
 * /studio och /studio/snabb (apps/admin/lib/studio-login-client.mjs). Allt annat leder till /studio.
 */
export const ADMIN_LOGIN_PATH = '/admin/login';
export const adminLoginUrl = (pathname = '/studio') =>
  `${ADMIN_LOGIN_PATH}?returnTo=${encodeURIComponent(pathname === '/studio/snabb' ? '/studio/snabb' : '/studio')}`;
export const ADMIN_LOGIN_URL = adminLoginUrl();

export class SkapaAccessError extends Error {
  constructor(message, statusCode, code) { super(message); this.name = 'SkapaAccessError'; this.statusCode = statusCode; this.code = code; }
}
export const unavailable = () => new SkapaAccessError('Sidan är inte konfigurerad här.', 503, 'skapa_unavailable');
export const loginRequired = () => new SkapaAccessError('Logga in i Admin först.', 401, 'login_required');
export const adminRequired = () => new SkapaAccessError('Sidan kräver rollen admin.', 403, 'admin_required');

/** Konfigurationen ur miljön, eller null (503). Läser aldrig ut värden i fel eller loggar. */
export function skapaAdminConfiguration(env = process.env) {
  let url;
  try { url = new URL(env.CROUPIER_PUBLIC_ORIGIN); } catch { return null; }
  if (url.origin !== env.CROUPIER_PUBLIC_ORIGIN || url.protocol !== 'https:' || url.username || url.password
    || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return null;
  let scope, connectionString;
  try {
    scope = validateStudioScope({ environment: env.CROUPIER_STUDIO_ENVIRONMENT_ID, workspaceId: env.CROUPIER_STUDIO_WORKSPACE_ID });
    connectionString = validateGameConnection(env.CROUPIER_GAME_DATABASE_URL);
    if (!new URL(connectionString).hostname.endsWith('.neon.tech')) return null;
  } catch { return null; }
  return Object.freeze({ publicOrigin: url.origin, scope, connectionString });
}

/**
 * authorize(request) → {accountId, user, role, scope} för en admin, annars SkapaAccessError
 * (401 utan giltig session, 403 utan rollen admin, 503 utan konfiguration eller databas).
 * Poolen skapas först vid första kontrollen och har högst två anslutningar.
 */
export function createAdminSession({
  env = process.env, configuration = skapaAdminConfiguration, authFactory = createStudioNativeAuth, storeFactory = createPostgresStore,
  poolFactory = async connectionString => {
    const { Pool } = await import('@neondatabase/serverless');
    return new Pool({ connectionString, max: 2, connectionTimeoutMillis: 10_000, idleTimeoutMillis: 15_000 });
  },
} = {}) {
  let runtime = null;
  async function authorizer(config) {
    const key = `${config.connectionString}\0${config.scope.environment}\0${config.scope.workspaceId}`;
    if (runtime?.key === key) return runtime.authorize;
    const created = (async () => {
      const pool = await poolFactory(config.connectionString);
      return authFactory({ boDb: storeFactory({ pool }).boDb, scope: config.scope });
    })();
    runtime = { key, authorize: created };
    created.catch(() => { if (runtime?.authorize === created) runtime = null; });
    return created;
  }
  return Object.freeze({
    configuration: () => configuration(env),
    async authorize(request) {
      const config = configuration(env);
      if (!config) throw unavailable();
      let session;
      try { session = await (await authorizer(config))(request); }
      catch (cause) { throw cause?.statusCode === 401 ? loginRequired() : unavailable(); }
      if (!studioRoleMeetsMinimum(session?.role, 'admin')) throw adminRequired();
      return session;
    },
  });
}

let shared = null;
/** En session per process för proxy.ts och routerna. */
export function adminSession() {
  shared ??= createAdminSession();
  return shared;
}
