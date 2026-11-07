import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SKAPA_BASE_PATH } from './lib/base-path.mjs';

const root = dirname(fileURLToPath(import.meta.url));

// /skapa under den fasta basePath: lokalt på 127.0.0.1:64690/skapa och på www.scoutgaming.tech/skapa
// (vercel.json, tjänsten skapa). Ingen variabel väljer vägen. Importerar produktens moduler
// (packages/presentation, packages/studio-access) utan att kopiera dem, därför externalDir och
// spårningsroten i repots rot.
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
  // package.json låter lib/platform.mjs studioRoot hitta appmappen i Vercels funktion.
  outputFileTracingIncludes: { '/*': ['./package.json'] },
  // Lokalt leder roten till /skapa. På Vercel når / aldrig den här tjänsten (vercel.json skickar den till web).
  // Den manuella studions adresser (Katalog, Generera, Exportera video, stolens editor) är borttagna;
  // gamla bokmärken leder till startsidan /skapa (307) i stället för en tom 404.
  async redirects() {
    const retired = [
      { source: `${SKAPA_BASE_PATH}/:old(katalog|generera|export)/:rest*`, destination: SKAPA_BASE_PATH, basePath: false, permanent: false },
      { source: `${SKAPA_BASE_PATH}/scen/stol/:rest*`, destination: SKAPA_BASE_PATH, basePath: false, permanent: false },
    ];
    return process.env.VERCEL ? retired : [{ source: '/', destination: SKAPA_BASE_PATH, basePath: false, permanent: false }, ...retired];
  },
  experimental: {
    externalDir: true,
    ...(process.platform === 'win32' && !process.env.CI ? { cpus: 4 } : {}),
  },
};
