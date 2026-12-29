// Realtidskanalen: bordets öppna anslutning mellan webbläsaren och spelservern.
// Stommen svarar bara på hälsofrågan. Vercel läser in filen och fångar anropet till listen,
// så servern startar alltid, också när filen inte är den som Node startade.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

const HALSA = '/shared-room/halsa';

const server = createServer((fraga, svar) => {
  const vag = fraga.url?.split('?')[0];
  const lasning = fraga.method === 'GET' || fraga.method === 'HEAD';
  const [status, innehall] =
    vag === HALSA && lasning
      ? [200, { lever: true, commit: process.env.VERCEL_GIT_COMMIT_SHA || null }]
      : [404, { fel: 'Adressen finns inte.' }];
  svar.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'private, no-store',
    'CDN-Cache-Control': 'no-store',
  });
  svar.end(JSON.stringify(innehall));
});

server.listen(Number(process.env.PORT || 3000), () => {
  console.log(`Realtidskanalen lyssnar på port ${(server.address() as AddressInfo).port}.`);
});
