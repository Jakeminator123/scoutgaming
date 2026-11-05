import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SKAPA_BASE_PATH } from './lib/base-path.mjs';

const root = dirname(fileURLToPath(import.meta.url));

// Videostudion under den fasta basePath /skapa: lokalt på 127.0.0.1:64690/skapa och på
// www.scoutgaming.tech/skapa (vercel.json, tjänsten skapa). Ingen variabel väljer vägen. Importerar
// produktens moduler (packages/presentation, packages/studio-access) utan att kopiera dem, därför
// externalDir och spårningsroten i repots rot.
export default {
  basePath: SKAPA_BASE_PATH,
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  // Repots regler finns bara i AGENTS.md i roten; next dev ska inte skriva en egen kopia här.
  agentRules: false,
  outputFileTracingRoot: resolve(root, '../..'),
  // Media, körningar och lokala sökvägar följer aldrig med ett bygge.
  outputFileTracingExcludes: { '/*': ['./workspace/**', './studio.local.json', '../../.env*', './.env*'] },
  // Repots koordinatfiler är standardvärden som servern läser med fs; package.json låter
  // lib/platform.mjs studioRoot hitta appmappen i Vercels funktion.
  outputFileTracingIncludes: { '/*': ['./coordinates/**/*.json', './package.json'] },
  // Lokalt leder roten till studion. På Vercel når / aldrig den här tjänsten (vercel.json skickar den till web).
  async redirects() {
    return process.env.VERCEL ? [] : [{ source: '/', destination: SKAPA_BASE_PATH, basePath: false, permanent: false }];
  },
  experimental: {
    externalDir: true,
    ...(process.platform === 'win32' && !process.env.CI ? { cpus: 4 } : {}),
  },
};
