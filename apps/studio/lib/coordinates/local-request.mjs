// Lokalt lyssnar appen bara på 127.0.0.1. En route som kräver ett lokalt anrop godtar det bara när värd,
// ursprung och vidarebefordrad klientadress är lokala, så att en annan webbplats inte når den via webbläsaren.
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const LOCAL_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const hostname = value => { try { return new URL(`http://${value}`).hostname; } catch { return null; } };

export function isLocalRequest(request) {
  const headers = request.headers;
  const host = headers.get('host');
  if (!host || !LOCAL_HOSTS.has(hostname(host))) return false;
  const forwarded = headers.get('x-forwarded-for');
  if (forwarded && !forwarded.split(',').map(part => part.trim()).every(address => LOCAL_ADDRESSES.has(address))) return false;
  const origin = headers.get('origin');
  if (origin && origin !== 'null') {
    try { if (!LOCAL_HOSTS.has(new URL(origin).hostname)) return false; } catch { return false; }
  } else if (origin === 'null') return false;
  if (headers.get('sec-fetch-site') === 'cross-site') return false;
  return true;
}
