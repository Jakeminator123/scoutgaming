import { join } from 'node:path';
import type { NextConfig } from 'next';
import { PHASE_PRODUCTION_BUILD } from 'next/constants.js';
import { provaBygget } from './byggkrav.ts';

const konfiguration: NextConfig = {
  // Annars skriver next dev en egen AGENTS.md här.
  agentRules: false,
  poweredByHeader: false,
  // Ger forbidden(), som svarar 403 med app/forbidden.tsx.
  experimental: { authInterrupts: true },
  // Låsfilen och de delade paketen ligger i repots rot.
  outputFileTracingRoot: join(import.meta.dirname, '../..'),
  // Lokala miljöfiler får aldrig följa med i bygget.
  outputFileTracingExcludes: { '/*': ['../../.env*', './.env*'] },
  headers: async () => [
    {
      source: '/:path*',
      headers: [
        // Content-Security-Policy sätts i proxy.ts, eftersom den är ny för varje svar.
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      ],
    },
    // Sidans adress bär koden ur mejlet. Den vanliga regeln skickar hela adressen till vår egen server, och den sista raden gäller.
    // no-referrer går inte: då kan webbläsaren dölja ursprunget, och rutten nekar valet.
    { source: '/logga-in/valj-losenord', headers: [{ key: 'Referrer-Policy', value: 'strict-origin' }] },
  ],
};

/** Spärren gäller bara bygget: utvecklingsservern och en startad webb klarar sig utan spelservern. */
export default function installningar(fas: string): NextConfig {
  if (fas === PHASE_PRODUCTION_BUILD) provaBygget(process.env);
  return konfiguration;
}
