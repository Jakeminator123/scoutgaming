// Startas av avstangning.test.ts och start.test.ts. PROV_LAGE riktig är hela processen som den är, mot en provdatabas. De
// andra lägena har låtsade portar, så att körningen kan fastna eller falla, och stoppas av signalerna i PROV_SIGNALER.
// Windows har ingen SIGTERM som går att fånga utifrån, så processen skickar den till sig själv.
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import process from 'node:process';
import { foljForbindelser } from '../avstangning.ts';
import { kor, type Processdelar, somProcess } from '../start.ts';
import { sparradPool } from './hjalp.ts';

const lage = process.env['PROV_LAGE'];

function latsade(): Partial<Processdelar> {
  const server = createServer((_fraga, ut) => ut.end());
  foljForbindelser(server);
  return {
    skapaPool: () => ({ ...sparradPool(), end: async () => console.log('databasen stängd') }),
    provaDatabasen: async () => {},
    provaServern: async () => {
      console.log('prov klart');
      void once(server, 'listening').then(() => {
        console.log('publik port öppen');
        if (lage === 'faller') {
          throw Object.assign(new Error('duplicate key'), { code: '23505', detail: 'Key (id)=(hemlig-rad) already exists.' });
        }
        // Utan kod finns bara texten, och den kan bära vad som helst ur ett kommando.
        if (lage === 'faller_utan_kod') {
          throw new TypeError(`Spelaren 5d1f0b7e-1c2a-4e63-8f4b-0a1b2c3d4e5f har 12500 kvar, __Host-spelare=${'a'.repeat(64)}`);
        }
        for (const signal of process.env['PROV_SIGNALER']!.split(' ')) process.emit(signal as 'SIGTERM' | 'SIGINT');
      });
    },
    skapaSpelserver: () => ({
      server,
      halsa: () => ({ lever: true, klar: true, commit: null, coreSha: null }),
      starta: async () => console.log('körningen startad'),
      stang: async () => {
        console.log('körningen stängs');
        if (lage === 'kastar') throw new Error('hemligt fel');
        // En låtsad körning som fastnat håller processen vid liv, som en riktig anslutning.
        if (lage === 'fastnar') await new Promise(() => setInterval(() => {}, 1_000));
        await new Promise((klar) => setTimeout(klar, 100));
        console.log('körningen klar');
      },
    }),
    tider: { korningMs: 500 },
  };
}

const stoppfil = process.env['PROV_STOPPFIL'];
if (stoppfil) {
  // Provet skapar filen när processen ska stoppas.
  const vakt = setInterval(() => {
    if (!existsSync(stoppfil)) return;
    clearInterval(vakt);
    process.emit('SIGTERM');
  }, 50);
}
await somProcess(() => kor([], process.env, lage === 'riktig' ? {} : latsade()));
