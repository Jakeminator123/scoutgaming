import {adminDocumentHref} from '../../../packages/navigation/admin-workspace-routes.mjs';
import {canonicalControlHref, legacyActivityDocumentHref} from '../../../packages/navigation/control-flow.mjs';
import {studioLoginReturnTo, studioPasswordToken} from './studio-login-client.mjs';

const studioAliases = Object.freeze({
  activity:'/control/activity', events:'/control/events',
  guide:'/control/guide', lissabon:'/control', probe:'/control/probe', tree:'/control/tree',
  videos:'/control/videos', zones:'/control/preview',
});
const controlAliases = new Set(['/control/rooms','/control/companies','/control/lanes','/control/library','/control/preview','/control/zones']);
const contextKeys = new Set(['dealer','dealerId','operator','room','table','game','composition','lane','tab','role','event','variant','situation','view','category']);

// Exact compatibility entries redirect before the destination authorizes data access.
// Preserve their distinct query policies; native Control-to-Admin routing runs first.
export function legacyStudioDocumentHref(request, {basePath = ''} = {}) {
  if (!['GET','HEAD'].includes(request.method) || request.body || request.headers.has('next-action')) return null;
  const url = new URL(request.url);
  if (basePath !== '' && basePath !== '/admin-app') return null;
  const mounted = !basePath || url.pathname.startsWith(basePath+'/');
  const path = mounted ? url.pathname.slice(basePath.length) : url.pathname;
  const auth = path.match(/^\/(?:admin-app\/)?(?:control\/)?(login|set-password)\/?$/);
  if (auth) {
    const mode = auth[1], query = new URLSearchParams();
    if (mode === 'login') query.set('returnTo', studioLoginReturnTo(url.searchParams.getAll('returnTo').length === 1 ? url.searchParams.get('returnTo') : null));
    else {
      const candidates = [...url.searchParams.getAll('t'), ...url.searchParams.getAll('token')];
      const token = candidates.length === 1 ? studioPasswordToken(candidates[0]) : null;
      if (token) query.set('t', token);
    }
    return '/admin/'+mode+(query.size ? '?'+query : '');
  }
  if (!mounted) return null;
  // These retired tools preserve navigation context at both historical entries.
  const tool = path.startsWith('/control/')
    ? path.match(/^\/control\/(guide|videos|probe|replies|events|tree|compositions|rehearsal|preview|zones|openclaw|operator-chat|ops|clips|administration)$/)?.[1]
    : path.match(/^\/(guide|videos|probe|events|tree|compositions|rehearsal|preview|zones|openclaw|operator-chat|clips|administration)$/)?.[1];
  if (tool) {
    const query = new URLSearchParams();
    for (const [key,value] of url.searchParams) if (contextKeys.has(key)) query.append(key,value);
    return adminDocumentHref('/control/'+tool + (query.size ? '?'+query : '') + url.hash);
  }
  if (path === '/control/activity' || path === '/activity') return legacyActivityDocumentHref(url.href);
  const alias = path.slice(1);
  if (Object.hasOwn(studioAliases, alias)) return studioAliases[alias]; // Historical top-level links discard query.
  if (controlAliases.has(path)) {
    const query = new URLSearchParams();
    for (const [key,value] of url.searchParams) if (contextKeys.has(key)) query.append(key,value);
    return adminDocumentHref(path + (query.size ? '?'+query : ''));
  }
  if (path === '/control/dealer-forge') {
    const query = new URLSearchParams();
    for (const [key,oldKey] of [['dealer','dealerId'],['composition','lane'],['operator','operator'],['table','table']]) {
      const value = url.searchParams.get(key) ?? url.searchParams.get(oldKey);
      if (value && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/.test(value)) query.set(key,value);
    }
    return canonicalControlHref(path + (query.size ? '?'+query : ''));
  }
  if (/^\/control(?:\/|$)/.test(path)) {
    const query = new URLSearchParams();
    for (const [key,value] of url.searchParams) if (contextKeys.has(key)) query.append(key,value);
    const original = path+(query.size ? '?'+query : '')+url.hash;
    const destination = adminDocumentHref(original);
    if (destination !== original) return destination;
  }
  return null;
}
