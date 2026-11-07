import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
// Next traces app entries as /app/<route>; retain the documented route keys too.
const appTraceRoutes = entries => Object.fromEntries(Object.entries(entries)
  .flatMap(([route, files]) => [[route, files], [`/app${route}`, files]]));
// Admin is always mounted under /admin-app on the public origin; no variable selects
// it (docs/operations/ENVIRONMENT-VARIABLES.md, fixed values). The browser reads the same value.
// vercel.json sets the public documents (/admin, /partner, /lobby) and Admin's old API address /studio/api/…
// to this path before Next sees them; the API's public address is the mount itself, /admin-app/api/…
// (docs/operations/CLOUD-DELIVERY.md, Admins adresser).
const ADMIN_BASE_PATH = '/admin-app';
export default {
  // Hindra `next dev` från att skriva AGENTS.md i appen; Next 16-guiden: se appens README.md.
  agentRules: false,
  basePath: ADMIN_BASE_PATH,
  env: { NEXT_PUBLIC_LAB_BASE_PATH: ADMIN_BASE_PATH },
  distDir: process.env.CROUPIER_LAB_DIST_DIR || '.next',
  typescript: { tsconfigPath: process.env.CROUPIER_LAB_TSCONFIG || 'tsconfig.json' },
  poweredByHeader: false,
  reactStrictMode: true,
  outputFileTracingRoot: resolve(root, '../..'),
  // Production obtains credentials/state from scoped env and Neon. Private
  // local config, QA evidence and old writable state must never be bundled.
  outputFileTracingExcludes: { '/*': ['../../.env*', './.env*', '../../open-claw/lab/data/**', '../../services/openclaw/lab/data/**',
    '../../.croupier-inbox/**', '../../arkiv/**', '../../media/dealers/**',
    '../../media/layout.json', '../../media/blob-index.json', '../../media/catalog/**'] },
  outputFileTracingIncludes: appTraceRoutes({
    ...Object.fromEntries(['/api/replies/**', '/api/layer-assets/**', '/', '/administration', '/partner/[[...path]]', '/partner/login', '/partner/set-password', '/api/partner-preview', '/api/partner/[...action]', '/admin/login', '/admin/set-password', '/admin', '/admin/**', '/api/assistant', '/api/openclaw/admin', '/api/admin/**', '/api/auth/**', '/api/project', '/api/videos/**', '/api/forge/**', '/api/dealers/**', '/api/jobs/**', '/api/zones/reference', '/api/scene-log/**']
      .map(route => [route, ['../../ops/neon-game/product-schema.sql', '../../ops/neon-studio/*.sql',
        // This worker runs as an unbundled Node module. Trace its runtime imports
        // explicitly, including Sharp's native binaries and transitive helpers.
        // Lobbymedia inspects its stored files in the dealer routes, after a save in the project route, and in the
        // snabb import (/api/jobs/<id>/import, apps/admin/lib/dealers/snabb-import.mjs).
        ...(['/api/layer-assets/**','/api/videos/**','/api/forge/**','/api/dealers/**','/api/project','/api/jobs/**'].includes(route)?['./lib/layer-media-inspection-worker.mjs','./lib/mp4-media-timing.mjs',
          '../../packages/presentation/contracts/background-audio.mjs',
          './node_modules/mediabunny/package.json','./node_modules/mediabunny/dist/modules/**/*.js',
          './node_modules/sharp/package.json','./node_modules/sharp/dist/**/*',
          './node_modules/@img/**/*','./node_modules/detect-libc/**/*','./node_modules/semver/**/*']:[])]])),
    '/preview/[...path]': ['./preview-build/**/*'],
    // Rutten bär den interna lobbyn, assistentens chattimport (admin/chat-import.js) och typsnitten.
    '/admin/[...path]': ['./design-preview-build/lobby/**/*', './design-preview-build/admin/**/*', './design-preview-build/fonts/**/*'],
    '/lobby/[[...path]]': ['./design-preview-build/public-lobby/**/*', './design-preview-build/fonts/**/*'],
  }),
  // Ett importfel ska fälla bygget. Som varning blev det en odefinierad komponent i produktion.
  webpack: config => {
    config.module.parser = { ...config.module.parser, javascript: { ...config.module.parser?.javascript, exportsPresence: 'error' } };
    return config;
  },
  experimental: {
    externalDir: true,
    // Limit local Windows build workers; retain deployment/CI defaults.
    ...(process.platform === 'win32' && !process.env.CI ? { cpus: 4 } : {}),
  },
};
