import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The service has no disk and no maintenance mode. A set key from a retired
// storage path stops startup instead of suggesting that data persists.
export const RETIRED_STORAGE_KEYS = Object.freeze(['CROUPIER_CLOUD_DATA_ROOT', 'CROUPIER_STORAGE_MAINTENANCE',
  'CROUPIER_DATA_DIR', 'LAB_STUDIO_DATA_DIR', 'CROUPIER_PRESENTATION_STUDIO_DIR', 'CROUPIER_GENERATIONS_DIR',
  'CROUPIER_GENERATED_SPEECH_DIR', 'LAB_VIDEO_ARCHIVE']);

// One product shape: Neon over TLS and private Blob, no disk. The image's node
// account is UID/GID 1000; drop root BEFORE apps, databases, provider settings
// or any public listener are initialized.
export async function prepareContainerUser(env = process.env, { proc = process } = {}) {
  let gameDatabase; try { gameDatabase = new URL(env.CROUPIER_GAME_DATABASE_URL); } catch {}
  // Neon and private Blob are fixed (no flag selects them); the Blob token must still be present.
  const productShape = typeof env.BLOB_READ_WRITE_TOKEN === 'string' && env.BLOB_READ_WRITE_TOKEN.length > 0
    && gameDatabase && ['postgres:', 'postgresql:'].includes(gameDatabase.protocol) && gameDatabase.hostname.endsWith('.neon.tech')
    && Boolean(gameDatabase.username) && Boolean(gameDatabase.password)
    && ['require', 'verify-ca', 'verify-full'].includes(gameDatabase.searchParams.get('sslmode'))
    && RETIRED_STORAGE_KEYS.every(name => env[name] === undefined);
  if (!productShape) throw new Error('Container requires Neon over TLS and private Blob, with no disk or maintenance configuration.');
  if (proc.getuid() === 0) {
    proc.setgroups([]);
    proc.setgid(1000);
    proc.setuid(1000);
  }
  if (proc.getuid() !== 1000 || proc.getgid() !== 1000) throw new Error('Container must run as the node account.');
}

// One bounded line for the platform log. A safe error code wins (system errors,
// SQLSTATE, application codes); otherwise the message, which the launcher keeps
// to variable names and fixed text. Any URL is masked before truncation, so no
// connection string, origin or credential-bearing address is printed.
export function startFailureReason(error) {
  const code = typeof error?.code === 'string' && /^[A-Za-z0-9_]{1,64}$/.test(error.code) ? error.code : '';
  const text = code || String(error?.message ?? error ?? '') || 'unknown';
  return text.replace(/[a-z][a-z0-9+.-]*:\/\/\S*/gi, '[url]').replace(/\s+/g, ' ').trim().slice(0, 200) || 'unknown';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  prepareContainerUser().then(async () => {
    const { main } = await import('./start.mjs');
    process.exitCode = await main(['--start']);
  }).catch(error => {
    console.error(`Cloud container start failure: ${startFailureReason(error)}`);
    console.error('Cloud container could not start. Check build, required configuration and access checks.');
    process.exitCode = 1;
  });
}
