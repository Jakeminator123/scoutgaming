import { cache } from 'react';
import { headers } from 'next/headers';
import { unstable_rethrow } from 'next/navigation';
import { adminSession } from './admin-pages';
import { logStudioServerFailure } from './studio-error-log.mjs';

// Admins API läst på servern: samma rutter, samma roller och samma svar som i webbläsaren, men utan att någon
// data passerar klientens JavaScript. Begäran bär bara sidans kaka och prövas om i API:et.
export const readAdminApi = cache(async (path: string): Promise<Record<string, unknown>> => {
  const { native } = await adminSession();
  const cookie = (await headers()).get('cookie') ?? '';
  const url = `${native.config.allowedOrigins[0]}${native.config.apiBase}/${path}`;
  const response = await native.api.handle(new Request(url, { headers: { cookie } }));
  if (!response.ok) throw Object.assign(new Error('studio_admin_read_failed'), { statusCode: response.status });
  return await response.json();
});

/** Läsningens värde, eller null när den inte gick. Sidan säger då vad som saknas; en utloggning går igenom. */
export async function tryAdminRead<T>(route: string, read: () => Promise<T>): Promise<T | null> {
  try { return await read(); }
  catch (error) {
    unstable_rethrow(error);
    logStudioServerFailure(error, { method: 'GET', route });
    return null;
  }
}
