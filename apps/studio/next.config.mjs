import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STUDIO_BASE_PATH } from './lib/base-path.mjs';

const root = dirname(fileURLToPath(import.meta.url));

// Studio under den fasta basePath /studio: lokalt på 127.0.0.1:64690/studio och på www.scoutgaming.tech/studio
// (vercel.json, tjänsten studio). Ingen variabel väljer vägen. Importerar produktens moduler
// (packages/presentation, packages/studio-access) utan att kopiera dem, därför externalDir och
// spårningsroten i repots rot.

// Studios egna adresser under basePath i dag. Nya sidor och Nexts metadatafiler (robots, icon, opengraph-image)
// hör till Studio utan att stå här: bara de kända gamla Admin-vägarna nedan leds vidare.
export const STUDIO_OWN_PATHS = Object.freeze(['snabb', 'scen', 'api/media', '_next', 'favicon.ico']);
// Admins vägar under /studio till 2026-11-07, då /studio var Admins tekniska basväg (docs/operations/CLOUD-DELIVERY.md,
// Admins adresser): sidorna, inloggningen, de gamla verktygens dokument och den publika filen. En ändlig, känd mängd;
// API:t (api utom Studios api/media) läggs till i mönstret. På Vercel når /studio/api/… aldrig Studio (vercel.json
// skickar det till Admin); lokalt leds det hit.
export const RETIRED_ADMIN_PATHS = Object.freeze(['admin', 'partner', 'lobby', 'control', 'login', 'set-password', 'administration',
  'activity', 'guide', 'lissabon', 'probe', 'tree', 'videos', 'zones', 'events', 'compositions', 'rehearsal', 'preview', 'openclaw',
  'operator-chat', 'clips', 'replies', 'ops', 'assistant-widget.js']);
const RETIRED_ADMIN_PATH = `${STUDIO_BASE_PATH}/:path((?:${RETIRED_ADMIN_PATHS.map(path => path.replaceAll('.', '\\.')).join('|')})(?:/.*)?|api(?:/(?!media(?:/|$)).*)?)`;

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
      // Admins gamla vägar under /studio (RETIRED_ADMIN_PATHS): gamla bokmärken och en spelmotor som ännu inte
      // deployats om leder till Admins montering /admin-app med samma metod och body (307).
      { source: RETIRED_ADMIN_PATH, destination: '/admin-app/:path', basePath: false, permanent: false },
      // Den manuella studions adresser (Scen, Katalog, Generera, Exportera video, stolens editor) är borttagna;
      // gamla bokmärken leder till startsidan /studio (307) i stället för en tom 404. /scen?export=1 är
      // exportläget som snabblägets lokala steg öppnar och leds aldrig om lokalt; på Vercel finns det inte,
      // så där leder hela /scen till /studio.
      { source: `${STUDIO_BASE_PATH}/:old(katalog|generera|export)/:rest*`, destination: STUDIO_BASE_PATH, basePath: false, permanent: false },
      { source: `${STUDIO_BASE_PATH}/scen/stol/:rest*`, destination: STUDIO_BASE_PATH, basePath: false, permanent: false },
      process.env.VERCEL
        ? { source: `${STUDIO_BASE_PATH}/scen`, destination: STUDIO_BASE_PATH, basePath: false, permanent: false }
        : { source: `${STUDIO_BASE_PATH}/scen`, missing: [{ type: 'query', key: 'export', value: '1' }], destination: STUDIO_BASE_PATH, basePath: false, permanent: false },
    ];
  },
  experimental: {
    externalDir: true,
    ...(process.platform === 'win32' && !process.env.CI ? { cpus: 4 } : {}),
  },
};
