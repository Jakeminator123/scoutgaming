import { redirect } from 'next/navigation';
import { nativeStudioAdminConfiguration, assertNativeStudioRequest, studioNativeRuntime } from './studio-native-runtime.mjs';
import { normalizeNativeStudioPageRequest } from './studio-native-request.mjs';
import { nextStudioLoginRedirect } from './next-page-navigation.mjs';

async function nativeUiSession(request: Request) {
  const config = nativeStudioAdminConfiguration();
  if (!config) throw Object.assign(new Error('studio_native_unavailable'), {statusCode: 503});
  // Page query only restores navigation; it is never part of the auth request.
  const requested = new URL(request.url);
  const returnSearch = requested.search;
  requested.search = '';
  const normalized = normalizeNativeStudioPageRequest(new Request(requested, request), config);
  assertNativeStudioRequest(normalized, config);
  const native = await studioNativeRuntime();
  let session;
  try { session = await native.authorize(normalized); }
  catch (error) {
    if ((error as {statusCode?:number})?.statusCode === 401) {
      const url = new URL(normalized.url);
      const path = url.pathname;
      const returnTo = path === '/admin-app' || path.startsWith('/admin-app/') ? path : `/admin-app${path === '/' ? '' : path}`;
      redirect(nextStudioLoginRedirect(returnTo + returnSearch, config.allowedOrigins[0]));
    }
    throw error;
  }
  if (!['admin','superadmin'].includes(session.role)) throw Object.assign(new Error('studio_request_rejected'), {statusCode: 403});
  return {native, session};
}
const nativeUi = async (request: Request) => (await nativeUiSession(request)).native;

/** Admins Next-sidor: samma prövning som authorizeUiPage, med sessionen till sidans skal. */
export const authorizedUiSession = nativeUiSession;

export async function authorizeUiPage(request: Request) {
  await nativeUi(request);
}

export async function studioUiInitialData(request: Request) {
  const native = await nativeUi(request);
  if (typeof native.videoRegistry !== 'function' || typeof native.gamePolicy?.readSaved !== 'function') throw Object.assign(new Error('studio_media_registry_unavailable'), {statusCode: 503});
  const [saved, videos] = await Promise.all([
    native.gamePolicy.readSaved(), native.videoRegistry(),
  ]);
  return {project: saved.project, videos, status: {configured: true, provider: 'neon', message: 'Sparad Studio-policy läses från Neon.'}};
}
