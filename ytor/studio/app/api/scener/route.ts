import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { skapaUtkast } from '@scout/innehall-scener/lagring';
import { ruttapp } from '../../../miljo.ts';
import type { Krocksvar, Scensvar } from '../../../scenrutter.ts';
import { lasNyScen } from './indata.ts';

// En ny scen med sitt första utkast. Samma fråga igen ger samma scen. Ingen rad i journalen: ett utkast är inget förrän det läggs ut.
export const POST = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasNyScen },
  async ({ tx, aktor, indata: { id, namn, utkast }, nu, begaran }) => {
    // Lagringen låser personen, dealern och scenen. Kontots lås kommer efter dem, som i de andra rutterna.
    const { utfall, scen } = await skapaUtkast(tx, { sceneId: id, namn, utkast, skapadAv: aktor.kontoId, nu });
    await lasOmAktor(tx, aktor);
    return utfall === 'krock' ? svar(409, { kod: utfall, scen, begaran } satisfies Krocksvar) : svar(200, { scen } satisfies Scensvar);
  },
);
