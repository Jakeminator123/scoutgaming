// Realtidskanalen i startprogrammet, genom samma dörr som i molnet men bara på 127.0.0.1.
import { once } from 'node:events';
import { skapaRealtidskanal } from '@scout/tjanster-realtidskanal';
import { ledigPort } from './klar.ts';
import { ingressmiljo } from './spelservern.ts';
import type { Kanal, Koppling } from './typer.ts';

const PORTAR = [4460, 4461, 4462, 4463, 4464] as const;

/** Klar när den lyssnar. stang säger till båda sidor av varje öppen anslutning och väntar tills porten är släppt. */
export async function startaKanalen(koppling: Koppling, portar: readonly number[] = PORTAR): Promise<Kanal> {
  const port = await ledigPort(portar);
  const server = skapaRealtidskanal({ miljo: ingressmiljo(koppling), commit: null });
  server.listen(port, '127.0.0.1');
  // once kastar när servern ger error i stället.
  await once(server, 'listening');
  return {
    port,
    stang: () => new Promise((klar) => {
      server.close(() => klar());
      server.closeAllConnections();
    }),
  };
}
