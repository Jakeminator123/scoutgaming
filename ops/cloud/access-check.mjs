import { request as httpRequest } from 'node:http';

// Read-only probes, no cookies/credentials from a real account and no provider calls.
// This verifies local access boundaries, NOT public TLS, browser login or durability.
export function probeStatus({ port, host, path, headers = {}, timeoutMs = 3000 }) {
  return new Promise((resolve, reject) => {
    const request = httpRequest({ hostname: '127.0.0.1', port, path, method: 'GET',
      agent: false, headers: { ...headers, Host: host } }, response => {
      response.resume();
      response.on('end', () => resolve(response.statusCode));
      response.on('error', () => reject(new Error('Cloud access probe failed.')));
    });
    const deadline = setTimeout(() => request.destroy(new Error('Cloud access probe timed out.')), timeoutMs);
    request.on('close', () => clearTimeout(deadline));
    request.on('error', () => reject(new Error('Cloud access probe failed.')));
    request.end();
  });
}

// Every probe but the unknown host arrives as signed Vercel ingress on the transport host.
export async function verifyCloudAccess(config, { gatewayPort } = {}) {
  const transportHost = new URL(config.vercelIngress.transportOrigin).host;
  const ingressHeaders = {
    'X-Croupier-Vercel-Secret': config.vercelIngress.secret,
    'X-Croupier-Public-Origin': config.vercelIngress.publicOrigin,
    'X-Forwarded-Host': new URL(config.gameOrigin).host, 'X-Forwarded-Proto': 'https',
  };
  const probes = [
    ['gateway health', transportHost, '/__cloud/health', 200],
    ['unknown host', 'cloud-access-probe.invalid', '/__cloud/health', 421, {}, false],
    ['player authentication', transportHost, '/api/table', 401],
    ['Studio runtime boundary', transportHost, '/studio/api/project', 421],
    ['Admin runtime boundary', transportHost, '/admin-app/api/project', 421],
    ['Admin API boundary', transportHost, '/api/admin/project', 421],
    ['Studio forged session', transportHost, '/studio/api/project', 421, { Cookie: 'lab_session=invalid-cloud-start-probe' }],
    ['Lab internal route', transportHost, '/api/auth/lab/check', 421],
    ['Studio session authentication', transportHost, '/__vercel/lab/session', 401,
      { Cookie: 'lab_session=invalid-cloud-start-probe' }],
  ];
  for (const [label, host, path, expected, headers = {}, signed = true] of probes) {
    const status = await probeStatus({ port: gatewayPort, host, path,
      headers: { ...(signed ? ingressHeaders : {}), ...headers } });
    if (status !== expected) throw new Error(`Cloud access check failed: ${label}.`);
  }
}
