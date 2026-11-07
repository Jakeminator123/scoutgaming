import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STUDIO_BASE_PATH } from './lib/base-path.mjs';

const root = dirname(fileURLToPath(import.meta.url));

// Studio under den fasta basePath /studio: lokalt på 127.0.0.1:64690/studio och på www.scoutgaming.tech/studio
// (vercel.json, tjänsten studio). Ingen variabel väljer vägen. Importerar produktens moduler
// (packages/presentation, packages/studio-access) utan att kopiera dem, därför externalDir och
// spårningsroten i repots rot.

// Studios egna adresser under basePath. Allt annat under /studio var Admins tekniska basväg till 2026-11-07
// (docs/operations/CLOUD-DELIVERY.md, Admins adresser).
export const STUDIO_OWN_PATHS = Object.freeze(['snabb', 'scen', 'api/media', '_next', 'favicon.ico']);
const RETIRED_ADMIN_PATH = `${STUDIO_BASE_PATH}/:path((?!(?:${STUDIO_OWN_PATHS.map(path => path.replaceAll('.', '\\.')).join('|')})(?:/|$)).+)`;

export default {
  basePath: STUDIO_BASE_PATH,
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
  // Alla omdirigeringar är tillfälliga (307) och stannar på samma ursprung; basePath: false eftersom källorna
  // ligger utanför eller spelar på basePath. Nexts omdirigeringar körs före proxy.ts, så gamla Admin-adresser
  // leder vidare utan Studios sessionskrav.
  async redirects() {
    return [
      // Lokalt leder roten till /studio. På Vercel når / aldrig den här tjänsten (vercel.json skickar den till web).
      ...(process.env.VERCEL ? [] : [{ source: '/', destination: STUDIO_BASE_PATH, basePath: false, permanent: false }]),
      // Den gamla adressen /skapa leder hit tills vidare; vercel.json skickar /skapa/* till den här tjänsten.
      { source: '/skapa', destination: STUDIO_BASE_PATH, basePath: false, permanent: false },
      { source: '/skapa/:path*', destination: `${STUDIO_BASE_PATH}/:path*`, basePath: false, permanent: false },
      // Admins basväg till 2026-11-07: gamla bokmärken, en spelmotor som ännu inte deployats om och äldre skript
      // leder till Admins montering /admin-app med samma metod och body (307), utom Studios egna adresser.
      { source: RETIRED_ADMIN_PATH, destination: '/admin-app/:path', basePath: false, permanent: false },
    ];
  },
  experimental: {
    externalDir: true,
    ...(process.platform === 'win32' && !process.env.CI ? { cpus: 4 } : {}),
  },
};
