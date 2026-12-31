// Ett kluster och en databas med grundschemat för en annan process, som startar filen med fork() och får adresserna
// som ett meddelande. Inget paket behöver då bero på provdatabasen. En adress har lösenord och skrivs aldrig i utdata.
import process from 'node:process';
import { startaKluster } from './kluster.ts';
import { grundlagg, provkluster } from './mall.ts';

if (!process.connected) {
  console.error('Databasen startas av ett annat program och kan inte köras för sig.');
  process.exit(1);
}

// Lyssnarna finns före starten. Bryts kanalen mitt i den blir klustret helt först, så att inget halvfärdigt blir kvar.
// De ligger kvar: ett andra Ctrl+C får inte avbryta städningen.
const slut = Promise.withResolvers<void>();
for (const handelse of ['disconnect', 'SIGINT', 'SIGTERM'] as const) process.on(handelse, () => slut.resolve());

try {
  const { adress, ca } = await provkluster(await grundlagg(await startaKluster({ fsync: false }))).nyDatabas();
  // Har mottagaren försvunnit under starten går meddelandet inte fram. Då är slut redan löst.
  process.send?.({
    migrator: adress('migrator'), webb: adress('webb'), studio: adress('studio'), dealerworker: adress('dealerworker'),
    spelserver: adress('spelserver'), ca,
  }, () => {});
} catch (fel) {
  console.error(`Databasen startade inte: ${(fel as Error).message}`);
  process.exit(1);
}
await slut.promise;
// Klustret stoppas och mappen tas bort på vägen ut, se stadaVidSlut i kluster.ts.
process.exit(0);
