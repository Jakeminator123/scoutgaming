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
  // Den manuella studions adresser (Scen, Katalog, Generera, Exportera video, stolens editor) är borttagna;
  // gamla bokmärken leder till startsidan /skapa (307) i stället för en tom 404. /scen?export=1 är
  // exportläget som snabblägets lokala steg öppnar och leds aldrig om lokalt; på Vercel finns det inte,
  // så där leder hela /scen till /skapa.
  async redirects() {
    const to = { destination: SKAPA_BASE_PATH, basePath: false, permanent: false };
    const scene = process.env.VERCEL
      ? { source: `${SKAPA_BASE_PATH}/scen`, ...to }
      : { source: `${SKAPA_BASE_PATH}/scen`, missing: [{ type: 'query', key: 'export', value: '1' }], ...to };
    const retired = [
      { source: `${SKAPA_BASE_PATH}/:old(katalog|generera|export)/:rest*`, ...to },
      { source: `${SKAPA_BASE_PATH}/scen/stol/:rest*`, ...to },
      scene,
    ];
    return process.env.VERCEL ? retired : [{ source: '/', destination: SKAPA_BASE_PATH, basePath: false, permanent: false }, ...retired];
  },
  experimental: {
    externalDir: true,
    ...(process.platform === 'win32' && !process.env.CI ? { cpus: 4 } : {}),
  },
};
