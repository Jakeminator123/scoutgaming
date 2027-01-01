import { lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { sparaUtkast } from '@scout/innehall-scener/lagring';
import { ruttapp } from '../../../../miljo.ts';
import type { Krocksvar, Scensvar } from '../../../../scenrutter.ts';
import { kravScenId, lasSparning } from '../indata.ts';

// Sparar namnet och valen. En låst version ändras aldrig, så det som bolagen har är orört. Har någon annan sparat något annat blir
// svaret krocken med det sparade, och inget skrivs.
export const PUT = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasSparning },
  async ({ tx, aktor, delar, indata: { namn, utkast, revision }, nu, begaran }) => {
    const { utfall, scen } = await sparaUtkast(tx, { sceneId: kravScenId(delar), namn, utkast, expectedRevision: revision, nu });
    await lasOmAktor(tx, aktor);
    return utfall === 'krock' ? svar(409, { kod: utfall, scen, begaran } satisfies Krocksvar) : svar(200, { scen } satisfies Scensvar);
  },
);
