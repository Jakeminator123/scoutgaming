// Skriver klipplista.json ur games lista över dealerns rörelser: node spel/blackjack/prov/klipplista.ts <mappen med games>
// Bara handling och mål följer med. Källans id:n och etiketter kan bära personnamn och skrivs aldrig, inte ens i ett fel.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Handling } from '../kontrakt/handlingar.ts';

export type Klipprad = { handling: Handling; plats?: number; hand?: number; kort?: number; riktning?: 'ut' | 'in' };
export type Kallrad = { id: string; slag: string; plats?: number; hand?: number; kortnr?: number; tar?: string[] };

export function klipprad({ id, slag, plats, hand, kortnr, tar }: Kallrad, index: number): Klipprad {
  // Källan skriver dealern som plats 0 och skriver bara ut hand 2.
  const kort = { ...(plats ? { plats, hand: hand ?? 1 } : {}), kort: kortnr };
  const riktning = { plats, riktning: tar ? 'in' : 'ut' } as const;
  switch (slag) {
    case 'vila': case 'svep': return { handling: slag };
    case 'vag':
      if (id === 'till-skon') return { handling: 'till-skon' };
      if (id === 'hem') return { handling: 'fran-skon' };
      if (id.includes('-stilla-')) return { handling: 'vanta-vid-skon' };
      break;
    case 'giv': return { handling: 'ge-kort', ...kort };
    case 'overlapp': return { handling: 'hand-hem', ...kort };
    case 'ratta': return { handling: 'ratta-kort', ...kort };
    case 'dela': return { handling: 'dela', plats, hand };
    case 'dealern':
      if (id === 'titta') return { handling: 'titta' };
      if (id === 'vand-eget') return { handling: 'vand-kort' };
      break;
    case 'peka': return { handling: 'peka', plats };
    case 'forsakring': return plats ? { handling: 'forsakring', ...riktning } : { handling: 'erbjud-forsakring' };
    case 'marker': return { handling: 'marker', ...riktning };
    case 'avslut': return { handling: 'samla-in' };
  }
  throw new Error(`Rad ${index + 1} i källan har ingen handling. Lägg till den här, och i kontrakt/handlingar.ts om den är ny.`);
}

if (import.meta.main) {
  const mapp = process.argv[2];
  if (!mapp) throw new Error('Ange mappen med games.');
  const kalla = JSON.parse(readFileSync(join(mapp, 'spel/blackjack/rorelseschema.json'), 'utf8')) as Kallrad[];
  const rader: string[] = [];
  let forra = '';
  for (const rad of kalla.map(klipprad)) {
    const text = JSON.stringify(rad), sist = rader.length - 1;
    if (rad.handling === forra && rader[sist]!.length + text.length < 150) rader[sist] += `, ${text}`;
    else rader.push(text);
    forra = rad.handling;
  }
  writeFileSync(new URL('klipplista.json', import.meta.url), `[\n  ${rader.join(',\n  ')}\n]\n`);
}
