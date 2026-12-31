// Laddas före spelservern med --import. Windows har ingen SIGTERM utifrån, så processen skickar den till sig själv när
// kanalen till startprogrammet bryts. Då stänger spelservern i ordning, också när startprogrammet dödas.
import { rmdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import process from 'node:process';

const cafil = process.env['NODE_EXTRA_CA_CERTS'];
if (cafil) {
  // Dödas startprogrammet finns ingen annan som tar bort mappen. Bara certifikatet ligger i den, och har den något mer står den kvar.
  process.once('exit', () => {
    try {
      rmSync(cafil, { force: true });
      rmdirSync(dirname(cafil));
    } catch {
      // Startprogrammet hann före.
    }
  });
}

const stoppa = (): void => {
  // Lyssnar ingen än har spelservern inte öppnat något.
  if (process.listenerCount('SIGTERM') === 0) process.exit();
  process.emit('SIGTERM');
};
process.once('disconnect', stoppa);
if (!process.connected) stoppa();
// startaProcess väntar på ett meddelande. Att spelservern är klar säger bara dess hälsa.
process.send?.('laddad', () => {});
