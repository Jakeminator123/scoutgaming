import { join } from 'node:path';
import type { NextConfig } from 'next';

const konfiguration: NextConfig = {
  // Annars skriver next dev en egen AGENTS.md här.
  agentRules: false,
  poweredByHeader: false,
  // Låsfilen och de delade paketen ligger i repots rot.
  outputFileTracingRoot: join(import.meta.dirname, '../..'),
  // Lokala miljöfiler får aldrig följa med i bygget.
  outputFileTracingExcludes: { '/*': ['../../.env*', './.env*'] },
  headers: async () => [
    {
      source: '/:path*',
      headers: [
        // Knapparna får inte ligga i en ram på en annan sajt.
        { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      ],
    },
  ],
};

export default konfiguration;
