// Realtidskanalen: bordets öppna anslutning mellan webbläsaren och spelservern.
// Vercel läser in filen och fångar anropet till listen, så servern startar alltid,
// också när filen inte är den som Node startade.
import type { AddressInfo } from 'node:net';
import { skapaRealtidskanal } from './kanal.ts';

const server = skapaRealtidskanal({ miljo: process.env, commit: process.env.VERCEL_GIT_COMMIT_SHA || null });

server.listen(Number(process.env.PORT || 3000), () => {
  console.log(`Realtidskanalen lyssnar på port ${(server.address() as AddressInfo).port}.`);
});
// Vercel säger till en halv sekund före stoppet. Då hinner båda sidor av varje brygga få sin stängningsram.
process.once('SIGTERM', () => server.close());
